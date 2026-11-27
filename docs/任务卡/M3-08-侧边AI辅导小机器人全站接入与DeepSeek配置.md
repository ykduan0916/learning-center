# M3-08 · 侧边拟人化 AI 辅导小机器人（「小星助教」）全站接入与 DeepSeek 双端配置

- **关联决策**：`D70`（2026-11-27，基于通过真实 Chrome 验收的独立预览页 `work/ai-tutor-bot-preview/index.html`）
- **关联需求编号**：`R04`（学习记忆沉淀）、`R20`（上下文 AI 辅导）、`R21`（共同学习事实与区分独立完成）
- **任务目标**：将原仅覆盖 2 节旧样本的折叠表单辅导升级为常驻侧边的拟人化小机器人「小星助教」，覆盖全站全部课程阅读页（`/learn/topics/[id]`）与练习工作区（`/learn/session/[id]`），并接入 DeepSeek 官方公网 `deepseek-flash` 模型实现本机 `http://127.0.0.1:3210` 与云端 `https://learning-center-two.vercel.app` 双端可用。

## 一、核心功能与规则

1. **后端接口与 DeepSeek 适配（`src/lib/tutor/bot-service.ts` + `src/app/api/tutor/bot/route.ts`）**：
   - 支持 `mode: "reader" | "workspace"`，统一走 Better Auth 鉴权与 `X-Learning-User` 归属校验。
   - 自动按 `unitId` 读取真实 `LearningSnapshot` 章节正文；仅在 `attachDraft === true` 时才附带用户草稿/代码，仅在 `attachMemory === true` 时才附带同主题已确认/活跃学习记忆摘要（绝不偷发私人笔记正文）。
   - 工作区模式下，若 `intent` 为 `hint` 或 `review` 且提供了合法 `sessionId`，服务端在 `learning_help` 表中幂等记录一次 `tutor-bot-hint` 助学事实（零数据库迁移），前端诚实提示区分借力与独立完成。
   - 生产环境通过 `LEARNING_TUTOR_BASE_URL`、`LEARNING_TUTOR_MODEL`、`LEARNING_TUTOR_API_KEY` 调用 DeepSeek `deepseek-flash`（`json_object` 输出、`45s` 超时、`128KB` 响应上限与严格 Zod 校验）；隔离测试环境（`LEARNING_E2E=1` 或测试库）严禁外发真实云端模型调用，返回基于真实课程章节的确定性结构化响应以供全链路 E2E 校验。
2. **侧边小机器人组件（`src/components/learning/tutor/tutor-bot.tsx` + `tutor-bot.css`）**：
   - 原创多状态 SVG 机器人头像（待机眨眼、输入倾听、思考扫描、启发亮眼，支持浅/深色与 `prefers-reduced-motion`）。
   - 默认收起为右下角轻巧浮标，点击或划词选正文浮出「问小助教」胶囊后平滑展开悬浮毛玻璃抽屉（不挤占正文宽度，手机 `<= 900px` 为底部抽屉零溢出）。
   - 支持 `Enter` 直接发送（`Shift+Enter` 换行）、4 项快捷意图切换、顶部折叠式透明上下文核查面板、以及每条回复下方一键写入待确认学习记忆（`POST /api/memory`）。
3. **接入范围与不包含内容**：
   - 接入：`src/app/learn/topics/[id]/page.tsx`（全部 119 门课 367 节阅读页）、`src/components/learning/workspace.tsx`（全部练习工作区）；保留旧 `TutorPanel` 在 `quant-cost` / `sales-discovery` 上的兼容性确保 `tutor.spec.ts` 0 回归。
   - 不包含：「我的知识（`/knowledge/[id]`）」伴学留作后期扩展；不出现在首页 `/` 与星图 `/star-map`；不新增数据库迁移。

## 二、验收标准

- `npm run typecheck` 0 错误、`npm test` 全部通过（新增 `tests/tutor-bot.test.ts`）。
- 真实 Chrome 端到端验证通过：新增 `tests/browser/tutor-bot.spec.ts` 覆盖阅读页划词/回车直发、透明上下文开关、一键存入学习记忆并重开在 `/memory` 读回、练习工作区防剧透与诚实帮助记录、浅/深色与 `390×844` 手机零溢出；同步回归 `tutor`、`flagship-labs`、`learning`、`memory`、`shell`。
- 本机 `.env` 与 Vercel 生产环境变量安全注入 `deepseek-flash` 凭证（0 密钥入库），本机 `3210` 与云端 Vercel 双端实测真实 DeepSeek 问答返回 `HTTP 200`，并彻底清理 `:3223` 预览端口。
