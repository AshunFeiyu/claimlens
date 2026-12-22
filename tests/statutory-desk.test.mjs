import test from "node:test";
import assert from "node:assert/strict";

import {
  CORPUS_VERSION,
  DISCLAIMER,
  STATUTORY_CORPUS,
  CLAIM_TYPES,
  listJurisdictions,
  computeCorpusSha256,
  getStatutoryRuleById,
  lookupStatutoryRights,
  evaluateCnShortTermMarketingCompliance,
  checkAppealDeadline,
} from "../packages/domain-core/src/index.js";

test("listJurisdictions returns exact counts, corpusVersion, and cryptographic SHA-256 matching Web Crypto", async () => {
  const listing = listJurisdictions();
  assert.equal(listing.ok, true);
  assert.equal(listing.corpusVersion, CORPUS_VERSION);
  assert.equal(listing.corpusVersion, "1.0.0");
  assert.equal(listing.piiPolicy, "ZERO_PII_STATELESS_READ_ONLY");
  assert.equal(listing.disclaimer, DISCLAIMER);
  assert.match(listing.corpusSha256, /^[0-9a-f]{64}$/);

  const webCryptoDigest = await computeCorpusSha256();
  assert.equal(listing.corpusSha256, webCryptoDigest);

  assert.equal(listing.jurisdictions.length, 2);
  const us = listing.jurisdictions.find((j) => j.code === "US-FED");
  const cn = listing.jurisdictions.find((j) => j.code === "CN-NFRA");
  assert.equal(us.ruleCount, 4);
  assert.equal(cn.ruleCount, 2);
});

test("All 6 statutory records exist, obey STRUCTURED_SUMMARY_ONLY, and cite primary official .gov/.gov.cn portals", () => {
  const expectedIds = [
    "US_ERISA_ACA_APPEALS",
    "US_NSA_EMERGENCY_COST_SHARING",
    "US_NSA_NON_EMERGENCY_ANCILLARY",
    "US_HIPAA_ACCESS",
    "CN_NFRA_SHORT_TERM_2021_7",
    "CN_INSURANCE_LAW_16_17_23_24",
  ];

  assert.equal(STATUTORY_CORPUS.length, 6);
  for (const id of expectedIds) {
    const rec = getStatutoryRuleById(id);
    assert.ok(rec, `Missing statutory record ${id}`);
    assert.equal(rec.quotePolicy, "STRUCTURED_SUMMARY_ONLY");
    assert.match(
      rec.primarySourceUrl,
      /^https:\/\/(?:www\.)?(?:ecfr\.gov|uscode\.house\.gov|nfra\.gov\.cn|flk\.npc\.gov\.cn)\//,
      `Primary URL for ${id} must be an official government portal`,
    );
    assert.ok(rec.citation.length > 5);
    assert.ok(rec.operationalSummary.length > 20);
  }

  // Verify non-emergency ancillary rule clearly separates § 149.130 (air ambulance) and § 149.140 (QPA)
  const ancillary = getStatutoryRuleById("US_NSA_NON_EMERGENCY_ANCILLARY");
  assert.equal(ancillary.structuredRule.deadlinesHours.advanceNoticeAndConsent, 72);
  assert.equal(ancillary.structuredRule.deadlinesHours.shortNoticeOrSameDayConsent, 3);
  assert.ok(ancillary.citation.includes("149.130"));
  assert.ok(ancillary.citation.includes("149.140"));
  assert.equal(getStatutoryRuleById("DOES_NOT_EXIST"), null);
});

