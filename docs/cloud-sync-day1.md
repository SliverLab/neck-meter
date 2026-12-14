# 2026-12-13 ~ 12-14 · 云端同步接入记录

> 今天只做了一件事：把“本机测量 → 停止 → 写入 Supabase”这条链路跑通。
> 拉取、合并、游客/账号界面还没做。

---

## 1. 今天完成了什么

```
网页启动
  → Supabase 匿名登录（自动，无登录页）
  → 正常测量
  → 停止
  → pushSession() 写 sessions 表
  → Supabase Table Editor 能看到一行
```

已经验证：

- 匿名登录成功，日志出现 `云端已登录：b82ba75f…`
- 停止后日志出现 `云端已保存本次会话`
- Supabase `sessions` 表里出现对应记录

还没做：

- 打开页面时从云端拉取
- 本地与云端合并
- 游客/账号模式
- 登录页

### 1.1 今天的时间线（约）

| 时间 | 做了什么 |
|---|---|
| 20:26 | Supabase 项目建好，匿名登录打开 |
| 20:38 | 建 `sessions` 表、开 RLS、4 条策略 |
| 21:17 | 换到正确的 anon key，确认长度 |
| 21:49 | 新建 `src/cloud/sync.ts` |
| 22:00 | 修离线检查误报，构建通过 |
| 22:16 | 匿名登录成功：`云端已登录：b82ba75f…` |
| 22:27 | 把 `pushSession` 接到 `stop()` |
| 22:42 | 表里没数据，开始排查 |
| 23:56 | 定位 `permission denied`，补 grant |
| 00:00 | 停止后写入成功，Table Editor 出现一行 |
| 00:00+ | 整理本文档 |

---

## 2. 技术栈

| 层 | 技术 |
|---|---|
| 前端 | TypeScript + 原生 DOM |
| 构建 | Rollup + `tsc --noEmit` |
| 云端 | Supabase（Postgres + Auth + REST） |
| 认证 | Supabase Anonymous Sign-ins |
| 数据库访问 | `@supabase/supabase-js` |
| 本地缓存 | `localStorage` |

为什么用 Supabase：

- 不用自己买服务器
- 自带 Postgres、Auth、REST
- RLS 能保证每个用户只看自己的数据
- 免费额度足够原型

---

## 3. 数据库

### 3.1 建表

```sql
create table if not exists public.sessions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  date text not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  ruleset_version text,
  computer_zero double precision,
  writing_zero double precision,
  computer_forward_s integer not null default 0,
  computer_measured_s integer not null default 0,
  writing_forward_s integer not null default 0,
  writing_measured_s integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sessions_user_date_idx
  on public.sessions (user_id, date desc);
```

设计说明：

- `id` 直接用本地 `sessionId`，不另生成 UUID
- `user_id` 关联 `auth.users`
- 只存聚合结果，不存视频、不存关键点
- `computer_*` / `writing_*` 分开存，避免把两种模式混成一个比例

### 3.2 开启 RLS

```sql
alter table public.sessions enable row level security;

drop policy if exists "own_select" on public.sessions;
drop policy if exists "own_insert" on public.sessions;
drop policy if exists "own_update" on public.sessions;
drop policy if exists "own_delete" on public.sessions;

create policy "own_select" on public.sessions
  for select using (auth.uid() = user_id);

create policy "own_insert" on public.sessions
  for insert with check (auth.uid() = user_id);

create policy "own_update" on public.sessions
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "own_delete" on public.sessions
  for delete using (auth.uid() = user_id);
```

### 3.3 授权（今天踩的坑）

只开 RLS 不够，匿名角色还要有表权限：

```sql
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete
  on table public.sessions
  to anon, authenticated;
```

区别：

- `grant`：能不能访问这张表
- `RLS`：能访问哪些行

---

## 4. 前端代码

### 4.1 配置

`src/cloud/config.ts`：

```ts
export const SUPABASE_URL = 'https://<project-ref>.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJ...你的 anon public key...';
```

注意：

- 只用 `anon public`，不要 `service_role`
- anon key 本来就是公开的，真正保护数据的是 RLS
- 不要把 `.env` / 真实 key 提交到公开仓库

### 4.2 云端模块

`src/cloud/sync.ts`（完整）：

```ts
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
```

说明：

- `ensureUser()` 第一次调用会匿名注册；之后从 localStorage 恢复
- `pushSession()` 用 `upsert`，重复停止/导出不会产生重复行
- `pullSessions()` 已写好，但今天**还没接进页面**

### 4.3 停止时写入

`src/main.ts` 顶部：

```ts
import { ensureUser, pushSession } from './cloud/sync';
```

`stop()` 里，`persistSession();` 之后：

