// Source classification is independent from job titles and legacy route labels.
// D73: 3-tier strategic focus without removing existing domains or breaking links.
export type DomainTier = "core" | "professional" | "deferred";

export type ContentDomain = {
  id: string;
  title: string;
  tier: DomainTier;
  tierReason: string;
};

export const contentDomains: ContentDomain[] = [
  {
    id: "ai-agents",
    title: "AI 与 Agent",
    tier: "core",
    tierReason: "核心工作技能 · 前沿高频演进（论文 / 框架发布 / 工程范式）",
  },
  {
    id: "software-databases",
    title: "软件与数据库",
    tier: "core",
    tierReason: "核心工作技能 · 计算机系统、数据库内核与工程底座",
  },
  {
    id: "finance",
    title: "金融与投资研究",
    tier: "core",
    tierReason: "核心工作技能 · 央行监管研究、估值建模与资本市场分析",
  },
  {
    id: "quantitative",
    title: "量化与预测",
    tier: "core",
    tierReason: "核心工作技能 · 因子研究、市场微结构、风控与时间序列",
  },
  {
    id: "data-analysis",
    title: "数据分析与建模",
    tier: "core",
    tierReason: "核心工作技能 · 统计推断、因果识别与数据工程",
  },
  {
    id: "ontology",
    title: "本体与语义建模",
    tier: "core",
    tierReason: "核心工作技能 · 国际语义标准、知识图谱与操作型本体",
  },
  {
    id: "economics",
    title: "经济与行业研究",
    tier: "professional",
    tierReason: "专业延伸领域 · 宏观政策与产业规律",
  },
  {
    id: "research",
    title: "科研与前沿",
    tier: "professional",
    tierReason: "专业延伸领域 · 实验设计与科研方法论",
  },
  {
    id: "industrial",
    title: "工业与自动化",
    tier: "professional",
    tierReason: "专业延伸领域 · 质量工程与制造系统",
  },
  {
    id: "law",
    title: "法律与规则素养",
    tier: "professional",
    tierReason: "专业延伸领域 · 合规边界与技术法规",
  },
  {
    id: "product-research",
    title: "产品与用户研究",
    tier: "professional",
    tierReason: "专业延伸领域 · 需求验证与产品分析",
  },
  {
    id: "sales",
    title: "销售与客户经营",
    tier: "deferred",
    tierReason: "暂缓深挖 · 保留既有课程，不占高频抓取配额",
  },
  {
    id: "marketing",
    title: "营销与增长",
    tier: "deferred",
    tierReason: "暂缓深挖 · 保留既有课程，不占高频抓取配额",
  },
  {
    id: "management",
    title: "管理与组织",
    tier: "deferred",
    tierReason: "暂缓深挖 · 保留既有课程，不占高频抓取配额",
  },
  {
    id: "communication",
    title: "语言与职场沟通",
    tier: "deferred",
    tierReason: "暂缓深挖 · 保留既有课程，不占高频抓取配额",
  },
  {
    id: "humanities",
    title: "哲学与人文",
    tier: "deferred",
    tierReason: "暂缓深挖 · 保留既有课程，不占高频抓取配额",
  },
  {
    id: "creation",
    title: "艺术与创作",
    tier: "deferred",
    tierReason: "暂缓深挖 · 保留既有课程，不占高频抓取配额",
  },
];

export const DOMAIN_TIER_META: Record<
  DomainTier,
  { label: string; shortLabel: string; description: string }
> = {
  core: {
    label: "核心工作技能（重点深耕 · 高频权威增量）",
    shortLabel: "核心深耕",
    description:
      "聚焦 AI、计算机系统、金融、量化、数据分析与本体工程，接入 arXiv / 官方 Release / 央行与顶校持续权威源。",
  },
  professional: {
    label: "专业延伸领域（稳步维护）",
    shortLabel: "专业延伸",
    description:
      "提供宏观经济、科研方法、工业质量、法律合规与产品研究的专业知识支撑。",
  },
  deferred: {
    label: "社交、管理与人文通用（暂缓深挖）",
    shortLabel: "暂缓深挖",
    description:
      "保留既有课程随时可读，当前阶段不投入高频来源抓取与深度重铸配额。",
  },
};

export const domainTitle = (id: string) =>
  contentDomains.find((d) => d.id === id)?.title || id;

export const domainTier = (id: string): DomainTier =>
  contentDomains.find((d) => d.id === id)?.tier || "professional";

export const isCoreDomain = (id: string) => domainTier(id) === "core";

export const coreDomainIds = contentDomains
  .filter((d) => d.tier === "core")
  .map((d) => d.id);
