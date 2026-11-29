/**
 * MY-HOSP-STAR — Core Application
 * ============================================================
 * Shared data store, national/state benchmark calculations,
 * safe HTML utilities, star rating & card renderers,
 * compare tray, geolocation, and navigation helpers.
 */

'use strict';

/* ============================================================
   UNIFIED CONFIG BRIDGE
   Reads from window.SITE_CONFIG (config.js) with safe defaults
   ============================================================ */
const APP_CONFIG = (() => {
  const cfg = window.SITE_CONFIG || {};
  return {
    DATA_URL:      cfg.FALLBACK_JSON      || '../data/hospitals.json',
    DATA_URL_ROOT: cfg.FALLBACK_JSON_ROOT || './data/hospitals.json',
    MAX_COMPARE:   cfg.MAX_COMPARE        || 4,
    DEFAULT_SORT:  cfg.DEFAULT_SORT       || 'name_az',
    MAP_CENTER:    cfg.MAP_CENTER         || [4.2105, 108.9758],
    MAP_ZOOM:      cfg.MAP_DEFAULT_ZOOM   || 6,
    SCORING:       cfg.SCORING_WEIGHTS    || {
      hpia:    0.50,
      cluster: 0.25,
      mypsq:   0.15,
      casemix: 0.10,
    },
    SPECIAL_SCORING: cfg.SPECIAL_SCORING_WEIGHTS || {
      hpia:    0.65,
      cluster: 0.10,
      mypsq:   0.15,
      casemix: 0.10,
    },
  };
})();

/* ============================================================
   UTILS — formatting, XSS escaping, search, sort, CSV export
   ============================================================ */
