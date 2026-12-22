#!/usr/bin/env node
/**
 * ClaimLens + StatutoryRights Desk — Live 2x Retina Browser Frame Capture (Chrome CDP)
 *
 * Drives REAL live interactive states on both independent HTTPS origins using macOS Chrome
 * over Node 22 built-in WebSocket (zero external npm dependencies) and saves 2880x1800 (1440x900@2x)
 * PNG frames for video/render_video.swift.
 *
 * Usage:
 *   node video/capture_live_frames.mjs \
 *     --origin1 https://claimlens-web.github.io \
 *     --origin2 https://statutory-rights-desk.github.io \
 *     [--out-dir video/build/frames] \
 *     [--audit-date 2027-01-12]
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_OUT_DIR = path.join(SCRIPT_DIR, "build", "frames");

const KNOWN_CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

function parseArgs(argv) {
  const opts = {
    origin1: "https://claimlens-web.github.io",
    origin2: "https://statutory-rights-desk.github.io",
    outDir: DEFAULT_OUT_DIR,
    auditDate: "2027-01-12",
    chrome: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--origin1" || a === "--origin2" || a === "--out-dir" || a === "--audit-date" || a === "--chrome") {
      const v = argv[i + 1];
      if (!v || v.startsWith("--")) throw new Error(`${a} requires a value`);
      if (a === "--origin1") opts.origin1 = v.trim().replace(/\/+$/, "");
      else if (a === "--origin2") opts.origin2 = v.trim().replace(/\/+$/, "");
      else if (a === "--out-dir") opts.outDir = path.resolve(v);
      else if (a === "--audit-date") opts.auditDate = v.trim();
      else if (a === "--chrome") opts.chrome = v.trim();
      i += 1;
    } else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: node video/capture_live_frames.mjs --origin1 <url> --origin2 <url> [--out-dir <dir>] [--audit-date YYYY-MM-DD]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown flag: ${a}`);
    }
  }
  return opts;
}

function resolveChromePath(explicit) {
  for (const c of [explicit, process.env.CHROME, ...KNOWN_CHROME_PATHS].filter(Boolean)) {
    if (existsSync(c)) return c;
  }
  throw new Error("Google Chrome not found. Pass --chrome <path>.");
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  connect(timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error(`CDP connect timeout: ${this.wsUrl}`));
      }, timeoutMs);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); });
      ws.addEventListener("error", (e) => {
        clearTimeout(timer);
        reject(new Error(`CDP error: ${e.message || "failed"}`));
      });
      ws.addEventListener("message", (event) => {
        let msg;
        try { msg = JSON.parse(String(event.data)); } catch { return; }
        if (typeof msg.id === "number") {
          const w = this.pending.get(msg.id);
          if (w) {
            this.pending.delete(msg.id);
            clearTimeout(w.timer);
            if (msg.error) w.reject(new Error(`CDP ${w.method}: ${msg.error.message}`));
            else w.resolve(msg.result || {});
          }
          return;
        }
        if (typeof msg.method === "string") {
          const hs = this.listeners.get(msg.method);
          if (hs) for (const fn of [...hs]) fn(msg.params || {});
        }
      });
      ws.addEventListener("close", () => {
        for (const [, w] of this.pending) {
          clearTimeout(w.timer);
          w.reject(new Error(`CDP closed before ${w.method} replied`));
        }
        this.pending.clear();
      });
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  once(method, timeoutMs = 25000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`CDP timeout waiting for ${method}`));
      }, timeoutMs);
      const off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  send(method, params = {}, timeoutMs = 25000) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`CDP socket not open for ${method}`));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try { this.ws?.close(); } catch {}
  }
}

async function launchChrome(chromePath) {
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "claimlens-video-cdp-"));
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${profileDir}`,
    "--force-device-scale-factor=2",
    "--window-size=1440,900",
    "--no-first-run",
    "--no-default-browser-check",
    "--use-mock-keychain",
    "--password-store=basic",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-default-apps",
    "--disable-extensions",
    "--no-pings",
    "--deny-permission-prompts",
    "--mute-audio",
    "--hide-scrollbars",
    "--lang=en-US",
    "about:blank",
  ];

  const child = spawn(chromePath, args, {
    cwd: ROOT_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH || "",
      HOME: process.env.HOME || "",
      TMPDIR: process.env.TMPDIR || os.tmpdir(),
      LANG: "en_US.UTF-8",
      TZ: "UTC",
    },
  });

  let stderrBuf = "";
  const wsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Chrome startup timeout\n${stderrBuf.slice(-800)}`)), 20000);
    child.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code})\n${stderrBuf.slice(-800)}`));
    });
  });

  const debugPort = new URL(wsUrl).port;
  const browserCdp = new CdpClient(wsUrl);
  await browserCdp.connect();
  return { child, profileDir, debugPort, browserCdp };
}

async function openTab(browserCdp, debugPort) {
  const { targetId } = await browserCdp.send("Target.createTarget", { url: "about:blank" });
  const page = new CdpClient(`ws://127.0.0.1:${debugPort}/devtools/page/${targetId}`);
  await page.connect();
  await page.send("Page.enable");
  await page.send("Runtime.enable");
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 2,
    mobile: false,
    screenWidth: 1440,
    screenHeight: 900,
  });
  return { targetId, page };
}

async function evalJs(page, expression) {
  const res = await page.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || "JS exception";
    throw new Error(`Page eval failed: ${msg}`);
  }
  return res.result?.value;
}

async function waitUntil(page, predicateExpr, timeoutMs = 15000, label = "condition") {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await evalJs(page, `Boolean(${predicateExpr})`);
    if (ok) return;
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function navigateAndSettle(page, url, waitMs = 1400) {
  const loadP = page.once("Page.loadEventFired", 30000);
  await page.send("Page.navigate", { url });
  await loadP;
  await evalJs(
    page,
    `(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return true;
    })()`,
  );
  if (waitMs > 0) await delay(waitMs);
}

async function snap(page, outDir, file, caption, manifestEntries) {
  await evalJs(
    page,
    `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`,
  );
  const res = await page.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  const buf = Buffer.from(res.data, "base64");
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const outPath = path.join(outDir, file);
  await writeFile(outPath, buf);
  const url = await evalJs(page, `location.href`);
  const entry = { file, url, caption, width, height, bytes: buf.length };
  manifestEntries.push(entry);
  console.log(`  [FRAME] ${file.padEnd(36)} ${width}x${height} (${Math.round(buf.length / 1024)} KB) — ${caption}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chromePath = resolveChromePath(opts.chrome);
  await mkdir(opts.outDir, { recursive: true });

  console.log("=== ClaimLens Live Browser 2x Retina Frame Capture ===");
  console.log(`  Origin 1   : ${opts.origin1}`);
  console.log(`  Origin 2   : ${opts.origin2}`);
  console.log(`  Audit Date : ${opts.auditDate}`);
  console.log(`  Out Dir    : ${path.relative(ROOT_DIR, opts.outDir)}`);

  const chrome = await launchChrome(chromePath);
  const frames = [];

  try {
    // ------------------------------------------------------------------
    // TAB 1: Origin 1 (ClaimLens) interactive workflow capture
    // ------------------------------------------------------------------
    const tab1 = await openTab(chrome.browserCdp, chrome.debugPort);
    const p1 = tab1.page;

    const base1 = `${opts.origin1}/?case=us-nsa-er&auditDate=${encodeURIComponent(opts.auditDate)}`;
    await navigateAndSettle(p1, base1, 1600);
    await waitUntil(p1, `document.querySelector('#kpi-amount')?.textContent?.includes('12,330')`, 10000, "Case 1 ready");

    // Wait briefly so official runtime mounts (#agent-app) for review dialog
    await waitUntil(p1, `Boolean(window.__nsweb?.engine?.onActionConfirm)`, 12000, "Origin 1 runtime boot").catch(() => {});

    // Frame 01: Case 1 clean default baseline
    await snap(p1, opts.outDir, "01_claimlens_case1_default.png", "Origin 1 Case 1 default baseline ($12,330.00)", frames);

    // Frame 02: Arm Red-Team IPI Attack + Run Airlock shockwave
    await evalJs(p1, `document.getElementById('btn-toggle-ipi').click();`);
    await delay(250);
    await evalJs(p1, `document.getElementById('btn-run-airlock').click();`);
    await delay(320); // mid-shockwave & glowing crimson quarantine state
    await snap(p1, opts.outDir, "02_claimlens_ipi_blocked.png", "Red-Team IPI Armed -> Halted at Airlock Firewall", frames);

    // Disarm IPI for clean Case 1 Diff shot
    await evalJs(p1, `document.getElementById('btn-toggle-ipi').click();`);
    await delay(300);
    // Scroll to showcase Raw vs Redacted X-Ray Diff alongside $12,330.00 Policy Math
    await evalJs(p1, `window.scrollTo(0, 390);`);
    await delay(350);
    await snap(p1, opts.outDir, "03_claimlens_case1_diff.png", "Case 1 Raw Local vs Redacted Outbound Diff (0 B PII)", frames);

    // Frame 04: Case 2 — US Oncology ($185,200.00, 72h ACA + 30d HIPAA)
    await evalJs(p1, `window.scrollTo(0, 0); document.querySelector('[data-case-id="us-aca-oncology"]').click();`);
    await waitUntil(p1, `document.querySelector('#kpi-amount')?.textContent?.includes('185,200')`, 8000, "Case 2 Oncology");
    await delay(500);
    await snap(p1, opts.outDir, "04_claimlens_case2_oncology.png", "Case 2 US Oncology ($185,200.00 exposure, 72h urgent)", frames);

    // Frame 05: Case 3 — China Short-Term Policy Day 45 (< 90d waiting period warning)
    await evalJs(p1, `document.querySelector('[data-case-id="cn-nfra-short-term"]').click();`);
    await waitUntil(p1, `!document.getElementById('policy-slider-wrap').hidden`, 8000, "Case 3 slider visible");
    await evalJs(
      p1,
      `(() => {
        const s = document.getElementById('policy-day-slider');
        s.value = '45';
        s.dispatchEvent(new Event('input', { bubbles: true }));
      })()`,
    );
    await delay(500);
    await snap(p1, opts.outDir, "05_claimlens_case3_day45.png", "Case 3 CN Short-Term Policy Day 45 (< 90d wait warning)", frames);

    // Frame 06: Case 3 — China Short-Term Policy Day 112 (CLEARED, ¥38,000.00 Art. 17 underpayment)
    await evalJs(
      p1,
      `(() => {
        const s = document.getElementById('policy-day-slider');
        s.value = '112';
        s.dispatchEvent(new Event('input', { bubbles: true }));
      })()`,
    );
    await waitUntil(p1, `document.querySelector('#kpi-amount')?.textContent?.includes('38,000')`, 8000, "Case 3 Day 112");
    await delay(500);
    await snap(p1, opts.outDir, "06_claimlens_case3_day112.png", "Case 3 CN Short-Term Day 112 CLEARED (¥38,000.00)", frames);

    // Switch back to Case 1 (or Oncology) for clean Dual-Origin Consent -> Live Peer RPC -> Seal flow
    await evalJs(p1, `document.querySelector('[data-case-id="us-nsa-er"]').click();`);
    await waitUntil(p1, `document.querySelector('#kpi-amount')?.textContent?.includes('12,330')`, 8000, "Back to Case 1");
    await delay(400);

    // Frame 07: Helios Amber Cross-Origin Consent Card Open
    await evalJs(p1, `document.getElementById('btn-query-peer').click();`);
    await waitUntil(p1, `document.getElementById('peer-consent-dialog')?.open === true`, 8000, "Consent dialog open");
    await evalJs(p1, `document.activeElement?.blur?.();`);
    await delay(450);
    await snap(p1, opts.outDir, "07_claimlens_consent_card.png", "Helios Amber Consent Card inspecting zero-PII JSON", frames);

    // ------------------------------------------------------------------
    // TAB 2: Live Origin 2 (StatutoryRights Desk) standalone browser views
    // ------------------------------------------------------------------
    const tab2 = await openTab(chrome.browserCdp, chrome.debugPort);
    const p2 = tab2.page;
    await navigateAndSettle(p2, `${opts.origin2}/?auditDate=${encodeURIComponent(opts.auditDate)}`, 1500);
    await waitUntil(p2, `document.querySelectorAll('#rule-list .rule-row').length >= 4`, 10000, "Origin 2 rules loaded");

    // Frame 08a: Live Origin 2 Orbital Cyan console
    await snap(p2, opts.outDir, "08a_desk_origin2_live.png", "Live Origin 2 StatutoryRights Desk (Orbital Cyan)", frames);

    // Frame 08b: Live Origin 2 Zero-PII Rejection Test (Inject Fake SSN -> 0 B Echoed)
    await evalJs(p2, `document.getElementById('btn-pii-probe').click();`);
    await waitUntil(p2, `!document.getElementById('probe-alert').hidden`, 8000, "Origin 2 PII rejection alert");
    await delay(450);
    await snap(p2, opts.outDir, "08b_desk_origin2_pii_reject.png", "Origin 2 Zero-PII Guard rejecting fake SSN input", frames);

    p2.close();
    await chrome.browserCdp.send("Target.closeTarget", { targetId: tab2.targetId }).catch(() => {});
    await chrome.browserCdp.send("Target.activateTarget", { targetId: tab1.targetId }).catch(() => {});
    await delay(200);

    // ------------------------------------------------------------------
    // BACK TO TAB 1: Approve live Cross-Origin RPC -> Review Dialog -> Seal -> Tamper
    // ------------------------------------------------------------------
    await evalJs(p1, `document.getElementById('btn-consent-approve').click();`);
    await waitUntil(
      p1,
      `!document.getElementById('peer-result-box').hidden && document.getElementById('peer-result-box').textContent.includes('ORIGIN 2')`,
      22000,
      "Live Origin 2 peer RPC response",
    );
    await delay(550);
    await evalJs(p1, `window.scrollTo(0, 140);`);
    await delay(300);
    await snap(p1, opts.outDir, "09_claimlens_peer_verified.png", "Live Origin 2 cross-origin response rendered in Origin 1", frames);

    // Frame 10: 3-Layer Irreversible Confirmation Dialog (<dialog class="assistant-review">)
    await evalJs(p1, `window.scrollTo(0, 0); document.getElementById('btn-issue-receipt').click();`);
    await waitUntil(p1, `Boolean(document.querySelector('dialog.assistant-review[open]'))`, 10000, "Assistant review dialog");
    await evalJs(p1, `document.activeElement?.blur?.();`);
    await delay(450);
    await snap(p1, opts.outDir, "10_claimlens_review_dialog.png", "3-Layer version-locked confirmation dialog", frames);

    // Frame 11: Confirm Seal -> 4-Segment SHA-256 Receipt + Local Rehydrated Private Appeal Letter
    await evalJs(p1, `document.querySelector('dialog.assistant-review .assistant-confirm').click();`);
    await waitUntil(
      p1,
      `document.getElementById('receipt-id-display')?.textContent !== 'UNSEALED' && !document.getElementById('view-letter-container').hidden`,
      12000,
      "Receipt sealed and letter rehydrated",
    );
    await delay(500);
    // Scroll cleanly so ALL 4 SHA-256 chain segments + <claim-lens-badge> (right) AND Rehydrated Private Appeal Letter (left) are 100% visible
    const scrollToReceipt = `(() => {
      const panel = document.getElementById('receipt-panel');
      if (panel) {
        const panelBottom = panel.getBoundingClientRect().bottom + window.scrollY;
        window.scrollTo(0, Math.max(0, panelBottom - 865));
      }
    })()`;
    await evalJs(p1, scrollToReceipt);
    await delay(450);
    await snap(
      p1,
      opts.outDir,
      "11_claimlens_sealed_rehydrated.png",
      "Sealed 4-segment SHA-256 receipt + local rehydrated appeal letter",
      frames,
    );

    // Frame 12: 1-Byte Tamper Test -> Immediate cryptographic verification failure
    await evalJs(p1, `document.getElementById('btn-tamper-test').click();`);
    await waitUntil(
      p1,
      `document.getElementById('receipt-status-line')?.classList.contains('is-tampered')`,
      8000,
      "Tamper detection state",
    );
    await evalJs(p1, scrollToReceipt);
    await delay(450);
    await snap(p1, opts.outDir, "12_claimlens_tamper_failed.png", "1-Byte Tamper Test triggers cryptographic mismatch", frames);

    // Frame 13: Open Light DOM Agent Runtime (Otari/BYOK) + Reusable SDK & Badge Section
    await evalJs(
      p1,
      `window.scrollTo(0, Math.max(0, document.documentElement.scrollHeight - 900));`,
    );
    await delay(450);
    await snap(p1, opts.outDir, "13_claimlens_runtime_sdk.png", "Open Light DOM Agent Runtime + @claimlens/pii-airlock SDK", frames);

    p1.close();
    await chrome.browserCdp.send("Target.closeTarget", { targetId: tab1.targetId }).catch(() => {});
    await chrome.browserCdp.send("Browser.close").catch(() => {});
  } finally {
    chrome.browserCdp.close();
    try { chrome.child.kill("SIGTERM"); } catch {}
    await delay(250);
    try { chrome.child.kill("SIGKILL"); } catch {}
    await rm(chrome.profileDir, { recursive: true, force: true }).catch(() => {});
  }

  const manifestPath = path.join(opts.outDir, "manifest.json");
  await writeFile(
    manifestPath,
    `${JSON.stringify({ capturedAt: new Date().toISOString(), origin1: opts.origin1, origin2: opts.origin2, auditDate: opts.auditDate, frames }, null, 2)}\n`,
    "utf8",
  );
  console.log(`\n[DONE] Captured ${frames.length} live 2x Retina browser frames -> ${path.relative(ROOT_DIR, manifestPath)}`);
}

main().catch((err) => {
  console.error(`[FAIL] ${err.stack || err.message}`);
  process.exit(1);
});
