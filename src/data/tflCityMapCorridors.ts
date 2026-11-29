import type { TubeLineStatus, TubeStation } from '../types/tfl.ts';
import { CORE_LONDON_STATIONS } from './tflStations.ts';
import { getLineConfig, getStatusSeverity, normalizeLineName } from './tflLineConfigs.ts';

export type LngLat = [number, number];

export interface GeoLineGeometry {
  type: 'LineString';
  coordinates: LngLat[];
}

export interface GeoPointGeometry {
  type: 'Point';
  coordinates: LngLat;
}

export interface GeoFeature<G extends GeoLineGeometry | GeoPointGeometry> {
  type: 'Feature';
  properties: Record<string, string | number | boolean | null>;
  geometry: G;
}

export interface GeoFeatureCollection<G extends GeoLineGeometry | GeoPointGeometry> {
  type: 'FeatureCollection';
  features: Array<GeoFeature<G>>;
}

function cleanStationKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const RAW_TUBE_BRANCHES: Record<string, string[][]> = {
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
    [
      'Wimbledon',
      "Earl's Court",
      'High Street Kensington',
      'Notting Hill Gate',
      'Paddington',
      'Edgware Road (Circle)',
    ],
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

/**
 * Catmull-Rom smoothing in [lon, lat] space so transit corridors and rail curves
 * look fluid and architectural rather than jagged point-to-point segments.
 */
export function smoothPolylineLngLat(points: LngLat[], subdivisionsPerSeg = 6): LngLat[] {
  if (points.length < 3) return points;
  const out: LngLat[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < subdivisionsPerSeg; s++) {
      const t = s / subdivisionsPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Generates parallel offset lanes along a [lon, lat] centerline to recreate the
 * multi-track railway corridor ribbons seen entering Waterloo & Thames bridges.
 */
export function buildParallelTrackLanes(
  centerline: LngLat[],
  laneOffsetsDeg: number[]
): LngLat[][] {
  if (centerline.length < 2) return [centerline];
  return laneOffsetsDeg.map((offset) => {
    if (offset === 0) return centerline;
    return centerline.map((pt, idx) => {
      const prev = centerline[Math.max(0, idx - 1)];
      const next = centerline[Math.min(centerline.length - 1, idx + 1)];
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      // Perpendicular normal adjusted roughly for London latitude (~cos 51.5 deg ≈ 0.62)
      const nx = (-dy / len) * 1.45;
      const ny = dx / len;
      return [pt[0] + nx * offset, pt[1] + ny * offset] as LngLat;
    });
  });
}

export interface ResolvedTransitFeature {
  line: string;
  officialColor: string;
  officialGlowColor: string;
  glowColor: string;
  coreColor: string;
  lineOffset: number;
  severity: 'good' | 'minor' | 'severe' | 'grey';
  isSurface: boolean;
  coords: LngLat[];
}

const LINE_RENDER_OFFSETS: Record<string, number> = {
  Bakerloo: -2.2,
  Central: 0,
  Circle: -3.2,
  District: 3.2,
  'Hammersmith & City': 0.8,
  Jubilee: 1.6,
  Metropolitan: -1.4,
  Northern: -1.8,
  Piccadilly: 2.0,
  Victoria: -0.9,
  'Waterloo & City': 0.5,
  'Elizabeth line': 2.6,
  'London Overground': -2.6,
  DLR: 1.2,
};

function getOfficialGlowColor(lineName: string, baseColor: string): string {
  // Ensure dark official TfL colors (Northern black, Piccadilly navy, Metropolitan plum)
  // emit a crisp luminous halo against the dark obsidian London base map.
  if (lineName === 'Northern') return '#e4e4e7';
  if (lineName === 'Piccadilly') return '#3b82f6';
  if (lineName === 'Metropolitan') return '#e879f9';
  if (lineName === 'District') return '#22c55e';
  if (lineName === 'Elizabeth line') return '#a855f7';
  return baseColor;
}

export function buildLiveTransitGeoJson(
  liveStations: TubeStation[],
  liveLines: TubeLineStatus[]
): {
  linesCollection: GeoFeatureCollection<GeoLineGeometry>;
  resolvedCorridors: ResolvedTransitFeature[];
} {
  const coordLookup = new Map<string, LngLat>();
  CORE_LONDON_STATIONS.forEach((s) => {
    coordLookup.set(cleanStationKey(s.name), [s.lon, s.lat]);
  });
  liveStations.forEach((s) => {
    if (typeof s.lon === 'number' && typeof s.lat === 'number') {
      coordLookup.set(cleanStationKey(s.name), [s.lon, s.lat]);
    }
  });

  const lineStatusLookup = new Map<string, TubeLineStatus>();
  liveLines.forEach((l) => {
    lineStatusLookup.set(normalizeLineName(l.line), l);
  });

  const resolvedCorridors: ResolvedTransitFeature[] = [];
  const features: Array<GeoFeature<GeoLineGeometry>> = [];

  Object.entries(RAW_TUBE_BRANCHES).forEach(([lineName, branches]) => {
    const cfg = getLineConfig(lineName);
    const liveData = lineStatusLookup.get(lineName);
    const sev = getStatusSeverity(liveData?.status);
    const isSurface = lineName === 'DLR' || lineName === 'London Overground';
    const officialGlowColor = getOfficialGlowColor(lineName, cfg.color);
    const lineOffset = LINE_RENDER_OFFSETS[lineName] ?? 0;

    // In City Glow mode: deep tubes use electric lavender/violet (#a855f7)
    // and surface lines use amber/gold (#fbbf24), while disrupted lines pop amber/red.
    const glowColor =
      sev === 'severe'
        ? '#ef4444'
        : sev === 'minor'
        ? '#f59e0b'
        : isSurface
        ? '#f59e0b'
        : '#a855f7';

    const coreColor =
      sev === 'severe'
        ? '#fca5a5'
        : sev === 'minor'
        ? '#fde047'
        : isSurface
        ? '#fde047'
        : '#d8b4fe';

    branches.forEach((branchStations, branchIdx) => {
      const pts: LngLat[] = [];
      branchStations.forEach((stName) => {
        const pt = coordLookup.get(cleanStationKey(stName));
        if (pt) pts.push(pt);
      });
      if (pts.length < 2) return;

      const smoothed = smoothPolylineLngLat(pts, 5);
      resolvedCorridors.push({
        line: lineName,
        officialColor: cfg.color,
        officialGlowColor,
        glowColor,
        coreColor,
        lineOffset,
        severity: sev,
        isSurface,
        coords: smoothed,
      });

      features.push({
        type: 'Feature',
        properties: {
          id: `${lineName}-${branchIdx}`,
          line: lineName,
          officialColor: cfg.color,
          officialGlowColor,
          glowColor,
          coreColor,
          lineOffset,
          severity: sev,
          isSurface,
        },
        geometry: {
          type: 'LineString',
          coordinates: smoothed,
        },
      });
    });
  });

  return {
    linesCollection: {
      type: 'FeatureCollection',
      features,
    },
    resolvedCorridors,
  };
}

/**
 * Glowing Amber Arterial Surface & Bus Corridors across Central London & Thames Bridges
 * matching the illuminated orange/gold road network in the reference visual.
 */
const AMBER_SURFACE_CORRIDORS: LngLat[][] = [
  // Victoria -> Parliament Sq -> Whitehall -> Trafalgar Sq -> Strand -> Fleet St -> Bank -> Liverpool St
  [
    [-0.1444, 51.4965],
    [-0.1352, 51.4988],
    [-0.1274, 51.5008],
    [-0.1268, 51.5048],
    [-0.1281, 51.5080],
    [-0.1205, 51.5105],
    [-0.1112, 51.5132],
    [-0.1038, 51.5142],
    [-0.0975, 51.5146],
    [-0.0890, 51.5134],
    [-0.0823, 51.5178],
  ],
  // Westminster Bridge -> Waterloo Rd -> Elephant & Castle -> Kennington
  [
    [-0.1268, 51.5009],
    [-0.1170, 51.5008],
    [-0.1128, 51.5015],
    [-0.1098, 51.4991],
    [-0.1045, 51.4966],
    [-0.1006, 51.4945],
    [-0.1053, 51.4884],
  ],
  // Vauxhall Bridge -> Victoria St -> Grosvenor Place -> Park Lane -> Baker St
  [
    [-0.1271, 51.4875],
    [-0.1338, 51.4910],
    [-0.1415, 51.4961],
    [-0.1502, 51.5028],
    [-0.1562, 51.5105],
    [-0.1586, 51.5136],
    [-0.1571, 51.5229],
  ],
  // Waterloo Bridge -> Aldwych -> Kingsway -> Holborn -> Southampton Row -> Euston
  [
    [-0.1132, 51.5046],
    [-0.1169, 51.5087],
    [-0.1190, 51.5122],
    [-0.1200, 51.5174],
    [-0.1242, 51.5218],
    [-0.1288, 51.5255],
    [-0.1336, 51.5281],
  ],
  // Euston Rd -> King's Cross -> Pentonville Rd -> Angel -> Old Street -> Shoreditch
  [
    [-0.1571, 51.5229],
    [-0.1439, 51.5246],
    [-0.1336, 51.5281],
    [-0.1238, 51.5308],
    [-0.1140, 51.5318],
    [-0.1058, 51.5322],
    [-0.0975, 51.5295],
    [-0.0873, 51.5263],
    [-0.0785, 51.5250],
  ],
  // Oxford St -> New Oxford St -> High Holborn -> Clerkenwell Rd -> Old St
  [
    [-0.1586, 51.5136],
    [-0.1494, 51.5142],
    [-0.1419, 51.5152],
    [-0.1310, 51.5165],
    [-0.1200, 51.5174],
    [-0.1111, 51.5185],
    [-0.1053, 51.5203],
    [-0.0973, 51.5225],
    [-0.0873, 51.5263],
  ],
  // Blackfriars Bridge -> Southwark St -> London Bridge -> Bishopsgate
  [
    [-0.1045, 51.5030],
    [-0.1043, 51.5096],
    [-0.1037, 51.5117],
    [-0.1018, 51.5185],
    [-0.1053, 51.5203],
    [-0.1058, 51.5322],
  ],
  [
    [-0.1045, 51.5048],
    [-0.0968, 51.5054],
    [-0.0888, 51.5057],
    [-0.0874, 51.5095],
    [-0.0864, 51.5108],
    [-0.0823, 51.5178],
    [-0.0790, 51.5260],
  ],
  // Camden High St -> Hampstead Rd -> Tottenham Court Rd -> Charing Cross Rd -> Westminster
  [
    [-0.1426, 51.5392],
    [-0.1388, 51.5342],
    [-0.1381, 51.5246],
    [-0.1310, 51.5165],
    [-0.1284, 51.5114],
    [-0.1247, 51.5080],
    [-0.1251, 51.5014],
  ],
  // Lambeth North -> Waterloo -> Blackfriars Rd -> Southwark
  [
    [-0.1119, 51.4991],
    [-0.1123, 51.5032],
    [-0.1050, 51.5039],
    [-0.0982, 51.5012],
    [-0.0888, 51.5057],
  ],
];

export function buildAmberSurfaceCorridorsGeoJson(): GeoFeatureCollection<GeoLineGeometry> {
  return {
    type: 'FeatureCollection',
    features: AMBER_SURFACE_CORRIDORS.map((pts, idx) => ({
      type: 'Feature',
      properties: { id: `amber-corridor-${idx}` },
      geometry: {
        type: 'LineString',
        coordinates: smoothPolylineLngLat(pts, 4),
      },
    })),
  };
}

/**
 * Multi-lane sweeping Electric-Blue National Rail & Thames Bridge approaches
 * (Waterloo Terminal fan -> Vauxhall/Clapham, Hungerford Bridge -> Charing Cross,
 * Blackfriars Bridge -> Farringdon, London Bridge -> Cannon St) directly matching
 * the bright multi-strand blue dashed passenger streams in the reference visual.
 */
const BLUE_RAIL_CENTERLINES: Array<{
  id: string;
  pts: LngLat[];
  lanes: number[];
}> = [
  {
    id: 'waterloo-southwest-fan',
    pts: [
      [-0.1126, 51.5034],
      [-0.1145, 51.5008],
      [-0.1165, 51.4978],
      [-0.1185, 51.4938],
      [-0.1218, 51.4888],
      [-0.1268, 51.4848],
      [-0.1355, 51.4795],
    ],
    lanes: [-0.00055, -0.00033, -0.00011, 0.00011, 0.00033, 0.00055],
  },
  {
    id: 'hungerford-charing-cross-bridge',
    pts: [
      [-0.1247, 51.5082],
      [-0.1225, 51.5072],
      [-0.1197, 51.5060],
      [-0.1170, 51.5048],
      [-0.1135, 51.5036],
      [-0.1088, 51.5039],
      [-0.1008, 51.5046],
      [-0.0888, 51.5057],
    ],
    lanes: [-0.0003, -0.0001, 0.0001, 0.0003],
  },
  {
    id: 'blackfriars-thameslink',
    pts: [
      [-0.1037, 51.5150],
      [-0.1037, 51.5117],
      [-0.1036, 51.5082],
      [-0.1033, 51.5045],
      [-0.0998, 51.4995],
      [-0.0972, 51.4940],
    ],
    lanes: [-0.0002, 0, 0.0002],
  },
  {
    id: 'cannon-street-bridge',
    pts: [
      [-0.0908, 51.5115],
      [-0.0912, 51.5085],
      [-0.0905, 51.5064],
      [-0.0888, 51.5054],
      [-0.0810, 51.5020],
      [-0.0720, 51.4975],
    ],
    lanes: [-0.00025, 0, 0.00025],
  },
];

export interface RailFlowPath {
  coords: LngLat[];
  laneIndex: number;
}

export function buildBlueRailStreams(): {
  tracksGeoJson: GeoFeatureCollection<GeoLineGeometry>;
  streamPaths: RailFlowPath[];
} {
  const features: Array<GeoFeature<GeoLineGeometry>> = [];
  const streamPaths: RailFlowPath[] = [];

  BLUE_RAIL_CENTERLINES.forEach((corridor) => {
    const smoothCenter = smoothPolylineLngLat(corridor.pts, 6);
    const lanes = buildParallelTrackLanes(smoothCenter, corridor.lanes);
    lanes.forEach((laneCoords, laneIdx) => {
      streamPaths.push({ coords: laneCoords, laneIndex: laneIdx });
      features.push({
        type: 'Feature',
        properties: {
          id: `${corridor.id}-lane-${laneIdx}`,
          laneIdx,
        },
        geometry: {
          type: 'LineString',
          coordinates: laneCoords,
        },
      });
    });
  });

  return {
    tracksGeoJson: {
      type: 'FeatureCollection',
      features,
    },
    streamPaths,
  };
}

/**
 * Computes evenly spaced particle dots along all blue rail stream lanes for a given phase [0..1).
 */
export function buildAnimatedStreamParticles(
  streamPaths: RailFlowPath[],
  phase: number,
  spacingSteps = 16
): GeoFeatureCollection<GeoPointGeometry> {
  const features: Array<GeoFeature<GeoPointGeometry>> = [];

  for (let pIdx = 0; pIdx < streamPaths.length; pIdx++) {
    const path = streamPaths[pIdx];
    const coords = path.coords;
    if (coords.length < 2) continue;

    // Sample 14 glowing dashes/dots per lane advancing smoothly along the polyline
    const totalPts = coords.length - 1;
    const laneOffset = (path.laneIndex * 0.17) % 1;
    const activePhase = (phase + laneOffset) % 1;

    for (let k = 0; k < spacingSteps; k++) {
      const tNorm = (k / spacingSteps + activePhase) % 1;
      const fIdx = tNorm * totalPts;
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(totalPts, i0 + 1);
      const frac = fIdx - i0;
      const lon = coords[i0][0] + (coords[i1][0] - coords[i0][0]) * frac;
      const lat = coords[i0][1] + (coords[i1][1] - coords[i0][1]) * frac;

      features.push({
        type: 'Feature',
        properties: {
          bright: k % 3 === 0 ? 1 : 0,
        },
        geometry: {
          type: 'Point',
          coordinates: [lon, lat],
        },
      });
    }
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * Curated Central London neighborhood & district labels matching the clean
 * uppercase typography visible across the 3D cityscape screenshot.
 */
export const LONDON_DISTRICT_LABELS: Array<{ name: string; coords: LngLat; rank: number }> = [
  { name: 'CAMDEN TOWN', coords: [-0.1426, 51.5392], rank: 1 },
  { name: 'MORNINGTON CRESCENT', coords: [-0.1387, 51.5343], rank: 2 },
  { name: 'PENTONVILLE', coords: [-0.1155, 51.5318], rank: 1 },
  { name: 'ANGEL', coords: [-0.1058, 51.5322], rank: 1 },
  { name: 'ST LUKES', coords: [-0.0955, 51.5255], rank: 2 },
  { name: 'OLD STREET', coords: [-0.0873, 51.5263], rank: 1 },
  { name: 'CLERKENWELL', coords: [-0.1060, 51.5236], rank: 1 },
  { name: 'BARBICAN', coords: [-0.0965, 51.5200], rank: 1 },
  { name: 'BLOOMSBURY', coords: [-0.1275, 51.5222], rank: 1 },
  { name: 'HOLBORN', coords: [-0.1200, 51.5174], rank: 2 },
  { name: 'SOHO', coords: [-0.1335, 51.5138], rank: 2 },
  { name: 'WESTMINSTER', coords: [-0.1268, 51.5008], rank: 1 },
  { name: 'WATERLOO', coords: [-0.1123, 51.5032], rank: 2 },
  { name: 'LAMBETH NORTH', coords: [-0.1119, 51.4988], rank: 1 },
  { name: 'CITY OF LONDON', coords: [-0.0910, 51.5138], rank: 1 },
  { name: 'LONDON BRIDGE', coords: [-0.0888, 51.5055], rank: 2 },
  { name: 'VICTORIA', coords: [-0.1444, 51.4965], rank: 2 },
  { name: "KING'S CROSS", coords: [-0.1238, 51.5308], rank: 2 },
  { name: 'PADDINGTON', coords: [-0.1755, 51.5154], rank: 2 },
  { name: 'CANARY WHARF', coords: [-0.0186, 51.5035], rank: 1 },
];

export function buildDistrictLabelsGeoJson(): GeoFeatureCollection<GeoPointGeometry> {
  return {
    type: 'FeatureCollection',
    features: LONDON_DISTRICT_LABELS.map((d) => ({
      type: 'Feature',
      properties: {
        name: d.name,
        rank: d.rank,
      },
      geometry: {
        type: 'Point',
        coordinates: d.coords,
      },
    })),
  };
}
