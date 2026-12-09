import { curriculum, courseDomain, lessonLocation } from "../curriculum/catalog";
import { readCoursePackage } from "../curriculum/content";
import { lessonLinks, type LessonLink } from "../curriculum/links";
import { getUnitExperimentSpec } from "../experiment/datasets";
import { contentDomains } from "../content-pipeline/domains";
import { readingSections } from "../learning/reading-presentation";
import { conceptNodeId } from "./model";

export type IslandRidge = "west" | "east";
export type IslandLandmarkKind = "statue" | "domain" | "citadel" | "summit";
export type ConceptIconKind =
  | "shield"
  | "scroll"
  | "scale"
  | "gear"
  | "vortex"
  | "crystal"
  | "lantern";

export type IslandDomainSummary = {
  id: string;
  title: string;
  courseCount: number;
  lessonCount: number;
  biomeTint: [number, number, number];
};

export type IslandLessonSection = {
  id: string;
  title: string;
  snippet: string;
};

export type IslandConceptNode = {
  id: string;
  title: string;
  iconKind: ConceptIconKind;
  lessonId: string;
  courseId: string;
  courseShort: string;
  anchor: string;
  chapterTitle: string;
  snippet: string;
};

export type IslandCourseRelation = {
  id: string;
  fromCourseId: string;
  toCourseId: string;
  kind: "prerequisite" | "application" | "contrast";
  count: number;
  linkIds: string[];
};

export type IslandLesson = {
  id: string;
  index: number;
  title: string;
  shortLabel: string;
  subtitle: string;
  courseId: string;
  courseShort: string;
  ridge: IslandRidge;
  u: number;
  v: number;
  seed: number;
  concepts: string[];
  conceptNodes: IslandConceptNode[];
  sections: IslandLessonSection[];
};

export type IslandCourse = {
  id: string;
  title: string;
  shortLabel: string;
  outcome: string;
  question: string;
  isRoot: boolean;
  prereqs: string[];
  successors: string[];
  labTitle: string | null;
  u: number;
  v: number;
  rank: 0 | 1 | 2 | 3;
  kind: IslandLandmarkKind;
  role: string;
  ridge: IslandRidge;
  seed: number;
  lessons: IslandLesson[];
};

export type IslandEvidenceLink = {
  id: string;
  kind: LessonLink["kind"];
  fromLessonId: string;
  fromLessonTitle: string;
  fromCourseId: string;
  fromCourseTitle: string;
  fromDomainId: string;
  fromDomainName: string;
  fromSection?: string;
  toLessonId: string;
  toLessonTitle: string;
  toCourseId: string;
  toCourseTitle: string;
  toDomainId: string;
  toDomainName: string;
  toSection?: string;
  evidence: { from: string; to: string };
};

export type IslandDomainPort = {
  domainId: string;
  name: string;
  totalCount: number;
  u: number;
  v: number;
  pierU: number;
  pierV: number;
  pierAngle: number;
  color: string;
  samples: {
    aiLessonId: string;
    aiLessonTitle: string;
    aiSection?: string;
    otherLessonId: string;
    otherCourseTitle: string;
    otherSection?: string;
    kind: LessonLink["kind"];
    evidence: { from: string; to: string };
  }[];
};

export type AiIslandData = {
  domainId: string;
  domainTitle: string;
  biomeTint: [number, number, number];
  hasEastFog: boolean;
  mapWidth: number;
  mapHeight: number;
  courses: IslandCourse[];
  courseRelations: IslandCourseRelation[];
  links: IslandEvidenceLink[];
  ports: IslandDomainPort[];
};

type CourseSpotSpec = {
  u: number;
  v: number;
  rank: 0 | 1 | 2 | 3;
  kind: IslandLandmarkKind;
  role: string;
  ridge: IslandRidge;
  shortLabel: string;
  /** Painted-road / ridge ascent direction in isotropic (u*aspect, v) screen space */
  trailDir: readonly [number, number];
};

const ISLAND_ASPECT_RATIO = 2466 / 1372;

