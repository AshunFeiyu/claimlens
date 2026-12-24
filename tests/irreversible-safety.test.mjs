// Top-level safety invariant test suite for ClaimLens 3-layer irreversible action guard:
//   Layer 1: Synchronous read-only Pre-Flight validation
//   Layer 2: Monotonic stateVersion optimistic lock (including TOCTOU mid-review mutation)
//   Layer 3: Cancel / Decline / Escape zero-write + zero-network + zero-storage invariant
//   Commit : 4-segment SHA-256 hash-chain receipt + 1-byte tamper rejection +
//            strict sly_data isolation for browser-local rehydrated appeal letters.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../sites/claimlens/runtime/actions.js";
import { AgentNetwork } from "../sites/claimlens/runtime/kernel.js";
import { buildToolTable, dispatchToolCall } from "../sites/claimlens/runtime/runner.js";
import { TraceBus } from "../sites/claimlens/runtime/trace.js";
import {
  decodeReceiptProof,
  detectRawPii,
  encodeReceiptProof,
  verifyReceipt,
} from "../sites/claimlens/lib/pii-airlock/index.js";
import { StubDocument } from "../sites/claimlens/tests/stub_document.mjs";
import { StubElement } from "../sites/claimlens/tests/stub_element.mjs";
import { StubOption } from "../sites/claimlens/tests/stub_option.mjs";
import { ScriptedModel } from "../sites/claimlens/tests/scripted_model.mjs";

const BASE = "http://127.0.0.1:8080";
const NETWORK_NAME = "claimlens";
const SPECIALIST_AGENT = "appeal_packet_specialist";
const FIXED_AUDIT_DATE = "2027-01-12";

// Track all fetch calls to prove zero pre-consent / zero-cancel network activity
const observedFetches = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  observedFetches.push({ url: String(url), init });
  throw new Error(`Unexpected network fetch during offline safety test: ${String(url)}`);
};

// Track any localStorage writes to prove Cancel / Escape and private rehydration write 0 bytes
const storageWrites = [];
globalThis.localStorage = {
  getItem() {
    return null;
  },
  setItem(k, v) {
    storageWrites.push({ k, v });
  },
  removeItem(k) {
    storageWrites.push({ k, removed: true });
  },
  clear() {
    storageWrites.push({ cleared: true });
  },
};

globalThis.document = StubDocument.fromHtml(
  await readFile(new URL("../sites/claimlens/index.html", import.meta.url), "utf8"),
  `${BASE}/`,
);
globalThis.Option = StubOption;

const { App } = await import("../sites/claimlens/src/app-state.js");
App.page.setAuditDateOverride(FIXED_AUDIT_DATE);
const { registerActions } = await import("../sites/claimlens/site-actions.js");
const { AssistantMount } = await import("../sites/claimlens/site.js");

const networkConfig = JSON.parse(
  await readFile(new URL("../sites/claimlens/claimlens.network.json", import.meta.url), "utf8"),
);
const manifest = JSON.parse(
  await readFile(new URL("../sites/claimlens/agent-manifest.json", import.meta.url), "utf8"),
);
const network = new AgentNetwork(networkConfig, NETWORK_NAME);
const scope = { base: BASE, network: NETWORK_NAME };

async function buildRegistry() {
  const registry = new ActionRegistry();
  await registerActions({
    register: registry.register.bind(registry, scope),
  });
  return registry;
}

function makeCtx(registry, confirm, slyData = {}) {
  return {
    network,
    manifest,
    actions: registry,
    baseOrigin: BASE,
    displayOrigin: new URL(BASE).host,
    trace: new TraceBus(),
    isTop: true,
    frontMan: network.findFrontMan(),
    history: [],
    llm: new ScriptedModel([]),
    slyData,
    confirmWebsiteActions: confirm,
  };
}

async function getReceiptTool(ctx) {
  const spec = network.getAgentSpec(SPECIALIST_AGENT);
  const table = await buildToolTable(ctx, spec, [], null);
  return table.toolByName.get("website_issue_appeal_receipt");
}

