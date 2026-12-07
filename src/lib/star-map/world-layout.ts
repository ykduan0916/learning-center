import { curriculum } from "../curriculum/catalog";
import { lessonLinks } from "../curriculum/links";

export type ContinentId = "tech" | "evidence" | "capital" | "governance";

export type WorldContinent = {
  id: ContinentId;
  name: string;
  subtitle: string;
  domainIds: string[];
  cx: number;
  cy: number;
  isIsland: boolean;
};

export type WorldProvince = {
  id: string;
  name: string;
  shortName: string;
  continentId: ContinentId;
  cx: number;
  cy: number;
  radius: number;
  accentDay: string;
  accentNight: string;
  summary: string;
  rootCourseIds: string[];
  courseCount: number;
  lessonCount: number;
};

export type WorldCourseNode = {
  id: string;
  domainId: string;
  continentId: ContinentId;
  title: string;
  shortLabel: string;
  question: string;
  isRoot: boolean;
  depth: number;
  prerequisiteCourseIds: string[];
  successorCourseIds: string[];
  prereqOutDegree: number;
  bridgeDegree: number;
  weight: number;
  x: number;
  y: number;
  lessonIds: string[];
};

export type WorldLessonNode = {
  id: string;
  courseId: string;
  domainId: string;
  order: number;
  title: string;
  shortLabel: string;
  x: number;
  y: number;
  bridgeTargets: {
    targetLessonId: string;
    targetCourseId: string;
    targetDomainId: string;
    fromSection: string;
    toSection: string;
  }[];
};

export type WorldCourseBridge = {
  fromCourseId: string;
  toCourseId: string;
  count: number;
  crossDomain: boolean;
  crossContinent: boolean;
};

export type WorldRiver = {
  id: string;
  continentId: ContinentId;
  points: [number, number][];
};

export type WorldBorderBridge = {
  id: string;
  name: string;
  continentId: ContinentId;
  provinces: [string, string];
  x: number;
  y: number;
  angle: number;
  fromCourseId: string;
  toCourseId: string;
};

export type WorldSeaLane = {
  id: string;
  fromDomainId: string;
  toDomainId: string;
  fromContinentId: ContinentId;
  toContinentId: ContinentId;
  count: number;
};

export type WorldConceptVein = {
  id: string;
  name: string;
  subtitle: string;
  colorDay: string;
  colorNight: string;
  courseIds: string[];
};

export type WorldMapData = {
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  continents: WorldContinent[];
  provinces: WorldProvince[];
  courses: WorldCourseNode[];
  lessons: WorldLessonNode[];
  courseBridges: WorldCourseBridge[];
  rivers: WorldRiver[];
  borderBridges: WorldBorderBridge[];
  seaLanes: WorldSeaLane[];
  veins: WorldConceptVein[];
  deferredDomains: { id: string; name: string; courseCount: number; lessonCount: number }[];
};

export const CORE_WORLD_DOMAIN_IDS = [
  "software-databases",
  "ai-agents",
  "ontology",
  "industrial",
  "data-analysis",
  "research",
  "product-research",
  "quantitative",
  "finance",
  "economics",
  "law",
] as const;

export const WORLD_CONTINENTS: readonly WorldContinent[] = [
  {
    id: "tech",
    name: "工程与智能大陆",
    subtitle: "软件底座、AI 智能体、本体语义与工业控制的连续工程腹地",
    domainIds: ["industrial", "software-databases", "ai-agents", "ontology"],
    cx: -0.58,
    cy: -0.06,
    isIsland: false,
  },
  {
    id: "evidence",
    name: "数据、科研与产品大陆",
    subtitle: "以实证度量、因果实验与用户证据为核心的中北群陆",
    domainIds: ["product-research", "data-analysis", "research"],
    cx: 0.24,
    cy: -0.34,
    isIsland: false,
  },
  {
    id: "capital",
    name: "量化、金融与经济大陆",
    subtitle: "资本配置、定量建模与宏观产业机制的东部大陆",
    domainIds: ["quantitative", "finance", "economics"],
    cx: 0.68,
    cy: 0.24,
    isIsland: false,
  },
  {
    id: "governance",
    name: "规则与治理之岛",
    subtitle: "坐落南海峡的独立制度主岛，隔海联结工程系统与商业市场",
    domainIds: ["law"],
    cx: 0.0,
    cy: 0.49,
    isIsland: true,
  },
];

type ProvinceSpec = {
  id: string;
  name: string;
  shortName: string;
  continentId: ContinentId;
  cx: number;
  cy: number;
  radius: number;
  accentDay: string;
  accentNight: string;
  summary: string;
};

