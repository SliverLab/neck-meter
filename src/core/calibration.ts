/** 校准与基线：纯函数，方便单测 */

export interface CalibrationConfig {
  minSamples: number;
  maxRepeatDiff: number;
  minRange: number;
  maxRange: number;
  maxSigma: number;
}

export interface CalibrationResult {
  ref: number;
  sigma: number;
  range: number;
  repeatDiff: number;
  ok: boolean;
  reason: string | null;
  samples: number;
}

export const DEFAULT_CALIBRATION: CalibrationConfig = {
  minSamples: 40,
  maxRepeatDiff: 0.02,
  minRange: 0.12,
  maxRange: 0.8,
  maxSigma: 0.04,
};

export function median(xs: number[]): number {
  if (xs.length === 0) return Number.NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 稳健标准差：1.4826 × MAD，呼吸、离群点不会把它拉爆 */
export function robustSigma(xs: number[]): number {
  if (xs.length < 2) return 0;
  const med = median(xs);
  const deviations = xs.map((x) => Math.abs(x - med));
  return 1.4826 * median(deviations);
}

/**
 * 三段式校准：参考位 A、前探位、参考位 B。
 * 参考位是零点；前探位用来确认信号幅度；两段参考位用来确认可重复性。
 */
export function computeCalibration(
  refA: number[],
  forward: number[],
  refB: number[],
  config: CalibrationConfig = DEFAULT_CALIBRATION,
): CalibrationResult {
  const clean = (xs: number[]) => xs.filter((x) => Number.isFinite(x));
  const a = clean(refA);
  const f = clean(forward);
  const b = clean(refB);
  const all = [...a, ...b];

  if (a.length < config.minSamples || b.length < config.minSamples || f.length < config.minSamples) {
    return {
      ref: Number.NaN,
      sigma: Number.NaN,
      range: Number.NaN,
      repeatDiff: Number.NaN,
      ok: false,
      reason: '有效样本不足：保持姿势别动，重新校准',
      samples: all.length,
    };
  }

  const ref = median(all);
  const sigma = robustSigma(all);
  const range = median(f) - ref;
  const repeatDiff = Math.abs(median(a) - median(b));

  let reason: string | null = null;
  if (repeatDiff > config.maxRepeatDiff) {
    reason = `两段参考位差 ${repeatDiff.toFixed(3)}，超过 ${config.maxRepeatDiff}：坐姿没稳住，重来一次`;
  } else if (sigma > config.maxSigma) {
    reason = `参考位抖动 ${sigma.toFixed(3)} 偏大：光线或关键点不稳，调整后重来`;
  } else if (range > config.maxRange) {
    reason = `前探幅度 ${range.toFixed(3)} 异常偏大：关键点中途出错，重来一次`;
  } else if (range < config.minRange) {
    reason = `前探幅度只有 ${range.toFixed(3)}，信号太弱：机位可能不对，或你本来就探得很前`;
  }

  return { ref, sigma, range, repeatDiff, ok: reason === null, reason, samples: all.length };
}

export interface Thresholds {
  enter: number;
  exit: number;
}

/** 由参考位和噪声生成滞回阈值；margin 来自实测的正常/前伸间隔 */
export function thresholdsFrom(
  ref: number,
  sigma: number,
  enterMargin = 0.06,
  exitMargin = 0.03,
): Thresholds {
  const enter = ref + Math.max(4 * sigma, enterMargin);
  const exit = ref + Math.max(2 * sigma, exitMargin);
  return { enter, exit };
}
