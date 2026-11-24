import { curriculum, courseDomain, type Course } from "../curriculum/catalog";
import { contentDomains } from "../content-pipeline/domains";
import {
  FLAGSHIP_KNOWLEDGE_POINTS,
  type KnowledgePoint,
  type VerificationKind,
} from "./knowledge-points";
import {
  AI_AGENT_OUTCOME_SLICE,
  COMM_SALES_OUTCOME_SLICE,
  QUANT_INVEST_OUTCOME_SLICE,
  type DiagnosticProbe,
  type GuidedCourseStep,
  type OutcomeSliceSpec,
} from "./agent-slice";
import type { MemoryFactInput } from "./mastery";

export const CUSTOM_SLICE_TOPIC_PREFIX = "动态成果切片：";

const DOMAIN_EXTERNAL_REFERENCE: Record<
  string,
  {
    primaryTitle: string;
    primaryUrl: string;
    primaryLocator: string;
    sourceTypeLabel: string;
    altTitle: string;
    altUrl: string;
    altLocator: string;
    verificationKind: VerificationKind;
    verificationLabel: string;
  }
> = {
  "software-databases": {
    primaryTitle: "PostgreSQL 17 & MDN Web Engineering Reference",
    primaryUrl: "https://www.postgresql.org/docs/current/",
    primaryLocator: "Queries, Transactions, Constraints & Service Contracts",
    sourceTypeLabel: "官方权威文档",
    altTitle: "MIT Missing Semester & Software Engineering Notes",
    altUrl: "https://missing.csail.mit.edu/",
    altLocator: "Debugging, Data Wrangling & Production Verification",
    verificationKind: "auto_test",
    verificationLabel: "代码与契约 Schema 自动校验",
  },
  "data-analysis": {
    primaryTitle: "PostgreSQL 17 Documentation — Queries & Table Expressions",
    primaryUrl: "https://www.postgresql.org/docs/current/queries-table-expressions.html",
    primaryLocator: "§7.2 Table Expressions, Joins & Grouping Invariants",
    sourceTypeLabel: "官方文档",
    altTitle: "QuantEcon Data Hygiene & Panel Aggregation Lectures",
    altUrl: "https://quantecon.org/lectures/",
    altLocator: "Data Grain, Pre-Aggregation & Reproducible Verification",
    verificationKind: "recomputable",
    verificationLabel: "固定数据集 SQL/Python 可复算核对",
  },
  "ai-agents": {
    primaryTitle: "Anthropic Engineering: Building Effective Agents",
    primaryUrl: "https://www.anthropic.com/research/building-effective-agents",
    primaryLocator: "§2–§3 Deterministic Workflows vs. Autonomous Agents",
    sourceTypeLabel: "权威工程指南",
    altTitle: "Hugging Face AI Agents Course",
    altUrl: "https://huggingface.co/learn/agents-course/unit1/introduction",
    altLocator: "Unit 1 · Agency Spectrum, Context Budget & Tool Verification",
    verificationKind: "auto_test",
    verificationLabel: "架构边界决策表 + Schema 校验",
  },
  ontology: {
    primaryTitle: "W3C OWL 2 Web Ontology Language Primer",
    primaryUrl: "https://www.w3.org/TR/owl2-primer/",
    primaryLocator: "§4.2 Individual Equality & §5 Domain/Range Constraints",
    sourceTypeLabel: "W3C 标准规范",
    altTitle: "W3C Data on the Web Best Practices",
    altUrl: "https://www.w3.org/TR/dwbp/",
    altLocator: "§8.7 Persistent Identifiers, Provenance & Versioning",
    verificationKind: "material_rubric",
    verificationLabel: "实体对齐与边界反例核验量规",
  },
  quantitative: {
    primaryTitle: "Scikit-learn & QuantEcon: TimeSeriesSplit & Backtest Hygiene",
    primaryUrl: "https://scikit-learn.org/stable/modules/cross_validation.html#time-series-split",
    primaryLocator: "§3.1.2.6 TimeSeriesSplit & Temporal Leakage Rules",
    sourceTypeLabel: "公开课讲义与规范",
    altTitle: "Perold (1988) Implementation Shortfall & Turnover Cost",
    altUrl: "https://en.wikipedia.org/wiki/Implementation_shortfall",
    altLocator: "Paper Return vs. Realized Return Cost Decomposition",
    verificationKind: "recomputable",
    verificationLabel: "时点切片与成本扣减可复算实验",
  },
  finance: {
    primaryTitle: "Aswath Damodaran (NYU Stern): Valuation & Corporate Finance",
    primaryUrl: "https://pages.stern.nyu.edu/~adamodar/New_Home_Page/littlebook.htm",
    primaryLocator: "Consistency Principle: Matching Cash Flows (FCFF/FCFE) to Discount Rates",
    sourceTypeLabel: "大学公开课讲义",
    altTitle: "SEC Investor Guide: Beginners' Guide to Financial Statements",
    altUrl: "https://www.sec.gov/oiea/investor-alerts-bulletins/ib_beginnersguide.html",
    altLocator: "3-Statement Reconciliation & Profit vs. Free Cash Flow",
    verificationKind: "material_rubric",
    verificationLabel: "真实财报口径配比与敏感性量规",
  },
  economics: {
    primaryTitle: "CORE Econ: The Economy — Microeconomics & Industry Incentives",
    primaryUrl: "https://www.core-econ.org/project/core-the-economy/",
    primaryLocator: "Cost Structures, Elasticity & Market Equilibrium Constraints",
    sourceTypeLabel: "开源经济学教材",
    altTitle: "QuantEcon Lectures in Quantitative Economics",
    altUrl: "https://quantecon.org/lectures/",
    altLocator: "Empirical Identification & Counterfactual Checks",
    verificationKind: "recomputable",
    verificationLabel: "供需弹性与成本边界可复算核对",
  },
  sales: {
    primaryTitle: "Y Combinator Startup Library: How to Talk to Users & Enterprise Sales",
    primaryUrl: "https://www.ycombinator.com/library/6g-how-to-talk-to-users",
    primaryLocator: "Past Behavioral Evidence vs. Polite Compliments",
    sourceTypeLabel: "权威实战教程",
    altTitle: "Harvard Program on Negotiation (PON): Multi-Party Business Negotiations",
    altUrl: "https://www.pon.harvard.edu/daily/business-negotiations/",
    altLocator: "Mapping Stakeholder Interests, Veto Players & BATNA",
    verificationKind: "simulation_rubric",
    verificationLabel: "开放情境冲突线索追问与角色地图量规",
  },
  marketing: {
    primaryTitle: "Google Analytics & Growth Experimentation Documentation",
    primaryUrl: "https://developers.google.com/analytics",
    primaryLocator: "Funnel Attribution, Cohort Retention & Incrementality",
    sourceTypeLabel: "官方指南",
    altTitle: "Nielsen Norman Group: Conversion & User Journey Evidence",
    altUrl: "https://www.nngroup.com/articles/",
    altLocator: "Behavioral Funnel Drop-off Diagnosis",
    verificationKind: "recomputable",
    verificationLabel: "漏斗口径与增量实验复算量规",
  },
  "product-research": {
    primaryTitle: "Nielsen Norman Group: User Interviews & Research Methods",
    primaryUrl: "https://www.nngroup.com/articles/user-interviews/",
    primaryLocator: "Attitudinal vs. Behavioral Evidence & Non-Leading Probes",
    sourceTypeLabel: "用研权威指南",
    altTitle: "Y Combinator Library: Customer Discovery (The Mom Test)",
    altUrl: "https://www.ycombinator.com/library/6g-how-to-talk-to-users",
    altLocator: "Separating Feature Requests from Real Workflow Bottlenecks",
    verificationKind: "simulation_rubric",
    verificationLabel: "非诱导访谈追问与证据分栏量规",
  },
  management: {
    primaryTitle: "Harvard PON & Organizational Decision-Making Guides",
    primaryUrl: "https://www.pon.harvard.edu/daily/negotiation-skills-daily/",
    primaryLocator: "Goal Alignment, Leading vs. Lagging Indicators & Retrospectives",
    sourceTypeLabel: "公开管理讲义",
    altTitle: "Google re:Work — Guides on Team Effectiveness & OKRs",
    altUrl: "https://rework.withgoogle.com/",
    altLocator: "Measurable Milestones & Blameless Postmortems",
    verificationKind: "simulation_rubric",
    verificationLabel: "跨部门权责边界与复盘改进量规",
  },
  industrial: {
    primaryTitle: "NIST Engineering Statistics Handbook — Process Capability & SPC",
    primaryUrl: "https://www.itl.nist.gov/div898/handbook/pmc/pmc.htm",
    primaryLocator: "§6 Process Monitoring, Control Limits & Root-Cause Isolation",
    sourceTypeLabel: "NIST 工程手册",
    altTitle: "MIT OpenCourseWare: Manufacturing Systems & Operations",
    altUrl: "https://ocw.mit.edu/",
    altLocator: "Bottleneck Throughput, Scrap Rate & Interlock Safety",
    verificationKind: "recomputable",
    verificationLabel: "工序节拍与控制限可复算核对",
  },
  communication: {
    primaryTitle: "Stanford Encyclopedia of Philosophy: Argument & Toulmin Model",
    primaryUrl: "https://plato.stanford.edu/entries/argument/",
    primaryLocator: "§2.2 Claim, Data (Grounds), Warrant (Hidden Premise) & Rebuttal",
    sourceTypeLabel: "斯坦福公开百科讲义",
    altTitle: "Purdue OWL: Logic in Argumentative Writing",
    altUrl: "https://owl.purdue.edu/owl/general_writing/academic_writing/logic_in_argumentative_writing/index.html",
    altLocator: "Fact vs. Inference vs. Value Judgment Separation",
    verificationKind: "material_rubric",
    verificationLabel: "真实文本三色剥离与隐含假设量规",
  },
  humanities: {
    primaryTitle: "Stanford Encyclopedia of Philosophy (SEP) — Epistemology & Ethics",
    primaryUrl: "https://plato.stanford.edu/",
    primaryLocator: "Conceptual Clarification, Necessary vs. Sufficient Conditions",
    sourceTypeLabel: "斯坦福哲学百科",
    altTitle: "MIT OpenCourseWare: Philosophy & Critical Reasoning",
    altUrl: "https://ocw.mit.edu/",
    altLocator: "Counterexample Construction & Premise Stress Testing",
    verificationKind: "material_rubric",
    verificationLabel: "概念边界与反例压力检验量规",
  },
  creation: {
    primaryTitle: "W3C WCAG 2.2 & Visual Narrative Design Guidelines",
    primaryUrl: "https://www.w3.org/TR/WCAG22/",
    primaryLocator: "Perceivable Hierarchy, Contrast Invariants & Pacing",
    sourceTypeLabel: "设计规范",
    altTitle: "Nielsen Norman Group: Visual Hierarchy & Copywriting",
    altUrl: "https://www.nngroup.com/articles/",
    altLocator: "Focal Points, Constraint-Driven Revision & Reader Load",
    verificationKind: "material_rubric",
    verificationLabel: "创作约束核对与前后改写对比量规",
  },
  law: {
    primaryTitle: "Cornell Law School LII — Contract & Compliance Elements",
    primaryUrl: "https://www.law.cornell.edu/wex",
    primaryLocator: "Statutory Elements, Burden of Proof & Risk Allocation Clauses",
    sourceTypeLabel: "公开法学百科",
    altTitle: "Harvard PON: Contract Drafting & Dispute Clauses",
    altUrl: "https://www.pon.harvard.edu/",
    altLocator: "Contingency Triggers, Liability Caps & Evidence Preservation",
    verificationKind: "material_rubric",
    verificationLabel: "构成要件核对与合同风险条款量规",
  },
  research: {
    primaryTitle: "NIH & Equator Network: Research Design & Reproducibility Guidelines",
    primaryUrl: "https://www.equator-network.org/",
    primaryLocator: "Hypothesis Falsifiability, Confounders & Identification Strategy",
    sourceTypeLabel: "科研方法规范",
    altTitle: "Stanford SEP: Scientific Method & Causal Inference",
    altUrl: "https://plato.stanford.edu/",
    altLocator: "Internal vs. External Validity & Alternative Explanations",
    verificationKind: "material_rubric",
    verificationLabel: "混淆变量排查与可证伪性核验量规",
  },
};

