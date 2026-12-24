#!/usr/bin/env node
/**
 * ClaimLens + StatutoryRights Desk — V3 Silky-Smooth High-FPS Live Browser Capture (Chrome CDP Screencast)
 *
 * Drives REAL continuous interactive workflows on both independent HTTPS origins using macOS Chrome
 * over Node 22 built-in WebSocket (zero external npm dependencies) via Chrome CDP `Page.startScreencast`
 * (`format: "jpeg"`, `quality: 94`, `maxWidth: 2560`, `maxHeight: 1600`, `everyNthFrame: 1`).
 *
 * Features:
 * - Immediate `Page.screencastFrameAck` before async JPEG disk write (sustains 25-55 real compositor fps).
 * - Non-intrusive recording-only top-layer (`popover="manual"`) Obsidian vector cursor + smooth click ripples.
 * - Real `requestAnimationFrame` cubic-eased smooth scrolling (`800-1200ms`) & continuous slider dragging (`45 -> 112`).
 * - Exact monotonic `tMs` millisecond timestamps per frame in `manifest.json` (version 3) aligned 1:1 with `timeline.json`.
 *
 * Usage:
 *   node video/capture_live_frames.mjs \
 *     --origin1 https://claimlens-web.github.io \
 *     --origin2 https://statutory-rights-desk.github.io \
 *     [--out-dir video/build/frames_v3] \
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
const DEFAULT_OUT_DIR = path.join(SCRIPT_DIR, "build", "frames_v3");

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

function parseJpegDimensions(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { width: 2560, height: 1600 };
  }
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 7 <= buf.length) {
        return {
          height: buf.readUInt16BE(offset + 3),
          width: buf.readUInt16BE(offset + 5),
        };
      }
    }
    if (segLen < 2) break;
    offset += segLen;
  }
  return { width: 2560, height: 1600 };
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
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "claimlens-video-v3-cdp-"));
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

async function openTab(browserCdp, debugPort, { newWindow = false } = {}) {
  const { targetId } = await browserCdp.send("Target.createTarget", {
    url: "about:blank",
    ...(newWindow ? { newWindow: true, width: 1440, height: 900 } : {}),
  });
  const page = new CdpClient(`ws://127.0.0.1:${debugPort}/devtools/page/${targetId}`);
  await page.connect();
  await page.send("Page.enable");
  await page.send("Runtime.enable");
  await enforceViewport(page);
  return { targetId, page };
}

async function enforceViewport(page) {
  await page.send("Emulation.clearDeviceMetricsOverride").catch(() => {});
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 2,
    mobile: false,
    screenWidth: 1440,
    screenHeight: 900,
  });
  const dims = await evalJs(page, `({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio })`);
  if (dims.w !== 1440 || dims.h !== 900) {
    throw new Error(`Viewport enforcement failed: expected 1440x900, got ${dims.w}x${dims.h}`);
  }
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
    await delay(60);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/**
 * Injects a temporary non-intrusive recording-only cursor + ripple + smooth scroll/drag rig
 * into a top-layer `popover="manual"` element (renders cleanly even above open `.showModal()` `<dialog>`s)
 * without touching any production site files or DOM logic.
 */
