const test = require("node:test");
const assert = require("node:assert/strict");
const { compute, computeCost, computeBoq, barWeight } = require("../domain.js");

test("steel approximate weight follows d²/162", () => {
  const result = compute("steel", { diameter: 12, length: 10, quantity: 10 });
  assert.match(result.value, /^88\.89 kg$/);
  assert.equal(result.toolId, "steel");
});

test("concrete returns net and waste-adjusted volume", () => {
  const result = compute("concrete", { length: 5, width: 4, depth: .15, count: 1, waste: 5 });
  assert.equal(result.value, "3.150 m³");
  assert.equal(result.details["Net geometric volume"], "3.000 m³");
});

test("brick estimate applies mortar joint and waste", () => {
  const base = compute("brick", { wallLength: 5, wallHeight: 3, openingArea: 0, thickness: 115, brickLength: 190, brickHeight: 90, brickWidth: 90, joint: 10, waste: 0 });
  const withWaste = compute("brick", { wallLength: 5, wallHeight: 3, openingArea: 0, thickness: 115, brickLength: 190, brickHeight: 90, brickWidth: 90, joint: 10, waste: 10 });
  assert.ok(Number.parseInt(withWaste.value) >= Number.parseInt(base.value));
  assert.match(base.formula, /mortar joint/);
  const openings = compute("brick", { wallLength: 5, wallHeight: 3, openingArea: 2, thickness: 115, brickLength: 190, brickHeight: 90, brickWidth: 90, joint: 10, waste: 0 });
  assert.ok(Number.parseInt(openings.value) < Number.parseInt(base.value));
});

test("plaster material split follows entered parts", () => {
  const result = compute("plaster", { area: 50, thickness: 12, dryFactor: 1.33, cementParts: 1, sandParts: 4 });
  assert.equal(result.details["Wet mortar volume"], "0.600 m³");
  assert.equal(result.details["Dry volume"], "0.798 m³");
  assert.match(result.assumptions, /1:4/);
});

test("paint quantity accounts for openings, coats and waste", () => {
  const result = compute("paint", { area: 50, openings: 5, coverage: 10, coats: 2, waste: 5 });
  assert.equal(result.value, "9.45 L");
});

test("cost estimate applies contingency then tax", () => {
  const result = computeCost([{ name: "Concrete", qty: 2, unit: "m³", rate: 5000 }], 10, 18);
  assert.equal(result.subtotal, 10000);
  assert.equal(result.total, 12980);
});

test("BOQ applies wastage, separates material and labour, then overhead and tax", () => {
  const result = computeBoq([{
    name: "Concrete",
    items: [{ description: "Ready-mix concrete", qty: 10, wastePercent: 5, unit: "m³", notes: "", materialRate: 5000, laborRate: 250 }]
  }], 10, 18);
  assert.equal(result.items[0].adjustedQty, 10.5);
  assert.equal(result.materials, 52500);
  assert.equal(result.labor, 2625);
  assert.equal(result.subtotal, 55125);
  assert.equal(result.overheadAmount, 5512.5);
  assert.equal(result.taxAmount, 10914.75);
  assert.equal(result.grandTotal, 71552.25);
  assert.equal(result.pricedItems, 1);
});

test("BOQ permits blank rates but rejects invalid quantities and percentages", () => {
  const result = computeBoq([{
    name: "Earthwork",
    items: [{ description: "Excavation", qty: 100, wastePercent: 0, unit: "m³", notes: "", materialRate: null, laborRate: null }]
  }], 0, 0);
  assert.equal(result.grandTotal, 0);
  assert.equal(result.pricedItems, 0);
  assert.throws(() => computeBoq([{ name: "Earthwork", items: [{ description: "Excavation", qty: -1, wastePercent: 0, unit: "m³", materialRate: 0, laborRate: 0 }] }], 0, 0), /quantities and wastage/);
  assert.throws(() => computeBoq([{ name: "Earthwork", items: [{ description: "Excavation", qty: 1, wastePercent: 101, unit: "m³", materialRate: 0, laborRate: 0 }] }], 0, 0), /wastage cannot exceed/);
  assert.throws(() => computeBoq([{ name: "Earthwork", items: [{ description: "", qty: 1, wastePercent: 0, unit: "m³", materialRate: null, laborRate: null }] }], 0, 0), /description and unit/);
  assert.throws(() => computeBoq([{ name: "Earthwork", items: [{ description: "Excavation", qty: 1, wastePercent: 0, unit: "m³", materialRate: 0, laborRate: 0 }] }], 101, 0), /between 0 and 100%/);
});

test("bar bending weight helper returns theoretical unit-mass basis", () => {
  const result = barWeight(16, 3.24, 8);
  assert.ok(Math.abs(result.totalKg - (256 / 162 * 3.24 * 8)) < 1e-10);
});

test("negative, non-finite and out-of-range inputs are rejected", () => {
  assert.throws(() => compute("steel", { diameter: -12, length: 2, quantity: 1 }), /non-negative/);
  assert.throws(() => compute("steel", { diameter: 12, length: Infinity, quantity: 1 }), /non-negative/);
  assert.throws(() => compute("concrete", { length: 1, width: 1, depth: 1, count: 1, waste: 101 }), /cannot exceed/);
  assert.throws(() => compute("paint", { area: 5, openings: 6, coverage: 10, coats: 2, waste: 0 }), /Deducted area/);
  assert.throws(() => computeCost([{ name: "x", qty: -1, unit: "m", rate: 2 }], 0, 0), /non-negative quantity/);
  assert.throws(() => computeCost([{ name: "x", qty: 1, unit: "m", rate: 0 }], 0, 0), /positive user-quoted rate/);
});