const Utils = {
  /**
   * Escape untrusted text before injecting into HTML strings.
   */
  escapeHtml(val) {
    if (val === undefined || val === null) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  /**
   * Allow only safe http(s) URLs for external hospital links.
   */
  sanitizeUrl(url) {
    if (!url) return null;
    const trimmed = String(url).trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) return `https://${trimmed}`;
    return null;
  },

  formatScore(val, decimals = 1) {
    if (val === undefined || val === null || Number.isNaN(Number(val))) return '—';
    return Number(val).toFixed(decimals);
  },

  formatPct(val) {
    if (val === undefined || val === null || Number.isNaN(Number(val))) return '—';
    return `${Math.round(Number(val))}%`;
  },

  formatDistance(km) {
    if (km === undefined || km === null || Number.isNaN(Number(km))) return null;
    return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
  },

  slugify(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  },

  debounce(fn, ms = 250) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  },

  haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = this._toRad(lat2 - lat1);
    const dLng = this._toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(this._toRad(lat1)) *
        Math.cos(this._toRad(lat2)) *
        Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  _toRad(deg) {
    return (deg * Math.PI) / 180;
  },

  /**
   * Sort hospitals cleanly; missing numeric metrics always sink to the bottom.
   */
  sortHospitals(hospitals, sortKey, userLat, userLng) {
    const descNullLast = (aVal, bVal, aName, bName) => {
      const aHas = aVal !== undefined && aVal !== null;
      const bHas = bVal !== undefined && bVal !== null;
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      if (aHas && bHas && bVal !== aVal) return bVal - aVal;
      return (aName || '').localeCompare(bName || '');
    };

    return [...hospitals].sort((a, b) => {
      switch (sortKey) {
        case 'closest':
          if (userLat == null && a._distance == null && b._distance == null) return 0;
          return (a._distance ?? Infinity) - (b._distance ?? Infinity);
        case 'rating_desc':
          return descNullLast(a.quality?.overall_score, b.quality?.overall_score, a.hospital_name, b.hospital_name);
        case 'satisfaction_desc':
          return descNullLast(
            a.quality?.mypsq?.overall_satisfaction_pct,
            b.quality?.mypsq?.overall_satisfaction_pct,
            a.hospital_name,
            b.hospital_name
          );
        case 'hpia_desc':
          return descNullLast(a.quality?.hpia?.score, b.quality?.hpia?.score, a.hospital_name, b.hospital_name);
        case 'clisqi_desc':
          return descNullLast(a.quality?.clisqi?.score, b.quality?.clisqi?.score, a.hospital_name, b.hospital_name);
        case 'cluster_desc':
          return descNullLast(a.quality?.cluster?.score, b.quality?.cluster?.score, a.hospital_name, b.hospital_name);
        case 'casemix_desc':
          return descNullLast(a.quality?.casemix?.score, b.quality?.casemix?.score, a.hospital_name, b.hospital_name);
        case 'name_az':
        default:
          return (a.hospital_name || '').localeCompare(b.hospital_name || '');
      }
    });
  },

  /**
   * Null-safe text search across key hospital fields.
   */
  searchHospitals(hospitals, query) {
    if (!query || query.trim().length < 2) return hospitals;
    const q = query.toLowerCase().trim();
    return hospitals.filter(h => {
      return (
        (h.hospital_name  || '').toLowerCase().includes(q) ||
        (h.official_name  || '').toLowerCase().includes(q) ||
        (h.state          || '').toLowerCase().includes(q) ||
        (h.district       || '').toLowerCase().includes(q) ||
        (h.town           || '').toLowerCase().includes(q) ||
        (h.postcode       || '').toLowerCase().includes(q) ||
        (h.cluster_name   || '').toLowerCase().includes(q) ||
        (h.hospital_type  || '').toLowerCase().includes(q)
      );
    });
  },

  filterHospitals(hospitals, filters) {
    return hospitals.filter(h => {
      if (filters.states?.length && !filters.states.includes(h.state)) return false;
      if (filters.types?.length && !filters.types.includes(h.hospital_type)) return false;
      if (filters.clusters?.length && !filters.clusters.includes(h.cluster_name)) return false;
      if (filters.specialist != null && h.specialist_status !== filters.specialist) return false;
      if (filters.clusterRole && (h.cluster_role || '').toLowerCase() !== filters.clusterRole.toLowerCase()) return false;
      if (filters.minRating != null && (h.quality?.overall_score ?? -1) < filters.minRating) return false;
      if (filters.maxDistance != null && h._distance != null && h._distance > filters.maxDistance) return false;
      return true;
    });
  },

  addDistances(hospitals, lat, lng) {
    return hospitals.map(h => ({
      ...h,
      _distance:
        h.latitude != null && h.longitude != null
          ? this.haversineKm(lat, lng, h.latitude, h.longitude)
          : null,
    }));
  },

  getUrlParams() {
    return Object.fromEntries(new URLSearchParams(window.location.search));
  },

  setUrlParams(params, replace = false) {
    const url = new URL(window.location);
    Object.entries(params).forEach(([k, v]) => {
      if (v == null || v === '') url.searchParams.delete(k);
      else url.searchParams.set(k, v);
    });
    if (replace) window.history.replaceState({}, '', url);
    else window.history.pushState({}, '', url);
  },

  normalizeInstitutionName(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/&/g, ' dan ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  },

  isSpecialInstitution(hospital) {
    if (!hospital) return false;
    const targets = window.SITE_CONFIG?.SPECIAL_INSTITUTIONS || [
      'Institut Kanser Negara',
      'Hospital Tunku Azizah',
      'Hospital Wanita dan Kanak-Kanak, Likas',
      'Hospital Rehabilitasi Cheras',
      'Pusat Jantung Sarawak',
      'Hospital Bahagia Ulu Kinta',
      'Hospital Permai',
      'Institut Perubatan Respiratori',
      'Hospital Mesra Bukit Padang',
      'Hospital Sentosa',
    ];
    const candidates = typeof hospital === 'string'
      ? [hospital]
      : [hospital.hospital_name, hospital.official_name];

    const normCandidates = candidates
      .map(c => this.normalizeInstitutionName(c))
      .filter(Boolean);

    if (!normCandidates.length) return false;

    return targets.some(target => {
      const normTarget = this.normalizeInstitutionName(target);
      return normCandidates.some(c => c === normTarget || c.startsWith(`${normTarget} `));
    });
  },

  getScoringWeights(hospital) {
    const isSpecial = this.isSpecialInstitution(hospital);
    const weights = isSpecial
      ? (window.SITE_CONFIG?.SPECIAL_SCORING_WEIGHTS || APP_CONFIG.SPECIAL_SCORING)
      : (window.SITE_CONFIG?.SCORING_WEIGHTS || APP_CONFIG.SCORING);
    return {
      isSpecial,
      weights,
      label: isSpecial ? 'Special Institution' : 'Standard',
      summary: isSpecial ? '65 / 10 / 15 / 10' : '50 / 25 / 15 / 10',
    };
  },

  exportToCsv(hospitals, filename = 'my-hosp-star-hospitals.csv') {
    if (!Array.isArray(hospitals) || hospitals.length === 0) {
      this.toast('No hospitals to export.', 'warning');
      return;
    }

    const headers = [
      'Hospital ID', 'Hospital Name', 'State', 'District', 'Type',
      'Specialist', 'Cluster', 'Cluster Role', 'Weightage Scheme', 'Data Year',
      'Overall Score', 'Overall Stars', 'HPIA Score', 'CliSQI Score',
      'Cluster Score', 'MyPSQ Score', 'Patient Satisfaction (%)', 'Casemix Score',
    ];

    const csvCell = (val) => {
      if (val === undefined || val === null) return '';
      const str = String(val);
      return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };

    const lines = [headers.join(',')];
    hospitals.forEach(h => {
      const q = h.quality || {};
      const scheme = this.getScoringWeights(h);
      const row = [
        h.hospital_id,
        h.hospital_name,
        h.state,
        h.district || h.town || '',
        h.hospital_type || '',
        h.specialist_status === true ? 'Yes' : h.specialist_status === false ? 'No' : '',
        h.cluster_name || '',
        h.cluster_role || '',
        `${scheme.label} (${scheme.summary})`,
        h.data_year || '',
        q.overall_score ?? '',
        q.overall_star_rating ?? '',
        q.hpia?.score ?? '',
        q.clisqi?.score ?? '',
        q.cluster?.score ?? '',
        q.mypsq?.score ?? '',
        q.mypsq?.overall_satisfaction_pct ?? '',
        q.casemix?.score ?? '',
      ];
      lines.push(row.map(csvCell).join(','));
    });

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.toast(`Exported ${hospitals.length} hospitals to CSV`, 'success');
  },

  /**
   * Show non-blocking toast notification.
   */
  toast(message, type = 'info', duration = 3200) {
    let container = document.querySelector('.notification');
    if (!container) {
      container = document.createElement('div');
      container.className = 'notification';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }

    const borderColors = {
      info:    'var(--color-primary)',
      success: 'var(--color-success, #16a34a)',
      warning: 'var(--color-warning, #d97706)',
      error:   'var(--color-danger, #dc2626)',
    };

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.style.borderLeftColor = borderColors[type] || borderColors.info;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 200ms ease';
      setTimeout(() => toast.remove(), 220);
    }, duration);
  },
};

