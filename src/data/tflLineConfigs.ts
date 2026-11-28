import type { LineMeta, StatusSeverity } from '../types/tfl.ts';

export type { StatusSeverity };

export const TUBE_API_URL =
  'https://script.google.com/macros/s/AKfycbwJsdPXbMRdK-dihdzvGKDIbJQ4CSQok-ocsv9MqSL5qnc6Qm-GCu_bo2MpMpl7eUJZ/exec';

export const TUBE_HISTORY_URL =
  'https://script.google.com/macros/s/AKfycbwJsdPXbMRdK-dihdzvGKDIbJQ4CSQok-ocsv9MqSL5qnc6Qm-GCu_bo2MpMpl7eUJZ/exec?history=7';

export const TUBE_MAP_URL =
  'https://script.google.com/macros/s/AKfycbwJsdPXbMRdK-dihdzvGKDIbJQ4CSQok-ocsv9MqSL5qnc6Qm-GCu_bo2MpMpl7eUJZ/exec?map=1';

export const TUBE_STATUS_SHEET_URL =
  'https://script.google.com/macros/s/AKfycbwJsdPXbMRdK-dihdzvGKDIbJQ4CSQok-ocsv9MqSL5qnc6Qm-GCu_bo2MpMpl7eUJZ/exec?status=3650';

export const TUBE_DISRUPTIONS_SHEET_URL =
  'https://script.google.com/macros/s/AKfycbwJsdPXbMRdK-dihdzvGKDIbJQ4CSQok-ocsv9MqSL5qnc6Qm-GCu_bo2MpMpl7eUJZ/exec?disruptions=3650';

export const STANDARD_TUBE_LINES = [
  'Bakerloo',
  'Central',
  'Circle',
  'District',
  'Hammersmith & City',
  'Jubilee',
  'Metropolitan',
  'Northern',
  'Piccadilly',
  'Victoria',
  'Waterloo & City',
] as const;

// Official Transport for London (TfL) corporate colour standards
export const LINE_CONFIGS: Record<string, LineMeta> = {
  Bakerloo: {
    color: '#B36305',
    textColor: '#FFFFFF',
    terminalRoute: 'Harrow & Wealdstone ↔ Elephant & Castle',
    openedYear: 1906,
  },
  Central: {
    color: '#E32017',
    textColor: '#FFFFFF',
    terminalRoute: 'West Ruislip / Ealing Broadway ↔ Epping',
    openedYear: 1900,
  },
  Circle: {
    color: '#FFD300',
    textColor: '#1E293B',
    terminalRoute: 'Hammersmith ↔ Edgware Road (via Aldgate)',
    openedYear: 1884,
  },
  District: {
    color: '#00782A',
    textColor: '#FFFFFF',
    terminalRoute: 'Richmond / Wimbledon / Ealing ↔ Upminster',
    openedYear: 1868,
  },
  'Hammersmith & City': {
    color: '#F3A9BB',
    textColor: '#1E293B',
    terminalRoute: 'Hammersmith ↔ Barking',
    openedYear: 1864,
  },
  Jubilee: {
    color: '#A0A5A9',
    textColor: '#FFFFFF',
    terminalRoute: 'Stanmore ↔ Stratford',
    openedYear: 1979,
  },
  Metropolitan: {
    color: '#9B0056',
    textColor: '#FFFFFF',
    terminalRoute: 'Aldgate ↔ Amersham / Chesham / Uxbridge / Watford',
    openedYear: 1863,
  },
  Northern: {
    color: '#18181B',
    textColor: '#FFFFFF',
    terminalRoute: 'Edgware / High Barnet ↔ Morden / Battersea Power Stn',
    openedYear: 1890,
  },
  Piccadilly: {
    color: '#003688',
    textColor: '#FFFFFF',
    terminalRoute: 'Cockfosters ↔ Heathrow Terminals / Uxbridge',
    openedYear: 1906,
  },
  Victoria: {
    color: '#0098D4',
    textColor: '#FFFFFF',
    terminalRoute: 'Walthamstow Central ↔ Brixton',
    openedYear: 1968,
  },
  'Waterloo & City': {
    color: '#95CDBA',
    textColor: '#1E293B',
    terminalRoute: 'Waterloo ↔ Bank',
    openedYear: 1898,
  },
  'Elizabeth line': {
    color: '#6950A1',
    textColor: '#FFFFFF',
    terminalRoute: 'Reading / Heathrow ↔ Abbey Wood / Shenfield',
    openedYear: 2022,
  },
  'London Overground': {
    color: '#EE7C0E',
    textColor: '#FFFFFF',
    terminalRoute: 'Highbury & Islington ↔ New Cross / West Croydon',
    openedYear: 2007,
  },
  DLR: {
    color: '#00AFAD',
    textColor: '#FFFFFF',
    terminalRoute: 'Bank / Tower Gateway ↔ Lewisham / Woolwich / Stratford',
    openedYear: 1987,
  },
};

export const DEFAULT_LINE_CONFIG: LineMeta = {
  color: '#0019A8', // TfL corporate blue
  textColor: '#FFFFFF',
  terminalRoute: 'London Underground Network',
};

