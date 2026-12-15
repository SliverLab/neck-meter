# 答辩必会代码（2026-12-13 ~ 2026-12-15）

> 只整理这几天新增的云端、账号、推送、离线、导出、卡片。
> 目标不是背全部代码，而是能说清楚：**每条链路的数据从哪来、存哪、怎么同步、怎么失败恢复。**

---

## 1. 先背这张总图

```
摄像头 / MediaPipe
   ↓ 只取关键点，不上传视频
PostureTracker
   ↓ 聚合秒数
SessionRecord（本地 localStorage）
   ↓ pushSession / upsert
Supabase sessions
   ↓ pullSessions + mergeSessions
另一台设备 / 报告
   ↓
Server酱 每日推送

断网时：
pushSession 失败 → pendingSync 队列 → online / 启动 / 点状态 → flushPending

卡片：
loadSessions → buildCardData → renderCardSvg → 浏览器下载
```

必须能说的四句话：

1. **视频不出浏览器**，云端只存聚合后的会话。
2. **本地是主存储**，云端是同步和备份。
3. **游客先匿名登录**，注册是升级同一个用户，不是新建用户。
4. **网络失败不丢数据**，失败进队列，恢复后补传。

---

## 2. 数据模型

`src/storage/history.ts`：

```ts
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
```

Supabase 的 `public.sessions` 是同一份数据的扁平表：

| 本地字段 | 云端字段 |
|---|---|
| `id` | `id` |
| `computerZero` | `computer_zero` |
| `writingZero` | `writing_zero` |
| `modes.computer.forwardSeconds` | `computer_forward_s` |
| `modes.computer.measuredSeconds` | `computer_measured_s` |
| `modes.writing.forwardSeconds` | `writing_forward_s` |
| `modes.writing.measuredSeconds` | `writing_measured_s` |

为什么云端是扁平表：

- 方便 SQL 聚合
- 方便定时任务直接算当天总量
- 不把 JSON 嵌套结构塞进数据库

---

## 3. 本地存储、有效性和合并

### 3.1 本地读写

```ts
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
```

最多保留最近 200 条，避免 localStorage 无限增长。

### 3.2 什么算有效

```ts
const ZERO_MIN = 0.1;
const ZERO_MAX = 0.25;
const MIN_MEASURED = 60;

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
```

规则：

- 至少 60 秒
- 零点在 0.10–0.25
- 写字零点不能比电脑零点高太多

### 3.3 本地和云端怎么合并

```ts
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
```

答辩说法：

> 用会话 id 去重；同一条以更晚结束的版本为准，最后按开始时间排序。

---

## 4. Supabase 客户端和游客

`src/cloud/sync.ts`：

```ts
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
```

要能说：

- `ensureUser` 先看已有 session，没有就 `signInAnonymously`
- 匿名用户也是 Supabase 的真实用户，有自己的 `user_id`
- `localStorage` 里存的是 Supabase 的 session
- 换浏览器/清浏览器数据会变成新的匿名用户，所以才有账号

---

## 5. 用户名 + 密码（无邮箱）