/* ============================================================
   DATA STORE — single source of truth + benchmark engine
   ============================================================ */
const DataStore = {
  hospitals: [],
  meta: {},
  scoringConfig: {},
  loaded: false,
  compareList: [],
  _loadingPromise: null,
  _benchmarksCache: null,

  async load(urlOverride = null, options = {}) {
    const forceRefresh = Boolean(options.forceRefresh);

    if (forceRefresh) {
      this.loaded = false;
      this._loadingPromise = null;
      this._benchmarksCache = null;
      const sheetId = window.SITE_CONFIG?.GOOGLE_SHEET_ID;
      if (window.SheetsLoader?.clearCache) {
        window.SheetsLoader.clearCache(sheetId);
      }
    }

    if (this.loaded) return this;
    if (this._loadingPromise) return this._loadingPromise;

    this._loadingPromise = this._performLoad(urlOverride, forceRefresh);
    try {
      await this._loadingPromise;
      return this;
    } finally {
      this._loadingPromise = null;
    }
  },

  async _performLoad(urlOverride, forceRefresh) {
    const cfg          = window.SITE_CONFIG || {};
    const sheetId      = cfg.GOOGLE_SHEET_ID || '';
    const isConfigured = Boolean(sheetId && sheetId !== 'YOUR_SHEET_ID_HERE');

    // ── Path A: Live Google Sheets (gviz) ────────────────────
    if (!urlOverride && isConfigured && window.SheetsLoader) {
      try {
        const result = await window.SheetsLoader.load(sheetId, {
          tabMain:      cfg.SHEET_TABS?.hospitals         || 'hospitals',
          tabTrend:     cfg.SHEET_TABS?.mypsq_trend       || 'mypsq_trend',
          tabHpia:      cfg.SHEET_TABS?.hpia_indicators   || 'hpia_indicators',
          tabClisqi:    cfg.SHEET_TABS?.clisqi_indicators || 'clisqi_indicators',
          cacheTtlMs:   cfg.CACHE_TTL_MS,
          forceRefresh,
        });
        this.hospitals        = result.hospitals;
        this.meta             = result.meta;
        this.loaded           = true;
        this._benchmarksCache = null;
        this._onDataReady();
        return this;
      } catch (err) {
        console.error('[DataStore] Google Sheets failed — attempting JSON fallback…', err);
      }
    }

    // ── Path B: Static JSON fallback ─────────────────────────
    const isInPages = window.location.pathname.includes('/pages/');
    const jsonUrl =
      urlOverride ||
      (isInPages
        ? cfg.FALLBACK_JSON      || '../data/hospitals.json'
        : cfg.FALLBACK_JSON_ROOT || './data/hospitals.json');

    try {
      const res = await fetch(jsonUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      this.hospitals        = data.hospitals      || [];
      this.meta             = data.meta           || {};
      this.scoringConfig    = data.scoring_config || {};
      this.loaded           = true;
      this._benchmarksCache = null;
      console.log(`[DataStore] ✅ Loaded ${this.hospitals.length} hospitals from JSON fallback`);
      this._onDataReady();
    } catch (err) {
      console.error('[DataStore] JSON fallback also failed:', err);
      throw new Error(
        'Could not load hospital data.\n' +
          (isConfigured
            ? 'Check your Google Sheet ID and sharing settings in assets/js/config.js.'
            : 'Set GOOGLE_SHEET_ID in assets/js/config.js, or verify data/hospitals.json exists.')
      );
    }

    return this;
  },

  /**
   * Synchronise shared UI components (like Compare Tray) once data arrives.
   */
  _onDataReady() {
    // Prune stale compare IDs that no longer exist in the dataset
    const validIds = new Set(this.hospitals.map(h => h.hospital_id));
    const pruned   = this.compareList.filter(id => validIds.has(id));
    if (pruned.length !== this.compareList.length) {
      this.compareList = pruned;
      this._saveCompare();
    }
    if (window.CompareTray) {
      window.CompareTray.render();
    }
  },

  async reload() {
    return this.load(null, { forceRefresh: true });
  },

  getAll() {
    return this.hospitals;
  },

  getById(id) {
    return this.hospitals.find(h => h.hospital_id === id);
  },

  getStates() {
    return [...new Set(this.hospitals.map(h => h.state).filter(Boolean))].sort();
  },

  getClusters() {
    return [...new Set(this.hospitals.map(h => h.cluster_name).filter(Boolean))].sort();
  },

  getTypes() {
    return [...new Set(this.hospitals.map(h => h.hospital_type).filter(Boolean))].sort();
  },

  getStats() {
    const benchmarks = this.getBenchmarks();
    return {
      total:               this.hospitals.length,
      states:              this.getStates().length,
      clusters:            this.getClusters().length,
      withRating:          this.hospitals.filter(h => h.quality?.overall_score != null).length,
      specialInstitutions: this.hospitals.filter(h => Utils.isSpecialInstitution(h)).length,
      avgOverall:          benchmarks.national.overall,
      avgSatisfaction:     benchmarks.national.mypsq_pct,
    };
  },

  /**
   * Compute national & state averages + domain completeness metrics.
   * Cached until data reloads.
   */
  getBenchmarks() {
    if (this._benchmarksCache) return this._benchmarksCache;

    const avg = (nums) => {
      const valid = nums.filter(n => typeof n === 'number' && Number.isFinite(n));
      if (!valid.length) return null;
      return valid.reduce((sum, n) => sum + n, 0) / valid.length;
    };

    const list  = this.hospitals;
    const total = list.length || 1;

    const national = {
      overall:   avg(list.map(h => h.quality?.overall_score)),
      hpia:      avg(list.map(h => h.quality?.hpia?.score)),
      clisqi:    avg(list.map(h => h.quality?.clisqi?.score)),
      cluster:   avg(list.map(h => h.quality?.cluster?.score)),
      mypsq:     avg(list.map(h => h.quality?.mypsq?.score)),
      mypsq_pct: avg(list.map(h => h.quality?.mypsq?.overall_satisfaction_pct)),
      casemix:   avg(list.map(h => h.quality?.casemix?.score)),
    };

    // Per-state rollups
    const byState = {};
    this.getStates().forEach(state => {
      const subset = list.filter(h => h.state === state);
      byState[state] = {
        state,
        count:           subset.length,
        specialistCount: subset.filter(h => h.specialist_status === true).length,
        withRating:      subset.filter(h => h.quality?.overall_score != null).length,
        overall:         avg(subset.map(h => h.quality?.overall_score)),
        hpia:            avg(subset.map(h => h.quality?.hpia?.score)),
        clisqi:          avg(subset.map(h => h.quality?.clisqi?.score)),
        cluster:         avg(subset.map(h => h.quality?.cluster?.score)),
        mypsq:           avg(subset.map(h => h.quality?.mypsq?.score)),
        mypsq_pct:       avg(subset.map(h => h.quality?.mypsq?.overall_satisfaction_pct)),
        casemix:         avg(subset.map(h => h.quality?.casemix?.score)),
      };
    });

    // Data completeness metrics (powers About Data health dashboard)
    const countValid = (fn) => list.filter(fn).length;
    const completeness = {
      total:       list.length,
      overall:     { count: countValid(h => h.quality?.overall_score != null) },
      hpia:        { count: countValid(h => h.quality?.hpia?.score != null) },
      clisqi:      { count: countValid(h => h.quality?.clisqi?.score != null) },
      cluster:     { count: countValid(h => h.quality?.cluster?.score != null) },
      mypsq:       { count: countValid(h => h.quality?.mypsq?.score != null || h.quality?.mypsq?.overall_satisfaction_pct != null) },
      casemix:     { count: countValid(h => h.quality?.casemix?.score != null) },
      coordinates: { count: countValid(h => h.latitude != null && h.longitude != null) },
    };
    Object.keys(completeness).forEach(k => {
      if (k !== 'total') {
        completeness[k].pct = Math.round((completeness[k].count / total) * 100);
      }
    });

    this._benchmarksCache = { national, byState, completeness };
    return this._benchmarksCache;
  },

  /**
   * Return the nearest hospitals to a given hospital based on GPS coordinates.
   */
  getNearby(hospital, limit = 4) {
    if (!hospital || hospital.latitude == null || hospital.longitude == null) return [];
    return this.hospitals
      .filter(h => h.hospital_id !== hospital.hospital_id && h.latitude != null && h.longitude != null)
      .map(h => ({
        ...h,
        _distance: Utils.haversineKm(hospital.latitude, hospital.longitude, h.latitude, h.longitude),
      }))
      .sort((a, b) => a._distance - b._distance)
      .slice(0, limit);
  },

  // ── Compare list management ───────────────────────────────
  addToCompare(id) {
    if (!id || this.compareList.includes(id)) return false;
    if (this.compareList.length >= APP_CONFIG.MAX_COMPARE) return false;
    this.compareList.push(id);
    this._saveCompare();
    return true;
  },

  removeFromCompare(id) {
    this.compareList = this.compareList.filter(i => i !== id);
    this._saveCompare();
  },

  clearCompare() {
    this.compareList = [];
    this._saveCompare();
  },

  inCompare(id) {
    return this.compareList.includes(id);
  },

  _saveCompare() {
    try {
      sessionStorage.setItem('kkm_compare', JSON.stringify(this.compareList));
    } catch {
      // Ignore private browsing restrictions
    }
  },

  _loadCompare() {
    try {
      const saved = sessionStorage.getItem('kkm_compare');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) this.compareList = parsed;
      }
    } catch {
      this.compareList = [];
    }
  },
};

