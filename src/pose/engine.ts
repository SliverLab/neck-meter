import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

export interface PoseEngine {
  landmarker: PoseLandmarker;
  delegate: 'GPU' | 'CPU';
  initMs: number;
}

/**
 * 只从本地同源加载 wasm 与模型——这是「零网络请求」的前提。
 * 用 document.baseURI 解析，静态部署到任意子路径都能用。
 */
export async function createPoseEngine(): Promise<PoseEngine> {
  const base = new URL('.', document.baseURI).href;
  const wasmDir = new URL('wasm/', base).href;
  const modelUrl = new URL('models/pose_landmarker_lite.task', base).href;

  const t0 = performance.now();
  const vision = await FilesetResolver.forVisionTasks(wasmDir);

  const create = (delegate: 'GPU' | 'CPU') =>
    PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

  try {
    const landmarker = await create('GPU');
    return { landmarker, delegate: 'GPU', initMs: performance.now() - t0 };
  } catch (err) {
    console.warn('[pose] GPU delegate 不可用，回退 CPU：', err);
    const landmarker = await create('CPU');
    return { landmarker, delegate: 'CPU', initMs: performance.now() - t0 };
  }
}
