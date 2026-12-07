import assert from "node:assert/strict";
import test from "node:test";
import { capacityBridge } from "../src/capacity-bridge.js";

const contract = {
  capacityHours: 100,
  committedPaymentCents: 1601,
  sellingPricePerHourCents: 90,
  variableCostPerHourCents: 50,
  signedDemandHours: 40,
  paymentDueOn: "2026-12-31"
};

test("capacity bridge rounds break-even up and separates signed demand from capacity", () => {
  const result = capacityBridge(contract);
  assert.equal(result.breakEvenHours, 41);
  assert.equal(result.breakEvenFeasible, true);
  assert.deepEqual(result.signedDemandUtilizationRatio, { numerator: 40, denominator: 100 });
  assert.equal(result.signedDemandNetCents, -1);
  assert.equal(result.maxCapacityNetCents, 2399);
  assert.equal(result.paymentDueOn, "2026-12-31");
});

test("signed demand above capacity discloses unserved hours", () => {
  const result = capacityBridge({ ...contract, signedDemandHours: 125 });
  assert.equal(result.signedDemandShortfallHours, 25);
  assert.equal(result.signedDemandContributionCents, 4000);
});

test("unprofitable unit economics do not invent a break-even point", () => {
  const result = capacityBridge({ ...contract, variableCostPerHourCents: 100 });
  assert.equal(result.breakEvenHours, null);
  assert.equal(result.breakEvenFeasible, false);
  assert.equal(result.maxCapacityNetCents, -2601);
});

test("invalid dates, fractional hours and unsafe arithmetic fail closed", () => {
  assert.throws(() => capacityBridge({ ...contract, paymentDueOn: "2026-02-29" }), TypeError);
  assert.throws(() => capacityBridge({ ...contract, signedDemandHours: 0.5 }), TypeError);
  assert.throws(() => capacityBridge({ ...contract, sellingPricePerHourCents: Number.MAX_SAFE_INTEGER }), RangeError);
});
