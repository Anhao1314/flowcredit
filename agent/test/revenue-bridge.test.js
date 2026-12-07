import test from "node:test";
import assert from "node:assert/strict";
import { revenueBridge } from "../src/revenue-bridge.js";

const continuing = {
  customer: "A", unit: "million billable tokens",
  previousQuantity: 10, currentQuantity: 12, previousUnitPriceCents: 200, currentUnitPriceCents: 250
};

test("revenue bridge reconciles continuing volume and price, entry and exit", () => {
  const bridge = revenueBridge([
    continuing,
    { ...continuing, customer: "B", previousQuantity: 0, currentQuantity: 4 },
    { ...continuing, customer: "C", previousQuantity: 3, currentQuantity: 0 }
  ]);
  assert.equal(bridge.previousRevenueCents, 2600);
  assert.equal(bridge.currentRevenueCents, 4000);
  assert.equal(bridge.volumeEffectCents, 400);
  assert.equal(bridge.priceEffectCents, 600);
  assert.equal(bridge.customerMixEffectCents, 400);
  assert.equal(bridge.changeCents, bridge.volumeEffectCents + bridge.priceEffectCents + bridge.customerMixEffectCents);
  assert.deepEqual(bridge.rows.map(row => row.changeCents), [1000, 1000, -600]);
});

test("revenue bridge rejects invalid rows, duplicates and unsafe aggregate cents", () => {
  assert.throws(() => revenueBridge([]), TypeError);
  assert.throws(() => revenueBridge(Array(1)), TypeError);
  assert.throws(() => revenueBridge([continuing, { ...continuing, customer: " A " }]), TypeError);
  assert.throws(() => revenueBridge([{ ...continuing, previousUnitPriceCents: 0.5 }]), TypeError);
  assert.throws(() => revenueBridge([{ ...continuing, previousUnitPriceCents: null }]), TypeError);
  const large = { ...continuing, previousQuantity: 1, previousUnitPriceCents: Number.MAX_SAFE_INTEGER };
  assert.throws(() => revenueBridge([large, { ...large, customer: "B" }]), RangeError);
});
