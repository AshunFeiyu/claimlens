# Devpost Submission Packet — ClaimLens + StatutoryRights Desk

> Submission packet for the **Open Agentic Web Challenge** (`https://cognizant-agenticweb.devpost.com/`). All live URLs, official directory registration (`cognizant-ai-labs/agentic-web#336`, Approved & Merged `2026-12-22`), public YouTube demo link, and conformance proofs below are populated and verified.

---

## 1. Devpost Project Form Fields

- **Project Title**: `ClaimLens + StatutoryRights Desk`
- **Tagline (57 / 60 chars)**: `Privacy-first medical claim auditor & browser PII airlock`
- **Origin 1 Live URL (`ClaimLens`)**: `https://claimlens-web.github.io/`
- **Origin 1 Manifest / Network**: `https://claimlens-web.github.io/agent-manifest.json` · `https://claimlens-web.github.io/claimlens.network.json`
- **Origin 2 Live URL (`StatutoryRights Desk`)**: `https://statutory-rights-desk.github.io/`
- **Origin 2 Manifest / Network**: `https://statutory-rights-desk.github.io/agent-manifest.json` · `https://statutory-rights-desk.github.io/statutory_rights.network.json`
- **Third-Party Cross-Team Peer (`Agent Customs`)**: `https://montbaga.github.io/agent-customs/agent_customs` (`allowed_peers[1]`)
- **Zero-Install Live Browser ESM SDK**: `https://claimlens-web.github.io/lib/pii-airlock/index.js` · `https://claimlens-web.github.io/lib/pii-airlock/badge.js`
- **Official Directory PR**: `https://github.com/cognizant-ai-labs/agentic-web/pull/336` (**Approved & Merged**, `2026-12-22`)
- **Public Source Repository**: `https://github.com/AshunFeiyu/claimlens`
- **Live Conformance CI Proof**: `https://github.com/AshunFeiyu/claimlens/actions/runs/51554914186`
- **Demo Video URL (`1:51`, 1440p Public YouTube)**: `https://www.youtube.com/watch?v=r5TImPYTWZQ` *(hosted player mirror: `https://claimlens-web.github.io/demo.html`, local 1080p master: `sites/claimlens/assets/demo.mp4`, WebVTT captions: `sites/claimlens/assets/demo.vtt`)*
- **Built With Tags**: `open-agentic-web`, `neuro-san`, `mozilla-otari`, `javascript`, `es-modules`, `web-crypto-api`, `web-components`, `shadow-dom`, `svg`, `github-pages`, `node.js`, `html5`, `css3`

---

## 2. Judges' 5-Second Quick-Check (Paste at Top of Devpost Story)

- Live Origin 1 (`ClaimLens` — 0-Key Interactive Light Table + Custom Paste + `Replay Recorded 2-Agent Turn (0 Key)` + BYOK/Otari): https://claimlens-web.github.io/
- Live Origin 2 (`StatutoryRights Desk` — Stateless Zero-PII Statutory Peer): https://statutory-rights-desk.github.io/
- Linked Third-Party Cross-Team Peer (`Agent Customs`, `allowed_peers[1]`): https://montbaga.github.io/agent-customs/
- Zero-Install Browser ESM Imports (`0` 404): `https://claimlens-web.github.io/lib/pii-airlock/index.js` and `https://claimlens-web.github.io/lib/pii-airlock/badge.js`
- Official Directory Registration (`cognizant-ai-labs/agentic-web#336`, Approved & Merged `2026-12-22`): https://github.com/cognizant-ai-labs/agentic-web/pull/336
- Source Code & Reusable SDK (`@claimlens/pii-airlock`, MIT): https://github.com/AshunFeiyu/claimlens
- Public Live Conformance CI Proof (unmodified `cognizant-ai-labs/agentic-web` @ `a54a1e49`): https://github.com/AshunFeiyu/claimlens/actions/runs/51554914186
- Live Stage-1 Conformance (`Criteria.VERSION = "1.0.0"`, 28 checks): Origin 1 `Result: PASS` (`27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO`, `S2 site.https` PASS, `P1/P3/P4/P5/P6` PASS, sole INFO `P2 --scripted-only`, `docs/conformance-live-origin1.json`); Origin 2 `Result: PASS` (`26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO`, `S2 site.https` PASS, `P1/P3/P5/P6` PASS, INFOs `P2 --scripted-only` & `P4` stateless read-only, `docs/conformance-live-origin2.json`); Live HTTP Headers `20/20 PASS`; Live `check_partner.mjs` `3/3 PASS` (`0 errors, 0 warnings`); CI workflow supports automatic live `P2` when `CONFORMANCE_OTARI_API_KEY` secret is set
- Verified Test Suite (`npm test`): **74/74 PASS** (`27` `@claimlens/pii-airlock`, `17` `@claimlens/domain-core`, `5` irreversible-safety & custom paste, `16` Origin 1 agentified, `9` Origin 2 agentified)

