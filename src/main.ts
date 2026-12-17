import { buildCardData } from './card/data';
import { renderCardSvg } from './card/svg';
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { computeCalibration, median, type CalibrationResult } from './core/calibration';
import { DEFAULT_POSTURE, PostureTracker, type PostureSnapshot } from './core/posture';
import { neckAngle } from './pose/angle';
import { createPoseEngine, type PoseEngine } from './pose/engine';
import { Ema, RollingSigma } from './signal/smooth';
import { backupSessions, clearSessions, deleteSession, latestSession, loadSessions, mergeSessions, modeIsValid, restoreSessions, saveSession, saveSessions, todayKey, type SessionRecord } from './storage/history';
import { cloudEnabled, cachedUser, deleteAllCloudSessions, deleteCloudSession, displayName, flushPending, getPushSetting, getPushStatus, pendingCount, pullSessions, pushSession, removePushToken, savePushToken, sendTestPush, signInWithUsername, signOutUser, signUpWithUsername } from './cloud/sync';

const $ = <T extends HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing element: ${sel}`);
  return el;
};

const video = $<HTMLVideoElement>('#video');
const canvas = $<HTMLCanvasElement>('#canvas');
const ctx = canvas.getContext('2d')!;
const stage = $<HTMLElement>('#stage');
const placeholder = $<HTMLElement>('#placeholder');
const startBtn = $<HTMLButtonElement>('#start');
const stopBtn = $<HTMLButtonElement>('#stop');
const discardBtn = $<HTMLButtonElement>('#discard');
const exportBtn = $<HTMLButtonElement>('#export');
const mirrorBox = $<HTMLInputElement>('#mirror');
const soundBox = $<HTMLInputElement>('#sound');
const stateEl = $<HTMLElement>('#state');
const historyEl = $<HTMLElement>('#history');
const zeroAlert = $<HTMLElement>('#zero-alert');
const zeroAlertText = $<HTMLElement>('#zero-alert-text');
const zeroAlertClose = $<HTMLButtonElement>('#zero-alert-close');
const printReportBtn = $<HTMLButtonElement>('#print-report');
const clearHistoryBtn = $<HTMLButtonElement>('#clear-history');
const deleteLastBtn = $<HTMLButtonElement>('#delete-last');
const importHistoryBtn = $<HTMLButtonElement>('#import-history');
const importFileInput = $<HTMLInputElement>('#import-file');
const exportAllBtn = $<HTMLButtonElement>('#export-all');
const generateCardBtn = $<HTMLButtonElement>('#generate-card');
const cardModal = $<HTMLElement>('#card-modal');
const cardPreview = $<HTMLElement>('#card-preview');
const cardDownload = $<HTMLButtonElement>('#card-download');
const cardClose = $<HTMLButtonElement>('#card-close');
const reportEls = {
  computer: $<HTMLElement>('#r-computer'),
  writing: $<HTMLElement>('#r-writing'),
  measured: $<HTMLElement>('#r-measured'),
  longest: $<HTMLElement>('#r-longest'),
  modes: $<HTMLElement>('#r-modes'),
  today: $<HTMLElement>('#r-today'),
  chartComputer: $<HTMLElement>('#r-chart-computer'),
  chartWriting: $<HTMLElement>('#r-chart-writing'),
};
const historyPageEl = $<HTMLElement>('#history-page');
const historyNewer = $<HTMLButtonElement>('#history-newer');
const historyOlder = $<HTMLButtonElement>('#history-older');
let historyPage = 0;
const syncStatusEl = $<HTMLElement>('#sync-status');
const accountNameEl = $<HTMLElement>('#account-name');
const accountBtn = $<HTMLButtonElement>('#account-btn');
const authModal = $<HTMLElement>('#auth-modal');
const authCloseBtn = $<HTMLButtonElement>('#auth-close');
const authTitle = $<HTMLElement>('#auth-title');
const authTabLogin = $<HTMLButtonElement>('#auth-tab-login');
const authTabRegister = $<HTMLButtonElement>('#auth-tab-register');
const authUsername = $<HTMLInputElement>('#auth-username');
const authPassword = $<HTMLInputElement>('#auth-password');
const authError = $<HTMLElement>('#auth-error');
const authSubmit = $<HTMLButtonElement>('#auth-submit');
const authForm = $<HTMLElement>('#auth-form');
const authAccount = $<HTMLElement>('#auth-account');
const authAccountName = $<HTMLElement>('#auth-account-name');
const authSignOut = $<HTMLButtonElement>('#auth-signout');
const authUpload = $<HTMLButtonElement>('#auth-upload');
const authUploadHint = $<HTMLElement>('#auth-upload-hint');
const pushStatus = $<HTMLElement>('#push-status');
const pushToken = $<HTMLInputElement>('#push-token');
const pushTime = $<HTMLInputElement>('#push-time');
const pushToggle = $<HTMLButtonElement>('#push-toggle');
const pushError = $<HTMLElement>('#push-error');
const pushSave = $<HTMLButtonElement>('#push-save');
const pushTest = $<HTMLButtonElement>('#push-test');
const pushRemove = $<HTMLButtonElement>('#push-remove');
const pushReceipt = $<HTMLElement>('#push-receipt');
const logEl = $<HTMLElement>('#log');

const hud = {
  angle: $<HTMLElement>('#angle'),
  sigma: $<HTMLElement>('#sigma'),
  fps: $<HTMLElement>('#fps'),
  infer: $<HTMLElement>('#infer'),
  session: $<HTMLElement>('#session'),
  total: $<HTMLElement>('#total'),
  longest: $<HTMLElement>('#longest'),
  ratio: $<HTMLElement>('#ratio'),
};

const debug = {
  side: $<HTMLElement>('#d-side'),
  delegate: $<HTMLElement>('#d-delegate'),
  ear: $<HTMLElement>('#d-ear'),
  shoulder: $<HTMLElement>('#d-shoulder'),
  raw: $<HTMLElement>('#d-raw'),
  smooth: $<HTMLElement>('#d-smooth'),
  cva: $<HTMLElement>('#d-cva'),
  vis: $<HTMLElement>('#d-vis'),
  b: $<HTMLElement>('#d-b'),
  c: $<HTMLElement>('#d-c'),
  d: $<HTMLElement>('#d-d'),
  fwd: $<HTMLElement>('#d-fwd'),
  trunk: $<HTMLElement>('#d-trunk'),
  neckRel: $<HTMLElement>('#d-neckrel'),
  camera: $<HTMLElement>('#d-camera'),
  ref: $<HTMLElement>('#d-ref'),
  enter: $<HTMLElement>('#d-enter'),
  habit: $<HTMLElement>('#d-habit'),
  writingZeroEl: $<HTMLElement>('#d-writingzero'),
};

const cameraSelect = $<HTMLSelectElement>('#camera');
const calibrateBtn = $<HTMLButtonElement>('#calibrate');
const rezeroBtn = $<HTMLButtonElement>('#rezero');
const modeComputerBtn = $<HTMLButtonElement>('#mode-computer');
const modeWritingBtn = $<HTMLButtonElement>('#mode-writing');
const calibPanel = $<HTMLElement>('#calib');
const calibName = $<HTMLElement>('#calib-name');
const calibHint = $<HTMLElement>('#calib-hint');
const calibCount = $<HTMLElement>('#calib-count');
const calibCancel = $<HTMLButtonElement>('#calib-cancel');

const actionButtons = $<HTMLElement>('#action-buttons');
const diagCount = $<HTMLElement>('#diag-count');

type PoseStatus = 'ok' | 'missing' | 'unreliable';

interface Latest {
  status: PoseStatus;
  raw: number | null;
  smooth: number | null;
  cva: number | null;
  side: 'left' | 'right' | null;
  ear: NormalizedLandmark | null;
  shoulder: NormalizedLandmark | null;
  visibility: number;
}

interface Sample {
  t: number;
  angle: number;
  raw: number;
}

const ACTIONS = ['坐直', '正常打字', '低头写字', '仰头', '前伸看屏', '左右偏头', '杵下巴', '写字-错误', '写字-正确'] as const;
type Action = (typeof ACTIONS)[number];
type Mode = 'computer' | 'writing';

interface DiagSample {
  t: number;
  action: Action;
  a: number | null;
  b: number | null;
  c: number | null;
  d: number | null;
  cva: number | null;
  fwd: number | null;
  roll: number | null;
  trunk: number | null;
  neckRel: number | null;
  vis: number;
  lm: Array<[number, number]> | null;
}

let engine: PoseEngine | null = null;
let stream: MediaStream | null = null;
let running = false;
let raf = 0;
let sessionStart = 0;
let sessionTimer = 0;
let lastVideoTime = -1;
let frames = 0;
let fps = 0;
let fpsWindowStart = 0;
let inferMs = 0;
let latest: Latest | null = null;
let lastSampleAt = 0;
let currentSide: 'left' | 'right' | null = null;
let currentAction: Action = '坐直';
let diagSamples: DiagSample[] = [];
let lastDiagAt = 0;
let diagLatest: {
  b: number | null;
  c: number | null;
  d: number | null;
  fwd: number | null;
  trunk: number | null;
  neckRel: number | null;
} | null = null;
let selectedDeviceId = localStorage.getItem('neck.cameraId') ?? '';

interface SavedCalibration {
  ref: number;
  sigma: number;
  range: number;
  at: string;
}

const CALIB_KEY = 'neck.calibration.v1';
let calibration: SavedCalibration | null = null;
try {
  const raw = localStorage.getItem(CALIB_KEY);
  if (raw) calibration = JSON.parse(raw) as SavedCalibration;
} catch {
  calibration = null;
}
if (calibration && (!Number.isFinite(calibration.ref) || !Number.isFinite(calibration.sigma))) {
  calibration = null;
}

let mode: Mode = 'computer';
let trackers: Record<Mode, PostureTracker | null> = { computer: null, writing: null };
let fwdBuf: number[] = [];
let postureSnap: PostureSnapshot | null = null;
let latestFwd: number | null = null;
let latestB: number | null = null;
let latestVis = 0;
let latestFwdAt = 0;
let lastPostureFeed = -1;
let computerZero: number | null = null;
let habitSamples: number[] = [];
let lastHabitSample = -1;
let writingZero: number | null = null;
let writingSamples: number[] = [];
let writingCaptureStart = -1;
let calibrating = false;
let calibAbort = false;
let sessionId = '';
let discardSession = false;
let sessionStartedAt = 0;
let autosaveTimer = 0;
let paused = false;
let pauseStartedAt = 0;
let pausedTotal = 0;

function mmss(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** 会话内已经过的时间，暂停期间不计 */
function elapsed(now = performance.now()): number {
  const currentPause = paused ? now - pauseStartedAt : 0;
  return Math.max(0, (now - sessionStart - pausedTotal - currentPause) / 1000);
}

let audioCtx: AudioContext | null = null;
let chimeArmed = true;
const CHIME_AFTER_SEC = 30; // 测试用 30 秒；正式使用改回 300

function initAudio(): void {
  try {
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
  } catch {
    audioCtx = null;
  }
}

/** 一声轻“叮”，不是人声，不打断 */
function chime(): void {
  if (!soundBox.checked) return;
  initAudio();
  if (!audioCtx) return;
  const ctx = audioCtx;
  const now = ctx.currentTime;
  [880, 1320].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const t0 = now + i * 0.12;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.4);
  });
}

function summarizeMode(tracker: PostureTracker | null) {
  if (!tracker) return null;
  return {
    forwardSeconds: tracker.forwardSeconds,
    measuredSeconds: tracker.measuredSeconds,
    longestSeconds: tracker.longestRunSeconds,
  };
}

function sessionTotals() {
  const computer = trackers.computer;
  const writing = trackers.writing;
  return {
    forward: (computer?.forwardSeconds ?? 0) + (writing?.forwardSeconds ?? 0),
    measured: (computer?.measuredSeconds ?? 0) + (writing?.measuredSeconds ?? 0),
  };
}

function currentRecord(): SessionRecord {
  const computer = summarizeMode(trackers.computer);
  const writing = summarizeMode(trackers.writing);
  return {
    id: sessionId,
    date: todayKey(),
    startedAt: new Date(sessionStartedAt).toISOString(),
    endedAt: new Date().toISOString(),
    rulesetVersion: 'v4-modes',
    computerZero,
    writingZero,
    modes: { computer, writing },
    forwardSeconds: (computer?.forwardSeconds ?? 0) + (writing?.forwardSeconds ?? 0),
    measuredSeconds: (computer?.measuredSeconds ?? 0) + (writing?.measuredSeconds ?? 0),
  };
}

function countableSessions(records: SessionRecord[]): SessionRecord[] {
  const out: SessionRecord[] = [];
  for (const record of records) {
    const computer = modeIsValid(record, 'computer') ? record.modes.computer : null;
    const writing = modeIsValid(record, 'writing') ? record.modes.writing : null;
    if (!computer && !writing) continue;
    out.push({
      ...record,
      modes: { computer, writing },
      forwardSeconds: (computer?.forwardSeconds ?? 0) + (writing?.forwardSeconds ?? 0),
      measuredSeconds: (computer?.measuredSeconds ?? 0) + (writing?.measuredSeconds ?? 0),
    });
  }
  return out;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function recordFromExport(data: any): SessionRecord | null {
  if (data && data.id && data.startedAt && data.endedAt && data.modes) {
    return data as SessionRecord;
  }
  if (!data || data.app !== 'neck-meter' || !data.modes) return null;
  const ended = data.exportedAt ? new Date(data.exportedAt) : new Date();
  if (Number.isNaN(ended.getTime())) return null;
  const started = new Date(ended.getTime() - (Number(data.durationSec) || 0) * 1000);

  const summary = (value: any) =>
    value
      ? {
          forwardSeconds: Number(value.forwardSeconds) || 0,
          measuredSeconds: Number(value.measuredSeconds) || 0,
          longestSeconds: Number(value.longestSeconds) || 0,
        }
      : null;

  const computer = summary(data.modes.computer);
  const writing = summary(data.modes.writing);
  if (!computer && !writing) return null;

  return {
    id: ended.toISOString(),
    date: localDateKey(started),
    startedAt: started.toISOString(),
    endedAt: ended.toISOString(),
    rulesetVersion: typeof data.rulesetVersion === 'string' ? data.rulesetVersion : 'imported',
    computerZero: typeof data.computerZero === 'number' ? data.computerZero : null,
    writingZero: typeof data.writingZero === 'number' ? data.writingZero : null,
    modes: { computer, writing },
    forwardSeconds: (computer?.forwardSeconds ?? 0) + (writing?.forwardSeconds ?? 0),
    measuredSeconds: (computer?.measuredSeconds ?? 0) + (writing?.measuredSeconds ?? 0),
  };
}

async function importExportFiles(files: FileList | null): Promise<void> {  if (!files || files.length === 0) return;
  const imported: SessionRecord[] = [];

  for (const file of Array.from(files)) {
    try {
      const data = JSON.parse(await file.text());
      if (Array.isArray(data)) {
        const records = data.map(recordFromExport).filter((item): item is SessionRecord => item !== null);
        imported.push(...records);
        log(`${file.name}：读取 ${records.length} 条`);
      } else {
        const record = recordFromExport(data);
        if (record) imported.push(record);
        else log(`跳过 ${file.name}：不是有效导出`);
      }
    } catch (err) {
      log(`导入 ${file.name} 失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (imported.length === 0) {
    log('没有可导入的会话');
    return;
  }

  const merged = mergeSessions(loadSessions(), imported);
  saveSessions(merged);
  renderHistory();
  renderReport();
  log(`已导入 ${imported.length} 条会话，合并后 ${merged.length} 条`);
}


