import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ema, RollingMedian, RollingSigma } from '../src/signal/smooth.ts';

test('Ema 首个值直接作为输出', () => {
  const ema = new Ema(0.5);
  assert.equal(ema.push(10), 10);
});

test('Ema 向新值收敛', () => {
  const ema = new Ema(0.5);
  ema.push(0);
  let v = 0;
  for (let i = 0; i < 20; i += 1) v = ema.push(100);
  assert.ok(Math.abs(v - 100) < 1e-3);
});

test('Ema reset 后重新以首值开始', () => {
  const ema = new Ema(0.5);
  ema.push(10);
  ema.reset();
  assert.equal(ema.push(3), 3);
});

test('RollingSigma 常数序列为 0', () => {
  const s = new RollingSigma(10);
  for (let i = 0; i < 10; i += 1) s.push(42);
  assert.ok(s.value < 1e-9);
});

test('RollingSigma ±1 交替时约为 1', () => {
  const s = new RollingSigma(100);
  for (let i = 0; i < 100; i += 1) s.push(i % 2 === 0 ? 1 : -1);
  assert.ok(Math.abs(s.value - 1) < 0.1);
});

test('RollingSigma 窗口滚动后旧值被丢弃', () => {
  const s = new RollingSigma(3);
  s.push(100);
  s.push(0);
  s.push(0);
  s.push(0);
  assert.ok(s.value < 1e-9);
});

test('RollingMedian 奇数窗口返回中位数', () => {
  const m = new RollingMedian(3);
  m.push(1);
  m.push(100);
  assert.equal(m.push(2), 2);
});

test('RollingMedian 偶数窗口返回中间两数均值', () => {
  const m = new RollingMedian(2);
  m.push(1);
  assert.equal(m.push(3), 2);
});