DataStore._loadCompare();

/* ============================================================
   STAR RATING RENDERER
   ============================================================ */
const StarRating = {
  render(score, stars, opts = {}) {
    const { size = 'md', showScore = true, maxStars = 5 } = opts;

    if (stars == null && score == null) {
      return `<span class="text-muted" style="font-size:var(--text-sm)">Not rated</span>`;
    }

    const displayStars = stars != null ? Number(stars) : Math.round(Number(score) * 2) / 2;
    const displayScore = score != null ? Number(score) : Number(stars);

    const starsHtml = this._buildStars(displayStars, maxStars);
    const sizeClass = size === 'lg' ? 'star-rating-lg' : '';

    const scoreHtml = showScore
      ? `<span class="star-score">${Utils.formatScore(displayScore)}</span>
         <span class="star-max">/ ${maxStars}</span>`
      : '';

    return `
      <div class="star-rating ${sizeClass}"
           role="img"
           aria-label="${Utils.formatScore(displayScore)} out of ${maxStars} stars">
        <div class="stars" aria-hidden="true">${starsHtml}</div>
        ${scoreHtml}
      </div>`;
  },

  _buildStars(rating, max) {
    let html = '';
    for (let i = 1; i <= max; i++) {
      if (rating >= i) {
        html += `<span class="star full" aria-hidden="true">★</span>`;
      } else if (rating >= i - 0.5) {
        html += `<span class="star half" aria-hidden="true" style="
          background: linear-gradient(90deg, #f59e0b 50%, var(--grey-300) 50%);
          -webkit-background-clip: text; -webkit-text-fill-color: transparent;
          background-clip: text;">★</span>`;
      } else {
        html += `<span class="star empty" aria-hidden="true">★</span>`;
      }
    }
    return html;
  },
};