function exportAllSessions(): void {
  const records = loadSessions();
  if (records.length === 0) {
    log('没有历史可导出');
    return;
  }
  const blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `neck-meter-history-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  log(`已导出全部历史：${records.length} 条`);
}

let cardSvg = '';
let cardDate = '';

function openCardModal(): void {
  const data = buildCardData(loadSessions(), todayKey());
  cardDate = data.date;
  cardSvg = renderCardSvg(data);
  cardPreview.innerHTML = cardSvg.replace(/^<\?xml[^>]*>\s*/, '');
  cardDownload.disabled = !data.hasToday;
  cardModal.hidden = false;
  cardClose.focus();
  log(data.hasToday ? `已生成今日卡片：${data.date}` : '今天没有有效测量，无法生成卡片');
}

function closeCardModal(): void {
  cardModal.hidden = true;
}

function downloadCard(): void {
  if (!cardSvg) return;
  const blob = new Blob([cardSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `neck-meter-card-${cardDate}.svg`;
  a.click();
  URL.revokeObjectURL(url);
  log(`已下载今日卡片：${cardDate}.svg`);
}

function renderHistory(): void {
  const records = countableSessions(loadSessions());
  if (records.length === 0) {
    historyEl.textContent = '历史：暂无记录';
    return;
  }
  const dayCount = new Set(records.map((r) => r.date)).size;
  const todayRecords = records.filter((r) => r.date === todayKey());
  const sum = (pick: (r: SessionRecord) => number) => todayRecords.reduce((s, r) => s + pick(r), 0);
  const cF = sum((r) => r.modes.computer?.forwardSeconds ?? 0);
  const cM = sum((r) => r.modes.computer?.measuredSeconds ?? 0);
  const wF = sum((r) => r.modes.writing?.forwardSeconds ?? 0);
  const wM = sum((r) => r.modes.writing?.measuredSeconds ?? 0);
  const pct = (f: number, m: number) => (m > 1 ? `${((f / m) * 100).toFixed(1)}%` : '--');
  historyEl.textContent = `今日 电脑 ${pct(cF, cM)} · 写字 ${pct(wF, wM)} · 共 ${dayCount} 个有记录日`;
}

function persistSession(): void {
  if (!sessionId || discardSession) return;
  saveSession(currentRecord());
  renderHistory();
  renderReport();
}

function renderReport(): void {
  deleteLastBtn.disabled = running || loadSessions().length === 0;
  const totals = sessionTotals();
  const longest = Math.max(
    trackers.computer?.longestRunSeconds ?? 0,
    trackers.writing?.longestRunSeconds ?? 0,
  );
  const pctOf = (tracker: PostureTracker | null) =>
    tracker && tracker.measuredSeconds > 1
      ? `${((tracker.forwardSeconds / tracker.measuredSeconds) * 100).toFixed(1)}%`
      : '--';
  reportEls.computer.textContent = pctOf(trackers.computer);
  reportEls.writing.textContent = pctOf(trackers.writing);
  reportEls.measured.textContent = mmss(totals.measured);
  reportEls.longest.textContent = mmss(longest);

  const modeLine = (label: string, tracker: PostureTracker | null) => {
    if (!tracker) return `<div>${label} · 未建立</div>`;
    const pct = tracker.measuredSeconds > 1 ? `${((tracker.forwardSeconds / tracker.measuredSeconds) * 100).toFixed(1)}%` : '--';
    return `<div>${label} · <b>${mmss(tracker.forwardSeconds)} / ${mmss(tracker.measuredSeconds)}</b> · ${pct}</div>`;
  };
  reportEls.modes.innerHTML = modeLine('电脑', trackers.computer) + modeLine('写字', trackers.writing);

  type DayAgg = { cF: number; cM: number; wF: number; wM: number; count: number };
  const allAgg = new Map<string, DayAgg>();
  const sessions = loadSessions();
  let todayExcluded = 0;
  const today = todayKey();

  for (const s of sessions) {
    const cOk = modeIsValid(s, 'computer');
    const wOk = modeIsValid(s, 'writing');
    if (!cOk && !wOk) {
      if (s.date === today) todayExcluded += 1;
      continue;
    }
    const a = allAgg.get(s.date) ?? { cF: 0, cM: 0, wF: 0, wM: 0, count: 0 };
    a.count += 1;
    if (cOk) {
      a.cF += s.modes.computer?.forwardSeconds ?? 0;
      a.cM += s.modes.computer?.measuredSeconds ?? 0;
    }
    if (wOk) {
      a.wF += s.modes.writing?.forwardSeconds ?? 0;
      a.wM += s.modes.writing?.measuredSeconds ?? 0;
    }
    allAgg.set(s.date, a);
  }

  // 只按有记录的日期分页，空白天不占位置；第 1 页是最新的 7 个有记录日。
  const allDates = [...allAgg.keys()].sort((a, b) => b.localeCompare(a));
  const pageSize = 7;
  const totalPages = Math.max(1, Math.ceil(allDates.length / pageSize));
  historyPage = Math.max(0, Math.min(historyPage, totalPages - 1));
  const dates = allDates.slice(historyPage * pageSize, (historyPage + 1) * pageSize).reverse();

  historyPageEl.textContent = allDates.length > 0 ? `第 ${historyPage + 1} / ${totalPages} 页` : '第 0 / 0 页';
  historyNewer.disabled = allDates.length === 0 || historyPage === 0;
  historyOlder.disabled = allDates.length === 0 || historyPage >= totalPages - 1;

  const todayAgg = allAgg.get(today);
  if (todayAgg && todayAgg.cM + todayAgg.wM > 1) {
    const p = (f: number, m: number) => (m > 1 ? `${((f / m) * 100).toFixed(1)}%` : '--');
    const excludedText = todayExcluded > 0 ? ` · 已排除 ${todayExcluded} 次测试/无效` : '';
    reportEls.today.textContent =
      `今日 · 电脑 ${mmss(todayAgg.cF)} / ${p(todayAgg.cF, todayAgg.cM)}` +
      ` · 写字 ${mmss(todayAgg.wF)} / ${p(todayAgg.wF, todayAgg.wM)}` +
      ` · ${todayAgg.count} 次会话${excludedText}`;
  } else {
    reportEls.today.textContent = '今日：暂无数据';
  }

  const renderTrend = (el: HTMLElement, pick: (a: DayAgg) => number | null, cls: string) => {
    const vals = dates.map((date) => pick(allAgg.get(date)!));
    if (vals.every((v) => v == null)) {
      el.innerHTML = `<p class="report-empty">${allDates.length > 0 ? '本页暂无数据' : '暂无历史记录'}</p>`;
      return;
    }
    const max = Math.max(10, ...vals.filter((v): v is number => v != null));
    el.innerHTML = dates
      .map((date, i) => {
        const v = vals[i];
        const h = v == null ? 1.5 : Math.min(92, (v / max) * 92);
        const tip = v == null ? `${date} · 无数据` : `${date} · ${v.toFixed(1)}%`;
        return `<div class="day" title="${tip}">
          <div class="bars"><div class="bar ${cls}" style="height:${h}%"></div></div>
          <label>${date.slice(5)}</label>
        </div>`;
      })
      .join('');
  };

  renderTrend(reportEls.chartComputer, (a) => (a.cM > 1 ? (a.cF / a.cM) * 100 : null), 'c');
  renderTrend(reportEls.chartWriting, (a) => (a.wM > 1 ? (a.wF / a.wM) * 100 : null), 'w');
}
function setSyncStatus(label: string, kind: 'local' | 'syncing' | 'synced' | 'error'): void {
  syncStatusEl.textContent = label;
  syncStatusEl.dataset.kind = kind;
}

type AuthMode = 'login' | 'register';
let authMode: AuthMode = 'login';

function isGuest(user: ReturnType<typeof cachedUser>): boolean {
  return !user || Boolean((user as { is_anonymous?: boolean }).is_anonymous);
}

function renderAccount(): void {
  const user = cachedUser();
  accountNameEl.textContent = displayName(user);
  accountBtn.textContent = isGuest(user) ? '登录 / 注册' : '账号';
}

function renderAuthView(): void {
  const user = cachedUser();
  const loggedIn = !isGuest(user);
  authForm.hidden = loggedIn;
  authAccount.hidden = !loggedIn;
  authAccountName.textContent = displayName(user);

  const localCount = loadSessions().length;
  const showUpload = loggedIn && localCount > 0;
  authUpload.hidden = !showUpload;
  authUploadHint.hidden = !showUpload;
  authUploadHint.textContent = showUpload ? `本机有 ${localCount} 条记录，可补传到云端。` : '';

  if (loggedIn) {
    pushToken.type = 'password';
    pushToggle.textContent = '显示';
    void refreshPushSetting();
  } else {
    pushStatus.textContent = '未绑定';
    pushStatus.dataset.bound = 'false';
    pushRemove.hidden = true;
    pushError.textContent = '';
    pushToken.value = '';
    pushTime.value = '22:00';
    renderPushReceipt(null, null, null);
  }
}

function renderPushReceipt(
  status: string | null | undefined,
  error: string | null | undefined,
  pushedAt: string | null | undefined,
): void {
  if (!status) {
    pushReceipt.textContent = '';
    return;
  }
  const time = pushedAt ? new Date(pushedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
  if (status === 'success') {
    pushReceipt.textContent = `上次推送：成功${time ? ` · ${time}` : ''}`;
  } else if (status === 'failed') {
    const detail = error ? ` · ${error.slice(0, 80)}` : '';
    pushReceipt.textContent = `上次推送：失败${detail}`;
  } else if (status === 'pending') {
    pushReceipt.textContent = '上次推送：发送中…';
  } else if (status === 'skipped') {
    pushReceipt.textContent = '上次推送：今天没有记录';
  } else {
    pushReceipt.textContent = `上次推送：${status}`;
  }
}

async function pollPushReceipt(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, 1500));
    try {
      const receipt = await getPushStatus();
      if (!receipt) return;
      renderPushReceipt(receipt.status, receipt.error, receipt.pushedAt);
      if (receipt.status && receipt.status !== 'pending') return;
    } catch {
      return;
    }
  }
}

async function refreshPushSetting(): Promise<void> {
  try {
    const setting = await getPushSetting();
    if (setting?.token && setting.provider === 'serverchan') {
      pushStatus.textContent = '已绑定';
      pushStatus.dataset.bound = 'true';
      pushRemove.hidden = false;
      pushToken.value = setting.token;
      pushTime.value = setting.pushTime;
      renderPushReceipt(setting.lastPushStatus, setting.lastPushError, setting.lastPushedAt);
    } else {
      pushStatus.textContent = '未绑定';
      pushStatus.dataset.bound = 'false';
      pushRemove.hidden = true;
      pushToken.value = '';
      pushTime.value = '22:00';
      renderPushReceipt(null, null, null);
    }
  } catch (err) {
    pushStatus.textContent = `读取失败：${err instanceof Error ? err.message : String(err)}`;
    pushStatus.dataset.bound = 'false';
    pushRemove.hidden = true;
  }
}

function setAuthMode(mode: AuthMode): void {
  authMode = mode;
  authTabLogin.classList.toggle('active', mode === 'login');
  authTabRegister.classList.toggle('active', mode === 'register');
  authTitle.textContent = mode === 'login' ? '登录' : '注册';
  authSubmit.textContent = mode === 'login' ? '登录' : '注册';
  authError.textContent = '';
}

function openAuth(mode: AuthMode): void {
  setAuthMode(mode);
  authModal.hidden = false;
  document.body.classList.add('auth-open');
  renderAuthView();
  if (location.hash !== '#login') history.replaceState(null, '', '#login');
  authPassword.value = '';
  const user = cachedUser();
  authUsername.value = user && !isGuest(user) ? displayName(user) : '';
  window.setTimeout(() => {
    if (authForm.hidden) authSignOut.focus();
    else authUsername.focus();
  }, 0);
}

function closeAuth(): void {
  authModal.hidden = true;
  document.body.classList.remove('auth-open');
  if (location.hash === '#login') history.replaceState(null, '', location.pathname + location.search);
}

function friendlyAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return '用户名或密码不正确';
  if (/already registered|already been registered/i.test(message)) return '用户名已被占用';
  if (/email not confirmed/i.test(message)) return '请先在 Supabase 关闭 Confirm email';
  return message;
}

async function submitAuth(): Promise<void> {
  if (authSubmit.disabled) return;
  authError.textContent = '';
  authSubmit.disabled = true;
  try {
    const user =
      authMode === 'login'
        ? await signInWithUsername(authUsername.value, authPassword.value)
        : await signUpWithUsername(authUsername.value, authPassword.value);

    const backup = restoreSessions(user.id);
    if (backup.length > 0) {
      saveSessions(mergeSessions(loadSessions(), backup));
    }

    closeAuth();
    renderAccount();
    await syncFromCloud();
    log(`${authMode === 'login' ? '已登录' : '已注册'}：${displayName(user)}`);
  } catch (err) {
    authError.textContent = friendlyAuthError(err instanceof Error ? err.message : String(err));
  } finally {
    authSubmit.disabled = false;
  }
}

async function syncFromCloud(): Promise<void> {
  if (!cloudEnabled()) {
    setSyncStatus('本地', 'local');
    log('云端未配置，使用本地模式');
    return;
  }
  try {
    setSyncStatus('同步中', 'syncing');
    log('云端同步中…');
    const remote = await pullSessions(7);
    if (remote.length === 0) {
      setSyncStatus('已同步', 'synced');
      log('云端暂无历史记录');
      return;
    }
    const merged = mergeSessions(loadSessions(), remote);
    saveSessions(merged);
    renderHistory();
    renderReport();
    setSyncStatus('已同步', 'synced');
    log(`云端同步：远端 ${remote.length} 条，合并后 ${merged.length} 条`);
  } catch (err) {
    setSyncStatus('离线', 'error');
    log(`云端拉取失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

async function retryPending(): Promise<void> {
  const count = pendingCount();
  if (count === 0) return;
  setSyncStatus('同步中', 'syncing');
  log(`补传 ${count} 条待同步会话…`);
  try {
    const result = await flushPending();
    if (result.failed > 0) {
      setSyncStatus(`离线 · ${pendingCount()} 待传`, 'error');
      log(`补传：成功 ${result.ok} 条，仍待同步 ${pendingCount()} 条`);
    } else {
      setSyncStatus('已同步', 'synced');
      log(`补传完成：${result.ok} 条`);
    }
  } catch (err) {
    setSyncStatus('离线', 'error');
    log(`补传失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function showZeroAlert(message: string): void {
  zeroAlertText.textContent = message;
  zeroAlert.hidden = false;
}

function checkZero(label: string, zero: number | null): void {
  if (zero == null) return;
  if (zero < 0.1 || zero > 0.25) {
    const message = `${label} ${zero.toFixed(3)} 不在常见范围 0.10–0.25。可能采到了前伸或过直的姿势，建议暂停后刷新重来；继续使用会让统计偏高或偏低。`;
    log(`⚠️ ${message}`);
    showZeroAlert(message);
  }
}

const ema = new Ema(0.25);
const sigma = new RollingSigma(90);
const samples: Sample[] = [];

const EAR_L = 7;
const EAR_R = 8;
const SHOULDER_L = 11;
const SHOULDER_R = 12;
const HIP_L = 23;
const HIP_R = 24;
const NOSE = 0;

const logLines: string[] = [];

function log(message: string): void {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const line = `[${time}] ${message}`;
  logLines.push(line);
  if (logLines.length > 300) logLines.shift();
  logEl.textContent = `${line}\n${logEl.textContent ?? ''}`.slice(0, 4000);
}

function setState(text: string, kind: 'idle' | 'loading' | 'ok' | 'warn' | 'bad'): void {
  stateEl.textContent = text;
  stateEl.dataset.state = kind;
}

const INTERNAL_CAM = /integrated|ir camera|内置|红外|前置|front|hello/i;
const VIRTUAL_CAM = /vivo|office|虚拟|virtual|obs|snap|manycam/i;

function isExternalCamera(label: string): boolean {
  if (!label) return false;
  return !INTERNAL_CAM.test(label) && !VIRTUAL_CAM.test(label);
}

function cameraScore(label: string): number {
  if (!isExternalCamera(label)) return -1;
  if (/decxin|usb|webcam|外接/i.test(label)) return 3;
  return 1;
}

function pickPreferredCamera(cams: MediaDeviceInfo[]): MediaDeviceInfo | undefined {
  const ranked = cams
    .map((cam) => ({ cam, score: cameraScore(cam.label) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  return ranked[0]?.cam;
}

async function listCameras(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

async function refreshCameras(): Promise<MediaDeviceInfo[]> {
  const cams = await listCameras();
  cameraSelect.innerHTML = '';
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = '自动（优先外接）';
  cameraSelect.append(auto);
  cams.forEach((cam, index) => {
    const option = document.createElement('option');
    option.value = cam.deviceId;
    option.textContent = cam.label || `摄像头 ${index + 1}`;
    cameraSelect.append(option);
  });
  if (selectedDeviceId && !cams.some((cam) => cam.deviceId === selectedDeviceId)) {
    selectedDeviceId = '';
  }
  cameraSelect.value = selectedDeviceId;
  return cams;
}

async function openStream(deviceId: string): Promise<MediaStream> {
  const video: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 } };
  if (deviceId) video.deviceId = { exact: deviceId };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video });
  } catch (err) {
    if (!deviceId) throw err;
    log(`指定摄像头打不开，回退默认设备：${err instanceof Error ? err.message : String(err)}`);
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  }
}

async function switchCamera(deviceId: string): Promise<void> {
  const next = await openStream(deviceId);
  const previous = stream;
  stream = next;
  video.srcObject = next;
  await video.play();
  previous?.getTracks().forEach((track) => track.stop());

  const track = next.getVideoTracks()[0];
  const actualId = track?.getSettings().deviceId ?? '';
  const label = track?.label ?? '--';
  if (actualId) {
    selectedDeviceId = actualId;
    cameraSelect.value = actualId;
    localStorage.setItem('neck.cameraId', actualId);
  }
  ema.reset();
  sigma.reset();
  debug.camera.textContent = label;
  log(`摄像头：${label}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeTracker(mode: Mode, zero: number): PostureTracker {
  const [enterMargin, exitMargin] = mode === 'computer' ? [0.12, 0.09] : [0.12, 0.09];
  return new PostureTracker({ ...DEFAULT_POSTURE, enter: zero + enterMargin, exit: zero + exitMargin });
}

function smoothFwd(value: number | null): number | null {
  if (value == null) {
    fwdBuf = [];
    return null;
  }
  fwdBuf.push(value);
  if (fwdBuf.length > 5) fwdBuf.shift();
  return median(fwdBuf);
}

function setMode(next: Mode): void {
  if (mode === next) return;
  trackers[mode]?.pause();
  mode = next;
  fwdBuf = [];
  modeComputerBtn.classList.toggle('active', next === 'computer');
  modeWritingBtn.classList.toggle('active', next === 'writing');
  renderReport();
  if (next === 'writing' && writingZero == null) {
    writingCaptureStart = elapsed();
    writingSamples = [];
    log('保持正确写字姿势 15 秒，建立写字零点');
  }
  chimeArmed = true;
  if (next !== 'writing' && writingZero == null) {
    writingCaptureStart = -1;
    writingSamples = [];
  }
  log(`模式：${next === 'computer' ? '电脑' : '写字'}`);
}

function feedPosture(now: number): void {
  if (!running || calibrating) return;
  const t = elapsed(now);
  if (t - lastPostureFeed < 0.1) return;
  lastPostureFeed = t;

  // 电脑零点：会话开始后自然打字，排除低头帧，采满 80 个有效样本
  if (
    computerZero == null &&
    habitSamples.length < 80 &&
    t <= 240 &&
    latestFwd != null &&
    latestB != null &&
    latestB < 1 &&
    now - latestFwdAt < 400 &&
    t - lastHabitSample >= 0.5
  ) {
    habitSamples.push(latestFwd);
    lastHabitSample = t;
  }
  if (computerZero == null && habitSamples.length >= 80) {
    computerZero = median(habitSamples);
    trackers.computer = makeTracker('computer', computerZero);
    log(`电脑零点建立：${computerZero.toFixed(3)}，阈值 ${trackers.computer.cfg.enter.toFixed(3)}`);
    checkZero('电脑零点', computerZero);
  }

  // 写字零点：切到写字后 15 秒正确写字
  if (mode === 'writing' && writingZero == null && writingCaptureStart >= 0) {
    if (latestFwd != null) writingSamples.push(latestFwd);
    if (t - writingCaptureStart >= 45 && writingSamples.length < 40) {
      writingCaptureStart = -1;
      writingSamples = [];
      postureSnap = null;
      if (computerZero != null) {
        writingZero = computerZero;
        trackers.writing = makeTracker('writing', writingZero);
        log('写字零点采集超时：45 秒内有效点不足 40，回退到电脑零点');
        showZeroAlert('写字零点采集超时：关键点不足，已回退到电脑零点。写字统计可能偏高。');
      } else {
        log('写字零点采集超时，切回电脑模式');
        setMode('computer');
      }
      return;
    }
    if (t - writingCaptureStart >= 15 && writingSamples.length >= 40) {
      const captured = median(writingSamples);
      if (computerZero != null && captured - computerZero > 0.25) {
        // 采到的“正确写字”比电脑零点多 0.25 以上，几乎可以确定没坐正
        writingZero = computerZero;
        log(
          `写字零点 ${captured.toFixed(3)} 不可信（比电脑零点高 ${(captured - computerZero).toFixed(3)}），回退到电脑零点`,
        );
      } else {
        writingZero = captured;
        log(`写字零点建立：${writingZero.toFixed(3)}`);
      }
      trackers.writing = makeTracker('writing', writingZero);
      writingCaptureStart = -1;
      checkZero('写字零点', writingZero);
      if (computerZero != null && writingZero - computerZero > 0.08) {
        const message = `写字零点 ${writingZero.toFixed(3)} 比电脑零点高 ${(writingZero - computerZero).toFixed(3)}，采集时可能已经前伸；写字统计会偏低。`;
        log(`⚠️ ${message}`);
        showZeroAlert(message);
      }
    } else {
      postureSnap = null;
      return;
    }
  }

  const tracker = trackers[mode];
  if (!tracker) return;
  postureSnap = tracker.step({ t, fwd: smoothFwd(latestFwd), b: latestB, vis: latestVis });

  if (postureSnap.state === 'forward' && postureSnap.currentSeconds >= CHIME_AFTER_SEC && chimeArmed) {
    chimeArmed = false;
    chime();
    log(`叮：持续前伸已 ${CHIME_AFTER_SEC >= 60 ? `${CHIME_AFTER_SEC / 60} 分钟` : `${CHIME_AFTER_SEC} 秒`}`);
  } else if (postureSnap.state === 'normal' || postureSnap.state === 'unmeasurable') {
    chimeArmed = true;
  }
}

async function runCalibration(): Promise<void> {
  if (!running) {
    log('先开启摄像头再校准');
    return;
  }
  if (latestFwd == null) {
    log('没检测到有效姿态：坐正、让耳朵和肩膀都在画面里');
    return;
  }

  const phases = [
    {
      name: '参考位',
      sec: 20,
      hint: '背贴椅背，头顶向上拔，下巴微收，眼睛看屏幕上沿，保持不动',
      bucket: [] as number[],
    },
    {
      name: '前探位',
      sec: 10,
      hint: '坐骨不动，头往前探到舒服的极限，保持住',
      bucket: [] as number[],
    },
    {
      name: '回参考位',
      sec: 10,
      hint: '回到刚才的参考位，保持住——这一步在检查你能不能重复',
      bucket: [] as number[],
    },
  ];

  calibrating = true;
  calibAbort = false;
  calibrateBtn.disabled = true;
  calibPanel.hidden = false;

  try {
    for (const phase of phases) {
      calibName.textContent = phase.name;
      calibHint.textContent = phase.hint;
      const end = performance.now() + phase.sec * 1000;
      while (performance.now() < end) {
        await sleep(100);
        if (!running || calibAbort) throw new Error('cancelled');
        calibCount.textContent = String(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
        if (latestFwd != null && performance.now() - latestFwdAt < 400) {
          phase.bucket.push(latestFwd);
        }
      }
    }

    const result: CalibrationResult = computeCalibration(phases[0].bucket, phases[1].bucket, phases[2].bucket);
    if (result.ok) {
      calibration = {
        ref: result.ref,
        sigma: result.sigma,
        range: result.range,
        at: new Date().toISOString(),
      };
      localStorage.setItem(CALIB_KEY, JSON.stringify(calibration));
      log(
        `校准通过：参考位 ${result.ref.toFixed(3)}，σ ${result.sigma.toFixed(3)}，前探幅度 ${result.range.toFixed(3)}（仅供参考，不改变阈值）`,
      );
    } else {
      log(`校准失败：${result.reason}`);
    }
  } catch {
    log('校准已取消，旧基线保留');
  } finally {
    calibrating = false;
    calibPanel.hidden = true;
    calibrateBtn.disabled = false;
  }
}

function resetMetrics(): void {
  ema.reset();
  sigma.reset();
  samples.length = 0;
  latest = null;
  lastVideoTime = -1;
  frames = 0;
  fps = 0;
  inferMs = 0;
  lastSampleAt = 0;
  currentSide = null;
  diagSamples = [];
  lastDiagAt = 0;
  diagLatest = null;
  diagCount.textContent = '0 个采样';
  postureSnap = null;
  zeroAlert.hidden = true;
  lastPostureFeed = -1;
  habitSamples = [];
  lastHabitSample = -1;
  computerZero = null;
  writingZero = null;
  writingSamples = [];
  writingCaptureStart = -1;
  trackers = { computer: null, writing: null };
  latestFwd = null;
  latestB = null;
  latestVis = 0;
  latestFwdAt = 0;
  fwdBuf = [];
  chimeArmed = true;
}

async function start(): Promise<void> {
  startBtn.disabled = true;
  initAudio();
  setState('正在请求摄像头…', 'loading');
  log('请求摄像头（1280×720，前置）');
  try {
    stream = await openStream(selectedDeviceId);
  } catch (err) {
    const name = err instanceof DOMException ? err.name : String(err);
    const reason =
      name === 'NotAllowedError'
        ? '摄像头权限被拒绝：在地址栏左侧允许摄像头后重试'
        : name === 'NotFoundError'
          ? '没有找到摄像头'
          : `摄像头启动失败：${name}`;
    log(reason);
    setState(reason, 'bad');
    startBtn.disabled = false;
    return;
  }

  video.srcObject = stream;
  await video.play();
  placeholder.hidden = true;

  const cams = await refreshCameras();
  log(`可用摄像头：${cams.map((cam) => cam.label || '(未命名)').join(' / ') || '无'}`);
  const currentTrack = stream.getVideoTracks()[0];
  const currentId = currentTrack?.getSettings().deviceId ?? '';

  const external = pickPreferredCamera(cams);
  const savedLabel = cams.find((cam) => cam.deviceId === selectedDeviceId)?.label ?? '';
  const savedIsInternal = selectedDeviceId !== '' && savedLabel !== '' && !isExternalCamera(savedLabel);

  if (external && (!selectedDeviceId || savedIsInternal) && external.deviceId !== currentId) {
    // 第一次用，或之前误存了内置摄像头：优先切到外接
    await switchCamera(external.deviceId);
  } else if (!selectedDeviceId) {
    selectedDeviceId = currentId;
    cameraSelect.value = currentId;
    if (currentId) localStorage.setItem('neck.cameraId', currentId);
    debug.camera.textContent = currentTrack?.label ?? '--';
  } else {
    debug.camera.textContent = currentTrack?.label ?? '--';
  }

  if (!engine) {
    setState('正在加载姿态模型…', 'loading');
    log('加载本地 MediaPipe 模型（首次约 2–5 秒）');
    try {
      engine = await createPoseEngine();
      debug.delegate.textContent = `${engine.delegate} · ${Math.round(engine.initMs)} ms`;
      log(`模型就绪：${engine.delegate} delegate，${Math.round(engine.initMs)} ms`);
    } catch (err) {
      log(`模型加载失败：${err instanceof Error ? err.message : String(err)}`);
      setState('模型加载失败，看下方日志', 'bad');
      stop();
      return;
    }
  }

  if (paused && sessionId) {
    const resumeAt = performance.now();
    pausedTotal += resumeAt - pauseStartedAt;
    paused = false;
    lastVideoTime = -1;
    frames = 0;
    fpsWindowStart = resumeAt;
    running = true;
    startBtn.disabled = true;
    stopBtn.disabled = false;
    exportBtn.disabled = false;
    calibrateBtn.disabled = false;
    rezeroBtn.disabled = false;
    discardBtn.disabled = false;
    setState('继续测量…', 'ok');
    log('继续会话');
    startTimers();
    loop();
    return;
  }

  resetMetrics();
  renderReport();
  paused = false;
  pausedTotal = 0;
  calibrateBtn.disabled = false;
  rezeroBtn.disabled = false;
  discardBtn.disabled = false;
  if (calibration) {
    log(`校准仅作参考（不决定阈值）：参考位 ${calibration.ref.toFixed(3)}，σ ${calibration.sigma.toFixed(3)}`);
  } else {
    log('未校准：不影响测量，阈值由本次会话的零点决定');
  }
  log('开始建立电脑零点：自然打字约 1 分钟，不要刻意坐直');
  sessionId = new Date().toISOString();
  sessionStartedAt = Date.now();
  sessionStart = performance.now();
  fpsWindowStart = sessionStart;
  running = true;
  startBtn.disabled = true;
  stopBtn.disabled = false;
  exportBtn.disabled = false;
  setState('测量中 · 正面或侧前方均可', 'ok');
  startTimers();
  loop();
}

function startTimers(): void {
  window.clearInterval(sessionTimer);
  sessionTimer = window.setInterval(() => {
    hud.session.textContent = mmss(elapsed());
  }, 500);
  window.clearInterval(autosaveTimer);
  autosaveTimer = window.setInterval(() => {
    if (running) persistSession();
  }, 30000);
}

function stop(): void {
  if (running) {
    paused = true;
    pauseStartedAt = performance.now();
    trackers[mode]?.pause();
  }
  running = false;
  cancelAnimationFrame(raf);
  window.clearInterval(sessionTimer);
  window.clearInterval(autosaveTimer);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  placeholder.hidden = false;
  startBtn.disabled = false;
  startBtn.textContent = sessionId ? '继续' : '开启摄像头';
  stopBtn.disabled = true;
  exportBtn.disabled = samples.length === 0 && diagSamples.length === 0;
  calibrateBtn.disabled = true;
  rezeroBtn.disabled = true;
  discardBtn.disabled = true;
  const modeLog = (label: string, tracker: PostureTracker | null) => {
    if (!tracker) return `${label}：未建立`;
    const pct = tracker.measuredSeconds > 1 ? ((tracker.forwardSeconds / tracker.measuredSeconds) * 100).toFixed(1) : '--';
    return `${label}：前伸 ${mmss(tracker.forwardSeconds)} / 有效 ${mmss(tracker.measuredSeconds)} = ${pct}%`;
  };
  log(modeLog('电脑', trackers.computer));
  log(modeLog('写字', trackers.writing));
  persistSession();
  if (sessionId) {
    setSyncStatus('同步中', 'syncing');
    void pushSession(currentRecord())
      .then(() => {
        setSyncStatus('已同步', 'synced');
        log('云端已保存本次会话');
      })
      .catch((err) => {
        setSyncStatus(`离线 · ${pendingCount()} 待传`, 'error');
        log(`云端保存失败，已加入待同步：${err.message}`);
      });
  }
  setState('已暂停 · 点「继续」接着测', 'idle');
  log('已暂停，数据保留');
}

function loop(): void {
  if (!running || !engine) return;
  raf = requestAnimationFrame(loop);
  if (video.readyState < 2 || video.videoWidth === 0) return;

  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const t0 = performance.now();
    const result = engine.landmarker.detectForVideo(video, performance.now());
    const dt = performance.now() - t0;
    inferMs = inferMs === 0 ? dt : inferMs * 0.9 + dt * 0.1;
    frames += 1;
    processResult(result.landmarks?.[0] ?? null);
  }

  const now = performance.now();
  feedPosture(now);
  if (now - fpsWindowStart >= 1000) {
    fps = (frames * 1000) / (now - fpsWindowStart);
    frames = 0;
    fpsWindowStart = now;
  }
  updateHud(now);
}

function processResult(lm: NormalizedLandmark[] | null): void {
  if (!lm) {
    latest = { status: 'missing', raw: null, smooth: null, cva: null, side: null, ear: null, shoulder: null, visibility: 0 };
    clearCanvas();
    return;
  }

  const vis = (i: number): number => lm[i]?.visibility ?? 0;
  latestFwd = null;
  latestB = null;
  latestVis = 0;
  const leftScore = (vis(EAR_L) + vis(SHOULDER_L)) / 2;
  const rightScore = (vis(EAR_R) + vis(SHOULDER_R)) / 2;
  // 左右侧切换加 0.15 的余量，避免正脸时两侧可视度接近、每帧来回跳导致角度突变
  if (currentSide === null) {
    currentSide = leftScore >= rightScore ? 'left' : 'right';
  } else if (currentSide === 'left' && rightScore > leftScore + 0.15) {
    currentSide = 'right';
  } else if (currentSide === 'right' && leftScore > rightScore + 0.15) {
    currentSide = 'left';
  }
  const useLeft = currentSide === 'left';
  const ear = lm[useLeft ? EAR_L : EAR_R];
  const shoulder = lm[useLeft ? SHOULDER_L : SHOULDER_R];
  const score = Math.max(leftScore, rightScore);

  const reading = score >= 0.4 && ear && shoulder ? neckAngle(ear, shoulder) : null;
  if (!reading) {
    latest = {
      status: score < 0.4 ? 'unreliable' : 'missing',
      raw: null,
      smooth: null,
      cva: null,
      side: useLeft ? 'left' : 'right',
      ear: ear ?? null,
      shoulder: shoulder ?? null,
      visibility: score,
    };
  } else {
    const smooth = ema.push(reading.angle);
    sigma.push(smooth);
    latest = {
      status: 'ok',
      raw: reading.angle,
      smooth,
      cva: reading.cva,
      side: useLeft ? 'left' : 'right',
      ear,
      shoulder,
      visibility: score,
    };
    const t = (performance.now() - sessionStart) / 1000;
    if (t - lastSampleAt >= 0.5) {
      samples.push({ t: Number(t.toFixed(2)), angle: Number(smooth.toFixed(2)), raw: Number(reading.angle.toFixed(2)) });
      lastSampleAt = t;
    }

    // 诊断采样：几何量 + 原始关键点，便于事后离线比较
    const nose = lm[NOSE];
    const earL = lm[EAR_L];
    const earR = lm[EAR_R];
    const shL = lm[SHOULDER_L];
    const shR = lm[SHOULDER_R];
    const hipL = lm[HIP_L];
    const hipR = lm[HIP_R];

    let b: number | null = null;
    let c: number | null = null;
    let d: number | null = null;
    let cva: number | null = null;
    let fwd: number | null = null;
    let roll: number | null = null;
    let trunk: number | null = null;
    let neckRel: number | null = null;

    if (nose && earL && earR && shL && shR) {
      const earMidX = (earL.x + earR.x) / 2;
      const earMidY = (earL.y + earR.y) / 2;
      const shMidX = (shL.x + shR.x) / 2;
      const shMidY = (shL.y + shR.y) / 2;
      const earDist = Math.hypot(earL.x - earR.x, earL.y - earR.y);
      const shWidth = Math.hypot(shL.x - shR.x, shL.y - shR.y);

      if (earDist > 1e-6) b = (nose.y - earMidY) / earDist;
      if (shWidth > 1e-6) {
        c = (shMidY - earMidY) / shWidth;
        d = earDist / shWidth;
        fwd = (earMidX - shMidX) / shWidth;
        roll = (Math.atan2(Math.abs(shL.y - shR.y), Math.abs(shL.x - shR.x)) * 180) / Math.PI;
      }
      // CVA：肩→耳的连线与水平线的夹角
      cva = (Math.atan2(shMidY - earMidY, Math.abs(earMidX - shMidX)) * 180) / Math.PI;

      // 髋部可见时，才能算「颈相对躯干」——这才是代偿本身
      if (hipL && hipR) {
        const hipVis = ((hipL.visibility ?? 0) + (hipR.visibility ?? 0)) / 2;
        if (hipVis >= 0.4) {
          const hipMidX = (hipL.x + hipR.x) / 2;
          const hipMidY = (hipL.y + hipR.y) / 2;
          const tx = shMidX - hipMidX;
          const ty = shMidY - hipMidY;
          if (Math.abs(ty) > 1e-6) {
            trunk = (Math.atan2(Math.abs(tx), -ty) * 180) / Math.PI;
          }
          const ax = earMidX - shMidX;
          const ay = earMidY - shMidY;
          const ux = -tx;
          const uy = -ty;
          const denom = Math.hypot(ax, ay) * Math.hypot(ux, uy);
          if (denom > 1e-9) {
            const cosine = (ax * ux + ay * uy) / denom;
            neckRel = (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
          }
        }
      }
      diagLatest = { b, c, d, fwd, trunk, neckRel };
      const sane = fwd != null && Math.abs(fwd) <= 0.8 && (b == null || b <= 1.8);
      latestFwd = sane ? fwd : null;
      latestB = sane ? b : null;
      latestVis = sane ? score : 0;
      latestFwdAt = performance.now();
    }

    if (t - lastDiagAt >= 0.2 && diagSamples.length < 20000) {
      lastDiagAt = t;
      const idx = [NOSE, EAR_L, EAR_R, SHOULDER_L, SHOULDER_R, HIP_L, HIP_R];
      const pts = idx.map((i) => lm[i]);
      const lmCoords = pts.every((p) => p)
        ? (pts.map((p) => [Number(p!.x.toFixed(4)), Number(p!.y.toFixed(4))]) as Array<[number, number]>)
        : null;
      diagSamples.push({
        t: Number(t.toFixed(2)),
        action: currentAction,
        a: Number(reading.angle.toFixed(2)),
        b: b == null ? null : Number(b.toFixed(4)),
        c: c == null ? null : Number(c.toFixed(4)),
        d: d == null ? null : Number(d.toFixed(4)),
        cva: cva == null ? null : Number(cva.toFixed(2)),
        fwd: fwd == null ? null : Number(fwd.toFixed(4)),
        roll: roll == null ? null : Number(roll.toFixed(2)),
        trunk: trunk == null ? null : Number(trunk.toFixed(2)),
        neckRel: neckRel == null ? null : Number(neckRel.toFixed(2)),
        vis: Number(score.toFixed(2)),
        lm: lmCoords,
      });
      diagCount.textContent = `${diagSamples.length} 个采样`;
    }
  }
  draw(lm, useLeft);
}

function draw(lm: NormalizedLandmark[], useLeft: boolean): void {
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return;
  ctx.clearRect(0, 0, w, h);

  const px = (p: NormalizedLandmark) => ({ x: p.x * w, y: p.y * h });
  const lw = Math.max(2, w / 480);
  const pairs: Array<[number, number, boolean]> = [
    [EAR_L, SHOULDER_L, useLeft],
    [EAR_R, SHOULDER_R, !useLeft],
    [EAR_L, EAR_R, false],
    [NOSE, EAR_L, false],
    [NOSE, EAR_R, false],
    [SHOULDER_L, SHOULDER_R, false],
  ];

  for (const [a, b, highlight] of pairs) {
    const pa = lm[a];
    const pb = lm[b];
    if (!pa || !pb) continue;
    ctx.strokeStyle = highlight ? '#4dd6b0' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = highlight ? lw * 2 : lw;
    const A = px(pa);
    const B = px(pb);
    ctx.beginPath();
    ctx.moveTo(A.x, A.y);
    ctx.lineTo(B.x, B.y);
    ctx.stroke();
  }

  for (const i of [NOSE, EAR_L, EAR_R, SHOULDER_L, SHOULDER_R]) {
    const p = lm[i];
    if (!p) continue;
    const { x, y } = px(p);
    const r = Math.max(3, w / 300);
    ctx.fillStyle = i === EAR_L || i === EAR_R ? '#4dd6b0' : 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function clearCanvas(): void {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

let lastHudAt = 0;

function updateHud(now: number): void {
  if (now - lastHudAt < 100) return;
  lastHudAt = now;

  hud.fps.textContent = fps > 0 ? fps.toFixed(1) : '--';
  hud.infer.textContent = inferMs > 0 ? inferMs.toFixed(1) : '--';
  hud.sigma.textContent = sigma.value > 0 ? sigma.value.toFixed(1) : '--';
  hud.angle.textContent = latest?.smooth != null ? latest.smooth.toFixed(1) : '--';

  hud.total.textContent = mmss(postureSnap?.forwardSeconds ?? 0);
  hud.longest.textContent = mmss(postureSnap?.longestSeconds ?? 0);
  const active = trackers[mode];
  hud.ratio.textContent =
    active && active.measuredSeconds > 1
      ? ((active.forwardSeconds / active.measuredSeconds) * 100).toFixed(1)
      : '--';

  if (!calibrating) {
    const modeLabel = mode === 'computer' ? '电脑' : '写字';
    const t = elapsed();
    if (mode === 'writing' && writingZero == null) {
      const left = writingCaptureStart >= 0 ? Math.max(0, 15 - (t - writingCaptureStart)) : 15;
      const n = Math.min(writingSamples.length, 40);
      const tail = left > 0 ? `${Math.ceil(left)} 秒 · ${n}/40` : `还差 ${40 - n} 个点`;
      setState(`写字 · 保持正确姿势 ${tail}`, 'loading');
    } else if (computerZero == null) {
      setState(`电脑 · 建立零点：自然打字 ${Math.min(habitSamples.length, 80)}/80`, 'loading');
    } else if (!postureSnap) {
      setState(`${modeLabel} · 测量中`, 'ok');
    } else if (postureSnap.state === 'forward') {
      setState(`${modeLabel} · 前伸中 · 已 ${Math.floor(postureSnap.currentSeconds)} 秒`, 'warn');
    } else if (postureSnap.state === 'moving') {
      setState(`${modeLabel} · 移动中 · 暂停计时`, 'idle');
    } else if (postureSnap.state === 'unmeasurable') {
      setState('未检测到人', 'warn');
    } else {
      setState(`${modeLabel} · 姿态正常`, 'ok');
    }
  }

  if (!latest) return;

  if (latest.ear && latest.shoulder && latest.side) {
    debug.side.textContent = latest.side === 'left' ? '左（耳 7 / 肩 11）' : '右（耳 8 / 肩 12）';
    debug.ear.textContent = `${latest.ear.x.toFixed(3)}, ${latest.ear.y.toFixed(3)}`;
    debug.shoulder.textContent = `${latest.shoulder.x.toFixed(3)}, ${latest.shoulder.y.toFixed(3)}`;
    debug.vis.textContent = latest.visibility.toFixed(2);
    debug.raw.textContent = latest.raw != null ? `${latest.raw.toFixed(2)}°` : '--';
    debug.smooth.textContent = latest.smooth != null ? `${latest.smooth.toFixed(2)}°` : '--';
    debug.cva.textContent = latest.cva != null ? `${latest.cva.toFixed(1)}°` : '--';
    debug.b.textContent = diagLatest?.b != null ? diagLatest.b.toFixed(3) : '--';
    debug.c.textContent = diagLatest?.c != null ? diagLatest.c.toFixed(3) : '--';
    debug.d.textContent = diagLatest?.d != null ? diagLatest.d.toFixed(3) : '--';
    debug.fwd.textContent = diagLatest?.fwd != null ? diagLatest.fwd.toFixed(3) : '--';
    debug.trunk.textContent = diagLatest?.trunk != null ? `${diagLatest.trunk.toFixed(1)}°` : '--';
    debug.neckRel.textContent = diagLatest?.neckRel != null ? `${diagLatest.neckRel.toFixed(1)}°` : '--';
  }

  debug.ref.textContent = calibration ? calibration.ref.toFixed(3) : '--';
  debug.enter.textContent = `电脑 ${trackers.computer?.cfg.enter.toFixed(3) ?? '--'} / 写字 ${
    trackers.writing?.cfg.enter.toFixed(3) ?? '--'
  }`;
  debug.habit.textContent = computerZero != null ? computerZero.toFixed(3) : '--';
  debug.writingZeroEl.textContent = writingZero != null ? writingZero.toFixed(3) : '--';
}

video.addEventListener('loadedmetadata', () => {
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
});

mirrorBox.addEventListener('change', () => {
  stage.classList.toggle('mirrored', mirrorBox.checked);
});

cameraSelect.addEventListener('change', () => {
  const id = cameraSelect.value;
  selectedDeviceId = id;
  if (id) localStorage.setItem('neck.cameraId', id);
  else localStorage.removeItem('neck.cameraId');
  if (running) {
    void switchCamera(id).catch((err) => {
      log(`切换摄像头失败：${err instanceof Error ? err.message : String(err)}`);
    });
  } else {
    log(id ? '已选择摄像头，开启后生效' : '自动选择（优先外接）');
  }
});

startBtn.addEventListener('click', () => {
  void start();
});

calibrateBtn.addEventListener('click', () => {
  void runCalibration();
});

rezeroBtn.addEventListener('click', () => {
  if (!running) return;
  const old = trackers.writing?.measuredSeconds ?? 0;
  if (old > 60 && !window.confirm('重定写字零点会清空本次写字模式的累计，继续？')) return;
  if (mode !== 'writing') setMode('writing');
  writingZero = null;
  writingSamples = [];
  writingCaptureStart = elapsed();
  trackers.writing = null;
  postureSnap = null;
  zeroAlert.hidden = true;
  chimeArmed = true;
  log('重定写字零点：保持正确写字姿势 15 秒');
});

discardBtn.addEventListener('click', async () => {
  if (!running) return;
  if (!window.confirm('丢弃本次会话？不会写入历史，也不会出现在报告里。')) return;
  discardSession = true;
  const id = sessionId;
  if (id) {
    deleteSession(id);
    try {
      await deleteCloudSession(id);
    } catch (err) {
      log(`云端丢弃失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }
  sessionId = '';
  stop();
  discardSession = false;
  exportBtn.disabled = true;
  setState('本次已丢弃，等待重新开始', 'idle');
  log('本次会话已丢弃，未写入历史');
});

calibCancel.addEventListener('click', () => {
  calibAbort = true;
});

zeroAlertClose.addEventListener('click', () => {
  zeroAlert.hidden = true;
});

modeComputerBtn.addEventListener('click', () => setMode('computer'));
modeWritingBtn.addEventListener('click', () => setMode('writing'));

accountBtn.addEventListener('click', () => openAuth('login'));
authCloseBtn.addEventListener('click', closeAuth);
authTabLogin.addEventListener('click', () => setAuthMode('login'));
authTabRegister.addEventListener('click', () => setAuthMode('register'));
authSubmit.addEventListener('click', () => void submitAuth());
authSignOut.addEventListener('click', async () => {
  if (!window.confirm('退出登录？本机历史会清空，云端账号数据保留。')) return;
  authSignOut.disabled = true;
  try {
    const user = cachedUser();
    if (user) backupSessions(user.id);
    await signOutUser();
    clearSessions();
    closeAuth();
    window.location.reload();
  } catch (err) {
    authSignOut.disabled = false;
    window.alert(`退出失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

authUpload.addEventListener('click', async () => {
  if (!cloudEnabled()) {
    log('云端未配置，无法上传');
    return;
  }
  const records = loadSessions();
  if (records.length === 0) {
    log('本机没有历史可上传');
    return;
  }

  authUpload.disabled = true;
  setSyncStatus('同步中', 'syncing');
  let ok = 0;
  let fail = 0;
  for (const record of records) {
    try {
      await pushSession(record);
      ok += 1;
    } catch {
      fail += 1;
    }
  }
  setSyncStatus(fail > 0 ? '离线' : '已同步', fail > 0 ? 'error' : 'synced');
  log(`本机历史上传：成功 ${ok} 条${fail > 0 ? `，失败 ${fail} 条` : ''}`);
  authUpload.disabled = false;
  renderAuthView();
});

pushToggle.addEventListener('click', () => {
  const show = pushToken.type === 'password';
  pushToken.type = show ? 'text' : 'password';
  pushToggle.textContent = show ? '隐藏' : '显示';
});

pushTest.addEventListener('click', async () => {
  pushError.textContent = '';
  pushTest.disabled = true;
  try {
    await sendTestPush();
    pushReceipt.textContent = '上次推送：发送中…';
    log('测试推送已提交，等待 Server酱 回执…');
    await pollPushReceipt();
  } catch (err) {
    pushError.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    pushTest.disabled = false;
  }
});

pushSave.addEventListener('click', async () => {
  pushError.textContent = '';
  pushSave.disabled = true;
  try {
    await savePushToken(pushToken.value, pushTime.value || '22:00');
    await refreshPushSetting();
    log('Server酱 已绑定');
  } catch (err) {
    pushError.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    pushSave.disabled = false;
  }
});

pushRemove.addEventListener('click', async () => {
  if (!window.confirm('解除 Server酱 绑定？之后不再收到每日推送。')) return;
  pushError.textContent = '';
  pushRemove.disabled = true;
  try {
    await removePushToken();
    await refreshPushSetting();
    log('Server酱 已解除绑定');
  } catch (err) {
    pushError.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    pushRemove.disabled = false;
  }
});

syncStatusEl.addEventListener('click', () => {
  void syncFromCloud().finally(() => void retryPending());
});
syncStatusEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    void syncFromCloud().finally(() => void retryPending());
  }
});
authModal.addEventListener('click', (event) => {
  if (event.target === authModal) closeAuth();
});
authPassword.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void submitAuth();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !authModal.hidden) closeAuth();
});

importHistoryBtn.addEventListener('click', () => importFileInput.click());
importFileInput.addEventListener('change', () => {
  void importExportFiles(importFileInput.files).finally(() => {
    importFileInput.value = '';
  });
});
exportAllBtn.addEventListener('click', exportAllSessions);
historyNewer.addEventListener('click', () => {
  if (historyPage > 0) {
    historyPage -= 1;
    renderReport();
  }
});
historyOlder.addEventListener('click', () => {
  historyPage += 1;
  renderReport();
});
generateCardBtn.addEventListener('click', openCardModal);
cardDownload.addEventListener('click', downloadCard);
cardClose.addEventListener('click', closeCardModal);
cardModal.addEventListener('click', (event) => {
  if (event.target === cardModal) closeCardModal();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !cardModal.hidden) closeCardModal();
});

printReportBtn.addEventListener('click', () => {
  window.print();
});

clearHistoryBtn.addEventListener('click', async () => {
  if (running) {
    window.alert('请先停止当前会话，再清空历史。');
    return;
  }
  if (!window.confirm('清空所有历史会话，并丢弃当前会话？云端账号数据也会删除，此操作不可恢复。')) return;
  try {
    await deleteAllCloudSessions();
  } catch (err) {
    window.alert(`云端清空失败：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  clearSessions();
  window.location.reload();
});

deleteLastBtn.addEventListener('click', async () => {
  if (running) {
    window.alert('请先停止当前会话，再删除历史。');
    return;
  }
  const latest = latestSession();
  if (!latest) {
    window.alert('没有可删除的会话。');
    return;
  }
  const when = new Date(latest.startedAt).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const mins = Math.max(1, Math.round(latest.measuredSeconds / 60));
  const pct =
    latest.measuredSeconds > 1 ? ((latest.forwardSeconds / latest.measuredSeconds) * 100).toFixed(1) : '--';
  if (!window.confirm(`删除最近一次会话？\n${when} · 有效 ${mins} 分钟 · 前伸 ${pct}%`)) return;

  deleteSession(latest.id);
  if (sessionId === latest.id) sessionId = '';
  try {
    await deleteCloudSession(latest.id);
  } catch (err) {
    log(`云端删除失败：${err instanceof Error ? err.message : String(err)}`);
  }
  renderHistory();
  renderReport();
  log(`已删除最近一次会话：${when}`);
});

stopBtn.addEventListener('click', stop);

exportBtn.addEventListener('click', () => {
  persistSession();
  const now = performance.now();
  const summarize = (t: PostureTracker | null) =>
    t
      ? {
          state: t.state,
          forwardSeconds: Number(t.forwardSeconds.toFixed(1)),
          measuredSeconds: Number(t.measuredSeconds.toFixed(1)),
          longestSeconds: Number(t.longestSeconds.toFixed(1)),
          events: t.events,
        }
      : null;
  const payload = {
    app: 'neck-meter',
    stage: 'trend-v4',
    rulesetVersion: 'v4-modes',
    camera: debug.camera.textContent,
    exportedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    delegate: engine?.delegate ?? null,
    engineInitMs: engine ? Math.round(engine.initMs) : null,
    durationSec: sessionStart ? Number(elapsed(now).toFixed(1)) : 0,
    sessionRatio: (() => {
      const t = sessionTotals();
      return t.measured > 1 ? Number(((t.forward / t.measured) * 100).toFixed(1)) : null;
    })(),
    fps: Number(fps.toFixed(1)),
    sigma: Number(sigma.value.toFixed(2)),
    samples,
    diagSamples,
    calibration,
    computerZero,
    writingZero,
    thresholds: {
      computer: trackers.computer?.cfg ?? null,
      writing: trackers.writing?.cfg ?? null,
    },
    mode,
    modes: {
      computer: summarize(trackers.computer),
      writing: summarize(trackers.writing),
    },
    posture: summarize(trackers[mode] ?? null),
    logs: logLines.slice(-200),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `neck-meter-diagnostic-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
  log(`已导出 ${samples.length} 个采样点`);
});

window.addEventListener('beforeunload', () => {
  if (running) persistSession();
  stream?.getTracks().forEach((t) => t.stop());
});

window.addEventListener('pagehide', () => {
  if (running) persistSession();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (running) persistSession();
    log('页面切到后台：已保存当前进度，后台时间不计入');
    if (running) setState('已切到后台 · 进度已保存', 'warn');
  } else if (running) {
    log('页面回到前台，继续测量');
  }
});

window.addEventListener('online', () => {
  log('网络恢复，尝试补传…');
  void retryPending();
});

stage.classList.toggle('mirrored', mirrorBox.checked);
setState('等待开始', 'idle');
renderHistory();
renderReport();
renderAccount();
void syncFromCloud().finally(() => {
  renderAccount();
  void retryPending();
});
if (location.hash === '#login') openAuth('login');


for (const [index, action] of ACTIONS.entries()) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = `${index + 1} · ${action}`;
  btn.dataset.action = action;
  btn.addEventListener('click', () => {
    setAction(action);
    log(`诊断动作：${action}`);
  });
  actionButtons.append(btn);
}

function setAction(action: Action): void {
  currentAction = action;
  for (const btn of actionButtons.querySelectorAll<HTMLButtonElement>('button')) {
    btn.classList.toggle('active', btn.dataset.action === action);
  }
}

window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement) return;
  const n = Number(event.key);
  if (Number.isInteger(n) && n >= 1 && n <= ACTIONS.length) {
    const action = ACTIONS[n - 1];
    setAction(action);
    log(`诊断动作：${action}`);
  }
});

setAction('坐直');

// 调试/自动化用：?autostart=1 直接开摄像头（仍需浏览器授权）
if (new URLSearchParams(location.search).get('autostart') === '1') {
  void start();
}

// 调试用：?selftest=1 只加载模型，不开摄像头，用来验证离线资产
if (new URLSearchParams(location.search).get('selftest') === '1') {
  void (async () => {
    setState('模型自检中…', 'loading');
    try {
      engine = await createPoseEngine();
      debug.delegate.textContent = `${engine.delegate} · ${Math.round(engine.initMs)} ms`;
      setState(`模型自检通过 · ${engine.delegate} · ${Math.round(engine.initMs)} ms`, 'ok');
      log(`模型自检通过：${engine.delegate} delegate，${Math.round(engine.initMs)} ms`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setState(`模型自检失败：${msg}`, 'bad');
      log(`模型自检失败：${msg}`);
    }
  })();
}