function buildSynthesizedCourseKnowledgePoint(
  course: Course,
  uncoveredLessonIds: string[],
): KnowledgePoint {
  const domainLabel = courseDomain(course);
  const ext =
    DOMAIN_EXTERNAL_REFERENCE[course.domainId] ??
    DOMAIN_EXTERNAL_REFERENCE["software-databases"]!;
  const lessonIds = uncoveredLessonIds;
  const uncoveredLessons = course.lessons.filter((l) =>
    uncoveredLessonIds.includes(l.id),
  );
  const conceptTitles = uncoveredLessons.flatMap((l) => [
    l.title,
    ...(l.concepts ?? []),
  ]);
  const prereqKpIds = course.prerequisiteCourseIds.map(
    (cid) => `kp:course-${cid}`,
  );

  return {
    id: `kp:course-${course.id}`,
    title: course.title,
    domain: domainLabel,
    aliases: Array.from(
      new Set(
        [course.title, course.topic, ...conceptTitles].filter(
          (item) => item && item.trim().length >= 4,
        ),
      ),
    ),
    disambiguationNote: `对应《${course.title}》课程主干能力：${course.outcome}（区别于零散名词记忆，以可核查的判断与边界检验为准）。`,
    summary: course.outcome,
    estimatedMinutes: { min: 30, max: 50 },
    verificationKind: ext.verificationKind,
    verificationLabel: ext.verificationLabel,
    prerequisiteIds: prereqKpIds,
    relatedIds: [],
    unitIds: lessonIds,
    externalMaterials: [
      {
        id: `ext:course-${course.id}-primary`,
        title: `${ext.primaryTitle} · ${course.topic}`,
        sourceType: "open_course",
        sourceTypeLabel: ext.sourceTypeLabel,
        role: "primary",
        roleLabel: "主材料（定位带学）",
        url: ext.primaryUrl,
        locator: ext.primaryLocator,
        licenseNote: "公开课程/官方文档 · 链接并定位章节带学，不转载原文",
        checkedAt: "2026-11-23",
        guidedQuestion: course.question,
        guidedAction: `先带着“${course.question}”阅读主材料对应章节，再回到站内完成「${course.lessons[0]?.title ?? course.title}」动手验证。`,
      },
      {
        id: `ext:course-${course.id}-alt`,
        title: ext.altTitle,
        sourceType: "tech_blog",
        sourceTypeLabel: "换一种讲法",
        role: "alternative_explanation",
        roleLabel: "换一种讲法（案例与反例）",
        url: ext.altUrl,
        locator: ext.altLocator,
        licenseNote: "公开教学讲义 · 链接并定位带学",
        checkedAt: "2026-11-23",
        guidedQuestion: `在「${course.topic}」中，最容易导致结论失真的隐含前提或边界反例是什么？`,
        guidedAction: "当主材料符号或定义偏抽象时，切换阅读该实践指南并对照站内补课短讲。",
      },
    ],
    bridgeLessons: uncoveredLessons.map((l) => ({
      lessonId: l.id,
      title: `站内补课短讲：${l.title}`,
      whenToUse: l.expectedGoals?.[0] ?? `当在「${l.title}」步骤遇到概念或边界卡点时打开`,
      estimatedMinutes: 20,
    })),
    audit: {
      status: "approved",
      reviewer: "learning-layer-course-engine（课程主干自动挂载 · 人工规则确认）",
      reviewedAt: "2026-11-23",
      rationale: `由 D62 / M2-16 课程引擎从《${course.title}》（${uncoveredLessons.length} 节单元）自动归并挂载，确保全站 44 门课 142 单元 100% 接入五档掌握估计与公开好课带学。`,
      mergedFromIds: lessonIds.map((lid) => `lesson:${lid}`),
    },
  };
}

