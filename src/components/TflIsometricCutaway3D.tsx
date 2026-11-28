import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TubeLineStatus, TubeStation } from '../types/tfl';
import {
  getLineConfig,
  getStationColor,
  getStatusSeverity,
  normalizeLineName,
} from '../data/tflLineConfigs';
import {
  buildLineTunnelTopologies,
  getExplodedY,
  getStratumForLine,
  latLonToSceneXZ,
  RIVER_THAMES_COORDS,
  STRATA_LEVELS,
  StratumId,
} from '../data/tflCutawayTopology';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  Layers,
  MapPin,
  RotateCcw,
  TrainFront,
  X,
} from 'lucide-react';

export interface IsometricCutaway3DProps {
  stations: TubeStation[];
  lines: TubeLineStatus[];
  selectedStation: TubeStation | null;
  onSelectStation: (station: TubeStation | null) => void;
  selectedLineFilter: string;
  onSelectLineFilter: (line: string) => void;
  flyToStationTrigger: { station: TubeStation; seq: number } | null;
}

type SurfaceMode = 'glass' | 'solid' | 'hidden';
type CameraPreset = 'isometric' | 'cross-section' | 'top';

// Pre-allocated math helpers outside render/animation loop (Zero-GC rule)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createStreetGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#131d31';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle London green park zones (Hyde Park, Regent's Park, Hampstead / Victoria Park)
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.beginPath();
    ctx.ellipse(395, 392, 58, 30, -0.1, 0, Math.PI * 2); // Hyde Park
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(445, 290, 42, 28, 0.1, 0, Math.PI * 2); // Regent's Park
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(690, 295, 44, 24, 0.2, 0, Math.PI * 2); // Victoria Park
    ctx.fill();

    // Fine engineering grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= canvas.width; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    // Major Zone 1 ring & arterial axes
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(512, 384, 210, 145, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(512, 24);
    ctx.lineTo(512, canvas.height - 24);
    ctx.moveTo(24, 384);
    ctx.lineTo(canvas.width - 24, 384);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStrataWallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0.0, '#475569'); // Made ground / tarmac
    grad.addColorStop(0.14, '#7c5d41'); // Terrace gravel
    grad.addColorStop(0.45, '#594230'); // London Clay
    grad.addColorStop(0.75, '#3b332b'); // Lambeth Group
    grad.addColorStop(1.0, '#272936'); // Deep Chalk bedrock
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle sedimentary striations
    for (let y = 14; y < canvas.height; y += 10) {
      ctx.fillStyle = y % 20 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, canvas.width, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createProceduralTubeTrain(lineColorHex: string): THREE.Group {
  const group = new THREE.Group();

  // 1. Lead & body carriage chassis (TfL cream-white shell)
  const bodyGeo = new THREE.BoxGeometry(0.28, 0.22, 0.92);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.35,
    metalness: 0.2,
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  group.add(bodyMesh);

  // 2. Front nose cone & iconic red front fascia
  const noseGeo = new THREE.BoxGeometry(0.29, 0.19, 0.2);
  const noseMat = new THREE.MeshStandardMaterial({
    color: 0xe32017,
    roughness: 0.28,
    metalness: 0.3,
  });
  const noseMesh = new THREE.Mesh(noseGeo, noseMat);
  noseMesh.position.set(0, -0.01, 0.44);
  group.add(noseMesh);

  // 3. Official TfL line-color roof ribbon
  const stripeGeo = new THREE.BoxGeometry(0.295, 0.06, 0.88);
  const stripeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(lineColorHex),
    emissive: new THREE.Color(lineColorHex),
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.25,
  });
  const stripeMesh = new THREE.Mesh(stripeGeo, stripeMat);
  stripeMesh.position.set(0, 0.09, -0.02);
  group.add(stripeMesh);

  // 4. Warm glowing twin headlamps
  const lampGeo = new THREE.SphereGeometry(0.032, 8, 8);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const lampL = new THREE.Mesh(lampGeo, lampMat);
  lampL.position.set(-0.075, -0.02, 0.55);
  const lampR = new THREE.Mesh(lampGeo, lampMat);
  lampR.position.set(0.075, -0.02, 0.55);
  group.add(lampL, lampR);

  return group;
}

interface TunnelRuntimeItem {
  line: string;
  baseColor: THREE.Color;
  stratumId: StratumId;
  curve: THREE.CatmullRomCurve3;
  tubeMesh: THREE.Mesh;
  tubeMaterial: THREE.MeshStandardMaterial;
  trains: Array<{
    group: THREE.Group;
    progress: number;
    speed: number;
    direction: 1 | -1;
  }>;
}

interface ShaftRuntimeItem {
  station: TubeStation;
  x: number;
  z: number;
  deepestStratumId: StratumId;
  servedStrata: Array<{ stratumId: StratumId; line: string }>;
  group: THREE.Group;
  columnMesh: THREE.Mesh;
  beaconMesh: THREE.Mesh;
  beaconMat: THREE.MeshStandardMaterial;
  hitMesh: THREE.Mesh;
  collars: Array<{ mesh: THREE.Mesh; stratumId: StratumId; line: string }>;
}

