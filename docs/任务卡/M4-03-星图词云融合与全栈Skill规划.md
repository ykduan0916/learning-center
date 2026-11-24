# M4-03 知识星图融合动态权重词云与全栈 Skill 协作规划

更新：2026-11-16，D57。关联 R04 / R08 / R10 / R11 / R18 / R21，衔接 M2-11 Phase B（`/star-map` 重建）与产品切片 1（学习层、可复用知识点与掌握估计）。

## 一、背景与定位

用户明确本项目应当包含**词云（Word Cloud）**，并要求在 `/star-map`（知识星图）内完成融合设计与实现：

- **不做“文章高频分词词云”**：不按教材正文字频拼凑装饰性热词，避免沦为无行动价值的静态标签墙。
- **核心概念——“证据驱动的骨架与个人认知状态投影”**：
  - **知识星图（Graph 关系层）** 负责表达“知识之间的先修、应用与相关依赖”；
  - **词云（Cloud 权重层）** 负责在不看复杂连线时，用**字号层级、色彩/明暗状态、空间领域聚落**让人在 3 秒内看清“哪些概念是跨课核心主干”以及“我当前在哪些知识点上有卡点、正在学或已沉淀笔记”。
- **统一画布交互（语义缩放 Semantic Zoom）**：
  - **远景全景（词云态）**：收起杂乱的内部包含细线（`contains`），以领域星云团为底衬，按四档字号梯度与防重叠排布直接呈现核心概念词云；
  - **悬停/聚焦/拉近（图谱态）**：选中或拉近某个词时，周围无关词退暗，动态显影该词的 **1 跳必要先修 → 当前词 → 后续应用** 有向连线，并在右侧抽屉给出“为何突出（依据）”与一键学习/补课/复习入口。

---

## 二、技术架构与核心模块设计

基于现有 `/star-map` 源码结构，在不推倒重来、不引入臃肿第三方词云组件的前提下，按 4 层改造：

```
[服务端数据聚合 src/lib/star-map/store.ts]
  课程/概念拓扑关系 + 学习记录(readLearningCatalog) + 学习记忆/笔记(readCatalog)
          ↓
[权重与分档模型 src/lib/star-map/model.ts & semantic-view.ts]
  跨课同名概念归并 + 计算 weight(1..5)、字号档位 tier(T1..T4)、状态语义与依据说明
          ↓
[双层空间排布 src/components/star-map/layout.ts & label-layer.ts]
  3D层：d3-force-3d 按 tier 动态碰撞半径撑开主干词
  2D层：Canvas 测宽 + 围绕 3D 投影锚点的 8 方向螺旋防重叠搜位 + 帧间槽位保持防抖
          ↓
[语义显影与控制舱 src/components/star-map/renderer.ts & workspace.tsx & knowledge-detail.tsx]
  远景隐藏细碎线看词云 → 悬停/聚焦显影先修线 + Lenso 顶栏控制舱 + 右侧证据与行动抽屉
```

### 1. 数据聚合与双模式权重（`src/lib/star-map/store.ts`、`model.ts`、`view-state.ts`）

1. **跨课程同名概念视图归并**：
   - 解决现有 `conceptNodeId(lessonId, title)` 按单节课程切碎导致“全站 612 个概念互不相连、星图退化为课程目录树”的问题；
   - Phase 1 先在星图构建层将同领域/跨课程同名概念归并为统一词云节点，聚合挂载 `lessons: { id, title, courseId, anchor }[]`；Phase 2 在切片 1 跨课唯一知识点表落地后直接读取稳定知识点 ID。
