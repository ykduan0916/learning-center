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
          `已触发「${label}」主动提取强化（bumpAccess）：accessCount + 1、闲置期 idle_days 归零，有效半衰期 τ_eff 已动态延展。`,
        );
      }
    } catch {
      setNotice("当前网络不可用，提取强化未完成。");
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
      aria-label="双轨认知记忆与版本演化探索台"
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
            双轨认知记忆架构（D66 · 教学脚手架感知五态消解 + WorkingFact ↔ Experience 互链 + 联合动力学）
          </p>
          <h2 style={{ margin: 0, fontSize: "18px" }}>
            认知演化时间轴、可复用解题经验卡库与提取强化面板
          </h2>
        </div>

        <div
          className="ui-segmented"
          role="group"
          aria-label="切换双轨记忆视图"
          style={{ display: "inline-flex", flexWrap: "wrap", gap: "6px" }}
        >
          <button
            type="button"
            data-testid="hy-tab-evolution"
            className={`ui-segmented-item${tab === "evolution" ? " is-active" : ""}`}
            aria-pressed={tab === "evolution"}
            onClick={() => setTab("evolution")}
          >
            1. EVOLVE / SUPERSEDE 演化链（{hy.evolutionChains.length}）
          </button>
          <button
            type="button"
            data-testid="hy-tab-experience"
            className={`ui-segmented-item${tab === "experience" ? " is-active" : ""}`}
            aria-pressed={tab === "experience"}
            onClick={() => setTab("experience")}
          >
            2. 可复用解题经验卡 Experience（{hy.experiences.length}）
          </button>
          <button
            type="button"
            data-testid="hy-tab-dynamics"
            className={`ui-segmented-item${tab === "dynamics" ? " is-active" : ""}`}
            aria-pressed={tab === "dynamics"}
            onClick={() => setTab("dynamics")}
          >
            3. Tiered-HLR × 提取强化动力学（{hy.dynamicsScores.length}）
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
              尚未生成版本演化链。在上方记录一条卡点或在课程学习页捕获候选记忆后，这里将完整展示从 SHADOW → ACTIVE → ASSISTED_PROGRESS（借力提示）→ SUPERSEDED（无提示独立攻克）的演化轨迹。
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
                    [{chain.domain}] {chain.kpTitle}（硬锚点 Subject:{" "}
                    <code>{chain.subject}</code>）
                  </strong>
                  <span
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "var(--accent, #0f766e)",
                    }}
                  >
                    当前链末端状态：{chain.currentStatusLabel}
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
                            （supersedes 取代旧节点：
                            <code>{node.supersedes.join(", ")}</code>）
                          </span>
                        )}
                        {node.supersededBy && (
                          <span
                            style={{
                              marginLeft: "6px",
                              color: "var(--muted, #64748b)",
                            }}
                          >
                            （已被后继节点 <code>{node.supersededBy}</code> 取代）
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
                          元认知推断注解（不混入检索向量）：{node.speculate}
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
              尚未提炼出可复用解题经验卡（Experience）。当你脱离提示独立攻克某个知识点或消解历史卡点后，系统会自动提炼带多检索键（search_keys）与适用边界（boundary_envs）的经验卡。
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
                    提取强化 {exp.accessCount} 次
                  </span>
                </div>
                <p style={{ margin: "0 0 6px" }}>
                  <strong>任务锚点（task）：</strong>
                  {exp.task}
                </p>
                <p style={{ margin: "0 0 6px" }}>
                  <strong>可复用解法（solution）：</strong>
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
                  <strong>适用前提与反例边界（boundary_envs）：</strong>
                  {exp.boundaryEnvs}
                </p>
                <div style={{ fontSize: "11.5px", color: "var(--muted, #64748b)" }}>
                  多路检索键（search_keys）：{exp.searchKeys.join(" · ")}
                  <br />
                  源事实互链（source_fact_ids）：<code>{exp.sourceFactIds.join(", ")}</code>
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
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
            gap: "12px",
          }}
        >
          {hy.dynamicsScores.slice(0, 8).map((dyn) => (
            <article
              key={dyn.targetId}
              data-testid={`hy-dynamics-card-${dyn.targetId}`}
              style={{
                padding: "12px 14px",
                borderRadius: "12px",
                border: "1px solid var(--line, rgba(15, 23, 42, 0.08))",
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
                <code>{dyn.targetId}</code>
                <span
                  style={{
                    fontWeight: 600,
                    color: dyn.exemptFromDecay
                      ? "#1d4ed8"
                      : "var(--accent, #0f766e)",
                  }}
                >
                  {dyn.exemptFromDecay
                    ? "L6/L0 分层豁免衰减 (Strength = 1.0)"
                    : `保持率 ${dyn.retentionPercent}% · 强度 ${dyn.strength}`}
                </span>
              </div>
              <p style={{ margin: "0 0 8px", color: "var(--ink-soft, #334155)" }}>
                基准半衰期 τ_base = <strong>{dyn.baseHalfLifeDays} 天</strong> →
                提取强化后有效半衰期 τ_eff ={" "}
                <strong>{dyn.effectiveHalfLifeDays} 天</strong>（已提取{" "}
                <strong>{dyn.accessCount}</strong> 次 · 闲置 {dyn.idleDays} 天）
              </p>
              {!dyn.exemptFromDecay && (
                <button
                  type="button"
                  className="small-button"
                  disabled={busyId === dyn.targetId}
                  onClick={() =>
                    void handleBumpAccess(dyn.targetId, dyn.targetId)
                  }
                >
                  {busyId === dyn.targetId
                    ? "强化中…"
                    : "模拟主动提取复盘 (bumpAccess +1)"}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