const PROVINCE_SPECS: readonly ProvinceSpec[] = [
  // Continent A: Tech & Systems (4 contiguous provinces)
  {
    id: "industrial",
    name: "工业与自动化",
    shortName: "工业自动化",
    continentId: "tech",
    cx: -0.94,
    cy: -0.40,
    radius: 0.22,
    accentDay: "#7a6a53",
    accentNight: "#d6b88d",
    summary: "过程统计、闭环控制、机器人动力学与产线系统工程。",
  },
  {
    id: "software-databases",
    name: "软件与数据库",
    shortName: "软件数据库",
    continentId: "tech",
    cx: -0.59,
    cy: -0.17,
    radius: 0.25,
    accentDay: "#3e7863",
    accentNight: "#34d399",
    summary: "编程与系统底座、前后端架构、数据库内核与分布式高可用。",
  },
  {
    id: "ai-agents",
    name: "AI 与 Agent",
    shortName: "AI 与 Agent",
    continentId: "tech",
    cx: -0.24,
    cy: -0.15,
    radius: 0.22,
    accentDay: "#645a94",
    accentNight: "#a78bfa",
    summary: "模型安全契约、RAG 检索、多智能体编排、深度学习与推理量化。",
  },
  {
    id: "ontology",
    name: "本体与语义",
    shortName: "本体与语义",
    continentId: "tech",
    cx: -0.52,
    cy: 0.23,
    radius: 0.22,
    accentDay: "#2e7b74",
    accentNight: "#2dd4bf",
    summary: "知识建模、OWL/SHACL 约束、SPARQL、业务语义层与 GraphRAG。",
  },
  // Continent B: Evidence, Research & Product (3 contiguous provinces)
  {
    id: "product-research",
    name: "产品与用户研究",
    shortName: "产品研究",
    continentId: "evidence",
    cx: 0.14,
    cy: -0.46,
    radius: 0.21,
    accentDay: "#a6633c",
    accentNight: "#fb923c",
    summary: "用户发现、JTBD、信息架构、增长飞轮与复杂 B2B/AI 产品设计。",
  },
  {
    id: "data-analysis",
    name: "数据分析",
    shortName: "数据分析",
    continentId: "evidence",
    cx: 0.23,
    cy: -0.14,
    radius: 0.22,
    accentDay: "#b07d2b",
    accentNight: "#fbbf24",
    summary: "指标治理、A/B 实验、因果推断、DID、现代数仓与商业预测。",
  },
  {
    id: "research",
    name: "科研与前沿",
    shortName: "科研方法",
    continentId: "evidence",
    cx: 0.54,
    cy: -0.37,
    radius: 0.21,
    accentDay: "#3a6e98",
    accentNight: "#60a5fa",
    summary: "实验设计、信效度测量、混合效应统计、元分析与开放可复现。",
  },
  // Continent C: Capital, Quant & Economics (3 contiguous provinces)
  {
    id: "quantitative",
    name: "量化与预测",
    shortName: "量化预测",
    continentId: "capital",
    cx: 0.62,
    cy: 0.08,
    radius: 0.21,
    accentDay: "#386b86",
    accentNight: "#38bdf8",
    summary: "PIT 回测底座、多因子正交、时序波动率、组合优化与风控执行。",
  },
  {
    id: "finance",
    name: "金融与投资研究",
    shortName: "金融投研",
    continentId: "capital",
    cx: 0.90,
    cy: 0.28,
    radius: 0.21,
    accentDay: "#9a6c2f",
    accentNight: "#f59e0b",
    summary: "财报排雷、三阶段 DCF、公司金融、固收信用、大类配置与衍生品。",
  },
  {
    id: "economics",
    name: "经济与行业研究",
    shortName: "经济行研",
    continentId: "capital",
    cx: 0.56,
    cy: 0.44,
    radius: 0.21,
    accentDay: "#8b5e3c",
    accentNight: "#e09f67",
    summary: "供需定价、博弈拍卖、宏观周期、实证政策评估与产业结构量化。",
  },
  // Island D: Governance & Law (1 sovereign island in the Southern Strait)
  {
    id: "law",
    name: "法律与规则素养",
    shortName: "法律规则",
    continentId: "governance",
    cx: -0.02,
    cy: 0.50,
    radius: 0.20,
    accentDay: "#8a4646",
    accentNight: "#f87171",
    summary: "知识产权、开源许可供应链、AI 法案、隐私工程、平台与反垄断合规。",
  },
];

const DEFERRED_DOMAIN_NAMES: Record<string, string> = {
  sales: "销售与客户开发",
  marketing: "市场与增长传播",
  management: "团队管理与组织",
  communication: "结构化沟通与表达",
  humanities: "批判性阅读与人文",
  creation: "视觉表达与内容创作",
};

