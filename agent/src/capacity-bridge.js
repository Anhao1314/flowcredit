// Deterministic, single-period contract scenario. Signed hours are delivery
// assumptions; the scenario cannot establish revenue recognition or collection.

const INPUT_KEYS = [
  "capacityHours", "committedPaymentCents", "sellingPricePerHourCents",
  "variableCostPerHourCents", "signedDemandHours", "paymentDueOn"
];

function safeNumber(value) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError("Capacity calculation exceeds safe integer range");
  }
  return Number(value);
}

function validateInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Capacity contract must be an object");
  for (const key of Object.keys(input)) {
    if (!INPUT_KEYS.includes(key)) throw new TypeError("Unsupported capacity contract field: " + key);
  }
  for (const key of INPUT_KEYS.slice(0, -1)) {
    if (!Number.isSafeInteger(input[key]) || input[key] < 0) {
      throw new TypeError(key + " must be a nonnegative safe integer");
    }
  }
  if (!input.capacityHours) throw new RangeError("capacityHours must be positive");
  const date = input.paymentDueOn;
  const parsed = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(date + "T00:00:00Z") : null;
  if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new TypeError("paymentDueOn must be a valid YYYY-MM-DD date");
  }
}

export function capacityBridge(input) {
  validateInput(input);
  const { capacityHours, committedPaymentCents, sellingPricePerHourCents, variableCostPerHourCents, signedDemandHours, paymentDueOn } = input;
  const margin = BigInt(sellingPricePerHourCents) - BigInt(variableCostPerHourCents);
  const commitment = BigInt(committedPaymentCents);
  const deliverableHours = Math.min(signedDemandHours, capacityHours);
  const signedContribution = margin * BigInt(deliverableHours);
  const breakEvenHours = commitment === 0n ? 0
    : margin > 0n ? safeNumber((commitment + margin - 1n) / margin) : null;
  return {
    capacityHours, committedPaymentCents, sellingPricePerHourCents, variableCostPerHourCents, signedDemandHours, paymentDueOn,
    contributionPerHourCents: safeNumber(margin),
    breakEvenHours,
    breakEvenFeasible: breakEvenHours !== null && breakEvenHours <= capacityHours,
    deliverableSignedDemandHours: deliverableHours,
    signedDemandShortfallHours: signedDemandHours - deliverableHours,
    signedDemandUtilizationRatio: { numerator: deliverableHours, denominator: capacityHours },
    signedDemandContributionCents: safeNumber(signedContribution),
    signedDemandNetCents: safeNumber(signedContribution - commitment),
    maxCapacityNetCents: safeNumber(margin * BigInt(capacityHours) - commitment)
  };
}
