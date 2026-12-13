import { readFile, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(dirname(fileURLToPath(import.meta.url))), 'dist');
const required = [
  'index.html',
  'assets/app.js',
  'assets/styles.css',
  'models/pose_landmarker_lite.task',
  'wasm/vision_wasm_internal.wasm',
];

let failed = false;
for (const rel of required) {
  const info = await stat(join(root, rel)).catch(() => null);
  if (!info?.isFile()) {
    console.error(`[check] 缺少 ${rel}`);
    failed = true;
  } else {
    console.log(`[check] ${rel.padEnd(42)} ${(info.size / 1024 / 1024).toFixed(2)} MB`);
  }
}

const js = await readFile(join(root, 'assets/app.js'), 'utf8');
const urls = [...js.matchAll(/https?:\/\/[^\s"'`)]+/g)].map((m) => m[0]);
const external = urls.filter((u) => !u.includes('www.w3.org'));

if (external.length > 0) {
  console.error('[check] 打包产物里出现外部地址，离线承诺不成立：');
  for (const u of external.slice(0, 10)) console.error(`         ${u}`);
  failed = true;
}

if (failed) process.exit(1);
console.log('[check] 离线资产齐全，产物中无外部请求地址');