const STUDIO_OVERLAY_INSTALL_JS = `(() => {
  if (window.__clStudio) return true;

  const style = document.createElement('style');
  style.id = '__cl-studio-style';
  style.textContent = \`
    #__cl-studio-layer {
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      background: transparent !important;
      overflow: hidden !important;
      pointer-events: none !important;
      z-index: 2147483647 !important;
      box-shadow: none !important;
      outline: none !important;
    }
    #__cl-studio-layer::backdrop {
      display: none !important;
      background: transparent !important;
    }
    #__cl-studio-cursor {
      position: fixed;
      left: 0;
      top: 0;
      width: 28px;
      height: 28px;
      margin-left: -4px;
      margin-top: -3px;
      pointer-events: none;
      will-change: transform, opacity;
      transform-origin: 4px 3px;
      filter: drop-shadow(0 3px 7px rgba(0, 0, 0, 0.72));
      opacity: 0;
    }
    #__cl-studio-drag-halo {
      position: fixed;
      left: 0;
      top: 0;
      width: 30px;
      height: 30px;
      margin-left: -15px;
      margin-top: -15px;
      border-radius: 999px;
      border: 2px solid #FFB020;
      background: rgba(255, 176, 32, 0.14);
      box-shadow: 0 0 18px rgba(255, 176, 32, 0.45);
      pointer-events: none;
      opacity: 0;
      will-change: transform, opacity;
    }
    .__cl-studio-ripple {
      position: fixed;
      left: 0;
      top: 0;
      width: 44px;
      height: 44px;
      margin-left: -22px;
      margin-top: -22px;
      border-radius: 999px;
      pointer-events: none;
      will-change: transform, opacity;
      box-sizing: border-box;
    }
  \`;
  document.head.appendChild(style);

  const layer = document.createElement('div');
  layer.id = '__cl-studio-layer';
  try { layer.setAttribute('popover', 'manual'); } catch {}

  const dragHalo = document.createElement('div');
  dragHalo.id = '__cl-studio-drag-halo';
  layer.appendChild(dragHalo);

  const cursorEl = document.createElement('div');
  cursorEl.id = '__cl-studio-cursor';
  cursorEl.innerHTML = \`
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M5.2 3.2L22.5 14.4L14.5 16.0L18.2 23.4L15.1 24.9L11.4 17.5L5.2 22.3V3.2Z"
            fill="#070B12" stroke="#F8FAFC" stroke-width="1.85" stroke-linejoin="round"/>
      <path d="M7.0 6.2L19.0 13.9L12.9 15.1L16.0 21.3L14.9 21.9L11.7 15.6L7.0 19.3V6.2Z"
            fill="#10E89F" fill-opacity="0.16"/>
    </svg>
  \`;
  layer.appendChild(cursorEl);
  document.documentElement.appendChild(layer);

  function promoteTopLayer() {
    try {
      if (typeof layer.showPopover === 'function') {
        try { layer.hidePopover(); } catch {}
        layer.showPopover();
      }
    } catch {}
  }
  promoteTopLayer();

  let cx = 720;
  let cy = 480;
  let cScale = 1;
  let cOpacity = 0;

  function applyCursor() {
    cursorEl.style.transform = \`translate3d(\${cx.toFixed(2)}px, \${cy.toFixed(2)}px, 0) scale(\${cScale.toFixed(3)})\`;
    cursorEl.style.opacity = cOpacity.toFixed(3);
    dragHalo.style.transform = \`translate3d(\${cx.toFixed(2)}px, \${cy.toFixed(2)}px, 0)\`;
  }
  applyCursor();

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function setPos(x, y, opacity = null) {
    cx = x;
    cy = y;
    if (opacity !== null) cOpacity = opacity;
    applyCursor();
  }

  function fadeOpacity(targetOpacity, durationMs = 220) {
    const startOp = cOpacity;
    const start = performance.now();
    return new Promise((resolve) => {
      function step(now) {
        const t = Math.min(1, (now - start) / Math.max(1, durationMs));
        cOpacity = startOp + (targetOpacity - startOp) * easeInOutCubic(t);
        applyCursor();
        if (t < 1) requestAnimationFrame(step);
        else resolve(true);
      }
      requestAnimationFrame(step);
    });
  }

  function moveTo(tx, ty, durationMs = 700) {
    promoteTopLayer();
    const sx = cx;
    const sy = cy;
    const startOp = cOpacity;
    const start = performance.now();
    // Gentle organic arc so glides look human rather than robotic straight lines
    const dist = Math.hypot(tx - sx, ty - sy);
    const arc = Math.min(26, dist * 0.06) * (tx >= sx ? -1 : 1);
    const mx = (sx + tx) / 2;
    const my = (sy + ty) / 2 + arc;
    return new Promise((resolve) => {
      function step(now) {
        const t = Math.min(1, (now - start) / Math.max(1, durationMs));
        const e = easeInOutCubic(t);
        const omt = 1 - e;
        cx = omt * omt * sx + 2 * omt * e * mx + e * e * tx;
        cy = omt * omt * sy + 2 * omt * e * my + e * e * ty;
        if (startOp < 0.99) {
          cOpacity = startOp + (1 - startOp) * Math.min(1, t * 3.5);
        }
        applyCursor();
        if (t < 1) requestAnimationFrame(step);
        else resolve({ x: cx, y: cy });
      }
      requestAnimationFrame(step);
    });
  }

  function selectorPoint(selector, dx = 0, dy = 0) {
    const el = document.querySelector(selector);
    if (!el) throw new Error('Selector not found for cursor: ' + selector);
    const r = el.getBoundingClientRect();
    return {
      el,
      x: Math.max(12, Math.min(window.innerWidth - 12, r.left + r.width * 0.5 + dx)),
      y: Math.max(12, Math.min(window.innerHeight - 12, r.top + r.height * 0.5 + dy)),
      rect: r,
    };
  }

  function spawnRipple(x, y, color = '#10E89F', durationMs = 420) {
    promoteTopLayer();
    const el = document.createElement('div');
    el.className = '__cl-studio-ripple';
    el.style.border = \`2.5px solid \${color}\`;
    el.style.boxShadow = \`0 0 18px \${color}\`;
    el.style.background = \`\${color}22\`;
    layer.appendChild(el);
    const start = performance.now();
    function step(now) {
      const t = Math.min(1, (now - start) / durationMs);
      const e = easeOutCubic(t);
      const sc = 0.22 + 1.55 * e;
      el.style.transform = \`translate3d(\${x.toFixed(2)}px, \${y.toFixed(2)}px, 0) scale(\${sc.toFixed(3)})\`;
      el.style.opacity = (0.95 * (1 - t)).toFixed(3);
      if (t < 1) requestAnimationFrame(step);
      else el.remove();
    }
    requestAnimationFrame(step);
  }

  async function moveToSelector(selector, durationMs = 700, dx = 0, dy = 0) {
    const pt = selectorPoint(selector, dx, dy);
    return moveTo(pt.x, pt.y, durationMs);
  }

  async function clickSelector(selector, { color = '#10E89F', moveMs = 700, preMs = 95, dx = 0, dy = 0, blurAfter = false } = {}) {
    const pt = selectorPoint(selector, dx, dy);
    if (moveMs > 0) await moveTo(pt.x, pt.y, moveMs);
    if (preMs > 0) await new Promise((r) => setTimeout(r, preMs));
    // Re-sample in case layout shifted slightly
    const ptNow = selectorPoint(selector, dx, dy);
    cx = ptNow.x;
    cy = ptNow.y;
    // Press animation
    await new Promise((resolve) => {
      const s0 = performance.now();
      function down(now) {
        const t = Math.min(1, (now - s0) / 85);
        cScale = 1 - 0.16 * easeOutCubic(t);
        applyCursor();
        if (t < 1) requestAnimationFrame(down); else resolve();
      }
      requestAnimationFrame(down);
    });
    spawnRipple(cx, cy, color, 420);
    ptNow.el.click();
    if (blurAfter) {
      try { document.activeElement?.blur?.(); } catch {}
    }
    promoteTopLayer();
    // Release animation
    await new Promise((resolve) => {
      const s0 = performance.now();
      function up(now) {
        const t = Math.min(1, (now - s0) / 110);
        cScale = 0.84 + 0.16 * easeOutCubic(t);
        applyCursor();
        if (t < 1) requestAnimationFrame(up); else resolve();
      }
      requestAnimationFrame(up);
    });
    return true;
  }

  function smoothScrollTo(targetY, durationMs = 1000) {
    const startY = window.scrollY;
    const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const clampedTarget = Math.max(0, Math.min(maxY, targetY));
    const start = performance.now();
    return new Promise((resolve) => {
      function step(now) {
        const t = Math.min(1, (now - start) / Math.max(1, durationMs));
        const y = startY + (clampedTarget - startY) * easeInOutCubic(t);
        window.scrollTo(0, y);
        if (t < 1) requestAnimationFrame(step);
        else {
          window.scrollTo(0, clampedTarget);
          resolve(clampedTarget);
        }
      }
      requestAnimationFrame(step);
    });
  }

  function sliderThumbPoint(slider, value, cachedRect = null) {
    const r = cachedRect || slider.getBoundingClientRect();
    const min = Number(slider.min || 0);
    const max = Number(slider.max || 100);
    const frac = (value - min) / Math.max(1, max - min);
    return {
      x: r.left + 9 + frac * Math.max(1, r.width - 18),
      y: r.top + r.height * 0.5,
    };
  }

  async function dragSlider(selector, fromVal, toVal, durationMs = 4400) {
    const fnEnter = performance.now();
    const slider = document.querySelector(selector);
    if (!slider) throw new Error('Slider not found: ' + selector);
    const sliderRect = slider.getBoundingClientRect();
    const p0 = sliderThumbPoint(slider, fromVal, sliderRect);
    await moveTo(p0.x, p0.y, 680);

    // Grip halo on
    dragHalo.style.borderColor = '#FFB020';
    dragHalo.style.background = 'rgba(255, 176, 32, 0.16)';
    dragHalo.style.boxShadow = '0 0 18px rgba(255, 176, 32, 0.5)';
    dragHalo.style.opacity = '1';
    cScale = 0.90;
    applyCursor();
    await new Promise((r) => setTimeout(r, 140));

    const marks = [];
    let lastDay = fromVal;
    let clearedTriggered = false;
    const start = performance.now();
    const prepMs = Math.round(start - fnEnter);
    marks.push({ dtMs: 0, day: fromVal });

    await new Promise((resolve) => {
      function step(now) {
        const t = Math.min(1, (now - start) / Math.max(1, durationMs));
        // Smooth S-curve blended with linear so every day 45..112 progresses evenly without rushing day 90
        const sCurve = 0.5 - 0.5 * Math.cos(Math.PI * t);
        const eased = 0.55 * sCurve + 0.45 * t;
        const val = fromVal + (toVal - fromVal) * eased;
        const pt = sliderThumbPoint(slider, val, sliderRect);
        cx = pt.x;
        cy = pt.y;
        applyCursor();

        const day = Math.round(val);
        if (day !== lastDay) {
          lastDay = day;
          slider.value = String(day);
          slider.dispatchEvent(new Event('input', { bubbles: true }));
          marks.push({ dtMs: Math.round(now - start), day });
          if (day >= 90 && !clearedTriggered) {
            clearedTriggered = true;
            dragHalo.style.borderColor = '#10E89F';
            dragHalo.style.background = 'rgba(16, 232, 159, 0.18)';
            dragHalo.style.boxShadow = '0 0 22px rgba(16, 232, 159, 0.65)';
            spawnRipple(cx, cy, '#10E89F', 500);
          }
        }
        if (t < 1) requestAnimationFrame(step);
        else resolve();
      }
      requestAnimationFrame(step);
    });

    if (lastDay !== toVal) {
      slider.value = String(toVal);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      marks.push({ dtMs: durationMs, day: toVal });
    }
    spawnRipple(cx, cy, '#10E89F', 420);
    cScale = 1.0;
    dragHalo.style.opacity = '0';
    applyCursor();
    return { prepMs, marks };
  }

  function nudgeRepaint() {
    // Forces 1 clean compositor frame without visible change so screencast emits tMs=0 immediately
    layer.dataset.tick = String((Number(layer.dataset.tick || '0') + 1) % 100000);
    cursorEl.style.transform = \`translate3d(\${cx.toFixed(2)}px, \${(cy + 0.01).toFixed(2)}px, 0) scale(\${cScale.toFixed(3)})\`;
    return new Promise((r) => requestAnimationFrame(() => {
      applyCursor();
      requestAnimationFrame(() => r(true));
    }));
  }

  window.__clStudio = {
    promoteTopLayer,
    setPos,
    fadeOpacity,
    moveTo,
    moveToSelector,
    clickSelector,
    smoothScrollTo,
    dragSlider,
    spawnRipple,
    nudgeRepaint,
  };
  return true;
})()`;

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
  await evalJs(page, STUDIO_OVERLAY_INSTALL_JS);
}

