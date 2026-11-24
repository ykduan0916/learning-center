"use client";
import type { Batch } from "@/lib/recommendation/types";
import { feedbackLabels } from "@/lib/recommendation/types";
export function RecommendationHistory({
  items,
  busy,
  onCommand,
}: {
  items: Batch[];
  busy: boolean;
  onCommand: (command: unknown) => Promise<void>;
}) {
  return (
    <div className="rec-history">
      {!items.length && (
        <div className="rec-empty">
          <h2>这一页还没有推荐</h2>
          <p>选几份材料，核对背景后生成第一批建议。归档的记录可以恢复。</p>
        </div>
      )}
      {items.map((b) => (
        <section className="rec-batch" key={b.id}>
          <header>
            <div>
              <time dateTime={b.createdAt}>
                {new Date(b.createdAt).toLocaleString("zh-CN")}
              </time>
              <span>{b.archived ? "已归档" : "已保存到账号"}</span>
            </div>
            <button
              disabled={busy}
              onClick={() =>
                onCommand({
                  action: "archive",
                  id: b.id,
                  revision: b.revision,
                  archived: !b.archived,
                })
              }
            >
              {b.archived ? "恢复这批推荐" : "归档这批推荐"}
            </button>
          </header>
          {b.invalidated ? (
            <div className="rec-empty">
              <h3>依据已变化，需要重新检查</h3>
              <p>
                相关来源被修改、移除或不再有效。这批派生说明已清理；恢复归档也不会恢复旧说明。
              </p>
            </div>
          ) : (
            <>
              {b.answer?.suggestions.map((s, i) => {
                const m = b.materials.find((m) => m.alias === s.materialId);
                const selected = b.feedback.find(
                  (f) => f.key === m?.key,
                )?.reason;
                return (
                  <article className="rec-result" key={s.materialId}>
                    <div className="rec-result-title">
                      <span className="rec-order" aria-hidden="true">
                        {i + 1}
                      </span>
                      <div>
                        <h2>{m?.title || "材料暂不可用"}</h2>
                        <small>{m?.version}</small>
                      </div>
                      {m && (
                        <a
                          href={m.href}
                          target={
                            m.href.startsWith("https:") ? "_blank" : undefined
                          }
                          rel="noreferrer"
                        >
                          打开材料
                        </a>
                      )}
                    </div>
                    <p className="rec-reason">{s.reason}</p>
                    <div className="rec-action">
                      <h3>这次做什么</h3>
                      <p>{s.action}</p>
                      <h3>留下一份成果</h3>
                      <p>{s.outcome}</p>
                    </div>
                    <details>
                      <summary>推荐依据与使用条件</summary>
                      <p>{s.limits}</p>
                      {s.quotes.map((q, i) => (
                        <blockquote key={i}>{q.text}</blockquote>
                      ))}
                      <small>
                        引文来自本次发送的材料卡或片段。依据只保留引用和当时版本，完整背景不另存副本。
                      </small>
                    </details>
                    {!b.archived && m && (
                      <div
                        className="rec-feedback"
                        aria-label={`反馈：${m.title}`}
                      >
                        <span>这条建议如何？</span>
                        {Object.entries(feedbackLabels).map(([key, label]) => (
                          <button
                            key={key}
                            aria-pressed={selected === key}
                            disabled={busy}
                            onClick={() =>
                              onCommand({
                                action: "feedback",
                                id: b.id,
                                revision: b.revision,
                                key: m.key,
                                reason: selected === key ? null : key,
                              })
                            }
                          >
                            {label}
                          </button>
                        ))}
                        {selected && <small>已记录</small>}
                      </div>
                    )}
                    {b.archived && selected && (
                      <p>当时反馈：{feedbackLabels[selected]}</p>
                    )}
                  </article>
                );
              })}
              {!!b.answer?.gaps.length && (
                <aside className="rec-gaps">
                  <h3>还缺什么</h3>
                  <ul>
                    {b.answer.gaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </aside>
              )}
            </>
          )}
          <details className="rec-reference-details">
            <summary>查看来源版本记录</summary>
            <p>
              这里只保留引用及版本摘要，不保存整份画像或记忆。背景变化后无法逐字重放原输入。
            </p>
            <ul>
              {b.references.map((r) => (
                <li key={r.alias}>
                  <span>
                    {r.alias} ·{" "}
                    {b.materials.find((m) => m.alias === r.alias)?.title ||
                      "背景引用"}
                  </span>
                  <code>{r.version.slice(0, 16)}</code>
                </li>
              ))}
            </ul>
          </details>
        </section>
      ))}
    </div>
  );
}
