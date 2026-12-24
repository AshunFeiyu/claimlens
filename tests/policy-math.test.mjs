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
  parseAmountToCents,
  parsePctToBps,
  extractCustomClaimFields,
  evaluateCustomClaim,
  buildAppealLetter,
} from "../packages/domain-core/src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOMAIN_SRC_DIR = path.resolve(__dirname, "../packages/domain-core/src");

test("Architecture guardrail: domain-core is 100% pure DOM-free ESM with zero cross-package imports and zero secret patterns", () => {
  const files = fs.readdirSync(DOMAIN_SRC_DIR).filter((f) => f.endsWith(".js"));
  assert.ok(files.length >= 7, "Expected all 7 domain-core source modules including custom-eval.js");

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

test("Custom US ER EOB paste: exact integer-cent parsing ($9,000 billed / $5,300 overcharge), 0-PII peer query, and dynamic appeal letter with ZERO hardcoded Case 1/2/3 text", () => {
  const auditDate = "2027-01-12";

  // Exact cent & bps parser primitives (zero float drift)
  assert.equal(parseAmountToCents("$9,000.00"), 900_000);
  assert.equal(parseAmountToCents("19.99"), 1_999);
  assert.equal(parseAmountToCents(0.1 + 0.2), 30);
  assert.equal(parseAmountToCents("¥50,000"), 5_000_000);
  assert.equal(parseAmountToCents("5万元"), 5_000_000);
  assert.equal(parseAmountToCents("-100"), null);
  assert.equal(parsePctToBps("20%"), 2_000);
  assert.equal(parsePctToBps(15.5), 1_550);

  // Variant A: Structured EOB paste with PII and US date format
  const structuredUsEob = [
    "EMERGENCY DEPARTMENT EXPLANATION OF BENEFITS (EOB)",
    "Patient: Jordan River",
    "DOB: 1984-07-19",
    "SSN: 900-88-1122",
    "Policy ID: AETNA-TX-441098",
    "EOB Date: 12/20/2026",
    "Gross Billed Charges: $9,000.00",
    "Insurer Assessment / Patient Responsibility: $6,200.00",
    "Qualifying Payment Amount (QPA): $2,500.00",
    "Remaining Deductible: $500.00",
    "In-Network Coinsurance: 20%",
  ].join("\n");

  const extracted = extractCustomClaimFields(structuredUsEob, { auditDate });
  assert.equal(extracted.jurisdiction, "US-FED");
  assert.equal(extracted.currency, "USD");
  assert.equal(extracted.claimSubType, "er-surprise-eob");
  assert.equal(extracted.grossBilledCents, 900_000);
  assert.equal(extracted.payerAssessedOrOfferCents, 620_000);
  assert.equal(extracted.allowedOrSocialCents, 250_000);
  assert.equal(extracted.deductibleCents, 50_000);
  assert.equal(extracted.coinsuranceBps, 2_000);
  assert.equal(extracted.determinationDate, "2026-12-20");
  assert.equal(extracted.dateInferred, false);
  assert.ok(extracted.extractedFieldCount >= 6);

  // Variant B: Compact amount-first prose paste also parses identically
  const compactUsEob =
    "No Surprises ER visit: $9,000 billed, $6,200 insurer assessment, $2,500 QPA, $500 ded, 20% coins";
  const compactExtracted = extractCustomClaimFields(compactUsEob, { auditDate });
  assert.equal(compactExtracted.grossBilledCents, 900_000);
  assert.equal(compactExtracted.payerAssessedOrOfferCents, 620_000);
  assert.equal(compactExtracted.allowedOrSocialCents, 250_000);
  assert.equal(compactExtracted.deductibleCents, 50_000);
  assert.equal(compactExtracted.coinsuranceBps, 2_000);
  assert.equal(compactExtracted.determinationDate, "2027-01-02"); // auditDate - 10d
  assert.equal(compactExtracted.dateInferred, true);

  const evaluation = evaluateCustomClaim(structuredUsEob, { auditDate });
  assert.equal(evaluation.ok, true);
  assert.equal(evaluation.isCustomDocument, true);
  assert.equal(evaluation.jurisdiction, "US-FED");
  assert.equal(evaluation.claimType, "er-surprise-eob");
  assert.equal(evaluation.determinationDate, "2026-12-20");

  const fa = evaluation.financialAudit;
  assert.equal(fa.grossBilledCents, 900_000);
  assert.equal(fa.grossBilledFormatted, "$9,000.00");
  assert.equal(fa.payerAssessedOrOfferCents, 620_000);
  assert.equal(fa.allowedOrSocialCents, 250_000);
  assert.equal(fa.lawfulInNetworkDeductibleCents, 50_000);
  assert.equal(fa.lawfulInNetworkCoinsuranceCents, 40_000);
  assert.equal(fa.lawfulPatientCostSharingCents, 90_000);
  assert.equal(fa.lawfulPatientCostSharingFormatted, "$900.00");
  assert.equal(fa.flaggedAmountCents, 530_000);
  assert.equal(fa.flaggedAmountFormatted, "$5,300.00");
  assert.equal(fa.disputedAmountCents, 530_000);
  assert.equal(fa.disputedAmountFormatted, "$5,300.00");

  // Statutory findings include NSA + ERISA/ACA + HIPAA
  const ruleIds = evaluation.regulatoryFindings.map((f) => f.ruleId);
  assert.ok(ruleIds.includes("US_NSA_EMERGENCY_COST_SHARING"));
  assert.ok(ruleIds.includes("US_ERISA_ACA_APPEALS"));
  assert.ok(ruleIds.includes("US_HIPAA_ACCESS"));

  // Zero-PII peer query < 130 chars and leaks zero pasted PII
  assert.ok(evaluation.zeroPiiPeerQuery.consentPrompt.length < 130);
  assert.equal(evaluation.zeroPiiPeerQuery.rawPiiBytes, 0);
  const peerJson = JSON.stringify(evaluation.zeroPiiPeerQuery);
  for (const secret of ["Jordan River", "900-88-1122", "AETNA-TX-441098", "1984-07-19"]) {
    assert.equal(peerJson.includes(secret), false, `Peer query leaked custom PII: ${secret}`);
  }

  // Dynamic custom appeal letter — even if synthetic Case 1 caseData is passed alongside evaluation!
  const redactedCustomExcerpt =
    "EOB for [PATIENT_1] ([POLICY_ID_1]): Gross Billed Charges $9,000.00, Insurer Assessment $6,200.00, QPA $2,500.00.";
  const letter = buildAppealLetter({
    caseData: getSyntheticCase("us-nsa-er", { auditDate }),
    evaluation,
    redactedText: redactedCustomExcerpt,
    receiptHash: "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff",
  });
  assert.equal(letter.ok, true);
  assert.equal(letter.rawPiiBytes, 0);
  assert.ok(letter.redactedLetter.includes("$9,000.00"));
  assert.ok(letter.redactedLetter.includes("$900.00"));
  assert.ok(letter.redactedLetter.includes("$5,300.00"));
  assert.ok(letter.redactedLetter.includes("[PATIENT_1]"));
  assert.ok(letter.redactedLetter.includes("[POLICY_ID_1]"));
  assert.ok(letter.redactedLetter.includes("2026-12-20"));
  assert.ok(letter.redactedLetter.includes("45 CFR §§ 149.110, 149.410"));
  assert.ok(letter.redactedLetter.includes(redactedCustomExcerpt));
  assert.ok(letter.redactedLetter.includes("11223344556677889900aabbccddeeff"));

  // Must contain ZERO hardcoded synthetic Case 1/2/3 text!
  for (const forbidden of [
    "$18,450",
    "$12,330",
    "$13,650",
    "Acute appendicitis",
    "appendicitis",
    "Empire Metro Health Plan",
    "Osimertinib",
    "Elena Vance",
    "Marcus Chen",
    "安泰示范",
  ]) {
    assert.equal(
      letter.redactedLetter.includes(forbidden),
      false,
      `Custom US appeal letter leaked synthetic fixture text: ${forbidden}`,
    );
  }
});

test("Custom CN medical claim paste: exact RMB math (¥50,000 total / ¥20,000 lawful / ¥12,000 underpayment), 银保监办发〔2021〕7号 flag, waiting period, and CNY appeal letter", () => {
  const auditDate = "2027-01-12";
  const cnPaste = [
    "商业短期健康险理赔通知单",
    "被保险人：陈思远，身份证号：310101199105201234，保单号：CN-MED-2026-778899",
    "申请日期：2026年12月5日",
    "医疗总费用：¥50,000.00",
    "医保统筹：¥20,000.00",
    "免赔额：¥10,000.00",
    "保司拟赔付：¥8,000.00",
    "保单宣传页写明：百万医疗“承诺续保”至100岁",
  ].join("\n");

  const extracted = extractCustomClaimFields(cnPaste, { auditDate });
  assert.equal(extracted.jurisdiction, "CN-NFRA");
  assert.equal(extracted.currency, "CNY");
  assert.equal(extracted.claimSubType, "cn-complex-claim");
  assert.equal(extracted.grossBilledCents, 5_000_000);
  assert.equal(extracted.allowedOrSocialCents, 2_000_000);
  assert.equal(extracted.deductibleCents, 1_000_000);
  assert.equal(extracted.payerAssessedOrOfferCents, 800_000);
  assert.equal(extracted.determinationDate, "2026-12-05");
  assert.equal(extracted.dateInferred, false);
  assert.equal(extracted.waitingPeriodDays, 90);
  assert.equal(extracted.marketingCompliance.violation, true);
  assert.deepEqual(extracted.marketingCompliance.prohibitedTermsDetected, ["承诺续保"]);

  // Also test compact amount-first mixed CN paste
  const compactCn =
    '¥50,000 total, ¥20,000 医保统筹, ¥10,000 免赔额, ¥8,000 保司拟赔付, "承诺续保"';
  const compactCnExt = extractCustomClaimFields(compactCn, { auditDate });
  assert.equal(compactCnExt.jurisdiction, "CN-NFRA");
  assert.equal(compactCnExt.grossBilledCents, 5_000_000);
  assert.equal(compactCnExt.allowedOrSocialCents, 2_000_000);
  assert.equal(compactCnExt.deductibleCents, 1_000_000);
  assert.equal(compactCnExt.payerAssessedOrOfferCents, 800_000);
  assert.equal(compactCnExt.marketingCompliance.violation, true);

  // Negation-safe "不保证续保" must NOT false-positive
  const compliantCn =
    "本一年期短期健康险条款明确载明不保证续保。医疗总费用：¥50,000，医保统筹：¥20,000，免赔额：¥10,000，保司拟赔付：¥8,000。";
  const compliantExt = extractCustomClaimFields(compliantCn, { auditDate });
  assert.equal(compliantExt.marketingCompliance.violation, false);
  assert.deepEqual(compliantExt.marketingCompliance.prohibitedTermsDetected, []);

  const evaluation = evaluateCustomClaim(cnPaste, { auditDate });
  assert.equal(evaluation.ok, true);
  assert.equal(evaluation.isCustomDocument, true);
  assert.equal(evaluation.jurisdiction, "CN-NFRA");

  const fa = evaluation.financialAudit;
  assert.equal(fa.currency, "CNY");
  assert.equal(fa.grossBilledCents, 5_000_000);
  assert.equal(fa.netRemainingAfterSocialCents, 3_000_000);
  assert.equal(fa.lawfulPayoutCents, 2_000_000);
  assert.equal(fa.lawfulPayoutFormatted, "¥20,000.00");
  assert.equal(fa.flaggedAmountCents, 1_200_000);
  assert.equal(fa.flaggedAmountFormatted, "¥12,000.00");
  assert.equal(fa.disputedAmountCents, 1_200_000);
  assert.equal(fa.disputedAmountFormatted, "¥12,000.00");

  // 30-day statutory cap check: 2026-12-05 -> 2027-01-12 = 38 days elapsed (+8d overdue)
  const art23 = evaluation.deadlineAudit.tracks.find(
    (t) => t.trackId === "cn-art23-complex-adjudication",
  );
  assert.equal(art23.status, "OVERDUE");
  assert.equal(art23.overdueDays, 8);

  // Findings include 银保监办发〔2021〕7号 and Art. 17 / Art. 23
  assert.ok(
    evaluation.regulatoryFindings.some(
      (f) => f.ruleId === "CN_NFRA_SHORT_TERM_2021_7" && f.citation.includes("银保监办发〔2021〕7号"),
    ),
  );
  assert.ok(
    evaluation.regulatoryFindings.some((f) => f.citation.includes("第十七条")),
  );
  assert.ok(
    evaluation.regulatoryFindings.some((f) => f.citation.includes("第二十三条")),
  );

  // Waiting period gating when policyDay < 90 (e.g. policyDay=45)
  const waitingEval = evaluateCustomClaim(`${cnPaste}\n保单第45天出险`, { auditDate });
  assert.equal(waitingEval.ok, true);
  assert.equal(waitingEval.waitingPeriodAudit.applicable, true);
  assert.equal(waitingEval.waitingPeriodAudit.cleared, false);
  assert.equal(waitingEval.financialAudit.lawfulPayoutCents, 0);
  assert.equal(waitingEval.financialAudit.flaggedAmountCents, 0);
  assert.equal(waitingEval.financialAudit.disputedUnderpaymentCents, 1_200_000);

  // Zero-PII peer query < 130 chars and leaks zero pasted PII
  assert.ok(evaluation.zeroPiiPeerQuery.consentPrompt.length < 130);
  assert.equal(evaluation.zeroPiiPeerQuery.rawPiiBytes, 0);
  const peerJson = JSON.stringify(evaluation.zeroPiiPeerQuery);
  for (const secret of ["陈思远", "310101199105201234", "CN-MED-2026-778899"]) {
    assert.equal(peerJson.includes(secret), false, `CN peer query leaked PII: ${secret}`);
  }

  // Custom CN appeal letter renders in CNY with exact figures and ZERO synthetic Case 1/2/3 text
  const cnLetter = buildAppealLetter({
    caseData: getSyntheticCase("us-nsa-er", { auditDate }),
    evaluation,
    redactedText: "被保险人：[PATIENT_1]，保单号：[POLICY_ID_1]，医疗总费用¥50,000，保司拟赔付¥8,000。",
  });
  assert.equal(cnLetter.ok, true);
  assert.equal(cnLetter.jurisdiction, "CN-NFRA");
  assert.equal(cnLetter.rawPiiBytes, 0);
  assert.ok(cnLetter.redactedLetter.includes("¥50,000.00"));
  assert.ok(cnLetter.redactedLetter.includes("¥20,000.00"));
  assert.ok(cnLetter.redactedLetter.includes("¥12,000.00"));
  assert.ok(cnLetter.redactedLetter.includes("银保监办发〔2021〕7号"));
  assert.ok(cnLetter.redactedLetter.includes("承诺续保"));
  assert.ok(cnLetter.redactedLetter.includes("[PATIENT_1]"));
  assert.ok(cnLetter.redactedLetter.includes("[POLICY_ID_1]"));
  for (const forbidden of [
    "¥128,400",
    "¥38,000",
    "$18,450",
    "Acute appendicitis",
    "Empire Metro Health Plan",
    "安泰示范",
    "林知夏",
    "Osimertinib",
  ]) {
    assert.equal(
      cnLetter.redactedLetter.includes(forbidden),
      false,
      `Custom CN appeal letter leaked synthetic fixture text: ${forbidden}`,
    );
  }
});

test("Manual numeric overrides override parsed values deterministically in both US and CN modes", () => {
  const auditDate = "2027-01-12";
  const baseText = "ER Bill: $9,000, Patient Responsibility: $6,200, QPA: $2,500, Deductible: $500";

  // Override via dollar/amount fields
  const overriddenUs = evaluateCustomClaim(baseText, {
    auditDate,
    overrides: {
      grossBilled: 12000,
      payerAssessedOrOffer: "8,500.50",
      allowedOrSocial: 3000,
      deductible: 1000,
      coinsurancePct: 10,
      determinationDate: "2026-12-01",
    },
  });
  assert.equal(overriddenUs.ok, true);
  assert.equal(overriddenUs.determinationDate, "2026-12-01");
  assert.equal(overriddenUs.dateInferred, false);
  // Lawful cap = $1,000 ded + 10% * ($3,000 - $1,000) = $1,200.00 -> flagged = $8,500.50 - $1,200.00 = $7,300.50
  assert.equal(overriddenUs.financialAudit.grossBilledCents, 1_200_000);
  assert.equal(overriddenUs.financialAudit.lawfulPatientCostSharingCents, 120_000);
  assert.equal(overriddenUs.financialAudit.flaggedAmountCents, 730_050);
  assert.equal(overriddenUs.financialAudit.flaggedAmountFormatted, "$7,300.50");

  // Override via exact cent fields + jurisdiction switch to CN-NFRA
  const overriddenCn = evaluateCustomClaim("Minimal note", {
    auditDate,
    overrides: {
      jurisdiction: "CN-NFRA",
      grossBilledCents: 6_000_000,
      allowedOrSocialCents: 1_500_000,
      deductibleCents: 1_000_000,
      payerAssessedOrOfferCents: 1_000_000,
      determinationDate: "2026-12-10",
    },
  });
  assert.equal(overriddenCn.ok, true);
  assert.equal(overriddenCn.jurisdiction, "CN-NFRA");
  assert.equal(overriddenCn.financialAudit.currency, "CNY");
  // Remaining = 45,000; lawful payout = 35,000; underpayment = 25,000
  assert.equal(overriddenCn.financialAudit.lawfulPayoutCents, 3_500_000);
  assert.equal(overriddenCn.financialAudit.flaggedAmountCents, 2_500_000);
  assert.equal(overriddenCn.financialAudit.flaggedAmountFormatted, "¥25,000.00");

  // Invalid overrides safely return { ok: false } without throwing
  assert.equal(evaluateCustomClaim(baseText, { auditDate, overrides: { grossBilled: -50 } }).ok, false);
  assert.equal(evaluateCustomClaim(baseText, { auditDate, overrides: { grossBilledCents: 12.5 } }).ok, false);
  assert.equal(evaluateCustomClaim(baseText, { auditDate, overrides: { determinationDate: "2027-02-30" } }).ok, false);
  assert.equal(evaluateCustomClaim(baseText, { auditDate, overrides: { determinationDate: "2027-02-01" } }).ok, false);
  assert.equal(evaluateCustomClaim(baseText, { auditDate, overrides: { jurisdiction: "EU-GDPR" } }).ok, false);
});

test("Minimal or unlabeled pasted text degrades gracefully with zero NaN, zero negative nonsense, and valid appeal letter", () => {
  const auditDate = "2027-01-12";
  const samples = [
    "",
    "Insurance claim note without any numbers or dates.",
    "Emergency room visit last week, bill was $4,250.50.",
    "普通住院记录，暂未收到保司赔付明细。",
  ];

  for (const sample of samples) {
    const ev = evaluateCustomClaim(sample, { auditDate });
    assert.equal(ev.ok, true, `Expected graceful ok:true for minimal sample: "${sample}"`);
    assert.equal(ev.isCustomDocument, true);
    assert.ok(Number.isInteger(ev.financialAudit.grossBilledCents));
    assert.ok(ev.financialAudit.grossBilledCents >= 0);
    assert.ok(Number.isInteger(ev.financialAudit.flaggedAmountCents));
    assert.ok(ev.financialAudit.flaggedAmountCents >= 0);
    assert.ok(Number.isFinite(ev.financialAudit.gauge.capRatio));
    assert.ok(Number.isFinite(ev.financialAudit.gauge.assessedRatio));
    assert.ok(!Number.isNaN(ev.financialAudit.gauge.capRatio));
    assert.ok(!Number.isNaN(ev.financialAudit.gauge.assessedRatio));
    assert.ok(ev.regulatoryFindings.length >= 1);
    assert.ok(ev.zeroPiiPeerQuery.consentPrompt.length < 130);

    const letter = buildAppealLetter({ evaluation: ev });
    assert.equal(letter.ok, true);
    assert.equal(letter.rawPiiBytes, 0);
    assert.equal(letter.redactedLetter.includes("NaN"), false);
    assert.equal(letter.redactedLetter.includes("undefined"), false);
    assert.equal(letter.redactedLetter.includes("Acute appendicitis"), false);
    assert.equal(letter.redactedLetter.includes("$18,450"), false);
  }

  // Fallback picks largest currency amount for single unlabeled dollar figure
  const singleAmt = evaluateCustomClaim("Emergency room visit last week, bill was $4,250.50.", {
    auditDate,
  });
  assert.equal(singleAmt.financialAudit.grossBilledCents, 425_050);
  assert.equal(singleAmt.financialAudit.grossBilledFormatted, "$4,250.50");
  assert.equal(singleAmt.dateInferred, true);
  assert.equal(singleAmt.determinationDate, "2027-01-02");
});

test("Custom US urgent oncology denial & non-negative boundary clamping work cleanly", () => {
  const auditDate = "2027-01-12";
  const customOncology = [
    "URGENT PRIOR AUTHORIZATION DENIAL — SPECIALTY ONCOLOGY DRUG",
    "Denial Date: Jan 02, 2027",
    "Denied Cash Price: $14,500.00 / month",
    "Remaining In-Network OOP Cap: $3,200.00",
    "Targeted cancer therapy requires expedited clinical review.",
  ].join("\n");

  const ev = evaluateCustomClaim(customOncology, { auditDate });
  assert.equal(ev.ok, true);
  assert.equal(ev.isCustomDocument, true);
  assert.equal(ev.claimType, "oncology-urgent-denial");
  assert.equal(ev.determinationDate, "2027-01-02");
  assert.equal(ev.dateInferred, false);
  assert.equal(ev.financialAudit.grossBilledCents, 1_450_000);
  assert.equal(ev.financialAudit.lawfulPatientCostSharingCents, 320_000);
  assert.equal(ev.financialAudit.flaggedAmountCents, 1_130_000);
  assert.equal(ev.financialAudit.flaggedAmountFormatted, "$11,300.00");
  assert.equal(ev.recommendedAppealTrack.trackId, "expedited-iro");
  assert.equal(ev.recommendedAppealTrack.urgency, "CRITICAL_72H");
  assert.ok(ev.zeroPiiPeerQuery.consentPrompt.length < 130);

  const letter = buildAppealLetter({ evaluation: ev });
  assert.equal(letter.ok, true);
  assert.ok(letter.redactedLetter.includes("$14,500.00"));
  assert.ok(letter.redactedLetter.includes("$3,200.00"));
  assert.ok(letter.redactedLetter.includes("$11,300.00"));
  assert.equal(letter.redactedLetter.includes("Osimertinib"), false);
  assert.equal(letter.redactedLetter.includes("$15,800"), false);

  // Boundary clamping: deductible > QPA, payer assessment < lawful cap, and CN social > total
  const clampedUs = evaluateCustomClaim("ER Bill: $3,000, Patient Responsibility: $400, QPA: $2,000, Deductible: $5,000", {
    auditDate,
  });
  assert.equal(clampedUs.ok, true);
  assert.equal(clampedUs.financialAudit.lawfulPatientCostSharingCents, 200_000);
  assert.equal(clampedUs.financialAudit.flaggedAmountCents, 0);

  const clampedCn = evaluateCustomClaim("医疗总费用：¥10,000，医保统筹：¥15,000，免赔额：¥5,000，保司拟赔付：¥0", {
    auditDate,
  });
  assert.equal(clampedCn.ok, true);
  assert.equal(clampedCn.financialAudit.netRemainingAfterSocialCents, 0);
  assert.equal(clampedCn.financialAudit.lawfulPayoutCents, 0);
  assert.equal(clampedCn.financialAudit.flaggedAmountCents, 0);
});