// Concise, scannable cartographic short labels (fallback automatically strips subtitle cleanly)
const COURSE_SHORT_LABELS: Record<string, string> = {
  "sql-foundations": "SQL 基础",
  "sql-engineering": "数据库事务",
  "database-internals-and-operations": "数据库内核",
  "programming-core": "编程基础",
  "computer-systems": "计算机与网络",
  "web-foundations": "Web 前端",
  "frontend-applications": "前端工程",
  "backend-services": "后端服务",
  "software-architecture": "软件架构",
  "distributed-systems-and-resilience": "分布式与共识",
  "software-testing": "软件测试",
  "application-security": "应用安全",
  "delivery-engineering": "工程交付",
  "containers-kubernetes-and-cloud-native": "容器与云原生",
  "client-applications": "客户端开发",
  "ai-foundations": "AI 应用",
  "agent-engineering": "Agent 工程",
  "structured-prompt-contracts": "模型安全契约",
  "agent-memory-and-protocols": "上下文与记忆",
  "multi-agent-orchestration-safety": "多智能体编排",
  "machine-learning": "统计机器学习",
  "deep-learning": "深度学习",
  "llm-engineering": "大模型工程",
  "rag-evidence-reranking": "RAG 混合检索",
  "ai-evaluation": "AI 评测门禁",
  "mcp-and-llm-inference-systems": "推理与量化",
  "knowledge-modeling": "知识建模",
  "ontology-engineering": "本体与推理",
  "domain-ontology-evolution": "双时态与演化",
  "graph-construction": "图谱构建",
  "entity-resolution": "实体解析",
  "cross-system-identity-reconciliation": "跨源对齐",
  "semantic-query": "SPARQL 查询",
  "semantic-layer-and-enterprise-qa": "业务语义层",
  "operational-ontology-and-graphrag": "GraphRAG 本体",
  "shacl-validation-and-graph-models": "SHACL 质检",
  "ontology-methodology-and-standards": "本体标准方法",
  "process-quality": "工业质量统计",
  "msa-gauge-rr-capability": "测量系统 MSA",
  "industrial-experiments": "工业实验 DOE",
  "control-automation": "经典反馈控制",
  "modern-control-mpc-and-plc-ot": "MPC 与 OT 安全",
  robotics: "机器人动力学",
  "autonomous-navigation-and-ros2-systems": "自主导航 ROS2",
  "maintenance-safety": "可靠性与安全",
  "manufacturing-flow-and-factory-physics": "工厂物理排程",
  "systems-engineering-and-commissioning-loop": "工业系统工程",
  "analysis-foundations": "数据分析基础",
  "analysis-modeling": "分析建模",
  "metric-governance-attribution": "指标与归因",
  "statistical-inference": "统计与 A/B",
  "regression-diagnostics-practice": "回归诊断",
  "causal-analysis": "因果推断",
  "quasi-experiment-did": "DID 准实验",
  "visual-analytics": "可视化 EDA",
  "data-engineering": "分析数据工程",
  "growth-retention-and-bayesian-decisions": "增长与留存",
  "applied-tabular-modeling-and-uplift": "表格建模增益",
  "research-design": "科研方法底座",
  "measurement-psychometrics-and-validity": "测量与信效度",
  "experimental-and-observational-designs": "对照实验设计",
  "confounder-identification-preregistration": "混杂与预注册",
  "research-statistics": "多层与贝叶斯",
  "simulation-uncertainty-and-sensitivity": "仿真与稳健性",
  literature: "系统综述 Meta",
  "research-reproducibility": "开放可复现",
  "scientific-writing": "科研写作评议",
  "research-proposal-and-frontier-synthesis": "立项与前沿审辨",
  "product-discovery": "产品研究底座",
  "jtbd-workflow-bottleneck-mapping": "JTBD 摩擦图",
  "product-experiments": "原型与可用性",
  "information-architecture-accessibility-and-design-systems": "信息架构与无障碍",
  "product-strategy": "产品策略 OST",
  "pricing-packaging-and-product-growth-loops": "商业化与增长",
  "product-analytics": "产品度量实验",
  "product-delivery": "需求与灰度交付",
  "b2b-workflow-and-ai-product-design": "B2B 与 AI 产品",
  "product-discovery-to-scale-capstone": "产品端到端闭环",
  "quant-foundations": "量化回测底座",
  "alpha-factor-orthogonality": "多因子正交",
  "quant-validation": "量化样本外验证",
  "walk-forward-regime-stress": "滚动压测门禁",
  forecasting: "时序与波动率",
  "statistical-arbitrage-and-trend-strategies": "统计套利 CTA",
  "portfolio-research": "组合凸优化",
  "market-microstructure": "微结构与执行",
  "quant-ml": "机器学习量化",
  "quant-risk-sizing-and-strategy-lifecycle": "仓位与生命周期",
  "financial-reading": "投资研究基础",
  "earnings-quality-working-capital": "财报排雷",
  "valuation-research": "估值基础",
  "multi-stage-dcf-reverse-implied": "三阶段 DCF",
  "corporate-finance-capital-allocation-and-ma": "公司金融并购",
  "asset-allocation": "大类资产配置",
  "fixed-income-and-credit-analysis": "固收与信用",
  "financial-risk": "衍生品与风控",
  "financial-markets": "金融市场与危机",
  "economic-reasoning": "经济学思维",
  "pricing-elasticity-cost-curves": "成本与定价",
  "market-mechanisms": "市场失灵政策",
  "game-theory-auctions-and-market-design": "博弈与市场设计",
  macroeconomics: "宏观短周期",
  "economic-growth-business-cycles-and-labor": "增长与劳动力",
  "applied-econometrics-and-policy-evaluation": "实证计量评估",
  "industry-research": "产业组织量化",
  "industry-research-practice-and-sector-memos": "行研报告闭环",
  "international-economics": "国际与开放宏观",
  "rights-literacy": "法律知产底座",
  "patent-trademark-and-trade-secrets": "专利商标商密",
  "ai-rights": "AI 法案与权属",
  "open-source-license-compatibility": "开源许可合规",
  "contracts-work": "商业劳动合同",
  "corporate-rules": "公司股权治理",
  "privacy-rules": "隐私工程 GDPR",
  "data-governance-and-platform-rules": "平台数字治理",
  "competition-and-antitrust-compliance": "反垄断合规",
  "compliance-audit-and-dispute-resolution": "合规审计闭环",
};

