import { lessonLocation } from "../curriculum/catalog";
import {
  findKnowledgePointByIdOrAlias,
  type KnowledgePoint,
} from "./knowledge-points";
import type { MasteryProjection } from "./mastery";

export type DiagnosticProbe = {
  id: string;
  kpId: string;
  question: string;
  options: {
    id: string;
    label: string;
    isCorrect: boolean;
    diagnosis: string;
  }[];
  ifWrongBridgeLessonId: string;
  ifWrongBridgeTitle: string;
};

export type GuidedCourseStep = {
  stepNumber: number;
  id: string;
  kpId: string;
  title: string;
  durationMinutes: { min: number; max: number };
  guessQuestion: string;
  primaryExternal: {
    title: string;
    sourceTypeLabel: string;
    url: string;
    locator: string;
    licenseNote: string;
  };
  alternativeBlog: {
    title: string;
    sourceTypeLabel: string;
    url: string;
    locator: string;
    whenStuck: string;
  };
  bridgeLesson: {
    lessonId: string;
    title: string;
    whenToUse: string;
  };
  handsOnTask: {
    unitId: string;
    prompt: string;
    verificationStandard: string;
  };
};

export type OutcomeSliceSpec = {
  id: string;
  title: string;
  domain: string;
  subtitle: string;
  outcomeEvidenceStatement: string;
  targetAudienceNote: string;
  requiredKpIds: string[];
  diagnosticProbes: DiagnosticProbe[];
  steps: GuidedCourseStep[];
  isCustomGenerated?: boolean;
  auditStatus?: "approved" | "pending_human_review";
  customTopic?: string;
  externalSourceUrl?: string;
  createdAt?: string;
};

