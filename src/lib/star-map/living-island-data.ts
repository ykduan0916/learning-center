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
};

const COURSE_SPOTS: Record<string, CourseSpotSpec> = {
  "ai-foundations": {
    u: 0.345,
    v: 0.775,
    rank: 0,
    kind: "statue",
    role: "应用主塔 · 起点",
    ridge: "west",
    shortLabel: "AI 应用",
  },
  "structured-prompt-contracts": {
    u: 0.235,
    v: 0.565,
    rank: 2,
    kind: "citadel",
    role: "契约要塞",
    ridge: "west",
    shortLabel: "结构化契约",
  },
  "rag-evidence-reranking": {
    u: 0.18,
    v: 0.455,
    rank: 1,
    kind: "domain",
    role: "秘境实验室",
    ridge: "west",
    shortLabel: "RAG 检索重排",
  },
  "agent-engineering": {
    u: 0.36,
    v: 0.445,
    rank: 1,
    kind: "domain",
    role: "秘境实验室",
    ridge: "west",
    shortLabel: "Agent 工程",
  },
  "ai-evaluation": {
    u: 0.445,
    v: 0.545,
    rank: 1,
    kind: "domain",
    role: "河畔观星实验室",
    ridge: "west",
    shortLabel: "AI 评测校准",
  },
  "agent-memory-and-protocols": {
    u: 0.395,
    v: 0.21,
    rank: 2,
    kind: "citadel",
    role: "北崖记忆圣所",
    ridge: "west",
    shortLabel: "记忆与 MCP/A2A",
  },
  "multi-agent-orchestration-safety": {
    u: 0.25,
    v: 0.275,
    rank: 3,
    kind: "summit",
    role: "西北雪峰圣殿",
    ridge: "west",
    shortLabel: "多智能体编排",
  },
  "machine-learning": {
    u: 0.745,
    v: 0.675,
    rank: 0,
    kind: "statue",
    role: "原理主塔 · 起点",
    ridge: "east",
    shortLabel: "机器学习",
  },
  "deep-learning": {
    u: 0.695,
    v: 0.395,
    rank: 1,
    kind: "summit",
    role: "东崖梯田主峰",
    ridge: "east",
    shortLabel: "深度学习",
  },
  "llm-engineering": {
    u: 0.585,
    v: 0.215,
    rank: 2,
    kind: "citadel",
    role: "岩脊高原要塞",
    ridge: "east",
    shortLabel: "大模型工程",
  },
  "mcp-and-llm-inference-systems": {
    u: 0.79,
    v: 0.235,
    rank: 3,
    kind: "domain",
    role: "极北雪峰工坊",
    ridge: "east",
    shortLabel: "推理系统与量化",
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

// 16 verified walkable scenic slots across West Ridge & East Ridge for all domains
const WALKABLE_LAND_SLOTS: readonly {
  u: number;
  v: number;
  ridge: IslandRidge;
  kind: IslandLandmarkKind;
  role: string;
}[] = [
  { u: 0.345, v: 0.765, ridge: "west", kind: "statue", role: "起点主塔" },
  { u: 0.235, v: 0.565, ridge: "west", kind: "citadel", role: "西麓据点" },
  { u: 0.365, v: 0.455, ridge: "west", kind: "domain", role: "林间圣所" },
  { u: 0.445, v: 0.555, ridge: "west", kind: "domain", role: "河畔观台" },
  { u: 0.185, v: 0.445, ridge: "west", kind: "domain", role: "松林营地" },
  { u: 0.395, v: 0.225, ridge: "west", kind: "citadel", role: "北崖要塞" },
  { u: 0.255, v: 0.285, ridge: "west", kind: "summit", role: "西北雪殿" },
  { u: 0.735, v: 0.665, ridge: "east", kind: "statue", role: "东麓主塔" },
  { u: 0.695, v: 0.405, ridge: "east", kind: "summit", role: "东崖梯田" },
  { u: 0.595, v: 0.235, ridge: "east", kind: "citadel", role: "岩脊高原" },
  { u: 0.785, v: 0.255, ridge: "east", kind: "domain", role: "极北雪峰" },
  { u: 0.295, v: 0.655, ridge: "west", kind: "domain", role: "草坡驿站" },
  { u: 0.635, v: 0.545, ridge: "east", kind: "domain", role: "东岸石台" },
  { u: 0.315, v: 0.355, ridge: "west", kind: "citadel", role: "山谷工坊" },
  { u: 0.755, v: 0.525, ridge: "east", kind: "citadel", role: "砾岩堡垒" },
  { u: 0.585, v: 0.365, ridge: "east", kind: "domain", role: "明湖东岸" },
];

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

// Organic winding-trail offsets for lessons inside a course territory (NEVER a rigid compass circle!)
const ORGANIC_LESSON_PATH: readonly [number, number][] = [
  [-0.036, 0.018],
  [0.008, -0.029],
  [0.039, 0.024],
  [-0.024, -0.042],
  [0.032, -0.036],
  [-0.044, -0.012],
];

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

  // Sort non-AI courses topologically so root courses land on prime watchtower slots
  const orderedRaw = isAi
    ? coursesRaw
    : [...coursesRaw].sort(
        (a, b) =>
          a.prerequisiteCourseIds.filter((p) => courseIdSet.has(p)).length -
          b.prerequisiteCourseIds.filter((p) => courseIdSet.has(p)).length,
      );

  const courses: IslandCourse[] = await Promise.all(
    orderedRaw.map(async (c, cIdx) => {
      const slot = WALKABLE_LAND_SLOTS[cIdx % WALKABLE_LAND_SLOTS.length]!;
      const sp = (isAi ? COURSE_SPOTS[c.id] : undefined) ?? {
        u: slot.u,
        v: slot.v,
        rank: (c.prerequisiteCourseIds.length === 0
          ? 0
          : cIdx < 5
            ? 1
            : cIdx < 10
              ? 2
              : 3) as 0 | 1 | 2 | 3,
        kind: slot.kind,
        role: slot.role,
        ridge: slot.ridge,
        shortLabel: cleanCourseShort(c.title),
      };

      let labTitle: string | null = null;
      // Rotate organic lesson trail pattern gently per course so every cluster feels unique & terrain-hugging
      const trailFlip = cIdx % 2 === 0 ? 1 : -1;
      const rot = ((cIdx * 0.67) % 1.4) - 0.7;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);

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

          const [ou, ov] =
            ORGANIC_LESSON_PATH[idx % ORGANIC_LESSON_PATH.length]!;
          const du = (ou * cosR - ov * 0.65 * sinR) * trailFlip;
          const dv = (ou * sinR * 1.15 + ov * cosR) * 1.18;
          return {
            id: l.id,
            index: idx + 1,
            title: l.title,
            shortLabel: cleanLessonShort(l.title),
            subtitle,
            courseId: c.id,
            courseShort: sp.shortLabel,
            ridge: sp.ridge,
            u: Math.max(0.11, Math.min(0.89, sp.u + du)),
            v: Math.max(0.14, Math.min(0.86, sp.v + dv)),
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
        isRoot: c.prerequisiteCourseIds.filter((pid) => courseIdSet.has(pid)).length === 0,
        prereqs: c.prerequisiteCourseIds.filter((pid) => courseIdSet.has(pid)),
        successors: [],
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

  const courseMap = new Map(courses.map((c) => [c.id, c]));
  for (const c of courses) {
    for (const pid of c.prereqs) {
      const p = courseMap.get(pid);
      if (p) p.successors.push(c.id);
    }
  }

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
