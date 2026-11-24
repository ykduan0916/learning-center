"use client";
import { useEffect, useRef, useState } from "react";
import {
  environmentIds,
  experimentOutputSchema,
  experimentPayloadSchema,
  type ExperimentDataset,
  type ExperimentPayload,
} from "@/lib/experiment/schema";
export function useExperiment({
  userId,
  sessionId,
  dataset,
  runtimeOrigin,
  disabled,
}: {
  userId: string;
  sessionId: string;
  dataset: ExperimentDataset;
  runtimeOrigin: string;
  disabled: boolean;
}) {
  const key = `experiment-pending:${userId}:${sessionId}`;
  const [pending, setPending] = useState<ExperimentPayload | null>(null),
    [phase, setPhase] = useState("等待运行"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const frame = useRef<HTMLIFrameElement | null>(null),
    execution = useRef<{
      id: string;
      language: "sql" | "python";
      code: string;
      started: number;
      computing: boolean;
    } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]),
    pendingRef = useRef(pending);
  pendingRef.current = pending;
  const remember = (value: ExperimentPayload | null) => {
    pendingRef.current = value;
    setPending(value);
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch {
      setError("本机运行缓存不可用，请下载结果保留。账号保存仍需单独操作。");
    }
  };
  const cleanup = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    frame.current?.remove();
    frame.current = null;
    execution.current = null;
    setBusy(false);
  };
  const finish = (
    status: ExperimentPayload["status"],
    output: ExperimentPayload["output"],
    message: string,
  ) => {
    const current = execution.current;
    if (!current) return;
    const report: ExperimentPayload = {
      executionId: current.id,
      language: current.language,
      environmentId: environmentIds[current.language],
      code: current.code,
      datasetHash: dataset.sha256,
      status,
      output,
      message,
      elapsedMs: Math.min(
        60000,
        Math.max(0, performance.now() - current.started),
      ),
    };
    cleanup();
    remember(report);
    setPhase(
      {
        completed: "运行完成，尚未保存",
        failed: "运行失败，代码已保留",
        stopped: "已停止，代码已保留",
        timed_out: "已超时，代码已保留",
      }[status],
    );
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const parsed = experimentPayloadSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          setPending(parsed.data);
          pendingRef.current = parsed.data;
          setPhase("有一份尚未保存的运行结果");
        } else setError("本机运行缓存格式不完整，账号历史未被更改。");
      }
    } catch {
      setError("暂时无法读取本机运行缓存。");
    }
    return () => {
      const current = execution.current;
      if (current) {
        const report: ExperimentPayload = {
          executionId: current.id,
          language: current.language,
          environmentId: environmentIds[current.language],
          code: current.code,
          datasetHash: dataset.sha256,
          status: "stopped",
          output: null,
          message: "离开计算区，执行环境已停止。",
          elapsedMs: Math.min(60000, performance.now() - current.started),
        };
        try {
          sessionStorage.setItem(key, JSON.stringify(report));
        } catch {}
      }
      timers.current.forEach(clearTimeout);
      frame.current?.remove();
      execution.current = null;
      frame.current = null;
    };
  }, [key, dataset.sha256]);
  useEffect(() => {
    const message = (event: MessageEvent) => {
      if (
        !frame.current ||
        event.origin !== runtimeOrigin ||
        event.source !== frame.current.contentWindow
      )
        return;
      const current = execution.current,
        m = event.data;
      if (!current || !m || typeof m !== "object") return;
      if (m.type === "ready") {
        frame.current.contentWindow!.postMessage(
          {
            type: "run",
            id: current.id,
            language: current.language,
            code: current.code,
            dataset,
          },
          runtimeOrigin,
        );
        return;
      }
      if (m.id !== current.id) return;
      if (m.type === "computing" && !current.computing) {
        current.computing = true;
        setPhase("正在计算…");
        timers.current.push(
          setTimeout(
            () =>
              finishRef.current(
                "timed_out",
                null,
                "计算超过5秒。缩小范围后重试。",
              ),
            5000,
          ),
        );
        return;
      }
      if (m.type === "error") {
        finishRef.current(
          "failed",
          null,
          String(m.error || "运行失败").slice(0, 4000),
        );
        return;
      }
      if (m.type === "result") {
        const parsed = experimentOutputSchema.safeParse(m.result);
        if (
          !parsed.success ||
          parsed.data.kind !== (current.language === "sql" ? "table" : "text")
        )
          finishRef.current(
            "failed",
            null,
            "运行输出格式或大小超出限制，未作为有效结果保存。",
          );
        else
          finishRef.current(
            "completed",
            parsed.data,
            parsed.data.truncated ? "输出达到限制，已截断。" : "",
          );
      }
    };
    window.addEventListener("message", message);
    return () => window.removeEventListener("message", message);
  }, [dataset, runtimeOrigin]);
  useEffect(() => {
    if (disabled && execution.current)
      finishRef.current("stopped", null, "记录状态已变化，本次执行已停止。");
  }, [disabled]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pendingRef.current || execution.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  function run(language: "sql" | "python", code: string) {
    if (disabled || execution.current) return;
    if (!code.trim() || code.length > 20000) {
      setError("请填写不超过20000字符的代码。");
      return;
    }
    if (
      pendingRef.current &&
      !confirm("新运行会替换这份尚未保存的结果。可先保存或下载；仍要继续吗？")
    )
      return;
    remember(null);
    setError("");
    setBusy(true);
    setPhase("正在准备计算环境…");
    execution.current = {
      id: crypto.randomUUID(),
      language,
      code,
      started: performance.now(),
      computing: false,
    };
    const iframe = document.createElement("iframe");
    iframe.title = "独立计算环境";
    iframe.hidden = true;
    iframe.sandbox.add("allow-scripts", "allow-same-origin");
    iframe.src = runtimeOrigin + "/runner.html";
    frame.current = iframe;
    document.body.append(iframe);
    timers.current.push(
      setTimeout(() => {
        if (execution.current && !execution.current.computing)
          finishRef.current(
            "timed_out",
            null,
            "计算环境准备超过30秒，请检查本机运行服务后重试。",
          );
      }, 30000),
    );
    timers.current.push(
      setTimeout(
        () => finishRef.current("timed_out", null, "本次运行超过总时限。"),
        35000,
      ),
    );
  }
  return {
    pending,
    busy,
    phase,
    error,
    run,
    stop: () => finish("stopped", null, "你停止了本次运行。"),
    markSaved: () => {
      remember(null);
      setPhase("这次运行已保存到账号");
    },
  };
}
