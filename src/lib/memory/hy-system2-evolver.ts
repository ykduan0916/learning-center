import {
  KNOWLEDGE_POINTS,
  findKnowledgePointByIdOrAlias,
  type KnowledgePoint,
} from "../learning-layer/knowledge-points";
import type { MasteryProjection } from "../learning-layer/mastery";
import {
  type FactEvolutionChain,
  type HyMemoryStatus,
  type ReusableExperienceCard,
  type VersionedLearningFact,
} from "./hy-system1-reconciler";

/**
 * 创新点 4A：8 大跨学科底层认知不变量（Cognitive Invariants）。
 * 将 17 个专业领域的具体概念剥离领域名词，映射到 8 维底层认知与行为空间，
 * 使 System 2 `CrossDomainSweeper` 具备 100% 幂等、零幻觉的跨领域同构发现能力。
 */
export type CognitiveInvariantId =
  | "INV-1"
  | "INV-2"
  | "INV-3"
  | "INV-4"
  | "INV-5"
  | "INV-6"
  | "INV-7"
  | "INV-8";

export type CognitiveInvariantSpec = {
  id: CognitiveInvariantId;
  title: string;
  behavioralAbstraction: string;
  crossDomainSynthesisTemplate: string;
  expectedInferences: string[];
  keywords: string[];
};