export const AI_AGENT_OUTCOME_SLICE: OutcomeSliceSpec = {
  id: "outcome:ai-agent-context-engineering",
  title: "AI Agent 与上下文工程实战：从公开好课到可验证工作流",
  domain: "本体与 AI / 软件与数据库",
  subtitle:
    "不背空洞概念、不写玩具 Demo：用 4 个 30–50 分钟步骤精读权威公开课与工程规范，独立切分 Workflow 与 Agent 边界并完成证据锚定与安全校验。",
  outcomeEvidenceStatement:
    "产出一份包含「实体对齐规则、Workflow/Agent 切分表、多源上下文 Token 预算与拒答门禁、工具调用 Schema 校验」的可核查工程方案与验证记录。",
  targetAudienceNote:
    "定位：公开好课与权威工程博客默认“链接并定位到章节带学、不转载原文”；本站 142 篇自写教材作为“补课库与桥梁短讲”，仅在诊断发现缺口或某一步卡住时按需调用。",
  requiredKpIds: [
    "kp:entity-identity",
    "kp:agent-task-boundary",
    "kp:context-window-budget",
    "kp:tool-call-verification",
  ],
  diagnosticProbes: [
    {
      id: "diag:entity-identity",
      kpId: "kp:entity-identity",
      question:
        "诊断 1（实体同一性）：当 CRM 与工单系统里有两条同名同城客户记录，但缺少统一税号或绑定手机时，Agent 预处理层应当怎么做？",
      options: [
        {
          id: "a",
          label: "直接用 owl:sameAs 或主键覆盖合并为同一客户，减少重复记录",
          isCorrect: false,
          diagnosis:
            "混淆了“属性相似”与“同一实体”：一旦错误合并，两条客户的账单与权限会互相污染且难以逆转。",
        },
        {
          id: "b",
          label:
            "保留各自原始身份 ID，建立带置信度与依据的“候选关联”，在涉及写操作前要求补充强标识或人工确认",
          isCorrect: true,
          diagnosis:
            "正确：区分确定性等价与候选关联，既保留检索线索又防止不可逆的越权合并。",
        },
        {
          id: "c",
          label: "交给大模型根据上下文自由猜测是否同一个人",
          isCorrect: false,
          diagnosis: "单次 LLM 输出不能充当实体身份合并的权威依据（违反 R09/R21）。",
        },
      ],
      ifWrongBridgeLessonId: "entity-identity",
      ifWrongBridgeTitle: "补课短讲：同名不等于同一物——实体对齐与合并边界",
    },
    {
      id: "diag:agent-boundary",
      kpId: "kp:agent-task-boundary",
      question:
        "诊断 2（Workflow vs Agent）：企业报销系统要求“提取发票字段 → 核对差旅标准表 → 超过 2000 元转主管审批”，最可靠的架构是？",
      options: [
        {
          id: "a",
          label: "用一个自主 ReAct Agent 循环，让模型自己决定调哪些工具和何时转审批",
          isCorrect: false,
          diagnosis:
            "过度使用自主 Agent：报销审批顺序与金额阈值是完全确定性的合规规则，交给模型自由循环会增加延迟与漏审风险。",
        },
        {
          id: "b",
          label:
            "用确定性代码工作流（Workflow）串联流程与金额阈值判断，仅在“非标发票字段提取与事由摘要”单步受控调用模型",
          isCorrect: true,
          diagnosis:
            "正确：符合 Anthropic《Building Effective Agents》最小必要自主度原则——规则明确处用代码锁死，语义理解处用模型。",
        },
        {
          id: "c",
          label: "完全不用模型，全部手写正则表达式提取所有非标发票说明",
          isCorrect: false,
          diagnosis: "忽略了非结构化事由与多格式票据提取恰是受控模型调用的高收益区。",
        },
      ],
      ifWrongBridgeLessonId: "agent-boundary",
      ifWrongBridgeTitle: "补课短讲：什么时候用固定工作流，什么时候才让模型选步骤",
    },
    {
      id: "diag:context-grounding",
      kpId: "kp:context-window-budget",
      question:
        "诊断 3（上下文预算与拒答）：当用户提问涉及 3 份文档，而第 1 份文档长达 10 万字时，上下文组装器应如何处理？",
      options: [
        {
          id: "a",
          label: "按顺序把第 1 份文档全文塞入窗口，剩余空间塞得下多少算多少",
          isCorrect: false,
          diagnosis:
            "第 1 份长文档会耗尽整个上下文预算，导致第 2、3 份关键约束完全丢失。",
        },
        {
          id: "b",
          label:
            "按来源分桶保留配额，提取带块 ID 的相关邻段；若核心条件块缺失则显式标记遗漏并拒答猜测",
          isCorrect: true,
          diagnosis:
            "正确：兼顾多源覆盖率、段落级出处可回查与证据不足时的诚实边界。",
        },
        {
          id: "c",
          label: "让模型根据已有片段先给出一个看似完整的答案，不提示遗漏",
          isCorrect: false,
          diagnosis: "把残缺上下文包装成确定结论是生产级 Agent 最危险的幻觉来源。",
        },
      ],
      ifWrongBridgeLessonId: "public-course-agent-engineering-2",
      ifWrongBridgeTitle: "补课短讲：上下文组装、证据预算与拒答边界",
    },
  ],
  steps: [
    {
      stepNumber: 1,
      id: "step-1-entity-identity",
      kpId: "kp:entity-identity",
      title: "第 1 步：厘清数据底座——跨系统实体同一性与可逆对齐",
      durationMinutes: { min: 30, max: 45 },
      guessQuestion:
        "先猜一猜：在给 Agent 喂入多系统数据前，如果把“同名客户”直接合并成一个节点，后续哪类查询会静默算错？",
      primaryExternal: {
        title: "W3C OWL 2 Web Ontology Language Primer",
        sourceTypeLabel: "官方标准文档",
        url: "https://www.w3.org/TR/owl2-primer/",
        locator: "§4.2 Individual Equality (owl:sameAs / differentFrom)",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "W3C Data on the Web Best Practices — Persistent Identifiers",
        sourceTypeLabel: "工程实践规范",
        url: "https://www.w3.org/TR/dwbp/",
        locator: "§8.7 Persistent Identifiers & Versioning",
        whenStuck: "若觉得 OWL 符号偏抽象，改看这篇工程标识与版本保留指南",
      },
      bridgeLesson: {
        lessonId: "entity-identity",
        title: "站内补课短讲：同名不等于同一物——实体对齐与合并边界",
        whenToUse: "需要用中文合成案例快速走通“强标识 vs 弱线索”判断时打开",
      },
      handsOnTask: {
        unitId: "entity-identity",
        prompt:
          "进入「实体同一性」工作区，区分确定性合并条件与必须保留不确定性的情形，提交原答与迁移判断。",
        verificationStandard: "量规核对：明确写出强标识依据、反例后果与人工复核触发条件",
      },
    },
    {
      stepNumber: 2,
      id: "step-2-agent-boundary",
      kpId: "kp:agent-task-boundary",
      title: "第 2 步：划定控制边界——确定性 Workflow 与自主 Agent 分工",
      durationMinutes: { min: 35, max: 50 },
      guessQuestion:
        "先猜一猜：面对“意图分类 → 查库核验 → 起草回复 → 触发退款接口”四步链路，哪一步绝不能交给模型自主决定是否跳过？",
      primaryExternal: {
        title: "Anthropic Engineering: Building Effective Agents",
        sourceTypeLabel: "权威工程指南",
        url: "https://www.anthropic.com/research/building-effective-agents",
        locator: "§2 When (and when not) to use agents & §3 Workflow patterns",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "Hugging Face AI Agents Course — Unit 1",
        sourceTypeLabel: "互动公开课",
        url: "https://huggingface.co/learn/agents-course/unit1/introduction",
        locator: "Unit 1 · §1.2–§1.3 Agency Spectrum & Thought-Action-Observation",
        whenStuck: "想看图解版控制权光谱与代码示例时切换阅读",
      },
      bridgeLesson: {
        lessonId: "agent-boundary",
        title: "站内补课短讲：什么时候用固定工作流，什么时候才让模型选步骤",
        whenToUse: "在划定延迟、成本、可追责边界卡住时阅读",
      },
      handsOnTask: {
        unitId: "agent-boundary",
        prompt:
          "进入「Agent 任务边界」工作区，完成固定工作流与动态 Agent 的切分与换情境验证。",
        verificationStandard: "量规核对：按可预测性、错误代价、延迟与合规性四维给出可核查切分",
      },
    },
    {
      stepNumber: 3,
      id: "step-3-context-budget",
      kpId: "kp:context-window-budget",
      title: "第 3 步：控制上下文信噪比——多源证据预算与段落级出处锚定",
      durationMinutes: { min: 35, max: 50 },
      guessQuestion:
        "先猜一猜：为什么规定模型输出必须附带真实存在的结构块 ID（blockId），能从根源上拦截大部分编造出处？",
      primaryExternal: {
        title: "Anthropic Engineering: Contextual Retrieval & Context Engineering",
        sourceTypeLabel: "工程团队深度博客",
        url: "https://www.anthropic.com/news/contextual-retrieval",
        locator: "§1 Context rot / §2 Contextual chunking with provenance",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "Lilian Weng: LLM Powered Autonomous Agents — Memory",
        sourceTypeLabel: "专家综述博客",
        url: "https://lilianweng.github.io/posts/2023-06-23-agent/",
        locator: "§Component 2: Memory & Context Window Limits",
        whenStuck: "想从认知科学工作记忆角度理解上下文窗口瓶颈时阅读",
      },
      bridgeLesson: {
        lessonId: "public-course-agent-engineering-2",
        title: "站内补课短讲：上下文组装、证据预算与拒答边界",
        whenToUse: "需要查看多源配额分配与缺失标记示范时打开",
      },
      handsOnTask: {
        unitId: "public-course-agent-engineering-2",
        prompt:
          "阅读并进入「上下文组装与证据预算」练习，检验多文档预算分配与出处核验。",
        verificationStandard: "结构核对：保留靠后来源配额、标明遗漏块、拒绝无出处断言",
      },
    },
    {
      stepNumber: 4,
      id: "step-4-tool-verification",
      kpId: "kp:tool-call-verification",
      title: "第 4 步：守住执行出口——工具调用 Schema 强校验与安全回归评测",
      durationMinutes: { min: 40, max: 60 },
      guessQuestion:
        "先猜一猜：如果模型返回的 JSON 少了一个必填字段或试图传入跨账号 userId，错误应该在提示词里修还是在服务端校验层拦截？",
      primaryExternal: {
        title: "OpenAI Model Spec & Structured Outputs Guide",
        sourceTypeLabel: "官方规范文档",
        url: "https://model-spec.openai.com/",
        locator: "Chain of Command / Untrusted Data vs. Instructions",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "Hugging Face Agents Course — Tool Use & Verification",
        sourceTypeLabel: "公开课讲次",
        url: "https://huggingface.co/learn/agents-course/unit1/tools",
        locator: "Unit 1 · Tools & Schema Validation",
        whenStuck: "需要对照工具签名与参数校验代码模板时阅读",
      },
      bridgeLesson: {
        lessonId: "public-course-agent-engineering-3",
        title: "站内补课短讲：工具调用契约、失败回退与回归评测",
        whenToUse: "需要补齐幂等请求 ID、超时回退与越权拒止清单时打开",
      },
      handsOnTask: {
        unitId: "public-course-agent-engineering-3",
        prompt:
          "完成「工具调用与安全评测」单元练习，将完整 Agent 边界与验证方案收进我的知识。",
        verificationStandard: "自动与量规双重核对：Schema 校验、归属隔离与失败回退齐备",
      },
    },
  ],
};

