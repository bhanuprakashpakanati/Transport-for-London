import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type DataDrivenPropertyValueSpecification,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  Crosshair,
  Layers,
  MapPin,
  Moon,
  RotateCcw,
  Snowflake,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  TrainFront,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { TubeLineStatus, TubeStation } from '../types/tfl';
import { getLineConfig, getStationColor, getStatusSeverity, normalizeLineName } from '../data/tflLineConfigs';
import { getStratumForLine } from '../data/tflCutawayTopology';
import {
  buildAmberSurfaceCorridorsGeoJson,
  buildAnimatedStreamParticles,
  buildBlueRailStreams,
  buildDistrictLabelsGeoJson,
  buildLiveTransitGeoJson,
  type GeoFeature,
  type GeoFeatureCollection,
  type GeoLineGeometry,
  type GeoPointGeometry,
} from '../data/tflCityMapCorridors';
import {
  computeCityMapAtmospherePalette,
  resolveAtmosphereForLine,
  type CityMapAtmospherePalette,
  type LondonWeatherPayload,
  type SolarPhase,
  type WeatherConditionKind,
} from '../utils/londonAtmosphere';

export interface CityMap3DProps {
  stations: TubeStation[];
  lines?: TubeLineStatus[];
  selectedStation: TubeStation | null;
  onSelectStation: (station: TubeStation | null) => void;
  selectedLineFilter: string;
  onSelectLineFilter: (line: string) => void;
  flyToStationTrigger?: { station: TubeStation; seq: number } | null;
  refreshSignal?: string | null;
}

type ColorMode = 'screenshot' | 'official';

interface CameraPreset {
  id: string;
  label: string;
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}

const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'thames',
    label: 'Thames View',
    center: [-0.1145, 51.5128],
    zoom: 13.75,
    pitch: 62,
    bearing: -10,
  },
  {
    id: 'city',
    label: 'City & Bank',
    center: [-0.0885, 51.5125],
    zoom: 14.3,
    pitch: 60,
    bearing: 18,
  },
  {
    id: 'westend',
    label: 'West End',
    center: [-0.138, 51.511],
    zoom: 14.2,
    pitch: 58,
    bearing: -18,
  },
  {
    id: 'plan',
    label: 'Top Plan',
    center: [-0.118, 51.513],
    zoom: 12.85,
    pitch: 0,
    bearing: 0,
  },
];

const ALL_FILTER_LINES = [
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
  'Elizabeth line',
  'London Overground',
  'DLR',
];

const ROUNDEL_HUB_NAMES = new Set([
  'waterloo',
  'westminster',
  'embankment',
  'charing cross',
  'blackfriars',
  'bank',
  'oxford circus',
  "king's cross st. pancras",
  'old street',
  'angel',
  'barbican',
  'london bridge',
  'victoria',
  'baker street',
  'liverpool street',
  'paddington',
  'canary wharf',
]);

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGLRenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|ANGLE.*Google|llvmpipe|Software/i.test(renderer);
  } catch {
    return false;
  }
}

function createRoundelCanvasImage(isAlert: boolean): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { width: size, height: size, data: new Uint8Array(size * size * 4) };
  }

  const cx = size / 2;
  const cy = size / 2;

  // Outer shadow halo
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.fillStyle = isAlert ? 'rgba(239, 68, 68, 0.35)' : 'rgba(15, 23, 42, 0.72)';
  ctx.fill();

  // Outer ring
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.lineWidth = 6;
  ctx.strokeStyle = isAlert ? '#ef4444' : '#e2e8f0';
  ctx.stroke();

  // Inner dark disc cutout
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  // Signature horizontal TfL bar
  ctx.fillStyle = isAlert ? '#fef08a' : '#0b0f17';
  ctx.fillRect(7, cy - 5.5, size - 14, 11);

  ctx.strokeStyle = isAlert ? '#ef4444' : '#f8fafc';
  ctx.lineWidth = 2;
  ctx.strokeRect(7, cy - 5.5, size - 14, 11);

  const imgData = ctx.getImageData(0, 0, size, size);
  return {
    width: size,
    height: size,
    data: new Uint8Array(imgData.data.buffer),
  };
}

function buildStationsGeoJson(
  stations: TubeStation[],
  selectedStation: TubeStation | null
): {
  stationPoints: GeoFeatureCollection<GeoPointGeometry>;
  roundelHubs: GeoFeatureCollection<GeoPointGeometry>;
} {
  const stationFeatures: Array<GeoFeature<GeoPointGeometry>> = [];
  const roundelFeatures: Array<GeoFeature<GeoPointGeometry>> = [];

  for (const st of stations) {
    if (typeof st.lon !== 'number' || typeof st.lat !== 'number') continue;

    const statusInfo = getStationColor(st.status);
    const isDisrupted = statusInfo.category === 'amber' || statusInfo.category === 'red';
    const isMajorHub =
      (st.lines?.length || 0) >= 3 || ROUNDEL_HUB_NAMES.has(st.name.toLowerCase());
    const isSelected =
      Boolean(selectedStation) &&
      selectedStation!.name.toLowerCase() === st.name.toLowerCase();

    const normLines = (st.lines || []).map((l) => normalizeLineName(l));
    const linesKey = `|${normLines.join('|')}|`;
    const primaryLineColor =
      normLines.length > 0 ? getLineConfig(normLines[0]).color : '#f59e0b';

    // City Glow mode uses warm amber/lavender dots; Official TfL mode colors stations
    // using their primary TfL line hue (with bright silver ring for Northern & red/amber alerts).
    const glowNodeColor =
      statusInfo.category === 'red'
        ? '#ef4444'
        : statusInfo.category === 'amber'
        ? '#fbbf24'
        : isMajorHub
        ? '#c084fc'
        : '#f59e0b';

    const officialNodeColor =
      statusInfo.category === 'red'
        ? '#ef4444'
        : statusInfo.category === 'amber'
        ? '#fbbf24'
        : normLines.length === 1
        ? primaryLineColor === '#18181B'
          ? '#d4d4d8'
          : primaryLineColor
        : '#f8fafc';

    const featureProps = {
      name: st.name,
      status: st.status || 'Good Service',
      statusCategory: statusInfo.category,
      isDisrupted: isDisrupted ? 1 : 0,
      isMajorHub: isMajorHub ? 1 : 0,
      isSelected: isSelected ? 1 : 0,
      nodeColor: glowNodeColor,
      officialNodeColor,
      linesKey,
      lineCount: normLines.length,
    };

    const feature: GeoFeature<GeoPointGeometry> = {
      type: 'Feature',
      properties: featureProps,
      geometry: {
        type: 'Point',
        coordinates: [st.lon, st.lat],
      },
    };

    stationFeatures.push(feature);
    if (ROUNDEL_HUB_NAMES.has(st.name.toLowerCase())) {
      roundelFeatures.push(feature);
    }
  }

  return {
    stationPoints: { type: 'FeatureCollection', features: stationFeatures },
    roundelHubs: { type: 'FeatureCollection', features: roundelFeatures },
  };
}

