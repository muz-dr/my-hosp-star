/**
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  MY-HOSP-STAR — Google Sheets Live Data Layer (gviz/tq)     ║
 * ║                                                              ║
 * ║  • Reads directly from a public Google Sheet (no API key)   ║
 * ║  • Fetches optional tabs in parallel for faster page loads  ║
 * ║  • Caches parsed data in sessionStorage with TTL            ║
 * ║  • Properly parses gviz Date(...) cells & indicator status  ║
 * ╚══════════════════════════════════════════════════════════════╝
 */

'use strict';

const SHEETS_CACHE_PREFIX = 'myhospstar_sheets_v2_';

/* ============================================================
   GVIZ CORE FETCH & CELL PARSING
   ============================================================ */

/**
 * Build the Google Visualization (gviz) JSON endpoint URL.
 * Sheet must be shared as "Anyone with the link → Viewer".
 */
function gvizURL(sheetId, tabName) {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:json&headers=1&sheet=${encodeURIComponent(tabName)}`;
}

/**
 * Convert a Google gviz date literal like "Date(2025,0,15)" into "2025-01-15".
 * Prefers the formatted cell string (cell.f) when available.
 */
function parseGvizDate(rawVal, formattedVal) {
  if (formattedVal && String(formattedVal).trim() !== '') {
    return String(formattedVal).trim();
  }
  const match = String(rawVal).match(/^Date\((\d+),(\d+),(\d+)/);
  if (!match) return rawVal;
  const year  = match[1];
  const month = String(parseInt(match[2], 10) + 1).padStart(2, '0'); // 0-indexed month
  const day   = String(parseInt(match[3], 10)).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Extract a clean primitive value from a single gviz cell object.
 */
function extractCellValue(cell) {
  if (!cell) return null;
  const raw = cell.v;
  const fmt = cell.f;

  // Handle Google Sheets Date(...) literals cleanly
  if (typeof raw === 'string' && raw.startsWith('Date(')) {
    return parseGvizDate(raw, fmt);
  }

  if (raw !== undefined && raw !== null && raw !== '') {
    return typeof raw === 'string' ? raw.trim() : raw;
  }

  if (fmt !== undefined && fmt !== null && String(fmt).trim() !== '') {
    return String(fmt).trim();
  }

  return null;
}

/**
 * Fetch one tab from Google Sheets via gviz.
 * Returns an array of plain objects keyed by column header.
 */
async function fetchSheetTab(sheetId, tabName) {
  const url = gvizURL(sheetId, tabName);
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching tab "${tabName}"`);
  }

  const txt = await res.text();
  const startIdx = txt.indexOf('{');
  const endIdx   = txt.lastIndexOf('}');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(`Unexpected response format for tab "${tabName}". Is the sheet shared publicly?`);
  }

  let json;
  try {
    json = JSON.parse(txt.substring(startIdx, endIdx + 1));
  } catch (err) {
    throw new Error(`Could not parse JSON for tab "${tabName}": ${err.message}`);
  }

  if (!json.table || json.status === 'error') {
    const errMsg = json.errors?.[0]?.detailed_message || `Tab "${tabName}" not found or sheet not public.`;
    throw new Error(errMsg);
  }

  // Extract column headers
  const cols = (json.table.cols || []).map((c, idx) => (c.label || c.id || `col_${idx}`).trim());

  // Map each row to a plain object
  const rows = (json.table.rows || []).map(r => {
    const obj = {};
    (r.c || []).forEach((cell, i) => {
      if (cols[i]) {
        obj[cols[i]] = extractCellValue(cell);
      }
    });
    return obj;
  });

  // Drop completely empty rows
  return rows.filter(row => Object.values(row).some(v => v !== null && v !== ''));
}

/* ============================================================
   TYPE COERCERS & NORMALISERS
   ============================================================ */

