"use client";
import { useEffect, useMemo, useState } from "react";
import {
  AI_AGENT_OUTCOME_SLICE,
  COMM_SALES_OUTCOME_SLICE,
  MASTERY_BAND_LABELS,
  OUTCOME_SLICES,
  QUANT_INVEST_OUTCOME_SLICE,
  evaluateOutcomeSliceProgress,
  projectAllKnowledgePointMastery,
  summarizeMasteryDistribution,
  type LearningLayerView,
  type MasteryBand,
  type OutcomeSliceSpec,
  type SessionFactInput,
} from "@/lib/learning-layer";

const BAND_ORDER: MasteryBand[] = [
  "unseen",
  "exposed",
  "assisted",
  "independent",
  "transferable",
];

function shortSliceTabLabel(slice: OutcomeSliceSpec): string {
  if (slice.id === QUANT_INVEST_OUTCOME_SLICE.id) {
    return "切片二：量化与投资研究";
  }
  if (slice.id === COMM_SALES_OUTCOME_SLICE.id) {
    return "切片三：商业沟通与销售需求核验";
  }
  if (slice.id === AI_AGENT_OUTCOME_SLICE.id) {
    return "切片一：AI Agent 与上下文工程";
  }
  const shortTopic = slice.customTopic ?? slice.title.split("：")[0] ?? "专属切片";
  return `我的切片：${shortTopic.length > 14 ? `${shortTopic.slice(0, 14)}…` : shortTopic}`;
}

function mapDomainToSliceId(domainId?: string): string | null {
  if (!domainId) return null;
  if (
    domainId === "quantitative" ||
    domainId === "finance" ||
    domainId === "data-analysis" ||
    domainId === "economics" ||
    domainId === "quant-forecasting" ||
    domainId === "finance-investing" ||
    domainId === "data-analytics" ||
    domainId === "量化与预测" ||
    domainId === "金融与投资研究" ||
    domainId === "数据分析与建模"
  ) {
    return QUANT_INVEST_OUTCOME_SLICE.id;
  }
  if (
    domainId === "sales" ||
    domainId === "communication" ||
    domainId === "product-research" ||
    domainId === "marketing" ||
    domainId === "management" ||
    domainId === "humanities" ||
    domainId === "law" ||
    domainId === "sales-account" ||
    domainId === "structured-communication" ||
    domainId === "marketing-growth" ||
    domainId === "销售与客户经营" ||
    domainId === "表达、写作与批判性阅读" ||
    domainId === "产品与用户研究"
  ) {
    return COMM_SALES_OUTCOME_SLICE.id;
  }
  if (
    domainId === "ai-agents" ||
    domainId === "ontology" ||
    domainId === "software-databases" ||
    domainId === "industrial" ||
    domainId === "research" ||
    domainId === "ontology-semantics" ||
    domainId === "AI 与 Agent" ||
    domainId === "本体与语义建模" ||
    domainId === "软件与数据库"
  ) {
    return AI_AGENT_OUTCOME_SLICE.id;
  }
  return null;
}