/* ============================================================
   DATA STATUS RENDERER
   ============================================================ */
const DataStatus = {
  LABELS: {
    available:      'Available',
    not_available:  'Not available',
    not_reported:   'Not reported',
    not_applicable: 'Not applicable',
    suppressed:     'Suppressed',
    pending:        'Pending',
    estimated:      'Estimated',
  },

  render(status) {
    const safeStatus = this.LABELS[status] ? status : 'not_available';
    const label = this.LABELS[safeStatus];
    return `<span class="data-status ${safeStatus}">${Utils.escapeHtml(label)}</span>`;
  },

  renderScore(value, status, unit = '') {
    if (value != null) {
      return `<strong>${Utils.formatScore(value)}${Utils.escapeHtml(unit)}</strong>`;
    }
    const label = this.LABELS[status] || 'Data not available';
    return `<span class="text-muted" style="font-size:var(--text-sm)">${Utils.escapeHtml(label)}</span>`;
  },
};

/* ============================================================
   HOSPITAL CARD RENDERER
   ============================================================ */
const HospitalCard = {
  _prefix() {
    return window.location.pathname.includes('/pages/') ? '' : 'pages/';
  },

  render(hospital, opts = {}) {
    const { showDistance = true, showCompareBtn = true } = opts;
    const q       = hospital.quality || {};
    const mypsq   = q.mypsq   || {};
    const hpia    = q.hpia    || {};
    const clisqi  = q.clisqi  || {};
    const cluster = q.cluster || {};
    const casemix = q.casemix || {};

    const idSafe   = Utils.escapeHtml(hospital.hospital_id);
    const idUrl    = encodeURIComponent(hospital.hospital_id);
    const nameSafe = Utils.escapeHtml(hospital.hospital_name);
    const locParts = [hospital.town || hospital.district, hospital.state].filter(Boolean);
    const locSafe  = Utils.escapeHtml(locParts.join(', '));
    const detailHref = `${this._prefix()}hospital.html?id=${idUrl}`;

    const distanceHtml =
      showDistance && hospital._distance != null
        ? `<span class="distance-tag">
             <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
               <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
             </svg>
             ${Utils.escapeHtml(Utils.formatDistance(hospital._distance))} away
           </span>`
        : '';

    const satPct = mypsq.overall_satisfaction_pct;
    const satClamped = satPct != null ? Math.max(0, Math.min(100, Number(satPct))) : 0;
    const satisfactionHtml =
      mypsq.status === 'available' && satPct != null
        ? `<div class="satisfaction-bar-wrap">
             <div class="satisfaction-bar-label">
               <span class="satisfaction-bar-label-text">Patient Satisfaction</span>
               <span class="satisfaction-bar-label-pct">${Utils.formatPct(satPct)}</span>
             </div>
             <div class="satisfaction-bar" role="progressbar"
                  aria-valuenow="${Math.round(satClamped)}" aria-valuemin="0" aria-valuemax="100">
               <div class="satisfaction-bar-fill" style="width:${satClamped}%"></div>
             </div>
           </div>`
        : '';

    const inCompare    = DataStore.inCompare(hospital.hospital_id);
    const compareLabel = inCompare ? '✓ Added' : '+ Compare';
    const isSpecial    = Utils.isSpecialInstitution(hospital);

    return `
      <article class="hospital-card"
               data-id="${idSafe}"
               aria-label="${nameSafe}">
        <div class="hospital-card-header">
          <h3 class="hospital-card-name">
            <a href="${detailHref}">${nameSafe}</a>
          </h3>
          <div class="hospital-card-badges">
            ${isSpecial ? `<span class="badge badge-special" title="Special Institution weightage: HPIA 65%, Cluster 10%, MyPSQ 15%, Casemix 10%">Special Institution</span>` : ''}
            ${hospital.hospital_type ? `<span class="badge badge-type">${Utils.escapeHtml(hospital.hospital_type)}</span>` : ''}
            ${hospital.specialist_status ? `<span class="badge badge-specialist">Specialist</span>` : ''}
            ${hospital.cluster_role === 'Lead' ? `<span class="badge badge-lead">Lead Hospital</span>` : ''}
          </div>
        </div>

        <div class="hospital-card-location">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
          </svg>
          <span>
            ${locSafe}
            ${hospital.cluster_name ? ` · ${Utils.escapeHtml(hospital.cluster_name)}` : ''}
          </span>
        </div>

        <div class="hospital-card-rating">
          ${StarRating.render(q.overall_score, q.overall_star_rating)}
          <span class="rating-label">Overall Quality</span>
        </div>

        ${satisfactionHtml}

        <div class="quality-grid">
          ${this._qualityPill('HPIA', hpia.score, hpia.status)}
          ${this._qualityPill('CliSQI', clisqi.score, clisqi.status)}
          ${this._qualityPill('Cluster', cluster.score, cluster.status)}
          ${this._qualityPill('MyPSQ', mypsq.score, mypsq.status)}
          ${this._qualityPill('Casemix', casemix.score, casemix.status)}
        </div>

        <div class="hospital-card-footer">
          ${distanceHtml}
          <div class="card-actions">
            <a href="${detailHref}" class="btn btn-primary btn-sm">View Hospital</a>
            ${showCompareBtn ? `
            <button type="button"
                    class="btn btn-compare btn-sm ${inCompare ? 'selected' : ''}"
                    data-compare-toggle="${idSafe}"
                    aria-label="${inCompare ? 'Remove from comparison' : 'Add to comparison'}"
                    aria-pressed="${inCompare}">
              ${compareLabel}
            </button>` : ''}
          </div>
        </div>
      </article>`;
  },

  _qualityPill(label, score, status) {
    const valueHtml =
      score != null
        ? `<div class="quality-pill-value">${Utils.formatScore(score)}</div>`
        : `<div class="quality-pill-value na">${Utils.escapeHtml(DataStatus.LABELS[status] || 'N/A')}</div>`;
    return `
      <div class="quality-pill" data-tooltip="${Utils.escapeHtml(label)}">
        <div class="quality-pill-label">${Utils.escapeHtml(label)}</div>
        ${valueHtml}
      </div>`;
  },
};

