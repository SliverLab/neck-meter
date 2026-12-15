# 2026-12-15 · 离线补传、推送回执、全量导出、本地卡片

> 今天不再加“听起来很厉害”的功能，只把链路补完整：
> 断网能补传、推送能看回执、历史能整体导出、日报能本地生成。

---

## 0. 今天完成的四件事

1. **离线补传队列**：断网停止 → 本地记 id → 网络恢复自动补传
2. **推送回执 + 发送测试**：Server酱 发完能查成功/失败
3. **全量历史导出**：导出全部会话数组，导入同时支持单条和数组
4. **本地 SVG 卡片**：只用本地数据生成，不接 Server酱、不生成分享链接

最终演示链路：

```
测量 → 本地 → 云端 → 补传
          ↘ 导出全部 → 导入恢复
          ↘ 本地 SVG 卡片 → 下载
云端 → Server酱 → 微信
```

---

## 1. 今天的时间线

| 时间 | 做了什么 |
|---|---|
| 12:37 | 开始做三条链路：离线、推送回执、全量导出 |
| 13:14 | 页面日志：云端同步远端 5 条，合并后 7 条 |
| 13:14–13:15 | 生成/下载第一张 SVG 卡片 |
| 14:04 | 断网恢复，补传 1 条待同步会话成功 |
| 15:21 | 再次生成当日卡片 |
| 15:22 | 复盘，判断答辩够用 |

---

## 2. 离线补传

### 2.1 队列存哪里

```
localStorage["neck.pendingSync"] = ["session-id-1", "session-id-2"]
```

不存整条会话，只存 id。补传时从本地历史里再取，避免两份数据不一致。

### 2.2 核心代码

`src/cloud/sync.ts`：

```ts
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
```

### 2.3 失败就入队，成功就移除

```ts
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
```

### 2.4 自动重试

```ts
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
```

`src/main.ts`：

```ts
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
```

触发时机：

- 页面启动
- `online` 事件
- 点击同步状态
- 页面刷新后

删除/清空时也会清理队列，避免删掉后又补传回来。

---

## 3. 推送回执 + 发送测试

### 3.1 新增字段

`docs/sql/daily-push.sql`：

```sql
alter table public.push_settings
  add column if not exists push_time text not null default '22:00',
  add column if not exists last_sent_date text,
  add column if not exists last_request_id bigint,
  add column if not exists last_push_status text,
  add column if not exists last_push_error text,
  add column if not exists last_pushed_at timestamptz;
```

### 3.2 每日函数记录请求 id

```sql
req_id := null;

-- 有数据时
req_id := net.http_post(
  url := 'https://sctapi.ftqq.com/' || r.token || '.send',
  body := payload,
  headers := '{"Content-Type":"application/json"}'::jsonb
);

update public.push_settings
  set last_sent_date = local_date,
      last_request_id = req_id,
      last_push_status = case when req_id is null then 'skipped' else 'pending' end,
      last_push_error = null,
      last_pushed_at = case when req_id is null then last_pushed_at else now() end
  where user_id = r.user_id;
```

### 3.3 测试函数

`send_test_push()`：

- 只能给当前 `auth.uid()` 自己发
- 不需要把 SendKey 暴露给前端
- 没有今天数据时发“今天还没有测量记录”
- 成功后记录 `last_request_id`

`get_push_status()`：

- 查 `net._http_response` 中对应 id 的响应
- Server酱 业务码 `0` → 成功
- 其他 → 失败，保留错误内容
- 返回 `status / error / httpStatus / pushedAt`

前端：

```ts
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
```

账号面板：

- 「发送测试」
- 回执：`上次推送：成功 / 失败 / 发送中 / 今天没有记录`
- 最多轮询 12 秒

### 3.4 已知边界

每日自动发送失败时，`last_sent_date` 仍然会写今天，所以**当天不会自动重试**。
目前回执能看见失败，但没有自动补发。答辩可以讲；正式给朋友用时应补。

---

## 4. 全量导出 / 导入数组

### 4.1 导出

```ts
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
```

### 4.2 导入兼容