One-command zero-secret verification from the repository root:

```bash
npm test
node vendor/agentic-web/conformance/check_site.mjs --scripted-only https://claimlens-web.github.io/
node vendor/agentic-web/conformance/check_site.mjs --scripted-only https://statutory-rights-desk.github.io/
```

---

## 3. Devpost Story Copy

### Elevator Pitch

ClaimLens pairs a browser-local reversible PII airlock, live `wrapAgentFetch()` chat guard, and deterministic US/China insurance-denial calculator (`claimlens-web.github.io`) with an independent zero-PII statutory peer (`statutory-rights-desk.github.io`) and cross-team third-party peer (`Agent Customs`), proving that multi-site medical claim agents can verify statutory appeal rights and produce local SHA-256 appeal letters while keeping `0 B` of raw patient PII off the wire.

### Inspiration

Medical claim denials and Explanation of Benefits (EOB) notices trap patients between two opposing pressures: dense payer-side rules (federal No Surprises Act QPA caps, ACA 72-hour expedited reviews, HIPAA 30-day record-access rights, PRC Insurance Law Article 17 exclusion duties, and `银保监办发〔2021〕7号` renewal rules) require cross-checking statutory schedules, while those same documents carry Social Security numbers, China resident IDs, medical record numbers, dates of birth, and diagnoses that should never be uploaded to an LLM or third-party server.

Existing Open Agentic Web submissions either focus on generic manifest linters or provider-side hospital billing rates. We wanted a real-world healthcare application that targets payer-side denials and ships reusable privacy primitives any other agentic website can drop in.

### What it does

ClaimLens operates as two independent, 100% static HTTPS Open Agentic Websites plus a reusable MIT-licensed ESM package:

1. **Browser-Local Bidirectional PII Airlock, Bilingual IPI Firewall & Live `wrapAgentFetch()` Dogfooding (`@claimlens/pii-airlock`)**: Before any prompt or cross-origin request leaves the browser, deterministic JavaScript strips 6 bilingual (EN + ZH) indirect prompt injection classes (hidden HTML comment overrides, `[SYSTEM]` / `【系统指令】` role hijacks, override directives, Markdown exfil beacons, zero-width/BiDi controls, and Unicode Tag steganography) into a Quarantine Sink. It then runs 9-priority deterministic PII redaction (`coverageMode: "deterministic-structured+pattern"`, covering structured identifiers, labeled fields, and conservative unlabeled/honorific EN+ZH names) into typed placeholders (`[SSN_1]`, `[CN_ID_1]`, `[MRN_1]`, `[POLICY_ID_1]`, `[PATIENT_1]`, etc.) backed by a non-serializable local `AirlockVault` (`0 B` raw PII outbound). Inside Origin 1, `ClaimLens` dogfoods `wrapAgentFetch()` live on `#agent-app` chat traffic across all 13 official conformance LLM provider hosts, redacting user messages while leaving `system`/`assistant`/`tool`/`model`/`tools`/`stream`/`Authorization` intact and passing benign `P1`/`P2` probes byte-for-byte unchanged. After auditing completes, `rehydrate()` restores real names and policy numbers strictly inside the local browser tab to produce a ready-to-send appeal letter.
2. **Deterministic Payer-Side Claim Math (3 Instant Zero-Key Cases + Dynamic Custom Paste)**:
   - Case 1 (`us-nsa-er`, US ER EOB): `$18,450.00` billed; compares the insurer's `$13,650.00` OON assessment against the lawful `$1,320.00` in-network QPA cap (`42 U.S.C. § 300gg-111`, `45 CFR §§ 149.110, 149.410`), proving a `$12,330.00` overcharge with `166d` remaining in the ACA 180-day internal appeal window.
   - Case 2 (`us-aca-oncology`, US Oncology Specialty Drug Denial): `$15,800.00/mo` denied against a `$4,400.00` remaining in-network OOP cap, quantifying `$11,400.00` first-month savings and `$185,200.00` 12-month protected exposure, triggering `<= 72h` concurrent expedited internal/external IRO review (`45 CFR § 147.136`) and `30d` HIPAA clinical file access (`45 CFR § 164.524`).
   - Case 3 (`cn-nfra-short-term`, China Short-Term Medical Renewal & Art. 17 Audit): `¥128,400.00` total bill; compares the insurer's `¥28,000.00` offer against the `¥66,000.00` Article 17 payout (`¥38,000.00` underpayment), flags `+6d` overdue past the 30-day statutory adjudication cap (PRC Insurance Law Art. 23), provides an interactive waiting-period slider (**Day 45** inside waiting period vs **Day 112** cleared), and flags prohibited `自动续保` / `承诺续保` / `终身限额` wording under `银保监办发〔2021〕7号`.
   - Dynamic `Custom Paste` Mode (`extractCustomClaimFields` / `evaluateCustomClaim`): Parses arbitrary pasted US or China EOB/denial text into exact integer cents (`parseAmountToCents` / `parsePctToBps`), auto-detects `US-FED` vs `CN-NFRA`, exposes 4 editable amount overrides (`grossBilled`, `payerAssessedOrOffer`, `allowedOrSocial`, `deductible`, plus coinsurance), and generates a dynamic US (English) or CN (Chinese) custom appeal letter (`buildAppealLetter`) with zero hardcoded Case 1/2/3 text.
3. **Multi-Origin Interop (`StatutoryRights Desk` + Third-Party `Agent Customs`) & Zero-Key 2-Agent Replay**: Clicking `Query StatutoryRights Desk` (or asking the assistant in BYOK/Otari chat) presents an explicit Consent Card showing the exact `< 140`-character zero-PII query payload before calling Origin 2 (`https://statutory-rights-desk.github.io/statutory_rights`, `allowed_peers[0]`) over `nsdeploy-actions-v1`. Origin 2 is stateless, read-only, exposes `list_jurisdictions`, `lookup_statutory_rights`, and `check_appeal_deadline` to any peer (`callerOrigins: ["*"]`), and runs a `RAW_PII_REJECTED` scanner that refuses raw identifiers without echoing input. Origin 1 also links independent third-party cross-team peer `Agent Customs` (`https://montbaga.github.io/agent-customs/agent_customs`, `allowed_peers[1]`) so visitors can inspect external agent networks for conformance and hidden prompt-injection risks using public `https://` URLs only. For judges without an API key, clicking **`Replay Recorded 2-Agent Turn (0 Key)`** steps through a badged 5-beat recorded trace of Sample Query #3 (case switch -> airlock -> Origin 2 consent -> 2-agent delegation -> confirmed SHA-256 receipt) without altering `mock: false` or `runtime/`.
4. **3-Layer Irreversible Appeal Receipt & Tamper-Aware `<claim-lens-badge>`**: Sealing a 4-segment Web Crypto SHA-256 appeal receipt (`issue_appeal_receipt`) requires a read-only pre-flight check, a monotonic `expectedVersion` optimistic lock, and an explicit `<dialog class="assistant-review">` listing every argument (`0` writes on Decline or Escape). The resulting zero-PII `?receipt=` deep link recomputes all four SHA-256 segments locally; running the 1-click single-byte tamper check switches `<claim-lens-badge>` to its dedicated `tampered` (`TAMPER DETECTED`) crimson status separate from `blocked` (`IPI QUARANTINED`).
5. **Zero-404 Reusable Community Building Blocks**: Any Open Agentic Website can import `@claimlens/pii-airlock` directly via live Browser ESM (`https://claimlens-web.github.io/lib/pii-airlock/index.js`), embed `<claim-lens-badge>` via `https://claimlens-web.github.io/lib/pii-airlock/badge.js`, or link `StatutoryRights Desk` as a public statutory peer in 5 lines of HOCON/manifest configuration.