/**
 * High-FPS Chrome CDP `Page.startScreencast` sequence recorder.
 * Always calls `Page.screencastFrameAck` synchronously before async JPEG disk write.
 */
class ScreencastRecorder {
  constructor(rootOutDir, seqId, label, { minFrameGapMs = 26, quality = 94, maxWidth = 2560, maxHeight = 1600 } = {}) {
    this.seqId = seqId;
    this.label = label;
    this.dir = path.join(rootOutDir, seqId);
    this.minFrameGapMs = minFrameGapMs;
    this.quality = quality;
    this.maxWidth = maxWidth;
    this.maxHeight = maxHeight;

    this.frames = [];
    this.writePromises = [];
    this.index = 0;
    this.active = false;
    this.currentTag = "init";
    this.offHandler = null;
    this.startWallMs = 0;
    this.startMonoMs = null;
    this.lastSavedTMs = -9999;
    this.rawReceived = 0;
    this.firstFrameResolve = null;
  }

  setTag(tag) {
    this.currentTag = tag;
  }

  elapsedMs() {
    if (!this.startWallMs) return 0;
    return performance.now() - this.startWallMs;
  }

  async holdUntil(targetMs) {
    const remaining = targetMs - this.elapsedMs();
    if (remaining > 15) {
      await delay(Math.round(remaining));
    }
  }

