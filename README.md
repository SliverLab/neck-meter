# Neck Meter · 脖子前倾趋势测量仪

一个**浏览器本地运行**的头前伸测量工具。

它只做一件事：用每个人自己的基线，记录“头相对肩”往前探的时间占比，让你看见趋势。

它**不诊断、不提醒矫正、不聊天、不是医疗设备**。

> 摄像头 → MediaPipe 关键点 → 耳/肩几何量 → 滤波 → 状态机 → 时长/占比 → 本地报告

---

## 它不是什么

- 不是体态矫正 App，不会告诉你“应该怎么坐”
- 不是医疗设备，不能用于诊断
- 不是通用 AI 助手，没有 LLM 参与判定
- 不是“正面摄像头就能测”：正面机位拿不到矢状面信息

---

## 快速开始

要求：Node.js 20+（推荐 22+），Chrome / Edge。

```bash
npm install
npm run build
npm run serve
```

打开 <http://127.0.0.1:5173/>，点「开启摄像头」。

也可以一条命令：

```bash
npm run dev
```

> 不要双击 `index.html` 用 `file://` 打开：wasm 和模型会被 CORS 拦掉，必须走本地服务器。

### 摄像头怎么摆

- 侧前方约 **45°**，不要正对脸
- 镜头高度接近肩膀
- 画面里同时看到**两只耳朵、两个肩膀**
- 一次会话中途不要移动摄像头
- 笔记本内置摄像头是正面，**测不了**，需要外接 USB 摄像头

---

## 它怎么测

主指标：

```text
fwd = (耳中点 − 肩中点) / 肩宽
```

- 用耳中点、肩中点，比单侧稳定
- 除以肩宽，抵消离镜头远近
- 角度只用于调试显示，不参与判定

每次会话重新定零：

- 电脑模式：自然打字，采 80 个有效样本，取中位数
- 写字模式：保持正确写字姿势 15 秒，采 40 个点
- 写字零点异常会提示，可点「重定写字零点」

判定规则：

- 进入：`零点 + 0.12`
- 退出：`零点 + 0.09`（滞回）
- 持续 2 秒才切换
- 移动中暂停累计
- 电脑 / 写字两套独立零点与累计

---

## 功能

- **双模式**：电脑 / 写字，各自零点、各自统计
- **实时 HUD**：当前模式占比、前伸累计、最长连续、FPS、推理耗时
- **本次报告**：电脑占比、写字占比、有效测量、最长连续
- **近 7 天**：电脑、写字两张独立趋势图，各自缩放，不做横向比较
- **本地历史**：`localStorage`，刷新/重启不丢
- **数据质量**：零点异常或时长过短的会话，从报告统计中排除，但原始数据保留
- **导出**：单次会话 JSON，含原始采样、事件、阈值、规则版本
- **提示音**：持续前伸后“叮”一声（当前测试阈值 30 秒，正式值 5 分钟）
- **打印 / 保存 PDF**：只打印报告区

---

## 隐私

- 视频只在浏览器本地处理，**不上传**
- 历史只存在本机 `localStorage`
- 页面运行时不发网络请求
- 换浏览器、清缓存，历史会丢；需要备份请导出 JSON

云端同步目前**没有实现**，只有方案文档：[docs/cloud-sync-plan.md](docs/cloud-sync-plan.md)。

---

## 部署

产物是纯静态文件，`dist/` 可直接托管到 Cloudflare Pages、Netlify、GitHub Pages 等。

- 必须 **HTTPS**（`localhost` 除外），否则摄像头会被浏览器拒绝
- 服务器需要把 `.wasm` 返回 `application/wasm`
- 首次加载约 16 MB（模型 5.5 MB + wasm 10.6 MB）
- 不需要后端、数据库、环境变量

```bash
npm run build
# 把 dist/ 整个目录上传
```

---

## 技术栈

- TypeScript + 原生 DOM + Canvas
- `@mediapipe/tasks-vision` PoseLandmarker（本地 wasm，GPU delegate，CPU 回退）
- Rollup + `@rollup/plugin-typescript`
- Node 自带 `node:test`
- Web Audio API
- `localStorage`

没有 React/Vue，没有后端，没有云。

---

## 目录

```text
src/
  main.ts              采集、推理循环、零点、HUD、报告、导出
  core/posture.ts      状态机、滞回、门控、事件
  core/calibration.ts  中位值、鲁棒 sigma、阈值
  pose/angle.ts        几何量
  pose/engine.ts       MediaPipe 加载与回退
  signal/smooth.ts     EMA / 滑动 sigma
  storage/history.ts   会话模型、localStorage、有效性过滤
scripts/               构建、静态服务、离线检查、分析/回放
tests/                 node:test 单测
public/models/         pose_landmarker_lite.task
dist/                  构建产物
```

---

## 已知限制

- **正面机位无效**：矢状面运动在投影里消失
- **躯干盲区**：桌子挡住髋，趴桌、含胸测不到
- **肩宽归一化**：含胸会让肩宽变小，指标被抬高
- **绝对 fwd 不可跨机位比较**：换机位必须重新定零
- **不是临床 CVA**：参考点是肩，不是 C7；不能套医学阈值
- **单人、小样本**：目前是 n=1 的工具验证，不是人群研究

---

## 文档

- [技术栈与答辩要点](docs/tech-stack.md)
- [项目复盘](docs/project-retrospective.md)（个人学习记录，不是产品文档）
- [云端同步方案](docs/cloud-sync-plan.md)（未实现）

---

## License

暂未添加 License。对外使用前请先补一个。
