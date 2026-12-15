import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCardData } from '../src/card/data.ts';
import type { SessionRecord } from '../src/storage/history.ts';

let seq = 0;

type ModeInput = { forward: number; measured: number };

function session(date: string, computer?: ModeInput, writing?: ModeInput): SessionRecord {
  seq += 1;
  const modes = {
    computer: computer
      ? { forwardSeconds: computer.forward, measuredSeconds: computer.measured, longestSeconds: 0 }
      : null,
    writing: writing
      ? { forwardSeconds: writing.forward, measuredSeconds: writing.measured, longestSeconds: 0 }
      : null,
  };
  return {
    id: `test-${seq}`,
    date,
    startedAt: `${date}T09:00:00.000Z`,
    endedAt: `${date}T10:00:00.000Z`,
    rulesetVersion: 'test',
    computerZero: computer ? 0.15 : null,
    writingZero: writing ? 0.18 : null,
    modes,
    forwardSeconds: (computer?.forward ?? 0) + (writing?.forward ?? 0),
    measuredSeconds: (computer?.measured ?? 0) + (writing?.measured ?? 0),
  };
}

test('没有今天数据时 hasToday 为 false', () => {
  const data = buildCardData([session('2026-12-14', { forward: 100, measured: 600 })], '2026-12-15');
  assert.equal(data.hasToday, false);
  assert.equal(data.today.computer.ratio, null);
  assert.equal(data.today.writing.ratio, null);
  assert.equal(data.baseline.computer, null);
});

test('今天的数据按模式分别累计，时间加权', () => {
  const data = buildCardData(
    [
      session('2026-12-15', { forward: 300, measured: 600 }),
      session('2026-12-15', { forward: 100, measured: 400 }, { forward: 60, measured: 300 }),
    ],
    '2026-12-15',
  );
  assert.equal(data.hasToday, true);
  assert.equal(data.today.computer.measuredSeconds, 1000);
  assert.equal(data.today.computer.forwardSeconds, 400);
  assert.equal(data.today.computer.ratio, 40);
  assert.equal(data.today.computer.minutes, 17);
  assert.equal(data.today.writing.ratio, 20);
  assert.equal(data.today.writing.minutes, 5);
});

test('前 7 天不含今天，时间加权，至少 3 天才显示', () => {
  const data = buildCardData(
    [
      session('2026-12-08', { forward: 100, measured: 1000 }),
      session('2026-12-09', { forward: 200, measured: 1000 }),
      session('2026-12-10', { forward: 300, measured: 1000 }),
      session('2026-12-15', { forward: 100, measured: 1000 }),
    ],
    '2026-12-15',
  );
  assert.deepEqual(data.baseline.computer, { ratio: 20, days: 3, delta: -10 });
  assert.equal(data.baseline.writing, null);
});

test('前 7 天不足 3 天时返回 null', () => {
  const data = buildCardData(
    [
      session('2026-12-08', { forward: 100, measured: 1000 }),
      session('2026-12-09', { forward: 200, measured: 1000 }),
      session('2026-12-15', { forward: 100, measured: 1000 }),
    ],
    '2026-12-15',
  );
  assert.equal(data.baseline.computer, null);
});

test('无效零点不进入卡片', () => {
  const bad = session('2026-12-15', { forward: 100, measured: 600 });
  bad.computerZero = 0.5;
  const data = buildCardData([bad], '2026-12-15');
  assert.equal(data.hasToday, false);
});