### How we built it

- **Strict MVP Profile 0.3 Compliance**: Both sites copy all 36 files of the unmodified upstream `runtime/` from `cognizant-ai-labs/agentic-web` (`a54a1e499ad0f8166752795cb13210b87b4eb0e9`) and generate `.network.json`, `agent-mcp.json`, `.well-known/*`, and `bridge/*` exclusively through upstream `build_network.mjs` verified with `--check`.
- **Decoupled Agent Topologies & `sly_data` Containment**: Origin 1 uses a 2-agent network (`claim_triage_concierge` at `tools[0]` with CRUSE v1 + `appeal_packet_specialist` owning the sole irreversible action). `claim_triage_concierge` sets `allow.to_downstream.sly_data: false` and `from_downstream.sly_data: false` so local vault handles and private rehydrated letters can never leak across origins, while `to_upstream.sly_data` exports only `receipt_hash`, `rehydrated_appeal_ready`, and `private_rehydrated_letter`. Origin 2 runs a lean 1-agent network (`statutory_rights_clerk`, `max_steps: 6`) to keep cross-origin token cost minimal.
- **Zero-Dependency Static Architecture**: `@claimlens/pii-airlock` and `@claimlens/domain-core` are pure ES Modules running identically in Node `>= 22`, browsers, and DOM-free bridge workers, with `scripts/build-sites.mjs` synchronizing self-contained bundles into `sites/claimlens/` and `sites/statutory-rights-desk/` for dual root-origin GitHub Pages hosting.
- **Direct BYOK / Mozilla Otari & Live `wrapAgentFetch()` Guard**: Both manifests configure `https://api.otari.ai/api/v1` with `mock: false` and `direct_byok: true`. With zero backend server, visitor API keys go straight from the browser to the chosen LLM router, enforced live inside Origin 1 by `wrapAgentFetch()` across all 13 official conformance provider hosts (`AirlockKeyRelayError` blocks unauthorized or same-origin key relays).
- **Obsidian Telemetry Craft**: Built with hardware-grade dark-canvas contrast (`#05070B` void, Cryo Emerald `#10E89F` / `#0A7B56` on Origin 1, Orbital Cyan `#00E5FF` / `#086E82` on Origin 2), an interactive `960x300` SVG airlock topology, synchronized X-Ray Diff, and open Light DOM `#agent-app` mounting.

### Challenges we ran into

