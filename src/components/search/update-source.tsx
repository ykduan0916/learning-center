"use client";
import { useEffect, useRef, useState } from "react";
import type { SearchState } from "@/lib/search/schema";
export function UpdateSearchSource({
  userId,
  documentKey,
  disabled = false,
}: {
  userId: string;
  documentKey: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const stopped = useRef(false);
  useEffect(
    () => () => {
      stopped.current = true;
    },
    [],
  );
  async function update() {
    stopped.current = false;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/search", {
        cache: "no-store",
        headers: { "X-Learning-User": userId },
      });
      const s = (await response.json()) as SearchState & { message?: string };
      if (!response.ok) throw Error(s.message || "无法读取检索状态。");
      if (
        !s.documents.some(
          (d) =>
            (d.key === documentKey || d.parent === documentKey) && d.allowed,
        )
      ) {
        setMessage("这条资料尚未开启云端检索，可到“找回资料”选择范围。");
        return;
      }
      for (let batch = 0; batch < 100 && !stopped.current; batch++) {
        const r = await fetch("/api/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Learning-User": userId,
          },
          body: JSON.stringify({
            action: "refresh",
            revision: s.revision,
            fingerprint: s.indexFingerprint,
            key: documentKey,
          }),
        });
        const v = await r.json();
        if (!r.ok) throw Error(v.message);
        if (!v.remaining) {
          setMessage("当前已保存版本已更新到检索。");
          break;
        }
        setMessage(`正在更新，还剩 ${v.remaining} 个片段…`);
      }
    } catch (e) {
      setMessage((e as Error).message + " 原资料保存不受影响。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <span
      style={{
        display: "inline-flex",
        flexWrap: "wrap",
        gap: 10,
        alignItems: "center",
      }}
    >
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => void update()}
      >
        {busy ? "更新检索中…" : "完成编辑，更新检索"}
      </button>
      {busy && (
        <button
          type="button"
          onClick={() => {
            stopped.current = true;
            setMessage("当前请求结束后停止，不再发送后续片段。");
          }}
        >
          停止更新
        </button>
      )}
      {message && (
        <small
          role="status"
          style={{ flexBasis: "100%", maxWidth: 430, overflowWrap: "anywhere" }}
        >
          {message}
        </small>
      )}
    </span>
  );
}
