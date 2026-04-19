/**
 * TermManager – Complete script for managing WTR‑LAB term lists.
 * Provides caching, rate limiting, CRUD, duplicates, merging, CSV/JSON import/export,
 * smart page detection, library integration, and many utility functions.
 * All settings are stored in localStorage and can be updated at runtime.
 * @namespace TermManager
 * @global
 */
(function () {
  /* ----- CONFIGURATION (stored in localStorage) ----- */
  const DEFAULT_CONFIG = {
    requestDelayMs: 250, // Minimum ms between API requests
    cacheTtlTerms: 5000, // Terms cache TTL (ms)
    cacheTtlLibraryInfo: 3600000, // Library info cache TTL (1 hour)
    cacheTtlDuplicates: 10000, // Duplicates cache TTL (10 sec)
    cacheTtlRedundant: 10000, // Redundant groups cache TTL (10 sec)
    toastPosition: 3, // 0: top-left, 1: top-right, 2: bottom-left, 3: bottom-right
    baseUrl: "https://wtr-lab.com", // API base URL
    cacheKey: "wtrlab_novel_titles", // localStorage key for novel titles cache
    defaultExportFormat: "json", // Default export format: 'json' or 'csv'
    enableSnapshots: false, // Enable snapshots for undo mechanism
    snapshotFullConfig: false, // Include full config in snapshots
    verbose: false, // Enable verbose console logging
  };

  /** @type {Object} Active configuration (merged with saved values) */
  let config = { ...DEFAULT_CONFIG };

  /**
   * Loads saved configuration from localStorage and merges with defaults.
   * If no saved config exists, the defaults are saved automatically.
   * @returns {void}
   */
  function loadConfig() {
    try {
      const saved = localStorage.getItem("term_manager_config");
      if (saved) {
        const parsed = JSON.parse(saved);
        config = { ...DEFAULT_CONFIG, ...parsed };
      } else {
        config = { ...DEFAULT_CONFIG };
        saveConfig();
      }
    } catch (e) {
      console.warn("⚠️ Failed to load config, using defaults.", e.message);
      config = { ...DEFAULT_CONFIG };
      try {
        saveConfig();
      } catch (e2) {}
    }
  }

  /**
   * Saves current configuration to localStorage.
   * @returns {void}
   */
  function saveConfig() {
    localStorage.setItem("term_manager_config", JSON.stringify(config));
  }

  loadConfig();

  /* ----- HELPERS ----- */

  /**
   * Parses stored titles from localStorage into a Map.
   * @returns {Map<number, string>} Map of raw_id to title.
   */
  function getStoredTitles() {
    try {
      return new Map(JSON.parse(localStorage.getItem(config.cacheKey) || "[]"));
    } catch (e) {
      console.warn("Failed to parse stored titles, returning empty Map", e);
      return new Map();
    }
  }

  /**
   * Validates common inputs for term operations.
   * @param {any} input - Input to validate.
   * @param {string} type - Expected type ('number', 'string', 'array').
   * @param {string} name - Name for error messages.
   * @returns {boolean} True if valid.
   */
  function validateInput(input, type, name) {
    if (type === "number" && typeof input !== "number" && isNaN(Number(input))) {
      console.error(`❌ Invalid ${name}: expected number, got ${typeof input}`);
      return false;
    }
    if (type === "string" && typeof input !== "string") {
      console.error(`❌ Invalid ${name}: expected string, got ${typeof input}`);
      return false;
    }
    if (type === "array" && !Array.isArray(input)) {
      console.error(`❌ Invalid ${name}: expected array, got ${typeof input}`);
      return false;
    }
    return true;
  }

  /* ----- CONSTANTS & GLOBALS (now reading from config) ----- */
  /** @type {Map<number, string>} In‑memory cache for novel titles (raw_id → title) */
  const titleCache = getStoredTitles();

  /* ----- RATE LIMITING ----- */
  let lastRequestTime = 0;
  let requestQueue = Promise.resolve();

  /**
   * Enforces a minimum delay between consecutive API requests.
   * All apiRequest calls pass through this function.
   * @param {Function} requestFn - Async function that performs the actual fetch.
   * @returns {Promise<any>} Result of the requestFn.
   */
  async function rateLimitedRequest(requestFn) {
    const result = await requestQueue.then(async () => {
      const now = Date.now();
      const timeSinceLast = now - lastRequestTime;
      if (timeSinceLast < config.requestDelayMs) {
        await new Promise((r) => setTimeout(r, config.requestDelayMs - timeSinceLast));
      }
      lastRequestTime = Date.now();
      return await requestFn();
    });
    requestQueue = requestQueue.then(() => result).catch(() => {});
    return result;
  }

  /* ----- CACHE MANAGER (in‑memory) ----- */
  const cache = {
    /** {data: Array|null, timestamp: number} Terms cache */
    terms: { data: null, timestamp: 0 },
    /** {Map<number, {data: Object, timestamp: number}>} Library info cache (serieId → {raw_id, slug}) */
    libraryInfo: new Map(),
    /** {Map<string, {data: Array, timestamp: number}>} Duplicate groups cache (key: `${field}|${caseSensitive}`) */
    duplicates: new Map(),
    /** {data: Array|null, timestamp: number} Redundant groups cache */
    redundant: { data: null, timestamp: 0 },

    /**
     * Checks if a cache entry has expired using current TTL from config.
     * @param {Object} cacheEntry - Object with {data, timestamp}.
     * @param {number} ttl - Time‑to‑live in milliseconds.
     * @returns {boolean} True if expired or missing.
     */
    isExpired(cacheEntry, ttl) {
      return !cacheEntry.data || Date.now() - cacheEntry.timestamp > ttl;
    },

    /** Invalidates term‑related caches (terms, duplicates, redundant). */
    invalidateTerms() {
      this.terms.data = null;
      this.duplicates.clear();
      this.redundant.data = null;
    },

    /**
     * Invalidates library info cache, optionally for a single serie ID.
     * @param {number} [serieId] - If provided, delete only that entry; else clear all.
     */
    invalidateLibraryInfo(serieId = null) {
      if (serieId) this.libraryInfo.delete(serieId);
      else this.libraryInfo.clear();
    },
  };

  /**
   * Saves the current title cache to localStorage.
   * @returns {void}
   */
  function saveTitleCache() {
    localStorage.setItem(config.cacheKey, JSON.stringify([...titleCache]));
  }

  /**
   * Captures the novel title and raw_id from the current page's __NEXT_DATA__.
   * Used both on script load and inside the bookmarklet.
   * @returns {boolean} True if capture succeeded, false otherwise.
   */
  function captureCurrentPage() {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const script = document.getElementById("__NEXT_DATA__");
        if (!script) {
          if (attempt === 1) console.warn("No __NEXT_DATA__ found, retrying...");
          continue;
        }
        const data = JSON.parse(script.textContent);
        const serie = data.props?.pageProps?.serie;
        if (!serie) {
          console.warn("Not a novel page");
          return false;
        }
        let rawId = serie.raw_id || serie.serie_data?.raw_id;
        if (!rawId) {
          const match = location.pathname.match(/\/novel\/(\d+)\//);
          rawId = match ? parseInt(match[1]) : null;
        }
        const title = serie.serie_data?.data?.title || document.title.split("|")[0].trim();
        if (rawId && title) {
          const cache = getStoredTitles();
          cache.set(rawId, title);
          localStorage.setItem(config.cacheKey, JSON.stringify([...cache]));
          console.log(`📌 Captured: "${title}" (raw: ${rawId})`);
          return true;
        }
      } catch (e) {
        console.error(`Capture failed (attempt ${attempt})`, e);
      }
    }
    return false;
  }

  /* Auto‑capture on script load – if on a novel page, store its title */
  if (captureCurrentPage()) {
    const updated = getStoredTitles();
    titleCache.clear();
    updated.forEach((v, k) => titleCache.set(k, v));
  }

  /**
   * Low‑level authenticated API request with automatic rate limiting.
   * @param {string} method - HTTP method (GET, POST, PUT, etc.)
   * @param {string} path - API endpoint (e.g., '/api/v2/user/config')
   * @param {object} [body] - Request body (will be JSON.stringify'd)
   * @returns {Promise<object>} Parsed JSON response.
   * @throws {Error} If HTTP status is not ok.
   */
  async function apiRequest(method, path, body) {
    return rateLimitedRequest(async () => {
      const res = await fetch(`${config.baseUrl}${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} - ${res.statusText}`);
      return res.json();
    });
  }

  /* ----- PAGE CONTEXT DETECTION ----- */

  /**
   * Detects the current page type and extracts relevant data from __NEXT_DATA__.
   * @returns {object} An object with `type` property and page‑specific data.
   */
  function getPageContext() {
    const script = document.getElementById("__NEXT_DATA__");
    if (!script) {
      return {
        type: "other",
        pathname: location.pathname,
        hostname: location.hostname,
      };
    }
    try {
      const data = JSON.parse(script.textContent);
      const props = data.props?.pageProps;
      if (props?.serie) {
        /* Novel or chapter page */
        const serie = props.serie;
        /* Extract raw_id from multiple possible locations */
        const raw_id =
          serie.raw_id ||
          serie.serie_data?.raw_id ||
          serie.chapter?.raw_id ||
          (() => {
            const match = location.pathname.match(/\/novel\/(\d+)\//);
            return match ? parseInt(match[1]) : null;
          })();
        const title = serie.serie_data?.data?.title || serie.data?.title || document.title.split("|")[0].trim();
        const slug = serie.serie_data?.slug || serie.slug;
        /* isInLibrary: check user_status on serie_data */
        const isInLibrary = serie.serie_data?.user_status !== 0 || serie.user_status !== 0;
        return {
          type: "novel",
          raw_id,
          title,
          slug,
          isInLibrary,
          context: serie,
        };
      }
      if (props?.user) {
        /* Profile page */
        return {
          type: "profile",
          userId: props.user.id,
          termQuota: props.quota_data?.term_limit,
          user: props.user,
        };
      }
      if (props?.tab === "library") {
        /* Library page */
        return {
          type: "library",
        };
      }
      return {
        type: "other",
        pathname: location.pathname,
        hostname: location.hostname,
      };
    } catch (e) {
      return {
        type: "error",
        message: e.message,
      };
    }
  }

  /* ----- LIBRARY API FUNCTIONS ----- */

  /**
   * Fetches a single page of the user's library list.
   * @param {number} [page=0] - Page number (0‑based).
   * @param {string} [folder="0"] - Folder ID: "0" = all, "1" = Reading, "2" = Read Later, "3" = Completed, "5" = Trash.
   * @returns {Promise<{data: Array, meta: {hasMore: boolean, page: number, limit: number}}>}
   */
  async function fetchLibraryPage(page = 0, folder = "0") {
    try {
      const response = await apiRequest("POST", "/api/library/get", {
        page,
        folder,
        in_library: true,
      });
      return {
        data: response.data || [],
        meta: response.meta || { hasMore: false, page, limit: 12 },
      };
    } catch (error) {
      console.error(`❌ fetchLibraryPage failed: ${error.message}`);
      throw error;
    }
  }

  /**
   * Bulk imports novel titles from the entire library (folder 0 = all books) into the local cache.
   * Shows a progress indicator in the console.
   * @returns {Promise<number>} Number of new titles added.
   */
  async function importTitlesFromLibraryAPI() {
    try {
      let page = 0;
      let totalNew = 0;
      let hasMore = true;
      console.log("📚 Starting library import (folder 0 = all books)...");
      while (hasMore) {
        const { data, meta } = await fetchLibraryPage(page, "0");
        if (!data.length) break;
        let pageNew = 0;
        for (const item of data) {
          if (!titleCache.has(item.raw_id)) {
            titleCache.set(item.raw_id, item.data.title);
            pageNew++;
          }
        }
        totalNew += pageNew;
        console.log(`   Page ${page + 1}: imported ${pageNew} new titles (total ${totalNew})`);
        hasMore = meta.hasMore === true;
        page++;
        if (hasMore) await new Promise((r) => setTimeout(r, 300)); /* polite delay */
      }
      if (totalNew) saveTitleCache();
      console.log(`✅ Library import complete. Added ${totalNew} new titles.`);
      return totalNew;
    } catch (e) {
      console.error("❌ Failed to import titles from library API:", e.message);
      return 0;
    }
  }

  /* ----- TERM QUOTA DISPLAY (PROFILE PAGE ONLY) ----- */

  /**
   * Displays term limit status (only works on profile page).
   */
  function showTermQuota() {
    const ctx = getPageContext();
    if (ctx.type === "profile" && ctx.termQuota) {
      const quota = ctx.termQuota;
      const percent = ((quota.used / quota.limit) * 100).toFixed(1);
      const color = quota.used >= quota.limit ? "color:#f44336" : "color:#4caf50";
      console.log(`%c📊 Term Limit: ${quota.used} / ${quota.limit} (${percent}%)`, color);
    } else {
      console.log("⚠️ Not on profile page or quota data not found.");
    }
  }

  /* ----- SMART CAPTURE (CONTEXT‑AWARE ACTIONS) ----- */

  /**
   * Performs the optimal action based on the current page type.
   * - Novel: captures title and shows metadata.
   * - Library: bulk‑imports titles via API with progress indicator.
   * - Profile: displays term quota.
   */
  async function smartCapture() {
    const ctx = getPageContext();
    switch (ctx.type) {
      case "novel":
        captureCurrentPage();
        console.log(`📖 Novel: ${ctx.title} (raw: ${ctx.raw_id})`);
        break;
      case "library":
        await importTitlesFromLibraryAPI();
        break;
      case "profile":
        showTermQuota();
        break;
      default:
        console.log(`ℹ️ Smart capture: no specific action for this page. (${ctx.pathname || "unknown path"})`);
    }
  }

  /* ----- VISIT MISSING NOVELS (opens tabs for uncached titles) ----- */
  /**
   * Opens tabs for novels whose titles are not yet cached,
   * and prints a bookmarklet to capture titles from those tabs.
   * @returns {Promise<void>}
   */
  async function visitMissingNovels() {
    try {
      const terms = await TermManager.getTerms();
      if (!terms.length) {
        console.log("❌ No terms found. Cannot determine missing novels.");
        return;
      }
      const filtered = terms.filter((t) => t[4] && t[4].length > 0);
      const serieIds = [...new Set(filtered.flatMap((t) => t[4]))];
      const libInfo = await TermManager.fetchLibraryInfo(serieIds);
      const stored = getStoredTitles();
      const missing = [];
      for (const info of libInfo.values()) {
        if (!stored.has(info.raw_id)) missing.push(info);
      }
      if (!missing.length) {
        console.log("✅ All titles already cached.");
        return;
      }
      console.log(`🔄 Opening ${missing.length} missing novel pages...`);
      for (const info of missing) {
        const url = `${config.baseUrl}/en/novel/${info.raw_id}/${info.slug}`;
        window.open(url, "_blank");
        await new Promise((r) => setTimeout(r, 800));
      }
      const bookmarkletCode = `javascript:(function(){
        const BASE_URL = '${config.baseUrl}';
        const CACHE_KEY = '${config.cacheKey}';
        ${captureCurrentPage.toString()};
        captureCurrentPage();
      })();`;
      console.log("%c📌 BOOKMARKLET: Drag this link to your bookmarks bar →", "font-weight:bold;color:#4CAF50");
      console.log(`%c${bookmarkletCode}`, "background:#424549;color:#FFFDD0;padding:4px;border-radius:4px");
      console.log("After each missing page loads, click the bookmarklet to capture its title.");
    } catch (error) {
      console.error(`❌ visitMissingNovels() failed: ${error.message}`);
    }
  }

  /* ----- HELPER: Check for duplicate term (from, to, filter) ----- */
  /**
   * Checks if a term with the same source, translation, and filter already exists.
   * @param {string} from - Source text.
   * @param {string} to - Translation text.
   * @param {Array<number>} filter - Filter array (novel IDs).
   * @returns {Promise<boolean>} True if duplicate exists.
   */
  async function isDuplicateTerm(from, to, filter) {
    const terms = await TermManager.getTerms();
    const filterKey = JSON.stringify(filter.sort());
    return terms.some((t) => t[1] === from && t[2] === to && JSON.stringify((t[4] || []).sort()) === filterKey);
  }

  /* ----- PUBLIC API ----- */
  const TermManager = {
    /* ----- CORE TERM FETCHING (cached) ----- */

    /**
     * Retrieves all terms from the user's configuration (cached).
     * @returns {Promise<Array>} Array of term tuples (empty on error).
     */
    async getTerms() {
      if (!cache.isExpired(cache.terms, config.cacheTtlTerms)) {
        return cache.terms.data;
      }
      try {
        const data = await apiRequest("GET", "/api/v2/user/config");
        cache.terms.data = data.config.terms;
        cache.terms.timestamp = Date.now();
        return cache.terms.data;
      } catch (error) {
        console.error(`❌ TermManager.getTerms() failed: ${error.message}`);
        return [];
      }
    },

    /**
     * Extracts all unique serie IDs from the 'filter' field of terms.
     * @returns {Promise<Array<number>>} Array of unique serie IDs (empty on error).
     */
    async getUniqueSerieIdsFromFilters() {
      const terms = await this.getTerms();
      if (!terms.length) return [];
      const ids = new Set();
      for (const term of terms) {
        const filter = term[4];
        if (Array.isArray(filter) && filter.length > 0) {
          filter.forEach((id) => ids.add(id));
        }
      }
      return [...ids];
    },

    /**
     * Fetches library information (raw_id, slug) for a list of serie IDs (cached).
     * @param {Array<number>} serieIds - Array of serie IDs.
     * @returns {Promise<Map<number, object>>} Map of serie ID → { raw_id, slug }.
     */
    async fetchLibraryInfo(serieIds) {
      const map = new Map();
      const toFetch = [];
      for (const sid of serieIds) {
        const cached = cache.libraryInfo.get(sid);
        if (cached && !cache.isExpired(cached, config.cacheTtlLibraryInfo)) {
          map.set(sid, cached.data);
        } else {
          toFetch.push(sid);
        }
      }
      for (const sid of toFetch) {
        try {
          const data = await apiRequest("GET", `/api/library/status?sid=${sid}`);
          if (data.success && data.data) {
            const info = { raw_id: data.data.raw_id, slug: data.data.slug };
            map.set(sid, info);
            cache.libraryInfo.set(sid, { data: info, timestamp: Date.now() });
          }
        } catch (e) {
          console.warn(`⚠️ Could not fetch info for serie ID ${sid}: ${e.message}`);
        }
      }
      return map;
    },

    /* ----- STATS ----- */

    /**
     * Prints detailed statistics: total terms, global terms, per‑novel breakdown with links.
     * @returns {Promise<void>}
     */
    async printStats() {
      try {
        const terms = await this.getTerms();
        if (!terms.length) {
          console.log("❌ No terms found or failed to load.");
          return;
        }
        const total = terms.length;
        const globalTerms = terms.filter((t) => !t[4] || t[4].length === 0);
        const globalCount = globalTerms.length;
        const filteredTerms = terms.filter((t) => t[4] && t[4].length > 0);
        const serieIds = await this.getUniqueSerieIdsFromFilters();
        console.log(`🔍 Found ${serieIds.length} unique serie_ids`);
        const libInfo = await this.fetchLibraryInfo(serieIds);
        const novelMap = new Map();
        for (const term of filteredTerms) {
          for (const sid of term[4]) {
            const info = libInfo.get(sid);
            if (!info) continue;
            const rawId = info.raw_id;
            if (!novelMap.has(rawId)) {
              const stored = getStoredTitles();
              const title = stored.get(rawId) || `Novel #${rawId}`;
              novelMap.set(rawId, {
                raw_id: rawId,
                title,
                link: `${config.baseUrl}/en/novel/${rawId}/${info.slug}`,
                termCount: 0,
              });
            }
            novelMap.get(rawId).termCount++;
          }
        }
        console.log(`%c📊 TERM STATISTICS`, "font-weight:bold;font-size:14px");
        console.log(`   Total: ${total} / 400 (${400 - total} left)`);
        console.log(`   Global: ${globalCount}`);
        console.log(`   Novels with specific terms: ${novelMap.size}`);
        if (globalCount) {
          console.log(`\n%c🌍 GLOBAL TERMS`, "font-weight:bold");
          console.table(
            globalTerms.map((t) => ({
              ID: t[0],
              Translation: t[1],
              Source: t[2],
              "Created in": t[5],
            })),
          );
        }
        if (novelMap.size) {
          console.log(`\n%c📚 SPECIFIC TERMS BY NOVEL`, "font-weight:bold");
          const table = Array.from(novelMap.values()).map((n) => ({
            "Raw ID": n.raw_id,
            Title: n.title,
            Terms: n.termCount,
            Link: n.link,
          }));
          console.table(table);
          console.log("%c🔗 Links:", "font-weight:bold");
          table.forEach((r) => console.log(`   ${r.Title}: ${r.Link}`));
        }
      } catch (error) {
        console.error(`❌ TermManager.printStats() failed: ${error.message}`);
      }
    },

    /**
     * Prints statistics and term examples for specific novel(s).
     * @param {number|Array<number>} novelIds - Single ID or array of novel raw IDs.
     * @returns {Promise<void>}
     */
    async printNovelStats(novelIds) {
      const ids = Array.isArray(novelIds) ? novelIds : [novelIds];
      if (!ids.length) {
        console.log("❌ No novel IDs provided.");
        return;
      }
      const terms = await this.getTerms();
      if (!terms.length) {
        console.log("❌ No terms loaded.");
        return;
      }
      const stored = getStoredTitles();
      for (const rawId of ids) {
        const title = stored.get(rawId) || `Novel #${rawId}`;
        const novelTerms = terms.filter((t) => (t[4] || []).includes(rawId));
        console.log(`%c\n📘 ${title} (raw_id: ${rawId})`, "font-weight:bold;color:#4caf50");
        if (!novelTerms.length) {
          console.log("   No specific terms for this novel.");
          continue;
        }
        console.log(`   Total terms: ${novelTerms.length}`);
        const examples = novelTerms.slice(0, 5).map((t) => `${t[1]} → ${t[2]}`);
        console.log(`   Examples: ${examples.join("; ")}`);
        if (novelTerms.length > 5) {
          console.log(`   ... and ${novelTerms.length - 5} more. Use listTermsByNovel(${rawId}) to see all.`);
        }
      }
    },

    /* ----- LIST TERMS BY NOVEL ----- */

    /**
     * Lists all terms belonging to specific novel(s).
     * @param {number|Array<number>} novelIds - Single ID or array.
     * @returns {Promise<Array>} Array of matching terms.
     */
    async listTermsByNovel(novelIds) {
      const ids = Array.isArray(novelIds) ? novelIds : [novelIds];
      if (!ids.length) {
        console.log("❌ No novel IDs provided.");
        return [];
      }
      const terms = await this.getTerms();
      if (!terms.length) return [];
      const matching = terms.filter((t) => (t[4] || []).some((fid) => ids.includes(fid)));
      if (!matching.length) {
        console.log(`ℹ️ No terms found for novel IDs: ${ids.join(", ")}`);
        return [];
      }
      console.log(`%c📋 Terms for novel(s) ${ids.join(", ")}:`, "font-weight:bold;color:#4caf50");
      console.table(
        matching.map((t) => ({
          ID: t[0],
          Source: t[1],
          Translation: t[2],
          Filter: (t[4] || []).join(", "),
        })),
      );
      return matching;
    },

    /* ----- TERM CRUD ----- */

    /**
     * Adds a new term, with optional duplicate checking.
     * @param {string} fromText - Source text (original language).
     * @param {string} toText - Translation text.
     * @param {Array<number>} [seriesIds] - Optional array of serie IDs. Defaults to current page's raw_id.
     * @param {number} [sourceRawId] - Source novel ID. Defaults to current page's raw_id.
     * @param {boolean} [checkDuplicates=false] - If true, preview and ask before adding if duplicate exists.
     * @returns {Promise<string|null>} The generated term ID, or null if aborted.
     * @throws {Error} If API call fails.
     */
    async addTerm(fromText, toText, seriesIds = null, sourceRawId = null, checkDuplicates = false) {
      let defaultRaw = null;
      try {
        const script = document.getElementById("__NEXT_DATA__");
        if (script) {
          const data = JSON.parse(script.textContent);
          defaultRaw = data.props?.pageProps?.serie?.raw_id || data.props?.pageProps?.serie?.serie_data?.raw_id;
        }
      } catch (e) {}
      if (!defaultRaw) {
        const match = location.pathname.match(/\/novel\/(\d+)\//);
        defaultRaw = match ? parseInt(match[1]) : 0;
      }
      const filter = seriesIds || (defaultRaw ? [defaultRaw] : []);
      const source = sourceRawId || defaultRaw;

      if (!source || source === 0) {
        console.warn(`⚠️ Cannot determine source novel ID. Please provide a valid sourceRawId or ensure you are on a novel page.`);
        return null;
      }

      if (checkDuplicates) {
        const duplicate = await isDuplicateTerm(fromText, toText, filter);
        if (duplicate) {
          const proceed = confirm(`A term with "${fromText}" → "${toText}" and the same filter already exists. Add anyway?`);
          if (!proceed) {
            console.log("❌ Term addition cancelled by user.");
            return null;
          }
        }
      }

      const termId = Date.now().toString();
      const payload = {
        term: {
          from: fromText,
          to: toText,
          case: false,
          filter,
          source,
          source_id: `id.raw.${source}`,
          source_hash: fromText,
        },
        lang: "en",
      };
      try {
        await apiRequest("PUT", `/api/v2/user/config/term/${termId}`, payload);
        console.log(`✅ Added: "${fromText}" → "${toText}"`);
        cache.invalidateTerms();
        cache.invalidateLibraryInfo();
        return termId;
      } catch (error) {
        console.error(`❌ TermManager.addTerm() failed: ${error.message}`);
        throw error;
      }
    },

    /**
     * Edits an existing term.
     * @param {string|number} id - Term ID.
     * @param {object} updates - Fields to update: { from?, to?, filter?, source?, case? }.
     * @returns {Promise<boolean>} True on success, false if term not found.
     * @throws {Error} If API call fails.
     */
    async editTerm(id, updates) {
      const terms = await this.getTerms();
      const term = terms.find((t) => t[0] == id);
      if (!term) {
        console.log(`❌ Term with ID ${id} not found.`);
        return false;
      }
      const newFrom = updates.from !== undefined ? updates.from : term[1];
      const newTo = updates.to !== undefined ? updates.to : term[2];
      const newFilter = updates.filter !== undefined ? updates.filter : term[4];
      const newSource = updates.source !== undefined ? updates.source : term[5];
      const newCase = updates.case !== undefined ? updates.case : term[3];
      const payload = {
        term: {
          from: newFrom,
          to: newTo,
          case: newCase,
          filter: newFilter,
          source: newSource,
          source_id: term[6] || `id.raw.${newSource}`,
          source_hash: term[7] || newFrom,
        },
        lang: "en",
      };
      try {
        await apiRequest("PUT", `/api/v2/user/config/term/${id}`, payload);
        console.log(`✏️ Edited term ${id}: "${term[1]} → ${term[2]}" → "${newFrom} → ${newTo}"`);
        cache.invalidateTerms();
        cache.invalidateLibraryInfo();
        return true;
      } catch (error) {
        console.error(`❌ TermManager.editTerm() failed: ${error.message}`);
        throw error;
      }
    },

    /**
     * Deletes (or previews deletion of) one or multiple terms by their IDs.
     * @param {string|number|Array<string|number>} ids - Single ID or array of IDs.
     * @param {boolean} [remove=false] - If true, actually delete; else dry run.
     * @returns {Promise<Array<string>>} Array of term IDs that would be / were deleted.
     */
    async deleteTermsBatch(ids, remove = false) {
      const idArray = Array.isArray(ids) ? ids : [ids];
      const stringIds = idArray.map((id) => String(id));
      if (!stringIds.length) return [];
      if (remove) {
        try {
          await apiRequest("POST", "/api/v2/user/config/terms/delete", { ids: stringIds });
          console.log(`%c🗑️ Deleted ${stringIds.length} term(s)`, "font-weight:bold;color:#4caf50");
          cache.invalidateTerms();
          cache.invalidateLibraryInfo();
        } catch (error) {
          console.error(`❌ TermManager.deleteTermsBatch() failed: ${error.message}`);
          throw error;
        }
      } else {
        console.log(`%c🧪 DRY RUN – would delete ${stringIds.length} term(s)`, "font-weight:bold;color:#2196f3");
        console.log("IDs to delete:", stringIds);
      }
      return stringIds;
    },

    /**
     * Deletes (or previews deletion of) terms that have a specific text in the chosen field.
     * @param {string} text - The text to match.
     * @param {boolean} [remove=false] - If true, actually delete; else dry run.
     * @param {string} [field='translation'] - 'translation' or 'source'.
     * @param {boolean} [caseSensitive=false] - Whether to match case exactly.
     * @returns {Promise<Array<string>>} Array of deleted (or to‑be‑deleted) term IDs.
     */
    async deleteTermsByText(text, remove = false, field = "translation", caseSensitive = false) {
      const terms = await this.getTerms();
      if (!terms.length) {
        console.log("❌ No terms loaded. Cannot delete.");
        return [];
      }
      const targetField = field.toLowerCase();
      if (targetField !== "source" && targetField !== "translation") {
        console.log(`❌ Invalid field "${field}". Use 'source' or 'translation'.`);
        return [];
      }
      const fieldIndex = targetField === "source" ? 1 : 2;
      const compareText = caseSensitive ? text : text.toLowerCase();
      const idsToDelete = terms
        .filter((t) => {
          const termValue = t[fieldIndex];
          const compareValue = caseSensitive ? termValue : termValue.toLowerCase();
          return compareValue === compareText;
        })
        .map((t) => t[0]);
      const sourceCount = terms.filter((t) => {
        const val = t[1];
        const compareVal = caseSensitive ? val : val.toLowerCase();
        return compareVal === compareText;
      }).length;
      const translationCount = terms.filter((t) => {
        const val = t[2];
        const compareVal = caseSensitive ? val : val.toLowerCase();
        return compareVal === compareText;
      }).length;
      if (idsToDelete.length === 0) {
        console.log(`ℹ️ No terms with ${targetField} = "${text}" (Case Sensitive: ${caseSensitive})`);
        console.log(`   (But there ${sourceCount === 1 ? "is" : "are"} ${sourceCount} source match(es) and ${translationCount} translation match(es) for this text.)`);
        return [];
      }
      if (remove) {
        try {
          await this.deleteTermsBatch(idsToDelete, true);
          console.log(`%c🗑️ Deleted ${idsToDelete.length} term(s) with ${targetField} = "${text}" (Case Sensitive: ${caseSensitive})`, "font-weight:bold;color:#4caf50");
          console.log(`   (Total source matches: ${sourceCount}, translation matches: ${translationCount})`);
        } catch (error) {
          console.error(`❌ TermManager.deleteTermsByText() failed: ${error.message}`);
          throw error;
        }
      } else {
        console.log(`%c🧪 DRY RUN – would delete ${idsToDelete.length} term(s) with ${targetField} = "${text}" (Case Sensitive: ${caseSensitive})`, "font-weight:bold;color:#2196f3");
        console.log(`   IDs to delete:`, idsToDelete);
        console.log(`   (Total source matches: ${sourceCount}, translation matches: ${translationCount})`);
      }
      return idsToDelete;
    },

    /**
     * Deletes (or previews deletion of) all terms associated with specific novel IDs.
     * A term is considered associated if its filter array contains the novel ID.
     * @param {number|Array<number>} novelIds - Single novel ID or array.
     * @param {boolean} [remove=false] - If true, actually delete; else dry run.
     * @returns {Promise<Array<string>>} Array of term IDs that would be / were deleted.
     */
    async deleteTermsByNovel(novelIds, remove = false) {
      const ids = Array.isArray(novelIds) ? novelIds : [novelIds];
      if (ids.length === 0) {
        console.log("❌ No novel IDs provided.");
        return [];
      }
      const stored = getStoredTitles();
      const novelLabels = ids.map((id) => {
        const title = stored.get(id);
        return title ? `"${title}" (raw_id: ${id})` : `Novel #${id}`;
      });
      const terms = await this.getTerms();
      if (!terms.length) {
        console.log("❌ No terms loaded. Cannot proceed.");
        return [];
      }
      const idsToDelete = [];
      for (const term of terms) {
        const filter = term[4] || [];
        if (filter.some((fid) => ids.includes(fid))) {
          idsToDelete.push(term[0]);
        }
      }
      if (idsToDelete.length === 0) {
        console.log(`✅ No terms found for: ${novelLabels.join(", ")}`);
        return [];
      }
      if (remove) {
        try {
          await this.deleteTermsBatch(idsToDelete, true);
          console.log(`%c🗑️ Deleted ${idsToDelete.length} terms associated with: ${novelLabels.join(", ")}`, "font-weight:bold;color:#4caf50");
        } catch (error) {
          console.error(`❌ TermManager.deleteTermsByNovel() failed: ${error.message}`);
          throw error;
        }
      } else {
        console.log(`%c🧪 DRY RUN – would delete ${idsToDelete.length} terms associated with: ${novelLabels.join(", ")}`, "font-weight:bold;color:#2196f3");
        console.log("Term IDs to delete:", idsToDelete);
        const termsToShow = terms.filter((t) => idsToDelete.includes(t[0]));
        console.table(
          termsToShow.map((t) => ({
            ID: t[0],
            "Source (from)": t[1],
            "Translation (to)": t[2],
            "Filter (novel IDs)": (t[4] || []).join(", "),
          })),
        );
      }
      return idsToDelete;
    },

    /* ----- MOVE TERMS ----- */

    /**
     * Moves (or previews moving) ALL terms associated with source novel(s) to a target novel.
     * @param {number|Array<number>} sourceNovelIds - Single source ID or array.
     * @param {number} targetNovelId - Target novel ID.
     * @param {boolean} [remove=false] - If true, actually perform the move; else dry run.
     * @returns {Promise<Array<string>>} Array of term IDs that would be / were moved.
     */
    async moveTermsByNovel(sourceNovelIds, targetNovelId, remove = false) {
      const srcIds = Array.isArray(sourceNovelIds) ? sourceNovelIds : [sourceNovelIds];
      if (!srcIds.length || !targetNovelId) {
        console.log("❌ Invalid source or target novel IDs.");
        return [];
      }
      const terms = await this.getTerms();
      const idsToMove = [];
      for (const term of terms) {
        const filter = term[4] || [];
        if (filter.some((fid) => srcIds.includes(fid)) && !filter.includes(targetNovelId)) {
          idsToMove.push(term[0]);
        }
      }
      if (!idsToMove.length) {
        console.log(`ℹ️ No terms to move from ${srcIds.join(", ")} to ${targetNovelId}`);
        return [];
      }
      if (remove) {
        let moved = 0;
        for (const termId of idsToMove) {
          const term = terms.find((t) => t[0] === termId);
          const oldFilter = term[4] || [];
          const newFilter = oldFilter.filter((fid) => !srcIds.includes(fid));
          if (!newFilter.includes(targetNovelId)) newFilter.push(targetNovelId);
          await this.editTerm(termId, { filter: newFilter });
          moved++;
        }
        console.log(`%c🚚 Moved ${moved} terms from ${srcIds.join(", ")} to ${targetNovelId}`, "font-weight:bold;color:#4caf50");
        cache.invalidateTerms();
        cache.invalidateLibraryInfo();
      } else {
        console.log(`%c🧪 DRY RUN – would move ${idsToMove.length} terms from ${srcIds.join(", ")} to ${targetNovelId}`, "font-weight:bold;color:#2196f3");
        console.log("Term IDs to move:", idsToMove);
      }
      return idsToMove;
    },

    /**
     * Moves (or previews moving) specific terms (by term ID) to a target novel.
     * @param {string|number|Array<string|number>} termIds - Single ID or array of term IDs.
     * @param {number} targetNovelId - Target novel ID.
     * @param {boolean} [remove=false] - If true, actually perform the move; else dry run.
     * @returns {Promise<Array<string>>} Array of term IDs that would be / were moved.
     */
    async moveTermsByIds(termIds, targetNovelId, remove = false) {
      const ids = Array.isArray(termIds) ? termIds : [termIds];
      if (!ids.length || !targetNovelId) {
        console.log("❌ Invalid term IDs or target novel ID.");
        return [];
      }
      const terms = await this.getTerms();
      const idsToMove = ids.filter((id) => terms.some((t) => t[0] == id));
      if (idsToMove.length === 0) {
        console.log(`ℹ️ No matching terms found for IDs: ${ids.join(", ")}`);
        return [];
      }
      if (remove) {
        let moved = 0;
        for (const termId of idsToMove) {
          const term = terms.find((t) => t[0] == termId);
          if (!term) continue;
          const newFilter = [targetNovelId];
          await this.editTerm(termId, { filter: newFilter });
          moved++;
        }
        console.log(`%c🚚 Moved ${moved} term(s) to novel ${targetNovelId}`, "font-weight:bold;color:#4caf50");
        cache.invalidateTerms();
        cache.invalidateLibraryInfo();
      } else {
        console.log(`%c🧪 DRY RUN – would move ${idsToMove.length} term(s) to novel ${targetNovelId}`, "font-weight:bold;color:#2196f3");
        console.log("Term IDs to move:", idsToMove);
      }
      return idsToMove;
    },

    /* ----- GLOBAL TERMS MANAGEMENT ----- */

    /**
     * Lists all global terms (filter array empty or non‑existent).
     * @returns {Promise<Array>} Array of global terms.
     */
    async listGlobalTerms() {
      const terms = await this.getTerms();
      const global = terms.filter((t) => !t[4] || t[4].length === 0);
      if (!global.length) {
        console.log("✅ No global terms found.");
        return [];
      }
      console.log(`%c🌍 GLOBAL TERMS (apply to all novels)`, "font-weight:bold;color:#ff9800");
      console.table(
        global.map((t) => ({
          ID: t[0],
          Source: t[1],
          Translation: t[2],
          "Created in": t[5],
        })),
      );
      return global;
    },

    /**
     * Adds a new global term (no filter).
     * @param {string} fromText - Source text.
     * @param {string} toText - Translation text.
     * @param {boolean} [checkDuplicates=false] - Whether to check for duplicates.
     * @returns {Promise<string|null>} The generated term ID, or null if aborted.
     */
    async addGlobalTerm(fromText, toText, checkDuplicates = false) {
      return this.addTerm(fromText, toText, [], null, checkDuplicates);
    },

    /**
     * Removes (or previews removal of) global terms by matching text in the chosen field.
     * @param {string} text - The text to match.
     * @param {boolean} [remove=false] - If true, actually delete; else dry run.
     * @param {string} [field='translation'] - 'translation' or 'source'.
     * @param {boolean} [caseSensitive=false] - Whether to match case exactly.
     * @returns {Promise<Array<string>>} Array of term IDs that would be / were deleted.
     */
    async removeGlobalTermsByText(text, remove = false, field = "translation", caseSensitive = false) {
      const terms = await this.getTerms();
      const globalTerms = terms.filter((t) => !t[4] || t[4].length === 0);
      if (!globalTerms.length) {
        console.log("No global terms to remove.");
        return [];
      }
      const targetField = field.toLowerCase();
      const fieldIndex = targetField === "source" ? 1 : 2;
      const compareText = caseSensitive ? text : text.toLowerCase();
      const idsToDelete = globalTerms
        .filter((t) => {
          const termValue = t[fieldIndex];
          const compareValue = caseSensitive ? termValue : termValue.toLowerCase();
          return compareValue === compareText;
        })
        .map((t) => t[0]);
      if (!idsToDelete.length) {
        console.log(`ℹ️ No global terms with ${field} = "${text}"`);
        return [];
      }
      if (remove) {
        await this.deleteTermsBatch(idsToDelete, true);
        console.log(`🗑️ Deleted ${idsToDelete.length} global term(s)`);
      } else {
        console.log(`🧪 DRY RUN – would delete ${idsToDelete.length} global term(s):`, idsToDelete);
      }
      return idsToDelete;
    },

    /* ----- SEARCH TERMS ----- */

    /**
     * Searches terms by source or translation text (substring, case‑insensitive by default).
     * @param {string} query - Search string.
     * @param {string} [field='both'] - 'source', 'translation', or 'both'.
     * @param {boolean} [caseSensitive=false] - If true, match case exactly.
     * @returns {Promise<Array>} Array of matching terms.
     */
    async searchTerms(query, field = "both", caseSensitive = false) {
      if (!query) {
        console.log("❌ No search query provided.");
        return [];
      }
      const terms = await this.getTerms();
      const compareQuery = caseSensitive ? query : query.toLowerCase();
      const matches = terms.filter((t) => {
        const source = t[1];
        const translation = t[2];
        let match = false;
        if (field === "source" || field === "both") {
          const compareSource = caseSensitive ? source : source.toLowerCase();
          if (compareSource.includes(compareQuery)) match = true;
        }
        if ((field === "translation" || field === "both") && !match) {
          const compareTranslation = caseSensitive ? translation : translation.toLowerCase();
          if (compareTranslation.includes(compareQuery)) match = true;
        }
        return match;
      });
      if (!matches.length) {
        console.log(`🔍 No terms found for "${query}" in field "${field}" (caseSensitive: ${caseSensitive})`);
        return [];
      }
      console.log(`%c🔍 Search results for "${query}" (${field}, caseSensitive: ${caseSensitive}):`, "font-weight:bold;color:#2196f3");
      console.table(
        matches.map((t) => ({
          ID: t[0],
          Source: t[1],
          Translation: t[2],
          Filter: (t[4] || []).join(", "),
        })),
      );
      return matches;
    },

    /* ----- IMPORT / EXPORT ----- */

    /**
     * Exports all terms as a JSON or CSV file (downloads to browser).
     * Preserves all term fields for complete round‑trip compatibility.
     * @param {string} [format] - 'json' or 'csv' (case‑insensitive). Defaults to config.defaultExportFormat.
     * @param {string} [filename] - Optional filename. Defaults to timestamped name.
     * @returns {Promise<void>}
     * @throws {Error} If terms cannot be fetched or blob creation fails.
     */
    async exportTerms(format = config.defaultExportFormat, filename = null) {
      const terms = await this.getTerms();
      if (!terms.length) {
        console.log("❌ No terms to export.");
        return;
      }
      const fmt = String(format).toLowerCase();
      if (fmt !== "json" && fmt !== "csv") {
        console.error(`❌ Unsupported format: "${format}". Use 'json' or 'csv'.`);
        return;
      }
      try {
        let blob, extension;
        if (fmt === "json") {
          blob = new Blob([JSON.stringify(terms, null, 2)], {
            type: "application/json",
          });
          extension = "json";
        } else {
          const escapeCSVField = (field) => {
            const str = String(field);
            if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
              return '"' + str.replace(/"/g, '""') + '"';
            } else {
              return str;
            }
          };
          const headers = ["id", "from", "to", "case", "filter", "source", "source_id", "source_hash"];
          const csvRows = [headers.map(escapeCSVField).join(",")];
          for (const term of terms) {
            const id = term[0] || "";
            const from = term[1] || "";
            const to = term[2] || "";
            const caseVal = term[3] ? "true" : "false";
            const filter = Array.isArray(term[4]) ? term[4].join(";") : "";
            const source = term[5] || "";
            const sourceId = term[6] || "";
            const sourceHash = term[7] || "";
            const row = [id, from, to, caseVal, filter, source, sourceId, sourceHash];
            csvRows.push(row.map(escapeCSVField).join(","));
          }
          blob = new Blob([csvRows.join("\n")], {
            type: "text/csv;charset=utf-8;",
          });
          extension = "csv";
        }
        const finalFilename =
          filename ||
          (() => {
            const now = new Date();
            const pad = (n) => String(n).padStart(2, "0");
            const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
            return `wtrlab_terms_export_${timestamp}.${extension}`;
          })();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = finalFilename;
        a.click();
        console.log(`📁 Exported ${terms.length} terms as ${fmt.toUpperCase()} (${finalFilename})`);
      } catch (error) {
        console.error(`❌ TermManager.exportTerms() failed: ${error.message}`);
        throw error;
      }
    },

    /**
     * Imports terms from a File object (JSON or CSV).
     * Preserves term IDs if provided in the data; generates new ones otherwise.
     * @param {File} file - The file to import.
     * @param {string} [format='json'] - 'json' or 'csv'.
     * @returns {Promise<void>}
     * @throws {Error} If parsing fails or format is unsupported.
     */
    async importTermsFromFile(file, format = "json") {
      try {
        const text = await file.text();
        const cleanText = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
        let data;
        if (format === "json") {
          data = JSON.parse(cleanText);
          if (!Array.isArray(data)) throw new Error("Invalid JSON: expected array");
        } else if (format === "csv") {
          const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
          if (lines.length === 0) throw new Error("Empty CSV file");
          const parseCSVRow = (row) => {
            const result = [];
            let current = "";
            let inQuotes = false;
            let i = 0;
            while (i < row.length) {
              const ch = row[i];
              if (ch === '"') {
                if (inQuotes && i + 1 < row.length && row[i + 1] === '"') {
                  current += '"';
                  i++;
                } else {
                  inQuotes = !inQuotes;
                }
              } else if (ch === "," && !inQuotes) {
                result.push(current);
                current = "";
              } else {
                current += ch;
              }
              i++;
            }
            result.push(current);
            return result;
          };
          const headers = parseCSVRow(lines[0]).map((h) => h.toLowerCase());
          const fromIdx = headers.indexOf("from");
          const toIdx = headers.indexOf("to");
          const filterIdx = headers.indexOf("filter");
          const sourceIdx = headers.indexOf("source");
          const caseIdx = headers.indexOf("case");
          if (fromIdx === -1 || toIdx === -1) {
            throw new Error('CSV must contain "from" and "to" columns');
          }
          data = [];
          for (let i = 1; i < lines.length; i++) {
            const cols = parseCSVRow(lines[i]);
            if (cols.length === 0) continue;
            const from = cols[fromIdx];
            const to = cols[toIdx];
            if (!from || !to) continue;
            let filter = null;
            if (filterIdx !== -1 && cols[filterIdx]) {
              filter = cols[filterIdx]
                .split(";")
                .map((s) => parseInt(s.trim(), 10))
                .filter((n) => !isNaN(n));
            }
            let source = null;
            if (sourceIdx !== -1 && cols[sourceIdx]) {
              source = parseInt(cols[sourceIdx], 10);
            }
            let caseSensitive = false;
            if (caseIdx !== -1 && cols[caseIdx]) {
              caseSensitive = cols[caseIdx].toLowerCase() === "true";
            }
            data.push({ from, to, filter, source, case: caseSensitive });
          }
        } else {
          throw new Error(`Unsupported format: ${format}. Use 'json' or 'csv'.`);
        }
        let added = 0;
        for (const item of data) {
          let from, to, filter, source, caseSensitive, termId;
          if (Array.isArray(item)) {
            termId = item[0];
            from = item[1];
            to = item[2];
            filter = item[4];
            source = item[5];
            caseSensitive = item[3] || false;
          } else if (item.from && item.to) {
            termId = item.id;
            from = item.from;
            to = item.to;
            filter = item.filter;
            source = item.source;
            caseSensitive = item.case || false;
          } else continue;
          if (!termId || isNaN(Number(termId))) {
            termId = Date.now().toString() + "-" + added;
          } else {
            termId = String(termId);
          }
          if (!source) {
            const ctx = getPageContext();
            source = ctx.type === "novel" ? ctx.raw_id : 0;
          }
          if (!source || source === 0) {
            console.warn(`⚠️ No source for term "${from}", using fallback 0. Term not added.`);
            continue;
          }
          const payload = {
            term: {
              from,
              to,
              case: caseSensitive,
              filter: filter || [],
              source,
              source_id: `id.raw.${source}`,
              source_hash: from,
            },
            lang: "en",
          };
          await apiRequest("PUT", `/api/v2/user/config/term/${termId}`, payload);
          added++;
        }
        console.log(`✅ Imported ${added} terms from ${format.toUpperCase()} file "${file.name}"`);
        cache.invalidateTerms();
        cache.invalidateLibraryInfo();
      } catch (error) {
        console.error(`❌ TermManager.importTermsFromFile() failed: ${error.message}`);
        throw error;
      }
    },

    /**
     * Opens a file picker dialog to select a JSON or CSV file and imports it.
     * @param {string} [format='json'] - 'json' or 'csv'.
     * @returns {Promise<void>}
     */
    async importTermsWithPicker(format = "json") {
      return new Promise((resolve, reject) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = format === "csv" ? ".csv" : ".json";
        input.onchange = async () => {
          if (input.files && input.files[0]) {
            try {
              await this.importTermsFromFile(input.files[0], format);
              resolve();
            } catch (err) {
              reject(err);
            }
          } else {
            console.log("📂 Import cancelled – no file selected.");
            resolve();
          }
        };
        input.click();
      });
    },

    /* ----- DUPLICATE & REDUNDANT ----- */

    /**
     * Finds duplicate terms based on 'source' or 'translation' (cached).
     * @param {string} [field='translation'] - 'source' or 'translation'.
     * @param {boolean} [caseSensitive=false] - If true, compare case‑sensitively.
     * @returns {Promise<Array<object>>} Array of duplicate groups.
     */
    async findDuplicates(field = "translation", caseSensitive = false) {
      const cacheKey = `${field}|${caseSensitive}`;
      const cached = cache.duplicates.get(cacheKey);
      if (cached && !cache.isExpired(cached, config.cacheTtlDuplicates)) {
        return cached.data;
      }
      const terms = await this.getTerms();
      if (!terms.length) return [];
      const groups = new Map();
      const fieldIndex = field === "translation" ? 1 : 2;
      for (const term of terms) {
        const value = term[fieldIndex];
        const key = caseSensitive ? value : value.toLowerCase();
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(term);
      }
      const duplicates = [];
      for (const [key, group] of groups) {
        if (group.length > 1) {
          duplicates.push({
            value: group[0][fieldIndex],
            count: group.length,
            terms: group,
            field,
          });
        }
      }
      cache.duplicates.set(cacheKey, {
        data: duplicates,
        timestamp: Date.now(),
      });
      return duplicates;
    },

    /**
     * Prints a table of duplicate terms for a specific field.
     * @param {string} [field='translation'] - 'source' or 'translation'.
     * @returns {Promise<Array<object>>} Duplicate groups (same as findDuplicates).
     */
    async listDuplicates(field = "translation") {
      const dups = await this.findDuplicates(field);
      const label = field === "translation" ? "Translation (English)" : "Source (Original)";
      if (dups.length === 0) {
        console.log(`✅ No duplicate ${label} terms found.`);
        return dups;
      }
      console.log(`%c⚠️ Found ${dups.length} duplicate ${label} groups`, "font-weight:bold;color:#ff9800");
      const table = dups.map((d) => ({
        [field === "translation" ? "Translation" : "Source"]: d.value,
        Count: d.count,
        "Term IDs": d.terms.map((t) => t[0]).join(", "),
      }));
      console.table(table);
      return dups;
    },

    /**
     * Prints duplicate groups for both translation and source fields.
     * @returns {Promise<void>}
     */
    async listAllDuplicates() {
      console.log("%c🔍 TRANSLATION DUPLICATES (same translation word)", "font-weight:bold;color:#2196f3");
      await this.listDuplicates("translation");
      console.log("%c🔍 SOURCE DUPLICATES (same original word)", "font-weight:bold;color:#2196f3");
      await this.listDuplicates("source");
    },

    /**
     * Removes duplicate terms for a specific field, keeping the oldest (by term ID).
     * @param {string} [field='translation'] - 'source' or 'translation'.
     * @param {boolean} [remove=false] - If true, actually delete; else dry run.
     * @returns {Promise<Array<string>>} Deleted (or to‑be‑deleted) term IDs.
     */
    async removeDuplicates(field = "translation", remove = false) {
      const normalizedField = field.toLowerCase();
      if (normalizedField !== "translation" && normalizedField !== "source") {
        console.log(`❌ Cannot accept "${field}" as input, only support 'translation' or 'source'`);
        return [];
      }
      const dups = await this.findDuplicates(normalizedField);
      if (dups.length === 0) {
        console.log(`✅ No ${normalizedField} duplicates to remove.`);
        return [];
      }
      const idsToDelete = [];
      for (const group of dups) {
        const sorted = group.terms.sort((a, b) => parseInt(a[0]) - parseInt(b[0]));
        const toDelete = sorted.slice(1).map((t) => t[0]);
        idsToDelete.push(...toDelete);
      }
      const label = normalizedField === "translation" ? "Translation" : "Source";
      if (remove && config.enableSnapshots) {
        localStorage.setItem("term_manager_snapshot", JSON.stringify(await this.getTerms()));
      }
      if (remove) {
        try {
          await this.deleteTermsBatch(idsToDelete, true);
          console.log(`%c✅ Removed ${idsToDelete.length} ${label} duplicate terms`, "font-weight:bold;color:#4caf50");
        } catch (error) {
          console.error(`❌ TermManager.removeDuplicates() failed: ${error.message}`);
          throw error;
        }
      } else {
        console.log(`%c🧪 DRY RUN – would delete ${idsToDelete.length} ${label} duplicate terms`, "font-weight:bold;color:#2196f3");
        if (idsToDelete.length > 0) console.log("IDs to delete:", idsToDelete);
      }
      return idsToDelete;
    },

    /**
     * Finds groups of terms that have identical 'translation' and 'source' text (cached).
     * @returns {Promise<Array<object>>} Array of redundant groups.
     */
    async findRedundant() {
      if (!cache.isExpired(cache.redundant, config.cacheTtlRedundant)) {
        return cache.redundant.data;
      }
      const terms = await this.getTerms();
      if (!terms.length) return [];
      const groups = new Map();
      for (const term of terms) {
        const from = term[1];
        const to = term[2];
        const key = `${from.toLowerCase()}|${to.toLowerCase()}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(term);
      }
      const redundant = [];
      for (const [key, group] of groups) {
        if (group.length > 1) {
          redundant.push({
            translation: group[0][1],
            source: group[0][2],
            count: group.length,
            terms: group,
            combinedFilter: [...new Set(group.flatMap((t) => t[4] || []))],
          });
        }
      }
      cache.redundant.data = redundant;
      cache.redundant.timestamp = Date.now();
      return redundant;
    },

    /**
     * Prints a table of redundant term groups that can be merged.
     * @returns {Promise<Array<object>>} Redundant groups.
     */
    async listRedundant() {
      const redun = await this.findRedundant();
      if (redun.length === 0) {
        console.log("✅ No redundant terms found (all translation/source pairs are unique).");
        return redun;
      }
      console.log(`%c⚠️ Found ${redun.length} redundant groups (same translation & source)`, "font-weight:bold;color:#ff9800");
      const table = redun.map((r) => ({
        Translation: r.translation,
        Source: r.source,
        Count: r.count,
        "Current Filters": r.terms.map((t) => `[${(t[4] || ["global"]).join(",")}]`).join(" "),
        "Merged Filter": `[${r.combinedFilter.join(", ")}]`,
      }));
      console.table(table);
      console.log("%c💡 Use mergeRedundant(true) to combine them into single terms.", "color:#4caf50");
      return redun;
    },

    /**
     * Merges redundant term groups into one term (keeps oldest, combines filters, deletes others).
     * @param {boolean} [merge=false] - If true, actually perform the merge; else dry run.
     * @returns {Promise<void>}
     */
    async mergeRedundant(merge = false) {
      const redun = await this.findRedundant();
      if (redun.length === 0) {
        console.log("✅ No redundant terms to merge.");
        return;
      }
      const merges = [];
      for (const group of redun) {
        const sorted = group.terms.sort((a, b) => parseInt(a[0]) - parseInt(b[0]));
        const keepTerm = sorted[0];
        const deleteTerms = sorted.slice(1);
        const combinedFilter = [...new Set(group.terms.flatMap((t) => t[4] || []))];
        merges.push({
          keepId: keepTerm[0],
          deleteIds: deleteTerms.map((t) => t[0]),
          updatedFilter: combinedFilter,
        });
      }
      if (merge && config.enableSnapshots) {
        localStorage.setItem("term_manager_snapshot", JSON.stringify(await this.getTerms()));
      }
      if (merge) {
        try {
          for (const m of merges) {
            const termObj = (await this.getTerms()).find((t) => t[0] === m.keepId);
            if (!termObj) continue;
            const payload = {
              term: {
                from: termObj[1],
                to: termObj[2],
                case: termObj[3],
                filter: m.updatedFilter,
                source: termObj[5],
                source_id: termObj[6] || `id.raw.${termObj[5]}`,
                source_hash: termObj[7] || termObj[1],
              },
              lang: "en",
            };
            await apiRequest("PUT", `/api/v2/user/config/term/${m.keepId}`, payload);
            await this.deleteTermsBatch(m.deleteIds, true);
          }
          console.log(`%c✅ Merged ${merges.length} redundant groups, deleted ${merges.reduce((sum, m) => sum + m.deleteIds.length, 0)} terms`, "font-weight:bold;color:#4caf50");
          cache.invalidateTerms();
          cache.invalidateLibraryInfo();
        } catch (error) {
          console.error(`❌ TermManager.mergeRedundant() failed: ${error.message}`);
          throw error;
        }
      } else {
        console.log(`%c🧪 DRY RUN – would merge ${merges.length} groups, deleting ${merges.reduce((sum, m) => sum + m.deleteIds.length, 0)} terms`, "font-weight:bold;color:#2196f3");
        merges.forEach((m) => {
          console.log(`   Keep ${m.keepId}, delete [${m.deleteIds.join(", ")}], new filter: [${m.updatedFilter.join(", ")}]`);
        });
      }
    },

    /* ----- TITLE MANAGEMENT ----- */

    /**
     * Manually sets a title for a given raw_id (overwrites cache).
     * @param {number} rawId - Novel raw ID.
     * @param {string} title - Title to store.
     * @returns {void}
     */
    setTitle(rawId, title) {
      titleCache.set(rawId, title);
      saveTitleCache();
      console.log(`📝 Title set: raw ${rawId} → "${title}"`);
    },

    /**
     * Lists all cached titles (raw_id → title) in a table.
     * @returns {void}
     */
    listTitles() {
      console.table(
        [...titleCache].map(([raw, title]) => ({
          raw_id: raw,
          title,
        })),
      );
    },

    /* ----- HELP ----- */

    /**
     * Displays a categorized help menu with all available commands and examples.
     * @returns {void}
     */
    help() {
      console.log(`%c📖 TermManager – Available Commands`, "font-weight:bold;font-size:16px;color:#ffc107");
      const groups = [
        {
          title: "📊 Information & Stats",
          items: [
            ["printStats()", "Show term statistics (total, global, per‑novel)"],
            ["printNovelStats(12345)", "Show term count and examples for novel(s)"],
            ["listTitles()", "List cached novel titles"],
            ['listDuplicates("translation")', "Show duplicate translation (English) terms"],
            ['listDuplicates("source")', "Show duplicate source (original) terms"],
            ["listAllDuplicates()", "Show both translation and source duplicates"],
            ["listRedundant()", "Show terms with identical (source+translation) pairs"],
          ],
        },
        {
          title: "🔍 Search & Filter",
          items: [
            ['searchTerms("word")', "Search terms by source/translation (substring, case‑insensitive)"],
            ["listTermsByNovel(12345)", "List all terms belonging to a specific novel"],
            ["listGlobalTerms()", "List all global terms (no filter)"],
          ],
        },
        {
          title: "✏️ Term CRUD",
          items: [
            ['addTerm("from", "to", [filterIds])', "Add a new term (filter optional)"],
            ['addTerm("from", "to", null, null, true)', "Add with duplicate check"],
            ["editTerm(id, {from, to, filter})", "Edit an existing term"],
            ['deleteTermsByText("text")', "Preview deletion by translation text (dry run)"],
            ['deleteTermsByText("text", true)', "Actually delete by translation text"],
            ['deleteTermsByText("text", false, "source", true)', "Preview case‑sensitive deletion by source"],
            ["deleteTermsBatch([id1, id2], false)", "Preview deletion of terms by IDs"],
            ["deleteTermsBatch(12345, true)", "Actually delete a single term by ID"],
            ["deleteTermsByNovel(12345)", "Preview deletion of all terms for a novel"],
            ["deleteTermsByNovel([1,2], true)", "Actually delete terms for multiple novels"],
          ],
        },
        {
          title: "🌍 Global Terms",
          items: [
            ['addGlobalTerm("from", "to")', "Add a global term (applies to all novels)"],
            ['removeGlobalTermsByText("text")', "Preview removal of global terms"],
            ['removeGlobalTermsByText("text", true)', "Actually remove global terms"],
          ],
        },
        {
          title: "🚚 Move Terms",
          items: [
            ["moveTermsByNovel(12345, 67890)", "Preview moving ALL terms from novel 12345 to 67890"],
            ["moveTermsByNovel([1,2], 3, true)", "Actually move all terms from novels 1 and 2 to novel 3"],
            ["moveTermsByIds([id1, id2], 67890)", "Preview moving specific term IDs to novel 67890"],
            ["moveTermsByIds(12345, 67890, true)", "Actually move a single term ID to target novel"],
          ],
        },
        {
          title: "📁 Import / Export",
          items: [
            ["exportTerms()", "Export all terms as JSON file (downloads)"],
            ['exportTerms("csv")', "Export all terms as CSV file (downloads)"],
            ["importTermsWithPicker()", "Opens a file picker – select a JSON file to import"],
            ['importTermsWithPicker("csv")', "Opens a file picker – select a CSV file"],
            ["CSV format:", "from,to,filter,source,case"],
          ],
        },
        {
          title: "🧹 Cleanup & Merging",
          items: [
            ['removeDuplicates("translation", false)', "Preview duplicate translation terms to delete"],
            ['removeDuplicates("source", true)', "Actually delete duplicate source terms"],
            ["mergeRedundant(false)", "Preview merging redundant terms"],
            ["mergeRedundant(true)", "Actually merge redundant terms"],
          ],
        },
        {
          title: "📚 Novel Title Management",
          items: [
            ["smartCapture()", "Automatically perform the best action for the current page"],
            ["importTitlesFromLibraryAPI()", "Bulk import all titles from your library (folder 0 = all books)"],
            ["showTermQuota()", "Display term limit usage (profile page only)"],
            ["visitMissingNovels()", "Open tabs for novels without cached titles + show bookmarklet"],
            ["captureCurrentPage()", "Manually capture title from current novel page"],
            ['setTitle(12345, "My Novel")', "Manually set a title for a raw_id"],
          ],
        },
        {
          title: "⚙️ Configuration",
          items: [
            ["getConfig()", "Show current configuration"],
            ["setConfig({ requestDelayMs: 500 })", "Update settings (partial)"],
            ["resetConfig()", "Reset to factory defaults"],
          ],
        },
      ];
      groups.forEach((group) => {
        console.log(`%c\n${group.title}`, "font-weight:bold;color:#4CAF50");
        group.items.forEach(([cmd, desc]) => {
          console.log(`   %c${cmd.padEnd(40)}%c- ${desc}`, "color:#FFD966", "color:inherit");
        });
      });
      console.log(`%c\n💡 TIP: Most destructive actions default to DRY RUN (preview). Set the second parameter to true to execute.`, "color:#ff9800");
      console.log(`%c🔗 Examples script usage:`, "color:#2196f3");
      console.log(`   TermManager.removeDuplicates('translation', true)`);
      console.log(`   TermManager.deleteTermsByNovel(25326, true)`);
      console.log(`   TermManager.moveTermsByIds('1765432198765', 67890, true)`);
      console.log(`   TermManager.smartCapture()`);
      console.log(`   TermManager.setConfig({ requestDelayMs: 500, cacheTtlTerms: 10000 })`);
    },
  };

  // Attach helper functions to the public API
  TermManager.getPageContext = getPageContext;
  TermManager.fetchLibraryPage = fetchLibraryPage;
  TermManager.importTitlesFromLibraryAPI = importTitlesFromLibraryAPI;
  TermManager.showTermQuota = showTermQuota;
  TermManager.smartCapture = smartCapture;
  TermManager.visitMissingNovels = visitMissingNovels;
  TermManager.captureCurrentPage = captureCurrentPage;

  // Configuration methods
  TermManager.getConfig = () => ({ ...config });
  TermManager.setConfig = (newConfig) => {
    if (typeof newConfig !== "object" || newConfig === null) {
      throw new Error("Config must be an object");
    }
    config = { ...config, ...newConfig };
    saveConfig();
    console.log("✅ Config updated:", config);
  };
  TermManager.resetConfig = () => {
    config = { ...DEFAULT_CONFIG };
    saveConfig();
    console.log("✅ Config reset to defaults:", config);
  };

  // Additional methods for UI
  TermManager.getStoredTitles = getStoredTitles;
  TermManager.invalidateTerms = () => {
    cache.terms.timestamp = 0;
  };

  window.TermManager = TermManager;
  console.log("✅ TermManager loaded. Type TermManager.help() for commands.");
})();