/**
 * D59 / M2-13 产品切片二：量化与投资研究实战（跨领域验证：可复算数据实验 + 真实财报现金流口径核验）。
 * 直接跨领域复用 `kp:data-grain-invariant`（数据粒度与关联放大不变量），串联信息时点有效性、交易成本滑点扣减与现金流折现率配比。
 */
export const QUANT_INVEST_OUTCOME_SLICE: OutcomeSliceSpec = {
  id: "outcome:quant-investment-research",
  title: "量化与投资研究实战：从无前视偏差数据底座、交易成本扣减到现金流估值核验",
  domain: "量化与预测 / 金融与投资研究",
  subtitle:
    "不轻信纸面高夏普、不混用报表口径：用 4 个 30–50 分钟步骤结合公开课与经典论文定位带学，通过 DuckDB/Pyodide 可复算实验与财报勾稽核验产出经得起反例挑战的研究备忘录。",
  outcomeEvidenceStatement:
    "产出一份包含「表粒度防放大 SQL、Point-in-Time 披露时点切片、换手率×费率盈亏平衡复算实验、FCFF/FCFE 折现率配比核对」的可复算量化与投研证据包。",
  targetAudienceNote:
    "跨领域验证：与切片一（侧重架构切分与代码 Schema）不同，本切片以“固定数据集可复算实验（SQL/Python）+ 财务报表分子分母口径核验”为核心检验标准，并跨领域复用「数据粒度不变量」知识点。",
  requiredKpIds: [
    "kp:data-grain-invariant",
    "kp:point-in-time-validity",
    "kp:execution-cost-slippage",
    "kp:valuation-cashflow-matching",
  ],
  diagnosticProbes: [
    {
      id: "diag:quant-pit",
      kpId: "kp:point-in-time-validity",
      question:
        "诊断 1（信息时点与前视偏差）：在回测 2024 年 4 月 1 日的选股信号时，直接关联 `report_period = '2024Q1'` 的一季报净利润字段会导致什么问题？",
      options: [
        {
          id: "a",
          label: "没有任何问题，一季度在 3 月 31 日已经结束",
          isCorrect: false,
          diagnosis:
            "典型的前视偏差（Look-Ahead Bias）：一季报通常在 4 月中下旬才公开披露，4 月 1 日收盘时市场根本看不到该利润数字。",
        },
        {
          id: "b",
          label:
            "引入未来函数：必须同时按 `public_disclosure_date <= '2024-04-01'` 过滤，仅使用决策时刻已公开的财报版本",
          isCorrect: true,
          diagnosis:
            "正确：严格区分业务报告期（Reporting Period）与公开可得时点（As-of Timestamp），是回测可信的第一前提。",
        },
        {
          id: "c",
          label: "只要用调整后复权价格就能自动消除财报前视偏差",
          isCorrect: false,
          diagnosis: "价格复权仅处理分红送股，无法消除基本面特征的披露时滞。",
        },
      ],
      ifWrongBridgeLessonId: "point-in-time",
      ifWrongBridgeTitle: "补课短讲：回测当时真的能看到这份数据吗？",
    },
    {
      id: "diag:quant-cost",
      kpId: "kp:execution-cost-slippage",
      question:
        "诊断 2（交易成本与换手放大）：某策略年化毛收益 16%，每年双边成交额为本金的 120 倍，单次成交手续费+滑点合计 0.15%（15 bps），扣除成本后的净收益是？",
      options: [
        {
          id: "a",
          label: "16% - 0.15% = 15.85%，仍然大幅盈利",
          isCorrect: false,
          diagnosis:
            "混淆了“单次成交额费率”与“本金年化收益率分母”：120 倍换手会将 0.15% 放大 120 倍（120 × 0.15% = 18%）。",
        },
        {
          id: "b",
          label:
            "16% - 120 × 0.15% = -2.0%，高频换手使策略在扣费后由盈转亏",
          isCorrect: true,
          diagnosis:
            "正确：总成本占本金比例 = 成交额倍数 × 单次费率（18%），扣减后净收益为 -2.0%。",
        },
        {
          id: "c",
          label: "交易成本只影响资金曲线平滑度，不改变两个策略的优劣排序",
          isCorrect: false,
          diagnosis: "换手率不同的策略在扣除真实费率后经常发生净收益排名反转。",
        },
      ],
      ifWrongBridgeLessonId: "quant-cost",
      ifWrongBridgeTitle: "补课短讲：收益领先，扣完交易成本以后呢？",
    },
    {
      id: "diag:valuation-matching",
      kpId: "kp:valuation-cashflow-matching",
      question:
        "诊断 3（现金流与折现率配比）：当估值表分子采用“扣除债务利息与净偿债后的股东自由现金流（FCFE）”时，分母应配对哪个折现率？",
      options: [
        {
          id: "a",
          label: "加权平均资本成本（WACC），因为公司同时有债主和股东",
          isCorrect: false,
          diagnosis:
            "口径错配：FCFE 已扣除债权人现金流，若分母仍用较低的 WACC，会人为高估股权价值。",
        },
        {
          id: "b",
          label:
            "股权要求回报率（Ke），保持分子（归属股东）与分母（股东风险补偿）口径严格一致",
          isCorrect: true,
          diagnosis:
            "正确：符合 Damodaran 估值一致性原则——FCFE 配 Ke 得股权价值，FCFF 配 WACC 得企业价值。",
        },
        {
          id: "c",
          label: "无风险利率（Rf），因为现金流已经扣除了利息",
          isCorrect: false,
          diagnosis: "扣除利息不消除经营与股权风险，不能用无风险利率折现股权现金流。",
        },
      ],
      ifWrongBridgeLessonId: "valuation-cashflow",
      ifWrongBridgeTitle: "补课短讲：这张估值表究竟在算谁的现金流？",
    },
  ],
  steps: [
    {
      stepNumber: 1,
      id: "quant-step-1-grain",
      kpId: "kp:data-grain-invariant",
      title: "第 1 步：对齐表粒度（跨领域复用）——防止行情与财报 JOIN 放大分子",
      durationMinutes: { min: 30, max: 45 },
      guessQuestion:
        "先猜一猜：把日频行情表（每股每日一行）直接 JOIN 含多条分部披露的财报明细表再求组合持仓市值，为什么总市值会莫名翻倍？",
      primaryExternal: {
        title: "PostgreSQL 17 Documentation — Chapter 7: Queries & Table Expressions",
        sourceTypeLabel: "官方文档",
        url: "https://www.postgresql.org/docs/current/queries-table-expressions.html",
        locator: "§7.2.1 Joined Tables & §7.2.3 GROUP BY and HAVING Clauses",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "QuantEcon Data Hygiene: Panel Data Grain & Pre-Aggregation",
        sourceTypeLabel: "量化公开课讲义",
        url: "https://quantecon.org/lectures/",
        locator: "Data Manipulation · One-to-Many Join Traps in Financial Panels",
        whenStuck: "需要对照股票面板数据（证券×交易日）聚合算例时阅读",
      },
      bridgeLesson: {
        lessonId: "data-grain",
        title: "站内补课短讲：一行代表什么——消除 JOIN 重复汇总",
        whenToUse: "当连接多张表后发现成交额或持仓计数异常偏大时打开",
      },
      handsOnTask: {
        unitId: "data-grain",
        prompt:
          "进入「数据粒度」工作区，核对连接前后的行粒度不变量并提交预聚合修复方案。",
        verificationStandard: "固定数据集可复算核对：连接前后主键唯一下的总额守恒",
      },
    },
    {
      stepNumber: 2,
      id: "quant-step-2-pit",
      kpId: "kp:point-in-time-validity",
      title: "第 2 步：锁死信息时点——消除回测中的前视偏差与未来泄漏",
      durationMinutes: { min: 30, max: 45 },
      guessQuestion:
        "先猜一猜：如果某公司 5 月份发布了财报更正公告，在回测 4 月份调仓决策时应该用更正前还是更正后的数据？",
      primaryExternal: {
        title: "Scikit-learn / Quantitative Hygiene: TimeSeriesSplit & Leakage Prevention",
        sourceTypeLabel: "公开讲义与规范",
        url: "https://scikit-learn.org/stable/modules/cross_validation.html#time-series-split",
        locator: "§3.1.2.6 TimeSeriesSplit & Temporal Leakage Rules",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "QuantEcon Lectures: Out-of-Sample Rolling Origin Evaluation",
        sourceTypeLabel: "量化公开课讲义",
        url: "https://quantecon.org/lectures/",
        locator: "Time Series Models · Information Set Conditioning I_t",
        whenStuck: "想看滚动时间窗（Walk-Forward）图解与基线误差对比时阅读",
      },
      bridgeLesson: {
        lessonId: "point-in-time",
        title: "站内补课短讲：回测当时真的能看到这份数据吗？",
        whenToUse: "混淆报告期期末日与实际公告披露日时打开",
      },
      handsOnTask: {
        unitId: "point-in-time",
        prompt:
          "进入「信息时点」工作区，排查回测表中的未来函数并写出按当时可见版本切片的规则。",
        verificationStandard: "时点切片核对：仅使用 decision_time 之前已公开且未事后覆写的数据",
      },
    },
    {
      stepNumber: 3,
      id: "quant-step-3-cost",
      kpId: "kp:execution-cost-slippage",
      title: "第 3 步：可复算实验——用 SQL/Python 算出换手成本对净收益的反转阈值",
      durationMinutes: { min: 35, max: 50 },
      guessQuestion:
        "先猜一猜：策略 A 毛收益 14%（换手 8 倍）、策略 B 毛收益 11%（换手 2 倍），单次成本升到多少 bps 时策略 A 会输给策略 B？",
      primaryExternal: {
        title: "Perold (1988): The Implementation Shortfall — Paper vs. Realized Return",
        sourceTypeLabel: "经典论文导读",
        url: "https://en.wikipedia.org/wiki/Implementation_shortfall",
        locator: "Paper Portfolio vs. Realized Portfolio Cost Decomposition",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "QuantEcon Execution Notes: Turnover Multiplier & Net Alpha",
        sourceTypeLabel: "量化公开课讲义",
        url: "https://quantecon.org/lectures/",
        locator: "Portfolio Execution · Proportional Transaction Costs",
        whenStuck: "不确定如何把成交额费率折算回本金分母时阅读",
      },
      bridgeLesson: {
        lessonId: "quant-cost",
        title: "站内补课短讲：收益领先，扣完交易成本以后呢？（含交互算例）",
        whenToUse: "需要拉动交互滑块观察净收益反点并运行浏览器内 SQL/Python 实验时打开",
      },
      handsOnTask: {
        unitId: "quant-cost",
        prompt:
          "进入「量化成本判断」工作区，运行 DuckDB SQL / Pyodide Python 实验复算净收益并保存实验报告。",
        verificationStandard: "浏览器隔离实验（M2-03）可复算核对 + 盈亏反转条件原答",
      },
    },
    {
      stepNumber: 4,
      id: "quant-step-4-valuation",
      kpId: "kp:valuation-cashflow-matching",
      title: "第 4 步：基本面锚定——核对现金流归属对象（FCFF/FCFE）与折现率配比",
      durationMinutes: { min: 35, max: 50 },
      guessQuestion:
        "先猜一猜：当一家公司处于高负债扩张期、每年净举债剧烈波动时，用 FCFE 还是 FCFF 估值更不容易失真？",
      primaryExternal: {
        title: "Aswath Damodaran (NYU Stern): Valuation — Cash Flows & Discount Rates",
        sourceTypeLabel: "大学公开课讲义",
        url: "https://pages.stern.nyu.edu/~adamodar/New_Home_Page/littlebook.htm",
        locator: "Consistency Principle: Matching Cash Flows to Discount Rates",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "SEC Investor Guide: Beginners' Guide to Financial Statements",
        sourceTypeLabel: "监管机构公开指南",
        url: "https://www.sec.gov/oiea/investor-alerts-bulletins/ib_beginnersguide.html",
        locator: "Income Statement vs. Cash Flow Statement",
        whenStuck: "需要先理清净利润、经营现金流与自由现金流差异时阅读",
      },
      bridgeLesson: {
        lessonId: "valuation-cashflow",
        title: "站内补课短讲：这张估值表究竟在算谁的现金流？",
        whenToUse: "需要对照估值纠错表检查分子分母错配与利息税盾重复计算时打开",
      },
      handsOnTask: {
        unitId: "valuation-cashflow",
        prompt:
          "进入「现金流与折现率配比」工作区，找出估值表中的口径错配并整理为独立投研笔记。",
        verificationStandard: "量规核对：准确匹配 FCFF/WACC 与 FCFE/Ke，说明杠杆变化下的适用边界",
      },
    },
  ],
};

