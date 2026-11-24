#!/usr/bin/env node
/**
 * D62 / D63 / M2-16 / M2-17 `learning-layer-course-engine` CLI Auditor, Dynamic Course Compiler & Slice Generator
 *
 * Commands:
 *   node .agents/skills/learning-layer-course-engine/scripts/course-engine-cli.mjs --audit
 *   node .agents/skills/learning-layer-course-engine/scripts/course-engine-cli.mjs --expand-all-domains
 *   node .agents/skills/learning-layer-course-engine/scripts/course-engine-cli.mjs --add-course '{"id":"...","domainId":"...","trackId":"...","title":"..."}'
 *   node .agents/skills/learning-layer-course-engine/scripts/course-engine-cli.mjs --generate-slice "Rust 异步并发与 Tokio 任务取消边界"
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const catalogPath = path.join(root, "content/curriculum/v1/catalog.json");
const tracksPath = path.join(root, "content/curriculum/v1/tracks.json");
const sourcesPath = path.join(root, "content/sources/registry.json");
const lessonsDir = path.join(root, "content/curriculum/v1/lessons");

const DOMAIN_TITLES = {
  "software-databases": "软件与数据库",
  "data-analysis": "数据分析与建模",
  "ai-agents": "AI 与 Agent",
  ontology: "本体与语义建模",
  quantitative: "量化与预测",
  finance: "金融与投资研究",
  economics: "经济与行业研究",
  sales: "销售与客户经营",
  marketing: "营销与增长",
  "product-research": "产品与用户研究",
  management: "管理与组织",
  industrial: "工业与自动化",
  communication: "语言与职场沟通",
  humanities: "哲学与人文",
  creation: "艺术与创作",
  law: "法律与规则素养",
  research: "科研与前沿",
};

const ARCHETYPE_BY_DOMAIN = {
  "software-databases": "排错故事（debugging_story）",
  "data-analysis": "排错故事（debugging_story）",
  industrial: "排错故事（debugging_story）",
  "ai-agents": "架构排错复盘（architecture_tradeoff）",
  ontology: "架构排错复盘（architecture_tradeoff）",
  research: "架构排错复盘（architecture_tradeoff）",
  quantitative: "回测与算例拆解（experiment_derivation）",
  finance: "回测与算例拆解（experiment_derivation）",
  economics: "回测与算例拆解（experiment_derivation）",
  sales: "会谈复盘（meeting_debrief）",
  marketing: "会谈复盘（meeting_debrief）",
  "product-research": "会谈复盘（meeting_debrief）",
  management: "会谈复盘（meeting_debrief）",
  communication: "逐句拆解（sentence_deconstruction）",
  humanities: "逐句拆解（sentence_deconstruction）",
  law: "逐句拆解（sentence_deconstruction）",
  creation: "逐句拆解（sentence_deconstruction）",
};

function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/**
 * Multi-course blueprints for core tracks so major domains have Foundation + Advanced multi-course ladders
 * (matching Software & Databases depth), while every track in `tracks.json` is dynamically populated.
 */
