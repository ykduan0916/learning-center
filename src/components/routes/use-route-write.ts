"use client";
import { useEffect, useRef, useState } from "react";
import {
  routeCommandSchema,
  type RouteCommand,
  type RouteOperation,
  type RouteResult,
} from "@/lib/routes/schema";
import { authClient } from "../auth-form";
export function useRouteWrite(
  userId: string,
  onSaved: (r: RouteResult, op: RouteOperation) => Promise<void>,
) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [expired, setExpired] = useState(false),
    [pending, setPending] = useState<RouteCommand | null>(null);
  const current = useRef<RouteCommand | null>(null),
    running = useRef(false),
    saved = useRef(onSaved);
  saved.current = onSaved;
  const key = `learning-route:pending:${userId}`;
  function remember(c: RouteCommand | null) {
    current.current = c;
    setPending(c);
    try {
      if (c) sessionStorage.setItem(key, JSON.stringify(c));
      else sessionStorage.removeItem(key);
    } catch {
      setError("本机草稿缓存不可用，请下载草稿。");
    }
  }
  useEffect(() => {
    try {
      const p = routeCommandSchema.safeParse(
        JSON.parse(sessionStorage.getItem(key) ?? "null"),
      );
      if (p.success) {
        current.current = p.data;
        setPending(p.data);
        setError("上次保存结果尚未确认，请先重试同一次请求。");
      }
    } catch {}
  }, [key]);
  async function send() {
    if (running.current || !current.current) return;
    const item = current.current;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const session = await authClient.getSession();
      if (session.data?.user.id !== userId) {
        setExpired(true);
        setError("请登录原账号后继续，草稿仍保留。");
        return;
      }
      const r = await fetch(
          item.operation.type === "import"
            ? "/api/routes/import"
            : "/api/routes",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Learning-User": userId,
            },
            body: JSON.stringify(item),
            signal: AbortSignal.timeout(12000),
          },
        ),
        v = await r.json();
      // A deletion signal can invalidate an in-flight request after the server
      // committed it. Its late response must not repopulate a deleted draft.
      if (current.current?.requestId !== item.requestId) return;
      if (!r.ok) {
        setError(v.message || "保存未完成，草稿仍保留。");
        if (r.status === 401) setExpired(true);
        else if (r.status < 500) remember(null);
        return;
      }
      remember(null);
      setExpired(false);
      await saved.current(v, item.operation);
    } catch {
      if (current.current?.requestId !== item.requestId) return;
      setError("连接中断，保存结果尚未确认；请重试原请求，草稿仍保留。");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function execute(operation: RouteOperation) {
    if (running.current || current.current) return;
    remember({ requestId: crypto.randomUUID(), operation });
    void send();
  }
  async function resume() {
    try {
      const s = await authClient.getSession();
      if (s.data?.user.id !== userId) {
        setError("账号不同，请登录原账号。");
        return;
      }
      setExpired(false);
      if (current.current) await send();
      else setError("");
    } catch {
      setError("暂时无法核对账号。");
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
    clearPending: () => remember(null),
  };
}