function toCleanString(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function toFloat(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const cleaned = String(v).replace(/,/g, '').replace(/%$/, '').trim();
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function toInt(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  const cleaned = String(v).replace(/,/g, '').trim();
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : null;
}

function toBool(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['yes', 'true', '1', 'ya', 'specialist', 'y'].includes(s)) return true;
  if (['no', 'false', '0', 'tidak', 'non-specialist', 'non specialist', 'n'].includes(s)) return false;
  return null;
}

function toList(v) {
  if (v === undefined || v === null || v === '') return [];
  return String(v)
    .split(/[,;|]/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Standardise Malaysian state & Federal Territory names.
 */
function normaliseState(s) {
  const clean = toCleanString(s);
  if (!clean) return null;

  const map = {
    'kl':                               'Kuala Lumpur',
    'w.p. kuala lumpur':                'Kuala Lumpur',
    'w.p kuala lumpur':                 'Kuala Lumpur',
    'wp kuala lumpur':                  'Kuala Lumpur',
    'wilayah persekutuan kuala lumpur': 'Kuala Lumpur',
    'kuala lumpur':                     'Kuala Lumpur',
    'w.p. putrajaya':                   'Putrajaya',
    'w.p putrajaya':                    'Putrajaya',
    'wp putrajaya':                     'Putrajaya',
    'wilayah persekutuan putrajaya':    'Putrajaya',
    'putrajaya':                        'Putrajaya',
    'w.p. labuan':                      'Labuan',
    'w.p labuan':                       'Labuan',
    'wp labuan':                        'Labuan',
    'wilayah persekutuan labuan':       'Labuan',
    'labuan':                           'Labuan',
    'n. sembilan':                      'Negeri Sembilan',
    'negeri sembilan':                  'Negeri Sembilan',
    'n9':                               'Negeri Sembilan',
    'p. pinang':                        'Penang',
    'pulau pinang':                     'Penang',
    'penang':                           'Penang',
    'malacca':                          'Melaka',
    'melaka':                           'Melaka',
    'johor darul tazim':                'Johor',
    "johor darul ta'zim":               'Johor',
  };

  return map[clean.toLowerCase()] || clean;
}

const VALID_DOMAIN_STATUSES = new Set([
  'available', 'not_available', 'not_reported',
  'not_applicable', 'suppressed', 'pending', 'estimated',
]);

const INDICATOR_PERF_STATUSES = new Set([
  'above_target', 'at_target', 'below_target',
]);

/**
 * Normalise domain-level availability status.
 * If status cell is blank but a valid numeric score exists, infer 'available'.
 */
function normaliseStatus(v, hasNumericScore = false) {
  const clean = toCleanString(v);
  if (!clean) {
    return hasNumericScore ? 'available' : 'not_available';
  }

  const s = clean.toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_DOMAIN_STATUSES.has(s)) return s;

  // Friendly aliases commonly typed into spreadsheets
  const aliases = {
    'ok':           'available',
    'yes':          'available',
    'active':       'available',
    'n/a':          'not_applicable',
    'n_a':          'not_applicable',
    'na':           'not_available',
    'none':         'not_available',
    'missing':      'not_available',
    'in_progress':  'pending',
    'tbc':          'pending',
    'tbd':          'pending',
  };
  if (aliases[s]) return aliases[s];

  return hasNumericScore ? 'available' : 'not_available';
}

/**
 * Normalise sub-indicator status (preserves target performance badges).
 */
function normaliseIndicatorStatus(v) {
  const clean = toCleanString(v);
  if (!clean) return null;

  const s = clean.toLowerCase().replace(/[\s-]+/g, '_');
  if (INDICATOR_PERF_STATUSES.has(s)) return s;

  const perfAliases = {
    'above':    'above_target',
    'achieved': 'above_target',
    'met':      'at_target',
    'on_target':'at_target',
    'at':       'at_target',
    'below':    'below_target',
    'not_met':  'below_target',
    'missed':   'below_target',
  };
  if (perfAliases[s]) return perfAliases[s];

  return normaliseStatus(s, false);
}

function generateId(name, state) {
  return ('H_' + (name || '') + '_' + (state || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
}

/* ============================================================
   ROW → NORMALISED HOSPITAL OBJECT
   ============================================================ */

/**
 * Build a reverse lookup map (internalField → sheetHeader) once per load.
 */
function buildReverseColumnMap() {
  const map = window.SITE_CONFIG?.COLUMN_MAP || {};
  const reverse = {};
  for (const [sheetHeader, internalField] of Object.entries(map)) {
    if (!reverse[internalField]) {
      reverse[internalField] = sheetHeader;
    }
  }
  return reverse;
}

function lookupColumn(row, headerName) {
  if (!headerName) return null;
  if (row[headerName] !== undefined) return row[headerName];

  const lower = headerName.toLowerCase();
  for (const key of Object.keys(row)) {
    if (key.toLowerCase() === lower) return row[key];
  }
  return null;
}

function getField(row, fieldName, reverseMap) {
  const mappedHeader = reverseMap[fieldName];
  if (mappedHeader) {
    const val = lookupColumn(row, mappedHeader);
    if (val !== undefined && val !== null && val !== '') return val;
  }
  const direct = lookupColumn(row, fieldName);
  return direct !== undefined ? direct : null;
}

function rowToHospital(row, reverseMap) {
  const g = (field) => getField(row, field, reverseMap);

  const hospitalName = toCleanString(g('hospital_name'));
  const stateRaw     = toCleanString(g('state'));
  const id           = toCleanString(g('hospital_id')) || generateId(hospitalName, stateRaw);

  // Parse scores first so we can auto-infer 'available' when status is blank
  const hpiaScore      = toFloat(g('hpia_score'));
  const clisqiScore    = toFloat(g('clisqi_score'));
  const clusterScore   = toFloat(g('cluster_score'));
  const mypsqScore     = toFloat(g('mypsq_score'));
  const mypsqPct       = toFloat(g('mypsq_satisfaction_pct'));
  const casemixScore   = toFloat(g('casemix_score'));
  const casemixCmi     = toFloat(g('casemix_cmi'));

  // Format postcode cleanly (pad 4-digit numeric postcodes like 50586 or 01000)
  let postcode = toCleanString(g('postcode')) || '';
  if (/^\d{4}$/.test(postcode)) {
    postcode = '0' + postcode;
  }

  return {
    hospital_id:       id,
    hospital_name:     hospitalName,
    official_name:     toCleanString(g('official_name')) || hospitalName,
    state:             normaliseState(stateRaw) || 'Unknown',
    district:          toCleanString(g('district')),
    town:              toCleanString(g('town')),
    address:           toCleanString(g('address')),
    postcode:          postcode,
    latitude:          toFloat(g('latitude')),
    longitude:         toFloat(g('longitude')),
    phone:             toCleanString(g('phone')),
    website:           toCleanString(g('website')),
    hospital_type:     toCleanString(g('hospital_type')),
    hospital_category: toCleanString(g('hospital_category')),
    specialist_status: toBool(g('specialist_status')),
    cluster_name:      toCleanString(g('cluster_name')),
    cluster_role:      toCleanString(g('cluster_role')),
    lead_hospital:     toCleanString(g('lead_hospital')),
    services:          toList(g('services')),
    bed_count:         toInt(g('bed_count')),
    data_year:         toInt(g('data_year')),
    last_updated:      toCleanString(g('last_updated')),

    quality: {
      overall_score:       toFloat(g('overall_score')),
      overall_star_rating: toFloat(g('overall_star_rating')),

      hpia: {
        score:          hpiaScore,
        star_rating:    toFloat(g('hpia_star_rating')),
        percentile:     toFloat(g('hpia_percentile')),
        reporting_year: toInt(g('hpia_year')),
        status:         normaliseStatus(g('hpia_status'), hpiaScore != null),
        indicators:     [],
      },

      clisqi: {
        score:          clisqiScore,
        star_rating:    toFloat(g('clisqi_star_rating')),
        reporting_year: toInt(g('clisqi_year')),
        status:         normaliseStatus(g('clisqi_status'), clisqiScore != null),
        indicators:     [],
      },

      cluster: {
        score:          clusterScore,
        star_rating:    toFloat(g('cluster_star_rating')),
        reporting_year: toInt(g('cluster_year')),
        status:         normaliseStatus(g('cluster_status'), clusterScore != null),
        indicators:     [],
      },

      mypsq: {
        score:                    mypsqScore,
        star_rating:              toFloat(g('mypsq_star_rating')),
        overall_satisfaction_pct: mypsqPct,
        response_count:           toInt(g('mypsq_response_count')),
        survey_period:            toCleanString(g('mypsq_survey_period')),
        reporting_year:           toInt(g('mypsq_year')),
        status:                   normaliseStatus(g('mypsq_status'), mypsqScore != null || mypsqPct != null),
        trend:                    [],
        indicators:               [],
      },

      casemix: {
        score:          casemixScore,
        star_rating:    toFloat(g('casemix_star_rating')),
        case_mix_index: casemixCmi,
        reporting_year: toInt(g('casemix_year')),
        status:         normaliseStatus(g('casemix_status'), casemixScore != null || casemixCmi != null),
        indicators:     [],
      },
    },
  };
}

/* ============================================================
   MERGE OPTIONAL SUB-INDICATOR & TREND TABS
   ============================================================ */

function mergeTrendData(hospitals, trendRows) {
  const byId = Object.fromEntries(hospitals.map(h => [h.hospital_id, h]));
  for (const row of trendRows) {
    const id   = toCleanString(lookupColumn(row, 'hospital_id'));
    const year = toInt(lookupColumn(row, 'year'));
    if (!id || !year) continue;
    const h = byId[id];
    if (!h) continue;

    h.quality.mypsq.trend.push({
      year,
      score:            toFloat(lookupColumn(row, 'score')),
      satisfaction_pct: toFloat(lookupColumn(row, 'satisfaction_pct')),
    });
  }
  hospitals.forEach(h => {
    h.quality.mypsq.trend.sort((a, b) => a.year - b.year);
  });
}

function mergeHpiaIndicators(hospitals, indicatorRows) {
  const byId = Object.fromEntries(hospitals.map(h => [h.hospital_id, h]));
  for (const row of indicatorRows) {
    const id = toCleanString(lookupColumn(row, 'hospital_id'));
    const h  = byId[id];
    if (!h) continue;

    const name = toCleanString(lookupColumn(row, 'indicator_name'));
    if (!name) continue;

    h.quality.hpia.indicators.push({
      name,
      value:     toFloat(lookupColumn(row, 'value')),
      benchmark: toFloat(lookupColumn(row, 'benchmark')),
      target:    toFloat(lookupColumn(row, 'target')),
      year:      toInt(lookupColumn(row, 'year')),
      status:    normaliseIndicatorStatus(lookupColumn(row, 'status')),
    });
  }
}

function mergeClisqiIndicators(hospitals, indicatorRows) {
  const byId = Object.fromEntries(hospitals.map(h => [h.hospital_id, h]));
  for (const row of indicatorRows) {
    const id = toCleanString(lookupColumn(row, 'hospital_id'));
    const h  = byId[id];
    if (!h) continue;

    const name = toCleanString(lookupColumn(row, 'indicator_name'));
    if (!name) continue;

    h.quality.clisqi.indicators.push({
      name,
      value:     toFloat(lookupColumn(row, 'value')),
      benchmark: toFloat(lookupColumn(row, 'benchmark')),
      target:    toFloat(lookupColumn(row, 'target')),
      unit:      toCleanString(lookupColumn(row, 'unit')) || '',
      year:      toInt(lookupColumn(row, 'year')),
      status:    normaliseIndicatorStatus(lookupColumn(row, 'status')),
    });
  }
}

/* ============================================================
   VALIDATION — logs helpful warnings without crashing UI
   ============================================================ */

function validateAndFilter(hospitals) {
  const warnings = [];
  const seenIds  = new Set();
  const valid    = [];

  for (const h of hospitals) {
    if (!h.hospital_name) {
      warnings.push('Row skipped: missing hospital_name');
      continue;
    }

    if (seenIds.has(h.hospital_id)) {
      warnings.push(`Duplicate hospital_id "${h.hospital_id}" (${h.hospital_name}) — keeping first occurrence`);
      continue;
    }
    seenIds.add(h.hospital_id);

    // Coordinate checks (hospital remains in list, only excluded from map if invalid)
    if (h.latitude == null || h.longitude == null) {
      warnings.push(`${h.hospital_name}: Missing coordinates — excluded from map`);
    } else if (h.latitude < 0.8 || h.latitude > 7.5 || h.longitude < 99.6 || h.longitude > 119.5) {
      warnings.push(`${h.hospital_name}: Coordinates (${h.latitude}, ${h.longitude}) outside Malaysia bounds`);
    }

    // Score range checks
    const q = h.quality;
    if (q.overall_score != null && (q.overall_score < 0 || q.overall_score > 5)) {
      warnings.push(`${h.hospital_name}: overall_score (${q.overall_score}) outside 0–5 range`);
    }
    if (q.hpia.score != null && (q.hpia.score < 0 || q.hpia.score > 5)) {
      warnings.push(`${h.hospital_name}: hpia_score (${q.hpia.score}) outside 0–5 range`);
    }

    valid.push(h);
  }

  if (warnings.length > 0) {
    console.groupCollapsed(`[My-Hosp-Star] ${warnings.length} data validation note(s)`);
    warnings.forEach(w => console.warn('⚠️', w));
    console.groupEnd();
  }

  return valid;
}

/* ============================================================
   SESSION STORAGE CACHE HELPERS
   ============================================================ */

function getCacheKey(sheetId) {
  return `${SHEETS_CACHE_PREFIX}${sheetId}`;
}

function readCache(sheetId, ttlMs) {
  try {
    const raw = sessionStorage.getItem(getCacheKey(sheetId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.hospitals)) return null;
    if (Date.now() - parsed.timestamp > ttlMs) {
      sessionStorage.removeItem(getCacheKey(sheetId));
      return null;
    }
    return {
      hospitals: parsed.hospitals,
      meta: { ...parsed.meta, cached: true },
    };
  } catch {
    return null;
  }
}

function writeCache(sheetId, hospitals, meta) {
  try {
    sessionStorage.setItem(
      getCacheKey(sheetId),
      JSON.stringify({ timestamp: Date.now(), hospitals, meta })
    );
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function clearSheetsCache(sheetId) {
  try {
    if (sheetId) {
      sessionStorage.removeItem(getCacheKey(sheetId));
    } else {
      Object.keys(sessionStorage)
        .filter(k => k.startsWith(SHEETS_CACHE_PREFIX))
        .forEach(k => sessionStorage.removeItem(k));
    }
  } catch {
    // Ignore storage access errors
  }
}

/* ============================================================
   MAIN LOADER — called by DataStore.load()
   ============================================================ */

async function loadFromGoogleSheets(sheetId, config = {}) {
  const tabMain      = config.tabMain      || 'hospitals';
  const tabTrend     = config.tabTrend     || 'mypsq_trend';
  const tabHpia      = config.tabHpia      || 'hpia_indicators';
  const tabClisqi    = config.tabClisqi    || 'clisqi_indicators';
  const forceRefresh = Boolean(config.forceRefresh);
  const ttlMs        = config.cacheTtlMs ?? window.SITE_CONFIG?.CACHE_TTL_MS ?? (5 * 60 * 1000);

  // 1. Check session cache first for instant page-to-page navigation
  if (!forceRefresh && ttlMs > 0) {
    const cached = readCache(sheetId, ttlMs);
    if (cached) {
      console.log(`[SheetsLoader] ⚡ Loaded ${cached.hospitals.length} hospitals from session cache`);
      return cached;
    }
  }

  console.log(`[SheetsLoader] Fetching live sheet: ${sheetId}`);

  // 2. Fetch required main tab
  let mainRows;
  try {
    mainRows = await fetchSheetTab(sheetId, tabMain);
    console.log(`[SheetsLoader] Main tab "${tabMain}": ${mainRows.length} rows`);
  } catch (err) {
    throw new Error(
      `Could not load the "${tabMain}" tab.\n` +
      `Check that:\n` +
      `  1. GOOGLE_SHEET_ID in assets/js/config.js is correct\n` +
      `  2. The sheet is shared: Share → Anyone with the link → Viewer\n` +
      `  3. The tab is named "${tabMain}"\n` +
      `Original error: ${err.message}`
    );
  }

  // 3. Parse & validate hospitals
  const reverseMap = buildReverseColumnMap();
  let hospitals = mainRows
    .map(row => rowToHospital(row, reverseMap))
    .filter(h => h.hospital_name);

  hospitals = validateAndFilter(hospitals);
  console.log(`[SheetsLoader] ${hospitals.length} valid hospitals parsed`);

  // 4. Fetch optional sub-tabs in PARALLEL (huge speed improvement!)
  const [trendRes, hpiaRes, clisqiRes] = await Promise.allSettled([
    fetchSheetTab(sheetId, tabTrend),
    fetchSheetTab(sheetId, tabHpia),
    fetchSheetTab(sheetId, tabClisqi),
  ]);

  if (trendRes.status === 'fulfilled' && trendRes.value.length) {
    mergeTrendData(hospitals, trendRes.value);
    console.log(`[SheetsLoader] Merged ${trendRes.value.length} rows from "${tabTrend}"`);
  }
  if (hpiaRes.status === 'fulfilled' && hpiaRes.value.length) {
    mergeHpiaIndicators(hospitals, hpiaRes.value);
    console.log(`[SheetsLoader] Merged ${hpiaRes.value.length} rows from "${tabHpia}"`);
  }
  if (clisqiRes.status === 'fulfilled' && clisqiRes.value.length) {
    mergeClisqiIndicators(hospitals, clisqiRes.value);
    console.log(`[SheetsLoader] Merged ${clisqiRes.value.length} rows from "${tabClisqi}"`);
  }

  // 5. Build dataset metadata
  const years = hospitals.map(h => h.data_year).filter(Boolean);
  const meta = {
    source:          window.SITE_CONFIG?.DATA_SOURCE || 'Kementerian Kesihatan Malaysia (KKM)',
    loaded_from:     'Google Sheets (live)',
    loaded_at:       new Date().toISOString(),
    reporting_year:  years.length ? Math.max(...years) : null,
    total_hospitals: hospitals.length,
    cached:          false,
  };

  // 6. Save to session cache
  if (ttlMs > 0) {
    writeCache(sheetId, hospitals, meta);
  }

  return { hospitals, meta };
}

window.SheetsLoader = {
  load:       loadFromGoogleSheets,
  fetchTab:   fetchSheetTab,
  clearCache: clearSheetsCache,
};
