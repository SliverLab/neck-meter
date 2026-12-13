import { readFile } from 'node:fs/promises';
import { DEFAULT_POSTURE, PostureTracker } from '../src/core/posture.ts';
import { thresholdsFrom } from '../src/core/calibration.ts';

const file = process.argv[2];
const data = JSON.parse(await readFile(file, 'utf8'));
const calib = data.calibration;
if (!calib) {
  console.error('该文件没有 calibration 字段');
  process.exit(1);
}

const samples = [...(data.diagSamples ?? [])].sort((a, b) => a.t - b.t);
const zero = data.habit ?? calib.ref;
const th = thresholdsFrom(zero, calib.sigma, 0.13, 0.1);
const tracker = new PostureTracker({ ...DEFAULT_POSTURE, enter: th.enter, exit: th.exit });

let prevT = null;
const stateSeconds = {};
const bad = (s) => Math.abs(s.fwd) > 0.8 || (s.b != null && s.b > 1.8);
for (const s of samples) {
  const fwd = bad(s) ? null : s.fwd;
  const b = bad(s) ? null : s.b;
  const snap = tracker.step({ t: s.t, fwd, b, vis: bad(s) ? 0 : s.vis });
  const dt = prevT == null ? 0 : Math.min(s.t - prevT, 0.5);
  stateSeconds[snap.state] = (stateSeconds[snap.state] ?? 0) + dt;
  prevT = s.t;
}

const total = Object.values(stateSeconds).reduce((a, b) => a + b, 0);
console.log('thresholds', th);
console.log('measured', total.toFixed(1) + 's');
for (const [k, v] of Object.entries(stateSeconds)) {
  console.log(`  ${k.padEnd(13)} ${v.toFixed(1).padStart(7)}s  ${((v / total) * 100).toFixed(1)}%`);
}
console.log('forwardSeconds', tracker.forwardSeconds.toFixed(1), 'longest', tracker.longestSeconds.toFixed(1));
console.log('events', tracker.events.length);
