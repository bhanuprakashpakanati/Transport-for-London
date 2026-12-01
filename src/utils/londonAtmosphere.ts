import { normalizeLineName } from '../data/tflLineConfigs.ts';

export type WeatherConditionKind =
  | 'clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'storm'
  | 'snow';

export type SolarPhase = 'night' | 'dawn' | 'day' | 'dusk';

export type LondonZoneId = 'central' | 'east' | 'west' | 'north' | 'south';

export interface ZoneWeatherSnapshot {
  zoneId: LondonZoneId;
  zoneLabel: string;
  latitude: number;
  longitude: number;
  temperatureC: number;
  apparentTemperatureC: number;
  weatherCode: number;
  condition: WeatherConditionKind;
  conditionLabel: string;
  cloudCoverPct: number;
  precipitationMm: number;
  rainMm: number;
  snowfallCm: number;
  windSpeedKmh: number;
  isDay: boolean;
  sunriseLocal: string; // e.g. "2026-12-01T07:43"
  sunsetLocal: string;  // e.g. "2026-12-01T15:55"
}

export interface LondonWeatherPayload {
  fetchedAt: string;
  londonTimeIso: string;
  source: 'open-meteo' | 'astronomical-fallback';
  zones: Record<LondonZoneId, ZoneWeatherSnapshot>;
}

export interface ResolvedAtmosphere {
  zoneId: LondonZoneId | 'network';
  zoneLabel: string;
  londonTimeLabel: string;
  londonDateLabel: string;
  sunriseLabel: string;
  sunsetLabel: string;
  solarPhase: SolarPhase;
  solarPhaseLabel: string;
  /** 0 = deep night, 1 = peak midday */
  daylightFactor: number;
  /** 0 = none, 1 = peak golden dawn/dusk horizon */
  twilightFactor: number;
  /** 0 = bright clear sky, 1 = heavy storm darkness */
  weatherDimming: number;
  condition: WeatherConditionKind;
  conditionLabel: string;
  temperatureC: number | null;
  apparentTemperatureC: number | null;
  cloudCoverPct: number;
  precipitationMm: number;
  windSpeedKmh: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
}

export interface CityMapAtmospherePalette {
  containerBg: string;
  backgroundColor: string;
  parkFill: string;
  parkOutline: string;
  woodFill: string;
  waterFill: string;
  waterOutline: string;
  waterwayLine: string;
  roadMinorCasing: string;
  roadMinor: string;
  railwayBase: string;
  arterialGlowColor: string;
  arterialGlowOpacity: number;
  arterialCoreColor: string;
  arterialCoreOpacity: number;
  amberCorridorGlowOpacity: number;
  amberCorridorCoreOpacity: number;
  buildingsStopColors: [string, string, string, string, string];
  buildingsOpacity: number;
  districtTextColor: string;
  districtHaloColor: string;
  tubeGlowOpacityOfficial: number;
  tubeGlowOpacityCity: number;
  lightColor: string;
  lightIntensity: number;
  lightPosition: [number, number, number];
  skyHorizonTop: string;
  skyHorizonBottom: string;
  isDarkScene: boolean;
}

export const LONDON_ZONES_META: Array<{
  zoneId: LondonZoneId;
  zoneLabel: string;
  latitude: number;
  longitude: number;
}> = [
  { zoneId: 'central', zoneLabel: 'Central London (Zone 1)', latitude: 51.5074, longitude: -0.1278 },
  { zoneId: 'east', zoneLabel: 'East & Docklands', latitude: 51.515, longitude: -0.005 },
  { zoneId: 'west', zoneLabel: 'West & Heathrow Corridor', latitude: 51.49, longitude: -0.28 },
  { zoneId: 'north', zoneLabel: 'North London Heights', latitude: 51.575, longitude: -0.155 },
  { zoneId: 'south', zoneLabel: 'South & Thames Crossing', latitude: 51.445, longitude: -0.145 },
];

