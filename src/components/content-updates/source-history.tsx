"use client";
import { useState } from "react";
type Excerpt = {
  id: string;
  heading: string;
  text: string;
  truncated: boolean;
};
type Versions = {
  title: string;
  available: boolean;
  status: string;
  previous?: { version: string; at: string } | null;
  current?: { version: string; at: string };
  addedCount?: number;
  removedCount?: number;
  orderChanged?: boolean;
  added?: Excerpt[];
  removed?: Excerpt[];
  warnings?: string[];
  affected?: {
    lesson_id: string;
    title: string;
    changed: boolean;
    versionBound: boolean;
  }[];
};
export function SourceHistory({
  sourceId,
  userId,
}: {
  sourceId: string;
  userId: string;
}) {
  const [data, setData] = useState<Versions | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/content-updates?source=${sourceId}`, {
          headers: { "X-Learning-User": userId },
          cache: "no-store",
          signal: AbortSignal.timeout(20000),
        }),
        v = await r.json();
      if (!r.ok) throw Error(v.message || "读取未完成。");
      setData(v);
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取未完成。");
    } finally {
      setLoading(false);
    }
  }
  return (
    <details
      className="updates-history"
      onToggle={(e) => {
        if (e.currentTarget.open) void load();
      }}
    >
      <summary>查看正文版本与影响</summary>
      {loading && <p>正在读取版本…</p>}
      {error && <p role="status">{error}</p>}
      {data &&
        !loading &&
        (data.available ? (
          <div>
            {data.orderChanged && (
              <p>
                正文块种类没有增删，但顺序或重复次数发生变化；请核对相关章节。
              </p>
            )}
            <p>
              {data.previous
                ? "当前保存版本与此前保存版本对照"
                : "首次取得这份正文，没有前版可比较"}
              。新增 {data.addedCount} 块，移除 {data.removedCount} 块。
            </p>
            <p>
              正文版本 {data.current?.version.slice(0, 12)}
              {data.previous ? ` ← ${data.previous.version.slice(0, 12)}` : ""}
            </p>
            {data.warnings?.map((w) => (
              <p key={w}>{w}</p>
            ))}
            <p>
              以下最多展示各20个变化块的摘录；改写以移除与新增分别展示。它们是原文变化，尚未作为新教材发布。
            </p>
            {(
              [
                ["新增", data.added],
                ["移除", data.removed],
              ] as const
            ).map(([label, items]) => (
              <div key={label}>
                {items?.map((b) => (
                  <details key={b.id}>
                    <summary>
                      {label} · {b.heading}
                    </summary>
                    <p className="updates-evidence">
                      {b.text}
                      {b.truncated ? "\n（此处为摘录）" : ""}
                    </p>
                  </details>
                ))}
              </div>
            ))}
            <h3>受影响的已发布专题</h3>
            {data.affected?.length ? (
              data.affected.map((p) => (
                <p key={p.lesson_id}>
                  <a href={`/learn/topics/${p.lesson_id}`}>{p.title}</a> ·{" "}
                  {!p.versionBound
                    ? p.changed
                      ? "既有教材引用的来源有变化，需要复核"
                      : "既有教材引用；尚未绑定本次取得的正文版本"
                    : p.changed
                      ? "依据已有新版本，讲解待修订"
                      : "使用当前依据"}
                </p>
              ))
            ) : (
              <p>目前没有引用这一来源的已发布专题。</p>
            )}
          </div>
        ) : (
          <p>还没有取得可用正文；保留失败状态，不生成虚假版本差异。</p>
        ))}
    </details>
  );
}
