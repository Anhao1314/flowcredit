/** Two-period revenue bridge for matched customer/billing-unit observations.
 * All prices use the same currency, in cents per billing unit. Quantities count
 * the named billing unit, such as millions of billable tokens, in whole units.
 */
const MEASURES = [
  "previousRevenueCents", "currentRevenueCents", "changeCents",
  "volumeEffectCents", "priceEffectCents", "customerMixEffectCents"
];
const INPUT_NUMBERS = ["previousQuantity", "currentQuantity", "previousUnitPriceCents", "currentUnitPriceCents"];

function exactCents(value) {
  const numeric = Number(value);
  if (!Number.isSafeInteger(numeric)) throw new RangeError("Revenue bridge exceeds safe integer cents.");
  return numeric;
}

export function revenueBridge(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new TypeError("Revenue bridge requires at least one observation.");
  const seen = new Set();
  const totals = Object.fromEntries(MEASURES.map(key => [key, 0n]));
  const outcomes = Array.from(rows, (row, index) => {
    const customer = typeof row?.customer === "string" ? row.customer.trim() : "";
    const unit = typeof row?.unit === "string" ? row.unit.trim() : "";
    if (!customer || !unit) throw new TypeError("Revenue row " + (index + 1) + " needs a customer and billing unit.");
    const key = JSON.stringify([customer, unit]);
    if (seen.has(key)) throw new TypeError("Revenue bridge has a duplicate customer and billing unit.");
    seen.add(key);

    const inputs = INPUT_NUMBERS.map(field => {
      const value = row[field];
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new TypeError("Revenue row " + (index + 1) + " requires a non-negative integer " + field + ".");
      }
      return BigInt(value);
    });
    const [oldQuantity, newQuantity, oldPrice, newPrice] = inputs;
    const previousRevenueCents = oldQuantity * oldPrice;
    const currentRevenueCents = newQuantity * newPrice;
    const changeCents = currentRevenueCents - previousRevenueCents;
    const continuing = oldQuantity > 0n && newQuantity > 0n;
    const amounts = {
      previousRevenueCents, currentRevenueCents, changeCents,
      volumeEffectCents: continuing ? (newQuantity - oldQuantity) * oldPrice : 0n,
      priceEffectCents: continuing ? newQuantity * (newPrice - oldPrice) : 0n,
      customerMixEffectCents: continuing ? 0n : changeCents
    };
    const result = { customer, unit };
    for (const field of INPUT_NUMBERS) result[field] = row[field];
    for (const field of MEASURES) {
      totals[field] += amounts[field];
      result[field] = exactCents(amounts[field]);
    }
    return result;
  });
  return {
    ...Object.fromEntries(MEASURES.map(field => [field, exactCents(totals[field])])),
    rows: outcomes
  };
}