2. **双权重镜头切换（`lens: "structure" | "cognitive"`）**：
   - **「知识骨干词云」（`structure`，默认全景）**：
     $$\text{Score}_{\text{struct}} = 3 \times \text{跨课复用数} + 2 \times \text{作为先修被引用次数} + \text{层级基准分}$$
     突出学科核心枢纽与跨课公共基础。
   - **「我的认知/卡点词云」（`cognitive`，个人状态投影）**：
     $$\text{Score}_{\text{cog}} = 5 \times \text{未解决卡点记忆数(blocker/question)} + 3 \times \text{进行中学习记录} + 2 \times \text{有效笔记引用} + 1 \times \text{先修阻塞面}$$
     状态色标与语义区分：`blocker`（琥珀警示：存在卡点/未决问题）、`active`（主色高亮：学习进行中）、`noted`（带有非空笔记沉淀）、`idle`（低对比度退后）。
   - **边界约束**：遵守 R04/R21，删除记忆或笔记后同步重算词云权重，不残留已删依据；未接入客观评测前不展示伪精确百分比。

### 2. 3D 动态碰撞与 2D 词云排版引擎（`src/components/star-map/layout.ts`、`label-layer.ts`）

1. **3D 碰撞半径分级（`layout.ts`）**：
   - 将固定 `forceCollide(5)` 改为按节点档位动态计算：`forceCollide((n) => 4 + n.tier * 3.5)`，使 T1/T2 核心大词在 3D 星云团中心自然排开次要节点。
2. **四级字号与视觉梯度（`label-layer.ts`）**：
   - 替换原有固定 `11px/12px` 小胶囊：
     - **T1（核心枢纽 / 头号卡点）**：`20px–22px`，`font-weight: 650`，高对比度 + 领域微光底衬；
     - **T2（主干课程 / 进行中重点）**：`15px–16px`，`font-weight: 600`；
     - **T3（单元 / 已记笔记概念）**：`13px`，`font-weight: 500`；
     - **T4（外围概念，随放大渐显）**：`11.5px`，`opacity: 0.72`。
3. **8 方向螺旋矩形搜位与防闪烁（`label-layer.ts`）**：
   - 替换原仅尝试 `[右, 左]` 2 个候选框的逻辑：以 3D 投影坐标 `(p.x, p.y)` 为圆心，按半径与角度螺旋测试 8–12 个候选包围盒（配合 `used: Rect[]` 碰撞检测）；
   - 记录上一帧选中的槽位 `slotIndex`，相机旋转时若原槽位未发生碰撞则保持不变，避免词云标签跳动闪烁；
   - 同屏可见词上限从桌面 18 / 窄屏 7 提升至 **桌面 32–45 / 窄屏 14–18**（按 `tier` 优先落位）。
4. **领域浮标清晰化**：
   - 移除半透明衬线压字，改为每个星云聚落顶部的无衬线 Lenso 胶囊浮标（领域色点 + 领域名 + 节点计数），点击直接聚焦该领域词云。

### 3. 连线显影过渡与浅/深双主题画布（`src/components/star-map/renderer.ts`）

1. **远景降噪、聚焦显影**：
   - `focus === null` 且 `zoom < 1.45` 时：隐藏 `contains` 边，仅以 `0.08–0.12` 极低透明度保留跨课 `prerequisite` 骨架线，突出词云主体；
   - 悬停（`hover`）、点击聚焦（`focus`）或拉近（`zoom >= 1.45`）时：非邻接词平滑降至 `0.2` 透明度，当前词的 **1 跳先修与后续应用连线** 增亮至 `0.85`，邻接词强制显影。
2. **主题联动（衔接 D56）**：
   - 抽离 `StarMapPalette`，支持深空星云模式（`#050912` 深色画布 + 星云粒子）与 Lenso 浅色纸面星图模式（暖白画布 + 低饱和度领域云团），或提供画布深浅锁定开关。

### 4. Lenso 控制舱收拢与右侧证据抽屉（`workspace.tsx`、`knowledge-detail.tsx`、`star-map.css`）

