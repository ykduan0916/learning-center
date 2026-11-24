"use client";
import { useEffect, useRef, useState } from "react";
import {
  learningCommandSchema,
  type LearningCommand,
  type LearningOperation,
  type LearningResult,
} from "@/lib/learning/schema";
import { authClient } from "../auth-form";
export function useLearningWrite(
  userId: string,
  scope: string,
  onSaved: (result: LearningResult, op: LearningOperation) => Promise<void>,
) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [expired, setExpired] = useState(false),
    [pending, setPending] = useState<LearningCommand | null>(null);
  const item = useRef<LearningCommand | null>(null),
    running = useRef(false),
    callback = useRef(onSaved);
  callback.current = onSaved;
  const key = `learning-write:${userId}:${scope}`;
  function remember(command: LearningCommand | null) {
    item.current = command;
    setPending(command);
    try {
      if (command) sessionStorage.setItem(key, JSON.stringify(command));
      else sessionStorage.removeItem(key);
    } catch {
      setError("本机草稿缓存不可用，请下载草稿保留。");
    }
  }
  useEffect(() => {
    try {
      const p = learningCommandSchema.safeParse(
        JSON.parse(sessionStorage.getItem(key) ?? "null"),
      );
      if (p.success) {
        item.current = p.data;
        setPending(p.data);
        setError("上次请求结果尚未确认，请重试原请求。");
      }
    } catch {}
  }, [key]);
  async function send() {
    if (running.current || !item.current) return;
    const command = item.current;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const session = await authClient.getSession();
      if (session.data?.user.id !== userId) {
        setExpired(true);
        setError("登录已失效，请登录原账号继续。草稿仍保留。");
        return;
      }
      const response = await fetch("/api/learning", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Learning-User": userId,
          },
          body: JSON.stringify(command),
          signal: AbortSignal.timeout(12000),
        }),
        value = await response.json();
      if (item.current?.requestId !== command.requestId) return;
      if (!response.ok) {
        setError(value.message || "保存未完成，草稿仍保留。");
        if (response.status === 401) setExpired(true);
        else if (response.status < 500) remember(null);
        return;
      }
      remember(null);
      setExpired(false);
      await callback.current(value, command.operation);
    } catch {
      if (item.current?.requestId === command.requestId)
        setError("连接中断，结果尚未确认；请重试原请求，草稿仍保留。");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function execute(operation: LearningOperation) {
    if (running.current || item.current) return;
    remember({ requestId: crypto.randomUUID(), operation });
    void send();
  }
  async function resume() {
    const session = await authClient.getSession();
    if (session.data?.user.id !== userId) {
      setError("请使用原账号登录。");
      return;
    }
    setExpired(false);
    if (item.current) await send();
    else setError("");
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
    invalidate: () => remember(null),
  };
}