/* ============================================================
   COMPARE TRAY
   ============================================================ */
const CompareTray = {
  el: null,

  init() {
    this.el = document.getElementById('compare-tray');
    if (!this.el) return;
    this.render();
  },

  render() {
    if (!this.el) {
      this.el = document.getElementById('compare-tray');
      if (!this.el) return;
    }

    const list = DataStore.compareList;
    if (list.length === 0) {
      this.el.classList.remove('visible');
      document.body.classList.remove('has-compare-tray');
      this.el.innerHTML = '';
      return;
    }

    this.el.classList.add('visible');
    document.body.classList.add('has-compare-tray');

    const slots = [];
    for (let i = 0; i < APP_CONFIG.MAX_COMPARE; i++) {
      if (i < list.length) {
        const id   = list[i];
        const h    = DataStore.getById(id);
        const name = h ? h.hospital_name : (DataStore.loaded ? id : 'Loading…');
        slots.push(`
          <div class="compare-tray-hospital">
            <span>${Utils.escapeHtml(name)}</span>
            <button type="button"
                    class="compare-tray-remove"
                    data-compare-remove="${Utils.escapeHtml(id)}"
                    aria-label="Remove ${Utils.escapeHtml(name)} from comparison">×</button>
          </div>`);
      } else {
        slots.push(`<div class="compare-tray-slot">Add hospital ${i + 1}</div>`);
      }
    }

    const prefix = window.location.pathname.includes('/pages/') ? '' : 'pages/';
    const idsParam = list.map(encodeURIComponent).join(',');

    this.el.innerHTML = `
      <div class="compare-tray-inner">
        <span class="compare-tray-title">Compare (${list.length}/${APP_CONFIG.MAX_COMPARE})</span>
        <div class="compare-tray-hospitals">${slots.join('')}</div>
        <div style="display:flex;gap:var(--space-2)">
          <button type="button" class="btn btn-ghost btn-sm" data-compare-clear="true">Clear all</button>
          <a href="${prefix}compare.html?ids=${idsParam}" class="btn btn-primary btn-sm">Compare Hospitals →</a>
        </div>
      </div>`;
  },
};

