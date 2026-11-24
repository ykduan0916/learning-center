"use client";
import { useEffect, useRef, useState } from "react";
import {
  commandSchema,
  type MemoryCommand,
  type MemoryOperation,
  type MemoryResult,
} from "@/lib/memory/schema";
import { authClient } from "../auth-form";
export function useMemoryWrite(
  userId: string,
  onSaved: (r: MemoryResult, op: MemoryOperation) => void,
  deletedIds: string[],
) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [expired, setExpired] = useState(false),
    [pending, setPending] = useState<MemoryCommand | null>(null);
  const current = useRef<MemoryCommand | null>(null),
    running = useRef(false),
    success = useRef(onSaved);
  success.current = onSaved;
  const key = `learning-memory:pending:${userId}`;
  function remember(command: MemoryCommand | null) {
    current.current = command;
    setPending(command);
    try {
      if (command) localStorage.setItem(key, JSON.stringify(command));
      else localStorage.removeItem(key);
    } catch {
      setError("本机草稿缓存不可用，请下载草稿；尚未收到服务端保存确认。");
    }
  }
  useEffect(() => {
    try {
      const p = commandSchema.safeParse(
        JSON.parse(localStorage.getItem(key) ?? "null"),
      );
      if (p.success) {
        const op = p.data.operation;
        if (
          (op.type === "save" && deletedIds.includes(op.data.id)) ||
          (op.type === "import" &&
            op.package.records.some((r) => deletedIds.includes(r.id)))
        ) {
          localStorage.removeItem(key);
          setError("上次待提交内容包含已删除记忆，旧请求已清除。");
          return;
        }
        current.current = p.data;
        setPending(p.data);
        setError("上一次保存尚未确认。请重试同一次请求，确认结果后再继续。");
      }
    } catch {}
  }, [key]);
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key !== `learning-memory:changed:${userId}`) return;
      try {
        const v = JSON.parse(e.newValue ?? "{}");
        const op = current.current?.operation;
        if (
          v.deleted &&
          op &&
          ((op.type === "save" && op.data.id === v.id) ||
            (op.type === "import" &&
              op.package.records.some((m) => m.id === v.id)))
        ) {
          remember(null);
          setError("待提交内容包含已删除记忆，旧请求已清除。");
        }
      } catch {}
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [userId]);
  async function send() {
    if (running.current || !current.current) return;
    const item = current.current;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      // Also protects a stale open tab after another tab switches accounts.
      const session = await authClient.getSession();
      if (session.data?.user.id !== userId) {
        setExpired(true);
        setError("请登录原账号后继续保存；未向其他账号提交这份草稿。");
        return;
      }
      const r = await fetch(
          item.operation.type === "import"
            ? "/api/memory/import"
            : "/api/memory",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Learning-User": userId,
            },
            body: JSON.stringify(item),
          },
        ),
        v = await r.json();
      if (!r.ok) {
        setError(v.message || "保存未完成，请保留草稿后重试。");
        if (r.status === 401) setExpired(true);
        else if (r.status < 500) remember(null);
        return;
      }
      remember(null);
      setExpired(false);
      success.current(v, item.operation);
    } catch {
      setError("连接中断，保存结果尚未确认。请重试同一次保存，草稿仍保留。");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function execute(operation: MemoryOperation) {
    if (running.current || current.current) {
      setError("上次保存尚未确认，请先重试。");
      return;
    }
    remember({ requestId: crypto.randomUUID(), operation });
    void send();
  }
  async function resume() {
    try {
      const s = await authClient.getSession();
      if (s.data?.user.id !== userId) {
        setError("账号不同，请登录原账号；草稿未被提交。");
        return;
      }
      setExpired(false);
      if (current.current) await send();
      else setError("");
    } catch {
      setError("暂时无法核对账号，草稿仍保留。");
    }
  }
  return {
    busy,
    error,
    setError,
    expired,
    setExpired,
    pending,
    execute,
    retry: send,
    resume,
  };
}
