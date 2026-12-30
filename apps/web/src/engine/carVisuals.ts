// apps/web/src/engine/carVisuals.ts
import * as THREE from "three";
import {
    createRealisticSpraySystem,
    type RealisticSpraySystem,
} from "./rendererTextures";

export interface SculptedCarRig {
    root: THREE.Group;
    proceduralBody: THREE.Group;
    fallbackBrakeLight: THREE.Mesh;
    flPivot: THREE.Group;
    frPivot: THREE.Group;
    wheels: THREE.Mesh[];
    tyreStripeMats: THREE.MeshStandardMaterial[];
    brakeDiscMats: THREE.MeshStandardMaterial[];
    ersGlow: THREE.Mesh;
    brakeLightMat: THREE.MeshStandardMaterial;
    frontWing: THREE.Mesh;
    smokeSprite: THREE.Sprite;
    spraySystem: RealisticSpraySystem;
}

function createContactShadowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 256, 128);

    const grad = ctx.createRadialGradient(128, 64, 14, 128, 64, 118);
    grad.addColorStop(0.0, "rgba(0, 0, 0, 0.82)");
    grad.addColorStop(0.58, "rgba(0, 0, 0, 0.56)");
    grad.addColorStop(0.84, "rgba(0, 0, 0, 0.18)");
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");

    ctx.save();
    ctx.scale(1, 0.52);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 124, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    return new THREE.CanvasTexture(canvas);
}

/** Crisp metallic 10-spoke racing alloy wheel face texture (replaces 200 spoke meshes!) */
function createAlloyWheelFaceTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const cx = size / 2;
    const cy = size / 2;

    ctx.fillStyle = "#111317";
    ctx.fillRect(0, 0, size, size);

    // Outer machined rim lip
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.stroke();

    // 10 metallic spokes
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 5;
    for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
        ctx.lineTo(cx + Math.cos(a) * 53, cy + Math.sin(a) * 53);
        ctx.stroke();
    }

    // Center-lock wheel nut
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.arc(cx, cy, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

function createRoundedTyreGeometry(radius: number, width: number): THREE.BufferGeometry {
    const hw = width * 0.5;
    const shoulder = radius * 0.18;
    const innerR = radius * 0.56;

    const profile = [
        new THREE.Vector2(innerR, -hw * 0.92),
        new THREE.Vector2(radius - shoulder * 0.65, -hw),
        new THREE.Vector2(radius, -hw * 0.68),
        new THREE.Vector2(radius + 0.05, 0),
        new THREE.Vector2(radius, hw * 0.68),
        new THREE.Vector2(radius - shoulder * 0.65, hw),
        new THREE.Vector2(innerR, hw * 0.92),
    ];

    const geo = new THREE.LatheGeometry(profile, 16);
    geo.rotateX(Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
}

function createSidepodGeometry(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(-16, 1.5);
    shape.lineTo(7, 1.7);
    shape.quadraticCurveTo(9.5, 2.2, 8.8, 5.2);
    shape.quadraticCurveTo(6.5, 6.2, 1.0, 5.9);
    shape.quadraticCurveTo(-8.5, 5.3, -15.5, 3.0);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 4.0,
        bevelEnabled: true,
        bevelThickness: 0.7,
        bevelSize: 0.5,
        bevelSegments: 1,
        curveSegments: 6,
    });
    geo.translate(0, 0, -2.0);
    geo.computeVertexNormals();
    return geo;
}

function createMonocoqueAndSpineGeometry(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(-19.5, 2.2);
    shape.lineTo(10.0, 2.2);
    shape.quadraticCurveTo(18.5, 2.3, 25.0, 2.0);
    shape.quadraticCurveTo(25.2, 2.8, 22.0, 3.4);
    shape.lineTo(10.0, 5.8);
    shape.lineTo(4.0, 6.1);
    shape.lineTo(-1.0, 6.1);
    shape.lineTo(-2.5, 9.6);
    shape.quadraticCurveTo(-5.0, 10.2, -9.5, 8.6);
    shape.quadraticCurveTo(-15.0, 6.5, -19.5, 4.4);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 4.6,
        bevelEnabled: true,
        bevelThickness: 0.85,
        bevelSize: 0.6,
        bevelSegments: 1,
        curveSegments: 6,
    });
    geo.translate(0, 0, -2.3);
    geo.computeVertexNormals();
    return geo;
}

function createRearEndplateGeometry(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(-24.8, 3.5);
    shape.lineTo(-19.2, 3.8);
    shape.quadraticCurveTo(-18.2, 8.5, -19.2, 12.2);
    shape.lineTo(-24.8, 12.0);
    shape.quadraticCurveTo(-25.4, 7.8, -24.8, 3.5);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.45,
        bevelEnabled: false,
        curveSegments: 5,
    });
    geo.translate(0, 0, -0.225);
    return geo;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