/* ============================================================
   GLOBAL & DELEGATED COMPARE HANDLERS
   ============================================================ */
function syncCompareButtons(id) {
  const inCompare = DataStore.inCompare(id);
  document.querySelectorAll(`[data-id="${CSS.escape(id)}"] .btn-compare, [data-compare-toggle="${CSS.escape(id)}"]`).forEach(btn => {
    btn.textContent = inCompare ? '✓ Added' : '+ Compare';
    btn.classList.toggle('selected', inCompare);
    btn.setAttribute('aria-pressed', String(inCompare));
  });
}

window.toggleCompare = function(id, e) {
  e?.stopPropagation();
  if (DataStore.inCompare(id)) {
    DataStore.removeFromCompare(id);
    const h = DataStore.getById(id);
    Utils.toast(`${h?.hospital_name || id} removed from comparison`, 'info');
  } else {
    const added = DataStore.addToCompare(id);
    if (!added) {
      Utils.toast(`You can compare up to ${APP_CONFIG.MAX_COMPARE} hospitals at a time.`, 'warning');
      return;
    }
    const h = DataStore.getById(id);
    Utils.toast(`${h?.hospital_name || id} added to comparison`, 'success');
  }
  syncCompareButtons(id);
  CompareTray.render();
};

window.removeCompare = function(id) {
  DataStore.removeFromCompare(id);
  syncCompareButtons(id);
  CompareTray.render();
};

window.clearCompare = function() {
  const previous = [...DataStore.compareList];
  DataStore.clearCompare();
  previous.forEach(syncCompareButtons);
  document.querySelectorAll('.btn-compare.selected').forEach(btn => {
    btn.textContent = '+ Compare';
    btn.classList.remove('selected');
    btn.setAttribute('aria-pressed', 'false');
  });
  CompareTray.render();
};

// Delegated listener for safe data-attribute compare buttons
document.addEventListener('click', (e) => {
  const toggleBtn = e.target.closest('[data-compare-toggle]');
  if (toggleBtn) {
    e.preventDefault();
    e.stopPropagation();
    window.toggleCompare(toggleBtn.dataset.compareToggle, e);
    return;
  }

  const removeBtn = e.target.closest('[data-compare-remove]');
  if (removeBtn) {
    e.preventDefault();
    window.removeCompare(removeBtn.dataset.compareRemove);
    return;
  }

  const clearBtn = e.target.closest('[data-compare-clear]');
  if (clearBtn) {
    e.preventDefault();
    window.clearCompare();
  }
});