test("lookupStatutoryRights filters by jurisdiction, category, keyword, and evaluates China short-term renewal prohibitions", () => {
  const usSurprise = lookupStatutoryRights({
    jurisdiction: "US-FED",
    category: "SURPRISE_BILLING",
  });
  assert.equal(usSurprise.ok, true);
  assert.equal(usSurprise.matchedCount, 2);
  assert.equal(usSurprise.piiCheck, "CLEAN");
  assert.equal(usSurprise.disclaimer, DISCLAIMER);

  const usHipaa = lookupStatutoryRights({
    jurisdiction: "US-FED",
    category: "RECORDS_ACCESS",
    keyword: "164.524",
  });
  assert.equal(usHipaa.ok, true);
  assert.equal(usHipaa.matchedCount, 1);
  assert.equal(usHipaa.rules[0].ruleId, "US_HIPAA_ACCESS");

  const cnViolation = lookupStatutoryRights({
    jurisdiction: "CN-NFRA",
    category: "SHORT_TERM_RENEWAL",
    policyTermDays: 365,
    marketingFlags: ["自动续保", "承诺续保", "终身限额"],
    hasNonGuaranteedRenewalStatement: false,
  });
  assert.equal(cnViolation.ok, true);
  assert.equal(cnViolation.matchedCount, 1);
  assert.equal(cnViolation.rules[0].ruleId, "CN_NFRA_SHORT_TERM_2021_7");
  assert.equal(cnViolation.complianceAssessment.violation, true);
  assert.equal(cnViolation.complianceAssessment.severity, "HIGH");
  assert.deepEqual(cnViolation.complianceAssessment.prohibitedTermsDetected, [
    "自动续保",
    "承诺续保",
    "终身限额",
  ]);

  // Also detects "保证续保"
  const guaranteedFlag = evaluateCnShortTermMarketingCompliance({
    policyTermDays: 365,
    marketingFlags: ["保证续保"],
  });
  assert.equal(guaranteedFlag.violation, true);
  assert.deepEqual(guaranteedFlag.prohibitedTermsDetected, ["保证续保"]);

  // Clean compliant 1-year short-term policy with explicit "不保证续保" (must not false-positive on "保证续保")
  const cnClean = lookupStatutoryRights({
    jurisdiction: "CN-NFRA",
    policyTermDays: 365,
    marketingText: "本产品保险期间为一年，不保证续保，届满需重新申请。",
  });
  assert.equal(cnClean.ok, true);
  assert.equal(cnClean.complianceAssessment.violation, false);
  assert.equal(cnClean.complianceAssessment.status, "COMPLIANT");
  assert.deepEqual(cnClean.complianceAssessment.prohibitedTermsDetected, []);

  // Contradictory copy containing BOTH "不保证续保" and prohibited "保证续保" still triggers violation
  const cnMixed = evaluateCnShortTermMarketingCompliance({
    policyTermDays: 365,
    marketingText: "条款小字写不保证续保，但宣传页承诺保证续保至终身。",
  });
  assert.equal(cnMixed.violation, true);
  assert.deepEqual(cnMixed.prohibitedTermsDetected, ["保证续保"]);

  // Multi-year long-term policy (> 365d) is not flagged as short-term violation
  const cnLongTerm = lookupStatutoryRights({
    jurisdiction: "CN-NFRA",
    policyTermDays: 730,
    marketingFlags: ["保证续保"],
  });
  assert.equal(cnLongTerm.ok, true);
  assert.equal(cnLongTerm.complianceAssessment.status, "LONG_TERM_POLICY");
  assert.equal(cnLongTerm.complianceAssessment.violation, false);
});

