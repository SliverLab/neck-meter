/** 前伸状态机：滞回 + 低头门控 + 运动门控，纯逻辑，方便单测 */
/**
 * 设计要点：
 * - forward 只由 fwd 的滞回阈值决定，门控（低头/移动/不可测）只暂停累计，不销毁 forward
 * - 低头用双阈值（1.05 进 / 0.90 出）避免在 1.0 附近来回跳
 * - 运动门控用 1 秒窗口内 |Δfwd| > 0.12，低于之前的 0.06
 */

export type PostureState = 'normal' | 'forward' | 'headDown' | 'moving' | 'unmeasurable';

export interface PostureConfig {
  enter: number;
  exit: number;
  headDownGateEnabled: boolean;
  headDownEnterB: number;
  headDownExitB: number;
  holdSec: number;
  gateHoldSec: number;
  minVis: number;
  moveDelta: number;
  moveWindowSec: number;
  moveClearSec: number;
}

export interface PostureSample {
  t: number;
  fwd: number | null;
  b: number | null;
  vis: number;
}

export interface PostureEvent {
  t: number;
  from: PostureState;
  to: PostureState;
  fwd: number | null;
  b: number | null;
}

export interface PostureSnapshot {
  state: PostureState;
  forwardSeconds: number;
  measuredSeconds: number;
  longestSeconds: number;
  currentSeconds: number;
  events: PostureEvent[];
}

export const DEFAULT_POSTURE: Omit<PostureConfig, 'enter' | 'exit'> = {
  // 默认关闭低头门控：实机数据表明 b 高的时刻 94% 同时也是前伸，门控会误杀目标行为
  headDownGateEnabled: false,
  headDownEnterB: 1.05,
  headDownExitB: 0.9,
  holdSec: 2,
  gateHoldSec: 0.5,
  minVis: 0.4,
  moveDelta: 0.12,
  moveWindowSec: 1,
  moveClearSec: 0.8,
};

export class PostureTracker {
  cfg: PostureConfig;
  state: PostureState = 'unmeasurable';
  forwardSeconds = 0;
  measuredSeconds = 0;
  longestSeconds = 0;
  events: PostureEvent[] = [];

  private forward = false;
  private blocked = true;
  private runSeconds = 0;
  private lastT: number | null = null;
  private enterSince: number | null = null;
  private exitSince: number | null = null;
  private headDown = false;
  private headDownSince: number | null = null;
  private headUpSince: number | null = null;
  private moving = false;
  private moveClearSince: number | null = null;
  private history: Array<{ t: number; fwd: number }> = [];

  constructor(cfg: PostureConfig) {
    this.cfg = cfg;
  }

  /** 会话中途调整阈值（例如日常位建立后校正零点），不清空已累计数据 */
  setThresholds(enter: number, exit: number): void {
    this.cfg = { ...this.cfg, enter, exit };
    this.enterSince = null;
    this.exitSince = null;
  }

  /** 模式切走：保留累计，但不再把这段空档算进任何状态 */
  pause(): void {
    this.lastT = null;
    this.blocked = true;
    this.history = [];
    this.enterSince = null;
    this.exitSince = null;
  }

  /** 含当前尚未结束的一段，供报告/导出使用 */
  get longestRunSeconds(): number {
    return Math.max(this.longestSeconds, this.forward ? this.runSeconds : 0);
  }

  reset(): void {
    this.state = 'unmeasurable';
    this.forwardSeconds = 0;
    this.measuredSeconds = 0;
    this.longestSeconds = 0;
    this.events = [];
    this.forward = false;
    this.blocked = true;
    this.runSeconds = 0;
    this.lastT = null;
    this.enterSince = null;
    this.exitSince = null;
    this.headDown = false;
    this.headDownSince = null;
    this.headUpSince = null;
    this.moving = false;
    this.moveClearSince = null;
    this.history = [];
  }