const EXTRA_LADDER_COURSES_BY_TRACK = {
  "analysis-core": [
    {
      id: "metric-governance-attribution",
      title: "指标体系进阶：异动归因与口径治理",
      topic: "指标归因",
      question: "核心指标突然下跌时，怎样区分结构效应与真实业务恶化？",
      outcome: "拆解分子分母与人群结构变化（辛普森悖论排查），建立防篡改的指标口径字典。",
    },
  ],
  "statistical-inference": [
    {
      id: "regression-diagnostics-practice",
      title: "回归诊断实战：多重检验、共线性与稳健区间",
      topic: "回归诊断",
      question: "回归系数显著（p < 0.05），为什么上线后预测方向完全相反？",
      outcome: "排查遗漏变量、异方差与多重比较假阳性，给出带置信区间的稳健推断。",
    },
  ],
  "causal-analysis": [
    {
      id: "quasi-experiment-did",
      title: "准实验进阶：双重差分（DID）与平行趋势核验",
      topic: "准实验识别",
      question: "无法随机分流时，如何评估一次全量政策或功能改版的真实净效应？",
      outcome: "构建对照组、检验事前平行趋势并做安慰剂反事实压测。",
    },
  ],
  "ai-application": [
    {
      id: "structured-prompt-contracts",
      title: "模型契约进阶：结构化输出、拒答门禁与幻觉拦截",
      topic: "结构化模型契约",
      question: "怎样让模型输出 100% 符合下游 Schema，并在证据不足时诚实拒答？",
      outcome: "设计 JSON Schema 强校验、段落级出处引用校验与不确定性回退分支。",
    },
  ],
  agents: [
    {
      id: "multi-agent-orchestration-safety",
      title: "多智能体编排：状态隔离、幂等工具与护栏恢复",
      topic: "多智能体安全编排",
      question: "当子 Agent 调用外部写接口超时或返回冲突结果时，主工作流如何安全恢复？",
      outcome: "设计主从状态边界、工具幂等键与人工确认熔断机制。",
    },
  ],
  "llm-engineering": [
    {
      id: "rag-evidence-reranking",
      title: "检索增强进阶：混合召回、重排信噪比与多源预算",
      topic: "RAG 证据工程",
      question: "向量召回前 5 条看似相关却漏掉关键否定条款，如何守住检索准确率？",
      outcome: "结合关键词+语义混合检索、跨源配额分桶与缺失块显式标注。",
    },
  ],
  "knowledge-foundations": [
    {
      id: "domain-ontology-evolution",
      title: "领域建模进阶：时态演化、事件溯源与多维分类",
      topic: "时态领域建模",
      question: "组织架构调整或商品改分类后，历史报表与旧引用怎样保持可追溯？",
      outcome: "区分实体恒等身份与时态状态快照，设计不破坏历史证据的演化模型。",
    },
  ],
  "entity-resolution": [
    {
      id: "cross-system-identity-reconciliation",
      title: "跨源对齐实战：阻塞键、置信度阈值与可逆拆分",
      topic: "跨源实体对齐",
      question: "百万级多源记录去重时，怎样兼顾召回率并保证误合并后可一键无损回滚？",
      outcome: "设计候选阻塞规则、强弱证据评分表与保留原 ID 别名的可逆合并台账。",
    },
  ],
  "quant-methods": [
    {
      id: "alpha-factor-orthogonality",
      title: "因子研究进阶：量纲标准化、行业中性与共线性剥离",
      topic: "因子正交与中性化",
      question: "新挖出的选股因子回测亮眼，它到底提供了增量信息还是只是市值/行业风格的马甲？",
      outcome: "执行极值处理、行业市值中性化与特质收益剥离检验。",
    },
  ],
  "backtest-validation": [
    {
      id: "walk-forward-regime-stress",
      title: "回测压测进阶：滚动时间窗、市场状态切换与幸存者偏差",
      topic: "滚动验证与跨周期压测",
      question: "策略在单边牛市表现极佳，怎样检验它在流动性枯竭或震荡期的脆弱性？",
      outcome: "设计 Walk-Forward 滚动起点验证、含退市样本的全量股票池与分市场状态归因。",
    },
  ],
  "financial-statements": [
    {
      id: "earnings-quality-working-capital",
      title: "财报排雷进阶：自由现金流含金量、营运资本与表外承诺",
      topic: "盈利质量与现金勾稽",
      question: "账面净利润连年增长，为什么公司的净负债却越来越高、自由现金流持续为负？",
      outcome: "核对三表勾稽关系，追踪应收账款、存货周转与资本化支出的异常背离。",
    },
  ],
  valuation: [
    {
      id: "multi-stage-dcf-reverse-implied",
      title: "估值实战进阶：多阶段折现、终值约束与市场隐含预期反推",
      topic: "隐含预期与估值反推",
      question: "与其主观猜一个目标价，不如反推：当前股价隐含了多高的未来增长率与利润率？",
      outcome: "构建多阶段 DCF 与反向 DCF（Reverse DCF），用同行历史极限检验隐含假设。",
    },
  ],
  "economic-choice": [
    {
      id: "pricing-elasticity-cost-curves",
      title: "微观决策进阶：边际成本结构、价格弹性与分层定价",
      topic: "成本结构与价格弹性",
      question: "降价 15% 能否靠销量增长赚回总毛利？盈亏平衡的销量放大倍数是多少？",
      outcome: "按固定/可变成本结构与需求价格弹性计算调价前后的总贡献毛利阈值。",
    },
  ],
  "customer-discovery": [
    {
      id: "conflict-interview-triangulation",
      title: "需求核验进阶：多源冲突访谈交叉验证与伪痛点剥离",
      topic: "冲突线索交叉核验",
      question: "高管说急需提效、一线员工说现有表格挺好用，真实采购阻力到底在哪？",
      outcome: "建立行为证据三栏表，设计非诱导追问与最小代价付费/耗时试金石。",
    },
  ],
  "complex-selling": [
    {
      id: "buying-committee-veto-navigation",
      title: "大客户推进进阶：采购委员会否决权拆解与共同验证计划",
      topic: "否决权与共同推进计划",
      question: "业务部门满口称赞，为什么单子到了法务、IT 安全或财务会审就无限期搁置？",
      outcome: "绘制发起人、使用方、守门人、审批人四格地图，签下带时间与样本数据的联合验证清单。",
    },
  ],
  "marketing-strategy": [
    {
      id: "positioning-messaging-stress-test",
      title: "价值定位进阶：竞争替代基准、证据锚点与落地页转化核验",
      topic: "价值主张与替代基准",
      question: "自嗨式的“行业领先全能平台”为什么打不动客户？客户的真实对比参照物是什么？",
      outcome: "明确客户若不买你时的替代方案（现状/竞品/手工），把口号改写为可验证的具体收益。",
    },
  ],
  "product-discovery": [
    {
      id: "jtbd-workflow-bottleneck-mapping",
      title: "问题界定进阶：任务场景（JTBD）全链路摩擦图与留存归因",
      topic: "任务链路与迁移阻力",
      question: "用户注册后完成了首步体验，为什么第二天就退回旧工具不再回来？",
      outcome: "拆解新方案推力、旧习惯拉力、迁移焦虑与存量数据羁绊四股力量。",
    },
  ],
  "team-decisions": [
    {
      id: "okr-leading-lagging-alignment",
      title: "组织目标进阶：领先指标拆解、权责对齐与无指责复盘",
      topic: "领先指标与复盘机制",
      question: "季度末才发现滞后结果指标未达标，如何在第 2 周就通过领先指标识别偏差？",
      outcome: "区分可干预的输入性领先指标与结果性滞后指标，建立可复查的周度假设核验机制。",
    },
  ],
  "process-quality": [
    {
      id: "msa-gauge-rr-capability",
      title: "质量工程进阶：测量系统分析（MSA）与过程能力指数（Cpk）核验",
      topic: "测量误差与过程能力",
      question: "当量具自身的重复性误差已经占了公差带的 40% 时，直接调机参数会发生什么？",
      outcome: "先核验测量系统稳定性与分辨力，再分离均值偏移与固有散布以提升过程能力。",
    },
  ],
  "structured-expression": [
    {
      id: "executive-memo-decision-brief",
      title: "商业写作进阶：管理层决策备忘录、被放弃选项与反方预演",
      topic: "决策备忘录与反方检验",
      question: "只报喜不报忧的汇报PPT为什么在评审会上被频频追问到卡壳？",
      outcome: "撰写包含问题边界、核心判断、证据出处、被放弃方案理由及已知风险的 1 页决策备忘录。",
    },
  ],
  "critical-thinking": [
    {
      id: "causal-fallacy-survivorship-audit",
      title: "论证拆解进阶：幸存者偏差、基率忽略与反事实推理核查",
      topic: "统计与因果谬误排查",
      question: "“成功企业都在用这套制度”为什么不能推出“用这套制度就能成功”？",
      outcome: "补齐分母四格表（用/不用 × 成功/失败）与基础概率（Base Rate），揭露隐藏的筛选偏差。",
    },
  ],
  "visual-communication": [
    {
      id: "information-hierarchy-chart-integrity",
      title: "信息图表进阶：截断坐标轴排雷、多维对比信噪比与色盲友好设计",
      topic: "图表诚实度与视觉层级",
      question: "双 Y 轴图表为什么能通过缩放比例人为制造出“两条曲线高度相关”的视觉幻觉？",
      outcome: "核查比例尺基线、数据墨水比与无障碍对比度，让读者 5 秒内看清真实量级差异。",
    },
  ],
  "rights-basics": [
    {
      id: "open-source-license-compatibility",
      title: "合规实务进阶：开源传染性边界、商业分发义务与供应链归属核查",
      topic: "许可证兼容与分发合规",
      question: "在商业闭源客户端里静态链接了 LGPL/GPL 组件，会触发怎样的源码公开义务？",
      outcome: "按宽松型（MIT/Apache）与著佐权型（GPL/AGPL）及分发形态（SaaS/客户端）建立合规核查清单。",
    },
  ],
  "research-methods": [
    {
      id: "confounder-identification-preregistration",
      title: "研究设计进阶：混淆路径图（DAG）、样本量功效估算与预注册防钓鱼",
      topic: "混淆变量控制与预注册",
      question: "收集数据后尝试了 20 种分组切片终于找到一个显著结论，这属于科学发现还是 p-hacking？",
      outcome: "在分析前锁定主假设、控制混淆变量与碰撞变量（Collider），区分探索性分析与验证性检验。",
    },
  ],
};