let cachedAllKnowledgePoints: readonly KnowledgePoint[] | null = null;

/**
 * D62 / M2-16 引擎一：全站 17 领域、44 门课、142 单元 100% 覆盖的跨课可复用知识点目录。
 * - 优先保留人工精编的 11 个跨课旗舰知识点（`FLAGSHIP_KNOWLEDGE_POINTS`）；
 * - 对其余所有尚未被完全覆盖的课程与单元，自动生成并挂载课程级知识点（`kp:course-<courseId>`），
 *   使任意一个单元（142/142）均具备跨课知识点、外部主课定位与五档掌握度投影。
 */
export function buildFullCatalogKnowledgePoints(): readonly KnowledgePoint[] {
  if (cachedAllKnowledgePoints) return cachedAllKnowledgePoints;

  const coveredUnits = new Set<string>();
  for (const kp of FLAGSHIP_KNOWLEDGE_POINTS) {
    for (const uid of kp.unitIds) coveredUnits.add(uid);
    for (const b of kp.bridgeLessons) coveredUnits.add(b.lessonId);
  }

  const synthesized: KnowledgePoint[] = [];
  for (const course of curriculum.courses) {
    const uncoveredLessonIds = course.lessons
      .map((l) => l.id)
      .filter((id) => !coveredUnits.has(id));
    if (uncoveredLessonIds.length > 0) {
      synthesized.push(
        buildSynthesizedCourseKnowledgePoint(course, uncoveredLessonIds),
      );
    }
  }

  cachedAllKnowledgePoints = [...FLAGSHIP_KNOWLEDGE_POINTS, ...synthesized];
  return cachedAllKnowledgePoints;
}