export function getLineConfig(lineName?: string | null): LineMeta {
  if (!lineName || typeof lineName !== 'string') {
    return DEFAULT_LINE_CONFIG;
  }
  if (LINE_CONFIGS[lineName]) {
    return LINE_CONFIGS[lineName];
  }
  // Try case-insensitive matching
  const target = lineName.toLowerCase();
  const foundKey = Object.keys(LINE_CONFIGS).find(
    (k) => k.toLowerCase() === target
  );
  if (foundKey) {
    return LINE_CONFIGS[foundKey];
  }
  return DEFAULT_LINE_CONFIG;
}

/**
 * Categorizes line status into 'good', 'minor', or 'severe'
 * Green for "Good Service", Amber for minor problems, Red for severe or closures
 */
export function getStatusSeverity(status?: string | null): StatusSeverity {
  if (!status || typeof status !== 'string') return 'grey';
  const s = status.toLowerCase().trim();

  // Grey: "Unknown" or missing data
  if (!s || s === 'unknown' || s === 'missing' || s === 'n/a') {
    return 'grey';
  }

  // Green: "Good Service"
  if (s === 'good service' || s.includes('good') || s.includes('normal')) {
    return 'good';
  }

  // Amber: "Minor Delays", "Part Closure", or "Reduced Service"
  if (
    s.includes('minor') ||
    s.includes('part closure') ||
    s.includes('reduced') ||
    s.includes('special')
  ) {
    return 'minor';
  }

  // Red: "Severe Delays", "Suspended", "Closed", or any other problem
  return 'severe';
}

/**
 * Format relative time (e.g., "15 seconds ago", "2 minutes ago")
 */
export function formatRelativeTime(date: Date, now: Date): string {
  const diffInSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));

  if (diffInSeconds < 5) return 'just now';
  if (diffInSeconds < 60) return `${diffInSeconds}s ago`;
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes === 1) return '1 min ago';
  if (diffInMinutes < 60) return `${diffInMinutes} mins ago`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours === 1) return '1 hour ago';
  return `${diffInHours} hours ago`;
}

/**
 * Normalizes a line identifier (e.g. "waterloo-city", "hammersmith-city", "bakerloo")
 * to its standard TfL line name (e.g. "Waterloo & City", "Hammersmith & City", "Bakerloo").
 */
export function normalizeLineName(lineId: string): string {
  const clean = (lineId || '').toLowerCase().replace(/[\-_]/g, ' ').trim();
  if (clean.includes('waterloo')) return 'Waterloo & City';
  if (clean.includes('hammersmith')) return 'Hammersmith & City';
  if (clean.includes('bakerloo')) return 'Bakerloo';
  if (clean.includes('central')) return 'Central';
  if (clean.includes('circle')) return 'Circle';
  if (clean.includes('district')) return 'District';
  if (clean.includes('jubilee')) return 'Jubilee';
  if (clean.includes('metropolitan')) return 'Metropolitan';
  if (clean.includes('northern')) return 'Northern';
  if (clean.includes('piccadilly')) return 'Piccadilly';
  if (clean.includes('victoria')) return 'Victoria';
  if (clean.includes('elizabeth')) return 'Elizabeth line';
  if (clean.includes('overground')) return 'London Overground';
  if (clean.includes('dlr')) return 'DLR';
  return lineId;
}

/**
 * Determines station status colour category and hex codes:
 * - Green for "Good Service"
 * - Amber for "Minor Delays" or "Part Closure"
 * - Red for "Severe Delays", "Suspended", "Closed" or any other problem
 * - Grey for "Unknown"
 */
export function getStationColor(status?: string): {
  category: 'green' | 'amber' | 'red' | 'grey';
  fillColor: string;
  borderColor: string;
  textColor: string;
  label: string;
} {
  const s = (status || '').toLowerCase().trim();

  if (!s || s === 'unknown') {
    return {
      category: 'grey',
      fillColor: '#94A3B8', // slate-400
      borderColor: '#475569', // slate-600
      textColor: '#475569',
      label: 'Unknown',
    };
  }

  // Green for "Good Service"
  if (s === 'good service' || s.includes('good') || s.includes('normal')) {
    return {
      category: 'green',
      fillColor: '#10B981', // emerald-500
      borderColor: '#047857', // emerald-700
      textColor: '#065F46',
      label: 'Good Service',
    };
  }

  // Amber for "Minor Delays" or "Part Closure"
  if (
    s.includes('minor') ||
    s.includes('part closure') ||
    s.includes('part') ||
    s.includes('reduced') ||
    s.includes('special')
  ) {
    return {
      category: 'amber',
      fillColor: '#F59E0B', // amber-500
      borderColor: '#B45309', // amber-700
      textColor: '#92400E',
      label: status || 'Minor Delays',
    };
  }

  // Red for "Severe Delays", "Suspended", "Closed" or any other problem
  return {
    category: 'red',
    fillColor: '#EF4444', // rose-500
    borderColor: '#B91C1C', // rose-700
    textColor: '#991B1B',
    label: status || 'Severe Delays / Closed',
  };
}

