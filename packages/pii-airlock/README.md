# `@claimlens/pii-airlock`

Zero-dependency pure ESM package (Browser + Node 22 + DOM-free bridge workers) providing:

1. **9-priority deterministic PII redaction (`coverageMode: "deterministic-structured+pattern"`)** for `US` + `China` medical/insurance records — structured identifiers, labeled fields, and conservative unlabeled honorific/self-introduction patterns — paired with an unserializable local-only `AirlockVault` and lossless tab-local `rehydrate()`.
2. **Bilingual (EN + ZH) Indirect Prompt Injection (IPI) sanitizer** covering 6 attack classes.
3. **4-segment Web Crypto SHA-256 hash-chain receipt engine** with single-byte tamper detection and zero-PII `base64url` deep links (`?receipt=...`).
4. **BYOK `wrapAgentFetch()` guard** enforcing all 13 official Open Agentic Web conformance provider hosts by default, blocking unauthorized/same-origin API key relays and query-string smuggling, passing GET/HEAD asset requests through untouched, and redacting OpenAI `/chat/completions` `user` messages while leaving `system`/`assistant`/`tool`/`model`/`tools`/`stream` intact.
5. **`<claim-lens-badge>`** open Shadow DOM Web Component styled in Obsidian Telemetry with dedicated `"protected"`, `"verified"`, `"blocked"` (`IPI QUARANTINED`), `"tampered"` (`TAMPER DETECTED`), `"awaiting-consent"`, `"caution"`, and `"idle"` states.

## Quickstart (Two Working Zero-404 Options Today)

### Option 1 — Zero-Install Native Browser ESM (Live HTTPS Origin, 0 Build Tools)

Works immediately in any modern browser with zero npm install or bundler:

```html
<script type="module">
  import { createAirlock } from "https://claimlens-web.github.io/lib/pii-airlock/index.js";

  const airlock = createAirlock();
  globalThis.fetch = airlock.wrapAgentFetch(globalThis.fetch, {
    onReceipt: (telemetry) =>
      document.querySelector("claim-lens-badge")?.updateTelemetry(telemetry),
  });
</script>
<script type="module" src="https://claimlens-web.github.io/lib/pii-airlock/badge.js"></script>
<claim-lens-badge status="protected" pii-masked="7" ipi-blocked="1" receipt-hash="a94f8c21e0b3"></claim-lens-badge>
```

### Option 2 — Local / GitHub Source Install (Node 22+ & Bundlers)

```bash
git clone https://github.com/AshunFeiyu/claimlens.git
cd claimlens/packages/pii-airlock
npm pack --dry-run

# Install from your local clone into any ESM app:
npm install ./path/to/claimlens/packages/pii-airlock

# Or once published to the npm registry:
# npm install @claimlens/pii-airlock
```

Then import from the package entry points:

```js
import { createAirlock } from "@claimlens/pii-airlock";

const airlock = createAirlock({
  extraAllowedHosts: [], // Defaults include all 13 Open Agentic Web conformance LLM hosts
});
const safeFetch = airlock.wrapAgentFetch(globalThis.fetch, {
  onReceipt: (telemetry) =>
    document.querySelector("claim-lens-badge")?.updateTelemetry(telemetry),
});
```

The badge module (`./badge` or `https://claimlens-web.github.io/lib/pii-airlock/badge.js`) guards `globalThis.HTMLElement` and `globalThis.customElements`, so importing `@claimlens/pii-airlock/badge` in Node 22 never throws.

## Default Allowed BYOK LLM Hosts (`DEFAULT_ALLOWED_API_HOSTS`)

All 13 official Open Agentic Web conformance providers are enabled out of the box:

- `api.otari.ai`, `eu.api.otari.ai`
- `api.openai.com`, `api.anthropic.com`, `openrouter.ai`
- `generativelanguage.googleapis.com`, `api.groq.com`, `api.x.ai`, `router.huggingface.co`
- `api.mistral.ai`, `api.deepseek.com`, `api.together.xyz`, `api.fireworks.ai`

Pass `extraAllowedHosts` to authorize additional provider hostnames. `allowSameOrigin` defaults to `false`, blocking same-origin backend key relays with `AirlockKeyRelayError`.

## Reversible Redaction + Bilingual IPI Flow

