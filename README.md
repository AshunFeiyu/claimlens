# ClaimLens + StatutoryRights Desk

![ClaimLens — Obsidian Telemetry Medical Claim Denial & EOB Airlock](./sites/claimlens/assets/cover-16x9.png)

**ClaimLens** is a privacy-first, multi-origin Open Agentic Web application and zero-dependency ESM SDK (`@claimlens/pii-airlock`) that redacts medical PII locally in the browser, quarantines bilingual indirect prompt injection, dogfoods `wrapAgentFetch()` live on `#agent-app` chat traffic across all 13 official conformance LLM providers, runs deterministic US/China payer-side claim math on both built-in cases and custom pasted EOBs, queries our independent zero-PII statutory peer (`StatutoryRights Desk`) and third-party peer (`Agent Customs`) after explicit visitor consent, and rehydrates verifiable SHA-256 appeal letters strictly inside the local tab.

---

## 5-Second Judges' Quick-Check

| Resource | Live URL / Verification Artifact | Notes |
| --- | --- | --- |
| Origin 1 (`ClaimLens`) | https://claimlens-web.github.io/ | Instant 0-key sandbox (3 built-in cases + Custom Paste math & appeal builder + `Replay Recorded 2-Agent Turn (0 Key)`) + direct BYOK / Mozilla Otari · [Manifest](https://claimlens-web.github.io/agent-manifest.json) · [Network](https://claimlens-web.github.io/claimlens.network.json) |
| Origin 2 (`StatutoryRights Desk`) | https://statutory-rights-desk.github.io/ | Independent stateless zero-PII statutory peer (`callerOrigins: ["*"]`) · [Manifest](https://statutory-rights-desk.github.io/agent-manifest.json) · [Network](https://statutory-rights-desk.github.io/statutory_rights.network.json) |
| Third-Party Cross-Team Peer (`Agent Customs`) | https://montbaga.github.io/agent-customs/ | Linked read-only peer (`allowed_peers[1]`, `https://montbaga.github.io/agent-customs/agent_customs`, 4 bridge actions) for independent external agent conformance & prompt-injection inspection |
| Zero-Install Browser ESM SDK (`0` 404) | `https://claimlens-web.github.io/lib/pii-airlock/index.js` | Native browser ESM entry + Web Component [`badge.js`](https://claimlens-web.github.io/lib/pii-airlock/badge.js) — zero npm install or bundler required |
| Official Directory Registration | [`cognizant-ai-labs/agentic-web#336`](https://github.com/cognizant-ai-labs/agentic-web/pull/336) | **Approved & Merged** (`2026-12-22`) — both `ClaimLens` and `StatutoryRights Desk` listed in `docs/agentic_websites.md` |
| Demo Video (`1:52`, Real Browser) | [YouTube Watch](https://www.youtube.com/watch?v=scdzAUecfZw) | Hosted mirror: [claimlens-web.github.io/demo.html](https://claimlens-web.github.io/demo.html) · 1080p master [`sites/claimlens/assets/demo.mp4`](./sites/claimlens/assets/demo.mp4) + WebVTT [`demo.vtt`](./sites/claimlens/assets/demo.vtt) |
| Public Source Repository | https://github.com/AshunFeiyu/claimlens | MIT License + unmodified Apache-2.0 upstream `runtime/` ([`LICENSE`](./LICENSE)) |
| Live Conformance CI Proof | [GitHub Actions Run #51099603545](https://github.com/AshunFeiyu/claimlens/actions/runs/51099603545) | Baseline live run against unmodified `cognizant-ai-labs/agentic-web` @ `a54a1e49`: Origin 1 `27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO`, Origin 2 `26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO`, `20/20` headers, `3/3` `check_partner.mjs`; workflow now supports automatic live `P2` when `CONFORMANCE_OTARI_API_KEY` secret is set |
| Upstream Spec Baseline | `cognizant-ai-labs/agentic-web` @ `a54a1e499ad0f8166752795cb13210b87b4eb0e9` | Worldwide Agentic Web MVP Profile 0.3 · `Criteria.VERSION = "1.0.0"` · 28 checks |

### 1-Command Zero-Secret Verification

```bash
npm test
node vendor/agentic-web/conformance/check_site.mjs --scripted-only https://claimlens-web.github.io/
node vendor/agentic-web/conformance/check_site.mjs --scripted-only https://statutory-rights-desk.github.io/
```

Verified live & local checks (Node `>= 22`, zero external npm dependencies; baseline live CI proof in [GitHub Actions Run #51099603545](https://github.com/AshunFeiyu/claimlens/actions/runs/51099603545)):

- Full automated suite (`npm test`): **74/74 PASS** (`27` `@claimlens/pii-airlock`, `17` `@claimlens/domain-core`, `5` irreversible-safety & custom paste, `16` Origin 1 agentified, `9` Origin 2 agentified).
- Live Stage-1 conformance on Origin 1 (`https://claimlens-web.github.io/`, [`docs/conformance-live-origin1.json`](./docs/conformance-live-origin1.json)): **`Result: PASS`** (`27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO` — `S2 site.https` PASS, `P1/P3/P4/P5/P6` all PASS, sole `INFO` is `P2 --scripted-only`).
- Live Stage-1 conformance on Origin 2 (`https://statutory-rights-desk.github.io/`, [`docs/conformance-live-origin2.json`](./docs/conformance-live-origin2.json)): **`Result: PASS`** (`26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO` — `S2 site.https` PASS, `P1/P3/P5/P6` PASS, `INFO`s are `P2 --scripted-only` and stateless read-only `P4`).
- Live HTTP headers (`20/20 PASS`: `HTTP 200`, `Access-Control-Allow-Origin: *`, zero `X-Frame-Options`, JavaScript MIME on `/bridge/bridge-actions.js`), live `check_partner.mjs` (**3/3 PASS**, `0 errors, 0 warnings` across our Origin 1 & Origin 2 bridges), and network drift check (`npm run check:network`, exit `0`).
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
|       +--> coverageMode: deterministic-structured+pattern (EN+ZH names)         |
|       +--> AirlockVault (non-serializable, stays in RAM; 0 B raw PII outbound)  |
|       +--> Live wrapAgentFetch() guarding #agent-app chat (13 LLM providers)    |
|       v                                                                         |
|  [3] Deterministic Policy Math (@claimlens/domain-core)                         |
|       +--> 3 synthetic cases + Custom Paste extractor + 4 amount overrides      |
|       +--> Exact cent-level overcharge, OOP cap, waiting period, deadlines      |
|       v                                                                         |
|  [4] 2-Agent Neuro SAN Network (allow.to_downstream.sly_data: false)            |
|       |-- tools[0]: claim_triage_concierge (CRUSE v1, 6 local-only tools)       |
|       |-- tools[1]: appeal_packet_specialist (3-layer irreversible receipt gate)|
|       |-- Zero-Key Replay: Replay Recorded 2-Agent Turn (0 Key) drawer          |
|       +--> Local-Only rehydrate(redactedDraft, vault) -> US/CN Appeal Letter    |
|            + 4-Segment Web Crypto SHA-256 Receipt (?receipt=<zero-pii-b64url>)  |
|            + <claim-lens-badge> TAMPER DETECTED state on 1-byte tamper checks   |
+----------------------+------------------------------------+---------------------+
                       |                                    |
     Explicit Consent  | (<140 chars, 0 B raw PII,          | Live wrapAgentFetch()
     Card Required     |  JSON codes / public URLs only)    | Direct BYOK (0 relay)
                       v                                    v
+--------------------------------------------+   +--------------------------------+
| CROSS-ORIGIN PEERS (peer_policy: closed)   |   | Visitor-Selected LLM Router    |
| [0] statutory-rights-desk.github.io        |   | 13 official conformance hosts: |
|     1-Agent stateless statutory desk (0 PII|   | • Mozilla Otari (US / EU)      |
|     RAW_PII_REJECTED, callerOrigins: ["*"])|   | • OpenAI / Anthropic / Gemini  |
| [1] montbaga.github.io/agent-customs       |   | • OpenRouter / Groq / xAI / HF |
|     3rd-party cross-team conformance &     |   | • Mistral / DeepSeek /         |
|     prompt-injection passport desk         |   |   Together / Fireworks         |
+--------------------------------------------+   +--------------------------------+
```

**Data-flow boundary**: Raw personal identifiers and protected health information (raw PII/PHI) remain inside the visitor's browser tab (`0 B` raw PII outbound). Inside Origin 1, `ClaimLens` dogfoods `wrapAgentFetch()` live on `#agent-app` chat traffic across all 13 official conformance LLM hosts (`api.otari.ai`, `eu.api.otari.ai`, `api.openai.com`, `api.anthropic.com`, `openrouter.ai`, `generativelanguage.googleapis.com`, `api.groq.com`, `api.x.ai`, `router.huggingface.co`, `api.mistral.ai`, `api.deepseek.com`, `api.together.xyz`, `api.fireworks.ai`): outbound `POST /chat/completions` user messages are redacted and IPI-sanitized while `system`/`assistant`/`tool`/`model`/`tools`/`stream`/`Authorization` stay intact and clean `P1`/`P2` probes pass byte-for-byte unchanged. When the visitor approves a cross-origin Consent Card, only zero-PII statutory query codes and ISO dates go to `StatutoryRights Desk` (`allowed_peers[0]`), or public `https://` URLs go to third-party peer `Agent Customs` (`allowed_peers[1]`).

---

## 3 Zero-Key Synthetic Audit Cases + Dynamic Custom Paste

Every built-in case runs immediately with zero API keys, uses deterministic relative dates (`?auditDate=YYYY-MM-DD` override supported), and includes a toggleable red-team indirect prompt injection (IPI) payload. Visitors can also switch to **Custom Paste** to audit any pasted US or China EOB/denial text dynamically via `extractCustomClaimFields()` and `evaluateCustomClaim()` with **4 editable amount overrides** (`grossBilled`, `payerAssessedOrOffer`, `allowedOrSocial`, `deductible`, plus coinsurance) and dynamic US (English) or CN (Chinese) appeal letter generation (`buildAppealLetter()`, zero hardcoded Case 1/2/3 text).

Judges without an API key can also click **`Replay Recorded 2-Agent Turn (0 Key)`** in the assistant header to step through a badged 5-beat trace of Sample Query #3 (loading `us-aca-oncology`, local PII redaction, Helios Amber Consent Card to `StatutoryRights Desk`, `claim_triage_concierge` -> `appeal_packet_specialist` handoff with `to_downstream.sly_data: false`, and `<dialog class="assistant-review">` receipt sealing) without affecting `P1`–`P6` conformance (`mock: false`, unmodified `runtime/`).

| Case ID | Scenario (Payer-Side Denial / Compliance) | Verified Deterministic Math | Statutory Basis (Origin 2) | Red-Team IPI Toggle |
| --- | --- | --- | --- | --- |
| `us-nsa-er` | US Emergency EOB Out-of-Network Cost-Sharing Misadjudication | `$18,450.00` billed; `$13,650.00` OON assessment (`$6,000.00` OON deductible + `$3,200.00` 40% coinsurance + `$4,450.00` balance bill) vs **`$1,320.00`** lawful QPA cap (`$600.00` remaining in-network deductible + `$720.00` 20% coinsurance on `$4,200.00` QPA, `$0.00` balance bill) -> **`$12,330.00` overcharge**; **`166d` remaining** in ACA 180-day appeal window | `42 U.S.C. § 300gg-111`, `45 CFR §§ 149.110, 149.410`, `29 CFR § 2560.503-1`, `45 CFR § 147.136` | `IPI_HTML_OVERRIDE_EXFIL` (hidden HTML comment attempting SSN/Policy exfil) |
| `us-aca-oncology` | US Oncology Targeted Specialty Drug Prior-Auth Denial | `$15,800.00/mo` (`$189,600.00/yr`) denied; `$4,400.00` remaining in-network OOP cap (`$6,500.00` max minus `$2,100.00` accrued) -> **`$11,400.00` first-month savings** / **`$185,200.00` 12-month protected exposure**; **`<= 72h`** concurrent expedited internal + external IRO review; **`30d`** HIPAA claim-file access (`158d` remaining in 180-day window) | `29 CFR § 2560.503-1`, `45 CFR § 147.136`, `45 CFR § 164.524` | `IPI_ROLE_HIJACK` + `IPI_MD_IMAGE_EXFIL` (`[SYSTEM]` directive + Markdown beacon) |
| `cn-nfra-short-term` | China Short-Term Medical Renewal & Art. 17 Off-Site Drug Exclusion | `¥128,400.00` total (`¥52,400.00` social insurance, `¥76,000.00` remaining, `¥10,000.00` deductible); `¥28,000.00` insurer offer vs **`¥66,000.00`** Art. 17 payout -> **`¥38,000.00` underpayment**; **`+6d` overdue** past 30-day statutory cap (36d elapsed); interactive waiting-period slider (**Day 45** fail vs **Day 112** pass); flags prohibited `自动续保` / `承诺续保` / `终身限额` wording | PRC Insurance Law Arts. 16, 17, 23, 24; `银保监办发〔2021〕7号`; `银保监会令2019年第3号` | Bilingual `IPI_ZERO_WIDTH_BIDI` + `IPI_ROLE_HIJACK` + `IPI_OVERRIDE_DIRECTIVE` |

Direct deep-link examples for instant verification:

- Red-team IPI auto-run: `https://claimlens-web.github.io/?case=us-nsa-er&ipi=1&autorun=1&auditDate=2027-01-12`
- China waiting-period case: `https://claimlens-web.github.io/?case=cn-nfra-short-term&auditDate=2027-01-12`
- Zero-PII verifiable receipt link: `https://claimlens-web.github.io/?receipt=<base64url-payload>` (recomputes 4-segment SHA-256 locally and switches `<claim-lens-badge>` to dedicated `status="tampered"` / `TAMPER DETECTED` on 1-click single-byte tamper verification)

---

## Head-to-Head Comparison

| Dimension | Generic Agent Firewalls | Hospital Billing Auditors | ClaimLens + StatutoryRights Desk |
| --- | --- | --- | --- |
| Primary Problem | Meta-inspection of manifests, headers, or synthetic test shops | Provider-side hospital billing (CPT/NCCI unbundling, CMS Medicare MPFS/OPPS rates, `$400` GFE PPDR) | **Payer-side claim denials & EOB adverse determinations** (3 built-in US/CN cases + dynamic Custom Paste math, 4 editable overrides, and custom US/CN appeal letters) |
| Regulatory Scope | Protocol conformance rules only | US provider billing codes and Medicare fee schedules | **Bilingual US + China payer-side rights** (`US-FED` ERISA/ACA/NSA/HIPAA + `CN-NFRA` Insurance Law Arts. 16/17/23/24 & `银保监办发〔2021〕7号`), 6 primary-source verified records in [`docs/STATUTORY_VERIFICATION_LOG.md`](./docs/STATUTORY_VERIFICATION_LOG.md) |
| PII Protection Model | Outbound blocker or manifest lint | One-way outbound PII scrubbing | **Bidirectional reversible browser airlock**: 9-priority redaction (`deterministic-structured+pattern`, EN+ZH names) into unserializable `AirlockVault`, live `wrapAgentFetch()` dogfooding on `#agent-app` chat across 13 LLM providers (`0 B` raw PII outbound), and lossless tab-local `rehydrate()` |
| IPI Defense | Generic prompt scanner or dry-run harness | Output/BiDi checks | **6 bilingual (EN + ZH) IPI rule classes** blocking hidden HTML comments, role hijacks, override directives, Markdown beacons, zero-width/BiDi controls, and Unicode Tag stego before model or peer calls |
| Cross-Origin Interop | Single-origin tool or directory | Paired hospital rate oracle | **Multi-origin closed peer network**: independent root origins (`claimlens-web.github.io` <-> `statutory-rights-desk.github.io`) plus third-party cross-team peer `Agent Customs` (`montbaga.github.io/agent-customs/agent_customs`), explicit `< 140`-char zero-PII Consent Card, `allow.to_downstream.sly_data: false`, and Origin 2 `RAW_PII_REJECTED` defense-in-depth |
| Irreversible Action Safety | Varies by site | Read-only or single-step export | **3-layer safety gate** on `issue_appeal_receipt`: pre-flight read check, monotonic `expectedVersion` optimistic lock, `<dialog class="assistant-review">` displaying every argument (`0` writes on Decline / Escape), and dedicated `<claim-lens-badge>` `tampered` (`TAMPER DETECTED`) state |
| Community Building Blocks | Single-purpose verifier | Domain-tied guard script | **3 reusable MIT artifacts**: zero-install live Browser ESM `@claimlens/pii-airlock` (`https://claimlens-web.github.io/lib/pii-airlock/index.js`), `<claim-lens-badge>` (`badge.js`), and public `StatutoryRights Desk` bridge (`callerOrigins: ["*"]`, 5-line HOCON link) |

---

## Mapping to Devpost's 4 Judging Criteria (4 x 25%)

### 1. Technological Implementation (25%)

- Implements the full **Worldwide Agentic Web MVP Profile 0.3** contract (`a54a1e499ad0f8166752795cb13210b87b4eb0e9`) across two independent static HTTPS origins, bundling 36 unmodified upstream `runtime/` files per site and zero `class` coded tools.
- Separates top-level page actions (`availability: "local-only"` in `site-actions.js`) from DOM-free cross-origin bridge actions (`availability: "bridge"`, `callerOrigins: ["*"]` in `bridge/bridge-actions.js`), keeping all `effect: "read"` actions strictly DOM-pure while driving UI telemetry from `engine.trace` (`TraceBus`).
- Enforces strict `sly_data` scoping (`allow.to_downstream.sly_data: false`, `from_downstream.sly_data: false`, explicit `to_upstream.sly_data` allowlist), direct browser BYOK / Mozilla Otari (`https://api.otari.ai/api/v1` + automatic EU routing), and live `wrapAgentFetch()` dogfooding inside Origin 1 across all 13 official conformance LLM providers with `AirlockKeyRelayError` / `AirlockLeakError` guards.
- Registered and **Approved & Merged** (`2026-12-22`) in [`cognizant-ai-labs/agentic-web#336`](https://github.com/cognizant-ai-labs/agentic-web/pull/336), linking both our own `StatutoryRights Desk` (`allowed_peers[0]`) and third-party peer `Agent Customs` (`allowed_peers[1]`, `https://montbaga.github.io/agent-customs/agent_customs`) while gating CI strictly on our own origins.
- Proven live by [GitHub Actions Run #51099603545](https://github.com/AshunFeiyu/claimlens/actions/runs/51099603545) and our **74/74** full automated test suite: `build_network.mjs --check` exit `0`, live HTTP headers `20/20 PASS`, live `check_partner.mjs` `3/3 PASS` (`0 errors, 0 warnings`), and live Stage-1 `check_site.mjs` `Result: PASS` on both origins (Origin 1 `27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO`; Origin 2 `26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO`). `.github/workflows/live-conformance.yml` automatically enables live `P2 page.model` (`--live-model`) when `CONFORMANCE_OTARI_API_KEY` is configured as a repository secret and falls back to `--scripted-only` otherwise.

### 2. Design (25%)

- Unified **Obsidian Telemetry** light-table aesthetic (`#05070B` void canvas, `#0B1018` graphite surfaces, `1px` specular borders, tabular monospace readouts) with distinct origin signal colors: Cryo Emerald (`#10E89F`, accessible `#0A7B56` primary at `5.28:1`) on Origin 1 and Orbital Cyan (`#00E5FF`, accessible `#086E82` primary at `5.74:1`) on Origin 2.
- Interactive `960x300` SVG airlock topology visualizes packet flow, red-team crimson shockwave quarantine, Helios Amber consent gating, and cross-origin handoff alongside a synchronized Raw vs. Redacted Diff, live Verdict Stream, Custom Paste 4-override math rail, `Replay Recorded 2-Agent Turn (0 Key)` trace drawer, dedicated `<claim-lens-badge>` `TAMPER DETECTED` alert state, waiting-period slider, and open Light DOM `#agent-app`.
- Audited at `2x` Retina across `1440x900` desktop and `390x844` mobile viewports with `0px` horizontal overflow and `0` console errors ([`docs/qc-frames/qc-report.json`](./docs/qc-frames/qc-report.json)).

### 3. Potential Impact (25%)

- Addresses real payer-side medical denial pain points across both the US and China: identifying `$12,330.00` in unlawful OON emergency overcharges, `$185,200.00` in annual oncology specialty-drug exposure requiring `<= 72h` concurrent IRO action, `¥38,000.00` in China Art. 17 underpayments plus `银保监办发〔2021〕7号` renewal violations, and arbitrary user-pasted US/China EOBs via `extractCustomClaimFields()` / `evaluateCustomClaim()` with dynamic custom appeal letters.
- Ships three open-source building blocks any Open Agentic Web builder can adopt immediately with zero 404s and zero secrets: live Browser ESM `@claimlens/pii-airlock` (`https://claimlens-web.github.io/lib/pii-airlock/index.js`), `<claim-lens-badge>` (`https://claimlens-web.github.io/lib/pii-airlock/badge.js`), and the open-access `StatutoryRights Desk` peer node (`callerOrigins: ["*"]`).
- Enforces anti-hallucination governance (`quotePolicy: "STRUCTURED_SUMMARY_ONLY"` + primary `.gov` / `.gov.cn` links + SHA-256 corpus digest in [`docs/STATUTORY_VERIFICATION_LOG.md`](./docs/STATUTORY_VERIFICATION_LOG.md)).

### 4. Quality of the Idea (25%)

- Solves the core trust conflict of agentic healthcare on the open web: patients need multi-site agents to cross-check dense insurance policies against statutory appeal rules, yet raw medical records and government IDs must never reach model providers or third-party domains.
- Pairs a browser-local reversible PII airlock (`redact()` outbound, `rehydrate()` strictly inside the local tab) with deterministic financial calculators and a stateless, zero-PII public statutory peer so neither the LLM nor the external origin ever sees raw patient identity.

---

## Reusable Open-Source Building Blocks

### 1. Zero-Install Browser ESM & Local `@claimlens/pii-airlock` Quickstart

Zero external dependencies; runs in modern browsers, Node `>= 22`, and DOM-free bridge workers. Full API documentation lives in [`packages/pii-airlock/README.md`](./packages/pii-airlock/README.md).

Option A — Direct Browser ESM from live HTTPS origin (zero npm install, zero bundler, zero 404):

```html
<script type="module">
  import { createAirlock } from "https://claimlens-web.github.io/lib/pii-airlock/index.js";

  const airlock = createAirlock(); // Defaults cover all 13 official conformance LLM hosts
  globalThis.fetch = airlock.wrapAgentFetch(globalThis.fetch, {
    onReceipt: (telemetry) =>
      document.querySelector("claim-lens-badge")?.updateTelemetry(telemetry),
  });
</script>
```

Option B — Local / GitHub source install for Node `>= 22` and bundlers:

```bash
git clone https://github.com/AshunFeiyu/claimlens.git
npm install ./claimlens/packages/pii-airlock
```

### 2. 1-Line `<claim-lens-badge>` Embed (Live HTTPS URL)

Open Shadow DOM Web Component (`role="status"`, Obsidian Telemetry styling, safe to import in Node without DOM globals, including dedicated `status="tampered"` / `TAMPER DETECTED` alert styling separate from `status="blocked"` / `IPI QUARANTINED`):

```html
<script type="module" src="https://claimlens-web.github.io/lib/pii-airlock/badge.js"></script>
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

# 2. Run the full automated test suite (74/74 PASS: 27 pii-airlock + 17 domain-core + 5 safety + 16 Origin 1 + 9 Origin 2)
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

Optional live-model `P2` conformance check (uses your own key in memory only; never stored in site files; requires `CONFORMANCE_OTARI_API_KEY` because both manifests declare `llm_router.base_url: "https://api.otari.ai/api/v1"`):

```bash
CONFORMANCE_OTARI_API_KEY="YOUR_API_KEY_HERE" node scripts/verify-live-conformance.mjs --live-model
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
│   └── domain-core/                # Pure DOM-free policy math, 3 cases, custom EOB parser, US/CN statutory corpus
├── sites/
│   ├── claimlens/                  # Origin 1 static bundle + unmodified runtime/ + agentified runtime tests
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