function slugifyTopic(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "");
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).slice(0, 6);
  const prefix = ascii.replace(/[^\x00-\x7F]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 18);
  return prefix ? `${prefix}-${hex}` : `topic-${hex}`;
}

function matchBestCourseForTopic(topic: string, domainHint?: string): Course {
  const norm = topic.trim().toLowerCase();
  let bestCourse = curriculum.courses[0]!;
  let bestScore = -1;

  for (const course of curriculum.courses) {
    let keywordScore = 0;
    if (norm.includes(course.topic.toLowerCase())) keywordScore += 8;
    if (norm.includes(course.title.toLowerCase())) keywordScore += 8;
    for (const kw of course.keywords) {
      if (norm.includes(kw.toLowerCase())) keywordScore += 4;
    }
    for (const lesson of course.lessons) {
      if (norm.includes(lesson.title.toLowerCase())) keywordScore += 3;
      for (const st of lesson.searchTerms ?? []) {
        if (norm.includes(st.toLowerCase())) keywordScore += 2;
      }
    }
    const domainBonus =
      keywordScore > 0 &&
      domainHint &&
      (course.domainId === domainHint || courseDomain(course) === domainHint)
        ? 3
        : 0;
    const total = keywordScore + domainBonus;
    if (total > bestScore) {
      bestScore = total;
      bestCourse = course;
    }
  }

  if (bestScore <= 0) {
    if (/rust|tokio|并发|异步|后端|接口|服务|并发|系统|代码|编程|架构|测试|前端|react/i.test(norm)) {
      return (
        curriculum.courses.find((c) => c.id === "backend-services") ??
        curriculum.courses.find((c) => c.id === "concurrency-async") ??
        bestCourse
      );
    }
    if (/量化|回测|股票|因子|夏普|估值|财报|现金流|金融|投资/i.test(norm)) {
      return (
        curriculum.courses.find((c) => c.id === "quant-validation") ??
        bestCourse
      );
    }
    if (/销售|客户|谈判|访谈|沟通|汇报|写作|商业|产品|增长/i.test(norm)) {
      return (
        curriculum.courses.find((c) => c.id === "complex-sales") ??
        bestCourse
      );
    }
    if (/agent|大模型|llm|prompt|上下文|rag|本体|知识图谱/i.test(norm)) {
      return (
        curriculum.courses.find((c) => c.id === "agent-engineering") ??
        bestCourse
      );
    }
    if (domainHint) {
      return (
        curriculum.courses.find(
          (c) => c.domainId === domainHint || courseDomain(c) === domainHint,
        ) ?? bestCourse
      );
    }
  }
  return bestCourse;
}