### 5.1 合成邮箱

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
```

答辩说法：

> 用户只输入用户名和密码；前端把用户名映射成合成邮箱交给 Supabase Auth。邮箱不真实存在，只做登录标识，所以 Supabase 必须关闭 Confirm email。

### 5.2 注册：匿名用户升级

```ts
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
```

要点：

- 游客注册用 `updateUser`，`user_id` 不变，历史天然保留
- 非游客注册用 `signUp`
- `identities.length === 0` 是用户名已被占用的判断
- 没有 session 说明 Confirm email 没关

### 5.3 登录

```ts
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
```

### 5.4 登录后的备份恢复

`src/main.ts`：

```ts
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
```

退出时先备份：

```ts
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
```

退出清本地是产品选择；为了不丢数据，先按 `user_id` 备份，再登录时恢复。

---

## 6. 云端写入：为什么用复合主键

`pushSession`：

```ts
const { error } = await sb.from('sessions').upsert(
  {
    id: record.id,
    user_id: user.id,
    ...
  },
  { onConflict: 'user_id,id' },
);
```

数据库：

```sql
alter table public.sessions drop constraint if exists sessions_pkey;
alter table public.sessions add primary key (user_id, id);
```

要能解释：

> `id` 是本地生成的 ISO 时间字符串，不同用户在同一天可能撞 id。  
> 如果只以 `id` 为主键，第二个用户写入会触发 RLS 冲突；所以主键是 `(user_id, id)`，upsert 也必须指定 `onConflict: 'user_id,id'`。

还会问：为什么不用 `id` 全局唯一？
答：项目本地先有 id；为了兼容旧数据和导入，没有重写 id，而是把身份加到主键里。

---

## 7. 云端读取和合并

```ts
export async function pullSessions(days = 7): Promise<SessionRecord[]> {
  const sb = getClient();
  if (!sb) return [];
  const user = await ensureUser();
  if (!user) return [];

  const since = new Date();
  since.setDate(since.getDate() - (days - 1));
  const sinceKey = ...;

  const { data, error } = await sb
    .from('sessions')
    .select('*')
    .eq('user_id', user.id)
    .gte('date', sinceKey)
    .order('date', { ascending: true });

  if (error) throw error;

  return (data ?? []).map((row) => {
    // 行转 SessionRecord：snake_case -> camelCase
  });
}
```

`syncFromCloud`：

```ts
async function syncFromCloud(): Promise<void> {
  if (!cloudEnabled()) return;
  try {
    setSyncStatus('同步中', 'syncing');
    const remote = await pullSessions(7);
    if (remote.length === 0) {
      setSyncStatus('已同步', 'synced');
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

答辩说法：

> 启动拉最近 7 天；按 id 合并；同 id 取 `endedAt` 更晚；本地优先渲染，云端失败不挡测量。

---

## 8. 离线队列

### 8.1 存 id，不存整条

```ts
const PENDING_KEY = 'neck.pendingSync';
```

```ts
function readPending(): string[] { ... }
function writePending(ids: string[]): void { ... }
function addPending(id: string): void { ... }
function removePending(id: string): void { ... }
```

原因：

- id 很小，队列稳定
- 会话正文以本地历史为准
- 删除/清空时避免半份数据

### 8.2 失败入队，成功出队

```ts
export async function pushSession(record: SessionRecord): Promise<void> {
  const sb = getClient();
  if (!sb) return;
  try {
    ...
    const { error } = await sb.from('sessions').upsert(..., { onConflict: 'user_id,id' });
    if (error) throw error;
    removePending(record.id);
  } catch (err) {
    addPending(record.id);
    throw err;
  }
}
```

### 8.3 何时补传

- 启动
- `online`
- 点状态
- 刷新

```ts
async function retryPending(): Promise<void> {
  const count = pendingCount();
  if (count === 0) return;
  setSyncStatus('同步中', 'syncing');
  const result = await flushPending();
  ...
}
```

必须会说：

> 状态标签会显示 `离线 · N 待传`；网络恢复后自动重试，成功后变回 `已同步`。

---

## 9. 删除和清空

```ts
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
```

要点：

- 删除必须带 `user_id`，RLS 只允许删自己的
- 清空先删云端，云端成功后才清本地，避免本地没了云端还回来
- 同时清 pending，防止删了又补传

---

## 10. 推送：Server酱 + Supabase 定时

### 10.1 配置表

`push_settings`：

- `user_id` 主键
- `provider` = `serverchan`
- `token` = 用户自己的 SendKey
- `push_time` = 用户选择的时间
- `enabled`
- `last_sent_date` = 同一天只发一次
- `last_request_id` / `last_push_status` / `last_push_error` / `last_pushed_at` = 回执

RLS：

```sql
create policy "push_select" on public.push_settings
  for select using (auth.uid() = user_id);
```

只授权 `authenticated`，不给 `anon`，因为游客不能绑定。

### 10.2 发送函数

`docs/sql/daily-push.sql`：

```sql
for r in
  select user_id, token, push_time
  from public.push_settings
  where enabled
    and provider = 'serverchan'
    and push_time <= local_hm
    and (last_sent_date is null or last_sent_date <> local_date)
loop
  -- 查今天的 sessions，算电脑/写字
  -- 有数据才发
  req_id := net.http_post(
    url := 'https://sctapi.ftqq.com/' || r.token || '.send',
    body := payload,
    headers := '{"Content-Type":"application/json"}'::jsonb
  );
  update public.push_settings
    set last_sent_date = local_date,
        last_request_id = req_id,
        last_push_status = 'pending'
    where user_id = r.user_id;
end loop;
```

要能说：

- `pg_cron` 每 5 分钟跑一次
- 函数自己判断当前中国时间是否过了用户设置的 `push_time`
- 同一天 `last_sent_date` 防止重复
- 每用户用自己的 SendKey，不能共用
- 只发今天的电脑/写字，不合并
- 没有数据不发，但标记处理

### 10.3 为什么换 Server酱

PushPlus 未实名返回 `code: 905`，实名认证要付费；每个朋友都要实名，不适合多人。
Server酱 Turbo 免费每天 5 条，微信接收，每人一个 SendKey。

### 10.4 回执

```ts
export async function sendTestPush(): Promise<void> {
  const sb = getClient();
  if (!sb) throw new Error('云端未配置');
  await ensureUser();
  const { error } = await sb.rpc('send_test_push');
  if (error) throw error;
}
```

`get_push_status`：

- 查询 `net._http_response`
- 业务码 `0` 成功
- 其他失败并保存错误
- 前端最多轮询 12 秒

要能说：

> 回执不是 HTTP 200，而是 Server酱 的业务码 `code: 0`。

---

## 11. 本地 SVG 卡片

### 11.1 数据

`src/card/data.ts`：

```ts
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
```

基线：

- 前 7 天，不含今天
- 总前伸秒 / 总有效秒
- 至少 3 天
- 今天 - 基线 = 百分点

不能写：

- 最佳/最差时段
- 连续达标
- “好 12%”

因为样本少、没有达标阈值、相对百分比容易误导。

### 11.2 SVG

`src/card/svg.ts`：

- 纯字符串模板
- 800×1000
- 不访问网络
- 电脑/写字各一张独立卡片
- `hasToday === false` 时显示“今天还没有有效测量”

下载：

```ts
const blob = new Blob([cardSvg], { type: 'image/svg+xml;charset=utf-8' });
```

---

## 12. 答辩可能问的 10 个问题

### Q1：视频会上传吗？

不会。视频只在浏览器里给 MediaPipe 推理；云端只收到会话聚合秒数。

### Q2：为什么游客也要登录？

匿名登录拿到 Supabase 的 `user_id`，才能写 RLS 保护的表。它不代表实名账号。

### Q3：为什么用合成邮箱？

用户名登录不需要真实邮箱；合成邮箱只是 Supabase Auth 的登录标识。

### Q4：游客注册后数据为什么还在？

注册走 `updateUser`，升级同一个匿名用户，`user_id` 不变，sessions 还挂在原用户下。

### Q5：删除本地，云端还在吗？

现在已同步：删本地后调用 `deleteCloudSession`，删云端同一行；清空也先删云端再清本地。

### Q6：断网停止会丢吗？

不会。本地先保存，`pushSession` 失败会进入 `neck.pendingSync`；网络恢复后 `flushPending` 自动补传。

### Q7：两台设备同时改同一条会怎样？

目前按 id 合并，`endedAt` 更晚的覆盖；没有做版本号冲突。当前会话一般不会在同一台设备上并发编辑，所以够用。

### Q8：卡片为什么只用 SVG？

答辩演示只用本地展示；SVG 清晰、文件小、易检查。PNG 转换、Server酱 插图、分享链接都会增加兼容和隐私问题，暂时不做。

### Q9：百分点和百分比有什么区别？

9.3% → 8.1%：

- 百分点：低 1.2 个百分点
- 相对百分比：低约 12.9%

卡片用百分点，避免歧义。

### Q10：为什么切换后台就停止测量？

浏览器会节流后台标签页的 `requestAnimationFrame`，摄像头帧和模型跑不稳。当前实现是后台保存进度、暂停累计，回来继续；不是后台连续测量。

---

## 13. 最后背这 8 句

1. 本地是主存储，云端是同步和备份。
2. 游客匿名登录，注册是升级同一个用户。
3. 云端主键是 `(user_id, id)`，不是单独 `id`。
4. 同步按 id 合并，更晚的 `endedAt` 覆盖。
5. 失败进 `pendingSync`，网络恢复自动补传。
6. 删除和清空必须同时删云端，否则刷新会复活。
7. Server酱 每人一个 SendKey，定时函数按中国时间判断，同一天只发一次。
8. 卡片只用当天有效数据，前 7 天基线不含今天，至少 3 天，差值用百分点。
