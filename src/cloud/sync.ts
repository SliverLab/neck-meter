import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { SessionRecord } from '../storage/history';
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

export async function pushSession(record: SessionRecord): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  const user = await ensureUser();
  if (!user) return;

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
    { onConflict: 'id' },
  );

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