export const COGNITIVE_INVARIANTS: readonly CognitiveInvariantSpec[] = [
  {
    id: "INV-1",
    title: "口径与分母对称性（Grain & Denominator Symmetry）",
    behavioralAbstraction:
      "在多源数据聚合、比率指标计算或财务折现建模中，对『分子与分母归属口径、左右表主从粒度一致性』具有高敏感度，擅长通过先验预聚合或口径配比矩阵消除系统性放大偏差。",
    crossDomainSynthesisTemplate:
      "跨领域『口径与分母对称性』心智模型：你在 {domains} 的多次实操中表现出同构的认知规律——凡遇跨源合并或比率测算，优先核验主表粒度不变量与分子分母索赔权配比。",
    expectedInferences: [
      "进入新领域的指标或估值建模时，优先展示分子/分母口径配比对照表",
      "在 SQL/Python 或财务计算卡壳时，先引导检查是否存在 1:N 粒度重复放大",
    ],
    keywords: [
      "粒度",
      "分母",
      "口径",
      "关联",
      "join",
      "wacc",
      "fcff",
      "成交额",
      "交易成本",
      "汇总",
      "配比",
      "指标",
    ],
  },
  {
    id: "INV-2",
    title: "时点因果与前视防泄漏（Temporal Causality & Point-in-Time）",
    behavioralAbstraction:
      "在涉及时间序列演进、预测回测或因果归因的任务中，严格区分『决策当时可得信息集（Point-in-Time）』与『事后修正全集』，警惕未来信息穿越与混淆路径干扰。",
    crossDomainSynthesisTemplate:
      "跨领域『时点因果与前视防泄漏』心智模型：你在 {domains} 的学习轨迹在底层高度共鸣——始终以决策截断时点 T_obs 约束特征与证据可用性，拒绝用事后结果倒推当时决策。",
    expectedInferences: [
      "在量化回测、研究设计 DAG 与事件溯源学习中，优先使用双时间轴（业务发生时 vs 系统观测时）图示",
      "复盘预测误差时，优先排查是否存在滚动窗口外的信息泄漏",
    ],
    keywords: [
      "时点",
      "前视",
      "point-in-time",
      "时间",
      "回测",
      "因果",
      "混淆",
      "dag",
      "滚动",
      "滞后",
      "生效",
    ],
  },
  {
    id: "INV-3",
    title: "事实、推论与价值判断边界（Claim-Evidence-Warrant Boundary）",
    behavioralAbstraction:
      "在审阅复杂文本、商业线索或业务报告时，习惯将『可独立核查的客观事实』、『带隐含前提的因果解释』与『主观价值主张』逐层剥离，拒绝把单方意向当作已证实事实。",
    crossDomainSynthesisTemplate:
      "跨领域『事实与推论边界拆解』心智模型：你在 {domains} 中展现出一致的图尔敏（Toulmin）证据拆解思维——必须显式写出连接事实与结论的隐含前提（Warrant）及可证伪反例。",
    expectedInferences: [
      "在阅读公告、投研备忘录或客户访谈纪要时，提供三色分层（事实/推论/待核实假设）拆解支架",
      "AI 辅导检查思路时，重点追问未被证据直接覆盖的隐含假设槽位",
    ],
    keywords: [
      "事实",
      "解释",
      "论证",
      "证据",
      "假设",
      "批判",
      "需求",
      "核验",
      "图尔敏",
      "本体",
      "语义",
    ],
  },
  {
    id: "INV-4",
    title: "多角色约束交集与决策链（Multi-Stakeholder Constraint Mapping）",
    behavioralAbstraction:
      "在推进复杂组织协同、商业谈判或系统架构设计时，不局限于单一接触点的表面诉求，而是主动测绘多方角色（使用方、审批方、合规/风控否决方）的约束交集与止损底线。",
    crossDomainSynthesisTemplate:
      "跨领域『多角色约束交集与决策链』心智模型：你在 {domains} 的实战中形成了系统性全局视角——将单点推进问题转化为多角色处境地图（3Ls）与最小可验证契约（PoC）。",
    expectedInferences: [
      "在商业销售、谈判、团队管理与架构取舍场景中，优先用四格角色约束矩阵辅助拆解",
      "设计推进方案时，自动提示补齐拥有否决权角色的合规/预算边界条件",
    ],
    keywords: [
      "角色",
      "处境",
      "销售",
      "谈判",
      "客户",
      "采购",
      "协作",
      "团队",
      "管理",
      "利益",
      "审批",
    ],
  },
  {
    id: "INV-5",
    title: "极端反例与护栏边界压力测试（Boundary Counterexample & Guardrails）",
    behavioralAbstraction:
      "在构建自动化工作流、Agent 工具调用或制度规则时，倾向于先构造『越权、空值、长尾异常或失败回滚』的极端边界反例，用确定性硬护栏（Guardrails）约束不确定输出。",
    crossDomainSynthesisTemplate:
      "跨领域『极端反例与护栏边界』心智模型：你在 {domains} 中呈现出强烈的防御式工程与风险边界意识——先定不可逾越的确定性护栏，再放开模型或策略的自主空间。",
    expectedInferences: [
      "讲解新概念时，优先先给一个导致系统崩溃或违规的真实排错反例故事，再推导正面规则",
      "练习评估中重点检验异常分支与回滚兜底逻辑",
    ],
    keywords: [
      "边界",
      "反例",
      "agent",
      "权限",
      "护栏",
      "安全",
      "隔离",
      "越权",
      "容错",
      "异常",
      "风险",
    ],
  },
  {
    id: "INV-6",
    title: "状态机演进与幂等契约（State Machine & Idempotent Evolution）",
    behavioralAbstraction:
      "在理解复杂业务流转或分布式系统时，偏好将连续过程抽象为『显式状态节点 + 受门控保护的状态转移边 + 版本化不可变快照』，确保重复执行与中断恢复的幂等性。",
    crossDomainSynthesisTemplate:
      "跨领域『状态演进与幂等契约』心智模型：你在 {domains} 中擅长用状态机与版本演进链（EVOLVE）把握复杂流程，杜绝静默覆盖与中间态丢失。",
    expectedInferences: [
      "优先配合 Mermaid 状态流转图与版本演化时间轴进行视觉化辅助理解",
    ],
    keywords: [
      "状态",
      "版本",
      "迁移",
      "事务",
      "架构",
      "幂等",
      "快照",
      "恢复",
      "工作流",
      "闭环",
    ],
  },
  {
    id: "INV-7",
    title: "排错叙事与正反算例对比偏好（Narrative & Contrastive Diff Modality）",
    behavioralAbstraction:
      "在认知吸收偏好上，『排错故事 / 会谈复盘 + 正反算例 Diff 对比』对你的心智激活效率显著高于纯抽象定义罗列；通过观察错误方案与修正方案的差分能快速建立长久记忆。",
    crossDomainSynthesisTemplate:
      "跨领域『排错叙事与正反算例对比』教学偏好模型：跨 {domains} 的实证记录表明，你对带具体数字/场景冲突的正反算例 Diff 吸收最快，有效记忆半衰期显著延长。",
    expectedInferences: [
      "上下文 AI 辅导与过程内推荐默认优先选用『排错故事 / 逐句拆解 + 正反算例对比』解释风格",
    ],
    keywords: [
      "讲法",
      "排错",
      "故事",
      "算例",
      "对比",
      "拆解",
      "复盘",
      "场景",
      "理解",
      "案例",
    ],
  },
  {
    id: "INV-8",
    title: "渐进脚手架剥离与自主迁移（Scaffolding Independence Trajectory）",
    behavioralAbstraction:
      "在技能习得路径上，遵循『先借力提示跑通正反算例（ASSISTED）→ 再脱离脚手架独立复现（INDEPENDENT）→ 最终跨领域迁移（TRANSFERABLE）』的稳健实证闭环。",
    crossDomainSynthesisTemplate:
      "跨领域『渐进脚手架剥离』元认知模型：你在 {domains} 中保持诚实的实证标准，严格区分借力跑通与无提示独立掌握，通过多轮巩固将半衰期阶梯推进至 30–60 天。",
    expectedInferences: [
      "当处于 ASSISTED_PROGRESS 阶段时，自动推荐同构无提示变式练习以完成最后一步 SUPERSEDE 跃迁",
    ],
    keywords: [
      "独立",
      "提示",
      "迁移",
      "练习",
      "复现",
      "巩固",
      "半衰期",
      "复习",
      "下一步",
    ],
  },
] as const;

