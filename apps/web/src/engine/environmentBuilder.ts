// apps/web/src/engine/environmentBuilder.ts
import * as THREE from "three";
import type { BuiltTrack } from "./tracks/circuits";
import {
    createBarrierTexture,
    createBrakingBoardTexture,
    createCatchFenceTexture,
    createRibbonGeometry,
    seededRandom,
} from "./rendererTextures";

/** Realistic multi-tone pebble gravel-trap texture */
export function createGravelTrapTexture(isStreet: boolean): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const rand = seededRandom(isStreet ? 505 : 707);

    if (isStreet) {
        ctx.fillStyle = "#2f343d";
        ctx.fillRect(0, 0, size, size);
        for (let i = 0; i < 12000; i++) {
            const v = 38 + Math.floor(rand() * 24);
            ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
            ctx.fillRect(rand() * size, rand() * size, 2, 2);
        }
    } else {
        ctx.fillStyle = "#8a8172";
        ctx.fillRect(0, 0, size, size);
        for (let x = 0; x < size; x += 14) {
            ctx.fillStyle = x % 28 === 0 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.04)";
            ctx.fillRect(x, 0, 7, size);
        }
        for (let i = 0; i < 20000; i++) {
            const tone = rand();
            const r = tone > 0.65 ? 166 : tone > 0.3 ? 132 : 96;
            const g = Math.round(r * 0.94);
            const b = Math.round(r * 0.83);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            const s = rand() > 0.75 ? 3 : 2;
            ctx.fillRect(rand() * size, rand() * size, s, s);
        }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 6;
    return tex;
}

/** Realistic architectural glass & concrete building facade with balconies and lit rooms */
function createModernTowerTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d")!;
    const rand = seededRandom(8842);

    ctx.fillStyle = "#d6d3cd";
    ctx.fillRect(0, 0, 512, 512);

    const floors = 14;
    const cols = 8;
    const fh = 512 / floors;
    const cw = 512 / cols;

    for (let f = 0; f < floors; f++) {
        const y = f * fh;
        // Concrete floor slab & recessed balcony shadow
        ctx.fillStyle = "#949aa3";
        ctx.fillRect(0, y + fh - 6, 512, 6);
        ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
        ctx.fillRect(0, y, 512, 4);

        for (let c = 0; c < cols; c++) {
            const x = c * cw + 5;
            const lit = rand() < 0.22;
            // Reflective glass pane
            ctx.fillStyle = lit ? "#fef08a" : "#1e293b";
            ctx.fillRect(x, y + 6, cw - 10, fh - 14);
            // Sky reflection diagonal sheen
            ctx.fillStyle = lit ? "rgba(255,255,255,0.28)" : "rgba(148, 197, 255, 0.22)";
            ctx.fillRect(x + 2, y + 8, (cw - 14) * 0.45, fh - 18);
            // Balcony glass railing
            ctx.fillStyle = "rgba(226, 232, 240, 0.32)";
            ctx.fillRect(x - 1, y + fh - 12, cw - 8, 5);
        }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
}

/**
 * Builds a single merged solid-3D multi-tier canopy BufferGeometry (zero alpha-test lag!).
 * Uses vertical vertex color gradient (darker shaded underside, sunlit top) for real 3D depth.
 */
