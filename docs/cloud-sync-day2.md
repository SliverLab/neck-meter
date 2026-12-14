# 2026-12-14 · 账号、云端删除、每日推送

> 今天的目标：把云端从“能写能读”补成“能登录、能换设备、能删、能每天推一条微信”。
> 昨天完成了匿名登录 + push/pull；今天是账号体系和推送。

---

## 0. 今天完成的链路

```
启动 → 匿名/账号登录 → 拉云端 → 本地合并 → 状态标签
停止 → 写本地 → pushSession → 云端
退出 → 备份本机历史 → 清本机 → 重新登录恢复
导入 JSON → 恢复历史 → 手动上传到云端
删除/清空 → 同时删云端
每天 22:00（可改）→ Server酱 → 微信
```

部署在 Cloudflare Pages，Supabase 存账号、会话、推送配置。

---

## 1. 今天的时间线（约）

| 时间 | 做了什么 |
|---|---|
| 13:10 | 看进度；接启动拉取 + 合并 |
| 13:20 | 同步状态标签（本地/同步中/已同步/离线） |
| 13:30–14:10 | 全屏登录视图、用户名/密码、注册/登录 |
| 14:12 | 注册成功，跨设备登录验证 |
| 14:23 | 退出登录误清本机历史，加「导入 JSON」恢复 |
| 14:35 | Cloudflare Pages 部署 |
| 15:55 | `sessions` 主键冲突导致 RLS 报错 |
| 16:08 | 改成 `(user_id, id)` 复合主键，写入恢复 |
| 16:35–17:09 | 删除/清空同步云端，验证通过 |
| 17:16 | 推送时间选择器 |
| 17:32 | `push_settings` 表 + RLS |
| 21:23–21:47 | PushPlus token / 实名 905 |
| 21:59–22:27 | 切 Server酱，发送成功 |
| 23:52 | 整理本文档 |

---

## 2. 账号体系

### 2.1 设计

- **游客**：匿名用户，数据跟浏览器走
- **账号**：用户名 + 密码，不需要邮箱
- 用户名映射成合成邮箱：

```
xiaoming → xiaoming@neck-meter.local
```

- Supabase 把它当普通邮箱账号；**Confirm email 必须关闭**
- 游客注册：`updateUser` 升级匿名用户，`user_id` 不变，历史保留
- 已有账号登录：`signInWithPassword`
- 登录后右上角显示用户名；游客显示「游客」

### 2.2 核心代码

`src/cloud/sync.ts`：

```ts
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
```

### 2.3 界面

- 全屏登录视图，URL 带 `#login`
- 左右布局：左侧说明，右侧登录/注册卡片
- 登录后点「账号」显示账号面板 + 退出登录
- token 输入框默认是 `type=password`，可点「显示」查看

---

## 3. 启动同步 + 合并

`src/storage/history.ts`：

```ts
export function saveSessions(records: SessionRecord[]): void {
  localStorage.setItem(KEY, JSON.stringify(records.slice(-200)));
}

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
```

`src/main.ts`：

```ts
async function syncFromCloud(): Promise<void> {
  if (!cloudEnabled()) {
    setSyncStatus('本地', 'local');
    log('云端未配置，使用本地模式');
    return;
  }
  try {
    setSyncStatus('同步中', 'syncing');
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
```

状态标签可点击，重新拉取；空/失败不阻塞本地测量。

---

## 4. 退出备份 + JSON 恢复

### 4.1 退出不再丢数据

`src/storage/history.ts`：

```ts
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
```

退出时：

```ts
const user = cachedUser();
if (user) backupSessions(user.id);
await signOutUser();
clearSessions();
window.location.reload();
```

登录时：

```ts
const backup = restoreSessions(user.id);
if (backup.length > 0) {
  saveSessions(mergeSessions(loadSessions(), backup));
}
```

### 4.2 导入导出文件

支持选择多个诊断 JSON，映射成 `SessionRecord`：

```ts
function recordFromExport(data: any): SessionRecord | null {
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
```

账号面板里还有「上传本机历史到云端」，逐条 `upsert`，用于恢复后补传。

---

## 5. 删除/清空同步云端