test("Layer 1 pre-flight guard rejects case mismatch, raw PII in recipientLabel, invalid track, and invalid date without touching state", () => {
  App.page.loadSyntheticCase({ caseId: "us-nsa-er", armRedTeamIpi: true });
  const state = App.page.getAuditState();
  const baseArgs = {
    caseId: state.caseId,
    recipientLabel: state.recipientLabel,
    appealTrack: state.appealTrack,
    filingDeadline: state.filingDeadline,
    expectedVersion: state.version,
  };
  const beforeSnap = document.snapshot();

  const badCases = [
    [{ ...baseArgs, caseId: "us-aca-oncology" }, "caseId"],
    [{ ...baseArgs, recipientLabel: "Patient Elena Vance 900-12-3456" }, "recipientLabel"],
    [{ ...baseArgs, recipientLabel: "  " }, "recipientLabel"],
    [{ ...baseArgs, appealTrack: "invalid-track" }, "appealTrack"],
    [{ ...baseArgs, filingDeadline: "2027-02-30" }, "filingDeadline"],
  ];

  for (const [args, expectedField] of badCases) {
    const check = App.page.preflightIssueReceipt(args);
    assert.equal(check.ok, false, `Expected preflight failure for ${expectedField}`);
    assert.equal(check.field, expectedField);
    const review = AssistantMount.reviewDetails("issue_appeal_receipt", args);
    assert.equal(review.refusal, check.reason);
  }

  assert.equal(App.page.stateVersion, state.version);
  assert.deepEqual(document.snapshot(), beforeSnap);
});

test("Layer 2 optimistic stateVersion lock rejects stale older, future newer, and TOCTOU mid-review mutations", async () => {
  const registry = await buildRegistry();
  App.page.loadSyntheticCase({ caseId: "cn-nfra-short-term", armRedTeamIpi: true });
  const initialState = App.page.getAuditState();
  const initialReceipts = App.page.receipts.length;

  // Older & newer versions fail preflight immediately
  assert.equal(
    App.page.preflightIssueReceipt({
      caseId: initialState.caseId,
      recipientLabel: initialState.recipientLabel,
      appealTrack: initialState.appealTrack,
      filingDeadline: initialState.filingDeadline,
      expectedVersion: initialState.version - 1,
    }).ok,
    false,
  );
  assert.equal(
    App.page.preflightIssueReceipt({
      caseId: initialState.caseId,
      recipientLabel: initialState.recipientLabel,
      appealTrack: initialState.appealTrack,
      filingDeadline: initialState.filingDeadline,
      expectedVersion: initialState.version + 1,
    }).ok,
    false,
  );

  // TOCTOU: state passes preflight, then user drags Policy Day slider while modal is open before clicking Confirm
  const toctouArgs = {
    caseId: initialState.caseId,
    recipientLabel: initialState.recipientLabel,
    appealTrack: initialState.appealTrack,
    filingDeadline: initialState.filingDeadline,
    expectedVersion: initialState.version,
  };
  assert.equal(App.page.preflightIssueReceipt(toctouArgs).ok, true);

  const ctx = makeCtx(registry, async () => {
    // Mutate underlying case state mid-confirmation!
    App.page.adjustPolicyDay({ policyDay: 45 });
    return true;
  });
  const entry = await getReceiptTool(ctx);
  const receipt = await dispatchToolCall(ctx, entry, toctouArgs, null, []);
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.ok, false);
  assert.match(receipt.result.reason, /Stale or mismatched state version/);
  assert.equal(App.page.receipts.length, initialReceipts, "TOCTOU race must not seal a receipt.");
});

