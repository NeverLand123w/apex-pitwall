// scripts/compress-assets.mjs
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ASSETS_DIR = path.resolve("apps/web/public/assets");

const TEXTURE_JOBS = [
  { src: "asphalt/color.jpg", out: "asphalt/color.webp", size: 1024, quality: 80 },
  { src: "asphalt/normal.jpg", out: "asphalt/normal.webp", size: 1024, quality: 78 },
  { src: "asphalt/roughness.jpg", out: "asphalt/roughness.webp", size: 1024, quality: 75 },
  { src: "grass/color.jpg", out: "grass/color.webp", size: 1024, quality: 78 },
  { src: "grass/normal.jpg", out: "grass/normal.webp", size: 1024, quality: 75 },
  { src: "grass/roughness.jpg", out: "grass/roughness.webp", size: 1024, quality: 75 },
];

async function fileSizeMB(p) {
  try {
    const st = await fs.stat(p);
    return st.size / (1024 * 1024);
  } catch {
    return 0;
  }
}

let beforeMB = 0;
let afterMB = 0;

for (const job of TEXTURE_JOBS) {
  const srcPath = path.join(ASSETS_DIR, job.src);
  const outPath = path.join(ASSETS_DIR, job.out);

  const srcMB = await fileSizeMB(srcPath);
  if (srcMB === 0) {
    console.warn(`[skip] missing ${job.src}`);
    continue;
  }
  beforeMB += srcMB;

  await sharp(srcPath)
    .resize(job.size, job.size, { fit: "cover" })
    .webp({ quality: job.quality, effort: 6 })
    .toFile(outPath);

  const outMB = await fileSizeMB(outPath);
  afterMB += outMB;
  console.log(`[ok] ${job.src} (${srcMB.toFixed(2)} MB) -> ${job.out} (${outMB.toFixed(2)} MB)`);
}

console.log(`\nTextures total: ${beforeMB.toFixed(2)} MB -> ${afterMB.toFixed(2)} MB`);
console.log(
  `Next: delete the old .jpg originals after verifying, and downscale sky.hdr to 1K (or rely on the procedural sky dome) & run:\n  npx @gltf-transform/cli optimize apps/web/public/assets/f1_car.glb apps/web/public/assets/race_car.glb --compress draco --texture-compress webp`
);