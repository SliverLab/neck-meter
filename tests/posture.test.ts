import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_POSTURE, PostureTracker, type PostureConfig, type PostureSnapshot } from '../src/core/posture.ts';

const cfg: PostureConfig = {
  ...DEFAULT_POSTURE,
  enter: 0.3,
  exit: 0.26,
  moveDelta: 10, // 默认关掉运动门控，单独测
};

function feed(
  tracker: PostureTracker,
  start: number,
  seconds: number,
  fwd: number,
  b = 0.6,
  vis = 0.9,
): PostureSnapshot {
  let snap = tracker.step({ t: start, fwd, b, vis });
  const steps = Math.round(seconds * 10);
  for (let i = 1; i <= steps; i += 1) {
    snap = tracker.step({ t: start + i / 10, fwd, b, vis });
  }
  return snap;
}

test('前伸持续 2 秒后进入 forward，并累计时长', () => {
  const tracker = new PostureTracker(cfg);
  feed(tracker, 0, 3, 0.22);
  let snap = feed(tracker, 3, 5, 0.45);
  assert.equal(snap.state, 'forward');
  assert.ok(snap.forwardSeconds > 2.5);
  snap = feed(tracker, 8, 5, 0.22);
  assert.equal(snap.state, 'normal');
  assert.ok(snap.longestSeconds > 2.5);
});

test('刚超过阈值不足 2 秒不进入 forward', () => {
  const tracker = new PostureTracker(cfg);
  feed(tracker, 0, 3, 0.22);
  const snap = feed(tracker, 3, 1.5, 0.45);
  assert.notEqual(snap.state, 'forward');
});

test('低头暂停累计（门控开启时），但保留 forward，抬头后继续', () => {
  const tracker = new PostureTracker({ ...cfg, headDownGateEnabled: true });
  feed(tracker, 0, 3, 0.22);
  let snap = feed(tracker, 3, 4, 0.45);
  assert.equal(snap.state, 'forward');
  const before = snap.forwardSeconds;
  snap = feed(tracker, 7, 3, 0.45, 1.2);
  assert.equal(snap.state, 'headDown');
  assert.ok(Math.abs(snap.forwardSeconds - before) < 0.8);
  snap = feed(tracker, 10, 3, 0.45, 0.6);
  assert.equal(snap.state, 'forward');
  assert.ok(snap.forwardSeconds > before + 1.5);
});

test('b 在 1.0 附近不触发低头（双阈值 1.05 进）', () => {
  const tracker = new PostureTracker({ ...cfg, headDownGateEnabled: true });
  feed(tracker, 0, 3, 0.22);
  const snap = feed(tracker, 3, 4, 0.45, 1.02);
  assert.notEqual(snap.state, 'headDown');
});

test('关键点不可信时暂停累计，恢复后继续', () => {
  const tracker = new PostureTracker(cfg);
  feed(tracker, 0, 3, 0.22);
  let snap = feed(tracker, 3, 4, 0.45);
  const before = snap.forwardSeconds;
  snap = feed(tracker, 7, 2, 0.45, 0.6, 0.2);
  assert.equal(snap.state, 'unmeasurable');
  assert.ok(Math.abs(snap.forwardSeconds - before) < 0.5);
  snap = feed(tracker, 9, 2, 0.45);
  assert.equal(snap.state, 'forward');
});

test('快速移动暂停累计，稳定后恢复', () => {
  const tracker = new PostureTracker({ ...cfg, moveDelta: 0.06 });
  feed(tracker, 0, 3, 0.22);
  let snap = feed(tracker, 3, 4, 0.45);
  assert.equal(snap.state, 'forward');
  const before = snap.forwardSeconds;
  snap = feed(tracker, 7, 1, 0.7);
  assert.equal(snap.state, 'moving');
  assert.ok(Math.abs(snap.forwardSeconds - before) < 0.5);
  snap = feed(tracker, 8, 3, 0.7);
  assert.notEqual(snap.state, 'moving');
});

test('门控期间 fwd 已低于退出阈值，forward 仍会关闭', () => {
  const tracker = new PostureTracker({ ...cfg, moveDelta: 10, headDownGateEnabled: true });
  feed(tracker, 0, 3, 0.22);
  feed(tracker, 3, 4, 0.45);
  const before = tracker.forwardSeconds;
  const snap = feed(tracker, 7, 4, 0.2, 1.2);
  assert.equal(snap.state, 'headDown');
  assert.ok(snap.forwardSeconds - before < 0.8);
  const snap2 = feed(tracker, 11, 2, 0.2, 0.6);
  assert.equal(snap2.state, 'normal');
});

test('reset 清空累计和事件', () => {
  const tracker = new PostureTracker(cfg);
  feed(tracker, 0, 3, 0.22);
  feed(tracker, 3, 4, 0.5);
  tracker.reset();
  assert.equal(tracker.forwardSeconds, 0);
  assert.equal(tracker.events.length, 0);
  assert.equal(tracker.state, 'unmeasurable');
});
