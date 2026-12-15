import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { loadSessions, type SessionRecord } from '../storage/history';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

let client: SupabaseClient | null = null;
let currentUser: User | null = null;

export function cloudEnabled(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

function getClient(): SupabaseClient | null {
  if (!cloudEnabled()) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return client;
}

export async function ensureUser(): Promise<User | null> {
  const sb = getClient();
  if (!sb) return null;
  if (currentUser) return currentUser;

  const { data: sessionData } = await sb.auth.getSession();
  if (sessionData.session?.user) {
    currentUser = sessionData.session.user;
    return currentUser;
  }

  const { data, error } = await sb.auth.signInAnonymously();
  if (error) throw error;
  currentUser = data.user;
  return currentUser;
}
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

function syntheticEmail(username: string): string {
  return `${username.trim().toLowerCase()}@neck-meter.local`;
}

function assertUsername(username: string): string {
  const value = username.trim().toLowerCase();
  if (!USERNAME_RE.test(value)) {
    throw new Error('用户名需为 3–20 位小写字母、数字或下划线');
  }
  return value;
}

export function displayName(user: User | null): string {
  if (!user) return '游客';
  if ((user as User & { is_anonymous?: boolean }).is_anonymous) return '游客';
  return (user.user_metadata?.username as string | undefined) ?? user.email?.split('@')[0] ?? '账号';
}

export function cachedUser(): User | null {
  return currentUser;
}

export async function signInWithUsername(username: string, password: string): Promise<User> {
  const sb = getClient();
  if (!sb) throw new Error('云端未配置');
  const email = syntheticEmail(assertUsername(username));
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error('登录失败：没有返回用户');
  currentUser = data.user;
  return currentUser;
}

export async function signUpWithUsername(username: string, password: string): Promise<User> {
  const sb = getClient();
  if (!sb) throw new Error('云端未配置');
  const name = assertUsername(username);
  if (password.length < 6) throw new Error('密码至少 6 位');
  const email = syntheticEmail(name);

  const existing = await ensureUser();
  const anonymous = Boolean((existing as (User & { is_anonymous?: boolean }) | null)?.is_anonymous);

  if (anonymous) {
    const { data, error } = await sb.auth.updateUser({
      email,
      password,
      data: { username: name },
    });
    if (error) throw new Error(error.message);
    if (!data.user) throw new Error('升级失败：没有返回用户');
    currentUser = data.user;
    return currentUser;
  }

  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: { data: { username: name } },
  });
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error('注册失败：没有返回用户');
  if (data.user.identities && data.user.identities.length === 0) {
    throw new Error('用户名已被占用');
  }
  if (!data.session) {
    throw new Error('注册成功但未登录：请在 Supabase 关闭 Confirm email');
  }
  currentUser = data.user;
  return currentUser;
}

export async function signOutUser(): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  await sb.auth.signOut();
  currentUser = null;
}

export type PushSetting = {
  provider: string;
  token: string;
  enabled: boolean;
  pushTime: string;
  lastPushStatus: string | null;
  lastPushError: string | null;
  lastPushedAt: string | null;
};

export async function getPushSetting(): Promise<PushSetting | null> {
  const sb = getClient();
  if (!sb) return null;
  const user = await ensureUser();
  if (!user) return null;

  const { data, error } = await sb
    .from('push_settings')
    .select('provider,token,enabled,push_time,last_push_status,last_push_error,last_pushed_at')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) throw error;
  return data
    ? {
        provider: data.provider,
        token: data.token,
        enabled: data.enabled,
        pushTime: data.push_time ?? '22:00',
        lastPushStatus: data.last_push_status ?? null,
        lastPushError: data.last_push_error ?? null,
        lastPushedAt: data.last_pushed_at ?? null,
      }
    : null;
}

export async function savePushToken(token: string, pushTime = '22:00'): Promise<void> {
  const sb = getClient();
  if (!sb) throw new Error('云端未配置');
  const user = await ensureUser();
  if (!user) throw new Error('请先登录账号');
  const value = token.trim();
  if (!value) throw new Error('token 不能为空');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(pushTime)) throw new Error('推送时间格式应为 HH:MM');

  const { error } = await sb.from('push_settings').upsert(
    {
      user_id: user.id,
      provider: 'serverchan',
      token: value,
      enabled: true,
      push_time: pushTime,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) throw error;
}

export async function removePushToken(): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  const user = await ensureUser();
  if (!user) return;

  const { error } = await sb.from('push_settings').delete().eq('user_id', user.id);
  if (error) throw error;
}

