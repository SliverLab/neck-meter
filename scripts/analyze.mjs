import { readFile } from 'node:fs/promises';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/analyze.mjs <export.json>');
  process.exit(1);
}

const data = JSON.parse(await readFile(file, 'utf8'));
const samples = data.diagSamples ?? [];
if (samples.length === 0) {
  console.error('没有 diagSamples，可能是旧版页面导出的文件');
  process.exit(1);
}

const metrics = ['a', 'cva', 'fwd', 'b', 'd', 'roll', 'trunk', 'neckRel'];

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sd = (xs) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
};
const pct = (xs, p) => {
  const sorted = [...xs].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};
const fmt = (x, d = 2) => (x == null || Number.isNaN(x) ? '  --  ' : x.toFixed(d).padStart(7));

console.log('===== 会话 =====');
console.log({
  file,
  exportedAt: data.exportedAt,
  delegate: data.delegate,
  durationSec: data.durationSec,
  fps: data.fps,
  sigma: data.sigma,
  diagSamples: samples.length,
  samples: data.samples?.length ?? 0,
});

const groups = new Map();
for (const s of samples) {
  if (!groups.has(s.action)) groups.set(s.action, []);
  groups.get(s.action).push(s);
}

console.log('\n===== 各动作（均值 ± 标准差） =====');
for (const [action, rows] of groups) {
  const span = rows[rows.length - 1].t - rows[0].t;
  console.log(`\n[${action}]  n=${rows.length}  span=${span.toFixed(1)}s  vis<0.6: ${rows.filter((r) => r.vis < 0.6).length}`);
  const line = metrics
    .map((m) => {
      const xs = rows.map((r) => r[m]).filter((v) => typeof v === 'number');
      return `${m}=${xs.length ? `${fmt(mean(xs))}±${fmt(sd(xs))}` : '   --   '}`;
    })
    .join('  ');
  console.log('  ' + line.replace(/\s+/g, ' '));
  for (const m of ['fwd', 'cva', 'a', 'b', 'roll']) {
    const xs = rows.map((r) => r[m]).filter((v) => typeof v === 'number');
    if (xs.length) console.log(`    ${m}: p10=${fmt(pct(xs, 10))} p50=${fmt(pct(xs, 50))} p90=${fmt(pct(xs, 90))}`);
  }
}

const get = (action, m) =>
  (groups.get(action) ?? []).map((r) => r[m]).filter((v) => typeof v === 'number');

const cohen = (x, y) => {
  if (x.length < 2 || y.length < 2) return null;
  const pooled = Math.sqrt(((x.length - 1) * sd(x) ** 2 + (y.length - 1) * sd(y) ** 2) / (x.length + y.length - 2));
  return pooled === 0 ? null : (mean(x) - mean(y)) / pooled;
};

console.log('\n===== 关键对比 =====');
const pairs = [
  ['正常打字', '前伸看屏', 'fwd'],
  ['正常打字', '前伸看屏', 'cva'],
  ['坐直', '正常打字', 'fwd'],
  ['坐直', '低头写字', 'b'],
  ['坐直', '仰头', 'b'],
  ['坐直', '左右偏头', 'roll'],
];
for (const [a1, a2, m] of pairs) {
  const x = get(a1, m);
  const y = get(a2, m);
  if (!x.length || !y.length) continue;
  const d = cohen(y, x);
  console.log(
    `${a1} → ${a2}  ${m}: ${fmt(mean(x))} → ${fmt(mean(y))}  Δ=${fmt(mean(y) - mean(x))}  d=${d == null ? '--' : d.toFixed(2)}`,
  );
}

console.log('\n===== 字段缺失率 =====');
for (const m of metrics) {
  const missing = samples.filter((s) => s[m] == null).length;
  console.log(`  ${m.padEnd(8)} null ${missing}/${samples.length} (${((missing / samples.length) * 100).toFixed(0)}%)`);
}

const gaps = [];
for (let i = 1; i < samples.length; i += 1) {
  const dt = samples[i].t - samples[i - 1].t;
  if (dt > 1) gaps.push({ t: samples[i].t, dt });
}
console.log(`\n采样间隔 >1s 的位置：${gaps.length} 处`, gaps.slice(0, 10));
