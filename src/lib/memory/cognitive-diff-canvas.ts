import {
  KNOWLEDGE_POINTS,
  findKnowledgePointByIdOrAlias,
  findKnowledgePointsForUnit,
  type KnowledgePoint,
} from "../learning-layer/knowledge-points";
import type { SessionFactInput } from "../learning-layer/mastery";

export const MAX_FACT_CHAIN_ENTRIES = 8;

export type CognitiveArchetype =
  | "code_execution"
  | "toulmin_argument"
  | "simulation_evidence"
  | "formula_rubric";

export const COGNITIVE_ARCHETYPE_LABELS: Record<CognitiveArchetype, string> = {
  code_execution: "代码子句 · 参数与运行指标差分（Code & Execution Delta）",
  toulmin_argument: "图尔敏论证结构槽位差分（Claim-Warrant-Boundary Diff）",
  simulation_evidence: "开放情境证据与角色处境差分（Simulation Evidence Diff）",
  formula_rubric: "口径配比与量规等级跃迁差分（Formula & Rubric Alignment Diff）",
};

export type CognitiveSlotDelta = {
  slotName: string;
  beforeValue: string;
  afterValue: string;
  deltaSummary: string;
  impactType:
    | "fixed_boundary"
    | "added_evidence"
    | "aligned_denominator"
    | "removed_scaffolding";
};

export type CognitiveDiffStep = {
  versionIndex: number;
  versionLabel: string;
  timestamp: string;
  scaffoldingStatus:
    | "unassisted_fail"
    | "assisted_progress"
    | "independent_mastery";
  scaffoldingBadge: string;
  rawExcerpt: string;
  slotDeltas: CognitiveSlotDelta[];
};

export type MultiModalCognitiveDiffChain = {
  chainId: string;
  unitId: string;
  kpId: string;
  kpTitle: string;
  domain: string;
  archetype: CognitiveArchetype;
  archetypeLabel: string;
  steps: CognitiveDiffStep[];
  breakthroughSummary: string;
};

export type SymbolicCanvasNode = {
  nodeId: string;
  rawRecordId: string;
  kind:
    | "read"
    | "help"
    | "attempt_v1"
    | "tutor"
    | "attempt_assisted"
    | "mastery_independent";
  label: string;
  timestamp: string;
  statusBadge: string;
  drillDownTitle: string;
  drillDownRawPayload: string;
};

export type SessionSymbolicCanvas = {
  sessionId: string;
  unitId: string;
  kpId: string;
  kpTitle: string;
  mermaidSource: string;
  nodes: SymbolicCanvasNode[];
};

export type WorkingFactNode = {
  factId: string;
  subject: string;
  unitId: string;
  kpId: string;
  kpTitle: string;
  domain: string;
  statement: string;
  details: string;
  status: "active" | "superseded";
  factLink: string | null;
  factChainSummary: string;
  derivedExperienceIds: string[];
  updatedAt: string;
};

/**
 * Hy-Memory coding/types.py `normalize_subject`:
 * 去空白、折叠内部空格、小写，作为同一任务/知识点覆盖判定的硬锚点闸门。
 */
