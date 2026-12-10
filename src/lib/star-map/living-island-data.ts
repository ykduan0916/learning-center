import { curriculum, courseDomain, lessonLocation } from "../curriculum/catalog";
import { readCoursePackage } from "../curriculum/content";
import { lessonLinks, type LessonLink } from "../curriculum/links";
import { getUnitExperimentSpec } from "../experiment/datasets";
import { contentDomains } from "../content-pipeline/domains";
import { readingSections } from "../learning/reading-presentation";
import { computeDomainCourseFogZones, type FogZoneId } from "./fog-rules";
import { conceptNodeId } from "./model";

export type IslandRidge = "west" | "east";
export type IslandLandmarkKind = "statue" | "domain" | "citadel" | "summit";
export type IslandBiomeKind =
  | "harbor"
  | "crossroads"
  | "forest"
  | "river"
  | "terraces"
  | "alpine";
export type RouteStyleKind =
  | "coastal_ferry_pier"
  | "imperial_highway"
  | "forest_boardwalk"
  | "river_bridge_causeway"
  | "cliff_stairway"
  | "alpine_snow_trail";
export type ConceptIconKind =
  | "shield"
  | "lock"
  | "filter"
  | "layers"
  | "scroll"
  | "scale"
  | "gear"
  | "vortex"
  | "crystal"
  | "lantern";
export type ConceptArchKind =
  | "gate"
  | "stele"
  | "courtyard"
  | "pavilion"
  | "bastion"
  | "sanctuary";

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
  archKind: ConceptArchKind;
  difficulty: 1 | 2 | 3;
  difficultyLabel: "入门" | "核心" | "高阶";
  /** World-space UV coordinates along the lesson's winding road */
  u: number;
  v: number;
  /** Nearest anchor on the cobblestone road centerline (for short stone entry path) */
  roadU: number;
  roadV: number;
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

export type IslandWorldRoute = {
  id: string;
  fromCourseId: string;
  toCourseId: string;
  style: RouteStyleKind;
  /** Smooth terrain-hugging world UV polyline (never straight lines across lake/cliffs) */
  pts: [number, number][];
  /** Optional bridge / ferry landmark along this route */
  crossing?: {
    kind: "stone_bridge" | "suspension_bridge" | "ferry_boat";
    u: number;
    v: number;
    angle: number;
  };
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
  fogZone: FogZoneId;
  biome: IslandBiomeKind;
  routeStyle: RouteStyleKind;
  u: number;
  v: number;
  /** World-space winding road polyline for this lesson's difficulty-ordered concepts */
  conceptRoad: [number, number][];
  /** True when conceptRoad walks directly along the island's native painted road spine */
  snappedToNativeRoad?: boolean;
  /** Optional local stream / ravine / chasm polyline crossed by a bridge along conceptRoad */
  crossingFeature?: {
    kind: "creek" | "ravine" | "crevasse";
    path: [number, number][];
    bridgeU: number;
    bridgeV: number;
    bridgeAngle: number;
  };
  /** Ideal camera framing center for viewing the full winding concept road */
  conceptCenterU: number;
  conceptCenterV: number;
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
  fogZone: FogZoneId;
  biome: IslandBiomeKind;
  routeStyle: RouteStyleKind;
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
  worldRoutes: IslandWorldRoute[];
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

/**
 * Sub-millimeter UV polylines of the native hand-painted dirt roads on `island-l1.jpg`.
 * Used BOTH to align West-peninsula courses/lessons/concepts onto the actual background road
 * (zero contradictory double-roads!) AND to progressively overpaint/upgrade that exact road surface
 * to infinite vector resolution as the camera zooms in!
 */
export const PAINTED_WEST_MAIN_SPINE: readonly [number, number][] = [
  [0.334, 0.788],
  [0.354, 0.798],
  [0.370, 0.786],
  [0.353, 0.770],
  [0.346, 0.754],
  [0.342, 0.738],
  [0.339, 0.712],
  [0.3345, 0.680],
  [0.3295, 0.652],
  [0.3245, 0.635],
  [0.301, 0.620],
  [0.276, 0.605],
  [0.274, 0.590],
  [0.2697, 0.575],
  [0.2662, 0.560],
  [0.2678, 0.545],
  [0.2701, 0.530],
  [0.2766, 0.515],
  [0.285, 0.500],
  [0.2972, 0.485],
  [0.304, 0.470],
  [0.3104, 0.455],
  [0.3266, 0.440],
  [0.3431, 0.425],
  [0.3548, 0.410],
  [0.3589, 0.395],
  [0.3581, 0.380],
  [0.3601, 0.365],
  [0.376, 0.348],
  [0.385, 0.335],
  [0.3753, 0.320],
  [0.3717, 0.305],
  [0.3694, 0.275],
  [0.3737, 0.260],
  [0.3788, 0.245],
  [0.3755, 0.230],
  [0.3684, 0.215],
];

export const PAINTED_WEST_SPUR_SW: readonly [number, number][] = [
  [0.276, 0.605],
  [0.272, 0.620],
  [0.260, 0.635],
  [0.249, 0.650],
  [0.235, 0.666],
];

export const PAINTED_WEST_SPUR_FOREST: readonly [number, number][] = [
  [0.2766, 0.515],
  [0.2551, 0.515],
  [0.2374, 0.500],
  [0.2046, 0.500],
  [0.190, 0.530],
];

export const ALL_PAINTED_WEST_ROADS: readonly (readonly [number, number][])[] = [
  PAINTED_WEST_MAIN_SPINE,
  PAINTED_WEST_SPUR_SW,
  PAINTED_WEST_SPUR_FOREST,
];

function projectOntoPolyline(
  u: number,
  v: number,
  poly: readonly [number, number][],
): { distIso: number; segIdx: number; t: number; pu: number; pv: number; arcAt: number; totalArc: number } {
  let bestDist = Infinity;
  let bestSeg = 0;
  let bestT = 0;
  let bestU = u;
  let bestV = v;
  let bestArc = 0;
  let accArc = 0;

  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, ay] = poly[i]!;
    const [bx, by] = poly[i + 1]!;
    const sdx = (bx - ax) * ISLAND_ASPECT_RATIO;
    const sdy = by - ay;
    const segLen2 = sdx * sdx + sdy * sdy;
    const segLen = Math.sqrt(segLen2);
    const pdx = (u - ax) * ISLAND_ASPECT_RATIO;
    const pdy = v - ay;
    const t = segLen2 > 1e-9 ? Math.max(0, Math.min(1, (pdx * sdx + pdy * sdy) / segLen2)) : 0;
    const pu = ax + (bx - ax) * t;
    const pv = ay + (by - ay) * t;
    const d = Math.hypot((u - pu) * ISLAND_ASPECT_RATIO, v - pv);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = i;
      bestT = t;
      bestU = pu;
      bestV = pv;
      bestArc = accArc + segLen * t;
    }
    accArc += segLen;
  }
  return {
    distIso: bestDist,
    segIdx: bestSeg,
    t: bestT,
    pu: bestU,
    pv: bestV,
    arcAt: bestArc,
    totalArc: Math.max(1e-6, accArc),
  };
}