`src/cloud/sync.ts`：

```ts
export async function deleteCloudSession(id: string): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  const user = await ensureUser();
  if (!user) return;
  const { error } = await sb.from('sessions').delete().eq('user_id', user.id).eq('id', id);
  if (error) throw error;
}

export async function deleteAllCloudSessions(): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  const user = await ensureUser();
  if (!user) return;
  const { error } = await sb.from('sessions').delete().eq('user_id', user.id);
  if (error) throw error;
}
```

`main.ts`：

- 删除最近一次：删本地 → `deleteCloudSession` → 重渲染
- 清空历史：`deleteAllCloudSessions` 成功后才清本地并刷新
- 丢弃本次：删本地自动保存，同时删云端同 id

---

## 6. 每日推送

### 6.1 配置表

`docs/sql/push-settings.sql`：

```sql
create table if not exists public.push_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'serverchan',
  token text not null,
  enabled boolean not null default true,
  push_time text not null default '22:00',
  last_sent_date text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_settings enable row level security;

create policy "push_select" on public.push_settings
  for select using (auth.uid() = user_id);
create policy "push_insert" on public.push_settings
  for insert with check (auth.uid() = user_id);
create policy "push_update" on public.push_settings
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "push_delete" on public.push_settings
  for delete using (auth.uid() = user_id);

grant select, insert, update, delete
  on table public.push_settings
  to authenticated;
```

只授权 `authenticated`，游客不能绑定。

### 6.2 读取/保存

`src/cloud/sync.ts`：

```ts
export type PushSetting = {
  provider: string;
  token: string;
  enabled: boolean;
  pushTime: string;
};

export async function getPushSetting(): Promise<PushSetting | null> {
  const sb = getClient();
  if (!sb) return null;
  const user = await ensureUser();
  if (!user) return null;

  const { data, error } = await sb
    .from('push_settings')
    .select('provider,token,enabled,push_time')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) throw error;
  return data
    ? { provider: data.provider, token: data.token, enabled: data.enabled, pushTime: data.push_time ?? '22:00' }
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
```

### 6.3 发送函数 + cron

`docs/sql/daily-push.sql` 的完整关键部分：

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.push_settings
  add column if not exists push_time text not null default '22:00',
  add column if not exists last_sent_date text;

create or replace function public.send_daily_push()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  local_time timestamp;
  local_date text;
  local_hm text;
  c_fwd numeric;
  c_meas numeric;
  w_fwd numeric;
  w_meas numeric;
  msg text;
  payload jsonb;
begin
  local_time := now() at time zone 'Asia/Shanghai';
  local_date := to_char(local_time, 'YYYY-MM-DD');
  local_hm := to_char(local_time, 'HH24:MI');

  for r in
    select user_id, token, push_time
    from public.push_settings
    where enabled
      and provider = 'serverchan'
      and push_time <= local_hm
      and (last_sent_date is null or last_sent_date <> local_date)
  loop
    select
      coalesce(sum(computer_forward_s), 0),
      coalesce(sum(computer_measured_s), 0),
      coalesce(sum(writing_forward_s), 0),
      coalesce(sum(writing_measured_s), 0)
    into c_fwd, c_meas, w_fwd, w_meas
    from public.sessions
    where user_id = r.user_id
      and date = local_date;

    if coalesce(c_meas, 0) + coalesce(w_meas, 0) > 0 then
      msg := '今天的结果' || E'\n\n'
        || '电脑：' || round(coalesce(c_meas, 0) / 60.0)::int || ' 分钟，前伸 '
        || (case when coalesce(c_meas, 0) > 0 then round(c_fwd / c_meas * 100, 1) else 0 end) || '%' || E'\n\n'
        || '写字：' || round(coalesce(w_meas, 0) / 60.0)::int || ' 分钟，前伸 '
        || (case when coalesce(w_meas, 0) > 0 then round(w_fwd / w_meas * 100, 1) else 0 end) || '%';

      payload := jsonb_build_object(
        'title', '今天的脖子',
        'desp', msg
      );

      perform net.http_post(
        url := 'https://sctapi.ftqq.com/' || r.token || '.send',
        body := payload,
        headers := '{"Content-Type":"application/json"}'::jsonb
      );
    end if;

    update public.push_settings
      set last_sent_date = local_date
      where user_id = r.user_id;
  end loop;