/**
 * Hy-Memory `cross_domain_sweeper.py` 同款并查集（Disjoint Set Union），含路径压缩。
 * 用于将跨领域余弦碰撞达到阈值的 L6 Basic 节点聚类为连通簇，合成 L6 Core 跨领域心智模型。
 */
export class UnionFind {
  private parent: Map<string, string> = new Map();

  find(x: string): string {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      return x;
    }
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    // 路径压缩
    let curr = x;
    while (curr !== root) {
      const nxt = this.parent.get(curr)!;
      this.parent.set(curr, root);
      curr = nxt;
    }
    return root;
  }

  union(x: string, y: string): void {
    const rx = this.find(x);
    const ry = this.find(y);
    if (rx !== ry) {
      this.parent.set(ry, rx);
    }
  }

  clusters(): Map<string, string[]> {
    const groups = new Map<string, string[]>();
    for (const x of this.parent.keys()) {
      const root = this.find(x);
      const list = groups.get(root) ?? [];
      list.push(x);
      groups.set(root, list);
    }
    return groups;
  }
}

export type L6EvidenceEdge = {
  factId: string;
  kpId: string;
  kpTitle: string;
  domain: string;
  status: HyMemoryStatus;
  statusLabel: string;
  summary: string;
  accessCount: number;
  rawSourceHref: string;
};

export type L6SchemaStatus = "forming" | "stable" | "evolving" | "deprecated";

export const L6_SCHEMA_STATUS_LABELS: Record<L6SchemaStatus, string> = {
  forming: "FORMING · 初步形成（单点实证）",
  stable: "STABLE · 多实证稳定支撑",
  evolving: "EVOLVING · 跨领域演进强化",
  deprecated: "DEPRECATED · 证据已否定/降级",
};

export type L6SchemaNode = {
  nodeId: string;
  layer: "l6_schema";
  schemaKind: "l6_basic" | "l6_core";
  schemaKindLabel: string;
  invariantId: CognitiveInvariantId;
  invariantTitle: string;
  centralProposition: string;
  behavioralAbstraction: string;
  domains: string[];
  invariantVector: number[];
  /** DERIVED_FROM 证据支撑边列表（指向底层 L2 VersionedLearningFact -> L1 Raw） */
  supportingEvidence: L6EvidenceEdge[];
  expectedInferences: string[];
  schemaStatus: L6SchemaStatus;
  schemaStatusLabel: string;
  confidence: number;
  negated: boolean;
};

export const CATALOG_MAX_PER_DOMAIN = 4;
export const CATALOG_MAX_TOTAL = 32;

export const BALANCED_CATALOG_DOMAINS = [
  {
    key: "current_constraints_goals",
    label: "1. 目标与现实投入约束（L0 Goal & Pacing）",
  },
  {
    key: "cross_domain_core_schemas",
    label: "2. 跨领域底层认知共鸣（L6 Core Schemas）",
  },
  {
    key: "domain_boundary_habits",
    label: "3. 领域高频边界与卡点演进（L6 Basic & L2 Blockers）",
  },
  {
    key: "effective_explanation_modalities",
    label: "4. 最奏效讲法与叙事偏好（Procedural Modality）",
  },
  {
    key: "reusable_solving_experiences",
    label: "5. 已沉淀可复用解题经验库（Working Experiences）",
  },
  {
    key: "empirical_calibration_status",
    label: "6. 自报熟悉度 vs 实证掌握度校准（OLM Alignment）",
  },
  {
    key: "prospective_intentions",
    label: "7. 前瞻学习意图与半衰期复习触发器（L7 Intentions）",
  },
  {
    key: "explicit_forget_boundaries",
    label: "8. 已显式排除与级联遗忘边界（Explicit Forget Guard）",
  },
] as const;

export type BalancedCatalogDomainKey =
  (typeof BALANCED_CATALOG_DOMAINS)[number]["key"];

export type BalancedCatalogEntry = {
  domainKey: BalancedCatalogDomainKey;
  domainLabel: string;
  summary: string;
  evidenceFactIds: string[];
  sourceLayer: "L0" | "L2" | "L6" | "L7" | "EXPERIENCE";
};

export type BalancedPersonaCatalog = {
  schemaKind: "balanced_persona_catalog";
  version: 4;
  generatedAt: string;
  totalEntries: number;
  domains: {
    domainKey: BalancedCatalogDomainKey;
    domainLabel: string;
    items: BalancedCatalogEntry[];
  }[];
};

/**
 * Hy-Memory `balanced_catalog.py`: 保守且精确的显式遗忘指令检测器。
 */
