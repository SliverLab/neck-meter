export interface Point {
  x: number;
  y: number;
  visibility?: number;
}

export interface AngleReading {
  /** 耳–肩连线与竖直方向的夹角（度），0 = 耳在肩正上方 */
  angle: number;
  /** 相对竖直方向的水平偏移方向：+1 表示耳在肩的右侧（画面坐标） */
  side: 1 | -1;
  /** 对应 CVA 参考值（90° - angle），仅调试用，不是诊断指标 */
  cva: number;
}

/**
 * 计算耳–肩连线与竖直方向的夹角。
 * 画面坐标 y 向下，所以「耳在肩上方」时 shoulder.y - ear.y > 0。
 * 耳低于肩时返回 null（不是有效测量姿态）。
 */
export function neckAngle(ear: Point, shoulder: Point): AngleReading | null {
  const dx = ear.x - shoulder.x;
  const dy = shoulder.y - ear.y;
  if (dy <= 1e-6) return null;
  const angle = (Math.atan2(Math.abs(dx), dy) * 180) / Math.PI;
  return { angle, side: dx >= 0 ? 1 : -1, cva: 90 - angle };
}

/** 两点距离（归一化坐标） */
export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
