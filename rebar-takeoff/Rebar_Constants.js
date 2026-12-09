(() => {
  "use strict";

  const app = window.RebarApp = window.RebarApp || {};

  const params = new URLSearchParams(window.location.search);
  const requestedStandard = params.get("standard");
  const STANDARD = requestedStandard === "india" ? "india" : "us";
  const requestedTheme = params.get("theme");
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = requestedTheme === "dark" ? "dark" : "light";
    window.addEventListener("storage", event => {
      if (event.key === "bw_theme") document.documentElement.dataset.theme = event.newValue === "dark" ? "dark" : "light";
    });
  }
  const IS_INDIA = STANDARD === "india";
  const STORAGE_SUFFIX = IS_INDIA ? "-india" : "";
  const STORAGE_KEY = `rebar-estimation-takeoff-v2${STORAGE_SUFFIX}`;
  const LEGACY_STORAGE_KEY = `rebar-estimation-takeoff-v1${STORAGE_SUFFIX}`;
  const PROJECTS_STORAGE_KEY = `rebar-estimation-projects-v1${STORAGE_SUFFIX}`;
  const ACTIVE_PROJECT_STORAGE_KEY = `rebar-estimation-active-project-v1${STORAGE_SUFFIX}`;

  const US_BAR_WEIGHTS = {
    "#3": 0.376, "#4": 0.668, "#5": 1.043, "#6": 1.502,
    "#7": 2.044, "#8": 2.670, "#9": 3.400, "#10": 4.303,
    "#11": 5.313, "#14": 7.650, "#18": 13.600
  };
  const INDIA_BAR_DIAMETERS = [6, 8, 10, 12, 16, 20, 25, 28, 32, 36, 40];
  const BAR_WEIGHTS = IS_INDIA
    ? Object.fromEntries(INDIA_BAR_DIAMETERS.map(diameter => [String(diameter), diameter * diameter / 162]))
    : US_BAR_WEIGHTS;

  const HOOK_90_LENGTH_INCHES = {
    "#3": 6, "#4": 8, "#5": 10, "#6": 12, "#7": 14, "#8": 16,
    "#9": 19, "#10": 22, "#11": 24, "#14": 31, "#18": 41
  };

  const HOOK_180_LENGTH_INCHES = {
    "#3": 5, "#4": 6, "#5": 7, "#6": 8, "#7": 10, "#8": 11,
    "#9": 15, "#10": 17, "#11": 19, "#14": 27, "#18": 36
  };

  const COLUMNS = [
    ["line", "Line"], ["function", "Function"], ["grd", "Grd"], ["qty", "Qty"],
    ["span", `Span (${IS_INDIA ? "mm" : "ft"})`], ["spcg", `Spcg (${IS_INDIA ? "mm" : "ft"})`],
    ["mult", "Mult"], ["size", IS_INDIA ? "Bar dia (mm)" : "Size (#)"], ["cls", "Cls"], ["placing", "Placing"],
    ...["L1", "L2", "L3", "L4", "L5"].map(field => [field, `${field} (${IS_INDIA ? "mm" : "ft"})`]),
    ["segment", "Segment"], ["subsegment", "Subsegment"],
    ["totalLength", IS_INDIA ? "Total length (mm)" : "Total length (ft)"],
    ["lbs", IS_INDIA ? "Weight (kg)" : "Weight (lb)"], ["action", "Actions"]
  ];

  const NUMERIC_FIELDS = new Set(["qty", "span", "spcg", "mult", "L1", "L2", "L3", "L4", "L5"]);

  const REPLACEABLE_COLUMNS = COLUMNS.filter(([field]) =>
    !["line", "totalLength", "lbs", "action"].includes(field)
  );

  const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const weightFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  function formatNumber(value, digits = 2) {
    if (!Number.isFinite(value) || value <= 0) return "";
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
  }

  function makeInput(name, value, label, type = "text") {
    const input = document.createElement("input");
    input.type = type;
    input.setAttribute("aria-label", label);
    if (type === "number") {
      input.min = "0";
      input.step = "any";
      input.inputMode = "decimal";
    } else {
      input.maxLength = 80;
    }
    input.value = value ?? "";
    input.dataset.field = name;
    return input;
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

  // Shared state container
  app.state = app.state || {
    projects: [],
    activeProject: null,
    editingProjectId: null,
    copyingProjectId: null,
    copySourceProjectId: null,
    renameSourceProjectId: null,
    renameProjectOnly: false,
    creatingNewProject: false,
    pendingProjectEditId: null,
    pendingProjectAction: null,
    selectedProjectId: null,
    getEstimateSourceProjectId: null,
    copiedRow: null,
    selectedRow: null,
    pendingInsertedRow: null,
    committedRows: [],
    savedRowsSnapshot: "[]",
    undoHistory: [],
    redoHistory: [],
    historySnapshot: "[]",
    historyCaptureTimer: undefined,
    projectSegments: [],
    selectedSegmentId: null,
    rowSequence: 0,
    hookClassInputToReview: null,
    pendingHookClassConfirmation: null
  };

  // Define reactive accessors on app
  for (const key of Object.keys(app.state)) {
    if (!(key in app)) {
      Object.defineProperty(app, key, {
        get() { return app.state[key]; },
        set(value) { app.state[key] = value; },
        configurable: true,
        enumerable: true
      });
    }
  }

  app.STORAGE_KEY = STORAGE_KEY;
  app.LEGACY_STORAGE_KEY = LEGACY_STORAGE_KEY;
  app.PROJECTS_STORAGE_KEY = PROJECTS_STORAGE_KEY;
  app.ACTIVE_PROJECT_STORAGE_KEY = ACTIVE_PROJECT_STORAGE_KEY;
  app.BAR_WEIGHTS = BAR_WEIGHTS;
  app.STANDARD = STANDARD;
  app.IS_INDIA = IS_INDIA;
  app.LENGTH_UNIT = IS_INDIA ? "mm" : "ft";
  app.WEIGHT_UNIT = IS_INDIA ? "kg" : "lb";
  app.MASS_UNIT = IS_INDIA ? "kg" : "lb";
  app.WEIGHT_PER_LENGTH_UNIT = IS_INDIA ? "kg/m" : "lb/ft";
  app.TONNE_DIVISOR = IS_INDIA ? 1000 : 2000;
  app.TONNE_LABEL = IS_INDIA ? "tonnes" : "tons";
  app.HOOK_90_LENGTH_INCHES = HOOK_90_LENGTH_INCHES;
  app.HOOK_180_LENGTH_INCHES = HOOK_180_LENGTH_INCHES;
  app.COLUMNS = COLUMNS;
  app.NUMERIC_FIELDS = NUMERIC_FIELDS;
  app.REPLACEABLE_COLUMNS = REPLACEABLE_COLUMNS;
  app.numberFormat = numberFormat;
  app.weightFormat = weightFormat;
  app.formatNumber = formatNumber;
  app.makeInput = makeInput;
  app.normalizeSavedValue = normalizeSavedValue;
  app.initializeStandardUi = function initializeStandardUi() {
    const body = document.body;
    body.classList.add(IS_INDIA ? "standard-india" : "standard-us");
    body.classList.toggle("rebar-embedded", params.get("embedded") === "1");
    const login = document.getElementById("login-screen");
    if (login) login.hidden = true;
    const hookMenu = document.getElementById("hook-values-menu-item");
    if (hookMenu) hookMenu.hidden = IS_INDIA;
    const unit = document.querySelector(".stats .stat-unit");
    if (unit) unit.textContent = app.WEIGHT_UNIT;
    const headers = document.querySelectorAll(".takeoff-table thead tr:first-child th");
    if (headers[4]) headers[4].textContent = IS_INDIA ? "Span (mm)" : "Span (ft)";
    if (headers[5]) headers[5].textContent = IS_INDIA ? "Spcg (mm)" : "Spcg (ft)";
    if (headers[7]) headers[7].textContent = IS_INDIA ? "Bar dia (mm)" : "Size (#)";
    if (headers[17]) headers[17].textContent = IS_INDIA ? "Total length (mm)" : "Total length (ft)";
    if (headers[18]) headers[18].textContent = IS_INDIA ? "Weight (kg)" : "Lbs";
    const filterWeights = document.querySelectorAll('[data-column-filter="lbs"]');
    for (const filter of filterWeights) filter.setAttribute("aria-label", `Filter weight in ${app.WEIGHT_UNIT}`);
    const sizeOptions = document.getElementById("size-options");
    if (sizeOptions && IS_INDIA) {
      sizeOptions.replaceChildren(...INDIA_BAR_DIAMETERS.map(diameter => {
        const option = document.createElement("option");
        option.value = String(diameter);
        return option;
      }));
    }
    const summaryHeading = document.querySelector("#size-summary")?.closest("table")?.querySelector("thead th:last-child");
    if (summaryHeading) summaryHeading.textContent = `Weight (${app.WEIGHT_UNIT})`;
    const summarySizeHeading = document.querySelector("#size-summary")?.closest("table")?.querySelector("thead th:first-child");
    if (summarySizeHeading) summarySizeHeading.textContent = IS_INDIA ? "Bar dia (mm)" : "Bar size";
    const projectWeightHeading = Array.from(document.querySelectorAll(".projects-table th"))
      .find(heading => heading.textContent.trim() === "Total Tons");
    if (projectWeightHeading) projectWeightHeading.textContent = IS_INDIA ? "Total Tonnes" : "Total Tons";
    const standardBanner = document.createElement("p");
    standardBanner.className = "standard-banner";
    standardBanner.textContent = IS_INDIA
      ? "Indian metric mode · nominal diameters · d²/162 kg/m · lengths in mm · enter hook/bend lengths manually"
      : "US imperial mode · lengths in ft · weight in lb · existing ACI hook values";
    const page = document.querySelector("main.page");
    if (page) page.prepend(standardBanner);
  };
})();
