"use client";
import { useEffect, useState } from "react";

const collectedEvent = "learning:lesson-collected";

export function CollectLesson({
  lessonId,
  collectedId,
}: {
  lessonId: string;
  collectedId: string | null;
}) {
  const [id, setId] = useState(collectedId),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  // Several entry points on one page (side panel, end of article) share one state.
  useEffect(() => {
    const sync = (e: Event) => {
      const detail = (e as CustomEvent<{ lessonId: string; id: string }>).detail;
      if (detail?.lessonId === lessonId) setId(detail.id);
    };
    window.addEventListener(collectedEvent, sync);
    return () => window.removeEventListener(collectedEvent, sync);
  }, [lessonId]);
  if (id)
    return (
      <a className="collect-lesson is-done" href={`/knowledge/${id}`}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 3h10v14l-5-3.4L5 17z" />
        </svg>
        已在我的知识 · 写笔记
      </a>
    );
  async function collect() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/knowledge/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lessonId }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(data?.message || "没有收进，请稍后再试。");
      setId(data.id);
      window.dispatchEvent(
        new CustomEvent(collectedEvent, { detail: { lessonId, id: data.id } }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "没有收进，请稍后再试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="collect-lesson-wrap">
      <button
        type="button"
        className="collect-lesson"
        onClick={() => void collect()}
        disabled={busy}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 3h10v14l-5-3.4L5 17z" />
        </svg>
        {busy ? "正在收进…" : "收进我的知识"}
      </button>
      {error && (
        <p role="alert" className="collect-lesson-error">
          {error}
        </p>
      )}
    </div>
  );
}