```ts
persistSession();
if (sessionId) {
  void pushSession(currentRecord())
    .then(() => log('云端已保存本次会话'))
    .catch((err) => log(`云端保存失败：${err.message}`));
}
```

### 4.4 启动时测试匿名登录

`src/main.ts` 底部（临时验证用）：

```ts
void ensureUser()
  .then((u) => {
    if (u) log(`云端已登录：${u.id.slice(0, 8)}…`);
    else log('云端未配置，使用本地模式');
  })
  .catch((err) => log(`云端登录失败：${err.message}`));
```

正式接入后可以保留，也可以改成状态栏显示。

---

## 5. 构建脚本的修改

`scripts/check-offline.mjs` 原来扫描 `dist/assets/app.js` 里所有 `https://`，Supabase SDK 自带文档链接，导致误报。

改为只检查入口 HTML/CSS：

```js
const entryFiles = ['index.html', 'assets/styles.css'];
const urls = [];
for (const rel of entryFiles) {
  const text = await readFile(join(root, rel), 'utf8');
  urls.push(...[...text.matchAll(/https?:\/\/[^\s"'`)]+/g)].map((m) => m[0]));
}
const external = urls.filter((u) => !u.includes('www.w3.org'));
```

含义：

- 本地资产仍然必须齐全
- 页面入口不能引用外部资源
- SDK 内部的文档字符串不算页面请求

---

## 6. 今天踩的坑

| # | 现象 | 原因 | 解决 |
|---|---|---|---|
| 1 | PowerShell 报 `export : 无法识别` | 把 TypeScript 粘进终端 | 代码必须放进 `.ts` 文件 |
| 2 | `ts(6133): ensureUser 已声明但从未读取` | import 了但没使用 | 在底部加 `ensureUser()` 调用 |
| 3 | `Anonymous sign-ins are disabled` | Supabase 匿名登录没开 | Authentication → Providers → 打开 |
| 4 | 构建报“打包产物出现外部地址” | 离线脚本扫到了 Supabase SDK 文档链接 | 只检查 HTML/CSS |
| 5 | `Circular dependency: webauthn.js` | Supabase auth-js 内部循环引用 | 忽略，不影响运行 |
| 6 | `permission denied for table sessions` | 只开了 RLS，没给 `anon` 表权限 | `grant select/insert/update/delete` |
| 7 | `TypeError: Failed to fetch` | 网络/项目暂停/拦截 | 检查项目状态、Network 面板、无痕窗口 |
| 8 | 表里一直没数据 | 页面还是旧构建 | 强刷 `Ctrl+Shift+R`，确认 `dist` 已更新 |
| 9 | 第一次代码被覆盖 | VS Code 旧缓冲区保存 | 重新写入后，Reload Window 再确认 |

---

## 7. 如何验证链路

1. 打开 `http://127.0.0.1:5173/`
2. 看日志：`云端已登录：xxxxxxxx…`
3. 开摄像头，测 1 分钟
4. 停止
5. 看日志：`云端已保存本次会话`
6. Supabase → Table Editor → `sessions` → 刷新
7. 应该出现一行，`user_id` 是匿名用户 id

注意：这次测试的电脑零点是 `0.050`，属于异常值，所以数据本身不可用；它只用于验证“能写进去”。

---

## 8. 还没做

- [ ] 启动时 `pullSessions(7)` 拉取
- [ ] 本地与云端按 `id` 合并
- [ ] 报告数据源改成合并后的 records
- [ ] 游客 / 账号两种模式
- [ ] 用户名 + 密码登录（合成邮箱）
- [ ] 匿名用户升级为正式账号
- [ ] 跨设备验证
- [ ] 删除云端数据
- [ ] 同步状态显示（本地/已同步/未同步）

---

## 9. 下一步建议

先做**拉取 + 合并**，不要急着做登录页：

1. 启动时 `pullSessions(7)`
2. 按 `id` 合并，同 id 取 `endedAt` 较新的
3. 写回 localStorage
4. 报告用合并后的数据
5. 用两个浏览器验证：同一个人登录后能看到同一份数据

登录页放在这之后，否则账号做了，历史还是空的。

---

## 10. 文件清单

| 文件 | 作用 |
|---|---|
| `src/cloud/config.ts` | Supabase URL / anon key |
| `src/cloud/sync.ts` | 匿名登录、push、pull |
| `src/main.ts` | 停止时调用 `pushSession` |
| `scripts/check-offline.mjs` | 离线检查，已放宽为 HTML/CSS |
| `package.json` | 新增 `@supabase/supabase-js` |
| `docs/cloud-sync-plan.md` | 完整实施清单 |
| `docs/cloud-sync-day1.md` | 本文档 |

---

## 11. 一句话总结

今天不是“做了个数据库”，而是把 **匿名身份 → 本地测量 → 云端写入** 这条链路接通了。

下一步才是“云端读回来”和“账号体系”。