  step(sample: PostureSample): PostureSnapshot {
    const t = sample.t;
    const dt = this.lastT == null ? 0 : Math.min(Math.max(t - this.lastT, 0), 0.5);
    this.lastT = t;

    // 上一帧处于「可累计的前伸」才累加这段时间
    if (this.forward && !this.blocked) {
      this.forwardSeconds += dt;
      this.runSeconds += dt;
    }
    if (sample.fwd != null && sample.vis >= this.cfg.minVis) {
      this.measuredSeconds += dt;
    }

    if (sample.fwd == null || sample.vis < this.cfg.minVis) {
      return this.display('unmeasurable', t, sample, true);
    }

    this.history.push({ t, fwd: sample.fwd });
    const cutoff = t - this.cfg.moveWindowSec * 2;
    this.history = this.history.filter((h) => h.t >= cutoff);

    this.updateHeadDown(t, sample.b);
    this.updateMoving(t);

    if (this.cfg.headDownGateEnabled && this.headDown) {
      this.maybeExitForward(t, sample.fwd);
      return this.display('headDown', t, sample, true);
    }
    if (this.moving) {
      this.maybeExitForward(t, sample.fwd);
      return this.display('moving', t, sample, true);
    }

    if (this.forward) {
      if (sample.fwd <= this.cfg.exit) {
        this.exitSince ??= t;
        if (t - this.exitSince >= this.cfg.holdSec) {
          this.forward = false;
          this.longestSeconds = Math.max(this.longestSeconds, this.runSeconds);
          this.runSeconds = 0;
        }
      } else {
        this.exitSince = null;
      }
    } else if (sample.fwd >= this.cfg.enter) {
      this.enterSince ??= t;
      if (t - this.enterSince >= this.cfg.holdSec) {
        this.forward = true;
        this.runSeconds = 0;
      }
    } else {
      this.enterSince = null;
    }

    return this.display(this.forward ? 'forward' : 'normal', t, sample, false);
  }

  /** 门控期间也要检查退出：否则 fwd 早已回到正常，forward 仍会一直挂着 */
  private maybeExitForward(t: number, fwd: number): void {
    if (!this.forward) return;
    if (fwd <= this.cfg.exit) {
      this.exitSince ??= t;
      if (t - this.exitSince >= this.cfg.holdSec) {
        this.forward = false;
        this.longestSeconds = Math.max(this.longestSeconds, this.runSeconds);
        this.runSeconds = 0;
        this.exitSince = null;
      }
    } else {
      this.exitSince = null;
    }
  }

  private updateHeadDown(t: number, b: number | null): void {
    if (b == null) return;
    if (this.headDown) {
      if (b <= this.cfg.headDownExitB) {
        this.headUpSince ??= t;
        if (t - this.headUpSince >= this.cfg.gateHoldSec) {
          this.headDown = false;
          this.headUpSince = null;
        }
      } else {
        this.headUpSince = null;
      }
    } else if (b >= this.cfg.headDownEnterB) {
      this.headDownSince ??= t;
      if (t - this.headDownSince >= this.cfg.gateHoldSec) {
        this.headDown = true;
        this.headDownSince = null;
      }
    } else {
      this.headDownSince = null;
    }
  }

  private updateMoving(t: number): void {
    if (this.isMoving(t)) {
      this.moving = true;
      this.moveClearSince = null;
      return;
    }
    if (!this.moving) return;
    this.moveClearSince ??= t;
    if (t - this.moveClearSince >= this.cfg.moveClearSec) {
      this.moving = false;
      this.moveClearSince = null;
    }
  }

  private isMoving(t: number): boolean {
    const window = this.cfg.moveWindowSec;
    const recent = this.history.filter((h) => h.t >= t - window);
    if (recent.length < 3) return false;
    const first = recent[0];
    const last = recent[recent.length - 1];
    if (last.t - first.t < window * 0.6) return false;
    return Math.abs(last.fwd - first.fwd) > this.cfg.moveDelta;
  }

  private display(to: PostureState, t: number, sample: PostureSample, blocked: boolean): PostureSnapshot {
    this.blocked = blocked;
    if (to !== this.state) {
      this.events.push({ t, from: this.state, to, fwd: sample.fwd, b: sample.b });
      if (this.events.length > 500) this.events.shift();
      this.state = to;
    }
    return {
      state: this.state,
      forwardSeconds: this.forwardSeconds,
      measuredSeconds: this.measuredSeconds,
      longestSeconds: Math.max(this.longestSeconds, this.runSeconds),
      currentSeconds: this.forward ? this.runSeconds : 0,
      events: this.events,
    };
  }
}
