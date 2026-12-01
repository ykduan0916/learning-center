# 项目级 Agent Skills 索引与治理优先级

本目录存放学习中心项目引入的外部协作 Skill（同步镜像于 `.claude/skills/`）。

## 强制优先级约束（最高准则）

1. **项目文档高于一切外部 Skill 默认值**：
   调用本目录任何 Skill 前，必须优先遵守根目录 [AGENTS.md](../../AGENTS.md)、[文档治理与开发约束.md](../../docs/文档治理与开发约束.md)、[决策记录.md](../../docs/决策记录.md) 及当前任务卡（如 [M4-03](../../docs/任务卡/M4-03-星图词云融合与全栈Skill规划.md)、[M2-11](../../docs/任务卡/M2-11-UI底座与关键页重建.md)）。
2. **不因外部 Skill 扩大范围或替换技术基线**：
   - 视觉与组件唯一基线：`lenso-ui` + `lenso-ui-design` + D56（浅色为主、可切换深色、无衬线 UI、宋体仅用于课程正文与正文大标题）。
   - 数据库与鉴权唯一基线：本机 Docker PostgreSQL（D27 严禁自动重建）+ 原生 `pg` + `better-auth@1.7.18`，不使用 Supabase 托管服务、不擅自安装未批准的 PG 扩展。
   - 计划与验收归档路径：统一使用 `docs/任务卡/`、`docs/讨论稿/`、`docs/验收报告/`，不使用外部 Skill 默认的 `docs/superpowers/` 或 `contributing/decisions/` 路径。
3. **开发—测试—真实验收闭环**：
   凡写入项目文档的约定，后续开发必须严格按文档规定执行；每完成一个开发步骤必须同步运行类型检查、单元测试、真实浏览器操作与 E2E 测试，验证全部通过后才算完成任务。

## 已安装 Skill 列表（31 个：含 2 个项目专有核心引擎 Skill + 29 个外部协作 Skill）

- **项目专有领域课程体系与权威来源评估 Skill（D75 / M2-23）**：`domain-curriculum-architecture-audit`（封装 A/B/C 三类根因诊断、按模块性格配源矩阵、来源覆盖度反查、四步深度写法与可折叠速通卡规范，内置自动化体检脚本 `scripts/audit-domain-architecture.mjs`，供逐域审计与蓝图设计前调用）
- **项目专有课程与成果切片生产引擎（D62 / M2-16）**：`learning-layer-course-engine`（封装全站跨课知识点自动归并挂载、按需动态生成成果切片落库、以及 5 类去模板化课型编译规范与 CLI 工具）
- **UI 与视觉系统基线**：`lenso-ui`、`lenso-ui-design`、`frontend-design`（Anthropic 官方前沿前端视觉与版式动效编排）
- **消费级产品文案与去黑话精修**：`copywriting`、`copy-editing`（核心卖点提炼、用户痛点到收益翻译、七遍去工程黑话审校）
- **Three.js / GLSL 着色器与程序化三维星空可视化**：`threejs-shaders`、`threejs-postprocessing`、`procedural-stars-threejs`（GPU 自定义 GLSL 流体星云着色器、局部星辉泛光分层、黑体光谱星色与三维超空间星空穿梭）
- **前端过渡、性能与无障碍（Phase B & 星图词云）**：`react-view-transitions`、`react-best-practices`、`composition-patterns`、`web-design-guidelines`、`accessibility`
- **认证、安全与测试排障**：`better-auth-best-practices`、`better-auth-security`、`stride-analysis-patterns`、`systematic-debugging`、`e2e-testing-patterns`
- **领域架构与读模型投影（产品切片 1）**：`architecture-patterns`、`projection-patterns`、`api-design-principles`、`error-handling-patterns`
- **PostgreSQL 表设计与安全迁移**：`design-postgres-tables`、`postgres-database-migration`
- **学习科学与知识图谱拆解**：`curriculum-knowledge-architecture-designer`、`backwards-design-unit-planner`、`cognitive-tutoring-architecture-designer`、`individual-spacing-algorithm-explainer`、`formative-assessment-loop-designer`
