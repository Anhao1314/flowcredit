import test from "node:test";
import assert from "node:assert/strict";
import { collectionBridge } from "../src/collection-bridge.js";

const invoice = (id, dueOn) => ({ id, customer: "example", issuedOn: "2026-04-01", dueOn, amountCents: 1000 });

test("collections use a fixed due cohort and honor the cutoff", () => {
  const result = collectionBridge({
    asOf: "2026-05-01",
    invoices: [invoice("old", "2026-04-20"), invoice("today", "2026-05-01"), invoice("new", "2026-05-20")],
    payments: [
      { invoiceId: "old", receivedOn: "2026-04-30", amountCents: 300 },
      { invoiceId: "old", receivedOn: "2026-05-03", amountCents: 700 },
      { invoiceId: "new", receivedOn: "2026-04-30", amountCents: 100 },
    ],
  });
  assert.equal(result.dueInvoiceCents, 2000);
  assert.equal(result.collectedOnDueInvoicesCents, 300);
  assert.equal(result.overdueCents, 700);
  assert.equal(result.currentDueCents, 1000);
  assert.equal(result.unmaturedCents, 900);
  assert.equal(result.totalCollectedCents, 400);
});

test("collections reject invalid dates, duplicate invoices and unsupported payments", () => {
  const input = { asOf: "2026-05-01", invoices: [invoice("old", "2026-04-20")], payments: [] };
  assert.throws(() => collectionBridge({ ...input, asOf: "2026-02-30" }), TypeError);
  assert.throws(() => collectionBridge({ ...input, invoices: [...input.invoices, ...input.invoices] }), RangeError);
  assert.throws(() => collectionBridge({ ...input, payments: [{ invoiceId: "old", receivedOn: "2026-04-30", amountCents: 1001 }] }), RangeError);
  assert.throws(() => collectionBridge({ ...input, payments: [{ invoiceId: "unknown", receivedOn: "2026-04-30", amountCents: 1 }] }), RangeError);
});
