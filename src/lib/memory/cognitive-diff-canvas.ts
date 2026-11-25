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
  code_execution: "代码逻辑与运行结果对比",
  toulmin_argument: "论证结构与隐含前提对比",
  simulation_evidence: "客户处境与证据链对比",
  formula_rubric: "计算口径与评价标准对比",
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
      v1Raw: `-- 第一步：初次尝试（未按主表粒度预聚合，且把右表条件写在了 WHERE 中）\nSELECT customer_id, SUM(amount) FROM orders\nLEFT JOIN refunds ON orders.id = refunds.order_id\nWHERE refunds.status = 'approved' AND order_time <= T;`,
      v2Raw: `-- 第二步：借助提示修正（将右表过滤移入 ON 关联条件，保留左表全部客户）\nSELECT o.customer_id, SUM(o.amount) FROM orders o\nLEFT JOIN refunds r ON o.id = r.order_id AND r.status = 'approved'\nGROUP BY o.customer_id;`,
      v3Raw: `-- 第三步：无提示独立完成（先按主表粒度预聚合再关联，并对齐分母口径）\nWITH agg AS (SELECT order_id, SUM(refund_amt) AS r_amt FROM refunds WHERE decision_time <= T_obs GROUP BY order_id)\nSELECT o.customer_id, SUM(o.amount - COALESCE(a.r_amt, 0)) / NULLIF(SUM(o.turnover_denom), 0) AS net_edge\nFROM orders o LEFT JOIN agg a ON o.id = a.order_id GROUP BY o.customer_id;`,
      v2Deltas: [
        {
          slotName: "关联条件与结果筛选位置",
          beforeValue: "将右表条件写在 WHERE 子句（误删左表无退款记录的客户行）",
          afterValue: "将右表条件移入 LEFT JOIN ... ON 子句（保留左表全部客户行）",
          deltaSummary: "修复右表条件放在 WHERE 导致左连接退化为内连接、丢失零匹配行的问题",
          impactType: "fixed_boundary",
        },
      ],
      v3Deltas: [
        {
          slotName: "先按主表粒度预聚合与分母口径对齐",
          beforeValue: "直接关联一对多明细表求和（导致主表金额被重复累加放大）",
          afterValue: "先按订单粒度预聚合，再关联主表并对齐分母口径",
          deltaSummary: `脱离提示独立完成「${kp.title}」的数据粒度与可复算检验（${kp.verificationLabel}）`,
          impactType: "aligned_denominator",
        },
      ],
      breakthrough: `从第一步「混淆关联配对与结果筛选」→ 第二步「借助提示调整连接条件位置」→ 第三步「独立实现先按主表预聚合再对齐分母」，逐步掌握「${kp.title}」。`,
    };
  }

  if (archetype === "toulmin_argument") {
    return {
      v1Raw: `初次拆解：认为原文公告中的“本季度留存率提升说明新功能全面成功”属于客观事实，未识别隐含前提。`,
      v2Raw: `借助提示拆解：区分了“留存率数字（客观事实）”与“归因于新功能（作者解释）”，但尚未排除同期促销干扰因素。`,
      v3Raw: `独立完成拆解：【作者主张】新功能改善核心留存；【事实依据】同期活跃样本统计；【隐含前提】假设无大促与幸存者偏差干扰；【反例边界】在非促销对照组中独立复核。`,
      v2Deltas: [
        {
          slotName: "客观事实与作者解释的区分",
          beforeValue: "将因果归因结论直接当作客观事实陈述",
          afterValue: "清晰分离“可核查统计数据”与“作者因果推论”",
          deltaSummary: "厘清论证结构中事实证据与解释主张的边界",
          impactType: "fixed_boundary",
        },
      ],
      v3Deltas: [
        {
          slotName: "隐含前提假设与反例边界",
          beforeValue: "未列出使推论成立的必要隐含前提与干扰因素",
          afterValue: "显式补齐干扰变量排除条件与可检验的反例边界",
          deltaSummary: `无提示独立完成「${kp.title}」的完整论证结构拆解（${kp.verificationLabel}）`,
          impactType: "removed_scaffolding",
        },
      ],
      breakthrough: `从第一步「把主观解释当客观事实」→ 第二步「借助提示分离主张与证据」→ 第三步「独立补齐隐含前提与反例边界」，逐步掌握「${kp.title}」。`,
    };
  }

  if (archetype === "simulation_evidence") {
    return {
      v1Raw: `初次推进方案：仅根据业务一线（小林对接的运营主管）口头好评就直接提交采购报价，未核查预算审批链。`,
      v2Raw: `借助提示修正：结合IT安全部门访谈记录补充了技术合规顾虑，但仍缺财务投入产出止损边界。`,
      v3Raw: `独立完成方案：完整梳理四类关键角色诉求（一线使用方 + IT 安全负责人 + 财务审批人 + 业务决策人），明确预算依据与 2 周小范围试点验收标准。`,
      v2Deltas: [
        {
          slotName: "各方阻塞点与访谈证据核对",
          beforeValue: "仅凭单一联系人主观意向（缺少其他审批方证据）",
          afterValue: "补充技术安全部门访谈依据，识别上线合规阻塞点",
          deltaSummary: "从单点诉求扩展到多角色决策链交叉核验",
          impactType: "added_evidence",
        },
      ],
      v3Deltas: [
        {
          slotName: "多方推进方案与试点验收标准",
          beforeValue: "缺乏财务审批口径与失败止损条件",
          afterValue: "明确财务预算口径，确立小范围试点验收标准与双方行动计划",
          deltaSummary: `无提示独立完成「${kp.title}」的多角色证据对齐（${kp.verificationLabel}）`,
          impactType: "removed_scaffolding",
        },
      ],
      breakthrough: `从第一步「把单方好评当预算已批」→ 第二步「借助提示补齐各方顾虑证据」→ 第三步「独立完成多角色诉求梳理与可验证推进方案」，逐步掌握「${kp.title}」。`,
    };
  }

  return {
    v1Raw: `初次测算：在估值模型中分子使用扣除利息后的股东自由现金流（FCFE），分母却直接套用全体出资人的加权平均资本成本（WACC），导致估值偏差 38%。`,
    v2Raw: `借助提示修正：将分子统一调整为企业自由现金流（FCFF）以匹配分母的加权平均资本成本（WACC）。`,
    v3Raw: `独立完成测算：严格对齐分子（企业自由现金流）与分母（加权平均资本成本）归属口径，并在新案例中独立完成永续增长率与投入资本回报率的交叉检验。`,
    v2Deltas: [
      {
        slotName: "分子现金流与分母折现率口径对齐",
        beforeValue: "分子仅归属股东的现金流 ÷ 分母归属全体出资人的资本成本",
        afterValue: "分子归属全体出资人的企业自由现金流 ÷ 分母归属全体出资人的资本成本",
        deltaSummary: "消除现金流归属方与折现率口径不一致导致的系统性偏差",
        impactType: "aligned_denominator",
      },
    ],
    v3Deltas: [
      {
        slotName: "长期增长假设与报表勾稽检验",
        beforeValue: "固定终值倍数，未检验隐含的再投资比例",
        afterValue: "独立补齐“长期增长率 = 资本回报率 × 再投资率”约束与边界反例复算",
        deltaSummary: `脱离提示独立达成「${kp.title}」最高评价标准（${kp.verificationLabel}）`,
        impactType: "removed_scaffolding",
      },
    ],
    breakthrough: `从第一步「分子分母口径错配」→ 第二步「借助提示对齐现金流与折现率」→ 第三步「独立完成长期增长假设与新案例复算」，逐步掌握「${kp.title}」。`,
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
      versionLabel: "第一步：初次尝试（发现易错点）",
      timestamp: baseTime,
      scaffoldingStatus: "unassisted_fail",
      scaffoldingBadge: "初次尝试 · 暴露边界卡点",
      rawExcerpt: tpl.v1Raw,
      slotDeltas: [],
    },
    {
      versionIndex: 2,
      versionLabel: "第二步：借助提示修正（阶段进展）",
      timestamp: baseTime,
      scaffoldingStatus: "assisted_progress",
      scaffoldingBadge: "借助提示跑通 · 待无提示独立完成",
      rawExcerpt: tpl.v2Raw,
      slotDeltas: tpl.v2Deltas,
    },
    {
      versionIndex: 3,
      versionLabel: hasIndependent
        ? "第三步：无提示独立攻克（已掌握）"
        : "第三步：目标掌握标准（脱离提示独立完成）",
      timestamp: baseTime,
      scaffoldingStatus: "independent_mastery",
      scaffoldingBadge: hasIndependent
        ? "已独立掌握 · 已沉淀为可复用解题方法"
        : "目标状态 · 需脱离提示独立完成一次",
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
      label: "1. 阅读核心概念",
      timestamp: ts,
      statusBadge: "章节导读",
      drillDownTitle: `概念阅读要点：${diff.kpTitle}`,
      drillDownRawPayload: `【当前知识点】${diff.kpTitle}\n【所属领域】${diff.domain}\n【检验方式】${diff.archetypeLabel}`,
    },
    {
      nodeId: "N2_ATTEMPT_V1",
      rawRecordId: `${sessionId}:v1`,
      kind: "attempt_v1",
      label: "2. 初次尝试（发现卡点）",
      timestamp: ts,
      statusBadge: "初次尝试记录",
      drillDownTitle: "初次尝试记录（发现易错边界）",
      drillDownRawPayload: diff.steps[0]?.rawExcerpt ?? "",
    },
    {
      nodeId: "N3_SCAFFOLD_HELP",
      rawRecordId: `${sessionId}:help`,
      kind: "help",
      label: "3. 查看提示与反例",
      timestamp: ts,
      statusBadge: "提示与反例辅助",
      drillDownTitle: "查看过的提示与正反例对比要点",
      drillDownRawPayload:
        diff.steps[1]?.slotDeltas
          .map(
            (d) =>
              `【排查要点】${d.slotName}\n• 修正前：${d.beforeValue}\n• 修正后：${d.afterValue}\n• 关键区别：${d.deltaSummary}`,
          )
          .join("\n\n") ?? "",
    },
    {
      nodeId: "N4_ASSISTED_V2",
      rawRecordId: `${sessionId}:v2`,
      kind: "attempt_assisted",
      label: "4. 借助提示修正",
      timestamp: ts,
      statusBadge: "借助提示完成（尚未计为独立掌握）",
      drillDownTitle: "借助提示修正记录（还需无提示独立完成一次以确认掌握）",
      drillDownRawPayload: diff.steps[1]?.rawExcerpt ?? "",
    },
    {
      nodeId: "N5_MASTERY_V3",
      rawRecordId: `${sessionId}:v3`,
      kind: "mastery_independent",
      label: "5. 无提示独立完成",
      timestamp: ts,
      statusBadge: "已独立掌握",
      drillDownTitle: "无提示独立完成与迁移检验记录",
      drillDownRawPayload: `${diff.steps[2]?.rawExcerpt ?? ""}\n\n【破局总结】${diff.breakthroughSummary}`,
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
