const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const calculationsSource = fs.readFileSync(
  path.join(__dirname, "..", "rebar-takeoff", "Rebar_Calculations.js"),
  "utf8"
);
const constantsSource = fs.readFileSync(
  path.join(__dirname, "..", "rebar-takeoff", "Rebar_Constants.js"),
  "utf8"
);

function createConstantsApp(standard) {
  const app = {};
  vm.runInNewContext(constantsSource, {
    window: { RebarApp: app, location: { search: `?standard=${standard}` } },
    URLSearchParams,
    Intl
  });
  return app;
}

test("standard-specific bar weights and local storage are isolated", () => {
  const india = createConstantsApp("india");
  const us = createConstantsApp("us");
  assert.equal(india.BAR_WEIGHTS["12"], 12 * 12 / 162);
  assert.equal(india.STORAGE_KEY, "rebar-estimation-takeoff-v2-india");
  assert.equal(us.BAR_WEIGHTS["#4"], 0.668);
  assert.equal(us.STORAGE_KEY, "rebar-estimation-takeoff-v2");
});

function createCalculationApp(isIndia) {
  const app = {
    IS_INDIA: isIndia,
    BAR_WEIGHTS: isIndia ? { "12": 12 * 12 / 162 } : { "#4": 0.668 },
    HOOK_90_LENGTH_INCHES: { "#4": 8 },
    HOOK_180_LENGTH_INCHES: { "#4": 6 }
  };
  const document = {
    getElementById(id) {
      return id === "takeoff-rows"
        ? { querySelectorAll: () => [] }
        : { addEventListener() {} };
    }
  };
  vm.runInNewContext(calculationsSource, { window: { RebarApp: app }, document });
  return app;
}

function makeRow(values) {
  const inputs = Object.fromEntries(Object.entries(values).map(([field, value]) => [field, {
    value: String(value),
    dataset: { field },
    setCustomValidity() {},
    setAttribute() {},
    closest: () => row
  }]));
  const row = {
    classList: { contains: () => false },
    querySelector(selector) {
      const field = selector.match(/data-field="([^"]+)"/)?.[1];
      return inputs[field] || null;
    },
    querySelectorAll(selector) {
      return selector.includes("data-field=")
        ? Object.entries(inputs)
          .filter(([field]) => ["L1", "L2", "L3", "L4", "L5"].includes(field))
          .map(([, input]) => input)
        : [row];
    }
  };
  return row;
}

test("Indian mode calculates kg from metric bar mass and millimetre lengths", () => {
  const app = createCalculationApp(true);
  const result = app.getRowResults(makeRow({
    qty: 10, span: 0, spcg: 0, mult: 1, size: "12",
    L1: 2000, L2: "", L3: "", L4: "", L5: ""
  }));
  assert.ok(Math.abs(result.lbs - (12 * 12 / 162 * 20)) < 1e-10);
  assert.equal(result.cutLength, 2000);
});

test("Indian mode rejects US hook codes and requires manual metric lengths", () => {
  const app = createCalculationApp(true);
  const row = makeRow({
    function: "", qty: 1, span: 0, spcg: 0, mult: 1, size: "12",
    L1: "S90", L2: "", L3: "", L4: "", L5: ""
  });
  const input = row.querySelector('[data-field="L1"]');
  const rows = { querySelectorAll: selector => row.querySelectorAll(selector) };
  const document = {
    getElementById(id) {
      return id === "takeoff-rows" ? rows : { addEventListener() {} };
    }
  };
  const testApp = { ...app };
  vm.runInNewContext(calculationsSource, { window: { RebarApp: testApp }, document });
  assert.match(testApp.getLengthInputError(), /numeric length in millimetres/);
  assert.equal(input.value, "S90");
});

test("US mode retains ACI hook conversion and imperial weight calculation", () => {
  const app = createCalculationApp(false);
  const result = app.getRowResults(makeRow({
    qty: 1, span: 0, spcg: 0, mult: 1, size: "4",
    L1: "S90", L2: "", L3: "", L4: "", L5: ""
  }));
  assert.equal(result.cutLength, 8 / 12);
  assert.ok(Math.abs(result.lbs - (8 / 12 * 0.668)) < 1e-12);
});
