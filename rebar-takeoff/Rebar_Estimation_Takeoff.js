(() => {
  "use strict";

  const app = window.RebarApp = window.RebarApp || {};
  const userAccount = window.RebarUserAccount;
  const hookValuesDialog = document.getElementById("hook-values-dialog");
  app.initializeStandardUi();

  function openHookValuesDialog() {
    if (app.IS_INDIA) return;
    const user = userAccount.findUserByUsername(userAccount.getAuthenticatedUser());
    if (!user || user.role !== "admin") return;
    hookValuesDialog?.showModal();
    document.getElementById("close-hook-values")?.focus();
  }

  document.getElementById("close-hook-values")?.addEventListener("click", () => hookValuesDialog?.close());
  document.getElementById("dismiss-hook-values")?.addEventListener("click", () => hookValuesDialog?.close());
  hookValuesDialog?.addEventListener("cancel", event => {
    event.preventDefault();
    hookValuesDialog.close();
  });
  hookValuesDialog?.addEventListener("click", event => {
    if (event.target === hookValuesDialog) hookValuesDialog.close();
  });

  function getSelectedTakeoffRow() {
    const rowsElement = document.getElementById("takeoff-rows");
    return app.selectedRow?.isConnected
      ? app.selectedRow
      : rowsElement?.firstElementChild || null;
  }

  function runTakeoffCommand(command) {
    const rowsElement = document.getElementById("takeoff-rows");
    const click = id => document.getElementById(id)?.click();
    switch (command) {
      case "new-estimate":
        if (app.returnToProjectList) app.returnToProjectList();
        if (app.startNewProject) app.startNewProject();
        break;
      case "open-estimate":
      case "close-estimate":
        click("close-job");
        break;
      case "save-estimate":
        click("save-job");
        break;
      case "import-estimate":
        document.getElementById("estimate-import-file")?.click();
        break;
      case "export-estimate":
        if (app.exportEstimateJson) app.exportEstimateJson();
        break;
      case "export-csv":
        click("export-csv");
        break;
      case "undo":
        click("undo-action");
        break;
      case "redo":
        click("redo-action");
        break;
      case "insert-row":
        click("insert-line");
        break;
      case "delete-row": {
        const target = getSelectedTakeoffRow();
        if (!target) break;
        const lineNumber = target.querySelector('[data-output="line"]')?.textContent || "";
        target.querySelector(".remove-row")?.click();
        if (app.setToolbarMessage) app.setToolbarMessage(`Line ${lineNumber} deleted.`);
        break;
      }
      case "copy-row":
        click("copy-line");
        break;
      case "cut-row": {
        const target = getSelectedTakeoffRow();
        if (!target) break;
        app.setSelectedRow(target);
        app.copiedRow = app.serializeRow(target);
        const pasteBtn = document.getElementById("paste-line");
        if (pasteBtn) pasteBtn.disabled = false;
        const lineNumber = target.querySelector('[data-output="line"]')?.textContent || "";
        target.remove();
        if (!rowsElement.children.length) app.setSelectedRow(app.addRow());
        else app.setSelectedRow(rowsElement.firstElementChild);
        app.recalculateAndMarkUnsaved();
        if (app.setToolbarMessage) app.setToolbarMessage(`Line ${lineNumber} cut to clipboard.`);
        break;
      }
      case "paste-row":
        click("paste-line");
        break;
      case "select-all":
        for (const row of rowsElement.querySelectorAll("tr")) {
          row.classList.add("selection-marked");
        }
        if (app.setToolbarMessage) app.setToolbarMessage(`Selected ${rowsElement.children.length} lines.`);
        break;
      case "find-replace":
        click("show-find-replace");
        break;
      case "go-to-row": {
        const value = window.prompt("Go to line number:");
        if (!value) break;
        const targetIndex = Number(value) - 1;
        const targetRow = rowsElement.children[targetIndex];
        if (targetRow) {
          app.setSelectedRow(targetRow);
          targetRow.scrollIntoView({ block: "center" });
          targetRow.querySelector("[data-field]")?.focus();
        } else {
          if (app.setToolbarMessage) app.setToolbarMessage(`Line ${value} does not exist.`);
        }
        break;
      }
      case "locate-row": {
        const term = window.prompt("Locate text in takeoff:");
        if (!term) break;
        const normalized = term.trim().toLowerCase();
        const match = Array.from(rowsElement.querySelectorAll("tr")).find(row =>
          Array.from(row.querySelectorAll("input, select")).some(input =>
            input.value.trim().toLowerCase().includes(normalized)
          )
        );
        if (match) {
          app.setSelectedRow(match);
          match.scrollIntoView({ block: "center" });
          match.querySelector("[data-field]")?.focus();
        } else {
          if (app.setToolbarMessage) app.setToolbarMessage(`No line contains "${term}".`);
        }
        break;
      }
      case "view-segments":
        click("view-segments");
        break;
      case "view-summary":
        click("toggle-summary");
        break;
      case "hook-values":
        openHookValuesDialog();
        break;
      case "toggle-grid-filters":
        click("toggle-column-filters");
        break;
      case "calculator": {
        const expression = window.prompt("Calculator - enter an expression (for example 12*3+4):");
        if (expression === null) break;
        try {
          if (app.setToolbarMessage) app.setToolbarMessage(`Calculator: ${app.calculateArithmeticExpression(expression)}`);
        } catch (error) {
          if (app.setToolbarMessage) app.setToolbarMessage(`Calculator: ${error.message}`);
        }
        break;
      }
      case "recalculate":
        app.recalculateAndMarkUnsaved();
        if (app.setToolbarMessage) app.setToolbarMessage("Takeoff recalculated.");
        break;
      case "print-estimate":
        if (app.printEstimateReport) app.printEstimateReport();
        break;
      case "about":
        window.alert(`Rebar Takeoff\n${app.IS_INDIA ? "Indian metric" : "US imperial"} rebar estimating worksheet`);
        break;
      default:
        if (app.setToolbarMessage) app.setToolbarMessage(`Command "${command}" is not available.`);
    }
  }

  document.querySelector(".classic-menubar")?.addEventListener("click", event => {
    const menuTrigger = event.target.closest("summary");
    if (menuTrigger) {
      const activeMenu = menuTrigger.closest(".classic-menu");
      for (const menu of document.querySelectorAll(".classic-menu[open]")) {
        if (menu !== activeMenu) menu.open = false;
      }
      return;
    }
    const commandButton = event.target.closest("[data-command]");
    if (!commandButton) return;
    runTakeoffCommand(commandButton.dataset.command);
    for (const menu of document.querySelectorAll(".classic-menu[open]")) menu.open = false;
  });

  const classicMenus = [...document.querySelectorAll(".classic-menu")];
  function positionClassicMenu(menu) {
    const panel = menu.querySelector(".classic-menu-items");
    if (!panel) return;
    if (!menu.open || !window.matchMedia("(max-width: 760px)").matches) {
      panel.style.removeProperty("left");
      panel.style.removeProperty("top");
      return;
    }
    const triggerRect = menu.querySelector("summary").getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const margin = 16;
    const left = Math.max(margin, Math.min(triggerRect.left, window.innerWidth - panelRect.width - margin));
    const belowTop = triggerRect.bottom + 2;
    const top = belowTop + panelRect.height <= window.innerHeight - margin
      ? belowTop
      : Math.max(margin, window.innerHeight - panelRect.height - margin);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  for (const menu of classicMenus) {
    menu.addEventListener("toggle", () => positionClassicMenu(menu));
  }
  window.addEventListener("resize", () => {
    for (const menu of classicMenus) positionClassicMenu(menu);
  });
  window.addEventListener("scroll", () => {
    for (const menu of classicMenus) positionClassicMenu(menu);
  }, { passive: true });

  document.querySelector(".classic-toolbar")?.addEventListener("click", event => {
    const commandButton = event.target.closest("[data-command]");
    if (commandButton) runTakeoffCommand(commandButton.dataset.command);
  });

  // Keyboard navigation shortcuts
  document.addEventListener("keydown", event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const target = event.target instanceof Element ? event.target : null;
    const commands = {
      s: "save-estimate",
      o: "open-estimate",
      i: "insert-row",
      d: "delete-row",
      x: "cut-row",
      c: "copy-row",
      v: "paste-row",
      f: "find-replace",
      h: "find-replace",
      g: "go-to-row",
      l: "locate-row"
    };
    if (key === "a" && target?.closest(".takeoff-table")) {
      event.preventDefault();
      runTakeoffCommand("select-all");
      return;
    }
    const command = commands[key];
    const editingTakeoffCell = target?.closest(".takeoff-table");
    if (!command || (!editingTakeoffCell
      && !["s", "o"].includes(key)
      && target?.closest("input, textarea, select, [contenteditable='true']"))) return;
    event.preventDefault();
    runTakeoffCommand(command);
  });

  // Hook values dialog opener
  document.getElementById("show-hook-values")?.addEventListener("click", () => {
    openHookValuesDialog();
  });

  // Switch Job button
  document.getElementById("switch-job-topline")?.addEventListener("click", () => {
    document.getElementById("close-job")?.click();
  });

  // Initialize Account and Start App
  userAccount.initialize({
    showProjectSetup: app.showProjectSetup,
    setToolbarMessage: app.setToolbarMessage
  });

  try {
    userAccount.loadUsers();
    app.loadProjects();
    const currentUser = userAccount.getAuthenticatedUser();
    if (currentUser) {
      userAccount.updateAuthenticatedUserDisplay(currentUser);
      app.showProjectSetup();
    } else {
      userAccount.showLoginScreen();
    }
  } catch (error) {
    userAccount.showLoginScreen(`Could not load saved data: ${error.message}`);
  }
})();
