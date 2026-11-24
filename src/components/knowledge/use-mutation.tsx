"use client";
import { useRef, useState } from "react";
import type {
  Command,
  MutationResult,
  Operation,
} from "@/lib/knowledge/schema";
import { AuthForm, authClient } from "../auth-form";

type Success = (result: MutationResult, operation: Operation) => void;
export function useKnowledgeMutation(userId: string) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [expired, setExpired] = useState(false),
    [uncertain, setUncertain] = useState(false);
  const active = useRef(false),
    pending = useRef<{ command: Command; success: Success } | null>(null);
  async function send(): Promise<boolean> {
    if (active.current || !pending.current) return false;
    active.current = true;
    setBusy(true);
    setError("");
    const item = pending.current;
    try {
      const response = await fetch(
        item.command.operation.type === "import"
          ? "/api/knowledge/import"
          : "/api/knowledge",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.command),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        setError(result.message || "保存未完成，请保留草稿后重试。");
        if (response.status === 401) setExpired(true);
        if (response.status >= 500) setUncertain(true);
        else if (response.status !== 401) {
          pending.current = null;
          setUncertain(false);
        }
        return false;
      }
      pending.current = null;
      setUncertain(false);
      setExpired(false);
      item.success(result, item.command.operation);
      return true;
    } catch {
      setUncertain(true);
      setError("连接中断，草稿仍在。请重试同一次保存，确认结果后再继续。");
      return false;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  function execute(operation: Operation, success: Success) {
    if (active.current) return Promise.resolve(false);
    if (pending.current) {
      setError("上次保存结果尚未确认，请先重试保存。");
      return Promise.resolve(false);
    }
    pending.current = {
      command: { requestId: crypto.randomUUID(), operation },
      success,
    };
    return send();
  }
  async function resume() {
    try {
      const session = await authClient.getSession();
      if (session.data?.user.id !== userId) {
        setError(
          "登录的账号不同，未提交原账号的草稿。请先保留草稿并登录原账号。",
        );
        return;
      }
      setExpired(false);
      setError("");
      await send();
    } catch {
      setError("暂时无法核对账号，草稿仍保留。");
    }
  }
  function reset() {
    if (active.current) return;
    pending.current = null;
    setError("");
    setUncertain(false);
    setExpired(false);
  }
  return {
    busy,
    error,
    setError,
    expired,
    setExpired,
    uncertain,
    execute,
    retry: send,
    resume,
    reset,
  };
}
export type KnowledgeMutation = ReturnType<typeof useKnowledgeMutation>;
export function downloadJson(data: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function MutationFeedback({
  mutation: m,
  onDraft,
  onReload,
}: {
  mutation: KnowledgeMutation;
  onDraft?: () => void;
  onReload?: () => void;
}) {
  return (
    <>
      {m.error && (
        <div className="knowledge-notice error" role="alert">
          <p>{m.error}</p>
          <div className="knowledge-actions">
            {m.uncertain && !m.expired && (
              <button disabled={m.busy} onClick={() => void m.retry()}>
                重试保存
              </button>
            )}
            {onDraft && <button onClick={onDraft}>下载当前草稿</button>}
            {onReload && (
              <button disabled={m.busy} onClick={onReload}>
                读取已保存版本
              </button>
            )}
          </div>
        </div>
      )}
      {m.expired && (
        <div className="knowledge-notice">
          <p>登录已失效。请登录原账号，当前内容会保留。</p>
          <AuthForm onSuccess={() => void m.resume()} />
        </div>
      )}
    </>
  );
}