  async start(page, initialTag = "init") {
    await rm(this.dir, { recursive: true, force: true });
    await mkdir(this.dir, { recursive: true });
    this.currentTag = initialTag;
    this.active = true;
    this.startWallMs = performance.now();
    this.startMonoMs = null;
    this.lastSavedTMs = -9999;
    this.rawReceived = 0;

    const firstFrameP = new Promise((resolve) => {
      this.firstFrameResolve = resolve;
    });

    this.offHandler = page.on("Page.screencastFrame", (params) => {
      // CRITICAL: Immediately ACK before any decoding or disk write so Chrome keeps streaming at 30-55fps!
      page.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch(() => {});
      if (!this.active) return;

      this.rawReceived += 1;
      const monoSec = params.metadata?.monotonicTimestamp ?? params.metadata?.timestamp;
      const nowMonoMs = typeof monoSec === "number" ? monoSec * 1000.0 : performance.now();

      if (this.startMonoMs === null) {
        this.startMonoMs = nowMonoMs;
        this.startWallMs = performance.now();
        if (this.firstFrameResolve) {
          const fn = this.firstFrameResolve;
          this.firstFrameResolve = null;
          fn();
        }
      }

      const tMs = Math.max(0, Math.round((nowMonoMs - this.startMonoMs) * 10) / 10);
      // Persist frame 0 unconditionally, and subsequent frames at up to ~35fps (26ms floor)
      if (this.frames.length > 0 && tMs - this.lastSavedTMs < this.minFrameGapMs) {
        return;
      }
      this.lastSavedTMs = tMs;

      const idx = this.index++;
      const fname = `f_${String(idx).padStart(4, "0")}.jpg`;
      const relPath = `${this.seqId}/${fname}`;
      const tagAtFrame = this.currentTag;
      const buf = Buffer.from(params.data, "base64");
      const { width, height } = parseJpegDimensions(buf);

      this.frames.push({
        file: relPath,
        width,
        height,
        bytes: buf.length,
        tMs,
        tag: tagAtFrame,
      });

      this.writePromises.push(writeFile(path.join(this.dir, fname), buf));
    });

    await page.send("Page.startScreencast", {
      format: "jpeg",
      quality: this.quality,
      maxWidth: this.maxWidth,
      maxHeight: this.maxHeight,
      everyNthFrame: 1,
    });

    // Guarantee initial tMs=0 frame arrives promptly
    await evalJs(page, `window.__clStudio?.nudgeRepaint?.()`).catch(() => {});
    await Promise.race([firstFrameP, delay(600)]);
  }

  /**
   * Re-stamps frames captured during an in-browser rAF animation (e.g., slider drag 45..112)
   * using exact browser performance marks so top HUD telemetry stays 100% frame-accurate.
   */
  stampRangeFromMarks(rangeStartMs, marks, tagPrefix = "day_") {
    if (!marks || marks.length === 0) return;
    for (const f of this.frames) {
      if (f.tMs < rangeStartMs) continue;
      const rel = f.tMs - rangeStartMs;
      let chosen = marks[0];
      for (const m of marks) {
        if (m.dtMs <= rel) chosen = m;
        else break;
      }
      f.tag = `${tagPrefix}${chosen.day}`;
    }
  }

  async stop(page, finalDurationTargetMs = null) {
    if (finalDurationTargetMs !== null) {
      await this.holdUntil(finalDurationTargetMs);
    }
    // Capture one crisp closing frame before stopping
    await evalJs(page, `window.__clStudio?.nudgeRepaint?.()`).catch(() => {});
    await delay(50);

    const wallDurationMs = Math.round(this.elapsedMs());
    this.active = false;
    await page.send("Page.stopScreencast").catch(() => {});
    if (this.offHandler) {
      this.offHandler();
      this.offHandler = null;
    }
    await Promise.all(this.writePromises);

    this.frames.sort((a, b) => a.tMs - b.tMs);
    const lastTMs = this.frames.length ? this.frames[this.frames.length - 1].tMs : 0;
    const durationMs = Math.max(wallDurationMs, Math.round(lastTMs));

    // Compute active-motion effective FPS (excluding deliberate static reading holds > 150ms)
    let activeTimeMs = 0;
    let activeFrames = 0;
    for (let i = 1; i < this.frames.length; i += 1) {
      const dt = this.frames[i].tMs - this.frames[i - 1].tMs;
      if (dt > 0 && dt <= 150) {
        activeTimeMs += dt;
        activeFrames += 1;
      }
    }
    const activeFps = activeTimeMs > 0 ? Math.round((activeFrames / (activeTimeMs / 1000)) * 10) / 10 : 0;
    const avgFps = durationMs > 0 ? Math.round((this.frames.length / (durationMs / 1000)) * 10) / 10 : 0;
    const mb = (this.frames.reduce((acc, f) => acc + f.bytes, 0) / (1024 * 1024)).toFixed(1);

    const dimStr = this.frames.length ? `${this.frames[0].width}x${this.frames[0].height}` : "0x0";
    if (this.frames.length && (this.frames[0].width !== this.maxWidth || this.frames[0].height !== this.maxHeight)) {
      throw new Error(`Screencast resolution mismatch in ${this.seqId}: got ${dimStr}, expected ${this.maxWidth}x${this.maxHeight}`);
    }

    console.log(
      `  [SEQ] ${this.seqId.padEnd(23)} ${String(this.frames.length).padStart(4)} frames (raw ${String(this.rawReceived).padStart(4)}) | ` +
        `${dimStr} | ${(durationMs / 1000).toFixed(2)}s | avg ${String(avgFps).padStart(4)} fps | active ${String(activeFps).padStart(4)} fps | ${mb} MB — ${this.label}`,
    );

    return {
      id: this.seqId,
      label: this.label,
      durationMs,
      frameCount: this.frames.length,
      rawReceivedFrames: this.rawReceived,
      avgFps,
      activeFps,
      frames: this.frames,
    };
  }
}

