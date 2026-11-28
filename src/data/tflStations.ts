import type { TubeStation, TubeLineStatus } from '../types/tfl.ts';
import { getStatusSeverity } from './tflLineConfigs.ts';

/**
 * Standard London Underground Station coordinates and line connections.
 * Used when the map endpoint is loading, fallback on remote error, or demo mode.
 */
export const CORE_LONDON_STATIONS: Omit<TubeStation, 'status' | 'severity' | 'reason'>[] = [
  // Zone 1 Major Interchanges
  {
    name: "King's Cross St. Pancras",
    lat: 51.5308,
    lon: -0.1238,
    lines: ['circle', 'hammersmith-city', 'metropolitan', 'northern', 'piccadilly', 'victoria'],
  },
  {
    name: 'Oxford Circus',
    lat: 51.5152,
    lon: -0.1419,
    lines: ['bakerloo', 'central', 'victoria'],
  },
  {
    name: 'Waterloo',
    lat: 51.5032,
    lon: -0.1123,
    lines: ['bakerloo', 'jubilee', 'northern', 'waterloo-city'],
  },
  {
    name: 'Victoria',
    lat: 51.4965,
    lon: -0.1444,
    lines: ['circle', 'district', 'victoria'],
  },
  {
    name: 'London Bridge',
    lat: 51.5057,
    lon: -0.0888,
    lines: ['jubilee', 'northern'],
  },
  {
    name: 'Bank',
    lat: 51.5134,
    lon: -0.0890,
    lines: ['central', 'northern', 'waterloo-city', 'dlr'],
  },
  {
    name: 'Liverpool Street',
    lat: 51.5178,
    lon: -0.0823,
    lines: ['central', 'circle', 'hammersmith-city', 'metropolitan', 'elizabeth'],
  },
  {
    name: 'Holborn',
    lat: 51.5174,
    lon: -0.1200,
    lines: ['central', 'piccadilly'],
  },
  {
    name: 'Westminster',
    lat: 51.5014,
    lon: -0.1251,
    lines: ['circle', 'district', 'jubilee'],
  },
  {
    name: 'Piccadilly Circus',
    lat: 51.5101,
    lon: -0.1344,
    lines: ['bakerloo', 'piccadilly'],
  },
  {
    name: 'Paddington',
    lat: 51.5154,
    lon: -0.1755,
    lines: ['bakerloo', 'circle', 'district', 'hammersmith-city', 'elizabeth'],
  },
  {
    name: 'South Kensington',
    lat: 51.4941,
    lon: -0.1738,
    lines: ['circle', 'district', 'piccadilly'],
  },
  {
    name: 'Green Park',
    lat: 51.5069,
    lon: -0.1428,
    lines: ['jubilee', 'piccadilly', 'victoria'],
  },
  {
    name: 'Bond Street',
    lat: 51.5142,
    lon: -0.1494,
    lines: ['central', 'jubilee', 'elizabeth'],
  },
  {
    name: 'Tottenham Court Road',
    lat: 51.5165,
    lon: -0.1310,
    lines: ['central', 'northern', 'elizabeth'],
  },
  {
    name: 'Baker Street',
    lat: 51.5229,
    lon: -0.1571,
    lines: ['bakerloo', 'circle', 'hammersmith-city', 'jubilee', 'metropolitan'],
  },
  {
    name: 'Euston',
    lat: 51.5281,
    lon: -0.1336,
    lines: ['northern', 'victoria'],
  },
  {
    name: 'Leicester Square',
    lat: 51.5114,
    lon: -0.1284,
    lines: ['northern', 'piccadilly'],
  },
  {
    name: 'Charing Cross',
    lat: 51.5080,
    lon: -0.1247,
    lines: ['bakerloo', 'northern'],
  },
  {
    name: 'Embankment',
    lat: 51.5071,
    lon: -0.1221,
    lines: ['bakerloo', 'circle', 'district', 'northern'],
  },
  {
    name: 'Stratford',
    lat: 51.5416,
    lon: -0.0034,
    lines: ['central', 'jubilee', 'elizabeth', 'dlr', 'overground'],
  },
  {
    name: 'Canary Wharf',
    lat: 51.5035,
    lon: -0.0186,
    lines: ['jubilee', 'elizabeth', 'dlr'],
  },
  {
    name: "Earl's Court",
    lat: 51.4920,
    lon: -0.1973,
    lines: ['district', 'piccadilly'],
  },
  {
    name: 'Notting Hill Gate',
    lat: 51.5091,
    lon: -0.1961,
    lines: ['central', 'circle', 'district'],
  },
  {
    name: 'Hammersmith',
    lat: 51.4935,
    lon: -0.2250,
    lines: ['circle', 'district', 'hammersmith-city', 'piccadilly'],
  },
  {
    name: 'Monument',
    lat: 51.5108,
    lon: -0.0864,
    lines: ['circle', 'district'],
  },
  {
    name: 'Tower Hill',
    lat: 51.5099,
    lon: -0.0766,
    lines: ['circle', 'district'],
  },
  {
    name: 'Blackfriars',
    lat: 51.5117,
    lon: -0.1037,
    lines: ['circle', 'district'],
  },
  {
    name: 'Temple',
    lat: 51.5110,
    lon: -0.1141,
    lines: ['circle', 'district'],
  },
  {
    name: 'St. Paul’s',
    lat: 51.5146,
    lon: -0.0975,
    lines: ['central'],
  },
  {
    name: 'Chancery Lane',
    lat: 51.5185,
    lon: -0.1111,
    lines: ['central'],
  },
  {
    name: 'Marble Arch',
    lat: 51.5136,
    lon: -0.1586,
    lines: ['central'],
  },
  {
    name: 'Lancaster Gate',
    lat: 51.5117,
    lon: -0.1755,
    lines: ['central'],
  },
  {
    name: 'Queensway',
    lat: 51.5107,
    lon: -0.1872,
    lines: ['central'],
  },
  {
    name: 'Holland Park',
    lat: 51.5074,
    lon: -0.2062,
    lines: ['central'],
  },
  {
    name: "Shepherd's Bush",
    lat: 51.5046,
    lon: -0.2187,
    lines: ['central', 'overground'],
  },
  {
    name: 'White City',
    lat: 51.5120,
    lon: -0.2243,
    lines: ['central'],
  },
  {
    name: 'Elephant & Castle',
    lat: 51.4945,
    lon: -0.1006,
    lines: ['bakerloo', 'northern'],
  },
  {
    name: 'Lambeth North',
    lat: 51.4991,
    lon: -0.1119,
    lines: ['bakerloo'],
  },
  {
    name: 'Regent’s Park',
    lat: 51.5234,
    lon: -0.1466,
    lines: ['bakerloo'],
  },
  {
    name: 'Edgware Road (Bakerloo)',
    lat: 51.5199,
    lon: -0.1701,
    lines: ['bakerloo'],
  },
  {
    name: 'Edgware Road (Circle)',
    lat: 51.5199,
    lon: -0.1678,
    lines: ['circle', 'district', 'hammersmith-city'],
  },
  {
    name: 'Marylebone',
    lat: 51.5225,
    lon: -0.1631,
    lines: ['bakerloo'],
  },
  {
    name: 'Camden Town',
    lat: 51.5392,
    lon: -0.1426,
    lines: ['northern'],
  },
  {
    name: 'Moorgate',
    lat: 51.5186,
    lon: -0.0886,
    lines: ['circle', 'hammersmith-city', 'metropolitan', 'northern', 'elizabeth'],
  },
  {
    name: 'Old Street',
    lat: 51.5257,
    lon: -0.0875,
    lines: ['northern'],
  },
  {
    name: 'Angel',
    lat: 51.5322,
    lon: -0.1058,
    lines: ['northern'],
  },
  {
    name: 'Aldgate',
    lat: 51.5143,
    lon: -0.0757,
    lines: ['circle', 'metropolitan'],
  },
  {
    name: 'Aldgate East',
    lat: 51.5154,
    lon: -0.0726,
    lines: ['district', 'hammersmith-city'],
  },
  {
    name: 'Gloucester Road',
    lat: 51.4945,
    lon: -0.1829,
    lines: ['circle', 'district', 'piccadilly'],
  },
  {
    name: 'High Street Kensington',
    lat: 51.5008,
    lon: -0.1925,
    lines: ['circle', 'district'],
  },
  {
    name: 'Sloane Square',
    lat: 51.4924,
    lon: -0.1565,
    lines: ['circle', 'district'],
  },
  {
    name: 'Knightsbridge',
    lat: 51.5015,
    lon: -0.1607,
    lines: ['piccadilly'],
  },
  {
    name: 'Hyde Park Corner',
    lat: 51.5029,
    lon: -0.1527,
    lines: ['piccadilly'],
  },
  {
    name: 'Covent Garden',
    lat: 51.5129,
    lon: -0.1243,
    lines: ['piccadilly'],
  },
  {
    name: 'Russell Square',
    lat: 51.5230,
    lon: -0.1244,
    lines: ['piccadilly'],
  },
  {
    name: 'Warren Street',
    lat: 51.5247,
    lon: -0.1384,
    lines: ['northern', 'victoria'],
  },
  {
    name: 'Euston Square',
    lat: 51.5256,
    lon: -0.1358,
    lines: ['circle', 'hammersmith-city', 'metropolitan'],
  },
  {
    name: 'Farringdon',
    lat: 51.5203,
    lon: -0.1053,
    lines: ['circle', 'hammersmith-city', 'metropolitan', 'elizabeth'],
  },
  {
    name: 'Barbican',
    lat: 51.5201,
    lon: -0.0979,
    lines: ['circle', 'hammersmith-city', 'metropolitan'],
  },
  {
    name: 'Pimlico',
    lat: 51.4893,
    lon: -0.1334,
    lines: ['victoria'],
  },
  {
    name: 'Vauxhall',
    lat: 51.4861,
    lon: -0.1253,
    lines: ['victoria'],
  },
  {
    name: 'Brixton',
    lat: 51.4626,
    lon: -0.1149,
    lines: ['victoria'],
  },
  {
    name: 'Walthamstow Central',
    lat: 51.5830,
    lon: -0.0199,
    lines: ['victoria', 'overground'],
  },
  {
    name: 'Finsbury Park',
    lat: 51.5642,
    lon: -0.1065,
    lines: ['piccadilly', 'victoria'],
  },
  {
    name: 'Southwark',
    lat: 51.5043,
    lon: -0.1049,
    lines: ['jubilee'],
  },
  {
    name: 'Bermondsey',
    lat: 51.4979,
    lon: -0.0637,
    lines: ['jubilee'],
  },
  {
    name: 'Canada Water',
    lat: 51.4981,
    lon: -0.0502,
    lines: ['jubilee', 'overground'],
  },
  {
    name: 'North Greenwich',
    lat: 51.5005,
    lon: 0.0039,
    lines: ['jubilee'],
  },
  {
    name: 'Canning Town',
    lat: 51.5147,
    lon: 0.0082,
    lines: ['jubilee', 'dlr'],
  },
  {
    name: 'Wembley Park',
    lat: 51.5635,
    lon: -0.2795,
    lines: ['jubilee', 'metropolitan'],
  },
  {
    name: 'Heathrow Terminals 2 & 3',
    lat: 51.4714,
    lon: -0.4524,
    lines: ['piccadilly', 'elizabeth'],
  },
  {
    name: 'Heathrow Terminal 5',
    lat: 51.4701,
    lon: -0.4898,
    lines: ['piccadilly', 'elizabeth'],
  },
  {
    name: 'Richmond',
    lat: 51.4632,
    lon: -0.3013,
    lines: ['district', 'overground'],
  },
  {
    name: 'Wimbledon',
    lat: 51.4214,
    lon: -0.2064,
    lines: ['district'],
  },
  {
    name: 'Upminster',
    lat: 51.5591,
    lon: 0.2512,
    lines: ['district'],
  },
  {
    name: 'Epping',
    lat: 51.6937,
    lon: 0.1139,
    lines: ['central'],
  },
  {
    name: 'Morden',
    lat: 51.4022,
    lon: -0.1948,
    lines: ['northern'],
  },
  {
    name: 'Battersea Power Station',
    lat: 51.4799,
    lon: -0.1423,
    lines: ['northern'],
  },
  {
    name: 'Clapham Common',
    lat: 51.4617,
    lon: -0.1383,
    lines: ['northern'],
  },
  {
    name: 'Stockwell',
    lat: 51.4722,
    lon: -0.1226,
    lines: ['northern', 'victoria'],
  },
  {
    name: 'Kennington',
    lat: 51.4884,
    lon: -0.1054,
    lines: ['northern'],
  },
  {
    name: 'Oval',
    lat: 51.4819,
    lon: -0.1124,
    lines: ['northern'],
  },
  {
    name: 'Mile End',
    lat: 51.5252,
    lon: -0.0340,
    lines: ['central', 'district', 'hammersmith-city'],
  },
  {
    name: 'Whitechapel',
    lat: 51.5195,
    lon: -0.0601,
    lines: ['district', 'hammersmith-city', 'elizabeth', 'overground'],
  },
  {
    name: 'Bow Road',
    lat: 51.5269,
    lon: -0.0249,
    lines: ['district', 'hammersmith-city'],
  },
  {
    name: 'Barking',
    lat: 51.5394,
    lon: 0.0811,
    lines: ['district', 'hammersmith-city', 'overground'],
  },
];

