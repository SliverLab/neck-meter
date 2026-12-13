import assert from 'node:assert/strict';
import { test } from 'node:test';
import { neckAngle } from '../src/pose/angle.ts';

test('耳在肩正上方时为 0°', () => {
  const r = neckAngle({ x: 0.5, y: 0.3 }, { x: 0.5, y: 0.6 });
  assert.ok(r);
  assert.ok(Math.abs(r.angle) < 1e-9);
  assert.ok(Math.abs(r.cva - 90) < 1e-9);
});

test('耳在右上方 45° 时返回 45°，side 为 +1', () => {
  const r = neckAngle({ x: 0.6, y: 0.5 }, { x: 0.5, y: 0.6 });
  assert.ok(r);
  assert.ok(Math.abs(r.angle - 45) < 1e-9);
  assert.equal(r.side, 1);
});

test('耳在左上方时 side 为 -1，角度仍为正值', () => {
  const r = neckAngle({ x: 0.4, y: 0.5 }, { x: 0.5, y: 0.6 });
  assert.ok(r);
  assert.ok(Math.abs(r.angle - 45) < 1e-9);
  assert.equal(r.side, -1);
});

test('耳低于肩时返回 null', () => {
  assert.equal(neckAngle({ x: 0.5, y: 0.8 }, { x: 0.5, y: 0.6 }), null);
});

test('耳肩重合时返回 null 而不是 90°', () => {
  assert.equal(neckAngle({ x: 0.5, y: 0.6 }, { x: 0.5, y: 0.6 }), null);
});
