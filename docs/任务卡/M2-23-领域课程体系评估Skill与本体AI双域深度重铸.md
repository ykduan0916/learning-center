# 任务卡 M2-23：领域课程体系评估 Skill 封装与 6 号本体 / 1 号 AI 双域全量重铸

- **决策依据**：`D75`（2026-12-01 用户明确批准将 A/B/C 三类问题复盘与 3 步防错机制落盘为规范文档 + 项目专有评估 Skill，并按已确认的完整蓝图执行 6 号「本体与语义建模」与 1 号「AI 与 Agent」双领域全量重铸）。
- **关联需求**：`R05`（公开好课与专业深度内容）、`R06`（可信学习路线与先修）、`R08`（学习工作区阅读体验）、`R09`（实战练习与迁移任务）、`R11`（星图概念锚点与先修关系）、`R13`（权威来源治理与版本可追溯）、`R16`（KaTeX 公式与富文本渲染）、`R22`（领域与教学活动配置）。

## 范围与目标

1. **规范文档与项目专有评估 Skill 封装**：
   - 归档 [领域课程体系与权威来源评估规范](../领域课程体系与权威来源评估规范.md) 与 `D75` 决策记录。
   - 创建项目专有 Skill `.agents/skills/domain-curriculum-architecture-audit/`（同步镜像 `.claude/skills/domain-curriculum-architecture-audit/`，更新两处 `README.md`），提供 `SKILL.md`、`references/audit-rubric-and-templates.md` 及可执行体检脚本 `scripts/audit-domain-architecture.mjs`（检测 A/B/C 三类缺陷：来源卫生、重复 URL、PDF 误标、0 引用未说明源、先修 DAG 环路、篇幅前厚后薄、KaTeX 单美元泄漏、概念星图锚点、可折叠速通卡与代码算例覆盖）。
2. **阅读器可折叠速通卡与可选深读卡片支持（零数据库迁移）**：
   - 升级 `src/components/learning/lesson-article.tsx` 与 `src/components/learning/reading.css`，识别 `## 【10 分钟速通卡】...`、`## 【前置速通卡】...`、`## 【可选深读】...` 章节并以原生无障碍 `<details>` 卡片渲染（带清晰视觉徽章、保留 `<h2 id="chapter-N">` 兼容目录与 3D 星图深链，深浅色及手机端无溢出、支持 `prefers-reduced-motion`）。
3. **6 号领域（`ontology` 本体与语义建模）来源治理与 11 门 33 节全量重铸**：
   - 逐条实测 `HTTPS 200` 后升级 `content/sources/registry.json`：摘除高噪音 `w3c-blog-rss`、修正 `ontology-101` 来源标记、新增 W3C 1.2 活跃草案三件套（RDF 1.2 / SPARQL 1.2 / SHACL 1.2）、企业问数与语义层来源（`data.world arXiv:2311.07509`、`Spider 2.0`、`dbt MetricFlow`、`Cube`、`Ontop VKG`）、现代工程与图谱检索记忆源（`LinkML`、`SSSOM`、`LightRAG`、`Zep / Graphiti`）及 1 条精准 `OpenAlex` 高引学术流。
   - 保持现有 10 门课 / 30 节 ID 100% 兼容，新增第 10 门课 `semantic-layer-and-enterprise-qa`（《业务语义层与精准问数：本体如何解决 Text-to-SQL 与口径灾难》，3 节）；全面扩写/升级全部既有 30 节，达成 6 子方向 · 11 门课 · 33 节全真深度体系（每节 ≥ 4,200 字，消除前厚后薄，补齐破冰、折叠语法/SQL 速通卡、OWL 2 EL/QL/RL、LinkML、W3C 1.2、SSSOM、模式对齐、Ontop VKG、四代图谱检索记忆与综合收官闭环）。
4. **1 号领域（`ai-agents` AI 与 Agent）来源微调与双主线 11 门 33 节全量重铸**：
   - 逐条实测 `HTTPS 200` 后微调 `content/sources/registry.json`：合并停用重复的 `anthropic-context-engineering`（统一引用 `anthropic-context` 并保留旧 ID 兼容），为 `arxiv-cs-ro` 显式标注 `scopeNote` 暂缓原因；按模块补齐零基础直觉桥接源（3Blue1Brown / Karpathy Zero-to-Hero / fast.ai）与新一代 Agent 协议/记忆源（A2A Protocol / Agent Skills / Letta-MemGPT）。
   - 修复先修 DAG 错位：`rag-evidence-reranking` 解绑 `llm-engineering` 改为仅需 `["ai-foundations"]`；新增第 5 门课 `agent-memory-and-protocols`（《上下文工程、Agent 记忆与 MCP/A2A/Skills 生态》，3 节）；`multi-agent-orchestration-safety` 先修关联课 4/课 5；`mcp-and-llm-inference-systems` 保留旧 ID 聚焦纯推理系统层（先修 `["deep-learning"]`）；全面升级全部既有 30 节，达成路线 A（7 门课 21 节零数学门槛应用线）+ 路线 B（4 门课 12 节配可折叠数理速通卡原理线）共 11 门课 33 节全真深度体系，彻底盘活 `nist-ai-rmf`、`hf-agent-unit1` 与 OpenAlex 高引演进。

## 明确不包含

- 不新增数据库表或破坏性迁移（保持 51 表 / 16 迁移零变化；仅通过幂等 `registerSources` 同步新来源元数据）。
- 不修改 2 号（软件与数据库）及其他领域课程正文（后续将直接调用本次新建的 `domain-curriculum-architecture-audit` Skill 逐域评估、先出蓝图再实施）。
- 不冒充独立领域专家审校或真人学习收益认证，继续保留诚实出处与审核状态说明。

## 验收标准

1. **Skill 体检 0 缺陷**：运行 `audit-domain-architecture.mjs --domain ontology --strict` 与 `--domain ai-agents --strict` 全部通过（0 重复 URL、0 未说明零引用、0 模板残余、0 单美元 KaTeX 泄漏、0 星图概念断锚、0 前厚后薄超标、0 先修环路）。
2. **工程与单元校验**：`npm run typecheck` 0 错误、`npm test`（含新增双域体系与 Skill 审计测试）100% 通过。
3. **真实 Chrome 浏览器验收**：覆盖 6 号新课（语义层问数）、6 号折叠速通卡与公式渲染、1 号双主线目录与新课（Agent 记忆与 MCP/A2A/Skills）、1 号数理折叠速通卡、4 套本体与 4 套 AI 实验室正常、3D 星图节点深链跳转、深浅色与手机端视口、重开持久化与 51 表备份独立恢复；逐张目视审查截图并归档 `docs/验收报告/`。
4. **双端上线同步**：推送至 `origin/main`，同步更新本机 `http://127.0.0.1:3210` 与云端 `https://studylab.club`（含本机与云端 Neon 来源表同步）。
