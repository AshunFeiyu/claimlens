#!/usr/bin/env node
/**
 * Build and validate both static Open Agentic Web sites:
 *   - Origin 1: sites/claimlens (network: claimlens)
 *   - Origin 2: sites/statutory-rights-desk (network: statutory_rights)
 *
 * Pure Node 22 ESM, zero external npm dependencies, never invokes npx.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  access,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");

const DEFAULT_CONFIG_PATH = path.join(ROOT_DIR, "deploy.config.json");
const VENDOR_RUNTIME_DIR = path.join(
  ROOT_DIR,
  "vendor",
  "agentic-web",
  "skills",
  "agentify-website",
  "runtime",
);
const BUILD_NETWORK_SCRIPT = path.join(
  ROOT_DIR,
  "vendor",
  "agentic-web",
  "skills",
  "agentify-website",
  "scripts",
  "build_network.mjs",
);

const PACKAGES = [
  {
    name: "pii-airlock",
    srcDir: path.join(ROOT_DIR, "packages", "pii-airlock", "src"),
    libSubdir: "pii-airlock",
  },
  {
    name: "domain-core",
    srcDir: path.join(ROOT_DIR, "packages", "domain-core", "src"),
    libSubdir: "domain-core",
  },
];

const SITES = {
  origin1: {
    id: "origin1",
    label: "ClaimLens (Origin 1)",
    dir: path.join(ROOT_DIR, "sites", "claimlens"),
    networkName: "claimlens",
    hoconFile: "claimlens.hocon",
    manifestFile: "agent-manifest.json",
    templates: [
      {
        src: path.join("templates", "claimlens.hocon.tmpl"),
        dest: "claimlens.hocon",
        required: true,
        isJson: false,
      },
      {
        src: path.join("templates", "agent-manifest.json.tmpl"),
        dest: "agent-manifest.json",
        required: true,
        isJson: true,
      },
    ],
  },
  origin2: {
    id: "origin2",
    label: "StatutoryRights Desk (Origin 2)",
    dir: path.join(ROOT_DIR, "sites", "statutory-rights-desk"),
    networkName: "statutory_rights",
    hoconFile: "statutory_rights.hocon",
    manifestFile: "agent-manifest.json",
    templates: [
      {
        src: path.join("templates", "statutory_rights.hocon.tmpl"),
        dest: "statutory_rights.hocon",
        required: false,
        isJson: false,
      },
      {
        src: path.join("templates", "agent-manifest.json.tmpl"),
        dest: "agent-manifest.json",
        required: false,
        isJson: true,
      },
    ],
  },
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const IGNORED_NAMES = new Set([".DS_Store", "Thumbs.db"]);

const USAGE = `Usage:
  node scripts/build-sites.mjs [options]

Options:
  --env <local|prod>   Target environment (default: local)
  --sync-only          Mirror lib/, runtime/, .nojekyll, and _headers without
                       rendering templates or running build_network.mjs
  --dry-run            Validate config, origins, and source inventory without
                       writing any files or invoking build_network.mjs
  --origin1 <url>      Override Origin 1 root URL (also ORIGIN_1_URL env var)
  --origin2 <url>      Override Origin 2 root URL (also ORIGIN_2_URL env var)
  --config <path>      Path to deploy.config.json (default: ./deploy.config.json)
  -h, --help           Show this help text and exit 0

Precedence for Origin URLs:
  CLI --origin1/--origin2 > env ORIGIN_1_URL/ORIGIN_2_URL > deploy.config.json[env]

Notes:
  - Both .nojekyll (GitHub Pages) and _headers (Cloudflare Pages / Netlify) are
    emitted in both site roots so builds stay 100% portable.
  - Origin 1 reads ORIGIN_2_URL from ./agent-manifest.json allowed_peers[0] at
    runtime (zero duplicate config files).
`;

function parseArgs(argv) {
  const options = {
    env: "local",
    syncOnly: false,
    dryRun: false,
    origin1: null,
    origin2: null,
    configPath: DEFAULT_CONFIG_PATH,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "--sync-only") {
      options.syncOnly = true;
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--env" || arg === "--origin1" || arg === "--origin2" || arg === "--config") {
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("--")) {
        throw new Error(`${arg} requires a value.`);
      }
      if (arg === "--env") {
        options.env = val;
      } else if (arg === "--origin1") {
        options.origin1 = val;
      } else if (arg === "--origin2") {
        options.origin2 = val;
      } else if (arg === "--config") {
        options.configPath = path.resolve(val);
      }
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (options.env !== "local" && options.env !== "prod") {
    throw new Error(`--env must be "local" or "prod", received "${options.env}".`);
  }

  return options;
}

async function pathExists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function normalizeAndValidateOrigin(rawUrl, label, env) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error(`${label} URL is empty or missing.`);
  }
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} is not a valid URL: "${rawUrl}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${label} must use http:// or https://, received "${trimmed}".`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} must not contain credentials: "${trimmed}".`);
  }
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error(
      `${label} must be a root origin without subpath, query, or fragment (RFC 6454 root origin required), received "${trimmed}".`,
    );
  }
  if (env === "prod" && parsed.protocol !== "https:") {
    throw new Error(`${label} MUST use https:// in --env prod mode, received "${trimmed}".`);
  }
  if (env === "local" && parsed.protocol === "http:" && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `${label} uses http:// on non-loopback host "${parsed.hostname}". Use loopback (127.0.0.1 / localhost) or https://.`,
    );
  }

  return parsed.origin;
}

async function resolveOrigins(options) {
  let config = {};
  if (await pathExists(options.configPath)) {
    const raw = await readFile(options.configPath, "utf8");
    config = JSON.parse(raw);
  } else {
    throw new Error(`Deploy config not found: ${options.configPath}`);
  }

  const envConfig = config[options.env] || {};
  const rawOrigin1 = options.origin1 ?? process.env.ORIGIN_1_URL ?? envConfig.origin1Url;
  const rawOrigin2 = options.origin2 ?? process.env.ORIGIN_2_URL ?? envConfig.origin2Url;

  const origin1 = normalizeAndValidateOrigin(rawOrigin1, "ORIGIN_1_URL", options.env);
  const origin2 = normalizeAndValidateOrigin(rawOrigin2, "ORIGIN_2_URL", options.env);

  if (origin1 === origin2) {
    throw new Error(
      `Origin 1 and Origin 2 must be distinct RFC 6454 origins (both resolved to "${origin1}"). Same-origin subpath hosting breaks cross-origin consent and storage isolation.`,
    );
  }

  return {
    origin1,
    origin2,
    hostingOption: config.hostingOption || "github-org-root-pages",
    repoUrl: config.repoUrl || "",
  };
}

async function listFilesRecursive(baseDir, relPrefix = "") {
  const entries = await readdir(path.join(baseDir, relPrefix), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) {
      continue;
    }
    const relPath = relPrefix ? path.join(relPrefix, entry.name) : entry.name;
    if (entry.isDirectory()) {
      const nested = await listFilesRecursive(baseDir, relPath);
      files.push(...nested);
    } else if (entry.isFile()) {
      files.push(relPath);
    }
  }
  files.sort((a, b) => a.localeCompare(b));
  return files;
}

async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return createHash("sha256").update(bytes).digest("hex");
}

async function computeDirectoryManifest(dirPath) {
  const files = await listFilesRecursive(dirPath);
  const hashes = new Map();
  for (const relPath of files) {
    const digest = await sha256File(path.join(dirPath, relPath));
    hashes.set(relPath, digest);
  }
  return hashes;
}

async function mirrorDirectory(srcDir, destDir, { verifySha256 = false, dryRun = false } = {}) {
  const srcFiles = await listFilesRecursive(srcDir);
  if (srcFiles.length === 0) {
    throw new Error(`Source directory is empty: ${srcDir}`);
  }

  if (dryRun) {
    const srcHashes = verifySha256 ? await computeDirectoryManifest(srcDir) : null;
    return {
      fileCount: srcFiles.length,
      verifiedSha256: verifySha256,
      digestSample: srcHashes ? srcHashes.get(srcFiles[0])?.slice(0, 12) : null,
    };
  }

  await rm(destDir, { recursive: true, force: true });
  await mkdir(destDir, { recursive: true });

  for (const relPath of srcFiles) {
    const srcFile = path.join(srcDir, relPath);
    const destFile = path.join(destDir, relPath);
    await mkdir(path.dirname(destFile), { recursive: true });
    await copyFile(srcFile, destFile);
  }

  if (verifySha256) {
    const srcHashes = await computeDirectoryManifest(srcDir);
    const destHashes = await computeDirectoryManifest(destDir);
    if (srcHashes.size !== destHashes.size) {
      throw new Error(
        `SHA-256 mirror mismatch for ${destDir}: expected ${srcHashes.size} files, found ${destHashes.size}.`,
      );
    }
    for (const [relPath, expectedHash] of srcHashes.entries()) {
      const actualHash = destHashes.get(relPath);
      if (actualHash !== expectedHash) {
        throw new Error(
          `SHA-256 tamper/corruption detected in mirrored file "${relPath}" at ${destDir}: expected ${expectedHash}, got ${actualHash}.`,
        );
      }
    }
  }

  return { fileCount: srcFiles.length, verifiedSha256: verifySha256 };
}

function buildHeadersContent(networkName) {
  return [
    "# Portable static hosting headers (Cloudflare Pages / Netlify)",
    "# Zero X-Frame-Options and zero restrictive CSP frame-ancestors on /bridge/*.",
    "",
    "/agent-manifest.json",
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: application/json; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    `/${networkName}.network.json`,
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: application/json; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    "/links.json",
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: application/json; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    "/agent-mcp.json",
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: application/json; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    "/.well-known/nsdeploy.json",
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: application/json; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    "/.well-known/nsdeploy-agent.json",
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: application/json; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    "/bridge/action-bridge.html",
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: text/html; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    "/bridge/agent-manifest.json",
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: application/json; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    "/bridge/bridge-actions.js",
    "  Access-Control-Allow-Origin: *",
    "  Content-Type: text/javascript; charset=utf-8",
    "  Cache-Control: no-cache",
    "",
    "/*.js",
    "  Content-Type: text/javascript; charset=utf-8",
    "",
    "/*.mjs",
    "  Content-Type: text/javascript; charset=utf-8",
    "",
    "/runtime/sandbox-worker.js",
    "  Content-Type: text/javascript; charset=utf-8",
    "  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
    "",
  ].join("\n");
}

async function emitHostingFiles(site, { dryRun = false } = {}) {
  const nojekyllPath = path.join(site.dir, ".nojekyll");
  const headersPath = path.join(site.dir, "_headers");
  const headersBody = buildHeadersContent(site.networkName);

  if (dryRun) {
    console.log(`  [dry-run] Would write ${path.relative(ROOT_DIR, nojekyllPath)} (0 bytes)`);
    console.log(
      `  [dry-run] Would write ${path.relative(ROOT_DIR, headersPath)} (${Buffer.byteLength(headersBody)} bytes)`,
    );
    return;
  }

  await mkdir(site.dir, { recursive: true });
  await writeFile(nojekyllPath, "", "utf8");
  await writeFile(headersPath, headersBody, "utf8");
  console.log(`  [ok] Emitted .nojekyll and _headers in ${path.relative(ROOT_DIR, site.dir)}/`);
}

async function renderSiteTemplates(site, origins, { dryRun = false } = {}) {
  for (const tmpl of site.templates) {
    const srcPath = path.join(site.dir, tmpl.src);
    const destPath = path.join(site.dir, tmpl.dest);
    const exists = await pathExists(srcPath);

    if (!exists) {
      if (tmpl.required) {
        throw new Error(
          `Required template missing for ${site.label}: ${path.relative(ROOT_DIR, srcPath)}`,
        );
      }
      continue;
    }

    const raw = (await readFile(srcPath, "utf8")).replace(/\r\n/g, "\n");
    const rendered = raw
      .replaceAll("{{ORIGIN_1_URL}}", origins.origin1)
      .replaceAll("{{ORIGIN_2_URL}}", origins.origin2);

    const unresolved = rendered.match(/\{\{[A-Z0-9_]+\}\}/g);
    if (unresolved) {
      throw new Error(
        `Unresolved template placeholder(s) ${unresolved.join(", ")} in ${path.relative(ROOT_DIR, srcPath)}`,
      );
    }

    if (tmpl.isJson) {
      let parsed;
      try {
        parsed = JSON.parse(rendered);
      } catch (error) {
        throw new Error(
          `Rendered JSON invalid for ${path.relative(ROOT_DIR, destPath)}: ${error.message}`,
        );
      }
      if (site.id === "origin1") {
        const peers = Array.isArray(parsed.allowed_peers) ? parsed.allowed_peers : [];
        if (!peers.includes(origins.origin2)) {
          throw new Error(
            `Rendered Origin 1 manifest (${path.relative(ROOT_DIR, destPath)}) allowed_peers does not include ORIGIN_2_URL "${origins.origin2}".`,
          );
        }
      }
    }

    if (dryRun) {
      console.log(
        `  [dry-run] Would render ${path.relative(ROOT_DIR, srcPath)} -> ${path.relative(ROOT_DIR, destPath)}`,
      );
    } else {
      await writeFile(destPath, rendered, "utf8");
      console.log(
        `  [ok] Rendered ${path.relative(ROOT_DIR, srcPath)} -> ${path.relative(ROOT_DIR, destPath)}`,
      );
    }
  }
}

function runBuildNetwork(site, { check = false } = {}) {
  const hoconPath = path.join(site.dir, site.hoconFile);
  const manifestPath = path.join(site.dir, site.manifestFile);
  const args = [BUILD_NETWORK_SCRIPT, hoconPath, "--manifest", manifestPath];
  if (check) {
    args.push("--check");
  }

  const mode = check ? "CHECK" : "BUILD";
  console.log(`\n[build_network.mjs ${mode}] ${site.label}`);
  console.log(`  $ node ${args.map((a) => path.relative(ROOT_DIR, a) || a).join(" ")}`);

  const res = spawnSync(process.execPath, args, {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: process.env,
  });

  if (res.error) {
    throw new Error(`Failed to spawn build_network.mjs (${mode}) for ${site.label}: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(
      `build_network.mjs (${mode}) failed for ${site.label} with exit code ${res.status}.`,
    );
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

  const origins = await resolveOrigins(options);
  console.log("=== ClaimLens + StatutoryRights Desk Static Site Builder ===");
  console.log(`  Environment : ${options.env}${options.syncOnly ? " (sync-only)" : ""}${options.dryRun ? " (dry-run)" : ""}`);
  console.log(`  Hosting     : ${origins.hostingOption} (.nojekyll + _headers portable)`);
  console.log(`  Origin 1    : ${origins.origin1}`);
  console.log(`  Origin 2    : ${origins.origin2}`);

  if (!(await pathExists(VENDOR_RUNTIME_DIR))) {
    throw new Error(`Upstream vendor runtime directory missing: ${VENDOR_RUNTIME_DIR}`);
  }
  if (!options.syncOnly && !(await pathExists(BUILD_NETWORK_SCRIPT))) {
    throw new Error(`Upstream build_network.mjs script missing: ${BUILD_NETWORK_SCRIPT}`);
  }

  // 1. Mirror packages/*/src -> sites/*/lib/* and vendor runtime -> sites/*/runtime
  console.log("\n[1/4] Syncing shared ESM packages and frozen upstream runtime/");
  for (const site of [SITES.origin2, SITES.origin1]) {
    console.log(`  Target: ${site.label} (${path.relative(ROOT_DIR, site.dir)}/)`);

    for (const pkg of PACKAGES) {
      const exists = await pathExists(pkg.srcDir);
      if (!exists) {
        if (options.syncOnly || options.dryRun) {
          console.warn(
            `  [warn] Package source not present yet, skipping: ${path.relative(ROOT_DIR, pkg.srcDir)}`,
          );
          continue;
        }
        throw new Error(`Required package source missing: ${path.relative(ROOT_DIR, pkg.srcDir)}`);
      }
      const destLib = path.join(site.dir, "lib", pkg.libSubdir);
      const result = await mirrorDirectory(pkg.srcDir, destLib, {
        verifySha256: true,
        dryRun: options.dryRun,
      });
      const verb = options.dryRun ? "[dry-run] Would mirror" : "[ok] Mirrored";
      console.log(
        `  ${verb} ${path.relative(ROOT_DIR, pkg.srcDir)} -> ${path.relative(ROOT_DIR, destLib)} (${result.fileCount} files, SHA-256 verified)`,
      );
    }

    const destRuntime = path.join(site.dir, "runtime");
    const runtimeResult = await mirrorDirectory(VENDOR_RUNTIME_DIR, destRuntime, {
      verifySha256: true,
      dryRun: options.dryRun,
    });
    if (runtimeResult.fileCount < 30) {
      throw new Error(
        `Upstream runtime/ unexpectedly small (${runtimeResult.fileCount} files); expected complete upstream runtime bundle.`,
      );
    }
    const verb = options.dryRun ? "[dry-run] Would mirror" : "[ok] Mirrored";
    console.log(
      `  ${verb} vendor runtime/ -> ${path.relative(ROOT_DIR, destRuntime)} (${runtimeResult.fileCount} files, exact byte-for-byte SHA-256 verified)`,
    );
  }

  // 2. Emit portable static hosting metadata (.nojekyll + _headers)
  console.log("\n[2/4] Ensuring portable static hosting files (.nojekyll + _headers)");
  for (const site of [SITES.origin2, SITES.origin1]) {
    await emitHostingFiles(site, { dryRun: options.dryRun });
  }

  if (options.syncOnly) {
    console.log("\n[done] --sync-only complete (skipped template rendering and build_network.mjs).");
    return;
  }

  // 3. Render environment templates ({{ORIGIN_1_URL}}, {{ORIGIN_2_URL}})
  console.log("\n[3/4] Rendering environment templates (Origin 2 optional, Origin 1 required)");
  for (const site of [SITES.origin2, SITES.origin1]) {
    await renderSiteTemplates(site, origins, { dryRun: options.dryRun });
  }

  if (options.dryRun) {
    console.log("\n[4/4] [dry-run] Would run official build_network.mjs build + --check on Origin 2 then Origin 1.");
    console.log("\n[done] Dry run completed with 0 files modified.");
    return;
  }

  // Verify required HOCON and manifest inputs exist before calling build_network.mjs
  for (const site of [SITES.origin2, SITES.origin1]) {
    const hoconPath = path.join(site.dir, site.hoconFile);
    const manifestPath = path.join(site.dir, site.manifestFile);
    if (!(await pathExists(hoconPath))) {
      throw new Error(`Missing HOCON file for ${site.label}: ${path.relative(ROOT_DIR, hoconPath)}`);
    }
    if (!(await pathExists(manifestPath))) {
      throw new Error(`Missing manifest file for ${site.label}: ${path.relative(ROOT_DIR, manifestPath)}`);
    }
  }

  // 4. Run official build_network.mjs on Origin 2 then Origin 1, then immediately --check both
  console.log("\n[4/4] Building and verifying networks with official vendor build_network.mjs");
  runBuildNetwork(SITES.origin2, { check: false });
  runBuildNetwork(SITES.origin1, { check: false });
  runBuildNetwork(SITES.origin2, { check: true });
  runBuildNetwork(SITES.origin1, { check: true });

  console.log("\n[done] Both sites built, SHA-256 runtime-verified, and passed build_network.mjs --check.");
}

try {
  await main();
} catch (error) {
  console.error(`\n[build-sites FAILED] ${error.message}`);
  process.exitCode = 1;
}
