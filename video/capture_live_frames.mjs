#!/usr/bin/env node
/**
 * ClaimLens + StatutoryRights Desk — V2 Continuous-Motion 2x Retina Browser Capture (Chrome CDP)
 *
 * Drives REAL live interactive workflows on both independent HTTPS origins using macOS Chrome
 * over Node 22 built-in WebSocket (zero external npm dependencies) and saves continuous multi-frame
 * 2880x1800 (1440x900@2x) PNG sequences + manifest.json for video/render_video.swift.
 *
 * Usage:
 *   node video/capture_live_frames.mjs \
 *     --origin1 https://claimlens-web.github.io \
 *     --origin2 https://statutory-rights-desk.github.io \
 *     [--out-dir video/build/frames_v2] \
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
const DEFAULT_OUT_DIR = path.join(SCRIPT_DIR, "build", "frames_v2");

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
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "claimlens-video-v2-cdp-"));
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
    await delay(120);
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
      document.documentElement.style.scrollBehavior = 'auto';
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return true;
    })()`,
  );
  if (waitMs > 0) await delay(waitMs);
}

class SequenceRecorder {
  constructor(rootOutDir, seqId, label) {
    this.seqId = seqId;
    this.label = label;
    this.dir = path.join(rootOutDir, seqId);
    this.frames = [];
    this.index = 0;
  }

  async init() {
    await rm(this.dir, { recursive: true, force: true });
    await mkdir(this.dir, { recursive: true });
  }

  async snap(page, { waitRaf = true, tag = "", weight = 1.0 } = {}) {
    if (waitRaf) {
      await evalJs(page, `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    }
    const res = await page.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
    });
    const buf = Buffer.from(res.data, "base64");
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const fname = `f_${String(this.index).padStart(3, "0")}.png`;
    const relPath = `${this.seqId}/${fname}`;
    await writeFile(path.join(this.dir, fname), buf);
    this.frames.push({
      file: relPath,
      width,
      height,
      bytes: buf.length,
      weight,
      tag,
    });
    this.index += 1;
    return relPath;
  }

  async burst(page, count, { gapMs = 0, tag = "burst", weight = 1.0 } = {}) {
    for (let i = 0; i < count; i += 1) {
      await this.snap(page, { waitRaf: false, tag: `${tag}_${i}`, weight });
      if (gapMs > 0 && i < count - 1) await delay(gapMs);
    }
  }

  async smoothScroll(page, fromY, toY, steps, { tag = "scroll", weight = 0.7 } = {}) {
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const y = Math.round(fromY + (toY - fromY) * eased);
      await evalJs(page, `window.scrollTo(0, ${y})`);
      await this.snap(page, { waitRaf: true, tag: `${tag}_y${y}`, weight });
    }
  }

  summary() {
    const kb = Math.round(this.frames.reduce((acc, f) => acc + f.bytes, 0) / 1024);
    console.log(`  [SEQ] ${this.seqId.padEnd(26)} ${String(this.frames.length).padStart(2)} frames (${kb} KB) — ${this.label}`);
    return {
      id: this.seqId,
      label: this.label,
      frameCount: this.frames.length,
      frames: this.frames,
    };
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chromePath = resolveChromePath(opts.chrome);
  await mkdir(opts.outDir, { recursive: true });

  console.log("=== ClaimLens V2 Continuous-Motion 2x Retina Frame Capture ===");
  console.log(`  Origin 1   : ${opts.origin1}`);
  console.log(`  Origin 2   : ${opts.origin2}`);
  console.log(`  Audit Date : ${opts.auditDate}`);
  console.log(`  Out Dir    : ${path.relative(ROOT_DIR, opts.outDir)}`);

  const chrome = await launchChrome(chromePath);
  const sequences = {};

  try {
    // ------------------------------------------------------------------
    // TAB 1: Origin 1 (ClaimLens) real continuous live interactions
    // ------------------------------------------------------------------
    const tab1 = await openTab(chrome.browserCdp, chrome.debugPort);
    const p1 = tab1.page;

    const base1 = `${opts.origin1}/?case=us-nsa-er&auditDate=${encodeURIComponent(opts.auditDate)}`;
    await navigateAndSettle(p1, base1, 1800);
    await waitUntil(p1, `document.querySelector('#kpi-amount')?.textContent?.includes('12,330')`, 12000, "Case 1 ready");
    await waitUntil(p1, `Boolean(window.__nsweb?.engine?.onActionConfirm)`, 15000, "Origin 1 runtime boot").catch(() => {});
    // Also wait briefly for #agent-app agent graph to finish rendering
    await waitUntil(
      p1,
      `(document.querySelector('#agent-app')?.textContent || '').includes('StatutoryRights')`,
      12000,
      "Agent graph mounted",
    ).catch(() => {});

    // ------------------------------------------------------------------
    // SEQ 0: Cold Open — Live SVG Crimson Shockwave & Quarantine 0 -> 1
    // ------------------------------------------------------------------
    const seq0 = new SequenceRecorder(opts.outDir, "seq0_cold_open", "Live IPI Arm + Run Airlock Shockwave (0 -> 1)");
    await seq0.init();
    await evalJs(p1, `window.scrollTo(0, 0)`);
    await seq0.snap(p1, { tag: "baseline", weight: 2.2 });
    await seq0.snap(p1, { tag: "baseline_hold", weight: 1.5 });

    // Arm Red-Team IPI -> triggers pulseIpiBlocked (crimson packet + shockwave + 0 -> 1)
    await evalJs(p1, `document.getElementById('btn-toggle-ipi').click();`);
    await seq0.burst(p1, 12, { gapMs: 15, tag: "ipi_arm_wave", weight: 1.0 });

    const ipiChipText = await evalJs(p1, `document.getElementById('chip-ipi-blocked')?.textContent || ''`);
    if (!ipiChipText.includes("1")) {
      throw new Error(`Expected IPI Quarantined: 1 after arming IPI, got: ${ipiChipText}`);
    }

    // Fire explicit Run Airlock shockwave burst so judges watch the shockwave ring expand live!
    await delay(140);
    await evalJs(p1, `document.getElementById('btn-run-airlock').click();`);
    await seq0.burst(p1, 10, { gapMs: 20, tag: "run_airlock_wave", weight: 1.0 });
    await seq0.snap(p1, { tag: "ipi_settled", weight: 4.0 });
    sequences[seq0.seqId] = seq0.summary();

    // ------------------------------------------------------------------
    // SEQ 1: Reversible X-Ray Diff ($12,330) + Live Custom Paste ($9,000 -> $5,300)
    // ------------------------------------------------------------------
    const seq1 = new SequenceRecorder(opts.outDir, "seq1_diff_and_custom", "Case 1 Diff ($12,330) -> Custom Paste ($9,000 -> $5,300)");
    await seq1.init();
    // Disarm IPI back to clean Case 1
    await evalJs(p1, `document.getElementById('btn-toggle-ipi').click();`);
    await delay(400);
    await evalJs(p1, `window.scrollTo(0, 0)`);
    await seq1.snap(p1, { tag: "clean_top", weight: 1.4 });
    await seq1.smoothScroll(p1, 0, 355, 5, { tag: "scroll_to_diff", weight: 0.7 });
    await seq1.snap(p1, { tag: "diff_hold_1", weight: 3.4 });

    // Switch to Custom Paste tab (scroll to y=145 so HUGE right-hand KPI $12,330 -> $5,300 AND full Custom Paste + overrides stay 100% visible!)
    await evalJs(p1, `document.querySelector('[data-diff-tab="paste"]').click();`);
    await seq1.smoothScroll(p1, 355, 145, 3, { tag: "frame_paste", weight: 0.65 });
    await seq1.snap(p1, { tag: "paste_empty", weight: 1.8 });

    // Click Load Sample Custom EOB ($9,000) -> live recompute to $5,300.00!
    await evalJs(p1, `document.getElementById('btn-load-sample-custom').click();`);
    await seq1.burst(p1, 6, { gapMs: 25, tag: "custom_recompute_5300", weight: 1.0 });

    const customKpi = await evalJs(p1, `document.querySelector('#kpi-amount')?.textContent?.trim() || ''`);
    if (!customKpi.includes("5,300")) {
      throw new Error(`Expected Custom EOB KPI $5,300.00, got: ${customKpi}`);
    }
    await seq1.snap(p1, { tag: "custom_paste_5300_hold", weight: 3.6 });

    // Also switch to Raw vs Redacted diff on the Custom EOB so judges see Jane Doe redacted + $5,300!
    await evalJs(p1, `document.querySelector('[data-diff-tab="diff"]').click();`);
    await seq1.snap(p1, { tag: "custom_diff_5300", weight: 2.8 });
    sequences[seq1.seqId] = seq1.summary();

    // ------------------------------------------------------------------
    // SEQ 2: Case 3 China Waiting-Period Slider (45 -> 60 -> 75 -> 90 -> 112)
    // ------------------------------------------------------------------
    const seq2 = new SequenceRecorder(opts.outDir, "seq2_case3_slider", "Case 3 Slider Smooth Scrub 45 -> 60 -> 75 -> 90 -> 112 (¥38,000)");
    await seq2.init();
    await evalJs(p1, `window.scrollTo(0, 0); document.querySelector('[data-case-id="cn-nfra-short-term"]').click();`);
    await waitUntil(p1, `!document.getElementById('policy-slider-wrap').hidden`, 8000, "Case 3 slider visible");
    await evalJs(
      p1,
      `(() => {
        const s = document.getElementById('policy-day-slider');
        s.value = '45';
        s.dispatchEvent(new Event('input', { bubbles: true }));
      })()`,
    );
    await delay(250);
    await seq2.snap(p1, { tag: "day_45_hold", weight: 3.0 });

    const sliderSteps = [49, 53, 57, 60, 64, 68, 72, 75, 79, 83, 86, 89, 90, 95, 101, 107, 112];
    for (const day of sliderSteps) {
      await evalJs(
        p1,
        `(() => {
          const s = document.getElementById('policy-day-slider');
          s.value = '${day}';
          s.dispatchEvent(new Event('input', { bubbles: true }));
        })()`,
      );
      const w = day === 60 || day === 75 || day === 90 ? 1.5 : day === 112 ? 5.0 : 0.85;
      await seq2.snap(p1, { tag: `day_${day}`, weight: w });
    }
    const cnKpi = await evalJs(p1, `document.querySelector('#kpi-amount')?.textContent?.trim() || ''`);
    if (!cnKpi.includes("38,000")) {
      throw new Error(`Expected Case 3 Day 112 KPI ¥38,000.00, got: ${cnKpi}`);
    }
    sequences[seq2.seqId] = seq2.summary();

    // ------------------------------------------------------------------
    // SEQ 3: Helios Amber Cross-Origin Consent Checkpoint
    // ------------------------------------------------------------------
    const seq3 = new SequenceRecorder(opts.outDir, "seq3_consent_gate", "Helios Amber Consent Card inspecting zero-PII JSON");
    await seq3.init();
    await evalJs(p1, `window.scrollTo(0, 0); document.querySelector('[data-case-id="us-nsa-er"]').click();`);
    await waitUntil(p1, `document.querySelector('#kpi-amount')?.textContent?.includes('12,330')`, 8000, "Back to Case 1");
    await delay(300);
    await seq3.snap(p1, { tag: "pre_consent", weight: 2.2 });

    await evalJs(p1, `document.getElementById('btn-query-peer').click();`);
    await waitUntil(p1, `document.getElementById('peer-consent-dialog')?.open === true`, 8000, "Consent dialog open");
    await evalJs(p1, `document.activeElement?.blur?.();`);
    await seq3.burst(p1, 6, { gapMs: 70, tag: "consent_halo_pulse", weight: 1.5 });
    sequences[seq3.seqId] = seq3.summary();

    // ------------------------------------------------------------------
    // SEQ 4: Live Origin 2 (StatutoryRights Desk) + Zero-PII Rejection Test
    // ------------------------------------------------------------------
    const seq4 = new SequenceRecorder(opts.outDir, "seq4_origin2_desk", "Live Origin 2 Console -> Zero-PII Rejection Test (0 B Echoed)");
    await seq4.init();
    const tab2 = await openTab(chrome.browserCdp, chrome.debugPort);
    const p2 = tab2.page;
    await navigateAndSettle(p2, `${opts.origin2}/?auditDate=${encodeURIComponent(opts.auditDate)}`, 1500);
    await waitUntil(
      p2,
      `document.querySelectorAll('#rule-list .rule-row').length >= 4 && !(document.getElementById('prov-sha')?.textContent || '').includes('computing')`,
      12000,
      "Origin 2 rules & SHA loaded",
    );

    await seq4.snap(p2, { tag: "origin2_top", weight: 2.8 });
    // Smooth scroll slightly so explorer, PII probe button, alert, AND trace panel are cleanly visible
    await seq4.smoothScroll(p2, 0, 210, 4, { tag: "origin2_scroll", weight: 0.65 });
    // Live jurisdiction filter toggle
    await evalJs(p2, `document.querySelector('[data-jurisdiction-pill="US-FED"]').click();`);
    await seq4.snap(p2, { tag: "origin2_us_filter", weight: 1.4 });
    await evalJs(p2, `document.querySelector('[data-jurisdiction-pill="ALL"]').click();`);
    await seq4.snap(p2, { tag: "origin2_all_filter", weight: 1.2 });

    // Live Zero-PII Rejection Test click!
    await evalJs(p2, `document.getElementById('btn-pii-probe').click();`);
    await waitUntil(p2, `!document.getElementById('probe-alert').hidden`, 8000, "Origin 2 PII rejection alert");
    const blockedCount = await evalJs(p2, `document.getElementById('stat-blocked')?.textContent?.trim() || ''`);
    if (blockedCount !== "1") {
      throw new Error(`Expected Origin 2 stat-blocked === '1', got: ${blockedCount}`);
    }
    await seq4.burst(p2, 5, { gapMs: 35, tag: "origin2_pii_rejected", weight: 1.5 });
    sequences[seq4.seqId] = seq4.summary();

    p2.close();
    await chrome.browserCdp.send("Target.closeTarget", { targetId: tab2.targetId }).catch(() => {});
    await chrome.browserCdp.send("Target.activateTarget", { targetId: tab1.targetId }).catch(() => {});
    await delay(200);

    // ------------------------------------------------------------------
    // SEQ 5: Live Cross-Origin RPC Response + Version-Locked Review Dialog
    // ------------------------------------------------------------------
    const seq5 = new SequenceRecorder(opts.outDir, "seq5_peer_rpc_review", "Approve Consent -> Live Origin 2 RPC Beam -> Review Dialog");
    await seq5.init();
    await seq5.snap(p1, { tag: "consent_approving", weight: 1.2 });
    await evalJs(p1, `document.getElementById('btn-consent-approve').click();`);

    // Capture live bridge round-trip & cyan beam firing!
    const rpcDeadline = Date.now() + 22000;
    let peerReady = false;
    let pollSnaps = 0;
    while (Date.now() < rpcDeadline) {
      if (pollSnaps < 4) {
        await seq5.snap(p1, { waitRaf: false, tag: `rpc_inflight_${pollSnaps}`, weight: 0.55 });
        pollSnaps += 1;
      }
      peerReady = await evalJs(
        p1,
        `!document.getElementById('peer-result-box').hidden && document.getElementById('peer-result-box').textContent.includes('ORIGIN 2')`,
      );
      if (peerReady) break;
      await delay(90);
    }
    if (!peerReady) throw new Error("Timed out waiting for live Origin 2 peer RPC response");

    await seq5.burst(p1, 5, { gapMs: 30, tag: "peer_beam_verified", weight: 0.9 });
    await seq5.smoothScroll(p1, 0, 145, 3, { tag: "scroll_peer_result", weight: 0.65 });
    await seq5.snap(p1, { tag: "peer_verified_hold", weight: 3.0 });
    await seq5.smoothScroll(p1, 145, 0, 2, { tag: "scroll_back_top", weight: 0.55 });

    // Open 3-Layer Version-Locked Confirmation Dialog
    await evalJs(p1, `document.getElementById('btn-issue-receipt').click();`);
    await waitUntil(p1, `Boolean(document.querySelector('dialog.assistant-review[open]'))`, 10000, "Assistant review dialog");
    await evalJs(p1, `document.activeElement?.blur?.();`);
    await seq5.snap(p1, { tag: "review_dialog_open", weight: 5.5 });
    sequences[seq5.seqId] = seq5.summary();

    // ------------------------------------------------------------------
    // SEQ 6: Sealed 4-Segment SHA-256 Receipt + Local Rehydration + 1-Byte Tamper Test
    // ------------------------------------------------------------------
    const seq6 = new SequenceRecorder(opts.outDir, "seq6_seal_tamper", "Sealed 4-Seg SHA-256 + Rehydrated Letter -> 1-Byte Tamper Test (TAMPER DETECTED)");
    await seq6.init();
    await evalJs(p1, `document.querySelector('dialog.assistant-review .assistant-confirm').click();`);
    await waitUntil(
      p1,
      `document.getElementById('receipt-id-display')?.textContent !== 'UNSEALED' && !document.getElementById('view-letter-container').hidden`,
      12000,
      "Receipt sealed and letter rehydrated",
    );
    await delay(250);

    const receiptTargetY = await evalJs(
      p1,
      `(() => {
        const panel = document.getElementById('receipt-panel');
        if (!panel) return 540;
        const panelBottom = panel.getBoundingClientRect().bottom + window.scrollY;
        return Math.max(0, Math.round(panelBottom - 865));
      })()`,
    );

    await seq6.smoothScroll(p1, 0, receiptTargetY, 4, { tag: "scroll_to_receipt", weight: 0.65 });
    await seq6.snap(p1, { tag: "sealed_rehydrated_hold", weight: 5.2 });

    // Click 1-Byte Tamper Test!
    await evalJs(p1, `document.getElementById('btn-tamper-test').click();`);
    await waitUntil(
      p1,
      `document.getElementById('receipt-status-line')?.classList.contains('is-tampered')`,
      8000,
      "Tamper detection state",
    );
    await evalJs(p1, `window.scrollTo(0, ${receiptTargetY})`);
    await delay(150);

    // STRICT ASSERTION: Verify the v1 bug is GONE and badge reads exactly "TAMPER DETECTED"
    const badgeStatusText = await evalJs(
      p1,
      `document.getElementById('live-claimlens-badge')?.shadowRoot?.querySelector('.cl-status')?.textContent?.trim() || ''`,
    );
    if (badgeStatusText !== "TAMPER DETECTED") {
      throw new Error(`Badge tamper assertion FAILED! Expected "TAMPER DETECTED", got "${badgeStatusText}"`);
    }
    console.log(`  [ASSERT OK] <claim-lens-badge> tamper status === "${badgeStatusText}"`);

    await seq6.burst(p1, 4, { gapMs: 40, tag: "tamper_detected", weight: 1.7 });
    sequences[seq6.seqId] = seq6.summary();

    // ------------------------------------------------------------------
    // SEQ 7: Live #assistant 5-Beat 2-Agent Replay right above #agent-app Graph
    // ------------------------------------------------------------------
    const seq7 = new SequenceRecorder(opts.outDir, "seq7_assistant_replay", "Live #assistant 5-Beat 2-Agent Replay + Open Light DOM #agent-app Graph");
    await seq7.init();

    const assistantY = await evalJs(
      p1,
      `(() => {
        const el = document.getElementById('assistant');
        if (!el) return 1100;
        return Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - 64));
      })()`,
    );
    await seq7.smoothScroll(p1, receiptTargetY, assistantY, 4, { tag: "scroll_to_assistant", weight: 0.6 });
    await seq7.snap(p1, { tag: "assistant_ready_graph", weight: 1.8 });

    // Click Replay Recorded 2-Agent Turn (0 Key) -> Beat 1 immediately renders!
    await evalJs(p1, `document.getElementById('btn-replay-2agent').click();`);
    await waitUntil(p1, `(document.getElementById('replay-step-counter')?.textContent || '').includes('1 / 5')`, 6000, "Replay Beat 1");
    await seq7.snap(p1, { tag: "replay_beat_1", weight: 1.8 });

    // Deterministically step Beats 2, 3, 4, 5 via #btn-replay-next
    for (let beat = 2; beat <= 5; beat += 1) {
      await evalJs(p1, `document.getElementById('btn-replay-next').click();`);
      await waitUntil(
        p1,
        `(document.getElementById('replay-step-counter')?.textContent || '').includes('${beat} / 5')`,
        6000,
        `Replay Beat ${beat}`,
      );
      if (beat === 4) {
        await evalJs(p1, `window.scrollTo(0, ${assistantY + 75})`);
      } else if (beat === 5) {
        await evalJs(p1, `window.scrollTo(0, ${assistantY + 150})`);
      }
      await seq7.snap(p1, { tag: `replay_beat_${beat}`, weight: beat === 5 ? 2.4 : 1.7 });
    }

    // Smooth pan down just +80px from Beat 5 (assistantY + 230) so Beats 2-5 sit cleanly right above
    // the COMPLETE Open Light DOM #agent-app agent graph (ClaimLens Assistant + StatutoryRights Desk + Agent Customs)!
    const graphTargetY = assistantY + 230;
    await seq7.smoothScroll(p1, assistantY + 150, graphTargetY, 3, { tag: "pan_to_agent_graph", weight: 0.75 });
    await seq7.snap(p1, { tag: "replay_and_graph_hold", weight: 3.6 });

    const agentAppText = await evalJs(p1, `document.getElementById('agent-app')?.textContent || ''`);
    console.log(
      `  [INFO] #agent-app mounted check -> ClaimLens:${agentAppText.includes("ClaimLens")} StatutoryRights:${agentAppText.includes("StatutoryRights")} AgentCustoms:${agentAppText.includes("Agent Customs") || agentAppText.includes("montbaga")}`,
    );
    sequences[seq7.seqId] = seq7.summary();

    // ------------------------------------------------------------------
    // SEQ 8: Live SDK & Open Light DOM Runtime Capture for Act 4A Right Card
    // ------------------------------------------------------------------
    const seq8 = new SequenceRecorder(opts.outDir, "seq8_sdk_preview", "Live Open Light DOM #agent-app + #sdk-ecosystem Browser ESM Strip");
    await seq8.init();
    await evalJs(p1, `document.getElementById('btn-replay-close').click();`);
    await delay(200);
    await evalJs(p1, `window.scrollTo(0, Math.max(0, document.documentElement.scrollHeight - 900));`);
    await delay(250);
    await seq8.snap(p1, { tag: "sdk_runtime_live", weight: 1.0 });
    sequences[seq8.seqId] = seq8.summary();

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

  const totalFrames = Object.values(sequences).reduce((acc, s) => acc + s.frameCount, 0);
  const manifestPath = path.join(opts.outDir, "manifest.json");
  await writeFile(
    manifestPath,
    `${JSON.stringify(
      {
        version: 2,
        capturedAt: new Date().toISOString(),
        origin1: opts.origin1,
        origin2: opts.origin2,
        auditDate: opts.auditDate,
        totalFrames,
        sequences,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  console.log(`\n[DONE] Captured ${totalFrames} continuous 2x Retina frames across ${Object.keys(sequences).length} sequences -> ${path.relative(ROOT_DIR, manifestPath)}`);
}

main().catch((err) => {
  console.error(`[FAIL] ${err.stack || err.message}`);
  process.exit(1);
});
