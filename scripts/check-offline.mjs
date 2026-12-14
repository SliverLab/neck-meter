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

// 只检查入口 HTML/CSS 是否引用外部资源。
// app.js 里会包含 Supabase SDK 自带的文档链接字符串，那是 SDK 源码，不是页面资源。
const entryFiles = ['index.html', 'assets/styles.css'];
const urls = [];
for (const rel of entryFiles) {
  const text = await readFile(join(root, rel), 'utf8');
  urls.push(...[...text.matchAll(/https?:\/\/[^\s"'`)]+/g)].map((m) => m[0]));
}
const external = urls.filter((u) => !u.includes('www.w3.org'));

if (external.length > 0) {
  console.error('[check] 入口文件引用了外部资源，离线承诺不成立：');
  for (const u of external.slice(0, 10)) console.error(`         ${u}`);
  failed = true;
}

if (failed) process.exit(1);
console.log('[check] 本地资产齐全；入口 HTML/CSS 无外部引用（云同步为可选功能）');