test("Origin 2 Zero-PII Guard rejects SSN, CN ID, Email, Phone, Policy ID, and MRN without echoing raw values", () => {
  const piiVectors = [
    { label: "US SSN dashed", field: "keyword", value: "900-12-3456", expectedCategory: "US_SSN" },
    { label: "US SSN compact labeled", field: "keyword", value: "SSN: 900123456", expectedCategory: "US_SSN" },
    { label: "CN 18-digit ID", field: "keyword", value: "11010119900315002X", expectedCategory: "CN_ID" },
    { label: "Email address", field: "keyword", value: "elena.vance.demo@example.test", expectedCategory: "EMAIL" },
    { label: "US Phone", field: "keyword", value: "(212) 555-0194", expectedCategory: "PHONE" },
    { label: "CN Mobile Phone", field: "keyword", value: "138-0013-8000", expectedCategory: "PHONE" },
    { label: "US Policy ID", field: "keyword", value: "BCBS-NY-8841209", expectedCategory: "POLICY_ID" },
    { label: "CN Policy ID in marketingFlags", field: "marketingFlags", value: "CN-MED-2026-993018", expectedCategory: "POLICY_ID" },
    { label: "US MRN", field: "keyword", value: "MRN-774920", expectedCategory: "MRN" },
    { label: "CN MRN", field: "denialReason", value: "ZY-20260418", expectedCategory: "MRN" },
  ];

  for (const vec of piiVectors) {
    const query =
      vec.field === "marketingFlags"
        ? { jurisdiction: "CN-NFRA", marketingFlags: [vec.value] }
        : { jurisdiction: "US-FED", [vec.field]: vec.value };

    const res = lookupStatutoryRights(query);
    assert.equal(res.ok, false, `Expected RAW_PII_REJECTED for ${vec.label}`);
    assert.equal(
      res.reason,
      "RAW_PII_REJECTED: Origin 2 accepts zero-PII statutory queries only.",
    );
    assert.ok(
      res.blockedCategories.includes(vec.expectedCategory),
      `Expected category ${vec.expectedCategory} for ${vec.label}, got ${JSON.stringify(res.blockedCategories)}`,
    );

    // Crucial privacy invariant: raw input must NEVER be echoed back in response JSON
    const serialized = JSON.stringify(res);
    assert.equal(
      serialized.includes(vec.value),
      false,
      `Response echoed raw PII value for ${vec.label}`,
    );
  }

  // Verify optional external piiScanner callback (detectRawPii-style & redact-style)
  const resDetectStyle = lookupStatutoryRights(
    { jurisdiction: "US-FED", keyword: "Patient Elena Vance" },
    {
      piiScanner: () => ({
        hasPii: true,
        matches: [{ category: "PERSON_NAME", count: 1, length: 11 }],
      }),
    },
  );
  assert.equal(resDetectStyle.ok, false);
  assert.ok(resDetectStyle.blockedCategories.includes("PERSON_NAME"));
  assert.equal(JSON.stringify(resDetectStyle).includes("Elena Vance"), false);

  const resRedactStyle = lookupStatutoryRights(
    { jurisdiction: "US-FED", keyword: "St. Jude Metro Trauma Center" },
    {
      piiScanner: () => ({
        stats: { totalMasked: 1 },
        findings: [{ category: "FACILITY_NAME" }],
      }),
    },
  );
  assert.equal(resRedactStyle.ok, false);
  assert.ok(resRedactStyle.blockedCategories.includes("FACILITY_NAME"));
  assert.equal(JSON.stringify(resRedactStyle).includes("St. Jude"), false);

  // Legitimate statutory codes and dates must NOT false-positive
  const cleanQuery = lookupStatutoryRights({
    jurisdiction: "US-FED",
    keyword: "45 CFR 149.110 QPA 180 days emergency",
  });
  assert.equal(cleanQuery.ok, true);
  assert.ok(cleanQuery.matchedCount >= 1);
});

test("checkAppealDeadline covers all 6 claimType tracks deterministically in UTC", () => {
  assert.equal(CLAIM_TYPES.length, 6);
  const auditDate = "2027-01-12";

  // 1. er-surprise-eob (14d ago -> 166d remaining; expired at 200d ago; urgent adds 72h)
  const erActive = checkAppealDeadline({
    jurisdiction: "US-FED",
    claimType: "er-surprise-eob",
    determinationDate: "2026-12-29",
    auditDate,
  });
  assert.equal(erActive.ok, true);
  assert.equal(erActive.tracks[0].remainingDays, 166);
  assert.equal(erActive.tracks[0].status, "ACTIVE");

  const erExpired = checkAppealDeadline({
    jurisdiction: "US-FED",
    claimType: "er-surprise-eob",
    determinationDate: "2026-06-01",
    auditDate,
    urgent: true,
  });
  assert.equal(erExpired.ok, true);
  assert.equal(erExpired.tracks[0].status, "CRITICAL_72H");
  const erInternalExpired = erExpired.tracks.find((t) => t.trackId === "us-aca-internal-appeal");
  assert.equal(erInternalExpired.status, "EXPIRED");

  // 2. oncology-urgent-denial (22d ago -> 72h CRITICAL_72H, 158d internal, 4-month IRO, 30d HIPAA)
  const onc = checkAppealDeadline({
    jurisdiction: "US-FED",
    claimType: "oncology-urgent-denial",
    determinationDate: "2026-12-21",
    auditDate,
    urgent: true,
  });
  assert.equal(onc.ok, true);
  assert.equal(onc.tracks[0].status, "CRITICAL_72H");
  assert.equal(onc.tracks[0].remainingHours, 72);
  assert.equal(onc.tracks[1].remainingDays, 158);
  assert.equal(onc.tracks[2].deadlineIso, "2027-04-21");
  assert.equal(onc.tracks[3].remainingDays, 30);

  // 3. pre-service-denial (15d cap)
  const preOverdue = checkAppealDeadline({
    jurisdiction: "US-FED",
    claimType: "pre-service-denial",
    determinationDate: "2026-12-20",
    auditDate,
    urgent: false,
  });
  assert.equal(preOverdue.ok, true);
  assert.equal(preOverdue.tracks[0].remainingDays, -8);
  assert.equal(preOverdue.tracks[0].overdueDays, 8);
  assert.equal(preOverdue.tracks[0].status, "OVERDUE");

  // 4. post-service-denial (30d cap)
  const postActive = checkAppealDeadline({
    jurisdiction: "US-FED",
    claimType: "post-service-denial",
    determinationDate: "2027-01-01",
    auditDate,
  });
  assert.equal(postActive.ok, true);
  assert.equal(postActive.tracks[0].remainingDays, 19);
  assert.equal(postActive.tracks[0].status, "ACTIVE");

  // 5. hipaa-records-request (30d initial + 60d max extension)
  const hipaa = checkAppealDeadline({
    jurisdiction: "US-FED",
    claimType: "hipaa-records-request",
    determinationDate: "2026-12-08",
    auditDate,
  });
  assert.equal(hipaa.ok, true);
  assert.equal(hipaa.tracks[0].status, "OVERDUE");
  assert.equal(hipaa.tracks[0].overdueDays, 5);
  assert.equal(hipaa.tracks[1].status, "ACTIVE");
  assert.equal(hipaa.tracks[1].remainingDays, 25);

  // 6. cn-complex-claim (30d Art. 23 cap -> +6d overdue; 3d Art. 24 refusal; 10d payout)
  const cn = checkAppealDeadline({
    jurisdiction: "CN-NFRA",
    claimType: "cn-complex-claim",
    determinationDate: "2026-12-07",
    auditDate,
  });
  assert.equal(cn.ok, true);
  assert.equal(cn.tracks[0].status, "OVERDUE");
  assert.equal(cn.tracks[0].overdueDays, 6);
  assert.equal(cn.tracks[0].remainingDays, -6);
  assert.equal(cn.tracks[1].status, "OVERDUE");
  assert.equal(cn.tracks[2].remainingDays, 10);
});

