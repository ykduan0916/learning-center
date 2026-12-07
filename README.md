<div align="center">

# 学习中心（StudyLab）

**面向成年人的跨领域持续学习工作台**

将系统课程、浏览器实战实验室、开放世界「知识大陆」地图与 3D 个人知识星图、个人知识库与持续演进的权威前沿来源整合为可验证的长期学习闭环。

[![CI](https://github.com/ykduan0916/learning-center/actions/workflows/ci.yml/badge.svg)](https://github.com/ykduan0916/learning-center/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-3D%20Star%20Map-000000?logo=threedotjs&logoColor=white)

[**在线体验 (studylab.club)**](https://studylab.club) · [产品预览](#产品预览) · [核心特性](#核心特性) · [快速开始](#快速开始) · [架构与目录](#技术栈与系统架构) · [文档索引](#文档索引)

</div>

---

## 这是什么？

许多有工作与生活负担的成年人想要跨领域提升，却常卡在四个真实痛点上：

- **收藏了很多资料，却不知道从哪里开始、先后顺序是什么** → 提供带先修关系的跨领域课程目录与可自定义学习路线，明确每节的目标、前置假设与检验标准。
- **只看教程不动手，以为学会了其实不会用** → 在网页内直接嵌入可调参交互实验室与浏览器端 SQL/Python 运行环境（DuckDB-Wasm / Pyodide），边学边算边验证。
- **学完即忘，或被 AI 笼统夸“已掌握”** → 采用证据分离的开放学习者画像与遗忘曲线记忆体系，严格区分「独立完成」与「看提示/借力完成」，所有记忆可随时查看、纠正和删除。
- **前沿技术迭代快，传统教材很快过时** → 接入 449 项权威公开来源（OpenAlex 高引论文、GitHub Releases、官方规范与顶校公开课），经双闸门过滤后呈现前沿演进，由学习者对照原文自主核验并沉淀进个人知识库。

---

## 产品预览

> 以下界面截图均来自脱敏合成账号实机渲染（不含真实个人数据）。

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/assets/courses-catalog.png"><img src="docs/assets/courses-catalog.png" alt="分层课程目录" width="100%" /></a>
      <br />
      <strong>1. 分层课程目录（17 领域 · 154 门课）</strong><br />
      <sub>按核心工作技能、专业延伸与通用领域分层，支持跨领域检索与起点诊断。</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/assets/reader-lab-tutor.png"><img src="docs/assets/reader-lab-tutor.png" alt="课程阅读、交互实验室与小星助教" width="100%" /></a>
      <br />
      <strong>2. 课程阅读、交互实验室与「小星助教」</strong><br />
      <sub>正文阅读、内嵌调参实验室与右侧伴学助教联动，答疑引用明确出处且不越权读私密笔记。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/assets/star-map-3d.png"><img src="docs/assets/star-map-3d.png" alt="3D 知识星图" width="100%" /></a>
      <br />
      <strong>3. 3D 知识星图与动态权重词云</strong><br />
      <sub>基于 Three.js + d3-force-3d 呈现跨领域知识全景与先修/相关/应用关系，支持公共全景与个人积累双视图切换。</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/assets/knowledge-updates.png"><img src="docs/assets/knowledge-updates.png" alt="权威前沿知识演进" width="100%" /></a>
      <br />
      <strong>4. 权威前沿演进与学习者自主核验</strong><br />
      <sub>追踪 449 项权威源并通过规则+认知双闸门去噪，不改写经典教材底稿，支持一键核验收进「我的知识」。</sub>
    </td>
  </tr>
</table>

---

## 核心特性

### 1. 分层课程体系与 17 套浏览器实战实验室
- 覆盖 **17 个领域 · 98 个子方向（100% 有课）· 154 门课程 · 525 个学习单元**，支持 Markdown、KaTeX 数学公式渲染与原生可折叠「10 分钟速通卡 / 可选深读」分层阅读。
- 一级核心工作技能（**AI 与 Agent、软件与数据库、金融与投资研究、量化与预测、数据分析与建模、本体与语义建模**）与二级专业延伸（经济、科研、工业、法律、产品与用户研究）均已完成深度课程精编，并配套**三层阅读引导与 570 条小节级跨单元关联推荐**（按既有练习记录在前端区分未学 / 学过 / 已学完）。
- 内置 **17 套可调参交互实战实验室**（覆盖 RAG 混合召回与重排、KV Cache 显存模拟、LLM-as-a-Judge 标定、PostgreSQL 执行计划与缓存容量压测、SPARQL / SHACL / GraphRAG 本体沙盒、DCF / VaR 金融风控、PIT 量化回测与多因子中性化、A/B 实验功效与 DID 因果推断等），并打通浏览器端 **DuckDB-Wasm / Pyodide** 可复算微数据集工作区。

### 2. 个人知识库与自定义路线
- 支持自定义领域、知识点、带类型关系（先修 / 相关 / 应用）和个人学习路线，公共内容引用与个人笔记副本严格分离，平台更新不会覆盖个人记录。
- 支持将私人笔记关联至公共课程与跨课知识点，提供完整 JSON 独立导入导出与修订冲突保护。

### 3. 开放世界「知识大陆」地图与 3D 个人知识星图
- 公共默认层（`/star-map`）采用 Canvas 2D 地形制图引擎构建 11 大一二级工作技能的「3 大陆 + 1 独立海岛」开放世界知识大陆（117 门课 · 414 节 · 13 座主高塔 · 6 条跨学科概念地脉），内置常驻战争迷雾与登塔拨雾波纹、4 档滚轮渐进 LOD（群岛 → 山峰 → 课节 → 微距笔记/卡点）、领地由古旧棕褐向生机水彩复苏动画、三组互斥叠层（探索与复苏 / 插旗远征 / 概念地脉）与无障碍知识列表。
- 个人知识层（`/star-map?layer=personal`）保留基于 `Three.js` 与 `d3-force-3d` 的三维个人知识空间，并与公共地图、课程阅读页与个人知识库三端联动。

### 4. 开放学习者画像与双轨认知记忆
- 首次进入采用可跳过的轻量六维画像引导（允许保留未知，不强制填表），后续结合学习证据生成开放学习者能力看板。
- 落地带来源依据与衰减动力学的学习记忆系统，记录卡点、有效讲法与练习证据，用户可随时检视、纠正或删除任何一条记忆。

### 5. 全站随行流式 AI 助教「小星」
- 接入 OpenAI 兼容接口（如 DeepSeek），支持 SSE 逐字流式输出，覆盖全站导航领航、课程阅读伴学、练习工作区防剧透辅导与私人笔记伴学。
- 内置发送上下文透明核查面板；在私人笔记页默认不外发笔记正文，仅在用户显式勾选本次授权后才携带正文参与问答。

### 6. 权威来源治理、前沿演进与数据保全
- 支持 `HTML / RSS / Atom / arXiv API / GitHub Releases / OpenAlex` 多协议抓取，结合规则硬拦截与认知四问双闸门去噪，并支持通过 GitHub Actions 定时增量同步。
- 配套独立认证隔离的管理控制台（`/admin`），支持来源治理、用户分页管理与只读系统体检；本地与云端均支持 `pg_dump` 自动备份与临时库独立恢复校验。

---

## 技术栈与系统架构

| 层次 | 选用技术 |
|---|---|
| 前端与全栈框架 | Next.js 16 (App Router) · React 19 · TypeScript 5 · Tailwind CSS 4 |
| 地图与 3D 星图 | Canvas 2D 程序化地形与 LOD 引擎（公共知识大陆）· Three.js + d3-force-3d（个人 3D 星图） |
| 浏览器端实验运行 | `@duckdb/duckdb-wasm`（SQL 引擎）· `pyodide`（Python 运行时） |
| 富文本与数学公式 | `react-markdown` · `remark-gfm` · `remark-math` · `KaTeX` |
| 认证与数据持久层 | Better Auth（邮箱验证码注册、签名会话、独立管理登录）· PostgreSQL 17（52 表 / 17 迁移）· Zod 4 |
| AI 与语义能力 | OpenAI 兼容流式适配层（默认 DeepSeek）· 可选向量语义检索（DashScope） |
| 测试与部署 | Node Test Runner · Playwright（真实 Chrome E2E）· Docker Compose · Vercel + Neon · GitHub Actions |

```mermaid
flowchart LR
  subgraph Client["浏览器端（Next.js App Router）"]
    UI["工作台 / 课程库 / 笔记 / 更新 / 管理台"]
    Star["知识大陆地图（Canvas 2D）& 3D 个人星图（Three.js）"]
    Lab["交互实验室（DuckDB-Wasm + Pyodide）"]
    TutorUI["流式「小星助教」（SSE）"]
  end

  subgraph Server["服务端（Next.js API Routes）"]
    Auth["Better Auth（普通 / 管理员隔离会话）"]
    Domain["课程 / 路线 / 记忆画像 / 知识库服务"]
    Pipeline["权威源抓取与双闸门增量引擎"]
    TutorSvc["AI 助教与检索适配层"]
  end

  subgraph Infra["存储与外部服务"]
    PG[("PostgreSQL 17 / Neon\n52 表 · 17 迁移")]
    LLM["OpenAI 兼容模型接口"]
    Sources["449 项权威公开源\n(OpenAlex / arXiv / GitHub / 官方文档)"]
  end

  UI --> Auth
  UI --> Domain
  Star --> Domain
  Lab --> Domain
  TutorUI --> TutorSvc

  Auth --> PG
  Domain --> PG
  Pipeline --> PG
  Pipeline --> Sources
  Pipeline --> LLM
  TutorSvc --> PG
  TutorSvc --> LLM
```

---

## 快速开始

### 环境要求
- **Node.js**：推荐 `v22+`（当前开发与 CI 环境为 `v24`）
- **Docker**：Docker Desktop 或 macOS Colima（用于运行项目专用 PostgreSQL 17 容器）

### 本地开发启动（跨平台）

```bash
# 1. 克隆仓库并安装锁定依赖
git clone https://github.com/ykduan0916/learning-center.git
cd learning-center
npm ci

# 2. 初始化本地环境变量（自动生成随机密钥，不会覆盖已有 .env）
npm run local:init

# 3. 启动本地项目专用 PostgreSQL 17（仅绑定 127.0.0.1:55432）
npm run db:up

# 4. 执行数据库迁移（迁移前自动创建 pg_dump 备份）
npm run db:migrate

# 5. 构建浏览器端实验运行资产并启动开发服务
npm run runtime:build
npm run dev
```

启动后访问 `http://127.0.0.1:3210`。若需本地生产模式运行：

```bash
npm run build
npm start
```

### 环境变量说明

参考根目录模板 [.env.example](.env.example)（切勿将真实 `.env` 提交至仓库）：

| 变量 | 是否必填 | 说明 |
|---|---|---|
| `POSTGRES_USER` / `POSTGRES_DB` / `POSTGRES_PASSWORD` | 必填 | 本地 Docker PostgreSQL 配置（`npm run local:init` 自动生成） |
| `DATABASE_URL` | 必填 | PostgreSQL 连接串 |
| `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` | 必填 | Better Auth 会话密钥与站点根地址（本地默认 `http://127.0.0.1:3210`） |
| `LEARNING_TUTOR_BASE_URL` / `LEARNING_TUTOR_MODEL` / `LEARNING_TUTOR_API_KEY` | 可选 | OpenAI 兼容模型配置（如 DeepSeek），用于「小星助教」与前沿增量提炼 |
| `LEARNING_MAIL_CONFIG_JSON` | 可选 | SMTP 邮件配置 JSON，用于注册/重置密码的邮箱验证码发送 |
| `DASHSCOPE_API_KEY` | 可选 | 云端语义向量检索凭证 |
| `CLOUD_DATABASE_URL` | 可选 | 云端 Neon/Serverless PostgreSQL 连接串（用于云端同步与 GitHub Actions 定时更新） |

<details>
<summary><strong>macOS 日常安全一键启停说明（维护者模式）</strong></summary>

项目提供面向本机日常使用的安全启停包装脚本：

```bash
npm run local:open   # 核验既有项目数据库健康状态、只读核对迁移并打开 3210 入口
npm run local:stop   # 正常停止应用、等待备份收尾并安全关闭项目数据库容器
```

安全策略：日常启动仅复用已存在的项目数据库容器，若检测到容器缺失、配置差异或待执行迁移会立即停止并提示，不自动重建或清库；未访问页面连续 20 分钟后支持自动空闲停止。详见 [docs/本机运行与验收.md](docs/本机运行与验收.md)。

</details>

---

## 常用脚本与质量验证

| 命令 | 用途 |
|---|---|
| `npm run typecheck` | TypeScript 静态类型检查（`tsc --noEmit`） |
| `npm test` | 运行核心与集成单元测试（自动使用隔离临时测试库） |
| `LEARNING_E2E=1 npm run build && npm run test:e2e` | 运行真实 Chrome 端到端验收（隔离测试库 + 应用重开 + 独立备份恢复） |
| `npm run backup` | 手动生成带 SHA-256 校验与清单的 `pg_dump` 备份（保存至本地 `backups/`） |
| `npm run backup:verify -- backups/<文件>.dump` | 在临时库中验证备份可完整独立恢复（不覆盖当前库） |
| `npm run updates:sync` | 手动触发一次权威来源前沿增量抓取与双闸门过滤 |
| `npm run cloud:deploy` | 一键同步部署云端应用（Vercel） |

---

## 项目目录结构

```text
learning-center/
├── src/
│   ├── app/              # Next.js App Router 页面与 API 路由（首页、课程、星图、知识库、更新、管理台等）
│   ├── components/       # 模块化 UI 组件（侧栏外壳、实验室、星图、小星助教、知识阅读与管理台）
│   └── lib/              # 领域业务、认证鉴权、记忆演化引擎、权威源管道、实验数据集与数据库访问
├── content/
│   ├── curriculum/v1/    # 课程目录（catalog.json）、方向（tracks.json）与 525 篇结构化单元教材
│   └── sources/          # 449 项权威公开来源注册表（registry.json）
├── migrations/           # 17 份增量 PostgreSQL SQL 迁移脚本
├── scripts/              # 本地启停、迁移、备份/恢复校验、增量同步与云端部署脚本
├── tests/                # 单元/集成测试与 Playwright 真实浏览器 E2E 测试套件
├── docs/                 # 产品规格、技术方案、运行指南、展示资源（assets/）与阶段验收报告
└── .github/workflows/    # CI 检查与每周定时权威前沿增量同步工作流
```

---

## 当前状态与路线图

> 本项目坚持**代码运行、内容准确、教学有效与用户体验分别验证**，不以单次模型输出宣称专家认证或用户已掌握。

- [x] 个人账号认证、邮箱验证码注册、独立管理员安全控制台与双端部署（本机 + `studylab.club`）
- [x] 17 领域 · 98 子方向 · 154 门课 · 525 单元分层课程体系（一级核心 6/6 域与二级专业延伸 5/5 域——合计 11/11 域 414 节全部完成 D75–D86 一手源闭环重铸与升级版零缺陷 Skill 体检，0 AST 星号泄漏）
- [x] 17 套核心领域交互实战实验室 + DuckDB-Wasm / Pyodide 浏览器端复算工作区
- [x] 开放世界「知识大陆」公共地图（11 域 3 大陆 + 1 海岛 / 战争迷雾 / 4 档 LOD / 生态复苏 / 概念地脉）与 3D 个人知识星图、公共课/私人笔记三端联动
- [x] 开放学习者画像、双轨认知记忆管理与全站流式 AI 助教「小星」
- [x] 449 项权威源多协议增量引擎、双闸门治理、学习者自主核验闭环与升级版领域体系评估 Skill
- [x] 跨课程/跨领域三层阅读引导与 570 条小节级跨单元关联推荐（D87）
- [ ] 基于用户画像与初始设置智能推荐地图“出生点”
- [ ] 中枢 Agent 编排 × 事件驱动语义记忆闭环 × 智能推荐与路线动态裁剪
- [ ] 领域专家审校与外部真实学习者长期学习收益评测
- [ ] 基于用户画像的个性化来源推荐与学习者自助上传/订阅来源
- [ ] 学习驱动游戏玩法（`M4`）题材与最小闭环设计
- [ ] 复杂离线编辑合并与跨设备实时同步（`R14`）

---

## 文档索引

| 文档 | 说明 |
|---|---|
| [产品脉络](docs/产品脉络.md) | 产品定位、核心体验与业务边界 |
| [产品范围与验收](docs/产品范围与验收.md) | `R01–R23` 需求清单、阶段状态与明确排除项 |
| [开发路线与技术方案](docs/开发路线与技术方案.md) | `M0–M5` 阶段规划与技术决策 |
| [本机运行与验收](docs/本机运行与验收.md) | 环境初始化、安全启停、发信配置、备份恢复与测试命令 |
| [测试账号与数据存储](docs/测试账号与数据存储.md) | 账号归属、数据表边界、迁移与恢复规范 |
| [开发状态与交接](docs/开发状态与交接.md) | 最新阶段进展、验证证据、已上线状态与下一步计划 |
| [阶段验收报告索引](docs/验收报告/README.md) | 各阶段真实验收报告、缺陷复测与未覆盖边界 |
| [决策记录](docs/决策记录.md) | 关键产品与工程决策演变台账 |

<details>
<summary><strong>维护者与 AI 协作约定</strong></summary>

参与仓库开发、文档更新或上下文恢复前，请先阅读 [AGENTS.md](AGENTS.md)、[docs/文档治理与开发约束.md](docs/文档治理与开发约束.md) 与 [docs/开发状态与交接.md](docs/开发状态与交接.md)。日常阶段交付记录统一维护于交接文档与验收报告，本 README 仅在产品能力、架构或运行方式发生重大变化时同步更新。

</details>

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源（当前处于持续迭代与试学打磨阶段）。站内引用的公开课程、论文与官方文档版权均归原出处所有。