end;
$$;

do $$
begin
  perform cron.unschedule('daily-neck-push');
exception when others then
  null;
end $$;

select cron.schedule(
  'daily-neck-push',
  '*/5 * * * *',
  'select public.send_daily_push();'
);
```

说明：

- 每 5 分钟检查一次
- 到了用户设定的时间才发
- 同一天只发一次
- 只发**今天**的电脑/写字，不合并、不比较
- 没有今天的会话就不发，但标记已处理
- 时区固定 `Asia/Shanghai`

### 6.4 为什么从 PushPlus 换 Server酱

PushPlus 现在要求实名认证，否则返回：

```json
{"code":905,"data":"未实名认证用户无法发送消息"}
```

实名要付费（¥3.9 或 ¥10），而且每个朋友都要实名，不适合多人。

Server酱 Turbo：

- 免费每天 5 条
- 微信接收
- 每个用户一个 SendKey
- 每天 1 条足够

Server酱成功响应 `code: 0`，不是 HTTP 200 的 `200`。

### 6.5 前端

账号面板：

- 推送时间 `input type=time`，默认 22:00
- Server酱 SendKey，默认密码框
- 显示/隐藏
- 保存并绑定
- 解除绑定

---

## 7. 部署与提交

- Cloudflare Pages 直接上传 `dist`
- 配置 `src/cloud/config.ts` 被 `.gitignore` 忽略，所以直接从本地 `dist` 上传，不在云端构建
- 今天提交：

```
6af7268 feat: add guest/account auth, history import, and sign-out backup
1d9fb5c fix: use composite user_id+id conflict target for session upsert
945a14d fix: sync deletes and clears to Supabase
225252a feat: add ServerChan daily push settings and cron
```

---

## 8. 今天踩的坑

| 现象 | 原因 | 解决 |
|---|---|---|
| 登录后写入报 RLS `new row violates row-level security policy` | `sessions.id` 全局主键 + upsert；同 id 属于另一个用户 | 主键改 `(user_id, id)`，`onConflict: 'user_id,id'` |
| `permission denied for table sessions` | 只开了 RLS，没 grant | grant to anon/authenticated |
| 退出登录后本机历史没了 | 退出时 `clearSessions` | 加 backup/restore，退出前备份；再用导入 JSON 恢复 |
| `push_settings` 显示 API DISABLED | 只给 authenticated，未给 anon | 故意如此，游客不能绑定 |
| PushPlus 返回 905 | 未实名，且实名收费 | 换 Server酱 |
| Server酱扫码进不去 | 登录入口/网络 | 重试/换浏览器；最终成功 |
| `select ... created_at` 报错 | `net._http_response` 列名是 `created` | 用 `created` |
| SQL UUID 不加引号 | Postgres 当列名/数字 | `where user_id = 'uuid'` |
| 把 PushPlus token 当 user_id | token 不是 UUID | token 存 `token`，`user_id` 用 UUID |
| VS Code 旧缓冲区覆盖源码 | 保存旧内容 | Reload Window，确认后再保存 |

---

## 9. 当前状态

已经验证：

- 游客使用 + 匿名登录
- 注册/登录/退出/重新登录
- 跨设备登录
- 启动拉取 + 合并
- 停止写入云端
- 导入 JSON 恢复
- 上传本机历史
- 删除最近/清空同步云端
- Server酱 发送成功（`code: 0`）
- Cloudflare HTTPS 部署

还没做：

- 离线自动补传队列
- 全量历史导出（目前只有单条导入）
- 游客数据合并到已有账号
- 账号删除/密码找回
- 手机第二屏
- 机位指纹

---

## 10. 下一步

按“链路完整”优先：

1. 离线队列：断网停止 → 本地保存 → 恢复网络自动补传
2. 全量导出/导入数组
3. 游客 → 已有账号合并
4. 账号删除
5. 手机第二屏

一句话：

> 今天把“能用”补成了“能换人用、能删、能每天收到一条”；下一步才是断网补传和完整备份。
