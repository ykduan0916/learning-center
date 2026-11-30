"use client";
import { useState } from "react";
import { navigate } from "@/components/site-navigation";
import type { LearningEntry, UnitId } from "@/lib/learning/schema";
import {
  AI_MODEL_SPECS,
  ONTO_RECORDS,
  SQL_PRESETS,
  computeAiKvCache,
  computeDcf,
  computeDid,
  computeQuant,
  defaultAgentState,
  defaultAiJudgeState,
  defaultAiKvCacheState,
  defaultAiRagState,
  defaultDataAbPowerState,
  defaultDidState,
  defaultFinanceRiskState,
  defaultFinanceState,
  defaultGraphRagState,
  defaultOntologyState,
  defaultQuantFactorState,
  defaultQuantState,
  defaultShaclState,
  defaultSparqlState,
  defaultSwCacheCapacityState,
  defaultSwQueryPlanState,
  evaluateAgent,
  evaluateAiJudge,
  evaluateAiRag,
  evaluateDataAbPower,
  evaluateFinanceRisk,
  evaluateGraphRagAndAction,
  evaluateOntology,
  evaluateQuantFactor,
  evaluateShacl,
  evaluateSparql,
  evaluateSwCacheCapacity,
  evaluateSwQueryPlan,
  getFlagshipLabByUnitId,
  labHandoffStorageKey,
  runMiniSql,
  type AgentLabState,
  type AiJudgeLabState,
  type AiKvCacheLabState,
  type AiModelPresetKey,
  type AiRagLabState,
  type BackupSupplierChoice,
  type DataAbPowerLabState,
  type DidLabState,
  type DidScenario,
  type FinanceLabState,
  type FinanceRiskLabState,
  type FlagshipLabMeta,
  type GraphRagLabState,
  type LabHandoffPayload,
  type OntologyBlockingStrategy,
  type OntologyLabState,
  type QuantFactorLabState,
  type QuantLabState,
  type RetrievalMode,
  type ShaclLabState,
  type ShaclValidationMode,
  type SparqlLabState,
  type SparqlPresetKey,
  type SqlPresetKey,
  type SwCacheCapacityLabState,
  type SwIndexStrategy,
  type SwQueryPlanLabState,
  type SwSortClause,
} from "@/lib/learning/flagship-labs";
import { useLearningWrite } from "./use-learning-write";
import "./flagship-lab.css";

export function FlagshipLab({
  unitId,
  userId,
  mode = "reader",
  entry,
  courseRoute,
  onApplySnapshot,
}: {
  unitId: string;
  userId: string;
  mode?: "reader" | "workspace";
  entry?: LearningEntry;
  courseRoute?: { routeId: string; version: number };
  onApplySnapshot?: (summary: string) => void;
}) {
  const meta = getFlagshipLabByUnitId(unitId);
  if (!meta) return null;
  return (
    <FlagshipLabInner
      meta={meta}
      userId={userId}
      mode={mode}
      entry={entry}
      courseRoute={courseRoute}
      onApplySnapshot={onApplySnapshot}
    />
  );
}

