import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeCalibration, median, robustSigma, thresholdsFrom } from '../src/core/calibration.ts';

function seq(start: number, count: number, step: number): number[] {
  return Array.from({ length: count }, (_, i) => start + i * step);
}

test('median 奇数与偶数', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('robustSigma 常数序列为 0', () => {
  assert.equal(robustSigma(seq(0.22, 50, 0)), 0);
});

test('正常校准通过，range 反映前探幅度', () => {
  const refA = seq(0.22, 60, 0.0002);
  const refB = seq(0.225, 60, -0.0002);
  const forward = seq(0.58, 60, 0.0005);
  const r = computeCalibration(refA, forward, refB);
  assert.equal(r.ok, true);
  assert.ok(r.range > 0.3);
  assert.ok(r.ref > 0.22 && r.ref < 0.23);
});

test('两段参考位差过大时失败', () => {
  const refA = seq(0.2, 60, 0);
  const refB = seq(0.3, 60, 0);
  const forward = seq(0.6, 60, 0);
  const r = computeCalibration(refA, forward, refB);
  assert.equal(r.ok, false);
  assert.ok(r.reason?.includes('没稳住'));
});

test('前探幅度不足时失败', () => {
  const refA = seq(0.22, 60, 0);
  const refB = seq(0.22, 60, 0);
  const forward = seq(0.24, 60, 0);
  const r = computeCalibration(refA, forward, refB);
  assert.equal(r.ok, false);
  assert.ok(r.reason?.includes('信号太弱'));
});

test('样本不足时直接失败', () => {
  const r = computeCalibration([0.2], [0.6], [0.2]);
  assert.equal(r.ok, false);
  assert.ok(r.reason?.includes('样本不足'));
});

test('阈值滞回：进入高于退出，且有下限', () => {
  const t1 = thresholdsFrom(0.22, 0.001);
  assert.ok(t1.enter > t1.exit);
  assert.ok(t1.enter >= 0.28 - 1e-9);
  const t2 = thresholdsFrom(0.22, 0.03);
  assert.ok(t2.enter > t1.enter);
});
