// Source classification is independent from job titles and legacy route labels.
export const contentDomains = [
  { id: "software-databases", title: "软件与数据库" },
  { id: "data-analysis", title: "数据分析与建模" },
  { id: "ai-agents", title: "AI 与 Agent" },
  { id: "ontology", title: "本体与语义建模" },
  { id: "quantitative", title: "量化与预测" },
  { id: "finance", title: "金融与投资研究" },
  { id: "economics", title: "经济与行业研究" },
  { id: "sales", title: "销售与客户经营" },
  { id: "marketing", title: "营销与增长" },
  { id: "product-research", title: "产品与用户研究" },
  { id: "management", title: "管理与组织" },
  { id: "industrial", title: "工业与自动化" },
  { id: "communication", title: "语言与职场沟通" },
  { id: "humanities", title: "哲学与人文" },
  { id: "creation", title: "艺术与创作" },
  { id: "law", title: "法律与规则素养" },
  { id: "research", title: "科研与前沿" },
];
export const domainTitle = (id: string) =>
  contentDomains.find((d) => d.id === id)?.title || id;