export const IsometricCutaway3D: React.FC<IsometricCutaway3DProps> = ({
  stations,
  lines,
  selectedStation,
  onSelectStation,
  selectedLineFilter,
  onSelectLineFilter,
  flyToStationTrigger,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [explodePercent, setExplodePercent] = useState<number>(35);
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('glass');
  const [isDockOpen, setIsDockOpen] = useState<boolean>(true);
  const [hoveredStation, setHoveredStation] = useState<{
    name: string;
    status: string;
    x: number;
    y: number;
  } | null>(null);
  const [webglStatus, setWebglStatus] = useState<'ready' | 'lost' | 'unsupported'>('ready');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');

  // Mutable refs for React -> Three.js synchronization without rebuilding WebGL context
  const explodeTargetRef = useRef<number>(0.35);
  const surfaceModeRef = useRef<SurfaceMode>('glass');
  const selectedLineRef = useRef<string>(selectedLineFilter);
  const selectedStationNameRef = useRef<string | null>(selectedStation?.name || null);
  const onSelectStationRef = useRef(onSelectStation);
  const linesRef = useRef<TubeLineStatus[]>(lines);
  const stationsRef = useRef<TubeStation[]>(stations);

  const requestRenderRef = useRef<() => void>(() => {});
  const applyPresetRef = useRef<(preset: CameraPreset) => void>(() => {});
  const flyToStationRef = useRef<(station: TubeStation) => void>(() => {});
  const syncLiveTelemetryRef = useRef<() => void>(() => {});
  const rebuildStationsRef = useRef<() => void>(() => {});

  useEffect(() => {
    explodeTargetRef.current = explodePercent / 100;
    requestRenderRef.current();
  }, [explodePercent]);

  useEffect(() => {
    surfaceModeRef.current = surfaceMode;
    requestRenderRef.current();
  }, [surfaceMode]);

  useEffect(() => {
    selectedLineRef.current = selectedLineFilter;
    syncLiveTelemetryRef.current();
    requestRenderRef.current();
  }, [selectedLineFilter]);

  useEffect(() => {
    selectedStationNameRef.current = selectedStation?.name || null;
    requestRenderRef.current();
  }, [selectedStation]);

  useEffect(() => {
    onSelectStationRef.current = onSelectStation;
  }, [onSelectStation]);

  useEffect(() => {
    linesRef.current = lines;
    syncLiveTelemetryRef.current();
    requestRenderRef.current();
  }, [lines]);

  useEffect(() => {
    stationsRef.current = stations;
    rebuildStationsRef.current();
    syncLiveTelemetryRef.current();
    requestRenderRef.current();
  }, [stations]);

  useEffect(() => {
    if (flyToStationTrigger) {
      flyToStationRef.current(flyToStationTrigger.station);
    }
  }, [flyToStationTrigger]);

  // Available TfL lines sorted cleanly for the filter dock
  const availableLines = useMemo(() => {
    const names = new Set<string>([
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
    ]);
    lines.forEach((l) => {
      if (l.line) names.add(normalizeLineName(l.line));
    });
    return Array.from(names);
  }, [lines]);

  // Station status counts for top-left compact legend
  const statusCounts = useMemo(() => {
    return stations.reduce(
      (acc, st) => {
        const cat = getStationColor(st.status).category;
        acc[cat] = (acc[cat] || 0) + 1;
        return acc;
      },
      { green: 0, amber: 0, red: 0, grey: 0 }
    );
  }, [stations]);

  // Initialize Three.js WebGL scene once on mount
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglStatus('unsupported');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initialW = Math.max(container.clientWidth, 320);
    const initialH = Math.max(container.clientHeight, 480);
    renderer.setSize(initialW, initialH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1120);
    scene.fog = new THREE.FogExp2(0x0b1120, 0.0072);

    // Studio reflection environment map (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(40, initialW / initialH, 0.5, 260);
    camera.position.set(27, 24, 33);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.minDistance = 8;
    controls.maxDistance = 85;
    controls.minPolarAngle = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, -4.5, 0);
    controls.update();

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.9);
    hemiLight.position.set(0, 45, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    keyLight.position.set(24, 38, 22);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 5;
      keyLight.shadow.camera.far = 110;
      const d = 28;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
    rimLight.position.set(-28, 16, -26);
    scene.add(rimLight);

    // Procedural Textures
    const streetTex = createStreetGridTexture();
    streetTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const wallTex = createStrataWallTexture();
    wallTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const SLAB_W = 46;
    const SLAB_D = 34;

    // 1. Surface Street Slab & River Thames Group (Datum Y = 0)
    const surfaceGroup = new THREE.Group();
    scene.add(surfaceGroup);

    const surfaceSlabGeo = new THREE.BoxGeometry(SLAB_W, 0.36, SLAB_D);
    const surfaceSlabMat = new THREE.MeshStandardMaterial({
      map: streetTex,
      roughness: 0.65,
      metalness: 0.1,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const surfaceSlabMesh = new THREE.Mesh(surfaceSlabGeo, surfaceSlabMat);
    surfaceSlabMesh.position.set(0, -0.18, 0);
    surfaceSlabMesh.receiveShadow = !isSoftwareGl;
    surfaceGroup.add(surfaceSlabMesh);

    const surfaceFrameEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(SLAB_W, 0.36, SLAB_D));
    const surfaceFrameMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
    });
    const surfaceFrame = new THREE.LineSegments(surfaceFrameEdges, surfaceFrameMat);
    surfaceFrame.position.set(0, -0.18, 0);
    surfaceGroup.add(surfaceFrame);

    // River Thames curved water channel ribbon
    const thamesPoints = RIVER_THAMES_COORDS.map(([lat, lon]) => {
      const xz = latLonToSceneXZ(lat, lon);
      return new THREE.Vector3(xz.x, 0.06, xz.z);
    });
    const thamesCurve = new THREE.CatmullRomCurve3(thamesPoints, false, 'catmullrom', 0.45);
    const thamesTubeGeo = new THREE.TubeGeometry(thamesCurve, 110, 0.62, 8, false);
    thamesTubeGeo.scale(1, 0.16, 1);
    const thamesMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      emissive: 0x0369a1,
      emissiveIntensity: 0.35,
      roughness: 0.16,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      transparent: true,
      opacity: 0.9,
    });
    const thamesMesh = new THREE.Mesh(thamesTubeGeo, thamesMat);
    thamesMesh.position.y = 0.05;
    surfaceGroup.add(thamesMesh);

    // Subtle glowing Thames centerline
    const thamesLineGeo = new THREE.BufferGeometry().setFromPoints(thamesCurve.getPoints(120));
    const thamesLineMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.65,
    });
    const thamesHighlightLine = new THREE.Line(thamesLineGeo, thamesLineMat);
    thamesHighlightLine.position.y = 0.14;
    surfaceGroup.add(thamesHighlightLine);

    // 2. Cutaway Geological Earth Back-Walls (West -X & North -Z)
    const backWallLeftGeo = new THREE.PlaneGeometry(SLAB_D, 1);
    const backWallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      roughness: 0.92,
      metalness: 0.04,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    const backWallLeft = new THREE.Mesh(backWallLeftGeo, backWallMat);
    backWallLeft.rotation.y = Math.PI / 2;
    backWallLeft.position.set(-SLAB_W / 2, -5, 0);
    scene.add(backWallLeft);

    const backWallNorthGeo = new THREE.PlaneGeometry(SLAB_W, 1);
    const backWallNorth = new THREE.Mesh(backWallNorthGeo, backWallMat);
    backWallNorth.position.set(0, -5, -SLAB_D / 2);
    scene.add(backWallNorth);

    // Deep bedrock plinth beneath Crossrail
    const bedrockGeo = new THREE.BoxGeometry(SLAB_W, 0.5, SLAB_D);
    const bedrockMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.9,
      metalness: 0.15,
    });
    const bedrockMesh = new THREE.Mesh(bedrockGeo, bedrockMat);
    bedrockMesh.position.set(0, -11.5, 0);
    scene.add(bedrockMesh);

    // 3. Stratum Groups (Surface, Sub-surface, Upper Tube, Lower Tube, Crossrail)
    const stratumGroups = {} as Record<StratumId, THREE.Group>;
    const stratumFrameMeshes = {} as Record<StratumId, THREE.LineSegments>;

    STRATA_LEVELS.forEach((stratum) => {
      const grp = new THREE.Group();
      grp.position.y = getExplodedY(stratum.id, explodeTargetRef.current);
      scene.add(grp);
      stratumGroups[stratum.id] = grp;

      if (stratum.id !== 'surface') {
        const planeEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(SLAB_W, 0.04, SLAB_D));
        const frameMat = new THREE.LineBasicMaterial({
          color: new THREE.Color(stratum.color),
          transparent: true,
          opacity: 0.28,
        });
        const frameSegs = new THREE.LineSegments(planeEdges, frameMat);
        grp.add(frameSegs);
        stratumFrameMeshes[stratum.id] = frameSegs;

        // Subtle strata grid lines at each depth tier
        const gridHelper = new THREE.GridHelper(SLAB_W, 12, 0x334155, 0x1e293b);
        gridHelper.scale.z = SLAB_D / SLAB_W;
        const gMat = gridHelper.material;
        if (Array.isArray(gMat)) {
          gMat.forEach((m) => {
            m.transparent = true;
            m.opacity = 0.22;
          });
        } else {
          gMat.transparent = true;
          gMat.opacity = 0.22;
        }
        grp.add(gridHelper);
      }
    });

    // 4. Build 3D Tunnels & Animated Train Consists per Line Branch
    const tunnelRuntimeItems: TunnelRuntimeItem[] = [];
    const topologies = buildLineTunnelTopologies(stationsRef.current, linesRef.current);

    topologies.forEach((topo) => {
      const targetStratumGroup = stratumGroups[topo.stratum.id];
      const baseColor = new THREE.Color(topo.color);

      topo.branches.forEach((branch, branchIdx) => {
        const pts = branch.pointsXZ.map((p) => new THREE.Vector3(p.x, 0, p.z));
        if (pts.length < 2) return;

        const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.32);
        const tubeGeo = new THREE.TubeGeometry(
          curve,
          Math.max(48, pts.length * 10),
          0.145,
          10,
          false
        );
        const tubeMat = new THREE.MeshStandardMaterial({
          color: baseColor,
          emissive: baseColor,
          emissiveIntensity: 0.22,
          roughness: 0.34,
          metalness: 0.28,
          transparent: true,
          opacity: 0.96,
        });

        const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
        tubeMesh.castShadow = !isSoftwareGl;
        targetStratumGroup.add(tubeMesh);

        // Build 1-2 animated procedural Tube train consists per branch
        const trainCount = pts.length >= 6 ? 2 : 1;
        const trains: TunnelRuntimeItem['trains'] = [];
        for (let tIdx = 0; tIdx < trainCount; tIdx++) {
          const trainGroup = createProceduralTubeTrain(topo.color);
          targetStratumGroup.add(trainGroup);
          trains.push({
            group: trainGroup,
            progress: (tIdx / trainCount + branchIdx * 0.27) % 1,
            speed: 0.042 + (tIdx % 2) * 0.008,
            direction: tIdx % 2 === 0 ? 1 : -1,
          });
        }

        tunnelRuntimeItems.push({
          line: topo.line,
          baseColor,
          stratumId: topo.stratum.id,
          curve,
          tubeMesh,
          tubeMaterial: tubeMat,
          trains,
        });
      });
    });

    // 5. Dynamic Station Interchange Shafts Group + Selection Halo
    const shaftsGroup = new THREE.Group();
    scene.add(shaftsGroup);
    let shaftItems: ShaftRuntimeItem[] = [];
    let clickableHitMeshes: THREE.Mesh[] = [];

    const selectionHaloGeo = new THREE.TorusGeometry(0.68, 0.06, 12, 32);
    selectionHaloGeo.rotateX(Math.PI / 2);
    const selectionHaloMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.95,
    });
    const selectionHaloMesh = new THREE.Mesh(selectionHaloGeo, selectionHaloMat);
    selectionHaloMesh.visible = false;
    scene.add(selectionHaloMesh);

    // Shared shaft geometries to keep draw memory lean
    const sharedCapGeo = new THREE.CylinderGeometry(0.28, 0.32, 0.12, 16);
    const sharedCapMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.45,
    });
    const sharedBeaconGeo = new THREE.SphereGeometry(0.22, 14, 14);
    const sharedColGeo = new THREE.CylinderGeometry(0.085, 0.085, 1, 10);
    const sharedColMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.25,
      metalness: 0.6,
      transparent: true,
      opacity: 0.52,
    });
    const sharedCollarGeo = new THREE.TorusGeometry(0.24, 0.055, 8, 20);
    sharedCollarGeo.rotateX(Math.PI / 2);
    const sharedHitGeo = new THREE.CylinderGeometry(0.56, 0.56, 1, 8);
    const sharedHitMat = new THREE.MeshBasicMaterial({ visible: false });

    const rebuildStations = () => {
      // Remove previous shaft groups
      shaftItems.forEach((item) => {
        shaftsGroup.remove(item.group);
        item.beaconMat.dispose();
        item.collars.forEach((c) => (c.mesh.material as THREE.Material).dispose());
      });
      shaftItems = [];
      clickableHitMeshes = [];

      stationsRef.current.forEach((station) => {
        const { x, z } = latLonToSceneXZ(station.lat, station.lon);
        const servedStrata: Array<{ stratumId: StratumId; line: string }> = [];
        let deepestStratumId: StratumId = 'surface';
        let deepestOrder = 0;

        const orderWeight: Record<StratumId, number> = {
          surface: 0,
          subsurface: 1,
          upperTube: 2,
          lowerTube: 3,
          crossrail: 4,
        };

        (station.lines || []).forEach((lId) => {
          const norm = normalizeLineName(lId);
          const stratum = getStratumForLine(norm);
          servedStrata.push({ stratumId: stratum.id, line: norm });
          if (orderWeight[stratum.id] >= deepestOrder) {
            deepestOrder = orderWeight[stratum.id];
            deepestStratumId = stratum.id;
          }
        });

        const grp = new THREE.Group();
        grp.position.set(x, 0, z);

        // Surface roundel pedestal
        const capMesh = new THREE.Mesh(sharedCapGeo, sharedCapMat);
        capMesh.position.y = 0.08;
        grp.add(capMesh);

        // Status beacon dome
        const stColor = getStationColor(station.status);
        const beaconMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(stColor.fillColor),
          emissive: new THREE.Color(stColor.fillColor),
          emissiveIntensity: stColor.category === 'green' ? 0.35 : 0.75,
          roughness: 0.2,
          metalness: 0.3,
        });
        const beaconMesh = new THREE.Mesh(sharedBeaconGeo, beaconMat);
        beaconMesh.position.y = 0.28;
        grp.add(beaconMesh);

        // Vertical shaft column
        const columnMesh = new THREE.Mesh(sharedColGeo, sharedColMat);
        grp.add(columnMesh);

        // Colored depth collars per served line
        const collars: ShaftRuntimeItem['collars'] = [];
        servedStrata.forEach(({ stratumId, line }) => {
          const cfg = getLineConfig(line);
          const collarMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(cfg.color),
            emissive: new THREE.Color(cfg.color),
            emissiveIntensity: 0.35,
            roughness: 0.25,
            metalness: 0.4,
          });
          const collarMesh = new THREE.Mesh(sharedCollarGeo, collarMat);
          grp.add(collarMesh);
          collars.push({ mesh: collarMesh, stratumId, line });
        });

        // Invisible hit cylinder on raycast layer 1
        const hitMesh = new THREE.Mesh(sharedHitGeo, sharedHitMat);
        hitMesh.layers.set(1);
        hitMesh.userData.station = station;
        grp.add(hitMesh);
        clickableHitMeshes.push(hitMesh);

        shaftsGroup.add(grp);
        shaftItems.push({
          station,
          x,
          z,
          deepestStratumId,
          servedStrata,
          group: grp,
          columnMesh,
          beaconMesh,
          beaconMat,
          hitMesh,
          collars,
        });
      });
    };

    rebuildStations();
    rebuildStationsRef.current = rebuildStations;

    // 6. Sync Live Line Statuses & Line Filter Highlights
    const syncLiveTelemetry = () => {
      const lineStatusLookup = new Map<string, TubeLineStatus>();
      linesRef.current.forEach((l) => {
        lineStatusLookup.set(normalizeLineName(l.line), l);
      });
      const filterLine = selectedLineRef.current;

      tunnelRuntimeItems.forEach((item) => {
        const lineData = lineStatusLookup.get(item.line);
        const sev = getStatusSeverity(lineData?.status);
        const isLineMatch =
          filterLine === 'all' ||
          normalizeLineName(filterLine).toLowerCase() === item.line.toLowerCase();

        if (!isLineMatch) {
          item.tubeMaterial.opacity = 0.14;
          item.tubeMaterial.emissiveIntensity = 0.04;
          item.trains.forEach((t) => {
            t.group.visible = false;
          });
        } else {
          item.tubeMaterial.opacity = 0.96;
          if (sev === 'severe') {
            item.tubeMaterial.emissive.setHex(0xef4444);
            item.tubeMaterial.emissiveIntensity = 0.72;
          } else if (sev === 'minor') {
            item.tubeMaterial.emissive.setHex(0xf59e0b);
            item.tubeMaterial.emissiveIntensity = 0.48;
          } else if (sev === 'grey') {
            item.tubeMaterial.emissive.setHex(0x475569);
            item.tubeMaterial.emissiveIntensity = 0.08;
            item.tubeMaterial.opacity = 0.42;
          } else {
            item.tubeMaterial.emissive.copy(item.baseColor);
            item.tubeMaterial.emissiveIntensity = 0.24;
          }
          item.trains.forEach((t) => {
            t.group.visible = sev !== 'grey';
          });
        }
      });

      shaftItems.forEach((sItem) => {
        const stColor = getStationColor(sItem.station.status);
        const matchesLine =
          filterLine === 'all' ||
          (sItem.station.lines || []).some(
            (l) => normalizeLineName(l).toLowerCase() === normalizeLineName(filterLine).toLowerCase()
          );

        sItem.group.visible = matchesLine;
        sItem.beaconMat.color.set(stColor.fillColor);
        sItem.beaconMat.emissive.set(stColor.fillColor);
        sItem.beaconMat.emissiveIntensity = stColor.category === 'green' ? 0.35 : 0.8;
      });
    };

    syncLiveTelemetry();
    syncLiveTelemetryRef.current = syncLiveTelemetry;

    // Smooth camera preset / fly-to state (damped in loop, cancelled on OrbitControls 'start')
    let camAnimActive = false;
    const camGoalPos = new THREE.Vector3(27, 24, 33);
    const camGoalTarget = new THREE.Vector3(0, -4.5, 0);

    controls.addEventListener('start', () => {
      camAnimActive = false;
    });

    applyPresetRef.current = (preset: CameraPreset) => {
      const e = explodeTargetRef.current;
      const midY = getExplodedY('upperTube', e);
      if (preset === 'isometric') {
        camGoalPos.set(27, 24, 33);
        camGoalTarget.set(0, midY, 0);
      } else if (preset === 'cross-section') {
        camGoalPos.set(34, midY + 4.5, 14);
        camGoalTarget.set(0, midY, 0);
      } else {
        camGoalPos.set(0.01, 46, 8);
        camGoalTarget.set(0, midY, 0);
      }
      camAnimActive = true;
      requestRender();
    };

    flyToStationRef.current = (station: TubeStation) => {
      const { x, z } = latLonToSceneXZ(station.lat, station.lon);
      const midY = getExplodedY('subsurface', explodeTargetRef.current);
      camGoalTarget.set(x, midY, z);
      camGoalPos.set(x + 9.5, 9.5, z + 11.5);
      camAnimActive = true;
      requestRender();
    };

    // Raycaster on Layer 1 for Station Shaft Hover & Click
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNDC = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverTime = 0;

    const updatePointerNDC = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      return rect;
    };

    const handlePointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const handlePointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (moved > 6) return; // Ignore orbit drags

      updatePointerNDC(ev);
      raycaster.setFromCamera(pointerNDC, camera);
      const visibleHits = clickableHitMeshes.filter((m) => m.parent?.visible);
      const intersects = raycaster.intersectObjects(visibleHits, false);
      if (intersects.length > 0) {
        const hitStation = intersects[0].object.userData.station as TubeStation | undefined;
        if (hitStation) {
          onSelectStationRef.current(hitStation);
          flyToStationRef.current(hitStation);
        }
      }
    };

    const handlePointerMove = (ev: PointerEvent) => {
      const nowMs = performance.now();
      if (nowMs - lastHoverTime < 45) return;
      lastHoverTime = nowMs;

      const rect = updatePointerNDC(ev);
      raycaster.setFromCamera(pointerNDC, camera);
      const visibleHits = clickableHitMeshes.filter((m) => m.parent?.visible);
      const intersects = raycaster.intersectObjects(visibleHits, false);

      if (intersects.length > 0) {
        const st = intersects[0].object.userData.station as TubeStation | undefined;
        if (st) {
          renderer.domElement.style.cursor = 'pointer';
          setHoveredStation({
            name: st.name,
            status: st.status,
            x: ev.clientX - rect.left,
            y: ev.clientY - rect.top,
          });
          return;
        }
      }
      renderer.domElement.style.cursor = 'grab';
      setHoveredStation(null);
    };

    const handlePointerLeave = () => {
      setHoveredStation(null);
      renderer.domElement.style.cursor = 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);

    // WebGL Context Loss & Restoration Handling
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglStatus('lost');
    };
    const handleContextRestored = () => {
      setWebglStatus('ready');
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // ResizeObserver for container responsiveness
    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 480);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // Pre-warm shaders on hardware GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Animation & Pacing Loop
    let currentExplode = explodeTargetRef.current;
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function updateSceneState(delta: number, elapsed: number) {
      // 1. Damped Exploded Strata Separation
      currentExplode = THREE.MathUtils.damp(currentExplode, explodeTargetRef.current, 8.5, delta);

      let deepestY = -10;
      STRATA_LEVELS.forEach((stratum) => {
        const targetY = getExplodedY(stratum.id, currentExplode);
        stratumGroups[stratum.id].position.y = targetY;
        if (targetY < deepestY) deepestY = targetY;
      });

      // Stretch cutaway geological back-walls and bedrock plinth to match strata span
      const wallSpan = Math.abs(deepestY) + 1.4;
      backWallLeft.scale.y = wallSpan;
      backWallLeft.position.y = -wallSpan / 2 + 0.2;
      backWallNorth.scale.y = wallSpan;
      backWallNorth.position.y = -wallSpan / 2 + 0.2;
      bedrockMesh.position.y = deepestY - 1.35;

      // 2. Surface Crust Mode
      const sMode = surfaceModeRef.current;
      if (sMode === 'hidden') {
        surfaceSlabMesh.visible = false;
        surfaceFrame.visible = true;
        surfaceFrameMat.opacity = 0.65;
      } else if (sMode === 'solid') {
        surfaceSlabMesh.visible = true;
        surfaceSlabMat.transparent = false;
        surfaceSlabMat.opacity = 1.0;
        surfaceSlabMat.depthWrite = true;
        surfaceFrameMat.opacity = 0.4;
      } else {
        surfaceSlabMesh.visible = true;
        surfaceSlabMat.transparent = true;
        surfaceSlabMat.opacity = 0.28;
        surfaceSlabMat.depthWrite = false;
        surfaceFrameMat.opacity = 0.55;
      }

      // Subtle River Thames water shimmer
      thamesMat.emissiveIntensity = 0.3 + Math.sin(elapsed * 1.4) * 0.06;

      // 3. Update Vertical Station Shafts & Line Collars dynamically with currentExplode
      const selName = selectedStationNameRef.current?.toLowerCase() || null;
      let haloMatched = false;

      shaftItems.forEach((sItem) => {
        const bottomY = getExplodedY(sItem.deepestStratumId, currentExplode);
        const shaftHeight = Math.max(0.45, Math.abs(bottomY) + 0.2);
        sItem.columnMesh.scale.y = shaftHeight;
        sItem.columnMesh.position.y = bottomY / 2 + 0.05;

        const hitHeight = shaftHeight + 0.9;
        sItem.hitMesh.scale.y = hitHeight;
        sItem.hitMesh.position.y = bottomY / 2 + 0.2;

        sItem.collars.forEach((c) => {
          c.mesh.position.y = getExplodedY(c.stratumId, currentExplode);
        });

        if (selName && sItem.station.name.toLowerCase() === selName) {
          haloMatched = true;
          selectionHaloMesh.visible = true;
          selectionHaloMesh.position.set(sItem.x, 0.22, sItem.z);
          const pulseScale = 1 + Math.sin(elapsed * 4.0) * 0.12;
          selectionHaloMesh.scale.set(pulseScale, 1, pulseScale);
        }
      });

      if (!haloMatched) {
        selectionHaloMesh.visible = false;
      }

      // 4. Advance Train Consists along Tunnel Curves based on Live Line Status
      const lineStatusLookup = new Map<string, TubeLineStatus>();
      linesRef.current.forEach((l) => {
        lineStatusLookup.set(normalizeLineName(l.line), l);
      });

      tunnelRuntimeItems.forEach((tItem) => {
        const lineData = lineStatusLookup.get(tItem.line);
        const sev = getStatusSeverity(lineData?.status);
        const speedScale = prefersReducedMotion
          ? 0
          : sev === 'severe' || sev === 'grey'
          ? 0
          : sev === 'minor'
          ? 0.35
          : 1.0;

        if (sev === 'severe') {
          tItem.tubeMaterial.emissiveIntensity = 0.55 + Math.sin(elapsed * 4.5) * 0.25;
        } else if (sev === 'minor') {
          tItem.tubeMaterial.emissiveIntensity = 0.4 + Math.sin(elapsed * 2.4) * 0.14;
        }

        tItem.trains.forEach((train) => {
          if (!train.group.visible) return;
          if (speedScale > 0) {
            train.progress += delta * train.speed * speedScale * train.direction;
            if (train.progress > 1) {
              train.progress = 1;
              train.direction = -1;
            } else if (train.progress < 0) {
              train.progress = 0;
              train.direction = 1;
            }
          }
          const clampedT = THREE.MathUtils.clamp(train.progress, 0.005, 0.995);
          tItem.curve.getPointAt(clampedT, _vec3A);
          tItem.curve.getTangentAt(clampedT, _vec3B).multiplyScalar(train.direction);

          train.group.position.copy(_vec3A);
          _vec3C.copy(_vec3A).add(_vec3B);
          train.group.up.copy(_upVec);
          train.group.lookAt(_vec3C);
        });
      });

      // 5. Smooth Camera Fly-To & Presets
      if (camAnimActive) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, camGoalPos.x, 5.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, camGoalPos.y, 5.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, camGoalPos.z, 5.5, delta);

        controls.target.x = THREE.MathUtils.damp(controls.target.x, camGoalTarget.x, 5.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, camGoalTarget.y, 5.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, camGoalTarget.z, 5.5, delta);

        if (
          camera.position.distanceTo(camGoalPos) < 0.08 &&
          controls.target.distanceTo(camGoalTarget) < 0.08
        ) {
          camAnimActive = false;
        }
      }

      controls.update();
    }

    let requestRender = () => {};

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.elapsedTime;
      updateSceneState(delta, elapsed);
      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    requestRender = () => {
      // Continuous loop already handles rendering; kept for synchronous updates
    };
    requestRenderRef.current = requestRender;

    if (isSoftwareGl) {
      tick();
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      controls.dispose();
      streetTex.dispose();
      wallTex.dispose();
      envTarget.dispose();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material?.dispose();
          }
        }
      });

      renderer.dispose();
    };
  }, []);

  const handlePresetClick = (preset: CameraPreset) => {
    setCameraPreset(preset);
    applyPresetRef.current(preset);
  };

  return (
    <div className="relative w-full h-[640px] sm:h-[700px] bg-[#0B1120] overflow-hidden select-none">
      {/* Dedicated Isolated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Fallback when WebGL is lost or unsupported */}
      {webglStatus !== 'ready' && (
        <div className="absolute inset-0 z-30 bg-[#0B1120] text-slate-100 flex flex-col items-center justify-center p-6 text-center">
          <TrainFront className="w-10 h-10 text-blue-400 mb-3" />
          <h3 className="text-base font-bold">
            {webglStatus === 'lost'
              ? '3D Graphics Context Interrupted'
              : 'WebGL 3D Renderer Unavailable'}
          </h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm">
            Switch to Street Map in the header above or reload the view to restore interactive 3D rendering.
          </p>
        </div>
      )}

      {/* Hover Tooltip */}
      {hoveredStation && (
        <div
          className="pointer-events-none absolute z-20 px-2.5 py-1.5 rounded-lg bg-slate-900/95 border border-slate-700 text-xs text-slate-100 shadow-lg"
          style={{
            left: Math.min(hoveredStation.x + 14, 540),
            top: Math.max(hoveredStation.y - 36, 12),
          }}
        >
          <span className="font-semibold">{hoveredStation.name}</span>
          <span className="mx-1.5 text-slate-500">·</span>
          <span className="text-slate-300">{hoveredStation.status}</span>
        </div>
      )}

      {/* Top-Left Compact Depth & Status Legend (No backdrop-blur, no pulsing dots) */}
      <div className="absolute top-3.5 left-3.5 z-10 max-w-[235px] rounded-xl bg-slate-900/92 border border-slate-700/80 p-3 text-xs text-slate-100 shadow-xl">
        <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-slate-800">
          <span className="font-bold flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span>Cutaway Strata</span>
          </span>
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            {stations.length} shafts
          </span>
        </div>

        <div className="space-y-1 text-[11px]">
          {STRATA_LEVELS.map((st) => (
            <div key={st.id} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: st.color }}
                />
                <span className="text-slate-200 truncate">{st.label}</span>
              </div>
              <span className="font-mono tabular-nums text-slate-400 shrink-0">
                {st.depthMeters}m
              </span>
            </div>
          ))}
        </div>

        <div className="mt-2.5 pt-2 border-t border-slate-800 grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums">
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="text-slate-300">{statusCounts.green} Good</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            <span className="text-slate-300">{statusCounts.amber} Minor</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
            <span className="text-slate-300">{statusCounts.red} Severe</span>
          </div>
        </div>
      </div>

      {/* Top-Right Camera Preset Strip */}
      <div className="absolute top-3.5 right-3.5 z-10 flex items-center gap-1 p-1 rounded-xl bg-slate-900/92 border border-slate-700/80 shadow-xl text-xs">
        <button
          type="button"
          onClick={() => handlePresetClick('isometric')}
          className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            cameraPreset === 'isometric'
              ? 'bg-[#0019A8] text-white'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          Isometric
        </button>
        <button
          type="button"
          onClick={() => handlePresetClick('cross-section')}
          className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            cameraPreset === 'cross-section'
              ? 'bg-[#0019A8] text-white'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          Side Cut
        </button>
        <button
          type="button"
          onClick={() => handlePresetClick('top')}
          className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            cameraPreset === 'top'
              ? 'bg-[#0019A8] text-white'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          Top Plan
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectStation(null);
            onSelectLineFilter('all');
            setExplodePercent(35);
            handlePresetClick('isometric');
          }}
          className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
          title="Reset 3D cutaway view"
          aria-label="Reset 3D cutaway view"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Selected Station Shaft Detail Panel (Semantic DOM overlay) */}
      {selectedStation && (
        <div className="absolute top-16 right-3.5 z-10 w-[290px] sm:w-[320px] rounded-xl bg-slate-900/95 border border-slate-700 p-3.5 text-slate-100 shadow-2xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] text-sky-400 font-semibold">
                <MapPin className="w-3.5 h-3.5" />
                <span>Station Shaft Telemetry</span>
              </div>
              <h3 className="text-sm sm:text-base font-bold text-white mt-0.5">
                {selectedStation.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onSelectStation(null)}
              className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close station details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-2 flex items-center gap-2 text-xs">
            <span
              className="px-2 py-0.5 rounded font-semibold"
              style={{
                backgroundColor: `${getStationColor(selectedStation.status).fillColor}25`,
                color: getStationColor(selectedStation.status).fillColor,
                border: `1px solid ${getStationColor(selectedStation.status).fillColor}55`,
              }}
            >
              {selectedStation.status || 'Good Service'}
            </span>
            <span className="text-slate-400 font-mono tabular-nums text-[11px]">
              {(selectedStation.lines || []).length} lines served
            </span>
          </div>

          <div className="mt-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-400">
              Connected Line Strata
            </div>
            <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
              {(selectedStation.lines || []).map((lId) => {
                const norm = normalizeLineName(lId);
                const cfg = getLineConfig(norm);
                const stratum = getStratumForLine(norm);
                return (
                  <button
                    key={norm}
                    type="button"
                    onClick={() =>
                      onSelectLineFilter(selectedLineFilter === norm ? 'all' : norm)
                    }
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-800 text-xs transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: cfg.color }}
                      />
                      <span className="font-semibold text-slate-100 truncate">{norm}</span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                      {stratum.depthMeters}m
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedStation.reason && (
            <div className="mt-3 p-2.5 rounded-lg bg-rose-950/60 border border-rose-800/70 text-[11px] text-rose-200 leading-relaxed">
              {selectedStation.reason}
            </div>
          )}

          <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => flyToStationRef.current(selectedStation)}
              className="px-2.5 py-1.5 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Center Camera</span>
            </button>
            <span className="font-mono tabular-nums text-slate-400">
              {selectedStation.lat.toFixed(4)}, {selectedStation.lon.toFixed(4)}
            </span>
          </div>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(920px,95%)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setIsDockOpen(!isDockOpen)}
          className="px-3 py-1 rounded-t-lg bg-slate-900/95 border border-b-0 border-slate-700/80 text-[11px] font-semibold text-slate-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
        >
          {isDockOpen ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Hide Controls</span>
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Show Cutaway Controls</span>
            </>
          )}
        </button>

        {isDockOpen && (
          <div className="w-full rounded-xl bg-slate-900/95 border border-slate-700/80 p-3 shadow-2xl space-y-2.5 text-slate-100">
            {/* Row 1: Exploded Depth Slider + Surface Peel Mode */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-1 min-w-[220px]">
                <span className="text-xs font-semibold text-slate-200 whitespace-nowrap">
                  Exploded Depth
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={explodePercent}
                  onChange={(e) => setExplodePercent(Number(e.target.value))}
                  aria-label="Exploded depth separation"
                  className="flex-1 max-w-[220px] accent-sky-400 cursor-pointer"
                />
                <span className="text-xs font-mono tabular-nums text-sky-400 w-10 text-right">
                  {explodePercent}%
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-400 flex items-center gap-1 mr-1">
                  <Eye className="w-3.5 h-3.5" />
                  <span>Surface:</span>
                </span>
                {(['glass', 'solid', 'hidden'] as SurfaceMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSurfaceMode(mode)}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                      surfaceMode === mode
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {mode === 'glass' ? 'X-Ray' : mode === 'solid' ? 'Solid' : 'Grid'}
                  </button>
                ))}
              </div>
            </div>

            {/* Row 2: Line Filter Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => onSelectLineFilter('all')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedLineFilter === 'all'
                    ? 'bg-white text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                All Lines
              </button>
              {availableLines.map((lineName) => {
                const cfg = getLineConfig(lineName);
                const isSelected =
                  normalizeLineName(selectedLineFilter).toLowerCase() ===
                  lineName.toLowerCase();
                return (
                  <button
                    key={lineName}
                    type="button"
                    onClick={() =>
                      onSelectLineFilter(isSelected ? 'all' : lineName)
                    }
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-all cursor-pointer border ${
                      isSelected
                        ? 'border-white ring-1 ring-white/60 scale-[1.02]'
                        : 'border-slate-700/80 opacity-85 hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: isSelected ? cfg.color : '#1e293b',
                      color: isSelected ? cfg.textColor : '#e2e8f0',
                    }}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cfg.color }}
                    />
                    <span>{lineName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