/**
 * D61 / M2-15 产品切片三：商业沟通与复杂销售需求核验实战（跨领域验证：开放情境冲突线索追问 + 多角色决策链地图 + 论证边界量规）。
 * 补齐讨论稿第 5 节的第四类检验方式（`simulation_rubric`），并跨领域复用 `kp:entity-identity` 与 `kp:demand-evidence-verification`。
 */
export const COMM_SALES_OUTCOME_SLICE: OutcomeSliceSpec = {
  id: "outcome:commercial-communication-sales",
  title: "商业沟通与复杂销售需求核验实战：从冲突访谈线索到可验证推进方案",
  domain: "销售与客户经营 / 表达与沟通 / 产品与用户研究",
  subtitle:
    "不把礼貌好评当预算承诺、不拿口号代替论证：用 4 个 30–50 分钟步骤结合 YC 访谈法则、哈佛多方谈判框架与图尔敏论证模型，在冲突客户线索中完成证据核验、四格角色处境地图与可验证推进方案。",
  outcomeEvidenceStatement:
    "产出一份包含「客户主体与门店/部门边界对齐、过去行为证据核验单、四角色处境与否决条件地图、剥离事实/解释/价值判断的下一步推进备忘录」的实战成果包。",
  targetAudienceNote:
    "跨领域验证：覆盖讨论稿第 5 节第四类检验方式（开放情境冲突线索追问 + 证据量规评价），串联精编会谈复盘《小林的单子》与精编逐句拆解《一段让人点头的公告》。",
  requiredKpIds: [
    "kp:entity-identity",
    "kp:demand-evidence-verification",
    "kp:stakeholder-decision-mapping",
    "kp:structured-argument-claim-boundary",
  ],
  diagnosticProbes: [
    {
      id: "diag:comm-demand-evidence",
      kpId: "kp:demand-evidence-verification",
      question:
        "诊断 1（需求证据核验）：首访结束时客户项目经理微笑着说“你们这套系统理念很先进，我们下季度应该会重点考虑”，这属于哪类信息？",
      options: [
        {
          id: "a",
          label: "明确的采购意向证据，可以在 CRM 里把赢率调到 60% 并直接发正式报价单",
          isCorrect: false,
          diagnosis:
            "把“礼貌性未来意愿”误当成采购证据：没有任何已发生的时间/资金投入，也没有暴露具体业务损失与审批约束。",
        },
        {
          id: "b",
          label:
            "仅属零成本口头态度（非需求证据）；需追问过去一个月因该问题实际发生的返工耗时、当前替代方案成本及卡住的审批条件",
          isCorrect: true,
          diagnosis:
            "正确：符合 The Mom Test 与证据核验原则——只有过去已发生的具体行为、真金白银或工时投入才构成强需求证据。",
        },
        {
          id: "c",
          label: "说明客户对价格不满意，应该立刻主动提出打八折促单",
          isCorrect: false,
          diagnosis: "在未核实真实业务痛点与决策链前盲目让价，既无法推动内部立项又会损耗信任。",
        },
      ],
      ifWrongBridgeLessonId: "demand-evidence",
      ifWrongBridgeTitle: "补课短讲：把“客户挺感兴趣”拆成可核查的证据",
    },
    {
      id: "diag:comm-stakeholder-map",
      kpId: "kp:stakeholder-decision-mapping",
      question:
        "诊断 2（多角色处境与决策链）：连锁餐饮运营总监想上线自动订货系统，但门店店长怕考核透明、IT 主管怕旧 ERP 接口崩盘，此时下一步最该做什么？",
      options: [
        {
          id: "a",
          label: "只跟运营总监保持单线联系，催他用行政命令压服门店和 IT",
          isCorrect: false,
          diagnosis:
            "忽略了日常使用方（店长）与守门人（IT）的一票否决权：评审会上只要 IT 提出接口风险且无人兜底，项目就会被搁置。",
        },
        {
          id: "b",
          label:
            "补齐四格角色处境地图（发起人/使用方/守门人/审批人），与运营总监约定由 2 家门店历史损耗数据 + IT 接口沙盒验证构成的小步共同测试",
          isCorrect: true,
          diagnosis:
            "正确：把各方怕背的锅转化为可低风险验证的具体下一步承诺，兼顾赞成票与否决票。",
        },
        {
          id: "c",
          label: "给客户发一份 80 页全功能产品白皮书，等待对方内部讨论结果",
          isCorrect: false,
          diagnosis: "没有针对各角色处境拆解异议的长文档只会石沉大海。",
        },
      ],
      ifWrongBridgeLessonId: "public-course-sales-foundations-1",
      ifWrongBridgeTitle: "补课短讲（会谈复盘）：小林的单子，为什么卡在了第二周？",
    },
    {
      id: "diag:comm-argument-boundary",
      kpId: "kp:structured-argument-claim-boundary",
      question:
        "诊断 3（事实 / 解释 / 价值判断拆解）：“本月客户投诉量下降 18%（①），说明新话术彻底解决了交付摩擦（②），因此下月应全面取消人工复核（③）”——哪一步最容易藏着致命漏洞？",
      options: [
        {
          id: "a",
          label: "只要 ① 的统计数字千真万确，② 和 ③ 就自动成立",
          isCorrect: false,
          diagnosis:
            "混淆了可核查事实（①）与归因解释（②）：如果当月订单总量本就下降了 25% 或投诉入口被折叠，投诉率其实在恶化。",
        },
        {
          id: "b",
          label:
            "从 ①（事实）跳到 ②（归因解释）再到 ③（价值判断/行动建议）缺少隐含前提核验：需先排查分母变化、渠道变更与取消人工复核的尾部风险",
          isCorrect: true,
          diagnosis:
            "正确：严格剥离事实、解释与价值判断，显影并检验中间未言明的隐含假设（Warrant）。",
        },
        {
          id: "c",
          label: "商业汇报只需要结论干脆，不需要区分事实与解释",
          isCorrect: false,
          diagnosis: "把未经验证的归因解释当成事实推进，是商业决策踩坑的主要根源。",
        },
      ],
      ifWrongBridgeLessonId: "public-course-critical-reading-1",
      ifWrongBridgeTitle: "补课短讲（逐句拆解）：一段让人点头的公告，被哪句话说服了？",
    },
  ],
  steps: [
    {
      stepNumber: 1,
      id: "comm-step-1-identity",
      kpId: "kp:entity-identity",
      title: "第 1 步：对齐客户与业务实体边界（跨领域复用）——合并线索前先分清签约主体与门店/部门粒度",
      durationMinutes: { min: 30, max: 40 },
      guessQuestion:
        "先猜一猜：当集团总部采购部与下属华东加盟子公司同时出现在访谈记录里，如果直接把两条线索合并成“同一客户预算”，会导致什么排期事故？",
      primaryExternal: {
        title: "W3C Data on the Web Best Practices — Persistent Identifiers & Entity Boundaries",
        sourceTypeLabel: "官方标准规范",
        url: "https://www.w3.org/TR/dwbp/",
        locator: "§8.7 Persistent Identifiers & Organizational Entity Disambiguation",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "W3C OWL 2 Primer — Individual Equality vs. Distinctness",
        sourceTypeLabel: "标准导读",
        url: "https://www.w3.org/TR/owl2-primer/",
        locator: "§4.2 Individual Equality (sameAs / differentFrom)",
        whenStuck: "不确定如何记录“同名集团下的不同独立核算主体”时阅读",
      },
      bridgeLesson: {
        lessonId: "entity-identity",
        title: "站内补课短讲：同名不等于同一物——实体对齐与合并边界",
        whenToUse: "当客户集团、分子公司、门店或联系人口径混杂时打开",
      },
      handsOnTask: {
        unitId: "entity-identity",
        prompt:
          "进入「实体同一性」工作区，完成跨源客户/部门记录的合并边界核对与挂起规则设计。",
        verificationStandard: "量规核对：区分集团品牌同名与独立预算/合同主体",
      },
    },
    {
      stepNumber: 2,
      id: "comm-step-2-evidence",
      kpId: "kp:demand-evidence-verification",
      title: "第 2 步：剥离口头兴趣与真实证据——在冲突访谈线索中核实过去行为与替代成本",
      durationMinutes: { min: 35, max: 50 },
      guessQuestion:
        "先猜一猜：客户业务主管说“这个问题困扰我们很久了”，而一线操作员却说“现有的 Excel 宏每天 10 分钟就能跑完”，你下一句该问谁、问什么？",
      primaryExternal: {
        title: "Y Combinator Startup Library: How to Talk to Users (The Mom Test)",
        sourceTypeLabel: "权威访谈教程",
        url: "https://www.ycombinator.com/library/6g-how-to-talk-to-users",
        locator: "Talk about their life & past specifics / Compliments are fool's gold",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "Nielsen Norman Group: User Interviews — Probing Past Behavior",
        sourceTypeLabel: "用研权威指南",
        url: "https://www.nngroup.com/articles/user-interviews/",
        locator: "Attitudinal vs. Behavioral Evidence in Discovery",
        whenStuck: "想看如何把诱导式提问改写为非诱导式行为追问时阅读",
      },
      bridgeLesson: {
        lessonId: "demand-evidence",
        title: "站内补课短讲：把“客户挺感兴趣”拆成可核查的证据",
        whenToUse: "需要对照“口头表态 vs 过去行为证据 vs 待核实假设”三栏表时打开",
      },
      handsOnTask: {
        unitId: "demand-evidence",
        prompt:
          "进入「需求证据判断」工作区，在互相冲突的客户访谈线索中筛出真证据并设计下一轮核实问题。",
        verificationStandard: "情境模拟量规：区分事实与主观预期、指出冲突点并给出非诱导追问",
      },
    },
    {
      stepNumber: 3,
      id: "comm-step-3-stakeholder",
      kpId: "kp:stakeholder-decision-mapping",
      title: "第 3 步：会谈复盘与角色地图——拆解发起人、使用方、守门人与审批人的否决条件",
      durationMinutes: { min: 35, max: 50 },
      guessQuestion:
        "先猜一猜：为什么小林第一次拜访晨湾烘焙拿到运营总监的“太好了发方案吧”，第二周却被店长和 IT 联手卡停？",
      primaryExternal: {
        title: "Harvard Program on Negotiation: Multi-Party Business Negotiations",
        sourceTypeLabel: "哈佛谈判公开讲义",
        url: "https://www.pon.harvard.edu/daily/business-negotiations/",
        locator: "Mapping Interests, Veto Players, and Coalitions in Buying Committees",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "Y Combinator Library: Enterprise Sales — Buying Roles & Next Commitments",
        sourceTypeLabel: "实战方法论指南",
        url: "https://www.ycombinator.com/library/4T-how-to-sell",
        locator: "Champion vs. Economic Buyer vs. Technical Blocker",
        whenStuck: "不确定如何设计“带时间、角色和样本数据的下一步承诺”时阅读",
      },
      bridgeLesson: {
        lessonId: "public-course-sales-foundations-1",
        title: "精编会谈复盘：小林的单子，为什么卡在了第二周？（四格角色地图 + 3Ls 阶梯）",
        whenToUse: "直接阅读站内去模板化精编会谈复盘，演练晨湾烘焙四角色处境地图与会前白板",
      },
      handsOnTask: {
        unitId: "public-course-sales-foundations-1",
        prompt:
          "阅读精编会谈复盘《小林的单子》并进入练习区，补齐四角色处境地图与可验证的下一步推进承诺。",
        verificationStandard: "多角色量规核对：覆盖使用方/IT/财务三方顾虑与具体验证动作",
      },
    },
    {
      stepNumber: 4,
      id: "comm-step-4-argument",
      kpId: "kp:structured-argument-claim-boundary",
      title: "第 4 步：逐句拆解与提案自检——剥离事实、解释与价值判断，锁死隐含假设",
      durationMinutes: { min: 30, max: 45 },
      guessQuestion:
        "先猜一猜：在向客户管理层提交的立项备忘录里，哪句话是可核查事实、哪句话是你的归因解释、哪句话背后藏着未经证实的隐含假设？",
      primaryExternal: {
        title: "Stanford Encyclopedia of Philosophy: Toulmin Argumentation Model",
        sourceTypeLabel: "斯坦福公开百科讲义",
        url: "https://plato.stanford.edu/entries/argument/",
        locator: "§2.2 Claim, Data (Grounds), Warrant (Hidden Premise), Qualifier, and Rebuttal",
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: "Purdue OWL: Logic in Argumentative Writing & Unstated Premises",
        sourceTypeLabel: "大学写作中心指南",
        url: "https://owl.purdue.edu/owl/general_writing/academic_writing/logic_in_argumentative_writing/index.html",
        locator: "Fact vs. Inference vs. Value Judgment",
        whenStuck: "需要快速对照常见因果跳跃与幸存者偏差反例时阅读",
      },
      bridgeLesson: {
        lessonId: "public-course-critical-reading-1",
        title: "精编逐句拆解：一段让人点头的公告，被哪句话说服了？（含交互式公告三色标注器）",
        whenToUse: "打开精编课动手点击「给公告上色」，直观查看事实/解释/价值判断三色剥离与 SVG 论证骨架图",
      },
      handsOnTask: {
        unitId: "public-course-critical-reading-1",
        prompt:
          "在《批判性阅读》精编课体验交互式公告上色器，进入练习区拆出隐含假设并完成商业推进备忘录自检。",
        verificationStandard: "论证边界量规：准确区分事实/解释/价值判断，标出联合支持脆弱点与反例条件",
      },
    },
  ],
};