function WeatherConditionIcon({
  condition,
  solarPhase,
}: {
  condition: WeatherConditionKind;
  solarPhase: SolarPhase;
}) {
  const isNight = solarPhase === 'night';
  switch (condition) {
    case 'storm':
      return <CloudLightning className="w-4 h-4 text-amber-300 shrink-0" />;
    case 'rain':
      return <CloudRain className="w-4 h-4 text-sky-300 shrink-0" />;
    case 'drizzle':
      return <CloudDrizzle className="w-4 h-4 text-sky-300 shrink-0" />;
    case 'snow':
      return <Snowflake className="w-4 h-4 text-cyan-200 shrink-0" />;
    case 'fog':
      return <CloudFog className="w-4 h-4 text-slate-300 shrink-0" />;
    case 'overcast':
      return <Cloud className="w-4 h-4 text-slate-300 shrink-0" />;
    case 'partly-cloudy':
      return isNight ? (
        <Moon className="w-4 h-4 text-indigo-200 shrink-0" />
      ) : (
        <CloudSun className="w-4 h-4 text-amber-300 shrink-0" />
      );
    case 'clear':
    default:
      return isNight ? (
        <Moon className="w-4 h-4 text-indigo-200 shrink-0" />
      ) : (
        <Sun className="w-4 h-4 text-amber-300 shrink-0" />
      );
  }
}