const LINE_PRIMARY_ZONES: Record<string, LondonZoneId[]> = {
  Bakerloo: ['central', 'west', 'north'],
  Central: ['central', 'east', 'west'],
  Circle: ['central', 'west'],
  District: ['central', 'west', 'east', 'south'],
  'Hammersmith & City': ['central', 'west', 'east'],
  Jubilee: ['central', 'east', 'north'],
  Metropolitan: ['central', 'north', 'west'],
  Northern: ['central', 'north', 'south'],
  Piccadilly: ['central', 'west', 'north'],
  Victoria: ['central', 'north', 'south'],
  'Waterloo & City': ['central'],
  'Elizabeth line': ['central', 'east', 'west'],
  'London Overground': ['north', 'east', 'south', 'west'],
  DLR: ['east', 'south'],
};

export function classifyWmoWeatherCode(
  code: number,
  cloudCoverPct = 0,
  precipitationMm = 0
): { condition: WeatherConditionKind; label: string } {
  if (code >= 95) return { condition: 'storm', label: 'Thunderstorm' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { condition: 'snow', label: 'Snow' };
  }
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82) || precipitationMm >= 0.4) {
    return {
      condition: 'rain',
      label: code === 65 || code === 82 || precipitationMm >= 2.5 ? 'Heavy Rain' : 'Rain',
    };
  }
  if (code >= 51 && code <= 57) {
    return { condition: 'drizzle', label: 'Light Drizzle' };
  }
  if (code === 45 || code === 48) {
    return { condition: 'fog', label: 'Mist & Fog' };
  }
  if (code === 3 || cloudCoverPct >= 82) {
    return { condition: 'overcast', label: 'Cloudy' };
  }
  if (code === 2 || cloudCoverPct >= 35) {
    return { condition: 'partly-cloudy', label: 'Partly Cloudy' };
  }
  return { condition: 'clear', label: 'Clear' };
}

export function getLondonClockParts(date: Date = new Date()): {
  dateStr: string;
  hours: number;
  minutes: number;
  seconds: number;
  minutesSinceMidnight: number;
  timeLabel: string;
  tzLabel: string;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).formatToParts(date);

    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value || '00';

    const year = get('year');
    const month = get('month');
    const day = get('day');
    const rawHour = Number(get('hour'));
    const hours = Number.isFinite(rawHour) ? rawHour % 24 : date.getUTCHours();
    const minutes = Number(get('minute')) || 0;
    const seconds = Number(get('second')) || 0;
    const tzLabel = get('timeZoneName') || 'GMT';

    return {
      dateStr: `${year}-${month}-${day}`,
      hours,
      minutes,
      seconds,
      minutesSinceMidnight: hours * 60 + minutes + seconds / 60,
      timeLabel: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
      tzLabel,
    };
  } catch {
    const hours = date.getUTCHours();
    const minutes = date.getUTCMinutes();
    const seconds = date.getUTCSeconds();
    return {
      dateStr: date.toISOString().slice(0, 10),
      hours,
      minutes,
      seconds,
      minutesSinceMidnight: hours * 60 + minutes + seconds / 60,
      timeLabel: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
      tzLabel: 'GMT',
    };
  }
}

/**
 * Pure astronomical fallback for sunrise/sunset in Europe/London (51.5074N, -0.1278W)
 * if the live weather endpoint is temporarily unreachable.
 */
export function computeAstronomicalLondonSunMinutes(
  date: Date = new Date(),
  tzLabel = 'GMT'
): { sunriseMin: number; sunsetMin: number } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 0));
  const diff = date.getTime() - start.getTime();
  const dayOfYear = Math.floor(diff / 86_400_000);

  const latRad = (51.5074 * Math.PI) / 180;
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma);

  const zenithRad = (90.833 * Math.PI) / 180;
  const cosHa =
    Math.cos(zenithRad) / (Math.cos(latRad) * Math.cos(decl)) -
    Math.tan(latRad) * Math.tan(decl);
  const clampedCosHa = Math.max(-0.99, Math.min(0.99, cosHa));
  const haDeg = (Math.acos(clampedCosHa) * 180) / Math.PI;

  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const tzOffsetMinutes = tzLabel === 'BST' ? 60 : 0;
  const solarNoonUtcMin = 720 - 4 * -0.1278 - eqTime;
  const sunriseMin = solarNoonUtcMin - 4 * haDeg + tzOffsetMinutes;
  const sunsetMin = solarNoonUtcMin + 4 * haDeg + tzOffsetMinutes;

  return {
    sunriseMin: Math.max(180, Math.min(600, Math.round(sunriseMin))),
    sunsetMin: Math.max(900, Math.min(1380, Math.round(sunsetMin))),
  };
}

