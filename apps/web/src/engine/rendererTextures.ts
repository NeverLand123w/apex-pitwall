// apps/web/src/engine/rendererTextures.ts
import * as THREE from "three";

const GLB_CAR_EXTRA_YAW = Math.PI;

export function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createRibbonGeometry(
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

    const v = distAcc / 190;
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

export function createCloudSprayTexture(): THREE.CanvasTexture {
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

export function createRealisticTreeTexture(isCypress: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 384);

  // Textured bark trunk with subtle taper
  ctx.fillStyle = "#3a2a1e";
  ctx.beginPath();
  ctx.moveTo(116, 384);
  ctx.lineTo(122, 200);
  ctx.lineTo(134, 200);
  ctx.lineTo(140, 384);
  ctx.closePath();
  ctx.fill();

  const rand = seededRandom(isCypress ? 9012 : 4421);
  const layers = [
    { count: 220, colors: ["#182917", "#1f341d", "#243b21"] },
    { count: 260, colors: ["#2b4527", "#34522f", "#3e5f36"] },
    { count: 160, colors: ["#4e7041", "#5f824b", "#6e8f55"] },
  ];

  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l];
    for (let i = 0; i < layer.count; i++) {
      const v = rand();
      const y = 20 + v * 255;
      const envelope = isCypress
        ? Math.sin(v * Math.PI) * 48 + 10
        : Math.sin(Math.pow(v, 0.72) * Math.PI) * 90 + 10;

      const xOffset = (rand() - 0.5) * 2 * envelope;
      const x = 128 + xOffset - (l === 2 ? 10 : 0);
      const r = 6 + rand() * 12;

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

export function createBarrierTexture(isTyreWall: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  if (isTyreWall) {
    // TecPro-style modern alternating dark-red & crisp-white padded barrier blocks
    ctx.fillStyle = "#181a1f";
    ctx.fillRect(0, 0, 512, 128);
    for (let col = 0; col < 4; col++) {
      const isRed = col % 2 === 0;
      ctx.fillStyle = isRed ? "#9f1c22" : "#cfd5dd";
      ctx.fillRect(col * 128 + 3, 12, 122, 104);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(col * 128 + 3, 12, 122, 12);
      ctx.fillRect(col * 128 + 3, 102, 122, 14);
      // Black rubber strap bands
      ctx.fillStyle = "#111318";
      ctx.fillRect(col * 128 + 3, 56, 122, 6);
    }
  } else {
    // Modern dark steel Armco guardrail with crisp sponsor stripe
    ctx.fillStyle = "#4b525c";
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = "#6b7380";
    ctx.fillRect(0, 16, 512, 24);
    ctx.fillRect(0, 68, 512, 24);
    ctx.fillStyle = "#2b3038";
    ctx.fillRect(0, 40, 512, 10);
    ctx.fillRect(0, 92, 512, 12);
    ctx.fillStyle = "#b91c1c";
    ctx.fillRect(0, 4, 512, 8);
    for (let x = 24; x < 512; x += 64) {
      ctx.fillStyle = "#252a32";
      ctx.fillRect(x, 0, 8, 128);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createCrowdTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const rand = seededRandom(7788);

  // Dark stadium concrete seating tiers
  ctx.fillStyle = "#1c2026";
  ctx.fillRect(0, 0, 512, 256);

  const jacketColors = [
    "#991b1b",
    "#1e3a8a",
    "#94a3b8",
    "#334155",
    "#b45309",
    "#115e59",
    "#27272a",
    "#cbd5e1",
    "#7f1d1d",
  ];

  // Higher density fine-grain spectator rows (avoids giant blocky squares!)
  for (let row = 0; row < 24; row++) {
    const y = 4 + row * 10.5;
    ctx.fillStyle = "#2d333d";
    ctx.fillRect(0, y + 7, 512, 2.5);
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, y + 9.5, 512, 1.5);

    for (let x = 3; x < 509; x += 4.5) {
      if (rand() < 0.22) continue;
      ctx.fillStyle = jacketColors[Math.floor(rand() * jacketColors.length)];
      ctx.fillRect(x, y + 2.5, 3.2, 4.8);
      ctx.fillStyle = rand() > 0.4 ? "#cfa88a" : "#7c573c";
      ctx.fillRect(x + 0.6, y + 0.4, 2.0, 2.2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createCatchFenceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);

  ctx.strokeStyle = "rgba(180, 192, 206, 0.24)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 128; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  // Galvanized vertical fence post
  ctx.fillStyle = "rgba(96, 104, 116, 0.78)";
  ctx.fillRect(0, 0, 4, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function createRainDropTexture(): THREE.CanvasTexture {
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

export interface RealisticSpraySystem {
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

export function createRealisticSpraySystem(cloudTex: THREE.CanvasTexture): RealisticSpraySystem {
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

export function updateRealisticSpray(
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

/** Authentic 1024x1024 Grand Prix tarmac — charcoal aggregate, dual rubber grooves, solid white edges, ZERO highway dashes! */
export function createFallbackAsphaltTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d")!;

  const rand = seededRandom(2026);

  // Deep realistic motorsport charcoal tarmac base
  ctx.fillStyle = "#22252c";
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, size, size);

  // Subtle longitudinal paving bands
  for (let band = 0; band < 8; band++) {
    const shade = band % 2 === 0 ? "rgba(255,255,255,0.015)" : "rgba(0,0,0,0.025)";
    ctx.fillStyle = shade;
    ctx.fillRect(band * (size / 8), 0, size / 8, size);
  }

  // Fine stone aggregate grain + tactile micro-bump
  for (let i = 0; i < 36000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = rand() > 0.75 ? 3 : 2;
    const v = 22 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, s, s);

    const bv = 82 + Math.floor(rand() * 90);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, s, s);
  }

  // Dual rubbered-in racing tyre tracks (rich dark sheen along racing line)
  for (const grooveX of [360, 664]) {
    const g = ctx.createLinearGradient(grooveX - 125, 0, grooveX + 125, 0);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.5, "rgba(6,7,10,0.42)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(grooveX - 125, 0, 250, size);
  }

  // Subtle tyre marbles near the very outer edges
  for (let i = 0; i < 1600; i++) {
    const leftEdge = rand() > 0.5;
    const x = leftEdge ? 38 + rand() * 85 : size - 123 + rand() * 85;
    const y = rand() * size;
    ctx.fillStyle = "rgba(10,11,14,0.55)";
    ctx.fillRect(x, y, 3, 3);
  }

  // Crisp weathered white circuit track-limit boundary lines (NO dashed road centerlines!)
  ctx.fillStyle = "#d8dce3";
  ctx.fillRect(20, 0, 16, size);
  ctx.fillRect(size - 36, 0, 16, size);

  // Subtle edge scuffing on white lines
  ctx.fillStyle = "rgba(24,27,34,0.35)";
  for (let i = 0; i < 500; i++) {
    ctx.fillRect(20 + rand() * 16, rand() * size, 3, 5);
    ctx.fillRect(size - 36 + rand() * 16, rand() * size, 3, 5);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 12;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 6;

  return { map, bumpMap };
}

export function createFallbackGroundTexture(isStreetCircuit: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const rand = seededRandom(isStreetCircuit ? 991 : 404);

  if (isStreetCircuit) {
    ctx.fillStyle = "#2b303a";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "rgba(255,255,255,0.035)";
    ctx.lineWidth = 2;
    for (let x = 0; x < 512; x += 64) {
      for (let y = 0; y < 512; y += 64) ctx.strokeRect(x, y, 64, 64);
    }
  } else {
    // Rich manicured racing-circuit turf with subtle mowing stripes
    ctx.fillStyle = "#2d4c2a";
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = "#345630";
    ctx.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 12000; i++) {
      const shade = rand();
      ctx.fillStyle =
        shade > 0.65
          ? "rgba(134, 210, 118, 0.06)"
          : shade > 0.3
            ? "rgba(14, 34, 18, 0.1)"
            : "rgba(145, 118, 68, 0.06)";
      ctx.fillRect(rand() * 512, rand() * 512, 3, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(220, 220);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 6;
  return tex;
}

export function createBuildingFacadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(0, 0, 256, 512);

  const floors = 12;
  const cols = 6;
  const floorH = 512 / floors;
  const colW = 256 / cols;

  for (let f = 0; f < floors; f++) {
    const y = f * floorH;
    ctx.fillStyle = "rgba(15, 23, 42, 0.18)";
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

export function createCheckerTexture(): THREE.CanvasTexture {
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
      ctx.fillStyle = (r + c) % 2 === 0 ? "#d4d8e0" : "#121418";
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createRacingLineTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 64, 128);

  // Sleek translucent chevron racing line
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(32, 18);
  ctx.lineTo(52, 72);
  ctx.lineTo(42, 88);
  ctx.lineTo(32, 62);
  ctx.lineTo(22, 88);
  ctx.lineTo(12, 72);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

export function createBrakingBoardTexture(meters: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#e2e8f0";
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

export function createSponsorBannerTexture(
  text: string,
  bg: string,
  fg: string
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.fillRect(0, 0, 512, 8);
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

export function createNameplateSprite(label: string, accentColor: string): THREE.Sprite {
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

export function normalizeGlbCarModel(rawScene: THREE.Group): THREE.Group {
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

export function cloneGlbCarWithLivery(template: THREE.Group, tintHex?: string): THREE.Group {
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

export function createPanoramicMountainRing(isStreet: boolean): THREE.Mesh {
  const segments = 160;
  const innerR = 6400;
  const outerR = 8200;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const baseColor = new THREE.Color(isStreet ? "#475569" : "#2f4735");
  const peakColor = new THREE.Color(isStreet ? "#7b8a99" : "#647a82");
  const tmpColor = new THREE.Color();

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    const h =
      260 +
      Math.sin(theta * 5 + 0.4) * 145 +
      Math.sin(theta * 11 + 1.8) * 85 +
      Math.cos(theta * 19 + 0.9) * 48 +
      Math.sin(theta * 31) * 22;
    const ridgeH = Math.max(95, h);

    positions.push(cos * innerR, -6, sin * innerR);
    colors.push(baseColor.r, baseColor.g, baseColor.b);

    const midR = (innerR + outerR) * 0.48;
    positions.push(cos * midR, ridgeH, sin * midR);
    tmpColor.copy(baseColor).lerp(peakColor, Math.min(1, (ridgeH - 95) / 400));
    colors.push(tmpColor.r, tmpColor.g, tmpColor.b);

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

export function createStarTreeCardGeometry(width: number, height: number): THREE.BufferGeometry {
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