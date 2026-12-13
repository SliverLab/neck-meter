/** 指数平滑：alpha 越大越跟手，越小越稳 */
export class Ema {
  alpha: number;
  value: number | null = null;

  constructor(alpha: number) {
    this.alpha = alpha;
  }

  push(x: number): number {
    this.value = this.value === null ? x : this.alpha * x + (1 - this.alpha) * this.value;
    return this.value;
  }

  reset(): void {
    this.value = null;
  }
}

/** 滑动窗口标准差，用来估计「静止坐直时」的抖动 */
export class RollingSigma {
  size: number;
  buf: number[] = [];

  constructor(size: number) {
    this.size = size;
  }

  push(x: number): number {
    this.buf.push(x);
    if (this.buf.length > this.size) this.buf.shift();
    return this.value;
  }

  get value(): number {
    const n = this.buf.length;
    if (n < 2) return 0;
    const mean = this.buf.reduce((a, b) => a + b, 0) / n;
    const variance = this.buf.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
    return Math.sqrt(variance);
  }

  reset(): void {
    this.buf = [];
  }
}

/** 滑动中位数，用于校准期的离群帧剔除（后续阶段） */
export class RollingMedian {
  size: number;
  buf: number[] = [];

  constructor(size: number) {
    this.size = size;
  }

  push(x: number): number {
    this.buf.push(x);
    if (this.buf.length > this.size) this.buf.shift();
    const sorted = [...this.buf].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  reset(): void {
    this.buf = [];
  }
}