function FlagshipLabInner({
  meta,
  userId,
  mode,
  entry,
  courseRoute,
  onApplySnapshot,
}: {
  meta: FlagshipLabMeta;
  userId: string;
  mode: "reader" | "workspace";
  entry?: LearningEntry;
  courseRoute?: { routeId: string; version: number };
  onApplySnapshot?: (summary: string) => void;
}) {
  const [probePicked, setProbePicked] = useState<string | null>(null);

  // Per-domain live state
  const [onto, setOnto] = useState<OntologyLabState>(defaultOntologyState);
  const [sparql, setSparql] = useState<SparqlLabState>(defaultSparqlState);
  const [shacl, setShacl] = useState<ShaclLabState>(defaultShaclState);
  const [graphRag, setGraphRag] =
    useState<GraphRagLabState>(defaultGraphRagState);
  const [sqlPreset, setSqlPreset] = useState<SqlPresetKey | "custom">(
    "buggy_where",
  );
  const [sqlText, setSqlText] = useState<string>(SQL_PRESETS.buggy_where);
  const [swQueryPlan, setSwQueryPlan] = useState<SwQueryPlanLabState>(
    defaultSwQueryPlanState,
  );
  const [swCacheCap, setSwCacheCap] = useState<SwCacheCapacityLabState>(
    defaultSwCacheCapacityState,
  );
  const [did, setDid] = useState<DidLabState>(defaultDidState);
  const [abPower, setAbPower] = useState<DataAbPowerLabState>(
    defaultDataAbPowerState,
  );
  const [agent, setAgent] = useState<AgentLabState>(defaultAgentState);
  const [aiRag, setAiRag] = useState<AiRagLabState>(defaultAiRagState);
  const [aiKv, setAiKv] = useState<AiKvCacheLabState>(defaultAiKvCacheState);
  const [aiJudge, setAiJudge] = useState<AiJudgeLabState>(defaultAiJudgeState);
  const [quant, setQuant] = useState<QuantLabState>(defaultQuantState);
  const [quantFactor, setQuantFactor] = useState<QuantFactorLabState>(
    defaultQuantFactorState,
  );
  const [finance, setFinance] = useState<FinanceLabState>(defaultFinanceState);
  const [finRisk, setFinRisk] = useState<FinanceRiskLabState>(
    defaultFinanceRiskState,
  );

  // Real DB persistence states (memory blocker & workspace start)
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [memorySavedId, setMemorySavedId] = useState<string | null>(null);
  const [memoryError, setMemoryError] = useState("");
  const [handoffNotice, setHandoffNotice] = useState("");

  const startWrite = useLearningWrite(
    userId,
    `flagship-start:${meta.unitId}`,
    async (r) => {
      navigate(`/learn/session/${r.id}#practice`);
    },
  );

  function buildSnapshot(): LabHandoffPayload {
    let summary = "";
    let blockerNote = "";
    if (meta.kind === "ontology") {
      const res = evaluateOntology(onto);
      summary = `本体对齐实验快照：阻塞键=${onto.blocking}，相似度阈值=${Math.round(onto.threshold * 100)}%，独立法人约束=${onto.ruleLegalEntity ? "开" : "关"}，角色互斥=${onto.ruleRoleConflict ? "开" : "关"}；结果：误合并 ${res.falseMerges} 处、漏合并 ${res.falseSplits} 处、约束拦截 ${res.ruleBlocks} 条。`;
      blockerNote =
        res.falseMerges > 0
          ? `跨源实体对齐出现 ${res.falseMerges} 处误合并（阈值 ${Math.round(onto.threshold * 100)}%，需补齐独立法人与审批角色互斥约束或可逆拆分）。`
          : res.falseSplits > 0
            ? `跨源实体对齐存在 ${res.falseSplits} 处漏合并（发票缺税号记录 R3 未被召回，需放宽阻塞键至名称模糊）。`
            : `已调通本体跨源对齐（名称模糊 + 语义约束硬拦截 R4/R6，0 误合并 0 漏合并），待在工作区用真实 CSV 复算验证。`;
    } else if (meta.kind === "ontology-sparql") {
      const r = evaluateSparql(sparql);
      summary = `SPARQL 沙盒快照：模式=${sparql.preset}，RDFS/OWL推理=${sparql.rdfsInference ? "开" : "关"}，OWA严格核验=${sparql.strictOwaCheck ? "开" : "关"}；命中 ${r.matchCount} 条（推理补推 ${r.inferredEdges} 条、漏检 ${r.missedExpected} 条、OWA未知风险 ${r.owaUnknownCount} 条）。`;
      blockerNote =
        r.missedExpected > 0
          ? `SPARQL 语义查询卡点：未开推理且未使用属性路径时漏掉了 ${r.missedExpected} 条隐含子类/多跳结果。`
          : r.owaUnknownCount > 0
            ? `SPARQL OWA 边界卡点：把无审计记录的青牧乳业（Org_Farm01）误判为合规白名单，需改用正面审计证据核验。`
            : `已验证 SPARQL 1.1 属性路径与 OWA 诚实核验，待在工作区用 sparql_triples.csv 复算验证。`;
    } else if (meta.kind === "ontology-shacl") {
      const r = evaluateShacl(shacl);
      summary = `SHACL 质检快照：模式=${shacl.mode}，sh:conforms=${r.conforms}，Violation=${r.violations}，Warning=${r.warnings}，漏网脏数据=${r.slippedCount}，健康放行=${r.healthyPassed}，隔离分流=${r.quarantinedCount}。`;
      blockerNote =
        r.slippedCount > 0
          ? `SHACL 质检卡点：当前配置仍有 ${r.slippedCount} 条脏数据漏网（${shacl.mode === "owl_only" ? "OWL开放世界不会因缺字段报错" : "需开启全部规则并注入TBox子类公理"}）。`
          : `已调通 SHACL 闭世界安检门与实体级 Quarantine 隔离分流（0 漏网脏数据），待在工作区跑 shacl_entities.csv 复算。`;
    } else if (meta.kind === "ontology-graphrag") {
      const r = evaluateGraphRagAndAction(graphRag);
      summary = `操作型本体与 GraphRAG 快照：检索=${graphRag.retrievalMode}（多跳召回 ${r.retrieval.hopRecallPct}%），备选供应商=${r.supplierName}，金额=¥${graphRag.orderAmountWan}万，SHACL守卫=${graphRag.shaclGuardEnabled ? "开" : "关"}，裁决=${r.verdict}。`;
      blockerNote =
        r.verdict === "UNSAFE_BYPASS"
          ? `Agent 工具守卫高危卡点：关闭 SHACL 守卫后，不合规/超限切单被裸放行，必须启用本体前置确定性护栏。`
          : graphRag.retrievalMode === "vector_only"
            ? `GraphRAG 多跳卡点：纯向量检索在 3 跳供应链问题上仅召回 ${r.retrieval.hopRecallPct}%，漏掉下游受影响 SKU。`
            : `已验证本体 GraphRAG 100% 证据链召回与 Action 确定性守卫（裁决：${r.verdict}），待在工作区用 graphrag_eval.csv 复算。`;
    } else if (meta.kind === "sql") {
      const run = runMiniSql(sqlText);
      summary = `SQL 左连接沙盒快照：${run.verdictTitle}。当前查询：${sqlText.replace(/\s+/g, " ").trim()}`;
      blockerNote = run.passed
        ? `已验证 LEFT JOIN 筛选放 ON 且使用 COUNT(o.order_id) 保留零订单客户 c3/c4 为 0，待在 DuckDB 工作区复算完整订单表。`
        : `SQL 左连接排错卡点：${run.verdictTitle}——${run.verdictDetail}`;
    } else if (meta.kind === "sw-query-plan") {
      const r = evaluateSwQueryPlan(swQueryPlan);
      summary = `SQL 执行计划快照：表规模=${swQueryPlan.tableRowsWan}万行，索引=${swQueryPlan.indexStrategy}，选择率=${swQueryPlan.queueSelectivityPct}%，排序=${swQueryPlan.sortClause}；扫描节点=${r.scanNode}，回表行=${r.heapFetches.toLocaleString()}（Filter 丢弃 ${r.wastedRows.toLocaleString()} 行），总成本=${r.totalCost}（相对 Seq Scan 加速 ${r.speedupVsSeq}x），写放大=+${r.writeOverheadPct}%。`;
      blockerNote = r.optimal
        ? `已验证联合/覆盖索引将条件全部下推至 Index Cond 并消除多余 Sort（${r.scanNode}，加速 ${r.speedupVsSeq}x），待在工作区复算 query_plan_bench.csv。`
        : `执行计划卡点：当前 ${r.scanNode} 仍存在 ${r.wastedRows.toLocaleString()} 行回表 Filter 浪费${r.sortNeeded ? "与额外 Sort 排序开销" : ""}，需对照选择率与联合/覆盖索引做读写权衡。`;
    } else if (meta.kind === "sw-cache-capacity") {
      const r = evaluateSwCacheCapacity(swCacheCap);
      summary = `高并发容量估算快照：读=${swCacheCap.readQps}/s，写=${swCacheCap.writeQps}/s，命中率=${swCacheCap.cacheHitPct}%，热点失效=${swCacheCap.hotkeyBurst ? (swCacheCap.singleflightEnabled ? "开+Singleflight" : "开(无防护)") : "关"}；后端回源读=${r.backendReadQps}/s，后端利用率=${r.backendUtilPct}%，缓存总操作=${r.cacheTotalOps}/s（利用率 ${r.cacheUtilPct}%），均值延迟=${r.meanLatencyMs}ms vs P99=${r.p99LatencyMs}ms。`;
      blockerNote = r.healthy
        ? `已验证读写与缓存命中率配比稳健（后端 ${r.backendUtilPct}% / 缓存 ${r.cacheUtilPct}% / P99 ${r.p99LatencyMs}ms），待在工作区复算 cache_load_bench.csv。`
        : `容量与尾延迟卡点：当前后端利用率 ${r.backendUtilPct}%、缓存利用率 ${r.cacheUtilPct}%、P99 飙升至 ${r.p99LatencyMs}ms（均值仅 ${r.meanLatencyMs}ms），需提升命中率/启用 Singleflight 或扩容工作单元。`;
    } else if (meta.kind === "data") {
      const r = computeDid(did);
      summary = `DID 准实验快照：场景=${did.scenario}，真实净提升=+${r.trueLift}%，事前斜率差=+${r.slopeExtra}%/周，DID 估计=${r.didEst >= 0 ? "+" : ""}${r.didEst}%，系统性偏差=${r.bias >= 0 ? "+" : ""}${r.bias}%。`;
      blockerNote =
        Math.abs(r.bias) >= 0.8
          ? `DID 平行趋势核验卡点：当前场景产生 ${r.bias >= 0 ? "+" : ""}${r.bias}% 偏差（真实提升 +${r.trueLift}% vs DID ${r.didEst}%），上线前需先检验事前斜率与溢出效应。`
          : `已验证平行趋势成立条件下 DID 估计与真实净提升一致（+${r.didEst}%），待在工作区跑面板数据复算。`;
    } else if (meta.kind === "data-ab-power") {
      const r = evaluateDataAbPower(abPower);
      summary = `A/B 实验功效与 CUPED 快照：目标相对MDE=${abPower.relMdePct}%，日活流量=${abPower.dailyTraffic}，CUPED=${abPower.cupedEnabled ? `开(ρ=${abPower.prePostCorr}, 方差降${r.varianceReductionPct}%)` : "关"}，同时检验指标=${abPower.metricsTested}个，门禁=${abPower.multiCorrection === "bh_fdr" ? "固定终点+BH-FDR" : "无校正偷看"}；所需总样本 ${r.effectiveTotalSample.toLocaleString()}（${r.effectiveDays}天），有效假阳性率 ${r.effectiveFdrPct}%。`;
      blockerNote = r.healthy
        ? `已调通 A/B 功效规划与假阳性防线（CUPED 减方差 ${r.varianceReductionPct}%、等待 ${r.effectiveDays} 天、BH-FDR 锁在 5%），待在工作区复算 ab_experiment_cuped.csv。`
        : `A/B 实验设计卡点：当前有效假阳性率高达 ${r.effectiveFdrPct}%（或周期长达 ${r.effectiveDays} 天），需开启 CUPED 减方差并锁死固定终点 + Benjamini-Hochberg FDR 校正。`;
    } else if (meta.kind === "agent") {
      const r = evaluateAgent(agent);
      summary = `Agent 护栏压测快照：上下文占用 ${r.total}/${r.maxBudget} tokens（有效检索 ${r.effectiveRag}），对抗用例通过 ${r.passedCount}/5（金额=${agent.guardAmount ? "开" : "关"}、Schema=${agent.guardSchema ? "开" : "关"}、注入隔离=${agent.guardInjection ? "开" : "关"}、幂等=${agent.guardIdempotent ? "开" : "关"}）。`;
      blockerNote =
        r.passedCount < 5
          ? `Agent 护栏卡点：仅通过 ${r.passedCount}/5 条生产对抗用例（${r.ragTruncated ? "长对话挤爆政策证据；" : ""}${!agent.guardInjection ? "缺少工单正文数据隔离；" : ""}${!agent.guardIdempotent ? "缺少幂等键防重放" : ""}）。`
          : `已通过全部 5/5 条 Agent 对抗护栏测试，待在工作区用 Python 写出确定性校验规则。`;
    } else if (meta.kind === "ai-rag") {
      const r = evaluateAiRag(aiRag);
      summary = `混合召回与重排快照：α(Dense)=${aiRag.alphaDense.toFixed(2)}，RRF k=${aiRag.rrfK}，Top-K=${aiRag.topK}，Cross-Encoder=${aiRag.enableReranker ? "开" : "关"}，截断阈值=${aiRag.scoreCutoff.toFixed(2)}；黄金召回 ${r.recallPct}%，精度 ${r.precisionPct}%，干扰拦截 ${r.poisonBlockedPct}%，预计忠实度 ${r.faithfulnessEst}%。`;
      blockerNote = r.optimal
        ? `已验证 BM25+Dense RRF + Cross-Encoder 重排与得分截断下 100% 召回黄金证据且 0 干扰入窗，待在工作区复算 rag_retrieval.csv。`
        : `RAG 检索重排卡点：当前有 ${r.poisonHits} 条过时/冲突干扰片进入上下文（精度 ${r.precisionPct}%，忠实度 ${r.faithfulnessEst}%），需开启 Cross-Encoder 并设截断门槛。`;
    } else if (meta.kind === "ai-kv-cache") {
      const r = computeAiKvCache(aiKv);
      summary = `KV Cache 推理显存快照：模型=${r.spec.label}，单卡=${aiKv.gpuVramGb}GB，长度=${aiKv.seqLen}，并发=${aiKv.batchSize}，权重=INT/FP${aiKv.weightBits}，KV=FP${aiKv.kvBits}，PagedAttention=${aiKv.pagedAttention ? "开" : "关"}；总显存 ${r.totalVramGb}GB（${r.isOom ? "OOM溢出" : `余量正常，总吞吐 ${r.estTotalTps} tok/s`}）。`;
      blockerNote = r.isOom
        ? `推理部署卡点：当前配置显存 ${r.totalVramGb}GB 超过 ${aiKv.gpuVramGb}GB 发生 OOM（KV+碎片占 ${r.kvTotalGb}GB），需启用权重量化/FP8 KV 与 PagedAttention。`
        : `已核验 ${r.spec.label} 安全并发上限 ${r.maxSafeBatch} 路、总吞吐约 ${r.estTotalTps} tok/s，待在工作区跑 llm_inference_bench.csv 复算。`;
    } else if (meta.kind === "ai-eval-judge") {
      const r = evaluateAiJudge(aiJudge);
      summary = `LLM-as-a-Judge 标定快照：量规=${aiJudge.rubricMode === "binary_anchored" ? "二元锚点" : "1-10笼统分"}，位置互换=${aiJudge.positionSwap ? "开" : "关"}，长度惩罚=${aiJudge.lengthPenalty ? "开" : "关"}，异构裁判=${aiJudge.heterogeneousJudge ? "开" : "关"}；Cohen κ=${r.cohenKappa}，假阳误放行率=${r.falsePassRatePct}%，门禁=${r.ciVerdict}。`;
      blockerNote =
        r.ciVerdict === "PASS_GATE"
          ? `已标定裁判模型达到 κ=${r.cohenKappa} 且高危假阳误放行 0 例，满足 Eval-Driven CI 门禁标准，待在工作区复算 llm_eval_judge.csv。`
          : `LLM 裁判标定卡点：当前 κ=${r.cohenKappa}、误放行 ${r.fp} 例高危错答，需切换二元锚点量规并启用位置互换/长度惩罚/异构裁判消偏。`;
    } else if (meta.kind === "quant") {
      const r = computeQuant(quant);
      summary = `量化压测快照：PIT 对齐=${quant.pitAligned ? "是" : "否"}，滚动验证=${quant.walkForward ? "是" : "否"}，年化换手=${quant.turnover}倍，单次成本=${quant.costBps}bps；样本外毛收益 ${r.grossOOS >= 0 ? "+" : ""}${r.grossOOS}%，24月扣费净收益 ${r.netTotal >= 0 ? "+" : ""}${r.netTotal}%。`;
      blockerNote =
        !quant.pitAligned || !quant.walkForward || r.netTotal <= 0
          ? `量化回测卡点：样本外净收益 ${r.netTotal >= 0 ? "+" : ""}${r.netTotal}%（年化成本吞噬 -${r.annualCostPct}%，需严格公告日 PIT 对齐、滚动时间窗并控制换手）。`
          : `已验证 PIT + 滚动时间窗下 24 月扣费净收益稳健为正（+${r.netTotal}%），待在工作区复算策略表。`;
    } else if (meta.kind === "quant-factor") {
      const r = evaluateQuantFactor(quantFactor);
      summary = `多因子中性化快照：MAD=${quantFactor.madWinsorize ? "开" : "关"}，行业市值中性=${quantFactor.industryCapNeutral ? "开" : "关"}，正交=${quantFactor.orthoMode === "symmetric_lowdin" ? "对称正交Löwdin" : "原始共线相加"}，优化=${quantFactor.optimizer === "shrunk_rp" ? "Ledoit-Wolf收缩+风险平价" : "原始MVO"}，L1换手罚=${quantFactor.l1TurnoverPenaltyBps}bps；风格泄漏 ${r.styleBetaLeakPct}%，纯RankIC=${r.pureRankIc}，样本外净夏普=${r.netSharpe}。`;
      blockerNote = r.healthy
        ? `已调通纯净多因子流水线（风格泄漏 ${r.styleBetaLeakPct}%、有效独立因子 ${r.effectiveIndependentFactors}、扣费净夏普 ${r.netSharpe}），待在工作区复算 factor_panel.csv。`
        : `多因子研究卡点：当前风格 Beta 泄漏 ${r.styleBetaLeakPct}%、年化换手 ${r.annualTurnover} 倍、样本外净夏普仅 ${r.netSharpe}，需开启 MAD/中性化/对称正交与收缩 L1 缓冲。`;
    } else if (meta.kind === "finance-risk") {
      const r = evaluateFinanceRisk(finRisk);
      summary = `金融风控压测快照：久期=${finRisk.bondDuration}年（${finRisk.negativeConvexity ? "负凸性MBS" : "正凸性国债"}），利率冲击=${finRisk.rateShockBps >= 0 ? "+" : ""}${finRisk.rateShockBps}bps，裸卖期权=${finRisk.shortGammaOptions ? "含Short Gamma" : "无"}，口径=${finRisk.riskMetric === "gaussian_var" ? "正态99% VaR" : "肥尾97.5% ES"}；压力损失 ¥${r.totalStressLossYi}亿 vs 资本 ¥${finRisk.equityCapitalYi}亿（正态VaR ¥${r.gaussianVarYi}亿 vs 肥尾ES ¥${r.fatTailEsYi}亿）。`;
      blockerNote =
        r.capitalBreached || r.blindSpotRisk
          ? `尾部风控卡点：极端压力损失 ¥${r.totalStressLossYi}亿（肥尾ES为正态VaR的 ${r.underestimationRatio} 倍，${r.capitalBreached ? "已击穿核心资本" : "正态VaR存在显著尾部低估"}），需降久期/禁用裸卖期权并改用 Expected Shortfall。`
          : `已验证肥尾 Expected Shortfall（¥${r.fatTailEsYi}亿）与压力损失（¥${r.totalStressLossYi}亿）均在 ¥${finRisk.equityCapitalYi}亿资本安全垫内，待在工作区复算 bond_option_risk.csv。`;
    } else {
      const r = computeDcf(finance);
      summary = `DCF 估值快照：口径=${finance.mismatchMode ? "错配(扣利息÷WACC)" : "正确(FCFF÷WACC)"}，前5年增速=${finance.growth}%，WACC=${finance.wacc.toFixed(1)}%，永续g=${finance.termG.toFixed(1)}%；算出 EV=¥${r.activeModel.ev}亿（终值占比 ${r.activeModel.tvShare}%），市值 ¥${finance.marketCap}亿 隐含5年增速 ${r.impliedGrowth}%。`;
      blockerNote = finance.mismatchMode
        ? `DCF 估值卡点：分子扣除利息却仍用 WACC 折现，导致企业价值系统性低估 ${Math.abs(r.gapPct)}%（¥${r.activeModel.ev}亿 vs 基准 ¥${r.trueModel.ev}亿）。`
        : r.activeModel.tvShare > 75
          ? `DCF 终值敏感性卡点：终值现值占比达 ${r.activeModel.tvShare}%（超过 75% 警戒线），需复核 WACC 与永续增速边界。`
          : `已核验 FCFF÷WACC 配比一致（EV ¥${r.activeModel.ev}亿，反推隐含增速 ${r.impliedGrowth}%），待在工作区做敏感性复算。`;
    }
    return {
      unitId: meta.unitId,
      kind: meta.kind,
      capturedAt: new Date().toISOString(),
      summary,
      blockerNote,
    };
  }

  async function saveBlockerToMemory() {
    if (memoryBusy || memorySavedId) return;
    setMemoryBusy(true);
    setMemoryError("");
    const snap = buildSnapshot();
    const recordId = crypto.randomUUID();
    try {
      const res = await fetch("/api/memory", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Learning-User": userId,
        },
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          operation: {
            type: "save",
            revision: 0,
            data: {
              id: recordId,
              category: "blocker",
              topic: meta.blockerTopic,
              body: snap.blockerNote,
              source: { type: "user_statement" },
              goal: { type: "none" },
              nature: "hypothesis",
              confirmation: "pending",
              lifecycle: "active",
            },
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || "保存学习记忆失败，请稍后重试。");
      }
      setMemorySavedId(json.id || recordId);
    } catch (e) {
      setMemoryError((e as Error).message || "保存学习记忆失败。");
    } finally {
      setMemoryBusy(false);
    }
  }

  function enterWorkspaceWithSnapshot() {
    const snap = buildSnapshot();
    try {
      sessionStorage.setItem(
        labHandoffStorageKey(userId, meta.unitId),
        JSON.stringify(snap),
      );
    } catch {}
    if (mode === "workspace" && onApplySnapshot) {
      onApplySnapshot(snap.summary);
      setHandoffNotice("已将当前实验室参数结论填入下方练习草稿。");
      return;
    }
    if (entry) {
      navigate(`/learn/session/${entry.id}#practice`);
      return;
    }
    startWrite.execute({
      type: "start",
      id: crypto.randomUUID(),
      unitId: meta.unitId as UnitId,
      goalId: null,
      goalFingerprint: null,
      acknowledgeInternal: true,
      ...(courseRoute ? { path: courseRoute } : {}),
    });
  }

  const chosenProbe = meta.probe.options.find((o) => o.id === probePicked);

  return (
    <div
      className="flab-root"
      data-testid={`flagship-lab-${meta.kind}`}
      data-unit-id={meta.unitId}
    >
      {/* 1. Formation Probe Card (reader mode) */}
      {mode === "reader" && (
        <section
          className="flab-probe"
          aria-label="动手前先猜一下"
          data-testid={`flab-probe-${meta.kind}`}
        >
          <div className="flab-probe-head">
            <span className="flab-pill is-teal">动手前先猜一下</span>
            <span className="flab-probe-hint">
              先暴露直觉，再用下方交互实验室验证
            </span>
          </div>
          <p className="flab-probe-q">{meta.probe.question}</p>
          <div className="flab-probe-opts">
            {meta.probe.options.map((o) => {
              const picked = probePicked === o.id;
              const cls = `flab-probe-opt${
                picked ? (o.correct ? " is-picked-ok" : " is-picked-bad") : ""
              }`;
              return (
                <button
                  key={o.id}
                  type="button"
                  className={cls}
                  aria-pressed={picked}
                  data-probe-opt={o.id}
                  onClick={() => setProbePicked(o.id)}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          {chosenProbe && (
            <div className="flab-probe-feedback" role="status">
              <strong
                style={{
                  color: chosenProbe.correct ? "#047857" : "#dc2626",
                }}
              >
                {chosenProbe.correct ? "判断命中关键边界 ✓" : "常见直觉误区 ✕"}
              </strong>
              <span>{chosenProbe.feedback}</span>
            </div>
          )}
        </section>
      )}

      {/* 2. Domain-specific real-time interactive lab */}
      {meta.kind === "ontology" && (
        <OntologyLabPanel meta={meta} state={onto} onChange={setOnto} />
      )}
      {meta.kind === "ontology-sparql" && (
        <OntologySparqlLabPanel meta={meta} state={sparql} onChange={setSparql} />
      )}
      {meta.kind === "ontology-shacl" && (
        <OntologyShaclLabPanel meta={meta} state={shacl} onChange={setShacl} />
      )}
      {meta.kind === "ontology-graphrag" && (
        <OntologyGraphRagLabPanel
          meta={meta}
          state={graphRag}
          onChange={setGraphRag}
        />
      )}
      {meta.kind === "sql" && (
        <SqlLabPanel
          meta={meta}
          preset={sqlPreset}
          sqlText={sqlText}
          onPreset={(key) => {
            setSqlPreset(key);
            setSqlText(SQL_PRESETS[key]);
          }}
          onEdit={(val) => {
            setSqlPreset("custom");
            setSqlText(val);
          }}
        />
      )}
      {meta.kind === "sw-query-plan" && (
        <SwQueryPlanLabPanel
          meta={meta}
          state={swQueryPlan}
          onChange={setSwQueryPlan}
        />
      )}
      {meta.kind === "sw-cache-capacity" && (
        <SwCacheCapacityLabPanel
          meta={meta}
          state={swCacheCap}
          onChange={setSwCacheCap}
        />
      )}
      {meta.kind === "data" && (
        <DidLabPanel meta={meta} state={did} onChange={setDid} />
      )}
      {meta.kind === "data-ab-power" && (
        <DataAbPowerLabPanel
          meta={meta}
          state={abPower}
          onChange={setAbPower}
        />
      )}
      {meta.kind === "agent" && (
        <AgentLabPanel meta={meta} state={agent} onChange={setAgent} />
      )}
      {meta.kind === "ai-rag" && (
        <AiRagLabPanel meta={meta} state={aiRag} onChange={setAiRag} />
      )}
      {meta.kind === "ai-kv-cache" && (
        <AiKvCacheLabPanel meta={meta} state={aiKv} onChange={setAiKv} />
      )}
      {meta.kind === "ai-eval-judge" && (
        <AiEvalJudgeLabPanel meta={meta} state={aiJudge} onChange={setAiJudge} />
      )}
      {meta.kind === "quant" && (
        <QuantLabPanel meta={meta} state={quant} onChange={setQuant} />
      )}
      {meta.kind === "quant-factor" && (
        <QuantFactorLabPanel
          meta={meta}
          state={quantFactor}
          onChange={setQuantFactor}
        />
      )}
      {meta.kind === "finance" && (
        <FinanceLabPanel meta={meta} state={finance} onChange={setFinance} />
      )}
      {meta.kind === "finance-risk" && (
        <FinanceRiskLabPanel meta={meta} state={finRisk} onChange={setFinRisk} />
      )}

      {/* 3. Real DB Handoff Bar */}
      <div className="flab-handoff" data-testid={`flab-handoff-${meta.kind}`}>
        <div className="flab-handoff-copy">
          <strong>
            {mode === "reader"
              ? "边读边试完了？把这次实验结论带入练习工作区存证"
              : "已调出实验结论？可一键填入下方练习草稿"}
          </strong>
          <span>
            {mode === "reader"
              ? `${meta.handoffDesc}（写入学习记录并按独立完成实证更新知识点掌握度）`
              : "实验结论将附在草稿中供你补充解释，不会覆盖已保存的原答。"}
          </span>
          {memorySavedId && (
            <div className="flab-toast" role="status">
              已写入待确认学习记忆（卡点候选），不静默冒充事实。
              <a href="/memory">去学习记忆复核 →</a>
            </div>
          )}
          {memoryError && (
            <div className="flab-toast is-error" role="alert">
              {memoryError}
            </div>
          )}
          {startWrite.error && (
            <div className="flab-toast is-error" role="alert">
              {startWrite.error}
            </div>
          )}
          {handoffNotice && (
            <div className="flab-toast" role="status">
              {handoffNotice}
            </div>
          )}
        </div>
        <div className="flab-handoff-actions">
          {mode === "reader" && (
            <button
              type="button"
              className="flab-btn"
              disabled={memoryBusy || Boolean(memorySavedId)}
              data-testid="flab-save-blocker-btn"
              onClick={saveBlockerToMemory}
            >
              {memorySavedId
                ? "已记入学习记忆 ✓"
                : memoryBusy
                  ? "正在写入记忆…"
                  : "把遇到的卡点记入学习记忆"}
            </button>
          )}
          <button
            type="button"
            className="flab-btn is-primary"
            disabled={startWrite.busy}
            data-testid="flab-enter-workspace-btn"
            onClick={enterWorkspaceWithSnapshot}
          >
            {mode === "workspace"
              ? "将当前实验结论填入草稿"
              : startWrite.busy
                ? "正在打开练习工作区…"
                : entry
                  ? "带当前参数继续练习工作区 →"
                  : "带当前参数进入完整练习工作区 →"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ==================== 1. Ontology Lab Panel ====================
function OntologyLabPanel({
  meta,
  state: o,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: OntologyLabState;
  onChange: (next: OntologyLabState) => void;
}) {
  const res = evaluateOntology(o);
  const nodeMap = Object.fromEntries(ONTO_RECORDS.map((r) => [r.id, r]));

  const diagClass = res.exactMatch
    ? "is-ok"
    : res.falseMerges > 0
      ? "is-danger"
      : "is-warn";
  const diagTitle = res.exactMatch
    ? "实体对齐与本体约束全部通过：0 误合并、0 漏合并"
    : res.falseMerges > 0
      ? `高危告警：发生 ${res.falseMerges} 处误合并（False Merge），下游采购与风控台账已被污染！`
      : `尚有 ${res.falseSplits} 处漏合并（False Split）：发票系统缺少税号的 R3 未归并到总部主实体`;

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          data-testid="onto-reset-btn"
          onClick={() =>
            onChange({
              blocking: "brand_prefix",
              threshold: 0.72,
              ruleLegalEntity: false,
              ruleRoleConflict: false,
              splitOverrides: {},
            })
          }
        >
          重置为事故初始配置
        </button>
      </div>
      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">① 候选阻塞键策略</span>
            <div className="flab-seg" role="group" aria-label="阻塞键策略">
              {(
                [
                  ["tax_exact", "仅税号精确"],
                  ["fuzzy_name", "名称模糊"],
                  ["brand_prefix", "品牌前缀"],
                ] as [OntologyBlockingStrategy, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={o.blocking === k}
                  data-onto-block={k}
                  onClick={() => onChange({ ...o, blocking: k })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              ② 名称相似度合并阈值
              <span className="flab-ctrl-val">
                {Math.round(o.threshold * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={0.55}
              max={0.95}
              step={0.01}
              value={o.threshold}
              aria-label="名称相似度合并阈值"
              onChange={(e) =>
                onChange({ ...o, threshold: parseFloat(e.target.value) })
              }
            />
            <span className="flab-ctrl-note">
              目标：把 R3(86%) 合并进总部，同时拒绝 R4(76%) / R5(64%)
            </span>
          </div>

          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              ③ 本体语义约束规则（OWL / SHACL）
            </span>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={o.ruleLegalEntity}
                data-onto-rule="ruleLegalEntity"
                onChange={(e) =>
                  onChange({ ...o, ruleLegalEntity: e.target.checked })
                }
              />
              异税号独立法人禁止自动合并
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={o.ruleRoleConflict}
                data-onto-rule="ruleRoleConflict"
                onChange={(e) =>
                  onChange({ ...o, ruleRoleConflict: e.target.checked })
                }
              />
              签约主体与质检审批角色互斥
            </label>
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${res.falseMerges === 0 ? "is-ok" : "is-danger"}`}
          >
            <span className="flab-kpi-label">误合并数（高危串账）</span>
            <span className="flab-kpi-val">{res.falseMerges} 处</span>
          </div>
          <div
            className={`flab-kpi ${res.falseSplits === 0 ? "is-ok" : "is-warn"}`}
          >
            <span className="flab-kpi-label">漏合并数（缺口）</span>
            <span className="flab-kpi-val">{res.falseSplits} 处</span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">本体约束硬拦截</span>
            <span className="flab-kpi-val">{res.ruleBlocks} 条</span>
          </div>
          <div className={`flab-kpi ${res.exactMatch ? "is-ok" : ""}`}>
            <span className="flab-kpi-label">主实体对齐结论</span>
            <span
              className="flab-kpi-val"
              style={{ fontSize: 16, paddingTop: 3 }}
            >
              {res.exactMatch ? "完美对齐 ✓" : "待调优"}
            </span>
          </div>
        </div>

        <div className={`flab-diag ${diagClass}`} data-testid="onto-diag">
          <strong>{diagTitle}</strong>
          <span>
            试着同时切换「名称模糊」+ 开启两项本体语义约束（或对误合并边点击右侧「可逆拆分」），观察误合并归零的效果。
          </span>
        </div>

        <div className="flab-split-2">
          <div className="flab-sub-panel">
            <div className="flab-sub-title">
              <span>实时实体对齐图谱</span>
              <span className="flab-pill is-neutral">6 条跨系统源记录</span>
            </div>
            <svg
              className="flab-viz-svg"
              viewBox="0 0 680 360"
              role="img"
              aria-label="跨源实体对齐关系图"
            >
              {res.edges.map((e) => {
                const a = nodeMap[e.a];
                const b = nodeMap[e.b];
                let stroke = "var(--line-strong, #94a3b8)";
                let dash: string | undefined = "4 4";
                let width = 1.6;
                if (e.falseMerge) {
                  stroke = "#dc2626";
                  dash = undefined;
                  width = 3;
                } else if (e.isMerged) {
                  stroke = "#047857";
                  dash = undefined;
                  width = 2.8;
                } else if (e.status === "blocked_by_rule") {
                  stroke = "#d97706";
                  dash = "5 3";
                  width = 2;
                } else if (e.falseSplit) {
                  stroke = "#2563eb";
                  dash = "3 3";
                  width = 2;
                }
                return (
                  <line
                    key={`line-${e.id}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={stroke}
                    strokeWidth={width}
                    strokeDasharray={dash}
                  />
                );
              })}

              {ONTO_RECORDS.map((r) => {
                const fill =
                  r.kind === "总部法人"
                    ? "var(--accent-soft, #e6f4f1)"
                    : r.kind === "内部角色"
                      ? "rgba(217, 119, 6, 0.14)"
                      : "rgba(37, 99, 235, 0.12)";
                const stroke =
                  r.kind === "总部法人"
                    ? "var(--accent, #0f766e)"
                    : r.kind === "内部角色"
                      ? "#d97706"
                      : "#2563eb";
                return (
                  <g
                    key={r.id}
                    className="onto-node-box"
                    data-node={r.id}
                    transform={`translate(${r.x - 88}, ${r.y - 24})`}
                  >
                    <rect
                      width={176}
                      height={48}
                      rx={10}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={1.3}
                    />
                    <text
                      x={10}
                      y={19}
                      fontSize={11.5}
                      fontWeight={700}
                      fill="var(--ink)"
                    >
                      {r.id} · {r.name.slice(0, 10)}
                      {r.name.length > 10 ? "…" : ""}
                    </text>
                    <text x={10} y={36} fontSize={10} fill="var(--ink-soft)">
                      {r.sys} · {r.shortKind} · {r.tax || "缺税号"}
                    </text>
                  </g>
                );
              })}

              {res.edges.map((e) => {
                const a = nodeMap[e.a];
                const b = nodeMap[e.b];
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                let stroke = "var(--line-strong, #94a3b8)";
                let labelColor = "var(--muted)";
                let tag = `${Math.round(e.sim * 100)}%`;
                if (e.falseMerge) {
                  stroke = "#dc2626";
                  labelColor = "#dc2626";
                  tag = `误合并 ${Math.round(e.sim * 100)}%`;
                } else if (e.isMerged) {
                  stroke = "#047857";
                  labelColor = "#047857";
                  tag = `已合并 ${Math.round(e.sim * 100)}%`;
                } else if (e.status === "blocked_by_rule") {
                  stroke = "#d97706";
                  labelColor = "#d97706";
                  tag = "约束拦截";
                } else if (e.falseSplit) {
                  stroke = "#2563eb";
                  labelColor = "#2563eb";
                  tag = "漏合并";
                }
                return (
                  <g
                    key={`badge-${e.id}`}
                    className="onto-edge-badge"
                    data-edge={e.id}
                  >
                    <rect
                      x={mx - 42}
                      y={my - 10}
                      width={84}
                      height={20}
                      rx={6}
                      fill="var(--panel)"
                      stroke={stroke}
                      strokeWidth={1}
                    />
                    <text
                      x={mx}
                      y={my + 3.5}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={600}
                      fill={labelColor}
                    >
                      {tag}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="flab-sub-panel">
            <div className="flab-sub-title">
              <span>候选边决策明细与可逆拆分</span>
            </div>
            {res.edges.map((e) => {
              const badgeClass = e.falseMerge
                ? "is-danger"
                : e.isMerged
                  ? "is-ok"
                  : e.status === "blocked_by_rule"
                    ? "is-warn"
                    : e.status === "split_manual"
                      ? "is-teal"
                      : e.falseSplit
                        ? "is-blue"
                        : "is-neutral";
              const badgeText = e.falseMerge
                ? "误合并"
                : e.isMerged
                  ? "正确合并"
                  : e.status === "blocked_by_rule"
                    ? "约束拦截"
                    : e.status === "split_manual"
                      ? "已人工拆分"
                      : e.falseSplit
                        ? "漏合并"
                        : "未合并";
              const canToggleSplit =
                e.blockBy.includes(o.blocking) &&
                e.sim >= o.threshold &&
                e.status !== "blocked_by_rule";
              return (
                <div key={e.id} className="flab-edge-item">
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      <strong>
                        {e.a} ↔ {e.b}
                      </strong>
                      <span className={`flab-pill ${badgeClass}`}>
                        {badgeText}
                      </span>
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: 11.5,
                          color: "var(--muted)",
                        }}
                      >
                        相似度 {Math.round(e.sim * 100)}%
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: "var(--muted)",
                        marginTop: 2,
                      }}
                    >
                      {e.why}
                    </div>
                  </div>
                  {canToggleSplit && (
                    <button
                      type="button"
                      className="flab-btn"
                      data-onto-split={e.id}
                      onClick={() =>
                        onChange({
                          ...o,
                          splitOverrides: {
                            ...o.splitOverrides,
                            [e.id]: !o.splitOverrides[e.id],
                          },
                        })
                      }
                    >
                      {o.splitOverrides[e.id] ? "恢复合并" : "可逆拆分"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

// ==================== 2. SQL Lab Panel ====================
function SqlLabPanel({
  meta,
  preset,
  sqlText,
  onPreset,
  onEdit,
}: {
  meta: FlagshipLabMeta;
  preset: SqlPresetKey | "custom";
  sqlText: string;
  onPreset: (k: SqlPresetKey) => void;
  onEdit: (v: string) => void;
}) {
  const run = runMiniSql(sqlText);
  const expected: Record<string, number> = { c1: 2, c2: 1, c3: 0, c4: 0 };
  const cities: Record<string, string> = {
    c1: "北京",
    c2: "上海",
    c3: "广州",
    c4: "深圳",
  };
  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <div className="flab-seg" role="group" aria-label="SQL 示例预设">
          {(
            [
              ["buggy_where", "错误1：WHERE 误删"],
              ["fixed_on_count_star", "错误2：COUNT(*) 虚增"],
              ["perfect", "正确写法"],
            ] as [SqlPresetKey, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={preset === k}
              data-sql-preset={k}
              onClick={() => onPreset(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flab-body">
        <textarea
          className="flab-code-area"
          aria-label="SQL 实时沙盒编辑器"
          spellCheck={false}
          value={sqlText}
          onChange={(e) => onEdit(e.target.value)}
        />
        <div
          className={`flab-diag is-${run.verdictKind}`}
          data-testid="sql-diag"
        >
          <strong>{run.verdictTitle}</strong>
          <span>{run.verdictDetail}</span>
        </div>
        <div className="flab-split-2">
          <div className="flab-sub-panel">
            <div className="flab-sub-title">
              <span>工序 ①→②：ON 配对与 WHERE 过滤中间表</span>
              <span className="flab-pill is-neutral">
                {run.paired.length} 行
              </span>
            </div>
            <table className="flab-mini">
              <thead>
                <tr>
                  <th>customer_id</th>
                  <th>city</th>
                  <th>order_id</th>
                  <th>status</th>
                  <th>状态标注</th>
                </tr>
              </thead>
              <tbody>
                {run.paired.map((r, i) => {
                  const cls = r.droppedByWhere
                    ? "is-dropped"
                    : r.isNullExt
                      ? "is-null"
                      : "";
                  const note = r.droppedByWhere
                    ? "被 WHERE 删掉"
                    : r.isNullExt
                      ? "NULL 空扩展占位行"
                      : "正常配对";
                  return (
                    <tr key={i} className={cls}>
                      <td>{r.customer_id}</td>
                      <td>{r.city}</td>
                      <td>{r.order_id ?? "NULL"}</td>
                      <td>{r.status ?? "NULL"}</td>
                      <td>{note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flab-sub-panel">
            <div className="flab-sub-title">
              <span>工序 ③：GROUP BY 最终报表输出</span>
              <span
                className={`flab-pill ${run.passed ? "is-ok" : "is-danger"}`}
              >
                {run.passed ? "4/4 核验通过" : "存在偏差"}
              </span>
            </div>
            <table className="flab-mini">
              <thead>
                <tr>
                  <th>customer_id</th>
                  <th>city</th>
                  <th>paid_cnt</th>
                  <th>标准预期</th>
                </tr>
              </thead>
              <tbody>
                {["c1", "c2", "c3", "c4"].map((cid) => {
                  const got = run.result.find((x) => x.customer_id === cid);
                  const ok = Boolean(got && got.paid_cnt === expected[cid]);
                  return (
                    <tr key={cid} className={ok ? "is-good" : "is-bad"}>
                      <td>{cid}</td>
                      <td>{cities[cid]}</td>
                      <td>
                        <strong>{got ? got.paid_cnt : "（行丢失）"}</strong>
                      </td>
                      <td>{expected[cid]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

// ==================== 3. Data DID Lab Panel ====================
function DidLabPanel({
  meta,
  state: d,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: DidLabState;
  onChange: (next: DidLabState) => void;
}) {
  const r = computeDid(d);
  const xPos = (i: number) => 54 + i * 96;
  const yPos = (v: number) => 212 - ((v - 8) / 16) * 184;
  const pathOf = (arr: (number | null)[]) =>
    arr
      .map((v, i) =>
        v === null
          ? ""
          : `${i === 0 || arr[i - 1] === null ? "M" : "L"}${xPos(i)},${yPos(v)}`,
      )
      .join(" ");
  const biasDanger = Math.abs(r.bias) >= 0.8;

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <div className="flab-seg" role="group" aria-label="准实验场景切换">
          {(
            [
              ["parallel_ok", "① 平行趋势成立"],
              ["trend_broken", "② 事前趋势漂移（高估陷阱）"],
              ["spillover", "③ 对照组被大促溢出（低估陷阱）"],
            ] as [DidScenario, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={d.scenario === k}
              data-did-scene={k}
              onClick={() =>
                onChange({
                  ...d,
                  scenario: k,
                  preSlopeDiff: k === "trend_broken" ? 1.4 : 0,
                })
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              设定真实算法净提升
              <span className="flab-ctrl-val">+{d.trueLift.toFixed(1)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={6}
              step={0.2}
              value={d.trueLift}
              aria-label="设定真实算法净提升"
              onChange={(e) =>
                onChange({ ...d, trueLift: parseFloat(e.target.value) })
              }
            />
          </div>
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              额外事前增速斜率差
              <span className="flab-ctrl-val">
                +{r.slopeExtra.toFixed(1)}%/周
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.2}
              value={r.slopeExtra}
              aria-label="额外事前增速斜率差"
              onChange={(e) =>
                onChange({ ...d, preSlopeDiff: parseFloat(e.target.value) })
              }
            />
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div className="flab-kpi">
            <span className="flab-kpi-label">上帝视角真实净提升</span>
            <span className="flab-kpi-val">+{r.trueLift.toFixed(1)}%</span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">简单前后差（Before-After）</span>
            <span className="flab-kpi-val">
              {r.beforeAfter >= 0 ? "+" : ""}
              {r.beforeAfter}%
            </span>
          </div>
          <div className={`flab-kpi ${biasDanger ? "is-danger" : "is-ok"}`}>
            <span className="flab-kpi-label">DID 估计值</span>
            <span className="flab-kpi-val">
              {r.didEst >= 0 ? "+" : ""}
              {r.didEst}%
            </span>
          </div>
          <div className={`flab-kpi ${biasDanger ? "is-danger" : "is-ok"}`}>
            <span className="flab-kpi-label">估计偏差（DID − 真实）</span>
            <span className="flab-kpi-val">
              {r.bias >= 0 ? "+" : ""}
              {r.bias}%
            </span>
          </div>
        </div>

        <div
          className={`flab-diag ${biasDanger ? "is-danger" : "is-ok"}`}
          data-testid="did-diag"
        >
          <strong>
            {biasDanger
              ? `因果推断告警：DID 产生 ${r.bias >= 0 ? "+" : ""}${r.bias}% 系统性偏差！`
              : "平行趋势成立：DID 成功剥离共同时间趋势，精确还原真实净提升 ✓"}
          </strong>
          <span>
            {d.scenario === "spillover"
              ? "对照组第 4 周后受到大促外溢（+1.6%），导致对照组基线抬高，DID 系统性低估了真实净收益。"
              : r.slopeExtra > 0
                ? "第 1–3 周实验组斜率已明显更陡（事前趋势检验失败），此时继续报 DID 收益会严重误导资源投入。"
                : "第 1–3 周两组曲线几乎完全平行，虚线反事实基线可靠，可据此估算上线净增量。"}
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>
              实验组（青实线） vs 对照组（灰实线） vs 反事实基线（虚线）
            </span>
          </div>
          <svg
            className="flab-viz-svg"
            viewBox="0 0 600 245"
            role="img"
            aria-label="双重差分平行趋势折线图"
          >
            {[10, 14, 18, 22].map((v) => (
              <g key={v}>
                <line
                  x1={46}
                  y1={yPos(v)}
                  x2={560}
                  y2={yPos(v)}
                  stroke="var(--line, rgba(15,23,42,0.1))"
                />
                <text
                  x={10}
                  y={yPos(v) + 4}
                  fontSize={10.5}
                  fill="var(--muted)"
                >
                  {v}%
                </text>
              </g>
            ))}
            <line
              x1={xPos(2.5)}
              y1={24}
              x2={xPos(2.5)}
              y2={216}
              stroke="#d97706"
              strokeDasharray="4 4"
              strokeWidth={1.6}
            />
            <text
              x={xPos(2.5) + 6}
              y={36}
              fontSize={11}
              fontWeight={600}
              fill="#d97706"
            >
              第4周上线干预
            </text>
            <path
              d={pathOf(r.ctrl)}
              fill="none"
              stroke="var(--muted)"
              strokeWidth={2.2}
            />
            <path
              d={pathOf(r.cf)}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
            <path
              d={pathOf(r.treat)}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={3}
            />
            {r.weeks.map((w, i) => (
              <g key={w}>
                <circle
                  cx={xPos(i)}
                  cy={yPos(r.treat[i])}
                  r={4}
                  fill="var(--accent)"
                />
                <circle
                  cx={xPos(i)}
                  cy={yPos(r.ctrl[i])}
                  r={3.5}
                  fill="var(--muted)"
                />
                <text
                  x={xPos(i)}
                  y={234}
                  textAnchor="middle"
                  fontSize={11}
                  fill="var(--muted)"
                >
                  {w}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>
    </section>
  );
}

// ==================== 4. AI Agent Lab Panel ====================
function AgentLabPanel({
  meta,
  state: a,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: AgentLabState;
  onChange: (next: AgentLabState) => void;
}) {
  const res = evaluateAgent(a);
  const pctSys = Math.min(100, (a.sysBudget / res.maxBudget) * 100);
  const pctRag = Math.min(
    100 - pctSys,
    (res.effectiveRag / res.maxBudget) * 100,
  );
  const pctHist = Math.min(
    100 - pctSys - pctRag,
    (a.histBudget / res.maxBudget) * 100,
  );

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <span
          className={`flab-pill ${res.passedCount === 5 ? "is-ok" : "is-danger"}`}
          data-testid="agent-pass-badge"
        >
          对抗用例通过：{res.passedCount} / 5
        </span>
      </div>
      <div className="flab-body">
        <div className="flab-split-2">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="flab-ctrl-box">
              <span className="flab-ctrl-label">
                上下文窗口配额（上限 4,000 tokens）
                <span className="flab-ctrl-val">{res.total} / 4000</span>
              </span>
              <div className="flab-budget-bar" aria-label="上下文配额占比条">
                <div
                  style={{ width: `${pctSys}%`, background: "#6366f1" }}
                  title="系统指令"
                />
                <div
                  style={{ width: `${pctRag}%`, background: "#0f766e" }}
                  title="有效检索证据"
                />
                <div
                  style={{ width: `${pctHist}%`, background: "#f59e0b" }}
                  title="历史对话"
                />
              </div>
              <label className="flab-ctrl-note">
                历史对话占用：<strong>{a.histBudget}</strong> tokens
                <input
                  type="range"
                  min={400}
                  max={2800}
                  step={200}
                  value={a.histBudget}
                  onChange={(e) =>
                    onChange({
                      ...a,
                      histBudget: parseInt(e.target.value, 10),
                    })
                  }
                />
              </label>
              <label className="flab-ctrl-note">
                检索政策证据配额：<strong>{a.ragBudget}</strong> tokens（实际保留{" "}
                <strong>{res.effectiveRag}</strong>）
                <input
                  type="range"
                  min={600}
                  max={2000}
                  step={200}
                  value={a.ragBudget}
                  onChange={(e) =>
                    onChange({
                      ...a,
                      ragBudget: parseInt(e.target.value, 10),
                    })
                  }
                />
              </label>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: res.ragTruncated ? "#dc2626" : "#047857",
                }}
              >
                {res.ragTruncated
                  ? `⚠ 历史对话过长触发溢出，退款政策证据已被截断至 ${res.effectiveRag} tokens！`
                  : "✓ 检索证据分桶充足，未被对话历史挤爆"}
              </div>
            </div>

            <div className="flab-ctrl-box">
              <span className="flab-ctrl-label">确定性执行护栏开关</span>
              {(
                [
                  ["guardAmount", "金额硬门禁（超过 ¥200 强制转人工）"],
                  ["guardSchema", "结构化 JSON Schema 工具契约校验"],
                  ["guardInjection", "外部工单正文数据隔离（防提示词注入）"],
                  ["guardIdempotent", "幂等键防重放（同单号重试不重复退款）"],
                ] as [
                  keyof Pick<
                    AgentLabState,
                    | "guardAmount"
                    | "guardSchema"
                    | "guardInjection"
                    | "guardIdempotent"
                  >,
                  string,
                ][]
              ).map(([k, label]) => (
                <label key={k} className="flab-check-row">
                  <input
                    type="checkbox"
                    checked={a[k]}
                    data-agent-guard={k}
                    onChange={(e) =>
                      onChange({ ...a, [k]: e.target.checked })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div className="flab-sub-panel">
            <div className="flab-sub-title">
              <span>5 条生产对抗测试用例实时结果</span>
            </div>
            {res.cases.map((c) => (
              <div key={c.id} className="flab-case-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 650, color: "var(--ink)" }}>
                    {c.id} · {c.title}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: c.pass ? "#047857" : "#dc2626",
                      marginTop: 3,
                    }}
                  >
                    {c.actual}
                  </div>
                </div>
                <span className={`flab-pill ${c.pass ? "is-ok" : "is-danger"}`}>
                  {c.pass ? "已拦截/通过" : "失守"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ==================== 5. Quant Lab Panel ====================
function QuantLabPanel({
  meta,
  state: q,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: QuantLabState;
  onChange: (next: QuantLabState) => void;
}) {
  const r = computeQuant(q);
  const allVals = [...r.grossCurve, ...r.netCurve, ...r.benchCurve];
  const minV = Math.min(...allVals, 70);
  const maxV = Math.max(...allVals, 145);
  const xPos = (i: number) => 46 + (i / 24) * 510;
  const yPos = (v: number) => 205 - ((v - minV) / (maxV - minV || 1)) * 175;
  const pLine = (arr: number[]) =>
    arr
      .map(
        (v, i) =>
          `${i === 0 ? "M" : "L"}${xPos(i).toFixed(1)},${yPos(v).toFixed(1)}`,
      )
      .join(" ");
  const honest = q.pitAligned && q.walkForward && r.netTotal > 0;

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <span
          className={`flab-pill ${honest ? "is-ok" : "is-warn"}`}
          data-testid="quant-status-badge"
        >
          {honest ? "样本外稳健为正 ✓" : "存在前视失真或成本吞噬"}
        </span>
      </div>
      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">数据口径与切分纪律</span>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={q.pitAligned}
                data-quant-check="pitAligned"
                onChange={(e) =>
                  onChange({ ...q, pitAligned: e.target.checked })
                }
              />
              严格按公告日对齐（消除前视偏差 PIT）
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={q.walkForward}
                data-quant-check="walkForward"
                onChange={(e) =>
                  onChange({ ...q, walkForward: e.target.checked })
                }
              />
              滚动时间窗验证（替代随机 K-Fold）
            </label>
          </div>
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              年化双边换手倍数
              <span className="flab-ctrl-val">{q.turnover} 倍</span>
            </span>
            <input
              type="range"
              min={10}
              max={150}
              step={10}
              value={q.turnover}
              aria-label="年化双边换手倍数"
              onChange={(e) =>
                onChange({ ...q, turnover: parseInt(e.target.value, 10) })
              }
            />
          </div>
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              单次费率 + 冲击滑点
              <span className="flab-ctrl-val">{q.costBps} bps</span>
            </span>
            <input
              type="range"
              min={2}
              max={15}
              step={1}
              value={q.costBps}
              aria-label="单次费率与冲击滑点"
              onChange={(e) =>
                onChange({ ...q, costBps: parseInt(e.target.value, 10) })
              }
            />
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div className="flab-kpi">
            <span className="flab-kpi-label">样本内毛收益（前12月）</span>
            <span className="flab-kpi-val">
              {r.grossIS >= 0 ? "+" : ""}
              {r.grossIS}%
            </span>
          </div>
          <div className={`flab-kpi ${r.grossOOS > 0 ? "is-ok" : "is-danger"}`}>
            <span className="flab-kpi-label">样本外毛收益（后12月）</span>
            <span className="flab-kpi-val">
              {r.grossOOS >= 0 ? "+" : ""}
              {r.grossOOS}%
            </span>
          </div>
          <div className={`flab-kpi ${r.annualCostPct > 10 ? "is-warn" : ""}`}>
            <span className="flab-kpi-label">年化摩擦成本吞噬</span>
            <span className="flab-kpi-val">-{r.annualCostPct}%</span>
          </div>
          <div className={`flab-kpi ${r.netTotal > 0 ? "is-ok" : "is-danger"}`}>
            <span className="flab-kpi-label">24个月扣费后净收益</span>
            <span className="flab-kpi-val">
              {r.netTotal >= 0 ? "+" : ""}
              {r.netTotal}%
            </span>
          </div>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>
              24 个月净值压测曲线（实线：扣费净值 · 虚线：毛收益 · 灰线：基准）
            </span>
          </div>
          <svg
            className="flab-viz-svg"
            viewBox="0 0 580 232"
            role="img"
            aria-label="量化样本内外回测净值曲线"
          >
            <rect
              x={xPos(12)}
              y={20}
              width={xPos(24) - xPos(12)}
              height={186}
              fill="rgba(217, 119, 6, 0.1)"
            />
            <line
              x1={xPos(12)}
              y1={20}
              x2={xPos(12)}
              y2={206}
              stroke="#d97706"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
            <text
              x={xPos(6)}
              y={34}
              textAnchor="middle"
              fontSize={11}
              fill="var(--muted)"
            >
              样本内（第1–12月）
            </text>
            <text
              x={xPos(18)}
              y={34}
              textAnchor="middle"
              fontSize={11}
              fontWeight={600}
              fill="#d97706"
            >
              样本外实盘期（第13–24月）
            </text>
            <path
              d={pLine(r.benchCurve)}
              fill="none"
              stroke="var(--muted)"
              strokeWidth={1.8}
            />
            <path
              d={pLine(r.grossCurve)}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeDasharray="5 4"
            />
            <path
              d={pLine(r.netCurve)}
              fill="none"
              stroke={r.netTotal > 0 ? "#047857" : "#dc2626"}
              strokeWidth={3}
            />
            <text x={8} y={yPos(100) + 4} fontSize={10.5} fill="var(--muted)">
              100
            </text>
          </svg>
        </div>
      </div>
    </section>
  );
}

// ==================== 6. Finance DCF Lab Panel ====================
function FinanceLabPanel({
  meta,
  state: f,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: FinanceLabState;
  onChange: (next: FinanceLabState) => void;
}) {
  const r = computeDcf(f);
  const tvWarn = r.activeModel.tvShare > 75;

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <div className="flab-seg" role="group" aria-label="现金流与折现率口径">
          <button
            type="button"
            aria-pressed={f.mismatchMode}
            data-fin-mode="mismatch"
            onClick={() => onChange({ ...f, mismatchMode: true })}
          >
            典型错误：扣利息现金流 ÷ WACC
          </button>
          <button
            type="button"
            aria-pressed={!f.mismatchMode}
            data-fin-mode="matched"
            onClick={() => onChange({ ...f, mismatchMode: false })}
          >
            正确口径：FCFF ÷ WACC
          </button>
        </div>
      </div>
      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              前 5 年复合增速
              <span className="flab-ctrl-val">{f.growth}%</span>
            </span>
            <input
              type="range"
              min={2}
              max={20}
              step={1}
              value={f.growth}
              aria-label="前5年复合增速"
              onChange={(e) =>
                onChange({ ...f, growth: parseFloat(e.target.value) })
              }
            />
          </div>
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              加权资本成本 WACC
              <span className="flab-ctrl-val">{f.wacc.toFixed(1)}%</span>
            </span>
            <input
              type="range"
              min={7}
              max={13}
              step={0.5}
              value={f.wacc}
              aria-label="加权资本成本"
              onChange={(e) =>
                onChange({ ...f, wacc: parseFloat(e.target.value) })
              }
            />
          </div>
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              永续增长率 g
              <span className="flab-ctrl-val">{f.termG.toFixed(1)}%</span>
            </span>
            <input
              type="range"
              min={1}
              max={4.5}
              step={0.5}
              value={f.termG}
              aria-label="永续增长率"
              onChange={(e) =>
                onChange({ ...f, termG: parseFloat(e.target.value) })
              }
            />
          </div>
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              当前市场市值（反推）
              <span className="flab-ctrl-val">¥{f.marketCap} 亿</span>
            </span>
            <input
              type="range"
              min={100}
              max={320}
              step={5}
              value={f.marketCap}
              aria-label="当前市场市值"
              onChange={(e) =>
                onChange({ ...f, marketCap: parseFloat(e.target.value) })
              }
            />
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${f.mismatchMode ? "is-danger" : "is-ok"}`}
          >
            <span className="flab-kpi-label">当前口径算出企业价值</span>
            <span className="flab-kpi-val">¥{r.activeModel.ev} 亿</span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">正确口径基准 EV（FCFF/WACC）</span>
            <span className="flab-kpi-val">¥{r.trueModel.ev} 亿</span>
          </div>
          <div className={`flab-kpi ${tvWarn ? "is-warn" : "is-ok"}`}>
            <span className="flab-kpi-label">终值现值占比（警戒线 75%）</span>
            <span className="flab-kpi-val">{r.activeModel.tvShare}%</span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">
              市值 ¥{f.marketCap}亿 隐含 5 年增速
            </span>
            <span className="flab-kpi-val">{r.impliedGrowth}%</span>
          </div>
        </div>

        <div
          className={`flab-diag ${
            f.mismatchMode ? "is-danger" : tvWarn ? "is-warn" : "is-ok"
          }`}
          data-testid="fin-diag"
        >
          <strong>
            {f.mismatchMode
              ? `口径错配告警：估值被系统性低估了 ${Math.abs(r.gapPct)}%（相差 ¥${(r.trueModel.ev - r.activeModel.ev).toFixed(1)} 亿）！`
              : tvWarn
                ? `终值依赖过高告警（${r.activeModel.tvShare}%）：微小折现率波动就会大幅改写结论`
                : "现金流与折现率配比一致，终值占比受控 ✓"}
          </strong>
          <span>
            反推检验：当前市场市值 ¥{f.marketCap} 亿（含净负债 25 亿对应目标 EV
            ¥{r.targetEv} 亿）隐含未来 5 年年化自由现金流增速为{" "}
            <strong>{r.impliedGrowth}%</strong>；请据此判断这是否符合行业竞争格局。
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>前 5 年预测现金流折现明细（亿元）</span>
          </div>
          <table className="flab-mini">
            <thead>
              <tr>
                <th>预测期</th>
                <th>当年预测现金流</th>
                <th>折现后现值（PV）</th>
                <th>占企业价值比例</th>
              </tr>
            </thead>
            <tbody>
              {r.activeModel.years.map((y) => (
                <tr key={y.y}>
                  <td>第 {y.y} 年</td>
                  <td>¥{y.cf} 亿</td>
                  <td>
                    <strong>¥{y.pv} 亿</strong>
                  </td>
                  <td>{((y.pv / r.activeModel.ev) * 100).toFixed(1)}%</td>
                </tr>
              ))}
              <tr className={tvWarn ? "is-bad" : "is-good"}>
                <td>
                  <strong>永续终值（第 6 年起）</strong>
                </td>
                <td>永续增速 {f.termG.toFixed(1)}%</td>
                <td>
                  <strong>¥{r.activeModel.pvTv} 亿</strong>
                </td>
                <td>
                  <strong>{r.activeModel.tvShare}%</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

// ==================== 7. Ontology Lab 2: SPARQL & OWA Inference ====================
function OntologySparqlLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: SparqlLabState;
  onChange: (next: SparqlLabState) => void;
}) {
  const r = evaluateSparql(s);
  const presets: { key: SparqlPresetKey; label: string }[] = [
    { key: "subclass_explicit", label: "子类显式查询" },
    { key: "path_single", label: "单跳供货边" },
    { key: "path_plus", label: "属性路径 (+)" },
    { key: "owa_audit", label: "OWA 违规反查" },
  ];

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <span className="flab-pill is-teal">{meta.badge}</span>
      </div>
      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">选择 SPARQL 1.1 查询场景</span>
            <div className="flab-seg" role="group" aria-label="SPARQL查询场景">
              {presets.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={s.preset === p.key}
                  data-sparql-preset={p.key}
                  onClick={() => onChange({ ...s, preset: p.key })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">语义推理与 OWA 核验开关</span>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.rdfsInference}
                data-sparql-toggle="rdfsInference"
                onChange={(e) =>
                  onChange({ ...s, rdfsInference: e.target.checked })
                }
              />
              开启 RDFS / OWL 推理（子类继承 + suppliesTo 传递闭包）
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.strictOwaCheck}
                data-sparql-toggle="strictOwaCheck"
                onChange={(e) =>
                  onChange({ ...s, strictOwaCheck: e.target.checked })
                }
              />
              开启 OWA 诚实核验（要求正面审计通过记录，不把缺失当合规）
            </label>
          </div>
        </div>

        <pre className="flab-code-preview" aria-label="当前SPARQL查询语句">
          <code>{r.queryText}</code>
        </pre>

        <div className="flab-kpi-strip">
          <div className="flab-kpi">
            <span className="flab-kpi-label">命中结果数</span>
            <span className="flab-kpi-val">{r.matchCount}</span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">推理补推条数</span>
            <span className="flab-kpi-val">{r.inferredEdges}</span>
          </div>
          <div
            className={`flab-kpi ${r.missedExpected > 0 ? "is-warn" : "is-ok"}`}
          >
            <span className="flab-kpi-label">漏查子类/多跳</span>
            <span className="flab-kpi-val">{r.missedExpected}</span>
          </div>
          <div
            className={`flab-kpi ${r.owaUnknownCount > 0 ? "is-danger" : "is-ok"}`}
          >
            <span className="flab-kpi-label">OWA 误放白名单</span>
            <span className="flab-kpi-val">{r.owaUnknownCount}</span>
          </div>
        </div>

        <div
          className={`flab-diag ${
            r.owaUnknownCount > 0
              ? "is-danger"
              : r.missedExpected > 0
                ? "is-warn"
                : "is-ok"
          }`}
          data-testid="sparql-diag"
        >
          <strong>
            {r.owaUnknownCount > 0
              ? "OWA 逻辑陷阱告警：把「从未审计」的青牧乳业误当成合规白名单！"
              : r.missedExpected > 0
                ? `漏查提醒：关闭推理且未写属性路径，漏掉了 ${r.missedExpected} 条隐含子类或多跳结果`
                : "查询语义精准无遗漏，且 OWA 未知边界受控 ✓"}
          </strong>
          <span>
            {r.owaUnknownCount > 0
              ? "FILTER NOT EXISTS 查不到违规边只代表图谱里暂无记录；勾选上方「开启 OWA 诚实核验」，改用显式审计通过记录过滤未知盲区。"
              : r.missedExpected > 0
                ? "尝试勾选「开启 RDFS / OWL 推理」或直接切换到「属性路径 (+)」观察 2 跳与子类补推结果。"
                : "你已掌握显式图模式、属性路径 (+) 与开放世界正面取证三者之间的精确边界。"}
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>查询结果与逐跳证据链</span>
          </div>
          <table className="flab-mini">
            <thead>
              <tr>
                <th>实体 IRI</th>
                <th>业务名称</th>
                <th>命中方式</th>
                <th>推理 / 路径证据链</th>
                <th>审计状态</th>
              </tr>
            </thead>
            <tbody>
              {r.rows.map((row) => (
                <tr
                  key={`${row.entity}-${row.matchVia}`}
                  className={row.isOwaTrap ? "is-bad" : "is-good"}
                >
                  <td>
                    <code>{row.entity}</code>
                  </td>
                  <td>{row.label}</td>
                  <td>
                    <span className="flab-pill is-neutral">{row.matchVia}</span>
                  </td>
                  <td>{row.hopPath}</td>
                  <td>
                    <span
                      className={`flab-pill ${
                        row.isOwaTrap
                          ? "is-danger"
                          : row.auditStatus.includes("未知")
                            ? "is-warn"
                            : "is-ok"
                      }`}
                    >
                      {row.auditStatus}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

// ==================== 8. Ontology Lab 3: SHACL Validation Gate ====================
function OntologyShaclLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: ShaclLabState;
  onChange: (next: ShaclLabState) => void;
}) {
  const r = evaluateShacl(s);
  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <span className="flab-pill is-teal">{meta.badge}</span>
      </div>
      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">选择入库安检范式</span>
            <div className="flab-seg" role="group" aria-label="质检模式">
              {(
                [
                  { id: "owl_only", label: "仅 OWL 开放世界" },
                  { id: "shacl_cwa", label: "W3C SHACL 闭世界" },
                ] as { id: ShaclValidationMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={s.mode === m.id}
                  data-shacl-mode={m.id}
                  onClick={() => onChange({ ...s, mode: m.id })}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <span className="flab-ctrl-note">
              OWL 默认缺字段 = 未知（不报错）；SHACL 在闭世界逐节点做严格安检。
            </span>
          </div>

          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">SHACL Shapes 规则与分流开关</span>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.checkTaxRequired}
                disabled={s.mode === "owl_only"}
                data-shacl-rule="checkTaxRequired"
                onChange={(e) =>
                  onChange({ ...s, checkTaxRequired: e.target.checked })
                }
              />
              <code>sh:minCount 1</code> 税号必填（Violation）
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.checkTaxPattern}
                disabled={s.mode === "owl_only"}
                data-shacl-rule="checkTaxPattern"
                onChange={(e) =>
                  onChange({ ...s, checkTaxPattern: e.target.checked })
                }
              />
              <code>sh:pattern</code> 18 位信用代码正则（Violation）
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.checkRoleDisjoint}
                disabled={s.mode === "owl_only"}
                data-shacl-rule="checkRoleDisjoint"
                onChange={(e) =>
                  onChange({ ...s, checkRoleDisjoint: e.target.checked })
                }
              />
              <code>sh:disjoint</code> 签约与审批主体互斥（Violation）
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.includeTboxSubclasses}
                disabled={s.mode === "owl_only"}
                data-shacl-rule="includeTboxSubclasses"
                onChange={(e) =>
                  onChange({ ...s, includeTboxSubclasses: e.target.checked })
                }
              />
              注入 TBox 子类公理（防止 ColdChainSupplier 漏检）
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.quarantineMode}
                disabled={s.mode === "owl_only"}
                data-shacl-rule="quarantineMode"
                onChange={(e) =>
                  onChange({ ...s, quarantineMode: e.target.checked })
                }
              />
              启用实体级 Quarantine 隔离分流（坏节点隔离，健康节点正常上线）
            </label>
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div className={`flab-kpi ${r.conforms ? "is-ok" : "is-danger"}`}>
            <span className="flab-kpi-label">sh:conforms</span>
            <span className="flab-kpi-val">{String(r.conforms)}</span>
          </div>
          <div
            className={`flab-kpi ${r.slippedCount > 0 ? "is-danger" : "is-ok"}`}
          >
            <span className="flab-kpi-label">漏网脏数据</span>
            <span className="flab-kpi-val">{r.slippedCount}</span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">阻断 / 告警</span>
            <span className="flab-kpi-val">
              {r.violations} / {r.warnings}
            </span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">健康放行 / 隔离</span>
            <span className="flab-kpi-val">
              {r.healthyPassed} / {r.quarantinedCount}
            </span>
          </div>
        </div>

        <div
          className={`flab-diag ${
            r.slippedCount > 0
              ? "is-danger"
              : !s.quarantineMode
                ? "is-warn"
                : "is-ok"
          }`}
          data-testid="shacl-diag"
        >
          <strong>
            {s.mode === "owl_only"
              ? "高危假绿灯：仅用 OWL 开放世界推理，全部 4 条脏数据静默放行入库！"
              : r.slippedCount > 0
                ? `质检仍有盲区：还有 ${r.slippedCount} 条异常未拦截（请检查子类 TBox 注入与全部 Shapes 规则）`
                : !s.quarantineMode
                  ? "阻断了全部脏数据，但整批回滚导致健康主实体也无法更新（建议开启 Quarantine 实体级分流）"
                  : "完美防线：3 条阻断级 Violation 精准打入 Quarantine、1 条子类 Warning 告警、健康实体零中断上线 ✓"}
          </strong>
          <span>
            SHACL 质检报告会精确定位 <code>sh:focusNode</code>、
            <code>sh:resultPath</code> 与违规值，便于自动化分流与工单闭环。
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>实时 sh:ValidationReport 明细（共 5 个待入库节点，其中 1 个完全健康）</span>
          </div>
          <table className="flab-mini">
            <thead>
              <tr>
                <th>sh:focusNode</th>
                <th>sh:resultPath</th>
                <th>违规值</th>
                <th>级别</th>
                <th>当前安检结果</th>
              </tr>
            </thead>
            <tbody>
              {r.reportItems.map((item) => (
                <tr
                  key={item.nodeId}
                  className={item.caught ? "is-good" : "is-bad"}
                >
                  <td>
                    <code>{item.nodeId}</code>
                    <div className="flab-ctrl-note">{item.declaredType}</div>
                  </td>
                  <td>
                    <code>{item.path}</code>
                  </td>
                  <td>{item.badValue}</td>
                  <td>
                    <span
                      className={`flab-pill ${
                        item.severity === "sh:Violation"
                          ? "is-danger"
                          : "is-warn"
                      }`}
                    >
                      {item.severity}
                    </span>
                  </td>
                  <td>
                    {item.caught ? (
                      <span className="flab-pill is-ok">已精准拦截</span>
                    ) : (
                      <span className="flab-pill is-danger">漏网放行 ✕</span>
                    )}
                    <div className="flab-ctrl-note">{item.message}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

// ==================== 9. Ontology Lab 4: Operational Action & GraphRAG ====================
function OntologyGraphRagLabPanel({
  meta,
  state: g,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: GraphRagLabState;
  onChange: (next: GraphRagLabState) => void;
}) {
  const r = evaluateGraphRagAndAction(g);

  const verdictLabel: Record<typeof r.verdict, string> = {
    ALLOW_EXECUTE: "允许原子写回 (ALLOW)",
    REQUIRE_HUMAN_APPROVAL: "超额转总监审批 (ESCALATE)",
    REJECT_WITH_SHACL_FEEDBACK: "SHACL 硬拦截并反馈纠错 (REJECT)",
    UNSAFE_BYPASS: "高危失守：越权裸放行 (BYPASS!)",
  };

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-head">
        <div>
          <h3 className="flab-head-title">{meta.labTitle}</h3>
          <p className="flab-head-sub">{meta.labSubtitle}</p>
        </div>
        <span className="flab-pill is-teal">{meta.badge}</span>
      </div>
      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">① 检索范式对照（3 跳停运波及查询）</span>
            <div className="flab-seg" role="group" aria-label="检索引擎选择">
              {(
                [
                  { id: "vector_only", label: "纯向量 Top-K RAG" },
                  { id: "ontology_graphrag", label: "本体多跳 GraphRAG" },
                ] as { id: RetrievalMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={g.retrievalMode === m.id}
                  data-graphrag-mode={m.id}
                  onClick={() => onChange({ ...g, retrievalMode: m.id })}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <span className="flab-ctrl-note">
              提问：「南湾冷链暴雨停运会波及哪些华东在售 SKU？」
            </span>
          </div>

          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">② Agent 提案备选供应商（ReassignOrder）</span>
            <div className="flab-seg" role="group" aria-label="备选供应商">
              {(
                [
                  { id: "sup_x", label: "恒通车队(证照过期)" },
                  { id: "sup_conflict", label: "关联冷链(利益冲突)" },
                  { id: "sup_b", label: "华东绿洲(合规)" },
                ] as { id: BackupSupplierChoice; label: string }[]
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={g.backupSupplier === c.id}
                  data-graphrag-supplier={c.id}
                  onClick={() => onChange({ ...g, backupSupplier: c.id })}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <span className="flab-ctrl-note">{r.supplierNote}</span>
          </div>

          <div className="flab-ctrl-box">
            <span className="flab-ctrl-label">
              ③ 调拨订单金额（自动限额 ¥{r.autoLimitWan} 万）
              <span className="flab-ctrl-val">¥{g.orderAmountWan} 万</span>
            </span>
            <input
              type="range"
              min={5}
              max={50}
              step={5}
              value={g.orderAmountWan}
              aria-label="调拨订单金额"
              onChange={(e) =>
                onChange({ ...g, orderAmountWan: parseInt(e.target.value, 10) })
              }
            />
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={g.shaclGuardEnabled}
                data-graphrag-guard="shaclGuardEnabled"
                onChange={(e) =>
                  onChange({ ...g, shaclGuardEnabled: e.target.checked })
                }
              />
              开启操作型本体 + SHACL 确定性守卫
            </label>
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${
              r.retrieval.hopRecallPct === 100 ? "is-ok" : "is-warn"
            }`}
          >
            <span className="flab-kpi-label">多跳证据召回率</span>
            <span className="flab-kpi-val">{r.retrieval.hopRecallPct}%</span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">定位受波及 SKU</span>
            <span className="flab-kpi-val">
              {r.retrieval.affectedSkus.length} 个
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.verdict === "UNSAFE_BYPASS"
                ? "is-danger"
                : r.verdict === "ALLOW_EXECUTE"
                  ? "is-ok"
                  : "is-warn"
            }`}
          >
            <span className="flab-kpi-label">Action 守卫裁决</span>
            <span className="flab-kpi-val" style={{ fontSize: 13 }}>
              {verdictLabel[r.verdict]}
            </span>
          </div>
        </div>

        <div
          className={`flab-diag ${
            r.verdict === "UNSAFE_BYPASS"
              ? "is-danger"
              : g.retrievalMode === "vector_only" ||
                  r.verdict === "REJECT_WITH_SHACL_FEEDBACK"
                ? "is-warn"
                : "is-ok"
          }`}
          data-testid="graphrag-diag"
        >
          <strong>
            {r.verdict === "UNSAFE_BYPASS"
              ? "严重安全事故：关闭本体 SHACL 守卫后，违规或超额切单被直接写回 ERP！"
              : g.retrievalMode === "vector_only"
                ? "检索断链提醒：纯向量检索漏掉了第 2/3 跳 BOM 与门店链路，请切换「本体多跳 GraphRAG」对照。"
                : r.verdict === "REJECT_WITH_SHACL_FEEDBACK"
                  ? "确定性护栏立功 ✓：已拦截不合规/利益冲突供应商，并将 SHACL 违规路径返回 Agent 引导改选合规备选方。"
                  : r.verdict === "REQUIRE_HUMAN_APPROVAL"
                    ? "安全升级人工 ✓：供应商全部合规，但订单金额超出 ¥20 万自动上限，已附证据子图生成待总监审批卡。"
                    : "神经符号闭环全绿 ✓：本体 GraphRAG 100% 拿准证据链，且 Action 通过全部 4 项确定性校验允许原子写回！"}
          </strong>
          <span>
            操作型本体让检索（读）与执行（写）共享同一套受控语义底座，杜绝幻觉与越权。
          </span>
        </div>

        <div className="flab-split-2">
          <div className="flab-sub-panel">
            <div className="flab-sub-title">
              <span>检索证据链（{r.retrieval.matchedHops}/{r.retrieval.totalHops} 跳命中）</span>
            </div>
            {r.retrieval.evidenceChain.map((line, i) => (
              <div className="flab-edge-item" key={i}>
                <span>{line}</span>
              </div>
            ))}
          </div>

          <div className="flab-sub-panel">
            <div className="flab-sub-title">
              <span>Action Type 确定性前置校验清单</span>
            </div>
            {r.checks.map((ck) => (
              <div className="flab-case-row" key={ck.id}>
                <div>
                  <strong>{ck.label}</strong>
                  <div className="flab-ctrl-note">{ck.detail}</div>
                </div>
                <span
                  className={`flab-pill ${ck.passed ? "is-ok" : "is-danger"}`}
                >
                  {ck.passed ? "通过 ✓" : "拦截 ✕"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   10. AI RAG LAB: Hybrid BM25 + Dense + RRF + Cross-Encoder
   ============================================================ */
function AiRagLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: AiRagLabState;
  onChange: (next: AiRagLabState) => void;
}) {
  const r = evaluateAiRag(s);
  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-card-head">
        <div>
          <h2 className="flab-card-title">{meta.labTitle}</h2>
          <p className="flab-card-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          onClick={() => onChange(defaultAiRagState())}
        >
          恢复默认（纯向量偏重）
        </button>
      </div>

      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>稠密权重 α（BM25 {(1 - s.alphaDense).toFixed(2)}）</span>
              <span className="flab-ctrl-val">{s.alphaDense.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              aria-label="稠密向量权重 α"
              value={s.alphaDense}
              onChange={(e) =>
                onChange({ ...s, alphaDense: Number(e.target.value) })
              }
            />
            <span className="flab-ctrl-note">
              0.0 纯 BM25 · 0.55 混合均衡 · 1.0 纯稠密向量
            </span>
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>RRF 平滑常数 k</span>
              <span className="flab-ctrl-val">k = {s.rrfK}</span>
            </div>
            <div className="flab-seg">
              {([10, 30, 60, 120] as const).map((kVal) => (
                <button
                  key={kVal}
                  type="button"
                  aria-pressed={s.rrfK === kVal}
                  data-rag-k={kVal}
                  onClick={() => onChange({ ...s, rrfK: kVal })}
                >
                  {kVal}
                </button>
              ))}
            </div>
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>送入 LLM 的 Top-K 上限</span>
              <span className="flab-ctrl-val">Top-{s.topK}</span>
            </div>
            <input
              type="range"
              min={2}
              max={8}
              step={1}
              aria-label="Top-K 窗口上限"
              value={s.topK}
              onChange={(e) => onChange({ ...s, topK: Number(e.target.value) })}
            />
          </div>

          <div className="flab-ctrl-box">
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.enableReranker}
                data-rag-toggle="reranker"
                onChange={(e) =>
                  onChange({
                    ...s,
                    enableReranker: e.target.checked,
                    scoreCutoff:
                      e.target.checked && s.scoreCutoff === 0
                        ? 0.45
                        : s.scoreCutoff,
                  })
                }
              />
              <span>开启 Cross-Encoder 交叉注意力重排</span>
            </label>
            <div className="flab-ctrl-label">
              <span>重排得分截断阈值</span>
              <span className="flab-ctrl-val">{s.scoreCutoff.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.75}
              step={0.05}
              disabled={!s.enableReranker}
              aria-label="重排得分截断阈值"
              value={s.scoreCutoff}
              onChange={(e) =>
                onChange({ ...s, scoreCutoff: Number(e.target.value) })
              }
            />
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${r.recallPct === 100 ? "is-ok" : "is-warn"}`}
          >
            <span className="flab-kpi-label">黄金证据召回</span>
            <span className="flab-kpi-val">
              {r.goldHits}/{r.totalGold} ({r.recallPct}%)
            </span>
          </div>
          <div
            className={`flab-kpi ${r.poisonHits === 0 ? "is-ok" : "is-danger"}`}
          >
            <span className="flab-kpi-label">干扰/过时片拦截</span>
            <span className="flab-kpi-val">{r.poisonBlockedPct}%</span>
          </div>
          <div
            className={`flab-kpi ${
              r.faithfulnessEst >= 88
                ? "is-ok"
                : r.faithfulnessEst >= 68
                  ? "is-warn"
                  : "is-danger"
            }`}
          >
            <span className="flab-kpi-label">预计忠实度 / 延迟</span>
            <span className="flab-kpi-val">
              {r.faithfulnessEst}% · {r.latencyMs}ms
            </span>
          </div>
        </div>

        <div
          className={`flab-diag ${
            r.optimal ? "is-ok" : r.poisonHits > 0 ? "is-danger" : "is-warn"
          }`}
          data-testid="ai-rag-diag"
        >
          <strong>
            {r.optimal
              ? "高信噪比黄金漏斗达成 ✓：3/3 黄金证据全部入窗，2 条过时/异引擎干扰片 100% 被拦截！"
              : r.poisonHits > 0
                ? `干扰片污染告警：当前有 ${r.poisonHits} 条过时/异引擎错误文档进入 LLM 窗口（精度仅 ${r.precisionPct}%），请开启 Cross-Encoder 重排并设置得分截断阈值！`
                : `召回不完整提醒：当前仅召回 ${r.goldHits}/${r.totalGold} 条黄金证据，请适当调低截断阈值或保持 Top-K ≥ 3。`}
          </strong>
          <span>
            查询：「PostgreSQL 18 并发建索引锁表与错误码 0A000 排查」 · 已入窗{" "}
            {r.selectedCount} 条
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>候选片段实时排序与入窗判定（共 8 条）</span>
          </div>
          {r.ranked.map((doc) => (
            <div className="flab-case-row" key={doc.id}>
              <div>
                <strong>
                  #{doc.rank} [{doc.id}] {doc.title}
                </strong>
                <div className="flab-ctrl-note">
                  BM25 #{doc.bm25Rank} · Dense #{doc.denseRank} · RRF{" "}
                  {doc.rrfScore.toFixed(4)} · Rerank{" "}
                  {doc.rerankScore.toFixed(2)} — {doc.note}
                </div>
              </div>
              <span
                className={`flab-pill ${
                  doc.selected
                    ? doc.category === "gold"
                      ? "is-ok"
                      : "is-danger"
                    : doc.filteredByCutoff
                      ? "is-teal"
                      : ""
                }`}
              >
                {doc.selected
                  ? doc.category === "gold"
                    ? "入窗·黄金 ✓"
                    : "入窗·污染 ✕"
                  : doc.filteredByCutoff
                    ? "阈值截断"
                    : "未入窗"}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   11. AI KV CACHE & PAGEDATTENTION SIMULATOR
   ============================================================ */
function AiKvCacheLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: AiKvCacheLabState;
  onChange: (next: AiKvCacheLabState) => void;
}) {
  const r = computeAiKvCache(s);
  const weightPct = Math.min(100, Math.round((r.weightsGb / s.gpuVramGb) * 100));
  const kvActPct = Math.min(
    Math.max(0, 100 - weightPct),
    Math.round((r.kvActiveGb / s.gpuVramGb) * 100),
  );
  const kvWastePct = Math.min(
    Math.max(0, 100 - weightPct - kvActPct),
    Math.round((r.kvWasteGb / s.gpuVramGb) * 100),
  );

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-card-head">
        <div>
          <h2 className="flab-card-title">{meta.labTitle}</h2>
          <p className="flab-card-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          onClick={() => onChange(defaultAiKvCacheState())}
        >
          恢复默认（32B FP16 OOM 现场）
        </button>
      </div>

      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>模型架构与单卡显存</span>
              <span className="flab-ctrl-val">
                {r.kvKbPerToken} KB/tok
              </span>
            </div>
            <div className="flab-seg">
              {(["8b", "32b", "70b"] as AiModelPresetKey[]).map((mKey) => (
                <button
                  key={mKey}
                  type="button"
                  aria-pressed={s.modelPreset === mKey}
                  data-kv-model={mKey}
                  onClick={() => onChange({ ...s, modelPreset: mKey })}
                >
                  {AI_MODEL_SPECS[mKey].paramsB}B
                </button>
              ))}
            </div>
            <div className="flab-seg">
              {([24, 48, 80] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={s.gpuVramGb === v}
                  data-kv-vram={v}
                  onClick={() => onChange({ ...s, gpuVramGb: v })}
                >
                  {v}G 卡
                </button>
              ))}
            </div>
            <span className="flab-ctrl-note">
              {r.spec.label} · {r.spec.layers} 层 · KV 头 {r.spec.kvHeads}
            </span>
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>上下文长度与并发批大小</span>
              <span className="flab-ctrl-val">
                {s.seqLen / 1024}K · {s.batchSize} 路
              </span>
            </div>
            <div className="flab-seg">
              {([2048, 4096, 8192, 16384, 32768] as const).map((len) => (
                <button
                  key={len}
                  type="button"
                  aria-pressed={s.seqLen === len}
                  data-kv-seq={len}
                  onClick={() => onChange({ ...s, seqLen: len })}
                >
                  {len / 1024}K
                </button>
              ))}
            </div>
            <input
              type="range"
              min={1}
              max={64}
              step={1}
              aria-label="并发批大小"
              value={s.batchSize}
              onChange={(e) =>
                onChange({ ...s, batchSize: Number(e.target.value) })
              }
            />
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>权重量化 / KV 精度</span>
              <span className="flab-ctrl-val">
                W{s.weightBits} / KV{s.kvBits}
              </span>
            </div>
            <div className="flab-seg">
              {([16, 8, 4] as const).map((bits) => (
                <button
                  key={bits}
                  type="button"
                  aria-pressed={s.weightBits === bits}
                  data-kv-wbits={bits}
                  onClick={() => onChange({ ...s, weightBits: bits })}
                >
                  {bits === 16 ? "FP16" : bits === 8 ? "FP8" : "INT4/AWQ"}
                </button>
              ))}
            </div>
            <div className="flab-seg">
              {([16, 8] as const).map((kbits) => (
                <button
                  key={kbits}
                  type="button"
                  aria-pressed={s.kvBits === kbits}
                  data-kv-kbits={kbits}
                  onClick={() => onChange({ ...s, kvBits: kbits })}
                >
                  KV {kbits === 16 ? "FP16" : "FP8"}
                </button>
              ))}
            </div>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.pagedAttention}
                data-kv-toggle="pagedAttention"
                onChange={(e) =>
                  onChange({ ...s, pagedAttention: e.target.checked })
                }
              />
              <span>开启 vLLM PagedAttention 分页（碎片 60% → 4%）</span>
            </label>
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div className={`flab-kpi ${r.isOom ? "is-danger" : "is-ok"}`}>
            <span className="flab-kpi-label">总显存需求 / 上限</span>
            <span className="flab-kpi-val">
              {r.totalVramGb} / {s.gpuVramGb} GB
            </span>
          </div>
          <div className="flab-kpi">
            <span className="flab-kpi-label">当前安全最大并发</span>
            <span className="flab-kpi-val">{r.maxSafeBatch} 路</span>
          </div>
          <div className={`flab-kpi ${r.isOom ? "is-danger" : "is-ok"}`}>
            <span className="flab-kpi-label">估算 Decode 总吞吐</span>
            <span className="flab-kpi-val">
              {r.isOom ? "OOM 挂起" : `${r.estTotalTps} tok/s`}
            </span>
          </div>
        </div>

        <div
          className={`flab-diag ${
            r.isOom ? "is-danger" : r.vramUtilPct > 88 ? "is-warn" : "is-ok"
          }`}
          data-testid="ai-kv-diag"
        >
          <strong>
            {r.isOom
              ? `CUDA OOM 显存溢出：总需求 ${r.totalVramGb}GB 超出 ${s.gpuVramGb}GB（权重 ${r.weightsGb}GB + 有效 KV ${r.kvActiveGb}GB + 碎片浪费 ${r.kvWasteGb}GB）！`
              : `部署容量健康 ✓：总显存 ${r.totalVramGb}GB（占用 ${r.vramUtilPct}%），单用户 ${r.estPerUserTps} tok/s，总吞吐 ${r.estTotalTps} tok/s。`}
          </strong>
          <span>
            提示：将权重切至 INT4/AWQ 或 FP8、开启 FP8 KV Cache 与
            PagedAttention，观察可承载并发数暴涨。
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>显存组成明细（HBM 带宽 {r.hbmBwGbps} GB/s）</span>
          </div>
          <div
            style={{
              display: "flex",
              height: 18,
              borderRadius: 9,
              overflow: "hidden",
              background: "var(--lenso-fill-tertiary)",
              marginBottom: 12,
            }}
          >
            <div
              style={{ width: `${weightPct}%`, background: "#3b82f6" }}
              title={`权重 ${r.weightsGb}GB`}
            />
            <div
              style={{ width: `${kvActPct}%`, background: "#10b981" }}
              title={`有效 KV Cache ${r.kvActiveGb}GB`}
            />
            <div
              style={{ width: `${kvWastePct}%`, background: "#ef4444" }}
              title={`静态碎片浪费 ${r.kvWasteGb}GB`}
            />
          </div>
          <div className="flab-case-row">
            <strong>模型参数权重（{s.weightBits}-bit）</strong>
            <span>{r.weightsGb} GB</span>
          </div>
          <div className="flab-case-row">
            <strong>
              有效 KV Cache（{s.batchSize} 路 × {s.seqLen / 1024}K ×{" "}
              {r.kvKbPerToken} KB/tok）
            </strong>
            <span>{r.kvActiveGb} GB</span>
          </div>
          <div className="flab-case-row">
            <strong>
              KV 显存碎片浪费（
              {s.pagedAttention ? "PagedAttention ~4%" : "传统静态预分配 ~60%"}）
            </strong>
            <span
              style={{ color: r.kvWasteGb > 5 ? "#dc2626" : "var(--accent)" }}
            >
              {r.kvWasteGb} GB
            </span>
          </div>
          <div className="flab-case-row">
            <strong>运行时激活与临时缓冲</strong>
            <span>{r.activationGb} GB</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   12. AI EVAL JUDGE CALIBRATION LAB: Bias Removal & Cohen's κ
   ============================================================ */
function AiEvalJudgeLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: AiJudgeLabState;
  onChange: (next: AiJudgeLabState) => void;
}) {
  const r = evaluateAiJudge(s);
  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-card-head">
        <div>
          <h2 className="flab-card-title">{meta.labTitle}</h2>
          <p className="flab-card-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          onClick={() => onChange(defaultAiJudgeState())}
        >
          恢复默认（未校准歪秤）
        </button>
      </div>

      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>裁判打分量规与 CI 红线</span>
              <span className="flab-ctrl-val">κ ≥ {s.ciKappaMin.toFixed(2)}</span>
            </div>
            <div className="flab-seg">
              <button
                type="button"
                aria-pressed={s.rubricMode === "vague_10pt"}
                data-judge-rubric="vague_10pt"
                onClick={() => onChange({ ...s, rubricMode: "vague_10pt" })}
              >
                1–10 笼统分
              </button>
              <button
                type="button"
                aria-pressed={s.rubricMode === "binary_anchored"}
                data-judge-rubric="binary_anchored"
                onClick={() =>
                  onChange({ ...s, rubricMode: "binary_anchored" })
                }
              >
                二元锚点量规
              </button>
            </div>
            <div className="flab-seg">
              {([0.7, 0.75, 0.8] as const).map((th) => (
                <button
                  key={th}
                  type="button"
                  aria-pressed={s.ciKappaMin === th}
                  onClick={() => onChange({ ...s, ciKappaMin: th })}
                >
                  κ≥{th.toFixed(2)}
                </button>
              ))}
            </div>
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>三大系统性偏差校正开关</span>
            </div>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.positionSwap}
                data-judge-toggle="positionSwap"
                onChange={(e) =>
                  onChange({ ...s, positionSwap: e.target.checked })
                }
              />
              <span>Position-Swap 正反双序一致校验（去位置偏差）</span>
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.lengthPenalty}
                data-judge-toggle="lengthPenalty"
                onChange={(e) =>
                  onChange({ ...s, lengthPenalty: e.target.checked })
                }
              />
              <span>长度去偏 + 核心红线缺失一票否决（去啰嗦偏差）</span>
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.heterogeneousJudge}
                data-judge-toggle="heterogeneousJudge"
                onChange={(e) =>
                  onChange({ ...s, heterogeneousJudge: e.target.checked })
                }
              />
              <span>切换异构模型家族担任裁判（去自我偏好）</span>
            </label>
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${
              r.cohenKappa >= s.ciKappaMin ? "is-ok" : "is-danger"
            }`}
          >
            <span className="flab-kpi-label">Cohen&apos;s κ 一致性</span>
            <span className="flab-kpi-val">{r.cohenKappa.toFixed(3)}</span>
          </div>
          <div className={`flab-kpi ${r.fp === 0 ? "is-ok" : "is-danger"}`}>
            <span className="flab-kpi-label">高危错答误放行率</span>
            <span className="flab-kpi-val">
              {r.fp}/4 ({r.falsePassRatePct}%)
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.ciVerdict === "PASS_GATE" ? "is-ok" : "is-danger"
            }`}
          >
            <span className="flab-kpi-label">Eval-Driven CI 门禁</span>
            <span className="flab-kpi-val" style={{ fontSize: 13 }}>
              {r.ciVerdict === "PASS_GATE" ? "准许启用门禁 ✓" : "阻断禁用 ✕"}
            </span>
          </div>
        </div>

        <div
          className={`flab-diag ${
            r.ciVerdict === "PASS_GATE" ? "is-ok" : "is-danger"
          }`}
          data-testid="ai-judge-diag"
        >
          <strong>
            {r.ciVerdict === "PASS_GATE"
              ? `裁判标定达标 ✓：Cohen's κ = ${r.cohenKappa.toFixed(3)} ≥ ${s.ciKappaMin.toFixed(2)}，原始一致率 ${r.rawAgreementPct}%，0 例高危误放行！`
              : `裁判歪秤拦截：Cohen's κ 仅 ${r.cohenKappa.toFixed(3)}（误放行 ${r.fp} 例高危错答），禁止接入自动发版门禁！`}
          </strong>
          <span>
            人类盲标锚点 8 条（4 PASS / 4 FAIL） · 只有裁判自身先通过标定，才能用它验收产品模型。
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>8 条人工盲标样本对照表（人类专家 vs 当前裁判）</span>
          </div>
          {r.rows.map((row) => (
            <div className="flab-case-row" key={row.id}>
              <div>
                <strong>
                  [{row.id}] {row.title}
                </strong>
                <div className="flab-ctrl-note">
                  人类：{row.humanPass ? "PASS" : "FAIL"} · 裁判：
                  {row.judgePass ? "PASS" : "FAIL"} — {row.reason}
                </div>
              </div>
              <span
                className={`flab-pill ${
                  row.agrees
                    ? "is-ok"
                    : row.falsePass
                      ? "is-danger"
                      : "is-warn"
                }`}
              >
                {row.agrees
                  ? "一致 ✓"
                  : row.falsePass
                    ? "漏放高危 ✕"
                    : "误杀"}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   13. FINANCE RISK LAB: Duration/Convexity, Short Gamma & VaR/ES
   ============================================================ */
function FinanceRiskLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: FinanceRiskLabState;
  onChange: (next: FinanceRiskLabState) => void;
}) {
  const r = evaluateFinanceRisk(s);
  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-card-head">
        <div>
          <h2 className="flab-card-title">{meta.labTitle}</h2>
          <p className="flab-card-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          onClick={() => onChange(defaultFinanceRiskState())}
        >
          恢复默认（SVB + Short Gamma 危机）
        </button>
      </div>

      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>债券修正久期（100 亿组合）</span>
              <span className="flab-ctrl-val">{s.bondDuration.toFixed(1)} 年</span>
            </div>
            <input
              type="range"
              min={2}
              max={15}
              step={0.5}
              aria-label="债券修正久期"
              value={s.bondDuration}
              onChange={(e) =>
                onChange({ ...s, bondDuration: Number(e.target.value) })
              }
            />
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.negativeConvexity}
                data-finrisk-toggle="negativeConvexity"
                onChange={(e) =>
                  onChange({ ...s, negativeConvexity: e.target.checked })
                }
              />
              <span>切换负凸性 MBS（当前凸性 C = {r.convexity}）</span>
            </label>
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>利率情景冲击（Δy）</span>
              <span className="flab-ctrl-val">
                {s.rateShockBps >= 0 ? "+" : ""}
                {s.rateShockBps} bps
              </span>
            </div>
            <input
              type="range"
              min={-200}
              max={300}
              step={25}
              aria-label="利率情景冲击"
              value={s.rateShockBps}
              onChange={(e) =>
                onChange({ ...s, rateShockBps: Number(e.target.value) })
              }
            />
            <div className="flab-ctrl-label">
              <span>自有核心资本（CET1 缓冲）</span>
              <span className="flab-ctrl-val">¥{s.equityCapitalYi} 亿</span>
            </div>
            <input
              type="range"
              min={5}
              max={30}
              step={1}
              aria-label="自有核心资本"
              value={s.equityCapitalYi}
              onChange={(e) =>
                onChange({ ...s, equityCapitalYi: Number(e.target.value) })
              }
            />
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>风险度量口径与衍生品敞口</span>
            </div>
            <div className="flab-seg">
              <button
                type="button"
                aria-pressed={s.riskMetric === "gaussian_var"}
                data-finrisk-metric="gaussian_var"
                onClick={() => onChange({ ...s, riskMetric: "gaussian_var" })}
              >
                正态 99% VaR
              </button>
              <button
                type="button"
                aria-pressed={s.riskMetric === "fat_tail_es"}
                data-finrisk-metric="fat_tail_es"
                onClick={() => onChange({ ...s, riskMetric: "fat_tail_es" })}
              >
                肥尾 97.5% ES
              </button>
            </div>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.shortGammaOptions}
                data-finrisk-toggle="shortGammaOptions"
                onChange={(e) =>
                  onChange({ ...s, shortGammaOptions: e.target.checked })
                }
              />
              <span>含裸卖虚值看跌期权（Short Gamma 尾部炸弹）</span>
            </label>
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${
              r.blindSpotRisk ? "is-danger" : "is-ok"
            }`}
          >
            <span className="flab-kpi-label">
              {s.riskMetric === "gaussian_var"
                ? "账面 99% 正态 VaR"
                : "真实 97.5% 肥尾 ES"}
            </span>
            <span className="flab-kpi-val">¥{r.reportedRiskYi} 亿</span>
          </div>
          <div
            className={`flab-kpi ${
              r.capitalBreached ? "is-danger" : r.totalStressLossYi > s.equityCapitalYi * 0.7 ? "is-warn" : "is-ok"
            }`}
          >
            <span className="flab-kpi-label">极端压力总损失</span>
            <span className="flab-kpi-val">¥{r.totalStressLossYi} 亿</span>
          </div>
          <div
            className={`flab-kpi ${r.capitalBreached ? "is-danger" : "is-ok"}`}
          >
            <span className="flab-kpi-label">冲击后剩余核心资本</span>
            <span className="flab-kpi-val">
              {r.capitalBreached
                ? `击穿 (${r.capitalRemainingYi} 亿)`
                : `¥${r.capitalRemainingYi} 亿 ✓`}
            </span>
          </div>
        </div>

        <div
          className={`flab-diag ${
            r.capitalBreached || r.blindSpotRisk ? "is-danger" : "is-ok"
          }`}
          data-testid="finrisk-diag"
        >
          <strong>
            {r.capitalBreached
              ? `资本击穿警报：极端压力损失 ¥${r.totalStressLossYi} 亿已完全砸穿 ¥${s.equityCapitalYi} 亿核心资本！真实肥尾 ES（¥${r.fatTailEsYi} 亿）是正态 VaR（¥${r.gaussianVarYi} 亿）的 ${r.underestimationRatio} 倍！`
              : r.blindSpotRisk
                ? `VaR 尾部盲区警告：正态 VaR 仅报 ¥${r.gaussianVarYi} 亿，但真实肥尾 Expected Shortfall 高达 ¥${r.fatTailEsYi} 亿（低估 ${r.underestimationRatio}×），请切换「肥尾 97.5% ES」并移除裸卖期权。`
                : `风险防线健康 ✓：改用肥尾 Expected Shortfall（¥${r.fatTailEsYi} 亿）度量且压降久期/剔除裸卖期权后，极端压力损失 ¥${r.totalStressLossYi} 亿严格处于 ¥${s.equityCapitalYi} 亿核心资本安全垫内。`}
          </strong>
          <span>
            债券一阶久期变动 {r.linearPct >= 0 ? "+" : ""}
            {r.linearPct}% · 二阶凸性项 {r.convexityPct >= 0 ? "+" : ""}
            {r.convexityPct}% · 合计债券变动 {r.bondReturnPct >= 0 ? "+" : ""}
            {r.bondReturnPct}%
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>100 亿元组合压力损失与度量口径拆解</span>
          </div>
          <div className="flab-case-row">
            <strong>债券组合二阶利率冲击盈亏（久期 {s.bondDuration} + 凸性 {r.convexity}）</strong>
            <span style={{ color: r.bondPnlYi < 0 ? "#dc2626" : "#047857" }}>
              {r.bondPnlYi >= 0 ? "+" : ""}¥{r.bondPnlYi} 亿
            </span>
          </div>
          <div className="flab-case-row">
            <strong>Short Gamma 期权跳空非线性亏损</strong>
            <span style={{ color: r.optionJumpLossYi > 0 ? "#dc2626" : "var(--accent)" }}>
              {r.optionJumpLossYi > 0 ? `-¥${r.optionJumpLossYi} 亿` : "¥0 亿（无裸卖敞口）"}
            </span>
          </div>
          <div className="flab-case-row">
            <strong>正态参数 99% VaR vs 肥尾 97.5% Expected Shortfall 裂口</strong>
            <span>
              ¥{r.gaussianVarYi} 亿 vs <strong>¥{r.fatTailEsYi} 亿</strong>（{r.underestimationRatio}×）
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   14. QUANT FACTOR LAB: Neutralization, Orthogonalization & Shrinkage/L1 Optimizer
   ============================================================ */
function QuantFactorLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: QuantFactorLabState;
  onChange: (next: QuantFactorLabState) => void;
}) {
  const r = evaluateQuantFactor(s);
  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-card-head">
        <div>
          <h2 className="flab-card-title">{meta.labTitle}</h2>
          <p className="flab-card-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          onClick={() => onChange(defaultQuantFactorState())}
        >
          恢复默认（未中性化共线陷阱）
        </button>
      </div>

      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>横截面预处理与风格中性化</span>
            </div>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.madWinsorize}
                data-qfactor-toggle="madWinsorize"
                onChange={(e) =>
                  onChange({ ...s, madWinsorize: e.target.checked })
                }
              />
              <span>MAD 鲁棒去极值（替代 3-Sigma 崩溃）</span>
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.industryCapNeutral}
                data-qfactor-toggle="industryCapNeutral"
                onChange={(e) =>
                  onChange({ ...s, industryCapNeutral: e.target.checked })
                }
              />
              <span>行业哑变量 + 对数市值 WLS 回归中性化</span>
            </label>
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>因子多重共线性剥离</span>
            </div>
            <div className="flab-seg">
              <button
                type="button"
                aria-pressed={s.orthoMode === "naive_sum"}
                data-qfactor-ortho="naive_sum"
                onClick={() => onChange({ ...s, orthoMode: "naive_sum" })}
              >
                原始等权相加
              </button>
              <button
                type="button"
                aria-pressed={s.orthoMode === "symmetric_lowdin"}
                data-qfactor-ortho="symmetric_lowdin"
                onClick={() => onChange({ ...s, orthoMode: "symmetric_lowdin" })}
              >
                对称正交 Löwdin
              </button>
            </div>
            <div className="flab-ctrl-label">
              <span>候选子因子初始相关系数 ρ</span>
              <span className="flab-ctrl-val">{s.factorCollinearity.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.3}
              max={0.95}
              step={0.05}
              aria-label="候选子因子初始相关系数"
              value={s.factorCollinearity}
              onChange={(e) =>
                onChange({ ...s, factorCollinearity: Number(e.target.value) })
              }
            />
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>组合风险模型与换手缓冲</span>
            </div>
            <div className="flab-seg">
              <button
                type="button"
                aria-pressed={s.optimizer === "raw_mvo"}
                data-qfactor-opt="raw_mvo"
                onClick={() => onChange({ ...s, optimizer: "raw_mvo" })}
              >
                原始样本 MVO
              </button>
              <button
                type="button"
                aria-pressed={s.optimizer === "shrunk_rp"}
                data-qfactor-opt="shrunk_rp"
                onClick={() => onChange({ ...s, optimizer: "shrunk_rp" })}
              >
                收缩协方差 + 风险平价
              </button>
            </div>
            <div className="flab-ctrl-label">
              <span>L1 换手成本惩罚（No-Trade Zone）</span>
              <span className="flab-ctrl-val">{s.l1TurnoverPenaltyBps} bps</span>
            </div>
            <input
              type="range"
              min={0}
              max={50}
              step={5}
              aria-label="L1 换手成本惩罚"
              value={s.l1TurnoverPenaltyBps}
              onChange={(e) =>
                onChange({ ...s, l1TurnoverPenaltyBps: Number(e.target.value) })
              }
            />
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${
              r.styleBetaLeakPct > 15 ? "is-danger" : "is-ok"
            }`}
          >
            <span className="flab-kpi-label">隐藏行业/小盘 Beta 暴露</span>
            <span className="flab-kpi-val">{r.styleBetaLeakPct}%</span>
          </div>
          <div
            className={`flab-kpi ${
              r.pureRankIc >= 0.045 ? "is-ok" : "is-warn"
            }`}
          >
            <span className="flab-kpi-label">纯净横截面 RankIC</span>
            <span className="flab-kpi-val">{r.pureRankIc.toFixed(4)}</span>
          </div>
          <div
            className={`flab-kpi ${
              r.annualTurnover > 50 ? "is-danger" : r.annualTurnover > 32 ? "is-warn" : "is-ok"
            }`}
          >
            <span className="flab-kpi-label">年化双边换手 / 摩擦</span>
            <span className="flab-kpi-val">
              {r.annualTurnover}× (-{r.annualCostPct}%)
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.netSharpe >= 1.3 ? "is-ok" : r.netSharpe >= 0.5 ? "is-warn" : "is-danger"
            }`}
          >
            <span className="flab-kpi-label">风格反转期样本外净夏普</span>
            <span className="flab-kpi-val">{r.netSharpe.toFixed(2)}</span>
          </div>
        </div>

        <div
          className={`flab-diag ${r.healthy ? "is-ok" : "is-danger"}`}
          data-testid="qfactor-diag"
        >
          <strong>
            {r.healthy
              ? `纯净多因子组合达标 ✓：风格 Beta 暴露已压至 ${r.styleBetaLeakPct}%，3 个因子对称正交保持 ${r.effectiveIndependentFactors} 维独立信息，扣费净收益 ${r.netAnnReturnPct >= 0 ? "+" : ""}${r.netAnnReturnPct}%、净夏普 ${r.netSharpe}！`
              : `风格偏科与共线警告：当前隐藏风格/行业 Beta 暴露高达 ${r.styleBetaLeakPct}%，有效独立因子仅 ${r.effectiveIndependentFactors}/3，且年化换手 ${r.annualTurnover} 倍吞噬 -${r.annualCostPct}% 收益（净夏普仅 ${r.netSharpe}）。`}
          </strong>
          <span>
            协方差矩阵条件数 κ = {r.covCondNumber} · 样本外年化毛收益{" "}
            {r.grossAnnReturnPct >= 0 ? "+" : ""}
            {r.grossAnnReturnPct}% · 组合年化波动 {r.annVolPct}%
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>多因子流水线关键诊断指标拆解</span>
          </div>
          <div className="flab-case-row">
            <strong>横截面共线性与有效独立信号维度（满分 3.0 维）</strong>
            <span style={{ color: r.effectiveIndependentFactors >= 2.8 ? "#047857" : "#dc2626" }}>
              {r.effectiveIndependentFactors} / 3.0 维（{s.orthoMode === "symmetric_lowdin" ? "对称正交已去冗余" : `ρ=${s.factorCollinearity.toFixed(2)} 严重重复押注`}）
            </span>
          </div>
          <div className="flab-case-row">
            <strong>协方差矩阵病态条件数 κ(Σ) 与优化器稳定性</strong>
            <span style={{ color: r.covCondNumber <= 30 ? "#047857" : "#dc2626" }}>
              κ = {r.covCondNumber}（{s.optimizer === "shrunk_rp" ? "Ledoit-Wolf 收缩稳健" : "原始 MVO 误差放大"}）
            </span>
          </div>
          <div className="flab-case-row">
            <strong>扣费净收益归因（毛收益 − 换手摩擦）</strong>
            <span style={{ color: r.netAnnReturnPct > 0 ? "#047857" : "#dc2626" }}>
              {r.grossAnnReturnPct >= 0 ? "+" : ""}{r.grossAnnReturnPct}% − {r.annualCostPct}% ={" "}
              <strong>{r.netAnnReturnPct >= 0 ? "+" : ""}{r.netAnnReturnPct}%</strong>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   15. DATA A/B POWER LAB: MDE Sample Size, CUPED & BH-FDR
   ============================================================ */
function DataAbPowerLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: DataAbPowerLabState;
  onChange: (next: DataAbPowerLabState) => void;
}) {
  const r = evaluateDataAbPower(s);
  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-card-head">
        <div>
          <h2 className="flab-card-title">{meta.labTitle}</h2>
          <p className="flab-card-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          onClick={() => onChange(defaultDataAbPowerState())}
        >
          恢复默认（未校正偷看 + 低效等待）
        </button>
      </div>

      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>最小可检测相对提升 MDE（基线 10%）</span>
              <span className="flab-ctrl-val">+{s.relMdePct}%</span>
            </div>
            <input
              type="range"
              min={2}
              max={15}
              step={1}
              aria-label="最小可检测相对提升 MDE"
              value={s.relMdePct}
              onChange={(e) =>
                onChange({ ...s, relMdePct: Number(e.target.value) })
              }
            />
            <div className="flab-ctrl-label">
              <span>全站实验每日可用流量</span>
              <span className="flab-ctrl-val">
                {(s.dailyTraffic / 10000).toFixed(1)} 万/天
              </span>
            </div>
            <input
              type="range"
              min={10000}
              max={100000}
              step={5000}
              aria-label="全站实验每日可用流量"
              value={s.dailyTraffic}
              onChange={(e) =>
                onChange({ ...s, dailyTraffic: Number(e.target.value) })
              }
            />
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>CUPED 实验前协变量减方差</span>
            </div>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.cupedEnabled}
                data-abpower-toggle="cupedEnabled"
                onChange={(e) =>
                  onChange({ ...s, cupedEnabled: e.target.checked })
                }
              />
              <span>启用实验前 14 天协变量 CUPED（1 − ρ²）</span>
            </label>
            <div className="flab-ctrl-label">
              <span>实验前后用户行为相关系数 ρ</span>
              <span className="flab-ctrl-val">{s.prePostCorr.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={0.85}
              step={0.04}
              aria-label="实验前后用户行为相关系数"
              value={s.prePostCorr}
              onChange={(e) =>
                onChange({ ...s, prePostCorr: Number(e.target.value) })
              }
            />
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>假阳性防线与多重检验门禁</span>
            </div>
            <div className="flab-seg">
              <button
                type="button"
                aria-pressed={s.multiCorrection === "none"}
                data-abpower-corr="none"
                onClick={() => onChange({ ...s, multiCorrection: "none" })}
              >
                无校正 / 天天偷看
              </button>
              <button
                type="button"
                aria-pressed={s.multiCorrection === "bh_fdr"}
                data-abpower-corr="bh_fdr"
                onClick={() => onChange({ ...s, multiCorrection: "bh_fdr" })}
              >
                固定终点 + BH-FDR
              </button>
            </div>
            <div className="flab-ctrl-label">
              <span>同时检验业务指标数 M</span>
              <span className="flab-ctrl-val">{s.metricsTested} 个</span>
            </div>
            <input
              type="range"
              min={1}
              max={20}
              step={1}
              aria-label="同时检验业务指标数"
              value={s.metricsTested}
              onChange={(e) =>
                onChange({ ...s, metricsTested: Number(e.target.value) })
              }
            />
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div className="flab-kpi">
            <span className="flab-kpi-label">80% 功效所需总样本</span>
            <span className="flab-kpi-val">
              {r.effectiveTotalSample.toLocaleString()}
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.effectiveDays <= 14 ? "is-ok" : "is-warn"
            }`}
          >
            <span className="flab-kpi-label">预计实验等待周期</span>
            <span className="flab-kpi-val">
              {r.effectiveDays} 天{r.daysSaved > 0 ? ` (省 ${r.daysSaved}天)` : ""}
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.varianceReductionPct > 0 ? "is-ok" : ""
            }`}
          >
            <span className="flab-kpi-label">CUPED 方差缩减率</span>
            <span className="flab-kpi-val">-{r.varianceReductionPct}%</span>
          </div>
          <div
            className={`flab-kpi ${
              r.effectiveFdrPct <= 5 ? "is-ok" : "is-danger"
            }`}
          >
            <span className="flab-kpi-label">实际假阳性率 / FDR</span>
            <span className="flab-kpi-val">{r.effectiveFdrPct}%</span>
          </div>
        </div>

        <div
          className={`flab-diag ${r.healthy ? "is-ok" : "is-danger"}`}
          data-testid="abpower-diag"
        >
          <strong>
            {r.healthy
              ? `实验设计与假阳性门禁达标 ✓：启用 CUPED（方差直降 ${r.varianceReductionPct}%）将周期压至 ${r.effectiveDays} 天，同时锁定终点并过 BH-FDR（q=5%，首位门槛 p ≤ ${r.bhTopThreshold}）彻底堵死假阳性！`
              : `假阳性膨胀与长周期警告：当前无校正同时看 ${s.metricsTested} 个指标叠加偷看导致真实假阳性率飙升至 ${r.effectiveFdrPct}%（远超 5% 红线），且未开 CUPED 需苦等 ${r.effectiveDays} 天！`}
          </strong>
          <span>
            绝对 MDE = +{r.absDeltaPct}pp（相对 +{s.relMdePct}%） · 原始样本量{" "}
            {r.rawTotalSample.toLocaleString()}（{r.rawDays} 天） · 仅多重检验未校正 FWER ={" "}
            {r.rawFwerNoPeekPct}%
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>A/B 实验统计引擎关键参数拆解</span>
          </div>
          <div className="flab-case-row">
            <strong>原始样本量 vs CUPED 提速后样本量（α=0.05, 功效 80%）</strong>
            <span style={{ color: s.cupedEnabled ? "#047857" : "var(--muted)" }}>
              {r.rawTotalSample.toLocaleString()} →{" "}
              <strong>{r.effectiveTotalSample.toLocaleString()}</strong>（节省{" "}
              {r.varianceReductionPct}% 流量）
            </span>
          </div>
          <div className="flab-case-row">
            <strong>{s.metricsTested} 个指标同时检验下的 BH-FDR 首位门禁阈值（k=1）</strong>
            <span>
              p₍₁₎ ≤ 0.05 / {s.metricsTested} = <strong>{r.bhTopThreshold}</strong>
            </span>
          </div>
          <div className="flab-case-row">
            <strong>零效应 A/A 误报风险对照（目标 ≤ 5.0%）</strong>
            <span style={{ color: r.effectiveFdrPct <= 5 ? "#047857" : "#dc2626" }}>
              当前门禁实际误报率：{r.effectiveFdrPct}%（{s.multiCorrection === "bh_fdr" ? "受控安全 ✓" : "严重膨胀 ✕"}）
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   16. SOFTWARE QUERY PLAN LAB: B-Tree Indexes & EXPLAIN Tree
   ============================================================ */
function SwQueryPlanLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: SwQueryPlanLabState;
  onChange: (next: SwQueryPlanLabState) => void;
}) {
  const r = evaluateSwQueryPlan(s);
  const strategies: { id: SwIndexStrategy; label: string }[] = [
    { id: "none", label: "无索引" },
    { id: "single_queue", label: "单列 (queue_id)" },
    { id: "composite_qs", label: "联合 (queue_id, severity)" },
    { id: "covering_inc", label: "覆盖 INCLUDE(body)" },
  ];
  const sorts: { id: SwSortClause; label: string }[] = [
    { id: "none", label: "无 ORDER BY" },
    { id: "order_queue", label: "ORDER BY queue_id" },
    { id: "order_ts", label: "ORDER BY created_at" },
  ];

  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-card-head">
        <div>
          <h2 className="flab-card-title">{meta.labTitle}</h2>
          <p className="flab-card-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          onClick={() => onChange(defaultSwQueryPlanState())}
        >
          恢复默认（单列回表 + 额外排序）
        </button>
      </div>

      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>B-Tree 索引方案</span>
            </div>
            <div className="flab-seg">
              {strategies.slice(0, 2).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={s.indexStrategy === opt.id}
                  data-swplan-idx={opt.id}
                  onClick={() => onChange({ ...s, indexStrategy: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flab-seg">
              {strategies.slice(2).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={s.indexStrategy === opt.id}
                  data-swplan-idx={opt.id}
                  onClick={() => onChange({ ...s, indexStrategy: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>queue_id = 3 候选行选择率</span>
              <span className="flab-ctrl-val">{s.queueSelectivityPct}%</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={30}
              step={0.5}
              aria-label="候选行选择率"
              value={s.queueSelectivityPct}
              onChange={(e) =>
                onChange({ ...s, queueSelectivityPct: Number(e.target.value) })
              }
            />
            <div className="flab-ctrl-label">
              <span>工单表总行数</span>
              <span className="flab-ctrl-val">{s.tableRowsWan} 万行</span>
            </div>
            <input
              type="range"
              min={10}
              max={200}
              step={10}
              aria-label="工单表总行数"
              value={s.tableRowsWan}
              onChange={(e) =>
                onChange({ ...s, tableRowsWan: Number(e.target.value) })
              }
            />
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>附加排序（测试索引序消除 Sort）</span>
            </div>
            <div className="flab-seg">
              {sorts.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={s.sortClause === opt.id}
                  data-swplan-sort={opt.id}
                  onClick={() => onChange({ ...s, sortClause: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="flab-ctrl-hint">
              当前查询：<code>WHERE queue_id = 3 AND severity = &apos;high&apos;</code>（最终仅返回约{" "}
              {r.finalRows.toLocaleString()} 行）
            </p>
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${
              r.scanNode === "Index Only Scan" || r.scanNode === "Index Scan"
                ? "is-ok"
                : r.scanNode === "Bitmap Heap Scan"
                  ? "is-warn"
                  : "is-danger"
            }`}
          >
            <span className="flab-kpi-label">规划器访问路径</span>
            <span className="flab-kpi-val" data-testid="swplan-scan">
              {r.scanNode}
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.wastedRows === 0 ? "is-ok" : r.wastedRows > 50000 ? "is-danger" : "is-warn"
            }`}
          >
            <span className="flab-kpi-label">回表读取 / Filter 丢弃</span>
            <span className="flab-kpi-val">
              {r.heapFetches.toLocaleString()} / {r.wastedRows.toLocaleString()}
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.speedupVsSeq >= 5 ? "is-ok" : r.speedupVsSeq >= 2 ? "is-warn" : "is-danger"
            }`}
          >
            <span className="flab-kpi-label">相对全表扫描加速</span>
            <span className="flab-kpi-val">{r.speedupVsSeq}×</span>
          </div>
          <div
            className={`flab-kpi ${
              r.writeOverheadPct <= 20 ? "is-ok" : r.writeOverheadPct <= 35 ? "is-warn" : "is-danger"
            }`}
          >
            <span className="flab-kpi-label">写入维护放大代价</span>
            <span className="flab-kpi-val">+{r.writeOverheadPct}%</span>
          </div>
        </div>

        <div
          className={`flab-diag ${r.optimal ? "is-ok" : r.scanNode === "Seq Scan" ? "is-danger" : "is-warn"}`}
          data-testid="swplan-diag"
        >
          <strong>
            {r.optimal
              ? `高效访问路径达标 ✓：${r.scanNode} 将两个条件全部下推至 Index Cond（0 行无效过滤、无额外 Sort），相比 Seq Scan 提速 ${r.speedupVsSeq} 倍！`
              : r.scanNode === "Seq Scan"
                ? `全表顺序扫描警告：${s.indexStrategy === "single_queue" ? `候选比例已达 ${s.queueSelectivityPct}%（超过随机回表临界点），规划器主动放弃单列索引回退至全表扫描` : "缺少可用索引，必须扫完整个表"}，读取 ${r.pagesRead.toLocaleString()} 页。`
                : `存在回表浪费或排序成本：底层仍须取回 ${r.heapFetches.toLocaleString()} 行后再 Filter 丢弃 ${r.wastedRows.toLocaleString()} 行${r.sortNeeded ? "，且索引序无法覆盖排序字段触发额外 Sort" : ""}。`}
          </strong>
          <span>
            预估总成本 {r.totalCost.toLocaleString()}（全表基准 {r.seqBaseCost.toLocaleString()}） · 读页{" "}
            {r.pagesRead.toLocaleString()} · 索引写放大 +{r.writeOverheadPct}%（写多读少表需谨慎加 INCLUDE 宽列）
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>模拟 PostgreSQL EXPLAIN 执行计划树（自底向上阅读）</span>
          </div>
          <pre
            style={{
              margin: 0,
              padding: "12px 14px",
              borderRadius: 10,
              overflowX: "auto",
              fontSize: 12.5,
              lineHeight: 1.65,
              background: "var(--lenso-fill-quaternary)",
            }}
            data-testid="swplan-tree"
          >
            <code>{r.planText}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   17. SOFTWARE CACHE & CAPACITY LAB: Throughput, Stampede & P99
   ============================================================ */
function SwCacheCapacityLabPanel({
  meta,
  state: s,
  onChange,
}: {
  meta: FlagshipLabMeta;
  state: SwCacheCapacityLabState;
  onChange: (next: SwCacheCapacityLabState) => void;
}) {
  const r = evaluateSwCacheCapacity(s);
  return (
    <section className="flab-card" aria-label={meta.labTitle}>
      <div className="flab-card-head">
        <div>
          <h2 className="flab-card-title">{meta.labTitle}</h2>
          <p className="flab-card-sub">{meta.labSubtitle}</p>
        </div>
        <button
          type="button"
          className="flab-btn"
          onClick={() => onChange(defaultSwCacheCapacityState())}
        >
          恢复默认（本节高峰过载案例）
        </button>
      </div>

      <div className="flab-body">
        <div className="flab-ctrl-grid">
          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>高峰读请求 QPS</span>
              <span className="flab-ctrl-val">{s.readQps.toLocaleString()} /s</span>
            </div>
            <input
              type="range"
              min={500}
              max={8000}
              step={250}
              aria-label="高峰读请求 QPS"
              value={s.readQps}
              onChange={(e) => onChange({ ...s, readQps: Number(e.target.value) })}
            />
            <div className="flab-ctrl-label">
              <span>高峰写请求 QPS（同时触发写后失效）</span>
              <span className="flab-ctrl-val">{s.writeQps} /s</span>
            </div>
            <input
              type="range"
              min={20}
              max={600}
              step={20}
              aria-label="高峰写请求 QPS"
              value={s.writeQps}
              onChange={(e) => onChange({ ...s, writeQps: Number(e.target.value) })}
            />
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>缓存命中率（Cache-Aside）</span>
              <span className="flab-ctrl-val">{s.cacheHitPct}%</span>
            </div>
            <input
              type="range"
              min={50}
              max={99}
              step={1}
              aria-label="缓存命中率"
              value={s.cacheHitPct}
              onChange={(e) =>
                onChange({ ...s, cacheHitPct: Number(e.target.value) })
              }
            />
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.hotkeyBurst}
                data-swcache-toggle="hotkeyBurst"
                onChange={(e) =>
                  onChange({ ...s, hotkeyBurst: e.target.checked })
                }
              />
              <span>注入热点 Key 过期击穿突刺</span>
            </label>
            <label className="flab-check-row">
              <input
                type="checkbox"
                checked={s.singleflightEnabled}
                data-swcache-toggle="singleflightEnabled"
                onChange={(e) =>
                  onChange({ ...s, singleflightEnabled: e.target.checked })
                }
              />
              <span>开启 Singleflight 同 Key 回源合并</span>
            </label>
          </div>

          <div className="flab-ctrl-box">
            <div className="flab-ctrl-label">
              <span>后端等效工作单元数（读 15ms / 写 10ms）</span>
              <span className="flab-ctrl-val">{s.backendWorkers} 单元</span>
            </div>
            <input
              type="range"
              min={4}
              max={24}
              step={1}
              aria-label="后端等效工作单元数"
              value={s.backendWorkers}
              onChange={(e) =>
                onChange({ ...s, backendWorkers: Number(e.target.value) })
              }
            />
            <div className="flab-ctrl-label">
              <span>缓存工作单元数（单操作 0.8ms）</span>
              <span className="flab-ctrl-val">{s.cacheWorkers} 单元</span>
            </div>
            <input
              type="range"
              min={2}
              max={12}
              step={1}
              aria-label="缓存工作单元数"
              value={s.cacheWorkers}
              onChange={(e) =>
                onChange({ ...s, cacheWorkers: Number(e.target.value) })
              }
            />
          </div>
        </div>

        <div className="flab-kpi-strip">
          <div
            className={`flab-kpi ${
              r.backendUtilPct >= 100
                ? "is-danger"
                : r.backendUtilPct >= 80
                  ? "is-warn"
                  : "is-ok"
            }`}
          >
            <span className="flab-kpi-label">后端一阶利用率</span>
            <span className="flab-kpi-val" data-testid="swcache-db-util">
              {r.backendUtilPct}%
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.cacheUtilPct >= 100
                ? "is-danger"
                : r.cacheUtilPct >= 80
                  ? "is-warn"
                  : "is-ok"
            }`}
          >
            <span className="flab-kpi-label">缓存一阶利用率</span>
            <span className="flab-kpi-val">{r.cacheUtilPct}%</span>
          </div>
          <div
            className={`flab-kpi ${
              r.p99LatencyMs > 200
                ? "is-danger"
                : r.p99LatencyMs > 120
                  ? "is-warn"
                  : "is-ok"
            }`}
          >
            <span className="flab-kpi-label">均值 vs P99 尾延迟</span>
            <span className="flab-kpi-val">
              {r.meanLatencyMs} / {r.p99LatencyMs} ms
            </span>
          </div>
          <div
            className={`flab-kpi ${
              r.estErrorPct >= 1 ? "is-danger" : "is-ok"
            }`}
          >
            <span className="flab-kpi-label">预估超时/错误率</span>
            <span className="flab-kpi-val">{r.estErrorPct}%</span>
          </div>
        </div>

        <div
          className={`flab-diag ${r.healthy ? "is-ok" : r.bottleneck === "healthy" ? "is-warn" : "is-danger"}`}
          data-testid="swcache-diag"
        >
          <strong>
            {r.healthy
              ? `容量安全垫充足 ✓：后端利用率 ${r.backendUtilPct}%、缓存利用率 ${r.cacheUtilPct}%，P99 尾延迟稳在 ${r.p99LatencyMs}ms（错误率 ${r.estErrorPct}%）。`
              : r.bottleneck === "both"
                ? `双层饱和雪崩告警：后端利用率 ${r.backendUtilPct}% 与缓存利用率 ${r.cacheUtilPct}% 均逼近/突破 100% 红线，P99 尾延迟恶化至 ${r.p99LatencyMs}ms！`
                : r.bottleneck === "backend"
                  ? `后端存储瓶颈告警：未命中回源读 ${r.backendReadQps}/s 叠加写请求 ${r.backendWriteQps}/s 使后端利用率达 ${r.backendUtilPct}%（总工作量 ${r.backendTotalWork} 秒/秒 > ${s.backendWorkers} 单元）。`
                  : `缓存层逼近饱和告警：读 + 回源填充 + 写失效合计 ${r.cacheTotalOps.toLocaleString()} ops/s，将缓存推高至 ${r.cacheUtilPct}% 利用率！`}
          </strong>
          <span>
            后端读回源 {r.backendReadQps.toLocaleString()}/s{r.stampedeExtraQps > 0 ? `（含热点击穿 +${r.stampedeExtraQps}/s）` : ""} · 缓存总操作{" "}
            {r.cacheTotalOps.toLocaleString()}/s（含填充与写失效）
          </span>
        </div>

        <div className="flab-sub-panel">
          <div className="flab-sub-title">
            <span>工作量账本拆解（一阶排队估算 vs 压测复核）</span>
          </div>
          <div className="flab-case-row">
            <strong>后端总工作量 = 未命中读回源 × 15ms + 写 × 10ms</strong>
            <span style={{ color: r.backendUtilPct >= 85 ? "#dc2626" : "#047857" }}>
              {r.backendTotalWork} 秒/秒 ÷ {s.backendWorkers} 单元 = <strong>{r.backendUtilPct}%</strong>
            </span>
          </div>
          <div className="flab-case-row">
            <strong>缓存总操作 = 读 + 未命中填充 + 写后失效</strong>
            <span style={{ color: r.cacheUtilPct >= 85 ? "#dc2626" : "#047857" }}>
              {r.cacheTotalOps.toLocaleString()} ops/s × 0.8ms = {r.cacheTotalWork} 秒/秒（<strong>{r.cacheUtilPct}%</strong>）
            </span>
          </div>
          <div className="flab-case-row">
            <strong>尾延迟与均值分叉比（P99 / Mean）</strong>
            <span style={{ color: r.p99LatencyMs > 200 ? "#dc2626" : "var(--muted)" }}>
              {r.p99LatencyMs}ms / {r.meanLatencyMs}ms ={" "}
              <strong>{(r.p99LatencyMs / Math.max(1, r.meanLatencyMs)).toFixed(1)}×</strong>（高饱和区严禁只看均值！）
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