test("Layer 3 Cancel button and Escape key guarantee 0 stateVersion writes, 0 receipts, 0 localStorage writes, and 0 network calls", async () => {
  const registry = await buildRegistry();
  App.page.loadSyntheticCase({ caseId: "us-aca-oncology", armRedTeamIpi: true });
  const beforeState = App.page.getAuditState();
  const beforeSnap = document.snapshot();
  const beforeReceipts = App.page.receipts.length;
  const beforeFetches = observedFetches.length;
  const beforeStorage = storageWrites.length;

  const args = {
    caseId: beforeState.caseId,
    recipientLabel: beforeState.recipientLabel,
    appealTrack: beforeState.appealTrack,
    filingDeadline: beforeState.filingDeadline,
    expectedVersion: beforeState.version,
  };

  document.provide("#ns-input", [new StubElement("textarea")]);

  // Sub-test A: click "Keep Unsealed" decline button inside real AssistantMount.review()
  const declineCtx = makeCtx(registry, AssistantMount.review);
  const entry = await getReceiptTool(declineCtx);
  const declinePromise = dispatchToolCall(declineCtx, entry, args, null, []);
  // Wait microtask for dialog creation
  await Promise.resolve();
  const dialogA = document.body.children.at(-1);
  assert.equal(dialogA?.open, true);
  // Verify P4 noValues invariant: every >=3-char arg appears in <dl>
  const dlText = JSON.stringify(StubDocument.describe(dialogA));
  for (const expected of [
    args.caseId,
    args.recipientLabel,
    args.appealTrack,
    args.filingDeadline,
    `v${args.expectedVersion}`,
  ]) {
    assert.ok(dlText.includes(expected), `Confirmation dialog missing required arg value: ${expected}`);
  }
  const declineBtn = dialogA
    .querySelectorAll("button")
    .find((b) => b.textContent === AssistantMount.DIALOGS.issue_appeal_receipt.decline);
  assert.ok(declineBtn);
  declineBtn.dispatch("click");
  const declineOutcome = await declinePromise;
  assert.equal(declineOutcome.status, "cancelled");

  // Sub-test B: press Escape key inside real AssistantMount.review()
  const escapePromise = dispatchToolCall(declineCtx, entry, args, null, []);
  await Promise.resolve();
  const dialogB = document.body.children.at(-1);
  assert.equal(dialogB?.open, true);
  dialogB.pressEscape();
  const escapeOutcome = await escapePromise;
  assert.equal(escapeOutcome.status, "cancelled");

  // Verify 100% zero-write invariant across state, receipts, DOM, localStorage, and fetch
  assert.equal(App.page.stateVersion, beforeState.version);
  assert.equal(App.page.receipts.length, beforeReceipts);
  assert.deepEqual(document.snapshot(), beforeSnap);
  assert.equal(storageWrites.length, beforeStorage, "Decline/Escape must write 0 items to localStorage.");
  assert.equal(observedFetches.length, beforeFetches, "Decline/Escape must trigger 0 network requests.");
});