// Every AI course is anchored directly onto a real painted clearing, crossroads, plateau,
// canyon basin, or snow summit on island-l0.jpg, climbing strictly South -> North by DAG rank.
const COURSE_SPOTS: Record<string, CourseSpotSpec> = {
  "ai-foundations": {
    u: 0.348,
    v: 0.772,
    rank: 0,
    kind: "statue",
    role: "应用主塔 · 起点",
    ridge: "west",
    shortLabel: "AI 应用",
    trailDir: [-0.46, -0.89], // climbs NNW along Southern Cape dirt road toward crossroads
  },
  "structured-prompt-contracts": {
    u: 0.272,
    v: 0.578,
    rank: 1,
    kind: "citadel",
    role: "契约十字驿站",
    ridge: "west",
    shortLabel: "结构化契约",
    trailDir: [0.54, -0.84], // follows painted dirt crossroads NE uphill
  },
  "rag-evidence-reranking": {
    u: 0.192,
    v: 0.468,
    rank: 1,
    kind: "domain",
    role: "西坡草甸秘境",
    ridge: "west",
    shortLabel: "RAG 检索重排",
    trailDir: [-0.52, -0.85], // sweeps NW across sunlit west meadow clearing
  },
  "agent-engineering": {
    u: 0.356,
    v: 0.428,
    rank: 1,
    kind: "domain",
    role: "高地台地秘境",
    ridge: "west",
    shortLabel: "Agent 工程",
    trailDir: [0.42, -0.91], // climbs NNE right along upper sunlit plateau trail toward Memory
  },
  "ai-evaluation": {
    u: 0.442,
    v: 0.576,
    rank: 1,
    kind: "domain",
    role: "河口观星台地",
    ridge: "west",
    shortLabel: "AI 评测校准",
    trailDir: [-0.36, -0.93], // rises NW from sunlit river-estuary meadow toward central ridge
  },
  "agent-memory-and-protocols": {
    u: 0.376,
    v: 0.232,
    rank: 2,
    kind: "citadel",
    role: "北崖古道圣所",
    ridge: "west",
    shortLabel: "记忆与 MCP/A2A",
    trailDir: [-0.66, -0.75], // follows northern highland trail WNW toward Multi-Agent summit
  },
  "multi-agent-orchestration-safety": {
    u: 0.246,
    v: 0.278,
    rank: 3,
    kind: "summit",
    role: "西北雪峰圣殿",
    ridge: "west",
    shortLabel: "多智能体编排",
    trailDir: [-0.28, -0.96], // climbs right up the NW snow-peak ridge
  },
  "machine-learning": {
    u: 0.745,
    v: 0.675,
    rank: 0,
    kind: "statue",
    role: "原理主塔 · 起点",
    ridge: "east",
    shortLabel: "机器学习",
    trailDir: [-0.32, -0.95], // climbs out of East Canyon basin toward terraced plateau
  },
  "deep-learning": {
    u: 0.695,
    v: 0.392,
    rank: 1,
    kind: "summit",
    role: "东崖梯田主峰",
    ridge: "east",
    shortLabel: "深度学习",
    trailDir: [0.18, -0.98], // ascends East green terraces toward high alpine summits
  },
  "llm-engineering": {
    u: 0.585,
    v: 0.228,
    rank: 2,
    kind: "citadel",
    role: "岩脊垭口要塞",
    ridge: "east",
    shortLabel: "大模型工程",
    trailDir: [-0.35, -0.94], // climbs along rocky alpine pass
  },
  "mcp-and-llm-inference-systems": {
    u: 0.788,
    v: 0.248,
    rank: 2,
    kind: "summit",
    role: "极北雪巅工坊",
    ridge: "east",
    shortLabel: "推理系统与量化",
    trailDir: [0.35, -0.94], // ascends final NE snow peak crest
  },
};

const PORT_SPECS: Record<
  string,
  { u: number; v: number; pierU: number; pierV: number; pierAngle: number; color: string }
> = {
  "software-databases": {
    u: 0.145,
    v: 0.735,
    pierU: 0.165,
    pierV: 0.695,
    pierAngle: 2.35,
    color: "#60a5fa",
  },
  law: {
    u: 0.495,
    v: 0.775,
    pierU: 0.452,
    pierV: 0.652,
    pierAngle: 0.72,
    color: "#fbbf24",
  },
  "data-analysis": {
    u: 0.525,
    v: 0.115,
    pierU: 0.545,
    pierV: 0.145,
    pierAngle: -1.15,
    color: "#34d399",
  },
  ontology: {
    u: 0.865,
    v: 0.565,
    pierU: 0.832,
    pierV: 0.548,
    pierAngle: 0.25,
    color: "#c084fc",
  },
};

const LESSON_SHORT_MAP: Record<string, string> = {
  "模型、上下文与输出约束": "模型与输出约束",
  "检索增强与证据组织": "检索与证据组织",
  "任务评测与失败分类": "评测与失败归因",
  "工作流与自主循环": "工作流与循环",
  "工具契约与状态管理": "工具契约与状态",
  "停止条件与端到端评测": "停止条件与评测",
  "约束解码与 JSON Schema 强契约": "CFG 约束解码",
  "提示注入攻防与纵深边界": "提示注入防御",
  "输出契约治理与灰度演进": "契约灰度治理",
  "上下文工程与三层 Agent 记忆架构": "三层 Agent 记忆",
  "MCP 工具协议与 Agent Skills 渐进式披露": "MCP 与 Skills",
  "A2A 跨智能体协作协议与任务路由": "A2A 跨体协作",
  "多智能体拓扑与有向状态图编排": "状态图多体编排",
  "持久检查点与人机协同中断恢复": "检查点与人机协同",
  "多智能体循环死锁、预算熔断与级联幻觉隔离压测": "预算熔断与隔离",
  "分层黄金评测集与确定性指标设计": "黄金评测与指标",
  "LLM-as-a-Judge 偏差校正与人工标注一致性": "Judge 偏差校正",
  "路线 A 端到端上线收官实战": "端到端上线门禁",
  "混合召回、倒排 BM25 与向量检索边界": "混合召回边界",
  "RRF 融合、Cross-Encoder 重排与上下文压缩": "RRF 与重排压缩",
  "引用忠实度、幻觉核验与语料热更新": "忠实度与热更新",
  "统计学习、经验风险与偏差-方差分解": "偏差与方差权衡",
  "正则化、核方法与决策树集成": "正则与树模型",
  "梯度提升树（GBDT）与概率校准": "GBDT 与校准",
  "自动微分、反向传播与优化器动力学": "自动微分与优化",
  "Transformer 核心数学拆解": "Transformer 数学",
  "视觉-语言多模态融合与跨模态表征": "多模态投影对齐",
  "后训练对齐工程": "SFT / DPO 对齐",
  "BPE 分词动力学与上下文窗口退化": "分词与长窗退化",
  "参数高效微调与 LoRA / QLoRA 显存预算": "LoRA 微调预算",
  "合成数据、蒸馏与测试时算力缩放": "蒸馏与测试缩放",
  "大模型推理服务架构": "Prefill/Decode",
  "大模型推理系统原理": "KV Cache / vLLM",
  "端侧与量化推理工程": "INT4 / AWQ 量化",
};

