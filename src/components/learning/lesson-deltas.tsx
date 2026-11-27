import type { DeltaPatchRow } from "@/lib/content-pipeline/incremental";

const KIND_LABELS: Record<DeltaPatchRow["change_kind"], string> = {
  new_research: "前沿论文",
  new_release: "版本发布",
  standard_update: "标准演进",
  policy_shift: "监管/央行研究",
  correction: "口径修订",
};

export function LessonDeltas({ deltas }: { deltas: DeltaPatchRow[] }) {
  if (!deltas.length) return null;
  return (
    <section
      className="lesson-deltas-panel"
      aria-label="权威来源近期增量演进"
      data-testid="lesson-deltas-panel"
    >
      <div className="lesson-deltas-head">
        <div>
          <h2>权威来源近期增量演进（已核验 · {deltas.length}）</h2>
          <p>
            经典底稿保持稳定，以下增量动态来自已登记的 S1/S2/S3
            持续权威源并经核验挂载。
          </p>
        </div>
        <a href="/updates">查看全部知识更新 →</a>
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