function createSolid3DCanopyGeometry(isCypress: boolean): THREE.BufferGeometry {
    const tiers = isCypress
        ? [
            { r: 22, h: 48, y: 44 },
            { r: 17, h: 46, y: 74 },
            { r: 11, h: 42, y: 102 },
        ]
        : [
            { r: 34, h: 38, y: 44 },
            { r: 29, h: 36, y: 68 },
            { r: 20, h: 32, y: 90 },
        ];

    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const darkCol = new THREE.Color("#1f351e");
    const midCol = new THREE.Color("#33532c");
    const topCol = new THREE.Color("#567a42");
    const tmpCol = new THREE.Color();

    let vertOffset = 0;

    for (let t = 0; t < tiers.length; t++) {
        const tier = tiers[t];
        const geo = isCypress
            ? new THREE.ConeGeometry(tier.r, tier.h, 7, 1)
            : new THREE.DodecahedronGeometry(tier.r, 0);

        if (!isCypress) {
            geo.scale(1.0, 0.72, 1.0);
        }
        geo.rotateY(t * 1.1);
        geo.translate(0, tier.y, 0);
        const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
        nonIndexed.computeVertexNormals();

        const pos = nonIndexed.getAttribute("position");
        const norm = nonIndexed.getAttribute("normal");

        for (let i = 0; i < pos.count; i++) {
            const px = pos.getX(i);
            const py = pos.getY(i);
            const pz = pos.getZ(i);
            positions.push(px, py, pz);

            const nx = norm.getX(i);
            const ny = norm.getY(i);
            const nz = norm.getZ(i);
            normals.push(nx, ny, nz);

            // Natural ambient occlusion: darker near bottom, sunlit near top
            const hNorm = Math.max(0, Math.min(1, (py - 28) / 90));
            const sunNorm = Math.max(0, ny * 0.5 + 0.5);
            tmpCol.copy(darkCol).lerp(midCol, hNorm).lerp(topCol, hNorm * sunNorm * 0.85);
            colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
            indices.push(vertOffset + i);
        }

        vertOffset += pos.count;
        geo.dispose();
        if (nonIndexed !== geo) nonIndexed.dispose();
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    merged.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    merged.setIndex(indices);
    return merged;
}

/** 3-layer rolling countryside hills & misty distant mountain ridges */
function createLayeredHorizonTerrain(isStreet: boolean): THREE.Group {
    const group = new THREE.Group();

    const layers = [
        {
            innerR: 5100,
            outerR: 6900,
            baseH: isStreet ? 120 : 105,
            amp1: 68,
            amp2: 36,
            freq1: 6,
            freq2: 15,
            lowCol: isStreet ? "#3a4552" : "#2b4228",
            highCol: isStreet ? "#556475" : "#445d3b",
            seed: 0.4,
        },
        {
            innerR: 6600,
            outerR: 8800,
            baseH: isStreet ? 270 : 240,
            amp1: 145,
            amp2: 75,
            freq1: 5,
            freq2: 13,
            lowCol: isStreet ? "#4c5b6e" : "#3b5245",
            highCol: isStreet ? "#7c8ea3" : "#677e7f",
            seed: 1.9,
        },
        {
            innerR: 8200,
            outerR: 10200,
            baseH: isStreet ? 430 : 390,
            amp1: 210,
            amp2: 110,
            freq1: 4,
            freq2: 11,
            lowCol: "#6d8399",
            highCol: "#a2b7cc",
            seed: 3.3,
        },
    ];

    const segments = 128;
    for (const cfg of layers) {
        const positions: number[] = [];
        const colors: number[] = [];
        const indices: number[] = [];
        const low = new THREE.Color(cfg.lowCol);
        const high = new THREE.Color(cfg.highCol);
        const tmp = new THREE.Color();

        for (let i = 0; i <= segments; i++) {
            const theta = (i / segments) * Math.PI * 2;
            const cos = Math.cos(theta);
            const sin = Math.sin(theta);

            const ridge =
                cfg.baseH +
                Math.sin(theta * cfg.freq1 + cfg.seed) * cfg.amp1 +
                Math.cos(theta * cfg.freq2 + cfg.seed * 2) * cfg.amp2 +
                Math.sin(theta * 27 + cfg.seed) * 20;
            const h = Math.max(55, ridge);

            positions.push(cos * cfg.innerR, -8, sin * cfg.innerR);
            colors.push(low.r, low.g, low.b);

            const midR = (cfg.innerR + cfg.outerR) * 0.46;
            positions.push(cos * midR, h, sin * midR);
            tmp.copy(low).lerp(high, Math.min(1, h / (cfg.baseH + cfg.amp1 + cfg.amp2)));
            colors.push(tmp.r, tmp.g, tmp.b);

            positions.push(cos * cfg.outerR, -24, sin * cfg.outerR);
            colors.push(high.r, high.g, high.b);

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

        group.add(
            new THREE.Mesh(
                geo,
                new THREE.MeshStandardMaterial({
                    vertexColors: true,
                    roughness: 0.96,
                    metalness: 0,
                    side: THREE.DoubleSide,
                })
            )
        );
    }

    return group;
}

function isInPitOpeningZone(x: number, y: number, track: BuiltTrack): boolean {
    const pw = track.data.pitWall;
    return Math.abs(y - pw.y) < 220 && Math.abs(x - pw.x) < pw.length * 0.92;
}

/**
 * INSTANCED Continuous Perimeter Barriers + Catch Fencing (3 draw calls total instead of ~900!)
 * Matched 1-to-1 with carPhysics.ts border collision.
 */
export function buildContinuousCircuitBarriers(scene: THREE.Scene, track: BuiltTrack): void {
    const samples = track.samples;
    const n = samples.length;
    const halfW = track.data.trackWidth * 0.5;
    const isStreet = track.data.id === "azure-harbor";

    const armcoMatrices: THREE.Matrix4[] = [];
    const tecProMatrices: THREE.Matrix4[] = [];
    const fenceMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    const wallH = isStreet ? 11 : 9.2;

    for (let i = 0; i < n; i += 2) {
        const s = samples[i];
        const next = samples[(i + 2) % n];
        const isCorner = Math.abs(s.curvature) >= 0.02;
        const outsideSide = s.curvature > 0 ? -1 : 1;

        for (const side of [-1, 1] as const) {
            if (side > 0 && isInPitOpeningZone(s.x, s.y, track)) continue;

            const isOuterCorner = isCorner && side === outsideSide;
            const offset = side * (halfW + (isStreet ? 16 : isOuterCorner ? 38 : 48));

            const x1 = s.x + s.nx * offset;
            const z1 = s.y + s.ny * offset;
            const x2 = next.x + next.nx * offset;
            const z2 = next.y + next.ny * offset;

            const segLen = Math.hypot(x2 - x1, z2 - z1) + 2.5;
            const midX = (x1 + x2) * 0.5;
            const midZ = (z1 + z2) * 0.5;
            const segAngle = Math.atan2(z2 - z1, x2 - x1);

            dummy.position.set(midX, wallH * 0.5, midZ);
            dummy.rotation.set(0, -segAngle, 0);
            dummy.scale.set(segLen, wallH, 5.5);
            dummy.updateMatrix();

            if (isOuterCorner) tecProMatrices.push(dummy.matrix.clone());
            else armcoMatrices.push(dummy.matrix.clone());

            if (isStreet || isOuterCorner) {
                dummy.position.set(midX, 17, midZ);
                dummy.scale.set(segLen, 18, 1);
                dummy.updateMatrix();
                fenceMatrices.push(dummy.matrix.clone());
            }
        }
    }

    // Outer pit-lane guardrail batched into the exact same Armco InstancedMesh
    const pitPts = track.pitSamples;
    for (let i = 0; i < pitPts.length - 1; i++) {
        const p1 = pitPts[i];
        const p2 = pitPts[i + 1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const outerSign = ny >= 0 ? 1 : -1;

        dummy.position.set(
            (p1.x + p2.x) * 0.5 + nx * outerSign * 42,
            4.75,
            (p1.y + p2.y) * 0.5 + ny * outerSign * 42
        );
        dummy.rotation.set(0, -Math.atan2(dy, dx), 0);
        dummy.scale.set(len + 3, 9.5, 5);
        dummy.updateMatrix();
        armcoMatrices.push(dummy.matrix.clone());
    }

    const unitBox = new THREE.BoxGeometry(1, 1, 1);

    if (armcoMatrices.length > 0) {
        const armcoInst = new THREE.InstancedMesh(
            unitBox,
            new THREE.MeshStandardMaterial({
                map: createBarrierTexture(false),
                metalness: 0.55,
                roughness: 0.45,
            }),
            armcoMatrices.length
        );
        armcoMatrices.forEach((m, idx) => armcoInst.setMatrixAt(idx, m));
        armcoInst.receiveShadow = true;
        scene.add(armcoInst);
    }

    if (tecProMatrices.length > 0) {
        const tecInst = new THREE.InstancedMesh(
            unitBox,
            new THREE.MeshStandardMaterial({
                map: createBarrierTexture(true),
                roughness: 0.82,
            }),
            tecProMatrices.length
        );
        tecProMatrices.forEach((m, idx) => tecInst.setMatrixAt(idx, m));
        tecInst.receiveShadow = true;
        scene.add(tecInst);
    }

    if (fenceMatrices.length > 0) {
        const fenceTex = createCatchFenceTexture();
        fenceTex.repeat.set(2, 1);
        const fenceInst = new THREE.InstancedMesh(
            new THREE.PlaneGeometry(1, 1),
            new THREE.MeshBasicMaterial({
                map: fenceTex,
                transparent: true,
                side: THREE.DoubleSide,
                depthWrite: false,
            }),
            fenceMatrices.length
        );
        fenceMatrices.forEach((m, idx) => fenceInst.setMatrixAt(idx, m));
        scene.add(fenceInst);
    }

    // Braking distance marker boards (150m / 100m / 50m)
    const boardTextures = [
        { backSamples: 4, tex: createBrakingBoardTexture("50") },
        { backSamples: 8, tex: createBrakingBoardTexture("100") },
        { backSamples: 12, tex: createBrakingBoardTexture("150") },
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
                scene.add(board);
            }
        }
    }
}

export function buildRealisticRunoffRibbon(scene: THREE.Scene, track: BuiltTrack): void {
    const halfW = track.data.trackWidth * 0.5;
    const isStreet = track.data.id === "azure-harbor";
    const runoffWidth = isStreet ? halfW + 18 : halfW + 49;

    const gravelTex = createGravelTrapTexture(isStreet);
    gravelTex.repeat.set(2, 1);

    const apronGeo = createRibbonGeometry(track.samples, runoffWidth, runoffWidth, 0.08, true);
    const apronMat = new THREE.MeshStandardMaterial({
        map: gravelTex,
        roughness: 0.96,
        metalness: 0,
        side: THREE.DoubleSide,
    });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.receiveShadow = true;
    scene.add(apron);
}

/**
 * Builds layered atmospheric hills, solid 3D shaded woodland trees (2 InstancedMeshes, zero alpha-test!),
 * and modern architectural buildings with rooftops & terraces (2 InstancedMeshes).
 */
export function buildRealisticScenery(
    scene: THREE.Scene,
    track: BuiltTrack,
    isLowGraphics: boolean,
    isClearOfTrack: (x: number, z: number, minClear: number) => boolean
): {
    treeCanopyInstances: THREE.InstancedMesh | null;
    treeTrunkInstances: THREE.InstancedMesh | null;
    fullTreeCount: number;
} {
    const rand = seededRandom(track.data.id.length * 1337 + 42);
    const halfW = track.data.trackWidth * 0.5;
    const isStreet = track.data.id === "azure-harbor";

    scene.add(createLayeredHorizonTerrain(isStreet));

    // Trackside Marshal Posts
    const postMat = new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.7 });
    const roofMat = new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.5 });
    const ledMat = new THREE.MeshStandardMaterial({
        color: "#22c55e",
        emissive: "#22c55e",
        emissiveIntensity: 1.8,
    });

    const n = track.samples.length;
    for (let i = 20; i < n; i += Math.floor(n / 8)) {
        const s = track.samples[i];
        const side = s.curvature >= 0 ? -1 : 1;
        const mx = s.x + s.nx * side * (halfW + 78);
        const mz = s.y + s.ny * side * (halfW + 78);
        if (!isClearOfTrack(mx, mz, halfW + 58)) continue;

        const booth = new THREE.Group();
        booth.position.set(mx, 0, mz);
        booth.rotation.y = -Math.atan2(s.ty, s.tx);

        const base = new THREE.Mesh(new THREE.BoxGeometry(16, 12, 12), postMat);
        base.position.y = 6;
        booth.add(base);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(20, 2, 16), roofMat);
        cap.position.y = 14;
        booth.add(cap);
        const flagPanel = new THREE.Mesh(new THREE.BoxGeometry(2, 6, 8), ledMat);
        flagPanel.position.set(0, 22, 0);
        booth.add(flagPanel);

        scene.add(booth);
    }

    if (isStreet) {
        const sea = new THREE.Mesh(
            new THREE.PlaneGeometry(24000, 9000),
            new THREE.MeshStandardMaterial({ color: "#0c4a6e", roughness: 0.16, metalness: 0.72 })
        );
        sea.rotation.x = -Math.PI / 2;
        sea.position.set(0, 0.15, 5600);
        scene.add(sea);

        // Modern multi-story coastal apartment & hotel towers with stepped rooftop decks (2 InstancedMeshes!)
        const maxBldgs = 160;
        const towerMat = new THREE.MeshStandardMaterial({
            map: createModernTowerTexture(),
            roughness: 0.55,
            metalness: 0.18,
        });
        const roofDeckMat = new THREE.MeshStandardMaterial({
            color: "#334155",
            roughness: 0.7,
            metalness: 0.25,
        });

        const bldgMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), towerMat, maxBldgs);
        const roofMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), roofDeckMat, maxBldgs);

        const palette = ["#e2e8f0", "#ede0cc", "#dfd0be", "#cbd5e1", "#e6d8bd", "#b8c5d6"];
        const color = new THREE.Color();
        const dummy = new THREE.Object3D();

        let placed = 0;
        for (let attempt = 0; attempt < 1200 && placed < maxBldgs; attempt++) {
            const sample = track.samples[Math.floor(rand() * track.samples.length)];
            const side = rand() > 0.5 ? 1 : -1;
            const dist = halfW + 125 + rand() * 680;
            const bx = sample.x + sample.nx * side * dist + (rand() - 0.5) * 180;
            const bz = sample.y + sample.ny * side * dist + (rand() - 0.5) * 180;

            if (bz > 2350) continue;
            if (!isClearOfTrack(bx, bz, halfW + 100)) continue;

            const w = 72 + rand() * 88;
            const d = 72 + rand() * 88;
            const h = 105 + rand() * 240;
            const rotY = rand() * Math.PI;

            dummy.position.set(bx, h * 0.5, bz);
            dummy.rotation.set(0, rotY, 0);
            dummy.scale.set(w, h, d);
            dummy.updateMatrix();
            bldgMesh.setMatrixAt(placed, dummy.matrix);
            bldgMesh.setColorAt(placed, color.set(palette[placed % palette.length]));

            // Stepped penthouse/rooftop structure on top of every tower
            dummy.position.set(bx, h + 10, bz);
            dummy.scale.set(w * 0.65, 20, d * 0.65);
            dummy.updateMatrix();
            roofMesh.setMatrixAt(placed, dummy.matrix);

            placed++;
        }
        bldgMesh.count = placed;
        roofMesh.count = placed;
        bldgMesh.receiveShadow = true;
        scene.add(bldgMesh);
        scene.add(roofMesh);

        return { treeCanopyInstances: null, treeTrunkInstances: null, fullTreeCount: 0 };
    }

    // Solid 3D Multi-Tier Woodland Trees (2 InstancedMeshes, ZERO alpha-test lag!)
    const isCypress = track.data.id === "veloce-ring";
    const maxTrees = 380;

    const trunkGeo = new THREE.CylinderGeometry(3.2, 5.5, 42, 6);
    trunkGeo.translate(0, 21, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: "#3d2d21", roughness: 0.95 });

    const canopyGeo = createSolid3DCanopyGeometry(isCypress);
    const canopyMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0,
        flatShading: true,
    });

    const treeTrunkInstances = new THREE.InstancedMesh(trunkGeo, trunkMat, maxTrees);
    const treeCanopyInstances = new THREE.InstancedMesh(canopyGeo, canopyMat, maxTrees);

    const tintPalette = ["#ffffff", "#e5ecd9", "#d5e4cc", "#ede8d4", "#cbe0c6"];
    const color = new THREE.Color();
    const dummy = new THREE.Object3D();

    const groveCenters: { x: number; z: number }[] = [];
    for (let g = 0; g < 32; g++) {
        const s = track.samples[Math.floor(rand() * track.samples.length)];
        const side = rand() > 0.5 ? 1 : -1;
        const dist = halfW + 170 + rand() * 540;
        groveCenters.push({
            x: s.x + s.nx * side * dist,
            z: s.y + s.ny * side * dist,
        });
    }

    let placed = 0;
    for (let attempt = 0; attempt < 2600 && placed < maxTrees; attempt++) {
        let tx: number;
        let tz: number;

        if (rand() < 0.82) {
            const grove = groveCenters[Math.floor(rand() * groveCenters.length)];
            const r = Math.sqrt(rand()) * 230;
            const theta = rand() * Math.PI * 2;
            tx = grove.x + Math.cos(theta) * r;
            tz = grove.z + Math.sin(theta) * r;
        } else {
            tx = (rand() - 0.5) * 11500;
            tz = (rand() - 0.5) * 7600;
        }

        if (!isClearOfTrack(tx, tz, halfW + 105)) continue;

        const scale = 0.68 + rand() * 0.92;
        dummy.position.set(tx, 0, tz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(scale, scale * (0.88 + rand() * 0.34), scale);
        dummy.updateMatrix();

        treeTrunkInstances.setMatrixAt(placed, dummy.matrix);
        treeCanopyInstances.setMatrixAt(placed, dummy.matrix);
        treeCanopyInstances.setColorAt(placed, color.set(tintPalette[placed % tintPalette.length]));
        placed++;
    }

    const activeCount = isLowGraphics ? Math.min(90, placed) : placed;
    treeTrunkInstances.count = activeCount;
    treeCanopyInstances.count = activeCount;
    treeTrunkInstances.castShadow = false;
    treeCanopyInstances.castShadow = false;
    treeCanopyInstances.receiveShadow = true;

    scene.add(treeTrunkInstances);
    scene.add(treeCanopyInstances);

    // Also add sleek trackside hospitality / media center buildings near main paddock on permanent circuits
    const mediaMat = new THREE.MeshStandardMaterial({
        map: createModernTowerTexture(),
        roughness: 0.5,
        metalness: 0.22,
    });
    const box = track.pitBoxPoint;
    for (const offsetX of [-680, 680]) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(140, 68, 72), mediaMat);
        tower.position.set(box.x + offsetX, 34, box.y + 115);
        scene.add(tower);

        const cap = new THREE.Mesh(
            new THREE.BoxGeometry(146, 5, 78),
            new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.5, metalness: 0.4 })
        );
        cap.position.set(box.x + offsetX, 70, box.y + 115);
        scene.add(cap);
    }

    return { treeCanopyInstances, treeTrunkInstances, fullTreeCount: placed };
}