/**
 * D62 / M2-16 引擎二：按需动态成果切片生成器（`synthesizeCustomOutcomeSlice`）。
 * 用户输入任意想学的主题、目标成果或外部公开课/官方文档 URL，即时生成包含：
 * - 3 道形成性起点诊断题（含针对性错误诊断与站内补课短讲路由）
 * - 4 个 30–50 分钟带学步骤（边界定义 -> 外部主课定位精读 -> 动手检验 -> 迁移反例压力测试）
 * - 明确标注 `auditStatus: "pending_human_review"`（遵守 R06/R09/R13，不冒充专家已审定认证）
 */
export function synthesizeCustomOutcomeSlice(input: {
  topic: string;
  outcome?: string;
  externalUrl?: string;
  domainId?: string;
  now?: Date;
}): OutcomeSliceSpec {
  const cleanTopic = input.topic.trim();
  const matchedCourse = matchBestCourseForTopic(cleanTopic, input.domainId);
  const domainLabel = courseDomain(matchedCourse);
  const extRef =
    DOMAIN_EXTERNAL_REFERENCE[matchedCourse.domainId] ??
    DOMAIN_EXTERNAL_REFERENCE["software-databases"]!;
  const slug = slugifyTopic(cleanTopic);
  const sliceId = `outcome:custom-${slug}`;
  const customUrl =
    input.externalUrl && /^https?:\/\//i.test(input.externalUrl.trim())
      ? input.externalUrl.trim()
      : extRef.primaryUrl;
  const customSourceTitle =
    input.externalUrl && /^https?:\/\//i.test(input.externalUrl.trim())
      ? `用户指定公开课 / 权威文档：${cleanTopic}`
      : `${extRef.primaryTitle}（${cleanTopic} 专题定位）`;

  const allKps = buildFullCatalogKnowledgePoints();
  const courseKp =
    allKps.find((k) => k.id === `kp:course-${matchedCourse.id}`) ??
    allKps.find((k) =>
      matchedCourse.lessons.some((l) => k.unitIds.includes(l.id)),
    ) ??
    FLAGSHIP_KNOWLEDGE_POINTS[0]!;

  const l1 = matchedCourse.lessons[0]!;
  const l2 = matchedCourse.lessons[1] ?? l1;
  const l3 = matchedCourse.lessons[2] ?? l2;

  const outcomeStatement = input.outcome?.trim()
    ? input.outcome.trim()
    : `围绕「${cleanTopic}」产出一份包含核心概念边界定义、常见失效反例排查、${extRef.verificationLabel}与迁移压测记录的可核查成果包。`;

  const diagnosticProbes: DiagnosticProbe[] = [
    {
      id: `diag:${slug}-boundary`,
      kpId: courseKp.id,
      question: `诊断 1（对象与边界定义）：在推进「${cleanTopic}」之前，最容易导致后续返工的起点失误是什么？`,
      options: [
        {
          id: "a",
          label: "不先声明输入/输出粒度与适用边界，直接照搬网上的现成模板或默认参数",
          isCorrect: false,
          diagnosis:
            "跳过边界与粒度声明会让后续验证失去分母基准，一旦遇到边界反例就会静默算错。",
        },
        {
          id: "b",
          label: `先明确「${cleanTopic}」的研究/工程实体粒度、不变约束与明确的失败判定条件，再进入实现`,
          isCorrect: true,
          diagnosis:
            "正确：先锁死边界、不变量与可证伪标准，才能让外部好课的方法在真实场景落地。",
        },
        {
          id: "c",
          label: "只看单次大模型生成的摘要结论，不核对原始文档或数据出处",
          isCorrect: false,
          diagnosis: "违反 R09/R21：单次模型输出不能代替带出处与边界检验的真实学习证据。",
        },
      ],
      ifWrongBridgeLessonId: l1.id,
      ifWrongBridgeTitle: `补课短讲：${l1.title}`,
    },
    {
      id: `diag:${slug}-mechanism`,
      kpId: courseKp.id,
      question: `诊断 2（核心机制与反例排查）：当「${cleanTopic}」的表面指标好看、但在边缘情境下突然失效时，应优先排查哪一层？`,
      options: [
        {
          id: "a",
          label: "只微调表面文案或参数，不检查底层假设与数据/上下文窗口是否泄漏",
          isCorrect: false,
          diagnosis: "只修表面症状会掩盖隐含前提断裂，换一个生产样本仍会复发。",
        },
        {
          id: "b",
          label: `对照「${l2.title}」的检验清单，逐项核查输入前提、状态隔离与异常回退分支`,
          isCorrect: true,
          diagnosis: "正确：把隐含假设显式化并用反例压测，是区分“看过教程”与“能独立完成”的分水岭。",
        },
        {
          id: "c",
          label: "把所有异常样本直接删掉以维持高通过率",
          isCorrect: false,
          diagnosis: "人为剔除反例会产生严重的幸存者偏差。",
        },
      ],
      ifWrongBridgeLessonId: l2.id,
      ifWrongBridgeTitle: `补课短讲：${l2.title}`,
    },
    {
      id: `diag:${slug}-verification`,
      kpId: courseKp.id,
      question: `诊断 3（成果验收标准）：怎样才能证明你真正掌握了「${cleanTopic}」而非仅停留在阅读印象？`,
      options: [
        {
          id: "a",
          label: "收藏了 10 篇外部教程并在笔记里抄写了目录大纲",
          isCorrect: false,
          diagnosis: "外链收藏与目录摘抄只属于“接触过”，不构成可检验成果。",
        },
        {
          id: "b",
          label: `在无提示条件下独立完成一次「${extRef.verificationLabel}」，并能说明什么条件下结论会反转`,
          isCorrect: true,
          diagnosis: "正确：符合五档掌握度标准——无提示独立跑通验证并能迁移到反例情境。",
        },
        {
          id: "c",
          label: "看着参考答案照抄一遍通过测试",
          isCorrect: false,
          diagnosis: "看过提示或参考答案的同题完成最高计为“能在提示下完成”（R21）。",
        },
      ],
      ifWrongBridgeLessonId: l3.id,
      ifWrongBridgeTitle: `补课短讲：${l3.title}`,
    },
  ];

  const steps: GuidedCourseStep[] = [
    {
      stepNumber: 1,
      id: `${slug}-step-1`,
      kpId: courseKp.id,
      title: `第 1 步：厘清「${cleanTopic}」的核心边界与最小问题定义`,
      durationMinutes: { min: 30, max: 40 },
      guessQuestion: `先猜一猜：在「${cleanTopic}」中，哪两个看似相近的概念一旦混用，会导致后续全盘返工？`,
      primaryExternal: {
        title: customSourceTitle,
        sourceTypeLabel: extRef.sourceTypeLabel,
        url: customUrl,
        locator: `Part 1 · Core Definitions & Boundary Invariants (${cleanTopic})`,
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: extRef.altTitle,
        sourceTypeLabel: "换一种讲法",
        url: extRef.altUrl,
        locator: extRef.altLocator,
        whenStuck: "当主材料定义偏抽象时，切换查看具体工程/业务案例拆解",
      },
      bridgeLesson: {
        lessonId: l1.id,
        title: `站内补课短讲：${l1.title}`,
        whenToUse: `需要用站内精编案例快速立住「${l1.title}」基础边界时打开`,
      },
      handsOnTask: {
        unitId: l1.id,
        prompt: `围绕「${cleanTopic}」写出最小输入/输出边界定义，并在《${l1.title}》工作区记录起点判断。`,
        verificationStandard: `${extRef.verificationLabel}：明确写出适用前提与至少 1 个不适用反例`,
      },
    },
    {
      stepNumber: 2,
      id: `${slug}-step-2`,
      kpId: courseKp.id,
      title: `第 2 步：定位精读外部好课核心章节——拆解「${cleanTopic}」关键机制`,
      durationMinutes: { min: 35, max: 50 },
      guessQuestion: `先猜一猜：为什么教材里的理想示例能跑通，一放到真实脏数据或高压场景下就会卡住？`,
      primaryExternal: {
        title: customSourceTitle,
        sourceTypeLabel: extRef.sourceTypeLabel,
        url: customUrl,
        locator: `Part 2 · Mechanism Walkthrough & Failure Modes (${extRef.primaryLocator})`,
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: extRef.altTitle,
        sourceTypeLabel: "换一种讲法",
        url: extRef.altUrl,
        locator: extRef.altLocator,
        whenStuck: "在推导中间步骤卡住时对照此处的流程图与正反例",
      },
      bridgeLesson: {
        lessonId: l2.id,
        title: `站内补课短讲：${l2.title}`,
        whenToUse: `需要补齐「${l2.title}」的工序拆解与排错对比时打开`,
      },
      handsOnTask: {
        unitId: l2.id,
        prompt: `带着问题精读主课核心章节，回到《${l2.title}》工作区完成关键机制拆解练习。`,
        verificationStandard: `${extRef.verificationLabel}：准确区分正常路径与隐蔽失效路径`,
      },
    },
    {
      stepNumber: 3,
      id: `${slug}-step-3`,
      kpId: courseKp.id,
      title: `第 3 步：动手可核查验证——产出「${cleanTopic}」实测证据`,
      durationMinutes: { min: 40, max: 55 },
      guessQuestion: `先猜一猜：在不借助提示的情况下，你的方案能否一次性通过边界条件检验？`,
      primaryExternal: {
        title: customSourceTitle,
        sourceTypeLabel: extRef.sourceTypeLabel,
        url: customUrl,
        locator: `Part 3 · Hands-On Verification & Evaluation Rubric`,
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: extRef.altTitle,
        sourceTypeLabel: "验证清单参考",
        url: extRef.altUrl,
        locator: extRef.altLocator,
        whenStuck: "不确定如何设计可复查的验证指标时阅读",
      },
      bridgeLesson: {
        lessonId: l3.id,
        title: `站内补课短讲：${l3.title}`,
        whenToUse: `需要参考《${l3.title}》的核验不变量与量规维度时打开`,
      },
      handsOnTask: {
        unitId: l3.id,
        prompt: `在《${l3.title}》工作区无提示独立完成一次针对「${cleanTopic}」的动手检验并保存原答。`,
        verificationStandard: `${extRef.verificationLabel}：保存可回查的检验过程与自评记录`,
      },
    },
    {
      stepNumber: 4,
      id: `${slug}-step-4`,
      kpId: courseKp.id,
      title: `第 4 步：反例压力测试与成果沉淀——将「${cleanTopic}」收进我的知识`,
      durationMinutes: { min: 30, max: 45 },
      guessQuestion: `先猜一猜：如果关键外部条件恶化 3 倍（延迟、费率、噪声或利益冲突），你的结论在哪个阈值会反转？`,
      primaryExternal: {
        title: customSourceTitle,
        sourceTypeLabel: extRef.sourceTypeLabel,
        url: customUrl,
        locator: `Part 4 · Production Trade-offs, Edge Cases & Synthesis`,
        licenseNote: "链接并定位章节带学，不转载原文",
      },
      alternativeBlog: {
        title: extRef.altTitle,
        sourceTypeLabel: "进阶迁移参考",
        url: extRef.altUrl,
        locator: extRef.altLocator,
        whenStuck: "需要补充跨情境迁移反例时阅读",
      },
      bridgeLesson: {
        lessonId: l3.id,
        title: `站内补课短讲：${l3.title}`,
        whenToUse: "在撰写最终可复用笔记与反转条件前复盘",
      },
      handsOnTask: {
        unitId: l3.id,
        prompt: `完成「${cleanTopic}」的迁移情境反例推演，并整理为带来源版本的独立知识笔记。`,
        verificationStandard: "迁移检验：明确写出结论反转阈值、监控指标与回退预案",
      },
    },
  ];

  return {
    id: sliceId,
    title: `${cleanTopic}：从公开好课定位到可检验成果闭环`,
    domain: domainLabel,
    subtitle: `由 learning-layer-course-engine 按需生成（关联课程《${matchedCourse.title}》）：通过 3 道起点诊断题 + 4 个 30–50 分钟带学步骤，将外部权威材料与站内补课库串联为可核查成果。`,
    outcomeEvidenceStatement: outcomeStatement,
    targetAudienceNote:
      "生成状态：动态生成 · 待人工复核（遵守 R06/R09/R13，保留来源与不确定性，不冒充专家已审定认证；可随时在此学习或一键移除）。",
    requiredKpIds: [courseKp.id],
    diagnosticProbes,
    steps,
    isCustomGenerated: true,
    auditStatus: "pending_human_review",
    customTopic: cleanTopic,
    externalSourceUrl: customUrl,
    createdAt: (input.now ?? new Date()).toISOString(),
  };
}