export function OutcomeSliceHub({
  surface,
  activeDomain,
  initialSessions = [],
}: {
  surface: "home" | "courses";
  activeDomain?: string;
  initialSessions?: SessionFactInput[];
}) {
  const fallbackMastery = useMemo(
    () =>
      projectAllKnowledgePointMastery({
        sessions: initialSessions,
        memories: [],
        notes: [],
      }),
    [initialSessions],
  );

  const [serverView, setServerView] = useState<LearningLayerView | null>(null);
  const [selectedSliceId, setSelectedSliceId] = useState<string>(
    () => mapDomainToSliceId(activeDomain) ?? AI_AGENT_OUTCOME_SLICE.id,
  );
  const [diagSelections, setDiagSelections] = useState<Record<string, string>>(
    {},
  );
  const [showGenerator, setShowGenerator] = useState(false);
  const [customTopic, setCustomTopic] = useState("");
  const [customOutcome, setCustomOutcome] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [generating, setGenerating] = useState(false);
  const [removingSliceId, setRemovingSliceId] = useState<string | null>(null);
  const [hubNotice, setHubNotice] = useState("");

  useEffect(() => {
    const mapped = mapDomainToSliceId(activeDomain);
    if (mapped) {
      setSelectedSliceId(mapped);
    }
  }, [activeDomain]);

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

  const masteryList = serverView?.masteryList ?? fallbackMastery;
  const masteryByKp = useMemo(
    () => new Map(masteryList.map((m) => [m.kpId, m])),
    [masteryList],
  );
  const dist = useMemo(
    () => summarizeMasteryDistribution(masteryList),
    [masteryList],
  );

  const availableSlices: readonly OutcomeSliceSpec[] = useMemo(
    () =>
      serverView?.allSlices && serverView.allSlices.length > 0
        ? serverView.allSlices
        : OUTCOME_SLICES,
    [serverView?.allSlices],
  );

  const activeSlice = useMemo(
    () =>
      availableSlices.find((s) => s.id === selectedSliceId) ??
      AI_AGENT_OUTCOME_SLICE,
    [availableSlices, selectedSliceId],
  );
  const sliceProgress = useMemo(
    () => evaluateOutcomeSliceProgress(masteryList, activeSlice),
    [masteryList, activeSlice],
  );

  async function handleGenerateCustomSlice(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = customTopic.trim();
    if (trimmed.length < 2) {
      setHubNotice("请填写至少 2 个字的目标学习主题。");
      return;
    }
    setGenerating(true);
    setHubNotice("");
    try {
      const res = await fetch("/api/learning-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "generate_custom_slice",
          topic: trimmed,
          outcome: customOutcome.trim() || undefined,
          externalUrl: customUrl.trim() || undefined,
          domainId: activeDomain,
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        const newest =
          next.customSlices?.[next.customSlices.length - 1] ??
          next.allSlices?.[next.allSlices.length - 1];
        if (newest) {
          setSelectedSliceId(newest.id);
        }
        setCustomTopic("");
        setCustomOutcome("");
        setCustomUrl("");
        setShowGenerator(false);
        setHubNotice(
          `已由 learning-layer-course-engine 按需生成「${trimmed}」专属成果切片（含 3 道诊断题 + 4 步带学），并保存到当前账号。`,
        );
      } else {
        setHubNotice("生成成果切片未成功，请检查输入长度后重试。");
      }
    } catch {
      setHubNotice("当前网络不可用，按需成果切片未保存。");
    } finally {
      setGenerating(false);
    }
  }

  async function handleRemoveCustomSlice(sliceId: string) {
    setRemovingSliceId(sliceId);
    setHubNotice("");
    try {
      const res = await fetch("/api/learning-layer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "remove_custom_slice",
          sliceId,
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as LearningLayerView;
        setServerView(next);
        setSelectedSliceId(AI_AGENT_OUTCOME_SLICE.id);
        setHubNotice("已从当前账号移除该按需生成的成果切片。");
      }
    } catch {
      setHubNotice("移除未成功，请稍后重试。");
    } finally {
      setRemovingSliceId(null);
    }
  }

  return (
    <section
      className={`ll-hub ll-hub-${surface}`}
      aria-label="跨领域成果闭环与五档掌握度总览"
      data-testid="outcome-slice-hub"
      data-lenso-slot="group"
    >
      <div className="ll-hub-top">
        <div className="ll-hub-title-block">
          <p className="ll-eyebrow">
            公开好课学习层总览 · 外部名课章节定位带学 + 站内补课库 + 四类真实成果检验
          </p>
          <h2 className="ll-hub-heading">
            三大旗舰成果闭环与跨课知识点掌握估计
          </h2>
          <p className="ll-hub-desc">
            不重造公开课长文：先做 3 道起点诊断定位缺口，按 30–50 分钟步骤带着问题精读原课程指定章节，卡住时切换站内去模板化补课短讲，最后通过代码/复算/情境量规产出可核查成果。
          </p>
        </div>

        <div
          className="ll-hub-mastery-pills"
          aria-label="跨课可复用知识点五档掌握度统计"
          data-testid="outcome-hub-mastery-summary"
        >
          {BAND_ORDER.map((band) => (
            <div
              key={band}
              className={`ll-hub-band-pill${dist.bandCounts[band] > 0 ? " has-count" : ""}`}
              data-band={band}
            >
              <span className="ll-hub-band-label">
                {MASTERY_BAND_LABELS[band]}
              </span>
              <strong className="ll-hub-band-val">
                {dist.bandCounts[band]}
              </strong>
            </div>
          ))}
        </div>
      </div>

      <div className="ll-hub-toolbar">
        <div
          className="ui-segmented ll-hub-segmented"
          role="group"
          aria-label="选择跨领域旗舰成果切片"
        >
          {availableSlices.map((slice) => {
            const isSelected = slice.id === activeSlice.id;
            return (
              <button
                key={slice.id}
                type="button"
                className={`ui-segmented-item${isSelected ? " is-active" : ""}`}
                aria-pressed={isSelected}
                data-testid={`hub-slice-tab-${slice.id}`}
                onClick={() => setSelectedSliceId(slice.id)}
              >
                {shortSliceTabLabel(slice)}
              </button>
            );
          })}
        </div>

        <div className="ll-hub-status-badges">
          <button
            type="button"
            className="ll-btn-secondary ll-hub-gen-trigger"
            aria-expanded={showGenerator}
            data-testid="hub-open-custom-slice-generator"
            onClick={() => setShowGenerator((v) => !v)}
          >
            {showGenerator ? "收起切片生成器" : "+ 按需生成专属成果切片"}
          </button>
          <span className="ll-badge is-bridge">
            当前进度：{sliceProgress.overallStatusLabel}
          </span>
          {dist.decayedCount > 0 && (
            <span className="ll-badge is-warn">
              到期需复习：{dist.decayedCount} 个知识点
            </span>
          )}
          {dist.activeBlockerCount > 0 && (
            <span className="ll-badge is-warn">
              已登记卡点：{dist.activeBlockerCount} 项
              {dist.resolvableBlockerCount > 0
                ? `（${dist.resolvableBlockerCount} 项已达独立完成可消解）`
                : ""}
            </span>
          )}
          <a
            href="/profile"
            className="ll-btn-ghost"
            style={{ fontSize: "12.5px", textDecoration: "none" }}
          >
            开放学习者画像与记忆看板 →
          </a>
        </div>
      </div>

      {hubNotice && (
        <p className="ll-notice" role="status" data-testid="hub-engine-notice">
          {hubNotice}
        </p>
      )}

      {showGenerator && (
        <form
          className="ll-hub-generator-form"
          data-testid="hub-custom-slice-form"
          onSubmit={(e) => void handleGenerateCustomSlice(e)}
        >
          <div className="ll-hub-gen-head">
            <h4>
              按需生成专属成果切片（<code>learning-layer-course-engine</code>）
            </h4>
            <p>
              输入任意想学的主题、目标产出或公开好课/官方文档链接，引擎将自动匹配先修知识点与站内补课库，生成「3 道起点诊断题 + 4 个 30–50 分钟带学步骤」并保存到你的账号。
            </p>
          </div>
          <div className="ll-hub-gen-fields">
            <label className="ll-hub-gen-field">
              <span>你想攻克的主题或技能（必填）</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={160}
                placeholder="例如：Rust 异步并发与 Tokio 任务取消边界 / 跨境电商独立站漏斗复盘"
                value={customTopic}
                data-testid="hub-custom-slice-topic-input"
                onChange={(e) => setCustomTopic(e.target.value)}
              />
            </label>
            <label className="ll-hub-gen-field">
              <span>期望产出的可核查成果（选填）</span>
              <input
                type="text"
                maxLength={300}
                placeholder="例如：写出一份带超时取消安全校验与反例压测的异步任务方案"
                value={customOutcome}
                data-testid="hub-custom-slice-outcome-input"
                onChange={(e) => setCustomOutcome(e.target.value)}
              />
            </label>
            <label className="ll-hub-gen-field">
              <span>指定外部公开课 / 官方文档 URL（选填，默认自动匹配权威文档）</span>
              <input
                type="text"
                maxLength={400}
                placeholder="https://tokio.rs/tokio/tutorial"
                value={customUrl}
                data-testid="hub-custom-slice-url-input"
                onChange={(e) => setCustomUrl(e.target.value)}
              />
            </label>
          </div>
          <div className="ll-hub-gen-actions">
            <button
              type="submit"
              className="ll-ext-link"
              disabled={generating}
              data-testid="hub-custom-slice-submit"
            >
              {generating ? "正在生成并落库…" : "生成 4 步成果切片并保存到账号"}
            </button>
            <button
              type="button"
              className="ll-btn-ghost"
              onClick={() => setShowGenerator(false)}
            >
              取消
            </button>
          </div>
        </form>
      )}

      <div className="ll-hub-slice-banner">
        <div>
          <div className="ll-hub-banner-tags">
            <span className="ll-hub-domain-tag">{activeSlice.domain}</span>
            {activeSlice.isCustomGenerated && (
              <span
                className="ll-badge is-warn"
                data-testid="hub-custom-slice-audit-badge"
              >
                动态生成 · 待人工复核
              </span>
            )}
          </div>
          <h3 className="ll-hub-slice-title" data-testid="hub-active-slice-title">
            {activeSlice.title}
          </h3>
          <p className="ll-hub-slice-outcome">
            <strong>可核查终局成果：</strong>
            {activeSlice.outcomeEvidenceStatement}
          </p>
        </div>
        <div className="ll-hub-banner-actions">
          <a
            href={`/learn/topics/${sliceProgress.nextRecommendedStep.handsOnTask.unitId}`}
            className="ll-ext-link ll-hub-primary-cta"
            data-testid="hub-recommended-step-cta"
          >
            直达推荐步骤（第 {sliceProgress.nextRecommendedStep.stepNumber} 步）→
          </a>
          {activeSlice.isCustomGenerated && (
            <button
              type="button"
              className="ll-btn-ghost"
              disabled={removingSliceId === activeSlice.id}
              data-testid="hub-remove-custom-slice-btn"
              onClick={() => void handleRemoveCustomSlice(activeSlice.id)}
            >
              移除此按需切片
            </button>
          )}
        </div>
      </div>

      <div
        className="ll-hub-steps-grid"
        role="list"
        aria-label={`${activeSlice.title} 四步定位带学路线`}
      >
        {activeSlice.steps.map((step) => {
          const kpMastery = masteryByKp.get(step.kpId);
          return (
            <div
              key={step.id}
              role="listitem"
              className="ll-hub-step-card"
              data-testid={`hub-step-card-${step.stepNumber}`}
            >
              <div className="ll-rec-meta">
                <span className="ll-role-tag">
                  步骤 {step.stepNumber} · {step.durationMinutes.min}–
                  {step.durationMinutes.max} 分钟
                </span>
                <span
                  className="ll-source-tag"
                  data-mastery-band={kpMastery?.band ?? "unseen"}
                >
                  掌握估计：{kpMastery?.bandLabel ?? "未接触"}
                </span>
              </div>
              <h4 className="ll-hub-step-title">{step.title}</h4>
              <p className="ll-hub-step-guess">{step.guessQuestion}</p>
              <p className="ll-hub-step-Verify">
                <strong>公开主课定位：</strong>
                {step.primaryExternal.title}（{step.primaryExternal.locator}）
              </p>
              <div className="ll-hub-step-actions">
                <a
                  href={step.primaryExternal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ll-btn-ghost"
                >
                  去读外部好课定位 ↗
                </a>
                <a
                  href={`/learn/topics/${step.bridgeLesson.lessonId}`}
                  className="ll-btn-secondary ll-hub-link-pill"
                >
                  补课短讲 →
                </a>
                <a
                  href={`/learn/topics/${step.handsOnTask.unitId}`}
                  className="ll-rec-link"
                >
                  进入动手验证 →
                </a>
              </div>
            </div>
          );
        })}
      </div>

      <details className="ll-details ll-hub-diag-drawer">
        <summary data-testid="hub-diagnostic-summary">
          先做 3 道起点诊断题：测出「{shortSliceTabLabel(activeSlice)}」的先修缺口或直接跳过已会部分
        </summary>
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
                    data-testid={`hub-diag-feedback-${probe.id}`}
                  >
                    <p>{chosenOpt.diagnosis}</p>
                    {chosenOpt.isCorrect ? (
                      <span>
                        诊断通过：该先修边界已清楚，可直接进入上方对应主课步骤。
                      </span>
                    ) : (
                      <a href={`/learn/topics/${probe.ifWrongBridgeLessonId}`}>
                        去做这节补课：{probe.ifWrongBridgeTitle} →
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </details>
    </section>
  );
}
