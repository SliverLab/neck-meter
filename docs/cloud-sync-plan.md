# 云端同步 · 实施清单（Supabase 版）

> 目标：本机测量 → 停止时写入云端 → 换设备/重开浏览器能看到历史。
> 不做：视频上传、云端推理、多人协作、排行榜。

## 0. 先定边界

- [ ] 只同步**聚合结果**：前伸秒数、有效秒数、零点、时间
- [ ] 不同步视频、关键点、逐帧数据
- [ ] 先用**匿名登录**，不做邮箱/密码
- [ ] 本地 `localStorage` 仍是主存储，云端是备份/同步
- [ ] 云端失败不能影响本地测量

**验收一句话**：电脑上测 1 分钟 → 停止 → 换一个浏览器打开 → 能看到这条记录。

---

## 1. Supabase 项目

- [ ] 注册 Supabase，新建项目（免费）
- [ ] 记下 `Project URL` 和 `anon public key`
- [ ] 不要使用 `service_role` key，绝不放进前端
- [ ] Authentication → Providers → 打开 **Anonymous sign-ins**
- [ ] 记下项目一段时间不活动会暂停，演示前先唤醒

---

## 2. 数据库表

在 SQL Editor 执行：

```sql
create table public.sessions (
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

create index sessions_user_date_idx
  on public.sessions (user_id, date desc);
```

- [ ] 表建好
- [ ] 用 `id text`，直接复用本地 `sessionId`，避免另生成 UUID
- [ ] `date` 存 `YYYY-MM-DD`，和本地 `todayKey()` 一致

---

## 3. 行级安全（RLS）

```sql
alter table public.sessions enable row level security;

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

- [ ] RLS 打开
- [ ] 四条策略都建了
- [ ] 用 anon key 查别人的 `user_id`，返回 0 行
- [ ] 不登录直接 insert，被拒绝

---

## 4. 前端依赖与配置

```bash
npm i @supabase/supabase-js
```

新建 `src/cloud/config.ts`：

```ts
export const SUPABASE_URL = 'https://xxxx.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJ...';
```

更稳妥：用 `public/config.js` 运行时注入，换环境不用重新构建。

- [ ] 安装 SDK
- [ ] 配置 URL / anon key
- [ ] `.env` 或 `config.js` 加入 `.gitignore`
- [ ] 提供 `config.example.js`

---

## 5. 云端客户端

新建 `src/cloud/sync.ts`，只做四件事：

- [ ] `initCloud()`：创建 client；没有配置就返回 `null`
- [ ] `ensureUser()`：匿名登录；把 user id 存起来
- [ ] `pushSession(record)`：`upsert` 一条，`onConflict: 'id'`
- [ ] `pullSessions(days)`：按 `user_id` 和 `date` 拉最近 N 天

要点：

- [ ] `upsert` 而不是 `insert`，避免重复停止/导出产生重复行
- [ ] `user_id` 由 `auth.uid()` 自动带，不手写
- [ ] 失败只记日志/提示，不抛到测量主流程
- [ ] 请求超时 5–8 秒，不阻塞停止

---

## 6. 保存链路

- [ ] 停止会话时：先 `saveSession()` 本地，再 `pushSession()` 云端
- [ ] 导出 JSON 时也 push 一次（幂等）
- [ ] 自动保存仍然只写本地，避免每 30 秒打云端
- [ ] 云端失败时，本地记录保留，并标记“未同步”
- [ ] 页面关闭前不强行等待网络

---

## 7. 读取与合并

- [ ] 启动时：先读本地，立即渲染
- [ ] 后台 `pullSessions(7)`
- [ ] 按 `id` 合并：同 id 取 `endedAt` 较新的
- [ ] 合并结果写回本地 `localStorage`
- [ ] 云端失败：继续用本地，不弹大错误
- [ ] 首次无云端配置：完全按现在本地模式运行

---

## 8. 报告与状态

- [ ] 报告数据源改为“合并后的 records”
- [ ] 加一个很小的同步状态：`本地 / 已同步 / 未同步 / 离线`
- [ ] 不做登录页；匿名用户直接进
- [ ] 加一句隐私说明：只上传聚合结果，不上传视频
- [ ] 设置页提供“删除云端数据”（可选）

---

## 9. 部署

- [ ] 静态站部署到 Cloudflare Pages / Netlify
- [ ] HTTPS 正常
- [ ] `config.js` 可被静态访问
- [ ] Supabase 的 CORS 默认允许前端域名
- [ ] 手机 4G / WiFi 各打开一次
- [ ] 首次加载 16 MB 模型，确认不超时

---

## 10. 验收清单

- [ ] 无配置启动：本地功能完全正常，无报错
- [ ] 匿名登录成功，`auth.uid()` 有值
- [ ] 测 1 分钟 → 停止 → Supabase 表里出现一行
- [ ] 刷新页面 → 报告仍能看到这条
- [ ] 换浏览器 → 新匿名用户看不到旧数据（符合预期）
- [ ] 同一会话重复停止/导出 → 只有一行
- [ ] 断网停止 → 本地有记录，云端没有；恢复后能补
- [ ] RLS 负向测试：读不到别人的行
- [ ] 免费项目暂停后，重新唤醒能恢复

---

## 11. 先不做

- 邮箱登录、验证邮件
- 跨设备二维码配对
- 云端推理
- 实时多端同步
- 团队/医生共享
- 付费/配额系统

这些等最小链路稳定后再加。

---

## 12. 时间估算

| 阶段 | 时间 |
|---|---|
| Supabase + 表 + RLS | 2–3 h |
| SDK + 匿名登录 | 2–3 h |
| push/pull + 合并 | 4–6 h |
| 报告接入 + 状态 | 2–3 h |
| 部署 + 验收 | 3–4 h |
| **合计** | **13–19 h** |

大约 2–3 个整天，或 4–5 个晚上。

---

## 13. 最容易翻车的地方

1. RLS 没开或策略写错 → 要么读不到，要么全裸
2. 把 `service_role` key 放进前端 → 数据库被接管
3. 用 `insert` 而不是 `upsert` → 重复行
4. 云端失败阻塞停止 → 本地数据丢
5. 匿名用户换浏览器 → 数据“消失”，被误认为 bug
6. 免费项目暂停 → 演示当天打不开
