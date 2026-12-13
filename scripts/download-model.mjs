import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outDir = join(root, 'public', 'models');
const outFile = join(outDir, 'pose_landmarker_lite.task');

const url =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

console.log(`[model] 下载 ${url}`);
const res = await fetch(url);
if (!res.ok) {
  console.error(`[model] 下载失败：HTTP ${res.status}`);
  process.exit(1);
}
const buf = new Uint8Array(await res.arrayBuffer());
await mkdir(outDir, { recursive: true });
await writeFile(outFile, buf);
console.log(`[model] 已保存 ${outFile} (${(buf.byteLength / 1024 / 1024).toFixed(2)} MB)`);