1. **四角零散控件合一**：
   - 顶部单条 Lenso Chrome Glass 控制舱：`[公共全景 / 我的知识]` + `[知识骨干 / 我的状态]` + `[领域 FilterRail]` + `[搜索 / 列表切换]`；
   - 底部紧凑相机胶囊：`[ - | 缩放比例 | + | 复位 | 暂停漂移 ]`。
2. **右侧认知与行动抽屉**：
   - 点击词云任意词展开：**① 为什么这个词这么大（显式依据）**；**② 先修缺口与后续应用链（可点飞跃）**；**③ 一键行动（去读对应章节 / 继续练习 / 记入卡点或笔记）**。

---

## 三、四步开发与验收计划

| 步骤 | 范围与改动文件 | 验证与完成标准 |
| :--- | :--- | :--- |
| **Step 1：数据聚合与双模权重引擎** | `src/lib/star-map/{model,store,view-state,semantic-view}.ts` | 跨课同名概念归并、接入 `readLearningCatalog` 与 `readCatalog`、输出 `tier(1..4)` / `lens` / 依据摘要；纯函数单测通过，不改数据库迁移 |
| **Step 2：3D 分级碰撞与 2D 词云排版** | `src/components/star-map/{layout,label-layer}.ts` | 动态碰撞半径、四档字号、螺旋防重叠搜位与帧间防抖；桌面 32–45 词层次清晰、无挤压截断 |
| **Step 3：显影过渡与 Lenso 界面收口** | `src/components/star-map/{renderer,workspace,knowledge-detail,star-map.css}` | 全景词云降噪、悬停/点击显影先修线、顶栏控制舱合一、右侧证据与行动抽屉贯通 |
| **Step 4：真实浏览器手感与 E2E 门禁** | Playwright `star-map` 套件 + 真实 Chrome 多视口验收 | 核验缩放/聚焦/返回镜头平滑度、词云模式切换、跳转阅读与返回恢复、手机端/键盘/无 WebGL 降级；归档验收报告 |

---

## 四、推荐引入的全栈外部 Skill 清单（按架构层级对齐）

遵守《开发路线与技术方案》“第三方技能按任务选择，不能改变产品范围；不因可用插件就新增功能”，经核验真实仓库 `SKILL.md` 后，推荐分两批引入 `.agents/skills/`（同步 `.claude/skills/`）：

### 1. 已安装基线（继续复用）
- `LioRael/lenso-ui` -> `lenso-ui`、`lenso-ui-design`：全站与 `/star-map` 控制舱、抽屉、分段切换、表面层级的唯一 UI 组件与视觉规范基线。

### 2. 第一批推荐引入（直接支撑 M2-11 Phase B 与 `/star-map` 词云融合）
| 层面 | 来源仓库与 Skill 路径 | 在本任务中的具体用途 |
| :--- | :--- | :--- |
| **前端过渡与动效** | `vercel-labs/agent-skills` -> `skills/react-view-transitions/SKILL.md` | 实现 `/star-map` 词云节点 ↔ 阅读页/课程页的 `<ViewTransition>` 共享元素与方向性路由平滑过渡 |
| **React/Next 性能** | `vercel-labs/agent-skills` -> `skills/react-best-practices/SKILL.md` | 控制 Three.js + `d3-force-3d` 客户端包体积、消除数据拉取瀑布与重渲染卡顿 |
| **复合组件架构** | `vercel-labs/agent-skills` -> `skills/composition-patterns/SKILL.md` | 规范星图控制舱、证据抽屉与 Phase B 其余 16 页的复合组件拆分，消除巨型组件（如原 921 行 `star-map/workspace.tsx`） |
| **UI 与无障碍走查** | `vercel-labs/agent-skills` -> `skills/web-design-guidelines/SKILL.md` + `addyosmani/web-quality-skills` -> `skills/accessibility/SKILL.md` | 核验词云 DOM 标签键盘焦点可达、`aria-label` 完整语义、对比度与减少动画降级（视觉风格仍以 `lenso-ui` / D56 为准） |
| **认证与账号安全** | `better-auth/skills` -> `better-auth/best-practices/SKILL.md` & `security/SKILL.md` | 支撑 Phase B 登录/注册/找回密码重构与 `better-auth@1.7.18` 会话及账号隔离检查 |
| **根因排障与 E2E** | `obra/superpowers` -> `skills/systematic-debugging/SKILL.md` + `wshobson/agents` -> `plugins/developer-essentials/skills/e2e-testing-patterns/SKILL.md` | 根因排查 `P1-1` 心跳问题、保障星图与全站 15 套 Playwright E2E 稳定性 |