test("Invalid inputs to lookupStatutoryRights and checkAppealDeadline safely return { ok: false, reason }", () => {
  const invalidLookups = [
    null,
    [],
    {},
    { jurisdiction: "EU-GDPR" },
    { jurisdiction: "US-FED", category: "MADE_UP" },
    { jurisdiction: "CN-NFRA", policyTermDays: 0 },
    { jurisdiction: "CN-NFRA", policyTermDays: 4000 },
    { jurisdiction: "US-FED", keyword: "a".repeat(81) },
    { jurisdiction: "CN-NFRA", marketingFlags: Array(9).fill("自动续保") },
  ];
  for (const input of invalidLookups) {
    const res = lookupStatutoryRights(input);
    assert.equal(res.ok, false);
    assert.ok(typeof res.reason === "string" && res.reason.length > 0);
  }

  const invalidDeadlines = [
    null,
    {},
    { jurisdiction: "UK", claimType: "er-surprise-eob", determinationDate: "2027-01-01" },
    { jurisdiction: "US-FED", claimType: "bad-type", determinationDate: "2027-01-01" },
    { jurisdiction: "US-FED", claimType: "cn-complex-claim", determinationDate: "2027-01-01" },
    { jurisdiction: "CN-NFRA", claimType: "er-surprise-eob", determinationDate: "2027-01-01" },
    { jurisdiction: "US-FED", claimType: "er-surprise-eob", determinationDate: "2026-02-30", auditDate: "2027-01-12" },
    { jurisdiction: "US-FED", claimType: "er-surprise-eob", determinationDate: "not-a-date", auditDate: "2027-01-12" },
    { jurisdiction: "US-FED", claimType: "er-surprise-eob", determinationDate: "2027-01-01", auditDate: "2027-02-29" },
    { jurisdiction: "US-FED", claimType: "er-surprise-eob", determinationDate: "2027-01-20", auditDate: "2027-01-12" },
    { jurisdiction: "US-FED", claimType: "er-surprise-eob", determinationDate: "2027-01-01", auditDate: "2027-01-12", urgent: "yes" },
  ];
  for (const input of invalidDeadlines) {
    const res = checkAppealDeadline(input);
    assert.equal(res.ok, false);
    assert.ok(typeof res.reason === "string" && res.reason.length > 0);
  }
});