function buildCityMapStyle(
  initialLines: GeoFeatureCollection<GeoLineGeometry>,
  initialStations: GeoFeatureCollection<GeoPointGeometry>,
  initialRoundels: GeoFeatureCollection<GeoPointGeometry>,
  amberCorridors: GeoFeatureCollection<GeoLineGeometry>,
  blueTracks: GeoFeatureCollection<GeoLineGeometry>,
  initialBlueParticles: GeoFeatureCollection<GeoPointGeometry>,
  districtLabels: GeoFeatureCollection<GeoPointGeometry>,
  initialPalette: CityMapAtmospherePalette
): StyleSpecification {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    light: {
      anchor: 'viewport',
      color: initialPalette.lightColor,
      intensity: initialPalette.lightIntensity,
      position: initialPalette.lightPosition,
    },
    sources: {
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      },
      'amber-corridors': {
        type: 'geojson',
        data: amberCorridors,
      },
      'blue-rail-tracks': {
        type: 'geojson',
        data: blueTracks,
      },
      'blue-rail-particles': {
        type: 'geojson',
        data: initialBlueParticles,
      },
      'tfl-tube-lines': {
        type: 'geojson',
        data: initialLines,
      },
      'tfl-stations': {
        type: 'geojson',
        data: initialStations,
      },
      'tfl-roundel-hubs': {
        type: 'geojson',
        data: initialRoundels,
      },
      'district-labels': {
        type: 'geojson',
        data: districtLabels,
      },
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': initialPalette.backgroundColor,
        },
      },
      {
        id: 'landuse-park',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: [
          'in',
          ['get', 'class'],
          ['literal', ['park', 'cemetery', 'grass', 'recreation_ground', 'stadium', 'pitch']],
        ],
        paint: {
          'fill-color': initialPalette.parkFill,
          'fill-outline-color': initialPalette.parkOutline,
        },
      },
      {
        id: 'landcover-wood',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass', 'wetland']]],
        paint: {
          'fill-color': initialPalette.woodFill,
          'fill-opacity': 0.88,
        },
      },
      {
        id: 'water-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'fill-color': initialPalette.waterFill,
          'fill-outline-color': initialPalette.waterOutline,
        },
      },
      {
        id: 'waterway-line',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        paint: {
          'line-color': initialPalette.waterwayLine,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 15, 4],
        },
      },
      {
        id: 'roads-minor-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['!', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'rail', 'transit']]]],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': initialPalette.roadMinorCasing,
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.4, 15, 5],
        },
      },
      {
        id: 'roads-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'in',
          ['get', 'class'],
          ['literal', ['secondary', 'tertiary', 'minor', 'service', 'track', 'path']],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': initialPalette.roadMinor,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            11,
            ['match', ['get', 'class'], ['secondary', 'tertiary'], 1.2, 0.7],
            15,
            ['match', ['get', 'class'], ['secondary', 'tertiary'], 4.2, 2.4],
          ],
        },
      },
      {
        id: 'railways-base',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['rail', 'transit']]],
        paint: {
          'line-color': initialPalette.railwayBase,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 15, 2.8],
        },
      },
      // Vector arterial amber glow across streets & Thames bridges
      {
        id: 'roads-arterial-glow',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': initialPalette.arterialGlowColor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 14, 9, 16, 15],
          'line-blur': 3,
          'line-opacity': initialPalette.arterialGlowOpacity,
        },
      },
      {
        id: 'roads-arterial-core',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': initialPalette.arterialCoreColor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.3, 14, 2.7, 16, 4.6],
          'line-opacity': initialPalette.arterialCoreOpacity,
        },
      },
      // Curated glowing amber surface corridors
      {
        id: 'amber-corridors-glow',
        type: 'line',
        source: 'amber-corridors',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#f59e0b',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 5, 14, 10, 16, 16],
          'line-blur': 3.5,
          'line-opacity': initialPalette.amberCorridorGlowOpacity,
        },
      },
      {
        id: 'amber-corridors-core',
        type: 'line',
        source: 'amber-corridors',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#fbbf24',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.6, 14, 3.2, 16, 5.2],
          'line-opacity': initialPalette.amberCorridorCoreOpacity,
        },
      },
      // Real 3D extruded London buildings
      {
        id: 'buildings-3d',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 12,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'render_height'], 12],
            0,
            initialPalette.buildingsStopColors[0],
            16,
            initialPalette.buildingsStopColors[1],
            36,
            initialPalette.buildingsStopColors[2],
            70,
            initialPalette.buildingsStopColors[3],
            120,
            initialPalette.buildingsStopColors[4],
          ],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': initialPalette.buildingsOpacity,
        },
      },
      // Multi-lane blue rail corridors (Waterloo Terminal fan, Hungerford, Blackfriars, Cannon St)
      {
        id: 'blue-rail-tracks-glow',
        type: 'line',
        source: 'blue-rail-tracks',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#1d4ed8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 14, 5, 16, 8],
          'line-blur': 2,
          'line-opacity': 0.65,
        },
      },
      {
        id: 'blue-rail-tracks-core',
        type: 'line',
        source: 'blue-rail-tracks',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#2563eb',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 14, 1.5, 16, 2.4],
          'line-opacity': 0.88,
        },
      },
      {
        id: 'blue-rail-particles-glow',
        type: 'circle',
        source: 'blue-rail-particles',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 14, 4.2, 16, 6],
          'circle-color': '#3b82f6',
          'circle-blur': 0.65,
          'circle-opacity': 0.85,
        },
      },
      {
        id: 'blue-rail-particles-core',
        type: 'circle',
        source: 'blue-rail-particles',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1.1, 14, 2.1, 16, 3.2],
          'circle-color': ['case', ['==', ['get', 'bright'], 1], '#e0f2fe', '#93c5fd'],
          'circle-opacity': 0.96,
        },
      },
      // Underground tube lines (official TfL colors by default, or City Glow lavender/amber)
      {
        id: 'tfl-tube-glow',
        type: 'line',
        source: 'tfl-tube-lines',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': ['get', 'officialGlowColor'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 5.2, 14, 10.5, 16, 16],
          'line-offset': [
            'interpolate',
            ['linear'],
            ['zoom'],
            11,
            ['*', ['get', 'lineOffset'], 0.45],
            14,
            ['*', ['get', 'lineOffset'], 1.15],
            16,
            ['*', ['get', 'lineOffset'], 1.9],
          ],
          'line-blur': 1.8,
          'line-opacity': initialPalette.tubeGlowOpacityOfficial,
        },
      },
      {
        id: 'tfl-tube-core',
        type: 'line',
        source: 'tfl-tube-lines',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': ['get', 'officialColor'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.0, 14, 3.6, 16, 5.6],
          'line-offset': [
            'interpolate',
            ['linear'],
            ['zoom'],
            11,
            ['*', ['get', 'lineOffset'], 0.45],
            14,
            ['*', ['get', 'lineOffset'], 1.15],
            16,
            ['*', ['get', 'lineOffset'], 1.9],
          ],
          'line-opacity': 0.98,
        },
      },
      // Station marker glow halos
      {
        id: 'tfl-station-halo',
        type: 'circle',
        source: 'tfl-stations',
        paint: {
          'circle-radius': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            16,
            ['==', ['get', 'isDisrupted'], 1],
            12,
            ['==', ['get', 'isMajorHub'], 1],
            10,
            7,
          ],
          'circle-color': ['get', 'officialNodeColor'],
          'circle-blur': 0.75,
          'circle-opacity': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            0.78,
            ['==', ['get', 'isDisrupted'], 1],
            0.55,
            0.38,
          ],
        },
      },
      {
        id: 'tfl-station-dots',
        type: 'circle',
        source: 'tfl-stations',
        paint: {
          'circle-radius': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            7,
            ['==', ['get', 'isMajorHub'], 1],
            4.8,
            3.3,
          ],
          'circle-color': ['get', 'officialNodeColor'],
          'circle-stroke-color': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            '#ffffff',
            '#0b1017',
          ],
          'circle-stroke-width': ['case', ['==', ['get', 'isSelected'], 1], 2.2, 1.1],
          'circle-opacity': 0.98,
        },
      },
      // Official TfL Roundels at key Zone 1 & Docklands interchanges
      {
        id: 'tfl-roundel-symbols',
        type: 'symbol',
        source: 'tfl-roundel-hubs',
        layout: {
          'icon-image': ['case', ['==', ['get', 'isDisrupted'], 1], 'tfl-roundel-alert', 'tfl-roundel'],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.28, 14, 0.44, 16, 0.6],
          'icon-allow-overlap': false,
          'icon-padding': 4,
        },
      },
      // Crisp uppercase Central London district & neighborhood labels
      {
        id: 'district-labels-layer',
        type: 'symbol',
        source: 'district-labels',
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            11,
            ['case', ['==', ['get', 'rank'], 1], 10, 8.5],
            14,
            ['case', ['==', ['get', 'rank'], 1], 12.5, 10.5],
            16,
            ['case', ['==', ['get', 'rank'], 1], 15, 13],
          ],
          'text-letter-spacing': 0.08,
          'text-allow-overlap': false,
          'text-padding': 10,
        },
        paint: {
          'text-color': initialPalette.districtTextColor,
          'text-halo-color': initialPalette.districtHaloColor,
          'text-halo-width': 1.8,
          'text-halo-blur': 0.6,
        },
      },
    ],
  };
}

