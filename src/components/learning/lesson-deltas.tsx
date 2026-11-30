import type { DeltaPatchRow } from "@/lib/content-pipeline/incremental";

const KIND_LABELS: Record<DeltaPatchRow["change_kind"], string> = {
  new_research: "高引前沿论文",
  new_release: "里程碑版本",
  standard_update: "标准协议演进",
  policy_shift: "监管/央行研究",
  correction: "口径修订",
};

export function LessonDeltas({ deltas }: { deltas: DeltaPatchRow[] }) {
  if (!deltas.length) return null;
  return (
    <section
      className="lesson-deltas-panel"
      aria-label="权威来源前沿演进"
      data-testid="lesson-deltas-panel"
    >
      <div className="lesson-deltas-head">
        <div>
          <h2>权威来源前沿演进（已认证来源 · {deltas.length}）</h2>
          <p>
            经典底稿保持稳定，以下高信号进展来自已认证的权威持续源并经双闸门过滤（摘要由模型提炼，请对照原文核验）。
          </p>
        </div>
        <a href="/updates">前往知识更新自主核验与收录 →</a>
      </div>
      <div className="lesson-deltas-list">
        {deltas.map((d) => (
          <article key={d.id} className="lesson-delta-card">
            <div className="lesson-delta-meta">
              <span className={`lesson-delta-tier is-${d.authority_tier.toLowerCase()}`}>
                {d.authority_tier}
              </span>
              <span className="lesson-delta-kind">
                {KIND_LABELS[d.change_kind] || d.change_kind}
              </span>
              <span className="lesson-delta-pub">{d.source_publisher}</span>
              {d.user_decision === "adopted" && (
                <span className="lesson-delta-kind">
                  {d.user_note_id ? "已收进我的知识 ✓" : "我已采纳 ✓"}
                </span>
              )}
              {d.published_at && (
                <time dateTime={d.published_at}>
                  {d.published_at.slice(0, 10)}
                </time>
              )}
            </div>
            <h3>
              <a href={d.source_url} target="_blank" rel="noreferrer">
                {d.title} ↗
              </a>
            </h3>
            {d.key_changes.length > 0 && (
              <ul>
                {d.key_changes.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            )}
            {d.prior_delta && (
              <p className="lesson-delta-diff">
                <strong>与既有基线差异：</strong>
                {d.prior_delta}
              </p>
            )}
            {d.study_takeaway && (
              <p className="lesson-delta-takeaway">
                <strong>学习建议：</strong>
                {d.study_takeaway}
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
