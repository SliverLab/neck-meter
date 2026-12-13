import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
const modelSrc = join(root, 'public', 'models', 'pose_landmarker_lite.task');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');

await rm(join(dist, 'wasm'), { recursive: true, force: true });
await mkdir(join(dist, 'assets'), { recursive: true });
await mkdir(join(dist, 'models'), { recursive: true });

await cp(wasmSrc, join(dist, 'wasm'), { recursive: true });
await cp(modelSrc, join(dist, 'models', 'pose_landmarker_lite.task'));
await cp(join(root, 'src', 'styles.css'), join(dist, 'assets', 'styles.css'));
await cp(join(root, 'index.html'), join(dist, 'index.html'));

const wasm = await stat(join(dist, 'wasm', 'vision_wasm_internal.wasm'));
const model = await stat(join(dist, 'models', 'pose_landmarker_lite.task'));

if (!existsSync(join(dist, 'assets', 'app.js'))) {
  console.error('[assets] 缺少 dist/assets/app.js，rollup 构建可能失败');
  process.exit(1);
}

console.log(`[assets] wasm ${(wasm.size / 1024 / 1024).toFixed(2)} MB，模型 ${(model.size / 1024 / 1024).toFixed(2)} MB → dist/`);