function parseLocalIsoMinutes(localIso: string | undefined): number | null {
  if (!localIso) return null;
  const match = /T(\d{2}):(\d{2})/.exec(localIso);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function formatMinutesHHMM(mins: number): string {
  const clamped = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function resolveAtmosphereForLine(
  weather: LondonWeatherPayload | null,
  selectedLineFilter: string,
  nowDate: Date = new Date()
): ResolvedAtmosphere {
  const clock = getLondonClockParts(nowDate);
  const fallbackSun = computeAstronomicalLondonSunMinutes(nowDate, clock.tzLabel);

  let selectedZones: ZoneWeatherSnapshot[] = [];
  let zoneId: LondonZoneId | 'network' = 'network';
  let zoneLabel = 'Greater London TfL Network';

  if (weather?.zones) {
    const normalized =
      selectedLineFilter && selectedLineFilter !== 'all'
        ? normalizeLineName(selectedLineFilter)
        : 'all';
    const mappedIds =
      normalized !== 'all' && LINE_PRIMARY_ZONES[normalized]
        ? LINE_PRIMARY_ZONES[normalized]
        : (['central', 'east', 'west', 'north', 'south'] as LondonZoneId[]);

    selectedZones = mappedIds
      .map((id) => weather.zones[id])
      .filter((z): z is ZoneWeatherSnapshot => Boolean(z));

    if (normalized !== 'all' && selectedZones.length > 0) {
      zoneId = selectedZones[0].zoneId;
      zoneLabel = `${normalized} Corridor (${selectedZones[0].zoneLabel.split(' (')[0]})`;
    }
  }

  const primaryZone = selectedZones[0] || null;
  const sunriseMatchesToday = Boolean(
    primaryZone?.sunriseLocal && primaryZone.sunriseLocal.startsWith(clock.dateStr)
  );
  const sunsetMatchesToday = Boolean(
    primaryZone?.sunsetLocal && primaryZone.sunsetLocal.startsWith(clock.dateStr)
  );
  const sunriseMin =
    (sunriseMatchesToday ? parseLocalIsoMinutes(primaryZone?.sunriseLocal) : null) ??
    fallbackSun.sunriseMin;
  const sunsetMin =
    (sunsetMatchesToday ? parseLocalIsoMinutes(primaryZone?.sunsetLocal) : null) ??
    fallbackSun.sunsetMin;

  const nowMin = clock.minutesSinceMidnight;

  // Dawn window: [sunrise - 45m, sunrise + 35m]
  // Dusk window: [sunset - 45m, sunset + 45m]
  const dawnRamp = smoothstep(sunriseMin - 45, sunriseMin + 35, nowMin);
  const duskRamp = 1 - smoothstep(sunsetMin - 45, sunsetMin + 45, nowMin);
  const daylightFactor = clamp01(Math.min(dawnRamp, duskRamp));

  // Twilight warmth peaks cleanly right around sunrise and sunset
  const dawnPeak =
    Math.exp(-Math.pow((nowMin - sunriseMin) / 28, 2));
  const duskPeak =
    Math.exp(-Math.pow((nowMin - sunsetMin) / 30, 2));
  const twilightFactor = clamp01(Math.max(dawnPeak, duskPeak));

  let solarPhase: SolarPhase = 'night';
  let solarPhaseLabel = 'Night';
  if (nowMin >= sunriseMin - 45 && nowMin < sunriseMin + 35) {
    solarPhase = 'dawn';
    solarPhaseLabel = nowMin < sunriseMin ? 'Dawn Twilight' : 'Sunrise';
  } else if (nowMin >= sunriseMin + 35 && nowMin < sunsetMin - 45) {
    solarPhase = 'day';
    solarPhaseLabel = 'Daytime';
  } else if (nowMin >= sunsetMin - 45 && nowMin <= sunsetMin + 45) {
    solarPhase = 'dusk';
    solarPhaseLabel = nowMin < sunsetMin ? 'Golden Hour' : 'Evening Dusk';
  }

  // Sun elevation & azimuth for 3D building illumination
  const daySpan = Math.max(60, sunsetMin - sunriseMin);
  const dayProgress = clamp01((nowMin - sunriseMin) / daySpan);
  const sunElevationDeg =
    daylightFactor > 0.05
      ? Math.max(8, Math.sin(dayProgress * Math.PI) * 56)
      : 18;
  const sunAzimuthDeg =
    daylightFactor > 0.05 ? 95 + dayProgress * 170 : 315;

  // Aggregate weather metrics across the selected line's London zones
  let avgTemp: number | null = null;
  let avgApparent: number | null = null;
  let avgCloud = 0;
  let maxPrecip = 0;
  let avgWind = 0;
  let dominantCondition: WeatherConditionKind = 'clear';
  let dominantLabel = daylightFactor > 0.35 ? 'Sunny' : 'Clear Night';

  if (selectedZones.length > 0) {
    const count = selectedZones.length;
    avgTemp = Math.round(
      (selectedZones.reduce((s, z) => s + z.temperatureC, 0) / count) * 10
    ) / 10;
    avgApparent = Math.round(
      (selectedZones.reduce((s, z) => s + z.apparentTemperatureC, 0) / count) * 10
    ) / 10;
    avgCloud = Math.round(selectedZones.reduce((s, z) => s + z.cloudCoverPct, 0) / count);
    maxPrecip = Math.max(...selectedZones.map((z) => z.precipitationMm));
    avgWind = Math.round(selectedZones.reduce((s, z) => s + z.windSpeedKmh, 0) / count);

    const priority: Record<WeatherConditionKind, number> = {
      storm: 8,
      snow: 7,
      rain: 6,
      drizzle: 5,
      fog: 4,
      overcast: 3,
      'partly-cloudy': 2,
      clear: 1,
    };

    const sorted = [...selectedZones].sort(
      (a, b) => priority[b.condition] - priority[a.condition]
    );
    dominantCondition = sorted[0].condition;
    dominantLabel = sorted[0].conditionLabel;

    if (dominantCondition === 'clear') {
      dominantLabel =
        solarPhase === 'day'
          ? 'Sunny'
          : solarPhase === 'dusk'
          ? 'Clear Dusk'
          : solarPhase === 'dawn'
          ? 'Clear Sunrise'
          : 'Clear Night';
    } else if (dominantCondition === 'partly-cloudy') {
      dominantLabel = solarPhase === 'day' ? 'Sunny Intervals' : 'Partly Cloudy';
    }
  }

  let weatherDimming = 0;
  switch (dominantCondition) {
    case 'storm':
      weatherDimming = 0.72;
      break;
    case 'rain':
      weatherDimming = 0.52;
      break;
    case 'drizzle':
      weatherDimming = 0.38;
      break;
    case 'fog':
      weatherDimming = 0.44;
      break;
    case 'snow':
      weatherDimming = 0.32;
      break;
    case 'overcast':
      weatherDimming = 0.34;
      break;
    case 'partly-cloudy':
      weatherDimming = 0.14 * (avgCloud / 100);
      break;
    case 'clear':
    default:
      weatherDimming = 0;
  }

  return {
    zoneId,
    zoneLabel,
    londonTimeLabel: `${clock.timeLabel} ${clock.tzLabel}`,
    londonDateLabel: clock.dateStr,
    sunriseLabel: formatMinutesHHMM(sunriseMin),
    sunsetLabel: formatMinutesHHMM(sunsetMin),
    solarPhase,
    solarPhaseLabel,
    daylightFactor,
    twilightFactor,
    weatherDimming,
    condition: dominantCondition,
    conditionLabel: dominantLabel,
    temperatureC: avgTemp,
    apparentTemperatureC: avgApparent,
    cloudCoverPct: avgCloud,
    precipitationMm: Math.round(maxPrecip * 100) / 100,
    windSpeedKmh: avgWind,
    sunElevationDeg,
    sunAzimuthDeg,
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function lerpHex(a: string, b: string, t: number): string {
  const k = clamp01(t);
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const r = Math.round(ar + (br - ar) * k);
  const g = Math.round(ag + (bg - ag) * k);
  const bl = Math.round(ab + (bb - ab) * k);
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}

export function computeCityMapAtmospherePalette(
  atm: ResolvedAtmosphere
): CityMapAtmospherePalette {
  const nightToDay = atm.daylightFactor;
  const twilight = atm.twilightFactor * (1 - atm.weatherDimming * 0.75);
  const cloudWet = atm.weatherDimming;

  // Base sunny day vs night blend
  let bg = lerpHex('#0e1319', '#e5ecf2', nightToDay);
  let parkFill = lerpHex('#162318', '#b7dfb0', nightToDay);
  let parkOutline = lerpHex('#203323', '#97c98f', nightToDay);
  let woodFill = lerpHex('#152117', '#a6d49f', nightToDay);
  let waterFill = lerpHex('#18334c', '#6bb7e8', nightToDay);
  let waterOutline = lerpHex('#274d70', '#4f9fd4', nightToDay);
  let waterwayLine = lerpHex('#1d3e5c', '#5ca9dc', nightToDay);
  let roadMinorCasing = lerpHex('#090d12', '#cbd5e1', nightToDay);
  let roadMinor = lerpHex('#1c232d', '#f1f5f9', nightToDay);
  let railwayBase = lerpHex('#222b38', '#94a3b8', nightToDay);

  let b0 = lerpHex('#34373e', '#ede6d8', nightToDay);
  let b1 = lerpHex('#47443f', '#dfd8cb', nightToDay);
  let b2 = lerpHex('#5c5346', '#cdd5df', nightToDay);
  let b3 = lerpHex('#706451', '#b7c3d1', nightToDay);
  let b4 = lerpHex('#687280', '#96a8bc', nightToDay);

  // Apply warm golden dawn/dusk tint
  if (twilight > 0.04) {
    bg = lerpHex(bg, '#2e2736', twilight * 0.65);
    parkFill = lerpHex(parkFill, '#3b4a33', twilight * 0.55);
    waterFill = lerpHex(waterFill, '#384c6b', twilight * 0.6);
    roadMinor = lerpHex(roadMinor, '#5a505d', twilight * 0.45);
    b0 = lerpHex(b0, '#786258', twilight * 0.55);
    b1 = lerpHex(b1, '#8c6f5c', twilight * 0.55);
    b2 = lerpHex(b2, '#a37a5b', twilight * 0.55);
    b3 = lerpHex(b3, '#b8855c', twilight * 0.5);
    b4 = lerpHex(b4, '#8d7f8c', twilight * 0.45);
  }

  // Apply live London cloud / fog / rain atmospheric shift
  if (cloudWet > 0.02) {
    const dayWetScale = cloudWet * (0.35 + 0.65 * nightToDay);
    bg = lerpHex(bg, nightToDay > 0.3 ? '#8c99a8' : '#090d14', dayWetScale);
    parkFill = lerpHex(parkFill, nightToDay > 0.3 ? '#6d8a74' : '#101b14', dayWetScale * 0.85);
    woodFill = lerpHex(woodFill, nightToDay > 0.3 ? '#64806b' : '#101a13', dayWetScale * 0.85);
    waterFill = lerpHex(waterFill, nightToDay > 0.3 ? '#466a85' : '#12263a', dayWetScale * 0.9);
    roadMinor = lerpHex(
      roadMinor,
      nightToDay > 0.3 ? '#64748b' : '#16202e',
      dayWetScale * 0.9
    );
    roadMinorCasing = lerpHex(
      roadMinorCasing,
      nightToDay > 0.3 ? '#475569' : '#06090f',
      dayWetScale * 0.85
    );
    b0 = lerpHex(b0, nightToDay > 0.3 ? '#7c8794' : '#262b33', dayWetScale * 0.8);
    b1 = lerpHex(b1, nightToDay > 0.3 ? '#727e8d' : '#313742', dayWetScale * 0.8);
    b2 = lerpHex(b2, nightToDay > 0.3 ? '#687485' : '#3a424f', dayWetScale * 0.8);
    b3 = lerpHex(b3, nightToDay > 0.3 ? '#5e6b7d' : '#454e5c', dayWetScale * 0.8);
    b4 = lerpHex(b4, nightToDay > 0.3 ? '#546275' : '#4d5766', dayWetScale * 0.8);
  }

  const effectiveBrightness = clamp01(nightToDay * (1 - cloudWet * 0.45));
  const isDarkScene = effectiveBrightness < 0.45;

  // Streetlamps & amber arterial glow strengthen smoothly as evening falls
  const arterialGlowOpacity = 0.08 + (1 - effectiveBrightness) * 0.22;
  const arterialCoreOpacity = 0.38 + (1 - effectiveBrightness) * 0.34;
  const amberCorridorGlowOpacity = 0.14 + (1 - effectiveBrightness) * 0.26;
  const amberCorridorCoreOpacity = 0.55 + (1 - effectiveBrightness) * 0.38;

  // Tube line halos stay sharp by day and glow softly at dusk/night
  const tubeGlowOpacityOfficial = 0.38 + (1 - effectiveBrightness) * 0.34;
  const tubeGlowOpacityCity = 0.26 + (1 - effectiveBrightness) * 0.28;

  // Dynamic 3D Light
  let lightColor = lerpHex('#9db4d8', '#fff6dc', nightToDay);
  if (twilight > 0.05) {
    lightColor = lerpHex(lightColor, '#ffb578', twilight * 0.75);
  }
  if (cloudWet > 0.1) {
    lightColor = lerpHex(lightColor, '#cbd5e1', cloudWet * 0.65);
  }
  const lightIntensity = 0.42 + effectiveBrightness * 0.38;
  const lightPosition: [number, number, number] = [
    1.35,
    Math.round(atm.sunAzimuthDeg),
    Math.round(atm.sunElevationDeg),
  ];

  // Top atmospheric horizon tint
  const skyHorizonTop = isDarkScene
    ? twilight > 0.25
      ? 'rgba(72, 46, 68, 0.38)'
      : 'rgba(10, 16, 28, 0.46)'
    : cloudWet > 0.3
    ? 'rgba(100, 116, 139, 0.26)'
    : 'rgba(56, 189, 248, 0.14)';

  return {
    containerBg: bg,
    backgroundColor: bg,
    parkFill,
    parkOutline,
    woodFill,
    waterFill,
    waterOutline,
    waterwayLine,
    roadMinorCasing,
    roadMinor,
    railwayBase,
    arterialGlowColor: isDarkScene ? '#f59e0b' : '#d97706',
    arterialGlowOpacity,
    arterialCoreColor: isDarkScene ? '#fbbf24' : '#f59e0b',
    arterialCoreOpacity,
    amberCorridorGlowOpacity,
    amberCorridorCoreOpacity,
    buildingsStopColors: [b0, b1, b2, b3, b4],
    buildingsOpacity: 0.9,
    districtTextColor: isDarkScene ? '#f1f5f9' : '#0f172a',
    districtHaloColor: isDarkScene ? '#090d12' : '#f8fafc',
    tubeGlowOpacityOfficial,
    tubeGlowOpacityCity,
    lightColor,
    lightIntensity,
    lightPosition,
    skyHorizonTop,
    skyHorizonBottom: 'rgba(0, 0, 0, 0)',
    isDarkScene,
  };
}