/* ============================================================
   GEOLOCATION HELPER
   ============================================================ */
const GeoHelper = {
  userLat: null,
  userLng: null,

  requestLocation() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation not supported by this browser.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        pos => {
          this.userLat = pos.coords.latitude;
          this.userLng = pos.coords.longitude;
          resolve({ lat: this.userLat, lng: this.userLng });
        },
        err => reject(err),
        { timeout: 10000, enableHighAccuracy: false }
      );
    });
  },
};

/* ============================================================
   SKELETON LOADER
   ============================================================ */
const Skeleton = {
  card() {
    return `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skeleton skeleton-title"></div>
        <div class="skeleton skeleton-line" style="width:50%"></div>
        <div class="skeleton skeleton-line"></div>
        <div class="skeleton skeleton-sub"></div>
      </div>`;
  },

  cards(n = 6) {
    return Array(n).fill(0).map(() => this.card()).join('');
  },
};

/* ============================================================
   MOBILE NAV — clean toggle, outside-click & resize-safe
   ============================================================ */
function initMobileNav() {
  const btn = document.querySelector('.mobile-menu-btn');
  const nav = document.querySelector('.site-nav');
  if (!btn || !nav) return;

  function closeNav() {
    nav.classList.remove('nav-open');
    nav.removeAttribute('style');
    btn.setAttribute('aria-expanded', 'false');
  }

  function openNav() {
    nav.classList.add('nav-open');
    // Inline fallback keeps mobile drawer working immediately across all CSS versions
    nav.style.display       = 'flex';
    nav.style.flexDirection = 'column';
    nav.style.position      = 'absolute';
    nav.style.top           = '64px';
    nav.style.left          = '0';
    nav.style.right         = '0';
    nav.style.background    = 'var(--white, #ffffff)';
    nav.style.padding       = '1rem';
    nav.style.borderBottom  = '1px solid var(--grey-200, #e2e8f0)';
    nav.style.boxShadow     = '0 8px 24px rgba(0,0,0,0.12)';
    nav.style.zIndex        = '99';
    btn.setAttribute('aria-expanded', 'true');
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (nav.classList.contains('nav-open')) closeNav();
    else openNav();
  });

  // Close when clicking outside or pressing Escape
  document.addEventListener('click', (e) => {
    if (nav.classList.contains('nav-open') && !e.target.closest('.site-header')) {
      closeNav();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('nav-open')) {
      closeNav();
      btn.focus();
    }
  });

  // Clear mobile drawer styles if resized back to desktop width
  window.addEventListener('resize', () => {
    if (window.innerWidth > 768 && nav.classList.contains('nav-open')) {
      closeNav();
    }
  });
}

/* ============================================================
   LOGO, FAVICON & FOOTER YEAR HELPERS
   ============================================================ */
function initLogoAndFavicon() {
  const inPages  = window.location.pathname.includes('/pages/');
  const rootPath = inPages ? '../' : './';

  if (!document.querySelector('link[rel~="icon"]')) {
    const link = Object.assign(document.createElement('link'), {
      rel:  'icon',
      type: 'image/png',
      href: rootPath + 'favicon.png',
    });
    document.head.appendChild(link);
  }

  const logoIconEl = document.querySelector('.logo-icon');
  if (!logoIconEl) return;

  const img = document.createElement('img');
  img.src = rootPath + 'logo.png';
  img.alt = window.SITE_CONFIG?.SITE_NAME || 'My-Hosp-Star';
  img.style.cssText = [
    'height: 38px',
    'width: auto',
    'max-width: 180px',
    'object-fit: contain',
    'border-radius: var(--radius-md)',
    'display: block',
  ].join(';');

  img.onload = () => {
    logoIconEl.style.display = 'none';
    logoIconEl.parentNode.insertBefore(img, logoIconEl);
  };

  img.onerror = () => {
    img.remove();
  };
}

function initFooterYears() {
  const year = String(new Date().getFullYear());
  const byId = document.getElementById('footer-year');
  if (byId) byId.textContent = year;
  document.querySelectorAll('[data-current-year]').forEach(el => {
    el.textContent = year;
  });
}

/* ============================================================
   BOOTSTRAPPING
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  initMobileNav();
  initLogoAndFavicon();
  initFooterYears();
  CompareTray.init();
});

// Export globally for page-specific scripts
window.AppConfig    = APP_CONFIG;
window.DataStore    = DataStore;
window.StarRating   = StarRating;
window.DataStatus   = DataStatus;
window.Utils        = Utils;
window.HospitalCard = HospitalCard;
window.CompareTray  = CompareTray;
window.GeoHelper    = GeoHelper;
window.Skeleton     = Skeleton;