### 3. 第二批推荐引入（支撑产品切片 1：跨课知识点、掌握估计、记忆与过程内推荐架构）
| 层面 | 来源仓库与 Skill 路径 | 在切片 1 架构中的具体用途 |
| :--- | :--- | :--- |
| **领域与六边形架构** | `wshobson/agents` -> `plugins/backend-development/skills/architecture-patterns/SKILL.md` | 解耦“外部好课源、可复用知识点图谱、共同学习事实（R21）、AI 适配器”限界上下文 |
| **读模型与投影模式** | `wshobson/agents` -> `plugins/backend-development/skills/projection-patterns/SKILL.md` | 从底层学习事实安全投影出**知识点掌握估计**、**星图认知词云权重**与**不含私密笔记/原答的 AI 推荐摘要（方案 B）** |
| **接口与错误处理** | `wshobson/agents` -> `plugins/backend-development/skills/api-design-principles/SKILL.md` & `plugins/developer-essentials/skills/error-handling-patterns/SKILL.md` | 规范 Route Handlers 结构化错误与百炼模型/外部抓源失败时的本地规则回退 |
| **PostgreSQL 表与迁移** | `timescale/pg-aiguide` -> `skills/design-postgres-tables/SKILL.md` & `skills/postgres-database-migration/SKILL.md` | 指导跨课唯一知识点表、别名映射表、掌握度证据聚合表的 3NF 设计、FK 索引与 DDL 锁安全迁移（遵循 D27 严禁重建库） |
| **学习科学与知识图谱** | `GarethManning/education-agent-skills` -> `curriculum-knowledge-architecture-designer`、`backwards-design-unit-planner`、`cognitive-tutoring-architecture-designer`、`individual-spacing-algorithm-explainer`、`formative-assessment-loop-designer` | 作为“学习层”方法论参谋：指导公开好课 30–60 分钟步骤拆解、Knowledge Components 粒度划分、掌握度衰减与间隔复习调度、作答驱动的过程内推荐闭环 |
| **安全威胁建模** | `wshobson/agents` -> `plugins/security-scanning/skills/stride-analysis-patterns/SKILL.md` | 审计 DuckDB-Wasm / Pyodide 沙箱、跨账号 `401/403/404` 边界及推荐外发白名单 |

### 4. 明确排除引入的外部 Skill / 插件（防架构偏离）
- ❌ `anthropics/skills/frontend-design`、`tailwind-design-system`：与已锁定的 `lenso-ui` + D56 视觉基线冲突。
- ❌ `vercel/ai/skills/use-ai-sdk`：强绑定 Vercel `ai` SDK，与本项目服务端阿里云百炼适配层（T07）冲突。
- ❌ `timescale/pg-aiguide/postgres-hybrid-text-search`（直接启用）：强制要求安装 `pgvector` 与 `pg_textsearch` 扩展，与当前 T06 原生 PG 数组方案冲突（仅可参考其 RRF 融合算法思路）。
- ❌ `Supabase` / `Auth0` / `Neo4j` 等托管云或异构图数据库插件：与本机 Docker PostgreSQL + Better Auth + 前端 `Three.js` 星图架构冲突。
- ❌ `learning-commons-org/agent-skills`、`trailofbits/skills`：前者绑定美国 K-12 教案，后者偏向区块链智能合约审计，与本项目无关。