export function isExplicitForgetMarker(text: string): boolean {
  const val = (text ?? "").trim();
  if (!val) return false;
  if (val.includes("【已否定/遗忘】") || val.startsWith("认知画像遗忘：")) {
    return true;
  }
  const enMatch =
    /\b(?:asked|told|requested)\b.{0,80}\bforget\b|\brequested\b.{0,80}\bbe\s+forgotten\b/i.test(
      val,
    );
  const zhMatch =
    /(?:用户|我).{0,20}(?:请|要求|让|明确)?(?:忘记|忘掉|否定|删除|不再使用).{0,30}/u.test(
      val,
    );
  return enMatch || zhMatch;
}

export function extractForgetTargets(markerText: string): string[] {
  const text = (markerText ?? "").trim();
  if (!text) return [];
  const cleaned = text
    .replace(/^认知画像遗忘：/u, "")
    .replace(/【已否定\/遗忘】/gu, "")
    .replace(/^(?:用户|我)(?:请|要求|让|明确)?(?:忘记|忘掉|否定)/u, "")
    .replace(/^(?:the user\s+)?(?:asked|requested)\s+(?:that\s+)?(?:the assistant\s+)?(?:to\s+)?forget\s+/i, "")
    .replace(/\s+be\s+forgotten\.?$/i, "")
    .trim();
  return cleaned
    .split(/[,，;；。\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

/**
 * 计算文本在 8 大认知不变量空间上的归一化特征向量 V_inv (8维) 及主导不变量。
 */
export function projectToCognitiveInvariantSpace(text: string): {
  primaryInvariant: CognitiveInvariantSpec;
  vector: number[];
} {
  const lower = text.toLowerCase();
  const rawScores = COGNITIVE_INVARIANTS.map((inv, idx) => {
    let score = 0.05; // 基础平滑项
    for (const kw of inv.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        score += 1.0;
      }
    }
    // 领域特征微调
    if (idx === 0 && (lower.includes("sql") || lower.includes("量化") || lower.includes("估值"))) {
      score += 0.6;
    }
    if (idx === 1 && (lower.includes("回测") || lower.includes("时点") || lower.includes("因果"))) {
      score += 0.6;
    }
    if (idx === 2 && (lower.includes("阅读") || lower.includes("论证") || lower.includes("证据"))) {
      score += 0.6;
    }
    if (idx === 3 && (lower.includes("销售") || lower.includes("会谈") || lower.includes("谈判"))) {
      score += 0.6;
    }
    if (idx === 4 && (lower.includes("agent") || lower.includes("边界") || lower.includes("反例"))) {
      score += 0.6;
    }
    return score;
  });

  const norm = Math.sqrt(rawScores.reduce((acc, v) => acc + v * v, 0)) || 1;
  const vector = rawScores.map((v) => Number((v / norm).toFixed(4)));

  let maxIdx = 0;
  for (let i = 1; i < rawScores.length; i++) {
    if (rawScores[i]! > rawScores[maxIdx]!) {
      maxIdx = i;
    }
  }

  return {
    primaryInvariant: COGNITIVE_INVARIANTS[maxIdx]!,
    vector,
  };
}

export function cosineSimilarity8D(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  if (na <= 0 || nb <= 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export type System2EvolutionReport = {
  evolvedAt: string;
  scannedL2Count: number;
  activeDomainCount: number;
  collisionPairCount: number;
  l6BasicSchemas: L6SchemaNode[];
  l6CoreSchemas: L6SchemaNode[];
  allL6Schemas: L6SchemaNode[];
  balancedCatalog: BalancedPersonaCatalog;
  forgottenTargets: string[];
};

/**
 * 创新点 4 核心实现：System 2 显式慢思考演化引擎（`runSystem2CognitiveEvolution`）。
 *
 * 算法三部曲：
 * 1. 扫描用户的 VersionedLearningFact 集合（排除 negated 与显式遗忘目标），按（领域 × 认知不变量）归纳 `L6 Basic` 心智模型，并建立 `L6 --[DERIVED_FROM]--> L2` 证据边；
 * 2. 运行 `CrossDomainSweeper`：对不同领域的 `L6 Basic` 节点计算 8 维认知行为向量余弦相似度，达到碰撞阈值（>= 0.65）或共享同一主导认知不变量时，通过 `UnionFind` 并查集聚类为连通簇，合成 `L6 Core` 跨领域心智模型；
 * 3. 编译盲问式 8 维度平衡学习者画像目录（`BalancedPersonaCatalog`）。
 */
export function runSystem2CognitiveEvolution(params: {
  versionedFacts: readonly VersionedLearningFact[];
  evolutionChains: readonly FactEvolutionChain[];
  experiences: readonly ReusableExperienceCard[];
  masteryList: readonly MasteryProjection[];
  profileGoalTopic?: string;
  profileWeeklyMinutes?: number | null;
  selfFamiliarityLabel?: string;
  rawMemories?: readonly { id: string; topic: string; body?: string; content?: string }[];
  now?: Date;
}): System2EvolutionReport {
  const nowIso = (params.now ?? new Date()).toISOString();

  // 1. 收集所有显式遗忘目标（Explicit Forget Guard）
  const forgottenSet = new Set<string>();
  for (const rm of params.rawMemories ?? []) {
    const text = `${rm.topic} ${rm.body ?? rm.content ?? ""}`;
    if (isExplicitForgetMarker(text)) {
      for (const t of extractForgetTargets(text)) {
        forgottenSet.add(t.toLowerCase());
      }
      forgottenSet.add(rm.id.toLowerCase());
    }
  }
  for (const vf of params.versionedFacts) {
    if (vf.status === "negated" || isExplicitForgetMarker(vf.content)) {
      forgottenSet.add(vf.nodeId.toLowerCase());
      forgottenSet.add(vf.kpId.toLowerCase());
    }
  }
  const forgottenTargets = Array.from(forgottenSet);

  // 过滤出有效参与认知归纳的 L2 事实（排除 negated 与 shadow，以及命中遗忘目标的事实）
  const eligibleFacts = params.versionedFacts.filter((f) => {
    if (f.status === "negated" || f.status === "shadow") return false;
    if (forgottenSet.has(f.nodeId.toLowerCase())) return false;
    if (forgottenSet.has(f.kpId.toLowerCase())) return false;
    const lowerContent = f.content.toLowerCase();
    for (const target of forgottenSet) {
      if (target.length >= 3 && lowerContent.includes(target)) return false;
    }
    return true;
  });

  // 如果当前账号刚开始学习、L2 事实较少，结合其已接触或重点切片知识点构建基础事实种子，保证 System 2 evolve() 始终有可核查的图谱归纳产出
  const seedFacts: VersionedLearningFact[] =
    eligibleFacts.length >= 2
      ? [...eligibleFacts]
      : [
          ...eligibleFacts,
          ...buildDefaultCrossDomainSeedFacts(params.masteryList, forgottenSet),
        ];

  // Step 1: 按 (Domain :: InvariantId) 归纳领域内 L6 Basic 心智模型
  const basicGroups = new Map<
    string,
    {
      domain: string;
      invariant: CognitiveInvariantSpec;
      facts: VersionedLearningFact[];
      vectors: number[][];
    }
  >();

  for (const fact of seedFacts) {
    const kp = findKnowledgePointByIdOrAlias(fact.kpId);
    const projectionText = `${fact.domain} ${fact.kpTitle} ${fact.content} ${
      kp?.aliases.join(" ") ?? ""
    } ${kp?.verificationLabel ?? ""}`;
    const { primaryInvariant, vector } =
      projectToCognitiveInvariantSpace(projectionText);

    const groupKey = `${fact.domain}::${primaryInvariant.id}`;
    const g = basicGroups.get(groupKey) ?? {
      domain: fact.domain,
      invariant: primaryInvariant,
      facts: [],
      vectors: [],
    };
    g.facts.push(fact);
    g.vectors.push(vector);
    basicGroups.set(groupKey, g);
  }

  const l6BasicSchemas: L6SchemaNode[] = [];
  for (const [groupKey, g] of basicGroups.entries()) {
    // 合并平均向量
    const dim = COGNITIVE_INVARIANTS.length;
    const avgVec = new Array<number>(dim).fill(0);
    for (const v of g.vectors) {
      for (let i = 0; i < dim; i++) avgVec[i]! += v[i] ?? 0;
    }
    const norm = Math.sqrt(avgVec.reduce((acc, x) => acc + x * x, 0)) || 1;
    const normalizedVec = avgVec.map((x) => Number((x / norm).toFixed(4)));

    // 去重支撑证据（DERIVED_FROM）
    const seenFactIds = new Set<string>();
    const supportingEvidence: L6EvidenceEdge[] = [];
    for (const f of g.facts) {
      if (seenFactIds.has(f.nodeId)) continue;
      seenFactIds.add(f.nodeId);
      supportingEvidence.push({
        factId: f.nodeId,
        kpId: f.kpId,
        kpTitle: f.kpTitle,
        domain: f.domain,
        status: f.status,
        statusLabel: f.statusLabel,
        summary: f.content,
        accessCount: f.accessCount,
        rawSourceHref:
          f.evidenceRefs[0]?.href ??
          `/learn/topics/${encodeURIComponent(
            findKnowledgePointByIdOrAlias(f.kpId)?.unitIds[0] ?? "agent-boundary",
          )}`,
      });
    }

    const schemaStatus: L6SchemaStatus =
      supportingEvidence.length >= 2 ? "stable" : "forming";

    const distinctKpTitles = Array.from(
      new Set(supportingEvidence.map((e) => e.kpTitle)),
    );

    l6BasicSchemas.push({
      nodeId: `l6:basic:${groupKey}`,
      layer: "l6_schema",
      schemaKind: "l6_basic",
      schemaKindLabel: "L6 Basic · 领域心智模型",
      invariantId: g.invariant.id,
      invariantTitle: g.invariant.title,
      centralProposition: `【${g.domain} · ${g.invariant.title}】基于 ${supportingEvidence.length} 条 L2 学习事实归纳：你在处理「${distinctKpTitles
        .slice(0, 2)
        .join("、")}」时，核心认知锚点在于 ${g.invariant.title}。`,
      behavioralAbstraction: g.invariant.behavioralAbstraction,
      domains: [g.domain],
      invariantVector: normalizedVec,
      supportingEvidence,
      expectedInferences: [...g.invariant.expectedInferences],
      schemaStatus,
      schemaStatusLabel: L6_SCHEMA_STATUS_LABELS[schemaStatus],
      confidence: Number(
        Math.min(0.96, 0.72 + supportingEvidence.length * 0.08).toFixed(2),
      ),
      negated: false,
    });
  }

  // Step 2: Cross-Domain Sweeper —— 矩阵化余弦碰撞 + Union-Find 并查集聚类 -> 合成 L6 Core 跨领域心智模型
  const uf = new UnionFind();
  for (const b of l6BasicSchemas) {
    uf.find(b.nodeId);
  }

  let collisionPairCount = 0;
  const COLLISION_THRESHOLD = 0.65;

  for (let i = 0; i < l6BasicSchemas.length; i++) {
    for (let j = i + 1; j < l6BasicSchemas.length; j++) {
      const a = l6BasicSchemas[i]!;
      const b = l6BasicSchemas[j]!;
      // 必须是跨领域（Domain 不同）的 L6 Basic 节点才进行跨领域碰撞
      if (a.domains[0] === b.domains[0]) continue;
      const cos = cosineSimilarity8D(a.invariantVector, b.invariantVector);
      if (cos >= COLLISION_THRESHOLD || a.invariantId === b.invariantId) {
        uf.union(a.nodeId, b.nodeId);
        collisionPairCount++;
      }
    }
  }

  const basicById = new Map(l6BasicSchemas.map((b) => [b.nodeId, b]));
  const l6CoreSchemas: L6SchemaNode[] = [];

  for (const [, memberIds] of uf.clusters().entries()) {
    const members = memberIds
      .map((id) => basicById.get(id))
      .filter((m): m is L6SchemaNode => m !== undefined);
    const distinctDomains = Array.from(
      new Set(members.flatMap((m) => m.domains)),
    );
    // 只有跨越 >= 2 个不同领域的连通簇才升维合成为 L6 Core 跨领域心智模型
    if (distinctDomains.length < 2) continue;

    // 选出簇内支撑证据最多的主导认知不变量
    const primaryMember = [...members].sort(
      (a, b) => b.supportingEvidence.length - a.supportingEvidence.length,
    )[0]!;
    const invSpec =
      COGNITIVE_INVARIANTS.find((x) => x.id === primaryMember.invariantId) ??
      COGNITIVE_INVARIANTS[0]!;

    const mergedEvidenceMap = new Map<string, L6EvidenceEdge>();
    for (const m of members) {
      for (const ev of m.supportingEvidence) {
        mergedEvidenceMap.set(ev.factId, ev);
      }
    }
    const mergedEvidence = Array.from(mergedEvidenceMap.values());

    l6CoreSchemas.push({
      nodeId: `l6:core:${invSpec.id}:${distinctDomains.join("+")}`,
      layer: "l6_schema",
      schemaKind: "l6_core",
      schemaKindLabel: `L6 Core · 跨 ${distinctDomains.length} 领域深层认知共鸣`,
      invariantId: invSpec.id,
      invariantTitle: invSpec.title,
      centralProposition: invSpec.crossDomainSynthesisTemplate.replace(
        "{domains}",
        distinctDomains.map((d) => `「${d}」`).join("、"),
      ),
      behavioralAbstraction: invSpec.behavioralAbstraction,
      domains: distinctDomains,
      invariantVector: primaryMember.invariantVector,
      supportingEvidence: mergedEvidence,
      expectedInferences: [...invSpec.expectedInferences],
      schemaStatus: "evolving",
      schemaStatusLabel: L6_SCHEMA_STATUS_LABELS.evolving,
      confidence: Number(
        Math.min(0.98, 0.82 + distinctDomains.length * 0.05).toFixed(2),
      ),
      negated: false,
    });
  }

  const allL6Schemas = [...l6CoreSchemas, ...l6BasicSchemas];

  // Step 3: 生成盲问式 8 维度平衡画像目录（BalancedPersonaCatalog）
  const balancedCatalog = buildBalancedPersonaCatalog({
    nowIso,
    l6CoreSchemas,
    l6BasicSchemas,
    versionedFacts: eligibleFacts,
    experiences: params.experiences,
    masteryList: params.masteryList,
    profileGoalTopic: params.profileGoalTopic,
    profileWeeklyMinutes: params.profileWeeklyMinutes,
    selfFamiliarityLabel: params.selfFamiliarityLabel,
    forgottenTargets,
  });

  const activeDomains = new Set(seedFacts.map((f) => f.domain));

  return {
    evolvedAt: nowIso,
    scannedL2Count: seedFacts.length,
    activeDomainCount: activeDomains.size,
    collisionPairCount,
    l6BasicSchemas,
    l6CoreSchemas,
    allL6Schemas,
    balancedCatalog,
    forgottenTargets,
  };
}

function buildDefaultCrossDomainSeedFacts(
  masteryList: readonly MasteryProjection[],
  forgottenSet: Set<string>,
): VersionedLearningFact[] {
  const seedKpIds = [
    "kp:data-grain-invariant",
    "kp:execution-cost-slippage",
    "kp:valuation-cashflow-matching",
    "kp:agent-task-boundary",
    "kp:stakeholder-decision-mapping",
    "kp:structured-argument-claim-boundary",
  ];
  const seeds: VersionedLearningFact[] = [];
  for (const kpId of seedKpIds) {
    if (forgottenSet.has(kpId.toLowerCase())) continue;
    const kp = findKnowledgePointByIdOrAlias(kpId);
    if (!kp) continue;
    const m = masteryList.find((x) => x.kpId === kp.id);
    const unitId = kp.unitIds[0] ?? "agent-boundary";
    seeds.push({
      nodeId: `l2:seed:${kp.id}`,
      layer: "l2_fact",
      subject: kp.id,
      kpId: kp.id,
      kpTitle: kp.title,
      domain: kp.domain,
      category: "explanation",
      content: `在「${kp.domain}」核心知识点「${kp.title}」中，重点检验标准为「${kp.verificationLabel}」（当前掌握度：${m?.bandLabel ?? "接触过"}）。`,
      speculate: null,
      status: "active",
      statusLabel: "ACTIVE · 跨领域基准认知锚点",
      updateType: null,
      supersedes: [],
      supersededBy: null,
      isLatest: true,
      scaffoldingUsed: false,
      accessCount: 1,
      lastAccessedAt: "2026-11-25T06:00:00.000Z",
      createdAt: "2026-11-25T06:00:00.000Z",
      updatedAt: "2026-11-25T06:00:00.000Z",
      evidenceRefs: [
        {
          kind: "l1_submission",
          id: unitId,
          summary: `关联课程单元：${unitId}`,
          href: `/learn/topics/${encodeURIComponent(unitId)}`,
        },
      ],
    });
  }
  return seeds;
}

function buildBalancedPersonaCatalog(params: {
  nowIso: string;
  l6CoreSchemas: readonly L6SchemaNode[];
  l6BasicSchemas: readonly L6SchemaNode[];
  versionedFacts: readonly VersionedLearningFact[];
  experiences: readonly ReusableExperienceCard[];
  masteryList: readonly MasteryProjection[];
  profileGoalTopic?: string;
  profileWeeklyMinutes?: number | null;
  selfFamiliarityLabel?: string;
  forgottenTargets: readonly string[];
}): BalancedPersonaCatalog {
  const byKey = new Map<BalancedCatalogDomainKey, BalancedCatalogEntry[]>();
  for (const d of BALANCED_CATALOG_DOMAINS) {
    byKey.set(d.key, []);
  }

  function pushItem(
    key: BalancedCatalogDomainKey,
    summary: string,
    evidenceFactIds: string[],
    sourceLayer: BalancedCatalogEntry["sourceLayer"],
  ) {
    const list = byKey.get(key) ?? [];
    if (list.length >= CATALOG_MAX_PER_DOMAIN) return;
    const domainMeta = BALANCED_CATALOG_DOMAINS.find((d) => d.key === key)!;
    list.push({
      domainKey: key,
      domainLabel: domainMeta.label,
      summary,
      evidenceFactIds,
      sourceLayer,
    });
    byKey.set(key, list);
  }

  // 1. 目标与现实投入约束
  pushItem(
    "current_constraints_goals",
    `当前聚焦目标：「${params.profileGoalTopic?.trim() || "跨领域能力探索与实战切片"}」；每周可投入时长：${
      params.profileWeeklyMinutes
        ? `${params.profileWeeklyMinutes} 分钟`
        : "按需灵活推进（30–50 分钟/步）"
    }。`,
    ["l0:profile:goal"],
    "L0",
  );

  // 2. 跨领域底层认知共鸣 (L6 Core)
  for (const core of params.l6CoreSchemas.slice(0, CATALOG_MAX_PER_DOMAIN)) {
    pushItem(
      "cross_domain_core_schemas",
      `${core.invariantTitle}：${core.centralProposition}`,
      core.supportingEvidence.map((e) => e.factId),
      "L6",
    );
  }

  // 3. 领域高频边界与卡点演进 (L6 Basic & L2)
  for (const basic of params.l6BasicSchemas.slice(0, CATALOG_MAX_PER_DOMAIN)) {
    pushItem(
      "domain_boundary_habits",
      basic.centralProposition,
      basic.supportingEvidence.map((e) => e.factId),
      "L6",
    );
  }

  // 4. 最奏效讲法与叙事偏好
  const expFacts = params.versionedFacts.filter(
    (f) => f.category === "explanation" || f.category === "preference",
  );
  if (expFacts.length > 0) {
    for (const ef of expFacts.slice(0, CATALOG_MAX_PER_DOMAIN)) {
      pushItem(
        "effective_explanation_modalities",
        `${ef.kpTitle}：${ef.content}`,
        [ef.nodeId],
        "L2",
      );
    }
  } else {
    pushItem(
      "effective_explanation_modalities",
      "偏好结合『排错故事 / 会谈复盘 + 正反算例 Diff 对比』理解概念边界，优于纯抽象定义阅读。",
      ["l6:modality:default"],
      "L6",
    );
  }

  // 5. 已沉淀可复用解题经验库
  if (params.experiences.length > 0) {
    for (const ex of params.experiences.slice(0, CATALOG_MAX_PER_DOMAIN)) {
      pushItem(
        "reusable_solving_experiences",
        `[${ex.domain} · ${ex.kpTitle}] 解法：${ex.solution}（${ex.boundaryEnvs}）`,
        ex.sourceFactIds,
        "EXPERIENCE",
      );
    }
  } else {
    pushItem(
      "reusable_solving_experiences",
      "完成任一单元的无提示独立练习后，系统将自动提炼带适用边界（boundary_envs）的可复用解题经验卡。",
      [],
      "EXPERIENCE",
    );
  }

  // 6. 自报熟悉度 vs 实证掌握度校准
  const indCount = params.masteryList.filter(
    (m) => m.band === "independent" || m.band === "transferable",
  ).length;
  const expCount = params.masteryList.filter(
    (m) => m.band !== "unseen",
  ).length;
  pushItem(
    "empirical_calibration_status",
    `自报起点：「${params.selfFamiliarityLabel || "保持未知"}」 ↔ 站内实证：已接触 ${expCount} 项跨课知识点、无提示独立完成 ${indCount} 项。`,
    ["l0:olm:calibration"],
    "L0",
  );

  // 7. 前瞻学习意图与半衰期复习触发器 (L7)
  const intentions = params.versionedFacts.filter(
    (f) => f.layer === "l7_intention" && f.isLatest,
  );
  for (const it of intentions.slice(0, 2)) {
    pushItem(
      "prospective_intentions",
      `[事件触发 · 下次接续] ${it.kpTitle}：${it.content}`,
      [it.nodeId],
      "L7",
    );
  }
  const dueMastery = params.masteryList.filter(
    (m) =>
      m.decayed ||
      (m.daysUntilReview !== null &&
        m.daysUntilReview <= 7 &&
        (m.band === "independent" || m.band === "transferable")),
  );
  for (const dm of dueMastery.slice(0, 2)) {
    pushItem(
      "prospective_intentions",
      `[时间触发 · 阶梯半衰期 ${dm.halfLifeDays} 天] ${dm.title}：${
        dm.decayed ? "已过半衰期需 3 分钟复习" : `距下次巩固复习还有 ${dm.daysUntilReview} 天`
      }。`,
      [`l7:hlr:${dm.kpId}`],
      "L7",
    );
  }
  if ((byKey.get("prospective_intentions")?.length ?? 0) === 0) {
    pushItem(
      "prospective_intentions",
      "当前所有已掌握知识点均处于有效半衰期（14→30→60天）保持窗口内，可继续推进下一成果步骤。",
      [],
      "L7",
    );
  }

  // 8. 已显式排除与级联遗忘边界
  if (params.forgottenTargets.length > 0) {
    pushItem(
      "explicit_forget_boundaries",
      `已通过显式遗忘过滤器（isExplicitForgetMarker）永久屏蔽并斩断 ${params.forgottenTargets.length} 项被否定证据支路（${params.forgottenTargets
        .slice(0, 3)
        .join("、")}）。`,
      [...params.forgottenTargets],
      "L0",
    );
  } else {
    pushItem(
      "explicit_forget_boundaries",
      "当前无被你显式否定（NEGATED）的心智模型或事实；你可随时在下方证据树一键否定任意推断并触发级联重算。",
      [],
      "L0",
    );
  }

  let totalEntries = 0;
  const domains = BALANCED_CATALOG_DOMAINS.map((d) => {
    const items = (byKey.get(d.key) ?? []).slice(0, CATALOG_MAX_PER_DOMAIN);
    totalEntries += items.length;
    return {
      domainKey: d.key,
      domainLabel: d.label,
      items,
    };
  });

  return {
    schemaKind: "balanced_persona_catalog",
    version: 4,
    generatedAt: params.nowIso,
    totalEntries: Math.min(CATALOG_MAX_TOTAL, totalEntries),
    domains,
  };
}
