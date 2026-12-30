// apps/web/src/engine/renderer3d.ts
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { CAR_TUNING, type GraphicsPreset, type TyreCompound } from "@apex/shared";
import { getPitBoxForSlot, type BuiltTrack, type SampledPoint } from "./tracks/circuits";
import { GRAPHICS_PRESETS } from "./graphicsConfig";
import { buildSculptedCar } from "./carVisuals";
import {
  buildContinuousCircuitBarriers,
  buildRealisticRunoffRibbon,
  buildRealisticScenery,
} from "./environmentBuilder";
import {
  cloneGlbCarWithLivery,
  createCatchFenceTexture,
  createCheckerTexture,
  createCloudSprayTexture,
  createCrowdTexture,
  createFallbackAsphaltTextures,
  createFallbackGroundTexture,
  createNameplateSprite,
  createRacingLineTexture,
  createRainDropTexture,
  createRibbonGeometry,
  createSponsorBannerTexture,
  normalizeGlbCarModel,
  seededRandom,
  updateRealisticSpray,
  type RealisticSpraySystem,
} from "./rendererTextures";

const ASSET_PATHS = {
  HDR_SKY: "/assets/sky.hdr",
  CAR_GLB_PRIMARY: "/assets/race_car.glb",
  CAR_GLB_FALLBACK: "/assets/f1_car.glb",
  GRASS_COLOR: ["/assets/grass/color.webp", "/assets/grass/color.jpg"],
  GRASS_NORMAL: ["/assets/grass/normal.webp", "/assets/grass/normal.jpg"],
  GRASS_ROUGHNESS: ["/assets/grass/roughness.webp", "/assets/grass/roughness.jpg"],
} as const;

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
  inPit?: boolean;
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

