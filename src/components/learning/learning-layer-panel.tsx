"use client";
import { useEffect, useMemo, useState } from "react";
import {
  AI_AGENT_OUTCOME_SLICE,
  COMM_SALES_OUTCOME_SLICE,
  KNOWLEDGE_AUDIT_CANDIDATES,
  MASTERY_BAND_LABELS,
  OUTCOME_SLICES,
  QUANT_INVEST_OUTCOME_SLICE,
  buildSanitizedProfileSummary,
  findKnowledgePointsForUnit,
  generateInProcessRecommendations,
  getOutcomeSliceForUnit,
  projectAllKnowledgePointMastery,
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
    return {
      masteryList,
      sanitizedSummary,
      inProcessRecommendations,
      autoRecommendEnabled: true,
    };
  }, [unitId, mode]);

  const [serverView, setServerView] = useState<LearningLayerView | null>(null);
  const [busyKpId, setBusyKpId] = useState<string | null>(null);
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
          <small className="ll-disclaimer">{primaryMastery.disclaimer}</small>
        </div>
      )}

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