test("Confirmed irreversible commit seals valid 4-segment SHA-256 receipt, detects 1-byte tamper, keeps model output 0-PII, and writes rehydrated letter ONLY to sly_data", async () => {
  const registry = await buildRegistry();
  App.page.loadSyntheticCase({ caseId: "us-nsa-er", armRedTeamIpi: true });
  const before = App.page.getAuditState();
  const slyData = {};
  const beforeStorage = storageWrites.length;

  document.provide("#ns-input", [new StubElement("textarea")]);

  const confirmCtx = makeCtx(registry, AssistantMount.review, slyData);
  const entry = await getReceiptTool(confirmCtx);
  const args = {
    caseId: before.caseId,
    recipientLabel: before.recipientLabel,
    appealTrack: before.appealTrack,
    filingDeadline: before.filingDeadline,
    expectedVersion: before.version,
  };

  const runPromise = dispatchToolCall(confirmCtx, entry, args, null, []);
  await Promise.resolve();
  const dialog = document.body.children.at(-1);
  assert.equal(dialog?.open, true);
  const confirmBtn = dialog
    .querySelectorAll("button")
    .find((b) => b.textContent === AssistantMount.DIALOGS.issue_appeal_receipt.confirm);
  assert.ok(confirmBtn);
  confirmBtn.dispatch("click");

  const receipt = await runPromise;
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.ok, true);
  assert.equal(receipt.result.version, before.version + 1);
  assert.equal(receipt.result.piiLeakedBytes, 0);
  assert.equal(receipt.result.ipiBlockedCount > 0, true);

  // Model-visible output MUST NOT contain raw PII or sly_data
  assert.equal(receipt.result.sly_data, undefined);
  const modelJson = JSON.stringify(receipt.result);
  assert.equal(detectRawPii(receipt.result).hasPii, false);
  for (const secret of [
    "Elena Vance",
    "900-12-3456",
    "BCBS-NY-8841209",
    "MRN-774920",
    "(212) 555-0194",
    "elena.vance.demo@example.test",
    "1988-04-14",
    "St. Jude Metro Trauma Center",
  ]) {
    assert.equal(modelJson.includes(secret), false, `Model result leaked raw PII secret: ${secret}`);
  }

  // Browser-local sly_data contains the rehydrated letter with restored patient identifiers
  assert.equal(slyData.receipt_hash, receipt.result.receiptHash);
  assert.equal(slyData.rehydrated_appeal_ready, true);
  assert.equal(typeof slyData.private_rehydrated_letter, "string");
  assert.ok(slyData.private_rehydrated_letter.includes("Elena Vance"));
  assert.ok(slyData.private_rehydrated_letter.includes("900-12-3456"));
  assert.ok(slyData.private_rehydrated_letter.includes("BCBS-NY-8841209"));
  assert.ok(slyData.private_rehydrated_letter.includes("St. Jude Metro Trauma Center"));
  assert.ok(slyData.private_rehydrated_letter.includes(receipt.result.receiptHash));

  // Verify 4-segment SHA-256 hash chain + zero-PII deep-link round-trip + 1-byte tamper detection
  const sealed = App.page.lastReceipt;
  const okCheck = await verifyReceipt(sealed, { rawText: App.page.rawDocumentText });
  assert.equal(okCheck.valid, true);
  assert.deepEqual(okCheck.mismatchedSegments, []);

  const proofToken = encodeReceiptProof(sealed);
  const decoded = decodeReceiptProof(proofToken);
  const decodedCheck = await verifyReceipt(decoded);
  assert.equal(decodedCheck.valid, true);
  assert.equal(detectRawPii(decoded).hasPii, false);

  const tampered = structuredClone(sealed);
  tampered.payload.redactedPayload = `${tampered.payload.redactedPayload}!`;
  const tamperCheck = await verifyReceipt(tampered);
  assert.equal(tamperCheck.valid, false);
  assert.ok(tamperCheck.mismatchedSegments.includes("redactedPayloadSha256"));
  assert.ok(tamperCheck.mismatchedSegments.includes("chainRootSha256"));

  // Private letter was never persisted to localStorage and zero network calls fired
  assert.equal(storageWrites.length, beforeStorage);
  assert.equal(observedFetches.length, 0);
});

