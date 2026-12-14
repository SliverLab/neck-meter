/** 会话历史：存 localStorage，关掉浏览器再打开还在 */

export interface ModeSummary {
  forwardSeconds: number;
  measuredSeconds: number;
  longestSeconds: number;
}

export interface SessionRecord {
  id: string;
  date: string;
  startedAt: string;
  endedAt: string;
  rulesetVersion: string;
  computerZero: number | null;
  writingZero: number | null;
  modes: {
    computer: ModeSummary | null;
    writing: ModeSummary | null;
  };
  forwardSeconds: number;
  measuredSeconds: number;
}

const KEY = 'neck.sessions.v1';

export function loadSessions(): SessionRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as SessionRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveSession(record: SessionRecord): void {
  const all = loadSessions();
  const index = all.findIndex((r) => r.id === record.id);
  if (index >= 0) all[index] = record;
  else all.push(record);
  localStorage.setItem(KEY, JSON.stringify(all.slice(-200)));
}

export function saveSessions(records: SessionRecord[]): void {
  localStorage.setItem(KEY, JSON.stringify(records.slice(-200)));
}

export function backupSessions(userId: string): void {
  const all = loadSessions();
  if (all.length === 0) return;
  localStorage.setItem(`neck.sessions.backup.${userId}`, JSON.stringify(all));
}

export function restoreSessions(userId: string): SessionRecord[] {
  try {
    const raw = localStorage.getItem(`neck.sessions.backup.${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SessionRecord[]) : [];
  } catch {
    return [];
  }
}

/** 本地和云端按 id 合并；同 id 保留 endedAt 更晚的那条 */
export function mergeSessions(local: SessionRecord[], remote: SessionRecord[]): SessionRecord[] {
  const byId = new Map(local.map((r) => [r.id, r]));
  for (const record of remote) {
    const prev = byId.get(record.id);
    if (!prev || (record.endedAt || '') > (prev.endedAt || '')) {
      byId.set(record.id, record);
    }
  }
  return [...byId.values()].sort((a, b) => (a.startedAt || '').localeCompare(b.startedAt || ''));
}

export function clearSessions(): void {
  localStorage.removeItem(KEY);
}

export function deleteSession(id: string): void {
  const all = loadSessions().filter((r) => r.id !== id);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function latestSession(): SessionRecord | null {
  const all = loadSessions();
  if (all.length === 0) return null;
  return [...all].sort((a, b) => {
    const ta = a.endedAt || a.startedAt;
    const tb = b.endedAt || b.startedAt;
    return tb.localeCompare(ta);
  })[0];
}

const ZERO_MIN = 0.1;
const ZERO_MAX = 0.25;
const MIN_MEASURED = 60;

function zeroOk(zero: number | null): boolean {
  return zero != null && zero >= ZERO_MIN && zero <= ZERO_MAX;
}

/** 该模式这次数据是否计入报告：零点合理、时长足够、写字零点不离谱 */
export function modeIsValid(record: SessionRecord, mode: 'computer' | 'writing'): boolean {
  const summary = record.modes[mode];
  if (!summary || summary.measuredSeconds < MIN_MEASURED) return false;
  if (mode === 'computer') return zeroOk(record.computerZero);
  if (!zeroOk(record.writingZero)) return false;
  if (record.computerZero != null && record.writingZero != null && record.writingZero - record.computerZero > 0.08) {
    return false;
  }
  return true;
}

export interface DayTotal {
  date: string;
  forwardSeconds: number;
  measuredSeconds: number;
  sessions: number;
}

export function dailyTotals(records: SessionRecord[], days: number): DayTotal[] {
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - (days - 1));

  const byDate = new Map<string, DayTotal>();
  for (const record of records) {
    if (new Date(`${record.date}T00:00:00`) < cutoff) continue;
    const day = byDate.get(record.date) ?? {
      date: record.date,
      forwardSeconds: 0,
      measuredSeconds: 0,
      sessions: 0,
    };
    day.forwardSeconds += record.forwardSeconds;
    day.measuredSeconds += record.measuredSeconds;
    day.sessions += 1;
    byDate.set(record.date, day);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
