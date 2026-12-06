/* Pure, dependency-free engineering estimate functions, also used by node tests. */
(function (scope) {
  "use strict";
  const number = (n) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const positive = (values, names) => names.forEach((name) => {
    if (!Number.isFinite(values[name]) || values[name] <= 0) throw new Error(`${name} must be a finite number greater than zero.`);
  });
  const nonnegative = (values) => Object.entries(values).forEach(([name, value]) => {
    if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a finite, non-negative number.`);
  });
  function compute(id, x) {
    nonnegative(x);
    const common = { date: new Date().toISOString(), toolId: id };
    if (id === "steel") {
      positive(x, ["diameter", "length", "quantity"]);
      if (!Number.isInteger(x.quantity)) throw new Error("Bar quantity must be a whole number.");
      const unit = x.diameter ** 2 / 162, total = unit * x.length * x.quantity;
      if (!Number.isFinite(total)) throw new Error("Calculated weight is outside the supported numeric range.");
      return { ...common, label: "Total theoretical rebar weight", value: `${number(total)} kg`, details: { "Weight per metre": `${number(unit)} kg/m`, "Length per bar": `${number(x.length)} m`, "Bar count": number(x.quantity) }, formula: "d² / 162 kg/m × bar length × quantity (d in mm).", assumptions: "Nominal round-bar mass approximation; actual mass varies by product and tolerance." };
    }
    if (id === "concrete") {
      positive(x, ["length", "width", "depth", "count"]);
      if (!Number.isInteger(x.count)) throw new Error("Element count must be a whole number.");
      if (x.waste > 100) throw new Error("Order allowance cannot exceed 100%.");
      const net = x.length * x.width * x.depth * x.count, order = net * (1 + x.waste / 100);
      if (!Number.isFinite(order)) throw new Error("Calculated volume is outside the supported numeric range.");
      return { ...common, label: "Order volume (estimate)", value: `${order.toFixed(3)} m³`, details: { "Net geometric volume": `${net.toFixed(3)} m³`, "Element count": number(x.count), "Order allowance": `${number(x.waste)}%` }, formula: "Length × width × depth × count; order estimate = net volume × (1 + allowance).", assumptions: "Rectangular geometry; waste is an editable allowance. Mix proportions are not a design recommendation." };
    }
    if (id === "brick") {
      positive(x, ["wallLength", "wallHeight", "thickness", "brickLength", "brickHeight", "brickWidth"]);
      if (x.waste > 100) throw new Error("Breakage allowance cannot exceed 100%.");
      const grossArea = x.wallLength * x.wallHeight;
      if (x.openingArea > grossArea) throw new Error("Opening area cannot exceed gross wall area.");
      const area = grossArea - x.openingArea, wallVol = area * x.thickness / 1000;
      const moduleVol = ((x.brickLength + x.joint) * (x.brickHeight + x.joint) * (x.brickWidth + x.joint)) / 1e9;
      const count = Math.ceil(wallVol / moduleVol * (1 + x.waste / 100));
      if (!Number.isFinite(count)) throw new Error("Calculated brick quantity is outside the supported numeric range.");
      return { ...common, label: "Estimated brick quantity", value: `${number(count)} bricks`, details: { "Gross wall area": `${number(grossArea)} m²`, "Openings deducted": `${number(x.openingArea)} m²`, "Net wall volume": `${wallVol.toFixed(3)} m³`, "Waste allowance": `${number(x.waste)}%` }, formula: "Net wall volume ÷ (brick dimensions + mortar joint on each module axis) × (1 + waste).", assumptions: "Opening area, nominal brick dimensions, joint size and breakage allowance are user-editable; this is a planning estimate." };
    }
    if (id === "plaster") {
      positive(x, ["area", "thickness", "dryFactor", "cementParts", "sandParts"]);
      const wet = x.area * x.thickness / 1000, dry = wet * x.dryFactor, sum = x.cementParts + x.sandParts;
      const cementM3 = dry * x.cementParts / sum, sandM3 = dry * x.sandParts / sum;
      if (![wet,dry,cementM3,sandM3].every(Number.isFinite)) throw new Error("Calculated plaster volume is outside the supported numeric range.");
      return { ...common, label: "Estimated material volumes", value: `${cementM3.toFixed(3)} m³ cement`, details: { "Wet mortar volume": `${wet.toFixed(3)} m³`, "Dry volume": `${dry.toFixed(3)} m³`, "Sand volume": `${sandM3.toFixed(3)} m³`, "Cement bags (approx.)": `${(cementM3 / .0347).toFixed(1)} × 50 kg` }, formula: "Wet volume = area × thickness; dry volume = wet volume × dry factor; divide by mix parts.", assumptions: `User-selected ${x.cementParts}:${x.sandParts} cement:sand ratio and dry-volume factor ${x.dryFactor}. Bag conversion assumes approx. 0.0347 m³ per 50 kg bag.` };
    }
    if (id === "paint") {
      positive(x, ["area", "coverage", "coats"]);
      if (!Number.isInteger(x.coats)) throw new Error("Number of coats must be a whole number.");
      if (x.openings > x.area || x.waste > 100) throw new Error("Deducted area must not exceed paintable area; wastage cannot exceed 100%.");
      const net = x.area - x.openings, base = net / x.coverage * x.coats, total = base * (1 + x.waste / 100);
      if (!Number.isFinite(total)) throw new Error("Calculated paint quantity is outside the supported numeric range.");
      return { ...common, label: "Estimated paint quantity", value: `${number(total)} L`, details: { "Net paintable area": `${number(net)} m²`, "Paint before allowance": `${number(base)} L`, "Coats": number(x.coats), "Coverage assumption": `${number(x.coverage)} m²/L/coat` }, formula: "Net area ÷ coverage × coats × (1 + waste percentage).", assumptions: "Coverage is user-entered; surface texture, primer, application method and product specifications affect consumption." };
    }
    throw new Error("Unknown calculator.");
  }
  function computeCost(rows, contingency, tax) {
    if (!Array.isArray(rows) || !rows.length) throw new Error("Add at least one estimate line item.");
    if (![contingency, tax].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) throw new Error("Contingency and tax must be between 0 and 100%.");
    rows.forEach((r) => {
      if (!r.name || !r.unit || !Number.isFinite(r.qty) || r.qty < 0 || !Number.isFinite(r.rate) || r.rate <= 0) throw new Error("Enter a description, non-negative quantity and positive user-quoted rate for each item.");
    });
    const subtotal = rows.reduce((a, r) => a + r.qty * r.rate, 0), withContingency = subtotal * (1 + contingency / 100);
    return { subtotal, total: withContingency * (1 + tax / 100), contingencyAmount: subtotal * contingency / 100, taxAmount: withContingency * tax / 100 };
  }
  function computeBoq(sections, overheadPercent, taxPercent) {
    if (!Array.isArray(sections) || !sections.length) throw new Error("Add at least one BOQ section.");
    if (![overheadPercent, taxPercent].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) throw new Error("Overhead and tax must be between 0 and 100%.");
    const items = [];
    sections.forEach(section => {
      if (!section.name?.trim() || !Array.isArray(section.items)) throw new Error("Every BOQ section needs a name and a list of items.");
      section.items.forEach(item => {
        const { description, unit, qty, wastePercent, materialRate, laborRate } = item;
        if (!description?.trim() || !unit?.trim()) throw new Error("Every BOQ item needs a description and unit.");
        if (![qty, wastePercent].every(n => Number.isFinite(n) && n >= 0) || wastePercent > 100) throw new Error("BOQ quantities and wastage must be finite and non-negative; wastage cannot exceed 100%.");
        for (const [label, rate] of [["Material rate", materialRate], ["Labour rate", laborRate]]) {
          if (rate !== null && (!Number.isFinite(rate) || rate < 0)) throw new Error(`${label} must be blank or a finite non-negative amount.`);
        }
        const adjustedQty = qty * (1 + wastePercent / 100);
        const materialTotal = adjustedQty * (materialRate ?? 0);
        const laborTotal = adjustedQty * (laborRate ?? 0);
        const itemTotal = materialTotal + laborTotal;
        if (![adjustedQty, materialTotal, laborTotal, itemTotal].every(Number.isFinite)) throw new Error("A BOQ line total is outside the supported numeric range.");
        items.push({
          section: section.name.trim(),
          description: description.trim(),
          qty,
          wastePercent,
          adjustedQty,
          unit: unit.trim(),
          notes: String(item.notes || "").trim(),
          materialRate,
          laborRate,
          materialTotal,
          laborTotal,
          itemTotal,
          priced: materialRate !== null && laborRate !== null
        });
      });
    });
    if (!items.length) throw new Error("Add at least one BOQ item.");
    const materials = items.reduce((sum, item) => sum + item.materialTotal, 0);
    const labor = items.reduce((sum, item) => sum + item.laborTotal, 0);
    const subtotal = materials + labor;
    const overheadAmount = subtotal * overheadPercent / 100;
    const taxBase = subtotal + overheadAmount;
    const taxAmount = taxBase * taxPercent / 100;
    const grandTotal = taxBase + taxAmount;
    if (![materials, labor, subtotal, overheadAmount, taxAmount, grandTotal].every(Number.isFinite)) throw new Error("BOQ totals are outside the supported numeric range.");
    return {
      items,
      materials,
      labor,
      subtotal,
      overheadPercent,
      overheadAmount,
      taxPercent,
      taxAmount,
      grandTotal,
      pricedItems: items.filter(item => item.priced).length
    };
  }
  function barWeight(diameterMm, lengthM, quantity) {
    if (![diameterMm, lengthM, quantity].every(Number.isFinite) || diameterMm <= 0 || lengthM <= 0 || quantity <= 0) throw new Error("Bar diameter, length and quantity must be greater than zero.");
    return { unitKgM: diameterMm ** 2 / 162, totalKg: diameterMm ** 2 / 162 * lengthM * quantity };
  }
  const api = { compute, computeCost, computeBoq, barWeight };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  scope.BuildwiseDomain = api;
})(typeof window !== "undefined" ? window : globalThis);
