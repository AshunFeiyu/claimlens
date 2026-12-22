#!/usr/bin/env node
/**
 * 2x Retina visual QC screenshot + layout/console telemetry runner.
 *
 * Uses Chrome DevTools Protocol over Node 22 built-in WebSocket (zero external npm
 * dependencies, never invokes npx). Spawns local dual-origin vendor serve_site.mjs
 * servers unless --origin1 and --origin2 are provided.
 *
 * Captures 5 2x Retina screenshots into docs/qc-frames/:
 *   1. claimlens-desktop-default.png (1440x900 @ 2x)
 *   2. claimlens-desktop-ipi.png     (1440x900 @ 2x, ?case=us-nsa-er&ipi=1&autorun=1&auditDate=2027-01-12)
 *   3. claimlens-mobile.png          (390x844  @ 2x, mobile emulation)
 *   4. desk-desktop.png              (1440x900 @ 2x)
 *   5. desk-mobile.png               (390x844  @ 2x, mobile emulation)
 *
 * Checks every viewport for horizontal overflow (scrollWidth <= innerWidth) and
 * console/uncaught runtime errors, and guarantees cleanup of Chrome, temp profile,
 * and local servers.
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

const SERVE_SITE_SCRIPT = path.join(
  ROOT_DIR,
  "vendor",
  "agentic-web",
  "skills",
  "agentify-website",
  "scripts",
  "serve_site.mjs",
);
const SITE1_DIR = path.join(ROOT_DIR, "sites", "claimlens");
const SITE2_DIR = path.join(ROOT_DIR, "sites", "statutory-rights-desk");
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, "docs", "qc-frames");

const KNOWN_CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
];

const USAGE = `Usage:
  node scripts/capture-visual-qc.mjs [options]

Options:
  --origin1 <url>         External Origin 1 URL (skips local servers when paired with --origin2)
  --origin2 <url>         External Origin 2 URL (skips local servers when paired with --origin1)
  --port1 <port>          Local Origin 1 port on 127.0.0.1 (default: 8080)
  --port2 <port>          Local Origin 2 port on localhost (default: 8081)
  --out-dir <dir>         Output directory for 2x PNG frames (default: ./docs/qc-frames)
  --chrome <path>         Chrome binary path (default: $CHROME or macOS Google Chrome)
  --wait-ms <ms>          Post-load settle delay in ms (default: 1500)
  --full-page             Capture full scrollable page instead of exact viewport bounds
  --allow-console-errors  Report console errors without failing exit code
  -h, --help              Show this help text and exit 0
`;

function parseArgs(argv) {
  const options = {
    origin1: null,
    origin2: null,
    port1: 8080,
    port2: 8081,
    outDir: DEFAULT_OUT_DIR,
    chrome: null,
    waitMs: 1500,
    fullPage: false,
    allowConsoleErrors: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "--full-page") {
      options.fullPage = true;
    } else if (arg === "--allow-console-errors") {
      options.allowConsoleErrors = true;
    } else if (
      arg === "--origin1" ||
      arg === "--origin2" ||
      arg === "--port1" ||
      arg === "--port2" ||
      arg === "--out-dir" ||
      arg === "--chrome" ||
      arg === "--wait-ms"
    ) {
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("--")) {
        throw new Error(`${arg} requires a value.`);
      }
      if (arg === "--origin1") {
        options.origin1 = val.trim().replace(/\/+$/, "");
      } else if (arg === "--origin2") {
        options.origin2 = val.trim().replace(/\/+$/, "");
      } else if (arg === "--port1") {
        options.port1 = parsePort(arg, val);
      } else if (arg === "--port2") {
        options.port2 = parsePort(arg, val);
      } else if (arg === "--out-dir") {
        options.outDir = path.resolve(val);
      } else if (arg === "--chrome") {
        options.chrome = val;
      } else if (arg === "--wait-ms") {
        const ms = Number(val);
        if (!Number.isInteger(ms) || ms < 0 || ms > 30000) {
          throw new Error(`--wait-ms must be an integer between 0 and 30000, received "${val}".`);
        }
        options.waitMs = ms;
      }
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (Boolean(options.origin1) !== Boolean(options.origin2)) {
    throw new Error("Provide both --origin1 and --origin2 together, or omit both to use local servers.");
  }
  if (!options.origin1 && options.port1 === options.port2) {
    throw new Error(`--port1 and --port2 must differ (both set to ${options.port1}).`);
  }

  return options;
}

function parsePort(flag, value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${flag} must be a valid TCP port (1-65535), received "${value}".`);
  }
  return port;
}

function resolveChromePath(explicit) {
  const candidates = [explicit, process.env.CHROME, ...KNOWN_CHROME_PATHS].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Chrome binary not found. Pass --chrome <path> or set CHROME (checked: ${candidates.join(", ")}).`,
  );
}

class ProcessTracker {
  constructor() {
    this.procs = new Set();
    this.tempDirs = new Set();
    this.cleaned = false;
    this.onSignal = null;
    this.onExit = null;
  }

  installHandlers() {
    this.onSignal = async (signal) => {
      console.error(`\n[signal] Received ${signal}; cleaning up Chrome and local servers...`);
      await this.cleanupAll();
      process.exit(signal === "SIGINT" ? 130 : 143);
    };
    for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
      process.on(sig, this.onSignal);
    }
    this.onExit = () => {
      for (const entry of this.procs) {
        if (!entry.exited) {
          try {
            entry.child.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
      }
    };
    process.on("exit", this.onExit);
  }

  removeHandlers() {
    if (this.onSignal) {
      for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
        process.off(sig, this.onSignal);
      }
    }
    if (this.onExit) {
      process.off("exit", this.onExit);
    }
  }

  track(name, child) {
    const entry = {
      name,
      child,
      exited: false,
      exitCode: null,
      stdout: "",
      stderr: "",
    };
    child.stdout?.on("data", (chunk) => {
      entry.stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk) => {
      entry.stderr += chunk.toString("utf8");
    });
    child.on("exit", (code) => {
      entry.exited = true;
      entry.exitCode = code;
    });
    this.procs.add(entry);
    return entry;
  }

  trackTempDir(dirPath) {
    this.tempDirs.add(dirPath);
  }

  async cleanupAll() {
    if (this.cleaned) {
      return;
    }
    this.cleaned = true;

    const alive = [...this.procs].filter((p) => !p.exited);
    for (const p of alive) {
      try {
        p.child.kill("SIGTERM");
      } catch {
        // ignore
      }
    }

    const deadline = Date.now() + 2500;
    while (Date.now() < deadline && alive.some((p) => !p.exited)) {
      await delay(50);
    }

    for (const p of alive) {
      if (!p.exited) {
        try {
          p.child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
    }

    for (const dirPath of this.tempDirs) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await rm(dirPath, { recursive: true, force: true });
          break;
        } catch {
          await delay(150);
        }
      }
    }
  }
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect(timeoutMs = 15000) {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error(`Timed out connecting CDP WebSocket: ${this.wsUrl}`));
      }, timeoutMs);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener("error", (event) => {
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error (${this.wsUrl}): ${event.message || "connection failed"}`));
      });

      ws.addEventListener("message", (event) => {
        let msg;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (typeof msg.id === "number") {
          const waiter = this.pending.get(msg.id);
          if (waiter) {
            this.pending.delete(msg.id);
            clearTimeout(waiter.timer);
            if (msg.error) {
              waiter.reject(new Error(`CDP ${waiter.method} failed: ${msg.error.message || JSON.stringify(msg.error)}`));
            } else {
              waiter.resolve(msg.result || {});
            }
          }
          return;
        }
        if (typeof msg.method === "string") {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            for (const fn of [...handlers]) {
              fn(msg.params || {});
            }
          }
        }
      });

      ws.addEventListener("close", () => {
        for (const [, waiter] of this.pending) {
          clearTimeout(waiter.timer);
          waiter.reject(new Error(`CDP WebSocket closed before ${waiter.method} replied.`));
        }
        this.pending.clear();
      });
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) {
      this.listeners.set(method, new Set());
    }
    this.listeners.get(method).add(handler);
    return () => this.listeners.get(method)?.delete(handler);
  }

  once(method, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);
      const off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  send(method, params = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`CDP WebSocket is not open for ${method}`));
        return;
      }
      const id = this.nextId;
      this.nextId += 1;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for CDP response to ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }
}

async function waitForHttp200(entry, url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "not ready";
  while (Date.now() < deadline) {
    if (entry.exited) {
      throw new Error(`${entry.name} exited early (code ${entry.exitCode}): ${entry.stderr.trim()}`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.status === 200) {
        return;
      }
      lastError = `HTTP ${res.status}`;
    } catch (error) {
      lastError = error.message;
    }
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${entry.name} at ${url} (${lastError}).`);
}

async function launchChromeCdp(chromePath, tracker) {
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "claimlens-visual-qc-"));
  tracker.trackTempDir(profileDir);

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

  const entry = tracker.track("Chrome CDP", child);

  const browserWsUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools endpoint.\nstderr: ${entry.stderr.slice(-1000)}`));
    }, 20000);

    const checkStderr = () => {
      const match = entry.stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    };

    child.stderr.on("data", checkStderr);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited before DevTools became ready (code ${code}).\nstderr: ${entry.stderr.slice(-1000)}`));
    });
    checkStderr();
  });

  const debugPort = new URL(browserWsUrl).port;
  const browserCdp = new CdpClient(browserWsUrl);
  await browserCdp.connect();

  return { browserCdp, debugPort, chromeEntry: entry };
}

function readPngDimensions(buffer) {
  const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error("Captured screenshot buffer is not a valid PNG.");
  }
  return {
    pixelWidth: buffer.readUInt32BE(16),
    pixelHeight: buffer.readUInt32BE(20),
  };
}

function formatRemoteObject(arg) {
  if (!arg || typeof arg !== "object") {
    return String(arg);
  }
  if (arg.value !== undefined) {
    return typeof arg.value === "string" ? arg.value : JSON.stringify(arg.value);
  }
  if (arg.description) {
    return String(arg.description);
  }
  return arg.type || "unknown";
}

async function captureShot(browserCdp, debugPort, shot, options) {
  const { targetId } = await browserCdp.send("Target.createTarget", { url: "about:blank" });
  const pageWsUrl = `ws://127.0.0.1:${debugPort}/devtools/page/${targetId}`;
  const page = new CdpClient(pageWsUrl);
  const consoleErrors = [];

  try {
    await page.connect();
    await page.send("Page.enable");
    await page.send("Runtime.enable");
    await page.send("Log.enable");

    page.on("Runtime.exceptionThrown", (params) => {
      const details = params.exceptionDetails || {};
      const desc = details.exception?.description || details.text || "Uncaught exception";
      consoleErrors.push(`[exception] ${desc}`);
    });

    page.on("Runtime.consoleAPICalled", (params) => {
      if (params.type === "error") {
        const text = (params.args || []).map(formatRemoteObject).join(" ");
        consoleErrors.push(`[console.error] ${text}`);
      }
    });

    page.on("Log.entryAdded", (params) => {
      const entry = params.entry || {};
      if (entry.level === "error") {
        consoleErrors.push(`[browser.error] ${entry.text || "unknown"} (${entry.url || "page"})`);
      }
    });

    await page.send("Emulation.setDeviceMetricsOverride", {
      width: shot.width,
      height: shot.height,
      deviceScaleFactor: 2,
      mobile: shot.mobile,
      screenWidth: shot.width,
      screenHeight: shot.height,
    });

    if (shot.mobile) {
      await page.send("Emulation.setTouchEmulationEnabled", {
        enabled: true,
        maxTouchPoints: 5,
      });
    }

    const loadedPromise = page.once("Page.loadEventFired", 25000);
    await page.send("Page.navigate", { url: shot.url });
    await loadedPromise;

    // Wait for fonts + two animation frames + configured settle window (for autorun=1 & SVG).
    await page.send("Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return true;
      })()`,
    });
    if (options.waitMs > 0) {
      await delay(options.waitMs);
    }

    const evalRes = await page.send("Runtime.evaluate", {
      returnByValue: true,
      expression: `(() => {
        const docEl = document.documentElement;
        const body = document.body;
        const scrollWidth = Math.max(docEl ? docEl.scrollWidth : 0, body ? body.scrollWidth : 0);
        const innerWidth = window.innerWidth;
        const clientWidth = docEl ? docEl.clientWidth : innerWidth;
        const scrollHeight = Math.max(docEl ? docEl.scrollHeight : 0, body ? body.scrollHeight : 0);
        return {
          title: document.title || "",
          finalUrl: location.href,
          innerWidth,
          clientWidth,
          scrollWidth,
          scrollHeight,
          devicePixelRatio: window.devicePixelRatio,
          overflowX: scrollWidth > innerWidth,
          overflowPx: Math.max(0, scrollWidth - innerWidth),
          domNodeCount: document.querySelectorAll("*").length,
          assistantMounted: Boolean(document.querySelector("#agent-app")),
        };
      })()`,
    });

    const metrics = evalRes.result?.value || {};
    const screenshotRes = await page.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: options.fullPage,
    });

    const pngBuffer = Buffer.from(screenshotRes.data, "base64");
    const { pixelWidth, pixelHeight } = readPngDimensions(pngBuffer);
    const outPath = path.join(options.outDir, shot.file);
    await writeFile(outPath, pngBuffer);

    return {
      file: shot.file,
      outPath,
      url: shot.url,
      viewport: `${shot.width}x${shot.height}`,
      mobile: shot.mobile,
      pixelWidth,
      pixelHeight,
      bytes: pngBuffer.length,
      metrics,
      consoleErrors,
    };
  } finally {
    page.close();
    try {
      await browserCdp.send("Target.closeTarget", { targetId }, 5000);
    } catch {
      // ignore if target already closed
    }
  }
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${error.message}\n`);
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  if (options.help) {
    console.log(USAGE);
    return;
  }

  if (typeof globalThis.WebSocket !== "function") {
    throw new Error("Node 22 built-in globalThis.WebSocket is required.");
  }

  const chromePath = resolveChromePath(options.chrome);
  const useLocalServers = !options.origin1;
  const origin1 = options.origin1 || `http://127.0.0.1:${options.port1}`;
  const origin2 = options.origin2 || `http://localhost:${options.port2}`;

  const shots = [
    {
      file: "claimlens-desktop-default.png",
      url: `${origin1}/`,
      width: 1440,
      height: 900,
      mobile: false,
    },
    {
      file: "claimlens-desktop-ipi.png",
      url: `${origin1}/?case=us-nsa-er&ipi=1&autorun=1&auditDate=2027-01-12`,
      width: 1440,
      height: 900,
      mobile: false,
    },
    {
      file: "claimlens-mobile.png",
      url: `${origin1}/`,
      width: 390,
      height: 844,
      mobile: true,
    },
    {
      file: "desk-desktop.png",
      url: `${origin2}/`,
      width: 1440,
      height: 900,
      mobile: false,
    },
    {
      file: "desk-mobile.png",
      url: `${origin2}/`,
      width: 390,
      height: 844,
      mobile: true,
    },
  ];

  console.log("=== 2x Retina Visual QC Capture (Chrome CDP) ===");
  console.log(`  Origin 1 : ${origin1}`);
  console.log(`  Origin 2 : ${origin2}`);
  console.log(`  Out dir  : ${path.relative(ROOT_DIR, options.outDir)}`);
  console.log(`  Chrome   : ${chromePath}`);

  if (useLocalServers) {
    for (const dir of [SITE1_DIR, SITE2_DIR]) {
      if (!existsSync(path.join(dir, "index.html"))) {
        throw new Error(`Missing index.html in ${path.relative(ROOT_DIR, dir)}. Build sites before visual QC.`);
      }
    }
  }

  await mkdir(options.outDir, { recursive: true });

  const tracker = new ProcessTracker();
  tracker.installHandlers();

  let browserCdp = null;
  const results = [];

  try {
    if (useLocalServers) {
      console.log("\n[servers] Starting local dual-origin serve_site.mjs instances...");
      const srv1 = tracker.track(
        "Origin 1 server",
        spawn(
          process.execPath,
          [SERVE_SITE_SCRIPT, SITE1_DIR, "--host", "127.0.0.1", "--port", String(options.port1), "--open-as", "127.0.0.1"],
          { cwd: ROOT_DIR, stdio: ["ignore", "pipe", "pipe"] },
        ),
      );
      const srv2 = tracker.track(
        "Origin 2 server",
        spawn(
          process.execPath,
          [SERVE_SITE_SCRIPT, SITE2_DIR, "--host", "127.0.0.1", "--port", String(options.port2), "--open-as", "localhost"],
          { cwd: ROOT_DIR, stdio: ["ignore", "pipe", "pipe"] },
        ),
      );
      await Promise.all([
        waitForHttp200(srv1, `${origin1}/`),
        waitForHttp200(srv2, `${origin2}/`),
      ]);
      console.log("  [ready] Both local servers responding HTTP 200.");
    }

    console.log("\n[chrome] Launching headless Chrome with 2x device scale factor...");
    const launched = await launchChromeCdp(chromePath, tracker);
    browserCdp = launched.browserCdp;
    const { debugPort } = launched;

    for (const shot of shots) {
      console.log(`\n[capture] ${shot.file} (${shot.width}x${shot.height}@2x, mobile=${shot.mobile})`);
      console.log(`          ${shot.url}`);
      const res = await captureShot(browserCdp, debugPort, shot, options);
      results.push(res);

      const overflowTag = res.metrics.overflowX ? `OVERFLOW +${res.metrics.overflowPx}px` : "0px overflow";
      const errTag = `${res.consoleErrors.length} console err`;
      console.log(
        `  [saved] ${res.pixelWidth}x${res.pixelHeight}px (${Math.round(res.bytes / 1024)} KB) | dpr=${res.metrics.devicePixelRatio} | ${overflowTag} | dom=${res.metrics.domNodeCount} | #agent-app=${res.metrics.assistantMounted} | ${errTag}`,
      );
      for (const errLine of res.consoleErrors) {
        console.error(`    [ERR] ${errLine}`);
      }
    }

    try {
      await browserCdp.send("Browser.close", {}, 3000);
    } catch {
      // fallback to SIGTERM in cleanupAll
    }
  } finally {
    browserCdp?.close();
    await tracker.cleanupAll();
    tracker.removeHandlers();
    console.log("\n[cleanup] Chrome, temporary profile, and local servers cleaned up.");
  }

  const reportPath = path.join(options.outDir, "qc-report.json");
  await writeFile(
    reportPath,
    `${JSON.stringify({ capturedAt: new Date().toISOString(), origin1, origin2, shots: results }, null, 2)}\n`,
    "utf8",
  );

  const failures = [];
  for (const r of results) {
    if (r.metrics.overflowX) {
      failures.push(`${r.file}: horizontal overflow detected (scrollWidth=${r.metrics.scrollWidth} > innerWidth=${r.metrics.innerWidth})`);
    }
    if (!options.allowConsoleErrors && r.consoleErrors.length > 0) {
      failures.push(`${r.file}: ${r.consoleErrors.length} console/runtime error(s)`);
    }
    if (r.metrics.devicePixelRatio < 2) {
      failures.push(`${r.file}: expected 2x Retina DPR, observed ${r.metrics.devicePixelRatio}`);
    }
  }

  console.log(`\n=== Visual QC Summary (${path.relative(ROOT_DIR, reportPath)}) ===`);
  if (failures.length > 0) {
    for (const f of failures) {
      console.error(`  [FAIL] ${f}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(`  [PASSED] Captured ${results.length}/5 2x Retina frames with 0 horizontal overflow and 0 console errors.`);
}

try {
  await main();
} catch (error) {
  console.error(`\n[capture-visual-qc ERROR] ${error.message}`);
  process.exitCode = 1;
}