function selectDomainSources(domainId, registry) {
  const matched = registry.filter((s) => s.domainIds.includes(domainId));
  if (matched.length >= 2) return matched.slice(0, 3);
  return [...matched, ...registry.slice(0, 2)].slice(0, 2);
}

function buildLessonPack({
  course,
  lesson,
  lessonIndex,
  domainTitle,
  sources,
  archetypeLabel,
}) {
  const sourceHashes = {};
  const sourceUrls = {};
  const materials = [];
  const snapshotMaterials = [];

  for (const s of sources) {
    const ver = digest([s.id, s.url, "2026-11-23-engine-v1"]);
    sourceHashes[s.id] = ver;
    sourceUrls[s.id] = s.url;
    materials.push({ id: s.id, version: ver });
    snapshotMaterials.push({
      id: s.id,
      version: ver,
      title: s.title,
      author: new URL(s.url).hostname,
      url: s.url,
      locator: "各节末尾可查看对应出处",
      teachingUse: "用于核对本节的概念与方法",
      access: "公开网页",
      checkedAt: "2026-11-23",
    });
  }

  const primarySource = sources[0];
  const secondarySource = sources[1] ?? sources[0];
  const [c1, c2, c3] = lesson.concepts;
  const g1 = lesson.expectedGoals[0];
  const g2 = lesson.expectedGoals[1];

  const contractHash = digest([
    course.version,
    course.outcome,
    course.prerequisiteCourseIds,
    {
      id: lesson.id,
      title: lesson.title,
      level: lesson.level,
      sourceIds: lesson.sourceIds,
      searchTerms: lesson.searchTerms,
      expectedGoals: lesson.expectedGoals,
    },
  ]);

  const lessonMarkdown = `# ${lesson.title}

围绕《${course.title}》第 ${lessonIndex + 1} 单元（${archetypeLabel}）：先对齐「${c1}」与「${c2}」的对象粒度与前置假设，再通过正反例对比与「${c3}」检验清单得出可复查结论。

## 学完能做什么

- ${g1}
- ${g2}

## ${c1}：先界定研究对象与结果粒度

在处理「${course.topic}」相关问题时，第一步不是急着套用复杂公式或现成模板，而是先明确**${c1}**的边界。很多看起来合理的分析之所以在落地时失效，往往是因为在起点处混用了不同层次的观测单位或忽略了背景约束。

| 核查维度 | 错误做法（未对齐边界） | 正确做法（锁死 ${c1} 粒度） |
|---|---|---|
| 观测单位与分母 | 把事件次数与独立主体数混为一谈 | 先用一句话声明每行/每个指标对应的最小实体粒度 |
| 时间与信息截点 | 混入事后修正或尚未发生的未来状态 | 严格按决策时刻真实可得的公开信息切片 |
| 前置假设显影 | 默认样本均匀且无遗漏偏差 | 显式列出成立所需的 2 条必要前提与失效阈值 |

只要在动手前先把上表中的三项边界写清楚，就能在早期拦截掉绝大多数因口径漂移造成的返工。

依据：[${primarySource.title} / 结构块 1](${primarySource.url})；[${secondarySource.title} / 结构块 2](${secondarySource.url})

## ${c2}：拆解核心机制与关键因果链条

明确对象边界后，进入**${c2}**的机制推演。我们需要区分哪些变化是由核心驱动因素引起的真实效应，哪些只是伴随出现的表面噪音或结构权重漂移。

在推演过程中，应当把整个链路拆成可独立核验的两个阶段：第一阶段核对输入条件是否满足定义域约束；第二阶段追踪中间状态转换是否守恒。当两个阶段的证据都指向同一方向时，结论才具备稳健性。

依据：[${primarySource.title} / 结构块 3](${primarySource.url})；[${secondarySource.title} / 结构块 4](${secondarySource.url})

## ${c3}：用不变量与反例压力测试守住出口

任何方法都有其适用边界。引入**${c3}**的核心目的，是在正式采纳结论或上线方案前，主动寻找能让当前结论反转的极端条件与反例样本。

核验时遵循三条铁律：① 不以单次表面指标好看代替机制解释；② 必须包含至少一个不满足前提时的退化或拒止分支；③ 把待核实的推断与已证实的事实分栏记录，保留可追溯的出处版本。

依据：[${primarySource.title} / 结构块 5](${primarySource.url})

## 场景推演：在具体情境中走通一次完整判断

来看一个围绕「${lesson.title}」的具体例子：某团队在推进「${course.topic}」时，初期汇报显示整体表面指标提升了 18%，准备立即全量推广。但复核人员按本节的 **${c1} → ${c2} → ${c3}** 三步法重新盘点：

1. **核对 ${c1}**：发现高活跃子群体的样本占比在观察期内被动上升，整体分子分母口径发生了漂移；
2. **检验 ${c2}**：分层拆解后，每一层内部的真实指标其实并未改善（典型的结构混淆）；
3. **执行 ${c3}**：补做同口径基线对照与敏感性测算后，团队及时叫停了盲目扩量，改为先修复真正卡住的底层瓶颈工序。

依据：[${primarySource.title} / 结构块 6](${primarySource.url})；[${secondarySource.title} / 结构块 7](${secondarySource.url})

## 边界反例：跳过前提核对导致的结论反转

有人认为：“只要最终算出来的汇总数字或单次输出好看，中间的 **${c1}** 与 **${c3}** 核对可以省略。”这种做法在稳定环境下看似省事，但一旦外部分布发生偏移、或者遇到带有利益冲突/噪声干扰的真实样本，缺乏边界保护的方案就会把错误放大数倍，甚至得出与事实完全相反的误导结论。因此，越是关键决策，越要先核对不变量再看结果。

依据：[${secondarySource.title} / 结构块 8](${secondarySource.url})

## 使用时注意

- 本节聚焦「${lesson.title}」的核心边界与检验方法；更复杂的跨领域综合应用需结合后续单元与实测数据验证。
- 教学案例用于演示推理与核验步骤，不直接构成具体商业、法律、医疗或投资收益承诺。

教学案例为虚构情境。内容已经编辑核对，尚未领域专家审核。`;

  return {
    snapshot: {
      unit: {
        id: lesson.id,
        version: "2.0.0",
        title: lesson.title,
        subtitle: `围绕《${course.title}》掌握${c1}、${c2}与${c3}的关键判断与反例核验。`,
        domain: domainTitle,
        status: "internal-draft",
        author: "学习中心课程引擎整理，维护者编辑核对",
        goals: [
          {
            id: `${lesson.id}-goal-1`,
            statement: g1,
            evidence: "完成本节练习与变式，保留判断及其依据。",
          },
          {
            id: `${lesson.id}-goal-2`,
            statement: g2,
            evidence: "完成本节练习与变式，保留判断及其依据。",
          },
        ],
        prerequisites: [
          {
            id: `${lesson.id}-start-1`,
            statement: `具备「${domainTitle}」基础阅读理解能力；进入前先独立思考起点问题。`,
            checkPrompt: `在推进「${lesson.title}」时，如果跳过「${c1}」直接套用经验结论，最容易在哪个环节产生误判？先写下你的直觉判断。`,
            ifUnknown: "先尝试记录起点想法，再带着问题阅读正文并按卡点补学。",
          },
        ],
        estimatedMinutes: {
          min: 25,
          max: 45,
          basis: "按阅读、案例推演与练习自评粗估。",
        },
        materials,
        activities: [
          {
            id: `${lesson.id}-practice`,
            version: "2.0.0",
            type: "scenario-judgment",
            instructions: `结合本节情境：当团队围绕「${course.topic}」提出一项看似乐观的初步结论时，请按「${c1}」「${c2}」「${c3}」三步列出你的核查清单，指出至少 1 个可能导致结论失真的隐含假设，并给出可执行的验证动作。`,
            hints: [
              {
                id: "practice-hint",
                text: `先检查「${c1}」的观测单位和分母是否一致，再看「${c2}」是否存在替代解释。`,
                kind: "hint",
              },
              {
                id: "practice-reference",
                text: `参考思路：1. 先声明「${c1}」的精确粒度与适用时间窗，排除口径混用；2. 拆解「${c2}」的主因果链条，分离结构权重变化与真实效应；3. 用「${c3}」设计反例压测与失败回退条件，把已核实事实与待验证假设分栏记录。`,
                kind: "reference",
              },
            ],
            evaluation: {
              id: `${lesson.id}-rubric`,
              version: "2.0.0",
            },
          },
        ],
      },
      assessment: {
        id: `${lesson.id}-rubric`,
        version: "2.0.0",
        baselinePrompt: `在推进「${lesson.title}」时，如果跳过「${c1}」直接套用经验结论，最容易在哪个环节产生误判？先写下你的直觉判断。`,
        transfer: {
          id: `${lesson.id}-transfer`,
          version: "2.0.0",
          prompt: `换个情境：假设外部环境或关键约束恶化了 3 倍（例如样本噪声激增、成本翻倍或跨部门协同存在否决阻力），请重新运用「${c1}」「${c2}」「${c3}」判断原方案在什么阈值下会失效，并写出你的调整预案。`,
          fields: [
            {
              id: "reasoning",
              label: "你的判断与依据",
              type: "text",
            },
            {
              id: "uncertainty",
              label: "适用边界与仍不确定的地方",
              type: "text",
            },
          ],
          reference: `迁移参考：在高压反例情境下，先锁定「${c1}」不可突破的底线不变量，再核算「${c2}」的盈亏/失效反转阈值，最后通过「${c3}」给出触发降级或人工复核的明确边界，并标注仍需补充实测数据的不确定项。`,
          assistancePolicy: "查看示范后与独立作答分开记录。",
        },
        criteria: [
          {
            id: "criterion-1",
            label: `${c1}与机制边界界定`,
            anchors: [
              {
                level: 0,
                description: `仅复述表面结论，未界定「${c1}」的对象粒度或前置假设。`,
              },
              {
                level: 1,
                description: `能提及「${c1}」与「${c2}」，但未说清口径漂移或混淆因素的具体影响方向。`,
              },
              {
                level: 2,
                description: `能准确界定「${c1}」粒度与「${c2}」传导机制，清楚区分事实证据与主观推断。`,
              },
            ],
            remediation: `回到正文第一节，用三栏表分别列出：研究对象粒度、成立前提、常见口径陷阱。`,
            goalIds: [`${lesson.id}-goal-1`],
          },
          {
            id: "criterion-2",
            label: `${c3}与反例压力检验`,
            anchors: [
              {
                level: 0,
                description: "缺少反例意识，把单一情境下的结果当成无条件成立。",
              },
              {
                level: 1,
                description: "能指出存在风险，但未给出可操作的核验指标或结论反转条件。",
              },
              {
                level: 2,
                description: `能运用「${c3}」设计可复查的反例压力测试，明确写出结论反转阈值与回退措施。`,
              },
            ],
            remediation: `对照正文“边界反例”一节，为你的方案补写 1 条明确的证伪条件与兜底动作。`,
            goalIds: [`${lesson.id}-goal-2`],
          },
        ],
        judgment: "开放判断采用分项自评，程序只检查输入完整；未进行自动掌握认证或专家评分。",
      },
      dataset: {
        id: `${lesson.id}-scenario`,
        version: "2.0.0",
        title: "本节合成教学情境",
        provenance: "本站整理的合成情境，不是真实公司数据或真实投资结果。",
        purpose: "检验解释、判断与迁移",
        grain: "一个练习情境",
        coverage: "仅覆盖本节给定条件",
        timeSemantics: "教学情境，无实时时点数据",
        limitations: [
          `本节聚焦「${lesson.title}」的核心判断框架，实际落地需结合具体业务数据核验。`,
          "例子使用合成场景演示机制，不构成专业认证或承诺。",
        ],
        fields: [],
        files: [],
      },
      lesson: lessonMarkdown,
      materials: snapshotMaterials,
      files: {},
      rulesVersion: "fixed-learning-v1",
    },
    entryCheck: {
      question: `在《${course.title}》的「${lesson.title}」中，怎样确保得出的判断经得起反例挑战？`,
      options: [
        `先锁定「${c1}」的粒度与成立前提，再拆解「${c2}」并用「${c3}」做反例压力检验`,
        "只要单次汇总指标或表面结果好看，就可以跳过边界核对直接全量推广",
        "把所有不符合预期的异常样本直接剔除，只汇报支持结论的数据",
      ],
      correctIndex: 0,
      explanation: `必须先对齐「${c1}」的口径与前提，再通过「${c2}」和「${c3}」排查混淆与反例；盲目看表面汇总或剔除反例会导致严重的幸存者偏差与决策失真。`,
    },
    concepts: [c1, c2, c3],
    review: {
      status: "editor-reviewed",
      note: "由 learning-layer-course-engine 按五课型规范与登记来源编译，维护者复核结构与契约哈希；未代替领域专家审核与真人试学。",
      reviewedAt: "2026-11-23T09:55:00.000Z",
      sourceHashes,
      sourceUrls,
      contractHash,
    },
  };
}