export const CityMap3D: React.FC<CityMap3DProps> = ({
  stations,
  lines = [],
  selectedStation,
  onSelectStation,
  selectedLineFilter,
  onSelectLineFilter,
  flyToStationTrigger,
  refreshSignal,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const weatherCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const mapReadyRef = useRef<boolean>(false);
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef<number>(0);
  const lastWeatherFetchAtRef = useRef<number>(0);

  // Latest callbacks & datasets inside refs so MapLibre event listeners always read fresh state
  const stationsRef = useRef<TubeStation[]>(stations);
  stationsRef.current = stations;
  const onSelectStationRef = useRef(onSelectStation);
  onSelectStationRef.current = onSelectStation;

  const [colorMode, setColorMode] = useState<ColorMode>('official');
  const [showBuildings, setShowBuildings] = useState<boolean>(true);
  const [showBlueStreams, setShowBlueStreams] = useState<boolean>(true);
  const [dockExpanded, setDockExpanded] = useState<boolean>(false);
  const [activePresetId, setActivePresetId] = useState<string>('thames');
  const [mapLoaded, setMapLoaded] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [weatherData, setWeatherData] = useState<LondonWeatherPayload | null>(null);
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    station: TubeStation;
  } | null>(null);

  const isSoftwareRenderer = useMemo(() => detectSoftwareWebGL(), []);
  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  // Automatically detect live London climate & daily sunrise/sunset continuously,
  // on tab focus/wake, and whenever parent live telemetry refreshes
  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    const loadWeather = async (force = false) => {
      const nowMs = Date.now();
      if (
        !force &&
        lastWeatherFetchAtRef.current > 0 &&
        nowMs - lastWeatherFetchAtRef.current < 120_000
      ) {
        if (active) setNowDate(new Date());
        return;
      }
      lastWeatherFetchAtRef.current = nowMs;
      try {
        const res = await fetch('/api/tfl/weather', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload = (await res.json()) as LondonWeatherPayload;
        if (active && payload && payload.zones) {
          setWeatherData(payload);
          setNowDate(new Date());
        }
      } catch {
        // Astronomical solar curve keeps working seamlessly if offline/aborted
      }
    };

    void loadWeather(false);

    const weatherInterval = window.setInterval(() => {
      void loadWeather(true);
    }, 180_000);

    const clockInterval = window.setInterval(() => {
      if (active) setNowDate(new Date());
    }, 30_000);

    const handleWakeOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadWeather(false);
    };

    document.addEventListener('visibilitychange', handleWakeOrFocus);
    window.addEventListener('focus', handleWakeOrFocus);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(weatherInterval);
      window.clearInterval(clockInterval);
      document.removeEventListener('visibilitychange', handleWakeOrFocus);
      window.removeEventListener('focus', handleWakeOrFocus);
    };
  }, [refreshSignal]);

  const atmosphere = useMemo(
    () => resolveAtmosphereForLine(weatherData, selectedLineFilter, nowDate),
    [weatherData, selectedLineFilter, nowDate]
  );
  const palette = useMemo(() => computeCityMapAtmospherePalette(atmosphere), [atmosphere]);

  const amberCorridors = useMemo(() => buildAmberSurfaceCorridorsGeoJson(), []);
  const blueRailStreams = useMemo(() => buildBlueRailStreams(), []);
  const districtLabels = useMemo(() => buildDistrictLabelsGeoJson(), []);

  const { linesCollection } = useMemo(
    () => buildLiveTransitGeoJson(stations, lines),
    [stations, lines]
  );

  const { stationPoints, roundelHubs } = useMemo(
    () => buildStationsGeoJson(stations, selectedStation),
    [stations, selectedStation]
  );

  const networkStats = useMemo(() => {
    let disruptedLines = 0;
    let severeLines = 0;
    for (const l of lines) {
      const sev = getStatusSeverity(l.status);
      if (sev === 'minor') disruptedLines += 1;
      if (sev === 'severe') {
        disruptedLines += 1;
        severeLines += 1;
      }
    }
    return {
      totalLines: lines.length || 11,
      disruptedLines,
      severeLines,
    };
  }, [lines]);

  // Initialize MapLibre 3D WebGL City Map once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const initialParticles = buildAnimatedStreamParticles(
      blueRailStreams.streamPaths,
      0,
      isSoftwareRenderer ? 10 : 16
    );

    const style = buildCityMapStyle(
      linesCollection,
      stationPoints,
      roundelHubs,
      amberCorridors,
      blueRailStreams.tracksGeoJson,
      initialParticles,
      districtLabels,
      palette
    );

    if (typeof maplibreWorkerUrl === 'string' && maplibreWorkerUrl.length > 0) {
      setWorkerUrl(maplibreWorkerUrl);
    }

    const map = new MapLibreMap({
      container,
      style,
      center: CAMERA_PRESETS[0].center,
      zoom: CAMERA_PRESETS[0].zoom,
      pitch: CAMERA_PRESETS[0].pitch,
      bearing: CAMERA_PRESETS[0].bearing,
      minZoom: 10.5,
      maxZoom: 18.2,
      maxPitch: 75,
      attributionControl: false,
    });

    mapRef.current = map;

    const canvas = map.getCanvas();
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    map.on('load', () => {
      mapReadyRef.current = true;

      if (!map.hasImage('tfl-roundel')) {
        map.addImage('tfl-roundel', createRoundelCanvasImage(false), { pixelRatio: 2 });
      }
      if (!map.hasImage('tfl-roundel-alert')) {
        map.addImage('tfl-roundel-alert', createRoundelCanvasImage(true), { pixelRatio: 2 });
      }

      setMapLoaded(true);
    });

    // Hover & click interactions on stations + roundel hubs
    const interactiveLayers = ['tfl-station-dots', 'tfl-roundel-symbols'];

    const onMouseMove = (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      const name = String(feature?.properties?.name || '');
      if (!name) return;
      const found = stationsRef.current.find(
        (s) => s.name.toLowerCase() === name.toLowerCase()
      );
      if (found) {
        map.getCanvas().style.cursor = 'pointer';
        setHoverInfo({
          x: e.point.x,
          y: e.point.y,
          station: found,
        });
      }
    };

    const onMouseLeave = () => {
      map.getCanvas().style.cursor = '';
      setHoverInfo(null);
    };

    const onStationClick = (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      const name = String(feature?.properties?.name || '');
      if (!name) return;
      const found = stationsRef.current.find(
        (s) => s.name.toLowerCase() === name.toLowerCase()
      );
      if (found) {
        onSelectStationRef.current(found);
      }
    };

    for (const layerId of interactiveLayers) {
      map.on('mousemove', layerId, onMouseMove);
      map.on('mouseleave', layerId, onMouseLeave);
      map.on('click', layerId, onStationClick);
    }

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      mapReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // Initial style is hydrated below by reactive effects whenever state changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep live GeoJSON data sources synced without recreating the WebGL context
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const linesSrc = map.getSource('tfl-tube-lines') as GeoJSONSource | undefined;
    linesSrc?.setData(linesCollection as never);
  }, [linesCollection, mapLoaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const stationsSrc = map.getSource('tfl-stations') as GeoJSONSource | undefined;
    const roundelsSrc = map.getSource('tfl-roundel-hubs') as GeoJSONSource | undefined;
    stationsSrc?.setData(stationPoints as never);
    roundelsSrc?.setData(roundelHubs as never);
  }, [stationPoints, roundelHubs, mapLoaded]);

  // Apply Color Mode (Official TfL Colors vs City Glow) & Line Filters dynamically
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    const isOfficial = colorMode === 'official';
    const glowProp = isOfficial ? 'officialGlowColor' : 'glowColor';
    const coreProp = isOfficial ? 'officialColor' : 'coreColor';
    const nodeProp = isOfficial ? 'officialNodeColor' : 'nodeColor';

    const offsetExpr: DataDrivenPropertyValueSpecification<number> = isOfficial
      ? [
          'interpolate',
          ['linear'],
          ['zoom'],
          11,
          ['*', ['get', 'lineOffset'], 0.45],
          14,
          ['*', ['get', 'lineOffset'], 1.15],
          16,
          ['*', ['get', 'lineOffset'], 1.9],
        ]
      : 0;

    if (map.getLayer('tfl-tube-glow')) {
      map.setPaintProperty('tfl-tube-glow', 'line-color', ['get', glowProp]);
      map.setPaintProperty('tfl-tube-glow', 'line-blur', isOfficial ? 1.8 : 3);
      map.setPaintProperty('tfl-tube-glow', 'line-offset', offsetExpr);
    }
    if (map.getLayer('tfl-tube-core')) {
      map.setPaintProperty('tfl-tube-core', 'line-color', ['get', coreProp]);
      map.setPaintProperty('tfl-tube-core', 'line-opacity', isOfficial ? 0.98 : 0.94);
      map.setPaintProperty('tfl-tube-core', 'line-offset', offsetExpr);
    }
    if (map.getLayer('tfl-station-halo')) {
      map.setPaintProperty('tfl-station-halo', 'circle-color', ['get', nodeProp]);
    }
    if (map.getLayer('tfl-station-dots')) {
      map.setPaintProperty('tfl-station-dots', 'circle-color', ['get', nodeProp]);
    }

    if (selectedLineFilter === 'all') {
      map.setFilter('tfl-tube-glow', null);
      map.setFilter('tfl-tube-core', null);
      map.setFilter('tfl-station-halo', null);
      map.setFilter('tfl-station-dots', null);
      map.setFilter('tfl-roundel-symbols', null);
    } else {
      const targetLine = normalizeLineName(selectedLineFilter);
      const token = `|${targetLine}|`;
      map.setFilter('tfl-tube-glow', ['==', ['get', 'line'], targetLine]);
      map.setFilter('tfl-tube-core', ['==', ['get', 'line'], targetLine]);
      map.setFilter('tfl-station-halo', ['in', token, ['get', 'linesKey']]);
      map.setFilter('tfl-station-dots', ['in', token, ['get', 'linesKey']]);
      map.setFilter('tfl-roundel-symbols', ['in', token, ['get', 'linesKey']]);
    }
  }, [colorMode, selectedLineFilter, mapLoaded]);

  // Apply live London time-of-day & corridor weather palette to 3D city layers and directional sun light
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    map.setLight({
      anchor: 'viewport',
      color: palette.lightColor,
      intensity: palette.lightIntensity,
      position: palette.lightPosition,
    });

    if (map.getLayer('background')) {
      map.setPaintProperty('background', 'background-color', palette.backgroundColor);
    }
    if (map.getLayer('landuse-park')) {
      map.setPaintProperty('landuse-park', 'fill-color', palette.parkFill);
      map.setPaintProperty('landuse-park', 'fill-outline-color', palette.parkOutline);
    }
    if (map.getLayer('landcover-wood')) {
      map.setPaintProperty('landcover-wood', 'fill-color', palette.woodFill);
    }
    if (map.getLayer('water-fill')) {
      map.setPaintProperty('water-fill', 'fill-color', palette.waterFill);
      map.setPaintProperty('water-fill', 'fill-outline-color', palette.waterOutline);
    }
    if (map.getLayer('waterway-line')) {
      map.setPaintProperty('waterway-line', 'line-color', palette.waterwayLine);
    }
    if (map.getLayer('roads-minor-casing')) {
      map.setPaintProperty('roads-minor-casing', 'line-color', palette.roadMinorCasing);
    }
    if (map.getLayer('roads-minor')) {
      map.setPaintProperty('roads-minor', 'line-color', palette.roadMinor);
    }
    if (map.getLayer('railways-base')) {
      map.setPaintProperty('railways-base', 'line-color', palette.railwayBase);
    }
    if (map.getLayer('roads-arterial-glow')) {
      map.setPaintProperty('roads-arterial-glow', 'line-color', palette.arterialGlowColor);
      map.setPaintProperty('roads-arterial-glow', 'line-opacity', palette.arterialGlowOpacity);
    }
    if (map.getLayer('roads-arterial-core')) {
      map.setPaintProperty('roads-arterial-core', 'line-color', palette.arterialCoreColor);
      map.setPaintProperty('roads-arterial-core', 'line-opacity', palette.arterialCoreOpacity);
    }
    if (map.getLayer('amber-corridors-glow')) {
      map.setPaintProperty('amber-corridors-glow', 'line-opacity', palette.amberCorridorGlowOpacity);
    }
    if (map.getLayer('amber-corridors-core')) {
      map.setPaintProperty('amber-corridors-core', 'line-opacity', palette.amberCorridorCoreOpacity);
    }
    if (map.getLayer('buildings-3d')) {
      map.setPaintProperty('buildings-3d', 'fill-extrusion-color', [
        'interpolate',
        ['linear'],
        ['coalesce', ['get', 'render_height'], 12],
        0,
        palette.buildingsStopColors[0],
        16,
        palette.buildingsStopColors[1],
        36,
        palette.buildingsStopColors[2],
        70,
        palette.buildingsStopColors[3],
        120,
        palette.buildingsStopColors[4],
      ]);
      map.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', palette.buildingsOpacity);
    }
    if (map.getLayer('district-labels-layer')) {
      map.setPaintProperty('district-labels-layer', 'text-color', palette.districtTextColor);
      map.setPaintProperty('district-labels-layer', 'text-halo-color', palette.districtHaloColor);
    }
    if (map.getLayer('tfl-tube-glow')) {
      map.setPaintProperty(
        'tfl-tube-glow',
        'line-opacity',
        colorMode === 'official'
          ? palette.tubeGlowOpacityOfficial
          : palette.tubeGlowOpacityCity
      );
    }
  }, [palette, colorMode, mapLoaded]);

  // Live London atmospheric weather particles canvas (rain, drizzle, storm, snow, fog)
  useEffect(() => {
    const canvas = weatherCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cond = atmosphere.condition;
    const hasParticles =
      cond === 'drizzle' ||
      cond === 'rain' ||
      cond === 'storm' ||
      cond === 'snow' ||
      cond === 'fog';

    let width = canvas.clientWidth || 800;
    let height = canvas.clientHeight || 640;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = parent.clientWidth || 800;
      height = parent.clientHeight || 640;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    if (!hasParticles) {
      ctx.clearRect(0, 0, width, height);
      return;
    }

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => resize())
        : null;
    if (observer && canvas.parentElement) {
      observer.observe(canvas.parentElement);
    }

    const densityScale = isSoftwareRenderer ? 0.55 : 1;
    const count =
      cond === 'storm'
        ? Math.round(145 * densityScale)
        : cond === 'rain'
        ? Math.round(105 * densityScale)
        : cond === 'drizzle'
        ? Math.round(58 * densityScale)
        : cond === 'snow'
        ? Math.round(75 * densityScale)
        : Math.round(8 * densityScale);

    const windDrift = Math.min(2.6, Math.max(0.3, atmosphere.windSpeedKmh / 16));
    const particles = Array.from({ length: count }, (_, i) => ({
      x: ((i * 97) % 997) / 997 * width,
      y: ((i * 53) % 991) / 991 * height,
      len:
        cond === 'storm'
          ? 14 + (i % 10)
          : cond === 'rain'
          ? 11 + (i % 8)
          : cond === 'drizzle'
          ? 6 + (i % 5)
          : cond === 'snow'
          ? 1.6 + (i % 3) * 0.8
          : 120 + (i % 5) * 45,
      speed:
        cond === 'storm'
          ? 10.5 + (i % 5)
          : cond === 'rain'
          ? 8.0 + (i % 4)
          : cond === 'drizzle'
          ? 4.6 + (i % 3)
          : cond === 'snow'
          ? 0.9 + (i % 4) * 0.35
          : 0.25 + (i % 3) * 0.12,
      alpha:
        cond === 'fog'
          ? 0.08 + (i % 3) * 0.03
          : cond === 'drizzle'
          ? 0.24 + (i % 3) * 0.06
          : 0.32 + (i % 4) * 0.08,
    }));

    const drawFrame = (advance: boolean) => {
      ctx.clearRect(0, 0, width, height);
      const isDark = palette.isDarkScene;

      if (cond === 'fog') {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          if (advance) {
            p.x = (p.x + p.speed) % (width + p.len);
          }
          const grad = ctx.createRadialGradient(p.x, p.y, 12, p.x, p.y, p.len);
          const fogRgb = isDark ? '148, 163, 184' : '226, 232, 240';
          grad.addColorStop(0, `rgba(${fogRgb}, ${p.alpha})`);
          grad.addColorStop(1, `rgba(${fogRgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.len, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }

      if (cond === 'snow') {
        ctx.fillStyle = isDark ? 'rgba(226, 242, 255, 0.72)' : 'rgba(255, 255, 255, 0.82)';
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          if (advance) {
            p.y += p.speed;
            p.x += Math.sin(p.y * 0.025 + i) * 0.45 + windDrift * 0.22;
            if (p.y > height + 8) {
              p.y = -8;
              p.x = (p.x + width) % width;
            }
            if (p.x > width + 8) p.x = -8;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.len, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }

      // Rain / Drizzle / Storm streaks
      ctx.lineWidth = cond === 'storm' ? 1.3 : 1;
      ctx.lineCap = 'round';
      ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.36)' : 'rgba(71, 118, 168, 0.38)';
      ctx.beginPath();
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (advance) {
          p.y += p.speed;
          p.x += windDrift;
          if (p.y > height + 20) {
            p.y = -20;
            p.x = (p.x + width * 0.37) % width;
          }
          if (p.x > width + 20) p.x = -20;
        }
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + windDrift * 1.4, p.y + p.len);
      }
      ctx.stroke();
    };

    if (prefersReducedMotion) {
      drawFrame(false);
      return () => observer?.disconnect();
    }

    let weatherRafId: number | null = null;
    let lastTs = 0;
    const intervalMs = isSoftwareRenderer ? 66 : 33;

    const step = (ts: number) => {
      if (ts - lastTs >= intervalMs) {
        lastTs = ts;
        drawFrame(true);
      }
      weatherRafId = requestAnimationFrame(step);
    };

    weatherRafId = requestAnimationFrame(step);

    return () => {
      if (weatherRafId !== null) cancelAnimationFrame(weatherRafId);
      observer?.disconnect();
    };
  }, [
    atmosphere.condition,
    atmosphere.windSpeedKmh,
    palette.isDarkScene,
    prefersReducedMotion,
    isSoftwareRenderer,
  ]);

  // Toggle 3D Buildings visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    if (map.getLayer('buildings-3d')) {
      map.setLayoutProperty('buildings-3d', 'visibility', showBuildings ? 'visible' : 'none');
    }
  }, [showBuildings, mapLoaded]);

  // Toggle Blue Rail Streams visibility & paced RAF animation
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    const vis = showBlueStreams ? 'visible' : 'none';
    for (const id of [
      'blue-rail-tracks-glow',
      'blue-rail-tracks-core',
      'blue-rail-particles-glow',
      'blue-rail-particles-core',
    ]) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', vis);
      }
    }

    if (!showBlueStreams || prefersReducedMotion) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    let lastStep = 0;
    const minIntervalMs = isSoftwareRenderer ? 110 : 52;
    const stepSpacing = isSoftwareRenderer ? 10 : 16;

    const tick = (ts: number) => {
      if (ts - lastStep >= minIntervalMs) {
        lastStep = ts;
        phaseRef.current = (phaseRef.current + 0.018) % 1;
        const src = map.getSource('blue-rail-particles') as GeoJSONSource | undefined;
        if (src) {
          src.setData(
            buildAnimatedStreamParticles(
              blueRailStreams.streamPaths,
              phaseRef.current,
              stepSpacing
            ) as never
          );
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [showBlueStreams, prefersReducedMotion, isSoftwareRenderer, blueRailStreams, mapLoaded]);

  // Fly camera cleanly when station is searched or selected via external trigger
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToStationTrigger) return;
    const st = flyToStationTrigger.station;
    if (typeof st.lon !== 'number' || typeof st.lat !== 'number') return;

    setActivePresetId('');
    map.flyTo({
      center: [st.lon, st.lat],
      zoom: 15.1,
      pitch: 60,
      bearing: -12,
      duration: 1150,
      essential: true,
    });
  }, [flyToStationTrigger]);

  const applyCameraPreset = (preset: CameraPreset) => {
    const map = mapRef.current;
    if (!map) return;
    setActivePresetId(preset.id);
    map.flyTo({
      center: preset.center,
      zoom: preset.zoom,
      pitch: preset.pitch,
      bearing: preset.bearing,
      duration: 1000,
      essential: true,
    });
  };

  const handleResetView = () => applyCameraPreset(CAMERA_PRESETS[0]);
  const handleZoomIn = () => mapRef.current?.zoomIn({ duration: 280 });
  const handleZoomOut = () => mapRef.current?.zoomOut({ duration: 280 });

  const handleCenterOnSelected = () => {
    const map = mapRef.current;
    if (!map || !selectedStation) return;
    setActivePresetId('');
    map.flyTo({
      center: [selectedStation.lon, selectedStation.lat],
      zoom: 15.3,
      pitch: 62,
      bearing: -10,
      duration: 950,
      essential: true,
    });
  };

  const selectedColorInfo = selectedStation ? getStationColor(selectedStation.status) : null;

  return (
    <div
      className="relative w-full h-[640px] sm:h-[700px] overflow-hidden select-none transition-colors duration-700"
      style={{ backgroundColor: palette.containerBg }}
    >
      {/* MapLibre 3D WebGL Canvas */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Live London Solar Horizon & Sky Tint */}
      <div
        className="absolute inset-0 z-[1] pointer-events-none transition-opacity duration-700"
        style={{
          backgroundImage: `linear-gradient(to bottom, ${palette.skyHorizonTop} 0%, ${palette.skyHorizonBottom} 44%)`,
        }}
      />

      {/* Live Weather Particles Canvas (Rain / Drizzle / Storm / Snow / Fog) */}
      <canvas
        ref={weatherCanvasRef}
        aria-hidden="true"
        className="absolute inset-0 z-[2] w-full h-full pointer-events-none"
      />

      {/* Initial Tile/Style Loading Overlay */}
      {!mapLoaded && !contextLost && (
        <div
          className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center pointer-events-none"
          style={{
            backgroundColor: palette.containerBg,
            color: palette.isDarkScene ? '#f1f5f9' : '#0f172a',
          }}
        >
          <Building2 className="w-8 h-8 text-amber-400 mb-3" />
          <h3 className="font-bold text-base">Loading 3D London City Transit Map...</h3>
          <p
            className={`text-xs mt-1 max-w-xs ${
              palette.isDarkScene ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            Extruding Central London city blocks, River Thames geometry, and illuminated TfL corridors.
          </p>
        </div>
      )}

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-30 bg-[#0e1319]/95 flex flex-col items-center justify-center p-6 text-center text-slate-100">
          <AlertTriangle className="w-9 h-9 text-amber-400 mb-3" />
          <h3 className="font-bold text-base">WebGL 3D Context Interrupted</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm">
            The browser paused GPU acceleration for the 3D cityscape. Dismiss this notice or reset the view to resume rendering.
          </p>
          <button
            type="button"
            onClick={() => setContextLost(false)}
            className="mt-4 px-3 py-1.5 rounded-md bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
          >
            Dismiss Notice
          </button>
        </div>
      )}

      {/* Top-Left Compact Network HUD & Official Line Color Legend */}
      <div className="absolute top-3.5 left-3.5 z-10 max-w-[300px] rounded-xl bg-slate-950/92 border border-slate-700/80 shadow-2xl px-3.5 py-2.5 text-slate-100 pointer-events-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrainFront className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-[11px] font-bold tracking-wider uppercase text-slate-100">
              TfL 3D City Network
            </span>
          </div>
          <span
            className={`text-[10px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${
              networkStats.severeLines > 0
                ? 'bg-red-500/20 text-red-300 border-red-500/50'
                : networkStats.disruptedLines > 0
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
            }`}
          >
            {networkStats.disruptedLines > 0
              ? `${networkStats.disruptedLines} Delayed`
              : `${networkStats.totalLines} Good`}
          </span>
        </div>

        {colorMode === 'official' ? (
          <div className="mt-2 grid grid-cols-2 gap-x-2.5 gap-y-1 text-[10px] text-slate-200">
            {ALL_FILTER_LINES.map((lineName) => {
              const cfg = getLineConfig(lineName);
              const isSelected = selectedLineFilter === lineName;
              const shortLabel =
                lineName === 'Hammersmith & City'
                  ? 'Hammersmith'
                  : lineName === 'Waterloo & City'
                  ? 'Waterloo & C'
                  : lineName === 'London Overground'
                  ? 'Overground'
                  : lineName;
              return (
                <button
                  key={lineName}
                  type="button"
                  onClick={() => onSelectLineFilter(isSelected ? 'all' : lineName)}
                  title={`Click to filter ${lineName}`}
                  className={`flex items-center gap-1.5 text-left rounded px-1 py-0.5 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white/15 text-white font-bold'
                      : 'hover:bg-white/10 text-slate-300'
                  }`}
                >
                  <span
                    className="w-3.5 h-1.5 rounded-xs shrink-0 border border-white/25"
                    style={{ backgroundColor: cfg.color }}
                  />
                  <span className="truncate">{shortLabel}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-slate-300">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-xs bg-amber-400 shrink-0" />
              <span>Surface Arterials</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-xs bg-purple-400 shrink-0" />
              <span>Tube Corridors</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-xs bg-blue-400 shrink-0" />
              <span>Rail Streams</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-slate-200 bg-slate-950 shrink-0" />
              <span>TfL Roundel Hub</span>
            </div>
          </div>
        )}
      </div>

      {/* Top-Right Camera Presets & Zoom Controls */}
      <div className="absolute top-3.5 right-3.5 z-10 flex flex-col items-end gap-2 pointer-events-auto">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950/92 border border-slate-700/80 shadow-2xl flex-wrap justify-end">
          {CAMERA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyCameraPreset(preset)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activePresetId === preset.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={handleResetView}
            title="Reset 3D Thames View"
            aria-label="Reset 3D Thames View"
            className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-950/92 border border-slate-700/80 shadow-xl">
          <button
            type="button"
            onClick={handleZoomIn}
            title="Zoom In"
            aria-label="Zoom In"
            className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            title="Zoom Out"
            aria-label="Zoom Out"
            className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-slate-700/80 mx-0.5" />
          <span className="px-1.5 text-[10px] font-medium text-slate-400 flex items-center gap-1">
            <Compass className="w-3 h-3 text-amber-400" />
            <span>Right-drag to orbit</span>
          </span>
        </div>

        {/* Live London Solar Time & Corridor Weather HUD */}
        <div className="rounded-xl bg-slate-950/92 border border-slate-700/80 shadow-xl px-3 py-2 text-slate-100 max-w-[265px] w-full">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <WeatherConditionIcon
                condition={atmosphere.condition}
                solarPhase={atmosphere.solarPhase}
              />
              <span className="text-[11px] font-bold truncate">
                {atmosphere.conditionLabel}
              </span>
              {atmosphere.temperatureC !== null && (
                <span className="text-[11px] font-bold text-amber-300 tabular-nums shrink-0">
                  {Math.round(atmosphere.temperatureC)}°C
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-slate-200 tabular-nums shrink-0">
              {atmosphere.londonTimeLabel}
            </span>
          </div>

          <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-300">
            <span className="truncate font-medium text-slate-300">
              {atmosphere.solarPhaseLabel} · {atmosphere.cloudCoverPct}% cloud
              {atmosphere.precipitationMm >= 0.1 ? ` · ${atmosphere.precipitationMm}mm` : ''}
            </span>
          </div>

          <div className="mt-1 pt-1 border-t border-slate-800/90 flex items-center justify-between gap-2 text-[9px] text-slate-400">
            <span className="truncate">{atmosphere.zoneLabel}</span>
            <span className="inline-flex items-center gap-1.5 shrink-0 tabular-nums">
              <span className="inline-flex items-center gap-0.5">
                <Sunrise className="w-2.5 h-2.5 text-amber-400" />
                {atmosphere.sunriseLabel}
              </span>
              <span className="inline-flex items-center gap-0.5">
                <Sunset className="w-2.5 h-2.5 text-orange-400" />
                {atmosphere.sunsetLabel}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Selected Station Detail Card */}
      {selectedStation && selectedColorInfo && (
        <div className="absolute top-28 left-3.5 z-20 w-[290px] sm:w-[310px] rounded-xl bg-slate-950/95 border border-slate-700/90 shadow-2xl p-3.5 text-slate-100 pointer-events-auto">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <h3 className="text-sm font-bold truncate">{selectedStation.name}</h3>
              </div>
              <span
                className="mt-1.5 inline-block text-[10px] font-bold px-2 py-0.5 rounded border"
                style={{
                  backgroundColor: `${selectedColorInfo.fillColor}25`,
                  color:
                    selectedColorInfo.category === 'green'
                      ? '#6ee7b7'
                      : selectedColorInfo.category === 'amber'
                      ? '#fde047'
                      : selectedColorInfo.category === 'red'
                      ? '#fca5a5'
                      : '#cbd5e1',
                  borderColor: `${selectedColorInfo.fillColor}60`,
                }}
              >
                {selectedStation.status || 'Good Service'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCenterOnSelected}
                title="Center 3D camera on this station"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 transition-colors cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onSelectStation(null)}
                title="Close station panel"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-slate-800">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Connected Lines &amp; Depth Strata
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(selectedStation.lines || []).map((rawLine) => {
                const norm = normalizeLineName(rawLine);
                const cfg = getLineConfig(norm);
                const stratum = getStratumForLine(norm);
                return (
                  <button
                    key={norm}
                    type="button"
                    onClick={() =>
                      onSelectLineFilter(selectedLineFilter === norm ? 'all' : norm)
                    }
                    className="px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1.5 border border-white/15 cursor-pointer transition-opacity hover:opacity-90"
                    style={{ backgroundColor: cfg.color, color: cfg.textColor }}
                    title={`Click to filter ${norm} (${stratum.label})`}
                  >
                    <span>{norm}</span>
                    <span className="opacity-75 font-medium">{stratum.depthMeters}m</span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedStation.reason && (
            <div className="mt-2.5 p-2 rounded-lg bg-red-950/60 border border-red-800/60 text-[11px] leading-relaxed text-red-200">
              {selectedStation.reason}
            </div>
          )}
        </div>
      )}

      {/* Hover Tooltip */}
      {hoverInfo && (
        <div
          className="absolute z-30 pointer-events-none px-2.5 py-1.5 rounded-lg bg-slate-950/95 border border-slate-700 shadow-xl text-xs text-slate-100"
          style={{
            left: Math.min(hoverInfo.x + 14, 720),
            top: Math.max(hoverInfo.y - 44, 12),
          }}
        >
          <div className="font-bold text-slate-100">{hoverInfo.station.name}</div>
          <div className="text-[10px] text-slate-300 flex items-center gap-1.5 mt-0.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: getStationColor(hoverInfo.station.status).fillColor }}
            />
            <span>{hoverInfo.station.status || 'Good Service'}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">{hoverInfo.station.lines.length} lines</span>
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      <div className="absolute bottom-3.5 left-3.5 right-3.5 z-10 flex flex-col items-center pointer-events-none">
        <div className="w-full max-w-5xl rounded-xl bg-slate-950/92 border border-slate-700/80 shadow-2xl px-3 py-2 text-slate-100 pointer-events-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Color Mode + Scene Toggles */}
            <div className="flex items-center flex-wrap gap-1.5">
              <div className="flex items-center bg-slate-900 border border-slate-700/80 rounded-lg p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setColorMode('official')}
                  className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    colorMode === 'official'
                      ? 'bg-[#0019A8] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>TfL Line Colors</span>
                </button>
                <button
                  type="button"
                  onClick={() => setColorMode('screenshot')}
                  className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    colorMode === 'screenshot'
                      ? 'bg-purple-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>City Glow</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowBuildings((v) => !v)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  showBuildings
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                }`}
              >
                <Building2 className="w-3 h-3" />
                <span>3D Buildings</span>
              </button>

              <button
                type="button"
                onClick={() => setShowBlueStreams((v) => !v)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  showBlueStreams
                    ? 'bg-blue-500/20 border-blue-500/50 text-blue-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                }`}
              >
                <TrainFront className="w-3 h-3" />
                <span>Rail Flows</span>
              </button>
            </div>

            {/* Active Line Filter Summary + Expand Drawer Button */}
            <div className="flex items-center gap-2">
              {selectedLineFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => onSelectLineFilter('all')}
                  className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Filter: {selectedLineFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setDockExpanded((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{dockExpanded ? 'Hide Line Filters' : 'Filter Lines (14)'}</span>
                {dockExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {dockExpanded && (
            <div className="mt-2 pt-2 border-t border-slate-800 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSelectLineFilter('all')}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold border cursor-pointer transition-colors ${
                  selectedLineFilter === 'all'
                    ? 'bg-white text-slate-950 border-white'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                All Lines
              </button>
              {ALL_FILTER_LINES.map((lineName) => {
                const cfg = getLineConfig(lineName);
                const isSelected = selectedLineFilter === lineName;
                return (
                  <button
                    key={lineName}
                    type="button"
                    onClick={() => onSelectLineFilter(isSelected ? 'all' : lineName)}
                    className={`px-2 py-1 rounded-md text-[10px] font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                      isSelected
                        ? 'border-white ring-1 ring-white/80'
                        : 'border-slate-700/90 opacity-85 hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: isSelected ? cfg.color : '#0f172a',
                      color: isSelected ? cfg.textColor : '#e2e8f0',
                    }}
                  >
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: cfg.color }}
                    />
                    <span>{lineName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
