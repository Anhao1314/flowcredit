function date(value, field) {
  const timestamp = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? Date.parse(value + "T00:00:00Z") : NaN;
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    throw new TypeError(field + " must be a calendar date (YYYY-MM-DD)");
  }
  return value;
}

function label(value, field) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new TypeError(field + " must be a non-empty string with no surrounding whitespace");
  }
  return value;
}

function amount(value) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError("amountCents must be a positive safe integer");
  return value;
}

function safeSum(left, right) {
  const total = left + right;
  if (!Number.isSafeInteger(total)) throw new RangeError("collection total exceeds safe integer cents");
  return total;
}

export function collectionBridge({ asOf, invoices, payments }) {
  date(asOf, "asOf");
  if (!Array.isArray(invoices) || !Array.isArray(payments)) throw new TypeError("invoices and payments must be arrays");
  const ledger = new Map();
  for (const { id, customer, issuedOn, dueOn, amountCents } of invoices) {
    label(id, "invoice id");
    label(customer, "customer");
    date(issuedOn, "issuedOn");
    date(dueOn, "dueOn");
    amount(amountCents);
    if (dueOn < issuedOn || ledger.has(id)) throw new RangeError("invalid invoice dates or duplicate invoice id");
    ledger.set(id, { id, customer, issuedOn, dueOn, amountCents, receivedCents: 0, allPaymentsCents: 0 });
  }

  for (const { invoiceId, receivedOn, amountCents } of payments) {
    date(receivedOn, "receivedOn");
    amount(amountCents);
    const invoice = ledger.get(invoiceId);
    if (!invoice || receivedOn < invoice.issuedOn) throw new RangeError("payment does not match an issued invoice");
    invoice.allPaymentsCents = safeSum(invoice.allPaymentsCents, amountCents);
    if (invoice.allPaymentsCents > invoice.amountCents) throw new RangeError("payments exceed invoice face value");
    if (receivedOn <= asOf) invoice.receivedCents = safeSum(invoice.receivedCents, amountCents);
  }

  const totals = { dueInvoiceCents: 0, collectedOnDueInvoicesCents: 0, overdueCents: 0, unmaturedCents: 0, totalCollectedCents: 0 };
  const rows = [];
  for (const { allPaymentsCents, ...invoice } of ledger.values()) {
    if (invoice.issuedOn > asOf) continue;
    const outstandingCents = invoice.amountCents - invoice.receivedCents;
    const due = invoice.dueOn <= asOf;
    const status = outstandingCents === 0 ? "paid" : !due ? "unmatured" : invoice.dueOn === asOf ? "due" : "overdue";
    rows.push({ ...invoice, outstandingCents, status });
    totals.totalCollectedCents = safeSum(totals.totalCollectedCents, invoice.receivedCents);
    if (due) {
      totals.dueInvoiceCents = safeSum(totals.dueInvoiceCents, invoice.amountCents);
      totals.collectedOnDueInvoicesCents = safeSum(totals.collectedOnDueInvoicesCents, invoice.receivedCents);
      if (status === "overdue") totals.overdueCents = safeSum(totals.overdueCents, outstandingCents);
    } else {
      totals.unmaturedCents = safeSum(totals.unmaturedCents, outstandingCents);
    }
  }
  return { asOf, ...totals, currentDueCents: totals.dueInvoiceCents - totals.collectedOnDueInvoicesCents - totals.overdueCents, rows };
}
