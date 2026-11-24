"use client";
import { useEffect, useMemo, useState } from "react";
import type { LearnerProfile } from "@/lib/profile-schema";
import {
  MASTERY_BAND_LABELS,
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
    return { masteryList, openLearnerBoard };
  }, [profile]);

  const [serverView, setServerView] = useState<LearningLayerView | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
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
    // 用当前表单实时编辑中的 profile 覆盖目标与每周时长，使修改画像目标/时间后立即反映在看板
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
        setNotice(`已消解卡点「${topic}」，星图「我的状态」与推荐阻塞已同步解除。`);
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
            开放学习者模型（Open Learner Model · D66 双层画像与 CoALA 记忆闭环）
          </p>
          <h2 style={{ margin: 0, fontSize: "20px", lineHeight: 1.35 }}>
            自报起点 vs 实证掌握度与阶梯半衰期看板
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
          <a
            href="/memory"
            style={{
              fontSize: "13px",
              fontWeight: 600,
              color: "var(--accent, #0f766e)",
              textDecoration: "none",
            }}
          >
            打开学习记忆台账 →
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
            站内实证：已接触{" "}
            <strong>{board.selfReportVsEmpirical.empiricalActiveCount}</strong>{" "}
            项 / 能独立完成{" "}
            <strong>
              {board.selfReportVsEmpirical.empiricalIndependentCount}
            </strong>{" "}
            项（最高半衰期{" "}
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
              暂无待确认假设或过半衰期需复习的知识点。随着练习巩固，你的知识点半衰期会按{" "}
              <code>14 天 → 30 天 → 60 天</code> 阶梯拉长。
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
                    <strong>[待确认] {pm.topic}</strong>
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
