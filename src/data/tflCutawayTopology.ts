import type { TubeStation, TubeLineStatus } from '../types/tfl.ts';
import { CORE_LONDON_STATIONS } from './tflStations.ts';
import { getLineConfig, normalizeLineName } from './tflLineConfigs.ts';

export type StratumId = 'surface' | 'subsurface' | 'upperTube' | 'lowerTube' | 'crossrail';

export interface StratumDefinition {
  id: StratumId;
  label: string;
  depthMeters: number;
  baseY: number;
  explodeMultiplier: number;
  color: string;
  soilBandColor: string;
  description: string;
}

export const STRATA_LEVELS: StratumDefinition[] = [
  {
    id: 'surface',
    label: 'Surface & Thames',
    depthMeters: 0,
    baseY: 0,
    explodeMultiplier: 0,
    color: '#38BDF8',
    soilBandColor: '#334155',
    description: 'Street datum, River Thames, DLR & Overground',
  },
  {
    id: 'subsurface',
    label: 'Sub-Surface (-10m)',
    depthMeters: -10,
    baseY: -2.3,
    explodeMultiplier: 1.0,
    color: '#F59E0B',
    soilBandColor: '#785A3C',
    description: 'Cut & cover: Circle, District, Metropolitan, H&C',
  },
  {
    id: 'upperTube',
    label: 'Upper Tube (-24m)',
    depthMeters: -24,
    baseY: -4.8,
    explodeMultiplier: 1.9,
    color: '#EF4444',
    soilBandColor: '#5C4634',
    description: 'London Clay: Bakerloo, Central, Victoria, W&C',
  },
  {
    id: 'lowerTube',
    label: 'Deep Tube (-36m)',
    depthMeters: -36,
    baseY: -7.4,
    explodeMultiplier: 2.8,
    color: '#3B82F6',
    soilBandColor: '#3F342A',
    description: 'Deep bores: Northern, Piccadilly, Jubilee',
  },
  {
    id: 'crossrail',
    label: 'Crossrail (-48m)',
    depthMeters: -48,
    baseY: -10.0,
    explodeMultiplier: 3.7,
    color: '#8B5CF6',
    soilBandColor: '#2B2B36',
    description: 'Chalk/deep tunnels: Elizabeth line express',
  },
];

export const STRATUM_MAP: Record<StratumId, StratumDefinition> = STRATA_LEVELS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<StratumId, StratumDefinition>
);

const LINE_STRATUM_ASSIGNMENT: Record<string, StratumId> = {
  DLR: 'surface',
  'London Overground': 'surface',
  Metropolitan: 'subsurface',
  Circle: 'subsurface',
  District: 'subsurface',
  'Hammersmith & City': 'subsurface',
  Bakerloo: 'upperTube',
  Central: 'upperTube',
  'Waterloo & City': 'upperTube',
  Victoria: 'upperTube',
  Northern: 'lowerTube',
  Piccadilly: 'lowerTube',
  Jubilee: 'lowerTube',
  'Elizabeth line': 'crossrail',
};

export function getStratumForLine(lineName: string): StratumDefinition {
  const norm = normalizeLineName(lineName);
  const id = LINE_STRATUM_ASSIGNMENT[norm] || 'upperTube';
  return STRATUM_MAP[id];
}

export function getExplodedY(stratumId: StratumId, explodeFactor: number): number {
  const s = STRATUM_MAP[stratumId];
  return s.baseY - s.explodeMultiplier * 2.2 * explodeFactor;
}

/**
 * Projects London (lat, lon) coordinates into 3D geological slab XZ space.
 * Uses a smooth soft-knee compression beyond Central London so Zone 1 interchanges
 * remain spacious while outer termini fit naturally on the cutaway block.
 */
const CENTER_LAT = 51.5095;
const CENTER_LON = -0.125;
const LON_COS = Math.cos((CENTER_LAT * Math.PI) / 180);

export function latLonToSceneXZ(lat: number, lon: number): { x: number; z: number } {
  const dLon = (lon - CENTER_LON) * LON_COS;
  const dLat = lat - CENTER_LAT;

  const rawX = dLon * 175;
  const rawZ = -dLat * 175;

  const maxLinearRadius = 11.5;
  const dist = Math.hypot(rawX, rawZ);
  if (dist > maxLinearRadius) {
    const excess = dist - maxLinearRadius;
    const compressed = maxLinearRadius + 9.2 * Math.tanh(excess / 14);
    const scale = compressed / dist;
    return {
      x: Math.max(-21.5, Math.min(21.5, rawX * scale)),
      z: Math.max(-15.5, Math.min(15.5, rawZ * scale)),
    };
  }

  return { x: rawX, z: rawZ };
}