function shortenTitle(id: string, title: string, maxChars = 9): string {
  if (COURSE_SHORT_LABELS[id]) return COURSE_SHORT_LABELS[id];
  const base = title.split(/[：:（(]/)[0]?.trim() || title.trim();
  return base.length <= maxChars ? base : `${base.slice(0, maxChars - 1)}…`;
}

function shortenLessonTitle(title: string): string {
  const base = title.split(/[：:]/)[0]?.trim() || title.trim();
  return base.length <= 12 ? base : `${base.slice(0, 11)}…`;
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  }
  return (h >>> 0) / 4294967295;
}

// 6 Curated Cross-Continent Concept Ley-Lines (100% real StudyLab courses; filtered dynamically against catalog)
const RAW_LEY_LINES: readonly WorldConceptVein[] = [
  {
    id: "contracts-and-governance",
    name: "契约、边界与合规",
    subtitle: "从数据库硬约束、API 边界到 AI 输出契约、SHACL 质检、数据契约与开源/隐私规则",
    colorDay: "#b45309",
    colorNight: "#fbbf24",
    courseIds: [
      "sql-foundations",
      "backend-services",
      "structured-prompt-contracts",
      "data-engineering",
      "privacy-rules",
      "shacl-validation-and-graph-models",
    ],
  },
  {
    id: "retrieval-and-memory",
    name: "检索、记忆与语义",
    subtitle: "从多模存储引擎到 RAG 混合检索、Agent 长期记忆、GraphRAG 本体与双时态演化",
    colorDay: "#0f766e",
    colorNight: "#2dd4bf",
    courseIds: [
      "semantic-query",
      "domain-ontology-evolution",
      "operational-ontology-and-graphrag",
      "database-internals-and-operations",
      "rag-evidence-reranking",
      "agent-memory-and-protocols",
    ],
  },
  {
    id: "concurrency-control-resilience",
    name: "并发、控制与容错",
    subtitle: "从工业闭环控制、系统并发、分布式共识到多智能体幂等编排与跨源对齐",
    colorDay: "#1d4ed8",
    colorNight: "#60a5fa",
    courseIds: [
      "control-automation",
      "computer-systems",
      "distributed-systems-and-resilience",
      "multi-agent-orchestration-safety",
      "sql-engineering",
      "cross-system-identity-reconciliation",
    ],
  },
  {
    id: "experiments-causality-evidence",
    name: "实验、因果与证据",
    subtitle: "从软件测试断言、LLM 评测门禁到指标归因、在线 A/B、科研实验设计与因果计量",
    colorDay: "#7e22ce",
    colorNight: "#c084fc",
    courseIds: [
      "software-testing",
      "ai-evaluation",
      "product-analytics",
      "statistical-inference",
      "experimental-and-observational-designs",
      "causal-analysis",
      "applied-econometrics-and-policy-evaluation",
    ],
  },
  {
    id: "valuation-risk-uncertainty",
    name: "估值、风险与不确定性",
    subtitle: "从过程统计、泛化误差到 PIT 量化回测、尾部风控、DCF 估值与金融危机机制",
    colorDay: "#9a3412",
    colorNight: "#fb923c",
    courseIds: [
      "process-quality",
      "machine-learning",
      "quant-foundations",
      "quant-risk-sizing-and-strategy-lifecycle",
      "financial-risk",
      "multi-stage-dcf-reverse-implied",
    ],
  },
  {
    id: "product-market-value-loop",
    name: "需求、定价与市场闭环",
    subtitle: "从用户发现、留存增长、商业表格增益到微观定价、博弈市场设计与反垄断边界",
    colorDay: "#0e7490",
    colorNight: "#38bdf8",
    courseIds: [
      "product-discovery",
      "pricing-packaging-and-product-growth-loops",
      "growth-retention-and-bayesian-decisions",
      "pricing-elasticity-cost-curves",
      "game-theory-auctions-and-market-design",
      "competition-and-antitrust-compliance",
    ],
  },
];

let cachedWorldMap: WorldMapData | null = null;