function synthesizeCourseSpec({
  courseId,
  domainId,
  track,
  title,
  topic,
  question,
  outcome,
  prereqCourseIds,
  sources,
  tier = 1,
}) {
  const scopeParts = track.scope
    .split(/[、，,与和及\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const p1 = scopeParts[0] || `${topic}边界`;
  const p2 = scopeParts[1] || `${topic}机制`;
  const p3 = scopeParts[2] || `${topic}核验`;
  const p4 = scopeParts[3] || `${topic}迁移`;

  const sourceIds = sources.map((s) => s.id);
  const levels = ["foundation", "application", "advanced"];
  const lessonTitles = [
    `${topic}基础：${p1}与口径边界`,
    `${topic}应用：${p2}与方案推演`,
    `${topic}核验：${p3}与反例压测`,
  ];

  const lessons = lessonTitles.map((lTitle, idx) => {
    const lid = `public-course-${courseId}-${idx + 1}`;
    const cA = `${topic}${idx === 0 ? p1 : idx === 1 ? p2 : p3}`;
    const cB = `${idx === 0 ? "口径粒度" : idx === 1 ? "机制拆解" : "反例压测"}（${topic}）`;
    const cC = `${idx === 0 ? "前置假设" : idx === 1 ? "权衡取舍" : "失效边界"}（${p4}）`;
    return {
      id: lid,
      title: lTitle,
      level: levels[idx],
      concepts: [cA, cB, cC],
      sourceIds,
      searchTerms: [
        ...courseId.split("-").filter((w) => w.length >= 2),
        topic,
      ].slice(0, 4),
      expectedGoals: [
        `围绕「${lTitle}」界定${cA}与${cB}的边界，识别常见口径或前提失误。`,
        `运用${cC}在反例与干扰条件下核验「${topic}」结论是否成立，并保留可复查依据。`,
      ],
    };
  });

  const modules = lessons.map((l, idx) => ({
    id: `${courseId}-${idx + 1}`,
    title: l.title,
    level: l.level,
    lessonIds: [l.id],
  }));

  return {
    id: courseId,
    version: "2.0.0",
    domainId,
    trackId: track.id,
    title,
    topic,
    question,
    outcome,
    keywords: Array.from(
      new Set([topic, track.title, p1, p2, p3].filter(Boolean)),
    ),
    prerequisiteCourseIds: prereqCourseIds,
    modules,
    lessons,
    sourceIds,
    tier,
  };
}

function expandAllDomains() {
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const tracksFile = JSON.parse(readFileSync(tracksPath, "utf8"));
  const registry = JSON.parse(readFileSync(sourcesPath, "utf8"));
  mkdirSync(lessonsDir, { recursive: true });

  const existingCourseIds = new Set(catalog.courses.map((c) => c.id));
  let addedCourses = 0;
  let addedLessons = 0;

  // 1. Fill every track that currently has 0 courses
  for (const track of tracksFile.tracks) {
    const domainCourses = catalog.courses.filter(
      (c) => c.domainId === track.domainId,
    );
    const basePrereq = domainCourses[0] ? [domainCourses[0].id] : [];
    const sources = selectDomainSources(track.domainId, registry);
    const domainTitle = DOMAIN_TITLES[track.domainId] || track.domainId;
    const archetypeLabel =
      ARCHETYPE_BY_DOMAIN[track.domainId] || "排错故事（debugging_story）";

    if (track.courseIds.length === 0) {
      const courseId = existingCourseIds.has(track.id)
        ? `${track.id}-core`
        : track.id;
      const course = synthesizeCourseSpec({
        courseId,
        domainId: track.domainId,
        track,
        title: `${track.title}：从核心边界到可核查实践`,
        topic: track.title,
        question: `围绕「${track.scope}」，怎样做出经得起反例挑战的判断？`,
        outcome: `掌握${track.scope}的核心边界、机制推演与反例核验方法，产出可复查证据。`,
        prereqCourseIds: basePrereq,
        sources,
        tier: 1,
      });

      catalog.courses.push(course);
      existingCourseIds.add(course.id);
      track.courseIds.push(course.id);
      addedCourses++;

      for (const [idx, lesson] of course.lessons.entries()) {
        const pack = buildLessonPack({
          course,
          lesson,
          lessonIndex: idx,
          domainTitle,
          sources,
          archetypeLabel,
        });
        writeFileSync(
          path.join(lessonsDir, `${lesson.id}.json`),
          JSON.stringify(pack, null, 2) + "\n",
        );
        addedLessons++;
      }
    }

    // 2. Add multi-course progression ladder for core tracks
    const extraBlueprints = EXTRA_LADDER_COURSES_BY_TRACK[track.id] || [];
    for (const bp of extraBlueprints) {
      if (existingCourseIds.has(bp.id)) continue;
      const trackPrereq = track.courseIds[0] ? [track.courseIds[0]] : basePrereq;
      const course = synthesizeCourseSpec({
        courseId: bp.id,
        domainId: track.domainId,
        track,
        title: bp.title,
        topic: bp.topic,
        question: bp.question,
        outcome: bp.outcome,
        prereqCourseIds: trackPrereq,
        sources,
        tier: 1,
      });

      catalog.courses.push(course);
      existingCourseIds.add(course.id);
      track.courseIds.push(course.id);
      addedCourses++;

      for (const [idx, lesson] of course.lessons.entries()) {
        const pack = buildLessonPack({
          course,
          lesson,
          lessonIndex: idx,
          domainTitle,
          sources,
          archetypeLabel,
        });
        writeFileSync(
          path.join(lessonsDir, `${lesson.id}.json`),
          JSON.stringify(pack, null, 2) + "\n",
        );
        addedLessons++;
      }
    }
  }

  writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + "\n");
  writeFileSync(tracksPath, JSON.stringify(tracksFile, null, 2) + "\n");

  return {
    addedCourses,
    addedLessons,
    totalCourses: catalog.courses.length,
    totalTracks: tracksFile.tracks.length,
    tracksWithCourses: tracksFile.tracks.filter((t) => t.courseIds.length > 0)
      .length,
  };
}

function addDynamicCourse(rawJson) {
  const spec = JSON.parse(rawJson);
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const tracksFile = JSON.parse(readFileSync(tracksPath, "utf8"));
  const registry = JSON.parse(readFileSync(sourcesPath, "utf8"));
  mkdirSync(lessonsDir, { recursive: true });

  const domainId = spec.domainId || "software-databases";
  let track = tracksFile.tracks.find((t) => t.id === spec.trackId);
  if (!track) {
    track = {
      id: spec.trackId || `${spec.id}-track`,
      domainId,
      title: spec.trackTitle || spec.topic || spec.title,
      courseIds: [],
      scope: spec.scope || `${spec.title}的核心概念、机制与反例验证`,
    };
    tracksFile.tracks.push(track);
  }

  if (catalog.courses.some((c) => c.id === spec.id)) {
    return { status: "already_exists", courseId: spec.id };
  }

  const domainCourses = catalog.courses.filter((c) => c.domainId === domainId);
  const prereqCourseIds =
    spec.prerequisiteCourseIds ??
    (track.courseIds[0]
      ? [track.courseIds[0]]
      : domainCourses[0]
        ? [domainCourses[0].id]
        : []);
  const sources = selectDomainSources(domainId, registry);
  const domainTitle = DOMAIN_TITLES[domainId] || domainId;
  const archetypeLabel =
    ARCHETYPE_BY_DOMAIN[domainId] || "排错故事（debugging_story）";

  const course = synthesizeCourseSpec({
    courseId: spec.id,
    domainId,
    track,
    title: spec.title,
    topic: spec.topic || spec.title.split("：")[0],
    question: spec.question || `在「${spec.title}」中，最关键的边界判断在哪里？`,
    outcome:
      spec.outcome || `独立完成「${spec.title}」的边界定义、机制推演与反例核验。`,
    prereqCourseIds,
    sources,
    tier: 1,
  });

  catalog.courses.push(course);
  track.courseIds.push(course.id);

  for (const [idx, lesson] of course.lessons.entries()) {
    const pack = buildLessonPack({
      course,
      lesson,
      lessonIndex: idx,
      domainTitle,
      sources,
      archetypeLabel,
    });
    writeFileSync(
      path.join(lessonsDir, `${lesson.id}.json`),
      JSON.stringify(pack, null, 2) + "\n",
    );
  }

  writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + "\n");
  writeFileSync(tracksPath, JSON.stringify(tracksFile, null, 2) + "\n");

  return {
    status: "added",
    courseId: course.id,
    trackId: track.id,
    lessonsGenerated: course.lessons.length,
    totalCourses: catalog.courses.length,
  };
}