let sharedRimFaceTex: THREE.CanvasTexture | null = null;
let sharedFrontTyreGeo: THREE.BufferGeometry | null = null;
let sharedRearTyreGeo: THREE.BufferGeometry | null = null;
let sharedSidepodGeo: THREE.BufferGeometry | null = null;
let sharedSpineGeo: THREE.BufferGeometry | null = null;
let sharedEndplateGeo: THREE.BufferGeometry | null = null;

function getSharedResources() {
    if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
    if (!sharedRimFaceTex) sharedRimFaceTex = createAlloyWheelFaceTexture();
    if (!sharedFrontTyreGeo) sharedFrontTyreGeo = createRoundedTyreGeometry(4.15, 3.9);
    if (!sharedRearTyreGeo) sharedRearTyreGeo = createRoundedTyreGeometry(4.25, 5.0);
    if (!sharedSidepodGeo) sharedSidepodGeo = createSidepodGeometry();
    if (!sharedSpineGeo) sharedSpineGeo = createMonocoqueAndSpineGeometry();
    if (!sharedEndplateGeo) sharedEndplateGeo = createRearEndplateGeometry();
    return {
        shadowTex: sharedShadowTex,
        rimFaceTex: sharedRimFaceTex,
        frontTyreGeo: sharedFrontTyreGeo,
        rearTyreGeo: sharedRearTyreGeo,
        sidepodGeo: sharedSidepodGeo,
        spineGeo: sharedSpineGeo,
        endplateGeo: sharedEndplateGeo,
    };
}