function extractPolylineSlice(
  poly: readonly [number, number][],
  arcStart: number,
  arcEnd: number,
  samples = 24,
): [number, number][] {
  const cum = [0];
  for (let i = 1; i < poly.length; i++) {
    const [ax, ay] = poly[i - 1]!;
    const [bx, by] = poly[i]!;
    cum.push(cum[i - 1]! + Math.hypot((bx - ax) * ISLAND_ASPECT_RATIO, by - ay));
  }
  const total = cum[cum.length - 1] || 1e-6;
  const out: [number, number][] = [];
  for (let k = 0; k <= samples; k++) {
    const target = Math.max(0, Math.min(total, arcStart + ((arcEnd - arcStart) * k) / samples));
    let hi = 1;
    while (hi < cum.length - 1 && cum[hi]! < target) hi++;
    const lo = hi - 1;
    const span = Math.max(1e-8, cum[hi]! - cum[lo]!);
    const f = (target - cum[lo]!) / span;
    const a = poly[lo]!;
    const b = poly[hi]!;
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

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
  "指令层级、拒答门禁与置信度校准": "指令层级与拒答",
  "间接提示注入攻防与 NIST AI RMF 风险治理": "间接提示注入攻防",
  "提示注入攻防与纵深边界": "提示注入防御",
  "输出契约治理与灰度演进": "契约灰度治理",
  "上下文工程与三层 Agent 记忆架构": "三层 Agent 记忆",
  "MCP 工具协议与 Agent Skills 渐进式披露": "MCP 与 Skills",
  "A2A 跨智能体互操作开放协议": "A2A 跨体协议",
  "A2A 跨智能体协作协议与任务路由": "A2A 跨体协作",
  "有状态执行图（LangGraph）与上下文隔离": "LangGraph 状态图",
  "幂等工具执行、Checkpointer 状态持久化与 Human-in-the-Loop 审批中断": "检查点与人工审批",
  "多智能体拓扑与有向状态图编排": "状态图多体编排",
  "持久检查点与人机协同中断恢复": "检查点与人机协同",
  "多智能体循环死锁、预算熔断与级联幻觉隔离压测": "预算熔断与隔离",
  "分层黄金评测集与确定性指标设计": "黄金评测与指标",
  "LLM-as-a-Judge 偏差校正与人工标注一致性": "Judge 偏差校正",
  "路线 A 端到端上线收官实战": "端到端上线门禁",
  "结构感知分块与 Contextual Retrieval": "结构分块与召回",
  "混合召回、倒数秩次融合（RRF）与 Cross-Encoder 重排信噪比优化": "混合召回与重排",
  "RAG 证据溯源评测（Faithfulness / Context Recall）、抗冲突拒答与 GraphRAG / 语义层升级边界": "证据溯源与抗冲突",
  "混合召回、倒排 BM25 与向量检索边界": "混合召回边界",
  "RRF 融合、Cross-Encoder 重排与上下文压缩": "RRF 与重排压缩",
  "引用忠实度、幻觉核验与语料热更新": "忠实度与热更新",
  "经验风险最小化与偏差-方差分解": "经验风险与方差",
  "线性广义模型与正则化几何": "线性模型与正则",
  "梯度提升树（GBDT/XGBoost）与不平衡校准": "GBDT 与校准",
  "统计学习、经验风险与偏差-方差分解": "偏差与方差权衡",
  "正则化、核方法与决策树集成": "正则与树模型",
  "梯度提升树（GBDT）与概率校准": "GBDT 与校准",
  "自动微分与训练稳定性": "自动微分与稳定",
  "自动微分、反向传播与优化器动力学": "自动微分与优化",
  "Transformer 核心数学拆解": "Transformer 数学",
  "视觉-语言多模态融合与跨模态表征": "多模态投影对齐",
  "后训练对齐工程": "SFT / DPO 对齐",
  "BPE 分词动力学与上下文窗口退化": "分词与长窗退化",
  "参数高效微调（LoRA / QLoRA）数学与选型": "LoRA 微调选型",
  "参数高效微调与 LoRA / QLoRA 显存预算": "LoRA 微调预算",
  "合成数据、蒸馏与推理模型（RLVR / GRPO / Test-Time Compute）深度拆解": "蒸馏与推理缩放",
  "合成数据、蒸馏与测试时算力缩放": "蒸馏与测试缩放",
  "大模型推理服务架构": "Prefill/Decode",
  "大模型推理系统原理": "KV Cache / vLLM",
  "端侧与量化推理工程": "INT4 / AWQ 量化",
};

function cleanLessonShort(title: string): string {
  const head = title.split(/[：:]/)[0]?.trim() ?? title;
  if (LESSON_SHORT_MAP[head]) return LESSON_SHORT_MAP[head]!;
  if (head.includes("Coding")) return "沙盒隔离边界";
  if (head.length <= 10) return head;
  const firstClause = head.split(/[、，,（(]/)[0]?.trim() ?? head;
  if (firstClause.length >= 3 && firstClause.length <= 10) {
    return firstClause.replace(/[与和及的、，,]$/, "");
  }
  return head.slice(0, 9).replace(/[与和及的、，,（(]$/, "");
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
  if (/权限|最小|锁|认证|授权|密钥|隐私|门禁|拒答|熔断/.test(title)) {
    return "lock";
  }
  if (/拦截|外泄|过滤|校验|掩码|清洗|脱敏|重排|压缩|剪枝/.test(title)) {
    return "filter";
  }
  if (/隔离|分层|层级|双\s*LLM|多模态|投影|多智能体|记忆|架构|拓扑/.test(title)) {
    return "layers";
  }
  if (/安全|注入|沙盒|边界|契约|合规|法律|风控|防御|审计|RMF|治理/.test(title)) {
    return "shield";
  }
  if (/评测|指标|校准|验证|基准|归因|检验|概率|回归|因果|实验|对比|诊断|成本|收益|风险|定价|估值|方差|偏差|ECE|Pass/.test(title)) {
    return "scale";
  }
  if (/上下文|检索|语料|知识|文档|摘要|轨迹|证据|引用|本体|语义|索引|数据|SQL|表|库|账|录|谱|Schema/.test(title)) {
    return "scroll";
  }
  if (/工具|协议|MCP|A2A|服务|引擎|管道|系统|缓存|容器|集群|并发|进程|线程|接口|网络|存储|部署|工程|硬件/.test(title)) {
    return "gear";
  }
  if (/工作流|循环|编排|状态|路由|恢复|停止|图|调度|事务|一致|流|链路|周期|迭代|演化|重试/.test(title)) {
    return "vortex";
  }
  if (/模型|数学|梯度|量化|算力|蒸馏|向量|融合|推理|注意|Transformer|LoRA|微调|优化|编码|解码|算法|滤波/.test(title)) {
    return "crystal";
  }
  return "lantern";
}

function classifyCourseBiomeAndStyle(
  courseId: string,
  u: number,
  v: number,
  rank: 0 | 1 | 2 | 3,
  isAi: boolean,
): { biome: IslandBiomeKind; routeStyle: RouteStyleKind } {
  if (isAi) {
    const curated: Record<
      string,
      { biome: IslandBiomeKind; routeStyle: RouteStyleKind }
    > = {
      "ai-foundations": { biome: "harbor", routeStyle: "imperial_highway" },
      "structured-prompt-contracts": {
        biome: "crossroads",
        routeStyle: "imperial_highway",
      },
      "rag-evidence-reranking": {
        biome: "forest",
        routeStyle: "forest_boardwalk",
      },
      "ai-evaluation": {
        biome: "river",
        routeStyle: "river_bridge_causeway",
      },
      "agent-engineering": {
        biome: "terraces",
        routeStyle: "cliff_stairway",
      },
      "agent-memory-and-protocols": {
        biome: "river",
        routeStyle: "river_bridge_causeway",
      },
      "multi-agent-orchestration-safety": {
        biome: "alpine",
        routeStyle: "alpine_snow_trail",
      },
      "machine-learning": {
        biome: "harbor",
        routeStyle: "imperial_highway",
      },
      "deep-learning": {
        biome: "terraces",
        routeStyle: "cliff_stairway",
      },
      "llm-engineering": {
        biome: "alpine",
        routeStyle: "alpine_snow_trail",
      },
      "mcp-and-llm-inference-systems": {
        biome: "alpine",
        routeStyle: "alpine_snow_trail",
      },
    };
    if (curated[courseId]) return curated[courseId]!;
  }

  if (v > 0.66) return { biome: "harbor", routeStyle: "imperial_highway" };
  if (v < 0.28 || rank === 3) {
    return { biome: "alpine", routeStyle: "alpine_snow_trail" };
  }
  if (u >= 0.41 && u <= 0.61) {
    return { biome: "river", routeStyle: "river_bridge_causeway" };
  }
  if (u < 0.25) {
    return { biome: "forest", routeStyle: "forest_boardwalk" };
  }
  if (u > 0.61 || v < 0.45) {
    return { biome: "terraces", routeStyle: "cliff_stairway" };
  }
  return { biome: "crossroads", routeStyle: "imperial_highway" };
}

/** Smooth Catmull-Rom interpolation for world UV routes */
function catmullRomWorld(
  ctrl: readonly [number, number][],
  segs = 12,
): [number, number][] {
  if (ctrl.length < 2) return ctrl.map((p) => [p[0], p[1]]);
  const out: [number, number][] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)]!;
    const p1 = ctrl[i]!;
    const p2 = ctrl[i + 1]!;
    const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)]!;
    for (let k = 0; k < segs; k++) {
      const t = k / segs;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 *
          (2 * p1[0] +
            (-p0[0] + p2[0]) * t +
            (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
            (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 *
          (2 * p1[1] +
            (-p0[1] + p2[1]) * t +
            (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
            (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  const last = ctrl[ctrl.length - 1]!;
  out.push([last[0], last[1]]);
  return out;
}

/**
 * Builds a 100% connected island-wide world travel network linking EVERY course
 * via diverse terrain-authentic routes (stone bridges across the river, coastal bay ferries,
 * forest timber boardwalks, cliff staircases, flagstone highways, and alpine rope-bridge trails).
 */
function buildConnectedWorldRoutes(
  courses: readonly IslandCourse[],
  links: readonly IslandEvidenceLink[],
  isAi: boolean,
): IslandWorldRoute[] {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const pairSet = new Set<string>();
  const edgeSpecs: {
    fromId: string;
    toId: string;
    preferredStyle?: RouteStyleKind;
  }[] = [];

  const addPair = (a: string, b: string, preferredStyle?: RouteStyleKind) => {
    if (a === b || !byId.has(a) || !byId.has(b)) return;
    const key = [a, b].sort().join("|");
    if (pairSet.has(key)) return;
    pairSet.add(key);
    edgeSpecs.push({ fromId: a, toId: b, preferredStyle });
  };

  if (isAi) {
    // Curated complete AI continent travel network (ALL 11 courses woven together with diverse roads, bridges & bay ferry!)
    addPair("ai-foundations", "structured-prompt-contracts", "imperial_highway");
    addPair("ai-foundations", "ai-evaluation", "coastal_ferry_pier");
    addPair("structured-prompt-contracts", "rag-evidence-reranking", "forest_boardwalk");
    addPair("structured-prompt-contracts", "agent-engineering", "imperial_highway");
    addPair("ai-evaluation", "agent-engineering", "cliff_stairway");
    addPair("rag-evidence-reranking", "multi-agent-orchestration-safety", "alpine_snow_trail");
    addPair("agent-engineering", "agent-memory-and-protocols", "cliff_stairway");
    addPair("agent-memory-and-protocols", "multi-agent-orchestration-safety", "alpine_snow_trail");
    // Cross-river & lakeside stone arch bridges uniting West Oasis <-> East Highlands!
    addPair("ai-evaluation", "machine-learning", "river_bridge_causeway");
    addPair("agent-memory-and-protocols", "llm-engineering", "river_bridge_causeway");
    // East Highlands ascent network
    addPair("machine-learning", "deep-learning", "cliff_stairway");
    addPair("deep-learning", "llm-engineering", "cliff_stairway");
    addPair("deep-learning", "mcp-and-llm-inference-systems", "alpine_snow_trail");
    addPair("llm-engineering", "mcp-and-llm-inference-systems", "alpine_snow_trail");
  } else {
    // 1. Add non-redundant direct prerequisite edges (skipping A->C if A->B->C already exists)
    const ancMemo = new Map<string, Set<string>>();
    const getAnc = (id: string, stack = new Set<string>()): Set<string> => {
      if (ancMemo.has(id)) return ancMemo.get(id)!;
      const set = new Set<string>();
      if (stack.has(id)) return set;
      stack.add(id);
      const c = byId.get(id);
      for (const p of c?.prereqs ?? []) {
        set.add(p);
        for (const gp of getAnc(p, stack)) set.add(gp);
      }
      ancMemo.set(id, set);
      return set;
    };
    for (const c of courses) getAnc(c.id);

    for (const c of courses) {
      const directPrereqs = c.prereqs.filter(
        (p) =>
          !c.prereqs.some(
            (other) => other !== p && (ancMemo.get(other)?.has(p) ?? false),
          ),
      );
      for (const p of directPrereqs) addPair(p, c.id);
    }

    // 2. Ensure 100% graph connectivity across components (e.g., dual-root West <-> East bridge!)
    const adj = new Map<string, Set<string>>();
    const rebuildAdj = () => {
      adj.clear();
      for (const c of courses) adj.set(c.id, new Set());
      for (const e of edgeSpecs) {
        adj.get(e.fromId)?.add(e.toId);
        adj.get(e.toId)?.add(e.fromId);
      }
    };
    rebuildAdj();

    const getComponents = (): string[][] => {
      const seen = new Set<string>();
      const comps: string[][] = [];
      for (const c of courses) {
        if (seen.has(c.id)) continue;
        const comp: string[] = [];
        const q = [c.id];
        seen.add(c.id);
        while (q.length) {
          const cur = q.shift()!;
          comp.push(cur);
          for (const nb of adj.get(cur) ?? []) {
            if (!seen.has(nb)) {
              seen.add(nb);
              q.push(nb);
            }
          }
        }
        comps.push(comp);
      }
      return comps;
    };

    let comps = getComponents();
    while (comps.length > 1) {
      const compA = comps[0]!;
      let bestA = compA[0]!;
      let bestB = comps[1]![0]!;
      let bestD = Infinity;
      for (let ci = 1; ci < comps.length; ci++) {
        for (const aId of compA) {
          const ca = byId.get(aId)!;
          for (const bId of comps[ci]!) {
            const cb = byId.get(bId)!;
            const d = Math.hypot((ca.u - cb.u) * ISLAND_ASPECT_RATIO, ca.v - cb.v);
            if (d < bestD) {
              bestD = d;
              bestA = aId;
              bestB = bId;
            }
          }
        }
      }
      addPair(bestA, bestB, "river_bridge_causeway");
      rebuildAdj();
      comps = getComponents();
    }

    // 3. Connect degree-1 leaf branches into scenic loops (preferring real intra-domain evidence links!)
    const linkWeight = new Map<string, number>();
    for (const lk of links) {
      if (byId.has(lk.fromCourseId) && byId.has(lk.toCourseId)) {
        const k = [lk.fromCourseId, lk.toCourseId].sort().join("|");
        linkWeight.set(k, (linkWeight.get(k) ?? 0) + 1);
      }
    }
    for (const c of courses) {
      const deg = adj.get(c.id)?.size ?? 0;
      if (deg >= 2 || courses.length < 3) continue;
      let bestNb: string | null = null;
      let bestScore = Infinity;
      for (const other of courses) {
        if (other.id === c.id || adj.get(c.id)?.has(other.id)) continue;
        const d = Math.hypot((c.u - other.u) * ISLAND_ASPECT_RATIO, c.v - other.v);
        const k = [c.id, other.id].sort().join("|");
        const bonus = (linkWeight.get(k) ?? 0) > 0 ? -0.14 : 0;
        const wingPen = c.ridge !== other.ridge ? 0.22 : 0;
        const score = d + bonus + wingPen;
        if (score < bestScore) {
          bestScore = score;
          bestNb = other.id;
        }
      }
      if (bestNb) {
        addPair(c.id, bestNb);
        rebuildAdj();
      }
    }
  }

  // Convert each edgeSpec into a terrain-hugging world polyline with authentic style & bridge/ferry crossing
  return edgeSpecs.map((spec, idx) => {
    const a = byId.get(spec.fromId)!;
    const b = byId.get(spec.toId)!;
    const crossesRiver = a.ridge !== b.ridge;

    let style: RouteStyleKind = spec.preferredStyle ?? b.routeStyle;
    const ctrl: [number, number][] = [[a.u, a.v]];
    let crossing: IslandWorldRoute["crossing"];

    if (crossesRiver) {
      const avgV = (a.v + b.v) * 0.5;
      if (avgV < 0.30) {
        // North Isthmus / Lake-headland stone bridge
        const bu = 0.495;
        const bv = 0.198;
        ctrl.push([bu, bv]);
        style = "river_bridge_causeway";
        crossing = { kind: "stone_bridge", u: bu, v: bv, angle: 0.08 };
      } else if (avgV < 0.48) {
        // Upper painted river bridge (0.513, 0.392)
        ctrl.push([0.468, Math.min(0.42, a.v * 0.6 + 0.16)]);
        ctrl.push([0.513, 0.392]);
        ctrl.push([0.558, Math.min(0.42, b.v * 0.6 + 0.16)]);
        style = "river_bridge_causeway";
        crossing = { kind: "stone_bridge", u: 0.513, v: 0.392, angle: 0.32 };
      } else {
        // Lower painted river estuary stone bridge (0.509, 0.548) hugging sandy beach & valley pass!
        const westFirst = a.ridge === "west";
        if (westFirst) {
          ctrl.push([0.474, 0.562]);
          ctrl.push([0.509, 0.548]);
          ctrl.push([0.556, 0.602]);
          ctrl.push([0.648, 0.658]);
        } else {
          ctrl.push([0.648, 0.658]);
          ctrl.push([0.556, 0.602]);
          ctrl.push([0.509, 0.548]);
          ctrl.push([0.474, 0.562]);
        }
        style = "river_bridge_causeway";
        crossing = { kind: "stone_bridge", u: 0.509, v: 0.548, angle: -0.18 };
      }
    } else if (style === "coastal_ferry_pier" && Math.max(a.v, b.v) > 0.56) {
      // Coastal bay ferry arc curving gently over the turquoise south bay water!
      const mu = (a.u + b.u) * 0.5 + (a.ridge === "west" ? 0.038 : -0.035);
      const mv = (a.v + b.v) * 0.5 + 0.032;
      ctrl.push([mu, mv]);
      crossing = {
        kind: "ferry_boat",
        u: mu,
        v: mv,
        angle: Math.atan2(b.v - a.v, (b.u - a.u) * ISLAND_ASPECT_RATIO),
      };
    } else {
      // Check if both endpoints lie near the native painted West road spine — if so, trace THAT exact road!
      const pa = projectOntoPolyline(a.u, a.v, PAINTED_WEST_MAIN_SPINE);
      const pb = projectOntoPolyline(b.u, b.v, PAINTED_WEST_MAIN_SPINE);
      if (a.ridge === "west" && b.ridge === "west" && pa.distIso < 0.048 && pb.distIso < 0.048) {
        const sliced = extractPolylineSlice(PAINTED_WEST_MAIN_SPINE, pa.arcAt, pb.arcAt, 18);
        sliced[0] = [a.u, a.v];
        sliced[sliced.length - 1] = [b.u, b.v];
        return {
          id: `wroute:${a.id}:${b.id}`,
          fromCourseId: a.id,
          toCourseId: b.id,
          style,
          pts: sliced,
        };
      }

      // Organic terrain bend avoiding Emerald Lake (0.498, 0.286) & adding suspension bridge on alpine chasms
      let mu = (a.u + b.u) * 0.5;
      let mv = (a.v + b.v) * 0.5;
      const dx = (b.u - a.u) * ISLAND_ASPECT_RATIO;
      const dy = b.v - a.v;
      const dl = Math.hypot(dx, dy) || 1;
      const nx = -dy / dl;
      const ny = dx / dl;
      const bend = ((idx % 2 === 0 ? 1 : -1) * (0.014 + seededRand(idx * 37 + 11) * 0.016));
      mu += (nx * bend) / ISLAND_ASPECT_RATIO;
      mv += ny * bend;
      [mu, mv] = clampToDryLand(mu, mv, a.ridge);
      ctrl.push([mu, mv]);

      if (!spec.preferredStyle) {
        if (Math.min(a.v, b.v) < 0.27) style = "alpine_snow_trail";
        else if (Math.min(a.u, b.u) < 0.23) style = "forest_boardwalk";
        else if (Math.abs(a.v - b.v) > 0.16) style = "cliff_stairway";
        else style = "imperial_highway";
      }

      if (style === "alpine_snow_trail" && dl > 0.205) {
        crossing = {
          kind: "suspension_bridge",
          u: mu,
          v: mv,
          angle: Math.atan2(dy, dx),
        };
      }
    }

    ctrl.push([b.u, b.v]);
    const pts = catmullRomWorld(ctrl, 11);

    return {
      id: `wroute:${a.id}:${b.id}`,
      fromCourseId: a.id,
      toCourseId: b.id,
      style,
      pts,
      crossing,
    };
  });
}

function seededRand(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function scoreConceptDifficulty(title: string, idx: number, total: number): number {
  const base = total > 1 ? idx / (total - 1) : 0.5;
  let bias = 0;
  if (/基础|概念|定义|模型|输入|问题|入门|原理|工作流|提示注入|约束解码/.test(title)) {
    bias -= 0.08;
  }
  if (/RMF|治理|压测|熔断|审计|门禁|外泄|漂移|死锁|幻觉|重试边界|热更新|测试时|量化/.test(title)) {
    bias += 0.12;
  }
  return base + bias;
}

/**
 * Generates an organic, seeded, non-uniform winding mountain/village road for a lesson
 * and distributes its core concepts strictly along that road by ascending learning difficulty
 * (ZERO circular rings, ZERO symmetric horseshoes, ZERO uniform robotic spacing!).
 */
function buildDifficultyConceptRoad(params: {
  lu: number;
  lv: number;
  tx: number;
  ty: number;
  ridge: IslandRidge;
  biome: IslandBiomeKind;
  seed: number;
  rawConcepts: readonly {
    id: string;
    title: string;
    iconKind: ConceptIconKind;
    lessonId: string;
    courseId: string;
    courseShort: string;
    anchor: string;
    chapterTitle: string;
    snippet: string;
  }[];
}): {
  conceptRoad: [number, number][];
  snappedToNativeRoad?: boolean;
  crossingFeature?: IslandLesson["crossingFeature"];
  conceptCenterU: number;
  conceptCenterV: number;
  conceptNodes: IslandConceptNode[];
} {
  const { lu, lv, tx, ty, ridge, biome, seed, rawConcepts } = params;
  const n = rawConcepts.length;
  if (n === 0) {
    return {
      conceptRoad: [[lu, lv]],
      conceptCenterU: lu,
      conceptCenterV: lv,
      conceptNodes: [],
    };
  }

  // 1. Order concepts strictly by ascending learning difficulty (preserving natural chapter flow)
  const sorted = rawConcepts
    .map((rc, i) => ({
      rc,
      idx: i,
      score: scoreConceptDifficulty(rc.title, i, n),
    }))
    .sort((a, b) => a.score - b.score || a.idx - b.idx);

  // 2. If this lesson lies near a native painted road on the island (`ALL_PAINTED_WEST_ROADS`),
  // walk DIRECTLY along that painted background road (ZERO contradictory second road!)
  // Otherwise, generate a terrain-integrated winding path climbing uphill from (lu, lv).
  const roadLen = 0.056 + Math.min(6, n) * 0.0092;
  let conceptRoad: [number, number][] | null = null;
  let snappedToNativeRoad = false;

  if (ridge === "west" && biome !== "alpine") {
    const denseMain = catmullRomWorld(PAINTED_WEST_MAIN_SPINE, 4);
    const proj = projectOntoPolyline(lu, lv, denseMain);
    if (proj.distIso < 0.042) {
      const maxArc = proj.totalArc;
      let startArc = proj.arcAt;
      let endArc = Math.min(maxArc, startArc + roadLen);
      if (endArc - startArc < roadLen * 0.72) {
        startArc = Math.max(0, endArc - roadLen);
      }
      conceptRoad = extractPolylineSlice(denseMain, startArc, endArc, 28);
      snappedToNativeRoad = true;
    } else {
      const denseFor = catmullRomWorld(PAINTED_WEST_SPUR_FOREST, 5);
      const pf = projectOntoPolyline(lu, lv, denseFor);
      if (pf.distIso < 0.036) {
        const span = Math.min(pf.totalArc, roadLen);
        const s0 = Math.max(0, Math.min(pf.totalArc - span, pf.arcAt - span * 0.25));
        conceptRoad = extractPolylineSlice(denseFor, s0, s0 + span, 24);
        snappedToNativeRoad = true;
      }
    }
  }

  if (!conceptRoad) {
    const baseAng = Math.atan2(ty, tx);
    const turnJitter = (seededRand(seed * 13 + 5) - 0.5) * 0.75;
    const roadAng = baseAng + turnJitter;
    let rx = Math.cos(roadAng);
    let ry = Math.sin(roadAng);
    if (lu < 0.24 && rx < -0.25) rx = Math.abs(rx) * 0.85;
    if (lu > 0.76 && rx > 0.25) rx = -Math.abs(rx) * 0.85;
    if (lv < 0.24 && ry < -0.35) ry = Math.abs(ry) * 0.55;
    const rl = Math.hypot(rx, ry) || 1;
    rx /= rl;
    ry /= rl;
    const nx = -ry;
    const ny = rx;

    const bendDir = seededRand(seed * 19 + 7) > 0.5 ? 1 : -1;
    const b1 = (0.011 + seededRand(seed * 23 + 3) * 0.0085) * bendDir;
    const b2 = -(0.008 + seededRand(seed * 29 + 11) * 0.0095) * bendDir;
    const b3 = (0.007 + seededRand(seed * 37 + 13) * 0.0095) * bendDir;
    const b4 = -(0.003 + seededRand(seed * 41 + 17) * 0.0065) * bendDir;

    const ctrlIso: [number, number][] = [
      [0, 0],
      [rx * roadLen * 0.24 + nx * b1, ry * roadLen * 0.24 + ny * b1],
      [rx * roadLen * 0.52 + nx * b2, ry * roadLen * 0.52 + ny * b2],
      [rx * roadLen * 0.79 + nx * b3, ry * roadLen * 0.79 + ny * b3],
      [rx * roadLen * 1.02 + nx * b4, ry * roadLen * 1.02 + ny * b4],
    ];

    const sampledIso: [number, number][] = [];
    const segsPerSpan = 8;
    for (let s = 0; s < ctrlIso.length - 1; s++) {
      const p0 = ctrlIso[Math.max(0, s - 1)]!;
      const p1 = ctrlIso[s]!;
      const p2 = ctrlIso[s + 1]!;
      const p3 = ctrlIso[Math.min(ctrlIso.length - 1, s + 2)]!;
      for (let k = 0; k < segsPerSpan; k++) {
        const t = k / segsPerSpan;
        const t2 = t * t;
        const t3 = t2 * t;
        const ix =
          0.5 *
          (2 * p1[0] +
            (-p0[0] + p2[0]) * t +
            (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
            (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
        const iy =
          0.5 *
          (2 * p1[1] +
            (-p0[1] + p2[1]) * t +
            (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
            (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
        sampledIso.push([ix, iy]);
      }
    }
    sampledIso.push(ctrlIso[ctrlIso.length - 1]!);

    conceptRoad = sampledIso.map(([ix, iy]) =>
      clampToDryLand(lu + ix / ISLAND_ASPECT_RATIO, lv + iy, ridge),
    );
  }

  // Arc-length parameterization along the road spline
  const cumLen = [0];
  for (let i = 1; i < conceptRoad.length; i++) {
    const a = conceptRoad[i - 1]!;
    const b = conceptRoad[i]!;
    cumLen.push(
      cumLen[i - 1]! +
        Math.hypot((b[0] - a[0]) * ISLAND_ASPECT_RATIO, b[1] - a[1]),
    );
  }
  const totalRoadArc = cumLen[cumLen.length - 1] || 0.001;

  const sampleRoadAt = (frac: number) => {
    const target = Math.max(0, Math.min(1, frac)) * totalRoadArc;
    let hi = 1;
    while (hi < cumLen.length - 1 && cumLen[hi]! < target) hi++;
    const lo = hi - 1;
    const span = Math.max(1e-6, cumLen[hi]! - cumLen[lo]!);
    const t = (target - cumLen[lo]!) / span;
    const pA = conceptRoad[lo]!;
    const pB = conceptRoad[hi]!;
    const ru = pA[0] + (pB[0] - pA[0]) * t;
    const rv = pA[1] + (pB[1] - pA[1]) * t;
    const dx = (pB[0] - pA[0]) * ISLAND_ASPECT_RATIO;
    const dy = pB[1] - pA[1];
    const dl = Math.hypot(dx, dy) || 1;
    return { ru, rv, tx: dx / dl, ty: dy / dl, nx: -dy / dl, ny: dx / dl };
  };

  // 3. Organic non-uniform difficulty intervals along the road (s in [0.16, 0.94])
  const weights = sorted.map((_, i) => 0.68 + seededRand(seed * 53 + i * 31 + 9) * 0.72);
  const wSum = weights.reduce((a, b) => a + b, 0) || 1;
  const fracs: number[] = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const rawF =
      n === 1 ? 0.56 : 0.16 + ((acc + weights[i]! * 0.42) / wSum) * 0.78;
    acc += weights[i]!;
    fracs.push(rawF);
  }
  // Ensure strict monotonic progression with minimum step gap
  for (let i = 1; i < n; i++) {
    fracs[i] = Math.min(0.96, Math.max(fracs[i]!, fracs[i - 1]! + 0.11));
  }

  // Place each concept right beside the winding cobblestone road on an organic roadside courtyard
  let prevSide = seededRand(seed * 61 + 3) > 0.5 ? 1 : -1;
  const placed = sorted.map((item, i) => {
    const pt = sampleRoadAt(fracs[i]!);
    // Natural organic side choice (mostly alternates with occasional same-side scenic pair, never rigid!)
    const keepSameSide = i > 0 && seededRand(seed * 79 + i * 23) < 0.24;
    const side = keepSameSide ? prevSide : -prevSide;
    prevSide = side;
    const lat = (snappedToNativeRoad ? 0.0095 : 0.0072) + seededRand(seed * 89 + i * 37) * 0.0068;
    const [cu, cv] = clampToDryLand(
      pt.ru + (pt.nx * side * lat) / ISLAND_ASPECT_RATIO,
      pt.rv + pt.ny * side * lat,
      ridge,
    );

    const diffTier: 1 | 2 | 3 =
      n <= 2
        ? i === 0
          ? 1
          : 3
        : i < Math.ceil(n / 3)
          ? 1
          : i < Math.ceil((n * 2) / 3)
            ? 2
            : 3;
    const difficultyLabel: "入门" | "核心" | "高阶" =
      diffTier === 1 ? "入门" : diffTier === 2 ? "核心" : "高阶";
    const archKind: ConceptArchKind =
      diffTier === 1
        ? i === 0
          ? "gate"
          : "stele"
        : diffTier === 2
          ? i % 2 === 0
            ? "pavilion"
            : "courtyard"
          : i === n - 1
            ? "sanctuary"
            : "bastion";

    return {
      ...item.rc,
      archKind,
      difficulty: diffTier,
      difficultyLabel,
      u: cu,
      v: cv,
      roadU: pt.ru,
      roadV: pt.rv,
    };
  });

  // 4. Clean pairwise minimum-distance separation so labels never collide while staying roadside
  const minPairIso = 0.022;
  const minEntryIso = 0.022;
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < placed.length; i++) {
      const a = placed[i]!;
      // Keep clear of Entry Lesson Beacon at (lu, lv)
      const edx = (a.u - lu) * ISLAND_ASPECT_RATIO;
      const edy = a.v - lv;
      const ed = Math.hypot(edx, edy);
      if (ed < minEntryIso && ed > 1e-5) {
        const push = (minEntryIso - ed) * 0.65;
        const [nu, nv] = clampToDryLand(
          a.u + ((edx / ed) * push) / ISLAND_ASPECT_RATIO,
          a.v + (edy / ed) * push,
          ridge,
        );
        a.u = nu;
        a.v = nv;
      }
      for (let j = i + 1; j < placed.length; j++) {
        const b = placed[j]!;
        const dx = (b.u - a.u) * ISLAND_ASPECT_RATIO;
        const dy = b.v - a.v;
        const d = Math.hypot(dx, dy);
        if (d < minPairIso && d > 1e-5) {
          const push = (minPairIso - d) * 0.52;
          const ux = dx / d;
          const uy = dy / d;
          const [au, av] = clampToDryLand(
            a.u - (ux * push) / ISLAND_ASPECT_RATIO,
            a.v - uy * push,
            ridge,
          );
          const [bu, bv] = clampToDryLand(
            b.u + (ux * push) / ISLAND_ASPECT_RATIO,
            b.v + uy * push,
            ridge,
          );
          a.u = au;
          a.v = av;
          b.u = bu;
          b.v = bv;
        }
      }
    }
  }

  const trimmedRoad: [number, number][] = [];
  if (snappedToNativeRoad) {
    for (const pt of conceptRoad) trimmedRoad.push(pt);
  } else {
    const finalRoadFrac = fracs[fracs.length - 1] ?? 0.94;
    for (let i = 0; i < conceptRoad.length; i++) {
      const f = (cumLen[i] ?? 0) / totalRoadArc;
      if (f <= finalRoadFrac) trimmedRoad.push(conceptRoad[i]!);
    }
    const endSample = sampleRoadAt(finalRoadFrac);
    trimmedRoad.push([endSample.ru, endSample.rv]);
    const lastConcept = placed[placed.length - 1];
    if (lastConcept) {
      trimmedRoad.push([lastConcept.u, lastConcept.v]);
    }
  }

  // Optional meandering river creek / mountain ravine / glacier crevasse crossed by a bridge at mid-road!
  let crossingFeature: IslandLesson["crossingFeature"];
  const wantsCrossing =
    n >= 3 &&
    (biome === "river" ||
      biome === "terraces" ||
      biome === "alpine" ||
      (biome === "forest" && seed % 2 === 0) ||
      seed % 3 === 0);
  if (wantsCrossing) {
    const midIdx = Math.floor((n - 1) * 0.5);
    const midFrac =
      ((fracs[midIdx] ?? 0.46) + (fracs[Math.min(n - 1, midIdx + 1)] ?? 0.64)) *
      0.5;
    const midSample = sampleRoadAt(midFrac);
    const kind: "creek" | "ravine" | "crevasse" =
      biome === "alpine"
        ? "crevasse"
        : biome === "terraces"
          ? "ravine"
          : "creek";
    // Build a sinuous natural channel crossing perpendicular to the road at (midSample.ru, midSample.rv),
    // clamped cleanly inside dry land so mountain crevasses NEVER poke into the ocean!
    const cx = midSample.nx;
    const cy = midSample.ny;
    const span =
      kind === "crevasse" ? 0.032 : kind === "ravine" ? 0.035 : 0.044;
    const w1 = (seededRand(seed * 71 + 5) - 0.5) * 0.011;
    const w2 = (seededRand(seed * 83 + 9) - 0.5) * 0.011;
    const rawCtrl: [number, number][] = [
      [
        midSample.ru - (cx * span + midSample.tx * w1) / ISLAND_ASPECT_RATIO,
        midSample.rv - (cy * span + midSample.ty * w1),
      ],
      [
        midSample.ru - (cx * span * 0.45 - midSample.tx * w2) / ISLAND_ASPECT_RATIO,
        midSample.rv - (cy * span * 0.45 - midSample.ty * w2),
      ],
      [midSample.ru, midSample.rv],
      [
        midSample.ru + (cx * span * 0.45 + midSample.tx * w1) / ISLAND_ASPECT_RATIO,
        midSample.rv + (cy * span * 0.45 + midSample.ty * w1),
      ],
      [
        midSample.ru + (cx * span - midSample.tx * w2) / ISLAND_ASPECT_RATIO,
        midSample.rv + (cy * span - midSample.ty * w2),
      ],
    ];
    const cCtrl = rawCtrl.map(([u, v]) => clampToDryLand(u, v, ridge));
    const channelPath = catmullRomWorld(cCtrl, 7);
    crossingFeature = {
      kind,
      path: channelPath,
      bridgeU: midSample.ru,
      bridgeV: midSample.rv,
      bridgeAngle: Math.atan2(midSample.ty, midSample.tx),
    };

    // Keep every concept monument & label safely clear of the creek / ravine / crevasse banks
    // AND re-enforce pairwise label separation so nudged concepts never touch!
    const minBankClearIso = 0.016;
    for (let pass = 0; pass < 4; pass++) {
      for (const p of placed) {
        for (const [qu, qv] of channelPath) {
          const dx = (p.u - qu) * ISLAND_ASPECT_RATIO;
          const dy = p.v - qv;
          const d = Math.hypot(dx, dy);
          if (d < minBankClearIso && d > 1e-5) {
            const push = (minBankClearIso - d) * 0.75 + 0.001;
            const [nu, nv] = clampToDryLand(
              p.u + ((dx / d) * push) / ISLAND_ASPECT_RATIO,
              p.v + (dy / d) * push,
              ridge,
            );
            p.u = nu;
            p.v = nv;
          }
        }
      }
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
          const a = placed[i]!;
          const b = placed[j]!;
          const dx = (b.u - a.u) * ISLAND_ASPECT_RATIO;
          const dy = b.v - a.v;
          const d = Math.hypot(dx, dy);
          if (d < 0.022 && d > 1e-5) {
            const push = (0.022 - d) * 0.58;
            const ux = dx / d;
            const uy = dy / d;
            const [au, av] = clampToDryLand(
              a.u - (ux * push) / ISLAND_ASPECT_RATIO,
              a.v - uy * push,
              ridge,
            );
            const [bu, bv] = clampToDryLand(
              b.u + (ux * push) / ISLAND_ASPECT_RATIO,
              b.v + uy * push,
              ridge,
            );
            a.u = au;
            a.v = av;
            b.u = bu;
            b.v = bv;
          }
        }
      }
    }
  }

  // Framing center = balanced centroid of road entry + all concepts
  let sumU = lu;
  let sumV = lv;
  for (const p of placed) {
    sumU += p.u;
    sumV += p.v;
  }
  const conceptCenterU = sumU / (placed.length + 1);
  const conceptCenterV = sumV / (placed.length + 1);

  return {
    conceptRoad: trimmedRoad,
    snappedToNativeRoad,
    crossingFeature,
    conceptCenterU,
    conceptCenterV,
    conceptNodes: placed,
  };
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

  // 1. Assign terrain-verified elevation-tier course positions strictly by DAG depth + 4-zone fog partition
  const spotMap = assignDomainCourseSpots(coursesRaw, isAi);
  const fogZoneMap = computeDomainCourseFogZones(domainId);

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
      const fogZone = fogZoneMap.get(c.id) ?? 1;
      const { biome: courseBiome, routeStyle: courseRouteStyle } =
        classifyCourseBiomeAndStyle(c.id, sp.u, sp.v, sp.rank, isAi);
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

          // Monotonic sequential placement: L1 at incoming entry -> L2 -> L3 -> ... uphill toward successor!
          const centered = idx - (totalLessons - 1) * 0.5;
          const along = centered * stepIso;
          const frac = totalLessons > 1 ? idx / (totalLessons - 1) : 0.5;
          const sway = Math.sin((frac - 0.5) * Math.PI * 1.45) * 0.0082 * curveSign;
          const rawU = sp.u + (tx * along + nx * sway) / ISLAND_ASPECT_RATIO;
          const rawV = sp.v + (ty * along + ny * sway);
          let [lu, lv] = clampToDryLand(rawU, rawV, sp.ridge);
          // Snap West-meadow lessons directly onto the native painted road spine so L1->L2->L3 sit ON the real road!
          if (sp.ridge === "west" && courseBiome !== "alpine" && courseBiome !== "river") {
            const pMain = projectOntoPolyline(lu, lv, PAINTED_WEST_MAIN_SPINE);
            if (pMain.distIso < 0.032) {
              lu = pMain.pu;
              lv = pMain.pv;
            }
          }
          const lessonSeed = cIdx * 31 + idx * 7 + 3;

          const pkg = await readCoursePackage(l.id);
          const md = pkg?.snapshot.lesson ?? "";
          const subtitle = pkg?.snapshot.unit.subtitle ?? "";
          const sections = md ? parseMarkdownSections(l.id, md) : [];
          const concepts = pkg?.concepts?.length ? pkg.concepts : l.concepts;
          const chapters = md ? readingSections(md, l.id).chapters : [];
          const rawConceptItems = concepts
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

          // Keep lesson biome aligned with the actual painted geography underneath its parent course
          // (so Pine Forest courses ALWAYS render elevated cedar boardwalks, Terraces render carved cliff stairs,
          // Alpine peaks render snow trails & fire-braziers, River valleys render stone causeways, etc.)!
          const lessonBiome = courseBiome;
          const lessonRouteStyle = courseRouteStyle;

          const {
            conceptRoad,
            snappedToNativeRoad,
            crossingFeature,
            conceptCenterU,
            conceptCenterV,
            conceptNodes,
          } = buildDifficultyConceptRoad({
            lu,
            lv,
            tx,
            ty,
            ridge: sp.ridge,
            biome: lessonBiome,
            seed: lessonSeed,
            rawConcepts: rawConceptItems,
          });

          return {
            id: l.id,
            index: idx + 1,
            title: l.title,
            shortLabel: cleanLessonShort(l.title),
            subtitle,
            courseId: c.id,
            courseShort: sp.shortLabel,
            ridge: sp.ridge,
            fogZone,
            biome: lessonBiome,
            routeStyle: lessonRouteStyle,
            u: lu,
            v: lv,
            conceptRoad,
            snappedToNativeRoad,
            crossingFeature,
            conceptCenterU,
            conceptCenterV,
            seed: lessonSeed,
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
        fogZone,
        biome: courseBiome,
        routeStyle: courseRouteStyle,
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

  const worldRoutes = buildConnectedWorldRoutes(courses, links, isAi);

  const built: AiIslandData = {
    domainId,
    domainTitle: domainNameById.get(domainId) ?? domainId,
    biomeTint: DOMAIN_BIOME_TINTS[domainId] ?? [1.0, 1.0, 1.0],
    hasEastFog: true,
    mapWidth: 2466,
    mapHeight: 1372,
    courses,
    worldRoutes,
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