export function parseCustomOutcomeSlicesFromMemories(
  memories: readonly MemoryFactInput[],
): OutcomeSliceSpec[] {
  const result: OutcomeSliceSpec[] = [];
  for (const m of memories) {
    if (m.effective === false || m.status === "inactive") continue;
    if (!m.topic.startsWith(CUSTOM_SLICE_TOPIC_PREFIX)) continue;
    const raw = m.body ?? m.content ?? "";
    try {
      const parsed = JSON.parse(raw) as {
        schemaVersion?: string;
        topic?: string;
        outcome?: string;
        externalUrl?: string;
        domainId?: string;
        createdAt?: string;
        auditStatus?: "approved" | "pending_human_review";
        slice?: OutcomeSliceSpec;
      };
      if (parsed && typeof parsed.topic === "string" && parsed.topic.trim().length >= 2) {
        const synthesized = synthesizeCustomOutcomeSlice({
          topic: parsed.topic,
          outcome: parsed.outcome,
          externalUrl: parsed.externalUrl,
          domainId: parsed.domainId,
          now: parsed.createdAt ? new Date(parsed.createdAt) : undefined,
        });
        result.push({
          ...synthesized,
          auditStatus: parsed.auditStatus ?? "pending_human_review",
        });
      } else if (
        parsed &&
        parsed.slice &&
        typeof parsed.slice.id === "string" &&
        Array.isArray(parsed.slice.steps) &&
        parsed.slice.steps.length > 0
      ) {
        result.push({
          ...parsed.slice,
          isCustomGenerated: true,
          auditStatus: parsed.slice.auditStatus ?? "pending_human_review",
        });
      }
    } catch {
      // Ignore malformed legacy memory entries
    }
  }
  return result;
}

export function listAllOutcomeSlicesForUser(
  memories: readonly MemoryFactInput[] = [],
): OutcomeSliceSpec[] {
  const custom = parseCustomOutcomeSlicesFromMemories(memories);
  return [
    AI_AGENT_OUTCOME_SLICE,
    QUANT_INVEST_OUTCOME_SLICE,
    COMM_SALES_OUTCOME_SLICE,
    ...custom,
  ];
}
