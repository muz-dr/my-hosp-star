/**
 * MY-HOSP-STAR — Site Configuration
 * ============================================================
 * Single source of truth for Google Sheets connection,
 * scoring weights, map defaults, caching, and column mappings.
 */

'use strict';

const SITE_CONFIG = {
  // ── GOOGLE SHEET CONNECTION ─────────────────────────────────
  // From your sheet URL: .../spreadsheets/d/[THIS_PART]/edit
  GOOGLE_SHEET_ID: '1SftF7z--q62-Ipfq6k9NIu-2Wed9c6EM92NCHL5fX94',

  // Tab names in your Google Sheet
  SHEET_TABS: {
    hospitals:         'hospitals',         // REQUIRED
    mypsq_trend:       'mypsq_trend',       // optional — yearly PSQ trend
    hpia_indicators:   'hpia_indicators',   // optional — HPIA sub-indicators
    clisqi_indicators: 'clisqi_indicators', // optional — CliSQI sub-indicators
  },

  // Client-side cache duration (5 minutes) so page-to-page navigation is instant
  CACHE_TTL_MS: 5 * 60 * 1000,

  // Static JSON fallback (used only if Google Sheets is unreachable)
  FALLBACK_JSON:      '../data/hospitals.json',
  FALLBACK_JSON_ROOT: './data/hospitals.json',

  // ── BRANDING & METADATA ─────────────────────────────────────
  SITE_NAME:    'My-Hosp-Star',
  SITE_TAGLINE: 'KKM Hospital Quality & Patient Experience',
  DATA_SOURCE:  'Kementerian Kesihatan Malaysia (KKM)',

  // ── SCORING METHODOLOGY (KKM HPIA 2025) ─────────────────────
  // Only update these if KKM revises the official weighting
  SCORING_WEIGHTS: {
    hpia:    0.50,
    cluster: 0.25,
    mypsq:   0.15,
    casemix: 0.10,
  },

  SPECIAL_SCORING_WEIGHTS: {
    hpia:    0.65,
    cluster: 0.10,
    mypsq:   0.15,
    casemix: 0.10,
  },

  SPECIAL_INSTITUTIONS: [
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
  ],

  // ── MAP DEFAULTS (MALAYSIA) ─────────────────────────────────
  MAP_CENTER:         [4.2105, 108.9758],
  MAP_DEFAULT_ZOOM:   6,
  MAP_CLUSTER_RADIUS: 60,

  // ── DIRECTORY & COMPARISON SETTINGS ─────────────────────────
  DEFAULT_SORT:     'name_az',
  RESULTS_PER_PAGE: 20,
  MAX_COMPARE:      4,

  // ── GOOGLE SHEET COLUMN MAP ─────────────────────────────────
  // Left  = exact column header in your Google Sheet
  // Right = internal field name used by My-Hosp-Star
  COLUMN_MAP: {
    // Identity & location
    'hospital_id':            'hospital_id',
    'hospital_name':          'hospital_name',
    'official_name':          'official_name',
    'state':                  'state',
    'district':               'district',
    'town':                   'town',
    'address':                'address',
    'postcode':               'postcode',
    'latitude':               'latitude',
    'longitude':              'longitude',

    // Contact
    'phone':                  'phone',
    'website':                'website',

    // Classification
    'hospital_type':          'hospital_type',
    'hospital_category':      'hospital_category',
    'specialist_status':      'specialist_status',

    // Cluster
    'cluster_name':           'cluster_name',
    'cluster_role':           'cluster_role',
    'lead_hospital':          'lead_hospital',

    // Operational
    'services':               'services',
    'bed_count':              'bed_count',
    'data_year':              'data_year',
    'last_updated':           'last_updated',

    // Overall
    'overall_score':          'overall_score',
    'overall_star_rating':    'overall_star_rating',

    // HPIA
    'hpia_score':             'hpia_score',
    'hpia_star_rating':       'hpia_star_rating',
    'hpia_percentile':        'hpia_percentile',
    'hpia_status':            'hpia_status',
    'hpia_year':              'hpia_year',

    // CliSQI
    'clisqi_score':           'clisqi_score',
    'clisqi_star_rating':     'clisqi_star_rating',
    'clisqi_status':          'clisqi_status',
    'clisqi_year':            'clisqi_year',

    // Cluster performance
    'cluster_score':          'cluster_score',
    'cluster_star_rating':    'cluster_star_rating',
    'cluster_status':         'cluster_status',
    'cluster_year':           'cluster_year',

    // MyPSQ / PSQ-18
    'mypsq_score':            'mypsq_score',
    'mypsq_star_rating':      'mypsq_star_rating',
    'mypsq_satisfaction_pct': 'mypsq_satisfaction_pct',
    'mypsq_response_count':   'mypsq_response_count',
    'mypsq_survey_period':    'mypsq_survey_period',
    'mypsq_status':           'mypsq_status',
    'mypsq_year':             'mypsq_year',

    // Casemix
    'casemix_score':          'casemix_score',
    'casemix_star_rating':    'casemix_star_rating',
    'casemix_cmi':            'casemix_cmi',
    'casemix_status':         'casemix_status',
    'casemix_year':           'casemix_year',
  },
};

window.SITE_CONFIG = SITE_CONFIG;
