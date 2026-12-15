import { modeIsValid, type SessionRecord } from '../storage/history.ts';

export type CardMode = {
  measuredSeconds: number;
  forwardSeconds: number;
  minutes: number;
  ratio: number | null;
};

export type CardBaseline = {
  ratio: number;
  days: number;
  delta: number;
};

export type CardData = {
  date: string;
  hasToday: boolean;
  today: {
    computer: CardMode;
    writing: CardMode;
  };
  baseline: {
    computer: CardBaseline | null;
    writing: CardBaseline | null;
  };
};

const MIN_BASELINE_DAYS = 3;
const BASELINE_DAYS = 7;

function shiftDate(dateKey: string, offset: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function emptyMode(): CardMode {
  return { measuredSeconds: 0, forwardSeconds: 0, minutes: 0, ratio: null };
}

function addMode(target: CardMode, record: SessionRecord, mode: 'computer' | 'writing'): void {
  if (!modeIsValid(record, mode)) return;
  const summary = record.modes[mode];
  if (!summary) return;
  target.measuredSeconds += summary.measuredSeconds;
  target.forwardSeconds += summary.forwardSeconds;
}

function finishMode(mode: CardMode): CardMode {
  return {
    ...mode,
    minutes: Math.round(mode.measuredSeconds / 60),
    ratio: mode.measuredSeconds > 0 ? (mode.forwardSeconds / mode.measuredSeconds) * 100 : null,
  };
}

function buildBaseline(
  records: SessionRecord[],
  date: string,
  mode: 'computer' | 'writing',
  today: CardMode,
): CardBaseline | null {
  if (today.ratio == null) return null;
  const byDate = new Map<string, { forward: number; measured: number }>();
  for (let offset = -BASELINE_DAYS; offset < 0; offset += 1) {
    const key = shiftDate(date, offset);
    byDate.set(key, { forward: 0, measured: 0 });
  }

  for (const record of records) {
    const target = byDate.get(record.date);
    if (!target) continue;
    if (!modeIsValid(record, mode)) continue;
    const summary = record.modes[mode];
    if (!summary) continue;
    target.forward += summary.forwardSeconds;
    target.measured += summary.measuredSeconds;
  }

  let forward = 0;
  let measured = 0;
  let days = 0;
  for (const value of byDate.values()) {
    if (value.measured <= 0) continue;
    forward += value.forward;
    measured += value.measured;
    days += 1;
  }
  if (days < MIN_BASELINE_DAYS || measured <= 0) return null;

  const ratio = (forward / measured) * 100;
  return { ratio, days, delta: today.ratio - ratio };
}

/** 只统计有效会话；电脑/写字分开；基线是今天之前的 7 天，至少 3 天。 */
export function buildCardData(records: SessionRecord[], date: string): CardData {
  const today = { computer: emptyMode(), writing: emptyMode() };

  for (const record of records) {
    if (record.date !== date) continue;
    addMode(today.computer, record, 'computer');
    addMode(today.writing, record, 'writing');
  }

  const computer = finishMode(today.computer);
  const writing = finishMode(today.writing);

  return {
    date,
    hasToday: computer.ratio != null || writing.ratio != null,
    today: { computer, writing },
    baseline: {
      computer: buildBaseline(records, date, 'computer', computer),
      writing: buildBaseline(records, date, 'writing', writing),
    },
  };
}
