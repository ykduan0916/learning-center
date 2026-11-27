"use client";
import { useEffect, useMemo, useState } from "react";
import type { LearnerProfile } from "@/lib/profile-schema";
import {
  MASTERY_BAND_LABELS,
  buildHyCognitiveMemorySystemView,
  buildOpenLearnerProfileBoard,
  projectAllKnowledgePointMastery,
  summarizeMasteryDistribution,
  type LearningLayerView,
  type MasteryBand,
} from "@/lib/learning-layer";

const BAND_ORDER: MasteryBand[] = [
  "unseen",
  "exposed",
  "assisted",
  "independent",
  "transferable",
];

export function ProfileOpenLearnerBoard({
  profile,
}: {
  profile: LearnerProfile;
}) {
  const fallback = useMemo(() => {
    const masteryList = projectAllKnowledgePointMastery({
      sessions: [],
      memories: [],
      notes: [],
    });
    const openLearnerBoard = buildOpenLearnerProfileBoard({
      profile: {
        background: profile.background,
        weeklyMinutes: profile.weeklyMinutes,
        goal: profile.goal,
      },
      masteryList,
      memories: [],
    });
    const hyCognitiveSystem = buildHyCognitiveMemorySystemView({
      unitId: "agent-boundary",
      sessions: [],
      memories: [],
      notes: [],
      masteryList,
      profileGoalTopic: profile.goal.topic,
      profileWeeklyMinutes: profile.weeklyMinutes,
      selfFamiliarityLabel:
        openLearnerBoard.selfReportVsEmpirical.selfFamiliarityLabel,
    });
    return { masteryList, openLearnerBoard, hyCognitiveSystem };
  }, [profile]);

  const [serverView, setServerView] = useState<LearningLayerView | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [evolving, setEvolving] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/learning-layer")
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as LearningLayerView;
        if (active) setServerView(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const masteryList = serverView?.masteryList ?? fallback.masteryList;
  const dist = useMemo(
    () => summarizeMasteryDistribution(masteryList),
    [masteryList],
  );
  const board = useMemo(() => {
    if (!serverView?.openLearnerBoard) return fallback.openLearnerBoard;
    return {
      ...serverView.openLearnerBoard,
      ...buildOpenLearnerProfileBoard({
        profile: {
          background: profile.background,
          weeklyMinutes: profile.weeklyMinutes,
          goal: profile.goal,
        },
        masteryList: serverView.masteryList,
        memories: [],
      }),
      activeBlockers: serverView.openLearnerBoard.activeBlockers,
      pendingMemories: serverView.openLearnerBoard.pendingMemories,
      dueReviews: serverView.openLearnerBoard.dueReviews,
      effectiveExplanations:
        serverView.openLearnerBoard.effectiveExplanations,
    };
  }, [serverView, fallback.openLearnerBoard, profile]);

  const hySys = serverView?.hyCognitiveSystem ?? fallback.hyCognitiveSystem;
  const s2 = hySys.system2Evolution;

  async function handleRunSystem2Evolve() {
    setEvolving(true);
    setNotice("");
    try {
      const res = await fetch("/api/learning-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "evolve_cognitive_profile",
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        const rep = next.hyCognitiveSystem.system2Evolution;
        setNotice(
          `已更新跨领域学习画像：汇总 ${rep.scannedL2Count} 条学习记录，发现 ${rep.l6CoreSchemas.length} 项跨领域相通规律与 ${rep.l6BasicSchemas.length} 项单领域学习特点。`,
        );
      }
    } catch {
      setNotice("当前网络不可用，学习画像更新未完成。");
    } finally {
      setEvolving(false);
    }
  }

  async function handleNegateNode(targetId: string, label: string) {
    setBusyId(targetId);
    setNotice("");
    try {
      const res = await fetch("/api/learning-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "negate_cognitive_node",
          targetId,
          reason: `用户在个人画像页忽略「${label}」这项依据`,
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        setNotice(
          `已忽略「${label}」这项依据，并同步更新了你的跨领域学习规律总结。`,
        );
      }
    } catch {
      setNotice("当前网络不可用，更新未完成。");
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolveBlocker(memoryId: string, topic: string) {
    setBusyId(memoryId);
    setNotice("");
    try {
      const res = await fetch("/api/learning-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "resolve_blocker",
          memoryId,
          resolutionNote: "在个人画像开放学习者看板确认已攻克，一键消解归档",
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        setNotice(`已消解卡点「${topic}」，历史记录已归档，星图中的卡点提醒已同步解除。`);
      }
    } catch {
      setNotice("当前网络不可用，卡点消解未完成。");
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmPendingMemory(memoryId: string, topic: string) {
    setBusyId(memoryId);
    setNotice("");
    try {
      const res = await fetch("/api/learning-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "confirm_pending_memory",
          memoryId,
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        setNotice(`已确认学习记忆「${topic}」正式生效。`);
      }
    } catch {
      setNotice("当前网络不可用，确认未完成。");
    } finally {
      setBusyId(null);
    }
  }

  const activeDomains = board.domainMastery
    .filter(
      (d) =>
        d.exposedOrHigherCount > 0 || d.blockerCount > 0 || d.decayedCount > 0,
    )
    .slice(0, 6);
  const shownDomains =
    activeDomains.length > 0
      ? activeDomains
      : board.domainMastery.slice(0, 4);

  return (
    <section
      className="olm-board"
      aria-label="开放学习者实证画像与记忆闭环看板"
      data-testid="open-learner-profile-board"
      style={{
        marginTop: "24px",
        padding: "20px",
        borderRadius: "18px",
        border: "1px solid var(--line, rgba(15, 23, 42, 0.1))",
        background: "var(--surface, #fff)",
        boxSizing: "border-box",
        maxWidth: "100%",
        overflowWrap: "anywhere",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        <div style={{ minWidth: 0, flex: "1 1 240px" }}>
          <p
            style={{
              margin: "0 0 4px",
              fontSize: "12px",
              fontWeight: 600,
              color: "var(--accent, #0f766e)",
            }}
          >
            个人学习画像与成长看板
          </p>
          <h2 style={{ margin: 0, fontSize: "20px", lineHeight: 1.35 }}>
            自我评估 vs 实际掌握度、跨领域学习规律与依据
          </h2>
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "10px",
            alignItems: "center",
          }}
        >
          <button
            type="button"
            className="small-button"
            data-testid="olm-evolve-btn"
            disabled={evolving}
            onClick={() => void handleRunSystem2Evolve()}
          >
            {evolving
              ? "正在重新归纳学习规律…"
              : "更新跨领域学习画像"}
          </button>
          <a
            href="/memory"
            style={{
              fontSize: "13px",
              fontWeight: 600,
              color: "var(--accent, #0f766e)",
              textDecoration: "none",
            }}
          >
            打开学习记忆与方法库 →
          </a>
        </div>
      </div>

      {notice && (
        <p
          data-testid="olm-board-notice"
          style={{
            margin: "0 0 14px",
            padding: "10px 12px",
            borderRadius: "10px",
            background: "rgba(15, 118, 110, 0.08)",
            color: "var(--ink, #0f172a)",
            fontSize: "13px",
          }}
        >
          {notice}
        </p>
      )}

      {/* 1. 自报起点 vs 实证掌握度对照卡 + P5 每周节奏规划 */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
          gap: "14px",
          marginBottom: "16px",
        }}
      >
        <article
          data-testid="olm-alignment-card"
          style={{
            padding: "14px 16px",
            borderRadius: "14px",
            border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
            background: "var(--surface-soft, rgba(248, 250, 252, 0.8))",
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              marginBottom: "8px",
            }}
          >
            <strong style={{ fontSize: "14px" }}>
              自报熟悉度 vs 实证练习对照
            </strong>
            <span
              data-testid="olm-alignment-badge"
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "3px 10px",
                borderRadius: "999px",
                fontSize: "12px",
                fontWeight: 600,
                background: "rgba(15, 118, 110, 0.12)",
                color: "var(--accent, #0f766e)",
              }}
            >
              {board.selfReportVsEmpirical.alignmentBadge}
            </span>
          </div>
          <p
            style={{
              margin: "0 0 8px",
              fontSize: "13px",
              color: "var(--ink-soft, #334155)",
            }}
          >
            自评起点：
            <strong>{board.selfReportVsEmpirical.selfFamiliarityLabel}</strong>
            {" · "}
            已接触{" "}
            <strong>{board.selfReportVsEmpirical.empiricalActiveCount}</strong>{" "}
            项 · 独立完成{" "}
            <strong>
              {board.selfReportVsEmpirical.empiricalIndependentCount}
            </strong>{" "}
            项（最长巩固周期{" "}
            <strong>{board.selfReportVsEmpirical.maxHalfLifeDays} 天</strong>）
          </p>
          <p
            style={{
              margin: 0,
              fontSize: "12.5px",
              color: "var(--muted, #64748b)",
              lineHeight: 1.6,
            }}
          >
            {board.selfReportVsEmpirical.alignmentDetail}
          </p>
        </article>

        <article
          data-testid="olm-pacing-card"
          style={{
            padding: "14px 16px",
            borderRadius: "14px",
            border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
            background: "var(--surface-soft, rgba(248, 250, 252, 0.8))",
            minWidth: 0,
          }}
        >
          <strong
            style={{
              display: "block",
              fontSize: "14px",
              marginBottom: "8px",
            }}
          >
            {board.pacingSuggestion.headline}
          </strong>
          <p
            style={{
              margin: 0,
              fontSize: "12.5px",
              color: "var(--muted, #64748b)",
              lineHeight: 1.6,
            }}
          >
            {board.pacingSuggestion.detail}
          </p>
        </article>
      </div>

      {/* 1.5 System 2 认知演化中心：L6 Core 跨领域心智模型 + DERIVED_FROM 三层证据溯源树 + L0 8维平衡画像目录 */}
      <div
        data-testid="olm-system2-evolve-console"
        style={{
          padding: "16px",
          borderRadius: "14px",
          border: "1px solid rgba(15, 118, 110, 0.22)",
          background: "rgba(15, 118, 110, 0.04)",
          marginBottom: "16px",
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            marginBottom: "10px",
          }}
        >
          <div>
            <strong style={{ fontSize: "15px" }}>
              跨领域学习规律与思维习惯
            </strong>
            <p
              style={{
                margin: "2px 0 0",
                fontSize: "12px",
                color: "var(--muted, #64748b)",
              }}
            >
              基于你在 <strong>{s2.activeDomainCount}</strong> 个领域的{" "}
              <strong>{s2.scannedL2Count}</strong> 条学习记录，为你归纳了{" "}
              <strong>{s2.l6CoreSchemas.length}</strong> 项跨领域相通规律与{" "}
              <strong>{s2.l6BasicSchemas.length}</strong> 项单领域学习特点
            </p>
          </div>
        </div>

        <div
          data-testid="olm-l6-schema-list"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
            gap: "12px",
            marginBottom: "12px",
            alignItems: "stretch",
          }}
        >
          {s2.allL6Schemas.slice(0, 4).map((schema) => (
            <article
              key={schema.nodeId}
              data-testid={`l6-schema-card-${schema.schemaKind}`}
              style={{
                padding: "12px 14px",
                borderRadius: "12px",
                border: "1px solid var(--line, rgba(15, 23, 42, 0.1))",
                background: "var(--surface, #fff)",
                minWidth: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "6px",
                  marginBottom: "6px",
                  fontSize: "11.5px",
                }}
              >
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: "999px",
                    fontWeight: 600,
                    background:
                      schema.schemaKind === "l6_core"
                        ? "rgba(15, 118, 110, 0.14)"
                        : "rgba(59, 130, 246, 0.12)",
                    color:
                      schema.schemaKind === "l6_core"
                        ? "var(--accent, #0f766e)"
                        : "#1d4ed8",
                  }}
                >
                  {schema.schemaKindLabel}
                </span>
                <span style={{ color: "var(--muted, #64748b)" }}>
                  基于 {schema.supportingEvidence.length} 条学习记录
                </span>
              </div>
              <strong
                style={{
                  display: "block",
                  fontSize: "13.5px",
                  marginBottom: "4px",
                }}
              >
                {schema.invariantTitle}
              </strong>
              <p
                style={{
                  margin: "0 0 8px",
                  fontSize: "12.5px",
                  color: "var(--ink-soft, #334155)",
                  lineHeight: 1.55,
                }}
              >
                {schema.centralProposition}
              </p>

              {/* 可交互的规律依据与来源记录 */}
              <details
                data-testid="olm-derived-from-tree"
                style={{
                  fontSize: "12px",
                  borderTop: "1px dashed var(--line, rgba(15, 23, 42, 0.12))",
                  paddingTop: "8px",
                }}
              >
                <summary
                  style={{
                    cursor: "pointer",
                    fontWeight: 600,
                    color: "var(--accent, #0f766e)",
                  }}
                >
                  查看这项规律的具体依据（来自哪些练习与记录）
                </summary>
                <div
                  style={{
                    marginTop: "8px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <div
                    style={{
                      padding: "8px",
                      borderRadius: "8px",
                      background: "var(--surface-soft, rgba(248, 250, 252, 0.9))",
                    }}
                  >
                    <strong>【思维特点归纳】</strong>
                    {schema.behavioralAbstraction}
                  </div>
                  {schema.supportingEvidence.map((ev) => (
                    <div
                      key={ev.factId}
                      style={{
                        padding: "8px",
                        borderRadius: "8px",
                        border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
                        background: "var(--surface, #fff)",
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
                        <strong>
                          【学习记录 · {ev.domain}】{ev.kpTitle}
                        </strong>
                        <span style={{ color: "var(--muted, #64748b)" }}>
                          {ev.statusLabel} · 已复习/调用 {ev.accessCount} 次
                        </span>
                      </div>
                      <p style={{ margin: "0 0 6px", color: "var(--ink-soft, #334155)" }}>
                        {ev.summary}
                      </p>
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                        }}
                      >
                        <a
                          href={ev.rawSourceHref}
                          style={{
                            color: "var(--accent, #0f766e)",
                            fontWeight: 600,
                          }}
                        >
                          查看对应的课程单元 →
                        </a>
                        <button
                          type="button"
                          className="small-button"
                          data-testid={`olm-negate-btn-${ev.kpId}`}
                          disabled={busyId === ev.kpId}
                          onClick={() =>
                            void handleNegateNode(ev.kpId, ev.kpTitle)
                          }
                        >
                          {busyId === ev.kpId
                            ? "正在更新…"
                            : "这条总结不准 · 忽略此依据"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </article>
          ))}
        </div>

        {/* 八维学习画像全景 */}
        <details
          data-testid="olm-balanced-catalog"
          style={{
            fontSize: "12.5px",
            padding: "10px 12px",
            borderRadius: "10px",
            background: "var(--surface, #fff)",
            border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
          }}
        >
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>
            查看你的八维学习画像全景（共 {s2.balancedCatalog.totalEntries} 条核心记录）
          </summary>
          <div
            style={{
              marginTop: "10px",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
              gap: "10px",
            }}
          >
            {s2.balancedCatalog.domains.map((dom) => (
              <div
                key={dom.domainKey}
                style={{
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
                  minWidth: 0,
                }}
              >
                <strong style={{ display: "block", marginBottom: "4px" }}>
                  {dom.domainLabel}
                </strong>
                {dom.items.map((item, idx) => (
                  <p
                    key={idx}
                    style={{
                      margin: "4px 0 0",
                      fontSize: "12px",
                      color: "var(--ink-soft, #334155)",
                    }}
                  >
                    • {item.summary}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </details>
      </div>

      {/* 2. 五档掌握度统计胶囊与重点领域实证进度 */}
      <div
        data-testid="olm-mastery-distribution"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 120px), 1fr))",
          gap: "8px",
          marginBottom: "16px",
        }}
      >
        {BAND_ORDER.map((band) => (
          <div
            key={band}
            style={{
              padding: "10px 12px",
              borderRadius: "12px",
              border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
              background:
                dist.bandCounts[band] > 0
                  ? "rgba(15, 118, 110, 0.06)"
                  : "transparent",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "6px",
              minWidth: 0,
            }}
          >
            <span style={{ fontSize: "12px", color: "var(--ink-soft, #334155)" }}>
              {MASTERY_BAND_LABELS[band]}
            </span>
            <strong style={{ fontSize: "15px" }}>{dist.bandCounts[band]}</strong>
          </div>
        ))}
      </div>

      {shownDomains.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
            gap: "10px",
            marginBottom: "16px",
          }}
        >
          {shownDomains.map((d) => (
            <div
              key={d.domain}
              style={{
                padding: "10px 12px",
                borderRadius: "12px",
                border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
                fontSize: "12.5px",
                minWidth: 0,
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
                <strong>{d.domain}</strong>
                <span style={{ color: "var(--muted, #64748b)" }}>
                  半衰期 {d.maxHalfLifeDays} 天
                </span>
              </div>
              <span style={{ color: "var(--muted, #64748b)" }}>
                已接触 {d.exposedOrHigherCount}/{d.totalCount} · 独立完成{" "}
                {d.independentOrHigherCount}
                {d.blockerCount > 0 ? ` · 卡点 ${d.blockerCount}` : ""}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 3. 活跃卡点消解、待确认记忆候选与到期复习行动台 */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
          gap: "14px",
        }}
      >
        <div
          data-testid="olm-active-blockers"
          style={{
            padding: "14px",
            borderRadius: "14px",
            border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
            minWidth: 0,
          }}
        >
          <h3 style={{ margin: "0 0 8px", fontSize: "14px" }}>
            活跃卡点与疑问（{board.activeBlockers.length}）
          </h3>
          {board.activeBlockers.length === 0 ? (
            <p
              style={{
                margin: 0,
                fontSize: "12.5px",
                color: "var(--muted, #64748b)",
              }}
            >
              当前没有未解决的卡点记忆。在课程学习页点击「过程内记忆捕获」可随时记录易错边界。
            </p>
          ) : (
            <ul
              style={{
                listStyle: "none",
                padding: 0,
                margin: 0,
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              {board.activeBlockers.slice(0, 4).map((b) => (
                <li
                  key={b.id}
                  style={{
                    padding: "10px",
                    borderRadius: "10px",
                    background: b.isResolvable
                      ? "rgba(16, 185, 129, 0.08)"
                      : "rgba(245, 158, 11, 0.08)",
                    fontSize: "12.5px",
                  }}
                >
                  <div style={{ marginBottom: "6px" }}>
                    <strong>{b.topic}</strong>
                    {b.currentBandLabel && (
                      <span
                        style={{
                          marginLeft: "6px",
                          color: "var(--muted, #64748b)",
                        }}
                      >
                        （当前掌握度：{b.currentBandLabel}）
                      </span>
                    )}
                    <p style={{ margin: "4px 0 0" }}>{b.body}</p>
                    {b.resolveReason && (
                      <small
                        style={{
                          display: "block",
                          marginTop: "4px",
                          color: "var(--accent, #0f766e)",
                        }}
                      >
                        {b.resolveReason}
                      </small>
                    )}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "8px",
                      alignItems: "center",
                    }}
                  >
                    <button
                      type="button"
                      className="small-button"
                      disabled={busyId === b.id}
                      onClick={() => void handleResolveBlocker(b.id, b.topic)}
                    >
                      {busyId === b.id ? "正在消解…" : "卡点已解决 · 一键消解"}
                    </button>
                    <a
                      href={b.reviewHref}
                      style={{
                        fontSize: "12px",
                        color: "var(--accent, #0f766e)",
                      }}
                    >
                      去对应单元复盘 →
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div
          data-testid="olm-pending-and-reviews"
          style={{
            padding: "14px",
            borderRadius: "14px",
            border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
            minWidth: 0,
          }}
        >
          <h3 style={{ margin: "0 0 8px", fontSize: "14px" }}>
            待确认记忆候选（{board.pendingMemories.length}）与到期复习（
            {board.dueReviews.length}）
          </h3>
          {board.pendingMemories.length === 0 &&
          board.dueReviews.length === 0 &&
          board.effectiveExplanations.length === 0 ? (
            <p
              style={{
                margin: 0,
                fontSize: "12.5px",
                color: "var(--muted, #64748b)",
              }}
            >
              暂无待确认的记录或需要复习的知识点。随着练习巩固与复习调用，你的记忆巩固周期会按{" "}
              <code>14 天 → 30 天 → 60+ 天</code> 逐步延长。
            </p>
          ) : (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                fontSize: "12.5px",
              }}
            >
              {board.pendingMemories.slice(0, 3).map((pm) => (
                <div
                  key={pm.id}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "10px",
                    background: "rgba(59, 130, 246, 0.08)",
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                  }}
                >
                  <div style={{ minWidth: 0, flex: "1 1 160px" }}>
                    <strong>[待你确认] {pm.topic}</strong>
                    <p style={{ margin: "2px 0 0" }}>{pm.body}</p>
                  </div>
                  <button
                    type="button"
                    className="small-button"
                    disabled={busyId === pm.id}
                    onClick={() =>
                      void handleConfirmPendingMemory(pm.id, pm.topic)
                    }
                  >
                    {busyId === pm.id ? "确认中…" : "一键确认生效"}
                  </button>
                </div>
              ))}
              {board.dueReviews.slice(0, 3).map((dr) => (
                <div
                  key={dr.kpId}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "10px",
                    background: "rgba(245, 158, 11, 0.08)",
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                  }}
                >
                  <div>
                    <strong>{dr.title}</strong>（半衰期 {dr.halfLifeDays} 天 ·{" "}
                    {dr.decayed ? "已到期需复习" : "即将到期"}）
                  </div>
                  <a
                    href={dr.reviewHref}
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "var(--accent, #0f766e)",
                    }}
                  >
                    3 分钟复习 →
                  </a>
                </div>
              ))}
              {board.effectiveExplanations.slice(0, 2).map((ex) => (
                <div
                  key={ex.id}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "10px",
                    background: "rgba(15, 118, 110, 0.06)",
                  }}
                >
                  <strong>[有效讲法偏好] {ex.topic}</strong>：{ex.body}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
