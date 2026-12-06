(() => {
  "use strict";

  const app = window.RebarApp = window.RebarApp || {};
  const userAccount = {
    getAuthenticatedUser: () => window.RebarUserAccount?.getAuthenticatedUser(),
    getAuthenticatedRole: () => window.RebarUserAccount?.getAuthenticatedRole(),
    showLoginScreen: (msg) => window.RebarUserAccount?.showLoginScreen(msg),
    updateAuthenticatedUserDisplay: (u) => window.RebarUserAccount?.updateAuthenticatedUserDisplay(u)
  };
  const rowsElement = document.getElementById("takeoff-rows");
  const closeConfirmDialog = document.getElementById("close-confirm-dialog");

  const PROJECTS_STORAGE_KEY = app.PROJECTS_STORAGE_KEY || "rebar-estimation-projects-v1";
  const ACTIVE_PROJECT_STORAGE_KEY = app.ACTIVE_PROJECT_STORAGE_KEY || "rebar-estimation-active-project-v1";
  const STORAGE_KEY = app.STORAGE_KEY || "rebar-estimation-takeoff-v2";
  const LEGACY_STORAGE_KEY = app.LEGACY_STORAGE_KEY || "rebar-estimation-takeoff-v1";

  let projects = [];
  let activeProject = null;
  let editingProjectId = null;
  let copyingProjectId = null;
  let copySourceProjectId = null;
  let renameSourceProjectId = null;
  let renameProjectOnly = false;
  let creatingNewProject = false;
  let pendingProjectEditId = null;
  let pendingProjectAction = null;
  let selectedProjectId = null;
  let getEstimateSourceProjectId = null;
  let savedRowsSnapshot = "[]";
  let hookClassInputToReview = null;
  let pendingHookClassConfirmation = null;

  Object.defineProperty(app, "projects", {
    get: () => projects,
    set: (v) => { projects = v; },
    configurable: true
  });
  Object.defineProperty(app, "activeProject", {
    get: () => activeProject,
    set: (v) => { activeProject = v; },
    configurable: true
  });
  Object.defineProperty(app, "savedRowsSnapshot", {
    get: () => savedRowsSnapshot,
    set: (v) => { savedRowsSnapshot = v; },
    configurable: true
  });
  Object.defineProperty(app, "selectedProjectId", {
    get: () => selectedProjectId,
    set: (v) => { selectedProjectId = v; },
    configurable: true
  });

  const setStatus = (msg, state) => app.setStatus?.(msg, state);
  const getLengthInputError = () => app.getLengthInputError?.();
  const getHookClassWarning = () => app.getHookClassWarning?.();
  const showHookClassWarning = (warn, cb) => app.showHookClassWarning?.(warn, cb);
  const serializeRows = () => app.serializeRows?.() || [];
  const setCommittedRows = (rows) => { app.committedRows = rows; };
  const updateSaveStatus = () => app.updateSaveStatus?.();
  const getRowResults = (row) => app.getRowResults?.(row) || { lbs: 0 };
  const normalizeSavedValue = (field, val) => app.normalizeSavedValue ? app.normalizeSavedValue(field, val) : val;
  const normalizeProjectSegments = (segs) => app.normalizeProjectSegments ? app.normalizeProjectSegments(segs) : (segs || []);
  const loadRows = (rows) => app.loadRows?.(rows);
  const addRow = (data) => app.addRow?.(data);
  const setSelectedRow = (row) => app.setSelectedRow?.(row);
  const recalculate = () => app.recalculate?.();
  const refreshSegmentSelects = () => app.refreshSegmentSelects?.();
  const persistRows = (rows) => app.persistRows ? app.persistRows(rows) : false;
  const readLegacyRows = () => app.readLegacyRows ? app.readLegacyRows() : [];
  const recordHistoryChange = () => app.recordHistoryChange?.();
  const setToolbarMessage = (msg) => app.setToolbarMessage?.(msg);

  function getProjectSnapshot(rows = app.serializeRows ? app.serializeRows() : []) {
    return JSON.stringify({ rows, segments: app.projectSegments });
  }

      function showProjectSetup(message = "") {
        const user = userAccount.getAuthenticatedUser();
        if (!user) {
          userAccount.showLoginScreen();
          return;
        }
        userAccount.updateAuthenticatedUserDisplay(user);
        document.getElementById("login-screen").hidden = true;
        document.getElementById("takeoff-app").hidden = true;
        document.getElementById("project-setup").hidden = false;
        document.body.classList.add("setup-screen");
        showProjectList(message);
        renderSavedJobIds();
      }

      function renderSavedJobIds() {
        renderProjectsTable();
      }

      function getSavedProjectStats(project) {
        let weight = 0;
        let rowCount = 0;
        const summaryFields = ["function", "qty", "span", "spcg", "mult", "size", "L1", "L2", "L3", "L4", "L5"];
        for (const savedRow of project.rows) {
          const row = document.createElement("tr");
          for (const field of summaryFields) {
            const input = document.createElement("input");
            input.dataset.field = field;
            input.value = normalizeSavedValue(field, savedRow[field] ?? (field === "mult" ? "1" : ""));
            row.append(input);
          }
          const isDescription = String(savedRow.function || "").trim().toUpperCase() === "B";
          row.classList.toggle("description-row", isDescription);
          weight += getRowResults(row).lbs;
          if (isDescription || Object.entries(savedRow)
            .some(([field, value]) => field !== "mult" && field !== "description" && String(value ?? "").trim())) {
            rowCount++;
          }
        }
        return { tons: weight / app.TONNE_DIVISOR, rowCount };
      }

      function renderProjectsTable() {
        const tbody = document.getElementById("projects-table-body");
        const canDeleteEstimates = ["admin", "team-leader"].includes(userAccount.getAuthenticatedRole());
        const deleteHeading = document.getElementById("project-delete-heading");
        if (deleteHeading) deleteHeading.hidden = !canDeleteEstimates;
        tbody.replaceChildren();
        const query = document.getElementById("project-search-input").value.trim().toLowerCase();
        const matchingProjects = projects
          .map((project, index) => ({ project, index }))
          .filter(({ project }) => getProjectEstimateId(project).toLowerCase().includes(query));
        if (!matchingProjects.length) {
          const row = document.createElement("tr");
          const cell = document.createElement("td");
          cell.colSpan = canDeleteEstimates ? 11 : 10;
          cell.className = "project-list-empty";
          cell.textContent = projects.length
            ? "No projects match that Estimate ID."
            : "No projects yet. Select New Project to create your first takeoff.";
          row.append(cell);
          tbody.append(row);
          updateProjectSelectionActions();
          return;
        }
        for (const { project, index } of matchingProjects) {
          const stats = getSavedProjectStats(project);
          const row = document.createElement("tr");
          row.dataset.projectId = project.id;
          row.tabIndex = 0;
          row.setAttribute("aria-selected", String(project.id === selectedProjectId));
          row.addEventListener("click", event => {
            if (!event.target.closest("button")) selectProject(project.id);
          });
          row.addEventListener("keydown", event => {
            if (event.target !== row || !["Enter", " "].includes(event.key)) return;
            event.preventDefault();
            selectProject(project.id);
          });
          const numberCell = document.createElement("td");
          numberCell.className = "project-number";
          numberCell.textContent = String(index + 1);
          row.append(numberCell);

          const idCell = document.createElement("td");
          const openButton = document.createElement("button");
          openButton.type = "button";
          openButton.className = "project-open-link";
          openButton.textContent = getProjectEstimateId(project);
          openButton.title = `Open ${project.name}`;
          openButton.addEventListener("click", () => {
            selectProject(project.id);
            openProject(project.id);
          });
          idCell.append(openButton);
          row.append(idCell);

          const nameCell = document.createElement("td");
          nameCell.className = "project-name-cell";
          nameCell.textContent = project.name;
          row.append(nameCell);

          const clientCell = document.createElement("td");
          clientCell.textContent = project.client || "—";
          row.append(clientCell);

          for (const field of ["engineer", "architect"]) {
            const cell = document.createElement("td");
            cell.textContent = project[field] || "—";
            row.append(cell);
          }

          const bidDateCell = document.createElement("td");
          bidDateCell.textContent = formatProjectBidDate(project.bidDate);
          row.append(bidDateCell);

          const tonsCell = document.createElement("td");
          tonsCell.className = "project-tonnage";
          tonsCell.textContent = new Intl.NumberFormat("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          }).format(stats.tons);
          row.append(tonsCell);

          const rowCountCell = document.createElement("td");
          rowCountCell.className = "project-row-count";
          rowCountCell.textContent = String(stats.rowCount);
          row.append(rowCountCell);

          const editCell = document.createElement("td");
          const editButton = document.createElement("button");
          editButton.type = "button";
          editButton.className = "icon-action";
          editButton.setAttribute("aria-label", `Edit ${project.name}`);
          editButton.title = "Edit project";
          editButton.innerHTML = '<svg class="button-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="m16 5 3 3"/><path d="M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20z"/></svg>';
          editButton.addEventListener("click", () => {
            selectProject(project.id);
            editProject(project);
          });
          editCell.append(editButton);
          row.append(editCell);

          const deleteCell = document.createElement("td");
          deleteCell.hidden = !canDeleteEstimates;
          const deleteButton = document.createElement("button");
          deleteButton.type = "button";
          deleteButton.className = "icon-action delete-project-button";
          deleteButton.setAttribute("aria-label", `Delete ${project.name}`);
          deleteButton.title = "Delete project";
          deleteButton.innerHTML = '<svg class="button-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5m4-5v5"/></svg>';
          deleteButton.addEventListener("click", () => {
            selectProject(project.id);
            deleteProject(project);
          });
          deleteCell.append(deleteButton);
          row.append(deleteCell);
          tbody.append(row);
        }
        updateProjectSelectionActions();
      }

      function getProjectEstimateId(project) {
        return typeof project.estimateId === "string" && project.estimateId.trim()
          ? project.estimateId.trim()
          : project.id;
      }

      function findProjectByEstimateId(estimateId, excludedProjectId = null) {
        const normalizedEstimateId = estimateId.trim().toLowerCase();
        return projects.find(project =>
          project.id !== excludedProjectId
          && getProjectEstimateId(project).toLowerCase() === normalizedEstimateId
        );
      }

      function formatProjectBidDate(value) {
        if (!value) return "—";
        const [year, month, day] = value.split("-");
        return year && month && day ? `${month}/${day}/${year}` : value;
      }

      function selectProject(projectId) {
        selectedProjectId = projectId;
        for (const row of document.querySelectorAll("#projects-table-body tr[data-project-id]")) {
          const isSelected = row.dataset.projectId === projectId;
          row.setAttribute("aria-selected", String(isSelected));
        }
        updateProjectSelectionActions();
      }

      function updateProjectSelectionActions() {
        const hasProjects = projects.length > 0;
        document.getElementById("copy-project-button").disabled = !hasProjects;
        document.getElementById("rename-project-button").disabled = !hasProjects;
      }

      function showProjectList(message = "") {
        const projectDialog = document.getElementById("project-form-dialog");
        if (projectDialog.open) projectDialog.close();
        document.getElementById("project-list-view").hidden = false;
        document.getElementById("setup-heading").textContent = "Projects";
        document.getElementById("setup-subheading").textContent = "Open a project or copy/rename one using its Estimate ID.";
        document.getElementById("new-project-button").hidden = false;
        document.getElementById("copy-project-button").hidden = false;
        document.getElementById("rename-project-button").hidden = false;
        document.getElementById("project-search-input").disabled = false;
        updateProjectSelectionActions();
        const feedback = document.getElementById("project-list-feedback");
        feedback.textContent = message;
        feedback.setAttribute("role", message.startsWith("Could not") ? "alert" : "status");
      }

      function showProjectForm(isEditing, isRenaming = false, isCopying = false) {
        const dialog = document.getElementById("project-form-dialog");
        document.getElementById("project-dialog-title").textContent = isRenaming
          ? "Rename Project"
          : isEditing ? "Edit Project" : isCopying ? "Copy Project" : "New Project";
        document.getElementById("project-dialog-description").textContent = isRenaming
          ? "Enter a new name for this project."
          : isEditing
          ? "Update the project details below. Your saved takeoff rows will remain unchanged."
          : isCopying
            ? "Enter the original Estimate ID to load its details, then provide a new Estimate ID."
          : "Enter the project details to initialize your estimation worksheet.";
        document.getElementById("original-estimate-id-field").hidden = !isRenaming && !isCopying;
        document.getElementById("new-estimate-id-field").hidden = !isRenaming && !isCopying;
        document.getElementById("project-submit").textContent = isCopying
          ? "Confirm Copy"
          : isRenaming ? "Confirm Rename" : isEditing ? "Save changes" : "Confirm";
        const usesOriginalEstimate = isRenaming || isCopying;
        document.getElementById("estimate-id-field").hidden = usesOriginalEstimate;
        document.getElementById("job-id-field").hidden = usesOriginalEstimate;
        projectForm.elements.estimateId.required = !usesOriginalEstimate;
        projectForm.elements.estimateId.disabled = usesOriginalEstimate;
        projectForm.elements.id.required = !usesOriginalEstimate;
        projectForm.elements.id.disabled = usesOriginalEstimate;
        projectForm.elements.originalEstimateId.required = usesOriginalEstimate;
        projectForm.elements.originalEstimateId.disabled = !usesOriginalEstimate;
        projectForm.elements.newEstimateId.required = usesOriginalEstimate;
        projectForm.elements.newEstimateId.disabled = !usesOriginalEstimate;
        if (!dialog.open) dialog.showModal();
        activateProjectTab("project-details-tab");
      }

      function activateProjectTab(tabId, focusTab = false) {
        const selectedTab = document.getElementById(tabId);
        if (!selectedTab) return;
        for (const tab of document.querySelectorAll(".project-dialog-tabs [role='tab']")) {
          const isSelected = tab === selectedTab;
          tab.setAttribute("aria-selected", String(isSelected));
          tab.tabIndex = isSelected ? 0 : -1;
          document.getElementById(tab.getAttribute("aria-controls")).hidden = !isSelected;
        }
        if (focusTab) selectedTab.focus();
      }

      const projectTabs = Array.from(document.querySelectorAll(".project-dialog-tabs [role='tab']"));
      for (const [index, tab] of projectTabs.entries()) {
        tab.addEventListener("click", () => activateProjectTab(tab.id));
        tab.addEventListener("keydown", event => {
          let nextIndex;
          if (event.key === "ArrowRight") nextIndex = (index + 1) % projectTabs.length;
          else if (event.key === "ArrowLeft") nextIndex = (index - 1 + projectTabs.length) % projectTabs.length;
          else if (event.key === "Home") nextIndex = 0;
          else if (event.key === "End") nextIndex = projectTabs.length - 1;
          else return;
          event.preventDefault();
          activateProjectTab(projectTabs[nextIndex].id, true);
        });
      }

      function startNewProject() {
        editingProjectId = null;
        copyingProjectId = null;
        copySourceProjectId = null;
        renameSourceProjectId = null;
        renameProjectOnly = false;
        creatingNewProject = true;
        const form = document.getElementById("project-form");
        form.reset();
        for (const control of form.querySelectorAll("input, select")) control.disabled = false;
        form.elements.originalEstimateId.disabled = true;
        form.elements.originalEstimateId.required = false;
        form.elements.newEstimateId.disabled = true;
        form.elements.newEstimateId.required = false;
        form.elements.estimateId.required = true;
        form.elements.id.required = true;
        form.elements.id.disabled = false;
        document.getElementById("project-feedback").textContent = "";
        document.getElementById("project-submit").textContent = "Confirm";
        showProjectForm(false);
        form.elements.id.focus();
      }

      function editProject(project) {
        editingProjectId = project.id;
        const form = document.getElementById("project-form");
        form.reset();
        for (const control of form.querySelectorAll("input, select")) control.disabled = false;
        form.elements.originalEstimateId.disabled = true;
        form.elements.originalEstimateId.required = false;
        form.elements.newEstimateId.disabled = true;
        form.elements.newEstimateId.required = false;
        form.elements.id.value = project.id;
        form.elements.id.disabled = true;
        form.elements.id.required = false;
        form.elements.name.value = project.name;
        form.elements.client.value = project.client;
        form.elements.address1.value = project.address1 || project.address || "";
        form.elements.address2.value = project.address2 || "";
        form.elements.address3.value = project.address3 || "";
        form.elements.address4.value = project.address4 || "";
        form.elements.address5.value = project.address5 || "";
        form.elements.city.value = project.city || project.area || "";
        form.elements.state.value = project.state || "";
        form.elements.zip.value = project.zip || "";
        for (const field of [
          "estimateId", "country", "county", "customerId", "architect", "engineer", "estimateStatus",
          "bidDate", "bidTime", "productLine", "marketCategory", "drawingsUsedForEstimate",
          "specifications", "addenda", "alternates", "inclusions", "exclusions", "assumptions", "coverNotes"
        ]) {
          if (project[field] !== undefined) form.elements[field].value = project[field];
        }
        if (!project.estimateId) form.elements.estimateId.value = "";
        form.elements.asap.checked = Boolean(project.asap);
        copyingProjectId = null;
        creatingNewProject = false;
        renameProjectOnly = false;
        document.getElementById("project-feedback").textContent = "";
        document.getElementById("project-submit").textContent = "Save changes";
        showProjectForm(true);
        form.elements.name.focus();
      }

      function startCopyProject() {
        editingProjectId = null;
        copyingProjectId = null;
        copySourceProjectId = null;
        renameSourceProjectId = null;
        creatingNewProject = false;
        renameProjectOnly = false;
        const form = document.getElementById("project-form");
        form.reset();
        for (const control of form.querySelectorAll("input, select")) control.disabled = false;
        form.elements.originalEstimateId.value = "";
        form.elements.newEstimateId.value = "";
        form.elements.id.value = "";
        form.elements.estimateId.value = "";
        clearProjectDetailFields(form);
        document.getElementById("project-dialog-title").textContent = "Copy Project";
        document.getElementById("project-dialog-description").textContent =
          "Enter the original Estimate ID to load its details. Enter a new Estimate ID to create a copy; other project details can be edited.";
        document.getElementById("project-feedback").textContent = "";
        showProjectForm(false, false, true);
        form.elements.originalEstimateId.focus();
      }

      function startRenameProject() {
        if (!projects.length) return;
        editingProjectId = null;
        copyingProjectId = null;
        copySourceProjectId = null;
        renameSourceProjectId = null;
        renameProjectOnly = false;
        creatingNewProject = false;
        projectForm.reset();
        for (const control of projectForm.querySelectorAll("input, select")) control.disabled = false;
        projectForm.elements.originalEstimateId.value = "";
        projectForm.elements.newEstimateId.value = "";
        projectForm.elements.id.value = "";
        projectForm.elements.estimateId.value = "";
        clearProjectDetailFields(projectForm);
        document.getElementById("project-dialog-title").textContent = "Rename Project";
        document.getElementById("project-dialog-description").textContent =
          "Enter the original Estimate ID, then provide its renamed Estimate ID. Other project details can be edited.";
        showProjectForm(false, true, false);
        projectForm.elements.originalEstimateId.focus();
      }

      function clearProjectDetailFields(form) {
        for (const control of form.querySelectorAll("[data-job-detail]")) control.value = "";
        form.elements.asap.checked = false;
      }

      function loadOriginalEstimateDetails() {
        const estimateId = projectForm.elements.originalEstimateId.value.trim();
        const source = findProjectByEstimateId(estimateId);
        if (!source) {
          copySourceProjectId = null;
          renameSourceProjectId = null;
          clearProjectDetailFields(projectForm);
          if (estimateId) {
            document.getElementById("project-feedback").textContent =
              `Estimate ID "${estimateId}" was not found.`;
          }
          return;
        }
        document.getElementById("project-feedback").textContent = "";
        for (const field of [
          "estimateId", "name", "client", "address1", "address2", "address3", "address4", "address5",
          "city", "state", "zip", "country", "county", "customerId", "architect", "engineer",
          "estimateStatus", "bidDate", "bidTime", "productLine", "marketCategory",
          "drawingsUsedForEstimate", "specifications", "addenda", "alternates",
          "inclusions", "exclusions", "assumptions", "coverNotes"
        ]) {
          projectForm.elements[field].value = source[field]
            || (field === "estimateId" ? getProjectEstimateId(source) : field === "estimateStatus" ? "C - Complete" : "");
        }
        projectForm.elements.asap.checked = Boolean(source.asap);
        if (document.getElementById("project-dialog-title").textContent === "Rename Project") {
          renameSourceProjectId = source.id;
        } else {
          copySourceProjectId = source.id;
        }
      }

      function deleteProject(project) {
        if (!["admin", "team-leader"].includes(userAccount.getAuthenticatedRole())) {
          const feedback = document.getElementById("project-list-feedback");
          feedback.textContent = "You do not have permission to delete estimates.";
          feedback.setAttribute("role", "alert");
          return false;
        }
        if (!confirm(`Are you sure you want to delete project "${project.name}" (${project.id})? This cannot be undone.`)) return false;
        const updatedProjects = projects.filter(item => item.id !== project.id);
        try {
          localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(updatedProjects));
          projects = updatedProjects;
          if (activeProject?.id === project.id) activeProject = null;
          if (selectedProjectId === project.id) selectedProjectId = null;
          if (localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY) === project.id) {
            localStorage.removeItem(ACTIVE_PROJECT_STORAGE_KEY);
          }
          renderSavedJobIds();
          document.getElementById("project-list-feedback").textContent = `Project "${project.name}" deleted.`;
          return true;
        } catch (error) {
          const feedback = document.getElementById("project-list-feedback");
          feedback.textContent = `Could not delete project: ${error.message}`;
          feedback.setAttribute("role", "alert");
          setToolbarMessage(`Could not delete estimate: ${error.message}`);
          return false;
        }
      }

      function findProjectById(projectId) {
        const normalizedId = projectId.trim().toLowerCase();
        return projects.find(project => project.id.toLowerCase() === normalizedId);
      }

      function hasTakeoffRowData(row) {
        return String(row.function || "").trim().toUpperCase() === "B"
          || Object.entries(row).some(([field, value]) =>
            field !== "mult" && String(value ?? "").trim());
      }

      function getCopyableProjectRows(project) {
        return project.rows
          .map((row, index) => ({ row, index }))
          .filter(({ row }) => hasTakeoffRowData(row));
      }

      function openGetEstimateProjectDialog() {
        if (!activeProject) {
          setToolbarMessage("Open an estimate before getting data from another project.");
          return;
        }
        if (!saveCurrentProject()) return;

        const searchInput = document.getElementById("get-estimate-project-search");
        const feedback = document.getElementById("get-estimate-project-feedback");
        searchInput.value = "";
        document.getElementById("get-estimate-project-results").replaceChildren();
        feedback.textContent = projects.some(project => project.id !== activeProject.id)
          ? "Enter an ID to search saved projects."
          : "No other saved projects are available.";
        feedback.setAttribute("role", "status");
        document.getElementById("get-estimate-project-dialog").showModal();
        searchInput.focus();
      }

      function renderGetEstimateProjectResults(query) {
        const results = document.getElementById("get-estimate-project-results");
        const feedback = document.getElementById("get-estimate-project-feedback");
        results.replaceChildren();
        const normalizedQuery = query.trim().toLowerCase();
        if (!normalizedQuery) {
          feedback.textContent = projects.some(project => project.id !== activeProject?.id)
            ? "Enter an ID to search saved projects."
            : "No other saved projects are available.";
          feedback.setAttribute("role", "status");
          return;
        }

        const matches = projects.filter(project => project.id !== activeProject?.id && [
          project.id,
          getProjectEstimateId(project)
        ].some(value => String(value || "").toLowerCase().includes(normalizedQuery)));
        if (!matches.length) {
          feedback.textContent = "No matching projects found.";
          feedback.setAttribute("role", "status");
          return;
        }

        feedback.textContent = `${matches.length} project${matches.length === 1 ? "" : "s"} found. Select one to view its lines.`;
        feedback.setAttribute("role", "status");
        for (const project of matches) {
          const option = document.createElement("button");
          option.type = "button";
          option.className = "get-estimate-project-option";
          option.setAttribute("role", "option");
          const title = document.createElement("strong");
          title.textContent = `${getProjectEstimateId(project)} — ${project.name}`;
          const details = document.createElement("small");
          details.textContent = `Project ID: ${project.id}${project.client ? ` · ${project.client}` : ""}`;
          option.append(title, details);
          option.addEventListener("click", () => openGetEstimateLinesDialog(project.id));
          results.append(option);
        }
      }

      function openGetEstimateLinesDialog(projectId) {
        const sourceProject = projects.find(project => project.id === projectId);
        if (!sourceProject) {
          const feedback = document.getElementById("get-estimate-project-feedback");
          feedback.textContent = "That project is no longer available. Search again.";
          feedback.setAttribute("role", "alert");
          return;
        }

        getEstimateSourceProjectId = sourceProject.id;
        let sourceRows;
        try {
          if (sourceProject.rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
            throw new Error("The project contains an invalid takeoff line.");
          }
          normalizeProjectSegments(sourceProject.segments);
          sourceRows = getCopyableProjectRows(sourceProject);
        } catch (error) {
          const feedback = document.getElementById("get-estimate-project-feedback");
          feedback.textContent = `Could not read that project: ${error.message}`;
          feedback.setAttribute("role", "alert");
          getEstimateSourceProjectId = null;
          return;
        }
        document.getElementById("get-estimate-lines-project").textContent =
          `${getProjectEstimateId(sourceProject)} — ${sourceProject.name} (Project ID: ${sourceProject.id})`;
        const tableBody = document.getElementById("get-estimate-lines-body");
        tableBody.replaceChildren();
        const selectAll = document.getElementById("get-estimate-select-all");
        selectAll.checked = false;
        selectAll.indeterminate = false;
        selectAll.disabled = sourceRows.length === 0;
        const feedback = document.getElementById("get-estimate-lines-feedback");
        feedback.setAttribute("role", "status");
        if (!sourceRows.length) {
          const emptyRow = document.createElement("tr");
          const emptyCell = document.createElement("td");
          emptyCell.colSpan = 10;
          emptyCell.textContent = "This project has no takeoff lines to copy.";
          emptyRow.append(emptyCell);
          tableBody.append(emptyRow);
          feedback.textContent = "No copyable lines found.";
        } else {
          for (const { row, index } of sourceRows) {
            const tableRow = document.createElement("tr");
            const checkboxCell = document.createElement("td");
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.dataset.sourceRowIndex = String(index);
            checkbox.setAttribute("aria-label", `Select line ${index + 1}`);
            checkboxCell.append(checkbox);
            tableRow.append(checkboxCell);
            for (const [field, label] of [
              ["line", String(index + 1)],
              ["function", "Function"],
              ["grd", "Grade"],
              ["qty", "Qty"],
              ["size", "Size"],
              ["span", "Span"],
              ["spcg", "Spacing"],
              ["segment", "Segment"],
              ["description", "Description"]
            ]) {
              const cell = document.createElement("td");
              if (field === "line") cell.textContent = label;
              else cell.textContent = String((field === "description" ? row.description : row[field]) ?? "");
              if (field === "description") cell.className = "get-estimate-description";
              tableRow.append(cell);
            }
            tableBody.append(tableRow);
          }
          feedback.textContent = `Choose the lines to copy (${sourceRows.length} available).`;
        }

        document.getElementById("get-estimate-project-dialog").close();
        document.getElementById("get-estimate-lines-dialog").showModal();
        document.getElementById("get-estimate-lines-body").querySelector('input[type="checkbox"]')?.focus();
        updateGetEstimateLineSelection();
      }

      function updateGetEstimateLineSelection() {
        const checkboxes = Array.from(document.querySelectorAll(
          "#get-estimate-lines-body input[type='checkbox'][data-source-row-index]"
        ));
        const selectedCount = checkboxes.filter(checkbox => checkbox.checked).length;
        const selectAll = document.getElementById("get-estimate-select-all");
        selectAll.checked = checkboxes.length > 0 && selectedCount === checkboxes.length;
        selectAll.indeterminate = selectedCount > 0 && selectedCount < checkboxes.length;
        document.getElementById("confirm-get-estimate-lines").disabled = selectedCount === 0;
        const feedback = document.getElementById("get-estimate-lines-feedback");
        if (checkboxes.length) {
          feedback.textContent = `${selectedCount} of ${checkboxes.length} lines selected.`;
          feedback.setAttribute("role", "status");
        }
      }

      function prepareEstimateLinesForImport(sourceProject, selectedRows) {
        const segments = normalizeProjectSegments(projectSegments);
        const sourceSegments = normalizeProjectSegments(sourceProject.segments);
        const segmentIds = new Set(segments.map(segment => segment.id));
        let nextSegmentSequence = 0;
        const createSegmentId = () => {
          let id;
          do {
            id = `segment-${Date.now()}-import-${++nextSegmentSequence}`;
          } while (segmentIds.has(id));
          segmentIds.add(id);
          return id;
        };
        const findNamedSegment = (list, name) =>
          list.find(segment => segment.name.toLowerCase() === name.toLowerCase());
        const ensureSegment = (name, sourceSegment) => {
          const existing = findNamedSegment(segments, name);
          if (existing) return existing;
          const segment = {
            id: createSegmentId(),
            name: sourceSegment?.name || name,
            subsegments: []
          };
          segments.push(segment);
          return segment;
        };
        const copiedRows = selectedRows.map(row => {
          const copiedRow = Object.fromEntries(COLUMNS
            .filter(([field]) => !["line", "totalLength", "lbs", "action"].includes(field))
            .map(([field]) => [field, String(row[field] ?? (field === "mult" ? "1" : ""))]));
          copiedRow.description = String(row.description ?? "");

          const sourceSegmentName = copiedRow.segment.trim();
          const sourceSegment = sourceSegmentName
            ? findNamedSegment(sourceSegments, sourceSegmentName)
            : null;
          if (!sourceSegmentName) {
            copiedRow.subsegment = "";
            return copiedRow;
          }

          const targetSegment = ensureSegment(sourceSegmentName, sourceSegment);
          copiedRow.segment = targetSegment.name;
          const sourceSubsegmentName = copiedRow.subsegment.trim();
          if (!sourceSubsegmentName) return copiedRow;

          let targetSubsegment = targetSegment.subsegments.find(subsegment =>
            subsegment.name.toLowerCase() === sourceSubsegmentName.toLowerCase());
          if (!targetSubsegment) {
            let sequence = targetSegment.subsegments.length + 1;
            let id = `${targetSegment.id}-subsegment-${sequence}`;
            while (targetSegment.subsegments.some(subsegment => subsegment.id === id)) {
              id = `${targetSegment.id}-subsegment-${++sequence}`;
            }
            targetSubsegment = { id, name: sourceSubsegmentName };
            targetSegment.subsegments.push(targetSubsegment);
          }
          copiedRow.subsegment = targetSubsegment.name;
          return copiedRow;
        });
        return { rows: copiedRows, segments };
      }

      function importSelectedEstimateLines() {
        const feedback = document.getElementById("get-estimate-lines-feedback");
        const selectedIndexes = Array.from(document.querySelectorAll(
          "#get-estimate-lines-body input[type='checkbox'][data-source-row-index]:checked"
        )).map(checkbox => Number(checkbox.dataset.sourceRowIndex));
        if (!selectedIndexes.length) {
          feedback.textContent = "Select at least one line to import.";
          feedback.setAttribute("role", "alert");
          return;
        }
        const sourceProject = projects.find(project => project.id === getEstimateSourceProjectId);
        if (!activeProject || !sourceProject || sourceProject.id === activeProject.id) {
          feedback.textContent = "The source or current estimate is no longer available.";
          feedback.setAttribute("role", "alert");
          return;
        }
        if (!saveCurrentProject()) {
          feedback.textContent = "Could not save the current estimate before importing lines.";
          feedback.setAttribute("role", "alert");
          return;
        }

        const rowsToImport = selectedIndexes.map(index => sourceProject.rows[index]);
        if (rowsToImport.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
          feedback.textContent = "The selected source lines are invalid.";
          feedback.setAttribute("role", "alert");
          return;
        }

        let preparedImport;
        try {
          preparedImport = prepareEstimateLinesForImport(sourceProject, rowsToImport);
        } catch (error) {
          feedback.textContent = `Could not prepare the selected lines: ${error.message}`;
          feedback.setAttribute("role", "alert");
          return;
        }

        const existingRows = serializeRows();
        const existingSegments = app.projectSegments;
        const replaceTrailingBlankRow = existingRows.length > 0
          && !hasTakeoffRowData(existingRows[existingRows.length - 1]);
        const rowsBeforeImport = replaceTrailingBlankRow
          ? existingRows.slice(0, -1)
          : existingRows;
        const firstImportedRowIndex = rowsBeforeImport.length;
        app.projectSegments = preparedImport.segments;
        refreshSegmentSelects();
        if (replaceTrailingBlankRow) rowsElement.lastElementChild.remove();
        for (const row of preparedImport.rows) addRow(row);
        const combinedRows = serializeRows();
        recalculate();
        if (!persistRows(combinedRows)) {
          rowsElement.replaceChildren();
          app.rowSequence = 0;
          app.projectSegments = existingSegments;
          for (const row of existingRows) addRow(row);
          setCommittedRows(existingRows);
          setSelectedRow(rowsElement.firstElementChild);
          recalculate();
          updateSaveStatus();
          feedback.textContent = "Could not save the imported lines. Nothing was added.";
          feedback.setAttribute("role", "alert");
          return;
        }

        app.pendingInsertedRow = null;
        setCommittedRows(combinedRows);
        setSelectedRow(rowsElement.children[firstImportedRowIndex]);
        app.historySnapshot = JSON.stringify(existingRows);
        recordHistoryChange();
        updateSaveStatus();
        document.getElementById("get-estimate-lines-dialog").close();
        setToolbarMessage(`Imported ${preparedImport.rows.length} line${preparedImport.rows.length === 1 ? "" : "s"} from "${getProjectEstimateId(sourceProject)}".`);
      }

      function openProject(projectId) {
        const project = projects.find(item => item.id === projectId);
        if (!project) {
          showProjectSetup("The selected job could not be found.");
          return;
        }
        const projectDialog = document.getElementById("project-form-dialog");
        if (projectDialog.open) projectDialog.close();
        activeProject = project;
        for (const filter of document.querySelectorAll("[data-column-filter]")) filter.value = "";
        rowsElement.replaceChildren();
        app.rowSequence = 0;
        app.selectedRow = null;
        app.selectedSegmentId = null;
        app.projectSegments = [];
        app.copiedRow = null;
        app.undoHistory = [];
        app.redoHistory = [];
        clearTimeout(app.historyCaptureTimer);
        app.historyCaptureTimer = undefined;
        document.getElementById("paste-line").disabled = true;
        try {
          app.projectSegments = normalizeProjectSegments(project.segments);
          loadRows(project.rows);
          if (!rowsElement.children.length) addRow();
          setSelectedRow(rowsElement.firstElementChild);
          recalculate();
        } catch (error) {
          rowsElement.replaceChildren();
          activeProject = null;
          app.projectSegments = [];
          showProjectSetup(`Could not load saved job: ${error.message}`);
          return;
        }
        document.getElementById("job-id-display").textContent = `Job ID: ${project.id}`;
        document.getElementById("job-name-display").textContent = project.name;
        document.getElementById("login-screen").hidden = true;
        document.getElementById("project-setup").hidden = true;
        document.getElementById("takeoff-app").hidden = false;
        document.body.classList.remove("setup-screen");
        const loadedRows = serializeRows();
        setCommittedRows(loadedRows);
        savedRowsSnapshot = getProjectSnapshot(loadedRows);
        try {
          localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, activeProject.id);
          setStatus("Saved in this browser");
        } catch (error) {
          setStatus(`Could not save active job: ${error.message}`, "warning");
        }
      }

      const projectForm = document.getElementById("project-form");
      const jobIdInput = projectForm.elements.id;
      projectForm.addEventListener("invalid", event => {
        const panel = event.target.closest(".project-dialog-tab-panel");
        if (panel?.hidden) {
          const tab = document.querySelector(`.project-dialog-tabs [aria-controls="${panel.id}"]`);
          if (tab) activateProjectTab(tab.id, true);
        }
      }, true);
      document.getElementById("new-project-button").addEventListener("click", startNewProject);
      document.getElementById("copy-project-button").addEventListener("click", startCopyProject);
      document.getElementById("rename-project-button").addEventListener("click", startRenameProject);
      document.getElementById("project-search-input").addEventListener("input", event => {
        const query = event.currentTarget.value.trim().toLowerCase();
        const selectedProject = projects.find(project => project.id === selectedProjectId);
        if (selectedProject && !getProjectEstimateId(selectedProject).toLowerCase().includes(query)) {
          selectedProjectId = null;
        }
        renderProjectsTable();
      });
      function cancelProjectForm() {
        editingProjectId = null;
        copyingProjectId = null;
        copySourceProjectId = null;
        renameSourceProjectId = null;
        renameProjectOnly = false;
        creatingNewProject = false;
        pendingProjectEditId = null;
        projectForm.reset();
        jobIdInput.disabled = false;
        document.getElementById("project-feedback").textContent = "";
        document.getElementById("project-submit").textContent = "Confirm";
        showProjectList();
      }
      document.getElementById("cancel-project-form-inline").addEventListener("click", cancelProjectForm);
      projectForm.elements.originalEstimateId.addEventListener("change", loadOriginalEstimateDetails);
      projectForm.elements.originalEstimateId.addEventListener("keydown", event => {
        if (event.key === "Enter") {
          event.preventDefault();
          loadOriginalEstimateDetails();
          projectForm.elements.newEstimateId.focus();
        }
      });
      projectForm.elements.newEstimateId.addEventListener("input", () => {
        projectForm.elements.estimateId.value = projectForm.elements.newEstimateId.value.trim();
      });
      document.getElementById("project-form-dialog").addEventListener("cancel", () => {
        editingProjectId = null;
        copyingProjectId = null;
        copySourceProjectId = null;
        renameSourceProjectId = null;
        renameProjectOnly = false;
        creatingNewProject = false;
      });

      function getProjectDetailsFromForm(form) {
        return {
          id: form.elements.id.value.trim(),
          estimateId: form.elements.estimateId.value.trim(),
          name: form.elements.name.value.trim(),
          client: form.elements.client.value.trim(),
          address1: form.elements.address1.value.trim(),
          address2: form.elements.address2.value.trim(),
          address3: form.elements.address3.value.trim(),
          address4: form.elements.address4.value.trim(),
          address5: form.elements.address5.value.trim(),
          city: form.elements.city.value.trim(),
          state: form.elements.state.value.trim(),
          zip: form.elements.zip.value.trim(),
          country: form.elements.country.value.trim(),
          county: form.elements.county.value.trim(),
          customerId: form.elements.customerId.value.trim(),
          architect: form.elements.architect.value.trim(),
          engineer: form.elements.engineer.value.trim(),
          estimateStatus: form.elements.estimateStatus.value,
          bidDate: form.elements.bidDate.value,
          bidTime: form.elements.bidTime.value,
          asap: form.elements.asap.checked,
          productLine: form.elements.productLine.value.trim(),
          marketCategory: form.elements.marketCategory.value.trim(),
          drawingsUsedForEstimate: form.elements.drawingsUsedForEstimate.value.trim(),
          specifications: form.elements.specifications.value.trim(),
          addenda: form.elements.addenda.value.trim(),
          alternates: form.elements.alternates.value.trim(),
          inclusions: form.elements.inclusions.value.trim(),
          exclusions: form.elements.exclusions.value.trim(),
          assumptions: form.elements.assumptions.value.trim(),
          coverNotes: form.elements.coverNotes.value.trim()
        };
      }


      projectForm.addEventListener("submit", event => {
        event.preventDefault();
        const form = event.currentTarget;
        const projectDetails = getProjectDetailsFromForm(form);
        const newEstimateId = form.elements.newEstimateId.value.trim();
        if (renameSourceProjectId) {
          const sourceProject = projects.find(project => project.id === renameSourceProjectId);
          if (!sourceProject
            || getProjectEstimateId(sourceProject).toLowerCase()
              !== form.elements.originalEstimateId.value.trim().toLowerCase()) {
            document.getElementById("project-feedback").textContent =
              "The original Estimate ID is not available. Enter an existing Estimate ID.";
            return;
          }
          if (findProjectByEstimateId(newEstimateId, sourceProject.id)) {
            document.getElementById("project-feedback").textContent =
              `Estimate ID "${newEstimateId}" is already in use. Enter a different Estimate ID.`;
            return;
          }
          const renamedProject = {
            ...sourceProject,
            ...projectDetails,
            id: sourceProject.id,
            estimateId: newEstimateId
          };
          const updatedProjects = projects.map(project =>
            project.id === sourceProject.id ? renamedProject : project
          );
          try {
            localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(updatedProjects));
            projects = updatedProjects;
            editingProjectId = null;
            renameSourceProjectId = null;
            renderSavedJobIds();
            if (activeProject?.id === renamedProject.id) {
              activeProject = renamedProject;
              document.getElementById("job-id-display").textContent = `Job ID: ${renamedProject.id}`;
              document.getElementById("job-name-display").textContent = renamedProject.name;
              document.getElementById("project-form-dialog").close();
              document.getElementById("classic-toolbar-status").textContent = `Estimate ID changed to ${newEstimateId}.`;
            } else {
              showProjectList(`Project renamed to "${newEstimateId}".`);
            }
          } catch (error) {
            document.getElementById("project-feedback").textContent = `Could not rename project: ${error.message}`;
          }
          return;
        }
        if (editingProjectId) {
          const existingProject = projects.find(project => project.id === editingProjectId);
          if (!existingProject) {
            document.getElementById("project-feedback").textContent = "Could not update project: the saved project no longer exists.";
            return;
          }
          if (!renameProjectOnly && findProjectByEstimateId(projectDetails.estimateId, editingProjectId)) {
            document.getElementById("project-feedback").textContent =
              `Estimate ID "${projectDetails.estimateId}" is already in use. Enter a different Estimate ID.`;
            return;
          }
          const updatedProject = {
            ...existingProject,
            ...(renameProjectOnly ? { name: projectDetails.name } : projectDetails)
          };
          const updatedProjects = projects.map(project =>
            project.id === editingProjectId ? updatedProject : project
          );
          try {
            localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(updatedProjects));
            projects = updatedProjects;
            editingProjectId = null;
            renameProjectOnly = false;
            renderSavedJobIds();
            if (activeProject?.id === updatedProject.id) {
              activeProject = updatedProject;
              document.getElementById("job-id-display").textContent = `Job ID: ${updatedProject.id}`;
              document.getElementById("job-name-display").textContent = updatedProject.name;
              document.getElementById("project-form-dialog").close();
              document.getElementById("classic-toolbar-status").textContent = "Estimate information saved.";
            } else {
              showProjectList(`Project "${updatedProject.name}" updated.`);
            }
          } catch (error) {
            document.getElementById("project-feedback").textContent = `Could not update project: ${error.message}`;
          }
          return;
        }
        let projectToCopy = null;
        if (copySourceProjectId || copyingProjectId) {
          const originalEstimateId = form.elements.originalEstimateId.value.trim();
          projectToCopy = projects.find(project => project.id === (copySourceProjectId || copyingProjectId));
          if (!projectToCopy) {
            document.getElementById("project-feedback").textContent = "Could not copy project: the source project no longer exists.";
            return;
          }
          if (getProjectEstimateId(projectToCopy).toLowerCase() !== originalEstimateId.toLowerCase()) {
            document.getElementById("project-feedback").textContent =
              "The original Estimate ID is not available. Enter an existing Estimate ID.";
            return;
          }
          if (findProjectByEstimateId(newEstimateId)) {
            document.getElementById("project-feedback").textContent =
              `Estimate ID "${newEstimateId}" is already in use. Enter a different Estimate ID.`;
            return;
          }
          if (findProjectById(newEstimateId)) {
            document.getElementById("project-feedback").textContent =
              `Estimate ID "${newEstimateId}" is already in use as a project ID. Enter a different Estimate ID.`;
            return;
          }
        }
        if ((creatingNewProject || copyingProjectId) && findProjectById(projectDetails.id)) {
          document.getElementById("project-feedback").textContent =
            `Job ID "${projectDetails.id}" already exists. Enter a different Job ID.`;
          return;
        }
        if ((creatingNewProject || copyingProjectId) && findProjectByEstimateId(projectDetails.estimateId)) {
          document.getElementById("project-feedback").textContent =
            `Estimate ID "${projectDetails.estimateId}" is already in use. Enter a different Estimate ID.`;
          return;
        }
        if (!creatingNewProject && !copyingProjectId && !copySourceProjectId) {
          document.getElementById("project-feedback").textContent = "Could not save project: choose a project action and try again.";
          return;
        }
        const project = {
          ...(projectToCopy || {}),
          ...projectDetails,
          ...(projectToCopy ? { id: newEstimateId, estimateId: newEstimateId } : {}),
          rows: projectToCopy ? JSON.parse(JSON.stringify(projectToCopy.rows)) : [],
          segments: projectToCopy ? JSON.parse(JSON.stringify(projectToCopy.segments || [])) : []
        };
        try {
          if (!projects.length) project.rows = readLegacyRows();
          projects.push(project);
          localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
          copyingProjectId = null;
          copySourceProjectId = null;
          creatingNewProject = false;
          selectedProjectId = project.id;
          renderSavedJobIds();
          form.reset();
          openProject(project.id);
        } catch (error) {
          projects = projects.filter(item => item !== project);
          document.getElementById("project-feedback").textContent = `Could not create job: ${error.message}`;
        }
      });

      document.getElementById("save-job").addEventListener("click", () => {
        const lengthError = getLengthInputError();
        if (lengthError) {
          setStatus(lengthError, "warning");
          return;
        }
        const hookClassWarning = getHookClassWarning();
        if (hookClassWarning) {
          setStatus(hookClassWarning.message, "warning");
          showHookClassWarning(hookClassWarning, saveCurrentProject);
          return;
        }
        saveCurrentProject();
      });

      function saveCurrentProject() {
        const rows = serializeRows();
        if (!persistRows(rows)) return false;
        setCommittedRows(rows);
        app.pendingInsertedRow = null;
        updateSaveStatus();
        return true;
      }

      function returnToProjectList(message) {
        const projectIdToEdit = pendingProjectEditId;
        const actionToRun = pendingProjectAction;
        pendingProjectEditId = null;
        pendingProjectAction = null;
        showProjectSetup(message);
        const projectToEdit = projects.find(project => project.id === projectIdToEdit);
        if (projectToEdit) editProject(projectToEdit);
        else if (actionToRun === "new-estimate") startNewProject();
      }

      document.getElementById("close-job").addEventListener("click", () => {
        const hasUnsavedChanges = getProjectSnapshot() !== savedRowsSnapshot;
        if (hasUnsavedChanges) {
          closeConfirmDialog.showModal();
          document.getElementById("save-and-close").focus();
          return;
        }
        returnToProjectList("Job closed.");
      });

      document.getElementById("cancel-close").addEventListener("click", () => {
        pendingProjectEditId = null;
        pendingProjectAction = null;
        closeConfirmDialog.close();
      });
      document.getElementById("discard-close").addEventListener("click", () => {
        closeConfirmDialog.close();
        returnToProjectList("Job closed without saving the unsaved changes.");
      });
      document.getElementById("save-and-close").addEventListener("click", () => {
        const lengthError = getLengthInputError();
        if (lengthError) {
          setStatus(lengthError, "warning");
          return;
        }
        const hookClassWarning = getHookClassWarning();
        if (hookClassWarning) {
          closeConfirmDialog.close();
          setStatus(hookClassWarning.message, "warning");
          showHookClassWarning(hookClassWarning, saveAndCloseProject);
          return;
        }
        saveAndCloseProject();
      });

      function saveAndCloseProject() {
        if (!persistRows()) return;
        const rows = serializeRows();
        setCommittedRows(rows);
        closeConfirmDialog.close();
        returnToProjectList("Job saved and closed.");
      }

      document.getElementById("cancel-hook-class-change").addEventListener("click", () => {
        hookClassWarningDialog.close();
        if (hookClassInputToReview?.isConnected) hookClassInputToReview.focus();
        hookClassInputToReview = null;
        pendingHookClassConfirmation = null;
      });
      document.getElementById("confirm-hook-class-change").addEventListener("click", () => {
        const confirmation = pendingHookClassConfirmation;
        if (!confirmation || !confirmation.clsInput.isConnected) {
          hookClassWarningDialog.close();
          pendingHookClassConfirmation = null;
          hookClassInputToReview = null;
          return;
        }
        confirmation.clsInput.value = confirmation.expectedClass;
        confirmation.clsInput.dispatchEvent(new Event("input", { bubbles: true }));
        hookClassWarningDialog.close();
        pendingHookClassConfirmation = null;
        hookClassInputToReview = null;
        confirmation.onConfirm();
      });

      function loadProjects() {
        const stored = localStorage.getItem(PROJECTS_STORAGE_KEY);
        if (!stored) return;
        const parsed = JSON.parse(stored);
        if (!Array.isArray(parsed)) throw new Error("Saved jobs have an unexpected format.");
        for (const project of parsed) {
          if (!project || typeof project !== "object" || Array.isArray(project)
            || typeof project.id !== "string" || typeof project.name !== "string"
            || typeof project.client !== "string"
            || !Array.isArray(project.rows)) {
            throw new Error("A saved job is invalid.");
          }
        }
        projects = parsed;
        renderSavedJobIds();
      }

  app.getProjectSnapshot = getProjectSnapshot;
  app.showProjectSetup = showProjectSetup;
  app.showProjectList = showProjectList;
  app.renderSavedJobIds = renderSavedJobIds;
  app.renderProjectsTable = renderProjectsTable;
  app.getSavedProjectStats = getSavedProjectStats;
  app.getProjectEstimateId = getProjectEstimateId;
  app.findProjectByEstimateId = findProjectByEstimateId;
  app.formatProjectBidDate = formatProjectBidDate;
  app.selectProject = selectProject;
  app.updateProjectSelectionActions = updateProjectSelectionActions;
  app.showProjectForm = showProjectForm;
  app.activateProjectTab = activateProjectTab;
  app.startNewProject = startNewProject;
  app.editProject = editProject;
  app.startCopyProject = startCopyProject;
  app.startRenameProject = startRenameProject;
  app.clearProjectDetailFields = clearProjectDetailFields;
  app.loadOriginalEstimateDetails = loadOriginalEstimateDetails;
  app.deleteProject = deleteProject;
  app.findProjectById = findProjectById;
  app.hasTakeoffRowData = hasTakeoffRowData;
  app.getCopyableProjectRows = getCopyableProjectRows;
  app.openGetEstimateProjectDialog = openGetEstimateProjectDialog;
  app.renderGetEstimateProjectResults = renderGetEstimateProjectResults;
  app.openGetEstimateLinesDialog = openGetEstimateLinesDialog;
  app.updateGetEstimateLineSelection = updateGetEstimateLineSelection;
  app.prepareEstimateLinesForImport = prepareEstimateLinesForImport;
  app.importSelectedEstimateLines = importSelectedEstimateLines;
  app.openProject = openProject;
  app.cancelProjectForm = cancelProjectForm;
  app.getProjectDetailsFromForm = getProjectDetailsFromForm;
  app.saveCurrentProject = saveCurrentProject;
  app.returnToProjectList = returnToProjectList;
  app.saveAndCloseProject = saveAndCloseProject;
  app.loadProjects = loadProjects;
})();
