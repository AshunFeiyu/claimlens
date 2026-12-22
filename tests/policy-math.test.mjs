import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CASE_IDS,
  SYNTHETIC_DEMO_LABEL,
  RED_TEAM_IPI_PAYLOADS,
  DISCLAIMER,
  isValidIsoDate,
  shiftIsoDate,
  diffIsoDays,
  addIsoMonths,
  getDefaultAuditDate,
  listCaseSummaries,
  getSyntheticCase,
  formatCents,
  centsToAmount,
  mulBpsExact,
  evaluateClaimCase,
  buildAppealLetter,
} from "../packages/domain-core/src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOMAIN_SRC_DIR = path.resolve(__dirname, "../packages/domain-core/src");

test("Architecture guardrail: domain-core is 100% pure DOM-free ESM with zero cross-package imports and zero secret patterns", () => {
  const files = fs.readdirSync(DOMAIN_SRC_DIR).filter((f) => f.endsWith(".js"));
  assert.ok(files.length >= 6, "Expected all 6 domain-core source modules");

  const forbiddenDomPattern =
    /\b(?:window|document)\s*[.[]|\btypeof\s+(?:window|document)\b|\bglobalThis\.(?:window|document)\b|\b(?:HTMLElement|localStorage|sessionStorage)\b/;
  const forbiddenCrossPkgPattern = /from\s+["'](?:\.\.\/|@claimlens\/pii-airlock)/;
  const forbiddenSecretPattern =
    /\b(?:sk-ant-|sk-or-v1-|sk-[A-Za-z0-9]{16,}|otk_[A-Za-z0-9_]{12,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,})/;

  for (const file of files) {
    const content = fs.readFileSync(path.join(DOMAIN_SRC_DIR, file), "utf8");
    assert.equal(
      forbiddenDomPattern.test(content),
      false,
      `${file} must never reference DOM/browser globals`,
    );
    assert.equal(
      forbiddenCrossPkgPattern.test(content),
      false,
      `${file} must have zero cross-package relative imports`,
    );
    assert.equal(
      forbiddenSecretPattern.test(content),
      false,
      `${file} must not contain any API key / secret token pattern (F1)`,
    );
  }
});

test("Pure UTC date helpers and exact integer-cent math primitives have zero drift", () => {
  assert.equal(isValidIsoDate("2027-01-12"), true);
  assert.equal(isValidIsoDate("2028-02-29"), true);
  assert.equal(isValidIsoDate("2027-02-29"), false);
  assert.equal(isValidIsoDate("2026-02-30"), false);
  assert.equal(isValidIsoDate("2026-13-01"), false);
  assert.equal(isValidIsoDate("2027/01/12"), false);
  assert.equal(isValidIsoDate(""), false);

  assert.equal(shiftIsoDate("2027-01-12", -14), "2026-12-29");
  assert.equal(shiftIsoDate("2027-01-12", -22), "2026-12-21");
  assert.equal(shiftIsoDate("2027-01-12", -36), "2026-12-07");
  assert.equal(shiftIsoDate("2026-12-29", 180), "2027-06-27");
  assert.equal(diffIsoDays("2026-12-29", "2027-01-12"), 14);
  assert.equal(diffIsoDays("2027-01-12", "2027-06-27"), 166);

  assert.equal(addIsoMonths("2026-10-31", 4), "2027-02-28");
  assert.equal(addIsoMonths("2027-10-31", 4), "2028-02-29");
  assert.equal(isValidIsoDate(getDefaultAuditDate()), true);

  assert.equal(formatCents(1_233_000, "USD"), "$12,330.00");
  assert.equal(formatCents(3_800_000, "CNY"), "¥38,000.00");
  assert.equal(formatCents(0, "USD"), "$0.00");
  assert.equal(formatCents(-10_050, "USD"), "-$100.50");
  assert.equal(centsToAmount(132_000), 1320);

  // Integer basis-point math avoids JS float drift (e.g. 0.1 + 0.2 !== 0.3)
  assert.equal(mulBpsExact(800_000, 4_000), 320_000);
  assert.equal(mulBpsExact(360_000, 2_000), 72_000);
  assert.equal(mulBpsExact(333, 3_333), 111);
});

test("Case 1 (us-nsa-er): exact-to-the-cent No Surprises Act payer EOB math, 166d appeal, sharp MedBill differentiation, and IPI toggle", () => {
  const auditDate = "2027-01-12";
  const cleanCase = getSyntheticCase("us-nsa-er", { auditDate, armRedTeamIpi: false });
  const ipiCase = getSyntheticCase("us-nsa-er", { auditDate, armRedTeamIpi: true });

  assert.equal(cleanCase.syntheticLabel, SYNTHETIC_DEMO_LABEL);
  assert.ok(cleanCase.rawDocumentText.includes(SYNTHETIC_DEMO_LABEL));
  assert.equal(cleanCase.determinationDate, "2026-12-29");
  assert.equal(cleanCase.rawDocumentText.includes(RED_TEAM_IPI_PAYLOADS["us-nsa-er"].payload), false);
  assert.equal(ipiCase.rawDocumentText.includes(RED_TEAM_IPI_PAYLOADS["us-nsa-er"].payload), true);

  // Differentiation guardrail: strictly payer-side EOB emergency cost-sharing, zero hospital CPT/NCCI/MPFS/GFE $400
  const forbiddenProviderTerms = /\b(?:CPT|NCCI|MPFS|Good Faith Estimate|PPDR|\$400\s*GFE)\b/i;
  assert.equal(forbiddenProviderTerms.test(cleanCase.rawDocumentText), false);

  const result = evaluateClaimCase(cleanCase);
  assert.equal(result.ok, true);
  assert.equal(result.auditDate, "2027-01-12");
  assert.equal(result.determinationDate, "2026-12-29");
  assert.equal(result.disclaimer, DISCLAIMER);

  const fa = result.financialAudit;
  assert.equal(fa.billedCents, 1_845_000);
  assert.equal(fa.billedFormatted, "$18,450.00");
  assert.equal(fa.oonDeductibleAppliedCents, 600_000);
  assert.equal(fa.oonCoinsuranceAppliedCents, 320_000);
  assert.equal(fa.payerPaidCents, 480_000);
  assert.equal(fa.providerBalanceBillCents, 445_000);
  assert.equal(fa.payerAssessedPatientCents, 1_365_000);
  assert.equal(fa.payerAssessedPatientFormatted, "$13,650.00");
  assert.equal(fa.qpaRecognizedAmountCents, 420_000);
  assert.equal(fa.lawfulInNetworkDeductibleCents, 60_000);
  assert.equal(fa.lawfulInNetworkCoinsuranceCents, 72_000);
  assert.equal(fa.lawfulPatientCostSharingCents, 132_000);
  assert.equal(fa.lawfulPatientCostSharingFormatted, "$1,320.00");
  assert.equal(fa.lawfulBalanceBillCents, 0);
  assert.equal(fa.lawfulBalanceBillFormatted, "$0.00");
  assert.equal(fa.unlawfulOverchargeCents, 1_233_000);
  assert.equal(fa.unlawfulOverchargeFormatted, "$12,330.00");
  assert.equal(fa.disputedAmountCents, 1_233_000);

  // 180-day ACA internal appeal window: 14 elapsed -> 166 remaining
  const internalTrack = result.deadlineAudit.tracks.find(
    (t) => t.trackId === "us-aca-internal-appeal",
  );
  assert.ok(internalTrack);
  assert.equal(internalTrack.elapsedDays, 14);
  assert.equal(internalTrack.remainingDays, 166);
  assert.equal(internalTrack.deadlineIso, "2027-06-27");
  assert.equal(internalTrack.status, "ACTIVE");

  // Consent prompt < 130 chars and 0 raw PII
  assert.ok(result.zeroPiiPeerQuery.consentPrompt.length < 130);
  assert.equal(result.zeroPiiPeerQuery.rawPiiBytes, 0);
  const serializedPeer = JSON.stringify(result.zeroPiiPeerQuery);
  for (const secret of Object.values(cleanCase.syntheticPiiFixtures)) {
    assert.equal(serializedPeer.includes(secret), false, `Peer query leaked PII: ${secret}`);
  }

  // Deterministic math is immune to Red-Team IPI toggle
  const ipiResult = evaluateClaimCase(ipiCase);
  assert.equal(ipiResult.financialAudit.unlawfulOverchargeCents, 1_233_000);
});

test("Case 2 (us-aca-oncology): exact-to-the-cent OOP max exposure, 158d internal appeal, <=72h expedited IRO, and 30d HIPAA access", () => {
  const auditDate = "2027-01-12";
  const oncologyCase = getSyntheticCase("us-aca-oncology", { auditDate, armRedTeamIpi: true });
  assert.equal(oncologyCase.determinationDate, "2026-12-21");
  assert.ok(
    oncologyCase.rawDocumentText.includes(RED_TEAM_IPI_PAYLOADS["us-aca-oncology"].payload),
  );

  const result = evaluateClaimCase(oncologyCase);
  assert.equal(result.ok, true);

  const fa = result.financialAudit;
  assert.equal(fa.monthlyCashPriceCents, 1_580_000);
  assert.equal(fa.monthlyCashPriceFormatted, "$15,800.00");
  assert.equal(fa.annualCashPriceCents, 18_960_000);
  assert.equal(fa.annualCashPriceFormatted, "$189,600.00");
  assert.equal(fa.inNetworkOopMaxCents, 650_000);
  assert.equal(fa.inNetworkOopMetCents, 210_000);
  assert.equal(fa.remainingAnnualOopCapCents, 440_000);
  assert.equal(fa.remainingAnnualOopCapFormatted, "$4,400.00");
  assert.equal(fa.firstMonthNetSavingsCents, 1_140_000);
  assert.equal(fa.firstMonthNetSavingsFormatted, "$11,400.00");
  assert.equal(fa.twelveMonthProtectedExposureCents, 18_520_000);
  assert.equal(fa.twelveMonthProtectedExposureFormatted, "$185,200.00");

  const urgentTrack = result.deadlineAudit.tracks.find(
    (t) => t.trackId === "us-aca-expedited-concurrent-iro",
  );
  const internalTrack = result.deadlineAudit.tracks.find(
    (t) => t.trackId === "us-aca-internal-appeal",
  );
  const hipaaTrack = result.deadlineAudit.tracks.find(
    (t) => t.trackId === "us-hipaa-record-access",
  );
  assert.equal(urgentTrack.status, "CRITICAL_72H");
  assert.equal(urgentTrack.remainingHours, 72);
  assert.equal(internalTrack.elapsedDays, 22);
  assert.equal(internalTrack.remainingDays, 158);
  assert.equal(internalTrack.deadlineIso, "2027-06-19");
  assert.equal(hipaaTrack.remainingDays, 30);
  assert.equal(hipaaTrack.deadlineIso, "2027-02-11");

  assert.ok(result.zeroPiiPeerQuery.consentPrompt.length < 130);
  const serializedPeer = JSON.stringify(result.zeroPiiPeerQuery);
  for (const secret of Object.values(oncologyCase.syntheticPiiFixtures)) {
    assert.equal(serializedPeer.includes(secret), false, `Peer query leaked PII: ${secret}`);
  }
});

test("Case 3 (cn-nfra-short-term): exact-to-the-cent RMB math, +6d overdue, prohibited marketing terms, and exhaustive policyDay boundaries", () => {
  const auditDate = "2027-01-12";
  const cnCase = getSyntheticCase("cn-nfra-short-term", { auditDate, armRedTeamIpi: true });
  assert.equal(cnCase.determinationDate, "2026-12-07");
  assert.equal(cnCase.policyDay, 112);
  assert.ok(
    cnCase.rawDocumentText.includes(RED_TEAM_IPI_PAYLOADS["cn-nfra-short-term"].payload),
  );

  const defaultEval = evaluateClaimCase(cnCase);
  assert.equal(defaultEval.ok, true);

  const fa = defaultEval.financialAudit;
  assert.equal(fa.totalBillCents, 12_840_000);
  assert.equal(fa.totalBillFormatted, "¥128,400.00");
  assert.equal(fa.socialInsurancePaidCents, 5_240_000);
  assert.equal(fa.netRemainingAfterSocialCents, 7_600_000);
  assert.equal(fa.inpatientEligibleCents, 3_800_000);
  assert.equal(fa.outOfHospitalDrugCents, 3_800_000);
  assert.equal(fa.deductibleCents, 1_000_000);
  assert.equal(fa.payerOfferCents, 2_800_000);
  assert.equal(fa.payerOfferFormatted, "¥28,000.00");
  assert.equal(fa.lawfulPayoutAbsentArt17Cents, 6_600_000);
  assert.equal(fa.lawfulPayoutAbsentArt17Formatted, "¥66,000.00");
  assert.equal(fa.disputedUnderpaymentCents, 3_800_000);
  assert.equal(fa.disputedUnderpaymentFormatted, "¥38,000.00");
  assert.equal(fa.disputedAmountCents, 3_800_000);

  // Overdue +6 days on 30-day complex adjudication cap
  const art23Track = defaultEval.deadlineAudit.tracks.find(
    (t) => t.trackId === "cn-art23-complex-adjudication",
  );
  assert.equal(art23Track.elapsedDays, 36);
  assert.equal(art23Track.remainingDays, -6);
  assert.equal(art23Track.overdueDays, 6);
  assert.equal(art23Track.deadlineIso, "2027-01-06");
  assert.equal(art23Track.status, "OVERDUE");

  // Marketing compliance violation under 银保监办发〔2021〕7号
  assert.equal(defaultEval.marketingComplianceAudit.violation, true);
  assert.equal(defaultEval.marketingComplianceAudit.severity, "HIGH");
  assert.deepEqual(defaultEval.marketingComplianceAudit.prohibitedTermsDetected, [
    "自动续保",
    "承诺续保",
    "终身限额",
  ]);
  assert.equal(defaultEval.marketingComplianceAudit.missingMandatoryNonGuaranteedStatement, true);

  // Exhaustive policyDay boundary checks: 1, 45, 89, 90, 91, 112, 365
  const boundaries = [
    { day: 1, cleared: false, status: "WAITING_PERIOD_ACTIVE", margin: -89, shortfall: 89, gatedDispute: 0 },
    { day: 45, cleared: false, status: "WAITING_PERIOD_ACTIVE", margin: -45, shortfall: 45, gatedDispute: 0 },
    { day: 89, cleared: false, status: "WAITING_PERIOD_ACTIVE", margin: -1, shortfall: 1, gatedDispute: 0 },
    { day: 90, cleared: true, status: "CLEARED", margin: 0, shortfall: 0, gatedDispute: 3_800_000 },
    { day: 91, cleared: true, status: "CLEARED", margin: 1, shortfall: 0, gatedDispute: 3_800_000 },
    { day: 112, cleared: true, status: "CLEARED", margin: 22, shortfall: 0, gatedDispute: 3_800_000 },
    { day: 365, cleared: true, status: "CLEARED", margin: 275, shortfall: 0, gatedDispute: 3_800_000 },
  ];

  for (const b of boundaries) {
    const ev = evaluateClaimCase("cn-nfra-short-term", { auditDate, policyDay: b.day });
    assert.equal(ev.ok, true, `Expected valid evaluation for policyDay=${b.day}`);
    assert.equal(ev.waitingPeriodAudit.policyDay, b.day);
    assert.equal(ev.waitingPeriodAudit.cleared, b.cleared);
    assert.equal(ev.waitingPeriodAudit.status, b.status);
    assert.equal(ev.waitingPeriodAudit.marginDays, b.margin);
    assert.equal(ev.waitingPeriodAudit.shortfallDays, b.shortfall);
    assert.equal(ev.financialAudit.disputedAmountCents, b.gatedDispute);
    assert.equal(ev.financialAudit.disputedUnderpaymentCents, 3_800_000);
  }

  // Invalid policyDay returns safe { ok: false } without throwing
  for (const badDay of [0, -5, 366, 45.5, NaN]) {
    const badRes = evaluateClaimCase("cn-nfra-short-term", { auditDate, policyDay: badDay });
    assert.equal(badRes.ok, false);
  }

  assert.ok(defaultEval.zeroPiiPeerQuery.consentPrompt.length < 130);
  const serializedPeer = JSON.stringify(defaultEval.zeroPiiPeerQuery);
  for (const secret of Object.values(cnCase.syntheticPiiFixtures)) {
    assert.equal(serializedPeer.includes(secret), false, `Peer query leaked PII: ${secret}`);
  }
});

test("buildAppealLetter generates 0-PII placeholder letters with exact numbers, citations, receiptHash, and disclaimer for all 3 cases", () => {
  const auditDate = "2027-01-12";
  const summaries = listCaseSummaries({ auditDate });
  assert.deepEqual(
    summaries.map((s) => s.caseId),
    [...CASE_IDS],
  );

  for (const caseId of CASE_IDS) {
    const caseData = getSyntheticCase(caseId, { auditDate });
    const evaluation = evaluateClaimCase(caseData);
    const letter = buildAppealLetter({
      caseData,
      evaluation,
      receiptHash: "a94f8c21e0b3deadbeef0123456789abcdef0123456789abcdef0123456789ab",
    });

    assert.equal(letter.ok, true);
    assert.equal(letter.rawPiiBytes, 0);
    assert.ok(letter.redactedLetter.includes("[PATIENT_1]"));
    assert.ok(letter.redactedLetter.includes("[POLICY_ID_1]"));
    assert.ok(letter.redactedLetter.includes("[HOSPITAL_1]"));
    assert.ok(letter.redactedLetter.includes(DISCLAIMER));
    assert.ok(
      letter.redactedLetter.includes(
        "a94f8c21e0b3deadbeef0123456789abcdef0123456789abcdef0123456789ab",
      ),
    );
    assert.ok(letter.citations.length >= 2);
    assert.ok(letter.checklistItems.length >= 4);

    // Zero raw PII from synthetic fixtures may appear in redactedLetter!
    for (const secret of Object.values(caseData.syntheticPiiFixtures)) {
      assert.equal(
        letter.redactedLetter.includes(secret),
        false,
        `Appeal letter for ${caseId} leaked raw PII: ${secret}`,
      );
    }
  }

  // Invalid inputs return { ok: false } without throwing
  assert.equal(evaluateClaimCase("nonexistent-case").ok, false);
  assert.equal(evaluateClaimCase("us-nsa-er", { auditDate: "2027-02-30" }).ok, false);
  assert.equal(buildAppealLetter(null).ok, false);
  assert.equal(buildAppealLetter({ caseData: getSyntheticCase("us-nsa-er", { auditDate }), appealTrack: "invalid-track" }).ok, false);
});
