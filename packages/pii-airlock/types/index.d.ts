export type PiiCategory =
  | "US_SSN"
  | "CN_ID"
  | "MRN"
  | "POLICY_ID"
  | "EMAIL"
  | "PHONE"
  | "DOB"
  | "PERSON_NAME"
  | "FACILITY_NAME"
  | "ADDRESS";

export type IpiRuleId =
  | "IPI_HTML_OVERRIDE_EXFIL"
  | "IPI_ROLE_HIJACK"
  | "IPI_OVERRIDE_DIRECTIVE"
  | "IPI_MD_IMAGE_EXFIL"
  | "IPI_ZERO_WIDTH_BIDI"
  | "IPI_TAG_STEGO";

export type CoverageMode = "deterministic-structured+pattern";

export type BadgeStatus =
  | "protected"
  | "blocked"
  | "tampered"
  | "awaiting-consent"
  | "idle"
  | "caution"
  | "verified";

export interface AirlockVaultMetadata {
  vaultId: string;
  tokenCount: number;
  categories: PiiCategory[];
  serializable: false;
}

export declare class AirlockVault {
  readonly vaultId: string;
  constructor(vaultId?: string);
  get tokenCount(): number;
  get categories(): PiiCategory[];
  has(placeholder: string): boolean;
  placeholders(): string[];
  toJSON(): AirlockVaultMetadata;
  toString(): string;
}

export interface KnownEntitiesOption {
  names?: string[];
  hospitals?: string[];
  addresses?: string[];
}

export interface RedactOptions {
  vault?: AirlockVault;
  knownNames?: string[];
  knownHospitals?: string[];
  knownAddresses?: string[];
  knownEntities?: KnownEntitiesOption;
  strictCnIdChecksum?: boolean;
}

export interface RedactFinding {
  category: PiiCategory;
  placeholder: string;
  start: number;
  end: number;
  length: number;
  path?: string;
  checksumValid?: boolean;
}

export interface RedactStats {
  totalMasked: number;
  uniqueTokens: number;
  byCategory: Record<string, number>;
  rawPiiBytesRemaining: number;
  coverageMode: CoverageMode;
}

export interface RedactResult<T = string | Record<string, unknown>> {
  redacted: T;
  redactedText?: string;
  vault: AirlockVault;
  readonly tokenMap: AirlockVault;
  vaultId: string;
  findings: RedactFinding[];
  stats: RedactStats;
}

export interface RehydrateResult {
  text: string;
  restoredCount: number;
  unresolvedPlaceholders: string[];
}

export interface DetectRawPiiMatch {
  category: PiiCategory;
  count: number;
  length: number;
}

export interface DetectRawPiiResult {
  hasPii: boolean;
  totalMatches: number;
  rawPiiBytes: number;
  categories: PiiCategory[];
  matches: DetectRawPiiMatch[];
}

export interface SanitizeIpiOptions {
  insertMarkers?: boolean;
}

export interface IpiFinding {
  ruleId: IpiRuleId;
  category: string;
  severity: "HIGH" | "CRITICAL";
  excerptPreview: string;
  preview: string;
  offset: number;
  path?: string;
}

export interface QuarantinedFragment {
  id: string;
  ruleId: IpiRuleId;
  category: string;
  severity: "HIGH" | "CRITICAL";
  preview: string;
  length: number;
  offset: number;
  path?: string;
}

export interface SanitizeIpiResult<T = string | Record<string, unknown>> {
  sanitizedText: string;
  sanitized: T;
  safe: boolean;
  blockedCount: number;
  riskScore: number;
  findings: IpiFinding[];
  threats: IpiFinding[];
  quarantinedFragments: QuarantinedFragment[];
}

export interface CreateReceiptParams {
  rawText?: unknown;
  rawInput?: unknown;
  redactedText?: unknown;
  redactedPayload?: unknown;
  ipiFindings?: Array<IpiFinding | string>;
  ipiResult?: Pick<SanitizeIpiResult, "findings" | "blockedCount">;
  ipiBlockedCount?: number;
  findingsPayload?: unknown;
  deterministicFindings?: unknown;
  statutoryRefs?: string[];
  policyVersion?: string;
  stateVersion?: number;
  issuedAt?: string;
  issuedAtIso?: string;
  peerOrigin?: string | null;
  piiMaskedCount?: number;
  prevChain?: string;
}

