#!/usr/bin/env node
/**
 * Deterministically renders Obsidian Telemetry brand assets at 2x Retina via local Chrome:
 *   - video/assets/brand-512.png  (512x512 exact from video/assets/logo.svg)
 *   - video/assets/cover-16x9.png (1920x1080 exact hardware-grade Obsidian Telemetry cover card)
 *
 * Strictly zero external npm dependencies; uses macOS Google Chrome headless.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.join(SCRIPT_DIR, "assets");
const LOGO_SVG_PATH = path.join(ASSETS_DIR, "logo.svg");
const BRAND_PNG_PATH = path.join(ASSETS_DIR, "brand-512.png");
const COVER_PNG_PATH = path.join(ASSETS_DIR, "cover-16x9.png");
const COVER_1440P_PNG_PATH = path.join(ASSETS_DIR, "cover-16x9-1440p.png");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function readPngDims(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`Invalid PNG generated at ${filePath}`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

function renderHtmlToPng({ html, widthCss, heightCss, dpr, outPath, tmpDir, name }) {
  const htmlPath = path.join(tmpDir, `${name}.html`);
  writeFileSync(htmlPath, html, "utf8");
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      `--force-device-scale-factor=${dpr}`,
      `--window-size=${widthCss},${heightCss}`,
      "--virtual-time-budget=2500",
      `--screenshot=${outPath}`,
      `file://${htmlPath}`,
    ],
    { stdio: "pipe" },
  );
  return readPngDims(outPath);
}

function buildLogoHtml(logoSvg) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 256px; height: 256px; overflow: hidden; background: #05070B; }
  svg { display: block; width: 256px; height: 256px; }
</style>
</head>
<body>${logoSvg}</body>
</html>`;
}

function buildCoverHtml(logoSvg, scale = 1) {
  const outW = Math.round(960 * scale);
  const outH = Math.round(540 * scale);
  // Rendered at outW x outH CSS px with DPR=2 => crisp 1920x1080 (scale=1) or 2560x1440 (scale=4/3) PNG.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${outW}px;
    height: ${outH}px;
    overflow: hidden;
    background: #05070B;
    color: #F4F8FC;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Avenir Next", "Helvetica Neue", sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  .canvas {
    position: relative;
    width: 960px;
    height: 540px;
    transform: scale(${scale});
    transform-origin: top left;
    padding: 40px 44px 34px 44px;
    display: grid;
    grid-template-columns: 392px 1fr;
    gap: 32px;
    align-items: center;
    background:
      radial-gradient(circle at 18% 24%, rgba(16, 232, 159, 0.075), transparent 46%),
      radial-gradient(circle at 86% 28%, rgba(0, 229, 255, 0.065), transparent 44%),
      radial-gradient(circle, rgba(148, 179, 214, 0.06) 1px, transparent 1px) 0 0 / 22px 22px,
      #05070B;
  }

  .frame-top-hairline {
    position: absolute;
    top: 0; left: 44px; right: 44px;
    height: 1px;
    background: linear-gradient(90deg, rgba(16,232,159,0.45), rgba(148,179,214,0.12) 48%, rgba(0,229,255,0.45));
  }

  /* Left editorial column */
  .col-left {
    display: flex;
    flex-direction: column;
    gap: 18px;
    z-index: 2;
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .brand-emblem {
    width: 44px;
    height: 44px;
    border-radius: 10px;
    overflow: hidden;
    flex-shrink: 0;
    box-shadow: 0 0 0 1px rgba(16, 232, 159, 0.28);
  }
  .brand-emblem svg { width: 44px; height: 44px; display: block; }

  .kicker {
    font-family: "SF Mono", ui-monospace, Menlo, monospace;
    font-size: 9.5px;
    letter-spacing: 0.13em;
    text-transform: uppercase;
    color: #10E89F;
    line-height: 1.45;
  }
  .kicker span {
    display: block;
    color: #94A6BC;
    letter-spacing: 0.08em;
  }

  .hero-title {
    font-size: 52px;
    font-weight: 700;
    letter-spacing: -0.04em;
    line-height: 1.0;
    color: #F4F8FC;
  }

  .hero-sub {
    font-size: 14.5px;
    line-height: 1.52;
    color: #94A6BC;
    max-width: 365px;
  }
  .hero-sub strong {
    color: #F4F8FC;
    font-weight: 600;
  }

  .kpi-strip {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    padding-top: 14px;
    border-top: 1px solid rgba(148, 179, 214, 0.14);
  }

  .kpi-cell {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .kpi-val {
    font-family: "SF Mono", ui-monospace, Menlo, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #F4F8FC;
  }
  .kpi-val.emerald { color: #10E89F; }
  .kpi-val.cyan { color: #00E5FF; }

  .kpi-lbl {
    font-size: 10px;
    color: #7E92AA;
    line-height: 1.3;
  }

  .origin-footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 12px;
    border-top: 1px solid rgba(148, 179, 214, 0.12);
    font-family: "SF Mono", ui-monospace, Menlo, monospace;
    font-size: 10px;
  }

  .origin-row {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #C7D6E6;
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .dot.emerald { background: #10E89F; box-shadow: 0 0 8px rgba(16, 232, 159, 0.7); }
  .dot.cyan { background: #00E5FF; box-shadow: 0 0 8px rgba(0, 229, 255, 0.7); }

  .origin-tag {
    color: #6B7E96;
    font-size: 9px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    width: 54px;
  }

  /* Right architectural hardware schematic */
  .col-right {
    position: relative;
    z-index: 2;
    background: linear-gradient(180deg, rgba(16, 23, 35, 0.88) 0%, rgba(11, 16, 24, 0.94) 100%);
    border: 1px solid rgba(148, 179, 214, 0.18);
    border-top-color: rgba(210, 232, 255, 0.28);
    border-radius: 14px;
    padding: 18px 18px 14px 18px;
    box-shadow: 0 24px 56px rgba(0, 0, 0, 0.6);
  }

  .card-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 10px;
    padding-bottom: 10px;
    border-bottom: 1px solid rgba(148, 179, 214, 0.12);
    font-family: "SF Mono", ui-monospace, Menlo, monospace;
    font-size: 9.5px;
    letter-spacing: 0.08em;
    color: #94A6BC;
    text-transform: uppercase;
  }

  .card-head-accent {
    color: #10E89F;
  }

  .arch-svg {
    display: block;
    width: 100%;
    height: auto;
  }

  .card-foot {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid rgba(148, 179, 214, 0.12);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-family: "SF Mono", ui-monospace, Menlo, monospace;
    font-size: 9px;
    color: #94A6BC;
  }

  .foot-pill {
    padding: 4px 10px;
    border-radius: 5px;
    background: rgba(5, 7, 11, 0.72);
    border: 1px solid rgba(148, 179, 214, 0.16);
    color: #D7E4F2;
    white-space: nowrap;
  }
  .foot-pill.emerald {
    border-color: rgba(16, 232, 159, 0.35);
    color: #10E89F;
  }
  .foot-pill.cyan {
    border-color: rgba(0, 229, 255, 0.35);
    color: #00E5FF;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="frame-top-hairline"></div>

    <div class="col-left">
      <div class="brand-row">
        <div class="brand-emblem">${logoSvg}</div>
        <div class="kicker">
          OPEN AGENTIC WEB · MVP 0.3
          <span>DUAL-ORIGIN ZERO-PII ARCHITECTURE</span>
        </div>
      </div>

      <h1 class="hero-title">ClaimLens</h1>

      <p class="hero-sub">
        <strong>Privacy-first medical claim denial &amp; EOB airlock.</strong>
        Browser-local reversible PII vault, bilingual IPI firewall, deterministic US &amp; China statutory math, and live cross-origin peer verification.
      </p>

      <div class="kpi-strip">
        <div class="kpi-cell">
          <span class="kpi-val emerald">0 B</span>
          <span class="kpi-lbl">Raw PII Outbound</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-val cyan">PR #336</span>
          <span class="kpi-lbl">Directory Merged</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-val">74 / 74</span>
          <span class="kpi-lbl">Tests · 0 WARN CI</span>
        </div>
      </div>

      <div class="origin-footer">
        <div class="origin-row">
          <span class="dot emerald"></span>
          <span class="origin-tag">ORIGIN 1</span>
          <span>https://claimlens-web.github.io</span>
        </div>
        <div class="origin-row">
          <span class="dot cyan"></span>
          <span class="origin-tag">ORIGIN 2</span>
          <span>https://statutory-rights-desk.github.io</span>
        </div>
      </div>
    </div>

    <div class="col-right">
      <div class="card-head">
        <span>DUAL-ORIGIN TELEMETRY SCHEMATIC</span>
        <span class="card-head-accent">LOCAL VAULT ⇄ ZERO-PII BRIDGE</span>
      </div>

      <svg class="arch-svg" viewBox="0 0 460 336" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <filter id="covGlowE" filterUnits="userSpaceOnUse" x="0" y="0" width="460" height="336">
            <feGaussianBlur stdDeviation="3" result="b"/>
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
          <filter id="covGlowC" filterUnits="userSpaceOnUse" x="0" y="0" width="460" height="336">
            <feGaussianBlur stdDeviation="3" result="b"/>
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
          <filter id="covGlowR" filterUnits="userSpaceOnUse" x="0" y="0" width="460" height="336">
            <feGaussianBlur stdDeviation="3" result="b"/>
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
          <linearGradient id="beamEC" x1="216" y1="148" x2="288" y2="108" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FFB020"/>
            <stop offset="48%" stop-color="#10E89F"/>
            <stop offset="100%" stop-color="#00E5FF"/>
          </linearGradient>
        </defs>

        <!-- Zone divider -->
        <line x1="268" y1="8" x2="268" y2="328" stroke="#94B3D6" stroke-opacity="0.22" stroke-width="1" stroke-dasharray="4 4"/>
        <text x="10" y="20" fill="#687B92" font-family="SF Mono, Menlo, monospace" font-size="8.2" letter-spacing="0.07em">LOCAL BROWSER TAB · RAW PII LOCKED</text>
        <text x="280" y="20" fill="#00E5FF" fill-opacity="0.86" font-family="SF Mono, Menlo, monospace" font-size="8.2" letter-spacing="0.07em">ORIGIN 2 · ZERO-PII</text>

        <!-- Conduits -->
        <path d="M 114 86 V 114" stroke="#10E89F" stroke-width="2" filter="url(#covGlowE)"/>
        <path d="M 58 182 V 210" stroke="#FF2E54" stroke-width="1.8" stroke-dasharray="3 3" filter="url(#covGlowR)"/>
        <path d="M 176 182 V 210" stroke="#10E89F" stroke-width="1.8" filter="url(#covGlowE)"/>
        <path d="M 218 148 H 232" stroke="#FFB020" stroke-width="2"/>
        <path d="M 258 148 C 270 148, 272 110, 286 110" stroke="url(#beamEC)" stroke-width="2.2" filter="url(#covGlowC)"/>
        <path d="M 286 132 C 266 132, 260 236, 238 236" stroke="#10E89F" stroke-opacity="0.52" stroke-width="1.4" stroke-dasharray="4 4"/>

        <!-- Node 1: Raw EOB Intake -->
        <rect x="10" y="34" width="228" height="52" rx="9" fill="#0B1018" stroke="rgba(148,179,214,0.22)" stroke-width="1"/>
        <rect x="20" y="34" width="208" height="1.5" fill="#10E89F" fill-opacity="0.65"/>
        <text x="22" y="55" fill="#F4F8FC" font-size="11.2" font-weight="600">1. Raw EOB / Denial Document</text>
        <text x="22" y="73" fill="#94A6BC" font-family="SF Mono, Menlo, monospace" font-size="8.4">SSN · Policy ID · MRN (Tab Memory)</text>

        <!-- Node 2: Reversible PII Airlock + IPI Firewall -->
        <rect x="10" y="114" width="208" height="68" rx="9" fill="#0D1622" stroke="#10E89F" stroke-opacity="0.68" stroke-width="1.3"/>
        <text x="22" y="136" fill="#10E89F" font-size="11.2" font-weight="700">2. Reversible PII Airlock</text>
        <text x="22" y="153" fill="#D2E2F2" font-family="SF Mono, Menlo, monospace" font-size="8.4">9-Tier Redact · EN/ZH IPI FW</text>
        <text x="22" y="169" fill="#94A6BC" font-family="SF Mono, Menlo, monospace" font-size="8.2">[PATIENT_1] · 0 B Raw PII Out</text>

        <!-- Consent Gate Badge on Boundary -->
        <rect x="232" y="134" width="26" height="28" rx="6" fill="#1B150A" stroke="#FFB020" stroke-width="1.3"/>
        <circle cx="245" cy="148" r="4.2" fill="#FFB020"/>
        <text x="227" y="174" fill="#FFB020" font-family="SF Mono, Menlo, monospace" font-size="7.2" letter-spacing="0.04em">CONSENT</text>

        <!-- Node 2b: IPI Quarantine Sink -->
        <rect x="10" y="210" width="98" height="54" rx="8" fill="#160B10" stroke="#FF2E54" stroke-opacity="0.62" stroke-width="1.1"/>
        <text x="20" y="231" fill="#FF6B85" font-size="10" font-weight="600">IPI Quarantine</text>
        <text x="20" y="248" fill="#C98A97" font-family="SF Mono, Menlo, monospace" font-size="8.1">HTML / RLO Held</text>

        <!-- Node 3: Deterministic Math -->
        <rect x="118" y="210" width="120" height="54" rx="8" fill="#0B1018" stroke="rgba(16,232,159,0.42)" stroke-width="1.1"/>
        <text x="128" y="231" fill="#F4F8FC" font-size="10" font-weight="600">3. Policy Math</text>
        <text x="128" y="248" fill="#10E89F" font-family="SF Mono, Menlo, monospace" font-size="8.2">$12,330 · ¥38,000</text>

        <!-- Node 4: Local SHA-256 + Rehydrate Bar -->
        <rect x="10" y="278" width="228" height="44" rx="8" fill="#0B1018" stroke="rgba(148,179,214,0.22)" stroke-width="1"/>
        <text x="22" y="297" fill="#F4F8FC" font-size="10.4" font-weight="600">4. SHA-256 Chain + rehydrate()</text>
        <text x="22" y="313" fill="#94A6BC" font-family="SF Mono, Menlo, monospace" font-size="8.1">h0→h1→h2→h3 · Local Appeal Letter</text>

        <!-- Origin 2 Node: StatutoryRights Desk -->
        <rect x="286" y="54" width="164" height="128" rx="10" fill="#08151D" stroke="#00E5FF" stroke-opacity="0.72" stroke-width="1.3"/>
        <rect x="296" y="54" width="144" height="2" fill="#00E5FF"/>
        <text x="298" y="77" fill="#00E5FF" font-family="SF Mono, Menlo, monospace" font-size="8.2" letter-spacing="0.07em">INDEPENDENT ORIGIN 2</text>
        <text x="298" y="97" fill="#F4F8FC" font-size="12.2" font-weight="700">StatutoryRights Desk</text>
        <text x="298" y="116" fill="#A5C3D6" font-family="SF Mono, Menlo, monospace" font-size="8.2">ERISA · ACA 72h / 180d</text>
        <text x="298" y="131" fill="#A5C3D6" font-family="SF Mono, Menlo, monospace" font-size="8.2">NSA 45 CFR § 149.110</text>
        <text x="298" y="146" fill="#A5C3D6" font-family="SF Mono, Menlo, monospace" font-size="8.2">HIPAA · 银保监〔2021〕7号</text>
        <rect x="298" y="156" width="140" height="17" rx="4" fill="rgba(0,229,255,0.12)" stroke="rgba(0,229,255,0.32)" stroke-width="0.8"/>
        <text x="307" y="168" fill="#00E5FF" font-family="SF Mono, Menlo, monospace" font-size="8">callerOrigins: ["*"]</text>

        <!-- Direct BYOK / Otari Node -->
        <rect x="286" y="204" width="164" height="118" rx="10" fill="#0B1018" stroke="rgba(148,179,214,0.22)" stroke-width="1"/>
        <text x="298" y="226" fill="#94A6BC" font-family="SF Mono, Menlo, monospace" font-size="8.2" letter-spacing="0.07em">OPTIONAL DIRECT BYOK</text>
        <text x="298" y="246" fill="#F4F8FC" font-size="11.5" font-weight="600">Mozilla Otari / LLM</text>
        <text x="298" y="265" fill="#94A6BC" font-family="SF Mono, Menlo, monospace" font-size="8.2">0 Backend Key Relay</text>
        <text x="298" y="280" fill="#94A6BC" font-family="SF Mono, Menlo, monospace" font-size="8.2">Redacted Prompts Only</text>
        <rect x="298" y="292" width="140" height="18" rx="4" fill="rgba(16,232,159,0.10)" stroke="rgba(16,232,159,0.3)" stroke-width="0.8"/>
        <text x="307" y="304" fill="#10E89F" font-family="SF Mono, Menlo, monospace" font-size="8">Zero Key Relay Guard</text>
      </svg>

      <div class="card-foot">
        <span class="foot-pill emerald">@claimlens/pii-airlock</span>
        <span class="foot-pill">&lt;claim-lens-badge&gt;</span>
        <span class="foot-pill cyan">check_site.mjs PASS</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function main() {
  if (!existsSync(CHROME)) {
    throw new Error(`Chrome not found at ${CHROME}`);
  }
  mkdirSync(ASSETS_DIR, { recursive: true });
  const logoSvg = readFileSync(LOGO_SVG_PATH, "utf8");
  const tmpDir = path.join(os.tmpdir(), `claimlens-brand-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });

  try {
    const brand = renderHtmlToPng({
      html: buildLogoHtml(logoSvg),
      widthCss: 256,
      heightCss: 256,
      dpr: 2,
      outPath: BRAND_PNG_PATH,
      tmpDir,
      name: "logo",
    });
    console.log(`[OK] brand-512.png  : ${brand.width}x${brand.height} (${Math.round(brand.bytes / 1024)} KB)`);

    const cover = renderHtmlToPng({
      html: buildCoverHtml(logoSvg, 1),
      widthCss: 960,
      heightCss: 540,
      dpr: 2,
      outPath: COVER_PNG_PATH,
      tmpDir,
      name: "cover",
    });
    console.log(`[OK] cover-16x9.png       : ${cover.width}x${cover.height} (${Math.round(cover.bytes / 1024)} KB)`);

    const cover1440 = renderHtmlToPng({
      html: buildCoverHtml(logoSvg, 4 / 3),
      widthCss: 1280,
      heightCss: 720,
      dpr: 2,
      outPath: COVER_1440P_PNG_PATH,
      tmpDir,
      name: "cover1440",
    });
    console.log(`[OK] cover-16x9-1440p.png : ${cover1440.width}x${cover1440.height} (${Math.round(cover1440.bytes / 1024)} KB)`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
