#!/usr/bin/env node
/**
 * Local dual-origin conformance harness for ClaimLens + StatutoryRights Desk.
 *
 * 1. Builds both sites in --env local mode (unless --skip-build).
 * 2. Spawns vendor serve_site.mjs on 127.0.0.1:8080 (Origin 1) and localhost:8081 (Origin 2).
 * 3. Runs all 3 check_partner.mjs checks + both check_site.mjs --scripted-only --local-site --json checks.
 * 4. Saves JSON reports to docs/conformance-local-origin1.json and docs/conformance-local-origin2.json.
 * 5. Always cleans up both child servers in finally + SIGINT/SIGTERM handlers.
 *
 * Pure Node 22 ESM, zero external npm dependencies, never invokes npx.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");

const BUILD_SITES_SCRIPT = path.join(ROOT_DIR, "scripts", "build-sites.mjs");
const SERVE_SITE_SCRIPT = path.join(
  ROOT_DIR,
  "vendor",
  "agentic-web",
  "skills",
  "agentify-website",
  "scripts",
  "serve_site.mjs",
);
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

const SITE1_DIR = path.join(ROOT_DIR, "sites", "claimlens");
const SITE2_DIR = path.join(ROOT_DIR, "sites", "statutory-rights-desk");
const REPORT1_PATH = path.join(ROOT_DIR, "docs", "conformance-local-origin1.json");
const REPORT2_PATH = path.join(ROOT_DIR, "docs", "conformance-local-origin2.json");

const KNOWN_CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
];

const USAGE = `Usage:
  node scripts/verify-local-conformance.mjs [options]

Options:
  --skip-build          Skip running scripts/build-sites.mjs --env local first
  --chrome <path>       Chrome binary path (default: $CHROME or macOS Google Chrome)
  --port1 <port>        Origin 1 port on 127.0.0.1 (default: 8080)
  --port2 <port>        Origin 2 port on localhost (default: 8081)
  --timeout <ms>        Optional --timeout passed to check_site.mjs
  -h, --help            Show this help text and exit 0
`;

function parseArgs(argv) {
  const options = {
    skipBuild: false,
    chrome: null,
    port1: 8080,
    port2: 8081,
    timeoutMs: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "--skip-build") {
      options.skipBuild = true;
    } else if (arg === "--chrome" || arg === "--port1" || arg === "--port2" || arg === "--timeout") {
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("--")) {
        throw new Error(`${arg} requires a value.`);
      }
      if (arg === "--chrome") {
        options.chrome = val;
      } else if (arg === "--port1") {
        options.port1 = parsePort(arg, val);
      } else if (arg === "--port2") {
        options.port2 = parsePort(arg, val);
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

  if (options.port1 === options.port2) {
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

class ServerPool {
  constructor() {
    this.children = new Set();
    this.cleaned = false;
    this.onSignal = null;
    this.onExit = null;
  }

  installSignalHandlers() {
    const handleSignal = async (signal) => {
      console.error(`\n[signal] Received ${signal}; stopping local servers...`);
      await this.stopAll();
      process.exit(signal === "SIGINT" ? 130 : 143);
    };
    this.onSignal = handleSignal;
    for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
      process.on(sig, handleSignal);
    }
    this.onExit = () => {
      for (const entry of this.children) {
        if (!entry.exited) {
          try {
            entry.child.kill("SIGKILL");
          } catch {
            // ignore already-dead process
          }
        }
      }
    };
    process.on("exit", this.onExit);
  }

  removeSignalHandlers() {
    if (this.onSignal) {
      for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
        process.off(sig, this.onSignal);
      }
    }
    if (this.onExit) {
      process.off("exit", this.onExit);
    }
  }

  spawnServer({ name, siteDir, port, openAs }) {
    const args = [
      SERVE_SITE_SCRIPT,
      siteDir,
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--open-as",
      openAs,
    ];
    const child = spawn(process.execPath, args, {
      cwd: ROOT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });

    const entry = {
      name,
      child,
      exited: false,
      exitCode: null,
      stdout: "",
      stderr: "",
    };

    child.stdout.on("data", (chunk) => {
      entry.stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      entry.stderr += chunk.toString("utf8");
    });
    child.on("exit", (code) => {
      entry.exited = true;
      entry.exitCode = code;
    });

    this.children.add(entry);
    return entry;
  }

  async waitForReady(entry, url, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    let lastError = "not yet ready";
    while (Date.now() < deadline) {
      if (entry.exited) {
        throw new Error(
          `${entry.name} server exited prematurely (code ${entry.exitCode}).\nstderr: ${entry.stderr.trim()}\nstdout: ${entry.stdout.trim()}`,
        );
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
    throw new Error(
      `Timed out waiting for ${entry.name} (${url}) to return HTTP 200 (last status: ${lastError}).\nstderr: ${entry.stderr.trim()}`,
    );
  }

  async stopAll() {
    if (this.cleaned) {
      return;
    }
    this.cleaned = true;
    const active = [...this.children].filter((e) => !e.exited);
    if (active.length === 0) {
      return;
    }

    for (const entry of active) {
      try {
        entry.child.kill("SIGTERM");
      } catch {
        // ignore
      }
    }

    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && active.some((e) => !e.exited)) {
      await delay(50);
    }

    for (const entry of active) {
      if (!entry.exited) {
        try {
          entry.child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
    }
  }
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
    child.on("close", (code, signal) => {
      resolve({
        exitCode: code === null ? 1 : code,
        signal,
        stdout,
        stderr,
      });
    });
  });
}

function summarizeSiteReport(report) {
  const counts = { pass: 0, fail: 0, warn: 0, review: 0, info: 0 };
  const details = { fail: [], warn: [], review: [], info: [] };

  const checks = Array.isArray(report.checks) ? report.checks : [];
  for (const check of checks) {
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
    checkVersion: report.check_version || "unknown",
    summary: report.summary || "",
    counts,
    details,
  };
}

function printSiteSummary(label, reportPath, summary) {
  const { counts, details } = summary;
  console.log(`  Report  : ${path.relative(ROOT_DIR, reportPath)}`);
  console.log(`  Result  : ${summary.result} (pageRan=${summary.pageRan}, Criteria v${summary.checkVersion})`);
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

  const chromePath = resolveChromePath(options.chrome);
  const origin1 = `http://127.0.0.1:${options.port1}`;
  const origin2 = `http://localhost:${options.port2}`;

  console.log("=== Local Dual-Origin Conformance Verification ===");
  console.log(`  Origin 1 : ${origin1} (${path.relative(ROOT_DIR, SITE1_DIR)})`);
  console.log(`  Origin 2 : ${origin2} (${path.relative(ROOT_DIR, SITE2_DIR)})`);
  console.log(`  Chrome   : ${chromePath}`);

  if (!options.skipBuild) {
    console.log("\n[0/5] Running scripts/build-sites.mjs --env local");
    const buildRes = spawnSync(
      process.execPath,
      [BUILD_SITES_SCRIPT, "--env", "local", "--origin1", origin1, "--origin2", origin2],
      { cwd: ROOT_DIR, stdio: "inherit", env: process.env },
    );
    if (buildRes.error || buildRes.status !== 0) {
      throw new Error(
        `Local site build failed (exit=${buildRes.status ?? "err"}). Fix build errors before running conformance checks.`,
      );
    }
  } else {
    console.log("\n[0/5] Skipping build (--skip-build)");
  }

  for (const dir of [SITE1_DIR, SITE2_DIR]) {
    if (!existsSync(path.join(dir, "agent-manifest.json"))) {
      throw new Error(`Missing agent-manifest.json in ${path.relative(ROOT_DIR, dir)}. Run build:local first.`);
    }
  }

  const pool = new ServerPool();
  pool.installSignalHandlers();

  const stepResults = [];

  try {
    console.log("\n[servers] Spawning dual-origin vendor serve_site.mjs instances...");
    const srv1 = pool.spawnServer({
      name: "Origin 1 (ClaimLens)",
      siteDir: SITE1_DIR,
      port: options.port1,
      openAs: "127.0.0.1",
    });
    const srv2 = pool.spawnServer({
      name: "Origin 2 (StatutoryRights Desk)",
      siteDir: SITE2_DIR,
      port: options.port2,
      openAs: "localhost",
    });

    await Promise.all([
      pool.waitForReady(srv1, `${origin1}/agent-manifest.json`),
      pool.waitForReady(srv2, `${origin2}/agent-manifest.json`),
    ]);
    console.log(`  [ready] ${origin1}/agent-manifest.json (HTTP 200)`);
    console.log(`  [ready] ${origin2}/agent-manifest.json (HTTP 200)`);

    // Steps 1-3: check_partner.mjs
    const partnerChecks = [
      {
        step: "1/5",
        label: `check_partner Origin 2 from Origin 1 (${origin2}/statutory_rights --origin ${origin1})`,
        args: [CHECK_PARTNER_SCRIPT, `${origin2}/statutory_rights`, "--origin", origin1],
      },
      {
        step: "2/5",
        label: `check_partner Origin 2 public caller (${origin2}/statutory_rights)`,
        args: [CHECK_PARTNER_SCRIPT, `${origin2}/statutory_rights`],
      },
      {
        step: "3/5",
        label: `check_partner Origin 1 public caller (${origin1}/claimlens)`,
        args: [CHECK_PARTNER_SCRIPT, `${origin1}/claimlens`],
      },
    ];

    for (const check of partnerChecks) {
      console.log(`\n[${check.step}] ${check.label}`);
      const res = await runCommandAsync(check.args, { captureOutput: false });
      const ok = res.exitCode === 0;
      stepResults.push({
        step: check.step,
        label: check.label,
        exitCode: res.exitCode,
        ok,
        detail: ok ? "PASS" : `exit ${res.exitCode}`,
      });
    }

    // Steps 4-5: check_site.mjs --scripted-only --local-site --json
    await mkdir(path.dirname(REPORT1_PATH), { recursive: true });
    const siteChecks = [
      {
        step: "4/5",
        label: `check_site Origin 1 (${origin1}/)`,
        url: `${origin1}/`,
        reportPath: REPORT1_PATH,
      },
      {
        step: "5/5",
        label: `check_site Origin 2 (${origin2}/)`,
        url: `${origin2}/`,
        reportPath: REPORT2_PATH,
      },
    ];

    for (const check of siteChecks) {
      console.log(`\n[${check.step}] ${check.label}`);
      const args = [
        CHECK_SITE_SCRIPT,
        "--scripted-only",
        "--local-site",
        "--json",
        "--chrome",
        chromePath,
      ];
      if (options.timeoutMs !== null) {
        args.push("--timeout", String(options.timeoutMs));
      }
      args.push(check.url);

      const res = await runCommandAsync(args, { captureOutput: true });
      if (res.stderr.trim()) {
        console.error(`  [stderr] ${res.stderr.trim()}`);
      }

      let parsed = null;
      let parseError = null;
      try {
        parsed = JSON.parse(res.stdout);
      } catch (error) {
        parseError = error.message;
      }

      if (parsed !== null) {
        await writeFile(check.reportPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
        const summary = summarizeSiteReport(parsed);
        printSiteSummary(check.label, check.reportPath, summary);
        const ok =
          res.exitCode === 0 &&
          summary.result === "PASS" &&
          summary.pageRan === true &&
          summary.counts.fail === 0;
        stepResults.push({
          step: check.step,
          label: check.label,
          exitCode: res.exitCode,
          ok,
          detail: `${summary.result} (P=${summary.counts.pass} F=${summary.counts.fail} W=${summary.counts.warn} I=${summary.counts.info})`,
        });
      } else {
        console.error(`  [error] Could not parse check_site.mjs JSON output: ${parseError}`);
        if (res.stdout.trim()) {
          console.error(`  [stdout tail] ${res.stdout.trim().slice(-600)}`);
        }
        stepResults.push({
          step: check.step,
          label: check.label,
          exitCode: res.exitCode,
          ok: false,
          detail: `INVALID_JSON (exit ${res.exitCode})`,
        });
      }
    }
  } finally {
    await pool.stopAll();
    pool.removeSignalHandlers();
    console.log("\n[servers] Both local serve_site.mjs processes terminated cleanly.");
  }

  console.log("\n=== Local Conformance Summary ===");
  let allPassed = true;
  for (const row of stepResults) {
    const tag = row.ok ? "PASS" : "FAIL";
    console.log(`  [${tag}] Step ${row.step} | exit=${row.exitCode} | ${row.detail} | ${row.label}`);
    if (!row.ok) {
      allPassed = false;
    }
  }

  if (!allPassed) {
    process.exitCode = 1;
    console.error("\n[verify-local-conformance FAILED] One or more checks failed.");
    return;
  }

  console.log("\n[verify-local-conformance PASSED] All 5 checks passed (0 FAIL).");
}

try {
  await main();
} catch (error) {
  console.error(`\n[verify-local-conformance ERROR] ${error.message}`);
  process.exitCode = 1;
}
