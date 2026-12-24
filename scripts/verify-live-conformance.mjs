#!/usr/bin/env node
/**
 * Live HTTPS dual-origin conformance & HTTP header verifier for
 * ClaimLens (Origin 1) + StatutoryRights Desk (Origin 2).
 *
 * 1. Resolves ORIGIN_1_URL & ORIGIN_2_URL from CLI args / env / deploy.config.json.
 * 2. Audits HTTP 200, CORS Access-Control-Allow-Origin: *, absence of X-Frame-Options
 *    and restrictive CSP frame-ancestors on /bridge/*, and JS Content-Type on
 *    /bridge/bridge-actions.js across both origins.
 * 3. Runs check_partner.mjs (3 directions, strictly validating our own Origin 1 &
 *    Origin 2 partner endpoints; external 3rd-party peers are never hard-gated) +
 *    check_site.mjs (both origins; defaults to --scripted-only, supports --live-model
 *    when CONFORMANCE_OTARI_API_KEY or another CONFORMANCE_*_API_KEY is set).
 * 4. Saves JSON reports to docs/conformance-live-origin1.json and
 *    docs/conformance-live-origin2.json.
 *
 * Pure Node 22 ESM, zero external npm dependencies, never invokes npx.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");

const DEFAULT_CONFIG_PATH = path.join(ROOT_DIR, "deploy.config.json");
const CHECK_PARTNER_SCRIPT = path.join(
  ROOT_DIR,
  "vendor",
  "agentic-web",
  "skills",
  "agentify-website",
  "scripts",
  "check_partner.mjs",
);
const CHECK_SITE_SCRIPT = path.join(
  ROOT_DIR,
  "vendor",
  "agentic-web",
  "conformance",
  "check_site.mjs",
);

const REPORT1_PATH = path.join(ROOT_DIR, "docs", "conformance-live-origin1.json");
const REPORT2_PATH = path.join(ROOT_DIR, "docs", "conformance-live-origin2.json");

const CALLER_ORIGIN = "https://caller.example";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

const KNOWN_CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
];

// Exact env var table matching vendor/agentic-web/conformance/key_vault.mjs (KeyVault.PROVIDERS).
// Note: when manifest.llm_router.base_url targets https://api.otari.ai/api/v1, KeyVault.planPath()
// and neededKey() select provider "otari" first, so live P2 page.model execution specifically
// requires CONFORMANCE_OTARI_API_KEY (other provider keys alone leave P2 skipped as no-key-set).
const LIVE_KEY_ENV_VARS = [
  "CONFORMANCE_OTARI_API_KEY",
  "CONFORMANCE_OTARI_EU_API_KEY",
  "CONFORMANCE_OPENAI_API_KEY",
  "CONFORMANCE_OPENROUTER_API_KEY",
  "CONFORMANCE_GEMINI_API_KEY",
  "CONFORMANCE_ANTHROPIC_API_KEY",
  "CONFORMANCE_HF_API_KEY",
  "CONFORMANCE_GROQ_API_KEY",
  "CONFORMANCE_MISTRAL_API_KEY",
  "CONFORMANCE_DEEPSEEK_API_KEY",
  "CONFORMANCE_XAI_API_KEY",
  "CONFORMANCE_TOGETHER_API_KEY",
  "CONFORMANCE_FIREWORKS_API_KEY",
];

const USAGE = `Usage:
  node scripts/verify-live-conformance.mjs [options]

Options:
  --origin1 <url>       Override Origin 1 URL (also ORIGIN_1_URL env var)
  --origin2 <url>       Override Origin 2 URL (also ORIGIN_2_URL env var)
  --config <path>       Path to deploy.config.json (default: ./deploy.config.json)
  --chrome <path>       Chrome binary path (default: $CHROME or macOS Google Chrome)
  --live-model          Run check_site.mjs WITHOUT --scripted-only (requires a
                        CONFORMANCE_*_API_KEY env var such as CONFORMANCE_OTARI_API_KEY)
  --allow-http          Allow http:// loopback origins for testing this script locally
  --timeout <ms>        HTTP check timeout in ms (default: 15000)
  -h, --help            Show this help text and exit 0
`;

function parseArgs(argv) {
  const options = {
    origin1: null,
    origin2: null,
    configPath: DEFAULT_CONFIG_PATH,
    chrome: null,
    liveModel: false,
    allowHttp: false,
    timeoutMs: 15000,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "--live-model") {
      options.liveModel = true;
    } else if (arg === "--allow-http") {
      options.allowHttp = true;
    } else if (
      arg === "--origin1" ||
      arg === "--origin2" ||
      arg === "--config" ||
      arg === "--chrome" ||
      arg === "--timeout"
    ) {
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("--")) {
        throw new Error(`${arg} requires a value.`);
      }
      if (arg === "--origin1") {
        options.origin1 = val;
      } else if (arg === "--origin2") {
        options.origin2 = val;
      } else if (arg === "--config") {
        options.configPath = path.resolve(val);
      } else if (arg === "--chrome") {
        options.chrome = val;
      } else if (arg === "--timeout") {
        const ms = Number(val);
        if (!Number.isInteger(ms) || ms < 1000) {
          throw new Error(`--timeout must be an integer >= 1000 ms, received "${val}".`);
        }
        options.timeoutMs = ms;
      }
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function normalizeOrigin(rawUrl, label, allowHttp) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error(`${label} is missing.`);
  }
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} is not a valid URL: "${rawUrl}"`);
  }
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error(`${label} must be a root origin without subpath/query/hash: "${trimmed}"`);
  }
  if (parsed.protocol !== "https:") {
    if (!(allowHttp && parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname))) {
      throw new Error(`${label} must use https:// for live verification: "${trimmed}"`);
    }
  }
  return parsed.origin;
}

async function resolveOrigins(options) {
  let prodConfig = {};
  if (existsSync(options.configPath)) {
    const parsed = JSON.parse(await readFile(options.configPath, "utf8"));
    prodConfig = parsed.prod || {};
  }

  const raw1 = options.origin1 ?? process.env.ORIGIN_1_URL ?? prodConfig.origin1Url;
  const raw2 = options.origin2 ?? process.env.ORIGIN_2_URL ?? prodConfig.origin2Url;

  const origin1 = normalizeOrigin(raw1, "ORIGIN_1_URL", options.allowHttp);
  const origin2 = normalizeOrigin(raw2, "ORIGIN_2_URL", options.allowHttp);

  if (origin1 === origin2) {
    throw new Error(`Origin 1 and Origin 2 must be distinct RFC 6454 origins (both "${origin1}").`);
  }

  return { origin1, origin2 };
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

function detectLiveKeyVars() {
  return LIVE_KEY_ENV_VARS.filter((name) => {
    const value = process.env[name];
    return typeof value === "string" && value.trim().length > 0;
  });
}

function hasRestrictiveFrameAncestors(cspHeader) {
  if (!cspHeader) {
    return false;
  }
  for (const policy of cspHeader.split(",")) {
    for (const directive of policy.split(";")) {
      const tokens = directive.trim().split(/\s+/);
      if (tokens[0]?.toLowerCase() !== "frame-ancestors") {
        continue;
      }
      const sources = tokens.slice(1).map((s) => s.toLowerCase());
      if (!sources.includes("*") && !sources.includes("https:")) {
        return true;
      }
    }
  }
  return false;
}

async function auditOriginHeaders(label, origin, networkName, timeoutMs) {
  const endpoints = [
    { path: "/", expectJson: false, requireAcao: false, checkHtml: true },
    { path: "/agent-manifest.json", expectJson: true, requireAcao: true },
    { path: `/${networkName}.network.json`, expectJson: true, requireAcao: true },
    {
      path: "/bridge/action-bridge.html",
      expectJson: false,
      requireAcao: false,
      forbidFramingBlocks: true,
      checkHtml: true,
    },
    {
      path: "/bridge/bridge-actions.js",
      expectJson: false,
      requireAcao: false,
      forbidFramingBlocks: true,
      requireJsMime: true,
    },
    { path: "/bridge/agent-manifest.json", expectJson: true, requireAcao: false },
    { path: "/.well-known/nsdeploy.json", expectJson: true, requireAcao: true },
    { path: "/.well-known/nsdeploy-agent.json", expectJson: true, requireAcao: true },
    { path: "/agent-mcp.json", expectJson: true, requireAcao: true },
    { path: "/links.json", expectJson: true, requireAcao: true },
  ];

  console.log(`\n[HTTP Header Audit] ${label} (${origin})`);
  const failures = [];

  for (const ep of endpoints) {
    const url = `${origin}${ep.path}`;
    const issues = [];
    let statusStr = "ERR";
    let acao = null;
    let contentType = "";

    try {
      const res = await fetch(url, {
        headers: { Origin: CALLER_ORIGIN },
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      statusStr = String(res.status);
      acao = res.headers.get("access-control-allow-origin");
      contentType = res.headers.get("content-type") || "";
      const xfo = res.headers.get("x-frame-options");
      const csp = res.headers.get("content-security-policy");

      if (res.status !== 200) {
        issues.push(`expected HTTP 200, got ${res.status}`);
      }

      if (ep.requireAcao) {
        if (!acao || (acao.trim() !== "*" && acao.trim() !== CALLER_ORIGIN)) {
          issues.push(`missing/invalid Access-Control-Allow-Origin (got ${JSON.stringify(acao)})`);
        }
      }

      if (ep.forbidFramingBlocks) {
        if (xfo !== null) {
          issues.push(`forbidden X-Frame-Options header on bridge asset: "${xfo}"`);
        }
        if (hasRestrictiveFrameAncestors(csp)) {
          issues.push(`restrictive CSP frame-ancestors on bridge asset: "${csp}"`);
        }
      }

      if (ep.requireJsMime && !/javascript|ecmascript/i.test(contentType)) {
        issues.push(`expected JS Content-Type, got "${contentType}"`);
      }

      if (ep.checkHtml && !/text\/html/i.test(contentType)) {
        issues.push(`expected text/html Content-Type, got "${contentType}"`);
      }

      const body = await res.text();
      if (ep.expectJson && res.status === 200) {
        try {
          const parsed = JSON.parse(body);
          if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
            issues.push("JSON body is not an object");
          }
        } catch (err) {
          issues.push(`invalid JSON body: ${err.message}`);
        }
      }
    } catch (error) {
      issues.push(`fetch failed: ${error.message}`);
    }

    const ok = issues.length === 0;
    const tag = ok ? "PASS" : "FAIL";
    const acaoNote = acao ? `ACAO=${acao.trim()}` : "ACAO=none";
    console.log(
      `  [${tag}] ${ep.path.padEnd(32)} HTTP ${statusStr.padEnd(3)} | ${acaoNote.padEnd(10)} | ${contentType || "-"}`,
    );
    for (const issue of issues) {
      console.log(`         -> ${issue}`);
      failures.push(`${label} ${ep.path}: ${issue}`);
    }
  }

  return failures;
}

function runCommandAsync(args, { captureOutput = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: ROOT_DIR,
      stdio: captureOutput ? ["ignore", "pipe", "pipe"] : "inherit",
      env: process.env,
    });

    let stdout = "";
    let stderr = "";
    if (captureOutput) {
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });
    }

    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        exitCode: code === null ? 1 : code,
        stdout,
        stderr,
      });
    });
  });
}

function summarizeSiteReport(report) {
  const counts = { pass: 0, fail: 0, warn: 0, review: 0, info: 0 };
  const details = { fail: [], warn: [], review: [], info: [] };

  for (const check of Array.isArray(report.checks) ? report.checks : []) {
    const status = String(check.status || "").toLowerCase();
    if (Object.hasOwn(counts, status)) {
      counts[status] += 1;
    }
    if (Object.hasOwn(details, status)) {
      const firstMsg = Array.isArray(check.findings) && check.findings[0]
        ? check.findings[0].message
        : "";
      details[status].push(`${check.code} ${check.id}: ${firstMsg}`);
    }
  }

  return {
    result: report.result || "UNKNOWN",
    pageRan: report.page?.ran === true,
    realRequestMade: report.page?.real_request?.made === true,
    checkVersion: report.check_version || "unknown",
    summary: report.summary || "",
    counts,
    details,
  };
}

function printSiteSummary(reportPath, summary) {
  const { counts, details } = summary;
  console.log(`  Report  : ${path.relative(ROOT_DIR, reportPath)}`);
  console.log(
    `  Result  : ${summary.result} (pageRan=${summary.pageRan}, realModel=${summary.realRequestMade}, Criteria v${summary.checkVersion})`,
  );
  console.log(
    `  Counts  : PASS=${counts.pass} | FAIL=${counts.fail} | WARN=${counts.warn} | REVIEW=${counts.review} | INFO=${counts.info}`,
  );
  if (summary.summary) {
    console.log(`  Summary : ${summary.summary}`);
  }
  for (const level of ["fail", "review", "warn", "info"]) {
    for (const line of details[level]) {
      console.log(`    [${level.toUpperCase()}] ${line}`);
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

  const { origin1, origin2 } = await resolveOrigins(options);
  const chromePath = resolveChromePath(options.chrome);
  const availableKeyVars = detectLiveKeyVars();

  if (options.liveModel && availableKeyVars.length === 0) {
    console.error(
      "Error: --live-model requested, but no CONFORMANCE_*_API_KEY env var is set (e.g. CONFORMANCE_OTARI_API_KEY or CONFORMANCE_OPENAI_API_KEY).",
    );
    process.exitCode = 2;
    return;
  }

  const useScriptedOnly = !options.liveModel;

  console.log("=== Live Dual-Origin Conformance Verification ===");
  console.log(`  Origin 1   : ${origin1}`);
  console.log(`  Origin 2   : ${origin2}`);
  console.log(`  Chrome     : ${chromePath}`);
  console.log(
    `  Page Mode  : ${useScriptedOnly ? "--scripted-only (default)" : `LIVE MODEL (keys detected: ${availableKeyVars.join(", ")})`}`,
  );

  if (options.liveModel && !availableKeyVars.includes("CONFORMANCE_OTARI_API_KEY")) {
    console.warn(
      "  [warn] --live-model set without CONFORMANCE_OTARI_API_KEY: both manifests declare base_url=https://api.otari.ai/api/v1, so KeyVault.planPath() requires CONFORMANCE_OTARI_API_KEY to execute P2 (otherwise P2 logs INFO no-key-set).",
    );
  }

  const allFailures = [];

  // 1. HTTP Header Checks
  const headerFailures1 = await auditOriginHeaders(
    "Origin 1 (ClaimLens)",
    origin1,
    "claimlens",
    options.timeoutMs,
  );
  const headerFailures2 = await auditOriginHeaders(
    "Origin 2 (StatutoryRights Desk)",
    origin2,
    "statutory_rights",
    options.timeoutMs,
  );
  allFailures.push(...headerFailures1, ...headerFailures2);

  // 2. Partner Bridge Checks (strictly validates our own Origin 1 & Origin 2 endpoints;
  // external 3rd-party peers such as Agent Customs are intentionally excluded from CI gating)
  const partnerSteps = [
    {
      label: `check_partner Origin 2 from Origin 1 (${origin2}/statutory_rights --origin ${origin1})`,
      args: [CHECK_PARTNER_SCRIPT, `${origin2}/statutory_rights`, "--origin", origin1],
    },
    {
      label: `check_partner Origin 2 public caller (${origin2}/statutory_rights)`,
      args: [CHECK_PARTNER_SCRIPT, `${origin2}/statutory_rights`],
    },
    {
      label: `check_partner Origin 1 public caller (${origin1}/claimlens)`,
      args: [CHECK_PARTNER_SCRIPT, `${origin1}/claimlens`],
    },
  ];

  for (const step of partnerSteps) {
    console.log(`\n[Partner Check] ${step.label}`);
    const res = await runCommandAsync(step.args, { captureOutput: false });
    if (res.exitCode !== 0) {
      allFailures.push(`${step.label} exited with code ${res.exitCode}`);
    }
  }

  // 3. Stage-1 Site Conformance Checks
  await mkdir(path.dirname(REPORT1_PATH), { recursive: true });
  const siteSteps = [
    { label: "Origin 1 (ClaimLens)", origin: origin1, reportPath: REPORT1_PATH },
    { label: "Origin 2 (StatutoryRights Desk)", origin: origin2, reportPath: REPORT2_PATH },
  ];

  for (const step of siteSteps) {
    const targetUrl = `${step.origin}/`;
    const isLoopback = LOOPBACK_HOSTS.has(new URL(step.origin).hostname);
    console.log(`\n[Stage-1 Conformance] ${step.label} (${targetUrl})`);

    const args = [CHECK_SITE_SCRIPT, "--json", "--chrome", chromePath];
    if (useScriptedOnly) {
      args.push("--scripted-only");
    }
    if (options.allowHttp && isLoopback) {
      args.push("--local-site");
    }
    args.push("--timeout", String(options.timeoutMs));
    args.push(targetUrl);

    const res = await runCommandAsync(args, { captureOutput: true });
    if (res.stderr.trim()) {
      console.error(`  [stderr] ${res.stderr.trim()}`);
    }

    let parsed = null;
    try {
      parsed = JSON.parse(res.stdout);
    } catch (error) {
      allFailures.push(`${step.label} check_site.mjs JSON parse failed (exit ${res.exitCode}): ${error.message}`);
      console.error(`  [error] Invalid JSON output from check_site.mjs (exit ${res.exitCode}).`);
      continue;
    }

    await writeFile(step.reportPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
    const summary = summarizeSiteReport(parsed);
    printSiteSummary(step.reportPath, summary);

    if (res.exitCode !== 0 || summary.result !== "PASS" || !summary.pageRan || summary.counts.fail > 0) {
      allFailures.push(
        `${step.label} conformance failed (exit=${res.exitCode}, result=${summary.result}, pageRan=${summary.pageRan}, fails=${summary.counts.fail})`,
      );
    }
  }

  console.log("\n=== Live Conformance Summary ===");
  if (allFailures.length > 0) {
    console.error(`  FAILURES (${allFailures.length}):`);
    for (const item of allFailures) {
      console.error(`    - ${item}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log("  [PASSED] All HTTP header checks, check_partner.mjs runs, and check_site.mjs reports PASSED (0 FAIL).");
}

try {
  await main();
} catch (error) {
  console.error(`\n[verify-live-conformance ERROR] ${error.message}`);
  process.exitCode = 1;
}