/**
 * Derives accurate station statuses from the live line statuses feed.
 * A station's worst line status is attributed to that station, with reasons aggregated.
 */
export function deriveStationsFromLines(lines: TubeLineStatus[]): TubeStation[] {
  const lineStatusMap = new Map<string, TubeLineStatus>();
  lines.forEach((l) => {
    const rawLine = String(l.line || (l as unknown as { name?: string }).name || '').trim();
    if (!rawLine) return;
    lineStatusMap.set(rawLine.toLowerCase().replace(/[\-_& ]/g, ''), l);
  });

  return CORE_LONDON_STATIONS.map((baseStation) => {
    // Find all line statuses that match this station's lines
    const stationLineStatuses: TubeLineStatus[] = [];

    baseStation.lines.forEach((lineId) => {
      const cleanId = lineId.toLowerCase().replace(/[\-_& ]/g, '');
      lineStatusMap.forEach((lineStatus, key) => {
        if (key.includes(cleanId) || cleanId.includes(key)) {
          stationLineStatuses.push(lineStatus);
        }
      });
    });

    if (stationLineStatuses.length === 0) {
      return {
        ...baseStation,
        status: 'Good Service',
        severity: 1,
        reason: '',
      };
    }

    // Check worst status severity among lines
    let worstSeverityScore = 1;
    let worstStatus = 'Good Service';
    let aggregatedReason = '';

    stationLineStatuses.forEach((l) => {
      const sev = getStatusSeverity(l.status);
      let score = 1;
      if (sev === 'minor') score = 2;
      if (sev === 'severe') score = 3;

      if (score > worstSeverityScore) {
        worstSeverityScore = score;
        worstStatus = l.status;
      }
      if (l.reason && !aggregatedReason.includes(l.reason)) {
        aggregatedReason += (aggregatedReason ? ' | ' : '') + l.reason;
      }
    });

    return {
      ...baseStation,
      status: worstStatus,
      severity: worstSeverityScore,
      reason: aggregatedReason,
    };
  });
}