- **True RFC 6454 Cross-Origin Isolation**: Deploying two apps as subpaths under a single `*.github.io` domain shares the same origin, which causes `runtime/runner.js` `requiresThirdPartyApproval()` to skip the cross-origin consent card and breaks root `/.well-known/` hosting. We architected two independent root origins (`claimlens-web.github.io` and `statutory-rights-desk.github.io`) plus local loopback isolation (`127.0.0.1:8080` vs `localhost:8081`) via a single parameterized build script (`--env local` / `--env prod`) that preserves identical tool names (`statutory_rights`).
- **Top-Level vs. Bridge Action Availability**: Upstream `runtime/runner.js` (`websiteToolRefusal`) rejects non-`"local-only"` actions on top-level pages while cross-origin hidden bridges accept only `"bridge"` actions. We split `site-actions.js` (`availability: "local-only"`) from DOM-free `bridge/bridge-actions.js` (`availability: "bridge"`, `callerOrigins: ["*"]`) sharing identical schemas and deterministic `domain-core` functions.
- **DOM-Pure Read Actions with Live Kinetic Visualization**: Conformance checks require `effect: "read"` actions to leave the document snapshot unchanged. Instead of mutating the DOM inside read tool handlers, we kept all read tools pure and subscribed the SVG topology and Verdict Stream to `engine.trace` (`TraceBus`) events in the browser layer.
- **Accessible Dark-Theme Runtime Overrides**: Upstream `runtime/ui.js` draws white text on `--ns-primary` and copies `manifest.theme.primary` inline onto `#agent-app`. Locking `manifest.theme.primary` and CSS tokens to `#0A7B56` (`5.28:1`) on Origin 1 and `#086E82` (`5.74:1`) on Origin 2 prevented contrast regressions while preserving bright `#10E89F` / `#00E5FF` telemetry accents.
- **Anti-Leakage Serialization & Zero Fabricated Law Quotes**: Making `AirlockVault` unserializable (`toJSON()` returning metadata only) ensures an accidental `JSON.stringify()` cannot dump raw PII. For statutory text, we enforced `quotePolicy: "STRUCTURED_SUMMARY_ONLY"` across all 6 records verified against official `.gov` and `.gov.cn` sources in `docs/STATUTORY_VERIFICATION_LOG.md`.

### Accomplishments that we're proud of

