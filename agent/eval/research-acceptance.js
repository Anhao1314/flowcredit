#!/usr/bin/env node
// Acceptance of a synthetic, offline research scenario. The runner controls
// evidence visibility at each cutoff. It does not evaluate real-user benefit.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { studyBusinessQuestion, validateResearchRequest } from "../src/business-research.js";

const COMPANY = "Synthetic Inference";
const QUESTION = "营收增长以后，现金为什么仍然吃紧？";
const FIRST_CUTOFF = "2026-06-30";
const SECOND_CUTOFF = "2026-07-31";

const INVOICES = [
  { id: "matured-in-june", customer: "A", issuedOn: "2026-06-01", dueOn: "2026-06-20", amountCents: 60000 },
  { id: "not-due-in-june", customer: "B", issuedOn: "2026-06-25", dueOn: "2026-07-25", amountCents: 90000 }
];
const PAYMENTS = [
  { invoiceId: "matured-in-june", receivedOn: "2026-06-18", amountCents: 20000 },
  { invoiceId: "matured-in-june", receivedOn: "2026-07-07", amountCents: 40000 },
  { invoiceId: "not-due-in-june", receivedOn: "2026-07-24", amountCents: 90000 }
];
const FACTS = [
  { field: "revenueUsd", label: "Revenue", value: 1500, unit: "USD", form: "10-Q",
    periodEnd: FIRST_CUTOFF, filed: "2026-07-10", sourceUrl: "https://example.invalid/filing" }
];
const BILLABLE_HOURS = { "2026-05-31": 10, [FIRST_CUTOFF]: 15, [SECOND_CUTOFF]: 16 };

function snapshot(cutoff, previousPeriodEnd) {
  const invoices = INVOICES.filter(row => row.issuedOn <= cutoff);
  const payments = PAYMENTS.filter(row => row.receivedOn <= cutoff);
  const facts = FACTS.filter(row => row.filed <= cutoff);
  return {
    facts,
    request: {
      company: COMPANY, question: QUESTION, period: cutoff, modelConsent: false,
      operatingData: {
        currency: "USD", periodEnd: cutoff, previousPeriodEnd,
        revenue: [{ customer: "Synthetic cohort", unit: "billable GPU hour",
          previousQuantity: BILLABLE_HOURS[previousPeriodEnd], currentQuantity: BILLABLE_HOURS[cutoff],
          previousUnitPriceCents: 10000, currentUnitPriceCents: 10000 }],
        collections: { asOf: cutoff, invoices: structuredClone(invoices), payments: structuredClone(payments) }
      }
    }
  };
}

async function evaluate(snapshot) {
  const valid = validateResearchRequest(snapshot.request);
  if (!valid.ok) throw new Error("Invalid synthetic fixture: " + JSON.stringify(valid.errors));
  return studyBusinessQuestion(valid.input, {
    lookupPublicCompany: async () => ({ ok: true, facts: structuredClone(snapshot.facts) })
  });
}

export async function runResearchAcceptance() {
  const blindInput = snapshot(FIRST_CUTOFF, "2026-05-31");
  const blind = await evaluate(blindInput);
  const revealInput = snapshot(SECOND_CUTOFF, FIRST_CUTOFF);
  const reveal = await evaluate(revealInput);
  const replay = await evaluate(blindInput);
  const blindCollections = blind.operatingLedgers?.collections;
  const revealCollections = reveal.operatingLedgers?.collections;
  const hypothesis = (report, id) => report.hypotheses?.find(item => item.id === id)?.status ?? null;
  const checks = [
    { id: "first-cutoff-hides-future-evidence", pass: blindInput.facts.length === 0 &&
      blindInput.request.operatingData.collections.payments.length === 1 && blind.evidence.length === 0 },
    { id: "first-cutoff-replay-is-stable-after-reveal", pass: isDeepStrictEqual(blind, replay) },
    { id: "first-cutoff-numbers-reconcile", pass: blind.operatingLedgers?.revenue.changeCents === 50000 &&
      blindCollections?.overdueCents === 40000 && blindCollections?.unmaturedCents === 90000 },
    { id: "reveal-reconciles-the-same-invoices", pass: revealCollections?.overdueCents === 0 &&
      revealCollections?.unmaturedCents === 0 && revealCollections?.totalCollectedCents === 150000 &&
      blindCollections?.rows.every(row => revealCollections?.rows.some(later => later.id === row.id && later.status === "paid")) },
    ...["overdue-invoices", "unmatured-invoices"].map(id => ({
      id: id + "-changes-with-evidence", pass: hypothesis(blind, id) === "supported" && hypothesis(reveal, id) === "weakened"
    })),
    { id: "unobserved-payment-cause-stays-unknown", pass: [blind, reveal].every(report =>
      hypothesis(report, "capacity-prepayment") === "unknown" && report.status === "partial-analysis") }
  ].map(check => ({ ...check, pass: check.pass === true }));
  return {
    version: "flowcredit.research-acceptance/v1",
    dataStatus: "SYNTHETIC", realUserStatus: "REAL_USER_NOT_RUN",
    status: checks.every(check => check.pass) ? "PASS" : "FAIL",
    limitations: [
      "Offline synthetic evidence and deterministic acceptance checks only.",
      "The harness controls what was visible at each cutoff. This does not assert that live sources are point-in-time safe.",
      "No analyst comparison, work saved, or product benefit was measured."
    ],
    checks,
    phases: [{ cutoff: FIRST_CUTOFF, report: blind }, { cutoff: SECOND_CUTOFF, report: reveal }]
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--out" || !args[1]) {
    throw new Error("Usage: node eval/research-acceptance.js --out <file>");
  }
  const report = await runResearchAcceptance();
  const output = resolve(args[1]);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  console.log(report.status + " · " + report.dataStatus + " · " + report.realUserStatus + " · " + output);
  if (report.status !== "PASS") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