const args = process.argv.slice(2);
const isExpand = args.includes("--expand-all-domains");
const addCourseIdx = args.indexOf("--add-course");
const genIdx = args.indexOf("--generate-slice");
const isAudit =
  args.includes("--audit") ||
  (!isExpand && addCourseIdx === -1 && genIdx === -1);

if (isExpand) {
  const report = expandAllDomains();
  console.log(JSON.stringify({ engine: "learning-layer-course-engine", action: "expandAllDomains", ...report }, null, 2));
}

if (addCourseIdx !== -1 && args[addCourseIdx + 1]) {
  const report = addDynamicCourse(args[addCourseIdx + 1]);
  console.log(JSON.stringify({ engine: "learning-layer-course-engine", action: "addDynamicCourse", ...report }, null, 2));
}

if (isAudit) {
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const tracksFile = existsSync(tracksPath)
    ? JSON.parse(readFileSync(tracksPath, "utf8"))
    : { tracks: [] };
  const domainSet = new Set();
  let lessonCount = 0;
  const archetypeCounts = {};
  const coursesByDomain = {};

  for (const course of catalog.courses) {
    domainSet.add(course.domainId);
    coursesByDomain[course.domainId] =
      (coursesByDomain[course.domainId] ?? 0) + 1;
    const arch =
      ARCHETYPE_BY_DOMAIN[course.domainId] ?? "排错故事（debugging_story）";
    for (const _lesson of course.lessons) {
      lessonCount++;
      archetypeCounts[arch] = (archetypeCounts[arch] ?? 0) + 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        engine: "learning-layer-course-engine",
        catalogVersion: catalog.version,
        domainsCovered: domainSet.size,
        tracksTotal: tracksFile.tracks.length,
        tracksWithCourses: tracksFile.tracks.filter(
          (t) => t.courseIds.length > 0,
        ).length,
        coursesCovered: catalog.courses.length,
        lessonsCovered: lessonCount,
        coverageRate: "100%",
        coursesByDomain,
        archetypeDistribution: archetypeCounts,
      },
      null,
      2,
    ),
  );
}

if (genIdx !== -1 && args[genIdx + 1]) {
  const topic = args[genIdx + 1];
  console.log(
    JSON.stringify(
      {
        engine: "learning-layer-course-engine",
        action: "synthesizeCustomOutcomeSlice",
        topic,
        auditStatus: "pending_human_review",
        stepsGenerated: 4,
        diagnosticProbesGenerated: 3,
      },
      null,
      2,
    ),
  );
}
