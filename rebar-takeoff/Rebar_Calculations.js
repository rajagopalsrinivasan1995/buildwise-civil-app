(() => {
  "use strict";

  const app = window.RebarApp = window.RebarApp || {};

  function getNumber(row, field) {
    const value = Number(row.querySelector(`[data-field="${field}"]`)?.value);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  function normalizeLengthInput(input) {
    if (app.IS_INDIA) return;
    if (!input.matches('[data-field="L1"], [data-field="L2"], [data-field="L3"], [data-field="L4"], [data-field="L5"]')) return;
    const value = input.value.trim().toUpperCase().replace(/\s+/g, "");
    const hookMatch = value.match(/^(\d+(?:\.\d+)?)?(S90|S180)$/);
    if (hookMatch && Number(hookMatch[1] || "1") > 0) input.value = value;
  }

  function normalizeClassInput(input) {
    if (input.matches('[data-field="cls"]')) input.value = input.value.toUpperCase();
  }

  function parseHookLength(value) {
    const match = value.trim().toUpperCase().replace(/\s+/g, "").match(/^(\d+(?:\.\d+)?)?(S90|S180)$/);
    if (!match) return null;
    const multiplier = Number(match[1] || "1");
    if (!Number.isFinite(multiplier) || multiplier <= 0) return null;
    return { multiplier, code: match[2] };
  }

  function getLengthValue(row, field) {
    const value = row.querySelector(`[data-field="${field}"]`)?.value.trim() || "";
    const hookLength = app.IS_INDIA ? null : parseHookLength(value);
    if (hookLength) {
      const enteredSize = row.querySelector('[data-field="size"]').value.trim();
      const size = /^\d+$/.test(enteredSize) ? `#${enteredSize}` : enteredSize;
      const hookLengths = hookLength.code === "S180" ? app.HOOK_180_LENGTH_INCHES : app.HOOK_90_LENGTH_INCHES;
      return ((hookLengths[size] || 0) * hookLength.multiplier) / 12;
    }
    const numericValue = Number(value);
    return Number.isFinite(numericValue) && numericValue > 0 ? numericValue : 0;
  }

  function getLengthInputError() {
    const rowsElement = document.getElementById("takeoff-rows");
    if (!rowsElement) return "";
    for (const [index, row] of Array.from(rowsElement.querySelectorAll("tr")).entries()) {
      const functionInput = row.querySelector('[data-field="function"]');
      if (!functionInput) continue;
      const value = functionInput.value.trim();
      const isValid = !value || ["B", "L"].includes(value.toUpperCase());
      functionInput.setCustomValidity(isValid ? "" : "Function must be B or L.");
      functionInput.setAttribute("aria-invalid", String(!isValid));
      if (!isValid) return `Function in line ${index + 1} must be B or L.`;
      if (value) functionInput.value = value.toUpperCase();
    }
    for (const input of rowsElement.querySelectorAll('[data-field="L1"], [data-field="L2"], [data-field="L3"], [data-field="L4"], [data-field="L5"]')) {
      if (input.closest("tr").classList.contains("description-row")) continue;
      const value = input.value.trim();
      const hookLength = app.IS_INDIA ? null : parseHookLength(value);
      if (!value || hookLength) {
        if (hookLength) {
          const row = input.closest("tr");
          const enteredSize = row.querySelector('[data-field="size"]').value.trim();
          const size = /^\d+$/.test(enteredSize) ? `#${enteredSize}` : enteredSize;
          const hookLengths = hookLength.code === "S180" ? app.HOOK_180_LENGTH_INCHES : app.HOOK_90_LENGTH_INCHES;
          if (hookLengths[size]) continue;
          return `Enter a supported bar size before using ${value.toUpperCase().replace(/\s+/g, "")} in ${input.dataset.field}.`;
        }
        continue;
      }
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) {
        return app.IS_INDIA
          ? `${input.dataset.field} must be a numeric length in millimetres. Enter hook and bend lengths manually.`
          : `${input.dataset.field} must be a length in feet or a hook value such as S90, 2S90, S180, or 2S180.`;
      }
    }
    return "";
  }

  function getHookClassWarning(targetRow = null) {
    if (app.IS_INDIA) return null;
    const rowsElement = document.getElementById("takeoff-rows");
    if (!rowsElement) return null;
    for (const [index, row] of Array.from(rowsElement.querySelectorAll("tr")).entries()) {
      if (targetRow && row !== targetRow) continue;
      if (row.classList.contains("description-row")) continue;
      const hookCode = ["L1", "L2", "L3", "L4", "L5"]
        .map(field => parseHookLength(row.querySelector(`[data-field="${field}"]`)?.value || ""))
        .find(value => value !== null);
      if (!hookCode) continue;

      const enteredSize = row.querySelector('[data-field="size"]').value.trim();
      const size = /^\d+$/.test(enteredSize) ? `#${enteredSize}` : enteredSize;
      const expectedClass = size === "#3" ? "L" : "H";
      const clsInput = row.querySelector('[data-field="cls"]');
      const enteredClass = clsInput.value.trim().toUpperCase();
      if (enteredClass !== expectedClass) {
        const bend = expectedClass === "L" ? "Light bend" : "Heavy bend";
        return {
          clsInput,
          expectedClass,
          message: `Line ${index + 1} uses ${hookCode.multiplier === 1 ? "" : `${hookCode.multiplier}×`}${hookCode.code} with bar size ${size} and Cls ${enteredClass || "blank"}. Change Cls to ${bend} (${expectedClass}) and continue?`
        };
      }
    }
    return null;
  }

  function showHookClassWarning(warning, onConfirm) {
    app.hookClassInputToReview = warning.clsInput;
    app.pendingHookClassConfirmation = { ...warning, onConfirm };
    document.getElementById("hook-class-warning-message").textContent = warning.message;
    const dialog = document.getElementById("hook-class-warning-dialog");
    dialog.showModal();
    document.getElementById("confirm-hook-class-change").focus();
  }

  document.getElementById("cancel-hook-class-change")?.addEventListener("click", () => {
    const dialog = document.getElementById("hook-class-warning-dialog");
    dialog.close();
    if (app.hookClassInputToReview?.isConnected) app.hookClassInputToReview.focus();
    app.hookClassInputToReview = null;
    app.pendingHookClassConfirmation = null;
  });

  document.getElementById("confirm-hook-class-change")?.addEventListener("click", () => {
    const dialog = document.getElementById("hook-class-warning-dialog");
    const confirmation = app.pendingHookClassConfirmation;
    if (!confirmation || !confirmation.clsInput.isConnected) {
      dialog.close();
      app.pendingHookClassConfirmation = null;
      app.hookClassInputToReview = null;
      return;
    }
    confirmation.clsInput.value = confirmation.expectedClass;
    confirmation.clsInput.dispatchEvent(new Event("input", { bubbles: true }));
    dialog.close();
    app.pendingHookClassConfirmation = null;
    app.hookClassInputToReview = null;
    confirmation.onConfirm();
  });

  function getRowResults(tr) {
    if (tr.classList.contains("description-row")) {
      return { qty: 0, calculatedQty: 0, totalQty: 0, cutLength: 0, totalLength: 0, unitWeight: 0, lbs: 0, size: "" };
    }
    const span = getNumber(tr, "span");
    const spacing = getNumber(tr, "spcg");
    const manualQty = getNumber(tr, "qty");
    const calculatedQty = span && spacing ? Math.ceil(span / spacing) + 1 : 0;
    const qty = manualQty || calculatedQty;
    const mult = getNumber(tr, "mult") || 1;
    const totalQty = qty * mult;
    const cutLength = ["L1", "L2", "L3", "L4", "L5"]
      .reduce((total, field) => total + getLengthValue(tr, field), 0);
    const totalLength = totalQty * cutLength;
    const enteredSize = tr.querySelector('[data-field="size"]').value.trim();
    const size = app.IS_INDIA ? enteredSize : /^\d+$/.test(enteredSize) ? `#${enteredSize}` : enteredSize;
    const unitWeight = app.BAR_WEIGHTS[size] || 0;
    const lbs = totalLength * unitWeight / (app.IS_INDIA ? 1000 : 1);
    return {
      qty, calculatedQty, totalQty, cutLength, totalLength, unitWeight, lbs, size
    };
  }

  function calculateArithmeticExpression(expression) {
    const tokens = expression.match(/\d+(?:\.\d*)?|\.\d+|[()+\-*\/]/g) || [];
    if (tokens.join("") !== expression.replace(/\s+/g, "")) {
      throw new Error("Use numbers and +, -, *, /, and parentheses only.");
    }
    let index = 0;
    function parseFactor() {
      const token = tokens[index++];
      if (token === "+" || token === "-") {
        const value = parseFactor();
        return token === "-" ? -value : value;
      }
      if (token === "(") {
        const value = parseExpression();
        if (tokens[index++] !== ")") throw new Error("Missing closing parenthesis.");
        return value;
      }
      const value = Number(token);
      if (!Number.isFinite(value)) throw new Error("Enter a valid arithmetic expression.");
      return value;
    }
    function parseTerm() {
      let value = parseFactor();
      while (tokens[index] === "*" || tokens[index] === "/") {
        const operator = tokens[index++];
        const next = parseFactor();
        if (operator === "/" && next === 0) throw new Error("Cannot divide by zero.");
        value = operator === "*" ? value * next : value / next;
      }
      return value;
    }
    function parseExpression() {
      let value = parseTerm();
      while (tokens[index] === "+" || tokens[index] === "-") {
        const operator = tokens[index++];
        const next = parseTerm();
        value = operator === "+" ? value + next : value - next;
      }
      return value;
    }
    if (!tokens.length) throw new Error("Enter an arithmetic expression.");
    const result = parseExpression();
    if (index !== tokens.length || !Number.isFinite(result)) {
      throw new Error("Enter a valid arithmetic expression.");
    }
    return result;
  }

  function recalculate() {
    const rowsElement = document.getElementById("takeoff-rows");
    if (!rowsElement) return { weight: 0, length: 0, quantity: 0 };
    const totals = { weight: 0, length: 0, quantity: 0 };
    const bySize = new Map();
    let lineCount = 0;

    for (const [index, tr] of Array.from(rowsElement.querySelectorAll("tr")).entries()) {
      const result = getRowResults(tr);
      const lineNumber = tr.querySelector('[data-output="line"]');
      if (lineNumber) {
        lineNumber.textContent = String(index + 1);
        lineNumber.setAttribute("aria-label", `Select line ${index + 1}`);
      }
      const qtyInput = tr.querySelector('[data-field="qty"]');
      if (qtyInput) {
        qtyInput.placeholder = result.calculatedQty ? app.formatNumber(result.calculatedQty, 0) : "Auto";
      }
      const totalLengthOutput = tr.querySelector('[data-output="totalLength"]');
      if (totalLengthOutput) totalLengthOutput.textContent = app.formatNumber(result.cutLength);
      const lbsOutput = tr.querySelector('[data-output="lbs"]');
      if (lbsOutput) lbsOutput.textContent = app.formatNumber(result.lbs);

      totals.quantity += result.totalQty;
      totals.length += result.totalLength;
      totals.weight += result.lbs;
      const hasEntry = tr.classList.contains("description-row")
        ? true
        : Array.from(tr.querySelectorAll("[data-field]"))
          .some(input => input.dataset.field !== "mult" && input.value.trim());
      if (hasEntry) lineCount++;

      if (result.size && result.totalQty) {
        if (!bySize.has(result.size)) bySize.set(result.size, { weight: 0 });
        const size = bySize.get(result.size);
        size.weight += result.lbs;
      }
    }
    const lineCountEl = document.getElementById("line-count");
    if (lineCountEl) lineCountEl.textContent = String(lineCount);
    if (app.updateSummary) app.updateSummary(totals, bySize);
    if (app.applyColumnFilters) app.applyColumnFilters();
    return totals;
  }

  app.getNumber = getNumber;
  app.normalizeLengthInput = normalizeLengthInput;
  app.normalizeClassInput = normalizeClassInput;
  app.parseHookLength = parseHookLength;
  app.getLengthValue = getLengthValue;
  app.getLengthInputError = getLengthInputError;
  app.getHookClassWarning = getHookClassWarning;
  app.showHookClassWarning = showHookClassWarning;
  app.getRowResults = getRowResults;
  app.calculateArithmeticExpression = calculateArithmeticExpression;
  app.recalculate = recalculate;
})();
