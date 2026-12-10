/* Buildwise — browser UI and deterministic estimate calculations. */
(() => {
  "use strict";
  const $ = (s, root = document) => root.querySelector(s);
  const root = $("#viewRoot");
  const shell = $(".app-shell");
  const sidebar = $("#sidebar");
  const sidebarToggle = $("#menuToggle");
  const themeToggle = $("#themeToggle");
  const themeGlyph = $("#themeGlyph");
  const authControls = $("#authControls");
  const authPassword = $("#authPassword");
  const authPasswordToggle = $("#authPasswordToggle");
  const cfg = window.BUILDWISE_CONFIG || {};
  const tools = [
    { id: "steel", title: "Rebar weight", icon: "⌁", desc: "Estimate theoretical steel weight by diameter, length and bar count." },
    { id: "concrete", title: "Concrete quantity", icon: "▰", desc: "Find geometric volume and an optional order quantity with waste." },
    { id: "brick", title: "Brick estimator", icon: "▦", desc: "Estimate masonry units with mortar joints and a waste allowance." },
    { id: "plaster", title: "Plaster materials", icon: "▤", desc: "Estimate cement and sand from area, thickness and mix ratio." },
    { id: "paint", title: "Painting quantity", icon: "◒", desc: "Calculate paint needed by surface area, coverage and coats." },
    { id: "boq", title: "BOQ Generator", icon: "▥", desc: "Build a sectioned BOQ with wastage, material and labour rates, and live estimate totals." },
    { id: "cost", title: "Cost Estimator", icon: "₹", desc: "Estimate construction cost from quantities and your quoted rates." },
    { id: "bbs", title: "Bar bending schedule", icon: "⌗", desc: "Prepare editable bar marks, cutting lengths and theoretical weights." },
    { id: "drawing", title: "PDF drawing measure", icon: "▧", desc: "View a local PDF and measure calibrated lengths or areas." }
  ];
  const toolViews = new Set(["assistant", "analyzer", "bbs", "drawing"]);
  const launchParams = new URLSearchParams(window.location.search);
  const launchTool = launchParams.get("tool");
  const siteTitle = document.title;
  let supabase = null, user = null, premium = false, registrationDraft = null, recoveryDraft = null;
  let accountProfile = null;
  let authFlowResumePromise = null, recoveryStage = "";
  let activeView = "home", activeTool = "steel", lastResult = null, lastAiReport = null, bbsDraft = null, bbsStandard = null, boqState = null;
  let recentCalculation = null;
  let linkedResultDate = launchParams.get("result");
  let requestedResult = false;
  const calculationChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("buildwise-calculations") : null;
  let quotaStatus = null;
  const measurement = { pdf: null, page: 1, zoom: 1, pageScales: {}, knownScale: null, mode: "", points: [], result: "" };
  const fmt = (n, digits = 2) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: digits });
  const money = n => "₹" + fmt(n, 2);
  function localUsageCount() {
    const today = new Date().toISOString().slice(0,10);
    if (localStorage.getItem("bw_calc_date") !== today) {
      localStorage.setItem("bw_calc_date",today);
      localStorage.setItem("bw_calc_count","0");
    }
    return Number(localStorage.getItem("bw_calc_count") || 0);
  }
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = msg => {
    clearTimeout(toast.timer);
    const dialog = $("#modal");
    const el = dialog.open ? $("#modalToast") : $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    el.hidden = false;
    if (dialog.open) return;
    toast.timer = setTimeout(() => {
      el.classList.remove("show");
      el.hidden = true;
    }, 2800);
  };
  const gateMarkup = (what = "this feature") => `<div class="gate-card"><div class="gate-symbol">✦</div><h3>Premium entitlement required</h3><p>${esc(what)} is available to signed-in accounts with a verified Premium entitlement. New subscriptions are not available in this release.</p><button class="button button-primary" data-action="upgrade">View plan proposals <span>→</span></button><div class="notice">Access is checked against your Supabase account. Client-side settings cannot grant access.</div></div>`;

  function setLoginFeedback(message, state = "") {
    const feedback = $("#authFeedback");
    feedback.dataset.state = state;
    feedback.textContent = message;
  }
  function setPasswordVisibility(visible) {
    authPassword.type = visible ? "text" : "password";
    authPasswordToggle.setAttribute("aria-pressed", String(visible));
    authPasswordToggle.title = visible ? "Hide password" : "Show password";
  }
  function updateAuthGate() {
    const metadata = user?.user_metadata || {};
    const pendingRegistration = ["email_pending", "password"].includes(metadata.buildwise_registration_status);
    const pendingPasswordReset = ["phone", "password"].includes(metadata.buildwise_password_reset_status);
    const required = !user || Boolean(registrationDraft) || Boolean(recoveryDraft) || pendingRegistration || pendingPasswordReset;
    document.body.classList.toggle("auth-required", required);
    $("#skipLink").href = required ? "#loginMain" : "#main";
    const closeButton = $(".modal-head [data-action='close-modal']");
    if (closeButton) closeButton.hidden = required && Boolean(user);
    if (!required && linkedResultDate && !requestedResult) {
      requestedResult = true;
      calculationChannel?.postMessage({ userId: user.id, requestedDate: linkedResultDate });
    }
    return required;
  }
  function initializeBackend() {
    updateAccount();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      setLoginFeedback("Connect Supabase in config.js to enable sign-in.");
      return;
    }
    if (!window.supabase?.createClient) {
      setLoginFeedback("Could not load the sign-in service. Refresh the page to try again.", "error");
      return;
    }
    try {
      supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    } catch (error) {
      setLoginFeedback(`Could not start sign-in: ${error.message}`, "error");
      return;
    }
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      user = data.session?.user || null;
      setLoginFeedback("");
      updateAuthGate();
      void refreshAccount();
      updateAccount();
      render();
      if (user) void resumeAuthFlow();
    }).catch(error => {
      setLoginFeedback(`Could not check your sign-in session: ${error.message}`, "error");
    }).finally(() => { authControls.disabled = false; });
    supabase.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user || null;
      const accountChanged = user?.id !== nextUser?.id;
      if (accountChanged) {
        premium = false;
        lastResult = null;
        recentCalculation = null;
      }
      user = nextUser;
      updateAccount();
      if (event === "SIGNED_OUT") {
        registrationDraft = null;
        recoveryDraft = null;
        recoveryStage = "";
        setLoginFeedback("");
        $("#modal").close();
      }
      if (event === "PASSWORD_RECOVERY") {
        recoveryDraft = { email: user?.email || "", phone: "" };
        recoveryStage = "phone";
      }
      updateAuthGate();
      if (event === "SIGNED_OUT") $("#loginMain").focus();
      if (event === "PASSWORD_RECOVERY") {
        if (user) {
          const authUser = user;
          void supabase.auth.updateUser({
            data: { ...user.user_metadata, buildwise_password_reset_status: "phone" }
          }).then(({ data, error }) => {
            if (error) toast(`Could not save password-reset progress: ${error.message}`);
            else user = data.user || authUser;
          });
        }
        showRecoveryPhoneForm();
      }
      if (accountChanged || event === "SIGNED_OUT") render();
      if (user) {
        setTimeout(() => void refreshAccount(), 0);
        if (event === "SIGNED_IN") void resumeAuthFlow();
      }
    });
  }
  async function refreshAccount() {
    if (!user || !supabase) { premium = false; return; }
    const userId = user.id;
    const [{ data }, profile] = await Promise.all([
      supabase.from("entitlements").select("id,status,expires_at,plan_key").eq("user_id", userId).eq("status", "active").neq("plan_key","free").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("profiles").select("username").eq("user_id", userId).maybeSingle()
    ]);
    if (user?.id !== userId) return;
    if (!profile.error) accountProfile = { userId, username: profile.data?.username };
    const entitled = !!(data && (!data.expires_at || new Date(data.expires_at) > new Date()));
    const planChanged = premium !== entitled;
    premium = entitled;
    updateAccount();
    if (planChanged && ["home", "calculators", "tool", "history"].includes(activeView)) render();
  }
  function updateAccount() {
    const profileUsername = accountProfile?.userId === user?.id ? accountProfile?.username : null;
    $("#accountLabel").textContent = user ? (profileUsername || user.user_metadata?.username || "Signed in") : (cfg.supabaseUrl ? "Sign in to sync" : "Connect Supabase");
    $("#tierStatus").innerHTML = `<span class="status-dot" style="${premium ? "background:#dca93b" : ""}"></span> ${premium ? "Premium plan" : "Free plan"}`;
  }
  function updateSidebarToggle() {
    const mobile = window.matchMedia("(max-width: 760px)").matches;
    const expanded = mobile ? sidebar.classList.contains("open") : !shell.classList.contains("sidebar-hidden");
    const label = mobile
      ? expanded ? "Close navigation" : "Open navigation"
      : expanded ? "Hide sidebar" : "Show sidebar";
    sidebarToggle.setAttribute("aria-label", label);
    sidebarToggle.setAttribute("aria-expanded", String(expanded));
    sidebarToggle.title = label;
  }
  function applyTheme(theme, persist = false) {
    const selected = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = selected;
    const label = selected === "dark" ? "Enable light mode" : "Enable dark mode";
    themeGlyph.textContent = selected === "dark" ? "☀" : "☾";
    themeToggle.setAttribute("aria-label", label);
    themeToggle.title = label;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = selected === "dark" ? "#000000" : "#123c70";
    if (persist) {
      try {
        localStorage.setItem("bw_theme", selected);
      } catch (error) {
        toast(`Theme changed, but could not save the preference: ${error.message}`);
      }
    }
    const bbsFrame = root.querySelector(".bbs-takeoff-frame");
    if (bbsFrame) {
      try {
        if (bbsFrame.contentDocument?.documentElement) bbsFrame.contentDocument.documentElement.dataset.theme = selected;
      } catch (error) {
        toast(`Could not update the BBS theme: ${error.message}`);
      }
    }
  }
  function confirmBbsLeave() {
    const frame = root?.querySelector(".bbs-takeoff-frame");
    if (!frame) return true;
    try {
      const takeoff = frame.contentWindow?.RebarApp;
      if (!takeoff?.activeProject) return true;
      if (takeoff.getProjectSnapshot() === takeoff.savedRowsSnapshot) return true;
      return window.confirm("This takeoff has unsaved changes. Leave without saving?");
    } catch (error) {
      toast(`Could not check the BBS save status: ${error.message}`);
      return false;
    }
  }
  function setView(view, tool) {
    if (activeView === "bbs" && !confirmBbsLeave()) return;
    activeView = view;
    if (tool) activeTool = tool;
    if (view === "bbs") { bbsStandard = null; bbsDraft = null; }
    document.querySelectorAll(".nav-link").forEach(n => n.classList.toggle("active", n.dataset.view === view || (view === "tool" && n.dataset.view === "calculators")));
    const title = view === "tool" ? tools.find(t => t.id === activeTool)?.title : ({ home: "Dashboard", calculators: "Calculators", assistant: "AI Civil Assistant", analyzer: "AI Drawing Analyzer", bbs: "Bar bending schedule", drawing: "Drawing viewer", history: "Project history", upgrade: "Plans" }[view] || "Dashboard");
    $("#breadcrumbCurrent").textContent = title;
    document.title = view === "home" ? siteTitle : `${title} | Buildwise`;
    sidebar.classList.remove("open");
    updateSidebarToggle();
    render(); window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function pageHeading(kicker, title, description, actions = "") {
    return `<div class="page-heading"><div><div class="eyebrow">${kicker}</div><h1>${title}</h1><p>${description}</p></div><div class="heading-actions">${actions}</div></div>`;
  }
  function toolLinkAttributes(id, title, resultDate) {
    const params = new URLSearchParams({ tool: id });
    if (resultDate) params.set("result", resultDate);
    return `href="?${esc(params.toString())}" target="_blank" rel="noopener" aria-label="Open ${esc(title)} in a new tab"`;
  }
  function toolCards(list = tools) {
    return `<div class="tool-grid">${list.map(t => `<a class="tool-card" ${toolLinkAttributes(t.id, t.title)}><div class="tool-top"><span class="tool-icon" aria-hidden="true">${t.icon}</span><span class="tool-arrow" aria-hidden="true">↗</span></div><h3>${esc(t.title)} ${t.premium ? '<i class="premium-mini">PRO</i>' : ""}</h3><p>${esc(t.desc)}</p></a>`).join("")}</div>`;
  }
  function quickToolCard(tool, tone) {
    return `<a class="quick-tool-card ${tone}" ${toolLinkAttributes(tool.id, tool.title)}><div class="quick-tool-top"><span class="quick-tool-icon" aria-hidden="true">${tool.icon}</span><span class="quick-tool-arrow" aria-hidden="true">↗</span></div><h3>${esc(tool.title)}</h3><p>${esc(tool.desc)}</p><span class="quick-tool-open">Open tool</span></a>`;
  }
  function renderRecentCalculation() {
    const result = recentCalculation?.result || lastResult;
    const tool = tools.find(candidate => candidate.id === result?.toolId);
    if (!tool) return '<div class="dashboard-empty"><span class="dashboard-empty-icon">◷</span><strong>No calculations yet</strong><p>Your latest estimate will appear here after you calculate in a tool.</p></div>';
    return `<a class="dashboard-recent-row" ${toolLinkAttributes(tool.id, tool.title, result.date)}><span class="dashboard-mini-icon">${tool.icon}</span><span class="dashboard-recent-copy"><strong>${esc(tool.title)}</strong><small>${esc(result.label)} · ${new Date(result.date).toLocaleString("en-IN")}</small></span><strong class="dashboard-recent-value">${esc(result.value)}</strong><span class="dashboard-open-link">Open</span></a>`;
  }
  function publishCalculation(result, worksheet) {
    if (!user) return;
    recentCalculation = { result, worksheet };
    calculationChannel?.postMessage({ userId: user.id, calculation: recentCalculation });
  }
  calculationChannel?.addEventListener("message", ({ data }) => {
    if (!user || data?.userId !== user.id) return;
    if (data.requestedDate) {
      const calculation = recentCalculation || { result: lastResult, worksheet: boqState };
      if (data.requestedDate === calculation.result?.date) {
        calculationChannel.postMessage({ userId: user.id, calculation });
      }
      return;
    }
    const calculation = data.calculation;
    if (!calculation?.result) return;
    const { result, worksheet } = calculation;
    if (!recentCalculation || result.date >= recentCalculation.result.date) {
      recentCalculation = calculation;
      const dashboardList = $(".dashboard-list", root);
      if (dashboardList) dashboardList.innerHTML = renderRecentCalculation();
    }
    if (activeView !== "tool" || activeTool !== result.toolId || linkedResultDate !== result.date) return;
    linkedResultDate = null;
    lastResult = result;
    if (activeTool === "boq" && worksheet) {
      boqState = worksheet;
      render();
    } else {
      const output = $("#resultRoot");
      if (output) output.innerHTML = resultMarkup(result);
    }
  });
  function renderHome() {
    const count = localUsageCount();
    const featuredTools = [
      [tools.find(tool => tool.id === "drawing"), "tone-red"],
      [tools.find(tool => tool.id === "concrete"), "tone-blue"],
      [tools.find(tool => tool.id === "steel"), "tone-slate"],
      [tools.find(tool => tool.id === "brick"), "tone-orange"],
      [tools.find(tool => tool.id === "paint"), "tone-purple"]
    ];
    return `${pageHeading("BUILDWISE / WORKSPACE", "Site Tools Dashboard", "Smart tools to make on-site calculations and estimates faster.", '<button class="button button-outline button-small" data-action="open-calculators">⚙ Manage tools</button>')}
      <section class="dashboard-panel quick-tools-panel"><div class="dashboard-panel-head"><div><h2>Quick Tools</h2><p>Start a common quantity take-off or calculation</p></div><button class="text-button" data-action="open-calculators">View all tools <span>→</span></button></div><div class="quick-tools-grid">${featuredTools.map(([tool, tone]) => quickToolCard(tool, tone)).join("")}</div></section>
      <div class="dashboard-main-grid">
        <section class="dashboard-panel"><div class="dashboard-panel-head"><div><h2>Latest Calculation</h2><p>Most recent result in this session</p></div><span class="dashboard-live-tag"><i></i> Live</span></div><div class="dashboard-list">${renderRecentCalculation()}</div></section>
        <section class="dashboard-panel"><div class="dashboard-panel-head"><div><h2>Drawings &amp; AI</h2><p>Review drawings and get engineering help</p></div><span class="dashboard-panel-icon">✦</span></div><div class="dashboard-shortcut-list"><a class="dashboard-shortcut" data-view="analyzer" ${toolLinkAttributes("analyzer", "AI Drawing Analyzer")}><span class="dashboard-shortcut-icon shortcut-red">▧</span><span><strong>AI Drawing Analyzer</strong><small>Extract visible drawing details for review</small></span><b>↗</b></a><a class="dashboard-shortcut" data-view="assistant" ${toolLinkAttributes("assistant", "AI Civil Assistant")}><span class="dashboard-shortcut-icon shortcut-violet">✦</span><span><strong>AI Civil Assistant</strong><small>Ask a civil engineering question</small></span><b>↗</b></a><a class="dashboard-shortcut" ${toolLinkAttributes("drawing", "PDF Drawing Measure")}><span class="dashboard-shortcut-icon shortcut-blue">⌕</span><span><strong>PDF Drawing Measure</strong><small>Calibrate and measure a local PDF</small></span><b>↗</b></a></div></section>
      </div>
      <div class="dashboard-bottom-grid"><section class="dashboard-panel workflow-panel"><div class="dashboard-panel-head"><div><h2>Project Workflows</h2><p>Continue with a take-off, schedule or estimate</p></div><button class="text-button" data-action="open-calculators">View all <span>→</span></button></div><div class="workflow-grid"><a class="workflow-card workflow-blue" data-view="bbs" ${toolLinkAttributes("bbs", "Bar Bending Schedule")}><span>⌗</span><strong>Bar Bending Schedule</strong><small>Prepare a rebar take-off</small></a><a class="workflow-card workflow-green" ${toolLinkAttributes("boq", "Bill of Quantities")}><span>▤</span><strong>Bill of Quantities</strong><small>Build a priced BOQ</small></a><a class="workflow-card workflow-orange" ${toolLinkAttributes("cost", "Cost Estimator")}><span>₹</span><strong>Cost Estimator</strong><small>Estimate from quoted rates</small></a></div></section>
        <section class="dashboard-panel workspace-panel"><div class="dashboard-panel-head"><div><h2>Workspace Snapshot</h2><p>Your current Buildwise workspace</p></div></div><div class="workspace-stats"><div><span>PLAN</span><strong>${premium ? "PRO" : "FREE"}</strong><small>${premium ? "Premium access" : "Free tools available"}</small></div><div><span>CALCULATIONS TODAY</span><strong>${count}</strong><small>Recorded in this browser</small></div><div><span>PROJECT HISTORY</span><strong>${user ? "SYNCED" : "LOCAL"}</strong><small>${user ? "Account workspace" : "Sign in to sync history"}</small></div></div></section></div>
      ${!premium ? '<div class="ad-placeholder" aria-label="Advertisement placeholder">ADVERTISEMENT · YOUR AD COULD APPEAR HERE</div>' : ""}
      <div class="dashboard-disclaimer">Planning estimates only. Verify dimensions, material specifications, local rules and supplier rates with a qualified professional before construction.</div>`;
  }
  function renderCatalog() {
    return `${pageHeading("TOOLS / OVERVIEW", "Calculators", "Practical tools for quantities, costs and drawing take-offs.")}${toolCards()}${!premium ? '<div class="ad-placeholder">ADVERTISEMENT · NON-INTRUSIVE FREE-TIER PLACEMENT</div>' : ""}`;
  }
  const fields = {
    steel: [["diameter", "Bar diameter", "mm", 12], ["length", "Length per bar", "m", 12], ["quantity", "Number of bars", "bars", 10]],
    concrete: [["length", "Length", "m", 5], ["width", "Width", "m", 4], ["depth", "Depth / thickness", "m", .15], ["count", "Number of elements", "items", 1], ["waste", "Order allowance", "%", 5]],
    brick: [["wallLength", "Wall length", "m", 5], ["wallHeight", "Wall height", "m", 3], ["openingArea", "Openings to deduct", "m²", 0], ["thickness", "Wall thickness", "mm", 115], ["brickLength", "Brick length", "mm", 190], ["brickHeight", "Brick height", "mm", 90], ["brickWidth", "Brick width", "mm", 90], ["joint", "Mortar joint", "mm", 10], ["waste", "Breakage allowance", "%", 5]],
    plaster: [["area", "Net plaster area", "m²", 50], ["thickness", "Plaster thickness", "mm", 12], ["dryFactor", "Dry-volume factor", "×", 1.33], ["cementParts", "Cement parts", "parts", 1], ["sandParts", "Sand parts", "parts", 4]],
    paint: [["area", "Paintable area", "m²", 50], ["openings", "Area to deduct", "m²", 0], ["coverage", "Coverage per litre per coat", "m²/L", 10], ["coats", "Number of coats", "coats", 2], ["waste", "Wastage allowance", "%", 5]]
  };
  function fieldMarkup([name, label, unit, value]) {
    const step = ["quantity","count","coats"].includes(name) ? "1" : "any";
    return `<div class="field"><label for="f-${name}">${label} <span class="muted">(${unit})</span></label><input id="f-${name}" name="${name}" type="number" step="${step}" min="0" value="${value}" required inputmode="decimal"><div class="help">Editable starting assumption: ${value} ${unit}. Replace with measured project values.</div></div>`;
  }
  function costMarkup() {
    const rows = [
      ["Earthwork excavation", 10, 0],
      ["PCC / concrete", 2, 0],
      ["Masonry", 100, 0]
    ];
    return `<div class="panel"><div class="panel-title"><span class="tool-icon">₹</span><div><h2>Estimate line items</h2><p>Enter your own project quantities and quoted rates. Rates start at ₹0; no market price is supplied.</p></div></div><div class="table-wrap"><table id="costTable"><thead><tr><th>WORK ITEM</th><th>QTY</th><th>UNIT</th><th>RATE (₹)</th><th></th></tr></thead><tbody>${rows.map(costRow).join("")}</tbody></table></div><div class="toolbar"><button class="button button-outline button-small" data-action="add-cost-row">＋ Add item</button></div><div class="field-grid" style="margin-top:13px"><div class="field"><label for="contingency">Contingency (%)</label><input id="contingency" type="number" min="0" max="100" step="any" value="0"></div><div class="field"><label for="tax">Tax (%)</label><input id="tax" type="number" min="0" max="100" step="any" value="0"></div></div><div class="form-actions"><button class="button button-primary" data-action="calculate-cost">Calculate estimate <span>→</span></button></div></div>`;
  }
  const boqDraftKey = "bw_boq_draft";
  function defaultBoqState() {
    return {
      projectName: "Industrial Warehouse Expansion",
      jobNumber: "JOB-2024-004",
      overheadPercent: 12,
      taxPercent: 0,
      sections: [
        { id: "earthwork", name: "Excavation and Earthwork", items: [
          { description: "Site clearance, removing vegetation, topsoil and debris, depth not exceeding 150mm", qty: 2460, wastePercent: 0, unit: "m²", notes: "", materialRate: null, laborRate: null },
          { description: "Excavating to reduce levels, maximum depth not exceeding 0.50m, disposal off site", qty: 480, wastePercent: 0, unit: "m³", notes: "", materialRate: null, laborRate: null },
          { description: "Hardcore filling, imported MOT Type 1, thickness 300mm, compacted in layers", qty: 720, wastePercent: 5, unit: "m³", notes: "", materialRate: null, laborRate: null }
        ] },
        { id: "concrete", name: "Concrete Work", items: [
          { description: "Blinding concrete, thickness 75mm, C10 mix, poured on prepared ground", qty: 2400, wastePercent: 5, unit: "m²", notes: "", materialRate: null, laborRate: null },
          { description: "In situ concrete in strip footings, C30/37 mix, thickness 450mm, reinforced", qty: 65, wastePercent: 5, unit: "m³", notes: "", materialRate: null, laborRate: null },
          { description: "Floor joints, formed joints with dowel bars at 300mm centres", qty: 420, wastePercent: 0, unit: "m", notes: "", materialRate: null, laborRate: null }
        ] },
        { id: "steelwork", name: "Structural / Carcassing Metalwork", items: [
          { description: "Structural steel portal frame columns, grade S355, 305x305 UC 137kg/m", qty: 8200, wastePercent: 0, unit: "kg", notes: "", materialRate: null, laborRate: null },
          { description: "Structural steel portal frame rafters, grade S355, 457x191 UB 82kg/m", qty: 12400, wastePercent: 0, unit: "kg", notes: "", materialRate: null, laborRate: null },
          { description: "Structural steel purlins, Zed section 200x65x20x2.0mm", qty: 6800, wastePercent: 0, unit: "kg", notes: "", materialRate: null, laborRate: null }
        ] }
      ]
    };
  }
  function boqNumericValue(value) {
    return value === null || value === undefined ? "" : esc(value);
  }
  function boqRow(row) {
    return `<tr class="boq-line"><td class="boq-row-number"><span class="boq-row-status" aria-hidden="true">●</span></td><td><textarea class="boq-input boq-description" aria-label="Description" rows="2">${esc(row.description)}</textarea></td><td><input class="boq-input boq-qty" aria-label="Quantity" type="number" min="0" step="any" value="${boqNumericValue(row.qty)}"></td><td><input class="boq-input boq-waste" aria-label="Waste percentage" type="number" min="0" max="100" step="any" value="${boqNumericValue(row.wastePercent)}"></td><td class="boq-adjusted">—</td><td><input class="boq-input boq-unit" aria-label="Unit" value="${esc(row.unit)}"></td><td><input class="boq-input boq-notes" aria-label="Notes" value="${esc(row.notes || "")}"></td><td><input class="boq-input boq-material-rate" aria-label="Material unit rate in rupees" type="number" min="0" step="any" value="${boqNumericValue(row.materialRate)}"></td><td class="boq-material-total">—</td><td><input class="boq-input boq-labor-rate" aria-label="Labour unit rate in rupees" type="number" min="0" step="any" value="${boqNumericValue(row.laborRate)}"></td><td class="boq-labor-total">—</td><td class="boq-item-total">—</td><td><button class="text-button boq-remove" data-action="remove-boq-row" aria-label="Remove item">×</button></td></tr>`;
  }
  function boqSectionMarkup(section, sectionNumber = 1) {
    const collapsed = Boolean(section.collapsed);
    const sectionAction = collapsed ? "Expand" : "Collapse";
    return `<tbody class="${collapsed ? "boq-collapsed" : ""}" data-boq-section="${esc(section.id)}"><tr class="boq-section-row"><td colspan="13"><div class="boq-section-heading"><div class="boq-section-title"><button class="boq-collapse" type="button" data-action="toggle-boq-section" aria-expanded="${!collapsed}" aria-label="${sectionAction} ${esc(section.name)}"><span class="boq-chevron" aria-hidden="true">${collapsed ? "›" : "⌄"}</span></button><span class="boq-section-number">${sectionNumber}</span><input class="boq-input boq-section-name" aria-label="Section name" value="${esc(section.name)}"><span class="boq-section-count">(${section.items.length} items)</span></div><div class="boq-rate-actions"><button class="boq-apply-material" data-action="apply-boq-material" data-section-id="${esc(section.id)}">▣ Apply Mat Rate</button><button class="boq-apply-labor" data-action="apply-boq-labor" data-section-id="${esc(section.id)}">▣ Apply Lab Rate</button><strong class="boq-section-total">₹0.00</strong></div></div></td></tr>${section.items.map(row => boqRow(row)).join("")}</tbody>`;
  }
  function boqMarkup() {
    if (!boqState) boqState = defaultBoqState();
    const rowCount = boqState.sections.reduce((sum, section) => sum + section.items.length, 0);
    return `${pageHeading("PROJECT / ESTIMATE", "Bill of Quantities", "Edit measured work items, apply project rates and review the estimate.", '<button class="button button-outline button-small" data-action="open-calculators">← All tools</button>')}<section class="boq-workspace" aria-label="Bill of quantities">
      <div class="boq-project-toolbar"><div class="boq-project-fields"><label>Project name<input class="boq-input" id="boqProjectName" value="${esc(boqState.projectName)}"></label><label>Job number<input class="boq-input" id="boqJobNumber" value="${esc(boqState.jobNumber)}"></label><span class="boq-sample-badge">● Editable estimate</span></div><div class="boq-toolbar-actions"><button class="button button-outline button-small" data-action="sample-boq">♧ Sample Data</button><button class="button button-outline button-small" data-action="reload-boq">↻ Reload</button><button class="button button-outline button-small" data-action="export-excel">Excel</button><button class="button button-outline button-small" data-action="export-pdf">PDF</button><button class="button button-primary button-small" data-action="save-boq">Save</button></div></div>
      <div class="boq-summary"><div class="boq-progress-block"><span class="boq-summary-label">PRICING PROGRESS</span><div class="boq-progress-line"><div class="boq-progress-track"><span id="boqProgressBar"></span></div><strong id="boqProgressText">0/${rowCount} items priced</strong></div><span class="boq-summary-hint">Enter both unit rates to mark a line as priced.</span></div><div class="boq-summary-metric"><span>Materials</span><strong id="boqMaterialsTotal">₹0.00</strong></div><div class="boq-summary-metric"><span>Labour</span><strong id="boqLaborTotal">₹0.00</strong></div><div class="boq-summary-metric boq-subtotal"><span>Subtotal</span><strong id="boqSubtotal">₹0.00</strong></div>
        <div class="boq-adjustment-fields"><label>Profit &amp; overhead %<input class="boq-input" id="boqOverhead" type="number" min="0" max="100" step="any" value="${boqNumericValue(boqState.overheadPercent)}"></label><strong id="boqOverheadAmount">₹0.00</strong><label class="boq-tax-label"><input class="boq-input" id="boqTaxEnabled" type="checkbox" ${boqState.taxPercent > 0 ? "checked" : ""}> Tax / GST %</label><input class="boq-input boq-tax-input" id="boqTaxPercent" aria-label="Tax or GST percentage" type="number" min="0" max="100" step="any" value="${boqNumericValue(boqState.taxPercent)}"><strong id="boqTaxAmount">₹0.00</strong><span class="boq-grand-label">Grand Total</span><strong class="boq-grand-total" id="boqGrandTotal">₹0.00</strong></div>
      </div>
      <div class="boq-table-wrap"><table class="boq-table" id="boqTable"><thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Waste %</th><th>Qty w/Waste</th><th>Unit</th><th>Notes</th><th class="boq-material-head">Unit Mat ₹</th><th>Total Mat</th><th class="boq-labor-head">Unit Lab ₹</th><th>Total Lab</th><th class="boq-item-head">Item Total</th><th></th></tr></thead>${boqState.sections.map((section, index) => boqSectionMarkup(section, index + 1)).join("")}</table></div>
      <div class="boq-table-actions"><button class="button button-outline button-small" data-action="add-boq-section">＋ Add section</button><button class="button button-outline button-small" data-action="add-boq-row">＋ Add item</button><button class="button button-primary button-small" data-action="calculate-boq">Update BOQ totals <span>→</span></button><span id="boqValidation" class="boq-validation" role="status" aria-live="polite"></span></div>
      <div class="boq-disclaimer">Quantities and rates are user-entered estimates. Blank rates are treated as ₹0 until supplied; verify all measurements, specifications, taxes and quotations before procurement or construction.</div>
    </section>`;
  }
  function readBoqState() {
    const sections = Array.from($("#boqTable").querySelectorAll("tbody[data-boq-section]"), body => ({
      id: body.dataset.boqSection,
      name: $(".boq-section-name", body).value.trim(),
      collapsed: body.classList.contains("boq-collapsed"),
      items: Array.from(body.querySelectorAll("tr.boq-line"), row => {
        const number = selector => {
          const value = $(selector, row).value.trim();
          return value === "" ? NaN : Number(value);
        };
        const optionalRate = selector => {
          const value = $(selector, row).value.trim();
          return value === "" ? null : Number(value);
        };
        return {
          description: $(".boq-description", row).value,
          qty: number(".boq-qty"),
          wastePercent: number(".boq-waste"),
          unit: $(".boq-unit", row).value,
          notes: $(".boq-notes", row).value,
          materialRate: optionalRate(".boq-material-rate"),
          laborRate: optionalRate(".boq-labor-rate")
        };
      })
    }));
    const numeric = selector => {
      const value = $(selector).value.trim();
      return value === "" ? NaN : Number(value);
    };
    return {
      projectName: $("#boqProjectName").value.trim(),
      jobNumber: $("#boqJobNumber").value.trim(),
      overheadPercent: numeric("#boqOverhead"),
      taxPercent: $("#boqTaxEnabled").checked ? numeric("#boqTaxPercent") : 0,
      sections
    };
  }
  function updateBoqTotals() {
    const state = readBoqState();
    boqState = state;
    const validation = $("#boqValidation");
    try {
      if (!state.projectName || !state.jobNumber) throw new Error("Enter a project name and job number.");
      const result = window.BuildwiseDomain.computeBoq(state.sections, state.overheadPercent, state.taxPercent);
      $("#boqProgressText").textContent = `${result.pricedItems}/${result.items.length} items priced`;
      $("#boqProgressBar").style.width = `${result.items.length ? result.pricedItems / result.items.length * 100 : 0}%`;
      $("#boqMaterialsTotal").textContent = money(result.materials);
      $("#boqLaborTotal").textContent = money(result.labor);
      $("#boqSubtotal").textContent = money(result.subtotal);
      $("#boqOverheadAmount").textContent = money(result.overheadAmount);
      $("#boqTaxAmount").textContent = money(result.taxAmount);
      $("#boqGrandTotal").textContent = money(result.grandTotal);
      let itemIndex = 0;
      state.sections.forEach(section => {
        const body = Array.from($("#boqTable").querySelectorAll("tbody[data-boq-section]")).find(candidate => candidate.dataset.boqSection === section.id);
        let sectionTotal = 0;
        section.items.forEach((_, localIndex) => {
          const item = result.items[itemIndex];
          const row = body.querySelectorAll("tr.boq-line")[localIndex];
          itemIndex++;
          sectionTotal += item.itemTotal;
          if (row) {
            $(".boq-adjusted", row).textContent = fmt(item.adjustedQty, 2);
            $(".boq-material-total", row).textContent = money(item.materialTotal);
            $(".boq-labor-total", row).textContent = money(item.laborTotal);
            $(".boq-item-total", row).textContent = money(item.itemTotal);
            row.classList.toggle("boq-unpriced", !item.priced);
          }
        });
        const header = $(".boq-section-heading", body);
        $(".boq-section-count", header).textContent = `(${section.items.length} items)`;
        $(".boq-section-total", header).textContent = money(sectionTotal);
        const collapseButton = $(".boq-collapse", header);
        const collapsed = body.classList.contains("boq-collapsed");
        collapseButton.setAttribute("aria-expanded", String(!collapsed));
        collapseButton.setAttribute("aria-label", `${collapsed ? "Expand" : "Collapse"} ${section.name}`);
        $(".boq-chevron", collapseButton).textContent = collapsed ? "›" : "⌄";
      });
      validation.textContent = "";
      lastResult = {
        toolId: "boq",
        date: new Date().toISOString(),
        inputs: { projectName: state.projectName, jobNumber: state.jobNumber, overheadPercent: state.overheadPercent, taxPercent: state.taxPercent, rows: result.items },
        label: "BOQ grand total",
        value: money(result.grandTotal),
        details: { Materials: money(result.materials), Labour: money(result.labor), Subtotal: money(result.subtotal), "Profit & overhead": `${fmt(state.overheadPercent)}% (${money(result.overheadAmount)})`, "Tax / GST": `${fmt(state.taxPercent)}% (${money(result.taxAmount)})`, "Items priced": `${result.pricedItems}/${result.items.length}` },
        formula: "Adjusted quantity = quantity × (1 + wastage%). Material and labour totals = adjusted quantity × their respective user-entered unit rates. Overhead is added to subtotal; tax is applied after overhead.",
        assumptions: "Quantities, rates, overhead and tax are user-entered planning estimates. No market rates or drawing-derived quantities are assumed."
      };
      return result;
    } catch (error) {
      validation.textContent = error.message;
      for (const id of ["boqMaterialsTotal", "boqLaborTotal", "boqSubtotal", "boqOverheadAmount", "boqTaxAmount", "boqGrandTotal"]) $(`#${id}`).textContent = "—";
      $("#boqProgressText").textContent = "Check item inputs";
      $("#boqProgressBar").style.width = "0%";
      lastResult = null;
      return null;
    }
  }
  function saveBoqDraft() {
    const result = updateBoqTotals();
    if (!result) return toast($("#boqValidation").textContent);
    try {
      localStorage.setItem(boqDraftKey, JSON.stringify(boqState));
      toast("BOQ saved in this browser.");
    } catch (error) {
      toast(`Could not save BOQ: ${error.message}`);
    }
  }
  function loadBoqDraft() {
    try {
      const saved = localStorage.getItem(boqDraftKey);
      if (!saved) return toast("No saved BOQ draft exists in this browser yet.");
      if (!window.confirm("Reload the saved BOQ and replace the current edits?")) return;
      const state = JSON.parse(saved);
      if (!state || typeof state.projectName !== "string" || typeof state.jobNumber !== "string" || !Array.isArray(state.sections)) throw new Error("Saved BOQ data has an invalid structure.");
      window.BuildwiseDomain.computeBoq(state.sections, state.overheadPercent, state.taxPercent);
      boqState = state;
      render();
      toast("Saved BOQ draft reloaded.");
    } catch (error) {
      toast(`Could not reload BOQ: ${error.message}`);
    }
  }
  function applyBoqRate(sectionId, selector, label) {
    const body = Array.from($("#boqTable").querySelectorAll("tbody[data-boq-section]")).find(section => section.dataset.boqSection === sectionId);
    if (!body) return toast("BOQ section could not be found.");
    const raw = window.prompt(`Enter ${label} rate (₹ per unit) to apply to all ${body.querySelectorAll("tr.boq-line").length} items in this section:`);
    if (raw === null) return;
    const rate = raw.trim() === "" ? NaN : Number(raw);
    if (!Number.isFinite(rate) || rate < 0) return toast("Enter a finite, non-negative rate.");
    body.querySelectorAll(selector).forEach(input => { input.value = String(rate); });
    updateBoqTotals();
  }
  function addBoqRow() {
    const sections = $("#boqTable").querySelectorAll("tbody[data-boq-section]");
    const body = sections[sections.length - 1];
    if (!body) return toast("Add a BOQ section before adding an item.");
    body.classList.remove("boq-collapsed");
    body.insertAdjacentHTML("beforeend", boqRow({ description: "Work item", qty: 0, wastePercent: 0, unit: "unit", notes: "", materialRate: null, laborRate: null }));
    updateBoqTotals();
  }
  function costRow(row = ["Work item", 1, "unit", 0]) {
    return `<tr><td><input aria-label="Work item" class="cost-name" value="${esc(row[0])}"></td><td><input aria-label="Quantity" class="cost-qty" type="number" min="0" step="any" value="${row[1]}"></td><td><input aria-label="Unit" class="cost-unit" value="${esc(row[2])}"></td><td><input aria-label="Rate rupees" class="cost-rate" type="number" min="0" step="any" value="${row[3]}"></td><td><button class="text-button" data-action="remove-cost-row" aria-label="Remove item">×</button></td></tr>`;
  }
  function renderCalculator(id) {
    const tool = tools.find(t => t.id === id);
    if (!tool) return renderCatalog();
    if (tool.premium && !premium) return `${pageHeading("PREMIUM TOOL", tool.title, tool.desc)}<div class="panel">${gateMarkup("Bar bending schedules")}</div>`;
    if (id === "boq") return boqMarkup();
    const result = id === "cost" ? costMarkup() : `<form class="panel" id="calcForm"><div class="panel-title"><span class="tool-icon">${tool.icon}</span><div><h2>Calculation inputs</h2><p>Use measured project dimensions. All values must be finite and non-negative.</p></div></div><div class="field-grid">${(fields[id] || []).map(fieldMarkup).join("")}</div><div class="form-actions"><button class="button button-outline" type="reset">Reset</button><button class="button button-primary" type="submit">Calculate <span>→</span></button></div></form>`;
    const limit=Number(cfg.freeCalculationsPerDay||10);
    const quota=`<div class="notice" id="quotaStatus">${premium?"Premium includes unlimited calculations.":`Free tier: up to ${quotaStatus?.limit||limit} basic calculations per UTC day.${quotaStatus?` Used today: ${quotaStatus.used}/${quotaStatus.limit}.`:supabase?" Usage is checked by Supabase when you calculate.":" Browser-only preview counter; configure Supabase for authoritative limits."}`}</div>`;
    return `${pageHeading(`TOOLS / ${esc(tool.title.toUpperCase())}`, tool.title, tool.desc, '<button class="button button-outline button-small" data-action="open-calculators">← All tools</button>')}${quota}<div class="calculator-layout">${result}<section class="panel"><div class="panel-title"><span class="tool-icon">◉</span><div><h2>Estimate result</h2><p>Calculation preview and assumptions</p></div></div><div id="resultRoot" aria-live="polite" aria-atomic="true">${lastResult?.toolId === id ? resultMarkup(lastResult) : '<div class="result-empty">Enter your dimensions and calculate to see an estimate here.</div>'}</div></section></div>${!premium ? '<div class="ad-placeholder">ADVERTISEMENT · SHOWN OUTSIDE CALCULATION INPUTS AND RESULTS</div>' : ""}<div class="notice"><strong>Estimate only.</strong> Results use the assumptions shown and are not structural design, code-compliance advice or verified supplier quotations. Have project-specific values checked by a qualified professional.</div>`;
  }
  function resultMarkup(r) {
    const rows = Object.entries(r.details || {}).map(([k, v]) => `<div class="result-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("");
    const saving = premium ? `<button class="button button-outline button-small" data-action="save-result">Save project</button>` : "";
    return `<div class="result-panel"><div class="result-hero"><span>${esc(r.label)}</span><strong>${esc(r.value)}</strong></div>${rows}<p class="formula-note"><strong>Method:</strong> ${esc(r.formula)}<br><strong>Assumptions:</strong> ${esc(r.assumptions)}<br>Calculated ${new Date(r.date).toLocaleString("en-IN")}</p><div class="result-actions"><button class="button button-outline button-small" data-action="print-result">Print</button><button class="button button-outline button-small" data-action="export-pdf">PDF report</button><button class="button button-outline button-small" data-action="export-excel">Excel</button>${saving}</div></div>`;
  }
  function validated(form) {
    const data = Object.fromEntries(new FormData(form).entries());
    for (const [k, v] of Object.entries(data)) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw new Error(`${k} must be a finite, non-negative number.`);
      data[k] = n;
    }
    return data;
  }
  function compute(id, x) {
    return window.BuildwiseDomain.compute(id, x);
  }
  async function checkUsage(toolId) {
    if (premium) return true;
    if (supabase) {
      const { data, error } = await supabase.functions.invoke("record-usage", { body: { calculator: toolId, anonymous_id: getAnonymousId() } });
      if (!error && data?.allowed === false) {
        quotaStatus={used:data.used,limit:data.limit,reset_at:data.reset_at};
        const status=$("#quotaStatus"); if(status) status.textContent=`Free usage limit reached: ${data.used}/${data.limit} today. Resets ${data.reset_at || "at next UTC day"}; Premium removes this limit.`;
        throw new Error(`Free calculation allowance reached. Try again after ${data.reset_at || "the quota window resets"}.`);
      }
      if (error) throw new Error("Could not verify free usage with the server. Please try again; quota checks are enforced by the service.");
      if (data?.allowed === true) {
        if(!data.premium) {
          quotaStatus={used:data.used,limit:data.limit,reset_at:data.reset_at};
          const status=$("#quotaStatus"); if(status) status.textContent=`Free calculations used today: ${data.used}/${data.limit}. Resets ${data.reset_at || "at next UTC day"}.`;
        }
        return true;
      }
      throw new Error("The usage service returned an invalid response. Please retry; the quota check failed closed.");
    }
    const count = localUsageCount();
    const limit = Number(cfg.freeCalculationsPerDay || 10);
    if (count >= limit) throw new Error(`You've used this browser's ${limit} free daily calculations. The allowance resets at the next UTC day.`);
    localStorage.setItem("bw_calc_count", String(count + 1));
    quotaStatus={used:count+1,limit};
    const status=$("#quotaStatus"); if(status) status.textContent=`Browser-only preview usage: ${count+1}/${limit} today. Configure Supabase for server-enforced quota.`;
    return true;
  }
  function getAnonymousId() {
    let id = localStorage.getItem("bw_anon_id");
    if (!id) { id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`; localStorage.setItem("bw_anon_id", id); }
    return id;
  }
  async function calculate(form) {
    const resultRoot=$("#resultRoot");
    const accountId = user?.id;
    if(resultRoot) resultRoot.innerHTML='<div class="result-empty">Calculating…</div>';
    try {
      const inputs = validated(form);
      const result = compute(activeTool, inputs);
      await checkUsage(activeTool);
      if (user?.id !== accountId || !resultRoot?.isConnected) return;
      result.inputs = inputs;
      lastResult = result;
      publishCalculation(result);
      $("#resultRoot").innerHTML = resultMarkup(result);
      toast("Estimate calculated. Review the assumptions before use.");
    } catch (e) {
      if(resultRoot) resultRoot.innerHTML=`<div class="notice" role="alert">${esc(e.message || "Calculation could not be completed.")}</div>`;
      toast(e.message || "Calculation could not be completed.");
    }
  }
  function renderBbs() {
    if (bbsDraft) return renderLegacyBbs();
    if (!bbsStandard) {
      return `${pageHeading("TOOLS / BBS", "Bar bending schedule", "Choose the measurement standard for this takeoff. You will be asked each time you open BBS.")}<section class="panel bbs-standard-picker"><h2>Select a standard</h2><p class="muted">The takeoff worksheet and its editing, project, export and report controls are available in either mode.</p><div class="bbs-standard-options"><button class="button button-primary" data-action="select-bbs-standard" data-standard="india">Indian standard <span>Metric · mm / kg</span></button><button class="button button-outline" data-action="select-bbs-standard" data-standard="us">US standard <span>Imperial · ft / lb · ACI hooks</span></button></div><p class="notice">Indian mode uses nominal metric bar diameters and theoretical weight d²/162 kg/m. Hook and bend lengths must be entered manually; no Indian code edition or hook-rule table is applied. Engineer verification is required.</p></section>`;
    }
    const standardName = bbsStandard === "india" ? "Indian metric" : "US imperial";
    return `<div class="bbs-workspace-heading"><button type="button" class="button button-outline button-small" data-action="choose-bbs-standard"><span aria-hidden="true">←</span> Back to standards</button><h1>${standardName} takeoff</h1></div><iframe class="bbs-takeoff-frame" title="${standardName} rebar takeoff worksheet" src="rebar-takeoff/Rebar_Estimation_Takeoff.html?embedded=1&amp;standard=${bbsStandard}&amp;theme=${document.documentElement.dataset.theme || "light"}&amp;v=3"></iframe>`;
  }
  function renderLegacyBbs() {
    const rows = bbsDraft?.bbs_items?.length
      ? bbsDraft.bbs_items.map(i => bbsRow(i.bar_mark,i.member_shape,i.diameter_mm,i.quantity,i.dimensions?.straight_length_mm || i.cutting_length_m*1000,i.dimensions?.editable_allowance_mm || 0)).join("")
      : `${bbsRow("B1","Footing bottom bar",12,20,1800,0)}${bbsRow("B2","Column main bar",16,8,3200,40)}`;
    const saveButton = premium ? '<button class="button button-outline button-small" data-action="save-bbs">Save to project</button>' : "";
    return `${pageHeading("TOOLS / BBS", "Bar bending schedule", "Enter bar dimensions and editable allowance. Review every cutting length before fabrication.", '<button class="button button-outline button-small" data-action="export-pdf">Export PDF</button><button class="button button-outline button-small" data-action="export-excel">Export Excel</button>')}<div class="panel"><div class="toolbar"><div class="field" style="width:190px"><label for="bbsTitle">Schedule title</label><input id="bbsTitle" value="${esc(bbsDraft?.title || "Foundation reinforcement")}"></div><button class="button button-outline button-small" data-action="add-bbs-row">＋ Add bar mark</button><button class="button button-primary button-small" data-action="calculate-bbs">Update schedule</button>${saveButton}</div><div class="notice">Illustrative draft rows only. Replace every sample value with approved project measurements; no bend/hook/lap rules are applied.</div><div class="table-wrap"><table id="bbsTable"><thead><tr><th>MARK</th><th>MEMBER / SHAPE</th><th>Ø (mm)</th><th>QTY</th><th>STRAIGHT LENGTH (mm)</th><th>ALLOWANCE (mm)</th><th>CUT LENGTH (m)</th><th>UNIT WT (kg)</th><th>TOTAL WT (kg)</th><th></th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th colspan="8" style="text-align:right">TOTAL STEEL WEIGHT</th><th id="bbsTotal">—</th><th></th></tr></tfoot></table></div><p class="formula-note">Cut length is the entered straight length plus the editable allowance. This basic MVP does not model shape-specific bends or certify code compliance. Confirm bend deductions, hooks, lap lengths and rule set with the project engineer.</p></div>`;
  }
  function bbsRow(mark = "B3", member = "Beam stirrup", diameter = 10, qty = 1, length = 1000, allowance = 0) {
    return `<tr><td><input class="bbs-mark" value="${esc(mark)}" aria-label="Bar mark"></td><td><input class="bbs-member" value="${esc(member)}" aria-label="Member or shape"></td><td><input class="bbs-dia" type="number" min="1" step="any" value="${diameter}" aria-label="Diameter millimetres"></td><td><input class="bbs-qty" type="number" min="1" step="1" value="${qty}" aria-label="Quantity"></td><td><input class="bbs-len" type="number" min="1" step="any" value="${length}" aria-label="Straight length millimetres"></td><td><input class="bbs-allow" type="number" min="0" step="any" value="${allowance}" aria-label="Allowance millimetres"></td><td class="bbs-cut">—</td><td class="bbs-unit">—</td><td class="bbs-total">—</td><td><button class="text-button" data-action="remove-bbs-row" aria-label="Remove bar row">×</button></td></tr>`;
  }
  function calculateBbs() {
    let sum = 0;
    for (const row of $("#bbsTable tbody").rows) {
      const d = Number($(".bbs-dia", row).value), qty = Number($(".bbs-qty", row).value), length = Number($(".bbs-len", row).value), extra = Number($(".bbs-allow", row).value);
      if (![d, qty, length, extra].every(Number.isFinite) || d <= 0 || qty <= 0 || !Number.isInteger(qty) || length <= 0 || extra < 0) throw new Error("Every BBS row needs a positive diameter, whole-number quantity and length; allowance must be non-negative.");
      const cutM = (length + extra) / 1000, unit = d * d / 162 * cutM, total = unit * qty;
      $(".bbs-cut", row).textContent = `${fmt(cutM, 3)} m`; $(".bbs-unit", row).textContent = `${fmt(unit, 3)}`; $(".bbs-total", row).textContent = `${fmt(total, 2)}`; sum += total;
    }
    $("#bbsTotal").textContent = `${fmt(sum, 2)} kg`;
    return sum;
  }
  function renderDrawing() {
    return `${pageHeading("TOOLS / DRAWING TAKE-OFF", "PDF drawing viewer", "Open a PDF locally, calibrate against a known dimension, then measure lengths or areas.")}<div class="drawing-layout"><section class="panel"><div class="panel-title"><span class="tool-icon">▧</span><div><h2>Drawing controls</h2><p>Your PDF is processed locally in this browser.</p></div></div><div class="field"><label for="pdfFile">Choose a PDF drawing</label><input id="pdfFile" type="file" accept="application/pdf,.pdf"><div class="help">Drawing pages are not uploaded or saved by this tool.</div></div><div class="toolbar"><button class="button button-outline button-small" data-action="prev-page">← Previous</button><span class="tier-pill" id="pageInfo">Page —</span><button class="button button-outline button-small" data-action="next-page">Next →</button></div><div class="toolbar"><button class="button button-outline button-small" data-action="zoom-out" aria-label="Zoom out">− Zoom</button><button class="button button-outline button-small" data-action="zoom-in" aria-label="Zoom in">＋ Zoom</button></div><div class="field"><label for="knownDistance">Known calibration length</label><input id="knownDistance" type="number" min="0.0001" step="any" placeholder="e.g. 5"><select id="measureUnit" aria-label="Measurement unit"><option value="m">metres (m)</option><option value="mm">millimetres (mm)</option><option value="ft">feet (ft)</option></select><div class="help">Choose “Calibrate” and click two ends of the known dimension on the drawing.</div></div><div class="toolbar"><button class="button button-primary button-small" data-action="calibrate">Calibrate</button><button class="button button-outline button-small" data-action="measure-line">Measure length</button><button class="button button-outline button-small" data-action="measure-area">Measure area</button></div><div id="measureStatus" class="notice">Uncalibrated — measurements are not available. Drawing scale, scan distortion and raster resolution affect accuracy.</div><div class="toolbar"><button class="button button-outline button-small" data-action="clear-measure">Clear drawing measurement</button></div><hr><h3 style="font:700 12px Manrope">Keyboard-accessible numeric entry</h3><p class="help">Enter a value directly; this is not measured from drawing pixels.</p><div class="field-grid"><div class="field"><label for="manualLength">Length (selected unit)</label><input id="manualLength" type="number" min="0" step="any"></div><div class="field"><label for="manualArea">Area (selected unit²)</label><input id="manualArea" type="number" min="0" step="any"></div></div><div class="toolbar"><button class="button button-outline button-small" data-action="manual-line">Record numeric length</button><button class="button button-outline button-small" data-action="manual-area">Record numeric area</button></div></section><section class="panel"><div class="drawing-stage" id="drawingStage"><div class="drawing-placeholder"><span class="tool-icon">▧</span><strong>Drawing preview</strong>Select a PDF file to render its first page here.</div></div><div class="notice">Measurements are approximate take-offs for planning, not surveyed dimensions. Calibrate each page independently and verify against original project documents.</div></section></div>`;
  }
  function renderAssistant() {
    return `${pageHeading("AI TOOLS / ASSISTANT", "AI Civil Assistant", "Sign in to ask a civil engineering question. Responses are informational and should be checked against project documents.")}<section class="panel"><form id="assistantForm"><div class="field"><label for="assistantQuestion">Your question</label><textarea id="assistantQuestion" rows="5" maxlength="4000" placeholder="Ask in English or Tamil, for example: What inputs are needed to estimate concrete volume?"></textarea><div class="help">Up to 4,000 characters. AI requests use a shared daily account allowance. Do not enter confidential project or personal information.</div></div><div class="form-actions"><button class="button button-primary" type="submit">Ask assistant <span>→</span></button></div></form><div id="assistantOutput" class="ai-output" role="status" aria-live="polite">Your answer will appear here.</div><div class="notice"><strong>Engineer verification required.</strong> AI responses can be inaccurate. They must not be used to approve structural safety, design, reinforcement or code compliance.</div></section>`;
  }
  function renderAnalyzer() {
    return `${pageHeading("AI TOOLS / DRAWING", "AI Drawing Analyzer", "Sign in and upload a PDF to extract visible drawing information for a quantity take-off.")}<div class="panel"><form id="analyzerForm"><div class="field"><label for="drawingAnalysisFile">PDF drawing</label><input id="drawingAnalysisFile" name="file" type="file" accept="application/pdf,.pdf" required><div class="help">PDFs up to 15 MB. The file is sent to the configured Buildwise API and Gemini for analysis; AI features share a daily account allowance. Do not upload sensitive drawings unless authorized.</div></div><div class="form-actions"><button class="button button-primary" type="submit">Analyze drawing <span>→</span></button></div></form><div id="analyzerOutput" class="ai-output" role="status" aria-live="polite">Upload a PDF to see legible dimensions and possible quantity inputs.</div><div class="notice"><strong>Engineer verification required.</strong> Check every value against the original drawing. The AI does not determine structural safety, approve designs or certify code compliance.</div></div>`;
  }
  function renderHistory() {
    if (!premium) return `${pageHeading("WORKSPACE / PREMIUM", "Project history", "Keep calculations and project notes in your account.")}<div class="panel">${gateMarkup("Project history and saved calculations")}</div>`;
    return `${pageHeading("WORKSPACE / PREMIUM", "Project history", "Your saved calculations, organized by project.", '<button class="button button-primary button-small" data-action="new-project">＋ New project</button>')}<div class="panel" id="historyRoot"><div class="result-empty">Loading your projects…</div></div>`;
  }
  function renderUpgrade() {
    const plans = [
      ["Free", "₹0", "always", "Basic calculators and limited AI usage"],
      ["Starter", "₹99", "per month", "Proposed tier; included benefits to be defined"],
      ["Professional", "₹299", "per month", "Proposed tier; included benefits to be defined"],
      ["Business", "₹799", "per month", "Proposed tier; included benefits to be defined"]
    ];
    return `${pageHeading("PLANS", "Plans for your workflow", "Subscriptions are planned for a later release phase.")}<div class="price-grid">${plans.map((p,i)=>`<article class="price-card ${i===2?"featured":""}"><h3>${p[0]}</h3><div class="price">${p[1]} <small>${p[2]}</small></div><p>${p[3]}</p><button class="button ${i===2?"button-primary":"button-outline"} button-small" type="button" disabled>${i===0?"Current plan":"Coming in Phase 5"}</button></article>`).join("")}</div><div class="panel" style="margin-top:16px"><h2 style="font:700 14px Manrope">Billing status</h2><p class="muted" style="font-size:11px;line-height:1.9">Razorpay integration will be enabled after plan entitlements and server-side billing are updated for these tiers. No checkout or payment is active in this release.</p><div class="notice">Prices are proposed and may change before launch. AI availability is subject to configured usage limits and provider costs.</div></div>`;
  }
  function render() {
    if (!root) return;
    shell.classList.toggle("bbs-workspace-open", activeView === "bbs" && Boolean(bbsStandard) && !bbsDraft);
    if (activeView === "home") root.innerHTML = renderHome();
    else if (activeView === "calculators") root.innerHTML = renderCatalog();
    else if (activeView === "tool") root.innerHTML = renderCalculator(activeTool);
    else if (activeView === "assistant") root.innerHTML = renderAssistant();
    else if (activeView === "analyzer") root.innerHTML = renderAnalyzer();
    else if (activeView === "bbs") root.innerHTML = renderBbs();
    else if (activeView === "drawing") { root.innerHTML = renderDrawing(); $("#measureStatus").setAttribute("role","status"); $("#measureStatus").setAttribute("aria-live","polite"); }
    else if (activeView === "history") { root.innerHTML = renderHistory(); if (premium) loadHistory(); }
    else if (activeView === "upgrade") root.innerHTML = renderUpgrade();
    if (activeView === "tool" && activeTool === "boq") updateBoqTotals();
  }
  function modal(content, title = "Your account") {
    const dialog = $("#modal");
    const feedback = $("#modalToast");
    clearTimeout(toast.timer);
    feedback.textContent = "";
    feedback.classList.remove("show");
    feedback.hidden = true;
    dialog.classList.remove("admin-dialog");
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = content;
    updateAuthGate();
    if (!dialog.open) dialog.showModal();
  }
  function ageFromBirthDate(value) {
    const [year, month, day] = value.split("-").map(Number);
    const now = new Date();
    let age = now.getFullYear() - year;
    if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age--;
    return age;
  }
  function normalizePhone(value) {
    let phone = value.trim().replace(/[\s()-]/g, "");
    if (/^\d{10}$/.test(phone)) phone = `+91${phone}`;
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error("Enter a valid mobile number with country code, such as +91 9876543210.");
    return phone;
  }
  function maskPhone(value) {
    const digits = value.replace(/\D/g, "");
    return `•••• ${digits.slice(-4)}`;
  }
  function clearAuthFlowQuery() {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("flow")) return;
    const route = new URLSearchParams();
    for (const key of ["tool", "result"]) {
      if (params.has(key)) route.set(key, params.get(key));
    }
    window.history.replaceState(null, document.title, route.size ? `?${route}` : window.location.pathname);
  }
  async function logActivity(eventType, context = {}) {
    if (!supabase || !user) return;
    const { error } = await supabase.rpc("log_user_activity", { p_event_type: eventType, p_context: context });
    if (error) toast(`Could not record account activity: ${error.message}`);
  }
  function showRegistrationForm() {
    registrationDraft = null;
    modal(`<form class="modal-form" id="registrationForm">
      <div class="field"><label for="registerName">Full name</label><input id="registerName" maxlength="120" required autocomplete="name"></div>
      <div class="field"><label for="registerDob">Date of birth</label><input id="registerDob" type="date" required></div>
      <div class="field"><label for="registerAge">Age</label><input id="registerAge" type="number" readonly aria-label="Age calculated from date of birth"></div>
      <div class="field"><label for="registerUsername">Username</label><input id="registerUsername" minlength="3" maxlength="30" pattern="[A-Za-z0-9_]{3,30}" required autocomplete="username"><div class="help">3–30 letters, numbers or underscores. Must be unique.</div></div>
      <div class="field"><label for="registerEmail">Gmail / email address</label><input id="registerEmail" type="email" required autocomplete="email"></div>
      <div class="field"><label for="registerPhone">Mobile number</label><input id="registerPhone" type="tel" required autocomplete="tel" placeholder="+91 9876543210"></div>
      <button class="button button-primary" type="submit">Send email confirmation link</button>
    </form><p class="modal-help">Click the confirmation link sent by email, then set and confirm your password. Workspace admins can view the mobile number you provide.</p>`, "Create your account");
  }
  function showRegistrationLinkSent(email) {
    modal(`<div class="notice">A confirmation email was sent to <strong>${esc(email)}</strong>. Open the link in that email on this device to continue registration.</div><p class="modal-help">After the link confirms your email, this page will ask you to set and confirm a password.</p>`, "Check your email");
  }
  function showPendingRegistrationLinkSent(email) {
    modal(`<div class="notice">If registration is still pending for <strong>${esc(email)}</strong>, a fresh confirmation link was sent. Use the details from the original registration. If the account is already complete, return to sign in.</div>`, "Check your email");
  }
  function showRegistrationPasswordForm() {
    const mobileField = registrationDraft?.mobileNumber ? "" : `<div class="field"><label for="registerConfirmedPhone">Re-enter your mobile number</label><input id="registerConfirmedPhone" type="tel" required autocomplete="tel" placeholder="+91 9876543210"></div>`;
    modal(`<form class="modal-form" id="registrationPasswordForm">
      ${mobileField}
      <div class="field"><label for="registerPassword">Password</label><input id="registerPassword" type="password" minlength="8" required autocomplete="new-password"></div>
      <div class="field"><label for="registerConfirmPassword">Confirm password</label><input id="registerConfirmPassword" type="password" minlength="8" required autocomplete="new-password"></div>
      <button class="button button-primary" type="submit">Complete registration</button>
    </form><p class="modal-help">Email verified. Choose a password of at least 8 characters. Your mobile number is not SMS-verified.</p>`, "Set your password");
  }
  async function beginRegistration() {
    const phone = normalizePhone($("#registerPhone").value);
    const birthDate = $("#registerDob").value;
    const age = ageFromBirthDate(birthDate);
    if (!Number.isInteger(age) || age < 0 || age > 130) throw new Error("Enter a valid date of birth.");
    const draft = {
      name: $("#registerName").value.trim(),
      birthDate,
      username: $("#registerUsername").value.trim(),
      email: $("#registerEmail").value.trim().toLowerCase(),
      mobileNumber: phone
    };
    if (!draft.name) throw new Error("Enter your full name.");
    const { data: available, error: usernameError } = await supabase.rpc("is_username_available", { p_username: draft.username });
    if (usernameError) throw new Error(`Could not check username availability: ${usernameError.message}`);
    if (available !== true) {
      if (!/^[A-Za-z0-9_]{3,30}$/.test(draft.username)) throw new Error("Username must be 3–30 letters, numbers or underscores.");
      throw new Error("That username already exists. Choose another username.");
    }
    const randomBytes = new Uint8Array(32);
    window.crypto.getRandomValues(randomBytes);
    const temporaryPassword = `${Array.from(randomBytes, byte => byte.toString(16).padStart(2, "0")).join("")}Aa1!`;
    const emailRedirectTo = `${window.location.origin}${window.location.pathname}?flow=register`;
    const { data, error } = await supabase.auth.signUp({
      email: draft.email,
      password: temporaryPassword,
      options: {
        emailRedirectTo,
        data: {
          name: draft.name,
          username: draft.username,
          birth_date: draft.birthDate,
          pending_mobile: draft.mobileNumber,
          buildwise_registration_status: "email_pending"
        }
      }
    });
    if (error) throw error;
    if (!data.user?.identities?.length) {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: draft.email,
        options: { emailRedirectTo }
      });
      if (resendError) throw resendError;
      showPendingRegistrationLinkSent(draft.email);
      return;
    }
    if (data.session) {
      await supabase.auth.signOut();
      throw new Error("Email confirmation is disabled. Enable it in Supabase Auth so registration can verify the email link.");
    }
    registrationDraft = draft;
    showRegistrationLinkSent(draft.email);
    toast("Email confirmation link sent.");
  }
  function registrationDraftFromUser(authUser) {
    const metadata = authUser?.user_metadata || {};
    if (!authUser?.email || !metadata.name || !metadata.username || !metadata.birth_date) return null;
    const pendingMobile = String(metadata.pending_mobile || "");
    return {
      name: metadata.name,
      birthDate: metadata.birth_date,
      username: metadata.username,
      email: authUser.email,
      mobileNumber: /^\+[1-9]\d{7,14}$/.test(pendingMobile) ? pendingMobile : ""
    };
  }
  async function resumeAuthFlow() {
    if (!user || !supabase || authFlowResumePromise) return authFlowResumePromise;
    authFlowResumePromise = (async () => {
      const metadata = user.user_metadata || {};
      const flow = new URLSearchParams(window.location.search).get("flow");
      const registrationStatus = metadata.buildwise_registration_status;
      if (registrationStatus === "email_pending" || registrationStatus === "password") {
        registrationDraft = registrationDraftFromUser(user);
        if (!registrationDraft) {
          toast("Registration information is incomplete. Contact support before retrying.");
          clearAuthFlowQuery();
          return;
        }
        showRegistrationPasswordForm();
        clearAuthFlowQuery();
        return;
      }
      const recoveryStatus = metadata.buildwise_password_reset_status;
      if (flow === "password-reset" || recoveryStatus === "phone" || recoveryStatus === "password") {
        recoveryDraft = { email: user.email || "", phone: "" };
        recoveryStage = recoveryStatus === "password" ? "password" : "phone";
        if (recoveryStatus !== "phone" && recoveryStatus !== "password") {
          const { data: updated, error } = await supabase.auth.updateUser({
            data: { ...metadata, buildwise_password_reset_status: "phone" }
          });
          if (error) toast(`Could not save password-reset progress: ${error.message}`);
          else user = updated.user || user;
        }
        if (recoveryStage === "password") showRecoveryPasswordForm();
        else showRecoveryPhoneForm();
        clearAuthFlowQuery();
      }
    })();
    try {
      await authFlowResumePromise;
    } catch (error) {
      toast(`Could not resume account verification: ${error.message}`);
    } finally {
      authFlowResumePromise = null;
    }
  }
  async function completeRegistration(password, confirmation) {
    if (!registrationDraft || !user) throw new Error("Registration expired. Sign in and start again.");
    if (password !== confirmation) throw new Error("Passwords do not match.");
    const mobileNumber = registrationDraft.mobileNumber || normalizePhone($("#registerConfirmedPhone").value);
    const { data: passwordUpdate, error: passwordError } = await supabase.auth.updateUser({ password });
    if (passwordError) throw passwordError;
    user = passwordUpdate.user || user;
    const { error: profileError } = await supabase.rpc("complete_buildwise_registration_with_mobile", {
      p_display_name: registrationDraft.name,
      p_username: registrationDraft.username,
      p_birth_date: registrationDraft.birthDate,
      p_mobile_number: mobileNumber
    });
    if (profileError) {
      if (profileError.code === "23505") throw new Error("That username already exists. Choose another username and restart registration.");
      throw new Error(`Could not save your profile: ${profileError.message}`);
    }
    const { data: completedUser, error: completionError } = await supabase.auth.updateUser({
      data: {
        ...user.user_metadata,
        pending_mobile: null,
        pending_mobile_last4: null,
        buildwise_registration_status: "complete"
      }
    });
    if (completionError) throw completionError;
    user = completedUser.user || user;
    await logActivity("account_registered", { channels_verified: 1 });
    registrationDraft = null;
    clearAuthFlowQuery();
    modal(`<div class="notice">Your account is ready. Your email is verified; your mobile number is not SMS-verified.</div><button class="button button-primary" type="button" data-action="close-modal">Done</button>`, "Registration complete");
    toast("Registration complete.");
  }
  function showRecoveryForm() {
    recoveryDraft = null;
    recoveryStage = "";
    modal(`<form class="modal-form" id="recoveryStartForm">
      <div class="field"><label for="recoveryEmail">Registered email address</label><input id="recoveryEmail" type="email" required autocomplete="email"></div>
      <button class="button button-primary" type="submit">Send email reset link</button>
    </form><p class="modal-help">After opening the email link, verify your registered mobile with an SMS OTP before setting a new password.</p>`, "Reset your password");
  }
  function showRecoveryLinkSent(email) {
    modal(`<div class="notice">If an account matches <strong>${esc(email)}</strong>, a password-reset link has been sent.</div><p class="modal-help">Open the link in this app. It will ask you to verify your mobile by SMS before allowing a password change.</p>`, "Check your email");
  }
  function showRecoveryPhoneForm() {
    modal(`<form class="modal-form" id="recoveryPhoneForm">
      <div class="field"><label for="recoveryPhone">Registered mobile number</label><input id="recoveryPhone" type="tel" required autocomplete="tel" placeholder="+91 9876543210"></div>
      <button class="button button-primary" type="submit">Send SMS OTP</button>
    </form><p class="modal-help">Enter your registered number. The app will display only its last four digits.</p>`, "Verify your mobile");
  }
  function showRecoveryOtpForm() {
    modal(`<form class="modal-form" id="recoveryOtpForm">
      <div class="field"><label for="recoveryPhoneOtp">SMS OTP sent to ${maskPhone(recoveryDraft.phone)}</label><input id="recoveryPhoneOtp" inputmode="numeric" autocomplete="one-time-code" required minlength="6" maxlength="8"></div>
      <button class="button button-primary" type="submit">Verify mobile</button>
      <button class="button button-outline" type="button" data-action="recovery-resend-sms">Resend SMS OTP</button>
    </form><p class="modal-help">Your email was verified using the reset link. For privacy, the full mobile number is not displayed.</p>`, "Verify your account");
  }
  function showRecoveryPasswordForm() {
    modal(`<form class="modal-form" id="recoveryPasswordForm">
      <div class="field"><label for="recoveryPassword">New password</label><input id="recoveryPassword" type="password" minlength="8" required autocomplete="new-password"></div>
      <div class="field"><label for="recoveryConfirmPassword">Confirm new password</label><input id="recoveryConfirmPassword" type="password" minlength="8" required autocomplete="new-password"></div>
      <button class="button button-primary" type="submit">Reset password</button>
    </form>`, "Set a new password");
  }
  async function startPasswordRecovery() {
    const email = $("#recoveryEmail").value.trim().toLowerCase();
    const redirectTo = `${window.location.origin}${window.location.pathname}?flow=password-reset`;
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw new Error("Could not send the reset link. Check the email and try again.");
    recoveryDraft = { email, phone: "" };
    recoveryStage = "link";
    showRecoveryLinkSent(email);
    toast("If that account exists, a reset link has been sent.");
  }
  async function sendRecoverySmsOtp() {
    if (!user || !recoveryDraft) throw new Error("Open the password-reset link first.");
    const phone = normalizePhone($("#recoveryPhone").value);
    const { error } = await supabase.auth.signInWithOtp({ phone, options: { shouldCreateUser: false } });
    if (error) throw error;
    recoveryDraft.phone = phone;
    recoveryStage = "otp";
    showRecoveryOtpForm();
    toast(`SMS OTP sent to ${maskPhone(phone)}.`);
  }
  async function resendRecoverySmsOtp() {
    if (!user || !recoveryDraft?.phone) throw new Error("Enter your registered mobile number first.");
    const { error } = await supabase.auth.signInWithOtp({
      phone: recoveryDraft.phone,
      options: { shouldCreateUser: false }
    });
    if (error) throw error;
    toast(`SMS OTP resent to ${maskPhone(recoveryDraft.phone)}.`);
  }
  async function verifyRecoveryOtp(phoneToken) {
    if (!recoveryDraft) throw new Error("Password reset expired. Start again.");
    const { data: phoneData, error: phoneError } = await supabase.auth.verifyOtp({
      phone: recoveryDraft.phone,
      token: phoneToken,
      type: "sms"
    });
    if (phoneError) throw phoneError;
    if (!phoneData.user || phoneData.user.id !== user?.id) {
      await supabase.auth.signOut();
      throw new Error("The email and mobile OTPs did not verify the same account. Please restart password reset.");
    }
    user = phoneData.user;
    const { data: updated, error: metadataError } = await supabase.auth.updateUser({
      data: { ...user.user_metadata, buildwise_password_reset_status: "password" }
    });
    if (metadataError) throw metadataError;
    user = updated.user || user;
    recoveryStage = "password";
    showRecoveryPasswordForm();
    toast("Both channels verified. Set a new password.");
  }
  async function finishPasswordRecovery(password, confirmation) {
    if (!recoveryDraft || !user) throw new Error("Password reset expired. Start again.");
    if (password !== confirmation) throw new Error("Passwords do not match.");
    const { data: updated, error } = await supabase.auth.updateUser({
      password,
      data: { ...user.user_metadata, buildwise_password_reset_status: null }
    });
    if (error) throw error;
    user = updated.user || user;
    await logActivity("password_reset", { channels_verified: 2 });
    recoveryDraft = null;
    recoveryStage = "";
    clearAuthFlowQuery();
    modal(`<div class="notice">Your password has been reset. You are signed in.</div><button class="button button-primary" type="button" data-action="close-modal">Done</button>`, "Password updated");
    toast("Password updated.");
  }
  async function openAdminPanel() {
    if (!user || !supabase) return;
    const { data: admin, error: adminError } = await supabase.from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle();
    if (adminError) return toast(`Could not verify admin access: ${adminError.message}`);
    if (!admin) return toast("Admin access is not enabled for this account.");
    const [profilesResult, eventsResult] = await Promise.all([
      supabase.from("profiles").select("user_id,email,username").eq("registration_complete", true).order("created_at", { ascending: false }),
      supabase.from("activity_events").select("id,user_id,event_type,context,created_at").order("created_at", { ascending: false }).limit(500)
    ]);
    if (profilesResult.error || eventsResult.error) {
      const error = profilesResult.error || eventsResult.error;
      return toast(`Could not load admin activity: ${error.message}`);
    }
    const profiles = profilesResult.data || [];
    const names = new Map(profiles.map(profile => [profile.user_id, profile]));
    const events = (eventsResult.data || []).filter(entry => names.has(entry.user_id)).slice(0, 200);
    const eventsTable = `<h3>Recent activity (${events.length})</h3><div class="table-wrap"><table class="admin-table"><thead><tr><th>User</th><th>Action</th><th>Details</th><th>Time</th></tr></thead><tbody>${events.map(entry => {
      const profile = names.get(entry.user_id);
      return `<tr><td>${esc(profile?.username || profile?.email || entry.user_id)}</td><td>${esc(entry.event_type)}</td><td>${esc(JSON.stringify(entry.context || {}))}</td><td>${new Date(entry.created_at).toLocaleString("en-IN")}</td></tr>`;
    }).join("") || '<tr><td colspan="4">No activity recorded yet.</td></tr>'}</tbody></table></div>`;
    modal(`<div class="toolbar"><button class="button button-primary" type="button" data-action="login-credentials">Login Credentials</button></div>${eventsTable}`, "Admin dashboard");
    $("#modal").classList.add("admin-dialog");
  }
  async function openLoginCredentials(offset) {
    if (!user || !supabase) return;
    const userId = user.id;
    const { data, error } = await supabase.rpc("get_buildwise_login_credentials", { p_offset: offset });
    if (user?.id !== userId) return;
    if (error) return toast(`Could not load login credentials: ${error.message}`);

    const pageSize = 50;
    const profiles = (data || []).slice(0, pageSize);
    const rows = profiles.map(profile => {
      const age = profile.birth_date ? ageFromBirthDate(profile.birth_date) : "—";
      const dob = profile.birth_date ? new Date(`${profile.birth_date}T00:00:00`).toLocaleDateString("en-IN") : "—";
      const joined = profile.created_at ? new Date(profile.created_at).toLocaleString("en-IN") : "—";
      const lastSignIn = profile.last_sign_in_at ? new Date(profile.last_sign_in_at).toLocaleString("en-IN") : "—";
      const mobile = profile.mobile_number || (profile.mobile_last4 ? `•••• ${profile.mobile_last4}` : "Full number needed");
      return `<tr><td>${esc(profile.display_name || "—")}</td><td>${esc(profile.username || "—")}</td><td>${esc(profile.email || "—")}</td><td>${esc(dob)}</td><td>${esc(age)}</td><td>${esc(mobile)}</td><td>${esc(lastSignIn)}</td><td>${esc(joined)}</td></tr>`;
    }).join("");
    const previous = offset > 0 ? `<button class="button button-outline" type="button" data-action="login-credentials" data-offset="${offset - pageSize}">Previous</button>` : "";
    const next = data?.length > pageSize ? `<button class="button button-outline" type="button" data-action="login-credentials" data-offset="${offset + pageSize}">Next</button>` : "";
    modal(`<div class="toolbar"><button class="button button-outline" type="button" data-action="admin-dashboard">Admin dashboard</button></div>
      <h3>${profiles.length ? `Registered users ${offset + 1}–${offset + profiles.length}` : "Registered users"}</h3>
      <div class="table-wrap"><table class="admin-table"><thead><tr><th>Name</th><th>Username</th><th>Email</th><th>DOB</th><th>Age</th><th>Mobile</th><th>Last sign-in</th><th>Joined</th></tr></thead><tbody>${rows || '<tr><td colspan="8">No registered users to display.</td></tr>'}</tbody></table></div>
      ${profiles.some(profile => !profile.mobile_number) ? '<p class="modal-help">Users can save their full number under Account → Update mobile number.</p>' : ""}
      ${previous || next ? `<div class="toolbar">${previous}${next}</div>` : ""}`, "Login Credentials");
    $("#modal").classList.add("admin-dialog");
  }
  async function accountModal() {
    if (!user || !supabase) return;
    const accountUser = user;
    const { data: admin, error } = await supabase.from("admin_users").select("user_id").eq("user_id", accountUser.id).maybeSingle();
    if (user?.id !== accountUser.id) return;
    if (error) return toast(`Could not load account permissions: ${error.message}`);
    modal(`<p class="muted" style="font-size:12px">Signed in as <strong>${esc(user.email)}</strong></p><p class="muted" style="font-size:11px">Plan: <strong>${premium ? "Premium" : "Free"}</strong></p><div class="toolbar">${admin ? '<button class="button button-primary" data-action="admin-dashboard">Admin dashboard</button>' : ""}<button class="button button-outline" type="button" data-action="edit-mobile-number">Update mobile number</button><button class="button button-outline" data-action="signout">Sign out</button><button class="button button-outline" style="color:#a33636" data-action="delete-account">Delete account &amp; data</button></div><p class="modal-help">Deleting your account permanently removes its Buildwise project, calculation, schedule and entitlement records. Payment-provider/audit retention may be subject to applicable obligations.</p>`, "Account");
  }
  function showMobileNumberForm() {
    if (updateAuthGate()) return;
    modal(`<form class="modal-form" id="mobileNumberForm">
      <div class="field"><label for="accountMobileNumber">Mobile number</label><input id="accountMobileNumber" type="tel" required autocomplete="tel" placeholder="+91 9876543210"></div>
      <button class="button button-primary" type="submit">Save mobile number</button>
      <button class="button button-outline" type="button" data-action="account">Back to account</button>
    </form><p class="modal-help">Workspace admins can view this number in Login Credentials.</p>`, "Update mobile number");
  }
  async function saveResult() {
    if (!premium || !user || !lastResult || lastResult.toolId !== activeTool) return toast("Sign in with Premium to save this calculation.");
    const name = prompt("Project name for this calculation:");
    if (!name?.trim()) return;
    try {
      let { data: project } = await supabase.from("projects").select("id").eq("user_id", user.id).eq("name", name.trim()).maybeSingle();
      if (!project) {
        const inserted = await supabase.from("projects").insert({ user_id: user.id, name: name.trim() }).select("id").single();
        if (inserted.error) throw inserted.error; project = inserted.data;
      }
      const { error } = await supabase.from("calculations").insert({ user_id: user.id, project_id: project.id, calculator_type: lastResult.toolId, inputs: lastResult.inputs, result: { label: lastResult.label, value: lastResult.value, details: lastResult.details, formula: lastResult.formula }, assumptions: lastResult.assumptions, units: "metric", version: 1 });
      if (error) throw error; toast("Calculation saved to your project history.");
    } catch (e) { toast(`Could not save: ${e.message}`); }
  }
  async function loadHistory() {
    if (!supabase || !user) return;
    const holder = $("#historyRoot"); if (!holder) return;
    const [projectsResult, bbsResult] = await Promise.all([
      supabase.from("projects").select("id,name,location,created_at,calculations(id,calculator_type,inputs,result,assumptions,created_at)").eq("user_id", user.id).order("created_at", { ascending: false }),
      supabase.from("bbs_schedules").select("id,title,ruleset_key,created_at,bbs_items(bar_mark,total_weight_kg)").eq("user_id", user.id).order("created_at", { ascending: false })
    ]);
    if (projectsResult.error || bbsResult.error) { const err=projectsResult.error || bbsResult.error; holder.innerHTML = `<div class="notice">Could not load history: ${esc(err.message)}. Check the migration and RLS policies.</div>`; return; }
    const projects=projectsResult.data || [], schedules=bbsResult.data || [];
    if (!projects.length && !schedules.length) { holder.innerHTML = '<div class="result-empty">No projects yet. Save a calculation or create a project to start your history.</div>'; return; }
    const projectTable = projects.length ? `<h2 style="font:700 13px Manrope">Projects &amp; calculations</h2><div class="table-wrap"><table><thead><tr><th>PROJECT</th><th>LOCATION</th><th>CALCULATIONS</th><th>CREATED</th><th></th></tr></thead><tbody>${projects.map(p => `<tr data-search="${esc(`${p.name} ${p.location || ""} ${(p.calculations || []).map(c => c.calculator_type).join(" ")}`)}"><td><strong>${esc(p.name)}</strong></td><td>${esc(p.location || "—")}</td><td>${(p.calculations || []).map(c => `<button class="text-button" data-action="load-calculation" data-id="${esc(c.id)}">${esc(c.calculator_type)} — ${esc(c.result?.value || "Saved")}</button>`).join("<br>") || "—"}</td><td>${new Date(p.created_at).toLocaleDateString("en-IN")}</td><td><button class="text-button" data-action="delete-project" data-id="${esc(p.id)}">Delete</button></td></tr>`).join("")}</tbody></table></div>` : "";
    const scheduleTable = schedules.length ? `<h2 style="font:700 13px Manrope;margin-top:22px">BBS schedules</h2><div class="table-wrap"><table><thead><tr><th>SCHEDULE</th><th>RULE SET</th><th>BAR MARKS</th><th>CREATED</th><th></th></tr></thead><tbody>${schedules.map(s => `<tr data-search="${esc(`${s.title} ${(s.bbs_items || []).map(i=>i.bar_mark).join(" ")}`)}"><td><button class="text-button" data-action="load-bbs" data-id="${esc(s.id)}"><strong>${esc(s.title)}</strong></button></td><td>${esc(s.ruleset_key)}</td><td>${(s.bbs_items || []).map(i => `${esc(i.bar_mark)} (${fmt(i.total_weight_kg)} kg)`).join("<br>") || "—"}</td><td>${new Date(s.created_at).toLocaleDateString("en-IN")}</td><td><button class="text-button" data-action="delete-bbs" data-id="${esc(s.id)}">Delete</button></td></tr>`).join("")}</tbody></table></div>` : "";
    holder.innerHTML = `<div class="field" style="max-width:330px;margin-bottom:16px"><label for="historyFilter">Filter by project, tool or schedule</label><input id="historyFilter" type="search" placeholder="Search your history"></div>${projectTable}${scheduleTable}`;
  }
  async function loadCalculation(id) {
    const { data, error } = await supabase.from("calculations").select("*").eq("id",id).maybeSingle();
    if (error || !data) return toast(`Could not open calculation: ${error?.message || "Record not found."}`);
    if (!tools.some(t => t.id === data.calculator_type)) return toast("This saved calculator version is not supported.");
    lastResult = {
      ...data.result, toolId:data.calculator_type, inputs:data.inputs, assumptions:data.assumptions,
      formula:data.result?.formula || "Historical formula was not saved.", date:data.created_at
    };
    setView("tool",data.calculator_type);
  }
  async function loadBbs(id) {
    const { data, error } = await supabase.from("bbs_schedules").select("id,title,ruleset_key,bbs_items(*)").eq("id",id).maybeSingle();
    if (error || !data) return toast(`Could not open schedule: ${error?.message || "Record not found."}`);
    setView("bbs");
    bbsDraft=data;
    render();
  }
  async function saveProject() {
    if (!premium || !user) return toast("Sign in with Premium to create projects.");
    const name = prompt("New project name:");
    if (!name?.trim()) return;
    const { error } = await supabase.from("projects").insert({ user_id: user.id, name: name.trim() });
    if (error) toast(`Could not create project: ${error.message}`); else { toast("Project created."); loadHistory(); }
  }
  async function deleteHistoryRecord(table, id, label) {
    if (!premium || !user || !id || !confirm(`Delete this ${label}? This cannot be undone.`)) return;
    const { error } = await supabase.from(table).delete().eq("id",id);
    if (error) toast(`Could not delete: ${error.message}`); else { toast(`${label} deleted.`); loadHistory(); }
  }
  async function saveBbs() {
    if (!premium || !user || !supabase) return toast("Sign in with Premium to save a BBS schedule.");
    try {
      calculateBbs();
      const title = ($("#bbsTitle").value || "Bar bending schedule").trim();
      if (!title) throw new Error("Schedule title is required.");
      const { data: schedule, error: scheduleError } = await supabase.from("bbs_schedules").insert({ user_id: user.id, title, ruleset_key: "editable-basic-v1", units: "metric" }).select("id").single();
      if (scheduleError) throw scheduleError;
      const rows = Array.from($("#bbsTable tbody").rows).map(r => {
        const d=Number($(".bbs-dia",r).value), qty=Number($(".bbs-qty",r).value), straight=Number($(".bbs-len",r).value), allowance=Number($(".bbs-allow",r).value);
        const cutM=(straight+allowance)/1000, unit=d*d/162*cutM;
        return { schedule_id:schedule.id, bar_mark:$(".bbs-mark",r).value.trim(), member_shape:$(".bbs-member",r).value.trim(), quantity:qty, diameter_mm:d, dimensions:{straight_length_mm:straight,editable_allowance_mm:allowance}, cutting_length_m:cutM, unit_weight_kg:unit, total_weight_kg:unit*qty, assumptions:{rule:"straight length plus user-entered allowance; no shape deductions"} };
      });
      if (rows.some(r => !r.bar_mark || !r.member_shape)) throw new Error("Every BBS row needs a bar mark and member description.");
      const { error } = await supabase.from("bbs_items").insert(rows);
      if (error) { await supabase.from("bbs_schedules").delete().eq("id",schedule.id); throw error; }
      toast("BBS schedule saved to your account.");
    } catch(e) { toast(`Could not save schedule: ${e.message}`); }
  }
  function exportRows() {
    if (activeView === "bbs" && $("#bbsTable")) return [["Mark","Member/shape","Diameter mm","Quantity","Straight length mm","Allowance mm","Cut length m","Unit weight kg","Total weight kg"], ...Array.from($("#bbsTable").tBodies[0].rows, r => Array.from(r.cells).slice(0,9).map(c => $(".bbs-mark",r) && c === r.cells[0] ? $(".bbs-mark",r).value : c.querySelector("input")?.value || c.textContent.trim()))];
    if (!lastResult || activeView !== "tool" || lastResult.toolId !== activeTool) return [];
    if (lastResult.toolId === "boq") {
      return [
        ["Buildwise — Bill of Quantities"],
        ["Project", lastResult.inputs.projectName],
        ["Job number", lastResult.inputs.jobNumber],
        ["Materials", lastResult.details.Materials],
        ["Labour", lastResult.details.Labour],
        ["Subtotal", lastResult.details.Subtotal],
        ["Profit & overhead", lastResult.details["Profit & overhead"]],
        ["Tax / GST", lastResult.details["Tax / GST"]],
        ["Grand total", lastResult.value],
        [],
        ["Section","Description","Quantity","Waste %","Quantity with waste","Unit","Notes","Material unit rate (INR)","Material total (INR)","Labour unit rate (INR)","Labour total (INR)","Item total (INR)"],
        ...lastResult.inputs.rows.map(row => [row.section,row.description,row.qty,row.wastePercent,row.adjustedQty,row.unit,row.notes,row.materialRate ?? "",row.materialTotal,row.laborRate ?? "",row.laborTotal,row.itemTotal])
      ];
    }
    const rows = [["Section","Field","Value"],["Result","Estimate",lastResult.value]];
    if (lastResult.inputs?.rows) lastResult.inputs.rows.forEach((r,i) => rows.push(["Input",`${i+1}: ${r.name}`,r.rate === undefined ? `${r.qty} ${r.unit}` : `${r.qty} ${r.unit} × ₹${r.rate}`]));
    else Object.entries(lastResult.inputs || {}).forEach(([k,v]) => rows.push(["Input",k,v]));
    Object.entries(lastResult.details || {}).forEach(([k,v]) => rows.push(["Result",k,v]));
    rows.push(["Method","Formula",lastResult.formula],["Method","Assumptions",lastResult.assumptions],["Method","Calculated",new Date(lastResult.date).toLocaleString("en-IN")]);
    return rows;
  }
  async function exportPdf() {
    if (!window.jspdf?.jsPDF) return toast("PDF export library may not have loaded.");
    const pdf = new window.jspdf.jsPDF(); let y = 18;
    if (activeView === "bbs" && $("#bbsTable")) {
      try { calculateBbs(); } catch(e) { return toast(e.message); }
      pdf.setFontSize(18); pdf.text("Buildwise — Bar Bending Schedule", 15, y); y += 12;
      pdf.setFontSize(10); pdf.text(`Schedule: ${$("#bbsTitle").value}`,15,y); y+=9;
      for (const row of $("#bbsTable").tBodies[0].rows) {
        const line = `${$(".bbs-mark",row).value} | ${$(".bbs-member",row).value} | Ø${$(".bbs-dia",row).value} mm | Qty ${$(".bbs-qty",row).value} | Cut ${$(".bbs-cut",row).textContent} | Total ${$(".bbs-total",row).textContent} kg`;
        const split = pdf.splitTextToSize(line,180); if (y + split.length*6 > 275) { pdf.addPage(); y=18; }
        pdf.text(split,15,y); y += split.length*6;
      }
      y += 5; pdf.text(pdf.splitTextToSize("Basic editable cutting-length allowance only; no shape-specific bend rules or code compliance. Verify with project engineer.",180),15,y);
      pdf.save("buildwise-bbs-schedule.pdf"); return;
    }
    if (activeView !== "tool" || !lastResult || lastResult.toolId !== activeTool) return toast("Calculate a result first.");
    if (activeTool === "boq") {
      pdf.setFontSize(18);
      pdf.text("Buildwise - Bill of Quantities", 15, y); y += 11;
      pdf.setFontSize(10);
      pdf.text(`Project: ${lastResult.inputs.projectName}`, 15, y); y += 6;
      pdf.text(`Job: ${lastResult.inputs.jobNumber}`, 15, y); y += 8;
      const totals = window.BuildwiseDomain.computeBoq(boqState.sections, boqState.overheadPercent, boqState.taxPercent);
      const content = [
        ...lastResult.inputs.rows.map((row, index) => `${index + 1}. ${row.section} | ${row.description} | Qty ${fmt(row.qty, 3)} ${row.unit} + ${fmt(row.wastePercent)}% waste = ${fmt(row.adjustedQty, 3)} ${row.unit} | Material INR ${fmt(row.materialTotal)} | Labour INR ${fmt(row.laborTotal)} | Total INR ${fmt(row.itemTotal)}${row.notes ? ` | Notes: ${row.notes}` : ""}`),
        `Materials: INR ${fmt(totals.materials)}`,
        `Labour: INR ${fmt(totals.labor)}`,
        `Subtotal: INR ${fmt(totals.subtotal)}`,
        `Profit and overhead: ${fmt(totals.overheadPercent)}% (INR ${fmt(totals.overheadAmount)})`,
        `Tax / GST: ${fmt(totals.taxPercent)}% (INR ${fmt(totals.taxAmount)})`,
        `Grand total: INR ${fmt(totals.grandTotal)}`,
        lastResult.assumptions
      ];
      for (const text of content) {
        for (const line of pdf.splitTextToSize(text, 180)) {
          if (y > 278) { pdf.addPage(); y = 18; }
          pdf.text(line, 15, y); y += 5;
        }
        y += 1;
      }
      pdf.save("buildwise-boq.pdf");
      return;
    }
    pdf.setFontSize(18); pdf.text("Buildwise — Engineering Estimate", 15, y); y += 12;
    const inputs = lastResult.inputs?.rows
      ? lastResult.inputs.rows.map((r,i) => `Input ${i+1}: ${r.name} — ${r.qty} ${r.unit}${r.rate === undefined ? "" : ` × ₹${r.rate}`}`)
      : Object.entries(lastResult.inputs || {}).map(([k,v]) => `Input: ${k} = ${v}`);
    const content = [
      `Tool: ${lastResult.toolId}`, `Result: ${lastResult.value}`, ...inputs,
      ...Object.entries(lastResult.details || {}).map(([k,v]) => `${k}: ${v}`),
      `Method: ${lastResult.formula}`, `Assumptions: ${lastResult.assumptions}`,
      `Calculated: ${new Date(lastResult.date).toLocaleString("en-IN")}`,
      "Estimate for planning only. Verify dimensions, material specifications, local rules and supplier rates with a qualified professional. Not structural design or code-compliance advice."
    ];
    pdf.setFontSize(10);
    for (const text of content) {
      for (const line of pdf.splitTextToSize(text,175)) {
        if (y > 278) { pdf.addPage(); y=18; }
        pdf.text(line,15,y); y+=6;
      }
    }
    pdf.save(`buildwise-${lastResult.toolId}-estimate.pdf`);
  }
  function exportAiPdf() {
    if (!lastAiReport) return toast("Generate an AI response before exporting its report.");
    if (!window.jspdf?.jsPDF) return toast("PDF export library may not have loaded.");
    const pdf = new window.jspdf.jsPDF();
    pdf.setFontSize(18);
    pdf.text("Buildwise — AI Report", 15, 18);
    pdf.setFontSize(10);
    let y = 30;
    const lines = [
      `Report: ${lastAiReport.title}`,
      `Generated: ${new Date().toLocaleString("en-IN")}`,
      "",
      lastAiReport.content,
      "",
      lastAiReport.disclaimer
    ];
    for (const text of lines) {
      for (const line of pdf.splitTextToSize(text, 180)) {
        if (y > 278) { pdf.addPage(); y = 18; }
        pdf.text(line, 15, y); y += 6;
      }
    }
    pdf.save("buildwise-ai-report.pdf");
  }
  async function exportExcel() {
    if (!window.XLSX) return toast("Excel export library has not loaded.");
    if(activeView==="bbs") { try { calculateBbs(); } catch(e) { return toast(e.message); } }
    if (activeView === "tool" && activeTool === "boq" && !updateBoqTotals()) return toast($("#boqValidation").textContent);
    const rows = exportRows(); if (!rows.length) return toast("Calculate a result or open a BBS schedule first.");
    const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(rows);
    const sheetName = activeView === "bbs" ? "BBS Schedule" : activeTool === "boq" ? "BOQ" : "Estimate";
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, `buildwise-${activeView === "bbs" ? "bbs" : (lastResult?.toolId || "estimate")}.xlsx`);
  }
  function printResult() {
    if (activeView !== "tool" || !lastResult || lastResult.toolId !== activeTool) return toast("Calculate a result first.");
    window.print();
  }
  async function renderPdfPage() {
    if (!measurement.pdf) return;
    const page = await measurement.pdf.getPage(measurement.page), viewport = page.getViewport({ scale: 1.25 * measurement.zoom });
    const canvas = document.createElement("canvas"), context = canvas.getContext("2d");
    canvas.width = viewport.width; canvas.height = viewport.height;
    const stage = $("#drawingStage"); if (!stage) return;
    stage.replaceChildren(canvas);
    await page.render({ canvasContext: context, viewport }).promise;
    $("#pageInfo").textContent = `Page ${measurement.page} / ${measurement.pdf.numPages}`;
    measurement.knownScale = measurement.pageScales[measurement.page] || null;
    measurement.points = [];
    const status = $("#measureStatus");
    status.textContent = measurement.knownScale ? `Calibrated: ${fmt(measurement.knownScale.pxPerUnit, 3)} px/${measurement.knownScale.unit} on this page. ${measurement.result}` : "Uncalibrated — measurements are not available. Drawing scale, scan distortion and raster resolution affect accuracy.";
  }
  function drawMarker(point, color = "#ee6b42") {
    const canvas = $("#drawingStage canvas"); if (!canvas || !point) return;
    const ctx = canvas.getContext("2d"); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(point.x, point.y, 5, 0, Math.PI * 2); ctx.fill();
  }
  async function choosePdf(file) {
    if (!file || file.type !== "application/pdf") return toast("Choose a valid PDF file.");
    if (file.size > 40 * 1024 * 1024) return toast("PDF exceeds the 40 MB local viewer limit.");
    if (!window.pdfjsLib) return toast("PDF viewer library could not load. Check your internet connection.");
    try {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      measurement.pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise; measurement.page = 1; measurement.zoom = 1; measurement.pageScales = {}; measurement.knownScale = null; measurement.result = "";
      await renderPdfPage();
    } catch (e) { toast(`Unable to open PDF: ${e.message}`); }
  }
  function aiApiUrl(path) {
    const base = String(cfg.apiBaseUrl || "").trim().replace(/\/+$/, "");
    return `${base}${path}`;
  }
  async function aiAuthHeaders() {
    if (!supabase) throw new Error("Connect Supabase and sign in before using AI features.");
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error("Could not verify your sign-in session.");
    if (!data.session?.access_token) throw new Error("Sign in before using AI features.");
    return { Authorization: `Bearer ${data.session.access_token}` };
  }
  function apiErrorMessage(payload) {
    const detail = payload?.detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail.message === "string") return detail.message;
    return "The AI request could not be completed.";
  }
  function displayAiResponse(output, title, content, disclaimer) {
    lastAiReport = { title, content, disclaimer };
    output.textContent = `${content}\n\n${disclaimer}\n\n`;
    const button = document.createElement("button");
    button.className = "button button-outline button-small";
    button.dataset.action = "export-ai-pdf";
    button.textContent = "Download PDF report";
    output.append(button);
  }
  async function askCivilAssistant(form) {
    const output = $("#assistantOutput"), button = form.querySelector('button[type="submit"]');
    const question = $("#assistantQuestion").value.trim();
    if (!question) return toast("Enter a question first.");
    button.disabled = true; output.textContent = "Thinking…"; lastAiReport = null;
    try {
      const headers = await aiAuthHeaders();
      const response = await fetch(aiApiUrl("/api/assistant"), {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ question })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(payload));
      displayAiResponse(output, "AI Civil Assistant", payload.answer, payload.disclaimer);
    } catch (error) {
      output.textContent = error.message || "The AI request could not be completed.";
      toast(output.textContent);
    } finally {
      button.disabled = false;
    }
  }
  async function analyzeDrawing(form) {
    const output = $("#analyzerOutput"), button = form.querySelector('button[type="submit"]');
    const file = $("#drawingAnalysisFile").files?.[0];
    if (!file) return toast("Choose a PDF drawing first.");
    if (file.type !== "application/pdf" || file.size > 15 * 1024 * 1024) return toast("Choose a PDF no larger than 15 MB.");
    button.disabled = true; output.textContent = "Uploading PDF for analysis…"; lastAiReport = null;
    try {
      const headers = await aiAuthHeaders();
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(aiApiUrl("/api/drawings/analyze"), { method: "POST", headers, body: formData });
      const payload = await response.json();
      if (!response.ok) throw new Error(apiErrorMessage(payload));
      displayAiResponse(output, "AI Drawing Analysis", payload.analysis, payload.disclaimer);
    } catch (error) {
      output.textContent = error.message || "The drawing could not be analyzed.";
      toast(output.textContent);
    } finally {
      button.disabled = false;
    }
  }
  function stageClick(event) {
    if (!measurement.mode) return;
    const canvas = $("canvas", event.currentTarget);
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
    const point = { x: (event.clientX - rect.left) * canvas.width / canvas.clientWidth, y: (event.clientY - rect.top) * canvas.height / canvas.clientHeight };
    measurement.points.push(point); drawMarker(point);
    if (measurement.mode === "calibrate" && measurement.points.length === 2) {
      const known = Number($("#knownDistance")?.value), unit = $("#measureUnit")?.value;
      if (!(known > 0)) { measurement.mode = ""; return toast("Enter a positive known calibration distance first."); }
      const [a,b] = measurement.points, px = Math.hypot(a.x-b.x,a.y-b.y);
      if (!px) return toast("Calibration points must be different.");
      measurement.knownScale = { pxPerUnit: px / known, unit }; measurement.pageScales[measurement.page] = measurement.knownScale; measurement.mode = ""; measurement.points = []; measurement.result = "Calibration set. Verify against known dimensions.";
      $("#measureStatus").textContent = `Calibrated: ${fmt(measurement.knownScale.pxPerUnit,3)} px/${unit} on this page. Verify drawing scale and scan accuracy.`;
    } else if (measurement.mode === "line" && measurement.points.length === 2) {
      const [a,b] = measurement.points, val = Math.hypot(a.x-b.x,b.y-a.y) / measurement.knownScale.pxPerUnit;
      measurement.result = `Last length: ${fmt(val,3)} ${measurement.knownScale.unit}.`; measurement.mode = ""; $("#measureStatus").textContent = `Calibrated (${measurement.knownScale.unit}). ${measurement.result} Verify against original dimensions.`;
    } else if (measurement.mode === "area" && event.detail >= 2 && measurement.points.length >= 3) {
      let px2 = 0; const pts = measurement.points;
      pts.forEach((p,i) => { const n = pts[(i+1)%pts.length]; px2 += p.x*n.y - n.x*p.y; });
      const area = Math.abs(px2/2) / Math.pow(measurement.knownScale.pxPerUnit,2);
      measurement.result = `Last polygon area: ${fmt(area,3)} ${measurement.knownScale.unit}².`;
      measurement.mode = ""; $("#measureStatus").textContent = `Calibrated (${measurement.knownScale.unit}). ${measurement.result} Polygon uses clicked vertices; verify accuracy.`;
    }
  }
  document.addEventListener("click", event => {
    const control = event.target.closest("[data-action],[data-view]");
    if (!control || !user) return;
    if (control.dataset.view) void logActivity("view_opened", { view: control.dataset.view });
    else if (control.dataset.action) void logActivity("ui_action", { action: control.dataset.action });
  });
  document.addEventListener("click", async event => {
    const nav = event.target.closest("button[data-view]");
    if (nav) { setView(nav.dataset.view); return; }
    const actionControl = event.target.closest("[data-action]");
    const action = actionControl?.dataset.action;
    if (!action) return;
    if (action === "open-calculators") setView("calculators");
    else if (action === "go-home") setView("home");
    else if (action === "upgrade") setView("upgrade");
    else if (action === "account") await accountModal();
    else if (action === "register") showRegistrationForm();
    else if (action === "edit-mobile-number") showMobileNumberForm();
    else if (action === "forgot-password") showRecoveryForm();
    else if (action === "admin-dashboard") await openAdminPanel();
    else if (action === "login-credentials") await openLoginCredentials(Math.max(0, Number.parseInt(actionControl.dataset.offset, 10) || 0));
    else if (action === "recovery-resend-sms") {
      try { await resendRecoverySmsOtp(); } catch (error) { toast(error.message || "Could not resend SMS OTP."); }
    }
    else if (action === "close-modal") {
      if (updateAuthGate() && user) return;
      $("#modal").close();
    }
    else if (action === "select-bbs-standard") {
      const standard = event.target.closest("[data-standard]")?.dataset.standard;
      if (!["india", "us"].includes(standard)) return toast("Choose a supported BBS standard.");
      bbsStandard = standard;
      render();
      $('[data-action="choose-bbs-standard"]', root)?.focus();
    }
    else if (action === "choose-bbs-standard") {
      if (!confirmBbsLeave()) return;
      const previousStandard = bbsStandard;
      bbsStandard = null;
      render();
      $(`[data-action="select-bbs-standard"][data-standard="${previousStandard}"]`, root)?.focus();
    }
    else if (action === "add-cost-row") $("#costTable tbody").insertAdjacentHTML("beforeend", costRow());
    else if (action === "remove-cost-row") event.target.closest("tr")?.remove();
    else if (action === "toggle-boq-section") {
      const body = event.target.closest("tbody[data-boq-section]");
      if (!body) return toast("BOQ section could not be found.");
      body.classList.toggle("boq-collapsed");
      updateBoqTotals();
    }
    else if (action === "sample-boq") {
      if (!window.confirm("Replace the current BOQ with the sample worksheet?")) return;
      boqState = defaultBoqState();
      render();
    }
    else if (action === "reload-boq") loadBoqDraft();
    else if (action === "save-boq") saveBoqDraft();
    else if (action === "apply-boq-material" || action === "apply-boq-labor") {
      const material = action === "apply-boq-material";
      applyBoqRate(event.target.closest("[data-section-id]").dataset.sectionId, material ? ".boq-material-rate" : ".boq-labor-rate", material ? "material" : "labour");
    }
    else if (action === "add-boq-section") {
      boqState = readBoqState();
      const sectionNumber = boqState.sections.length + 1;
      const section = { id: `section-${Date.now()}-${sectionNumber}`, name: "New work section", items: [{ description: "Work item", qty: 0, wastePercent: 0, unit: "unit", notes: "", materialRate: null, laborRate: null }] };
      $("#boqTable").insertAdjacentHTML("beforeend", boqSectionMarkup(section, sectionNumber));
      updateBoqTotals();
    }
    else if (action === "add-boq-row") addBoqRow();
    else if (action === "remove-boq-row") {
      event.target.closest("tr")?.remove();
      updateBoqTotals();
    }
    else if (action === "calculate-boq") {
      try {
        const accountId = user?.id;
        const result = updateBoqTotals();
        if (!result) throw new Error($("#boqValidation").textContent);
        const calculation = lastResult;
        const worksheet = boqState;
        await checkUsage("cost");
        if (user?.id !== accountId) return;
        publishCalculation(calculation, worksheet);
        toast(`BOQ totals updated: ${money(result.grandTotal)}. Verify rates and quantities before use.`);
      } catch(e) { toast(e.message); }
    }
    else if (action === "calculate-cost") {
      try {
        const accountId = user?.id;
        const rows = Array.from($("#costTable tbody").rows).map(r => ({ name: $(".cost-name",r).value.trim(), qty: Number($(".cost-qty",r).value), unit: $(".cost-unit",r).value, rate: Number($(".cost-rate",r).value) }));
        if (!rows.length || rows.some(r => !r.name || !r.unit || !Number.isFinite(r.qty) || r.qty < 0 || !Number.isFinite(r.rate) || r.rate <= 0)) throw new Error("Enter a description, non-negative quantity and positive user-quoted rate for each item.");
        const contingency = Number($("#contingency").value), tax = Number($("#tax").value);
        const totals = window.BuildwiseDomain.computeCost(rows,contingency,tax), subtotal = totals.subtotal;
        await checkUsage("cost");
        if (user?.id !== accountId || !actionControl.isConnected) return;
        lastResult = { toolId:"cost", date:new Date().toISOString(), inputs:{rows,contingency,tax}, label:"Estimated total", value:money(totals.total), details:{ "Work subtotal":money(subtotal), "Contingency":`${fmt(contingency)}% (${money(totals.contingencyAmount)})`, "Tax":`${fmt(tax)}% (applied after contingency; ${money(totals.taxAmount)})`, "Items":fmt(rows.length,0) }, formula:"Sum of user-entered quantity × rate; add contingency, then tax.", assumptions:"Rates and quantities are supplied by you; taxes are illustrative. No market rates or supplier quotations are provided." };
        publishCalculation(lastResult);
        $("#resultRoot").innerHTML=resultMarkup(lastResult); toast("Estimate calculated using your entered rates.");
      } catch(e) { $("#resultRoot").innerHTML=`<div class="notice" role="alert">${esc(e.message)}</div>`; toast(e.message); }
    }
    else if (action === "save-result") saveResult();
    else if (action === "print-result") printResult();
    else if (action === "export-pdf") {
      if (activeView === "tool" && activeTool === "boq" && !updateBoqTotals()) return toast($("#boqValidation").textContent);
      await exportPdf();
    }
    else if (action === "export-ai-pdf") exportAiPdf();
    else if (action === "export-excel") await exportExcel();
    else if (action === "new-project") saveProject();
    else if (action === "delete-project") deleteHistoryRecord("projects",event.target.closest("[data-id]")?.dataset.id,"project and its saved calculations");
    else if (action === "delete-bbs") deleteHistoryRecord("bbs_schedules",event.target.closest("[data-id]")?.dataset.id,"BBS schedule");
    else if (action === "load-calculation") loadCalculation(event.target.closest("[data-id]")?.dataset.id);
    else if (action === "load-bbs") loadBbs(event.target.closest("[data-id]")?.dataset.id);
    else if (action === "add-bbs-row") $("#bbsTable tbody").insertAdjacentHTML("beforeend", bbsRow());
    else if (action === "remove-bbs-row") event.target.closest("tr")?.remove();
    else if (action === "calculate-bbs") { try { calculateBbs(); toast("BBS totals updated. Check shape and bend allowances with your engineer."); } catch(e) { toast(e.message); } }
    else if (action === "save-bbs") saveBbs();
    else if (action === "prev-page" || action === "next-page") { if (!measurement.pdf) return toast("Open a PDF drawing first."); measurement.page = Math.max(1,Math.min(measurement.pdf.numPages,measurement.page+(action==="next-page"?1:-1))); measurement.result=""; await renderPdfPage(); }
    else if (action === "manual-line" || action === "manual-area") {
      const input=$("#manual"+(action==="manual-line"?"Length":"Area")), value=Number(input?.value), unit=$("#measureUnit")?.value || "m";
      if (!Number.isFinite(value) || value <= 0) return toast("Enter a positive finite numeric value.");
      measurement.result=action==="manual-line"?`Manual numeric length: ${fmt(value,3)} ${unit}.`:`Manual numeric area: ${fmt(value,3)} ${unit}².`;
      if($("#measureStatus")) $("#measureStatus").textContent=measurement.result+" Value was entered directly, not derived from drawing pixels.";
      toast("Numeric measurement recorded.");
    }
    else if (action === "zoom-in" || action === "zoom-out") {
      if (!measurement.pdf) return toast("Open a PDF drawing first.");
      const oldZoom=measurement.zoom, next=Math.max(.5,Math.min(2,oldZoom + (action === "zoom-in" ? 0.25 : -0.25)));
      if(next===oldZoom) return toast("Zoom limit reached.");
      measurement.zoom=next;
      if(measurement.pageScales[measurement.page]) {
        const calibrated={...measurement.pageScales[measurement.page],pxPerUnit:measurement.pageScales[measurement.page].pxPerUnit*next/oldZoom};
        measurement.pageScales[measurement.page]=calibrated; measurement.knownScale=calibrated;
      }
      await renderPdfPage();
    }
    else if (action === "calibrate" || action === "measure-line" || action === "measure-area") {
      if (!measurement.pdf) return toast("Open a PDF drawing first.");
      if (action !== "calibrate" && !measurement.knownScale) return toast("Calibrate this page against a known length first.");
      measurement.mode = action === "calibrate" ? "calibrate" : action === "measure-line" ? "line" : "area";
      measurement.points=[]; toast(action==="calibrate"?"Click the two ends of your known dimension.":action==="measure-line"?"Click the two endpoints.":"Click polygon corners; double-click the final corner to finish.");
    }
    else if (action === "clear-measure") { measurement.points=[]; measurement.mode=""; measurement.result=""; if(measurement.pdf) await renderPdfPage(); }
    else if (action === "signout") { await logActivity("sign_out"); await supabase.auth.signOut(); toast("Signed out."); }
    else if (action === "delete-account") {
      if (!confirm("Permanently delete this account and its Buildwise data?")) return;
      if (prompt('Type DELETE to confirm account deletion:') !== "DELETE") return toast("Deletion cancelled.");
      const { error } = await supabase.functions.invoke("delete-account", { body: { confirmation:"DELETE" } });
      if (error) return toast(`Account deletion failed: ${error.message}`);
      await supabase.auth.signOut({ scope:"local" }); user=null; premium=false; updateAccount(); updateAuthGate(); setView("home"); toast("Account and Buildwise data deleted.");
    }
  });
  document.addEventListener("submit", async event => {
    if (event.target.id === "calcForm") { event.preventDefault(); await calculate(event.target); }
    if (event.target.id === "assistantForm") { event.preventDefault(); await askCivilAssistant(event.target); }
    if (event.target.id === "analyzerForm") { event.preventDefault(); await analyzeDrawing(event.target); }
    if (user && event.target.id !== "authForm") void logActivity("form_submitted", { form: event.target.id || "unknown" });
    if (event.target.id === "registrationForm") {
      event.preventDefault();
      try { await beginRegistration(event.target); } catch (error) { toast(error.message || "Could not start registration."); }
    }
    if (event.target.id === "registrationPasswordForm") {
      event.preventDefault();
      try { await completeRegistration($("#registerPassword").value, $("#registerConfirmPassword").value); } catch (error) { toast(error.message || "Could not complete registration."); }
    }
    if (event.target.id === "mobileNumberForm") {
      event.preventDefault();
      try {
        const mobileNumber = normalizePhone($("#accountMobileNumber").value);
        const { error } = await supabase.rpc("save_buildwise_mobile_number", { p_mobile_number: mobileNumber });
        if (error) throw error;
        await accountModal();
        toast("Mobile number saved.");
      } catch (error) { toast(error.message || "Could not save your mobile number."); }
    }
    if (event.target.id === "recoveryStartForm") {
      event.preventDefault();
      try { await startPasswordRecovery(); } catch (error) { toast(error.message || "Could not send the reset link."); }
    }
    if (event.target.id === "recoveryPhoneForm") {
      event.preventDefault();
      try { await sendRecoverySmsOtp(); } catch (error) { toast(error.message || "Could not send SMS OTP."); }
    }
    if (event.target.id === "recoveryOtpForm") {
      event.preventDefault();
      try { await verifyRecoveryOtp($("#recoveryPhoneOtp").value.trim()); } catch (error) { toast(error.message || "OTP verification failed."); }
    }
    if (event.target.id === "recoveryPasswordForm") {
      event.preventDefault();
      try { await finishPasswordRecovery($("#recoveryPassword").value, $("#recoveryConfirmPassword").value); } catch (error) { toast(error.message || "Could not reset the password."); }
    }
    if (event.target.id === "authForm") {
      event.preventDefault();
      if (!supabase || authControls.disabled) return;
      const email = $("#authEmail").value.trim();
      const password = authPassword.value;
      const submitLabel = $("#authSubmitLabel");
      authControls.disabled = true;
      submitLabel.textContent = "Signing in…";
      setLoginFeedback("");
      try {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        user = data.user;
        event.target.reset();
        setPasswordVisibility(false);
        void logActivity("sign_in");
        if (!updateAuthGate()) {
          $("#main").focus();
          toast("Signed in.");
        }
      } catch (error) {
        setLoginFeedback(error.message || "Could not sign in. Try again.", "error");
      } finally {
        authControls.disabled = false;
        submitLabel.textContent = "Sign in";
      }
    }
  });
  document.addEventListener("reset", event => {
    if(event.target.id==="calcForm") {
      lastResult=null;
      setTimeout(()=>{ const output=$("#resultRoot"); if(output) output.innerHTML='<div class="result-empty">Enter your dimensions and calculate to see an estimate here.</div>'; },0);
    }
  });
  document.addEventListener("change", event => {
    if (event.target.id === "pdfFile") choosePdf(event.target.files?.[0]);
  });
  document.addEventListener("input", event => {
    if (event.target.id === "registerDob") {
      const age = $("#registerAge");
      age.value = event.target.value ? ageFromBirthDate(event.target.value) : "";
    }
  });
  document.addEventListener("input", event => {
    if (event.target.classList.contains("boq-input")) updateBoqTotals();
    else if (event.target.id === "historyFilter") {
      const term=event.target.value.trim().toLowerCase();
      document.querySelectorAll("#historyRoot tr[data-search]").forEach(row => row.hidden=!row.dataset.search.toLowerCase().includes(term));
    }
  });
  document.addEventListener("click", event => { if (event.target.closest("#drawingStage")) stageClick(event); });
  sidebarToggle.addEventListener("click", () => {
    if (window.matchMedia("(max-width: 760px)").matches) {
      sidebar.classList.toggle("open");
    } else {
      shell.classList.toggle("sidebar-hidden");
    }
    updateSidebarToggle();
  });
  themeToggle.addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true);
  });
  window.addEventListener("storage", event => {
    if (event.key === "bw_theme") applyTheme(event.newValue);
  });
  window.addEventListener("resize", () => {
    if (window.matchMedia("(max-width: 760px)").matches) shell.classList.remove("sidebar-hidden");
    else sidebar.classList.remove("open");
    updateSidebarToggle();
  });
  try {
    applyTheme(localStorage.getItem("bw_theme"));
  } catch (error) {
    applyTheme("light");
    toast(`Could not load the saved theme preference: ${error.message}`);
  }
  updateSidebarToggle();
  $("#loginYear").textContent = $("#year").textContent = new Date().getFullYear();
  authPasswordToggle.addEventListener("click", () => setPasswordVisibility(authPassword.type === "password"));
  window.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      sidebar.classList.remove("open");
      updateSidebarToggle();
    }
  });
  $("#modal").addEventListener("cancel", event => {
    if (updateAuthGate() && user) event.preventDefault();
  });
  $("#modal").addEventListener("close", () => {
    if (user) return;
    registrationDraft = null;
    recoveryDraft = null;
    recoveryStage = "";
  });
  initializeBackend();
  if (toolViews.has(launchTool)) setView(launchTool);
  else if (tools.some(tool => tool.id === launchTool)) setView("tool", launchTool);
  else render();
  window.Buildwise = { compute, setView, get premium() { return premium; } };
})();