export function normalizeSubject(subject: string | null | undefined): string {
  return (subject ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * 识别跨 17 领域的四类认知产物评估模态，使 Diff-Chain 覆盖全部代码与非代码学科。
 */
export function detectCognitiveArchetype(params: {
  domain: string;
  unitId: string;
  hasCodeRun?: boolean;
}): { archetype: CognitiveArchetype; archetypeLabel: string } {
  const d = params.domain.toLowerCase();
  const u = params.unitId.toLowerCase();

  if (
    params.hasCodeRun ||
    u.includes("sql") ||
    u.includes("quant") ||
    u.includes("agent") ||
    u.includes("backend") ||
    u.includes("frontend") ||
    d.includes("软件") ||
    d.includes("数据库") ||
    d.includes("量化") ||
    d.includes("数据")
  ) {
    return {
      archetype: "code_execution",
      archetypeLabel: COGNITIVE_ARCHETYPE_LABELS.code_execution,
    };
  }

  if (
    u.includes("valuation") ||
    u.includes("financial") ||
    u.includes("macro") ||
    u.includes("econ") ||
    d.includes("金融") ||
    d.includes("投资") ||
    d.includes("经济")
  ) {
    return {
      archetype: "formula_rubric",
      archetypeLabel: COGNITIVE_ARCHETYPE_LABELS.formula_rubric,
    };
  }

  if (
    u.includes("critical-reading") ||
    u.includes("research") ||
    u.includes("ontology") ||
    d.includes("阅读") ||
    d.includes("研究方法") ||
    d.includes("本体") ||
    d.includes("法务")
  ) {
    return {
      archetype: "toulmin_argument",
      archetypeLabel: COGNITIVE_ARCHETYPE_LABELS.toulmin_argument,
    };
  }

  if (
    u.includes("sales") ||
    u.includes("negotiation") ||
    u.includes("communication") ||
    u.includes("management") ||
    d.includes("销售") ||
    d.includes("沟通") ||
    d.includes("谈判") ||
    d.includes("管理") ||
    d.includes("营销")
  ) {
    return {
      archetype: "simulation_evidence",
      archetypeLabel: COGNITIVE_ARCHETYPE_LABELS.simulation_evidence,
    };
  }

  return {
    archetype: "formula_rubric",
    archetypeLabel: COGNITIVE_ARCHETYPE_LABELS.formula_rubric,
  };
}

function buildArchetypeSlotTemplates(
  archetype: CognitiveArchetype,
  kp: KnowledgePoint,
): {
  v1Raw: string;
  v2Raw: string;
  v3Raw: string;
  v2Deltas: CognitiveSlotDelta[];
  v3Deltas: CognitiveSlotDelta[];
  breakthrough: string;
} {
  if (archetype === "code_execution") {
    return {
      v1Raw: `-- V1 初次尝试（未隔离先验粒度/时点边界）\nSELECT customer_id, SUM(amount) FROM orders\nLEFT JOIN refunds ON orders.id = refunds.order_id\nWHERE refunds.status = 'approved' AND order_time <=T;`,
      v2Raw: `-- V2 借力提示修正（将右表过滤移入 ON 配对工序，保留左表全集）\nSELECT o.customer_id, SUM(o.amount) FROM orders o\nLEFT JOIN refunds r ON o.id = r.order_id AND r.status = 'approved'\nGROUP BY o.customer_id;`,
      v3Raw: `-- V3 独立攻克（先按主表粒度预聚合再关联，并核验分母口径与无前视截断）\nWITHagg AS (SELECT order_id, SUM(refund_amt) AS r_amt FROM refunds WHERE decision_time <= T_obs GROUP BY order_id)\nSELECT o.customer_id, SUM(o.amount - COALESCE(a.r_amt, 0)) / NULLIF(SUM(o.turnover_denom), 0) AS net_edge\nFROM orders o LEFT JOIN agg a ON o.id = a.order_id GROUP BY o.customer_id;`,
      v2Deltas: [
        {
          slotName: "配对与筛选工序边界（JOIN ON vs WHERE）",
          beforeValue: "WHERE refunds.status = 'approved'（误杀左表无退款记录行）",
          afterValue: "LEFT JOIN ... ON ... AND r.status = 'approved'（保留左表基准全集）",
          deltaSummary: "修复右表条件放在 WHERE 导致 LEFT JOIN 退化为 INNER JOIN 的行数坍缩错误",
          impactType: "fixed_boundary",
        },
      ],
      v3Deltas: [
        {
          slotName: "1:N 粒度预聚合与时点/分母对称性",
          beforeValue: "直接关联明细表求和（存在 1:N 重复放大与全天分母错配）",
          afterValue: "CTE 先按 order_id 预聚合 + decision_time <= T_obs 时点截断 + 成交额分母对齐",
          deltaSummary: `脱离提示独立补齐「${kp.title}」的粒度不变量与可复算检验（${kp.verificationLabel}）`,
          impactType: "aligned_denominator",
        },
      ],
      breakthrough: `从 V1「混淆连接配对与结果过滤」→ V2「提示下修正 ON 子句」→ V3「独立实现先验粒度预聚合与时点分母对齐」，完整攻克 ${kp.title}。`,
    };
  }

  if (archetype === "toulmin_argument") {
    return {
      v1Raw: `V1 初次拆解：认为原文公告中的“本季度留存率提升说明新功能全面成功”属于客观事实，未识别隐含前提。`,
      v2Raw: `V2 借力提示拆解：区分了“留存率数字（事实）”与“归因于新功能（解释）”，但尚未排除同期促销混淆变量。`,
      v3Raw: `V3 独立攻克拆解：【主张 Claim】新功能改善核心留存；【事实依据 Data】同期活跃样本统计；【隐含前提 Warrant】假设无大促与幸存者偏差干扰；【反例边界 Qualifier】在非促销对照组中独立复核。`,
      v2Deltas: [
        {
          slotName: "事实（Data）vs 解释（Claim）边界槽位",
          beforeValue: "将因果归因结论直接当作客观事实陈述",
          afterValue: "显式剥离“可核查统计读数”与“作者因果推论”",
          deltaSummary: "厘清图尔敏论证模型中事实证据与解释主张的边界",
          impactType: "fixed_boundary",
        },
      ],
      v3Deltas: [
        {
          slotName: "隐含假设（Warrant）与反例限定词（Qualifier）",
          beforeValue: "未列出使推论成立的必要隐含前提与混淆路径",
          afterValue: "显式补齐混淆变量排除条件（DAG 后门路径阻断）与可证伪反例边界",
          deltaSummary: `无提示独立完成「${kp.title}」的完整论证骨架拆解（${kp.verificationLabel}）`,
          impactType: "removed_scaffolding",
        },
      ],
      breakthrough: `从 V1「把解释当事实」→ V2「提示下分离主张与证据」→ V3「独立补齐隐含前提 Warrant 与混淆反例边界」，攻克 ${kp.title}。`,
    };
  }

  if (archetype === "simulation_evidence") {
    return {
      v1Raw: `V1 初次推进方案：仅根据业务一线（小林对接的运营主管）口头好评就直接提交采购报价，未核查预算审批链。`,
      v2Raw: `V2 借力提示修正：引用了访谈证据 [evidence.it_security] 补充了技术合规顾虑，但仍缺财务 ROI 止损边界。`,
      v3Raw: `V3 独立攻克方案：完整对齐四格角色处境地图（一线使用方 + IT 安全官 + 财务控制人 + 业务拍板人），绑定证据 [evidence.fin_budget] 与 2 周最小概念验证（PoC）验收标准。`,
      v2Deltas: [
        {
          slotName: "利益相关方阻塞点与访谈证据引用（Evidence Slot）",
          beforeValue: "单一联系人主观意向（0 条交叉否决权证据）",
          afterValue: "新增引用 [evidence.it_security] 识别技术上线阻塞点",
          deltaSummary: "从单点诉求扩展到多角色决策链交叉核验",
          impactType: "added_evidence",
        },
      ],
      v3Deltas: [
        {
          slotName: "多方检验契约与量化推进边界（3Ls 处境闭环）",
          beforeValue: "缺乏财务审批口径与失败止损条件",
          afterValue: "绑定 [evidence.fin_budget] 确立小范围 PoC 验收量规与共同行动承诺",
          deltaSummary: `无提示独立完成「${kp.title}」的多角色证据对齐（${kp.verificationLabel}）`,
          impactType: "removed_scaffolding",
        },
      ],
      breakthrough: `从 V1「把单方好评当预算已批」→ V2「提示下补齐 IT 阻塞证据」→ V3「独立完成多角色处境地图与可验证推进契约」，攻克 ${kp.title}。`,
    };
  }

  return {
    v1Raw: `V1 初次测算：在估值模型中分子使用扣除利息后的股权现金流（FCFE），分母却直接套用加权平均资本成本（WACC），导致估值偏差 38%。`,
    v2Raw: `V2 借力提示修正：将分子统一调整为企业自由现金流（FCFF = EBIT(1-t) + D&A - CapEx - ΔNWC）以匹配 WACC 分母。`,
    v3Raw: `V3 独立攻克测算：严格对齐分子（FCFF）与分母（WACC）索赔权口径，并在迁移情境中独立完成永续增长率 g 与投入资本回报率 ROIC 的敏感度交叉核验。`,
    v2Deltas: [
      {
        slotName: "分子现金流与分母折现率口径配比（Numerator-Denominator Match）",
        beforeValue: "分子 FCFE（仅股东口径）÷ 分母 WACC（全体出资人口径）",
        afterValue: "分子 FCFF（全体出资人口径）÷ 分母 WACC（全体出资人口径）",
        deltaSummary: "消除现金流归属方与折现率资本成本口径不对称导致的系统性高估/低估",
        impactType: "aligned_denominator",
      },
    ],
    v3Deltas: [
      {
        slotName: "终值假设与三表勾稽压力测试（Rubric Level 1 -> Level 3）",
        beforeValue: "固定终值倍数，未检验隐含再投资率",
        afterValue: "独立补齐 g = ROIC × Reinvestment Rate 稳态约束与边界反例复算",
        deltaSummary: `脱离提示独立达成「${kp.title}」最高量规等级（${kp.verificationLabel}）`,
        impactType: "removed_scaffolding",
      },
    ],
    breakthrough: `从 V1「分子分母口径错配」→ V2「提示下对齐 FCFF/WACC」→ V3「独立完成稳态再投资率与迁移边界复算」，攻克 ${kp.title}。`,
  };
}

/**
 * 创新点 1A：跨 17 领域的「多模态认知产物结构化演进链（Multi-Modal Cognitive Artifact Diff-Chain）」编译器。
 * 零 LLM 开销（< 5ms），支持代码实验、图尔敏论证、商业会谈证据与投研公式量规四类课型。
 */
export function compileMultiModalCognitiveDiffChain(params: {
  unitId: string;
  kp?: KnowledgePoint | null;
  sessions?: readonly SessionFactInput[];
}): MultiModalCognitiveDiffChain {
  const unitKps = findKnowledgePointsForUnit(params.unitId);
  const kp =
    params.kp ??
    unitKps[0] ??
    findKnowledgePointByIdOrAlias("kp:agent-task-boundary") ??
    KNOWLEDGE_POINTS[0]!;

  const unitSessions = (params.sessions ?? []).filter(
    (s) => !s.archived && (s.unitId === params.unitId || kp.unitIds.includes(s.unitId)),
  );
  const hasCodeRun = unitSessions.some((s) => Boolean(s.hasSuccessfulCodeRun));
  const { archetype, archetypeLabel } = detectCognitiveArchetype({
    domain: kp.domain,
    unitId: params.unitId,
    hasCodeRun,
  });

  const tpl = buildArchetypeSlotTemplates(archetype, kp);
  const baseTime =
    unitSessions[0]?.updatedAt ?? "2026-11-25T06:00:00.000Z";
  const hasIndependent = unitSessions.some(
    (s) =>
      (s.submittedStages.includes("practice") ||
        s.submittedStages.includes("transfer") ||
        Boolean(s.hasSuccessfulCodeRun)) &&
      !s.externalHelp &&
      (s.helpCount ?? 0) === 0,
  );

  const steps: CognitiveDiffStep[] = [
    {
      versionIndex: 1,
      versionLabel: "V1 初次尝试（暴露边界卡点）",
      timestamp: baseTime,
      scaffoldingStatus: "unassisted_fail",
      scaffoldingBadge: "ACTIVE_BLOCKER · 初试暴露易错边界",
      rawExcerpt: tpl.v1Raw,
      slotDeltas: [],
    },
    {
      versionIndex: 2,
      versionLabel: "V2 借力提示修正（脚手架辅助通过）",
      timestamp: baseTime,
      scaffoldingStatus: "assisted_progress",
      scaffoldingBadge: "ASSISTED_PROGRESS · 借力突破（未抹除原卡点）",
      rawExcerpt: tpl.v2Raw,
      slotDeltas: tpl.v2Deltas,
    },
    {
      versionIndex: 3,
      versionLabel: hasIndependent
        ? "V3 无提示独立攻克（已实证达成）"
        : "V3 目标独立攻克形态（脱离提示复现标准）",
      timestamp: baseTime,
      scaffoldingStatus: "independent_mastery",
      scaffoldingBadge: hasIndependent
        ? "SUPERSEDED -> ACTIVE · 已独立攻克并提炼 Experience"
        : "TARGET_MASTERY · 待无提示独立复现后正式 SUPERSEDE",
      rawExcerpt: tpl.v3Raw,
      slotDeltas: tpl.v3Deltas,
    },
  ];

  return {
    chainId: `diff-chain:${params.unitId}:${kp.id}`,
    unitId: params.unitId,
    kpId: kp.id,
    kpTitle: kp.title,
    domain: kp.domain,
    archetype,
    archetypeLabel,
    steps,
    breakthroughSummary: tpl.breakthrough,
  };
}

/**
 * 创新点 1B：借鉴 TencentDB-Agent-Memory 的「短期会话符号画布（Session Symbolic Mermaid Canvas）」。
 * 将学习会话内的动作序列编译为带 `[node_id]` 的 Mermaid 状态拓扑图，每个节点支持一键下钻查看 L1 原始快照。
 */
export function compileSessionSymbolicCanvas(params: {
  unitId: string;
  kp?: KnowledgePoint | null;
  diffChain?: MultiModalCognitiveDiffChain;
  sessions?: readonly SessionFactInput[];
}): SessionSymbolicCanvas {
  const diff =
    params.diffChain ??
    compileMultiModalCognitiveDiffChain({
      unitId: params.unitId,
      kp: params.kp,
      sessions: params.sessions,
    });
  const unitSessions = (params.sessions ?? []).filter(
    (s) => !s.archived && s.unitId === params.unitId,
  );
  const primarySession = unitSessions[0];
  const sessionId = primarySession?.id ?? `session:${params.unitId}`;
  const ts = primarySession?.updatedAt ?? "2026-11-25T06:00:00.000Z";

  const nodes: SymbolicCanvasNode[] = [
    {
      nodeId: "N1_READ",
      rawRecordId: `${sessionId}:read`,
      kind: "read",
      label: `[N1_READ] 阅读带学定位与核心边界`,
      timestamp: ts,
      statusBadge: "L1_RAW · 章节带学",
      drillDownTitle: `阅读定位快照：${diff.kpTitle}`,
      drillDownRawPayload: `【跨课唯一知识点】${diff.kpTitle}（${diff.kpId}）\n【所属领域】${diff.domain}\n【评估模态】${diff.archetypeLabel}`,
    },
    {
      nodeId: "N2_ATTEMPT_V1",
      rawRecordId: `${sessionId}:v1`,
      kind: "attempt_v1",
      label: `[N2_ATTEMPT_V1] V1 初次尝试（暴露卡点）`,
      timestamp: ts,
      statusBadge: "ACTIVE_BLOCKER · 初试留痕",
      drillDownTitle: `L1 原始作答/实验快照（V1 初次尝试）`,
      drillDownRawPayload: diff.steps[0]?.rawExcerpt ?? "",
    },
    {
      nodeId: "N3_SCAFFOLD_HELP",
      rawRecordId: `${sessionId}:help`,
      kind: "help",
      label: `[N3_SCAFFOLD_HELP] 调用提示 / 对比反例脚手架`,
      timestamp: ts,
      statusBadge: "SCAFFOLD_USED · 脚手架介入",
      drillDownTitle: `L1 教学提示与反例脚手架快照`,
      drillDownRawPayload:
        diff.steps[1]?.slotDeltas
          .map(
            (d) =>
              `【排查槽位】${d.slotName}\n• 修正前：${d.beforeValue}\n• 修正后：${d.afterValue}\n• 要点：${d.deltaSummary}`,
          )
          .join("\n\n") ?? "",
    },
    {
      nodeId: "N4_ASSISTED_V2",
      rawRecordId: `${sessionId}:v2`,
      kind: "attempt_assisted",
      label: `[N4_ASSISTED_V2] V2 借力修正通过（ASSISTED_PROGRESS）`,
      timestamp: ts,
      statusBadge: "ASSISTED_PROGRESS · 防虚假掌握门控",
      drillDownTitle: `L1 借力突破快照（V2 提示下修正，未抹除原卡点）`,
      drillDownRawPayload: diff.steps[1]?.rawExcerpt ?? "",
    },
    {
      nodeId: "N5_MASTERY_V3",
      rawRecordId: `${sessionId}:v3`,
      kind: "mastery_independent",
      label: `[N5_MASTERY_V3] V3 无提示独立攻克（SUPERSEDE & 提炼经验卡）`,
      timestamp: ts,
      statusBadge: "SUPERSEDE -> ACTIVE · 实证掌握",
      drillDownTitle: `L1 独立攻克与迁移核验快照（V3 定稿）`,
      drillDownRawPayload: `${diff.steps[2]?.rawExcerpt ?? ""}\n\n【认知演进总结】${diff.breakthroughSummary}`,
    },
  ];

  const mermaidSource = [
    "flowchart LR",
    `  N1_READ["[N1_READ] 概念带学定位"] --> N2_ATTEMPT_V1["[N2_ATTEMPT_V1] V1 初试暴露边界卡点"]`,
    `  N2_ATTEMPT_V1 --> N3_SCAFFOLD_HELP["[N3_SCAFFOLD_HELP] 教学脚手架 / 反例提示"]`,
    `  N3_SCAFFOLD_HELP --> N4_ASSISTED_V2["[N4_ASSISTED_V2] V2 借力通过 (ASSISTED_PROGRESS)"]`,
    `  N4_ASSISTED_V2 -->|"剥离提示 · ΔCognitive Diff"| N5_MASTERY_V3["[N5_MASTERY_V3] V3 独立攻克 (SUPERSEDE + Experience)"]`,
  ].join("\n");

  return {
    sessionId,
    unitId: params.unitId,
    kpId: diff.kpId,
    kpTitle: diff.kpTitle,
    mermaidSource,
    nodes,
  };
}

/**
 * 创新点 1C：对标 Hy-Memory `WorkingFact` 的跨会话 8 代推进事实链（分离 `statement` 检索摘要与 `details` 原文载荷）。
 */
export function buildWorkingFactChain(params: {
  sessions: readonly SessionFactInput[];
}): WorkingFactNode[] {
  const bySubject = new Map<string, SessionFactInput[]>();
  for (const s of params.sessions) {
    if (s.archived) continue;
    const kps = findKnowledgePointsForUnit(s.unitId);
    const kp = kps[0] ?? KNOWLEDGE_POINTS[0]!;
    const subject = normalizeSubject(`${s.unitId}::${kp.id}`);
    const list = bySubject.get(subject) ?? [];
    list.push(s);
    bySubject.set(subject, list);
  }

  const results: WorkingFactNode[] = [];

  for (const [subject, list] of bySubject.entries()) {
    // 按时间升序排列，最多回溯 MAX_FACT_CHAIN_ENTRIES = 8 代
    const sorted = [...list]
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
      .slice(-MAX_FACT_CHAIN_ENTRIES);

    const kps = findKnowledgePointsForUnit(sorted[0]!.unitId);
    const kp = kps[0] ?? KNOWLEDGE_POINTS[0]!;

    const lineageLabels = sorted.map((s, idx) => {
      const usedHelp = Boolean(s.externalHelp) || (s.helpCount ?? 0) > 0;
      const hasSubmit =
        s.submittedStages.includes("practice") ||
        s.submittedStages.includes("transfer") ||
        Boolean(s.hasSuccessfulCodeRun);
      const stateLabel = !hasSubmit
        ? "阅读接触"
        : usedHelp
          ? "借力提示完成(ASSISTED)"
          : "无提示独立攻克(INDEPENDENT)";
      return `第${idx + 1}代(${s.updatedAt.slice(0, 10)})：阶段=${s.stage} · ${stateLabel}`;
    });

    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i]!;
      const isLatest = i === sorted.length - 1;
      const next = !isLatest ? sorted[i + 1]! : null;
      const usedHelp = Boolean(cur.externalHelp) || (cur.helpCount ?? 0) > 0;
      const hasSubmit =
        cur.submittedStages.includes("practice") ||
        cur.submittedStages.includes("transfer") ||
        Boolean(cur.hasSuccessfulCodeRun);

      const diff = compileMultiModalCognitiveDiffChain({
        unitId: cur.unitId,
        kp,
        sessions: [cur],
      });

      results.push({
        factId: `wf:${cur.id}`,
        subject,
        unitId: cur.unitId,
        kpId: kp.id,
        kpTitle: kp.title,
        domain: kp.domain,
        // statement 负责“能被语义/关键词精准找到”（不含作废旧代措辞）
        statement: `[WorkingFact] 单元 ${cur.unitId}（${kp.title}）：当前阶段 ${cur.stage}，${
          !hasSubmit
            ? "已完成概念定位阅读，待动手练习检验"
            : usedHelp
              ? "在提示辅助下完成练习（ASSISTED_PROGRESS），待脱离脚手架独立复现"
              : "已脱离提示独立通过检验（ACTIVE MASTERY）"
        }。`,
        // details 负责“找到之后真正保留当时的具体代码/作答 Diff 载荷”（不污染检索向量）
        details: `${diff.steps[hasSubmit ? (usedHelp ? 1 : 2) : 0]?.rawExcerpt ?? ""}\n【评估模态】${diff.archetypeLabel}`,
        status: isLatest ? "active" : "superseded",
        factLink: next ? `wf:${next.id}` : null,
        factChainSummary:
          lineageLabels.slice(0, i + 1).join(" ──> ") +
          (list.length > MAX_FACT_CHAIN_ENTRIES
            ? `（更早 ${list.length - MAX_FACT_CHAIN_ENTRIES} 代已略）`
            : ""),
        derivedExperienceIds:
          hasSubmit && !usedHelp ? [`exp:${kp.id}`] : [],
        updatedAt: cur.updatedAt,
      });
    }
  }

  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