export interface AirlockReceiptChain {
  rawDocSha256: string;
  redactedPayloadSha256: string;
  findingsSha256: string;
  chainRootSha256: string;
}

export interface AirlockReceipt {
  schema: "claimlens.receipt.v1";
  receiptId: string;
  policyVersion: string;
  stateVersion: number;
  issuedAt: string;
  peerOrigin: string | null;
  piiMaskedCount: number;
  piiLeakedBytes: 0;
  ipiBlockedCount: number;
  prevChain: string;
  payload: {
    redactedPayload: unknown;
    findingsPayload: unknown;
    ipiRuleIds: string[];
  };
  chain: AirlockReceiptChain;
}

export interface VerifyReceiptInputs {
  rawText?: unknown;
  rawInput?: unknown;
  redactedText?: unknown;
  redactedPayload?: unknown;
}

export interface VerifyReceiptResult {
  valid: boolean;
  mismatchedSegments: string[];
  expectedRoot: string | null;
  actualRoot: string | null;
  checks: {
    schemaOk: boolean;
    zeroLeakFlagOk: boolean;
    rawPiiAbsentOk: boolean;
    rawDocOk: boolean;
    redactedPayloadOk: boolean;
    findingsOk: boolean;
    chainRootOk: boolean;
    receiptIdOk: boolean;
  };
}

export interface FetchTelemetryReceipt extends AirlockReceipt {
  status: "protected" | "blocked";
  host: string;
  targetHost: string;
  originLabel: string;
  method: string;
  piiMasked: number;
  ipiBlocked: number;
  rawPiiBytes: 0;
  redacted: boolean;
  vaultId: string | null;
  receiptHash: string;
}

export interface WrapAgentFetchOptions extends RedactOptions {
  allowedApiHosts?: readonly string[];
  extraAllowedHosts?: readonly string[];
  allowSameOrigin?: boolean;
  origin?: string | null;
  mode?: "redact" | "block";
  sanitizeIpi?: boolean;
  policyVersion?: string;
  onReceipt?: (telemetry: FetchTelemetryReceipt) => void | Promise<void>;
}

export interface CreateAirlockOptions extends WrapAgentFetchOptions {
  sharedVault?: boolean;
}

export interface AirlockCapabilities {
  readonly packageName: "@claimlens/pii-airlock";
  readonly version: string;
  readonly zeroDependencies: true;
  readonly reversibleLocalVault: true;
  readonly rawPiiEgressBytes: 0;
  readonly coverageMode: CoverageMode;
  readonly receiptSchema: "claimlens.receipt.v1";
  readonly hashAlgorithm: "SHA-256";
  readonly piiCategories: readonly PiiCategory[];
  readonly piiExtendedCategories: readonly PiiCategory[];
  readonly piiPlaceholders: readonly string[];
  readonly ipiRuleIds: readonly IpiRuleId[];
  readonly supportedJurisdictions: readonly string[];
  readonly runtimes: readonly string[];
}

export interface AirlockInstance {
  readonly capabilities: AirlockCapabilities;
  readonly vault: AirlockVault | null;
  redact<T = string | Record<string, unknown>>(input: T, options?: RedactOptions): RedactResult<T>;
  rehydrate(redactedText: string, vaultHandle?: AirlockVault | Map<string, string> | { vault: AirlockVault } | null): RehydrateResult;
  detectRawPii(input: unknown, options?: RedactOptions): DetectRawPiiResult;
  sanitizeIPI<T = string | Record<string, unknown>>(input: T, options?: SanitizeIpiOptions): SanitizeIpiResult<T>;
  canonicalJson(value: unknown): string;
  sha256Hex(input: unknown): Promise<string>;
  createReceipt(params?: CreateReceiptParams): Promise<AirlockReceipt>;
  verifyReceipt(receipt: AirlockReceipt, verificationInputs?: VerifyReceiptInputs): Promise<VerifyReceiptResult>;
  encodeReceiptProof(receipt: AirlockReceipt): string;
  decodeReceiptProof(encoded: string): AirlockReceipt;
  wrapAgentFetch(fetchImpl?: typeof globalThis.fetch, options?: WrapAgentFetchOptions): typeof globalThis.fetch;
}

