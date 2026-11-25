"use client";
import { useEffect, useMemo, useState } from "react";
import {
  AI_AGENT_OUTCOME_SLICE,
  COMM_SALES_OUTCOME_SLICE,
  KNOWLEDGE_AUDIT_CANDIDATES,
  MASTERY_BAND_LABELS,
  OUTCOME_SLICES,
  QUANT_INVEST_OUTCOME_SLICE,
  buildHyCognitiveMemorySystemView,
  buildSanitizedProfileSummary,
  findKnowledgePointsForUnit,
  generateInProcessRecommendations,
  getOutcomeSliceForUnit,
  projectAllKnowledgePointMastery,
  synthesizeInFlowMemoryCandidates,
  type InFlowMemoryCandidate,
  type LearningLayerView,
  type MasteryBand,
} from "@/lib/learning-layer";

const ALL_BANDS: MasteryBand[] = [
  "unseen",
  "exposed",
  "assisted",
  "independent",
  "transferable",
];

export function LearningLayerPanel({
  unitId,
  mode = "workspace",
}: {
  unitId: string;
  mode?: "reader" | "workspace";
}) {
  const initialFallback = useMemo(() => {
    const masteryList = projectAllKnowledgePointMastery({
      sessions: [
        {
          id: "local-preview",
          unitId,
          stage: mode === "workspace" ? "practice" : "understand",
          submittedStages: [],
          updatedAt: new Date().toISOString(),
        },
      ],
      memories: [],
      notes: [],
    });
    const sanitizedSummary = buildSanitizedProfileSummary({
      goalTopic: AI_AGENT_OUTCOME_SLICE.title,
      goalOutcome: AI_AGENT_OUTCOME_SLICE.outcomeEvidenceStatement,
      currentUnitId: unitId,
      masteryList,
    });
    const inProcessRecommendations = generateInProcessRecommendations({
      currentUnitId: unitId,
      masteryList,
    });
    const inFlowMemoryCandidates = synthesizeInFlowMemoryCandidates({
      unitId,
      masteryList,
      memories: [],
    });
    const hyCognitiveSystem = buildHyCognitiveMemorySystemView({
      unitId,
      sessions: [
        {
          id: "local-preview",
          unitId,
          stage: mode === "workspace" ? "practice" : "understand",
          submittedStages: [],
          updatedAt: new Date().toISOString(),
        },
      ],
      memories: [],
      notes: [],
      masteryList,
      profileGoalTopic: AI_AGENT_OUTCOME_SLICE.title,
    });
    return {
      masteryList,
      sanitizedSummary,
      inProcessRecommendations,
      inFlowMemoryCandidates,
      hyCognitiveSystem,
      autoRecommendEnabled: true,
    };
  }, [unitId, mode]);

  const [serverView, setServerView] = useState<LearningLayerView | null>(null);
  const [selectedCanvasNodeId, setSelectedCanvasNodeId] = useState<string>("N2_ATTEMPT_V1");
  const [busyKpId, setBusyKpId] = useState<string | null>(null);
  const [busyCandidateId, setBusyCandidateId] = useState<string | null>(null);
  const [busyBlockerId, setBusyBlockerId] = useState<string | null>(null);
  const [togglingAuto, setTogglingAuto] = useState(false);
  const [notice, setNotice] = useState("");
  const [diagSelections, setDiagSelections] = useState<Record<string, string>>(
    {},
  );

  useEffect(() => {
    let active = true;
    void fetch(`/api/learning-layer?unitId=${encodeURIComponent(unitId)}`)
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as LearningLayerView;
        if (active) setServerView(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [unitId]);

  const unitKps = useMemo(() => {
    const matched = findKnowledgePointsForUnit(unitId);
    return matched.length > 0 ? matched : [AI_AGENT_OUTCOME_SLICE.steps[0]!]
      .map(() => findKnowledgePointsForUnit("agent-boundary")[0]!)
      .filter(Boolean);
  }, [unitId]);

  const sliceContext = useMemo(() => getOutcomeSliceForUnit(unitId), [unitId]);
  const [selectedSliceId, setSelectedSliceId] = useState<string>(
    () => sliceContext?.slice.id ?? AI_AGENT_OUTCOME_SLICE.id,
  );
  useEffect(() => {
    if (sliceContext?.slice.id) {
      setSelectedSliceId(sliceContext.slice.id);
    }
  }, [sliceContext?.slice.id]);
  const activeSlice = useMemo(
    () =>
      OUTCOME_SLICES.find((s) => s.id === selectedSliceId) ??
      sliceContext?.slice ??
      AI_AGENT_OUTCOME_SLICE,
    [selectedSliceId, sliceContext],
  );
  const masteryList = serverView?.masteryList ?? initialFallback.masteryList;
  const recommendations =
    serverView?.inProcessRecommendations ??
    initialFallback.inProcessRecommendations;
  const sanitizedSummary =
    serverView?.sanitizedSummary ?? initialFallback.sanitizedSummary;
  const autoRecommendEnabled =
    serverView?.autoRecommendEnabled ?? initialFallback.autoRecommendEnabled;
  const inFlowCandidates =
    serverView?.inFlowMemoryCandidates ??
    initialFallback.inFlowMemoryCandidates;
  const hySys =
    serverView?.hyCognitiveSystem ?? initialFallback.hyCognitiveSystem;
  const activeCanvasNode =
    hySys.sessionSymbolicCanvas.nodes.find(
      (n) => n.nodeId === selectedCanvasNodeId,
    ) ?? hySys.sessionSymbolicCanvas.nodes[0];

  async function handleOverride(
    kpId: string,
    band: MasteryBand | "reset",
    reason?: string,
  ) {
    setBusyKpId(kpId);
    setNotice("");
    try {
      const res = await fetch(
        `/api/learning-layer?unitId=${encodeURIComponent(unitId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "override_mastery",
            kpId,
            band,
            reason,
          }),
        },
      );
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        setNotice(
          band === "reset"
            ? "已恢复系统按学习证据推算的掌握估计。"
            : `已将掌握估计手动纠正为「${MASTERY_BAND_LABELS[band]}」，并记入可核查学习记忆。`,
        );
      }
    } catch {
      setNotice("当前网络不可用，掌握估计纠正未发送。");
    } finally {
      setBusyKpId(null);
    }
  }

  async function handleToggleAutoRecommend(enabled: boolean) {
    setTogglingAuto(true);
    setNotice("");
    try {
      const res = await fetch(
        `/api/learning-layer?unitId=${encodeURIComponent(unitId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "set_auto_recommend",
            enabled,
          }),
        },
      );
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        setNotice(
          enabled
            ? "已开启自动过程推荐（使用不含笔记与原答的派生画像摘要）。"
            : "已关闭自动过程推荐外发，当前仅使用本地规则计算推荐。",
        );
      }
    } catch {
      setNotice("当前网络不可用，设置未更新。");
    } finally {
      setTogglingAuto(false);
    }
  }

  async function handleCaptureCandidate(
    candidate: InFlowMemoryCandidate,
    confirmation: "confirmed" | "pending",
  ) {
    setBusyCandidateId(candidate.candidateId);
    setNotice("");
    try {
      const res = await fetch(
        `/api/learning-layer?unitId=${encodeURIComponent(unitId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "capture_memory_candidate",
            category: candidate.category,
            topic: candidate.topic,
            body: candidate.body,
            confirmation,
          }),
        },
      );
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        setNotice(
          confirmation === "confirmed"
            ? `已确认记入学习记忆：「${candidate.topic}（${candidate.categoryLabel}）」，星图与画像看板已同步更新。`
            : `已暂存为待确认记忆候选：「${candidate.topic}」，可稍后在画像看板或学习记忆页复核确认。`,
        );
      }
    } catch {
      setNotice("当前网络不可用，记忆候选未保存。");
    } finally {
      setBusyCandidateId(null);
    }
  }

  async function handleResolveBlocker(memoryId: string, topic: string) {
    setBusyBlockerId(memoryId);
    setNotice("");
    try {
      const res = await fetch(
        `/api/learning-layer?unitId=${encodeURIComponent(unitId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "resolve_blocker",
            memoryId,
            resolutionNote: `在单元 ${unitId} 完成复盘与检验后一键消解卡点`,
          }),
        },
      );
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        setNotice(
          `已消解卡点记忆「${topic}」并归档保留历史记录，星图「我的状态」已解除该阻塞态。`,
        );
      }
    } catch {
      setNotice("当前网络不可用，卡点消解未完成。");
    } finally {
      setBusyBlockerId(null);
    }
  }

  const primaryKp = unitKps[0];
  const primaryMastery = masteryList.find((m) => m.kpId === primaryKp?.id);

  return (
    <section
      className="ll-panel"
      aria-label="公开好课带学学习层与掌握估计"
      data-testid="learning-layer-panel"
    >
      <div className="ll-header">
        <div>
          <p className="ll-eyebrow">
            学习层闭环（D58 · 公开好课定位带学 + 站内补课库 + 五档掌握估计）
          </p>
          <h2 className="ll-title">
            {primaryKp
              ? `跨课可复用知识点：${primaryKp.title}`
              : "公开好课定位带学与能力证据"}
          </h2>
          {primaryKp && (
            <p className="ll-subtitle">
              唯一标识 <code>{primaryKp.id}</code> · {primaryKp.audit.rationale}
            </p>
          )}
        </div>
        <div className="ll-badges">
          <span className="ll-badge is-bridge">
            本节定位：站内补课库 / 桥梁短讲
          </span>
          {primaryKp && (
            <span className="ll-badge is-verified">
              检验标准：{primaryKp.verificationLabel}
            </span>
          )}
        </div>
      </div>

      {notice && (
        <p className="ll-notice" data-testid="learning-layer-notice">
          {notice}
        </p>
      )}

      {/* 1. 外部公开好课与换一种讲法定位卡（默认链接并定位带学、不转载原文） */}
      {primaryKp && (
        <div className="ll-materials-grid">
          {primaryKp.externalMaterials.map((ext) => (
            <article key={ext.id} className="ll-material-card">
              <div className="ll-material-meta">
                <span className="ll-role-tag">{ext.roleLabel}</span>
                <span className="ll-source-tag">{ext.sourceTypeLabel}</span>
              </div>
              <h3>{ext.title}</h3>
              <p className="ll-locator">
                <strong>精确带学位置：</strong>
                {ext.locator}
              </p>
              <p className="ll-guided-q">
                <strong>带着问题去读：</strong>
                {ext.guidedQuestion}
              </p>
              <p className="ll-guided-a">{ext.guidedAction}</p>
              <div className="ll-material-foot">
                <small>{ext.licenseNote}</small>
                <a
                  href={ext.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ll-ext-link"
                >
                  打开原课程 / 原文定位 ↗
                </a>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* 2. 五档掌握估计与手动纠正（§7.4.1） */}
      {primaryKp && primaryMastery && (
        <div
          className="ll-mastery-box"
          data-testid="learning-layer-mastery-box"
        >
          <div className="ll-mastery-head">
            <div>
              <h3>
                知识点掌握估计：
                <span
                  className="ll-mastery-current"
                  data-mastery-band={primaryMastery.band}
                >
                  {primaryMastery.bandLabel}
                </span>
              </h3>
              <p className="ll-mastery-basis">{primaryMastery.basisSummary}</p>
            </div>
            <div className="ll-mastery-actions">
              <button
                type="button"
                className="ll-btn-secondary"
                disabled={busyKpId === primaryKp.id}
                onClick={() =>
                  void handleOverride(
                    primaryKp.id,
                    "independent",
                    "我已在其他项目或课程中掌握该知识点",
                  )
                }
              >
                我其实会（设为能独立完成）
              </button>
              <button
                type="button"
                className="ll-btn-secondary"
                disabled={busyKpId === primaryKp.id}
                onClick={() =>
                  void handleOverride(
                    primaryKp.id,
                    "exposed",
                    "我还需要补课或重新练习",
                  )
                }
              >
                我其实不会（设为接触过）
              </button>
              {primaryMastery.isUserCorrected && (
                <button
                  type="button"
                  className="ll-btn-ghost"
                  disabled={busyKpId === primaryKp.id}
                  onClick={() => void handleOverride(primaryKp.id, "reset")}
                >
                  恢复系统推算
                </button>
              )}
            </div>
          </div>
          <ol className="ll-band-track" aria-label="五档掌握度阶梯">
            {ALL_BANDS.map((b) => {
              const isCurrent = primaryMastery.band === b;
              return (
                <li
                  key={b}
                  className={`ll-band-step${isCurrent ? " is-active" : ""}`}
                  aria-current={isCurrent ? "step" : undefined}
                >
                  <span>{MASTERY_BAND_LABELS[b]}</span>
                </li>
              );
            })}
          </ol>
          <div
            className="ll-hlr-bar"
            data-testid="learning-layer-hlr-bar"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              marginTop: "10px",
              padding: "8px 12px",
              borderRadius: "10px",
              background: "var(--surface-soft, rgba(15, 118, 110, 0.06))",
              fontSize: "13px",
            }}
          >
            <span>
              <strong>阶梯记忆半衰期（HLR）：</strong>
              当前周期 <code>{primaryMastery.halfLifeDays} 天</code>
              （首次独立完成 14 天 → 二次巩固/笔记 30 天 → 迁移完成 60 天）
            </span>
            {primaryMastery.daysUntilReview !== null && (
              <span>
                {primaryMastery.decayed
                  ? "⚠️ 已过半衰期，建议花 3 分钟复习恢复高阶掌握度"
                  : `下次建议复习：${primaryMastery.daysUntilReview} 天后`}
              </span>
            )}
          </div>
          {primaryMastery.activeBlockers &&
            primaryMastery.activeBlockers.length > 0 && (
              <div
                className="ll-blocker-resolve-box"
                data-testid="learning-layer-blocker-resolve-box"
                style={{
                  marginTop: "10px",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  border: "1px solid rgba(217, 119, 6, 0.35)",
                  background: "rgba(245, 158, 11, 0.08)",
                }}
              >
                <p style={{ margin: "0 0 8px", fontSize: "13px" }}>
                  <strong>
                    {primaryMastery.resolvableBlockerIds.length > 0
                      ? "🎉 检测到你已独立掌握本知识点，可一键消解关联卡点："
                      : "📌 当前关联的活跃卡点记忆："}
                  </strong>
                </p>
                {primaryMastery.activeBlockers.map((b) => (
                  <div
                    key={b.id}
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "6px 0",
                    }}
                  >
                    <span style={{ fontSize: "13px" }}>
                      <strong>{b.topic}</strong>：{b.body}
                    </span>
                    <button
                      type="button"
                      className="ll-btn-secondary"
                      disabled={busyBlockerId === b.id}
                      onClick={() => void handleResolveBlocker(b.id, b.topic)}
                    >
                      {busyBlockerId === b.id
                        ? "正在消解…"
                        : "卡点已解决 · 一键消解"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          <small className="ll-disclaimer">{primaryMastery.disclaimer}</small>
        </div>
      )}

      {/* 2.5 过程内记忆捕获 · CoALA 待确认候选卡（D66 / M3-07） */}
      {inFlowCandidates.length > 0 && (
        <div
          className="ll-memory-candidates-box"
          data-testid="learning-layer-memory-candidates"
          style={{
            marginTop: "16px",
            padding: "16px",
            borderRadius: "14px",
            border: "1px solid var(--line, rgba(15, 23, 42, 0.1))",
            background: "var(--surface, #fff)",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: "8px",
              marginBottom: "10px",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "16px" }}>
                过程内记忆捕获（CoALA 待确认候选卡 · 绝不静默冒充事实）
              </h3>
              <p className="ll-subtitle" style={{ margin: "4px 0 0" }}>
                系统根据本节核心检验边界与讲法提取了候选记忆（默认状态为{" "}
                <code>hypothesis 待确认</code>
                ），点击确认后即刻联动个人画像、星图「我的状态」与 AI 辅导。
              </p>
            </div>
            <a href="/memory" className="ll-btn-ghost" style={{ fontSize: "13px" }}>
              管理全部学习记忆 →
            </a>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
              gap: "12px",
            }}
          >
            {inFlowCandidates.map((cand) => (
              <article
                key={cand.candidateId}
                className="ll-rec-item"
                data-testid={`memory-candidate-${cand.category}`}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <div>
                  <div className="ll-rec-meta">
                    <span className="ll-rec-moment">{cand.categoryLabel}</span>
                    <span className="ll-rec-type">
                      {cand.alreadyConfirmed
                        ? "已确认生效"
                        : cand.alreadySavedMemoryId
                          ? "待确认假设"
                          : "候选 (hypothesis)"}
                    </span>
                  </div>
                  <h4 style={{ margin: "6px 0 4px", fontSize: "14px" }}>
                    {cand.topic}
                  </h4>
                  <p className="ll-rec-why" style={{ fontSize: "13px" }}>
                    {cand.body}
                  </p>
                  <small
                    style={{
                      display: "block",
                      color: "var(--muted, #64748b)",
                      fontSize: "12px",
                      marginTop: "4px",
                    }}
                  >
                    提取依据：{cand.rationale}
                  </small>
                </div>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "8px",
                    marginTop: "6px",
                  }}
                >
                  <button
                    type="button"
                    className="ll-btn-secondary"
                    disabled={
                      busyCandidateId === cand.candidateId ||
                      cand.alreadyConfirmed
                    }
                    onClick={() =>
                      void handleCaptureCandidate(cand, "confirmed")
                    }
                  >
                    {cand.alreadyConfirmed
                      ? "✓ 已确认记入记忆"
                      : busyCandidateId === cand.candidateId
                        ? "正在保存…"
                        : "一键确认记入记忆"}
                  </button>
                  {!cand.alreadySavedMemoryId && !cand.alreadyConfirmed && (
                    <button
                      type="button"
                      className="ll-btn-ghost"
                      disabled={busyCandidateId === cand.candidateId}
                      onClick={() =>
                        void handleCaptureCandidate(cand, "pending")
                      }
                    >
                      暂存为待确认假设
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* 2.8 双轨认知工作台：跨 17 领域多模态 Cognitive Diff-Chain + 短期 Mermaid 符号画布 + reverse_lookup_l6 双向证据反查（D66 v2） */}
      <div
        className="ll-hy-dual-canvas"
        data-testid="learning-layer-hy-dual-canvas"
        style={{
          marginTop: "16px",
          padding: "16px",
          borderRadius: "14px",
          border: "1px solid rgba(15, 118, 110, 0.25)",
          background: "rgba(15, 118, 110, 0.03)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: "8px",
            marginBottom: "12px",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "16px" }}>
              双轨认知破局工作台（多模态 Cognitive Diff-Chain + 短期会话符号画布 + 逆向 L6 心智模型反查）
            </h3>
            <p className="ll-subtitle" style={{ margin: "4px 0 0" }}>
              评估模态：<code>{hySys.multiModalDiffChain.archetypeLabel}</code> ·{" "}
              {hySys.multiModalDiffChain.breakthroughSummary}
            </p>
          </div>
        </div>

        {/* A. 短期会话符号画布（Symbolic Mermaid Canvas + [node_id] L1 原文下钻） */}
        <div
          data-testid="hy-symbolic-canvas"
          style={{
            padding: "12px",
            borderRadius: "12px",
            border: "1px solid var(--line, rgba(15, 23, 42, 0.1))",
            background: "var(--surface, #fff)",
            marginBottom: "12px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "8px",
              marginBottom: "8px",
            }}
          >
            <strong style={{ fontSize: "13.5px" }}>
              短期会话符号画布（Session Symbolic Canvas · 点击节点 [node_id] 下钻查看 L1 原始快照）
            </strong>
            <span style={{ fontSize: "12px", color: "var(--muted, #64748b)" }}>
              教学脚手架防虚假掌握门控：V2 提示下通过仅记为 ASSISTED_PROGRESS
            </span>
          </div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px",
              marginBottom: "10px",
            }}
          >
            {hySys.sessionSymbolicCanvas.nodes.map((node) => {
              const isSelected = activeCanvasNode?.nodeId === node.nodeId;
              return (
                <button
                  key={node.nodeId}
                  type="button"
                  data-testid={`hy-canvas-node-${node.nodeId}`}
                  className={isSelected ? "ll-btn-secondary" : "ll-btn-ghost"}
                  style={{
                    fontSize: "12px",
                    border: isSelected
                      ? "1.5px solid var(--accent, #0f766e)"
                      : "1px solid var(--line, rgba(15, 23, 42, 0.12))",
                  }}
                  onClick={() => setSelectedCanvasNodeId(node.nodeId)}
                >
                  {node.label}
                </button>
              );
            })}
          </div>
          {activeCanvasNode && (
            <div
              data-testid="hy-canvas-drilldown"
              style={{
                padding: "10px 12px",
                borderRadius: "10px",
                background: "var(--surface-soft, rgba(248, 250, 252, 0.9))",
                fontSize: "12.5px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  gap: "6px",
                  marginBottom: "4px",
                }}
              >
                <strong>{activeCanvasNode.drillDownTitle}</strong>
                <span
                  style={{
                    fontSize: "11.5px",
                    fontWeight: 600,
                    color: "var(--accent, #0f766e)",
                  }}
                >
                  {activeCanvasNode.statusBadge}
                </span>
              </div>
              <pre
                style={{
                  margin: 0,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  fontFamily: "var(--font-mono, monospace)",
                  fontSize: "12px",
                  lineHeight: 1.5,
                }}
              >
                {activeCanvasNode.drillDownRawPayload}
              </pre>
            </div>
          )}
        </div>

        {/* B. 跨 17 领域多模态 Cognitive Diff-Chain 破局对比卡 */}
        <details
          data-testid="hy-multimodal-diff-chain"
          open
          style={{
            padding: "12px",
            borderRadius: "12px",
            border: "1px solid var(--line, rgba(15, 23, 42, 0.1))",
            background: "var(--surface, #fff)",
            marginBottom: "12px",
          }}
        >
          <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "13.5px" }}>
            多模态认知产物演进链（Multi-Modal Cognitive Artifact Diff-Chain · V1 初试 → V2 借力修正 → V3 独立攻克）
          </summary>
          <div
            style={{
              marginTop: "10px",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
              gap: "10px",
            }}
          >
            {hySys.multiModalDiffChain.steps.map((step) => (
              <div
                key={step.versionIndex}
                style={{
                  padding: "10px",
                  borderRadius: "10px",
                  border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
                  fontSize: "12px",
                }}
              >
                <div style={{ marginBottom: "6px" }}>
                  <strong>{step.versionLabel}</strong>
                  <span
                    style={{
                      display: "block",
                      fontSize: "11px",
                      color: "var(--accent, #0f766e)",
                      marginTop: "2px",
                    }}
                  >
                    {step.scaffoldingBadge}
                  </span>
                </div>
                {step.slotDeltas.map((delta, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: "6px 8px",
                      borderRadius: "8px",
                      background: "rgba(15, 118, 110, 0.06)",
                      marginBottom: "6px",
                    }}
                  >
                    <strong>[Δ 槽位：{delta.slotName}]</strong>
                    <div style={{ marginTop: "2px" }}>
                      • 修正前：{delta.beforeValue}
                    </div>
                    <div>• 修正后：{delta.afterValue}</div>
                    <div style={{ fontWeight: 600, marginTop: "2px" }}>
                      → {delta.deltaSummary}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </details>

        {/* C. reverse_lookup_l6 逆向证据反查激活的 L6 心智模型 & 图谱因果先验寻根路径 */}
        <div
          data-testid="hy-reverse-l6-and-causal"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
            gap: "10px",
          }}
        >
          {hySys.activatedL6ForCurrentUnit.slice(0, 2).map((hit) => (
            <div
              key={hit.schema.nodeId}
              style={{
                padding: "10px 12px",
                borderRadius: "10px",
                border: "1px solid var(--line, rgba(15, 23, 42, 0.1))",
                background: "var(--surface, #fff)",
                fontSize: "12px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "6px",
                  marginBottom: "4px",
                }}
              >
                <strong style={{ color: "var(--accent, #0f766e)" }}>
                  [逆向证据反查 reverse_lookup_l6 · RRF={hit.rrfScore.toFixed(4)}]
                </strong>
                <span>支撑度 {hit.supportCount}</span>
              </div>
              <strong>{hit.schema.invariantTitle}</strong>
              <p style={{ margin: "4px 0 0", color: "var(--ink-soft, #334155)" }}>
                {hit.schema.centralProposition}
              </p>
            </div>
          ))}
          {hySys.graphCausalPaths.slice(0, 2).map((path) => (
            <div
              key={`${path.fromKpId}->${path.toKpId}`}
              style={{
                padding: "10px 12px",
                borderRadius: "10px",
                border: "1px solid var(--line, rgba(15, 23, 42, 0.1))",
                background: "var(--surface, #fff)",
                fontSize: "12px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "6px",
                  marginBottom: "4px",
                }}
              >
                <strong>[图谱先验支撑传播 · {path.relationLabel}]</strong>
                <a
                  href={path.remedyHref}
                  style={{ color: "var(--accent, #0f766e)", fontWeight: 600 }}
                >
                  跳转源节点 →
                </a>
              </div>
              <p style={{ margin: 0, color: "var(--ink-soft, #334155)" }}>
                {path.diagnosisSummary}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* 3. 嵌入学习过程的推荐与方案 B 派生画像摘要白名单（§7.3 & §7.4.2） */}
      <div
        className="ll-recommend-box"
        data-testid="learning-layer-recommend-box"
      >
        <div className="ll-recommend-head">
          <div>
            <h3>过程内推荐（此刻该学什么 / 换一种讲法）</h3>
            <p className="ll-subtitle">
              根据当前步骤、掌握估计与未解决卡点实时生成；每条均附推荐依据。
            </p>
          </div>
          <label className="ll-toggle-label">
            <input
              type="checkbox"
              checked={autoRecommendEnabled}
              disabled={togglingAuto}
              onChange={(e) =>
                void handleToggleAutoRecommend(e.target.checked)
              }
            />
            <span>自动发送派生画像摘要生成推荐（方案 B）</span>
          </label>
        </div>

        <div className="ll-rec-list">
          {recommendations.map((rec) => (
            <div key={rec.id} className="ll-rec-item">
              <div className="ll-rec-meta">
                <span className="ll-rec-moment">{rec.momentLabel}</span>
                <span className="ll-rec-type">{rec.actionTypeLabel}</span>
              </div>
              <h4>{rec.title}</h4>
              <p className="ll-rec-why">{rec.whyNow}</p>
              <div className="ll-rec-foot">
                <small>定位：{rec.locator}</small>
                <a
                  href={rec.href}
                  target={rec.isExternal ? "_blank" : undefined}
                  rel={rec.isExternal ? "noopener noreferrer" : undefined}
                  className="ll-rec-link"
                >
                  {rec.isExternal ? "去读外部好课/博客 ↗" : "打开站内补课短讲 →"}
                </a>
              </div>
            </div>
          ))}
        </div>

        <details className="ll-details">
          <summary>
            核对最近一次派生画像外发摘要（方案 B 隐私白名单：不含笔记正文与作答原文）
          </summary>
          <div className="ll-summary-audit">
            <p>
              <strong>明确排除不发送的 6 类私密内容：</strong>
              {sanitizedSummary.excludedPrivateFields.join("、")}。
            </p>
            <pre data-testid="sanitized-profile-summary-json">
              {JSON.stringify(
                {
                  schemaVersion: sanitizedSummary.schemaVersion,
                  triggerMoment: sanitizedSummary.triggerMoment,
                  goalTopic: sanitizedSummary.goalTopic,
                  goalOutcome: sanitizedSummary.goalOutcome,
                  activeBlockerTopics: sanitizedSummary.activeBlockerTopics,
                  masterySnapshot: sanitizedSummary.masterySnapshot.slice(0, 4),
                },
                null,
                2,
              )}
            </pre>
          </div>
        </details>
      </div>

      {/* 4. 三大跨领域旗舰切片（AI Agent / 量化与投研 / 商业沟通与销售需求核验）起点诊断、4步带学与人工审核知识点台账 */}
      {sliceContext && (
        <details className="ll-details">
          <summary>
            {activeSlice.id === QUANT_INVEST_OUTCOME_SLICE.id
              ? "切片二闭环："
              : activeSlice.id === COMM_SALES_OUTCOME_SLICE.id
                ? "切片三闭环："
                : "切片一闭环："}
            {activeSlice.title}（3 道起点诊断题 + 跨课知识点人工审核记录）
          </summary>
          <div className="ll-slice-drawer">
            <div
              className="ui-segmented"
              role="group"
              aria-label="切换跨领域验证切片"
            >
              {OUTCOME_SLICES.map((s) => {
                const isSelected = s.id === activeSlice.id;
                const label =
                  s.id === QUANT_INVEST_OUTCOME_SLICE.id
                    ? "切片二：量化与投资研究"
                    : s.id === COMM_SALES_OUTCOME_SLICE.id
                      ? "切片三：商业沟通与销售需求核验"
                      : "切片一：AI Agent 与上下文工程";
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`ui-segmented-item${isSelected ? " is-active" : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedSliceId(s.id)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="ll-subtitle">
              {activeSlice.outcomeEvidenceStatement}
            </p>
            <div className="ll-steps-grid" aria-label="成果四步定位带学路线">
              {activeSlice.steps.map((step) => (
                <div key={step.id} className="ll-step-card">
                  <div className="ll-rec-meta">
                    <span className="ll-role-tag">
                      步骤 {step.stepNumber}（{step.durationMinutes.min}–{step.durationMinutes.max} 分钟）
                    </span>
                    <span className="ll-source-tag">
                      {step.primaryExternal.sourceTypeLabel}
                    </span>
                  </div>
                  <h4>{step.title}</h4>
                  <p className="ll-rec-why">{step.guessQuestion}</p>
                  <div className="ll-rec-foot">
                    <a
                      href={step.primaryExternal.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ll-btn-ghost"
                    >
                      主课：{step.primaryExternal.locator} ↗
                    </a>
                    <a
                      href={`/learn/topics/${step.handsOnTask.unitId}`}
                      className="ll-rec-link"
                    >
                      进入动手检验 →
                    </a>
                  </div>
                </div>
              ))}
            </div>
            <div className="ll-diag-list">
              {activeSlice.diagnosticProbes.map((probe) => {
                const chosenId = diagSelections[probe.id];
                const chosenOpt = probe.options.find((o) => o.id === chosenId);
                return (
                  <div key={probe.id} className="ll-diag-card">
                    <p className="ll-diag-q">{probe.question}</p>
                    <div className="ll-diag-options">
                      {probe.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`ll-diag-opt${chosenId === opt.id ? " is-selected" : ""}`}
                          aria-pressed={chosenId === opt.id}
                          onClick={() =>
                            setDiagSelections((prev) => ({
                              ...prev,
                              [probe.id]: opt.id,
                            }))
                          }
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {chosenOpt && (
                      <div
                        className={`ll-diag-feedback ${chosenOpt.isCorrect ? "is-correct" : "is-gap"}`}
                      >
                        <p>{chosenOpt.diagnosis}</p>
                        {chosenOpt.isCorrect ? (
                          <span>诊断通过：该先修已掌握，可直接跳入主课程步骤。</span>
                        ) : (
                          <a href={`/learn/topics/${probe.ifWrongBridgeLessonId}`}>
                            去读 {probe.ifWrongBridgeTitle} 补齐缺口 →
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="ll-audit-box">
              <h4>跨课知识点合并/拆分人工审核台账（AI 只提候选，人工确认生效）</h4>
              <ul>
                {KNOWLEDGE_AUDIT_CANDIDATES.map((cand) => (
                  <li key={cand.candidateId}>
                    <strong>
                      [{cand.status === "approved" ? "已人工确认" : "待人工复核"}]{" "}
                      {cand.proposedTitle}
                    </strong>
                    <span> — {cand.aiRationale}（{cand.reviewNote}）</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </details>
      )}
    </section>
  );
}
