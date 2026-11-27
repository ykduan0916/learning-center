"use client";
import { useEffect, useState } from "react";
import type { LearningLayerView } from "@/lib/learning-layer";

type ExplorerTab = "evolution" | "experience" | "dynamics";

export function HyCognitiveExplorer() {
  const [view, setView] = useState<LearningLayerView | null>(null);
  const [tab, setTab] = useState<ExplorerTab>("evolution");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/learning-layer")
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as LearningLayerView;
        if (active) setView(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleBumpAccess(targetId: string, label: string) {
    setBusyId(targetId);
    setNotice("");
    try {
      const res = await fetch("/api/learning-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "bump_memory_access",
          targetId,
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setView(next);
        setNotice(
          `已记录「${label}」的一次主动复习，记忆巩固周期已同步延长。`,
        );
      }
    } catch {
      setNotice("当前网络不可用，复习记录未完成。");
    } finally {
      setBusyId(null);
    }
  }

  const hy = view?.hyCognitiveSystem;
  if (!hy) return null;

  return (
    <section
      className="hy-cognitive-explorer"
      data-testid="hy-cognitive-explorer"
      aria-label="学习成长轨迹与解题方法库"
      style={{
        marginTop: "24px",
        padding: "18px",
        borderRadius: "16px",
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
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          marginBottom: "14px",
        }}
      >
        <div>
          <p
            style={{
              margin: "0 0 4px",
              fontSize: "12px",
              fontWeight: 600,
              color: "var(--accent, #0f766e)",
            }}
          >
            学习成长轨迹与解题方法库
          </p>
          <h2 style={{ margin: 0, fontSize: "18px" }}>
            卡点攻克时间轴、可复用解题方法与复习巩固状态
          </h2>
        </div>

        <div
          className="ui-segmented"
          role="group"
          aria-label="切换学习成长视图"
          style={{ display: "inline-flex", flexWrap: "wrap", gap: "6px" }}
        >
          <button
            type="button"
            data-testid="hy-tab-evolution"
            className={`ui-segmented-item${tab === "evolution" ? " is-active" : ""}`}
            aria-pressed={tab === "evolution"}
            onClick={() => setTab("evolution")}
          >
            1. 卡点攻克时间轴（{hy.evolutionChains.length}）
          </button>
          <button
            type="button"
            data-testid="hy-tab-experience"
            className={`ui-segmented-item${tab === "experience" ? " is-active" : ""}`}
            aria-pressed={tab === "experience"}
            onClick={() => setTab("experience")}
          >
            2. 可复用解题方法卡（{hy.experiences.length}）
          </button>
          <button
            type="button"
            data-testid="hy-tab-dynamics"
            className={`ui-segmented-item${tab === "dynamics" ? " is-active" : ""}`}
            aria-pressed={tab === "dynamics"}
            onClick={() => setTab("dynamics")}
          >
            3. 记忆巩固与复习状态（{hy.dynamicsScores.length}）
          </button>
        </div>
      </div>

      {notice && (
        <p
          data-testid="hy-explorer-notice"
          style={{
            margin: "0 0 12px",
            padding: "8px 12px",
            borderRadius: "10px",
            background: "rgba(15, 118, 110, 0.08)",
            fontSize: "12.5px",
          }}
        >
          {notice}
        </p>
      )}

      {tab === "evolution" && (
        <div
          data-testid="hy-panel-evolution"
          style={{ display: "flex", flexDirection: "column", gap: "12px" }}
        >
          {hy.evolutionChains.length === 0 ? (
            <p style={{ margin: 0, fontSize: "13px", color: "var(--muted, #64748b)" }}>
              还没有卡点攻克记录。当你在学习中记下问题并逐步通过提示练习、最终独立完成后，这里会记录你从遇到卡点到彻底掌握的完整过程。
            </p>
          ) : (
            hy.evolutionChains.slice(0, 8).map((chain) => (
              <article
                key={chain.kpId}
                data-testid={`hy-evolution-chain-${chain.kpId}`}
                style={{
                  padding: "12px 14px",
                  borderRadius: "12px",
                  border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
                  background: "var(--surface-soft, rgba(248, 250, 252, 0.8))",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    gap: "8px",
                    marginBottom: "8px",
                  }}
                >
                  <strong>
                    [{chain.domain}] {chain.kpTitle}
                  </strong>
                  <span
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "var(--accent, #0f766e)",
                    }}
                  >
                    最新进展：{chain.currentStatusLabel}
                  </span>
                </div>
                <ol
                  style={{
                    margin: 0,
                    paddingLeft: "18px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                    fontSize: "12.5px",
                  }}
                >
                  {chain.nodes.map((node) => (
                    <li key={node.nodeId}>
                      <div>
                        <strong>[{node.statusLabel}]</strong> {node.content}
                        {node.supersedes.length > 0 && (
                          <span
                            style={{
                              marginLeft: "6px",
                              color: "var(--accent, #0f766e)",
                            }}
                          >
                            （已接替此前的卡点记录）
                          </span>
                        )}
                        {node.supersededBy && (
                          <span
                            style={{
                              marginLeft: "6px",
                              color: "var(--muted, #64748b)",
                            }}
                          >
                            （后续已通过独立练习攻克）
                          </span>
                        )}
                      </div>
                      {node.speculate && (
                        <small
                          style={{
                            display: "block",
                            color: "var(--muted, #64748b)",
                          }}
                        >
                          补充说明：{node.speculate}
                        </small>
                      )}
                    </li>
                  ))}
                </ol>
              </article>
            ))
          )}
        </div>
      )}

      {tab === "experience" && (
        <div
          data-testid="hy-panel-experience"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
            gap: "12px",
          }}
        >
          {hy.experiences.length === 0 ? (
            <p style={{ margin: 0, fontSize: "13px", color: "var(--muted, #64748b)" }}>
              尚未生成可复用解题方法卡。当你不看提示独立攻克某个知识点或解决历史卡点后，系统会自动为你整理对应的标准解法与适用边界。
            </p>
          ) : (
            hy.experiences.map((exp) => (
              <article
                key={exp.experienceId}
                data-testid={`hy-experience-card-${exp.kpId}`}
                style={{
                  padding: "12px 14px",
                  borderRadius: "12px",
                  border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
                  background: "var(--surface-soft, rgba(248, 250, 252, 0.8))",
                  fontSize: "12.5px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "6px",
                    marginBottom: "6px",
                  }}
                >
                  <strong>
                    [{exp.domain}] {exp.kpTitle}
                  </strong>
                  <span style={{ color: "var(--accent, #0f766e)", fontWeight: 600 }}>
                    已复习/调用 {exp.accessCount} 次
                  </span>
                </div>
                <p style={{ margin: "0 0 6px" }}>
                  <strong>典型问题场景：</strong>
                  {exp.task}
                </p>
                <p style={{ margin: "0 0 6px" }}>
                  <strong>核心解题方法：</strong>
                  {exp.solution}
                </p>
                <p
                  style={{
                    margin: "0 0 8px",
                    padding: "8px",
                    borderRadius: "8px",
                    background: "rgba(245, 158, 11, 0.08)",
                  }}
                >
                  <strong>适用前提与易错反例：</strong>
                  {exp.boundaryEnvs}
                </p>
                <div style={{ fontSize: "11.5px", color: "var(--muted, #64748b)" }}>
                  相关主题词：{exp.searchKeys.join(" · ")}
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {tab === "dynamics" && (
        <div
          data-testid="hy-panel-dynamics"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
            gap: "14px",
            alignItems: "stretch",
          }}
        >
          {hy.dynamicsScores.slice(0, 8).map((dyn) => (
            <article
              key={dyn.targetId}
              data-testid={`hy-dynamics-card-${dyn.targetId}`}
              style={{
                padding: "16px",
                borderRadius: "12px",
                border: "1px solid var(--line, rgba(15, 23, 42, 0.09))",
                background: "var(--surface, #fff)",
                fontSize: "13px",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <strong style={{ lineHeight: 1.4 }}>
                  {dyn.domainLabel ? `${dyn.domainLabel} · ` : ""}
                  {dyn.title ?? "学习记录"}
                </strong>
                <span
                  style={{
                    flexShrink: 0,
                    whiteSpace: "nowrap",
                    padding: "2px 9px",
                    borderRadius: "999px",
                    fontSize: "11.5px",
                    fontWeight: 600,
                    background: dyn.exemptFromDecay
                      ? "rgba(29, 78, 216, 0.1)"
                      : "var(--accent-soft, rgba(15, 118, 110, 0.1))",
                    color: dyn.exemptFromDecay
                      ? "var(--structure, #1d4ed8)"
                      : "var(--accent, #0f766e)",
                  }}
                >
                  {dyn.exemptFromDecay
                    ? "长期有效"
                    : `保持度 ${dyn.retentionPercent}%`}
                </span>
              </div>
              <p
                style={{
                  margin: 0,
                  color: "var(--ink-soft, #334155)",
                  lineHeight: 1.6,
                  flex: 1,
                }}
              >
                {dyn.exemptFromDecay ? (
                  <>
                    跨领域长期思维习惯，已累计印证{" "}
                    <strong>{dyn.accessCount}</strong> 次，不随时间遗忘。
                  </>
                ) : (
                  <>
                    已复习 <strong>{dyn.accessCount}</strong> 次 · 当前巩固周期{" "}
                    <strong>{dyn.effectiveHalfLifeDays} 天</strong>（基准{" "}
                    {dyn.baseHalfLifeDays} 天，距上次复习 {dyn.idleDays} 天）
                  </>
                )}
              </p>
              {!dyn.exemptFromDecay && (
                <div>
                  <button
                    type="button"
                    className="small-button"
                    disabled={busyId === dyn.targetId}
                    onClick={() =>
                      void handleBumpAccess(
                        dyn.targetId,
                        dyn.title ?? "该知识点",
                      )
                    }
                  >
                    {busyId === dyn.targetId ? "记录中…" : "标记已复习"}
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
