// apps/web/src/engine/assetCache.ts
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import type { GraphicsPreset } from "@apex/shared";
import { normalizeGlbCarModel } from "./rendererTextures";

const PATHS = {
  HDR_SKY: "/assets/sky.hdr",
  CAR_GLB_PRIMARY: "/assets/race_car.glb",
  CAR_GLB_FALLBACK: "/assets/f1_car.glb",
  GRASS_COLOR: ["/assets/grass/color.webp", "/assets/grass/color.jpg"],
  GRASS_NORMAL: ["/assets/grass/normal.webp", "/assets/grass/normal.jpg"],
  GRASS_ROUGHNESS: ["/assets/grass/roughness.webp", "/assets/grass/roughness.jpg"],
} as const;

/** Singleton in-memory RAM cache — persists across routes, retries, and back-to-back races! */
interface RamAssetCache {
  carTemplate: THREE.Group | null;
  carPromise: Promise<THREE.Group | null> | null;

  hdrSky: THREE.DataTexture | null;
  hdrPromise: Promise<THREE.DataTexture | null> | null;

  grassColor: THREE.Texture | null;
  grassColorPromise: Promise<THREE.Texture | null> | null;

  grassNormal: THREE.Texture | null;
  grassNormalPromise: Promise<THREE.Texture | null> | null;

  grassRoughness: THREE.Texture | null;
  grassRoughnessPromise: Promise<THREE.Texture | null> | null;
}

const cache: RamAssetCache = {
  carTemplate: null,
  carPromise: null,
  hdrSky: null,
  hdrPromise: null,
  grassColor: null,
  grassColorPromise: null,
  grassNormal: null,
  grassNormalPromise: null,
  grassRoughness: null,
  grassRoughnessPromise: null,
};

function loadTextureWithFallback(
  urls: readonly [string, string],
  configure: (tex: THREE.Texture) => void
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      urls[0],
      (tex) => {
        configure(tex);
        resolve(tex);
      },
      undefined,
      () => {
        loader.load(
          urls[1],
          (tex) => {
            configure(tex);
            resolve(tex);
          },
          undefined,
          () => resolve(null)
        );
      }
    );
  });
}

export function loadCarTemplateCached(): Promise<THREE.Group | null> {
  if (cache.carTemplate) return Promise.resolve(cache.carTemplate);
  if (cache.carPromise) return cache.carPromise;

  const loader = new GLTFLoader();
  cache.carPromise = new Promise((resolve) => {
    loader.load(
      PATHS.CAR_GLB_PRIMARY,
      (gltf) => {
        cache.carTemplate = normalizeGlbCarModel(gltf.scene);
        resolve(cache.carTemplate);
      },
      undefined,
      () => {
        loader.load(
          PATHS.CAR_GLB_FALLBACK,
          (gltf) => {
            cache.carTemplate = normalizeGlbCarModel(gltf.scene);
            resolve(cache.carTemplate);
          },
          undefined,
          () => resolve(null)
        );
      }
    );
  });
  return cache.carPromise;
}

export function loadHdrSkyCached(): Promise<THREE.DataTexture | null> {
  if (cache.hdrSky) return Promise.resolve(cache.hdrSky);
  if (cache.hdrPromise) return cache.hdrPromise;

  const loader = new RGBELoader();
  cache.hdrPromise = new Promise((resolve) => {
    loader.load(
      PATHS.HDR_SKY,
      (tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        cache.hdrSky = tex;
        resolve(tex);
      },
      undefined,
      () => resolve(null)
    );
  });
  return cache.hdrPromise;
}

export function loadGrassColorCached(): Promise<THREE.Texture | null> {
  if (cache.grassColor) return Promise.resolve(cache.grassColor);
  if (cache.grassColorPromise) return cache.grassColorPromise;

  cache.grassColorPromise = loadTextureWithFallback(PATHS.GRASS_COLOR, (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(180, 180);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
  }).then((tex) => {
    cache.grassColor = tex;
    return tex;
  });
  return cache.grassColorPromise;
}

export function loadGrassNormalCached(): Promise<THREE.Texture | null> {
  if (cache.grassNormal) return Promise.resolve(cache.grassNormal);
  if (cache.grassNormalPromise) return cache.grassNormalPromise;

  cache.grassNormalPromise = loadTextureWithFallback(PATHS.GRASS_NORMAL, (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(180, 180);
    tex.anisotropy = 4;
  }).then((tex) => {
    cache.grassNormal = tex;
    return tex;
  });
  return cache.grassNormalPromise;
}

export function loadGrassRoughnessCached(): Promise<THREE.Texture | null> {
  if (cache.grassRoughness) return Promise.resolve(cache.grassRoughness);
  if (cache.grassRoughnessPromise) return cache.grassRoughnessPromise;

  cache.grassRoughnessPromise = loadTextureWithFallback(PATHS.GRASS_ROUGHNESS, (tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(180, 180);
    tex.anisotropy = 4;
  }).then((tex) => {
    cache.grassRoughness = tex;
    return tex;
  });
  return cache.grassRoughnessPromise;
}

/**
 * Call once silently on the Home Page or Lobby so assets sit warm in device RAM
 * before the player ever presses START RACE!
 */
export function preloadRaceAssets(preset: GraphicsPreset = "LOW"): void {
  if (typeof window === "undefined") return;
  void loadCarTemplateCached();
  void loadGrassColorCached();
  void loadGrassRoughnessCached();
  if (preset !== "LOW") {
    void loadGrassNormalCached();
  }
  if (preset === "HIGH") {
    void loadHdrSkyCached();
  }
}

export function getCachedCarTemplate(): THREE.Group | null {
  return cache.carTemplate;
}