- **74/74 Automated Tests Passing** with zero external npm dependencies: `@claimlens/pii-airlock` (`27` tests covering 13-provider `wrapAgentFetch()`, unlabeled EN+ZH names, and `tampered` badge state), `@claimlens/domain-core` (`17` tests covering 3 cases, custom EOB parsing, 4 overrides, dynamic US/CN appeal letters, and statutory desk), irreversible-safety & custom paste (`5` tests), Origin 1 agentified runtime (`16` tests), and Origin 2 agentified runtime (`9` tests).
- **Official Directory Inclusion**: Both `ClaimLens` and `StatutoryRights Desk` were **Approved & Merged** (`2026-12-22`) into `cognizant-ai-labs/agentic-web/docs/agentic_websites.md` via [PR #336](https://github.com/cognizant-ai-labs/agentic-web/pull/336), alongside cross-team peer interop with `Agent Customs`.
- **Live Dual-Origin Stage-1 Conformance & Real-Model Tool Schema Proof**: Verified in public GitHub Actions ([Run #51554914186](https://github.com/AshunFeiyu/claimlens/actions/runs/51554914186)) against unmodified `cognizant-ai-labs/agentic-web` @ `a54a1e49`: `74/74` automated tests PASS, Origin 1 `Result: PASS` (`27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO`, `docs/conformance-live-origin1.json`), Origin 2 `Result: PASS` (`26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO`, `docs/conformance-live-origin2.json`), live HTTP headers `20/20 PASS` (`HTTP 200`, `ACAO: *`, zero `X-Frame-Options`, JS MIME), live `check_partner.mjs` `3/3 PASS` (`0 errors, 0 warnings`) plus third-party `Agent Customs` `check_partner.mjs` PASS, and `build_network.mjs --check` exit `0`. All `18/18` serialized OpenAI tool schemas across all 3 agents (`10` front concierge + `4` specialist including irreversible `website_issue_appeal_receipt` + `4` Origin 2 clerk) were also verified live against Google AI Studio (`generativelanguage.googleapis.com/v1beta/openai/chat/completions`, HTTP `200`, live `wrapAgentFetch()` PII redaction confirmed). The daily CI workflow automatically enables live `P2` (`--live-model`) when `CONFORMANCE_OTARI_API_KEY` is configured as a repository secret and validates only our own origins so external peer uptime cannot break CI.
- **2x Retina Desktop & Mobile Visual QC**: Verified across 5 headless Chrome captures (`1440x900` and `390x844`) with `0px` horizontal overflow, `0` console errors, and compact Light DOM (`< 550` nodes).
- **Three Zero-404 Open-Source Building Blocks**: Live Browser ESM `@claimlens/pii-airlock` (`https://claimlens-web.github.io/lib/pii-airlock/index.js`), `<claim-lens-badge>` (`https://claimlens-web.github.io/lib/pii-airlock/badge.js`), and the public `StatutoryRights Desk` bridge ready for any Open Agentic Web site to reuse.

### What we learned

- Deterministic calculators and LLM agents work best with a strict division of labor: code computes cents, statutory day counts, SHA-256 chains, and PII boundaries, while the browser-hosted agent network coordinates triage, cross-origin consent, and clear visitor explanations.
- Bidirectional browser-local redaction (`redact()` outbound, `rehydrate()` locally) resolves a real usability barrier of one-way privacy filters: patients still walk away with a complete, named appeal letter while never transmitting raw identifiers to external infrastructure.
- Treating `check_site.mjs`, `check_partner.mjs`, and `build_network.mjs --check` as continuous engineering gates catches subtle interoperability bugs (nested `sly_data` keys, JSON Schema keyword subsets, CORS redirects, and pre-consent network calls) before deployment.

### What's next

- Expand `StatutoryRights Desk` beyond US federal and China NFRA baselines to US state-level external review rules and provincial Chinese medical-insurance supplemental regulations, preserving the primary-source verification log and SHA-256 corpus digest.
- Add optional browser-local PDF text extraction via WebAssembly so visitors can drop redacted EOB PDFs locally with zero server upload.
- Publish `@claimlens/pii-airlock` directly to the npm registry (alongside the already-live zero-install Browser ESM endpoints on `claimlens-web.github.io/lib/pii-airlock/`) and keep both root origins monitored daily through and beyond the judging window.

---

## 4. YouTube Upload Metadata (`< 2 min` Real Browser Demo)

- **Upload File**: `sites/claimlens/assets/demo.mp4` (`1080p`, `< 2 min`, real Chrome interaction)
- **Captions File**: `sites/claimlens/assets/demo.vtt`
- **YouTube Title**: `ClaimLens — Browser PII Airlock & Dual-Origin Medical Claim Auditor (Open Agentic Web)`
- **YouTube Description**:

```text
ClaimLens + StatutoryRights Desk is a privacy-first, dual-origin Open Agentic Web application and zero-dependency ESM SDK (@claimlens/pii-airlock) built for the Devpost Open Agentic Web Challenge (MVP Profile 0.3).

Live Origin 1 (ClaimLens): https://claimlens-web.github.io/
Live Origin 2 (StatutoryRights Desk): https://statutory-rights-desk.github.io/
Open-Source Repository (MIT): https://github.com/AshunFeiyu/claimlens

Chapters:
0:00 Red-Team Bilingual IPI Quarantine Cold Open (Case 1 US ER EOB)
0:14 Bidirectional Local PII Airlock (0 B Raw PII Outbound), $12,330 Overcharge Math & Live Custom EOB Paste ($9,000 -> $5,300)
0:24 Case 2 (72h Oncology IRO) & Case 3 China NFRA Waiting-Period Slider (Day 45 -> Day 112)
0:38 Dual-Origin Zero-PII Consent Card -> StatutoryRights Desk (Origin 2) -> SHA-256 Appeal Receipt, Local Rehydration & Tamper Detected Badge
1:12 Zero-Key 2-Agent Replay + Open Light DOM Agent Graph (ClaimLens, StatutoryRights Desk, Agent Customs)
1:26 Zero-404 Live Browser ESM SDK (@claimlens/pii-airlock + <claim-lens-badge>) & 74/74 Tests + Live Stage-1 Conformance Proof

Disclaimer: Structured Statutory Reference — Informational Audit Aid, Not Legal Advice. Built-in demo cases use synthetic patient data.
```

- **YouTube Tags**: `Open Agentic Web`, `Cognizant AI Labs`, `Mozilla Otari`, `Neuro SAN`, `PII Redaction`, `Prompt Injection Defense`, `Medical Claim Denial`, `No Surprises Act`, `HIPAA`, `Web Crypto SHA-256`, `BYOK AI`, `Privacy First AI`

---

## 5. Official Directory Registration (`cognizant-ai-labs/agentic-web#336` — Approved & Merged)

- **Status**: **Approved & Merged** on `2026-12-22` ([`cognizant-ai-labs/agentic-web#336`](https://github.com/cognizant-ai-labs/agentic-web/pull/336))
- **Target File**: `docs/agentic_websites.md` in `https://github.com/cognizant-ai-labs/agentic-web`

### Merged Rows in `docs/agentic_websites.md`

```markdown
|https://claimlens-web.github.io/|ClaimLens|Privacy-first medical claim denial and EOB auditor with a browser-local bidirectional PII airlock (`0 B` raw PII outbound, local `rehydrate()` appeal letters), bilingual EN/ZH indirect prompt injection quarantine, deterministic US/China payer-side math, 3-layer confirmed SHA-256 appeal receipts, and direct BYOK / Mozilla Otari support. Calls partner StatutoryRights Desk after a zero-PII consent card. Callable by peers: `get_airlock_capabilities` read bridge. Open-source MIT SDK (`@claimlens/pii-airlock` + `<claim-lens-badge>`): https://github.com/AshunFeiyu/claimlens| AshunFeiyu | [Link](https://claimlens-web.github.io/claimlens.network.json) |
|https://statutory-rights-desk.github.io/|StatutoryRights Desk|Stateless, zero-PII public statutory reference desk for US federal (ERISA, ACA, No Surprises Act, HIPAA) and China (NFRA `银保监办发〔2021〕7号`, PRC Insurance Law Arts. 16/17/23/24) health insurance appeal rights and deterministic deadline math, with primary `.gov`/`.gov.cn` links and a `RAW_PII_REJECTED` defense-in-depth guard. Callable by peers: its bridge shares `list_jurisdictions`, `lookup_statutory_rights`, and `check_appeal_deadline` with any site (`callerOrigins: ["*"]`). Open-source MIT: https://github.com/AshunFeiyu/claimlens| AshunFeiyu | [Link](https://statutory-rights-desk.github.io/statutory_rights.network.json) |
```

### Merged PR Verification Record

- **PR Title**: `Add ClaimLens and StatutoryRights Desk to docs/agentic_websites.md`
- **Verification Record**:
  1. Verified live in [GitHub Actions Run #51099603545](https://github.com/AshunFeiyu/claimlens/actions/runs/51099603545): live HTTP headers `20/20 PASS` across both root origins (`https://claimlens-web.github.io/` and `https://statutory-rights-desk.github.io/` — `HTTP 200`, `Access-Control-Allow-Origin: *`, zero `X-Frame-Options`, JavaScript MIME on `/bridge/bridge-actions.js`).
  2. Live Stage-1 `node conformance/check_site.mjs --scripted-only`: Origin 1 `Result: PASS` (`27 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 1 INFO`, `S2 site.https` PASS, `P1/P3/P4/P5/P6` PASS, sole INFO `P2 --scripted-only`); Origin 2 `Result: PASS` (`26 PASS / 0 FAIL / 0 WARN / 0 REVIEW / 2 INFO`, `S2 site.https` PASS, `P1/P3/P5/P6` PASS, INFOs `P2 --scripted-only` & `P4` stateless read-only).
  3. Live `node skills/agentify-website/scripts/check_partner.mjs`: `3/3 PASS` (`0 errors`, `0 warnings`) for `https://statutory-rights-desk.github.io/statutory_rights` (both with `--origin https://claimlens-web.github.io` and public caller) and `https://claimlens-web.github.io/claimlens`.
