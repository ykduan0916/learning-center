# M2-16 学习层课程与成果切片生产引擎 Skill（`learning-layer-course-engine`）

更新：2026-11-23，D62。关联 `R02`、`R04`、`R05`、`R06`、`R08`、`R09`、`R13`、`R15`、`R18`、`R21`、`R22`。

## 一、背景与解决的核心矛盾

在完成 3 大旗舰成果切片与 6 篇精编补课短讲后，用户指出：
> 「之前课程感觉不还是不完善吗？才完善了几门课来着，我觉得这个是不是不能靠我们这样的，一个一个方向去梳理，这是一个不可能彻底完成的任务」
> 「我觉得这个我们可以做成一个 skill 包装起来，你觉得呢……先做 1」

**核心矛盾**：全站登记了 17 领域、91 个学习方向（40 个方向有课共 44 门课 142 单元、51 个方向缺课），且用户的真实学习目标无限多样。靠人工手写 TypeScript 静态数组无法扩展到全部存量课程与未知方向。

**解决方案**：将前几轮已经跑通的“好课定位带学 + 五课型去模板化 + 四类可检验成果切片”提炼封装为项目级专有 Skill **`.agents/skills/learning-layer-course-engine/`**（同步 `.claude/skills/learning-layer-course-engine/`），并在站内运行时落地三大自动化引擎。

---

## 二、专有 Skill 与三大引擎架构

| 模块 | 文件路径 | 核心职责与输出 |
| :--- | :--- | :--- |
| **Skill 主规范与黄金参考** | `.agents/skills/learning-layer-course-engine/{SKILL.md,references/archetypes-and-schemas.md,scripts/course-engine-cli.mjs}` | 定义 5 类去模板化课型铁律、4 类检验量规协议、3 道形成性起点诊断题规范、跨课知识点归并规则，以及可执行 CLI 审计与生成脚本 |
| **引擎 1：全站 44 课 / 142 单元自动挂载知识点与掌握度** | `src/lib/learning-layer/course-engine.ts`、`src/lib/learning-layer/knowledge-points.ts` | 自动扫描 `content/curriculum/v1/curriculum.json` 全量 44 门课、142 单元与 657 个概念，让**每一门课、每一个单元**均自动关联跨课可复用知识点、外部主课定位与五档掌握度投影（100% 覆盖，不再局限于手写的 11 个知识点） |
| **引擎 2：按需动态生成成果切片并按账号落库** | `src/lib/learning-layer/course-engine.ts`、`src/lib/learning-layer/store.ts`、`src/components/learning/outcome-slice-hub.tsx` | 用户在首页（`/`）或课程页（`/courses`）输入任意想学的主题、目标成果或外部公开课/文档 URL，引擎即时生成包含「3 道起点诊断题 + 4 个 30–50 分钟带学步骤 + 动手检验量规」的专属成果切片，标注“动态生成 · 待人工复核”并绑定当前 `user_id` 持久化至 PostgreSQL |
| **引擎 3：全量 142 篇单元的五课型互动带学升级** | `src/lib/learning/course-archetype-engine.ts`、`src/components/learning/lesson-article.tsx` | 为未手写精编的其余 136 篇单元自动匹配 5 类课型（排错故事 / 会谈复盘 / 逐句拆解 / 架构边界权衡 / 实验与公式推导），自动生成顶部课型导读与「先猜一下」互动折叠卡，同时保持 `#chapter-1..8` 与 `<h2>` 标题 100% 兼容 |

---

## 三、分步实施与验证计划

| 步骤 | 范围与改动文件 | 验证标准 |
| :--- | :--- | :--- |
| **Step 1：文档归档（D62 / M2-16）** | `docs/决策记录.md`、`docs/开发路线与技术方案.md`、`docs/任务卡/M2-16-学习层课程与成果切片生产引擎Skill.md`、`.agents/skills/README.md` | 完整记录 `learning-layer-course-engine` Skill 边界与三大引擎规格 |
| **Step 2：创建 `learning-layer-course-engine` Skill 包与 CLI 工具** | `.agents/skills/learning-layer-course-engine/{SKILL.md,references/archetypes-and-schemas.md,scripts/course-engine-cli.mjs}`（并同步至 `.claude/skills/`） | `node .agents/skills/learning-layer-course-engine/scripts/course-engine-cli.mjs --audit` 可正常输出全站 17 领域 44 门课 142 单元 100% 覆盖报告及按需切片生成预览 |
| **Step 3：落地运行时三大引擎与 UI 交互** | `src/lib/learning-layer/{course-engine.ts,knowledge-points.ts,store.ts,index.ts}`、`src/lib/learning/course-archetype-engine.ts`、`src/components/learning/{outcome-slice-hub.tsx,learning-layer-panel.tsx,lesson-article.tsx}`、`src/app/design-system.css` | ① 任意单元（142/142）均可解析到专属跨课知识点与五课型「先猜一下」带学卡；② 首页与课程页支持输入任意主题/URL 动态生成专属成果切片并按账号持久化至 PostgreSQL（刷新/重开保留，跨账号隔离） |
| **Step 4：多 Skill 代码评审、单测、真实 Chrome E2E、截图目视与 3210 部署** | `tests/learning-layer.test.ts`、`tests/browser/ui-rebuild-phase-a.spec.ts`、`docs/验收报告/2026-11-23-课程与成果切片生产引擎Skill/验收报告.md` | `npm run typecheck`、`npm test`、Playwright 真实 Chrome E2E 100% 通过；目视核验桌面与手机截图；输出多 Skill 代码评审报告并更新 `3210` |