export const OUTCOME_SLICES: readonly OutcomeSliceSpec[] = [
  AI_AGENT_OUTCOME_SLICE,
  QUANT_INVEST_OUTCOME_SLICE,
  COMM_SALES_OUTCOME_SLICE,
] as const;

export function getOutcomeSliceForUnit(unitId: string): {
  slice: OutcomeSliceSpec;
  currentStep: GuidedCourseStep | null;
  knowledgePoints: KnowledgePoint[];
} | null {
  const loc = lessonLocation(unitId);
  const domainId = loc?.course.domainId ?? "";

  const isCommOrSalesUnit =
    unitId === "demand-evidence" ||
    unitId === "sales-discovery" ||
    unitId === "research-question" ||
    unitId === "negotiation-interests" ||
    unitId.startsWith("public-course-sales-") ||
    unitId.startsWith("public-course-complex-sales-") ||
    unitId.startsWith("public-course-user-research-") ||
    unitId.startsWith("public-course-product-discovery-") ||
    unitId.startsWith("public-course-critical-reading-") ||
    unitId.startsWith("public-course-structured-communication-") ||
    domainId === "sales" ||
    domainId === "marketing" ||
    domainId === "product-research" ||
    domainId === "management" ||
    domainId === "communication" ||
    domainId === "humanities" ||
    domainId === "law" ||
    domainId === "creation";

  const isQuantOrFinanceUnit =
    unitId === "quant-cost" ||
    unitId === "point-in-time" ||
    unitId === "valuation-cashflow" ||
    unitId === "data-grain" ||
    unitId.startsWith("public-course-quant-") ||
    unitId.startsWith("public-course-valuation-") ||
    unitId.startsWith("public-course-financial-") ||
    unitId.startsWith("public-course-sql-") ||
    unitId.startsWith("public-course-analysis-") ||
    domainId === "quantitative" ||
    domainId === "finance" ||
    domainId === "economics" ||
    domainId === "data-analysis";

  const targetSlice = isCommOrSalesUnit
    ? COMM_SALES_OUTCOME_SLICE
    : isQuantOrFinanceUnit
      ? QUANT_INVEST_OUTCOME_SLICE
      : AI_AGENT_OUTCOME_SLICE;

  const step =
    targetSlice.steps.find(
      (s) =>
        s.handsOnTask.unitId === unitId ||
        s.bridgeLesson.lessonId === unitId,
    ) ?? null;
  const kps = targetSlice.requiredKpIds
    .map((id) => findKnowledgePointByIdOrAlias(id))
    .filter((k): k is KnowledgePoint => k !== null);

  return {
    slice: targetSlice,
    currentStep: step ?? targetSlice.steps[0]!,
    knowledgePoints: kps,
  };
}