/** Pre-baked sunlit cumulus cloud equirectangular sky texture (zero per-pixel shader lag!) */
function createBakedCloudSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // Crisp Rayleigh sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, "#1c4e91");
  grad.addColorStop(0.28, "#3b76bf");
  grad.addColorStop(0.47, "#9fc4e8");
  grad.addColorStop(0.54, "#c8dcf0");
  grad.addColorStop(1.0, "#354a36");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft warm golden sun glow near horizon
  const sunX = w * 0.28;
  const sunY = h * 0.34;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 180);
  sunGlow.addColorStop(0.0, "rgba(255, 250, 232, 0.95)");
  sunGlow.addColorStop(0.18, "rgba(255, 232, 186, 0.52)");
  sunGlow.addColorStop(0.55, "rgba(255, 224, 178, 0.14)");
  sunGlow.addColorStop(1.0, "rgba(255, 224, 178, 0.0)");
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, w, h);

  // Layered soft cumulus cloud banks
  const rand = seededRandom(5519);
  for (let i = 0; i < 42; i++) {
    const cx = rand() * w;
    const cy = 58 + rand() * 165;
    const bankW = 48 + rand() * 90;
    const bankH = 14 + rand() * 24;
    const puffs = 5 + Math.floor(rand() * 5);

    for (let p = 0; p < puffs; p++) {
      const px = cx + (rand() - 0.5) * bankW;
      const py = cy + (rand() - 0.5) * bankH;
      const r = 14 + rand() * 24;

      // Subtle cool underside
      ctx.fillStyle = `rgba(176, 194, 214, ${0.14 + rand() * 0.1})`;
      ctx.beginPath();
      ctx.ellipse(px, py + 4, r * 1.35, r * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit cloud puff top
      const cg = ctx.createRadialGradient(px - 3, py - 4, 2, px, py, r);
      cg.addColorStop(0.0, "rgba(255, 252, 246, 0.68)");
      cg.addColorStop(0.55, "rgba(232, 240, 249, 0.28)");
      cg.addColorStop(1.0, "rgba(232, 240, 249, 0.0)");
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(px, py, r * 1.45, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Horizon atmospheric mist band so hills fade smoothly
  const haze = ctx.createLinearGradient(0, h * 0.42, 0, h * 0.55);
  haze.addColorStop(0.0, "rgba(184, 209, 232, 0.0)");
  haze.addColorStop(1.0, "rgba(184, 209, 232, 0.85)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, h * 0.42, w, h * 0.13);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export class RaceRenderer3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cloudSprayTex: THREE.CanvasTexture;
  private readonly crowdTexture: THREE.CanvasTexture;
  private readonly skyTexture: THREE.CanvasTexture;
  private readonly sunLight: THREE.DirectionalLight;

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
  private graphicsPreset: GraphicsPreset = "MEDIUM";
  private loadedGrassNormal: THREE.Texture | null = null;
  private treeCanopyInstances: THREE.InstancedMesh | null = null;
  private treeTrunkInstances: THREE.InstancedMesh | null = null;
  private fullTreeCount = 0;
  private lineColorFrameCounter = 0;
  private handleContextLost?: (e: Event) => void;
  private handleContextRestored?: () => void;

  private readonly skyDomeMat: THREE.MeshBasicMaterial;
  private readonly skyDomeMesh: THREE.Mesh;
  private readonly skyClearTint = new THREE.Color("#ffffff");
  private readonly skyStormTint = new THREE.Color("#526073");

  private racingLineMesh!: THREE.Mesh;
  private racingLineColors!: Float32Array;
  private idealSpeeds!: Float32Array;
  private racingLineVisible = true;

  private groundMat!: THREE.MeshStandardMaterial;
  private trackAsphaltMat!: THREE.MeshStandardMaterial;
  private readonly rainPoints: THREE.Points;
  private readonly rainPositions: Float32Array;
  private readonly fogDryColor = new THREE.Color("#b8d1e8");
  private readonly fogStormColor = new THREE.Color("#3b4758");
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
    spawnGridSlot = 0,
    initialPreset: GraphicsPreset = "MEDIUM",
    onLoadProgress?: (progress: number, label: string) => void,
    onContextLostChange?: (lost: boolean) => void
  ) {
    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(container.clientHeight || window.innerHeight, 1);
    this.graphicsPreset = initialPreset;
    const presetCfg = GRAPHICS_PRESETS[initialPreset];

    this.cloudSprayTex = createCloudSprayTexture();
    this.crowdTexture = createCrowdTexture();
    this.skyTexture = createBakedCloudSkyTexture();

    this.renderer = new THREE.WebGLRenderer({
      antialias: initialPreset !== "LOW",
      powerPreference: "high-performance",
    });
    const dpr =
      initialPreset === "LOW" && (window.devicePixelRatio || 1) >= 2
        ? 0.85
        : Math.min(window.devicePixelRatio || 1, presetCfg.maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = presetCfg.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.handleContextLost = (e: Event) => {
      e.preventDefault();
      onContextLostChange?.(true);
    };
    this.handleContextRestored = () => {
      onContextLostChange?.(false);
    };
    this.renderer.domElement.addEventListener("webglcontextlost", this.handleContextLost, false);
    this.renderer.domElement.addEventListener(
      "webglcontextrestored",
      this.handleContextRestored,
      false
    );

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2("#b8d1e8", 0.00017);
    this.setupFallbackEnvironment();

    // Fast pre-baked cumulus cloud sky dome
    this.skyDomeMat = new THREE.MeshBasicMaterial({
      map: this.skyTexture,
      color: "#ffffff",
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(10400, 24, 16), this.skyDomeMat);
    this.scene.add(this.skyDomeMesh);

    const initAspect = w / h;
    const initFov = initAspect < 0.9 ? 82 : 62;
    this.camera = new THREE.PerspectiveCamera(initFov, initAspect, 2, 11500);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.16, 0.35, 1.85);
    this.bloomPass.enabled = presetCfg.bloom;
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Golden-hour motorsport lighting
    const hemiLight = new THREE.HemisphereLight("#c9e2ff", "#1c2c1e", 0.55);
    this.scene.add(hemiLight);

    const sun = new THREE.DirectionalLight("#ffe8c8", 2.05);
    sun.position.set(2400, 1800, -1700);
    sun.castShadow = presetCfg.shadows;
    sun.shadow.mapSize.set(presetCfg.shadowMapSize, presetCfg.shadowMapSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.camera.near = 200;
    sun.shadow.camera.far = 8200;
    const d = 5200;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    this.sunLight = sun;
    this.scene.add(sun);

    const isStreet = track.data.id === "azure-harbor";
    this.buildGround(isStreet);
    buildRealisticRunoffRibbon(this.scene, track);
    this.buildCircuit(track);
    this.buildDynamicRacingLine(track);
    this.buildPitLaneAndGarages(track, spawnGridSlot);
    this.buildStartGantry(track);
    buildContinuousCircuitBarriers(this.scene, track);
    this.buildSponsorBridges(track);
    this.buildGrandstandsAndFloodlights(track);

    const scenery = buildRealisticScenery(
      this.scene,
      track,
      initialPreset === "LOW",
      (x, z, clear) => this.isClearOfTrack(x, z, track, clear)
    );
    this.treeCanopyInstances = scenery.treeCanopyInstances;
    this.treeTrunkInstances = scenery.treeTrunkInstances;
    this.fullTreeCount = scenery.fullTreeCount;

    const carRig = buildSculptedCar(playerColor, this.cloudSprayTex, initialPreset === "LOW");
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

    this.setGraphicsPreset(initialPreset);
    this.loadRealAssetsAsync(isStreet, onLoadProgress);

    const spawn = track.data.startGrid[spawnGridSlot] ?? track.data.startGrid[0];
    this.camAngle = spawn.angle;
    const initBack = initAspect < 0.9 ? 116 : 86;
    const initHeight = initAspect < 0.9 ? 40 : 29;
    this.camPos.set(
      spawn.x - Math.cos(spawn.angle) * initBack,
      initHeight,
      spawn.y - Math.sin(spawn.angle) * initBack
    );
    this.camLookAt.set(
      spawn.x + Math.cos(spawn.angle) * 70,
      8,
      spawn.y + Math.sin(spawn.angle) * 70
    );
  }

  setGraphicsPreset(preset: GraphicsPreset): void {
    this.graphicsPreset = preset;
    const cfg = GRAPHICS_PRESETS[preset];
    const dpr =
      preset === "LOW" && (window.devicePixelRatio || 1) >= 2
        ? 0.85
        : Math.min(window.devicePixelRatio || 1, cfg.maxDpr);

    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = cfg.shadows;
    this.sunLight.castShadow = cfg.shadows;
    this.bloomPass.enabled = cfg.bloom;

    const treeCount =
      preset === "LOW" ? Math.min(90, this.fullTreeCount) : this.fullTreeCount;
    if (this.treeCanopyInstances) this.treeCanopyInstances.count = treeCount;
    if (this.treeTrunkInstances) this.treeTrunkInstances.count = treeCount;

    if (this.groundMat) {
      this.groundMat.normalMap = cfg.normalMaps ? this.loadedGrassNormal : null;
      this.groundMat.needsUpdate = true;
    }
    if (!cfg.rainVisible) {
      this.rainPoints.visible = false;
      this.spraySystem.group.visible = false;
    }
  }

  private loadRealAssetsAsync(
    isStreet: boolean,
    onProgress?: (progress: number, label: string) => void
  ): void {
    const totalJobs = isStreet ? 2 : 5;
    let doneJobs = 0;
    const stepDone = (label: string) => {
      doneJobs++;
      onProgress?.(Math.min(1, doneJobs / totalJobs), doneJobs >= totalJobs ? "Ready" : label);
    };

    const loadTexWithFallback = (
      urls: readonly [string, string],
      onLoaded: (tex: THREE.Texture) => void,
      label: string
    ) => {
      const loader = new THREE.TextureLoader();
      loader.load(
        urls[0],
        (tex) => {
          if (this.disposed) {
            tex.dispose();
            return;
          }
          onLoaded(tex);
          stepDone(label);
        },
        undefined,
        () => {
          loader.load(
            urls[1],
            (tex) => {
              if (this.disposed) {
                tex.dispose();
                return;
              }
              onLoaded(tex);
              stepDone(label);
            },
            undefined,
            () => stepDone(label)
          );
        }
      );
    };

    if (this.graphicsPreset !== "HIGH") {
      stepDone("Cloud sky ready");
    } else {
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
          this.scene.environmentIntensity = 0.78;
          this.hasRealHdrSky = true;
          stepDone("Loaded HDR reflections");
        },
        undefined,
        () => stepDone("Using cloud sky")
      );
    }

    const gltfLoader = new GLTFLoader();
    const attachGlb = (scene: THREE.Group) => {
      if (this.disposed) return;
      const normalized = normalizeGlbCarModel(scene);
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
      stepDone("Loaded 3D chassis");
    };

    gltfLoader.load(
      ASSET_PATHS.CAR_GLB_PRIMARY,
      (gltf) => attachGlb(gltf.scene),
      undefined,
      () => {
        gltfLoader.load(
          ASSET_PATHS.CAR_GLB_FALLBACK,
          (gltf) => attachGlb(gltf.scene),
          undefined,
          () => stepDone("Sculpted chassis ready")
        );
      }
    );

    if (!isStreet) {
      const configureGrassTex = (tex: THREE.Texture, isColor: boolean) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(180, 180);
        tex.anisotropy = this.graphicsPreset === "LOW" ? 1 : 4;
        if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      };

      loadTexWithFallback(
        ASSET_PATHS.GRASS_COLOR,
        (tex) => {
          configureGrassTex(tex, true);
          this.groundMat.map = tex;
          this.groundMat.needsUpdate = true;
        },
        "Loaded terrain"
      );

      loadTexWithFallback(
        ASSET_PATHS.GRASS_NORMAL,
        (tex) => {
          configureGrassTex(tex, false);
          this.loadedGrassNormal = tex;
          this.groundMat.normalMap = GRAPHICS_PRESETS[this.graphicsPreset].normalMaps ? tex : null;
          this.groundMat.normalScale.set(1.0, 1.0);
          this.groundMat.needsUpdate = true;
        },
        "Loaded terrain normals"
      );

      loadTexWithFallback(
        ASSET_PATHS.GRASS_ROUGHNESS,
        (tex) => {
          configureGrassTex(tex, false);
          this.groundMat.roughnessMap = tex;
          this.groundMat.needsUpdate = true;
        },
        "Loaded terrain finish"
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
      new THREE.MeshBasicMaterial({ color: "#233726" })
    );
    groundBounce.rotation.x = -Math.PI / 2;
    groundBounce.position.y = -8;
    envScene.add(groundBounce);

    const rt = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = rt.texture;
    pmrem.dispose();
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
        mat.color.set("#1f2228");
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
    const isLow = this.graphicsPreset === "LOW";
    const isPortrait = this.camera.aspect < 0.9;

    this.carGroup.position.set(car.x, 0.28, car.y);
    this.carGroup.rotation.y = -car.angle;

    const targetPitch = car.braking ? -0.028 : car.ersActive ? 0.018 : 0;
    const targetRoll = -car.steerAngle * Math.min(1, Math.abs(car.speed) / 360) * 0.042;
    this.carGroup.rotation.z += (targetPitch - this.carGroup.rotation.z) * 0.16;
    this.carGroup.rotation.x += (targetRoll - this.carGroup.rotation.x) * 0.16;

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
    this.brakeLightMat.emissiveIntensity = car.braking ? 4.2 : 0.6;

    const wingDmg = car.frontWingDamage ?? 0;
    this.frontWingMesh.visible = wingDmg < 65;
    this.frontWingMesh.rotation.y = wingDmg >= 30 ? 0.28 : 0;
    this.frontWingMesh.rotation.z = wingDmg >= 30 ? -0.18 : 0;

    const bodyDmg = car.chassisDamage ?? 0;
    this.smokeSprite.visible = !isLow && bodyDmg >= 40;
    if (this.smokeSprite.visible) {
      const puff = (performance.now() * 0.0025) % 1;
      const s = 14 + puff * 22;
      this.smokeSprite.scale.set(s, s, 1);
      this.smokeSprite.position.set(-24 - puff * 18, 9 + puff * 9, (Math.random() - 0.5) * 2);
      (this.smokeSprite.material as THREE.SpriteMaterial).opacity = (1 - puff) * 0.52;
    }

    if (isLow) {
      this.spraySystem.group.visible = false;
    } else {
      updateRealisticSpray(this.spraySystem, car.speed, trackWetness, dt);
    }

    const absSpeed = Math.abs(car.speed);
    this.lineColorFrameCounter++;
    if (this.racingLineVisible && this.racingLineMesh && this.lineColorFrameCounter >= 6) {
      this.lineColorFrameCounter = 0;
      this.updateDynamicRacingLineColors(absSpeed, trackWetness);
    }

    if (this.trackAsphaltMat) {
      this.trackAsphaltMat.roughness = 0.88 - trackWetness * 0.72;
      this.trackAsphaltMat.metalness = trackWetness * 0.52;
    }

    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const speedRatio = Math.min(absSpeed / CAR_TUNING.MAX_SPEED, 1);

    const portraitFovBoost = isPortrait ? Math.min(26, (0.9 - this.camera.aspect) * 58) : 0;
    const portraitDistBoost = isPortrait ? 32 : 0;
    const portraitHeightBoost = isPortrait ? 13 : 0;

    if (this.cameraMode === "CHASE") {
      const yawLerp = 1 - Math.exp(-18.0 * safeDt);
      this.camAngle += shortestAngleDelta(this.camAngle, car.angle) * yawLerp;

      const fx = Math.cos(this.camAngle);
      const fz = Math.sin(this.camAngle);

      const distBehind = 80 + portraitDistBoost + speedRatio * 10;
      const height = 26 + portraitHeightBoost + speedRatio * 2.5;
      const desiredPos = new THREE.Vector3(
        car.x - fx * distBehind,
        height,
        car.y - fz * distBehind
      );
      const desiredLook = new THREE.Vector3(
        car.x + Math.cos(car.angle) * (isPortrait ? 110 : 90),
        7.5,
        car.y + Math.sin(car.angle) * (isPortrait ? 110 : 90)
      );

      const posLerp = 1 - Math.exp(-22 * safeDt);
      this.camPos.lerp(desiredPos, posLerp);
      this.camLookAt.lerp(desiredLook, posLerp);

      const targetFov = 58 + portraitFovBoost + speedRatio * 13 + (car.ersActive ? 3 : 0);
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-8 * safeDt));
      this.camera.updateProjectionMatrix();
    } else {
      this.camAngle = car.angle;
      const fx = Math.cos(car.angle);
      const fz = Math.sin(car.angle);

      this.camPos.set(car.x - fx * 10, 14.5, car.y - fz * 10);
      this.camLookAt.set(car.x + fx * 120, 7.5, car.y + fz * 120);

      const targetFov = 68 + portraitFovBoost * 0.75 + speedRatio * 14 + (car.ersActive ? 5 : 0);
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * safeDt));
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.camPos);

    if (onKerb && absSpeed > 90) {
      this.camera.position.y += Math.sin(performance.now() * 0.085) * 0.28;
    }

    if (impactShake > 0.05) {
      this.camera.position.y += Math.sin(performance.now() * 0.09) * 3.5 * impactShake;
      this.camera.position.x += Math.cos(performance.now() * 0.11) * 3.0 * impactShake;
    }

    this.camera.lookAt(this.camLookAt);
    this.skyDomeMesh.position.set(this.camera.position.x, 0, this.camera.position.z);
    // Gentle cloud drift at zero GPU shader cost
    this.skyDomeMesh.rotation.y += safeDt * 0.004;

    const scPulse = 2.5 + Math.sin(performance.now() * 0.018) * 2.2;
    const activeIds = new Set<string>();
    for (const r of rivals) {
      activeIds.add(r.id);
      let rig = this.rivalRigs.get(r.id);
      if (!rig) {
        const built = buildSculptedCar(r.color, this.cloudSprayTex, isLow);

        let scLightBarMat: THREE.MeshStandardMaterial | undefined;
        if (r.id === "safety-car") {
          scLightBarMat = new THREE.MeshStandardMaterial({
            color: "#f59e0b",
            emissive: "#f59e0b",
            emissiveIntensity: 3.8,
          });
          const bar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 10), scLightBarMat);
          bar.position.set(-4, 11.8, 0);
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
        rig.root.position.set(r.x, 0.28, r.y);
        rig.root.rotation.y = -r.angle;
        this.scene.add(rig.root);
        this.rivalRigs.set(r.id, rig);
      }

      rig.root.visible = true;

      const dxR = r.x - rig.root.position.x;
      const dzR = r.y - rig.root.position.z;
      if (dxR * dxR + dzR * dzR > 260 * 260) {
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

      rig.brakeLightMat.emissiveIntensity = r.braking ? 4.0 : 0.6;
      for (const dm of rig.brakeDiscMats) {
        dm.emissiveIntensity = r.braking && Math.abs(r.speed) > 90 ? 2.6 : 0;
      }

      if (isLow) {
        rig.spraySystem.group.visible = false;
      } else {
        updateRealisticSpray(rig.spraySystem, r.speed, trackWetness, dt);
      }

      if (rig.scLightBarMat) rig.scLightBarMat.emissiveIntensity = scPulse;

      const rDmg = r.damage ?? 0;
      rig.frontWing.visible = rDmg < 60;
      rig.frontWing.rotation.y = rDmg >= 28 ? 0.28 : 0;
      rig.frontWing.rotation.z = rDmg >= 28 ? -0.18 : 0;
      rig.smokeSprite.visible = !isLow && rDmg >= 35;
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

    // Smooth storm sky darkening via single material tint (zero shader cost!)
    const overcast = Math.max(rainIntensity, trackWetness * 0.55);
    this.skyDomeMat.color.copy(this.skyClearTint).lerp(this.skyStormTint, overcast * 0.85);
    if (this.hasRealHdrSky) {
      this.scene.environmentIntensity = (1.0 - overcast * 0.45) * 0.78;
    }

    this.workingFogColor.copy(this.fogDryColor).lerp(this.fogStormColor, overcast);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.workingFogColor);
      this.scene.fog.density = 0.00017 + rainIntensity * 0.00022;
    }

    this.rainPoints.visible =
      GRAPHICS_PRESETS[this.graphicsPreset].rainVisible && rainIntensity > 0.03;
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

    if (this.bloomPass.enabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.handleContextLost) {
      this.renderer.domElement.removeEventListener("webglcontextlost", this.handleContextLost);
    }
    if (this.handleContextRestored) {
      this.renderer.domElement.removeEventListener(
        "webglcontextrestored",
        this.handleContextRestored
      );
    }

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Sprite) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          m.dispose();
        }
      }
    });

    this.cloudSprayTex.dispose();
    this.crowdTexture.dispose();
    this.skyTexture.dispose();
    this.loadedGrassNormal?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }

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

    const geo = createRibbonGeometry(apexPoints, 9.5, 9.5, 0.34, true);
    const vertCount = (n + 1) * 2;
    this.racingLineColors = new Float32Array(vertCount * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(this.racingLineColors, 3));

    const mat = new THREE.MeshBasicMaterial({
      map: createRacingLineTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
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

    const { map, bumpMap } = createFallbackAsphaltTextures();
    const trackGeo = createRibbonGeometry(track.samples, halfW, halfW, 0.24, true);
    this.trackAsphaltMat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.85,
      roughness: 0.88,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const trackMesh = new THREE.Mesh(trackGeo, this.trackAsphaltMat);
    trackMesh.receiveShadow = true;
    this.scene.add(trackMesh);

    this.buildInstancedKerbs(track.samples, halfW, track.data.kerbWidth);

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

      const frontBar = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 26), gridMat);
      frontBar.rotation.x = -Math.PI / 2;
      frontBar.position.set(27, 0, 0);
      box.add(frontBar);

      for (const side of [-1, 1]) {
        const sideBar = new THREE.Mesh(new THREE.PlaneGeometry(20, 2.0), gridMat);
        sideBar.rotation.x = -Math.PI / 2;
        sideBar.position.set(17, 0, side * 13);
        box.add(sideBar);
      }
      this.scene.add(box);
    }
  }

  /** Batched 2-draw-call InstancedMesh kerbs (replaces ~250 separate kerb meshes!) */
  private buildInstancedKerbs(samples: SampledPoint[], halfW: number, kerbW: number): void {
    const threshold = 0.022;
    const redMatrices: THREE.Matrix4[] = [];
    const whiteMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const next = samples[(i + 1) % samples.length];
      if (Math.abs(s.curvature) < threshold) continue;

      const side = s.curvature > 0 ? 1 : -1;
      const offset = side * (halfW + kerbW * 0.42);

      const x1 = s.x + s.nx * offset;
      const z1 = s.y + s.ny * offset;
      const x2 = next.x + next.nx * offset;
      const z2 = next.y + next.ny * offset;

      const segLen = Math.hypot(x2 - x1, z2 - z1) + 1.5;
      const midX = (x1 + x2) * 0.5;
      const midZ = (z1 + z2) * 0.5;
      const segAngle = Math.atan2(z2 - z1, x2 - x1);

      dummy.position.set(midX, 0.55, midZ);
      dummy.rotation.set(0, -segAngle, 0);
      dummy.scale.set(segLen, 1.1, kerbW);
      dummy.updateMatrix();

      if (Math.floor(i / 2) % 2 === 0) redMatrices.push(dummy.matrix.clone());
      else whiteMatrices.push(dummy.matrix.clone());
    }

    const unitBox = new THREE.BoxGeometry(1, 1, 1);

    if (redMatrices.length > 0) {
      const redInst = new THREE.InstancedMesh(
        unitBox,
        new THREE.MeshStandardMaterial({ color: "#b01e24", roughness: 0.82 }),
        redMatrices.length
      );
      redMatrices.forEach((m, idx) => redInst.setMatrixAt(idx, m));
      redInst.receiveShadow = true;
      this.scene.add(redInst);
    }

    if (whiteMatrices.length > 0) {
      const whiteInst = new THREE.InstancedMesh(
        unitBox,
        new THREE.MeshStandardMaterial({ color: "#d4d8e0", roughness: 0.84 }),
        whiteMatrices.length
      );
      whiteMatrices.forEach((m, idx) => whiteInst.setMatrixAt(idx, m));
      whiteInst.receiveShadow = true;
      this.scene.add(whiteInst);
    }
  }

  private buildPitLaneAndGarages(track: BuiltTrack, playerGridSlot = 0): void {
    const pts = track.pitSamples;
    const withNormals = pts.map((p, i) => {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: p.x, y: p.y, nx: -dy / len, ny: dx / len };
    });

    const pitGeo = createRibbonGeometry(withNormals, 38, 38, 0.16, false);
    const pitMat = new THREE.MeshStandardMaterial({
      color: "#1f2228",
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.receiveShadow = true;
    this.scene.add(pitMesh);

    const pw = track.data.pitWall;
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(pw.length, 10.5, 9),
      new THREE.MeshStandardMaterial({ color: "#4b525c", roughness: 0.9 })
    );
    wall.position.set(pw.x, 5.25, pw.y);
    wall.castShadow = true;
    wall.receiveShadow = true;
    this.scene.add(wall);

    const wallTrim = new THREE.Mesh(
      new THREE.BoxGeometry(pw.length, 1.4, 9.4),
      new THREE.MeshStandardMaterial({ color: "#b91c1c", roughness: 0.65 })
    );
    wallTrim.position.set(pw.x, 10.6, pw.y);
    this.scene.add(wallTrim);

    const shelterMat = new THREE.MeshStandardMaterial({ color: "#181b22", roughness: 0.5 });
    const shelterGlass = new THREE.MeshStandardMaterial({
      color: "#38bdf8",
      roughness: 0.15,
      metalness: 0.7,
      transparent: true,
      opacity: 0.45,
    });
    for (let sx = -420; sx <= 420; sx += 280) {
      const shelter = new THREE.Mesh(new THREE.BoxGeometry(64, 14, 14), shelterMat);
      shelter.position.set(pw.x + sx, 16, pw.y + 8);
      this.scene.add(shelter);

      const glass = new THREE.Mesh(new THREE.BoxGeometry(58, 7, 1.2), shelterGlass);
      glass.position.set(pw.x + sx, 16, pw.y + 1);
      this.scene.add(glass);
    }

    const fenceTex = createCatchFenceTexture();
    fenceTex.repeat.set(Math.round(pw.length / 45), 1);
    const pitFence = new THREE.Mesh(
      new THREE.PlaneGeometry(pw.length, 20),
      new THREE.MeshBasicMaterial({
        map: fenceTex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    pitFence.position.set(pw.x, 21, pw.y);
    this.scene.add(pitFence);

    const box = track.pitBoxPoint;
    const garageLen = Math.min(960, pw.length * 0.65);
    const garageZ = box.y + 82;

    const paddockBuilding = new THREE.Mesh(
      new THREE.BoxGeometry(garageLen, 48, 78),
      new THREE.MeshStandardMaterial({ color: "#151921", roughness: 0.6, metalness: 0.25 })
    );
    paddockBuilding.position.set(box.x, 24, garageZ);
    paddockBuilding.castShadow = true;
    paddockBuilding.receiveShadow = true;
    this.scene.add(paddockBuilding);

    const glassBand = new THREE.Mesh(
      new THREE.BoxGeometry(garageLen - 24, 13, 2),
      new THREE.MeshStandardMaterial({ color: "#1e3a5f", roughness: 0.12, metalness: 0.9 })
    );
    glassBand.position.set(box.x, 36, garageZ - 39.2);
    this.scene.add(glassBand);

    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(garageLen + 18, 2.8, 30),
      new THREE.MeshStandardMaterial({ color: "#333a45", roughness: 0.45, metalness: 0.5 })
    );
    canopy.position.set(box.x, 25.5, garageZ - 47);
    canopy.castShadow = true;
    this.scene.add(canopy);

    const teamColors = ["#b91c1c", "#1d4ed8", "#0f766e", "#c2410c", "#b45309", "#15803d"];
    const bayLightMat = new THREE.MeshStandardMaterial({
      color: "#fff7ed",
      emissive: "#fef3c7",
      emissiveIntensity: 1.8,
    });
    const bayCount = 6;
    const baySpacing = (garageLen - 60) / bayCount;
    for (let i = 0; i < bayCount; i++) {
      const bx = box.x - (garageLen - 60) * 0.5 + (i + 0.5) * baySpacing;
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(baySpacing * 0.72, 18, 2),
        new THREE.MeshStandardMaterial({ color: "#0b0d11", roughness: 0.9 })
      );
      door.position.set(bx, 9, garageZ - 39.2);
      this.scene.add(door);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(baySpacing * 0.62, 1.2, 1.2), bayLightMat);
      strip.position.set(bx, 18.2, garageZ - 39.6);
      this.scene.add(strip);

      const header = new THREE.Mesh(
        new THREE.BoxGeometry(baySpacing * 0.78, 3.8, 2.4),
        new THREE.MeshStandardMaterial({ color: teamColors[i % teamColors.length], roughness: 0.55 })
      );
      header.position.set(bx, 21.2, garageZ - 39.3);
      this.scene.add(header);
    }

    for (let slot = 0; slot < 8; slot++) {
      const bay = getPitBoxForSlot(track, slot);
      const isMine = slot === playerGridSlot % 8;

      const bayMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(88, 46),
        new THREE.MeshStandardMaterial({
          color: isMine ? "#facc15" : "#94a3b8",
          transparent: true,
          opacity: isMine ? 0.5 : 0.12,
          side: THREE.DoubleSide,
        })
      );
      bayMesh.rotation.x = -Math.PI / 2;
      bayMesh.position.set(bay.x, 0.28, bay.y);
      this.scene.add(bayMesh);

      if (isMine) {
        const borderMat = new THREE.MeshBasicMaterial({ color: "#facc15", side: THREE.DoubleSide });
        const topLine = new THREE.Mesh(new THREE.PlaneGeometry(92, 3), borderMat);
        topLine.rotation.x = -Math.PI / 2;
        topLine.position.set(bay.x, 0.32, bay.y - 23);
        this.scene.add(topLine);

        const botLine = new THREE.Mesh(new THREE.PlaneGeometry(92, 3), borderMat);
        botLine.rotation.x = -Math.PI / 2;
        botLine.position.set(bay.x, 0.32, bay.y + 23);
        this.scene.add(botLine);

        const beaconMat = new THREE.MeshStandardMaterial({
          color: "#facc15",
          emissive: "#facc15",
          emissiveIntensity: 2.2,
        });
        for (const cx of [-44, 44]) {
          for (const cz of [-23, 23]) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 9, 8), beaconMat);
            post.position.set(bay.x + cx, 4.5, bay.y + cz);
            this.scene.add(post);
          }
        }

        const marker = createNameplateSprite("YOUR PIT", "#facc15");
        marker.position.set(bay.x, 22, bay.y);
        marker.scale.set(30, 7.5, 1);
        this.scene.add(marker);
      }
    }
  }

  private buildStartGantry(track: BuiltTrack): void {
    const sf = track.samples[track.startFinishIndex];
    const sfAngle = Math.atan2(sf.ty, sf.tx);
    const span = track.data.trackWidth + 56;

    const gantry = new THREE.Group();
    gantry.position.set(sf.x, 0, sf.y);
    gantry.rotation.y = -sfAngle;

    const steelMat = new THREE.MeshStandardMaterial({
      color: "#64748b",
      metalness: 0.78,
      roughness: 0.32,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: "#14171d",
      metalness: 0.45,
      roughness: 0.45,
    });

    for (const side of [-1, 1]) {
      for (const xOff of [-4, 4]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.0, 66, 8), steelMat);
        leg.position.set(xOff, 33, side * span * 0.5);
        leg.castShadow = true;
        gantry.add(leg);
      }
    }

    const headerBannerMat = new THREE.MeshStandardMaterial({
      map: createSponsorBannerTexture("APEX PITWALL GP", "#12151c", "#f8fafc"),
      roughness: 0.45,
      metalness: 0.2,
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12, 13, span + 18), headerBannerMat);
    beam.position.set(0, 61, 0);
    beam.castShadow = true;
    gantry.add(beam);

    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(13, 2.2, span + 18),
      new THREE.MeshStandardMaterial({ color: "#dc2626", roughness: 0.4 })
    );
    accent.position.set(0, 68.2, 0);
    gantry.add(accent);

    const lightBarRail = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 120), steelMat);
    lightBarRail.position.set(0, 52, 0);
    gantry.add(lightBarRail);

    for (let i = -2; i <= 2; i++) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(7.5, 13.5, 11), darkMat);
      pod.position.set(0, 46, i * 23);
      gantry.add(pod);

      const lampMat = new THREE.MeshStandardMaterial({
        color: "#1f2228",
        emissive: "#000000",
        emissiveIntensity: 0,
      });
      this.startLightMats.push(lampMat);

      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 8.2, 12), lampMat);
      lamp.rotation.z = Math.PI / 2;
      lamp.position.set(0, 44.5, i * 23);
      gantry.add(lamp);
    }

    this.scene.add(gantry);
  }

  private buildSponsorBridges(track: BuiltTrack): void {
    const banners = [
      { text: "APEX PITWALL GP", bg: "#14171f", fg: "#f1f5f9" },
      { text: "SLIPSTREAM ZONE", bg: "#991b1b", fg: "#f8fafc" },
      { text: "VELOCE MOTORSPORT", bg: "#0f172a", fg: "#facc15" },
      { text: "HYBRID ERS BOOST", bg: "#0c4a6e", fg: "#f0f9ff" },
    ];

    const n = track.samples.length;
    const span = track.data.trackWidth + 46;
    const pillarMat = new THREE.MeshStandardMaterial({
      color: "#475569",
      metalness: 0.7,
      roughness: 0.35,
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
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 56, 8), pillarMat);
        leg.position.set(0, 28, side * span * 0.5);
        leg.castShadow = true;
        bridge.add(leg);
      }

      const bannerMat = new THREE.MeshStandardMaterial({
        map: createSponsorBannerTexture(bCfg.text, bCfg.bg, bCfg.fg),
        roughness: 0.55,
      });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(11, 15, span + 12), bannerMat);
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

    const poleMat = new THREE.MeshStandardMaterial({ color: "#64748b", metalness: 0.72 });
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

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 3.6, 120, 6), poleMat);
      pole.position.set(tx, 60, tz);
      this.scene.add(pole);

      const head = new THREE.Mesh(new THREE.BoxGeometry(22, 10, 6), lampMat);
      head.position.set(tx, 122, tz);
      head.rotation.y = -Math.atan2(s.ty, s.tx);
      this.scene.add(head);
    }
  }

  private addGrandstand(x: number, z: number, length: number, rotY: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotY;

    const frontWallMat = new THREE.MeshStandardMaterial({
      map: createSponsorBannerTexture("APEX GRAND PRIX • RACE WEEKEND", "#181c24", "#e2e8f0"),
      roughness: 0.7,
    });
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(length, 9, 4), frontWallMat);
    frontWall.position.set(0, 4.5, 34);
    group.add(frontWall);

    const rearWall = new THREE.Mesh(
      new THREE.BoxGeometry(length, 48, 16),
      new THREE.MeshStandardMaterial({ color: "#1e232c", roughness: 0.75 })
    );
    rearWall.position.set(0, 24, -24);
    rearWall.castShadow = true;
    rearWall.receiveShadow = true;
    group.add(rearWall);

    const vipGlass = new THREE.Mesh(
      new THREE.BoxGeometry(length - 16, 10, 1.5),
      new THREE.MeshStandardMaterial({ color: "#1e3a5f", metalness: 0.85, roughness: 0.15 })
    );
    vipGlass.position.set(0, 42, -15.5);
    group.add(vipGlass);

    const seatingDeck = new THREE.Mesh(
      new THREE.BoxGeometry(length - 8, 5, 62),
      new THREE.MeshStandardMaterial({ map: this.crowdTexture, roughness: 0.92 })
    );
    seatingDeck.position.set(0, 22, 6);
    seatingDeck.rotation.x = 0.56;
    seatingDeck.receiveShadow = true;
    group.add(seatingDeck);

    const steelMat = new THREE.MeshStandardMaterial({
      color: "#64748b",
      metalness: 0.72,
      roughness: 0.32,
    });
    const colCount = Math.max(3, Math.floor(length / 120));
    for (let i = 0; i <= colCount; i++) {
      const cx = -length * 0.48 + (i / colCount) * (length * 0.96);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.4, 58, 6), steelMat);
      col.position.set(cx, 29, -28);
      group.add(col);

      const rib = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 92), steelMat);
      rib.position.set(cx, 56, 8);
      rib.rotation.x = -0.1;
      group.add(rib);
    }

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(length + 14, 2.4, 92),
      new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.45, metalness: 0.35 })
    );
    roof.position.set(0, 58, 8);
    roof.rotation.x = -0.1;
    roof.castShadow = true;
    group.add(roof);

    this.scene.add(group);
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
}