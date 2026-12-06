(() => {
  "use strict";

  const app = window.RebarApp = window.RebarApp || {};
  const userAccount = window.RebarUserAccount;

  const rowsElement = document.getElementById("takeoff-rows");
  const summaryDialog = document.getElementById("summary-dialog");
  const findReplaceDialog = document.getElementById("find-replace-dialog");
  const findReplaceColumnSelect = document.getElementById("find-replace-column");

  if (findReplaceColumnSelect) {
    for (const [field, label] of app.REPLACEABLE_COLUMNS) {
      const option = document.createElement("option");
      option.value = field;
      option.textContent = label;
      findReplaceColumnSelect.append(option);
    }
  }

  for (const filter of document.querySelectorAll("[data-column-filter]")) {
    filter.addEventListener("input", applyColumnFilters);
  }

  const filterToggleButton = document.getElementById("toggle-column-filters");
  const columnFilterRow = document.getElementById("column-filter-row");
  if (filterToggleButton && columnFilterRow) {
    filterToggleButton.addEventListener("click", () => {
      const isExpanded = filterToggleButton.getAttribute("aria-expanded") === "true";
      filterToggleButton.setAttribute("aria-expanded", String(!isExpanded));
      filterToggleButton.setAttribute("aria-label", isExpanded ? "Show column filters" : "Hide column filters");
      filterToggleButton.title = isExpanded ? "Show column filters" : "Hide column filters";
      columnFilterRow.hidden = isExpanded;
      if (!isExpanded) columnFilterRow.querySelector("[data-column-filter]")?.focus();
    });
  }

  document.getElementById("clear-column-filters")?.addEventListener("click", () => {
    clearColumnFilters();
  });

  document.getElementById("find-replace-form")?.addEventListener("submit", event => {
    event.preventDefault();
    replaceColumnValues();
  });

  function openSummaryDialog() {
    summaryDialog?.showModal();
    document.getElementById("close-summary")?.focus();
  }

  document.getElementById("close-summary")?.addEventListener("click", () => summaryDialog?.close());
  document.getElementById("dismiss-summary")?.addEventListener("click", () => summaryDialog?.close());

  function openFindReplaceDialog() {
    const feedback = document.getElementById("find-replace-feedback");
    if (feedback) feedback.textContent = "";
    findReplaceDialog?.showModal();
    document.getElementById("find-replace-find")?.focus();
  }

  document.getElementById("close-find-replace")?.addEventListener("click", () => findReplaceDialog?.close());
  document.getElementById("dismiss-find-replace")?.addEventListener("click", () => findReplaceDialog?.close());

  summaryDialog?.addEventListener("cancel", event => {
    event.preventDefault();
    summaryDialog.close();
  });
  findReplaceDialog?.addEventListener("cancel", event => {
    event.preventDefault();
    findReplaceDialog.close();
  });
  summaryDialog?.addEventListener("click", event => {
    if (event.target === summaryDialog) summaryDialog.close();
  });
  findReplaceDialog?.addEventListener("click", event => {
    if (event.target === findReplaceDialog) findReplaceDialog.close();
  });

  function updateHistoryButtons() {
    const undoBtn = document.getElementById("undo-action");
    const redoBtn = document.getElementById("redo-action");
    if (undoBtn) undoBtn.disabled = app.undoHistory.length === 0;
    if (redoBtn) redoBtn.disabled = app.redoHistory.length === 0;
  }

  function recordHistoryChange() {
    const currentSnapshot = JSON.stringify(serializeRows());
    if (currentSnapshot === app.historySnapshot) return;
    if (!app.historyCaptureTimer) {
      app.undoHistory.push(app.historySnapshot);
      if (app.undoHistory.length > 100) app.undoHistory.shift();
      app.redoHistory = [];
      app.historyCaptureTimer = setTimeout(() => {
        app.historyCaptureTimer = undefined;
      }, 500);
    }
    app.historySnapshot = currentSnapshot;
    updateHistoryButtons();
  }

  function renderHistoryRows(snapshot) {
    const rows = JSON.parse(snapshot);
    rowsElement.replaceChildren();
    app.rowSequence = 0;
    for (const row of rows) addRow(row);
    if (!rowsElement.children.length) addRow();
    setSelectedRow(rowsElement.firstElementChild);
    if (app.recalculate) app.recalculate();
    app.historySnapshot = JSON.stringify(serializeRows());
    updateHistoryButtons();
  }

  function restoreHistorySnapshot(snapshot, destinationHistory) {
    clearTimeout(app.historyCaptureTimer);
    app.historyCaptureTimer = undefined;
    const currentSnapshot = JSON.stringify(serializeRows());
    destinationHistory.push(currentSnapshot);
    renderHistoryRows(snapshot);
    app.historySnapshot = snapshot;
    updateSaveStatus();
    updateHistoryButtons();
    return true;
  }

  function undoTakeoff() {
    const snapshot = app.undoHistory.pop();
    if (snapshot === undefined) return;
    if (restoreHistorySnapshot(snapshot, app.redoHistory)) return;
    app.undoHistory.push(snapshot);
    updateHistoryButtons();
  }

  function redoTakeoff() {
    const snapshot = app.redoHistory.pop();
    if (snapshot === undefined) return;
    if (restoreHistorySnapshot(snapshot, app.undoHistory)) return;
    app.redoHistory.push(snapshot);
    updateHistoryButtons();
  }

  function setStatus(message, state = "saved") {
    const status = document.getElementById("save-status");
    if (status) {
      status.textContent = message;
      status.dataset.state = state;
    }
  }

  function normalizeSavedValue(field, value) {
    if (typeof value !== "string") return value;
    if (field === "size" && /^#\d+$/.test(value.trim())) return value.trim().slice(1);
    if (field === "cls") {
      const classAliases = {
        "s-straight": "S",
        "h-heavy": "H",
        "l-light": "L"
      };
      return classAliases[value.trim().toLowerCase()] || value;
    }
    return value;
  }

  function addRow(data = {}) {
    const rowId = `takeoff-row-${++app.rowSequence}`;
    const tr = document.createElement("tr");
    tr.id = rowId;

    for (const [field, label] of app.COLUMNS) {
      const td = document.createElement("td");
      td.dataset.column = field;
      if (field === "line") {
        td.className = "line-cell";
        const copyButton = document.createElement("button");
        copyButton.type = "button";
        copyButton.className = "copy-line line-number";
        copyButton.dataset.output = "line";
        copyButton.textContent = String(rowsElement.children.length + 1);
        copyButton.title = "Select this line";
        copyButton.setAttribute("aria-label", `Select line ${copyButton.textContent}`);
        copyButton.addEventListener("click", () => setSelectedRow(tr));
        td.append(copyButton);
      } else if (field === "action") {
        td.className = "action-cell";
        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.className = "remove-row";
        removeButton.setAttribute("aria-label", "Remove takeoff row");
        removeButton.title = "Delete row";
        removeButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>';
        removeButton.addEventListener("click", () => {
          tr.remove();
          if (app.selectedRow === tr) setSelectedRow(rowsElement.firstElementChild);
          if (!rowsElement.children.length) setSelectedRow(addRow());
          recalculateAndMarkUnsaved();
        });
        td.append(removeButton);
      } else if (field === "totalLength" || field === "lbs") {
        td.className = field === "lbs" ? "computed weight" : "computed";
        const output = document.createElement("span");
        output.className = "calculated-value";
        output.dataset.output = field;
        td.append(output);
        td.setAttribute("aria-label", field === "lbs" ? `Calculated weight in ${app.WEIGHT_UNIT}` : `Total length in ${app.LENGTH_UNIT}`);
      } else if (field === "qty") {
        const input = app.makeInput(field, data[field], label, "number");
        input.classList.add("numeric");
        input.placeholder = "Auto";
        td.append(input);
      } else if (field === "segment") {
        td.append(app.createSegmentSelect(
          field,
          data[field] || "",
          app.projectSegments.map(segment => segment.name)
        ));
      } else if (field === "subsegment") {
        const segment = app.getSegmentByName(tr.querySelector('[data-field="segment"]')?.value);
        td.append(app.createSegmentSelect(
          field,
          data[field] || "",
          segment ? segment.subsegments.map(subsegment => subsegment.name) : []
        ));
      } else if (field === "size" || field === "grd" || field === "cls") {
        const listId = field === "size" ? "size-options"
          : field === "grd" ? "grade-options"
          : "class-options";
        const value = normalizeSavedValue(field, data[field]);
        const input = app.makeInput(field, value, label);
        input.setAttribute("list", listId);
        input.classList.add(`cell-${field}`);
        td.append(input);
      } else {
        const accessibleLabel = field === "span" ? `Span in ${app.LENGTH_UNIT}`
          : field === "spcg" ? `Spacing in ${app.LENGTH_UNIT}`
          : ["L1", "L2", "L3", "L4", "L5"].includes(field) ? `${field} length in ${app.LENGTH_UNIT}`
          : field === "mult" ? "Multiplier"
          : label;
        const value = normalizeSavedValue(field, data[field] ?? (field === "mult" ? "1" : ""));
        const isLength = ["L1", "L2", "L3", "L4", "L5"].includes(field);
        const input = app.makeInput(field, value, accessibleLabel, app.NUMERIC_FIELDS.has(field) && (!isLength || app.IS_INDIA) ? "number" : "text");
        if (field === "function") input.setAttribute("list", "function-options");
        if (isLength) {
          input.title = app.IS_INDIA
            ? "Enter the length in millimetres. Hook and bend lengths must be entered manually."
            : "Enter a length in feet, S90, S180, or a multiplier such as 2S90";
          input.setAttribute("aria-description", app.IS_INDIA
            ? "Enter a numeric length in millimetres. No hook or bend length is generated automatically."
            : "Enter a length in feet, S90 for a standard 90 degree hook, S180 for a standard 180 degree hook, or a multiplier such as 2S90 or 2S180.");
        }
        input.classList.add(app.NUMERIC_FIELDS.has(field) ? "numeric" : `cell-${field}`);
        td.append(input);
      }
      tr.append(td);
    }

    const descriptionCell = document.createElement("td");
    descriptionCell.className = "description-cell";
    descriptionCell.dataset.descriptionCell = "";
    descriptionCell.colSpan = app.COLUMNS.length - 3;
    descriptionCell.hidden = true;
    const descriptionInput = document.createElement("input");
    descriptionInput.type = "text";
    descriptionInput.dataset.description = "";
    descriptionInput.setAttribute("aria-label", "Description line");
    descriptionInput.placeholder = "Enter description";
    descriptionInput.value = data.description || "";
    descriptionCell.append(descriptionInput);
    tr.insertBefore(descriptionCell, tr.children[2]);
    updateDescriptionRow(tr);

    tr.addEventListener("focusin", () => setSelectedRow(tr));
    tr.addEventListener("click", () => setSelectedRow(tr));
    tr.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (app.pendingInsertedRow?.row === tr) {
          cancelInsertedRow();
          return;
        }
        let nextRow = tr.nextElementSibling;
        const rowIndex = Array.from(rowsElement.children).indexOf(tr);
        const savedRow = app.committedRows[rowIndex] || makeBlankRow();
        for (const input of tr.querySelectorAll("[data-field]")) {
          input.value = savedRow[input.dataset.field] ?? (input.dataset.field === "mult" ? "1" : "");
        }
        tr.querySelector("[data-description]").value = savedRow.description || "";
        updateDescriptionRow(tr);
        if (app.recalculate) app.recalculate();
        if (!nextRow) nextRow = addRow();
        recordHistoryChange();
        updateSaveStatus();
        nextRow.querySelector("[data-field]")?.focus();
      } else if (event.key === "Enter") {
        event.preventDefault();
        const lengthError = app.getLengthInputError();
        if (lengthError) {
          setStatus(lengthError, "warning");
          return;
        }
        const hookClassWarning = app.getHookClassWarning(tr);
        if (hookClassWarning) {
          app.showHookClassWarning(hookClassWarning, () => commitRowAndAdvance(tr));
          return;
        }
        commitRowAndAdvance(tr);
      }
    });
    tr.addEventListener("input", event => {
      if (event.target.matches('[data-field="function"]')) {
        const isDescription = event.target.value.trim().toUpperCase() === "B";
        if (isDescription) event.target.value = "B";
        updateDescriptionRow(tr);
        if (isDescription) tr.querySelector("[data-description]")?.focus();
      }
      app.normalizeClassInput(event.target);
      app.normalizeLengthInput(event.target);
      recalculateAndMarkUnsaved();
    });
    tr.addEventListener("change", event => {
      app.normalizeClassInput(event.target);
      app.normalizeLengthInput(event.target);
      if (event.target.matches('[data-field="segment"]')) {
        app.refreshSubsegmentSelect(tr);
      }
      recalculateAndMarkUnsaved();
    });
    rowsElement.append(tr);
    return tr;
  }

  function updateDescriptionRow(tr) {
    const isDescription = tr.querySelector('[data-field="function"]')?.value.trim().toUpperCase() === "B";
    tr.classList.toggle("description-row", isDescription);
    for (const cell of tr.querySelectorAll("[data-column]")) {
      cell.hidden = isDescription && !["line", "function", "action"].includes(cell.dataset.column);
    }
    const descCell = tr.querySelector("[data-description-cell]");
    if (descCell) descCell.hidden = !isDescription;
  }

  function setSelectedRow(tr) {
    app.selectedRow = tr;
    for (const row of rowsElement.querySelectorAll("tr")) {
      row.classList.toggle("active-row", row === app.selectedRow);
      row.classList.remove("selection-marked");
      row.setAttribute("aria-selected", String(row === app.selectedRow));
    }
  }

  function commitRowAndAdvance(tr) {
    if (app.pendingInsertedRow?.row === tr) app.pendingInsertedRow = null;
    let nextRow = tr.nextElementSibling;
    const rowIndex = Array.from(rowsElement.children).indexOf(tr);
    const hasEntry = tr.classList.contains("description-row")
      ? true
      : Array.from(tr.querySelectorAll("[data-field]"))
        .some(input => input.dataset.field !== "mult" && input.value.trim());
    if (app.recalculate) app.recalculate();
    if (!nextRow && hasEntry) nextRow = addRow();
    app.committedRows[rowIndex] = serializeRow(tr);
    recordHistoryChange();
    updateSaveStatus();
    nextRow?.querySelector("[data-field]")?.focus();
  }

  function insertRowAboveTarget(data) {
    app.pendingInsertedRow = null;
    const target = app.selectedRow?.isConnected ? app.selectedRow : rowsElement.firstElementChild;
    const previousSelection = app.selectedRow;
    const previousHistorySnapshot = app.historySnapshot;
    const previousUndoHistory = app.undoHistory.slice();
    const previousRedoHistory = app.redoHistory.slice();
    const insertedRow = addRow(data);
    if (target) rowsElement.insertBefore(insertedRow, target);
    app.pendingInsertedRow = {
      row: insertedRow,
      previousSelection,
      previousHistorySnapshot,
      previousUndoHistory,
      previousRedoHistory
    };
    if (app.recalculate) app.recalculate();
    recordHistoryChange();
    updateSaveStatus();
    setSelectedRow(insertedRow);
    insertedRow.querySelector("[data-field]")?.focus();
    return true;
  }

  function cancelInsertedRow() {
    if (!app.pendingInsertedRow) return;
    const pending = app.pendingInsertedRow;
    app.pendingInsertedRow = null;
    pending.row.remove();
    clearTimeout(app.historyCaptureTimer);
    app.historyCaptureTimer = undefined;
    app.historySnapshot = pending.previousHistorySnapshot;
    app.undoHistory = pending.previousUndoHistory;
    app.redoHistory = pending.previousRedoHistory;
    const nextSelection = pending.previousSelection?.isConnected
      ? pending.previousSelection
      : rowsElement.firstElementChild;
    if (nextSelection) setSelectedRow(nextSelection);
    if (app.recalculate) app.recalculate();
    updateSaveStatus();
    updateHistoryButtons();
  }

  function appendCopiedRow(data) {
    const savedRows = serializeRows();
    const lastIndex = savedRows.length - 1;
    const lastRow = savedRows[lastIndex];
    const lastRowHasEntry = lastRow && Object.entries(lastRow)
      .some(([field, value]) => field !== "mult" && value.trim());
    const replaceBlankLastRow = lastRow && !lastRowHasEntry;

    let pastedRow;
    if (replaceBlankLastRow) {
      pastedRow = rowsElement.lastElementChild;
      for (const input of pastedRow.querySelectorAll("[data-field]")) {
        input.value = data[input.dataset.field] ?? (input.dataset.field === "mult" ? "1" : "");
      }
      pastedRow.querySelector("[data-description]").value = data.description || "";
      updateDescriptionRow(pastedRow);
    } else {
      pastedRow = addRow(data);
    }
    if (app.recalculate) app.recalculate();
    recordHistoryChange();
    updateSaveStatus();
    setSelectedRow(pastedRow);
    pastedRow.querySelector("[data-field]")?.focus();
    return true;
  }

  function getColumnFilterValue(tr, field, index, result) {
    if (field === "line") return String(index + 1);
    if (field === "function" && tr.classList.contains("description-row")) {
      return `${tr.querySelector('[data-field="function"]').value} ${tr.querySelector("[data-description]").value}`;
    }
    if (field === "qty") {
      return tr.querySelector('[data-field="qty"]').value || app.formatNumber(result.calculatedQty, 0);
    }
    if (field === "totalLength") return tr.querySelector('[data-output="totalLength"]').textContent;
    if (field === "lbs") return tr.querySelector('[data-output="lbs"]').textContent;
    return tr.querySelector(`[data-field="${field}"]`)?.value || "";
  }

  function applyColumnFilters() {
    const filters = Array.from(document.querySelectorAll("[data-column-filter]"))
      .map(filter => [filter.dataset.columnFilter, filter.value.trim().toLocaleLowerCase()])
      .filter(([, value]) => value);
    const rows = Array.from(rowsElement.querySelectorAll("tr"));
    let visibleCount = 0;
    for (const [index, tr] of rows.entries()) {
      const result = app.getRowResults(tr);
      const matches = filters.every(([field, value]) =>
        getColumnFilterValue(tr, field, index, result).toLocaleLowerCase().includes(value)
      );
      tr.hidden = !matches;
      if (matches) visibleCount++;
    }
    const filterStatus = document.getElementById("filter-status");
    if (filterStatus) {
      filterStatus.textContent = filters.length
        ? `Showing ${visibleCount} of ${rows.length} lines`
        : "Showing all lines";
    }
  }

  function clearColumnFilters() {
    for (const filter of document.querySelectorAll("[data-column-filter]")) filter.value = "";
    applyColumnFilters();
  }

  function replaceColumnValues() {
    const field = findReplaceColumnSelect.value;
    const label = app.REPLACEABLE_COLUMNS.find(([column]) => column === field)?.[1];
    const findValue = document.getElementById("find-replace-find").value;
    const replacement = document.getElementById("find-replace-replacement").value;
    if (!label || !findValue) return;
    const matcher = new RegExp(findValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    let replacementCount = 0;
    let changedSegment = false;

    for (const row of rowsElement.querySelectorAll("tr")) {
      const control = row.querySelector(`[data-field="${field}"]`);
      if (!control) continue;
      const currentValue = control.value;
      const matches = currentValue.match(matcher);
      if (!matches) continue;
      replacementCount += matches.length;
      const currentSubsegment = row.querySelector('[data-field="subsegment"]').value;
      const newValue = currentValue.replace(matcher, replacement);
      if (control instanceof HTMLSelectElement
        && !Array.from(control.options).some(option => option.value === newValue)) {
        const option = document.createElement("option");
        option.value = newValue;
        option.textContent = newValue;
        control.append(option);
      }
      control.value = newValue;
      app.normalizeClassInput(control);
      app.normalizeLengthInput(control);
      if (field === "segment") {
        app.refreshSubsegmentSelect(row, currentSubsegment);
        changedSegment = true;
      }
    }

    const feedback = document.getElementById("find-replace-feedback");
    if (!replacementCount) {
      feedback.textContent = `No matches found in ${label}.`;
      return;
    }
    recordHistoryChange();
    if (app.recalculate) app.recalculate();
    updateSaveStatus();
    feedback.textContent = `Replaced ${replacementCount} occurrence${replacementCount === 1 ? "" : "s"} in ${label}${changedSegment ? ". Subsegment selections were retained where possible." : "."}`;
  }

  function isRowFilled(tr) {
    if (tr.classList.contains("description-row")) return false;
    const hasSize = Boolean(tr.querySelector('[data-field="size"]').value.trim());
    const hasQuantity = app.getNumber(tr, "qty") > 0
      || (app.getNumber(tr, "span") > 0 && app.getNumber(tr, "spcg") > 0);
    const hasLength = ["L1", "L2", "L3", "L4", "L5"].some(field => app.getLengthValue(tr, field) > 0);
    return hasSize && hasQuantity && hasLength;
  }

  function updateSummary(totals, bySize) {
    const totalWeightEl = document.getElementById("total-weight");
    if (totalWeightEl) totalWeightEl.textContent = app.weightFormat.format(totals.weight);

    const sizeBody = document.getElementById("size-summary");
    if (!sizeBody) return;
    sizeBody.replaceChildren();
    for (const size of Object.keys(app.BAR_WEIGHTS)) {
      const values = bySize.get(size);
      if (!values) continue;
      const tr = document.createElement("tr");
      for (const text of [size, app.weightFormat.format(values.weight)]) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.append(td);
      }
      sizeBody.append(tr);
    }
    if (!sizeBody.children.length) addEmptySummaryRow(sizeBody, 4, "No takeoff data yet");
  }

  function addEmptySummaryRow(tbody, columns, message) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = columns;
    td.className = "summary-empty";
    td.textContent = message;
    tr.append(td);
    tbody.append(tr);
  }

  function serializeRow(tr) {
    const data = {};
    for (const input of tr.querySelectorAll("[data-field]")) data[input.dataset.field] = input.value;
    data.description = tr.querySelector("[data-description]").value;
    return data;
  }

  function serializeRows() {
    return Array.from(rowsElement.querySelectorAll("tr"), serializeRow);
  }

  function setCommittedRows(rows) {
    app.committedRows = JSON.parse(JSON.stringify(rows));
  }

  function makeBlankRow() {
    const row = Object.fromEntries(app.COLUMNS
      .filter(([field]) => !["line", "totalLength", "lbs", "action"].includes(field))
      .map(([field]) => [field, field === "mult" ? "1" : ""]));
    row.description = "";
    return row;
  }

  function cancelRowEdits(tr) {
    let nextRow = tr.nextElementSibling;
    const rowIndex = Array.from(rowsElement.children).indexOf(tr);
    const savedRow = app.committedRows[rowIndex] || makeBlankRow();
    for (const input of tr.querySelectorAll("[data-field]")) {
      input.value = savedRow[input.dataset.field] ?? (input.dataset.field === "mult" ? "1" : "");
    }
    tr.querySelector("[data-description]").value = savedRow.description || "";
    updateDescriptionRow(tr);
    if (app.recalculate) app.recalculate();
    if (!nextRow) nextRow = addRow();
    recordHistoryChange();
    updateSaveStatus();
    document.activeElement?.blur();
  }

  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" && event.key !== "Esc" && event.keyCode !== 27) return;
    const accountDropdown = document.getElementById("user-account-dropdown");
    if (accountDropdown && !accountDropdown.hidden) {
      accountDropdown.hidden = true;
      document.getElementById("user-profile-menu")?.setAttribute("aria-expanded", "false");
      event.preventDefault();
      event.stopPropagation();
      document.getElementById("user-profile-menu")?.focus();
      return;
    }
    if (summaryDialog?.open) return;
    const openMenus = document.querySelectorAll(".classic-menu[open]");
    if (openMenus.length) {
      event.preventDefault();
      event.stopPropagation();
      for (const menu of openMenus) menu.open = false;
      return;
    }
    if (app.pendingInsertedRow) {
      event.preventDefault();
      event.stopPropagation();
      cancelInsertedRow();
      return;
    }
    const input = event.target.closest?.("[data-field]");
    const row = input?.closest("tr");
    if (row) {
      event.preventDefault();
      event.stopPropagation();
      cancelRowEdits(row);
      return;
    }
  }, true);

  function persistRows(rows = serializeRows()) {
    if (!app.activeProject) return false;
    try {
      const savedSegments = JSON.parse(JSON.stringify(app.projectSegments));
      const savedProjects = app.projects.map(project => project === app.activeProject
        ? { ...project, rows, segments: savedSegments }
        : project);
      localStorage.setItem(app.PROJECTS_STORAGE_KEY, JSON.stringify(savedProjects));
      app.projects = savedProjects;
      app.activeProject = app.projects.find(project => project.id === app.activeProject.id);
      app.projectSegments = savedSegments;
      app.savedRowsSnapshot = app.getProjectSnapshot(rows);
      setStatus("Saved in this browser");
      return true;
    } catch (error) {
      setStatus(`Could not save: ${error.message}`, "warning");
      return false;
    }
  }

  function updateSaveStatus() {
    const lengthError = app.getLengthInputError();
    if (lengthError) {
      setStatus(lengthError, "warning");
      return;
    }
    const hookClassWarning = app.getHookClassWarning();
    if (hookClassWarning) {
      setStatus(hookClassWarning.message, "warning");
      return;
    }
    const hasUnsavedChanges = app.getProjectSnapshot() !== app.savedRowsSnapshot;
    setStatus(hasUnsavedChanges ? "Unsaved changes" : "Saved in this browser",
      hasUnsavedChanges ? "warning" : "saved");
  }

  function recalculateAndMarkUnsaved() {
    recordHistoryChange();
    if (app.recalculate) app.recalculate();
    updateSaveStatus();
  }

  function readLegacyRows() {
    let stored = localStorage.getItem(app.STORAGE_KEY);
    const isLegacy = !stored;
    if (isLegacy) stored = localStorage.getItem(app.LEGACY_STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) throw new Error("Saved takeoff data has an unexpected format.");
    return parsed.map(row => {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        throw new Error("A saved takeoff row is invalid.");
      }
      return isLegacy ? {
        cls: row.shape || "",
        span: row.runLength || "",
        spcg: row.spacing || "",
        mult: 1,
        size: row.size || "",
        L1: row.lengthPerBar || ""
      } : row;
    });
  }

  function loadRows(savedRows) {
    if (!Array.isArray(savedRows)) throw new Error("Saved takeoff data has an unexpected format.");
    let normalizedSavedValues = false;
    for (const row of savedRows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        throw new Error("A saved takeoff row is invalid.");
      }
      addRow(row);
      if (row.size !== undefined && normalizeSavedValue("size", row.size) !== row.size) normalizedSavedValues = true;
      if (row.cls !== undefined && normalizeSavedValue("cls", row.cls) !== row.cls) normalizedSavedValues = true;
      if (row.lap !== undefined || row.stock !== undefined) normalizedSavedValues = true;
    }
    return normalizedSavedValues;
  }

  // Row action toolbar buttons
  document.getElementById("undo-action")?.addEventListener("click", undoTakeoff);
  document.getElementById("redo-action")?.addEventListener("click", redoTakeoff);

  document.getElementById("insert-line")?.addEventListener("click", () => {
    insertRowAboveTarget({ mult: "1" });
  });

  document.getElementById("copy-line")?.addEventListener("click", () => {
    const target = app.selectedRow?.isConnected ? app.selectedRow : rowsElement.firstElementChild;
    if (!target) return;
    setSelectedRow(target);
    app.copiedRow = serializeRow(target);
    const pasteBtn = document.getElementById("paste-line");
    if (pasteBtn) pasteBtn.disabled = false;
    const lineNumber = target.querySelector('[data-output="line"]')?.textContent || "1";
    setStatus(`Line ${lineNumber} copied. Choose Paste to add it at the end.`);
  });

  document.getElementById("paste-line")?.addEventListener("click", () => {
    if (!app.copiedRow) return;
    appendCopiedRow(app.copiedRow);
  });

  app.addRow = addRow;
  app.setSelectedRow = setSelectedRow;
  app.updateDescriptionRow = updateDescriptionRow;
  app.commitRowAndAdvance = commitRowAndAdvance;
  app.insertRowAboveTarget = insertRowAboveTarget;
  app.cancelInsertedRow = cancelInsertedRow;
  app.appendCopiedRow = appendCopiedRow;
  app.normalizeSavedValue = normalizeSavedValue;
  app.makeBlankRow = makeBlankRow;
  app.cancelRowEdits = cancelRowEdits;
  app.isRowFilled = isRowFilled;
  app.serializeRow = serializeRow;
  app.serializeRows = serializeRows;
  app.setCommittedRows = setCommittedRows;
  app.readLegacyRows = readLegacyRows;
  app.loadRows = loadRows;
  app.persistRows = persistRows;
  app.updateSaveStatus = updateSaveStatus;
  app.recalculateAndMarkUnsaved = recalculateAndMarkUnsaved;
  app.setStatus = setStatus;
  app.updateHistoryButtons = updateHistoryButtons;
  app.recordHistoryChange = recordHistoryChange;
  app.renderHistoryRows = renderHistoryRows;
  app.restoreHistorySnapshot = restoreHistorySnapshot;
  app.undoTakeoff = undoTakeoff;
  app.redoTakeoff = redoTakeoff;
  app.openSummaryDialog = openSummaryDialog;
  app.openFindReplaceDialog = openFindReplaceDialog;
  app.applyColumnFilters = applyColumnFilters;
  app.clearColumnFilters = clearColumnFilters;
  app.replaceColumnValues = replaceColumnValues;
  app.updateSummary = updateSummary;
  app.addEmptySummaryRow = addEmptySummaryRow;
})();