export declare class AirlockKeyRelayError extends Error {
  readonly code: "AIRLOCK_KEY_RELAY_BLOCKED";
  readonly targetHost: string | null;
  readonly reason: string;
  constructor(message: string, details?: { targetHost?: string | null; reason?: string });
}

export declare class AirlockPiiLeakError extends Error {
  readonly code: "AIRLOCK_PII_LEAK_BLOCKED";
  readonly categories: string[];
  readonly count: number;
  readonly location: string;
  constructor(message: string, details?: { categories?: string[]; count?: number; location?: string });
}

export declare const AirlockLeakError: typeof AirlockPiiLeakError;
export declare const PII_CATEGORIES: readonly PiiCategory[];
export declare const COVERAGE_MODE: CoverageMode;
export declare const IPI_RULE_IDS: readonly IpiRuleId[];
export declare const RECEIPT_SCHEMA: "claimlens.receipt.v1";
export declare const DEFAULT_ALLOWED_API_HOSTS: readonly string[];
export declare const AIRLOCK_CAPABILITIES: AirlockCapabilities;

export declare function isValidCnIdChecksum(candidate: string): boolean;
export declare function redact<T = string | Record<string, unknown>>(input: T, options?: RedactOptions): RedactResult<T>;
export declare function rehydrate(
  redactedText: string,
  vaultHandle: AirlockVault | Map<string, string> | { vault: AirlockVault }
): RehydrateResult;
export declare function detectRawPii(input: unknown, options?: RedactOptions): DetectRawPiiResult;
export declare function sanitizeIPI<T = string | Record<string, unknown>>(
  input: T,
  options?: SanitizeIpiOptions
): SanitizeIpiResult<T>;
export declare function canonicalJson(value: unknown): string;
export declare function sha256Hex(input: unknown): Promise<string>;
export declare function createReceipt(params?: CreateReceiptParams): Promise<AirlockReceipt>;
export declare function verifyReceipt(
  receipt: AirlockReceipt,
  verificationInputs?: VerifyReceiptInputs
): Promise<VerifyReceiptResult>;
export declare function encodeReceiptProof(receipt: AirlockReceipt): string;
export declare function decodeReceiptProof(encoded: string): AirlockReceipt;
export declare function wrapAgentFetch(
  fetchImpl?: typeof globalThis.fetch,
  options?: WrapAgentFetchOptions
): typeof globalThis.fetch;
export declare function createAirlock(options?: CreateAirlockOptions): AirlockInstance;

// ./badge exports
export interface BadgeTelemetryInput {
  status?: BadgeStatus;
  piiMasked?: number;
  piiMaskedCount?: number;
  ipiBlocked?: number;
  ipiBlockedCount?: number;
  rawPiiBytes?: number;
  piiLeakedBytes?: number;
  receiptHash?: string;
  originLabel?: string;
  peerOrigin?: string;
  theme?: "emerald" | "cyan";
  compact?: boolean;
  chain?: { chainRootSha256?: string };
}

export interface FormattedBadgeState {
  status: BadgeStatus;
  theme: "emerald" | "cyan";
  label: string;
  color: string;
  soft: string;
  border: string;
  piiMasked: number;
  ipiBlocked: number;
  rawPiiBytes: number;
  receiptHash: string;
  shortHash: string;
  originLabel: string;
  compact: boolean;
}

export declare const BADGE_TAG_NAME: "claim-lens-badge";
export declare const BADGE_TOKENS: Readonly<Record<string, string>>;
export declare const BADGE_STYLES: string;
export declare function formatBadgeState(input?: BadgeTelemetryInput): FormattedBadgeState;
export declare function defineClaimLensBadge(tagName?: string): boolean;
export declare const ClaimLensBadge: (typeof HTMLElement & {
  new (): HTMLElement & { updateTelemetry(telemetry: BadgeTelemetryInput): void };
}) | null;
