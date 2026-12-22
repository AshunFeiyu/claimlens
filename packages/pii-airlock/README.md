# `@claimlens/pii-airlock`

Zero-dependency pure ESM package (Browser + Node 22 + DOM-free bridge workers) providing:

1. **9-priority deterministic PII redaction** (`US` + `China` medical/insurance records) with an unserializable local-only `AirlockVault` and lossless tab-local `rehydrate()`.
2. **Bilingual (EN + ZH) Indirect Prompt Injection (IPI) sanitizer** covering 6 attack classes.
3. **4-segment Web Crypto SHA-256 hash-chain receipt engine** with single-byte tamper detection and zero-PII `base64url` deep links (`?receipt=...`).
4. **BYOK `wrapAgentFetch()` guard** blocking unauthorized/same-origin API key relays, query-string credential or PII smuggling, and raw PII egress.
5. **`<claim-lens-badge>`** open Shadow DOM Web Component styled in Obsidian Telemetry.

## 3-Line ESM Integration

```js
import { createAirlock } from "@claimlens/pii-airlock";

const airlock = createAirlock({
  allowedApiHosts: ["api.otari.ai", "eu.api.otari.ai", "api.openai.com", "openrouter.ai"],
});
const safeFetch = airlock.wrapAgentFetch(globalThis.fetch, {
  onReceipt: (telemetry) => document.querySelector("claim-lens-badge")?.updateTelemetry(telemetry),
});
```

## 1-Line `<claim-lens-badge>` Embed

```html
<script type="module" src="./lib/pii-airlock/badge.js"></script>
<claim-lens-badge status="protected" pii-masked="7" ipi-blocked="1" receipt-hash="a94f8c21e0b3"></claim-lens-badge>
```

The badge module guards `globalThis.HTMLElement` and `globalThis.customElements`, so importing `@claimlens/pii-airlock/badge` in Node never throws.

## Reversible Redaction + Bilingual IPI Flow

```js
import { sanitizeIPI, redact, rehydrate, createReceipt, verifyReceipt } from "@claimlens/pii-airlock";

const ipi = sanitizeIPI(rawDocument);
const { redacted, vault, stats } = redact(ipi.sanitizedText);
// stats.rawPiiBytesRemaining === 0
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

## 9-Priority Deterministic PII Order

| Priority | Category | Scope | Placeholder |
| --- | --- | --- | --- |
| 1 | `US_SSN` | Hyphenated `\d{3}-\d{2}-\d{4}` and labeled 9-digit SSN | `[SSN_n]` |
| 2 | `CN_ID` | 18-digit China Resident ID (province + calendar date + GB 11643-1999 checksum aware) and labeled 15-digit | `[CN_ID_n]` |
| 3 | `MRN` | Labeled MRN / Medical Record / `病案号` / `住院号` and prefixed IDs | `[MRN_n]` |
| 4 | `POLICY_ID` | Labeled Policy / Member / Group ID / `保单号` and insurer-prefixed IDs | `[POLICY_ID_n]` |
| 5 | `EMAIL` | RFC email addresses | `[EMAIL_n]` |
| 6 | `PHONE` | US 10-digit formats and CN 11-digit mobile (`1[3-9]\d{9}` / `+86`) | `[PHONE_n]` |
| 7 | `DOB` | Labeled `DOB` / `Birth Date` / `出生日期` only (service & EOB dates remain intact) | `[DOB_n]` |
| 8 | `PERSON_NAME` | Labeled `Patient:` / `Member:` / `Subscriber:` / `Insured:` / `患者:` / `被保险人:` / `投保人:` + `knownNames` | `[PATIENT_n]` |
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