function cleanLessonShort(title: string): string {
  const head = title.split("：")[0]?.trim() ?? title;
  if (LESSON_SHORT_MAP[head]) return LESSON_SHORT_MAP[head]!;
  if (head.includes("Coding")) return "沙盒隔离边界";
  return head.length > 9 ? head.slice(0, 9) : head;
}

function parseMarkdownSections(
  lessonId: string,
  markdown: string,
): IslandLessonSection[] {
  const lines = markdown.split(/\r?\n/);
  const out: IslandLessonSection[] = [];
  let currentTitle = "";
  let buf: string[] = [];

  const flush = () => {
    if (!currentTitle) return;
    const rawBody = buf
      .join(" ")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#>*_`]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const fallbackCodeBody = buf
      .join(" ")
      .replace(/```[a-zA-Z0-9_-]*/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    out.push({
      id: `${lessonId}-sec-${out.length + 1}`,
      title: currentTitle,
      snippet: (
        rawBody ||
        fallbackCodeBody ||
        "包含可执行代码实战模板与核对脚本，请进入正文运行与对照。"
      ).slice(0, 150),
    });
  };

  for (const line of lines) {
    const m = /^##\s+(.+)$/.exec(line.trim());
    if (m) {
      flush();
      currentTitle = m[1]!.trim();
      buf = [];
    } else if (currentTitle) {
      buf.push(line);
    }
  }
  flush();
  return out.slice(0, 6);
}

function classifyConceptIcon(title: string): ConceptIconKind {
  if (/安全|注入|沙盒|权限|边界|门禁|契约|合规|法律|风控|隔离|防御|审计|法|权|规|禁|隐私/.test(title)) {
    return "shield";
  }
  if (/评测|指标|校准|验证|基准|归因|检验|概率|回归|因果|实验|对比|诊断|成本|收益|风险|定价|估值|方差|偏差/.test(title)) {
    return "scale";
  }
  if (/记忆|上下文|检索|语料|知识|文档|摘要|轨迹|证据|引用|本体|语义|索引|数据|SQL|表|库|账|录|谱/.test(title)) {
    return "scroll";
  }
  if (/工具|协议|MCP|A2A|架构|服务|引擎|管道|系统|缓存|容器|集群|并发|进程|线程|接口|网络|存储|部署|工程|硬件/.test(title)) {
    return "gear";
  }
  if (/工作流|循环|编排|状态|路由|恢复|停止|拓扑|图|调度|事务|一致|流|链路|周期|迭代|演化/.test(title)) {
    return "vortex";
  }
  if (/模型|数学|梯度|量化|算力|蒸馏|向量|融合|推理|注意|Transformer|LoRA|微调|优化|编码|解码|算法|滤波/.test(title)) {
    return "crystal";
  }
  return "lantern";
}

type TerrainSlot = {
  u: number;
  v: number;
  ridge: IslandRidge;
  /** Geographic elevation tier: 0=Entry Coast, 1=Lowland Roads, 2=Highland Terraces, 3=Alpine Summits */
  tier: 0 | 1 | 2 | 3;
  kind: IslandLandmarkKind;
  role: string;
};

// 20 terrain-verified walkable scenic slots strictly organized by geographic elevation tier (South -> North)
const TERRAIN_SLOTS: readonly TerrainSlot[] = [
  // Tier 0: Coastal Entry Trailheads (Roots / Statues)
  { u: 0.348, v: 0.772, ridge: "west", tier: 0, kind: "statue", role: "南岬起点主塔" },
  { u: 0.745, v: 0.675, ridge: "east", tier: 0, kind: "statue", role: "东麓峡谷主塔" },

  // Tier 1: Lowland Golden Dirt Roads & Foothill Terraces (Depth 1)
  { u: 0.272, v: 0.578, ridge: "west", tier: 1, kind: "citadel", role: "西坡十字驿站" },
  { u: 0.356, v: 0.432, ridge: "west", tier: 1, kind: "domain", role: "高地台地秘境" },
  { u: 0.192, v: 0.468, ridge: "west", tier: 1, kind: "domain", role: "西麓草甸营地" },
  { u: 0.442, v: 0.576, ridge: "west", tier: 1, kind: "domain", role: "河口观星台地" },
  { u: 0.232, v: 0.682, ridge: "west", tier: 1, kind: "domain", role: "南松林驿站" },
  { u: 0.635, v: 0.532, ridge: "east", tier: 1, kind: "domain", role: "东岸砾岩台地" },
  { u: 0.768, v: 0.515, ridge: "east", tier: 1, kind: "domain", role: "东崖峭壁哨站" },
  { u: 0.578, v: 0.442, ridge: "east", tier: 1, kind: "domain", role: "星语东岸林台" },

  // Tier 2: Midland & Highland Plateaus (Depth 2)
  { u: 0.378, v: 0.232, ridge: "west", tier: 2, kind: "citadel", role: "北崖古道圣所" },
  { u: 0.312, v: 0.348, ridge: "west", tier: 2, kind: "citadel", role: "松脊工坊高台" },
  { u: 0.422, v: 0.292, ridge: "west", tier: 2, kind: "domain", role: "明湖西崖观台" },
  { u: 0.695, v: 0.392, ridge: "east", tier: 2, kind: "citadel", role: "东崖梯田主台" },
  { u: 0.585, v: 0.228, ridge: "east", tier: 2, kind: "citadel", role: "岩脊垭口要塞" },
  { u: 0.555, v: 0.335, ridge: "east", tier: 2, kind: "domain", role: "明湖东崖石台" },

  // Tier 3: Crowning Alpine Ridges & Snow Peaks (Depth 3+ Capstones)
  { u: 0.246, v: 0.278, ridge: "west", tier: 3, kind: "summit", role: "西北雪峰圣殿" },
  { u: 0.788, v: 0.248, ridge: "east", tier: 3, kind: "summit", role: "极北雪巅圣殿" },
  { u: 0.688, v: 0.238, ridge: "east", tier: 3, kind: "summit", role: "雪鞍高岭神祠" },
  { u: 0.365, v: 0.158, ridge: "west", tier: 3, kind: "summit", role: "极北草岭峰台" },
];

/** Approximate central river centerline u(v) for keeping lessons off river water */
function riverCenterU(v: number): number {
  if (v < 0.33) return 0.506;
  if (v < 0.42) return 0.515 - ((v - 0.33) / 0.09) * 0.025;
  if (v < 0.52) return 0.49 + ((v - 0.42) / 0.1) * 0.018;
  return 0.508;
}

/** Gently keeps any lesson waypoint on safe dry land, away from ocean, lake, bay, and river */
function clampToDryLand(u: number, v: number, ridge: IslandRidge): [number, number] {
  let cu = Math.max(0.145, Math.min(0.845, u));
  let cv = Math.max(0.155, Math.min(0.805, v));

  // Keep outside the central Emerald Lake (0.498, 0.286)
  const ldx = (cu - 0.498) / 0.062;
  const ldy = (cv - 0.286) / 0.048;
  const ld = Math.hypot(ldx, ldy);
  if (ld < 1) {
    cu = ridge === "west" ? Math.min(cu, 0.432) : Math.max(cu, 0.562);
  }

  // Keep outside the central river channel (v in 0.31..0.64)
  if (cv >= 0.31 && cv <= 0.64) {
    const ru = riverCenterU(cv);
    if (ridge === "west" && cu > ru - 0.032) cu = ru - 0.032;
    if (ridge === "east" && cu < ru + 0.034) cu = ru + 0.034;
  }

  // Keep outside the Southern Turquoise Bay (u in 0.39..0.64, v > 0.625)
  if (cv > 0.625 && cu > 0.388 && cu < 0.645) {
    if (ridge === "west") {
      if (cv > 0.69) cu = Math.min(cu, 0.382);
      else cv = Math.min(cv, 0.62);
    } else {
      cu = Math.max(cu, 0.652);
    }
  }

  // Keep inside West / East coastal contours
  if (ridge === "west" && cv > 0.72 && cu < 0.285) cu = 0.285;
  if (ridge === "west" && cv < 0.24 && cu < 0.245) cu = 0.245;
  if (ridge === "east" && cv > 0.66 && cu < 0.675) cu = 0.675;
  if (ridge === "east" && cv < 0.26 && cu > 0.818) cu = 0.818;

  return [cu, cv];
}

const COAST_BAYS = [
  { u: 0.145, v: 0.735, pierU: 0.165, pierV: 0.695, pierAngle: 2.35, color: "#60a5fa" },
  { u: 0.525, v: 0.115, pierU: 0.545, pierV: 0.145, pierAngle: -1.15, color: "#34d399" },
  { u: 0.865, v: 0.565, pierU: 0.832, pierV: 0.548, pierAngle: 0.25, color: "#c084fc" },
  { u: 0.415, v: 0.745, pierU: 0.452, pierV: 0.652, pierAngle: 0.72, color: "#fbbf24" },
] as const;

const DOMAIN_BIOME_TINTS: Record<string, [number, number, number]> = {
  "ai-agents": [1.0, 1.0, 1.0],
  "software-databases": [0.92, 1.0, 1.08],
  "data-analysis": [1.06, 0.99, 0.9],
  ontology: [1.01, 0.95, 1.07],
  quantitative: [0.9, 1.02, 1.05],
  finance: [1.06, 1.01, 0.91],
  economics: [1.05, 0.98, 0.92],
  law: [1.07, 1.02, 0.94],
  research: [0.94, 0.99, 1.06],
  industrial: [1.03, 0.97, 0.92],
  "product-research": [1.04, 1.0, 0.96],
  sales: [1.07, 0.98, 0.91],
  marketing: [1.06, 0.96, 0.97],
  management: [1.02, 1.0, 0.94],
  communication: [1.03, 1.01, 0.96],
  humanities: [1.05, 0.99, 0.93],
  creation: [1.04, 0.95, 1.03],
};

function cleanCourseShort(title: string): string {
  const head = title.split(/[：:]/)[0]?.trim() ?? title;
  if (head.length <= 9) return head;
  const firstClause = head.split(/[、，,]/)[0]?.trim() ?? head;
  if (firstClause.length >= 2 && firstClause.length <= 9) return firstClause;
  return head.slice(0, 8).replace(/[与和及的、，,]$/, "");
}

/**
 * Computes exact topological DAG depth + wing lineage + elevation-tier scenic slot assignment
 * for any domain so every course sits monotonically uphill of its prerequisites (South -> North).
 */
function assignDomainCourseSpots(
  coursesRaw: readonly (typeof curriculum.courses)[number][],
  isAi: boolean,
): Map<string, CourseSpotSpec> {
  const idSet = new Set(coursesRaw.map((c) => c.id));
  const rawById = new Map(coursesRaw.map((c) => [c.id, c]));
  const prereqsOf = (id: string) =>
    (rawById.get(id)?.prerequisiteCourseIds ?? []).filter((p) => idSet.has(p));

  // 1. Exact longest-path DAG depth
  const depthMemo = new Map<string, number>();
  const getDepth = (id: string, stack = new Set<string>()): number => {
    if (depthMemo.has(id)) return depthMemo.get(id)!;
    if (stack.has(id)) return 0;
    stack.add(id);
    const ps = prereqsOf(id);
    const d = ps.length === 0 ? 0 : 1 + Math.max(...ps.map((p) => getDepth(p, stack)));
    depthMemo.set(id, d);
    return d;
  };
  for (const c of coursesRaw) getDepth(c.id);

  // 2. Descendant counts (so main trunk branches get prime central road slots)
  const childrenMap = new Map<string, string[]>();
  for (const c of coursesRaw) {
    for (const p of prereqsOf(c.id)) {
      const arr = childrenMap.get(p) ?? [];
      arr.push(c.id);
      childrenMap.set(p, arr);
    }
  }
  const descCount = (id: string): number => {
    const visited = new Set<string>();
    const dfs = (cur: string) => {
      for (const ch of childrenMap.get(cur) ?? []) {
        if (!visited.has(ch)) {
          visited.add(ch);
          dfs(ch);
        }
      }
    };
    dfs(id);
    return visited.size;
  };

  // 3. Curated AI spots (with exact painted road tangents)
  const assigned = new Map<string, CourseSpotSpec>();
  if (isAi) {
    for (const c of coursesRaw) {
      const sp = COURSE_SPOTS[c.id];
      if (sp) assigned.set(c.id, sp);
    }
    if (assigned.size === coursesRaw.length) return assigned;
  }

  // 4. Generic topological elevation-tier placement for all 16 other domains
  const roots = coursesRaw
    .filter((c) => prereqsOf(c.id).length === 0)
    .sort((a, b) => descCount(b.id) - descCount(a.id));

  // Assign preferred wing (west vs east) for multi-root domains (e.g., software-databases)
  const wingPref = new Map<string, IslandRidge | null>();
  if (roots.length >= 2) {
    const westRoot = roots[0]!.id;
    const eastRoot = roots[1]!.id;
    const reachableFrom = (rootId: string) => {
      const set = new Set<string>([rootId]);
      const q = [rootId];
      while (q.length) {
        const cur = q.shift()!;
        for (const ch of childrenMap.get(cur) ?? []) {
          if (!set.has(ch)) {
            set.add(ch);
            q.push(ch);
          }
        }
      }
      return set;
    };
    const fromWest = reachableFrom(westRoot);
    const fromEast = reachableFrom(eastRoot);
    for (const c of coursesRaw) {
      if (c.id === westRoot) wingPref.set(c.id, "west");
      else if (c.id === eastRoot) wingPref.set(c.id, "east");
      else if (fromEast.has(c.id) && !fromWest.has(c.id)) wingPref.set(c.id, "east");
      else if (fromWest.has(c.id) && !fromEast.has(c.id)) wingPref.set(c.id, "west");
      else wingPref.set(c.id, null); // shared cross-wing capstone
    }
  } else {
    for (const c of coursesRaw) wingPref.set(c.id, null);
  }

  const maxDepth = Math.max(1, ...coursesRaw.map((c) => depthMemo.get(c.id) ?? 0));
  const usedSlots = new Set<number>();

  // Group by DAG depth strictly ascending (0 -> 1 -> 2 -> 3+)
  const ordered = [...coursesRaw].sort((a, b) => {
    const da = depthMemo.get(a.id) ?? 0;
    const db = depthMemo.get(b.id) ?? 0;
    if (da !== db) return da - db;
    // Trunk courses with more descendants picked first so they claim prime road positions
    return descCount(b.id) - descCount(a.id);
  });

  for (const c of ordered) {
    const depth = depthMemo.get(c.id) ?? 0;
    // Map DAG depth to geographic elevation tier (0..3)
    const desiredTier: 0 | 1 | 2 | 3 =
      depth === 0
        ? 0
        : maxDepth >= 3
          ? (Math.min(3, depth) as 1 | 2 | 3)
          : depth === maxDepth && descCount(c.id) === 0 && maxDepth >= 2
            ? 2
            : (Math.min(2, depth) as 1 | 2);

    const prefWing = wingPref.get(c.id) ?? null;
    const parentSpots = prereqsOf(c.id)
      .map((pid) => assigned.get(pid))
      .filter((s): s is CourseSpotSpec => Boolean(s));
    const targetU =
      parentSpots.length > 0
        ? parentSpots.reduce((acc, s) => acc + s.u, 0) / parentSpots.length
        : prefWing === "east"
          ? 0.745
          : 0.348;
    const minParentV =
      parentSpots.length > 0
        ? Math.min(...parentSpots.map((s) => s.v))
        : 0.85;

    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 0; i < TERRAIN_SLOTS.length; i++) {
      if (usedSlots.has(i)) continue;
      const sl = TERRAIN_SLOTS[i]!;
      const tierPenalty = Math.abs(sl.tier - desiredTier) * 2.2;
      const wingPenalty = prefWing && sl.ridge !== prefWing ? 1.4 : 0;
      // Strongly prefer slots uphill (lower v) than prerequisite parent
      const downhillPenalty = depth > 0 && sl.v > minParentV - 0.03 ? 1.8 : 0;
      const horizDist = Math.abs(sl.u - targetU) * 1.15;
      // Slightly favor spreading single-root Tier-1 branches evenly before jumping to Tier-2
      const score = tierPenalty + wingPenalty + downhillPenalty + horizDist;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    const slot = TERRAIN_SLOTS[bestIdx >= 0 ? bestIdx : 0]!;
    if (bestIdx >= 0) usedSlots.add(bestIdx);
    const rank = Math.min(3, depth) as 0 | 1 | 2 | 3;
    assigned.set(c.id, {
      u: slot.u,
      v: slot.v,
      rank,
      kind: depth === 0 ? "statue" : slot.kind,
      role: depth === 0 ? "起点主塔" : slot.role,
      ridge: slot.ridge,
      shortLabel: cleanCourseShort(c.title),
      trailDir: [0, -1], // Refined below once full course graph positions exist
    });
  }

  return assigned;
}

/**
 * Computes a course's geographic trail direction (in isotropic screen space)
 * flowing smoothly from incoming prerequisite -> course -> outgoing successor.
 */
function resolveCourseTrailDir(
  course: { id: string; u: number; v: number; prereqs: string[]; successors: string[] },
  spotMap: ReadonlyMap<string, CourseSpotSpec>,
  isAi: boolean,
): [number, number] {
  if (isAi && COURSE_SPOTS[course.id]) {
    const [dx, dy] = COURSE_SPOTS[course.id]!.trailDir;
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  }

  let vx = 0;
  let vy = 0;
  let count = 0;

  if (course.prereqs.length > 0) {
    let pu = 0;
    let pv = 0;
    let pc = 0;
    for (const pid of course.prereqs) {
      const p = spotMap.get(pid);
      if (p) {
        pu += p.u;
        pv += p.v;
        pc += 1;
      }
    }
    if (pc > 0) {
      const dx = (course.u - pu / pc) * ISLAND_ASPECT_RATIO;
      const dy = course.v - pv / pc;
      const l = Math.hypot(dx, dy) || 1;
      vx += dx / l;
      vy += dy / l;
      count += 1;
    }
  }

  if (course.successors.length > 0) {
    let su = 0;
    let sv = 0;
    let sc = 0;
    for (const sid of course.successors) {
      const s = spotMap.get(sid);
      if (s) {
        su += s.u;
        sv += s.v;
        sc += 1;
      }
    }
    if (sc > 0) {
      const dx = (su / sc - course.u) * ISLAND_ASPECT_RATIO;
      const dy = sv / sc - course.v;
      const l = Math.hypot(dx, dy) || 1;
      vx += dx / l;
      vy += dy / l;
      count += 1;
    }
  }

  if (count === 0 || Math.hypot(vx, vy) < 0.15) {
    // Default gentle uphill ascent biased slightly inward from coastal edges
    const inwardX = course.u < 0.25 ? 0.28 : course.u > 0.76 ? -0.28 : 0.12;
    const l = Math.hypot(inwardX, -0.95);
    return [inwardX / l, -0.95 / l];
  }

  const len = Math.hypot(vx, vy) || 1;
  return [vx / len, vy / len];
}

export function listIslandDomains(): IslandDomainSummary[] {
  const domainMeta = new Map(contentDomains.map((d) => [d.id, d.title]));
  const map = new Map<string, IslandDomainSummary>();
  for (const c of curriculum.courses) {
    const existing = map.get(c.domainId);
    if (existing) {
      existing.courseCount += 1;
      existing.lessonCount += c.lessons.length;
    } else {
      map.set(c.domainId, {
        id: c.domainId,
        title: domainMeta.get(c.domainId) ?? courseDomain(c),
        courseCount: 1,
        lessonCount: c.lessons.length,
        biomeTint: DOMAIN_BIOME_TINTS[c.domainId] ?? [1.0, 1.0, 1.0],
      });
    }
  }
  const priority = [
    "ai-agents",
    "software-databases",
    "ontology",
    "data-analysis",
    "quantitative",
    "finance",
    "law",
    "economics",
    "research",
    "product-research",
    "industrial",
  ];
  return Array.from(map.values()).sort((a, b) => {
    const ia = priority.indexOf(a.id);
    const ib = priority.indexOf(b.id);
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    }
    return b.courseCount - a.courseCount;
  });
}

const domainCache = new Map<string, AiIslandData>();

export async function buildDomainIslandData(
  requestedDomainId: string = "ai-agents",
): Promise<AiIslandData> {
  const domainCoursesRaw = curriculum.courses.filter(
    (c) => c.domainId === requestedDomainId,
  );
  const domainId =
    domainCoursesRaw.length > 0 ? requestedDomainId : "ai-agents";
  const cached = domainCache.get(domainId);
  if (cached) return cached;

  const domainNameById = new Map<string, string>(
    contentDomains.map((d) => [d.id, d.title]),
  );

  const coursesRaw = curriculum.courses.filter((c) => c.domainId === domainId);
  const courseIdSet = new Set(coursesRaw.map((c) => c.id));
  const isAi = domainId === "ai-agents";

  // 1. Assign terrain-verified elevation-tier course positions strictly by DAG depth
  const spotMap = assignDomainCourseSpots(coursesRaw, isAi);

  // Pre-build in-domain prereq/successor adjacency so every lesson trail knows its uphill flow vector
  const prereqsByCourse = new Map<string, string[]>();
  const successorsByCourse = new Map<string, string[]>();
  for (const c of coursesRaw) {
    const ps = c.prerequisiteCourseIds.filter((pid) => courseIdSet.has(pid));
    prereqsByCourse.set(c.id, ps);
    if (!successorsByCourse.has(c.id)) successorsByCourse.set(c.id, []);
  }
  for (const c of coursesRaw) {
    for (const pid of prereqsByCourse.get(c.id) ?? []) {
      const arr = successorsByCourse.get(pid) ?? [];
      arr.push(c.id);
      successorsByCourse.set(pid, arr);
    }
  }

  // Keep topological display order (roots -> advanced)
  const orderedRaw = [...coursesRaw].sort(
    (a, b) => (spotMap.get(a.id)?.rank ?? 0) - (spotMap.get(b.id)?.rank ?? 0),
  );

  const courses: IslandCourse[] = await Promise.all(
    orderedRaw.map(async (c, cIdx) => {
      const sp = spotMap.get(c.id)!;
      const prereqs = prereqsByCourse.get(c.id) ?? [];
      const successors = successorsByCourse.get(c.id) ?? [];

      // True directional ascent vector along painted road / prerequisite -> successor flow
      const [tx, ty] = resolveCourseTrailDir(
        { id: c.id, u: sp.u, v: sp.v, prereqs, successors },
        spotMap,
        isAi,
      );
      const nx = -ty;
      const ny = tx;
      const totalLessons = c.lessons.length;
      const stepIso =
        totalLessons <= 3 ? 0.033 : totalLessons === 4 ? 0.0285 : 0.0245;
      // Gentle natural mountain footpath S-curve (never erratic random zigzag!)
      const curveSign = cIdx % 2 === 0 ? 1 : -1;

      let labTitle: string | null = null;

      const lessons: IslandLesson[] = await Promise.all(
        c.lessons.map(async (l, idx) => {
          const spec =
            getUnitExperimentSpec(l.id) ??
            getUnitExperimentSpec(`public-course-${l.id}-1`);
          if (spec && !labTitle) {
            labTitle = `${spec.filename} · 实验`;
          }

          const pkg = await readCoursePackage(l.id);
          const md = pkg?.snapshot.lesson ?? "";
          const subtitle = pkg?.snapshot.unit.subtitle ?? "";
          const sections = md ? parseMarkdownSections(l.id, md) : [];
          const concepts = pkg?.concepts?.length ? pkg.concepts : l.concepts;
          const chapters = md ? readingSections(md, l.id).chapters : [];
          const conceptNodes: IslandConceptNode[] = concepts
            .slice(0, 6)
            .map((concept, cIdx2) => {
              const matched =
                chapters.find((ch) =>
                  `${ch.title} ${ch.body}`.includes(concept),
                ) ?? chapters[cIdx2 % Math.max(1, chapters.length)];
              const cleanSnippet = (matched?.body ?? subtitle ?? l.title)
                .replace(/```[\s\S]*?```/g, " ")
                .replace(/[#>*_`]/g, " ")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 150);
              return {
                id: conceptNodeId(l.id, concept),
                title: concept,
                iconKind: classifyConceptIcon(concept),
                lessonId: l.id,
                courseId: c.id,
                courseShort: sp.shortLabel,
                anchor: matched?.id ?? "",
                chapterTitle: matched?.title ?? l.title,
                snippet: cleanSnippet || subtitle || l.title,
              };
            });

          // Monotonic sequential placement: L1 at incoming entry -> L2 -> L3 -> ... uphill toward successor!
          const centered = idx - (totalLessons - 1) * 0.5;
          const along = centered * stepIso;
          const frac = totalLessons > 1 ? idx / (totalLessons - 1) : 0.5;
          const sway = Math.sin((frac - 0.5) * Math.PI * 1.45) * 0.0082 * curveSign;
          const rawU = sp.u + (tx * along + nx * sway) / ISLAND_ASPECT_RATIO;
          const rawV = sp.v + (ty * along + ny * sway);
          const [lu, lv] = clampToDryLand(rawU, rawV, sp.ridge);

          return {
            id: l.id,
            index: idx + 1,
            title: l.title,
            shortLabel: cleanLessonShort(l.title),
            subtitle,
            courseId: c.id,
            courseShort: sp.shortLabel,
            ridge: sp.ridge,
            u: lu,
            v: lv,
            seed: cIdx * 31 + idx * 7 + 3,
            concepts,
            conceptNodes,
            sections,
          };
        }),
      );

      return {
        id: c.id,
        title: c.title,
        shortLabel: sp.shortLabel,
        outcome: c.outcome,
        question: c.question,
        isRoot: prereqs.length === 0,
        prereqs,
        successors,
        labTitle,
        u: sp.u,
        v: sp.v,
        rank: sp.rank,
        kind: sp.kind,
        role: sp.role,
        ridge: sp.ridge,
        seed: cIdx * 17 + 11,
        lessons,
      };
    }),
  );

  // Build real enriched cross-lesson links touching this domain
  const links: IslandEvidenceLink[] = [];
  const portCounters = new Map<
    string,
    {
      total: number;
      samples: IslandDomainPort["samples"];
    }
  >();

  lessonLinks.forEach((lnk, idx) => {
    const fLoc = lessonLocation(lnk.from);
    const tLoc = lessonLocation(lnk.to);
    if (!fLoc || !tLoc) return;
    const fromInDomain = fLoc.course.domainId === domainId;
    const toInDomain = tLoc.course.domainId === domainId;
    if (!fromInDomain && !toInDomain) return;

    const item: IslandEvidenceLink = {
      id: `${domainId}-link-${idx}`,
      kind: lnk.kind,
      fromLessonId: fLoc.lesson.id,
      fromLessonTitle: fLoc.lesson.title,
      fromCourseId: fLoc.course.id,
      fromCourseTitle: fLoc.course.title,
      fromDomainId: fLoc.course.domainId,
      fromDomainName:
        domainNameById.get(fLoc.course.domainId) ?? courseDomain(fLoc.course),
      fromSection: lnk.fromSection,
      toLessonId: tLoc.lesson.id,
      toLessonTitle: tLoc.lesson.title,
      toCourseId: tLoc.course.id,
      toCourseTitle: tLoc.course.title,
      toDomainId: tLoc.course.domainId,
      toDomainName:
        domainNameById.get(tLoc.course.domainId) ?? courseDomain(tLoc.course),
      toSection: lnk.toSection,
      evidence: lnk.evidence,
    };
    links.push(item);

    if (fromInDomain !== toInDomain) {
      const otherDomain = fromInDomain ? item.toDomainId : item.fromDomainId;
      const entry = portCounters.get(otherDomain) ?? { total: 0, samples: [] };
      entry.total += 1;
      if (entry.samples.length < 4) {
        entry.samples.push({
          aiLessonId: fromInDomain ? item.fromLessonId : item.toLessonId,
          aiLessonTitle: fromInDomain ? item.fromLessonTitle : item.toLessonTitle,
          aiSection: fromInDomain ? item.fromSection : item.toSection,
          otherLessonId: fromInDomain ? item.toLessonId : item.fromLessonId,
          otherCourseTitle: fromInDomain ? item.toCourseTitle : item.fromCourseTitle,
          otherSection: fromInDomain ? item.toSection : item.fromSection,
          kind: item.kind,
          evidence: fromInDomain
            ? item.evidence
            : { from: item.evidence.to, to: item.evidence.from },
        });
      }
      portCounters.set(otherDomain, entry);
    }
  });

  // Assign coastal harbors: fixed iconic bays for AI, top 4 connected domains for all other domains
  const ports: IslandDomainPort[] = isAi
    ? Object.entries(PORT_SPECS).map(([otherId, sp]) => {
        const stats = portCounters.get(otherId) ?? { total: 0, samples: [] };
        return {
          domainId: otherId,
          name: domainNameById.get(otherId) ?? otherId,
          totalCount: stats.total,
          u: sp.u,
          v: sp.v,
          pierU: sp.pierU,
          pierV: sp.pierV,
          pierAngle: sp.pierAngle,
          color: sp.color,
          samples: stats.samples,
        };
      })
    : Array.from(portCounters.entries())
        .sort((a, b) => b[1].total - a[1].total)
        .slice(0, 4)
        .map(([otherId, stats], idx) => {
          const bay = COAST_BAYS[idx % COAST_BAYS.length]!;
          return {
            domainId: otherId,
            name: domainNameById.get(otherId) ?? otherId,
            totalCount: stats.total,
            u: bay.u,
            v: bay.v,
            pierU: bay.pierU,
            pierV: bay.pierV,
            pierAngle: bay.pierAngle,
            color: bay.color,
            samples: stats.samples,
          };
        });

  // Build real course-to-course knowledge relation graph (prerequisite + intra-domain application/contrast)
  const courseRelations: IslandCourseRelation[] = [];
  for (const c of courses) {
    for (const pid of c.prereqs) {
      courseRelations.push({
        id: `rel-prereq:${pid}:${c.id}`,
        fromCourseId: pid,
        toCourseId: c.id,
        kind: "prerequisite",
        count: 1,
        linkIds: [],
      });
    }
  }
  const crossCourseAgg = new Map<string, IslandCourseRelation>();
  for (const lk of links) {
    if (
      lk.fromDomainId === domainId &&
      lk.toDomainId === domainId &&
      lk.fromCourseId !== lk.toCourseId
    ) {
      const kind = lk.kind === "application" ? "application" : "contrast";
      const pairKey =
        kind === "contrast"
          ? [lk.fromCourseId, lk.toCourseId].sort().join("|") + ":contrast"
          : `${lk.fromCourseId}|${lk.toCourseId}:application`;
      const existing = crossCourseAgg.get(pairKey);
      if (existing) {
        existing.count += 1;
        existing.linkIds.push(lk.id);
      } else {
        crossCourseAgg.set(pairKey, {
          id: `rel-${kind}:${lk.fromCourseId}:${lk.toCourseId}`,
          fromCourseId: lk.fromCourseId,
          toCourseId: lk.toCourseId,
          kind,
          count: 1,
          linkIds: [lk.id],
        });
      }
    }
  }
  courseRelations.push(...crossCourseAgg.values());

  const built: AiIslandData = {
    domainId,
    domainTitle: domainNameById.get(domainId) ?? domainId,
    biomeTint: DOMAIN_BIOME_TINTS[domainId] ?? [1.0, 1.0, 1.0],
    hasEastFog: isAi,
    mapWidth: 2466,
    mapHeight: 1372,
    courses,
    courseRelations,
    links,
    ports,
  };
  domainCache.set(domainId, built);
  return built;
}

export async function buildAiIslandData(): Promise<AiIslandData> {
  return buildDomainIslandData("ai-agents");
}