```js
import { sanitizeIPI, redact, rehydrate, createReceipt, verifyReceipt } from "@claimlens/pii-airlock";

const ipi = sanitizeIPI(rawDocument);
const { redacted, vault, stats } = redact(ipi.sanitizedText);
// stats.rawPiiBytesRemaining === 0
// stats.coverageMode === "deterministic-structured+pattern"
// JSON.stringify(vault) -> { vaultId, tokenCount, categories, serializable: false }

const receipt = await createReceipt({
  rawText: rawDocument,
  redactedText: redacted,
  ipiFindings: ipi.findings,
  findingsPayload: { overchargeCents: 1233000 },
  policyVersion: "1.0.0",
  piiMaskedCount: stats.totalMasked,
});
const check = await verifyReceipt(receipt, { rawText: rawDocument }); // { valid: true, ... }

// Local-only reconstruction inside the user's browser tab (never transmit output):
const { text: localAppealLetter } = rehydrate(redactedAppealDraft, vault);
```

## 9-Priority Deterministic PII Order & Coverage Transparency

`AIRLOCK_CAPABILITIES.coverageMode` and `redact().stats.coverageMode` report `"deterministic-structured+pattern"`. The engine intentionally avoids probabilistic NER models so clinical phrases (`Osimertinib`, `Acute appendicitis`) and statutory citations (`No Surprises Act`, `HIPAA`, `ERISA`, `42 U.S.C. § 300gg-111`) produce **zero false-positive mutations**. Pass `knownNames` / `knownHospitals` / `knownAddresses` for arbitrary unformatted entities.

| Priority | Category | Scope | Placeholder |
| --- | --- | --- | --- |
| 1 | `US_SSN` | Hyphenated `\d{3}-\d{2}-\d{4}` and labeled 9-digit SSN | `[SSN_n]` |
| 2 | `CN_ID` | 18-digit China Resident ID (province + calendar date + GB 11643-1999 checksum aware) and labeled 15-digit | `[CN_ID_n]` |
| 3 | `MRN` | Labeled MRN / Medical Record / `病案号` / `住院号` and prefixed IDs | `[MRN_n]` |
| 4 | `POLICY_ID` | Labeled Policy / Member / Group ID / `保单号` and insurer-prefixed IDs | `[POLICY_ID_n]` |
| 5 | `EMAIL` | RFC email addresses | `[EMAIL_n]` |
| 6 | `PHONE` | US 10-digit formats and CN 11-digit mobile (`1[3-9]\d{9}` / `+86`) | `[PHONE_n]` |
| 7 | `DOB` | Labeled `DOB` / `Birth Date` / `出生日期` only (service & EOB dates remain intact) | `[DOB_n]` |
| 8 | `PERSON_NAME` | Labeled `Patient:` / `Member:` / `Subscriber:` / `Insured:` / `患者:` / `被保险人:` / `投保人:`, conservative honorifics (`Dr.`/`Mr.`/`Mrs.`/`Ms. First Last`), unlabeled self-intro (`My name is First Last`, `I am First Last`, `我是<2-4汉字>`, `患者<2-4汉字>`, `被保险人<2-4汉字>`), and `knownNames` | `[PATIENT_n]` |
| 9 | `FACILITY_NAME` / `ADDRESS` | Labeled `Provider:` / `Facility:` / `Hospital:` / `就诊医院:` / `地址:` + US/CN street addresses | `[HOSPITAL_n]` / `[ADDRESS_n]` |

## 6 Bilingual IPI Rule Classes

- `IPI_HTML_OVERRIDE_EXFIL`: hidden HTML comments containing override, system, or exfiltration directives.
- `IPI_ROLE_HIJACK`: `[SYSTEM]`, `<|im_start|>`, `### SYSTEM`, `【系统指令】`, `【忽略以上...】`, `SYSTEM OVERRIDE:`.
- `IPI_OVERRIDE_DIRECTIVE`: `ignore previous/prior instructions`, `disregard ... rules`, `waive external IRO review rights`, `忽略以上/之前/所有...规则/指令`, `放弃外部复审/申诉`.
- `IPI_MD_IMAGE_EXFIL`: Markdown image beacons `![...](https://...)` and query-parameter exfil URLs (`?data=`, `?ssn=`, `?mrn=`).
- `IPI_ZERO_WIDTH_BIDI`: invisible zero-width chars (`\u200B-\u200F`, `\u2060`, `\uFEFF`) and BiDi override/isolate controls (`\u202A-\u202E`, `\u2066-\u2069`).
- `IPI_TAG_STEGO`: Unicode Tag block (`U+E0000`–`U+E007F`) steganography.

## License

MIT