export function buildWorldMapData(): WorldMapData {
  if (cachedWorldMap) return cachedWorldMap;

  const coreSet = new Set<string>(CORE_WORLD_DOMAIN_IDS);
  const provById = new Map(PROVINCE_SPECS.map((p) => [p.id, p]));

  const coreCoursesRaw = curriculum.courses.filter((c) => coreSet.has(c.domainId));
  const deferredByDomain = new Map<string, { courses: number; lessons: number }>();
  for (const c of curriculum.courses) {
    if (!coreSet.has(c.domainId)) {
      const prev = deferredByDomain.get(c.domainId) ?? { courses: 0, lessons: 0 };
      prev.courses += 1;
      prev.lessons += c.lessons.length;
      deferredByDomain.set(c.domainId, prev);
    }
  }

  const courseById = new Map(coreCoursesRaw.map((c) => [c.id, c]));
  const lessonToCourseId = new Map<string, string>();
  for (const c of coreCoursesRaw) {
    for (const l of c.lessons) lessonToCourseId.set(l.id, c.id);
  }

  // Build successor lists & prerequisite depths per domain
  const succByCourse = new Map<string, string[]>();
  for (const c of coreCoursesRaw) succByCourse.set(c.id, []);
  for (const c of coreCoursesRaw) {
    for (const pid of c.prerequisiteCourseIds) {
      if (courseById.has(pid)) succByCourse.get(pid)!.push(c.id);
    }
  }

  const depthByCourse = new Map<string, number>();
  function calcDepth(id: string, visiting = new Set<string>()): number {
    if (depthByCourse.has(id)) return depthByCourse.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const c = courseById.get(id);
    if (!c) return 0;
    const validPre = c.prerequisiteCourseIds.filter((p) => courseById.has(p));
    const d = validPre.length
      ? 1 + Math.max(...validPre.map((p) => calcDepth(p, visiting)))
      : 0;
    depthByCourse.set(id, d);
    return d;
  }
  for (const c of coreCoursesRaw) calcDepth(c.id);

  // Aggregate real lesson-links into lesson-level, course-level, and cross-continent sea lanes
  const lessonBridgeMap = new Map<
    string,
    {
      targetLessonId: string;
      targetCourseId: string;
      targetDomainId: string;
      fromSection: string;
      toSection: string;
    }[]
  >();
  const coursePairCounts = new Map<string, number>();
  const courseBridgeDeg = new Map<string, number>();
  const courseTargetDomainPull = new Map<string, Map<string, number>>();
  const domainPairCounts = new Map<string, number>();

  for (const lnk of lessonLinks) {
    const caId = lessonToCourseId.get(lnk.from);
    const cbId = lessonToCourseId.get(lnk.to);
    if (!caId || !cbId) continue;
    const ca = courseById.get(caId)!;
    const cb = courseById.get(cbId)!;

    if (!lessonBridgeMap.has(lnk.from)) lessonBridgeMap.set(lnk.from, []);
    if (!lessonBridgeMap.has(lnk.to)) lessonBridgeMap.set(lnk.to, []);
    lessonBridgeMap.get(lnk.from)!.push({
      targetLessonId: lnk.to,
      targetCourseId: cbId,
      targetDomainId: cb.domainId,
      fromSection: lnk.fromSection ?? "",
      toSection: lnk.toSection ?? "",
    });
    lessonBridgeMap.get(lnk.to)!.push({
      targetLessonId: lnk.from,
      targetCourseId: caId,
      targetDomainId: ca.domainId,
      fromSection: lnk.toSection ?? "",
      toSection: lnk.fromSection ?? "",
    });

    if (caId !== cbId) {
      const ck = caId < cbId ? `${caId}||${cbId}` : `${cbId}||${caId}`;
      coursePairCounts.set(ck, (coursePairCounts.get(ck) ?? 0) + 1);
      courseBridgeDeg.set(caId, (courseBridgeDeg.get(caId) ?? 0) + 1);
      courseBridgeDeg.set(cbId, (courseBridgeDeg.get(cbId) ?? 0) + 1);
    }

    if (ca.domainId !== cb.domainId) {
      if (!courseTargetDomainPull.has(caId))
        courseTargetDomainPull.set(caId, new Map());
      if (!courseTargetDomainPull.has(cbId))
        courseTargetDomainPull.set(cbId, new Map());
      const mA = courseTargetDomainPull.get(caId)!;
      const mB = courseTargetDomainPull.get(cbId)!;
      mA.set(cb.domainId, (mA.get(cb.domainId) ?? 0) + 1);
      mB.set(ca.domainId, (mB.get(ca.domainId) ?? 0) + 1);

      const dk =
        ca.domainId < cb.domainId
          ? `${ca.domainId}||${cb.domainId}`
          : `${cb.domainId}||${ca.domainId}`;
      domainPairCounts.set(dk, (domainPairCounts.get(dk) ?? 0) + 1);
    }
  }

  // Deterministic Province-Constrained Hierarchical Layout + Coastal Migration + Anti-Overlap
  const posByCourse = new Map<string, { x: number; y: number }>();

  for (const prov of PROVINCE_SPECS) {
    const pCourses = coreCoursesRaw.filter((c) => c.domainId === prov.id);
    const roots = pCourses.filter(
      (c) => !c.prerequisiteCourseIds.some((p) => courseById.has(p)),
    );
    const nonRoots = pCourses.filter((c) => !roots.includes(c));

    // Place Main Tower root(s) cleanly near province heartland
    roots.forEach((r, idx) => {
      const spread = roots.length > 1 ? (idx === 0 ? -0.058 : 0.058) : 0;
      const ySpread = roots.length > 1 ? (idx === 0 ? -0.025 : 0.028) : 0;
      posByCourse.set(r.id, { x: prov.cx + spread, y: prov.cy + ySpread });
    });

    // Place non-root courses around their province using depth rings + cross-domain coastal pull
    nonRoots.forEach((c, idx) => {
      const depth = Math.max(1, depthByCourse.get(c.id) ?? 1);
      const pullMap = courseTargetDomainPull.get(c.id);
      let dirX = 0;
      let dirY = 0;
      let pullTotal = 0;
      if (pullMap) {
        for (const [targetDomId, cnt] of pullMap.entries()) {
          const targetProv = provById.get(targetDomId);
          if (!targetProv) continue;
          const dx = targetProv.cx - prov.cx;
          const dy = targetProv.cy - prov.cy;
          const len = Math.hypot(dx, dy) || 1;
          // Prefer neighboring provinces on same continent strongly, cross-strait mildly
          const sameCont = targetProv.continentId === prov.continentId ? 1.8 : 0.9;
          dirX += (dx / len) * cnt * sameCont;
          dirY += (dy / len) * cnt * sameCont;
          pullTotal += cnt * sameCont;
        }
      }

      const fallbackAng =
        (idx / Math.max(1, nonRoots.length)) * Math.PI * 2 +
        deterministicHash(c.id) * 0.45;
      const ringR = prov.radius * Math.min(0.84, 0.34 + depth * 0.16);

      let ux = Math.cos(fallbackAng);
      let uy = Math.sin(fallbackAng);
      if (pullTotal > 0.5) {
        const plen = Math.hypot(dirX, dirY) || 1;
        // Blend natural coastal pull (68%) with deterministic angular spread (32%)
        ux = (dirX / plen) * 0.68 + ux * 0.32;
        uy = (dirY / plen) * 0.68 + uy * 0.32;
        const ulen = Math.hypot(ux, uy) || 1;
        ux /= ulen;
        uy /= ulen;
      }

      posByCourse.set(c.id, {
        x: prov.cx + ux * ringR,
        y: prov.cy + uy * ringR,
      });
    });

    // Relax within province (gentle prereq spring + strict minimum node spacing + soft province boundary clamp)
    const minDist = 0.072;
    for (let iter = 0; iter < 90; iter++) {
      // Pairwise repulsion inside province
      for (let i = 0; i < pCourses.length; i++) {
        for (let j = i + 1; j < pCourses.length; j++) {
          const a = pCourses[i]!;
          const b = pCourses[j]!;
          const pa = posByCourse.get(a.id)!;
          const pb = posByCourse.get(b.id)!;
          let dx = pb.x - pa.x;
          let dy = pb.y - pa.y;
          let d = Math.hypot(dx, dy);
          if (d < 0.0001) {
            dx = 0.01;
            dy = 0.005;
            d = Math.hypot(dx, dy);
          }
          if (d < minDist) {
            const push = (minDist - d) * 0.36;
            const fx = (dx / d) * push;
            const fy = (dy / d) * push;
            const aRoot = roots.includes(a);
            const bRoot = roots.includes(b);
            if (!aRoot) {
              pa.x -= fx;
              pa.y -= fy;
            }
            if (!bRoot) {
              pb.x += fx;
              pb.y += fy;
            }
            if (aRoot && bRoot) {
              pa.x -= fx * 0.5;
              pb.x += fx * 0.5;
            }
          }
        }
      }
      // Gentle prerequisite cohesion
      for (const c of nonRoots) {
        const pc = posByCourse.get(c.id)!;
        for (const pid of c.prerequisiteCourseIds) {
          const pp = posByCourse.get(pid);
          if (!pp) continue;
          const dx = pp.x - pc.x;
          const dy = pp.y - pc.y;
          const d = Math.hypot(dx, dy) || 1;
          const ideal = 0.092;
          if (d > ideal) {
            pc.x += (dx / d) * (d - ideal) * 0.06;
            pc.y += (dy / d) * (d - ideal) * 0.06;
          }
        }
        // Keep cleanly inside province territory envelope
        const rx = pc.x - prov.cx;
        const ry = pc.y - prov.cy;
        const rd = Math.hypot(rx, ry);
        const maxR = prov.radius * 0.86;
        if (rd > maxR) {
          pc.x = prov.cx + (rx / rd) * maxR;
          pc.y = prov.cy + (ry / rd) * maxR;
        }
      }
    }
  }

  // Final cross-province safety separation so border courses never collide
  const allIds = coreCoursesRaw.map((c) => c.id);
  for (let iter = 0; iter < 25; iter++) {
    for (let i = 0; i < allIds.length; i++) {
      for (let j = i + 1; j < allIds.length; j++) {
        const a = courseById.get(allIds[i]!)!;
        const b = courseById.get(allIds[j]!)!;
        if (a.domainId === b.domainId) continue;
        const pa = posByCourse.get(a.id)!;
        const pb = posByCourse.get(b.id)!;
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const d = Math.hypot(dx, dy) || 0.001;
        const minBorderGap = 0.075;
        if (d < minBorderGap) {
          const push = (minBorderGap - d) * 0.45;
          pa.x -= (dx / d) * push;
          pa.y -= (dy / d) * push;
          pb.x += (dx / d) * push;
          pb.y += (dy / d) * push;
        }
      }
    }
  }

  // Hydrate WorldCourseNode[] & WorldLessonNode[]
  const courses: WorldCourseNode[] = coreCoursesRaw.map((c) => {
    const prov = provById.get(c.domainId)!;
    const pos = posByCourse.get(c.id)!;
    const validPre = c.prerequisiteCourseIds.filter((p) => courseById.has(p));
    const succs = succByCourse.get(c.id) ?? [];
    const brDeg = courseBridgeDeg.get(c.id) ?? 0;
    const isRoot = validPre.length === 0;
    const weight = Number(
      (
        1.1 +
        (isRoot ? 2.1 : 0) +
        succs.length * 0.55 +
        Math.min(12, brDeg) * 0.22
      ).toFixed(2),
    );
    return {
      id: c.id,
      domainId: c.domainId,
      continentId: prov.continentId,
      title: c.title,
      shortLabel: shortenTitle(c.id, c.title),
      question: c.question,
      isRoot,
      depth: depthByCourse.get(c.id) ?? 0,
      prerequisiteCourseIds: validPre,
      successorCourseIds: succs,
      prereqOutDegree: succs.length,
      bridgeDegree: brDeg,
      weight,
      x: Number(pos.x.toFixed(4)),
      y: Number(pos.y.toFixed(4)),
      lessonIds: c.lessons.map((l) => l.id),
    };
  });

  const lessons: WorldLessonNode[] = [];
  for (const c of coreCoursesRaw) {
    const pos = posByCourse.get(c.id)!;
    const count = c.lessons.length;
    const baseAngle = deterministicHash(c.id) * Math.PI * 2;
    c.lessons.forEach((l, idx) => {
      const ang = baseAngle + (idx / Math.max(1, count)) * Math.PI * 2;
      const rad = count <= 3 ? 0.028 : 0.032;
      lessons.push({
        id: l.id,
        courseId: c.id,
        domainId: c.domainId,
        order: idx + 1,
        title: l.title,
        shortLabel: shortenLessonTitle(l.title),
        x: Number((pos.x + Math.cos(ang) * rad).toFixed(4)),
        y: Number((pos.y + Math.sin(ang) * rad).toFixed(4)),
        bridgeTargets: lessonBridgeMap.get(l.id) ?? [],
      });
    });
  }

  // Hydrate Course Bridges
  const courseBridges: WorldCourseBridge[] = [];
  for (const [k, count] of coursePairCounts.entries()) {
    const [fromCourseId, toCourseId] = k.split("||") as [string, string];
    const ca = courseById.get(fromCourseId)!;
    const cb = courseById.get(toCourseId)!;
    const pa = provById.get(ca.domainId)!;
    const pb = provById.get(cb.domainId)!;
    courseBridges.push({
      fromCourseId,
      toCourseId,
      count,
      crossDomain: ca.domainId !== cb.domainId,
      crossContinent: pa.continentId !== pb.continentId,
    });
  }

  // Hydrate Provinces
  const provinces: WorldProvince[] = PROVINCE_SPECS.map((p) => {
    const pcs = courses.filter((c) => c.domainId === p.id);
    return {
      ...p,
      rootCourseIds: pcs.filter((c) => c.isRoot).map((c) => c.id),
      courseCount: pcs.length,
      lessonCount: pcs.reduce((s, c) => s + c.lessonIds.length, 0),
    };
  });

  // Natural intra-continent border rivers (never crossing ocean between separate continents!)
  const rivers: WorldRiver[] = [
    // Tech Continent: Software <-> AI border river
    {
      id: "riv-tech-east",
      continentId: "tech",
      points: [
        [-0.41, 0.03],
        [-0.42, -0.07],
        [-0.40, -0.18],
        [-0.43, -0.30],
        [-0.39, -0.44],
      ],
    },
    // Tech Continent: Software <-> Ontology valley river
    {
      id: "riv-tech-south",
      continentId: "tech",
      points: [
        [-0.41, 0.03],
        [-0.54, 0.05],
        [-0.68, 0.03],
        [-0.82, 0.06],
      ],
    },
    // Tech Continent: Industrial Peninsula neck river
    {
      id: "riv-tech-nw",
      continentId: "tech",
      points: [
        [-0.72, -0.27],
        [-0.79, -0.34],
        [-0.76, -0.46],
        [-0.72, -0.58],
      ],
    },
    // Evidence Continent: Product <-> Data <-> Research valley river
    {
      id: "riv-evidence",
      continentId: "evidence",
      points: [
        [0.34, -0.28],
        [0.24, -0.31],
        [0.10, -0.29],
        [-0.04, -0.32],
      ],
    },
    {
      id: "riv-evidence-east",
      continentId: "evidence",
      points: [
        [0.34, -0.28],
        [0.42, -0.20],
        [0.46, -0.09],
      ],
    },
    // Capital Continent: Quant <-> Finance <-> Economics river
    {
      id: "riv-capital",
      continentId: "capital",
      points: [
        [0.70, 0.25],
        [0.62, 0.27],
        [0.50, 0.25],
        [0.39, 0.28],
      ],
    },
    {
      id: "riv-capital-east",
      continentId: "capital",
      points: [
        [0.70, 0.25],
        [0.77, 0.14],
        [0.82, 0.02],
      ],
    },
  ];

  // Helper to pick strongest real cross-province course pair for each stone bridge
  function strongestPair(domA: string, domB: string): [string, string] {
    let best: [string, string] | null = null;
    let bestCnt = -1;
    for (const br of courseBridges) {
      const ca = courseById.get(br.fromCourseId)!;
      const cb = courseById.get(br.toCourseId)!;
      if (
        (ca.domainId === domA && cb.domainId === domB) ||
        (ca.domainId === domB && cb.domainId === domA)
      ) {
        if (br.count > bestCnt) {
          bestCnt = br.count;
          best =
            ca.domainId === domA
              ? [br.fromCourseId, br.toCourseId]
              : [br.toCourseId, br.fromCourseId];
        }
      }
    }
    if (best) return best;
    const fallbackA = courses.find((c) => c.domainId === domA)!.id;
    const fallbackB = courses.find((c) => c.domainId === domB)!.id;
    return [fallbackA, fallbackB];
  }

  const [swAiA, swAiB] = strongestPair("software-databases", "ai-agents");
  const [swOntA, swOntB] = strongestPair("software-databases", "ontology");
  const [indSwA, indSwB] = strongestPair("industrial", "software-databases");
  const [prDaA, prDaB] = strongestPair("product-research", "data-analysis");
  const [daResA, daResB] = strongestPair("data-analysis", "research");
  const [quFinA, quFinB] = strongestPair("quantitative", "finance");
  const [finEcoA, finEcoB] = strongestPair("finance", "economics");

  const borderBridges: WorldBorderBridge[] = [
    {
      id: "br-sw-ai",
      name: "架构—智能体桥",
      continentId: "tech",
      provinces: ["software-databases", "ai-agents"],
      x: -0.41,
      y: -0.17,
      angle: 0.08,
      fromCourseId: swAiA,
      toCourseId: swAiB,
    },
    {
      id: "br-sw-ont",
      name: "数据—语义渡桥",
      continentId: "tech",
      provinces: ["software-databases", "ontology"],
      x: -0.56,
      y: 0.04,
      angle: -1.48,
      fromCourseId: swOntA,
      toCourseId: swOntB,
    },
    {
      id: "br-ind-sw",
      name: "工控—系统隘口",
      continentId: "tech",
      provinces: ["industrial", "software-databases"],
      x: -0.77,
      y: -0.32,
      angle: -0.72,
      fromCourseId: indSwA,
      toCourseId: indSwB,
    },
    {
      id: "br-pr-da",
      name: "产品—度量桥",
      continentId: "evidence",
      provinces: ["product-research", "data-analysis"],
      x: 0.18,
      y: -0.30,
      angle: -1.45,
      fromCourseId: prDaA,
      toCourseId: prDaB,
    },
    {
      id: "br-da-res",
      name: "因果—实验谷桥",
      continentId: "evidence",
      provinces: ["data-analysis", "research"],
      x: 0.40,
      y: -0.22,
      angle: 0.65,
      fromCourseId: daResA,
      toCourseId: daResB,
    },
    {
      id: "br-qu-fin",
      name: "因子—估值石桥",
      continentId: "capital",
      provinces: ["quantitative", "finance"],
      x: 0.76,
      y: 0.17,
      angle: 0.68,
      fromCourseId: quFinA,
      toCourseId: quFinB,
    },
    {
      id: "br-fin-eco",
      name: "资本—宏观渡桥",
      continentId: "capital",
      provinces: ["finance", "economics"],
      x: 0.71,
      y: 0.36,
      angle: -0.68,
      fromCourseId: finEcoA,
      toCourseId: finEcoB,
    },
  ];

  // Major cross-continent maritime shipping lanes (only real strong inter-continent corridors >= 8 bridges!)
  const seaLanes: WorldSeaLane[] = [];
  for (const [k, count] of domainPairCounts.entries()) {
    if (count < 8) continue;
    const [da, db] = k.split("||") as [string, string];
    const pa = provById.get(da);
    const pb = provById.get(db);
    if (!pa || !pb || pa.continentId === pb.continentId) continue;
    seaLanes.push({
      id: `sea-${da}-${db}`,
      fromDomainId: da,
      toDomainId: db,
      fromContinentId: pa.continentId,
      toContinentId: pb.continentId,
      count,
    });
  }
  seaLanes.sort((a, b) => b.count - a.count);

  // Filter Concept Ley-Lines against live catalog so zero stale course IDs can ever appear
  const veins: WorldConceptVein[] = RAW_LEY_LINES.map((v) => ({
    ...v,
    courseIds: v.courseIds.filter((id) => courseById.has(id)),
  })).filter((v) => v.courseIds.length >= 3);

  const deferredDomains = Array.from(deferredByDomain.entries()).map(
    ([id, counts]) => ({
      id,
      name: DEFERRED_DOMAIN_NAMES[id] ?? id,
      courseCount: counts.courses,
      lessonCount: counts.lessons,
    }),
  );

  cachedWorldMap = {
    bounds: { minX: -1.24, maxX: 1.22, minY: -0.74, maxY: 0.76 },
    continents: [...WORLD_CONTINENTS],
    provinces,
    courses,
    lessons,
    courseBridges,
    rivers,
    borderBridges,
    seaLanes,
    veins,
    deferredDomains,
  };
  return cachedWorldMap;
}
