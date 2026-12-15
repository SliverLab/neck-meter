import type { CardBaseline, CardData, CardMode } from './data.ts';

const WIDTH = 800;
const HEIGHT = 1000;

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function formatPct(value: number | null): string {
  return value == null ? '—' : `${value.toFixed(1)}%`;
}

function formatMinutes(value: number): string {
  return `${Math.max(0, Math.round(value))} 分钟`;
}

function ratioWidth(ratio: number | null): number {
  if (ratio == null) return 0;
  return Math.max(0, Math.min(100, ratio)) * 6.24;
}

function renderMode(
  mode: CardMode,
  title: string,
  y: number,
  accent: string,
): string {
  const hasData = mode.ratio != null;
  const fill = ratioWidth(mode.ratio);
  return `
    <rect x="56" y="${y}" width="688" height="190" rx="24" fill="#141a1d" stroke="#232e33" />
    <text x="84" y="${y + 40}" class="label">${escapeXml(title)}</text>
    <text x="84" y="${y + 108}" class="big">${formatPct(mode.ratio)}</text>
    <text x="84" y="${y + 142}" class="hint">前伸占比</text>
    <text x="716" y="${y + 108}" class="minutes" text-anchor="end">${formatMinutes(mode.minutes)}</text>
    <text x="716" y="${y + 142}" class="hint" text-anchor="end">${hasData ? '有效测量' : '今天没有有效测量'}</text>
    <rect x="84" y="${y + 160}" width="624" height="10" rx="5" fill="#232e33" />
    <rect x="84" y="${y + 160}" width="${fill.toFixed(1)}" height="10" rx="5" fill="${accent}" />
  `;
}

function baselineLabel(mode: CardMode, baseline: CardBaseline | null): string {
  if (mode.ratio == null) return '今天无数据';
  if (!baseline) return '数据不足，暂不比较（至少 3 天）';
  return `前 7 天 ${baseline.ratio.toFixed(1)}% → 今天 ${mode.ratio.toFixed(1)}%`;
}

function baselineDelta(baseline: CardBaseline | null): string {
  if (!baseline) return '';
  const delta = baseline.delta;
  if (Math.abs(delta) < 0.05) return '与基线基本持平';
  const direction = delta < 0 ? '低' : '高';
  return `${direction} ${Math.abs(delta).toFixed(1)} 个百分点 · 基于 ${baseline.days} 天`;
}

function renderBaselineRow(
  title: string,
  mode: CardMode,
  baseline: CardBaseline | null,
  y: number,
): string {
  return `
    <text x="84" y="${y}" class="label">${escapeXml(title)}</text>
    <text x="716" y="${y}" class="baseline" text-anchor="end">${escapeXml(baselineLabel(mode, baseline))}</text>
    <text x="84" y="${y + 30}" class="delta">${escapeXml(baselineDelta(baseline))}</text>
  `;
}

/** 生成 800×1000 的本地 SVG 卡片，不访问网络。 */
export function renderCardSvg(data: CardData): string {
  const date = escapeXml(data.date);
  const content = data.hasToday
    ? `
      ${renderMode(data.today.computer, '电脑', 220, '#4dd6b0')}
      ${renderMode(data.today.writing, '写字', 428, '#7aa7ff')}
      <text x="84" y="676" class="section">前 7 天（不含今天）</text>
      ${renderBaselineRow('电脑', data.today.computer, data.baseline.computer, 724)}
      ${renderBaselineRow('写字', data.today.writing, data.baseline.writing, 790)}
      <text x="400" y="914" class="footer" text-anchor="middle">本地生成 · 仅保存在本机</text>
    `
    : `
      <text x="400" y="470" class="empty" text-anchor="middle">今天还没有有效测量</text>
      <text x="400" y="510" class="empty-hint" text-anchor="middle">先测量一组，再回来生成卡片</text>
      <text x="400" y="914" class="footer" text-anchor="middle">本地生成 · 仅保存在本机</text>
    `;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="我的脖子日报 ${date}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#141c20" />
      <stop offset="100%" stop-color="#0d1113" />
    </linearGradient>
    <style>
      text { font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif; fill: #e6edf0; }
      .eyebrow { font-size: 14px; letter-spacing: 2px; fill: #4dd6b0; }
      .date { font-size: 16px; fill: #8b9aa1; }
      .title { font-size: 42px; font-weight: 700; }
      .subtitle { font-size: 15px; fill: #8b9aa1; }
      .label { font-size: 18px; fill: #8b9aa1; }
      .big { font-size: 62px; font-weight: 700; }
      .minutes { font-size: 26px; font-weight: 600; }
      .hint { font-size: 13px; fill: #8b9aa1; }
      .section { font-size: 16px; font-weight: 600; fill: #8b9aa1; }
      .baseline { font-size: 14px; fill: #b7c5ca; }
      .delta { font-size: 13px; fill: #8b9aa1; }
      .footer { font-size: 12px; fill: #5d6d73; letter-spacing: 1px; }
      .empty { font-size: 28px; font-weight: 600; fill: #8b9aa1; }
      .empty-hint { font-size: 14px; fill: #5d6d73; }
    </style>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)" />
  <rect x="1" y="1" width="${WIDTH - 2}" height="${HEIGHT - 2}" rx="36" fill="none" stroke="#232e33" stroke-width="2" />
  <text x="56" y="70" class="eyebrow">NECK METER / DAILY CARD</text>
  <text x="744" y="70" class="date" text-anchor="end">${date}</text>
  <text x="56" y="132" class="title">我的脖子日报</text>
  <text x="56" y="168" class="subtitle">电脑与写字分开记录</text>
  ${content}
</svg>`;
}