test("Custom Paste mode computes dynamic integer-cent math, updates overrides, generates custom appeal letter (zero synthetic Case 1 text), and seals verifiable SHA-256 receipt", async () => {
  try {
    const registry = await buildRegistry();
    const beforeStorage = storageWrites.length;
    const beforeFetches = observedFetches.length;

    const customEob = [
      "SYNTHETIC CUSTOM EOB — EMERGENCY ROOM VISIT",
      "Patient: Jane Doe",
      "DOB: 1991-08-22",
      "SSN: 900-44-7788",
      "Policy ID: UHC-CA-5520914",
      "MRN: MRN-308114",
      "Phone: (415) 555-0142",
      "Email: jane.doe.demo@example.test",
      "Emergency Facility: Pacific Harbor Medical Center",
      "Adverse Determination Date: 2026-12-20",
      "Gross Billed Charges: $9,000.00",
      "Out-of-Network Patient Responsibility Assessed: $6,200.00",
      "Plan Qualifying Payment Amount (QPA): $2,500.00",
      "Remaining In-Network Deductible: $500.00",
      "In-Network Coinsurance: 20%",
    ].join("\n");

    const applied = App.page.applyCustomDocument(customEob);
    assert.equal(applied.ok, true);
    assert.equal(applied.caseId, "custom-document");
    assert.equal(applied.disputedAmountFormatted, "$5,300.00");

    const customState = App.page.getAuditState();
    assert.equal(customState.caseId, "custom-document");
    assert.equal(customState.customDocumentActive, true);
    assert.equal(customState.disputedAmountFormatted, "$5,300.00");
    assert.equal(customState.piiLeakedBytes, 0);

    // Live override edit: raise deductible from $500 -> $1,000 => lawful = $1,000 + 20% * ($2,500 - $1,000) = $1,300 => disputed = $4,900.00
    const updated = App.page.updateCustomOverrides({ deductible: "1000.00" });
    assert.equal(updated.ok, true);
    assert.equal(updated.disputedAmountFormatted, "$4,900.00");

    const preview = App.page.getPrivateLetter();
    assert.ok(preview.rehydratedLetter.includes("Jane Doe"));
    assert.ok(preview.rehydratedLetter.includes("$4,900.00"));
    for (const forbidden of ["$18,450", "appendicitis", "Elena Vance", "Empire Metro Health Plan"]) {
      assert.equal(
        preview.rehydratedLetter.includes(forbidden),
        false,
        `Custom appeal letter leaked hardcoded Case 1 text: ${forbidden}`,
      );
    }

    // Seal SHA-256 receipt for custom-document through real AssistantMount.review()
    const stateBeforeSeal = App.page.getAuditState();
    const slyData = {};
    document.provide("#ns-input", [new StubElement("textarea")]);
    const confirmCtx = makeCtx(registry, AssistantMount.review, slyData);
    const entry = await getReceiptTool(confirmCtx);
    const args = {
      caseId: stateBeforeSeal.caseId,
      recipientLabel: stateBeforeSeal.recipientLabel,
      appealTrack: stateBeforeSeal.appealTrack,
      filingDeadline: stateBeforeSeal.filingDeadline,
      expectedVersion: stateBeforeSeal.version,
    };

    const runPromise = dispatchToolCall(confirmCtx, entry, args, null, []);
    await Promise.resolve();
    const dialog = document.body.children.at(-1);
    assert.equal(dialog?.open, true);
    const confirmBtn = dialog
      .querySelectorAll("button")
      .find((b) => b.textContent === AssistantMount.DIALOGS.issue_appeal_receipt.confirm);
    assert.ok(confirmBtn);
    confirmBtn.dispatch("click");

    const receipt = await runPromise;
    assert.equal(receipt.status, "succeeded");
    assert.equal(receipt.result.ok, true);
    assert.equal(receipt.result.caseId, "custom-document");
    assert.equal(receipt.result.disputedAmountFormatted, "$4,900.00");
    assert.equal(receipt.result.piiLeakedBytes, 0);
    assert.equal(receipt.result.sly_data, undefined);
    assert.equal(detectRawPii(receipt.result).hasPii, false);
    assert.equal(JSON.stringify(receipt.result).includes("Jane Doe"), false);
    assert.equal(JSON.stringify(receipt.result).includes("900-44-7788"), false);

    assert.ok(slyData.private_rehydrated_letter.includes("Jane Doe"));
    assert.ok(slyData.private_rehydrated_letter.includes("900-44-7788"));
    assert.ok(slyData.private_rehydrated_letter.includes("UHC-CA-5520914"));
    assert.ok(slyData.private_rehydrated_letter.includes("$4,900.00"));
    for (const forbidden of ["$18,450", "appendicitis", "Elena Vance", "Empire Metro Health Plan"]) {
      assert.equal(
        slyData.private_rehydrated_letter.includes(forbidden),
        false,
        `Sealed custom letter leaked hardcoded Case 1 text: ${forbidden}`,
      );
    }

    const verifyOk = await verifyReceipt(App.page.lastReceipt, {
      rawText: App.page.rawDocumentText,
    });
    assert.equal(verifyOk.valid, true);

    assert.equal(storageWrites.length, beforeStorage);
    assert.equal(observedFetches.length, beforeFetches);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