async function captureSingleStill(rootOutDir, seqId, label, page, tag) {
  const dir = path.join(rootOutDir, seqId);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await evalJs(page, `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  const res = await page.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
  });
  const buf = Buffer.from(res.data, "base64");
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const fname = "f_0000.png";
  const relPath = `${seqId}/${fname}`;
  await writeFile(path.join(dir, fname), buf);
  console.log(`  [SEQ] ${seqId.padEnd(23)}    1 still  (${width}x${height}, ${Math.round(buf.length / 1024)} KB) — ${label}`);
  return {
    id: seqId,
    label,
    durationMs: 1000,
    frameCount: 1,
    rawReceivedFrames: 1,
    avgFps: 1,
    activeFps: 1,
    frames: [{ file: relPath, width, height, bytes: buf.length, tMs: 0, tag }],
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chromePath = resolveChromePath(opts.chrome);
  await mkdir(opts.outDir, { recursive: true });

  console.log("=== ClaimLens V3 Silky-Smooth High-FPS CDP Screencast Capture ===");
  console.log(`  Origin 1   : ${opts.origin1}`);
  console.log(`  Origin 2   : ${opts.origin2}`);
  console.log(`  Audit Date : ${opts.auditDate}`);
  console.log(`  Screencast : JPEG q=94, 2560x1600, everyNthFrame=1 (ack-first async disk write)`);
  console.log(`  Out Dir    : ${path.relative(ROOT_DIR, opts.outDir)}\n`);

  const chrome = await launchChrome(chromePath);
  const sequences = {};

  try {
    // ------------------------------------------------------------------
    // TAB 1: Origin 1 (ClaimLens) live high-FPS interactions
    // ------------------------------------------------------------------
    const tab1 = await openTab(chrome.browserCdp, chrome.debugPort);
    const p1 = tab1.page;

    const base1 = `${opts.origin1}/?case=us-nsa-er&auditDate=${encodeURIComponent(opts.auditDate)}`;
    await navigateAndSettle(p1, base1, 1800);
    await waitUntil(p1, `document.querySelector('#kpi-amount')?.textContent?.includes('12,330')`, 12000, "Case 1 ready");
    await waitUntil(p1, `Boolean(window.__nsweb?.engine?.onActionConfirm)`, 15000, "Origin 1 runtime boot").catch(() => {});
    await waitUntil(
      p1,
      `(document.querySelector('#agent-app')?.textContent || '').includes('StatutoryRights')`,
      12000,
      "Agent graph mounted",
    ).catch(() => {});

    // ------------------------------------------------------------------
    // SEQ 0 (target 9,232ms): Cold Open — Live IPI Shockwave & Airlock Halt
    // ------------------------------------------------------------------
    const seq0 = new ScreencastRecorder(opts.outDir, "seq0_cold_open", "Live IPI Arm + Run Airlock Shockwave (0 -> 1)");
    await evalJs(p1, `window.scrollTo(0, 0); window.__clStudio.setPos(760, 560, 0);`);
    await delay(120);
    await seq0.start(p1, "baseline");

    await delay(320);
    // Smooth pointer glide to #btn-toggle-ipi & real click -> crimson packet + shockwave + 0->1
    await evalJs(p1, `window.__clStudio.moveToSelector('#btn-toggle-ipi', 750)`);
    seq0.setTag("ipi_arm_wave");
    await evalJs(p1, `window.__clStudio.clickSelector('#btn-toggle-ipi', { color: '#FF2E54', moveMs: 0, preMs: 90 })`);

    const ipiChipText = await evalJs(p1, `document.getElementById('chip-ipi-blocked')?.textContent || ''`);
    if (!ipiChipText.includes("1")) {
      throw new Error(`Expected IPI Quarantined: 1 after arming IPI, got: ${ipiChipText}`);
    }

    // Watch full ~2.4s live crimson shockwave + quarantine sink + clean emerald packet travel!
    await evalJs(p1, `window.__clStudio.moveTo(420, 390, 900)`);
    await seq0.holdUntil(3800);

    // Glide to #btn-run-airlock and fire explicit second shockwave right as Cue 2 starts (~4.6s)
    await evalJs(p1, `window.__clStudio.moveToSelector('#btn-run-airlock', 680)`);
    seq0.setTag("run_airlock_wave");
    await evalJs(p1, `window.__clStudio.clickSelector('#btn-run-airlock', { color: '#10E89F', moveMs: 0, preMs: 85 })`);

    // Gently clear pointer out of center while shockwave + title card finish cleanly
    await evalJs(p1, `window.__clStudio.moveTo(220, 290, 650)`);
    await evalJs(p1, `window.__clStudio.fadeOpacity(0, 350)`);
    await seq0.holdUntil(6500);
    seq0.setTag("ipi_settled");
    sequences[seq0.seqId] = await seq0.stop(p1, 9232);

    // ------------------------------------------------------------------
    // SEQ 1 (target 12,124ms): Reversible X-Ray Diff ($12,330) -> Custom Paste ($9,000 -> $5,300)
    // ------------------------------------------------------------------
    const seq1 = new ScreencastRecorder(opts.outDir, "seq1_diff_and_custom", "Case 1 Diff ($12,330) -> Custom Paste ($9,000 -> $5,300)");
    await evalJs(p1, `document.getElementById('btn-toggle-ipi').click();`);
    await delay(420);
    await evalJs(p1, `window.scrollTo(0, 0); window.__clStudio.setPos(580, 440, 0);`);
    await delay(120);
    await seq1.start(p1, "clean_top");

    await delay(380);
    // Real continuous rAF cubic-eased scroll down to Raw vs Redacted X-Ray Diff
    seq1.setTag("scroll_to_diff");
    await evalJs(p1, `window.__clStudio.smoothScrollTo(355, 1150)`);
    seq1.setTag("diff_hold_1");
    await evalJs(p1, `window.__clStudio.fadeOpacity(1, 200)`);
    await evalJs(p1, `window.__clStudio.moveTo(480, 610, 750)`);
    await seq1.holdUntil(3350);

    // Click Custom Paste tab + smooth scroll back up to y=145 so KPI $12,330->$5,300 & Custom Paste are BOTH framed!
    await evalJs(p1, `window.__clStudio.clickSelector('[data-diff-tab="paste"]', { color: '#00E5FF', moveMs: 650, preMs: 90 })`);
    seq1.setTag("frame_paste");
    await evalJs(p1, `window.__clStudio.smoothScrollTo(145, 950)`);
    seq1.setTag("paste_empty");

    // Glide to Load Sample Custom EOB ($9,000) & click right as Cue 4 (~6,300ms) begins!
    await evalJs(p1, `window.__clStudio.moveToSelector('#btn-load-sample-custom', 720)`);
    await seq1.holdUntil(6150);
    seq1.setTag("custom_recompute_5300");
    await evalJs(p1, `window.__clStudio.clickSelector('#btn-load-sample-custom', { color: '#10E89F', moveMs: 0, preMs: 85 })`);

    const customKpi = await evalJs(p1, `document.querySelector('#kpi-amount')?.textContent?.trim() || ''`);
    if (!customKpi.includes("5,300")) {
      throw new Error(`Expected Custom EOB KPI $5,300.00, got: ${customKpi}`);
    }

    // Drift pointer toward right-side recomputed $5,300 KPI so viewer tracks live math transition!
    await evalJs(p1, `window.__clStudio.moveTo(1060, 290, 850)`);
    await seq1.holdUntil(8700);

    // Switch back to Raw vs Redacted diff showing Jane Doe -> [PATIENT_1] + $5,300.00!
    await evalJs(p1, `window.__clStudio.clickSelector('[data-diff-tab="diff"]', { color: '#10E89F', moveMs: 650, preMs: 85 })`);
    seq1.setTag("custom_diff_5300");
    await evalJs(p1, `window.__clStudio.moveTo(480, 620, 600)`);
    await evalJs(p1, `window.__clStudio.fadeOpacity(0, 320)`);
    sequences[seq1.seqId] = await seq1.stop(p1, 12124);

    // ------------------------------------------------------------------
    // SEQ 2 (target 10,912ms): Case 3 China Waiting-Period Slider (45 -> 112 smooth rAF drag!)
    // ------------------------------------------------------------------
    const seq2 = new ScreencastRecorder(opts.outDir, "seq2_case3_slider", "Case 3 Slider Smooth rAF Drag 45 -> 90 -> 112 (¥38,000)");
    await evalJs(p1, `window.scrollTo(0, 0); document.querySelector('[data-case-id="cn-nfra-short-term"]').click();`);
    await waitUntil(p1, `!document.getElementById('policy-slider-wrap').hidden`, 8000, "Case 3 slider visible");
    await evalJs(
      p1,
      `(() => {
        const s = document.getElementById('policy-day-slider');
        s.value = '45';
        s.dispatchEvent(new Event('input', { bubbles: true }));
        window.__clStudio.setPos(580, 360, 0);
      })()`,
    );
    await delay(280);
    await seq2.start(p1, "day_45");

    await delay(350);
    // Drag #policy-day-slider continuously across EVERY integer day 45..112 over 4,400ms via rAF!
    const callStartMs = seq2.elapsedMs();
    const sliderRes = await evalJs(p1, `window.__clStudio.dragSlider('#policy-day-slider', 45, 112, 4400)`);
    seq2.stampRangeFromMarks(callStartMs + sliderRes.prepMs, sliderRes.marks, "day_");
    seq2.setTag("day_112");

    const cnKpi = await evalJs(p1, `document.querySelector('#kpi-amount')?.textContent?.trim() || ''`);
    if (!cnKpi.includes("38,000")) {
      throw new Error(`Expected Case 3 Day 112 KPI ¥38,000.00, got: ${cnKpi}`);
    }

    // Glide gracefully toward ¥38,000.00 KPI & Article 17 / banned renewal findings, then fade cursor cleanly
    await evalJs(p1, `window.__clStudio.moveTo(1060, 310, 900)`);
    await evalJs(p1, `window.__clStudio.fadeOpacity(0, 360)`);
    sequences[seq2.seqId] = await seq2.stop(p1, 10912);

    // ------------------------------------------------------------------
    // SEQ 3 (target 9,496ms): Helios Amber Cross-Origin Consent Checkpoint
    // ------------------------------------------------------------------
    const seq3 = new ScreencastRecorder(opts.outDir, "seq3_consent_gate", "Helios Amber Consent Card inspecting zero-PII JSON");
    await evalJs(p1, `window.scrollTo(0, 0); document.querySelector('[data-case-id="us-nsa-er"]').click();`);
    await waitUntil(p1, `document.querySelector('#kpi-amount')?.textContent?.includes('12,330')`, 8000, "Back to Case 1");
    await evalJs(p1, `window.__clStudio.setPos(680, 420, 0);`);
    await delay(260);
    await seq3.start(p1, "pre_consent");

    await delay(280);
    await evalJs(p1, `window.__clStudio.clickSelector('#btn-query-peer', { color: '#FFB020', moveMs: 720, preMs: 90, blurAfter: true })`);
    await waitUntil(p1, `document.getElementById('peer-consent-dialog')?.open === true`, 8000, "Consent dialog open");
    seq3.setTag("consent_halo_pulse");
    await evalJs(p1, `document.activeElement?.blur?.(); window.__clStudio.promoteTopLayer();`);

    await seq3.holdUntil(4400);
    // Smoothly inspect the exact zero-PII JSON payload box right as Cue 8 plays
    await evalJs(p1, `window.__clStudio.moveToSelector('#consent-payload-pre', 950, -90, -25)`);
    await evalJs(p1, `window.__clStudio.moveToSelector('#consent-payload-pre', 950, 95, 25)`);
    // Rest cleanly near #btn-consent-approve ready for Scene 5!
    await evalJs(p1, `window.__clStudio.moveToSelector('#btn-consent-approve', 750, 0, 0)`);
    sequences[seq3.seqId] = await seq3.stop(p1, 9496);

    // ------------------------------------------------------------------
    // SEQ 4 (target 10,312ms): Live Origin 2 (StatutoryRights Desk) + Zero-PII Rejection Test
    // ------------------------------------------------------------------
    const seq4 = new ScreencastRecorder(opts.outDir, "seq4_origin2_desk", "Live Origin 2 Console -> Zero-PII Rejection Test (0 B Echoed)");
    const tab2 = await openTab(chrome.browserCdp, chrome.debugPort, { newWindow: true });
    const p2 = tab2.page;
    await navigateAndSettle(p2, `${opts.origin2}/?auditDate=${encodeURIComponent(opts.auditDate)}`, 1500);
    await waitUntil(
      p2,
      `document.querySelectorAll('#rule-list .rule-row').length >= 4 && !(document.getElementById('prov-sha')?.textContent || '').includes('computing')`,
      12000,
      "Origin 2 rules & SHA loaded",
    );
    await evalJs(p2, `window.scrollTo(0, 0); window.__clStudio.setPos(680, 340, 0);`);
    await delay(120);
    await seq4.start(p2, "origin2_top");

    await delay(850);
    seq4.setTag("origin2_scroll");
    await evalJs(p2, `window.__clStudio.smoothScrollTo(210, 1050)`);

    // Live jurisdiction filter US-FED -> ALL
    await evalJs(p2, `window.__clStudio.clickSelector('[data-jurisdiction-pill="US-FED"]', { color: '#00E5FF', moveMs: 650, preMs: 85 })`);
    seq4.setTag("origin2_us_filter");
    await delay(420);
    await evalJs(p2, `window.__clStudio.clickSelector('[data-jurisdiction-pill="ALL"]', { color: '#00E5FF', moveMs: 520, preMs: 85 })`);
    seq4.setTag("origin2_all_filter");

    // Glide to Zero-PII Rejection Test button and click right as Cue 10 (~5,100ms) begins!
    await evalJs(p2, `window.__clStudio.moveToSelector('#btn-pii-probe', 720)`);
    await seq4.holdUntil(5100);
    await evalJs(p2, `window.__clStudio.clickSelector('#btn-pii-probe', { color: '#FF2E54', moveMs: 0, preMs: 85 })`);
    await waitUntil(p2, `!document.getElementById('probe-alert').hidden`, 8000, "Origin 2 PII rejection alert");
    const blockedCount = await evalJs(p2, `document.getElementById('stat-blocked')?.textContent?.trim() || ''`);
    if (blockedCount !== "1") {
      throw new Error(`Expected Origin 2 stat-blocked === '1', got: ${blockedCount}`);
    }
    seq4.setTag("origin2_pii_rejected");

    // Move cursor cleanly to rejection banner then fade so 0 B Echoed alert + trace are unobstructed
    await evalJs(p2, `window.__clStudio.moveTo(520, 490, 700)`);
    await evalJs(p2, `window.__clStudio.fadeOpacity(0, 350)`);
    sequences[seq4.seqId] = await seq4.stop(p2, 10312);

    p2.close();
    await chrome.browserCdp.send("Target.closeTarget", { targetId: tab2.targetId }).catch(() => {});
    await chrome.browserCdp.send("Target.activateTarget", { targetId: tab1.targetId }).catch(() => {});
    await delay(180);
    // CRITICAL: Re-enforce exact 1440x900@2x device metrics on tab1 so screencast stays locked at 2560x1600!
    await enforceViewport(p1);
    await delay(120);

    // ------------------------------------------------------------------
    // SEQ 5 (target 9,232ms): Approve Consent -> Live Origin 2 RPC Beam -> Version-Locked Review Dialog
    // ------------------------------------------------------------------
    const seq5 = new ScreencastRecorder(opts.outDir, "seq5_peer_rpc_review", "Approve Consent -> Live Origin 2 RPC Beam -> Review Dialog");
    await evalJs(p1, `window.__clStudio.promoteTopLayer(); window.__clStudio.fadeOpacity(1, 1);`);
    await seq5.start(p1, "consent_approving");

    await delay(140);
    await evalJs(p1, `window.__clStudio.clickSelector('#btn-consent-approve', { color: '#10E89F', moveMs: 220, preMs: 65 })`);
    seq5.setTag("rpc_inflight");

    // Continuously screencast during live cross-origin Origin 2 RPC round-trip & cyan beam!
    await waitUntil(
      p1,
      `!document.getElementById('peer-result-box').hidden && document.getElementById('peer-result-box').textContent.includes('ORIGIN 2')`,
      22000,
      "Live Origin 2 peer RPC response",
    );
    seq5.setTag("peer_beam_verified");

    // Watch cyan beam finish & smoothly scroll down to frame #peer-result-box
    await delay(320);
    await evalJs(p1, `window.__clStudio.smoothScrollTo(145, 580)`);
    await evalJs(p1, `window.__clStudio.moveTo(1140, 740, 380)`);
    await seq5.holdUntil(4200);

    // Smooth scroll back up to top command bar & open 3-Layer Version-Locked Review Dialog!
    await evalJs(p1, `window.__clStudio.smoothScrollTo(0, 520)`);
    await evalJs(p1, `window.__clStudio.clickSelector('#btn-issue-receipt', { color: '#10E89F', moveMs: 420, preMs: 70, blurAfter: true })`);
    await waitUntil(p1, `Boolean(document.querySelector('dialog.assistant-review[open]'))`, 10000, "Assistant review dialog");
    seq5.setTag("review_dialog_open");
    await evalJs(p1, `document.activeElement?.blur?.(); window.__clStudio.promoteTopLayer();`);

    // Smoothly rest pointer near Confirm button ready for Scene 6
    await evalJs(p1, `window.__clStudio.moveToSelector('dialog.assistant-review .assistant-confirm', 480)`);
    sequences[seq5.seqId] = await seq5.stop(p1, 9232);

    // ------------------------------------------------------------------
    // SEQ 6 (target 10,908ms): Seal 4 SHA-256 Hashes + Local Rehydration -> 1-Byte Tamper Test
    // ------------------------------------------------------------------
    const seq6 = new ScreencastRecorder(opts.outDir, "seq6_seal_tamper", "Sealed 4-Seg SHA-256 + Rehydrated Letter -> 1-Byte Tamper Test (TAMPER DETECTED)");
    await evalJs(p1, `window.__clStudio.promoteTopLayer();`);
    await seq6.start(p1, "sealed_rehydrated");

    await delay(280);
    await evalJs(p1, `window.__clStudio.clickSelector('dialog.assistant-review .assistant-confirm', { color: '#10E89F', moveMs: 360, preMs: 85 })`);
    await waitUntil(
      p1,
      `document.getElementById('receipt-id-display')?.textContent !== 'UNSEALED' && !document.getElementById('view-letter-container').hidden`,
      12000,
      "Receipt sealed and letter rehydrated",
    );
    await delay(200);

    const receiptTargetY = await evalJs(
      p1,
      `(() => {
        const panel = document.getElementById('receipt-panel');
        if (!panel) return 540;
        const panelBottom = panel.getBoundingClientRect().bottom + window.scrollY;
        return Math.max(0, Math.round(panelBottom - 865));
      })()`,
    );

    // Smooth rAF scroll down to frame both Rehydrated Letter (left) and 4-Segment SHA-256 Receipt + Live Badge (right)!
    await evalJs(p1, `window.__clStudio.smoothScrollTo(${receiptTargetY}, 1150)`);
    await evalJs(p1, `window.__clStudio.moveTo(460, 420, 800)`);
    await seq6.holdUntil(5750);

    // Glide to Tamper 1-Byte Test button & click right as Cue 14 (~6,700ms) starts!
    await evalJs(p1, `window.__clStudio.moveToSelector('#btn-tamper-test', 780)`);
    await seq6.holdUntil(6650);
    await evalJs(p1, `window.__clStudio.clickSelector('#btn-tamper-test', { color: '#FF2E54', moveMs: 0, preMs: 85 })`);
    await waitUntil(
      p1,
      `document.getElementById('receipt-status-line')?.classList.contains('is-tampered')`,
      8000,
      "Tamper detection state",
    );

    // STRICT ASSERTION: Verify live <claim-lens-badge> reads exactly "TAMPER DETECTED"
    const badgeStatusText = await evalJs(
      p1,
      `document.getElementById('live-claimlens-badge')?.shadowRoot?.querySelector('.cl-status')?.textContent?.trim() || ''`,
    );
    if (badgeStatusText !== "TAMPER DETECTED") {
      throw new Error(`Badge tamper assertion FAILED! Expected "TAMPER DETECTED", got "${badgeStatusText}"`);
    }
    console.log(`  [ASSERT OK] <claim-lens-badge> tamper status === "${badgeStatusText}"`);
    seq6.setTag("tamper_detected");

    // Gently clear pointer off the crimson tamper banner & live badge so judges read it crystal-clearly
    await evalJs(p1, `window.__clStudio.moveTo(860, 620, 650)`);
    await evalJs(p1, `window.__clStudio.fadeOpacity(0, 350)`);
    sequences[seq6.seqId] = await seq6.stop(p1, 10908);

    // ------------------------------------------------------------------
    // SEQ 7 (target 10,956ms): Live #assistant 5-Beat 2-Agent Replay + Open Light DOM #agent-app Graph
    // ------------------------------------------------------------------
    const seq7 = new ScreencastRecorder(opts.outDir, "seq7_assistant_replay", "Live #assistant 5-Beat 2-Agent Replay + Open Light DOM #agent-app Graph");
    const assistantY = await evalJs(
      p1,
      `(() => {
        const el = document.getElementById('assistant');
        if (!el) return 1100;
        return Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - 64));
      })()`,
    );

    await seq7.start(p1, "assistant_ready");
    // Smooth rAF scroll down from receipt panel into #assistant
    await evalJs(p1, `window.__clStudio.smoothScrollTo(${assistantY}, 1100)`);
    await evalJs(p1, `window.__clStudio.fadeOpacity(1, 180)`);

    // Click Replay Recorded 2-Agent Turn (0 Key) -> Beat 1 immediately animates in and auto-plays Beats 2..5 every 1.1s!
    await evalJs(p1, `window.__clStudio.clickSelector('#btn-replay-2agent', { color: '#10E89F', moveMs: 650, preMs: 85 })`);
    await waitUntil(p1, `(document.getElementById('replay-step-counter')?.textContent || '').includes('1 / 5')`, 6000, "Replay Beat 1");
    seq7.setTag("replay_beat_1");

    // Watch live 5-beat auto-replay unfold smoothly while gently guiding eye & scrolling to frame the full #agent-app graph!
    await evalJs(p1, `window.__clStudio.moveTo(540, 290, 750)`);
    await waitUntil(p1, `document.querySelectorAll('#replay-beats-list .replay-beat').length >= 2`, 6000, "Replay Beat 2");
    seq7.setTag("replay_beat_2");

    await waitUntil(p1, `document.querySelectorAll('#replay-beats-list .replay-beat').length >= 3`, 6000, "Replay Beat 3");
    seq7.setTag("replay_beat_3");
    await evalJs(p1, `window.__clStudio.moveTo(560, 410, 700)`);

    await waitUntil(p1, `document.querySelectorAll('#replay-beats-list .replay-beat').length >= 4`, 6000, "Replay Beat 4");
    seq7.setTag("replay_beat_4");
    await evalJs(p1, `window.__clStudio.smoothScrollTo(${assistantY + 75}, 560)`);

    await waitUntil(p1, `document.querySelectorAll('#replay-beats-list .replay-beat').length >= 5`, 6000, "Replay Beat 5");
    seq7.setTag("replay_beat_5");
    // Smoothly pan down to assistantY + 230 so Beats 2-5 sit cleanly right above the COMPLETE #agent-app multi-agent graph!
    await evalJs(p1, `window.__clStudio.smoothScrollTo(${assistantY + 230}, 1050)`);
    seq7.setTag("replay_and_graph_hold");

    // Highlight the right-hand "AGENTS WORKING FOR YOU" graph (StatutoryRights Desk + Agent Customs), then fade cursor cleanly
    await evalJs(p1, `window.__clStudio.moveTo(1140, 725, 850)`);
    await evalJs(p1, `window.__clStudio.fadeOpacity(0, 380)`);

    const agentAppText = await evalJs(p1, `document.getElementById('agent-app')?.textContent || ''`);
    console.log(
      `  [INFO] #agent-app mounted check -> ClaimLens:${agentAppText.includes("ClaimLens")} StatutoryRights:${agentAppText.includes("StatutoryRights")} AgentCustoms:${agentAppText.includes("Agent Customs") || agentAppText.includes("montbaga")}`,
    );
    sequences[seq7.seqId] = await seq7.stop(p1, 10956);

    // ------------------------------------------------------------------
    // SEQ 8: Crisp 2x Live SDK & Open Light DOM Runtime Capture for Act 4A Right Card
    // ------------------------------------------------------------------
    await evalJs(p1, `document.getElementById('btn-replay-close').click(); window.__clStudio.fadeOpacity(0, 1);`);
    await delay(200);
    await evalJs(p1, `window.scrollTo(0, Math.max(0, document.documentElement.scrollHeight - 900));`);
    await delay(260);
    sequences.seq8_sdk_preview = await captureSingleStill(
      opts.outDir,
      "seq8_sdk_preview",
      "Live Open Light DOM #agent-app + #sdk-ecosystem Browser ESM Strip",
      p1,
      "sdk_runtime_live",
    );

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
        version: 3,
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
  console.log(`\n[DONE] Captured ${totalFrames} continuous high-FPS live Chrome frames across ${Object.keys(sequences).length} sequences -> ${path.relative(ROOT_DIR, manifestPath)}`);
}

main().catch((err) => {
  console.error(`[FAIL] ${err.stack || err.message}`);
  process.exit(1);
});
