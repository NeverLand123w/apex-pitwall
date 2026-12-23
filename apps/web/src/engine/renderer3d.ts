import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { CAR_TUNING, type TyreCompound } from "@apex/shared";
import type { BuiltTrack, SampledPoint } from "./tracks/circuits";

const ASSET_PATHS = {
  HDR_SKY: "/assets/sky.hdr",
  CAR_GLB: "/assets/f1_car.glb",
  ASPHALT_COLOR: "/assets/asphalt/color.jpg",
  ASPHALT_NORMAL: "/assets/asphalt/normal.jpg",
  ASPHALT_ROUGHNESS: "/assets/asphalt/roughness.jpg",
  GRASS_COLOR: "/assets/grass/color.jpg",
  GRASS_NORMAL: "/assets/grass/normal.jpg",
  GRASS_ROUGHNESS: "/assets/grass/roughness.jpg",
} as const;

const GLB_CAR_EXTRA_YAW = Math.PI;

export type CameraMode = "CHASE" | "TCAM";

export interface RenderCar3DState {
  x: number;
  y: number;
  angle: number;
  speed: number;
  steerAngle: number;
  ersActive: boolean;
  braking: boolean;
  frontWingDamage?: number;
  chassisDamage?: number;
  compound?: TyreCompound;
}

export interface RenderRival3DState {
  id: string;
  name?: string;
  color: string;
  x: number;
  y: number;
  angle: number;
  speed: number;
  steerAngle: number;
  braking: boolean;
  damage?: number;
}

const COMPOUND_STRIPE_COLOR: Record<TyreCompound, string> = {
  SOFT: "#ef4444",
  MEDIUM: "#facc15",
  HARD: "#f4f4f5",
  WET: "#38bdf8",
};