export type PushReceipt = {
  status?: string;
  error?: string | null;
  httpStatus?: number | null;
  pushedAt?: string | null;
};

export async function sendTestPush(): Promise<void> {
  const sb = getClient();
  if (!sb) throw new Error('云端未配置');
  await ensureUser();
  const { error } = await sb.rpc('send_test_push');
  if (error) throw error;
}

export async function getPushStatus(): Promise<PushReceipt | null> {
  const sb = getClient();
  if (!sb) return null;
  await ensureUser();
  const { data, error } = await sb.rpc('get_push_status');
  if (error) throw error;
  return (data as PushReceipt | null) ?? null;
}

const PENDING_KEY = 'neck.pendingSync';

function readPending(): string[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

function writePending(ids: string[]): void {
  localStorage.setItem(PENDING_KEY, JSON.stringify([...new Set(ids)].slice(-200)));
}

function addPending(id: string): void {
  writePending([...readPending(), id]);
}

function removePending(id: string): void {
  writePending(readPending().filter((item) => item !== id));
}

export function pendingCount(): number {
  return readPending().length;
}

export async function flushPending(): Promise<{ ok: number; failed: number }> {
  const ids = readPending();
  if (ids.length === 0) return { ok: 0, failed: 0 };
  const byId = new Map(loadSessions().map((record) => [record.id, record]));
  let ok = 0;
  let failed = 0;

  for (const id of ids) {
    const record = byId.get(id);
    if (!record) {
      removePending(id);
      continue;
    }
    try {
      await pushSession(record);
      ok += 1;
    } catch {
      failed += 1;
    }
  }

  return { ok, failed };
}

export async function pushSession(record: SessionRecord): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  try {
    const user = await ensureUser();
    if (!user) throw new Error('未登录');

    const computer = record.modes.computer;
    const writing = record.modes.writing;

    const { error } = await sb.from('sessions').upsert(
      {
        id: record.id,
        user_id: user.id,
        date: record.date,
        started_at: record.startedAt,
        ended_at: record.endedAt,
        ruleset_version: record.rulesetVersion,
        computer_zero: record.computerZero,
        writing_zero: record.writingZero,
        computer_forward_s: Math.round(computer?.forwardSeconds ?? 0),
        computer_measured_s: Math.round(computer?.measuredSeconds ?? 0),
        writing_forward_s: Math.round(writing?.forwardSeconds ?? 0),
        writing_measured_s: Math.round(writing?.measuredSeconds ?? 0),
      },
      { onConflict: 'user_id,id' },
    );

    if (error) throw error;
    removePending(record.id);
  } catch (err) {
    addPending(record.id);
    throw err;
  }
}

export async function deleteCloudSession(id: string): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  const user = await ensureUser();
  if (!user) return;
  removePending(id);
  const { error } = await sb.from('sessions').delete().eq('user_id', user.id).eq('id', id);
  if (error) throw error;
}

export async function deleteAllCloudSessions(): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  const user = await ensureUser();
  if (!user) return;
  writePending([]);
  const { error } = await sb.from('sessions').delete().eq('user_id', user.id);
  if (error) throw error;
}

export async function pullSessions(days = 7): Promise<SessionRecord[]> {
  const sb = getClient();
  if (!sb) return [];
  const user = await ensureUser();
  if (!user) return [];

  const since = new Date();
  since.setDate(since.getDate() - (days - 1));
  const sinceKey = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-${String(since.getDate()).padStart(2, '0')}`;

  const { data, error } = await sb
    .from('sessions')
    .select('*')
    .eq('user_id', user.id)
    .gte('date', sinceKey)
    .order('date', { ascending: true });

  if (error) throw error;

  return (data ?? []).map((row) => {
    const computer =
      row.computer_measured_s > 0
        ? {
            forwardSeconds: row.computer_forward_s,
            measuredSeconds: row.computer_measured_s,
            longestSeconds: 0,
          }
        : null;
    const writing =
      row.writing_measured_s > 0
        ? {
            forwardSeconds: row.writing_forward_s,
            measuredSeconds: row.writing_measured_s,
            longestSeconds: 0,
          }
        : null;

    return {
      id: row.id,
      date: row.date,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      rulesetVersion: row.ruleset_version ?? 'cloud',
      computerZero: row.computer_zero,
      writingZero: row.writing_zero,
      modes: { computer, writing },
      forwardSeconds: (computer?.forwardSeconds ?? 0) + (writing?.forwardSeconds ?? 0),
      measuredSeconds: (computer?.measuredSeconds ?? 0) + (writing?.measuredSeconds ?? 0),
    } satisfies SessionRecord;
  });
}