export function evaluateOutcomeSliceProgress(
  masteryList: MasteryProjection[],
  slice: OutcomeSliceSpec = AI_AGENT_OUTCOME_SLICE,
): {
  totalSteps: number;
  completedSteps: number;
  independentOrHigherCount: number;
  nextRecommendedStep: GuidedCourseStep;
  overallStatusLabel: string;
} {
  const byKp = new Map(masteryList.map((m) => [m.kpId, m]));
  let completedSteps = 0;
  let independentOrHigherCount = 0;
  let nextStep: GuidedCourseStep = slice.steps[0]!;
  let foundNext = false;

  for (const step of slice.steps) {
    const m = byKp.get(step.kpId);
    if (
      m &&
      (m.band === "assisted" ||
        m.band === "independent" ||
        m.band === "transferable")
    ) {
      completedSteps++;
    }
    if (m && (m.band === "independent" || m.band === "transferable")) {
      independentOrHigherCount++;
    }
    if (
      !foundNext &&
      (!m ||
        m.band === "unseen" ||
        m.band === "exposed" ||
        m.hasActiveBlocker ||
        m.decayed)
    ) {
      nextStep = step;
      foundNext = true;
    }
  }

  const totalSteps = slice.steps.length;
  const overallStatusLabel =
    independentOrHigherCount === totalSteps
      ? `已完成全部 ${totalSteps} 步独立验证`
      : completedSteps > 0
        ? `已推进 ${completedSteps} / ${totalSteps} 步（独立完成 ${independentOrHigherCount} 步）`
        : "尚未开始，可先做 3 道诊断题定位起点";

  return {
    totalSteps,
    completedSteps,
    independentOrHigherCount,
    nextRecommendedStep: nextStep,
    overallStatusLabel,
  };
}