```ts
if (Array.isArray(data)) {
  const records = data.map(recordFromExport).filter((item): item is SessionRecord => item !== null);
  imported.push(...records);
  log(`${file.name}：读取 ${records.length} 条`);
} else {
  const record = recordFromExport(data);
  if (record) imported.push(record);
  else log(`跳过 ${file.name}：不是有效导出`);
}
```

`recordFromExport` 同时识别：

- 单条诊断导出（`app === 'neck-meter'`）
- 本地 `SessionRecord` 数组

---

## 5. 本地 SVG 卡片

### 5.1 为什么不做 PNG / 分享 / Server酱

- 答辩演示只需本地展示
- SVG 转 PNG 需要 Canvas，中文渲染有兼容风险
- Server酱 插图需要 PNG 上传、公网 URL、微信图片兼容
- 分享链接要处理隐私、过期、撤销

所以今天只做：**本地 SVG → 预览 → 下载**。

### 5.2 卡片内容

- 日期
- 电脑：分钟 + 前伸占比
- 写字：分钟 + 前伸占比
- 前 7 天对比（不含今天）
- 低/高多少**百分点**
- 基于多少天

不做：

- 最佳/最差时段
- 连续达标
- “好 12%”
- 周报

### 5.3 数据口径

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

- 今天之前的 7 天
- 不含今天
- 时间加权：总前伸秒 / 总有效秒
- 至少 3 天
- 今天和基线相减 = 百分点

### 5.4 SVG

- 800 × 1000
- 深色主题
- 不依赖外部字体和图片
- 电脑/写字各一张独立卡片
- 两个占比条同样标 0–100%，但不合并、不比较趋势

打开：

```ts
generateCardBtn.addEventListener('click', openCardModal);

function openCardModal(): void {
  const data = buildCardData(loadSessions(), todayKey());
  cardSvg = renderCardSvg(data);
  cardPreview.innerHTML = cardSvg.replace(/^<\?xml[^>]*>\s*/, '');
  cardDownload.disabled = !data.hasToday;
  cardModal.hidden = false;
}
```

下载：

```ts
function downloadCard(): void {
  if (!cardSvg) return;
  const blob = new Blob([cardSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `neck-meter-card-${cardDate}.svg`;
  a.click();
  URL.revokeObjectURL(url);
}
```

---

## 6. 测试与提交

测试：

- 原有 8 个 + 新增 5 个卡片数据测试 = 13 个
- `npm test` 13/13
- `npm run build` 通过

新增测试覆盖：

1. 没有今天数据
2. 今天按模式累计、时间加权
3. 前 7 天不含今天、至少 3 天
4. 不足 3 天不显示
5. 无效零点不进入卡片

提交：

```
1bca429 feat: add offline retry, push receipt, and full history export
7d3dc63 feat: add local daily SVG card
```

GitHub 已推送到 `7d3dc63`（`1bca429` 也随这次推送一起上去了）。

---

## 7. 今天验证到的日志

```
[13:14:05] 云端同步：远端 5 条，合并后 7 条
[13:14:24] 已生成今日卡片：2026-12-15
[13:15:09] 已下载今日卡片：2026-12-15.svg
[14:04:16] 补传完成：1 条
[15:21:36] 已生成今日卡片：2026-12-15
```

说明：

- 云端合并正常
- 卡片生成/下载正常
- 断网恢复后补传成功

---

## 8. 当前状态

答辩够用：

- 游客/账号
- 云端同步
- 删除/清空
- 离线补传
- Server酱 日报 + 回执
- 全量导出/导入
- 本地 SVG 卡片
- Cloudflare HTTPS 部署

还没做：

- 卡片 PNG
- 卡片接推送/分享链接
- 周报
- 账号删除
- 密码找回
- 游客数据合并到已有账号
- 每日推送失败自动重试

---

## 9. 下一步

如果只是答辩：**停在这里，做验收和演练。**

如果要给朋友用，按顺序补：

1. 账号删除
2. 每日推送失败重试
3. 游客数据合并到已有账号
4. 密码找回

一句话：

> 今天把“断网、回执、备份、卡片”四条链路补齐；明天不该再加功能，应该去答辩。
