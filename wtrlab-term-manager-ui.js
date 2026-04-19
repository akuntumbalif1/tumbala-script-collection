/**
 * TermManager UI Panel v3.0 – Full-featured, robust, plain DOM with scoped CSS.
 * Provides complete graphical interface for managing WTR‑LAB term lists.
 * Load after TermManager console script (wtrlab-term-manager-v3.js).
 */
(function () {
  "use strict";

  if (typeof window.TermManager === "undefined") {
    console.error("TermManager not found. Load the console script first.");
    return;
  }

  const TM = window.TermManager;

  // ---------- Configuration ----------
  const PREFIX = "wtr-tm";
  const Z_INDEX = "999990";
  const PANEL_ID = `${PREFIX}-panel`;
  const MINIMIZE_BTN_ID = `${PREFIX}-minimize-btn`;

  // Local cache for terms (for live search)
  let cachedTerms = [];
  const TERMS_CACHE_KEY = `${PREFIX}_terms_cache`;
  const DEFAULT_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  // Load cached terms from localStorage
  function loadCachedTerms() {
    try {
      const cached = localStorage.getItem(TERMS_CACHE_KEY);
      if (cached) {
        const data = JSON.parse(cached);
        if (Date.now() - data.timestamp < DEFAULT_CACHE_TTL) {
          cachedTerms = data.terms;
          return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function saveCachedTerms(terms) {
    try {
      localStorage.setItem(TERMS_CACHE_KEY, JSON.stringify({ terms, timestamp: Date.now() }));
      cachedTerms = terms;
    } catch (e) {}
  }

  // ---------- Toast System (integrated with console config) ----------
  let toastPosition = 3; // default bottom-right, will be overridden by config

  function getToastContainer() {
    let container = document.getElementById(`${PREFIX}-toast-container`);
    if (!container) {
      container = document.createElement("div");
      container.id = `${PREFIX}-toast-container`;
      container.style.cssText = `
        position: fixed;
        z-index: ${parseInt(Z_INDEX) + 10};
        display: flex;
        flex-direction: column;
        gap: 8px;
        pointer-events: none;
      `;
      document.body.appendChild(container);
    }
    return container;
  }

  function updateToastPositionFromCode(pos) {
    const container = getToastContainer();
    container.style.top = pos === 0 || pos === 1 ? "20px" : "auto";
    container.style.bottom = pos === 2 || pos === 3 ? "20px" : "auto";
    container.style.left = pos === 0 || pos === 2 ? "20px" : "auto";
    container.style.right = pos === 1 || pos === 3 ? "20px" : "auto";
  }

  function showToast(message, type = "info") {
    const container = getToastContainer();
    updateToastPositionFromCode(toastPosition);

    const toast = document.createElement("div");
    toast.className = `${PREFIX}-toast ${PREFIX}-toast-${type}`;
    toast.textContent = message;
    const bgColor = type === "success" ? "#198754" : type === "error" ? "#dc3545" : type === "warning" ? "#ffc107" : "#0dcaf0";
    const textColor = type === "warning" ? "#000" : "#fff";
    toast.style.cssText = `
      background: ${bgColor};
      color: ${textColor};
      padding: 12px 16px;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.2);
      font-size: 14px;
      font-weight: 500;
      pointer-events: auto;
      min-width: 200px;
      max-width: 350px;
      animation: ${PREFIX}-slide-in 0.3s ease;
      transition: opacity 0.3s;
    `;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  // Add toast animation
  const toastAnimationStyle = document.createElement("style");
  toastAnimationStyle.textContent = `
    @keyframes ${PREFIX}-slide-in {
      from { transform: translateX(100%); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  `;
  document.head.appendChild(toastAnimationStyle);

  // ---------- Styles (scoped, WTR-LAB inspired) ----------
  const style = document.createElement("style");
  style.textContent = `
    .${PREFIX}-root {
      --wtr-bg: #f2f3f4;
      --wtr-card-bg: #ffffff;
      --wtr-color: #212529;
      --wtr-color-secondary: #6c757d;
      --wtr-border: #dee2e6;
      --wtr-primary: #fd7e14;
      --wtr-primary-rgb: 253,126,20;
      --wtr-danger: #dc3545;
      --wtr-success: #198754;
      --wtr-warning: #ffc107;
      --wtr-info: #0dcaf0;
      --bs-border-radius: 0.375rem;
      --bs-border-radius-lg: 0.5rem;
      --bs-box-shadow: 0 0.5rem 1rem rgba(0,0,0,0.15);
      --bs-box-shadow-lg: 0 1rem 3rem rgba(0,0,0,0.175);
      font-family: 'Nunito Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    }
    .${PREFIX}-root.${PREFIX}-dark {
      --wtr-bg: #1b1d23;
      --wtr-card-bg: #1f2129;
      --wtr-color: #dee2e6;
      --wtr-color-secondary: #adb5bd;
      --wtr-border: #495057;
    }
    .${PREFIX}-root, .${PREFIX}-root * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    .${PREFIX}-root {
      position: fixed;
      z-index: ${Z_INDEX};
      width: 900px;
      height: 700px;
      background: var(--wtr-card-bg);
      color: var(--wtr-color);
      border-radius: var(--bs-border-radius-lg);
      box-shadow: var(--bs-box-shadow-lg);
      display: flex;
      flex-direction: column;
      border: 1px solid var(--wtr-border);
      overflow: hidden;
      resize: both;
      min-width: 600px;
      min-height: 450px;
    }
    .${PREFIX}-root.${PREFIX}-maximized {
      width: 100vw !important;
      height: 100vh !important;
      top: 0 !important;
      left: 0 !important;
      border-radius: 0;
      resize: none;
    }
    .${PREFIX}-header {
      padding: 10px 16px;
      background: var(--wtr-bg);
      border-bottom: 1px solid var(--wtr-border);
      cursor: move;
      display: flex;
      align-items: center;
      justify-content: space-between;
      user-select: none;
    }
    .${PREFIX}-title {
      font-weight: 700;
      font-size: 16px;
      color: var(--wtr-primary);
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .${PREFIX}-header-actions {
      display: flex;
      gap: 6px;
    }
    .${PREFIX}-header-btn {
      background: transparent;
      border: none;
      color: var(--wtr-color-secondary);
      font-size: 16px;
      cursor: pointer;
      width: 30px;
      height: 30px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--bs-border-radius);
      transition: background 0.15s, color 0.15s;
    }
    .${PREFIX}-header-btn:hover {
      background: rgba(var(--wtr-primary-rgb), 0.1);
      color: var(--wtr-primary);
    }
    .${PREFIX}-tabs {
      display: flex;
      background: var(--wtr-bg);
      border-bottom: 1px solid var(--wtr-border);
      padding: 0 8px;
      overflow-x: auto;
      scrollbar-width: thin;
    }
    .${PREFIX}-tab {
      padding: 10px 14px;
      background: transparent;
      border: none;
      border-bottom: 3px solid transparent;
      color: var(--wtr-color-secondary);
      font-weight: 500;
      font-size: 13px;
      cursor: pointer;
      white-space: nowrap;
      transition: color 0.15s, border-color 0.15s;
    }
    .${PREFIX}-tab:hover {
      color: var(--wtr-color);
    }
    .${PREFIX}-tab.${PREFIX}-active {
      color: var(--wtr-primary);
      border-bottom-color: var(--wtr-primary);
    }
    .${PREFIX}-content {
      flex: 1;
      padding: 16px;
      overflow-y: auto;
      background: var(--wtr-card-bg);
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .${PREFIX}-section {
      background: var(--wtr-bg);
      border: 1px solid var(--wtr-border);
      border-radius: var(--bs-border-radius);
      padding: 14px;
    }
    .${PREFIX}-section-title {
      font-weight: 600;
      margin-bottom: 12px;
      color: var(--wtr-primary);
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }
    .${PREFIX}-input, .${PREFIX}-select, .${PREFIX}-textarea {
      width: 100%;
      padding: 8px 10px;
      background: var(--wtr-card-bg);
      border: 1px solid var(--wtr-border);
      color: var(--wtr-color);
      border-radius: var(--bs-border-radius);
      font-size: 13px;
      margin-bottom: 10px;
    }
    .${PREFIX}-input:focus, .${PREFIX}-select:focus {
      border-color: var(--wtr-primary);
      outline: none;
      box-shadow: 0 0 0 2px rgba(var(--wtr-primary-rgb), 0.2);
    }
    .${PREFIX}-row {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-wrap: wrap;
    }
    .${PREFIX}-btn {
      background: var(--wtr-card-bg);
      border: 1px solid var(--wtr-border);
      color: var(--wtr-color);
      padding: 8px 14px;
      border-radius: var(--bs-border-radius);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }
    .${PREFIX}-btn:hover {
      background: rgba(var(--wtr-primary-rgb), 0.1);
      border-color: var(--wtr-primary);
    }
    .${PREFIX}-btn-primary {
      background: var(--wtr-primary);
      border-color: var(--wtr-primary);
      color: white;
      font-weight: 600;
    }
    .${PREFIX}-btn-primary:hover {
      background: #e06b0c;
    }
    .${PREFIX}-btn-danger {
      background: var(--wtr-danger);
      border-color: var(--wtr-danger);
      color: white;
    }
    .${PREFIX}-btn-danger:hover {
      background: #c82333;
    }
    .${PREFIX}-btn-sm {
      padding: 4px 10px;
      font-size: 12px;
    }
    .${PREFIX}-table-wrapper {
      overflow-x: auto;
      max-height: 400px;
      overflow-y: auto;
      border: 1px solid var(--wtr-border);
      border-radius: var(--bs-border-radius);
    }
    .${PREFIX}-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .${PREFIX}-table th {
      text-align: left;
      padding: 10px 8px;
      background: var(--wtr-bg);
      border-bottom: 2px solid var(--wtr-border);
      font-weight: 600;
      color: var(--wtr-color-secondary);
      position: sticky;
      top: 0;
      z-index: 1;
    }
    .${PREFIX}-table td {
      padding: 8px;
      border-bottom: 1px solid var(--wtr-border);
    }
    .${PREFIX}-table tbody tr:hover {
      background: rgba(var(--wtr-primary-rgb), 0.05);
    }
    .${PREFIX}-pagination {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      margin-top: 12px;
    }
    .${PREFIX}-pagination-btn {
      padding: 6px 10px;
      background: var(--wtr-card-bg);
      border: 1px solid var(--wtr-border);
      color: var(--wtr-color);
      border-radius: var(--bs-border-radius);
      cursor: pointer;
      font-size: 12px;
    }
    .${PREFIX}-pagination-btn:hover:not(:disabled) {
      background: rgba(var(--wtr-primary-rgb), 0.1);
    }
    .${PREFIX}-pagination-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .${PREFIX}-pagination-btn.${PREFIX}-active {
      background: var(--wtr-primary);
      color: white;
      border-color: var(--wtr-primary);
    }
    .${PREFIX}-stats-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
    }
    .${PREFIX}-stat-card {
      background: var(--wtr-card-bg);
      border: 1px solid var(--wtr-border);
      border-radius: var(--bs-border-radius);
      padding: 12px 8px;
      text-align: center;
    }
    .${PREFIX}-stat-value {
      font-size: 28px;
      font-weight: 700;
      color: var(--wtr-primary);
      line-height: 1.2;
    }
    .${PREFIX}-stat-label {
      font-size: 12px;
      color: var(--wtr-color-secondary);
    }
    .${PREFIX}-log {
      background: #0f1115;
      color: #e0e0e0;
      padding: 8px 10px;
      border-radius: var(--bs-border-radius);
      font-family: monospace;
      font-size: 12px;
      max-height: 120px;
      overflow-y: auto;
      white-space: pre-wrap;
      border: 1px solid var(--wtr-border);
    }
    .${PREFIX}-log-entry { margin: 2px 0; }
    .${PREFIX}-log-error { color: #ff7b7b; }
    .${PREFIX}-log-success { color: #6fcf97; }
    .${PREFIX}-status {
      padding: 6px 12px;
      font-size: 12px;
      color: var(--wtr-color-secondary);
      border-top: 1px solid var(--wtr-border);
      background: var(--wtr-bg);
    }
    .${PREFIX}-minimized-btn {
      position: fixed;
      bottom: 20px;
      left: 20px;
      z-index: ${Z_INDEX};
      background: var(--wtr-primary);
      color: white;
      border: none;
      border-radius: 30px;
      padding: 10px 18px;
      font-weight: 600;
      box-shadow: var(--bs-box-shadow);
      cursor: pointer;
      display: none;
      align-items: center;
      gap: 8px;
      font-size: 14px;
    }
    .${PREFIX}-minimized-btn:hover {
      background: #e06b0c;
    }
    .${PREFIX}-progress {
      height: 8px;
      background: var(--wtr-bg);
      border-radius: 4px;
      overflow: hidden;
      margin: 8px 0;
    }
    .${PREFIX}-progress-bar {
      height: 100%;
      background: var(--wtr-primary);
      width: 0%;
      transition: width 0.3s;
    }
    .${PREFIX}-modal-overlay {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background: rgba(0,0,0,0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: ${Z_INDEX}1;
    }
    .${PREFIX}-modal {
      background: var(--wtr-card-bg);
      border: 1px solid var(--wtr-border);
      border-radius: var(--bs-border-radius-lg);
      padding: 20px;
      max-width: 400px;
      width: 90%;
    }
    .${PREFIX}-modal-title {
      font-size: 16px;
      font-weight: 600;
      margin-bottom: 12px;
    }
    .${PREFIX}-modal-actions {
      display: flex;
      gap: 8px;
      justify-content: flex-end;
      margin-top: 16px;
    }
    .${PREFIX}-checkbox-label {
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      font-size: 13px;
      margin-bottom: 10px;
    }
    .${PREFIX}-settings-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 16px;
    }
    .${PREFIX}-modal .${PREFIX}-input {
      margin-bottom: 12px;
    }
    .${PREFIX}-modal label {
      display: block;
      margin-bottom: 4px;
      font-size: 13px;
      color: var(--wtr-color-secondary);
    }
  `;
  document.head.appendChild(style);

  // ---------- State ----------
  let panel, minimizeBtn, contentDiv, statusDiv;
  let currentTab = "dashboard";
  let isMaximized = false;
  let isMinimized = false;
  let dragState = { dragging: false, offsetX: 0, offsetY: 0 };

  // Search state
  let searchQuery = "";
  let searchField = "both";
  let showTermId = false;
  let currentPage = 1;
  let pageSize = 20;
  let filteredTerms = [];

  // Duplicates subtab
  let currentDuplicateField = "translation";

  // Helper: safe query within content area
  function $(selector) {
    return contentDiv ? contentDiv.querySelector(selector) : null;
  }
  function $$(selector) {
    return contentDiv ? contentDiv.querySelectorAll(selector) : [];
  }

  // Theme detection
  function updateTheme() {
    const isDark = document.documentElement.getAttribute("data-bs-theme") === "dark" || document.body.classList.contains("dark-mode");
    if (panel) panel.classList.toggle(`${PREFIX}-dark`, isDark);
  }
  const themeObserver = new MutationObserver(updateTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-bs-theme"] });

  // Load toast position from console config
  function syncToastPositionFromConfig() {
    try {
      const cfg = TM.getConfig();
      if (typeof cfg.toastPosition === "number") {
        toastPosition = cfg.toastPosition;
      }
    } catch (e) {}
  }

  // ---------- Build UI ----------
  function createPanel() {
    panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.className = `${PREFIX}-root`;
    updateTheme();

    // Header
    const header = document.createElement("div");
    header.className = `${PREFIX}-header`;
    header.innerHTML = `
      <span class="${PREFIX}-title">🧪 Term Manager</span>
      <div class="${PREFIX}-header-actions">
        <button class="${PREFIX}-header-btn" data-action="minimize" title="Minimize">─</button>
        <button class="${PREFIX}-header-btn" data-action="maximize" title="Maximize">□</button>
        <button class="${PREFIX}-header-btn" data-action="close" title="Close">✕</button>
      </div>
    `;
    panel.appendChild(header);
    setupDragging(header);

    // Tabs
    const tabs = document.createElement("div");
    tabs.className = `${PREFIX}-tabs`;
    const tabNames = ["Dashboard", "Search", "Add/Import", "Duplicates", "Redundant", "Bulk", "Titles", "Settings"];
    tabNames.forEach((name) => {
      const tab = document.createElement("button");
      tab.className = `${PREFIX}-tab`;
      if (name.toLowerCase() === currentTab) tab.classList.add(`${PREFIX}-active`);
      tab.textContent = name;
      tab.dataset.tab = name.toLowerCase();
      tab.addEventListener("click", () => switchTab(name.toLowerCase()));
      tabs.appendChild(tab);
    });
    panel.appendChild(tabs);

    // Content container
    contentDiv = document.createElement("div");
    contentDiv.className = `${PREFIX}-content`;
    panel.appendChild(contentDiv);

    // Status bar
    statusDiv = document.createElement("div");
    statusDiv.className = `${PREFIX}-status`;
    statusDiv.textContent = "Ready";
    panel.appendChild(statusDiv);

    document.body.appendChild(panel);
    renderTabContent();

    // Minimized button
    minimizeBtn = document.createElement("button");
    minimizeBtn.id = MINIMIZE_BTN_ID;
    minimizeBtn.className = `${PREFIX}-minimized-btn`;
    minimizeBtn.innerHTML = `📋 Term Manager`;
    minimizeBtn.addEventListener("click", restoreFromMinimize);
    document.body.appendChild(minimizeBtn);

    // Initial position
    panel.style.top = "60px";
    panel.style.left = "calc(50% - 450px)";

    header.querySelector('[data-action="minimize"]').addEventListener("click", minimize);
    header.querySelector('[data-action="maximize"]').addEventListener("click", toggleMaximize);
    header.querySelector('[data-action="close"]').addEventListener("click", closePanel);
  }

  function switchTab(tabId) {
    currentTab = tabId;
    panel.querySelectorAll(`.${PREFIX}-tab`).forEach((t) => {
      t.classList.toggle(`${PREFIX}-active`, t.dataset.tab === tabId);
    });
    renderTabContent();
  }

  function renderTabContent() {
    contentDiv.innerHTML = "";
    switch (currentTab) {
      case "dashboard":
        renderDashboard();
        break;
      case "search":
        renderSearch();
        break;
      case "add/import":
        renderAddImport();
        break;
      case "duplicates":
        renderDuplicates();
        break;
      case "redundant":
        renderRedundant();
        break;
      case "bulk":
        renderBulk();
        break;
      case "titles":
        renderTitles();
        break;
      case "settings":
        renderSettings();
        break;
    }
  }

  // ---------- Dashboard ----------
  function renderDashboard() {
    contentDiv.innerHTML = `
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">📊 Statistics</div>
        <div id="${PREFIX}-stats-container">Loading...</div>
        <button class="${PREFIX}-btn ${PREFIX}-btn-primary" id="${PREFIX}-refresh-stats" style="margin-top:10px;">Refresh Stats</button>
      </div>
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">🎯 Term Quota</div>
        <div id="${PREFIX}-quota-container">Loading...</div>
      </div>
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">⚡ Quick Actions</div>
        <div class="${PREFIX}-row">
          <button class="${PREFIX}-btn ${PREFIX}-btn-primary" id="${PREFIX}-smart-capture">Smart Capture</button>
          <button class="${PREFIX}-btn" id="${PREFIX}-visit-missing">Visit Missing Novels</button>
        </div>
      </div>
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">📋 Log</div>
        <div id="${PREFIX}-log" class="${PREFIX}-log"></div>
        <button class="${PREFIX}-btn ${PREFIX}-btn-sm" id="${PREFIX}-clear-log" style="margin-top:6px;">Clear Log</button>
      </div>
    `;
    $(`#${PREFIX}-refresh-stats`).addEventListener("click", loadDashboardStats);
    $(`#${PREFIX}-smart-capture`).addEventListener("click", smartCaptureHandler);
    $(`#${PREFIX}-visit-missing`).addEventListener("click", visitMissingHandler);
    $(`#${PREFIX}-clear-log`).addEventListener("click", clearLog);
    loadDashboardStats();
    loadQuota();
  }

  async function loadDashboardStats() {
    const container = $(`#${PREFIX}-stats-container`);
    if (!container) return;
    try {
      const terms = cachedTerms.length ? cachedTerms : await TM.getTerms();
      if (!cachedTerms.length) saveCachedTerms(terms);
      const global = terms.filter((t) => !t[4] || t[4].length === 0).length;
      const filtered = terms.filter((t) => t[4] && t[4].length > 0);
      const novelSet = new Set(filtered.flatMap((t) => t[4]));
      container.innerHTML = `
        <div class="${PREFIX}-stats-grid">
          <div class="${PREFIX}-stat-card"><div class="${PREFIX}-stat-value">${terms.length}</div><div class="${PREFIX}-stat-label">Total</div></div>
          <div class="${PREFIX}-stat-card"><div class="${PREFIX}-stat-value">${global}</div><div class="${PREFIX}-stat-label">Global</div></div>
          <div class="${PREFIX}-stat-card"><div class="${PREFIX}-stat-value">${filtered.length}</div><div class="${PREFIX}-stat-label">Novel-specific</div></div>
          <div class="${PREFIX}-stat-card"><div class="${PREFIX}-stat-value">${novelSet.size}</div><div class="${PREFIX}-stat-label">Unique Novels</div></div>
        </div>
      `;
      setStatus(`Stats loaded: ${terms.length} terms`);
    } catch (e) {
      showToast(`Stats error: ${e.message}`, "error");
      log(`Stats error: ${e.message}`, "error");
    }
  }

  async function loadQuota() {
    const container = $(`#${PREFIX}-quota-container`);
    if (!container) return;
    try {
      const ctx = TM.getPageContext();
      if (ctx.type === "profile" && ctx.termQuota) {
        const q = ctx.termQuota;
        const percent = (q.used / q.limit) * 100;
        container.innerHTML = `
          <div>Used: ${q.used} / ${q.limit}</div>
          <div class="${PREFIX}-progress"><div class="${PREFIX}-progress-bar" style="width:${percent}%"></div></div>
        `;
      } else {
        container.textContent = "Not available on this page.";
      }
    } catch (e) {}
  }

  async function smartCaptureHandler() {
    await TM.smartCapture();
    showToast("Smart capture executed", "success");
    loadDashboardStats();
  }

  async function visitMissingHandler() {
    if (typeof TM.visitMissingNovels !== "function") {
      showToast("visitMissingNovels not available", "error");
      return;
    }
    await TM.visitMissingNovels();
    showToast("Opened missing novel pages", "info");
  }

  // ---------- Logging & Status ----------
  function log(message, type = "info") {
    const logDiv = $(`#${PREFIX}-log`);
    if (logDiv) {
      const entry = document.createElement("div");
      entry.className = `${PREFIX}-log-entry ${type === "error" ? PREFIX + "-log-error" : PREFIX + "-log-success"}`;
      entry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
      logDiv.appendChild(entry);
      logDiv.scrollTop = logDiv.scrollHeight;
    }
    console.log(`[TM UI] ${message}`);
  }
  function setStatus(text) {
    if (statusDiv) statusDiv.textContent = text;
  }
  function clearLog() {
    const logDiv = $(`#${PREFIX}-log`);
    if (logDiv) logDiv.innerHTML = "";
  }

  // ---------- Search Tab (Live Search, Table, Pagination) ----------
  function renderSearch() {
    contentDiv.innerHTML = `
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">🔍 Search & Filter Terms</div>
        <div class="${PREFIX}-row">
          <input type="text" id="${PREFIX}-search-query" placeholder="Live search..." class="${PREFIX}-input" style="flex:1;" value="${searchQuery}">
          <select id="${PREFIX}-search-field" class="${PREFIX}-select" style="width:auto;">
            <option value="both" ${searchField === "both" ? "selected" : ""}>Both</option>
            <option value="source" ${searchField === "source" ? "selected" : ""}>Source</option>
            <option value="translation" ${searchField === "translation" ? "selected" : ""}>Translation</option>
          </select>
        </div>
        <div class="${PREFIX}-row">
          <label class="${PREFIX}-checkbox-label">
            <input type="checkbox" id="${PREFIX}-show-term-id" ${showTermId ? "checked" : ""}> Show Term ID
          </label>
          <div style="flex:1;"></div>
          <button class="${PREFIX}-btn ${PREFIX}-btn-sm" id="${PREFIX}-refresh-cache">🔄 Refresh Cache</button>
          <button class="${PREFIX}-btn ${PREFIX}-btn-sm" id="${PREFIX}-export-btn">📁 Export (JSON)</button>
        </div>
        <div class="${PREFIX}-row">
          <label>Show:</label>
          <select id="${PREFIX}-page-size" class="${PREFIX}-select" style="width:auto;">
            <option value="10" ${pageSize === 10 ? "selected" : ""}>10</option>
            <option value="20" ${pageSize === 20 ? "selected" : ""}>20</option>
            <option value="50" ${pageSize === 50 ? "selected" : ""}>50</option>
            <option value="100" ${pageSize === 100 ? "selected" : ""}>100</option>
            <option value="9999" ${pageSize === 9999 ? "selected" : ""}>All</option>
          </select>
          <span style="margin-left:auto;font-size:12px;color:var(--wtr-color-secondary);">
            Total: <span id="${PREFIX}-total-count">0</span> terms
          </span>
        </div>
      </div>
      <div class="${PREFIX}-section" style="padding:0;overflow:hidden;">
        <div class="${PREFIX}-table-wrapper" id="${PREFIX}-table-wrapper">
          <table class="${PREFIX}-table" id="${PREFIX}-terms-table">
            <thead><tr id="${PREFIX}-table-header"></tr></thead>
            <tbody id="${PREFIX}-table-body"></tbody>
          </table>
        </div>
        <div id="${PREFIX}-pagination" class="${PREFIX}-pagination"></div>
      </div>
    `;

    const searchInput = $(`#${PREFIX}-search-query`);
    const fieldSelect = $(`#${PREFIX}-search-field`);
    const showIdCheck = $(`#${PREFIX}-show-term-id`);
    const pageSizeSelect = $(`#${PREFIX}-page-size`);

    searchInput.addEventListener(
      "input",
      debounce(() => {
        searchQuery = searchInput.value;
        searchField = fieldSelect.value;
        currentPage = 1;
        performLiveSearch();
      }, 300),
    );

    fieldSelect.addEventListener("change", () => {
      searchField = fieldSelect.value;
      currentPage = 1;
      performLiveSearch();
    });

    showIdCheck.addEventListener("change", () => {
      showTermId = showIdCheck.checked;
      renderTable();
    });

    pageSizeSelect.addEventListener("change", () => {
      pageSize = parseInt(pageSizeSelect.value);
      currentPage = 1;
      renderTable();
    });

    $(`#${PREFIX}-refresh-cache`).addEventListener("click", refreshTermsCache);
    $(`#${PREFIX}-export-btn`).addEventListener("click", exportHandler);

    loadTermsForSearch();
  }

  async function loadTermsForSearch() {
    setStatus("Loading terms...");
    if (loadCachedTerms() && cachedTerms.length) {
      performLiveSearch();
      setStatus(`Loaded ${cachedTerms.length} terms from cache`);
    } else {
      await refreshTermsCache();
    }
  }

  async function refreshTermsCache() {
    setStatus("Fetching terms from server...");
    try {
      const terms = await TM.getTerms();
      saveCachedTerms(terms);
      performLiveSearch();
      setStatus(`Loaded ${terms.length} terms from server`);
      log(`Cache refreshed: ${terms.length} terms`);
    } catch (e) {
      showToast(`Refresh failed: ${e.message}`, "error");
      setStatus("Failed to refresh cache");
    }
  }

  function performLiveSearch() {
    if (!cachedTerms.length) {
      filteredTerms = [];
    } else {
      const query = searchQuery.toLowerCase();
      filteredTerms = cachedTerms.filter((term) => {
        const source = String(term[1] || "").toLowerCase();
        const translation = String(term[2] || "").toLowerCase();
        if (searchField === "source") return source.includes(query);
        if (searchField === "translation") return translation.includes(query);
        return source.includes(query) || translation.includes(query);
      });
    }
    currentPage = 1;
    renderTable();
  }

  function renderTable() {
    const headerRow = $(`#${PREFIX}-table-header`);
    let headers = [];
    if (showTermId) headers.push("ID");
    headers.push("Source", "Translation", "Filter", "Actions");
    headerRow.innerHTML = headers.map((h) => `<th>${h}</th>`).join("");

    const totalPages = Math.ceil(filteredTerms.length / pageSize);
    const start = (currentPage - 1) * pageSize;
    const end = Math.min(start + pageSize, filteredTerms.length);
    const pageTerms = filteredTerms.slice(start, end);

    const tbody = $(`#${PREFIX}-table-body`);
    if (pageTerms.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${headers.length}" style="text-align:center;padding:20px;">No terms found</td></tr>`;
    } else {
      tbody.innerHTML = pageTerms
        .map((term) => {
          const id = term[0];
          const source = escapeHtml(term[1] || "");
          const translation = escapeHtml(term[2] || "");
          const filter = (term[4] || []).join(", ") || "Global";
          let row = "";
          if (showTermId) row += `<td style="font-family:monospace;font-size:11px;">${id}</td>`;
          row += `<td>${source}</td><td>${translation}</td><td>${filter}</td>`;
          row += `<td>
          <button class="${PREFIX}-btn ${PREFIX}-btn-sm" data-action="edit" data-id="${id}">Edit</button>
          <button class="${PREFIX}-btn ${PREFIX}-btn-sm ${PREFIX}-btn-danger" data-action="delete" data-id="${id}">Delete</button>
        </td>`;
          return `<tr>${row}</tr>`;
        })
        .join("");

      tbody.querySelectorAll('[data-action="edit"]').forEach((btn) => {
        btn.addEventListener("click", () => openEditModal(btn.dataset.id));
      });
      tbody.querySelectorAll('[data-action="delete"]').forEach((btn) => {
        btn.addEventListener("click", () => openDeleteConfirm(btn.dataset.id));
      });
    }

    $(`#${PREFIX}-total-count`).textContent = filteredTerms.length;
    renderPagination(totalPages);
  }

  function renderPagination(totalPages) {
    const paginationDiv = $(`#${PREFIX}-pagination`);
    if (totalPages <= 1) {
      paginationDiv.innerHTML = "";
      return;
    }
    let html = `
      <button class="${PREFIX}-pagination-btn" data-page="first" ${currentPage === 1 ? "disabled" : ""}>«</button>
      <button class="${PREFIX}-pagination-btn" data-page="prev" ${currentPage === 1 ? "disabled" : ""}>‹</button>
    `;
    const maxVisible = 5;
    let startPage = Math.max(1, currentPage - Math.floor(maxVisible / 2));
    let endPage = Math.min(totalPages, startPage + maxVisible - 1);
    if (endPage - startPage < maxVisible - 1) startPage = Math.max(1, endPage - maxVisible + 1);
    for (let i = startPage; i <= endPage; i++) {
      html += `<button class="${PREFIX}-pagination-btn ${i === currentPage ? PREFIX + "-active" : ""}" data-page="${i}">${i}</button>`;
    }
    html += `
      <button class="${PREFIX}-pagination-btn" data-page="next" ${currentPage === totalPages ? "disabled" : ""}>›</button>
      <button class="${PREFIX}-pagination-btn" data-page="last" ${currentPage === totalPages ? "disabled" : ""}>»</button>
      <span class="${PREFIX}-pagination-info">Page ${currentPage} of ${totalPages}</span>
    `;
    paginationDiv.innerHTML = html;
    paginationDiv.querySelectorAll("[data-page]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const page = btn.dataset.page;
        if (page === "first") currentPage = 1;
        else if (page === "prev") currentPage = Math.max(1, currentPage - 1);
        else if (page === "next") currentPage = Math.min(totalPages, currentPage + 1);
        else if (page === "last") currentPage = totalPages;
        else currentPage = parseInt(page);
        renderTable();
        $(`#${PREFIX}-table-wrapper`).scrollTop = 0;
      });
    });
  }

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  function debounce(fn, delay) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delay);
    };
  }

  // Edit/Delete Modals
  function openEditModal(termId) {
    const term = cachedTerms.find((t) => t[0] == termId);
    if (!term) return;
    const modal = document.createElement("div");
    modal.className = `${PREFIX}-modal-overlay`;
    modal.innerHTML = `
      <div class="${PREFIX}-modal">
        <div class="${PREFIX}-modal-title">Edit Term</div>
        <label>Source</label>
        <input type="text" id="${PREFIX}-edit-from" class="${PREFIX}-input" value="${escapeHtml(term[1] || "")}">
        <label>Translation</label>
        <input type="text" id="${PREFIX}-edit-to" class="${PREFIX}-input" value="${escapeHtml(term[2] || "")}">
        <label>Filter (comma-separated IDs)</label>
        <input type="text" id="${PREFIX}-edit-filter" class="${PREFIX}-input" value="${(term[4] || []).join(", ")}">
        <div class="${PREFIX}-modal-actions">
          <button class="${PREFIX}-btn" id="${PREFIX}-edit-cancel">Cancel</button>
          <button class="${PREFIX}-btn ${PREFIX}-btn-primary" id="${PREFIX}-edit-save">Save</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector(`#${PREFIX}-edit-cancel`).addEventListener("click", () => modal.remove());
    modal.querySelector(`#${PREFIX}-edit-save`).addEventListener("click", async () => {
      const from = modal.querySelector(`#${PREFIX}-edit-from`).value.trim();
      const to = modal.querySelector(`#${PREFIX}-edit-to`).value.trim();
      const filterStr = modal.querySelector(`#${PREFIX}-edit-filter`).value.trim();
      const filter = filterStr
        ? filterStr
            .split(",")
            .map((s) => parseInt(s.trim()))
            .filter((n) => !isNaN(n))
        : [];
      try {
        await TM.editTerm(termId, { from, to, filter });
        showToast("Term updated", "success");
        modal.remove();
        await refreshTermsCache();
      } catch (e) {
        showToast(`Edit failed: ${e.message}`, "error");
      }
    });
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.remove();
    });
  }

  function openDeleteConfirm(termId) {
    const modal = document.createElement("div");
    modal.className = `${PREFIX}-modal-overlay`;
    modal.innerHTML = `
      <div class="${PREFIX}-modal">
        <div class="${PREFIX}-modal-title">Confirm Delete</div>
        <p>Delete term <strong>${termId}</strong>?</p>
        <div class="${PREFIX}-modal-actions">
          <button class="${PREFIX}-btn" id="${PREFIX}-delete-cancel">Cancel</button>
          <button class="${PREFIX}-btn ${PREFIX}-btn-danger" id="${PREFIX}-delete-confirm">Delete</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector(`#${PREFIX}-delete-cancel`).addEventListener("click", () => modal.remove());
    modal.querySelector(`#${PREFIX}-delete-confirm`).addEventListener("click", async () => {
      modal.remove();
      try {
        await TM.deleteTermsBatch([termId], true);
        showToast("Term deleted", "success");
        await refreshTermsCache();
      } catch (e) {
        showToast(`Delete failed: ${e.message}`, "error");
      }
    });
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.remove();
    });
  }

  async function exportHandler() {
    await TM.exportTerms();
    showToast("Export started", "success");
  }

  // ---------- Add/Import Tab ----------
  function renderAddImport() {
    contentDiv.innerHTML = `
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">➕ Add Single Term</div>
        <input type="text" id="${PREFIX}-add-from" placeholder="Source (original)" class="${PREFIX}-input">
        <input type="text" id="${PREFIX}-add-to" placeholder="Translation" class="${PREFIX}-input">
        <input type="text" id="${PREFIX}-add-filter" placeholder="Novel IDs (comma-separated, optional)" class="${PREFIX}-input">
        <label class="${PREFIX}-checkbox-label">
          <input type="checkbox" id="${PREFIX}-check-duplicate"> Check for duplicates
        </label>
        <button class="${PREFIX}-btn ${PREFIX}-btn-primary" id="${PREFIX}-add-term-btn">Add Term</button>
      </div>
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">📁 Import Terms</div>
        <input type="file" id="${PREFIX}-import-file" accept=".json,.csv" class="${PREFIX}-input">
        <select id="${PREFIX}-import-format" class="${PREFIX}-select">
          <option value="json">JSON</option>
          <option value="csv">CSV</option>
        </select>
        <button class="${PREFIX}-btn ${PREFIX}-btn-primary" id="${PREFIX}-import-btn">Import</button>
      </div>
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">📚 Bulk Library Import</div>
        <button class="${PREFIX}-btn" id="${PREFIX}-import-library-btn">Import Titles from Library</button>
      </div>
    `;
    $(`#${PREFIX}-add-term-btn`).addEventListener("click", addTermHandler);
    $(`#${PREFIX}-import-btn`).addEventListener("click", importHandler);
    $(`#${PREFIX}-import-library-btn`).addEventListener("click", importLibraryHandler);
  }

  async function addTermHandler() {
    const from = $(`#${PREFIX}-add-from`).value.trim();
    const to = $(`#${PREFIX}-add-to`).value.trim();
    const filterStr = $(`#${PREFIX}-add-filter`).value.trim();
    const checkDup = $(`#${PREFIX}-check-duplicate`).checked;
    if (!from || !to) {
      showToast("Source and translation required", "error");
      return;
    }
    const filter = filterStr
      ? filterStr
          .split(",")
          .map((s) => parseInt(s.trim()))
          .filter((n) => !isNaN(n))
      : null;
    try {
      await TM.addTerm(from, to, filter, null, checkDup);
      showToast(`Added: ${from} → ${to}`, "success");
      refreshTermsCache();
      if (currentTab === "dashboard") loadDashboardStats();
    } catch (e) {
      showToast(`Add failed: ${e.message}`, "error");
    }
  }

  async function importHandler() {
    const fileInput = $(`#${PREFIX}-import-file`);
    const format = $(`#${PREFIX}-import-format`).value;
    if (!fileInput.files[0]) {
      showToast("Select a file", "error");
      return;
    }
    try {
      await TM.importTermsFromFile(fileInput.files[0], format);
      showToast("Import completed", "success");
      refreshTermsCache();
      if (currentTab === "dashboard") loadDashboardStats();
    } catch (e) {
      showToast(`Import failed: ${e.message}`, "error");
    }
  }

  async function importLibraryHandler() {
    const count = await TM.importTitlesFromLibraryAPI();
    showToast(`Imported ${count} titles from library`, "success");
    if (currentTab === "titles") loadTitlesTable();
  }

  // ---------- Duplicates Tab ----------
  function renderDuplicates() {
    contentDiv.innerHTML = `
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">🔄 Duplicate Terms</div>
        <div class="${PREFIX}-row">
          <button class="${PREFIX}-btn" data-field="translation">Translation Duplicates</button>
          <button class="${PREFIX}-btn" data-field="source">Source Duplicates</button>
        </div>
        <div id="${PREFIX}-duplicates-content" style="margin-top:12px;"></div>
        <div class="${PREFIX}-row" style="margin-top:12px;">
          <button class="${PREFIX}-btn ${PREFIX}-btn-danger" id="${PREFIX}-resolve-all-duplicates">Resolve All</button>
        </div>
      </div>
    `;
    contentDiv.querySelectorAll("[data-field]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentDuplicateField = btn.dataset.field;
        loadDuplicates(currentDuplicateField);
      });
    });
    $(`#${PREFIX}-resolve-all-duplicates`).addEventListener("click", resolveAllDuplicatesHandler);
    loadDuplicates("translation");
  }

  async function loadDuplicates(field) {
    const container = $(`#${PREFIX}-duplicates-content`);
    if (!container) return;
    try {
      const dups = await TM.findDuplicates(field);
      if (!dups.length) {
        container.innerHTML = "<p>No duplicates found.</p>";
        return;
      }
      let html = `<table class="${PREFIX}-table"><tr><th>Value</th><th>Count</th><th>Actions</th></tr>`;
      dups.forEach((g) => {
        html += `<tr><td>${escapeHtml(g.value)}</td><td>${g.count}</td>
          <td><button class="${PREFIX}-btn ${PREFIX}-btn-sm" data-resolve="${field}" data-value="${escapeHtml(g.value)}">Resolve</button></td></tr>`;
      });
      html += "</table>";
      container.innerHTML = html;
      container.querySelectorAll("[data-resolve]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          await TM.removeDuplicates(btn.dataset.resolve, true);
          showToast(`Resolved duplicates for ${btn.dataset.resolve}`, "success");
          loadDuplicates(btn.dataset.resolve);
          refreshTermsCache();
        });
      });
    } catch (e) {
      showToast(`Failed to load duplicates: ${e.message}`, "error");
    }
  }

  async function resolveAllDuplicatesHandler() {
    await TM.removeDuplicates("translation", true);
    await TM.removeDuplicates("source", true);
    showToast("Resolved all duplicates", "success");
    loadDuplicates(currentDuplicateField);
    refreshTermsCache();
  }

  // ---------- Redundant Tab ----------
  function renderRedundant() {
    contentDiv.innerHTML = `
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">🔄 Redundant Terms</div>
        <div id="${PREFIX}-redundant-content">Loading...</div>
        <div class="${PREFIX}-row" style="margin-top:12px;">
          <button class="${PREFIX}-btn" id="${PREFIX}-preview-merge">Preview Merge</button>
          <button class="${PREFIX}-btn ${PREFIX}-btn-danger" id="${PREFIX}-merge-all">Merge All</button>
        </div>
      </div>
    `;
    $(`#${PREFIX}-preview-merge`).addEventListener("click", () => mergeRedundantHandler(false));
    $(`#${PREFIX}-merge-all`).addEventListener("click", () => mergeRedundantHandler(true));
    loadRedundant();
  }

  async function loadRedundant() {
    const container = $(`#${PREFIX}-redundant-content`);
    if (!container) return;
    try {
      const redun = await TM.findRedundant();
      if (!redun.length) {
        container.innerHTML = "<p>No redundant terms.</p>";
        return;
      }
      let html = `<table class="${PREFIX}-table"><tr><th>Translation</th><th>Source</th><th>Count</th><th>Merged Filter</th></tr>`;
      redun.forEach((r) => {
        html += `<tr><td>${escapeHtml(r.translation)}</td><td>${escapeHtml(r.source)}</td><td>${r.count}</td><td>${r.combinedFilter.join(", ")}</td></tr>`;
      });
      html += "</table>";
      container.innerHTML = html;
    } catch (e) {
      showToast(`Failed to load redundant: ${e.message}`, "error");
    }
  }

  async function mergeRedundantHandler(execute) {
    await TM.mergeRedundant(execute);
    showToast(`${execute ? "Merged" : "Previewed"} redundant terms`, "success");
    loadRedundant();
    refreshTermsCache();
  }

  // ---------- Bulk Tab ----------
  function renderBulk() {
    contentDiv.innerHTML = `
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">🗑️ Delete by Novel ID</div>
        <input type="text" id="${PREFIX}-bulk-novel-ids" placeholder="Novel raw IDs (comma-separated)" class="${PREFIX}-input">
        <div class="${PREFIX}-row">
          <button class="${PREFIX}-btn" id="${PREFIX}-preview-delete-novel">Preview</button>
          <button class="${PREFIX}-btn ${PREFIX}-btn-danger" id="${PREFIX}-delete-novel">Delete</button>
        </div>
      </div>
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">🗑️ Delete by Text</div>
        <input type="text" id="${PREFIX}-bulk-text" placeholder="Text to match" class="${PREFIX}-input">
        <select id="${PREFIX}-bulk-field" class="${PREFIX}-select">
          <option value="translation">Translation</option>
          <option value="source">Source</option>
        </select>
        <div class="${PREFIX}-row">
          <button class="${PREFIX}-btn" id="${PREFIX}-preview-delete-text">Preview</button>
          <button class="${PREFIX}-btn ${PREFIX}-btn-danger" id="${PREFIX}-delete-text">Delete</button>
        </div>
      </div>
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">🚚 Move Terms</div>
        <input type="text" id="${PREFIX}-move-term-ids" placeholder="Term IDs (comma-separated)" class="${PREFIX}-input">
        <input type="text" id="${PREFIX}-move-target-id" placeholder="Target Novel ID" class="${PREFIX}-input">
        <div class="${PREFIX}-row">
          <button class="${PREFIX}-btn" id="${PREFIX}-preview-move">Preview</button>
          <button class="${PREFIX}-btn ${PREFIX}-btn-primary" id="${PREFIX}-move-execute">Move</button>
        </div>
      </div>
    `;
    $(`#${PREFIX}-preview-delete-novel`).addEventListener("click", () => deleteByNovelHandler(false));
    $(`#${PREFIX}-delete-novel`).addEventListener("click", () => deleteByNovelHandler(true));
    $(`#${PREFIX}-preview-delete-text`).addEventListener("click", () => deleteByTextHandler(false));
    $(`#${PREFIX}-delete-text`).addEventListener("click", () => deleteByTextHandler(true));
    $(`#${PREFIX}-preview-move`).addEventListener("click", () => moveTermsHandler(false));
    $(`#${PREFIX}-move-execute`).addEventListener("click", () => moveTermsHandler(true));
  }

  async function deleteByNovelHandler(execute) {
    const ids = $(`#${PREFIX}-bulk-novel-ids`)
      .value.split(",")
      .map((s) => parseInt(s.trim()))
      .filter((n) => !isNaN(n));
    if (!ids.length) {
      showToast("Enter novel IDs", "error");
      return;
    }
    await TM.deleteTermsByNovel(ids, execute);
    showToast(`${execute ? "Deleted" : "Previewed"} terms for novels`, "success");
    if (execute) refreshTermsCache();
  }

  async function deleteByTextHandler(execute) {
    const text = $(`#${PREFIX}-bulk-text`).value.trim();
    const field = $(`#${PREFIX}-bulk-field`).value;
    if (!text) {
      showToast("Enter text", "error");
      return;
    }
    await TM.deleteTermsByText(text, execute, field);
    showToast(`${execute ? "Deleted" : "Previewed"} terms`, "success");
    if (execute) refreshTermsCache();
  }

  async function moveTermsHandler(execute) {
    const termIds = $(`#${PREFIX}-move-term-ids`)
      .value.split(",")
      .map((s) => s.trim());
    const target = parseInt($(`#${PREFIX}-move-target-id`).value);
    if (!termIds.length || isNaN(target)) {
      showToast("Invalid input", "error");
      return;
    }
    await TM.moveTermsByIds(termIds, target, execute);
    showToast(`${execute ? "Moved" : "Previewed"} terms`, "success");
    if (execute) refreshTermsCache();
  }

  // ---------- Titles Tab ----------
  function renderTitles() {
    contentDiv.innerHTML = `
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">📖 Title Cache</div>
        <div class="${PREFIX}-row">
          <button class="${PREFIX}-btn" id="${PREFIX}-scan-page">Scan Current Page</button>
          <button class="${PREFIX}-btn" id="${PREFIX}-import-library-titles">Import from Library</button>
        </div>
        <div id="${PREFIX}-titles-table" style="margin-top:12px;max-height:300px;overflow-y:auto;"></div>
      </div>
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">➕ Add Title Manually</div>
        <input type="text" id="${PREFIX}-add-title-id" placeholder="Raw ID" class="${PREFIX}-input">
        <input type="text" id="${PREFIX}-add-title-text" placeholder="Title" class="${PREFIX}-input">
        <button class="${PREFIX}-btn ${PREFIX}-btn-primary" id="${PREFIX}-add-title-btn">Add Title</button>
      </div>
    `;
    $(`#${PREFIX}-scan-page`).addEventListener("click", scanPageHandler);
    $(`#${PREFIX}-import-library-titles`).addEventListener("click", importLibraryHandler);
    $(`#${PREFIX}-add-title-btn`).addEventListener("click", addTitleHandler);
    loadTitlesTable();
  }

  async function loadTitlesTable() {
    const stored = TM.getStoredTitles();
    const container = $(`#${PREFIX}-titles-table`);
    if (!stored.size) {
      container.innerHTML = "<p>No cached titles.</p>";
      return;
    }
    let html = `<table class="${PREFIX}-table"><tr><th>Raw ID</th><th>Title</th></tr>`;
    for (let [id, title] of stored) {
      html += `<tr><td>${id}</td><td>${escapeHtml(title)}</td></tr>`;
    }
    html += "</table>";
    container.innerHTML = html;
  }

  function scanPageHandler() {
    TM.captureCurrentPage();
    showToast("Page scanned", "success");
    loadTitlesTable();
  }

  function addTitleHandler() {
    const id = parseInt($(`#${PREFIX}-add-title-id`).value);
    const title = $(`#${PREFIX}-add-title-text`).value.trim();
    if (!id || !title) {
      showToast("ID and title required", "error");
      return;
    }
    TM.setTitle(id, title);
    showToast("Title added", "success");
    loadTitlesTable();
  }

  // ---------- Settings Tab ----------
  function renderSettings() {
    contentDiv.innerHTML = `
      <div class="${PREFIX}-section">
        <div class="${PREFIX}-section-title">⚙️ Configuration</div>
        <form id="${PREFIX}-settings-form">
          <div class="${PREFIX}-settings-grid">
            <div><label class="${PREFIX}-stat-label">Request Delay (ms)</label><input type="number" id="${PREFIX}-setting-requestDelayMs" class="${PREFIX}-input" min="0" step="50"></div>
            <div><label class="${PREFIX}-stat-label">Terms Cache TTL (ms)</label><input type="number" id="${PREFIX}-setting-cacheTtlTerms" class="${PREFIX}-input" min="0" step="1000"></div>
            <div><label class="${PREFIX}-stat-label">Library Info Cache TTL (ms)</label><input type="number" id="${PREFIX}-setting-cacheTtlLibraryInfo" class="${PREFIX}-input" min="0" step="1000"></div>
            <div><label class="${PREFIX}-stat-label">Duplicates Cache TTL (ms)</label><input type="number" id="${PREFIX}-setting-cacheTtlDuplicates" class="${PREFIX}-input" min="0" step="1000"></div>
            <div><label class="${PREFIX}-stat-label">Redundant Cache TTL (ms)</label><input type="number" id="${PREFIX}-setting-cacheTtlRedundant" class="${PREFIX}-input" min="0" step="1000"></div>
            <div><label class="${PREFIX}-stat-label">Toast Position</label>
              <select id="${PREFIX}-setting-toastPosition" class="${PREFIX}-select">
                <option value="0">Top Left</option><option value="1">Top Right</option><option value="2">Bottom Left</option><option value="3">Bottom Right</option>
              </select>
            </div>
            <div><label class="${PREFIX}-stat-label">Base URL</label><input type="text" id="${PREFIX}-setting-baseUrl" class="${PREFIX}-input"></div>
            <div><label class="${PREFIX}-stat-label">Cache Key</label><input type="text" id="${PREFIX}-setting-cacheKey" class="${PREFIX}-input"></div>
            <div><label class="${PREFIX}-stat-label">Default Export Format</label>
              <select id="${PREFIX}-setting-defaultExportFormat" class="${PREFIX}-select">
                <option value="json">JSON</option><option value="csv">CSV</option>
              </select>
            </div>
            <div>
              <label class="${PREFIX}-checkbox-label"><input type="checkbox" id="${PREFIX}-setting-enableSnapshots"> Enable Snapshots</label>
              <label class="${PREFIX}-checkbox-label"><input type="checkbox" id="${PREFIX}-setting-verbose"> Verbose Logging</label>
            </div>
          </div>
          <div class="${PREFIX}-row" style="margin-top:16px;">
            <button type="submit" class="${PREFIX}-btn ${PREFIX}-btn-primary">Save</button>
            <button type="button" class="${PREFIX}-btn" id="${PREFIX}-reset-settings">Reset to Defaults</button>
          </div>
        </form>
      </div>
    `;
    const form = $(`#${PREFIX}-settings-form`);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      saveSettings();
    });
    $(`#${PREFIX}-reset-settings`).addEventListener("click", resetSettings);
    loadSettings();
  }

  function loadSettings() {
    const cfg = TM.getConfig();
    const fields = ["requestDelayMs", "cacheTtlTerms", "cacheTtlLibraryInfo", "cacheTtlDuplicates", "cacheTtlRedundant", "baseUrl", "cacheKey", "defaultExportFormat", "enableSnapshots", "verbose", "toastPosition"];
    fields.forEach((k) => {
      const el = $(`#${PREFIX}-setting-${k}`);
      if (!el) return;
      if (el.type === "checkbox") el.checked = !!cfg[k];
      else el.value = cfg[k] ?? "";
    });
    syncToastPositionFromConfig();
    $(`#${PREFIX}-setting-toastPosition`).value = toastPosition;
  }

  function saveSettings() {
    const updates = {};
    const numFields = ["requestDelayMs", "cacheTtlTerms", "cacheTtlLibraryInfo", "cacheTtlDuplicates", "cacheTtlRedundant", "toastPosition"];
    const strFields = ["baseUrl", "cacheKey", "defaultExportFormat"];
    numFields.forEach((k) => {
      const el = $(`#${PREFIX}-setting-${k}`);
      if (el) updates[k] = parseInt(el.value);
    });
    strFields.forEach((k) => {
      const el = $(`#${PREFIX}-setting-${k}`);
      if (el) updates[k] = el.value;
    });
    ["enableSnapshots", "verbose"].forEach((k) => {
      const el = $(`#${PREFIX}-setting-${k}`);
      if (el) updates[k] = el.checked;
    });
    TM.setConfig(updates);
    const newPos = parseInt($(`#${PREFIX}-setting-toastPosition`).value);
    toastPosition = newPos;
    updateToastPositionFromCode(newPos);
    showToast("Settings saved", "success");
  }

  function resetSettings() {
    TM.resetConfig();
    loadSettings();
    showToast("Settings reset to defaults", "success");
  }

  // ---------- Window Controls ----------
  function minimize() {
    if (isMinimized) return;
    panel.style.display = "none";
    minimizeBtn.style.display = "flex";
    isMinimized = true;
  }
  function restoreFromMinimize() {
    panel.style.display = "flex";
    minimizeBtn.style.display = "none";
    isMinimized = false;
  }
  function toggleMaximize() {
    isMaximized = !isMaximized;
    panel.classList.toggle(`${PREFIX}-maximized`, isMaximized);
    if (!isMaximized) {
      panel.style.top = "60px";
      panel.style.left = "calc(50% - 450px)";
    }
  }
  function closePanel() {
    panel.remove();
    minimizeBtn.remove();
    style.remove();
    toastAnimationStyle.remove();
    themeObserver.disconnect();
    const tc = document.getElementById(`${PREFIX}-toast-container`);
    if (tc) tc.remove();
    console.log("TermManager UI closed.");
  }

  function setupDragging(handle) {
    handle.addEventListener("mousedown", (e) => {
      if (e.target.tagName === "BUTTON" || e.target.closest("button")) return;
      if (isMaximized) return;
      dragState.dragging = true;
      const rect = panel.getBoundingClientRect();
      dragState.offsetX = e.clientX - rect.left;
      dragState.offsetY = e.clientY - rect.top;
      panel.style.cursor = "grabbing";
      e.preventDefault();
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragState.dragging || isMaximized) return;
      const x = e.clientX - dragState.offsetX;
      const y = e.clientY - dragState.offsetY;
      panel.style.left = x + "px";
      panel.style.top = y + "px";
    });
    window.addEventListener("mouseup", () => {
      dragState.dragging = false;
      panel.style.cursor = "";
    });
  }

  // Initialize
  syncToastPositionFromConfig();
  createPanel();
  updateTheme();
})();