function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function createRibbonGeometry(
  points: { x: number; y: number; nx: number; ny: number }[],
  halfWidthLeft: number,
  halfWidthRight: number,
  elevation: number,
  closed: boolean
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const totalPts = closed ? points.length + 1 : points.length;
  let distAcc = 0;

  for (let i = 0; i < totalPts; i++) {
    const p = points[i % points.length];
    if (i > 0) {
      const prev = points[(i - 1) % points.length];
      distAcc += Math.hypot(p.x - prev.x, p.y - prev.y);
    }

    const lx = p.x - p.nx * halfWidthLeft;
    const lz = p.y - p.ny * halfWidthLeft;
    const rx = p.x + p.nx * halfWidthRight;
    const rz = p.y + p.ny * halfWidthRight;

    positions.push(lx, elevation, lz);
    positions.push(rx, elevation, rz);

    const v = distAcc / 160;
    uvs.push(0, v);
    uvs.push(1, v);

    if (i < totalPts - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Organic billowing cloud-vapor texture for realistic rain spray & smoke */
function createCloudSprayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);

  const puffs = [
    { x: 64, y: 64, r: 44, a: 0.34 },
    { x: 50, y: 58, r: 34, a: 0.28 },
    { x: 78, y: 60, r: 32, a: 0.26 },
    { x: 62, y: 48, r: 30, a: 0.24 },
    { x: 66, y: 78, r: 32, a: 0.24 },
    { x: 44, y: 72, r: 24, a: 0.2 },
    { x: 84, y: 74, r: 24, a: 0.2 },
    { x: 54, y: 42, r: 22, a: 0.18 },
    { x: 76, y: 46, r: 22, a: 0.18 },
  ];

  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r);
    g.addColorStop(0.0, `rgba(240, 246, 255, ${p.a})`);
    g.addColorStop(0.55, `rgba(220, 232, 245, ${p.a * 0.45})`);
    g.addColorStop(1.0, "rgba(220, 232, 245, 0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Realistic alpha-cutout leafy tree texture (replaces cartoon 3D cones!) */
function createRealisticTreeTexture(isCypress: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 384);

  // Weathered dark bark trunk + branching limbs
  ctx.fillStyle = "#3f2e22";
  ctx.fillRect(118, 220, 20, 164);
  ctx.fillStyle = "#2b1f16";
  ctx.fillRect(118, 220, 7, 164);

  // Subtle upper branches
  ctx.strokeStyle = "#3a2a1e";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(128, 260);
  ctx.lineTo(95, 210);
  ctx.moveTo(128, 250);
  ctx.lineTo(162, 205);
  ctx.stroke();

  // Natural desaturated outdoor foliage clusters (dark shadow core -> earthy mid -> sunlit tips)
  const rand = seededRandom(isCypress ? 9012 : 4421);
  const layers = [
    { count: 160, colors: ["#1c2d1c", "#223621", "#263b24"] }, // deep shaded canopy
    { count: 180, colors: ["#2e472b", "#375232", "#3f5b37"] }, // natural earthy greens
    { count: 110, colors: ["#4e6b42", "#5c7a49", "#6b8550"] }, // sunlit outer leaves
  ];

  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l];
    for (let i = 0; i < layer.count; i++) {
      // Shape envelope: tall narrow cypress for Monza, broad organic oak/pine for Silverstone
      const v = rand(); // 0 = top, 1 = bottom of crown
      const y = 24 + v * 255;
      const envelope = isCypress
        ? Math.sin(v * Math.PI) * 56 + 12
        : Math.sin(Math.pow(v, 0.72) * Math.PI) * 94 + 10;

      const xOffset = (rand() - 0.5) * 2 * envelope;
      const x = 128 + xOffset - (l === 2 ? 8 : 0); // subtle sunlight shift from upper-left
      const r = 10 + rand() * 16;

      ctx.fillStyle = layer.colors[Math.floor(rand() * layer.colors.length)];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Realistic corrugated metal Armco guardrail & rubber tyre-barrier texture */
function createBarrierTexture(isTyreWall: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  if (isTyreWall) {
    // Stacked weathered black/red/white FIA tyre barrier wall
    ctx.fillStyle = "#1b1d21";
    ctx.fillRect(0, 0, 256, 128);
    for (let col = 0; col < 4; col++) {
      const isRed = col < 2;
      ctx.fillStyle = isRed ? "#9b2226" : "#b8bdc4";
      ctx.fillRect(col * 64 + 2, 10, 60, 108);
      // Horizontal rubber tyre stack grooves
      ctx.fillStyle = "rgba(0,0,0,0.38)";
      for (let row = 0; row < 4; row++) {
        ctx.fillRect(col * 64 + 2, 10 + row * 27, 60, 5);
      }
    }
  } else {
    // Weathered galvanized steel Armco rail
    ctx.fillStyle = "#7c838d";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#949ba5";
    ctx.fillRect(0, 18, 256, 26);
    ctx.fillRect(0, 68, 256, 26);
    ctx.fillStyle = "#4b5159";
    ctx.fillRect(0, 44, 256, 10);
    ctx.fillRect(0, 94, 256, 12);
    // Vertical steel mounting posts
    for (let x = 20; x < 256; x += 64) {
      ctx.fillStyle = "#3f444c";
      ctx.fillRect(x, 0, 10, 128);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Realistic spectator crowd texture for grandstands (replaces 4 flat colored stripes!) */
function createCrowdTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const rand = seededRandom(7788);

  // Dark concrete grandstand seating tiers
  ctx.fillStyle = "#2b2f36";
  ctx.fillRect(0, 0, 512, 256);

  const jacketColors = [
    "#a32424",
    "#1d4ed8",
    "#cbd5e1",
    "#334155",
    "#d97706",
    "#0f766e",
    "#18181b",
    "#94a3b8",
    "#b91c1c",
  ];

  // 14 rows of dense miniature spectators
  for (let row = 0; row < 14; row++) {
    const y = 10 + row * 17;
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(0, y + 10, 512, 4);

    for (let x = 4; x < 508; x += 7) {
      if (rand() < 0.14) continue; // occasional empty seat
      // Torso
      ctx.fillStyle = jacketColors[Math.floor(rand() * jacketColors.length)];
      ctx.fillRect(x, y + 3, 5, 8);
      // Head
      ctx.fillStyle = rand() > 0.4 ? "#d6b094" : "#8d6346";
      ctx.fillRect(x + 1, y, 3, 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Translucent FIA Wire Catch-Fencing texture */
function createCatchFenceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);

  // Fine steel wire mesh
  ctx.strokeStyle = "rgba(180, 190, 200, 0.35)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 128; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  // Vertical fence stanchion post
  ctx.fillStyle = "rgba(82, 88, 96, 0.9)";
  ctx.fillRect(0, 0, 6, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createRainDropTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(8, 0, 8, 64);
  grad.addColorStop(0.0, "rgba(226, 232, 240, 0.0)");
  grad.addColorStop(0.35, "rgba(226, 232, 240, 0.6)");
  grad.addColorStop(1.0, "rgba(226, 232, 240, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(7, 0, 2, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 2-Layer Realistic F1 Wet Spray Wake */
interface RealisticSpraySystem {
  group: THREE.Group;
  tyrePoints: THREE.Points;
  tyrePos: Float32Array;
  tyrePhases: Float32Array;
  tyreEmitters: Uint8Array;
  tyreSeeds: Float32Array;

  wakePoints: THREE.Points;
  wakePos: Float32Array;
  wakePhases: Float32Array;
  wakeSeeds: Float32Array;
}

const TYRE_EMITTER_ORIGINS = [
  { x: 10, y: 1.8, z: -10.2, trail: 24, lift: 5.0, spread: 2.2 },
  { x: 10, y: 1.8, z: 10.2, trail: 24, lift: 5.0, spread: 2.2 },
  { x: -16, y: 2.2, z: -10.5, trail: 40, lift: 8.5, spread: 3.6 },
  { x: -16, y: 2.2, z: 10.5, trail: 40, lift: 8.5, spread: 3.6 },
];

function createRealisticSpraySystem(cloudTex: THREE.CanvasTexture): RealisticSpraySystem {
  const group = new THREE.Group();
  group.visible = false;

  const tyreCount = 80;
  const tyrePos = new Float32Array(tyreCount * 3);
  const tyrePhases = new Float32Array(tyreCount);
  const tyreEmitters = new Uint8Array(tyreCount);
  const tyreSeeds = new Float32Array(tyreCount * 2);
  for (let i = 0; i < tyreCount; i++) {
    tyreEmitters[i] = i < 16 ? 0 : i < 32 ? 1 : i < 56 ? 2 : 3;
    tyrePhases[i] = Math.random();
    tyreSeeds[i * 2] = (Math.random() - 0.5) * 2;
    tyreSeeds[i * 2 + 1] = Math.random();
  }
  const tyreGeo = new THREE.BufferGeometry();
  tyreGeo.setAttribute("position", new THREE.BufferAttribute(tyrePos, 3));
  const tyreMat = new THREE.PointsMaterial({
    map: cloudTex,
    color: "#e2ecf8",
    size: 8.5,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const tyrePoints = new THREE.Points(tyreGeo, tyreMat);
  group.add(tyrePoints);

  const wakeCount = 56;
  const wakePos = new Float32Array(wakeCount * 3);
  const wakePhases = new Float32Array(wakeCount);
  const wakeSeeds = new Float32Array(wakeCount * 3);
  for (let i = 0; i < wakeCount; i++) {
    wakePhases[i] = Math.random();
    wakeSeeds[i * 3] = (Math.random() - 0.5) * 2;
    wakeSeeds[i * 3 + 1] = Math.random();
    wakeSeeds[i * 3 + 2] = Math.random() * Math.PI * 2;
  }
  const wakeGeo = new THREE.BufferGeometry();
  wakeGeo.setAttribute("position", new THREE.BufferAttribute(wakePos, 3));
  const wakeMat = new THREE.PointsMaterial({
    map: cloudTex,
    color: "#cbd8e6",
    size: 24,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const wakePoints = new THREE.Points(wakeGeo, wakeMat);
  group.add(wakePoints);

  return {
    group,
    tyrePoints,
    tyrePos,
    tyrePhases,
    tyreEmitters,
    tyreSeeds,
    wakePoints,
    wakePos,
    wakePhases,
    wakeSeeds,
  };
}

function updateRealisticSpray(
  sys: RealisticSpraySystem,
  speed: number,
  trackWetness: number,
  dt: number
): void {
  const absSpeed = Math.abs(speed);
  const active = trackWetness > 0.12 && absSpeed > 65;
  sys.group.visible = active;
  if (!active) return;

  const speedNorm = Math.min(1.25, absSpeed / 350);
  const time = performance.now() * 0.005;

  const tyreMat = sys.tyrePoints.material as THREE.PointsMaterial;
  tyreMat.opacity = Math.min(0.28, trackWetness * speedNorm * 0.28);
  tyreMat.size = 6.5 + trackWetness * 4.0;

  const tyreRate = (2.1 + speedNorm * 2.5) * dt;
  for (let i = 0; i < sys.tyrePhases.length; i++) {
    let t = sys.tyrePhases[i] + tyreRate * (0.7 + sys.tyreSeeds[i * 2 + 1] * 0.55);
    if (t >= 1) t -= 1;
    sys.tyrePhases[i] = t;

    const em = TYRE_EMITTER_ORIGINS[sys.tyreEmitters[i]];
    const zRand = sys.tyreSeeds[i * 2];
    const yRand = sys.tyreSeeds[i * 2 + 1];

    sys.tyrePos[i * 3] = em.x - t * em.trail * (0.55 + speedNorm * 0.75);
    sys.tyrePos[i * 3 + 1] = em.y + Math.sin(t * Math.PI * 0.75) * em.lift * (0.6 + yRand * 0.6);
    sys.tyrePos[i * 3 + 2] = em.z + zRand * em.spread * (0.2 + t * 1.1);
  }
  (sys.tyrePoints.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;

  const wakeMat = sys.wakePoints.material as THREE.PointsMaterial;
  wakeMat.opacity = Math.min(0.18, trackWetness * speedNorm * 0.17);
  wakeMat.size = 17 + trackWetness * speedNorm * 16;

  const wakeRate = (1.35 + speedNorm * 1.65) * dt;
  for (let i = 0; i < sys.wakePhases.length; i++) {
    let t = sys.wakePhases[i] + wakeRate * (0.75 + sys.wakeSeeds[i * 3 + 1] * 0.5);
    if (t >= 1) t -= 1;
    sys.wakePhases[i] = t;

    const side = sys.wakeSeeds[i * 3];
    const vRand = sys.wakeSeeds[i * 3 + 1];
    const swirlPhase = sys.wakeSeeds[i * 3 + 2];

    const swirl = Math.sin(time + swirlPhase + t * 5.0) * t * 5.5;
    sys.wakePos[i * 3] = -20 - t * (62 + speedNorm * 34);
    sys.wakePos[i * 3 + 1] = 3.5 + Math.pow(t, 0.85) * (15 + vRand * 10);
    sys.wakePos[i * 3 + 2] = side * (6 + t * 14) + swirl;
  }
  (sys.wakePoints.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
}

function createFallbackAsphaltTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = 512;
  colorCanvas.height = 512;
  const ctx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bCtx = bumpCanvas.getContext("2d")!;

  ctx.fillStyle = "#262930";
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 12000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 26 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);

    const bv = 95 + Math.floor(Math.random() * 65);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  for (const grooveX of [195, 317]) {
    const g = ctx.createLinearGradient(grooveX - 55, 0, grooveX + 55, 0);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.5, "rgba(8,9,12,0.38)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(grooveX - 55, 0, 110, 512);
  }

  ctx.fillStyle = "#d4d4d8";
  ctx.fillRect(10, 0, 10, 512);
  ctx.fillRect(492, 0, 10, 512);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 8;

  return { map, bumpMap };
}

function createFallbackGroundTexture(isStreetCircuit: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  if (isStreetCircuit) {
    ctx.fillStyle = "#323741";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "rgba(255,255,255,0.045)";
    ctx.lineWidth = 2;
    for (let x = 0; x < 512; x += 64) {
      for (let y = 0; y < 512; y += 64) ctx.strokeRect(x, y, 64, 64);
    }
  } else {
    ctx.fillStyle = "#2b472b";
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = "#315030";
    ctx.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 7000; i++) {
      const shade = Math.random();
      ctx.fillStyle =
        shade > 0.65
          ? "rgba(134, 239, 172, 0.04)"
          : shade > 0.3
            ? "rgba(15, 38, 20, 0.08)"
            : "rgba(161, 130, 74, 0.05)";
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(170, 170);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createBuildingFacadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#d4d4d8";
  ctx.fillRect(0, 0, 256, 512);

  const floors = 12;
  const cols = 6;
  const floorH = 512 / floors;
  const colW = 256 / cols;

  for (let f = 0; f < floors; f++) {
    const y = f * floorH;
    ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
    ctx.fillRect(0, y + floorH - 6, 256, 6);

    for (let c = 0; c < cols; c++) {
      const x = c * colW + 6;
      const lit = (f * 7 + c * 13) % 5 === 0;
      ctx.fillStyle = lit ? "#fde68a" : "#1e293b";
      ctx.fillRect(x, y + 8, colW - 12, floorH - 18);
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      ctx.fillRect(x + 2, y + 10, (colW - 16) * 0.4, floorH - 22);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCheckerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const cols = 2;
  const rows = 16;
  const cw = canvas.width / cols;
  const ch = canvas.height / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? "#c8ccd4" : "#111113";
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRacingLineTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 64, 128);

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(32, 14);
  ctx.lineTo(56, 76);
  ctx.lineTo(44, 96);
  ctx.lineTo(32, 66);
  ctx.lineTo(20, 96);
  ctx.lineTo(8, 76);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createBrakingBoardTexture(meters: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#cfd4dc";
  ctx.fillRect(0, 0, 128, 96);
  ctx.strokeStyle = "#b91c1c";
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 88);
  ctx.fillStyle = "#09090b";
  ctx.font = "900 54px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(meters, 64, 52);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSponsorBannerTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillStyle = fg;
  ctx.font = "900 42px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 52);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createNameplateSprite(label: string, accentColor: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "rgba(9, 9, 11, 0.85)";
  ctx.fillRect(16, 10, 224, 44);
  ctx.fillStyle = accentColor;
  ctx.fillRect(16, 10, 12, 44);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 28px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label.slice(0, 10).toUpperCase(), 134, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
  );
  sprite.scale.set(34, 8.5, 1);
  sprite.position.set(0, 22, 0);
  return sprite;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function normalizeGlbCarModel(rawScene: THREE.Group): THREE.Group {
  const wrapper = new THREE.Group();
  const model = rawScene.clone(true);

  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  if (rawSize.z > rawSize.x) {
    model.rotation.y = Math.PI / 2 + GLB_CAR_EXTRA_YAW;
  } else {
    model.rotation.y = GLB_CAR_EXTRA_YAW;
  }

  model.updateMatrixWorld(true);
  const rotatedBox = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  rotatedBox.getSize(size);

  const maxLen = Math.max(size.x, size.z, 0.001);
  const scale = 50 / maxLen;
  model.scale.setScalar(scale);

  model.updateMatrixWorld(true);
  const finalBox = new THREE.Box3().setFromObject(model);
  const finalCenter = new THREE.Vector3();
  finalBox.getCenter(finalCenter);

  model.position.x -= finalCenter.x;
  model.position.z -= finalCenter.z;
  model.position.y -= finalBox.min.y;

  model.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  wrapper.add(model);
  return wrapper;
}

/** Clean, untouched .glb car clone (preserves original mesh hierarchy cleanly!) */
function cloneGlbCarWithLivery(template: THREE.Group, tintHex?: string): THREE.Group {
  const clone = template.clone(true);
  if (!tintHex) return clone;

  const tintColor = new THREE.Color(tintHex);
  clone.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (mat instanceof THREE.MeshStandardMaterial) {
      const clonedMat = mat.clone();
      const hsl = { h: 0, s: 0, l: 0 };
      clonedMat.color.getHSL(hsl);
      const isPaintedBody =
        (hsl.s > 0.25 && hsl.l > 0.18) || (hsl.l > 0.72 && clonedMat.metalness < 0.7);
      if (isPaintedBody && !clonedMat.map) {
        clonedMat.color.copy(tintColor);
      }
      obj.material = clonedMat;
    }
  });
  return clone;
}

/**
 * Continuous sculpted panoramic mountain ridge ring (replaces cartoon pyramid cones!).
 * Blends smoothly from forested foothills to hazy alpine peaks along the horizon.
 */
function createPanoramicMountainRing(isStreet: boolean): THREE.Mesh {
  const segments = 160;
  const innerR = 6400;
  const outerR = 8200;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const baseColor = new THREE.Color(isStreet ? "#4d5c6b" : "#354b3a");
  const peakColor = new THREE.Color(isStreet ? "#7b8a99" : "#6a7f86");
  const tmpColor = new THREE.Color();

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    // Multi-octave fBm silhouette for organic rolling mountain range
    const h =
      210 +
      Math.sin(theta * 5 + 0.4) * 115 +
      Math.sin(theta * 11 + 1.8) * 65 +
      Math.cos(theta * 19 + 0.9) * 38 +
      Math.sin(theta * 31) * 18;
    const ridgeH = Math.max(80, h);

    // Inner ground foot vertex
    positions.push(cos * innerR, -6, sin * innerR);
    colors.push(baseColor.r, baseColor.g, baseColor.b);

    // Mid-ridge peak vertex
    const midR = (innerR + outerR) * 0.48;
    positions.push(cos * midR, ridgeH, sin * midR);
    tmpColor.copy(baseColor).lerp(peakColor, Math.min(1, (ridgeH - 80) / 320));
    colors.push(tmpColor.r, tmpColor.g, tmpColor.b);

    // Far outer skirt vertex
    positions.push(cos * outerR, -20, sin * outerR);
    colors.push(peakColor.r, peakColor.g, peakColor.b);

    if (i < segments) {
      const a = i * 3;
      const b = (i + 1) * 3;
      indices.push(a, a + 1, b);
      indices.push(a + 1, b + 1, b);
      indices.push(a + 1, a + 2, b + 1);
      indices.push(a + 2, b + 2, b + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geo, mat);
}

/** 3-plane intersecting star card geometry for organic realistic alpha-cutout trees */
function createStarTreeCardGeometry(width: number, height: number): THREE.BufferGeometry {
  const planes = [0, Math.PI / 3, (2 * Math.PI) / 3];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let p = 0; p < planes.length; p++) {
    const a = planes[p];
    const hw = width * 0.5;
    const cx = Math.cos(a) * hw;
    const cz = Math.sin(a) * hw;
    const nx = -Math.sin(a);
    const nz = Math.cos(a);

    const base = p * 4;
    positions.push(-cx, 0, -cz, cx, 0, cz, cx, height, cz, -cx, height, -cz);
    normals.push(nx, 0.25, nz, nx, 0.25, nz, nx, 0.25, nz, nx, 0.25, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export class RaceRenderer3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cloudSprayTex: THREE.CanvasTexture;
  private readonly crowdTexture: THREE.CanvasTexture;

  private readonly carGroup: THREE.Group;
  private readonly playerProceduralBody: THREE.Group;
  private readonly playerFallbackBrakeLight: THREE.Mesh;
  private readonly frontLeftWheelPivot: THREE.Group;
  private readonly frontRightWheelPivot: THREE.Group;
  private readonly wheelMeshes: THREE.Mesh[] = [];
  private readonly tyreStripeMats: THREE.MeshStandardMaterial[] = [];
  private readonly brakeDiscMats: THREE.MeshStandardMaterial[] = [];
  private readonly ersGlowMesh: THREE.Mesh;
  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly frontWingMesh: THREE.Mesh;
  private readonly smokeSprite: THREE.Sprite;
  private readonly spraySystem: RealisticSpraySystem;
  private readonly startLightMats: THREE.MeshStandardMaterial[] = [];

  private glbCarTemplate: THREE.Group | null = null;
  private hasRealHdrSky = false;

  private readonly skyDomeMat: THREE.ShaderMaterial;
  private readonly skyDomeMesh: THREE.Mesh;

  private racingLineMesh!: THREE.Mesh;
  private racingLineColors!: Float32Array;
  private idealSpeeds!: Float32Array;
  private racingLineVisible = true;

  private groundMat!: THREE.MeshStandardMaterial;
  private trackAsphaltMat!: THREE.MeshStandardMaterial;
  private readonly rainPoints: THREE.Points;
  private readonly rainPositions: Float32Array;
  private readonly fogDryColor = new THREE.Color("#c8dff2");
  private readonly fogStormColor = new THREE.Color("#475569");
  private readonly workingFogColor = new THREE.Color();

  private rivalRigs = new Map<
    string,
    {
      root: THREE.Group;
      proceduralBody: THREE.Group;
      fallbackBrakeLight: THREE.Mesh;
      glbAttached: boolean;
      color: string;
      flPivot: THREE.Group;
      frPivot: THREE.Group;
      wheels: THREE.Mesh[];
      brakeLightMat: THREE.MeshStandardMaterial;
      brakeDiscMats: THREE.MeshStandardMaterial[];
      frontWing: THREE.Mesh;
      smokeSprite: THREE.Sprite;
      scLightBarMat?: THREE.MeshStandardMaterial;
      spraySystem: RealisticSpraySystem;
      wheelSpin: number;
    }
  >();

  private camAngle: number;
  private camPos = new THREE.Vector3();
  private camLookAt = new THREE.Vector3();
  private cameraMode: CameraMode = "CHASE";
  private wheelSpin = 0;
  private disposed = false;

  constructor(
    container: HTMLElement,
    track: BuiltTrack,
    playerColor = "#dc2626",
    spawnGridSlot = 0
  ) {
    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(container.clientHeight || window.innerHeight, 1);

    this.cloudSprayTex = createCloudSprayTexture();
    this.crowdTexture = createCrowdTexture();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2("#c8dff2", 0.0002);
    this.setupFallbackEnvironment();

    const sky = this.createSkyDome();
    this.skyDomeMesh = sky.mesh;
    this.skyDomeMat = sky.mat;
    this.scene.add(this.skyDomeMesh);

    this.camera = new THREE.PerspectiveCamera(62, w / h, 2, 10500);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.16, 0.35, 1.85);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    const hemiLight = new THREE.HemisphereLight("#d8ecff", "#2f4733", 0.72);
    this.scene.add(hemiLight);

    const sun = new THREE.DirectionalLight("#fff3dc", 1.55);
    sun.position.set(1600, 1450, -1100);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0004;
    sun.shadow.camera.near = 150;
    sun.shadow.camera.far = 8200;
    const d = 5200;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    this.scene.add(sun);

    const isStreet = track.data.id === "harbor-street";
    this.buildGround(isStreet);
    this.buildCircuit(track);
    this.buildDynamicRacingLine(track);
    this.buildPitLaneAndGarages(track);
    this.buildStartGantry(track);
    this.buildCornerBarriersAndBrakingBoards(track);
    this.buildSponsorBridges(track);
    this.buildGrandstandsAndFloodlights(track);
    this.buildRealisticEnvironment(track);

    const carRig = this.buildCar(playerColor);
    this.carGroup = carRig.root;
    this.playerProceduralBody = carRig.proceduralBody;
    this.playerFallbackBrakeLight = carRig.fallbackBrakeLight;
    this.frontLeftWheelPivot = carRig.flPivot;
    this.frontRightWheelPivot = carRig.frPivot;
    this.wheelMeshes = carRig.wheels;
    this.tyreStripeMats = carRig.tyreStripeMats;
    this.brakeDiscMats = carRig.brakeDiscMats;
    this.ersGlowMesh = carRig.ersGlow;
    this.brakeLightMat = carRig.brakeLightMat;
    this.frontWingMesh = carRig.frontWing;
    this.smokeSprite = carRig.smokeSprite;
    this.spraySystem = carRig.spraySystem;
    this.scene.add(this.carGroup);

    const dropCount = 850;
    this.rainPositions = new Float32Array(dropCount * 3);
    for (let i = 0; i < dropCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 440;
      this.rainPositions[i * 3 + 1] = Math.random() * 145;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 440;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      map: createRainDropTexture(),
      color: "#cbd5e1",
      size: 7.5,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    this.loadRealAssetsAsync(isStreet);

    const spawn = track.data.startGrid[spawnGridSlot] ?? track.data.startGrid[0];
    this.camAngle = spawn.angle;
    this.camPos.set(
      spawn.x - Math.cos(spawn.angle) * 86,
      29,
      spawn.y - Math.sin(spawn.angle) * 86
    );
    this.camLookAt.set(
      spawn.x + Math.cos(spawn.angle) * 70,
      8,
      spawn.y + Math.sin(spawn.angle) * 70
    );
  }

  private loadRealAssetsAsync(isStreet: boolean): void {
    const rgbeLoader = new RGBELoader();
    rgbeLoader.load(
      ASSET_PATHS.HDR_SKY,
      (hdrTex) => {
        if (this.disposed) {
          hdrTex.dispose();
          return;
        }
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = hdrTex;
        this.scene.background = hdrTex;
        this.skyDomeMesh.visible = false;
        this.hasRealHdrSky = true;
      },
      undefined,
      () => { }
    );

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      ASSET_PATHS.CAR_GLB,
      (gltf) => {
        if (this.disposed) return;
        const normalized = normalizeGlbCarModel(gltf.scene);
        this.glbCarTemplate = normalized;

        this.playerProceduralBody.visible = false;
        this.playerFallbackBrakeLight.visible = false;
        this.carGroup.add(cloneGlbCarWithLivery(normalized));

        for (const [id, rig] of this.rivalRigs.entries()) {
          if (rig.glbAttached) continue;
          rig.proceduralBody.visible = false;
          rig.fallbackBrakeLight.visible = false;
          rig.root.add(
            cloneGlbCarWithLivery(normalized, id === "safety-car" ? "#e4e4e7" : rig.color)
          );
          rig.glbAttached = true;
        }
      },
      undefined,
      () => { }
    );

    const texLoader = new THREE.TextureLoader();
    const configureTrackTex = (tex: THREE.Texture, isColor: boolean) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 1);
      tex.anisotropy = 16;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    };

    texLoader.load(
      ASSET_PATHS.ASPHALT_COLOR,
      (tex) => {
        if (this.disposed) return;
        configureTrackTex(tex, true);
        this.trackAsphaltMat.map = tex;
        this.trackAsphaltMat.needsUpdate = true;
      },
      undefined,
      () => { }
    );
    texLoader.load(
      ASSET_PATHS.ASPHALT_NORMAL,
      (tex) => {
        if (this.disposed) return;
        configureTrackTex(tex, false);
        this.trackAsphaltMat.bumpMap = null;
        this.trackAsphaltMat.normalMap = tex;
        this.trackAsphaltMat.normalScale.set(1.2, 1.2);
        this.trackAsphaltMat.needsUpdate = true;
      },
      undefined,
      () => { }
    );
    texLoader.load(
      ASSET_PATHS.ASPHALT_ROUGHNESS,
      (tex) => {
        if (this.disposed) return;
        configureTrackTex(tex, false);
        this.trackAsphaltMat.roughnessMap = tex;
        this.trackAsphaltMat.needsUpdate = true;
      },
      undefined,
      () => { }
    );

    if (!isStreet) {
      const configureGrassTex = (tex: THREE.Texture, isColor: boolean) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(140, 140);
        tex.anisotropy = 8;
        if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      };

      texLoader.load(
        ASSET_PATHS.GRASS_COLOR,
        (tex) => {
          if (this.disposed) return;
          configureGrassTex(tex, true);
          this.groundMat.map = tex;
          this.groundMat.needsUpdate = true;
        },
        undefined,
        () => { }
      );
      texLoader.load(
        ASSET_PATHS.GRASS_NORMAL,
        (tex) => {
          if (this.disposed) return;
          configureGrassTex(tex, false);
          this.groundMat.normalMap = tex;
          this.groundMat.normalScale.set(1.0, 1.0);
          this.groundMat.needsUpdate = true;
        },
        undefined,
        () => { }
      );
      texLoader.load(
        ASSET_PATHS.GRASS_ROUGHNESS,
        (tex) => {
          if (this.disposed) return;
          configureGrassTex(tex, false);
          this.groundMat.roughnessMap = tex;
          this.groundMat.needsUpdate = true;
        },
        undefined,
        () => { }
      );
    }
  }

  private setupFallbackEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();

    envScene.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(60, 16, 12),
        new THREE.MeshBasicMaterial({ color: "#93c5fd", side: THREE.BackSide })
      )
    );
    const sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(8, 12, 12),
      new THREE.MeshBasicMaterial({ color: "#fffbeb" })
    );
    sunOrb.position.set(28, 30, -20);
    envScene.add(sunOrb);

    const groundBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 140),
      new THREE.MeshBasicMaterial({ color: "#273f2d" })
    );
    groundBounce.rotation.x = -Math.PI / 2;
    groundBounce.position.y = -8;
    envScene.add(groundBounce);

    const rt = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = rt.texture;
    pmrem.dispose();
  }

  private createSkyDome() {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uStorm: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.55, 0.45, -0.4).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uStorm;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 clearHorizon = vec3(0.82, 0.90, 0.97);
          vec3 clearZenith  = vec3(0.18, 0.44, 0.78);
          vec3 clearSky = mix(clearHorizon, clearZenith, pow(h, 0.55));

          vec3 stormHorizon = vec3(0.35, 0.41, 0.48);
          vec3 stormZenith  = vec3(0.14, 0.19, 0.26);
          vec3 stormSky = mix(stormHorizon, stormZenith, pow(h, 0.6));

          vec3 col = mix(clearSky, stormSky, uStorm);
          float sunDot = max(dot(normalize(vWorldDir), uSunDir), 0.0);
          float sunGlow = pow(sunDot, 16.0) * 0.35 + pow(sunDot, 220.0) * 1.1;
          col += vec3(1.0, 0.93, 0.76) * sunGlow * (1.0 - uStorm * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(9200, 24, 16), mat);
    return { mesh, mat };
  }

  toggleRacingLine(): boolean {
    this.racingLineVisible = !this.racingLineVisible;
    if (this.racingLineMesh) this.racingLineMesh.visible = this.racingLineVisible;
    return this.racingLineVisible;
  }

  setStartLights(redLit: number, goGreen: boolean): void {
    this.startLightMats.forEach((mat, i) => {
      if (goGreen) {
        mat.color.set("#22c55e");
        mat.emissive.set("#22c55e");
        mat.emissiveIntensity = 3.2;
      } else if (i < redLit) {
        mat.color.set("#ef4444");
        mat.emissive.set("#ef4444");
        mat.emissiveIntensity = 4.2;
      } else {
        mat.color.set("#27272a");
        mat.emissive.set("#000000");
        mat.emissiveIntensity = 0;
      }
    });
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  toggleCameraMode(): CameraMode {
    this.cameraMode = this.cameraMode === "CHASE" ? "TCAM" : "CHASE";
    return this.cameraMode;
  }

  resize(width: number, height: number): void {
    const safeH = Math.max(height, 1);
    this.camera.aspect = width / safeH;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, safeH);
    this.composer.setSize(width, safeH);
    this.bloomPass.setSize(width, safeH);
  }

  render(
    car: RenderCar3DState,
    dt: number,
    rivals: RenderRival3DState[] = [],
    onKerb = false,
    rainIntensity = 0,
    impactShake = 0,
    trackWetness = 0
  ): void {
    this.carGroup.position.set(car.x, 0.28, car.y);
    this.carGroup.rotation.y = -car.angle;

    this.wheelSpin += (car.speed / 4.2) * dt;
    this.frontLeftWheelPivot.rotation.y = -car.steerAngle * 0.7;
    this.frontRightWheelPivot.rotation.y = -car.steerAngle * 0.7;
    for (const wheel of this.wheelMeshes) wheel.rotation.z = -this.wheelSpin;

    if (car.compound) {
      const col = COMPOUND_STRIPE_COLOR[car.compound];
      for (const sm of this.tyreStripeMats) sm.color.set(col);
    }

    const discGlow = car.braking && Math.abs(car.speed) > 90 ? 3.2 : 0;
    for (const dm of this.brakeDiscMats) dm.emissiveIntensity = discGlow;

    this.ersGlowMesh.visible = car.ersActive;
    this.brakeLightMat.emissiveIntensity = car.braking ? 4.2 : 0.4;

    const wingDmg = car.frontWingDamage ?? 0;
    this.frontWingMesh.visible = wingDmg < 65;
    this.frontWingMesh.rotation.y = wingDmg >= 30 ? 0.28 : 0;
    this.frontWingMesh.rotation.z = wingDmg >= 30 ? -0.18 : 0;

    const bodyDmg = car.chassisDamage ?? 0;
    this.smokeSprite.visible = bodyDmg >= 40;
    if (this.smokeSprite.visible) {
      const puff = (performance.now() * 0.0025) % 1;
      const s = 14 + puff * 22;
      this.smokeSprite.scale.set(s, s, 1);
      this.smokeSprite.position.set(-24 - puff * 18, 9 + puff * 9, (Math.random() - 0.5) * 2);
      (this.smokeSprite.material as THREE.SpriteMaterial).opacity = (1 - puff) * 0.52;
    }

    updateRealisticSpray(this.spraySystem, car.speed, trackWetness, dt);

    const absSpeed = Math.abs(car.speed);
    if (this.racingLineVisible && this.racingLineMesh) {
      this.updateDynamicRacingLineColors(absSpeed, trackWetness);
    }

    if (this.trackAsphaltMat) {
      this.trackAsphaltMat.roughness = 0.88 - trackWetness * 0.74;
      this.trackAsphaltMat.metalness = trackWetness * 0.55;
    }

    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const speedRatio = Math.min(absSpeed / CAR_TUNING.MAX_SPEED, 1);

    if (this.cameraMode === "CHASE") {
      const yawLerp = 1 - Math.exp(-12.0 * safeDt);
      this.camAngle += shortestAngleDelta(this.camAngle, car.angle) * yawLerp;

      const fx = Math.cos(this.camAngle);
      const fz = Math.sin(this.camAngle);

      const distBehind = 84 + speedRatio * 14;
      const height = 27 + speedRatio * 4;
      const desiredPos = new THREE.Vector3(
        car.x - fx * distBehind,
        height,
        car.y - fz * distBehind
      );
      const desiredLook = new THREE.Vector3(
        car.x + Math.cos(car.angle) * 85,
        8,
        car.y + Math.sin(car.angle) * 85
      );

      const posLerp = 1 - Math.exp(-13 * safeDt);
      this.camPos.lerp(desiredPos, posLerp);
      this.camLookAt.lerp(desiredLook, posLerp);

      const targetFov = 60 + speedRatio * 15 + (car.ersActive ? 4 : 0);
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * safeDt));
      this.camera.updateProjectionMatrix();
    } else {
      this.camAngle = car.angle;
      const fx = Math.cos(car.angle);
      const fz = Math.sin(car.angle);

      this.camPos.set(car.x - fx * 10, 14.5, car.y - fz * 10);
      this.camLookAt.set(car.x + fx * 120, 7.5, car.y + fz * 120);

      const targetFov = 68 + speedRatio * 14 + (car.ersActive ? 5 : 0);
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * safeDt));
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.camPos);

    if (onKerb && absSpeed > 90) {
      this.camera.position.y += (Math.random() - 0.5) * 1.4;
      this.camera.position.x += (Math.random() - 0.5) * 1.0;
    }

    if (impactShake > 0.05) {
      this.camera.position.y += (Math.random() - 0.5) * 6 * impactShake;
      this.camera.position.x += (Math.random() - 0.5) * 6 * impactShake;
    }

    this.camera.lookAt(this.camLookAt);
    this.skyDomeMesh.position.set(this.camera.position.x, 0, this.camera.position.z);

    // Update Rival, Friend & Safety Car 3D Meshes
    const scPulse = 2.5 + Math.sin(performance.now() * 0.018) * 2.2;
    const activeIds = new Set<string>();
    for (const r of rivals) {
      activeIds.add(r.id);
      let rig = this.rivalRigs.get(r.id);
      if (!rig) {
        const built = this.buildCar(r.color);
        if (r.name) built.root.add(createNameplateSprite(r.name, r.color));

        let scLightBarMat: THREE.MeshStandardMaterial | undefined;
        if (r.id === "safety-car") {
          scLightBarMat = new THREE.MeshStandardMaterial({
            color: "#f59e0b",
            emissive: "#f59e0b",
            emissiveIntensity: 3.8,
          });
          const bar = new THREE.Mesh(new THREE.BoxGeometry(4, 2.8, 12), scLightBarMat);
          bar.position.set(-4, 13.0, 0);
          built.root.add(bar);
        }

        let glbAttached = false;
        if (this.glbCarTemplate) {
          built.proceduralBody.visible = false;
          built.fallbackBrakeLight.visible = false;
          built.root.add(
            cloneGlbCarWithLivery(
              this.glbCarTemplate,
              r.id === "safety-car" ? "#e4e4e7" : r.color
            )
          );
          glbAttached = true;
        }

        rig = {
          root: built.root,
          proceduralBody: built.proceduralBody,
          fallbackBrakeLight: built.fallbackBrakeLight,
          glbAttached,
          color: r.color,
          flPivot: built.flPivot,
          frPivot: built.frPivot,
          wheels: built.wheels,
          brakeLightMat: built.brakeLightMat,
          brakeDiscMats: built.brakeDiscMats,
          frontWing: built.frontWing,
          smokeSprite: built.smokeSprite,
          scLightBarMat,
          spraySystem: built.spraySystem,
          wheelSpin: 0,
        };
        this.scene.add(rig.root);
        this.rivalRigs.set(r.id, rig);
      }

      rig.root.visible = true;
      const dxR = r.x - rig.root.position.x;
      const dzR = r.y - rig.root.position.z;
      if (dxR * dxR + dzR * dzR > 260 * 260) {
        // Snap immediately on spawn or Tow to Garage teleport
        rig.root.position.set(r.x, 0.28, r.y);
        rig.root.rotation.y = -r.angle;
      } else {
        const netLerp = 1 - Math.exp(-16 * safeDt);
        rig.root.position.x += dxR * netLerp;
        rig.root.position.y = 0.28;
        rig.root.position.z += dzR * netLerp;
        const targetYaw = -r.angle;
        rig.root.rotation.y += shortestAngleDelta(rig.root.rotation.y, targetYaw) * netLerp;
      }
      rig.wheelSpin += (r.speed / 4.2) * dt;
      rig.flPivot.rotation.y = -r.steerAngle * 0.7;
      rig.frPivot.rotation.y = -r.steerAngle * 0.7;
      for (const w of rig.wheels) w.rotation.z = -rig.wheelSpin;

      rig.brakeLightMat.emissiveIntensity = r.braking ? 4.0 : 0.4;
      for (const dm of rig.brakeDiscMats) {
        dm.emissiveIntensity = r.braking && Math.abs(r.speed) > 90 ? 2.6 : 0;
      }
      updateRealisticSpray(rig.spraySystem, r.speed, trackWetness, dt);
      if (rig.scLightBarMat) rig.scLightBarMat.emissiveIntensity = scPulse;

      const rDmg = r.damage ?? 0;
      rig.frontWing.visible = rDmg < 60;
      rig.frontWing.rotation.y = rDmg >= 28 ? 0.28 : 0;
      rig.frontWing.rotation.z = rDmg >= 28 ? -0.18 : 0;
      rig.smokeSprite.visible = rDmg >= 35;
      if (rig.smokeSprite.visible) {
        const puff = (performance.now() * 0.0025) % 1;
        const s = 14 + puff * 22;
        rig.smokeSprite.scale.set(s, s, 1);
        rig.smokeSprite.position.set(-24 - puff * 18, 9 + puff * 9, 0);
        (rig.smokeSprite.material as THREE.SpriteMaterial).opacity = (1 - puff) * 0.52;
      }
    }

    for (const [id, rig] of this.rivalRigs.entries()) {
      if (!activeIds.has(id)) rig.root.visible = false;
    }

    const overcast = Math.max(rainIntensity, trackWetness * 0.55);
    this.skyDomeMat.uniforms.uStorm.value = overcast;
    if (this.hasRealHdrSky) {
      this.scene.backgroundIntensity = 1.0 - overcast * 0.55;
      this.scene.environmentIntensity = 1.0 - overcast * 0.45;
    }

    this.workingFogColor.copy(this.fogDryColor).lerp(this.fogStormColor, overcast);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.workingFogColor);
      this.scene.fog.density = 0.0002 + rainIntensity * 0.00024;
    }

    this.rainPoints.visible = rainIntensity > 0.03;
    if (this.rainPoints.visible) {
      this.rainPoints.position.set(car.x, 0, car.y);
      const posAttr = this.rainPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      const fallSpeed = (220 + rainIntensity * 160) * dt;
      for (let i = 0; i < this.rainPositions.length; i += 3) {
        this.rainPositions[i + 1] -= fallSpeed;
        if (this.rainPositions[i + 1] < 0) this.rainPositions[i + 1] = 145;
      }
      posAttr.needsUpdate = true;
      (this.rainPoints.material as THREE.PointsMaterial).opacity = Math.min(
        0.38,
        rainIntensity * 0.45
      );
    }

    this.composer.render();
  }

  dispose(): void {
    this.disposed = true;
    this.composer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }

  // ==========================================================
  // Dynamic Assetto-Corsa Style Racing & Braking Assist Line
  // ==========================================================

  private buildDynamicRacingLine(track: BuiltTrack): void {
    const samples = track.samples;
    const n = samples.length;

    const rawCornerSpeed = new Float32Array(n);
    const segLengths = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const next = samples[(i + 1) % n];
      const ds = Math.max(4, Math.hypot(next.x - s.x, next.y - s.y));
      segLengths[i] = ds;

      let curvSum = 0;
      for (let k = -2; k <= 2; k++) {
        curvSum += Math.abs(samples[(i + k + n) % n].curvature);
      }
      const avgCurv = curvSum / 5;
      const geomKappa = avgCurv / ds;
      const vCorner = geomKappa > 0.0004 ? Math.min(545, Math.sqrt(315 / geomKappa)) : 545;
      rawCornerSpeed[i] = Math.max(125, vCorner);
    }

    const safeBrakeDecel = 200;
    const ideal = new Float32Array(rawCornerSpeed);

    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const nextV = ideal[(i + 1) % n];
        const maxEntryV = Math.sqrt(nextV * nextV + 2 * safeBrakeDecel * segLengths[i]);
        if (maxEntryV < ideal[i]) ideal[i] = maxEntryV;
      }
    }
    this.idealSpeeds = ideal;

    const apexPoints = samples.map((s) => {
      const apexShift =
        Math.max(-1, Math.min(1, s.curvature * 14)) * (track.data.trackWidth * 0.24);
      return {
        x: s.x + s.nx * apexShift,
        y: s.y + s.ny * apexShift,
        nx: s.nx,
        ny: s.ny,
      };
    });

    const geo = createRibbonGeometry(apexPoints, 11, 11, 0.34, true);
    const vertCount = (n + 1) * 2;
    this.racingLineColors = new Float32Array(vertCount * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(this.racingLineColors, 3));

    const mat = new THREE.MeshBasicMaterial({
      map: createRacingLineTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.racingLineMesh = new THREE.Mesh(geo, mat);
    this.racingLineMesh.visible = this.racingLineVisible;
    this.scene.add(this.racingLineMesh);
    this.updateDynamicRacingLineColors(0, 0);
  }

  private updateDynamicRacingLineColors(carSpeed: number, trackWetness: number): void {
    const n = this.idealSpeeds.length;
    const colors = this.racingLineColors;
    const wetScale = 1 - trackWetness * 0.26;
    const effectiveSpeed = Math.max(carSpeed, 150);

    for (let i = 0; i <= n; i++) {
      const targetV = this.idealSpeeds[i % n] * wetScale;
      const excess = effectiveSpeed - targetV;

      let r: number;
      let g: number;
      let b: number;

      if (excess <= -15) {
        r = 0.13;
        g = 0.82;
        b = 0.36;
      } else if (excess < 28) {
        const t = (excess + 15) / 43;
        r = 0.13 + t * (0.98 - 0.13);
        g = 0.82 + t * (0.8 - 0.82);
        b = 0.36 * (1 - t);
      } else {
        const t = Math.min(1, (excess - 28) / 48);
        r = 0.98;
        g = 0.8 * (1 - t) + 0.14 * t;
        b = 0.08;
      }

      const base = i * 6;
      colors[base] = r;
      colors[base + 1] = g;
      colors[base + 2] = b;
      colors[base + 3] = r;
      colors[base + 4] = g;
      colors[base + 5] = b;
    }

    const attr = this.racingLineMesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  // ==========================================================
  // Realistic Scenery & Circuit Builders
  // ==========================================================

  private buildGround(isStreet: boolean): void {
    const groundGeo = new THREE.PlaneGeometry(28000, 28000);
    this.groundMat = new THREE.MeshStandardMaterial({
      map: createFallbackGroundTexture(isStreet),
      roughness: 0.95,
    });
    const ground = new THREE.Mesh(groundGeo, this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  private buildCircuit(track: BuiltTrack): void {
    const halfW = track.data.trackWidth * 0.5;

    const apronGeo = createRibbonGeometry(track.samples, halfW + 28, halfW + 28, 0.08, true);
    const apronMat = new THREE.MeshStandardMaterial({
      color: track.data.id === "harbor-street" ? "#4b5058" : "#5e574e",
      roughness: 0.96,
      side: THREE.DoubleSide,
    });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.receiveShadow = true;
    this.scene.add(apron);

    const { map, bumpMap } = createFallbackAsphaltTextures();
    const trackGeo = createRibbonGeometry(track.samples, halfW, halfW, 0.24, true);
    this.trackAsphaltMat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.6,
      roughness: 0.86,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const trackMesh = new THREE.Mesh(trackGeo, this.trackAsphaltMat);
    trackMesh.receiveShadow = true;
    this.scene.add(trackMesh);

    this.buildKerbs(track.samples, halfW, track.data.kerbWidth);

    const sf = track.samples[track.startFinishIndex];
    const sfAngle = Math.atan2(sf.ty, sf.tx);
    const sfMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(24, track.data.trackWidth),
      new THREE.MeshStandardMaterial({
        map: createCheckerTexture(),
        roughness: 0.85,
        side: THREE.DoubleSide,
      })
    );
    sfMesh.rotation.x = -Math.PI / 2;
    sfMesh.rotation.z = -sfAngle;
    sfMesh.position.set(sf.x, 0.31, sf.y);
    sfMesh.receiveShadow = true;
    this.scene.add(sfMesh);

    const gridMat = new THREE.MeshBasicMaterial({ color: "#cbd5e1", side: THREE.DoubleSide });
    for (const slot of track.data.startGrid) {
      const box = new THREE.Group();
      box.position.set(slot.x, 0.3, slot.y);
      box.rotation.y = -slot.angle;

      const frontBar = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 28), gridMat);
      frontBar.rotation.x = -Math.PI / 2;
      frontBar.position.set(27, 0, 0);
      box.add(frontBar);

      for (const side of [-1, 1]) {
        const sideBar = new THREE.Mesh(new THREE.PlaneGeometry(22, 2.2), gridMat);
        sideBar.rotation.x = -Math.PI / 2;
        sideBar.position.set(17, 0, side * 14);
        box.add(sideBar);
      }
      this.scene.add(box);
    }
  }

  private buildKerbs(samples: SampledPoint[], halfW: number, kerbW: number): void {
    const redMat = new THREE.MeshStandardMaterial({ color: "#a32222", roughness: 0.88 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: "#b4b8c0", roughness: 0.9 });
    const threshold = 0.022;

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const next = samples[(i + 1) % samples.length];
      if (Math.abs(s.curvature) < threshold) continue;

      const side = s.curvature > 0 ? 1 : -1;
      const offset = side * (halfW + kerbW * 0.4);

      const x1 = s.x + s.nx * offset;
      const z1 = s.y + s.ny * offset;
      const x2 = next.x + next.nx * offset;
      const z2 = next.y + next.ny * offset;

      const segLen = Math.hypot(x2 - x1, z2 - z1);
      const midX = (x1 + x2) * 0.5;
      const midZ = (z1 + z2) * 0.5;
      const segAngle = Math.atan2(z2 - z1, x2 - x1);

      const kerbBox = new THREE.Mesh(
        new THREE.BoxGeometry(segLen + 1.5, 1.4, kerbW),
        Math.floor(i / 2) % 2 === 0 ? redMat : whiteMat
      );
      kerbBox.position.set(midX, 0.7, midZ);
      kerbBox.rotation.y = -segAngle;
      kerbBox.receiveShadow = true;
      this.scene.add(kerbBox);
    }
  }

  private buildPitLaneAndGarages(track: BuiltTrack): void {
    const pts = track.pitSamples;
    const withNormals = pts.map((p, i) => {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: p.x, y: p.y, nx: -dy / len, ny: dx / len };
    });

    const pitGeo = createRibbonGeometry(withNormals, 34, 34, 0.16, false);
    const pitMat = new THREE.MeshStandardMaterial({
      color: "#27272a",
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.receiveShadow = true;
    this.scene.add(pitMesh);

    // Concrete Pit Wall + Translucent FIA Catch Fencing above it!
    const pw = track.data.pitWall;
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(pw.length, 11, 10),
      new THREE.MeshStandardMaterial({ color: "#8c939c", roughness: 0.88 })
    );
    wall.position.set(pw.x, 5.5, pw.y);
    wall.castShadow = true;
    wall.receiveShadow = true;
    this.scene.add(wall);

    const fenceTex = createCatchFenceTexture();
    fenceTex.repeat.set(Math.round(pw.length / 45), 1);
    const pitFence = new THREE.Mesh(
      new THREE.PlaneGeometry(pw.length, 24),
      new THREE.MeshBasicMaterial({
        map: fenceTex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    pitFence.position.set(pw.x, 22, pw.y);
    this.scene.add(pitFence);

    const box = track.pitBoxPoint;
    const garageLen = Math.min(920, pw.length * 0.65);
    const garageZ = box.y + 82;

    const paddockBuilding = new THREE.Mesh(
      new THREE.BoxGeometry(garageLen, 44, 78),
      new THREE.MeshStandardMaterial({ color: "#1e242e", roughness: 0.65, metalness: 0.2 })
    );
    paddockBuilding.position.set(box.x, 22, garageZ);
    paddockBuilding.castShadow = true;
    paddockBuilding.receiveShadow = true;
    this.scene.add(paddockBuilding);

    const glassBand = new THREE.Mesh(
      new THREE.BoxGeometry(garageLen - 24, 11, 2),
      new THREE.MeshStandardMaterial({ color: "#1d4e6f", roughness: 0.14, metalness: 0.85 })
    );
    glassBand.position.set(box.x, 34, garageZ - 39.2);
    this.scene.add(glassBand);

    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(garageLen + 16, 3.5, 28),
      new THREE.MeshStandardMaterial({ color: "#949aa3", roughness: 0.55, metalness: 0.25 })
    );
    canopy.position.set(box.x, 26, garageZ - 47);
    canopy.castShadow = true;
    this.scene.add(canopy);

    const teamColors = ["#a32222", "#1e40af", "#0f766e", "#c2410c", "#b45309", "#166534"];
    const bayCount = 6;
    const baySpacing = (garageLen - 60) / bayCount;
    for (let i = 0; i < bayCount; i++) {
      const bx = box.x - (garageLen - 60) * 0.5 + (i + 0.5) * baySpacing;
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(baySpacing * 0.72, 18, 2),
        new THREE.MeshStandardMaterial({ color: "#0b0d10", roughness: 0.9 })
      );
      door.position.set(bx, 9, garageZ - 39.2);
      this.scene.add(door);

      const header = new THREE.Mesh(
        new THREE.BoxGeometry(baySpacing * 0.78, 4.5, 2.5),
        new THREE.MeshStandardMaterial({ color: teamColors[i % teamColors.length], roughness: 0.7 })
      );
      header.position.set(bx, 20.5, garageZ - 39.3);
      this.scene.add(header);
    }

    const pitBoxMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(88, 46),
      new THREE.MeshStandardMaterial({
        color: "#eab308",
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
      })
    );
    pitBoxMesh.rotation.x = -Math.PI / 2;
    pitBoxMesh.position.set(box.x, 0.25, box.y);
    this.scene.add(pitBoxMesh);
  }

  private buildStartGantry(track: BuiltTrack): void {
    const sf = track.samples[track.startFinishIndex];
    const sfAngle = Math.atan2(sf.ty, sf.tx);
    const span = track.data.trackWidth + 56;

    const gantry = new THREE.Group();
    gantry.position.set(sf.x, 0, sf.y);
    gantry.rotation.y = -sfAngle;

    const pillarMat = new THREE.MeshStandardMaterial({
      color: "#27272a",
      metalness: 0.65,
      roughness: 0.4,
    });
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(12, 65, 12), pillarMat);
    leftPillar.position.set(0, 32.5, -span * 0.5);
    leftPillar.castShadow = true;
    gantry.add(leftPillar);

    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(12, 65, 12), pillarMat);
    rightPillar.position.set(0, 32.5, span * 0.5);
    rightPillar.castShadow = true;
    gantry.add(rightPillar);

    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(16, 14, span + 14),
      new THREE.MeshStandardMaterial({ color: "#18181b", roughness: 0.5, metalness: 0.4 })
    );
    beam.position.set(0, 62, 0);
    beam.castShadow = true;
    gantry.add(beam);

    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(17, 3, span + 14),
      new THREE.MeshStandardMaterial({ color: "#a32222", roughness: 0.65 })
    );
    accent.position.set(0, 68, 0);
    gantry.add(accent);

    const podMat = new THREE.MeshStandardMaterial({ color: "#09090b" });
    for (let i = -2; i <= 2; i++) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(8, 12, 10), podMat);
      pod.position.set(0, 50, i * 22);
      gantry.add(pod);

      const lampMat = new THREE.MeshStandardMaterial({
        color: "#27272a",
        emissive: "#000000",
        emissiveIntensity: 0,
      });
      this.startLightMats.push(lampMat);

      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 8.6, 12), lampMat);
      lamp.rotation.z = Math.PI / 2;
      lamp.position.set(0, 48, i * 22);
      gantry.add(lamp);
    }

    this.scene.add(gantry);
  }

  /** Textured Rubber Tyre-Stack Walls + Corrugated Steel Armco Guardrails + Braking Boards */
  private buildCornerBarriersAndBrakingBoards(track: BuiltTrack): void {
    const samples = track.samples;
    const n = samples.length;
    const halfW = track.data.trackWidth * 0.5;
    const isStreet = track.data.id === "harbor-street";

    const tyreWallMat = new THREE.MeshStandardMaterial({
      map: createBarrierTexture(true),
      roughness: 0.88,
    });
    const armcoMat = new THREE.MeshStandardMaterial({
      map: createBarrierTexture(false),
      metalness: 0.55,
      roughness: 0.45,
    });

    for (let i = 0; i < n; i += 2) {
      const s = samples[i];
      const next = samples[(i + 2) % n];
      const isCorner = Math.abs(s.curvature) >= 0.02;

      if (!isStreet && !isCorner) continue;

      const sides = isStreet ? [-1, 1] : [s.curvature > 0 ? -1 : 1];
      for (const side of sides) {
        if (side > 0 && Math.abs(s.y - track.data.pitWall.y) < 180) continue;

        const offset = side * (halfW + (isStreet ? 18 : 44));
        const x1 = s.x + s.nx * offset;
        const z1 = s.y + s.ny * offset;
        const x2 = next.x + next.nx * offset;
        const z2 = next.y + next.ny * offset;

        const segLen = Math.hypot(x2 - x1, z2 - z1);
        const midX = (x1 + x2) * 0.5;
        const midZ = (z1 + z2) * 0.5;
        const segAngle = Math.atan2(z2 - z1, x2 - x1);

        const barrier = new THREE.Mesh(
          new THREE.BoxGeometry(segLen + 2, isStreet ? 11 : 9.5, 6),
          isCorner ? tyreWallMat : armcoMat
        );
        barrier.position.set(midX, isStreet ? 5.5 : 4.75, midZ);
        barrier.rotation.y = -segAngle;
        barrier.receiveShadow = true;
        this.scene.add(barrier);
      }
    }

    const boardTextures = [
      { label: "50", backSamples: 4, tex: createBrakingBoardTexture("50") },
      { label: "100", backSamples: 8, tex: createBrakingBoardTexture("100") },
      { label: "150", backSamples: 12, tex: createBrakingBoardTexture("150") },
    ];

    let lastBoardIdx = -30;
    for (let i = 0; i < n; i++) {
      const cur = Math.abs(samples[i].curvature);
      const prev = Math.abs(samples[(i - 4 + n) % n].curvature);
      if (cur >= 0.04 && prev < 0.022 && i - lastBoardIdx > 32) {
        lastBoardIdx = i;
        const outsideSide = samples[i].curvature > 0 ? -1 : 1;

        for (const b of boardTextures) {
          const bIdx = (i - b.backSamples + n) % n;
          const bs = samples[bIdx];
          const bx = bs.x + bs.nx * outsideSide * (halfW + 24);
          const bz = bs.y + bs.ny * outsideSide * (halfW + 24);
          const faceAngle = Math.atan2(bs.ty, bs.tx);

          const board = new THREE.Mesh(
            new THREE.BoxGeometry(1.5, 11, 14),
            new THREE.MeshStandardMaterial({ map: b.tex, roughness: 0.78 })
          );
          board.position.set(bx, 9, bz);
          board.rotation.y = -faceAngle;
          board.castShadow = true;
          this.scene.add(board);
        }
      }
    }
  }

  private buildSponsorBridges(track: BuiltTrack): void {
    const banners = [
      { text: "APEX PITWALL GP", bg: "#18181b", fg: "#d4d4d8" },
      { text: "DRS ZONE • PUSH", bg: "#9b2226", fg: "#e4e4e7" },
      { text: "FIA CHAMPIONSHIP", bg: "#0f172a", fg: "#eab308" },
      { text: "TURBO HYBRID ERS", bg: "#0c4a6e", fg: "#e4e4e7" },
    ];

    const n = track.samples.length;
    const span = track.data.trackWidth + 46;
    const pillarMat = new THREE.MeshStandardMaterial({
      color: "#27272a",
      metalness: 0.55,
      roughness: 0.45,
    });

    for (let k = 0; k < 4; k++) {
      const idx = (track.startFinishIndex + Math.floor(((k + 0.5) * n) / 4)) % n;
      const s = track.samples[idx];
      const angle = Math.atan2(s.ty, s.tx);
      const bCfg = banners[k % banners.length];

      const bridge = new THREE.Group();
      bridge.position.set(s.x, 0, s.y);
      bridge.rotation.y = -angle;

      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(10, 56, 10), pillarMat);
        leg.position.set(0, 28, side * span * 0.5);
        leg.castShadow = true;
        bridge.add(leg);
      }

      const bannerMat = new THREE.MeshStandardMaterial({
        map: createSponsorBannerTexture(bCfg.text, bCfg.bg, bCfg.fg),
        roughness: 0.65,
      });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(12, 16, span + 12), bannerMat);
      deck.position.set(0, 54, 0);
      deck.castShadow = true;
      bridge.add(deck);

      this.scene.add(bridge);
    }
  }

  private buildGrandstandsAndFloodlights(track: BuiltTrack): void {
    const gs = track.data.grandstand;
    this.addGrandstand(gs.x, gs.y, gs.length, 0);

    const n = track.samples.length;
    const halfW = track.data.trackWidth * 0.5;
    for (const frac of [0.28, 0.56, 0.82]) {
      const s = track.samples[(track.startFinishIndex + Math.floor(n * frac)) % n];
      const gx = s.x - s.nx * (halfW + 145);
      const gz = s.y - s.ny * (halfW + 145);
      const angle = Math.atan2(s.ty, s.tx);
      if (this.isClearOfTrack(gx, gz, track, halfW + 85)) {
        this.addGrandstand(gx, gz, 260, -angle);
      }
    }

    const poleMat = new THREE.MeshStandardMaterial({ color: "#71717a", metalness: 0.65 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: "#fef08a",
      emissive: "#fde047",
      emissiveIntensity: 2.6,
    });
    for (let i = 0; i < n; i += Math.floor(n / 10)) {
      const s = track.samples[i];
      const tx = s.x - s.nx * (halfW + 95);
      const tz = s.y - s.ny * (halfW + 95);
      if (!this.isClearOfTrack(tx, tz, track, halfW + 65)) continue;

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4, 120, 8), poleMat);
      pole.position.set(tx, 60, tz);
      this.scene.add(pole);

      const head = new THREE.Mesh(new THREE.BoxGeometry(24, 12, 8), lampMat);
      head.position.set(tx, 122, tz);
      head.rotation.y = -Math.atan2(s.ty, s.tx);
      this.scene.add(head);
    }
  }

  /** Realistic Grandstand with Sloped Spectator Crowd Deck & Steel Roof Trusses */
  private addGrandstand(x: number, z: number, length: number, rotY: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotY;

    // Concrete rear structure
    const rearWall = new THREE.Mesh(
      new THREE.BoxGeometry(length, 46, 16),
      new THREE.MeshStandardMaterial({ color: "#3b3f47", roughness: 0.85 })
    );
    rearWall.position.set(0, 23, -24);
    rearWall.castShadow = true;
    rearWall.receiveShadow = true;
    group.add(rearWall);

    // Sloped realistic spectator seating crowd deck!
    const crowdMat = new THREE.MeshStandardMaterial({
      map: this.crowdTexture,
      roughness: 0.9,
    });
    const seatingDeck = new THREE.Mesh(new THREE.BoxGeometry(length - 8, 6, 62), crowdMat);
    seatingDeck.position.set(0, 22, 6);
    seatingDeck.rotation.x = 0.56;
    seatingDeck.receiveShadow = true;
    group.add(seatingDeck);

    // Steel support columns holding roof canopy
    const steelMat = new THREE.MeshStandardMaterial({
      color: "#525866",
      metalness: 0.6,
      roughness: 0.4,
    });
    const colCount = Math.max(3, Math.floor(length / 110));
    for (let i = 0; i <= colCount; i++) {
      const cx = -length * 0.48 + (i / colCount) * (length * 0.96);
      const col = new THREE.Mesh(new THREE.BoxGeometry(3.5, 56, 3.5), steelMat);
      col.position.set(cx, 28, -28);
      group.add(col);
    }

    // Cantilevered steel roof canopy
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(length + 14, 4, 88),
      new THREE.MeshStandardMaterial({ color: "#7d8590", roughness: 0.55, metalness: 0.35 })
    );
    roof.position.set(0, 56, 8);
    roof.rotation.x = -0.06;
    roof.castShadow = true;
    group.add(roof);

    this.scene.add(group);
  }

  /**
   * Realistic Horizon Mountain Ridge + Organic Alpha-Cutout Leafy Forests (NO CARTOON CONES!)
   */
  private buildRealisticEnvironment(track: BuiltTrack): void {
    const rand = seededRandom(track.data.id.length * 1337 + 42);
    const halfW = track.data.trackWidth * 0.5;
    const isStreet = track.data.id === "harbor-street";

    // 1. Continuous Panoramic Rolling Mountain Ridge Ring (replaces cartoon pyramids!)
    this.scene.add(createPanoramicMountainRing(isStreet));

    if (isStreet) {
      // MONACO HARBOR: Reflective Ocean + Yachts + Window-Grid City Towers
      const sea = new THREE.Mesh(
        new THREE.PlaneGeometry(14000, 5500),
        new THREE.MeshStandardMaterial({ color: "#026aa7", roughness: 0.14, metalness: 0.62 })
      );
      sea.rotation.x = -Math.PI / 2;
      sea.position.set(0, 0.15, 3600);
      this.scene.add(sea);

      const yachtHullMat = new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        roughness: 0.3,
        metalness: 0.25,
      });
      const yachtDeckMat = new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.3 });
      for (let i = 0; i < 14; i++) {
        const yx = -2400 + i * 380 + (rand() - 0.5) * 120;
        const yz = 1800 + rand() * 850;
        const yacht = new THREE.Group();
        yacht.position.set(yx, 0, yz);
        yacht.rotation.y = (rand() - 0.5) * 0.5;

        const hull = new THREE.Mesh(new THREE.BoxGeometry(92, 14, 26), yachtHullMat);
        hull.position.y = 7;
        yacht.add(hull);
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(46, 12, 18), yachtDeckMat);
        cabin.position.set(-4, 19, 0);
        yacht.add(cabin);
        this.scene.add(yacht);
      }

      const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
      const bldgMat = new THREE.MeshStandardMaterial({
        map: createBuildingFacadeTexture(),
        roughness: 0.68,
        metalness: 0.12,
      });
      const bldgMesh = new THREE.InstancedMesh(bldgGeo, bldgMat, 140);
      const palette = ["#cbd5e1", "#e5d5b5", "#e2c4a8", "#b8c2cc", "#d9c89e", "#94a3b8"];
      const color = new THREE.Color();
      const dummy = new THREE.Object3D();

      let placed = 0;
      for (let attempt = 0; attempt < 900 && placed < 140; attempt++) {
        const sample = track.samples[Math.floor(rand() * track.samples.length)];
        const side = rand() > 0.5 ? 1 : -1;
        const dist = halfW + 115 + rand() * 520;
        const bx = sample.x + sample.nx * side * dist + (rand() - 0.5) * 160;
        const bz = sample.y + sample.ny * side * dist + (rand() - 0.5) * 160;

        if (bz > 1600) continue;
        if (!this.isClearOfTrack(bx, bz, track, halfW + 95)) continue;

        const w = 65 + rand() * 75;
        const d = 65 + rand() * 75;
        const h = 85 + rand() * 210;

        dummy.position.set(bx, h * 0.5, bz);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.scale.set(w, h, d);
        dummy.updateMatrix();
        bldgMesh.setMatrixAt(placed, dummy.matrix);
        bldgMesh.setColorAt(placed, color.set(palette[placed % palette.length]));
        placed++;
      }
      bldgMesh.count = placed;
      bldgMesh.castShadow = true;
      bldgMesh.receiveShadow = true;
      this.scene.add(bldgMesh);
    } else {
      // SILVERSTONE & MONZA: 480 Realistic Organic Alpha-Cutout Leafy Trees (ZERO cones!)
      const isCypress = track.data.id === "monza-temple";
      const maxTrees = 520;
      const treeGeo = createStarTreeCardGeometry(isCypress ? 64 : 88, isCypress ? 132 : 118);
      const treeMat = new THREE.MeshStandardMaterial({
        map: createRealisticTreeTexture(isCypress),
        alphaTest: 0.38,
        roughness: 0.92,
        metalness: 0,
        side: THREE.DoubleSide,
      });

      const treeInstances = new THREE.InstancedMesh(treeGeo, treeMat, maxTrees);
      const tintPalette = ["#ffffff", "#e5eadc", "#d8e2ce", "#ede9d8", "#cdd8c8"];
      const color = new THREE.Color();
      const dummy = new THREE.Object3D();

      let placed = 0;
      for (let attempt = 0; attempt < 2600 && placed < maxTrees; attempt++) {
        const nearTrack = rand() < 0.74;
        let tx: number;
        let tz: number;

        if (nearTrack) {
          const s = track.samples[Math.floor(rand() * track.samples.length)];
          const side = rand() > 0.5 ? 1 : -1;
          const dist = halfW + 100 + rand() * 520;
          tx = s.x + s.nx * side * dist + (rand() - 0.5) * 150;
          tz = s.y + s.ny * side * dist + (rand() - 0.5) * 150;
        } else {
          tx = (rand() - 0.5) * 11500;
          tz = (rand() - 0.5) * 7600;
        }

        if (!this.isClearOfTrack(tx, tz, track, halfW + 95)) continue;

        const scale = 0.72 + rand() * 0.85;
        dummy.position.set(tx, 0, tz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(scale, scale * (0.9 + rand() * 0.25), scale);
        dummy.updateMatrix();
        treeInstances.setMatrixAt(placed, dummy.matrix);
        treeInstances.setColorAt(placed, color.set(tintPalette[placed % tintPalette.length]));
        placed++;
      }

      treeInstances.count = placed;
      treeInstances.castShadow = false;
      treeInstances.receiveShadow = true;
      this.scene.add(treeInstances);
    }
  }

  private isClearOfTrack(x: number, z: number, track: BuiltTrack, minClear: number): boolean {
    const minSq = minClear * minClear;
    for (let i = 0; i < track.samples.length; i += 3) {
      const s = track.samples[i];
      const dx = x - s.x;
      const dz = z - s.y;
      if (dx * dx + dz * dz < minSq) return false;
    }
    for (let i = 0; i < track.pitSamples.length; i += 2) {
      const p = track.pitSamples[i];
      const dx = x - p.x;
      const dz = z - p.y;
      if (dx * dx + dz * dz < 190 * 190) return false;
    }
    const gs = track.data.grandstand;
    if (Math.abs(x - gs.x) < gs.length * 0.65 && Math.abs(z - gs.y) < 130) return false;
    const box = track.pitBoxPoint;
    if (Math.abs(x - box.x) < 550 && Math.abs(z - (box.y + 82)) < 135) return false;
    return true;
  }

  private buildCar(bodyColor = "#dc2626") {
    const root = new THREE.Group();
    const proceduralBody = new THREE.Group();
    root.add(proceduralBody);

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: bodyColor,
      metalness: 0.45,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: "#141417",
      metalness: 0.35,
      roughness: 0.5,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: "#cfd4dc",
      roughness: 0.35,
      metalness: 0.15,
    });
    const tyreMat = new THREE.MeshStandardMaterial({ color: "#121215", roughness: 0.88 });
    const rimMat = new THREE.MeshStandardMaterial({
      color: "#b4b8c0",
      metalness: 0.8,
      roughness: 0.25,
    });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(44, 1.1, 16.5), carbonMat);
    floor.position.set(-2, 1.9, 0);
    floor.castShadow = true;
    proceduralBody.add(floor);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(30, 4.4, 8.2), bodyMat);
    chassis.position.set(-1, 4.6, 0);
    chassis.castShadow = true;
    proceduralBody.add(chassis);

    const noseGeo = new THREE.CylinderGeometry(1.6, 3.8, 18, 8);
    noseGeo.rotateZ(-Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, bodyMat);
    nose.scale.set(1, 0.55, 1);
    nose.position.set(18.5, 3.6, 0);
    nose.rotation.z = -0.07;
    nose.castShadow = true;
    proceduralBody.add(nose);

    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(20, 4.2, 4.8), bodyMat);
      pod.position.set(-4.5, 4.4, side * 6.4);
      pod.castShadow = true;
      proceduralBody.add(pod);

      const intake = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.0, 3.8), carbonMat);
      intake.position.set(5.4, 4.6, side * 6.4);
      proceduralBody.add(intake);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(18, 0.7, 0.4), whiteMat);
      stripe.position.set(-4.5, 5.2, side * 8.9);
      proceduralBody.add(stripe);
    }

    const airbox = new THREE.Mesh(new THREE.BoxGeometry(15, 4.6, 3.8), bodyMat);
    airbox.position.set(-9, 8.0, 0);
    airbox.castShadow = true;
    proceduralBody.add(airbox);

    const sharkFin = new THREE.Mesh(new THREE.BoxGeometry(13, 3.6, 0.5), bodyMat);
    sharkFin.position.set(-14, 9.6, 0);
    proceduralBody.add(sharkFin);

    const airIntake = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 2.4), carbonMat);
    airIntake.position.set(-1.3, 8.8, 0);
    proceduralBody.add(airIntake);

    const haloArc = new THREE.Mesh(
      new THREE.TorusGeometry(4.2, 0.42, 8, 18, Math.PI),
      carbonMat
    );
    haloArc.rotation.x = Math.PI / 2;
    haloArc.rotation.z = -Math.PI / 2;
    haloArc.position.set(1.2, 8.4, 0);
    proceduralBody.add(haloArc);

    const haloPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 4.0, 8), carbonMat);
    haloPillar.rotation.z = -0.55;
    haloPillar.position.set(4.8, 6.8, 0);
    proceduralBody.add(haloPillar);

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(2.5, 16, 16),
      new THREE.MeshPhysicalMaterial({
        color: "#eab308",
        metalness: 0.5,
        roughness: 0.18,
        clearcoat: 1,
      })
    );
    helmet.position.set(1.0, 7.8, 0);
    proceduralBody.add(helmet);

    const visor = new THREE.Mesh(
      new THREE.SphereGeometry(2.55, 12, 8, -0.8, 1.6, 0.9, 0.7),
      new THREE.MeshStandardMaterial({ color: "#09090b", metalness: 0.95, roughness: 0.1 })
    );
    visor.position.set(1.0, 7.8, 0);
    proceduralBody.add(visor);

    const frontWing = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.1, 22.5), whiteMat);
    frontWing.position.set(24.5, 2.1, 0);
    frontWing.castShadow = true;
    proceduralBody.add(frontWing);

    const rearWingMain = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.3, 18.4), carbonMat);
    rearWingMain.position.set(-22, 10.6, 0);
    rearWingMain.castShadow = true;
    proceduralBody.add(rearWingMain);

    const rearWingFlap = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 17.8), whiteMat);
    rearWingFlap.position.set(-23.5, 12.2, 0);
    rearWingFlap.rotation.z = 0.25;
    proceduralBody.add(rearWingFlap);

    for (const side of [-1, 1]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(6.8, 9.2, 0.8), bodyMat);
      endplate.position.set(-22, 7.7, side * 9.2);
      proceduralBody.add(endplate);

      const pylon = new THREE.Mesh(new THREE.BoxGeometry(2.2, 6.0, 0.6), carbonMat);
      pylon.position.set(-21.2, 7.6, side * 2.0);
      proceduralBody.add(pylon);

      const frontArmTop = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 9.5), carbonMat);
      frontArmTop.position.set(13, 5.1, side * 5.6);
      proceduralBody.add(frontArmTop);

      const frontArmBot = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 9.5), carbonMat);
      frontArmBot.position.set(13, 3.2, side * 5.6);
      proceduralBody.add(frontArmBot);

      const rearArm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 10.0), carbonMat);
      rearArm.position.set(-15, 4.1, side * 5.8);
      proceduralBody.add(rearArm);
    }

    const brakeLightMat = new THREE.MeshStandardMaterial({
      color: "#ef4444",
      emissive: "#ef4444",
      emissiveIntensity: 0.4,
    });
    const fallbackBrakeLight = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.5, 1.8), brakeLightMat);
    fallbackBrakeLight.position.set(-24.4, 5.2, 0);
    root.add(fallbackBrakeLight);

    const ersGlow = new THREE.Mesh(
      new THREE.ConeGeometry(2.4, 11, 10),
      new THREE.MeshBasicMaterial({ color: "#38bdf8", transparent: true, opacity: 0.75 })
    );
    ersGlow.rotation.z = Math.PI / 2;
    ersGlow.position.set(-29, 4.2, 0);
    ersGlow.visible = false;
    root.add(ersGlow);

    const smokeSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.cloudSprayTex,
        color: "#475569",
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      })
    );
    smokeSprite.scale.set(14, 14, 1);
    smokeSprite.position.set(-26, 10, 0);
    smokeSprite.visible = false;
    root.add(smokeSprite);

    const spraySystem = createRealisticSpraySystem(this.cloudSprayTex);
    root.add(spraySystem.group);

    const wheels: THREE.Mesh[] = [];
    const tyreStripeMats: THREE.MeshStandardMaterial[] = [];
    const brakeDiscMats: THREE.MeshStandardMaterial[] = [];

    const makeWheel = (width: number, sideSign: number) => {
      const tyreGeo = new THREE.CylinderGeometry(4.1, 4.1, width, 20);
      tyreGeo.rotateX(Math.PI / 2);
      const wheel = new THREE.Mesh(tyreGeo, tyreMat);
      wheel.castShadow = true;

      const rimGeo = new THREE.CylinderGeometry(2.3, 2.3, width + 0.3, 14);
      rimGeo.rotateX(Math.PI / 2);
      wheel.add(new THREE.Mesh(rimGeo, rimMat));

      const stripeMat = new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.4 });
      tyreStripeMats.push(stripeMat);
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.24, 6, 20), stripeMat);
      stripe.position.z = sideSign * (width * 0.5 + 0.08);
      wheel.add(stripe);

      const discMat = new THREE.MeshStandardMaterial({
        color: "#44403c",
        emissive: "#f97316",
        emissiveIntensity: 0,
      });
      brakeDiscMats.push(discMat);
      const discGeo = new THREE.CylinderGeometry(2.1, 2.1, 0.8, 12);
      discGeo.rotateX(Math.PI / 2);
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.z = -sideSign * (width * 0.42);
      wheel.add(disc);

      const spoke = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.65, width + 0.45), carbonMat);
      wheel.add(spoke);
      return wheel;
    };

    const flPivot = new THREE.Group();
    flPivot.position.set(13, 4.1, -10.5);
    const flWheel = makeWheel(3.8, -1);
    flPivot.add(flWheel);
    proceduralBody.add(flPivot);
    wheels.push(flWheel);

    const frPivot = new THREE.Group();
    frPivot.position.set(13, 4.1, 10.5);
    const frWheel = makeWheel(3.8, 1);
    frPivot.add(frWheel);
    proceduralBody.add(frPivot);
    wheels.push(frWheel);

    const rlWheel = makeWheel(4.8, -1);
    rlWheel.position.set(-15, 4.1, -11);
    proceduralBody.add(rlWheel);
    wheels.push(rlWheel);

    const rrWheel = makeWheel(4.8, 1);
    rrWheel.position.set(-15, 4.1, 11);
    proceduralBody.add(rrWheel);
    wheels.push(rrWheel);

    return {
      root,
      proceduralBody,
      fallbackBrakeLight,
      flPivot,
      frPivot,
      wheels,
      tyreStripeMats,
      brakeDiscMats,
      ersGlow,
      brakeLightMat,
      frontWing,
      smokeSprite,
      spraySystem,
    };
  }
}