export function buildSculptedCar(
    bodyColor: string,
    cloudSprayTex: THREE.CanvasTexture,
    isLowGraphics: boolean
): SculptedCarRig {
    const res = getSharedResources();
    const root = new THREE.Group();
    const proceduralBody = new THREE.Group();
    root.add(proceduralBody);

    // Soft Ground Ambient-Occlusion Shadow
    const contactShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(58, 30),
        new THREE.MeshBasicMaterial({
            map: res.shadowTex,
            transparent: true,
            depthWrite: false,
            opacity: 0.85,
        })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.08, 0);
    root.add(contactShadow);

    const bodyMat = isLowGraphics
        ? new THREE.MeshStandardMaterial({
            color: bodyColor,
            metalness: 0.45,
            roughness: 0.28,
        })
        : new THREE.MeshPhysicalMaterial({
            color: bodyColor,
            metalness: 0.55,
            roughness: 0.18,
            clearcoat: 1.0,
            clearcoatRoughness: 0.08,
        });

    const carbonMat = new THREE.MeshStandardMaterial({
        color: "#14161a",
        metalness: 0.35,
        roughness: 0.46,
    });

    const accentMat = new THREE.MeshStandardMaterial({
        color: "#e2e8f0",
        metalness: 0.3,
        roughness: 0.28,
    });

    const tyreMat = new THREE.MeshStandardMaterial({
        color: "#15171b",
        roughness: 0.82,
        metalness: 0.05,
    });

    const rimMat = new THREE.MeshStandardMaterial({
        map: res.rimFaceTex,
        metalness: 0.78,
        roughness: 0.26,
    });

    // Floor & Diffuser
    const floor = new THREE.Mesh(new THREE.BoxGeometry(38, 0.7, 17.6), carbonMat);
    floor.position.set(-2.5, 1.55, 0);
    floor.castShadow = true;
    proceduralBody.add(floor);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(7.5, 2.2, 11.2), carbonMat);
    diffuser.position.set(-21.2, 2.35, 0);
    diffuser.rotation.z = 0.22;
    proceduralBody.add(diffuser);

    // Sculpted Monocoque, Nose & Engine Cover Spine
    const spine = new THREE.Mesh(res.spineGeo, bodyMat);
    spine.castShadow = true;
    proceduralBody.add(spine);

    const sharkFin = new THREE.Mesh(new THREE.BoxGeometry(11.5, 2.6, 0.3), bodyMat);
    sharkFin.position.set(-12.5, 8.6, 0);
    sharkFin.rotation.z = -0.18;
    proceduralBody.add(sharkFin);

    // Sculpted Sidepods
    for (const side of [-1, 1]) {
        const pod = new THREE.Mesh(res.sidepodGeo, bodyMat);
        pod.position.set(0, 0, side * 5.6);
        pod.castShadow = true;
        proceduralBody.add(pod);

        const intake = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.6, 3.4), carbonMat);
        intake.position.set(8.6, 4.1, side * 5.6);
        intake.rotation.z = -0.18;
        proceduralBody.add(intake);
    }

    // Halo & Helmet
    const haloArc = new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.36, 8, 14, Math.PI), carbonMat);
    haloArc.rotation.x = Math.PI / 2;
    haloArc.rotation.z = -Math.PI / 2;
    haloArc.position.set(1.2, 7.6, 0);
    proceduralBody.add(haloArc);

    const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(2.15, 12, 10),
        new THREE.MeshStandardMaterial({ color: "#facc15", metalness: 0.45, roughness: 0.2 })
    );
    helmet.position.set(1.0, 7.2, 0);
    proceduralBody.add(helmet);

    // Front Wing
    const frontWing = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.65, 22.0), carbonMat);
    frontWing.position.set(24.2, 1.55, 0);
    frontWing.castShadow = true;

    const frontUpperFlap = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, 20.4), bodyMat);
    frontUpperFlap.position.set(-1.0, 0.55, 0);
    frontUpperFlap.rotation.z = 0.22;
    frontWing.add(frontUpperFlap);
    proceduralBody.add(frontWing);

    // Rear Wing + Endplates
    const rearWingMain = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.65, 16.4), carbonMat);
    rearWingMain.position.set(-21.8, 9.8, 0);
    rearWingMain.rotation.z = 0.1;
    rearWingMain.castShadow = true;
    proceduralBody.add(rearWingMain);

    const rearWingFlap = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.55, 16.0), accentMat);
    rearWingFlap.position.set(-23.2, 11.2, 0);
    rearWingFlap.rotation.z = 0.34;
    proceduralBody.add(rearWingFlap);

    for (const side of [-1, 1]) {
        const endplate = new THREE.Mesh(res.endplateGeo, bodyMat);
        endplate.position.set(0, 0, side * 8.35);
        endplate.castShadow = true;
        proceduralBody.add(endplate);
    }

    // Front & Rear Suspension Axles (2 meshes instead of 8!)
    const frontAxle = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 20.2), carbonMat);
    frontAxle.position.set(13.2, 4.0, 0);
    proceduralBody.add(frontAxle);

    const rearAxle = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 20.6), carbonMat);
    rearAxle.position.set(-15.2, 4.0, 0);
    proceduralBody.add(rearAxle);

    // Rear Rain/Brake Light
    const brakeLightMat = new THREE.MeshStandardMaterial({
        color: "#ef4444",
        emissive: "#ef4444",
        emissiveIntensity: 0.6,
    });
    const fallbackBrakeLight = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.8, 0.9), brakeLightMat);
    fallbackBrakeLight.position.set(-24.2, 4.2, 0);
    root.add(fallbackBrakeLight);

    const ersGlow = new THREE.Mesh(
        new THREE.ConeGeometry(2.0, 10, 8),
        new THREE.MeshBasicMaterial({ color: "#38bdf8", transparent: true, opacity: 0.72 })
    );
    ersGlow.rotation.z = Math.PI / 2;
    ersGlow.position.set(-28.5, 5.4, 0);
    ersGlow.visible = false;
    root.add(ersGlow);

    const smokeSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: cloudSprayTex,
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

    const spraySystem = createRealisticSpraySystem(cloudSprayTex);
    root.add(spraySystem.group);

    // Lightweight Rounded-Shoulder Tyres + Textured 10-Spoke Alloy Rim Disc
    const wheels: THREE.Mesh[] = [];
    const tyreStripeMats: THREE.MeshStandardMaterial[] = [];
    const brakeDiscMats: THREE.MeshStandardMaterial[] = [];

    const makeWheel = (isRear: boolean, sideSign: number) => {
        const width = isRear ? 5.0 : 3.9;
        const wheel = new THREE.Mesh(isRear ? res.rearTyreGeo : res.frontTyreGeo, tyreMat);
        wheel.castShadow = true;

        const rimFace = new THREE.Mesh(new THREE.CircleGeometry(2.45, 16), rimMat);
        rimFace.position.z = sideSign * (width * 0.45);
        if (sideSign < 0) rimFace.rotation.y = Math.PI;
        wheel.add(rimFace);

        const stripeMat = new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.38 });
        tyreStripeMats.push(stripeMat);
        const stripe = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.22, 6, 18), stripeMat);
        stripe.position.z = sideSign * (width * 0.49);
        wheel.add(stripe);

        const discMat = new THREE.MeshStandardMaterial({
            color: "#44403c",
            emissive: "#f97316",
            emissiveIntensity: 0,
        });
        brakeDiscMats.push(discMat);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(2.1, 12), discMat);
        disc.position.z = -sideSign * (width * 0.45);
        if (sideSign > 0) disc.rotation.y = Math.PI;
        wheel.add(disc);

        return wheel;
    };

    const flPivot = new THREE.Group();
    flPivot.position.set(13.2, 4.15, -10.4);
    const flWheel = makeWheel(false, -1);
    flPivot.add(flWheel);
    proceduralBody.add(flPivot);
    wheels.push(flWheel);

    const frPivot = new THREE.Group();
    frPivot.position.set(13.2, 4.15, 10.4);
    const frWheel = makeWheel(false, 1);
    frPivot.add(frWheel);
    proceduralBody.add(frPivot);
    wheels.push(frWheel);

    const rlWheel = makeWheel(true, -1);
    rlWheel.position.set(-15.2, 4.25, -10.7);
    proceduralBody.add(rlWheel);
    wheels.push(rlWheel);

    const rrWheel = makeWheel(true, 1);
    rrWheel.position.set(-15.2, 4.25, 10.7);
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
}1