/**
 * River Thames geographic trace across Greater London (west -> east).
 */
export const RIVER_THAMES_COORDS: Array<[number, number]> = [
  [51.462, -0.305], // Richmond
  [51.472, -0.265], // Kew
  [51.488, -0.232], // Hammersmith
  [51.476, -0.195], // Fulham / Putney
  [51.483, -0.158], // Chelsea
  [51.486, -0.127], // Vauxhall
  [51.500, -0.122], // Westminster
  [51.507, -0.119], // Embankment / Waterloo
  [51.510, -0.103], // Blackfriars
  [51.507, -0.087], // London Bridge
  [51.504, -0.068], // Wapping / Tower
  [51.498, -0.042], // Rotherhithe
  [51.504, -0.024], // Canary Wharf West
  [51.494, -0.012], // Isle of Dogs Bend
  [51.502, 0.004],  // North Greenwich
  [51.505, 0.045],  // Royal Docks / Woolwich
];

export interface LineBranchTopology {
  line: string;
  color: string;
  stratum: StratumDefinition;
  branches: string[][];
}

const RAW_LINE_BRANCHES: Record<string, string[][]> = {
  Bakerloo: [
    [
      'Edgware Road (Bakerloo)',
      'Marylebone',
      'Baker Street',
      'Regent’s Park',
      'Oxford Circus',
      'Piccadilly Circus',
      'Charing Cross',
      'Embankment',
      'Waterloo',
      'Lambeth North',
      'Elephant & Castle',
    ],
  ],
  Central: [
    [
      'White City',
      "Shepherd's Bush",
      'Holland Park',
      'Notting Hill Gate',
      'Queensway',
      'Lancaster Gate',
      'Marble Arch',
      'Bond Street',
      'Oxford Circus',
      'Tottenham Court Road',
      'Holborn',
      'Chancery Lane',
      'St. Paul’s',
      'Bank',
      'Liverpool Street',
      'Mile End',
      'Stratford',
      'Epping',
    ],
  ],
  Circle: [
    [
      'Hammersmith',
      'High Street Kensington',
      'Notting Hill Gate',
      'Paddington',
      'Edgware Road (Circle)',
      'Baker Street',
      'Euston Square',
      "King's Cross St. Pancras",
      'Farringdon',
      'Barbican',
      'Moorgate',
      'Liverpool Street',
      'Aldgate',
      'Tower Hill',
      'Monument',
      'Blackfriars',
      'Temple',
      'Embankment',
      'Westminster',
      'Victoria',
      'Sloane Square',
      'South Kensington',
      'Gloucester Road',
      'High Street Kensington',
    ],
  ],
  District: [
    [
      'Richmond',
      'Hammersmith',
      "Earl's Court",
      'Gloucester Road',
      'South Kensington',
      'Sloane Square',
      'Victoria',
      'Westminster',
      'Embankment',
      'Temple',
      'Blackfriars',
      'Monument',
      'Tower Hill',
      'Aldgate East',
      'Whitechapel',
      'Mile End',
      'Bow Road',
      'Barking',
      'Upminster',
    ],
    ['Wimbledon', "Earl's Court", 'High Street Kensington', 'Notting Hill Gate', 'Paddington', 'Edgware Road (Circle)'],
  ],
  'Hammersmith & City': [
    [
      'Hammersmith',
      'Paddington',
      'Edgware Road (Circle)',
      'Baker Street',
      'Euston Square',
      "King's Cross St. Pancras",
      'Farringdon',
      'Barbican',
      'Moorgate',
      'Liverpool Street',
      'Aldgate East',
      'Whitechapel',
      'Mile End',
      'Bow Road',
      'Barking',
    ],
  ],
  Jubilee: [
    [
      'Wembley Park',
      'Baker Street',
      'Bond Street',
      'Green Park',
      'Westminster',
      'Waterloo',
      'Southwark',
      'London Bridge',
      'Bermondsey',
      'Canada Water',
      'Canary Wharf',
      'North Greenwich',
      'Canning Town',
      'Stratford',
    ],
  ],
  Metropolitan: [
    [
      'Wembley Park',
      'Baker Street',
      'Euston Square',
      "King's Cross St. Pancras",
      'Farringdon',
      'Barbican',
      'Moorgate',
      'Liverpool Street',
      'Aldgate',
    ],
  ],
  Northern: [
    [
      'Camden Town',
      'Euston',
      'Warren Street',
      'Tottenham Court Road',
      'Leicester Square',
      'Charing Cross',
      'Embankment',
      'Waterloo',
      'Kennington',
      'Oval',
      'Stockwell',
      'Clapham Common',
      'Morden',
    ],
    [
      'Camden Town',
      'Euston',
      "King's Cross St. Pancras",
      'Angel',
      'Old Street',
      'Moorgate',
      'Bank',
      'London Bridge',
      'Elephant & Castle',
      'Kennington',
      'Battersea Power Station',
    ],
  ],
  Piccadilly: [
    [
      'Heathrow Terminal 5',
      'Heathrow Terminals 2 & 3',
      'Hammersmith',
      "Earl's Court",
      'Gloucester Road',
      'South Kensington',
      'Knightsbridge',
      'Hyde Park Corner',
      'Green Park',
      'Piccadilly Circus',
      'Leicester Square',
      'Covent Garden',
      'Holborn',
      'Russell Square',
      "King's Cross St. Pancras",
      'Finsbury Park',
    ],
  ],
  Victoria: [
    [
      'Brixton',
      'Stockwell',
      'Vauxhall',
      'Pimlico',
      'Victoria',
      'Green Park',
      'Oxford Circus',
      'Warren Street',
      'Euston',
      "King's Cross St. Pancras",
      'Finsbury Park',
      'Walthamstow Central',
    ],
  ],
  'Waterloo & City': [['Waterloo', 'Bank']],
  'Elizabeth line': [
    [
      'Heathrow Terminal 5',
      'Heathrow Terminals 2 & 3',
      'Paddington',
      'Bond Street',
      'Tottenham Court Road',
      'Farringdon',
      'Moorgate',
      'Liverpool Street',
      'Whitechapel',
      'Stratford',
    ],
    ['Whitechapel', 'Canary Wharf'],
  ],
  DLR: [['Bank', 'Canary Wharf', 'Canning Town', 'Stratford']],
  'London Overground': [
    ['Richmond', "Shepherd's Bush", 'Whitechapel', 'Canada Water'],
    ['Stratford', 'Walthamstow Central'],
  ],
};

function cleanStationKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ResolvedLinePath {
  line: string;
  color: string;
  stratum: StratumDefinition;
  branches: Array<{
    pointsXZ: Array<{ x: number; z: number; stationName: string }>;
  }>;
}

/**
 * Resolves ordered 3D tunnel branches for every Underground/Rail line using live
 * station coordinates when available, with CORE_LONDON_STATIONS as geometric fallback.
 */
export function buildLineTunnelTopologies(
  liveStations: TubeStation[],
  liveLines: TubeLineStatus[] = []
): ResolvedLinePath[] {
  const stationCoordLookup = new Map<string, { lat: number; lon: number; name: string }>();

  CORE_LONDON_STATIONS.forEach((s) => {
    stationCoordLookup.set(cleanStationKey(s.name), {
      lat: s.lat,
      lon: s.lon,
      name: s.name,
    });
  });

  liveStations.forEach((s) => {
    if (typeof s.lat === 'number' && typeof s.lon === 'number') {
      stationCoordLookup.set(cleanStationKey(s.name), {
        lat: s.lat,
        lon: s.lon,
        name: s.name,
      });
    }
  });

  const activeLineSet = new Set<string>(Object.keys(RAW_LINE_BRANCHES));
  liveLines.forEach((l) => {
    const norm = normalizeLineName(l.line);
    if (RAW_LINE_BRANCHES[norm]) {
      activeLineSet.add(norm);
    }
  });

  const result: ResolvedLinePath[] = [];

  activeLineSet.forEach((lineName) => {
    const cfg = getLineConfig(lineName);
    const stratum = getStratumForLine(lineName);
    const rawBranches = RAW_LINE_BRANCHES[lineName] || [];
    const resolvedBranches: Array<{
      pointsXZ: Array<{ x: number; z: number; stationName: string }>;
    }> = [];

    rawBranches.forEach((branchNames) => {
      const pointsXZ: Array<{ x: number; z: number; stationName: string }> = [];
      branchNames.forEach((stName) => {
        const match = stationCoordLookup.get(cleanStationKey(stName));
        if (match) {
          const xz = latLonToSceneXZ(match.lat, match.lon);
          pointsXZ.push({ ...xz, stationName: match.name });
        }
      });
      if (pointsXZ.length >= 2) {
        resolvedBranches.push({ pointsXZ });
      }
    });

    if (resolvedBranches.length > 0) {
      result.push({
        line: lineName,
        color: cfg.color,
        stratum,
        branches: resolvedBranches,
      });
    }
  });

  return result;
}
