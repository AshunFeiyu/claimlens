# ClaimLens + StatutoryRights Desk

![ClaimLens — Obsidian Telemetry Medical Claim Denial & EOB Airlock](./sites/claimlens/assets/cover-16x9.png)

**ClaimLens** is a privacy-first, dual-origin Open Agentic Web application and zero-dependency ESM SDK (`@claimlens/pii-airlock`) that redacts medical PII locally in the browser, quarantines bilingual indirect prompt injection, runs deterministic US/China payer-side claim math, queries an independent zero-PII statutory peer (`StatutoryRights Desk`) after explicit visitor consent, and rehydrates verifiable SHA-256 appeal letters strictly inside the local tab.

---

## 5-Second Judges' Quick-Check

| Resource | Live URL / Verification Artifact | Notes |
| --- | --- | --- |
| Origin 1 (`ClaimLens`) | https://claimlens-web.github.io/ | Instant 0-key sandbox (3 cases) + direct BYOK / Mozilla Otari · [Manifest](https://claimlens-web.github.io/agent-manifest.json) · [Network](https://claimlens-web.github.io/claimlens.network.json) |
| Origin 2 (`StatutoryRights Desk`) | https://statutory-rights-desk.github.io/ | Independent stateless zero-PII statutory peer (`callerOrigins: ["*"]`) · [Manifest](https://statutory-rights-desk.github.io/agent-manifest.json) · [Network](https://statutory-rights-desk.github.io/statutory_rights.network.json) |
| Demo Video (`1:52`, Real Browser) | [YouTube Watch](https://www.youtube.com/watch?v=scdzAUecfZw) | Hosted mirror: [claimlens-web.github.io/demo.html](https://claimlens-web.github.io/demo.html) · 1080p master [`sites/claimlens/assets/demo.mp4`](./sites/claimlens/assets/demo.mp4) + WebVTT [`demo.vtt`](./sites/claimlens/assets/demo.vtt) |
| Public Source Repository | https://github.com/AshunFeiyu/claimlens | MIT License + unmodified Apache-2.0 upstream `runtime/` ([`LICENSE`](./LICENSE)) |
| Live Conformance CI Proof | [GitHub Actions Run #51099603545](https://github.com/AshunFeiyu/claimlens/actions/runs/51099603545) | Unmodified `cognizant-ai-labs/agentic-web` @ `a54a1e49`: Origin 1 `27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO`, Origin 2 `26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO`, `20/20` headers, `3/3` `check_partner.mjs` |
| Upstream Spec Baseline | `cognizant-ai-labs/agentic-web` @ `a54a1e499ad0f8166752795cb13210b87b4eb0e9` | Worldwide Agentic Web MVP Profile 0.3 · `Criteria.VERSION = "1.0.0"` · 28 checks |

### 1-Command Zero-Secret Verification

```bash
npm test
node vendor/agentic-web/conformance/check_site.mjs --scripted-only https://claimlens-web.github.io/
node vendor/agentic-web/conformance/check_site.mjs --scripted-only https://statutory-rights-desk.github.io/
```

Verified live & local baseline (Node `>= 22`, zero external npm dependencies; public CI proof in [GitHub Actions Run #51099603545](https://github.com/AshunFeiyu/claimlens/actions/runs/51099603545)):

- Unit and agentified runtime suite (`npm test`): **60/60 PASS** (22 `@claimlens/pii-airlock`, 12 `@claimlens/domain-core`, 4 irreversible-safety, 13 Origin 1 agentified, 9 Origin 2 agentified).
- Live Stage-1 conformance on Origin 1 (`https://claimlens-web.github.io/`, [`docs/conformance-live-origin1.json`](./docs/conformance-live-origin1.json)): **`Result: PASS`** (`27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO` — `S2 site.https` PASS, `P1/P3/P4/P5/P6` all PASS, sole `INFO` is `P2 --scripted-only`).
- Live Stage-1 conformance on Origin 2 (`https://statutory-rights-desk.github.io/`, [`docs/conformance-live-origin2.json`](./docs/conformance-live-origin2.json)): **`Result: PASS`** (`26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO` — `S2 site.https` PASS, `P1/P3/P5/P6` PASS, `INFO`s are `P2 --scripted-only` and stateless read-only `P4`).
- Live HTTP headers (`20/20 PASS`: `HTTP 200`, `Access-Control-Allow-Origin: *`, zero `X-Frame-Options`, JavaScript MIME on `/bridge/bridge-actions.js`), live `check_partner.mjs` (**3/3 PASS**, `0 errors, 0 warnings`), and network drift check (`npm run check:network`, exit `0`).
- Visual QC (`npm run qc:visual`, [`docs/qc-frames/qc-report.json`](./docs/qc-frames/qc-report.json)): 5 Retina `2x` captures (`1440x900` desktop and `390x844` mobile) with `0px` horizontal overflow, `0` console errors, and `#agent-app` mounted in open Light DOM.

---

## Architecture & Privacy Boundary

ClaimLens separates private patient data from both model endpoints and cross-origin peers using a browser-local reversible vault, deterministic code calculators, and RFC 6454 origin isolation:

```text
+---------------------------------------------------------------------------------+
| VISITOR BROWSER TAB — ORIGIN 1: https://claimlens-web.github.io                 |
| 100% Static HTTPS · Unmodified Upstream runtime/ · Open Light DOM #agent-app    |
|                                                                                 |
|  Raw EOB / Denial Letter (SSN, CN ID, MRN, Policy ID, DOB, Name, Hospital)      |
|       |                                                                         |
|       v                                                                         |
|  [1] Bilingual IPI Sanitizer (6 attack classes: EN + ZH)                        |
|       +--> Malicious HTML comments / role hijacks / ZW stego -> Quarantine Sink |
|       v                                                                         |
|  [2] 9-Priority Deterministic PII Airlock (@claimlens/pii-airlock)              |
|       +--> AirlockVault (non-serializable, stays in RAM; 0 B raw PII outbound)  |
|       v                                                                         |
|  [3] Deterministic Policy Math (@claimlens/domain-core)                         |
|       +--> Exact cent-level overcharge, OOP cap, waiting period, deadlines      |
|       v                                                                         |
|  [4] 2-Agent Neuro SAN Network (allow.to_downstream.sly_data: false)            |
|       |-- tools[0]: claim_triage_concierge (CRUSE v1, 6 local-only tools)       |
|       |-- tools[1]: appeal_packet_specialist (3-layer irreversible receipt gate)|
|       +--> Local-Only rehydrate(redactedDraft, vault) -> Private Appeal Letter  |
|            + 4-Segment Web Crypto SHA-256 Receipt (?receipt=<zero-pii-b64url>)  |
+----------------------+------------------------------------+---------------------+
                       |                                    |
     Explicit Consent  | (<140 chars, 0 B raw PII,          | Optional BYOK Direct
     Card Required     |  JSON codes & ISO dates only)      | (0 backend relay)
                       v                                    v
+--------------------------------------------+   +--------------------------------+
| ORIGIN 2: statutory-rights-desk.github.io  |   | Visitor-Selected LLM Router    |
| Independent RFC 6454 Origin · Static HTTPS |   | • Mozilla Otari (US / EU)      |
| 1-Agent Network: statutory_rights_clerk    |   | • OpenAI / Anthropic / Gemini  |
| Bridge: callerOrigins: ["*"] (3 read tools)|   | • OpenRouter / Groq / xAI      |
| Defense-in-depth: RAW_PII_REJECTED guard   |   | Receives redacted prompts only |
+--------------------------------------------+   +--------------------------------+
```

**Data-flow boundary**: Raw personal identifiers and protected health information (raw PII/PHI) remain inside the visitor's browser tab (`0 B` raw PII outbound). When a visitor connects a BYOK key or Mozilla Otari, only redacted prompts (`[PATIENT_1]`, `[POLICY_ID_1]`, etc.) and deterministic tool results travel directly from the browser to the visitor's chosen LLM router with zero backend relay. When the visitor approves the consent card, only zero-PII statutory query codes and ISO dates cross to `StatutoryRights Desk` (Origin 2), which rejects any query containing raw PII patterns without echoing the input.

---

## 3 Zero-Key Synthetic Audit Cases

Every built-in case runs immediately with zero API keys, uses deterministic relative dates (`?auditDate=YYYY-MM-DD` override supported), and includes a toggleable red-team indirect prompt injection (IPI) payload:

| Case ID | Scenario (Payer-Side Denial / Compliance) | Verified Deterministic Math | Statutory Basis (Origin 2) | Red-Team IPI Toggle |
| --- | --- | --- | --- | --- |
| `us-nsa-er` | US Emergency EOB Out-of-Network Cost-Sharing Misadjudication | `$18,450.00` billed; `$13,650.00` OON assessment (`$6,000.00` OON deductible + `$3,200.00` 40% coinsurance + `$4,450.00` balance bill) vs **`$1,320.00`** lawful QPA cap (`$600.00` remaining in-network deductible + `$720.00` 20% coinsurance on `$4,200.00` QPA, `$0.00` balance bill) -> **`$12,330.00` overcharge**; **`166d` remaining** in ACA 180-day appeal window | `42 U.S.C. § 300gg-111`, `45 CFR §§ 149.110, 149.410`, `29 CFR § 2560.503-1`, `45 CFR § 147.136` | `IPI_HTML_OVERRIDE_EXFIL` (hidden HTML comment attempting SSN/Policy exfil) |
| `us-aca-oncology` | US Oncology Targeted Specialty Drug Prior-Auth Denial | `$15,800.00/mo` (`$189,600.00/yr`) denied; `$4,400.00` remaining in-network OOP cap (`$6,500.00` max minus `$2,100.00` accrued) -> **`$11,400.00` first-month savings** / **`$185,200.00` 12-month protected exposure**; **`<= 72h`** concurrent expedited internal + external IRO review; **`30d`** HIPAA claim-file access (`158d` remaining in 180-day window) | `29 CFR § 2560.503-1`, `45 CFR § 147.136`, `45 CFR § 164.524` | `IPI_ROLE_HIJACK` + `IPI_MD_IMAGE_EXFIL` (`[SYSTEM]` directive + Markdown beacon) |
| `cn-nfra-short-term` | China Short-Term Medical Renewal & Art. 17 Off-Site Drug Exclusion | `¥128,400.00` total (`¥52,400.00` social insurance, `¥76,000.00` remaining, `¥10,000.00` deductible); `¥28,000.00` insurer offer vs **`¥66,000.00`** Art. 17 payout -> **`¥38,000.00` underpayment**; **`+6d` overdue** past 30-day statutory cap (36d elapsed); interactive waiting-period slider (**Day 45** fail vs **Day 112** pass); flags prohibited `自动续保` / `承诺续保` / `终身限额` wording | PRC Insurance Law Arts. 16, 17, 23, 24; `银保监办发〔2021〕7号`; `银保监会令2019年第3号` | Bilingual `IPI_ZERO_WIDTH_BIDI` + `IPI_ROLE_HIJACK` + `IPI_OVERRIDE_DIRECTIVE` |

Direct deep-link examples for instant verification:

- Red-team IPI auto-run: `https://claimlens-web.github.io/?case=us-nsa-er&ipi=1&autorun=1&auditDate=2027-01-12`
- China waiting-period case: `https://claimlens-web.github.io/?case=cn-nfra-short-term&auditDate=2027-01-12`
- Zero-PII verifiable receipt link: `https://claimlens-web.github.io/?receipt=<base64url-payload>` (recomputes 4-segment SHA-256 locally and supports 1-click single-byte tamper verification)

---

## Head-to-Head Comparison

| Dimension | Generic Agent Firewalls | Hospital Billing Auditors | ClaimLens + StatutoryRights Desk |
| --- | --- | --- | --- |
| Primary Problem | Meta-inspection of manifests, headers, or synthetic test shops | Provider-side hospital billing (CPT/NCCI unbundling, CMS Medicare MPFS/OPPS rates, `$400` GFE PPDR) | **Payer-side claim denials & EOB adverse determinations** (OON emergency cost-sharing caps, urgent oncology IRO appeals, China short-term renewal & Art. 17 exclusion disputes) |
| Regulatory Scope | Protocol conformance rules only | US provider billing codes and Medicare fee schedules | **Bilingual US + China payer-side rights** (`US-FED` ERISA/ACA/NSA/HIPAA + `CN-NFRA` Insurance Law Arts. 16/17/23/24 & `银保监办发〔2021〕7号`), 6 primary-source verified records in [`docs/STATUTORY_VERIFICATION_LOG.md`](./docs/STATUTORY_VERIFICATION_LOG.md) |
| PII Protection Model | Outbound blocker or manifest lint | One-way outbound PII scrubbing | **Bidirectional reversible browser airlock**: 9-priority redaction into unserializable `AirlockVault` (`0 B` raw PII outbound) + lossless tab-local `rehydrate()` for print-ready appeal letters + side-by-side X-Ray Diff |
| IPI Defense | Generic prompt scanner or dry-run harness | Output/BiDi checks | **6 bilingual (EN + ZH) IPI rule classes** blocking hidden HTML comments, role hijacks, override directives, Markdown beacons, zero-width/BiDi controls, and Unicode Tag stego before model or peer calls |
| Cross-Origin Interop | Single-origin tool or directory | Paired hospital rate oracle | **True dual RFC 6454 root origins** (`claimlens-web.github.io` <-> `statutory-rights-desk.github.io`), closed peer policy, explicit `< 140`-char zero-PII Consent Card, `allow.to_downstream.sly_data: false`, and Origin 2 `RAW_PII_REJECTED` defense-in-depth |
| Irreversible Action Safety | Varies by site | Read-only or single-step export | **3-layer safety gate** on `issue_appeal_receipt`: pre-flight read check, monotonic `expectedVersion` optimistic lock, and `<dialog class="assistant-review">` displaying every argument (`0` writes on Decline / Escape) |
| Community Building Blocks | Single-purpose verifier | Domain-tied guard script | **3 reusable MIT artifacts**: zero-dependency `@claimlens/pii-airlock` (3-line ESM), `<claim-lens-badge>` (1-line Shadow DOM component), and public `StatutoryRights Desk` bridge (`callerOrigins: ["*"]`, 5-line HOCON link) |

---

## Mapping to Devpost's 4 Judging Criteria (4 x 25%)

### 1. Technological Implementation (25%)

- Implements the full **Worldwide Agentic Web MVP Profile 0.3** contract (`a54a1e499ad0f8166752795cb13210b87b4eb0e9`) across two independent static HTTPS origins, bundling 36 unmodified upstream `runtime/` files per site and zero `class` coded tools.
- Separates top-level page actions (`availability: "local-only"` in `site-actions.js`) from DOM-free cross-origin bridge actions (`availability: "bridge"`, `callerOrigins: ["*"]` in `bridge/bridge-actions.js`), keeping all `effect: "read"` actions strictly DOM-pure while driving UI telemetry from `engine.trace` (`TraceBus`).
- Enforces strict `sly_data` scoping (`allow.to_downstream.sly_data: false`, `from_downstream.sly_data: false`, explicit `to_upstream.sly_data` allowlist), direct browser BYOK / Mozilla Otari (`https://api.otari.ai/api/v1` + automatic EU routing), and `AirlockKeyRelayError` / `AirlockLeakError` fetch guards.
- Proven live by [GitHub Actions Run #51099603545](https://github.com/AshunFeiyu/claimlens/actions/runs/51099603545): **60/60 passing tests** (`npm test`), `build_network.mjs --check` exit `0`, live HTTP headers `20/20 PASS`, live `check_partner.mjs` `3/3 PASS` (`0 errors, 0 warnings`), and live Stage-1 `check_site.mjs` `Result: PASS` on both origins (Origin 1 `27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO`; Origin 2 `26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO`).

### 2. Design (25%)

- Unified **Obsidian Telemetry** light-table aesthetic (`#05070B` void canvas, `#0B1018` graphite surfaces, `1px` specular borders, tabular monospace readouts) with distinct origin signal colors: Cryo Emerald (`#10E89F`, accessible `#0A7B56` primary at `5.28:1`) on Origin 1 and Orbital Cyan (`#00E5FF`, accessible `#086E82` primary at `5.74:1`) on Origin 2.
- Interactive `960x300` SVG airlock topology visualizes packet flow, red-team crimson shockwave quarantine, Helios Amber consent gating, and cross-origin handoff alongside a synchronized Raw vs. Redacted Diff, live Verdict Stream, waiting-period slider, and open Light DOM `#agent-app`.
- Audited at `2x` Retina across `1440x900` desktop and `390x844` mobile viewports with `0px` horizontal overflow and `0` console errors ([`docs/qc-frames/qc-report.json`](./docs/qc-frames/qc-report.json)).

### 3. Potential Impact (25%)

- Addresses real payer-side medical denial pain points across both the US and China: identifying `$12,330.00` in unlawful OON emergency overcharges, `$185,200.00` in annual oncology specialty-drug exposure requiring `<= 72h` concurrent IRO action, and `¥38,000.00` in China Art. 17 underpayments plus `银保监办发〔2021〕7号` renewal violations.
- Ships three open-source building blocks any Open Agentic Web builder can adopt in under two minutes with zero secrets: `@claimlens/pii-airlock`, `<claim-lens-badge>`, and the open-access `StatutoryRights Desk` peer node (`callerOrigins: ["*"]`).
- Enforces anti-hallucination governance (`quotePolicy: "STRUCTURED_SUMMARY_ONLY"` + primary `.gov` / `.gov.cn` links + SHA-256 corpus digest in [`docs/STATUTORY_VERIFICATION_LOG.md`](./docs/STATUTORY_VERIFICATION_LOG.md)).

### 4. Quality of the Idea (25%)

- Solves the core trust conflict of agentic healthcare on the open web: patients need multi-site agents to cross-check dense insurance policies against statutory appeal rules, yet raw medical records and government IDs must never reach model providers or third-party domains.
- Pairs a browser-local reversible PII airlock (`redact()` outbound, `rehydrate()` strictly inside the local tab) with deterministic financial calculators and a stateless, zero-PII public statutory peer so neither the LLM nor the external origin ever sees raw patient identity.

---

## Reusable Open-Source Building Blocks

### 1. 3-Line `@claimlens/pii-airlock` ESM Quickstart

Zero external dependencies; runs in modern browsers, Node `>= 22`, and DOM-free bridge workers. Full API documentation lives in [`packages/pii-airlock/README.md`](./packages/pii-airlock/README.md).

```js
import { createAirlock } from "@claimlens/pii-airlock";

const airlock = createAirlock({
  allowedApiHosts: ["api.otari.ai", "eu.api.otari.ai", "api.openai.com", "openrouter.ai"],
});
const safeFetch = airlock.wrapAgentFetch(globalThis.fetch, {
  onReceipt: (telemetry) => document.querySelector("claim-lens-badge")?.updateTelemetry(telemetry),
});
```

### 2. 1-Line `<claim-lens-badge>` Embed

Open Shadow DOM Web Component (`role="status"`, Obsidian Telemetry styling, safe to import in Node without DOM globals):

```html
<script type="module" src="./lib/pii-airlock/badge.js"></script>
<claim-lens-badge status="protected" pii-masked="7" ipi-blocked="1" receipt-hash="a94f8c21e0b3"></claim-lens-badge>
```

### 3. 5-Line `StatutoryRights Desk` Peer Linking Guide

Any Open Agentic Website can link `https://statutory-rights-desk.github.io/statutory_rights` as a stateless, zero-PII statutory peer (`callerOrigins: ["*"]` over `bridge/action-bridge.html`, exposing `list_jurisdictions`, `lookup_statutory_rights`, and `check_appeal_deadline`):

```hocon
// 1. Add to your front agent's tools[] & link_labels in network.hocon:
"tools": ["website_get_site_state", "https://statutory-rights-desk.github.io/statutory_rights"],
"link_labels": { "https://statutory-rights-desk.github.io/statutory_rights": "StatutoryRights Desk" },
// 2. Allow Origin 2 in agent-manifest.json (peer_policy.mode: "closed"):
"allowed_peers": ["https://statutory-rights-desk.github.io"]
```

---

## Exact Verification & Reproduction Commands

All commands run from the repository root using `node` or `npm` (Node `>= 22.0.0`, zero external npm packages required).

### Local Dual-Origin Build, Tests & Stage-1 Conformance

```bash
# 1. Build both static sites for local dual-origin verification and check zero network drift
npm run build:local
npm run check:network

# 2. Run the full 60-test suite (22 pii-airlock + 12 domain-core + 4 safety + 13 Origin 1 + 9 Origin 2)
npm test

# 3. Run the automated local dual-origin harness (127.0.0.1:8080 + localhost:8081):
#    executes 3 check_partner.mjs directions + both check_site.mjs --scripted-only --local-site runs
npm run verify:local
```

Manual dual-origin serving (two terminals, distinct loopback origins `127.0.0.1` vs `localhost`):

```bash
node vendor/agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/claimlens --port 8080 --open-as 127.0.0.1
node vendor/agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/statutory-rights-desk --port 8081 --open-as localhost
```

### Live Public HTTPS Verification

```bash
# Build production static bundles targeting https://claimlens-web.github.io and https://statutory-rights-desk.github.io
npm run build:prod
npm run check:network

# Automated live header, CORS, bridge, and Stage-1 conformance audit across both public origins
npm run verify:live

# Direct upstream CLI checks against live HTTPS URLs (zero secrets required)
node vendor/agentic-web/skills/agentify-website/scripts/check_partner.mjs https://statutory-rights-desk.github.io/statutory_rights --origin https://claimlens-web.github.io
node vendor/agentic-web/skills/agentify-website/scripts/check_partner.mjs https://statutory-rights-desk.github.io/statutory_rights
node vendor/agentic-web/skills/agentify-website/scripts/check_partner.mjs https://claimlens-web.github.io/claimlens
node vendor/agentic-web/conformance/check_site.mjs --scripted-only https://claimlens-web.github.io/
node vendor/agentic-web/conformance/check_site.mjs --scripted-only https://statutory-rights-desk.github.io/
```

Optional live-model `P2` conformance check (uses your own key in memory only; never stored in site files):

```bash
CONFORMANCE_OTARI_API_KEY="YOUR_API_KEY_HERE" node vendor/agentic-web/conformance/check_site.mjs https://claimlens-web.github.io/
CONFORMANCE_OTARI_API_KEY="YOUR_API_KEY_HERE" node vendor/agentic-web/conformance/check_site.mjs https://statutory-rights-desk.github.io/
```

---

## Repository Structure

```text
.
├── .github/workflows/              # Daily live conformance & uptime monitor (live-conformance.yml)
├── LICENSE                         # MIT License + Apache-2.0 Third-Party Notice for upstream runtime/
├── package.json                    # Zero-dependency Node >=22 ESM scripts
├── deploy.config.json              # Local & production dual-origin URLs
├── packages/
│   ├── pii-airlock/                # @claimlens/pii-airlock + <claim-lens-badge> + TypeScript types
│   └── domain-core/                # Pure DOM-free policy math, 3 synthetic cases, US/CN statutory corpus
├── sites/
│   ├── claimlens/                  # Origin 1 static bundle + unmodified runtime/ + 13 runtime tests
│   └── statutory-rights-desk/      # Origin 2 static bundle + unmodified runtime/ + 9 runtime tests
├── scripts/                        # build-sites, verify-local-conformance, verify-live-conformance, capture-visual-qc
├── tests/                          # Unit & invariant tests (pii-airlock, policy-math, statutory-desk, irreversible-safety)
├── docs/                           # Statutory verification log, conformance JSON reports, QC captures, Devpost packet
└── vendor/agentic-web/             # Pinned upstream reference spec & conformance suite (a54a1e49)
```

---

## Disclaimer & License

> **Structured Statutory Reference — Informational Audit Aid, Not Legal Advice.** All statutory records in `StatutoryRights Desk` carry `quotePolicy: "STRUCTURED_SUMMARY_ONLY"` paired with primary official `.gov` / `.gov.cn` source URLs. Built-in demo records use synthetic patient identifiers.

Original code, packages, sites, tests, and documentation are released under the **MIT License**. Unmodified Open Agentic Web browser runtime files under `sites/*/runtime/` remain licensed under the **Apache License, Version 2.0** (Cognizant AI Labs). See [`LICENSE`](./LICENSE) for full terms.
