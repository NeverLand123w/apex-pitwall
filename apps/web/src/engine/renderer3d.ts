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
import {
  cloneGlbCarWithLivery,
  createBarrierTexture,
  createBrakingBoardTexture,
  createBuildingFacadeTexture,
  createCatchFenceTexture,
  createCheckerTexture,
  createCloudSprayTexture,
  createCrowdTexture,
  createFallbackAsphaltTextures,
  createFallbackGroundTexture,
  createNameplateSprite,
  createPanoramicMountainRing,
  createRacingLineTexture,
  createRainDropTexture,
  createRealisticSpraySystem,
  createRealisticTreeTexture,
  createRibbonGeometry,
  createSponsorBannerTexture,
  createStarTreeCardGeometry,
  normalizeGlbCarModel,
  seededRandom,
  updateRealisticSpray,
  type RealisticSpraySystem,
} from "./rendererTextures";

const ASSET_PATHS = {
  HDR_SKY: "/assets/sky.hdr",
  CAR_GLB_PRIMARY: "/assets/race_car.glb",
  CAR_GLB_FALLBACK: "/assets/f1_car.glb",
  ASPHALT_COLOR: ["/assets/asphalt/color.webp", "/assets/asphalt/color.jpg"],
  ASPHALT_NORMAL: ["/assets/asphalt/normal.webp", "/assets/asphalt/normal.jpg"],
  ASPHALT_ROUGHNESS: ["/assets/asphalt/roughness.webp", "/assets/asphalt/roughness.jpg"],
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

export class RaceRenderer3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cloudSprayTex: THREE.CanvasTexture;
  private readonly crowdTexture: THREE.CanvasTexture;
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
  private loadedAsphaltNormal: THREE.Texture | null = null;
  private loadedGrassNormal: THREE.Texture | null = null;
  private treeInstances: THREE.InstancedMesh | null = null;
  private fullTreeCount = 0;
  private lineColorFrameCounter = 0;
  private handleContextLost?: (e: Event) => void;
  private handleContextRestored?: () => void;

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
    this.renderer.toneMappingExposure = 1.02;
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
    this.scene.fog = new THREE.FogExp2("#c8dff2", 0.00016);
    this.setupFallbackEnvironment();

    const sky = this.createSkyDome();
    this.skyDomeMesh = sky.mesh;
    this.skyDomeMat = sky.mat;
    this.scene.add(this.skyDomeMesh);

    const initAspect = w / h;
    const initFov = initAspect < 0.9 ? 82 : 62;
    this.camera = new THREE.PerspectiveCamera(initFov, initAspect, 2, 10500);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.16, 0.35, 1.85);
    this.bloomPass.enabled = presetCfg.bloom;
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    const hemiLight = new THREE.HemisphereLight("#d8ecff", "#2f4733", 0.72);
    this.scene.add(hemiLight);

    const sun = new THREE.DirectionalLight("#fff3dc", 1.55);
    sun.position.set(2200, 2100, -1600);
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
    this.buildCircuit(track);
    this.buildDynamicRacingLine(track);
    this.buildPitLaneAndGarages(track, spawnGridSlot);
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

    if (this.treeInstances) {
      this.treeInstances.count =
        preset === "LOW" ? Math.min(80, this.fullTreeCount) : this.fullTreeCount;
    }

    if (this.trackAsphaltMat) {
      this.trackAsphaltMat.normalMap = cfg.normalMaps ? this.loadedAsphaltNormal : null;
      this.trackAsphaltMat.needsUpdate = true;
    }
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
    const totalJobs = isStreet ? 5 : 8;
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

    if (this.graphicsPreset === "LOW") {
      stepDone("Fast sky enabled");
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
          this.scene.background = hdrTex;
          this.skyDomeMesh.visible = false;
          this.hasRealHdrSky = true;
          stepDone("Loaded sky lighting");
        },
        undefined,
        () => stepDone("Using procedural sky")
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
          () => stepDone("Using procedural chassis")
        );
      }
    );

    const configureTrackTex = (tex: THREE.Texture, isColor: boolean) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 1);
      tex.anisotropy = this.graphicsPreset === "LOW" ? 2 : 8;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    };

    loadTexWithFallback(
      ASSET_PATHS.ASPHALT_COLOR,
      (tex) => {
        configureTrackTex(tex, true);
        this.trackAsphaltMat.map = tex;
        this.trackAsphaltMat.needsUpdate = true;
      },
      "Loaded asphalt"
    );

    loadTexWithFallback(
      ASSET_PATHS.ASPHALT_NORMAL,
      (tex) => {
        configureTrackTex(tex, false);
        this.loadedAsphaltNormal = tex;
        this.trackAsphaltMat.bumpMap = null;
        this.trackAsphaltMat.normalMap = GRAPHICS_PRESETS[this.graphicsPreset].normalMaps
          ? tex
          : null;
        this.trackAsphaltMat.normalScale.set(1.2, 1.2);
        this.trackAsphaltMat.needsUpdate = true;
      },
      "Loaded track normals"
    );

    loadTexWithFallback(
      ASSET_PATHS.ASPHALT_ROUGHNESS,
      (tex) => {
        configureTrackTex(tex, false);
        this.trackAsphaltMat.roughnessMap = tex;
        this.trackAsphaltMat.needsUpdate = true;
      },
      "Loaded track surface"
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

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(9200, 20, 12), mat);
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
    this.brakeLightMat.emissiveIntensity = car.braking ? 4.2 : 0.4;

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
      this.trackAsphaltMat.roughness = 0.88 - trackWetness * 0.74;
      this.trackAsphaltMat.metalness = trackWetness * 0.55;
    }

    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const speedRatio = Math.min(absSpeed / CAR_TUNING.MAX_SPEED, 1);

    // Portrait mobile FOV & pullback so the track and cars stay properly scaled (never zoomed-in)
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

    const scPulse = 2.5 + Math.sin(performance.now() * 0.018) * 2.2;
    const activeIds = new Set<string>();
    for (const r of rivals) {
      activeIds.add(r.id);
      let rig = this.rivalRigs.get(r.id);
      if (!rig) {
        const built = this.buildCar(r.color);
        if (r.name) {
          const nameplate = createNameplateSprite(r.name, r.color);
          if (isPortrait) {
            nameplate.scale.set(22, 5.5, 1);
            nameplate.position.set(0, 19, 0);
          }
          built.root.add(nameplate);
        }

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

      rig.brakeLightMat.emissiveIntensity = r.braking ? 4.0 : 0.4;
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

    const overcast = Math.max(rainIntensity, trackWetness * 0.55);
    this.skyDomeMat.uniforms.uStorm.value = overcast;
    if (this.hasRealHdrSky) {
      this.scene.backgroundIntensity = 1.0 - overcast * 0.55;
      this.scene.environmentIntensity = 1.0 - overcast * 0.45;
    }

    this.workingFogColor.copy(this.fogDryColor).lerp(this.fogStormColor, overcast);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.workingFogColor);
      this.scene.fog.density = 0.00016 + rainIntensity * 0.00022;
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
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          for (const val of Object.values(m)) {
            if (val instanceof THREE.Texture) val.dispose();
          }
          m.dispose();
        }
      }
    });

    this.cloudSprayTex.dispose();
    this.crowdTexture.dispose();
    this.loadedAsphaltNormal?.dispose();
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
      color: track.data.id === "azure-harbor" ? "#4b5058" : "#5e574e",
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
      color: "#27272a",
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.receiveShadow = true;
    this.scene.add(pitMesh);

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

    for (let slot = 0; slot < 8; slot++) {
      const bay = getPitBoxForSlot(track, slot);
      const isMine = slot === playerGridSlot % 8;

      const bayMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(88, 46),
        new THREE.MeshStandardMaterial({
          color: isMine ? "#facc15" : "#94a3b8",
          transparent: true,
          opacity: isMine ? 0.55 : 0.14,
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
            const post = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 10, 8), beaconMat);
            post.position.set(bay.x + cx, 5, bay.y + cz);
            this.scene.add(post);
          }
        }

        const marker = createNameplateSprite("YOUR PIT", "#facc15");
        marker.position.set(bay.x, 24, bay.y);
        marker.scale.set(34, 8.5, 1);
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

  private buildCornerBarriersAndBrakingBoards(track: BuiltTrack): void {
    const samples = track.samples;
    const n = samples.length;
    const halfW = track.data.trackWidth * 0.5;
    const isStreet = track.data.id === "azure-harbor";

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

        const offset = side * (halfW + (isStreet ? 18 : 40));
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
      { text: "SLIPSTREAM ZONE", bg: "#9b2226", fg: "#e4e4e7" },
      { text: "APEX CHAMPIONSHIP", bg: "#0f172a", fg: "#eab308" },
      { text: "HYBRID ERS BOOST", bg: "#0c4a6e", fg: "#e4e4e7" },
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

  private addGrandstand(x: number, z: number, length: number, rotY: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotY;

    const rearWall = new THREE.Mesh(
      new THREE.BoxGeometry(length, 46, 16),
      new THREE.MeshStandardMaterial({ color: "#3b3f47", roughness: 0.85 })
    );
    rearWall.position.set(0, 23, -24);
    rearWall.castShadow = true;
    rearWall.receiveShadow = true;
    group.add(rearWall);

    const seatingDeck = new THREE.Mesh(
      new THREE.BoxGeometry(length - 8, 6, 62),
      new THREE.MeshStandardMaterial({ map: this.crowdTexture, roughness: 0.9 })
    );
    seatingDeck.position.set(0, 22, 6);
    seatingDeck.rotation.x = 0.56;
    seatingDeck.receiveShadow = true;
    group.add(seatingDeck);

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

  private buildRealisticEnvironment(track: BuiltTrack): void {
    const rand = seededRandom(track.data.id.length * 1337 + 42);
    const halfW = track.data.trackWidth * 0.5;
    const isStreet = track.data.id === "azure-harbor";

    this.scene.add(createPanoramicMountainRing(isStreet));

    if (isStreet) {
      const sea = new THREE.Mesh(
        new THREE.PlaneGeometry(22000, 8000),
        new THREE.MeshStandardMaterial({ color: "#026aa7", roughness: 0.14, metalness: 0.62 })
      );
      sea.rotation.x = -Math.PI / 2;
      sea.position.set(0, 0.15, 5200);
      this.scene.add(sea);

      const yachtHullMat = new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        roughness: 0.3,
        metalness: 0.25,
      });
      const yachtDeckMat = new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.3 });
      for (let i = 0; i < 16; i++) {
        const yx = -3600 + i * 480 + (rand() - 0.5) * 140;
        const yz = 2600 + rand() * 1200;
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
      const bldgMesh = new THREE.InstancedMesh(bldgGeo, bldgMat, 160);
      const palette = ["#cbd5e1", "#e5d5b5", "#e2c4a8", "#b8c2cc", "#d9c89e", "#94a3b8"];
      const color = new THREE.Color();
      const dummy = new THREE.Object3D();

      let placed = 0;
      for (let attempt = 0; attempt < 1100 && placed < 160; attempt++) {
        const sample = track.samples[Math.floor(rand() * track.samples.length)];
        const side = rand() > 0.5 ? 1 : -1;
        const dist = halfW + 125 + rand() * 680;
        const bx = sample.x + sample.nx * side * dist + (rand() - 0.5) * 180;
        const bz = sample.y + sample.ny * side * dist + (rand() - 0.5) * 180;

        if (bz > 2350) continue;
        if (!this.isClearOfTrack(bx, bz, track, halfW + 100)) continue;

        const w = 70 + rand() * 85;
        const d = 70 + rand() * 85;
        const h = 95 + rand() * 230;

        dummy.position.set(bx, h * 0.5, bz);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.scale.set(w, h, d);
        dummy.updateMatrix();
        bldgMesh.setMatrixAt(placed, dummy.matrix);
        bldgMesh.setColorAt(placed, color.set(palette[placed % palette.length]));
        placed++;
      }
      bldgMesh.count = placed;
      bldgMesh.castShadow = false;
      bldgMesh.receiveShadow = true;
      this.scene.add(bldgMesh);
    } else {
      const isCypress = track.data.id === "veloce-ring";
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
      for (let attempt = 0; attempt < 3000 && placed < maxTrees; attempt++) {
        const nearTrack = rand() < 0.72;
        let tx: number;
        let tz: number;

        if (nearTrack) {
          const s = track.samples[Math.floor(rand() * track.samples.length)];
          const side = rand() > 0.5 ? 1 : -1;
          const dist = halfW + 105 + rand() * 580;
          tx = s.x + s.nx * side * dist + (rand() - 0.5) * 160;
          tz = s.y + s.ny * side * dist + (rand() - 0.5) * 160;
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

      this.fullTreeCount = placed;
      treeInstances.count = this.graphicsPreset === "LOW" ? Math.min(80, placed) : placed;
      treeInstances.castShadow = false;
      treeInstances.receiveShadow = true;
      this.treeInstances = treeInstances;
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

    const bodyMat =
      this.graphicsPreset === "LOW"
        ? new THREE.MeshStandardMaterial({
          color: bodyColor,
          metalness: 0.35,
          roughness: 0.3,
        })
        : new THREE.MeshPhysicalMaterial({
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
      new THREE.SphereGeometry(2.5, 12, 12),
      new THREE.MeshStandardMaterial({
        color: "#eab308",
        metalness: 0.4,
        roughness: 0.25,
      })
    );
    helmet.position.set(1.0, 7.8, 0);
    proceduralBody.add(helmet);

    const visor = new THREE.Mesh(
      new THREE.SphereGeometry(2.55, 10, 6, -0.8, 1.6, 0.9, 0.7),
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
      const tyreGeo = new THREE.CylinderGeometry(4.1, 4.1, width, 16);
      tyreGeo.rotateX(Math.PI / 2);
      const wheel = new THREE.Mesh(tyreGeo, tyreMat);
      wheel.castShadow = true;

      const rimGeo = new THREE.CylinderGeometry(2.3, 2.3, width + 0.3, 12);
      rimGeo.rotateX(Math.PI / 2);
      wheel.add(new THREE.Mesh(rimGeo, rimMat));

      const stripeMat = new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.4 });
      tyreStripeMats.push(stripeMat);
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.24, 6, 16), stripeMat);
      stripe.position.z = sideSign * (width * 0.5 + 0.08);
      wheel.add(stripe);

      const discMat = new THREE.MeshStandardMaterial({
        color: "#44403c",
        emissive: "#f97316",
        emissiveIntensity: 0,
      });
      brakeDiscMats.push(discMat);
      const discGeo = new THREE.CylinderGeometry(2.1, 2.1, 0.8, 10);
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