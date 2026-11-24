"use client";
import { useEffect, useRef, useState } from "react";
import type { LearningDetail, LearningDraft } from "@/lib/learning/schema";
import type { TutorContext, TutorRequest } from "@/lib/tutor/context";
import {
  intentLabels,
  type TutorCatalog,
  type TutorPreview,
  type TutorRecord,
  type TutorStatus,
} from "@/lib/tutor/types";
import { authClient } from "../../auth-form";

export type Input = {
  intent: TutorRequest["intent"];
  question: string;
  attach: boolean;
  attempt: string;
  selection?: TutorRequest["selection"];
};
const empty: Input = {
  intent: "explain",
  question: "",
  attach: false,
  attempt: "",
};
const errors: Record<string, string> = {
  INVALID_ANSWER:
    "回答的格式或引用没有通过核对，未保存为成功回答。可以修改问题后重新发送。",
  INCOMPLETE_ANSWER: "回答没有完整生成，未展示截断内容。可以稍后重新发送。",
  MODEL_TIMEOUT: "模型等待超时，未自动重试。输入仍保留。",
  REVISION_CONFLICT:
    "等待期间学习记录发生变化，本次回答未写入。请读取最新学习记录后重新核对。",
  SESSION_ARCHIVED: "等待期间学习记录已归档，本次回答未写入。已有问答仍保留。",
  TEST_CLOUD_DISABLED: "隔离测试环境未启用真实模型；没有读取真实凭证。",
  TUTOR_UNAVAILABLE: "调用或保存未完成，未展示未保存回答；输入仍保留。",
};

export type TutorPanelProps = {
  detail: LearningDetail;
  draft: LearningDraft;
  stage: LearningDraft["stage"];
  userId: string;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: (savedRevision: number) => Promise<void>;
  onConflict: () => void;
};
export function useTutor({
  detail,
  draft,
  stage,
  userId,
  disabled,
  onBusy,
  onSaved,
  onConflict,
}: TutorPanelProps) {
  const [open, setOpen] = useState(false),
    [input, setInput] = useState<Input>(empty),
    [ready, setReady] = useState(false),
    [catalog, setCatalog] = useState<TutorCatalog | null>(null),
    [preview, setPreview] = useState<TutorPreview | null>(null),
    [sourceIds, setSourceIds] = useState<string[]>([]),
    [sourceId, setSourceId] = useState(""),
    [busy, setBusy] = useState(false),
    [job, setJob] = useState<TutorStatus | null>(null),
    [unknown, setUnknown] = useState(false),
    [error, setError] = useState(""),
    [expired, setExpired] = useState(false),
    [shown, setShown] = useState<{
      record: TutorRecord;
      context: TutorContext;
    } | null>(null),
    [history, setHistory] = useState<TutorRecord[]>([]),
    [nextOffset, setNextOffset] = useState<number | null>(null);
  const active = useRef<string | null>(null),
    sendGeneration = useRef(0),
    run = useRef(false),
    alive = useRef(true),
    selection = useRef<HTMLTextAreaElement>(null),
    container = useRef<HTMLDetailsElement>(null),
    loadedVersion = useRef(""),
    received = useRef<string | null>(null),
    savedCallback = useRef(onSaved),
    conflictCallback = useRef(onConflict),
    inputRef = useRef(input);
  savedCallback.current = onSaved;
  conflictCallback.current = onConflict;
  inputRef.current = input;
  const base = `/api/learning/${detail.id}/tutor`,
    key = `learning-tutor:${userId}:${detail.id}`,
    pending = unknown || job?.state === "pending",
    locked = busy || pending,
    body: TutorRequest = {
      snapshotHash: detail.snapshotHash,
      stage,
      intent: input.intent,
      question: input.question,
      sourceIds,
      ...(input.attach && input.attempt.trim()
        ? { attachedAttempt: input.attempt }
        : {}),
      ...(input.selection ? { selection: input.selection } : {}),
    },
    fingerprint = JSON.stringify({ revision: detail.revision, body });
  const previewFor = useRef("");
  const validPreview = preview && previewFor.current === fingerprint;
  async function api(path = "", data?: unknown) {
    const response = await fetch(base + path, {
      method: data ? "POST" : "GET",
      headers: {
        "X-Learning-User": userId,
        ...(data ? { "Content-Type": "application/json" } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(
        data &&
          typeof data === "object" &&
          "type" in data &&
          data.type === "send"
          ? 100000
          : 12000,
      ),
    });
    const value = await response.json();
    if (!response.ok) {
      if (response.status === 401) setExpired(true);
      if (["REVISION_CONFLICT", "SESSION_ARCHIVED"].includes(value.code))
        conflictCallback.current();
      throw Object.assign(
        Error(value.message ?? "暂时无法读取，请保留输入后重试。"),
        { status: response.status, code: value.code },
      );
    }
    return value;
  }
  function change(next: Input) {
    setInput(next);
    setPreview(null);
    setError("");
  }
  function cacheRequest(id: string | null) {
    active.current = id;
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({ input: inputRef.current, requestId: id }),
      );
    } catch {
      setError("本机缓存不可用，可先下载本次输入保留。");
    }
  }
  useEffect(() => {
    alive.current = true;
    try {
      const value = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (
        value?.input &&
        Object.keys(intentLabels).includes(value.input.intent) &&
        typeof value.input.question === "string" &&
        typeof value.input.attempt === "string"
      )
        setInput(value.input);
      if (typeof value?.requestId === "string") {
        active.current = value.requestId;
        setUnknown(true);
        setOpen(true);
      }
    } catch {}
    setReady(true);
    return () => {
      alive.current = false;
    };
  }, [key]);
  useEffect(() => {
    if (ready) cacheRequest(active.current);
  }, [input, ready]);
  useEffect(() => {
    onBusy(!!pending);
    return () => onBusy(false);
  }, [pending, onBusy]);
  useEffect(() => {
    if (!pending) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [pending]);
  async function loadHistory(offset = 0) {
    const h = await api(`?mode=history&offset=${offset}`);
    if (!alive.current) return;
    setHistory((old) => (offset ? [...old, ...h.records] : h.records));
    setNextOffset(h.nextOffset);
  }
  useEffect(() => {
    if (!open) return;
    let keep = true;
    void Promise.all([
      api(`?mode=catalog&stage=${stage}`),
      api("?mode=history"),
    ])
      .then(([c, h]) => {
        if (!keep) return;
        setCatalog(c);
        if (c.pendingRequest && !active.current) {
          cacheRequest(c.pendingRequest.id);
          setJob(c.pendingRequest);
        }
        setHistory(h.records);
        setNextOffset(h.nextOffset);
        const version = `${stage}:${detail.revision}`;
        if (loadedVersion.current !== version) {
          setSourceIds(c.defaultSourceIds);
          setSourceId(
            c.sources.find((s: { kind: string }) => s.kind === "lesson")?.id ??
              "task",
          );
          setPreview(null);
          loadedVersion.current = version;
        }
      })
      .catch((e) => {
        if (keep) setError(e.message);
      });
    return () => {
      keep = false;
    };
  }, [open, stage, detail.revision]);
  useEffect(() => {
    setPreview(null);
    setInput((old) => ({ ...old, selection: undefined }));
  }, [stage]);
  async function applyStatus(value: TutorStatus) {
    if (!alive.current || active.current !== value.id) return;
    setJob(value);
    setUnknown(false);
    if (value.state === "pending") return;
    cacheRequest(null);
    if (value.state === "succeeded" && value.record) {
      const saved = await api(`?mode=record&requestId=${value.id}`);
      if (!alive.current) return;
      setShown(saved);
      setPreview(null);
      setError("");
      if (received.current !== value.id) {
        received.current = value.id;
        await savedCallback.current(value.record.revision);
      }
      await loadHistory();
      requestAnimationFrame(() =>
        container.current
          ?.querySelector<HTMLElement>(".tutor-answer")
          ?.focus({ preventScroll: true }),
      );
    } else {
      if (["REVISION_CONFLICT", "SESSION_ARCHIVED"].includes(value.code ?? ""))
        conflictCallback.current();
      setError(
        value.state === "cancelled"
          ? "已取消这次请求，回答不会再保存；已送达服务商的输入无法撤回。"
          : value.state === "expired"
            ? "这次请求已过等待期限，未自动重新调用。可保留输入并重新核对发送。"
            : (errors[value.code ?? ""] ??
              "这次辅导未完成，输入仍保留；没有自动重试或切换模型。"),
      );
    }
  }
  async function check() {
    if (!active.current) return;
    try {
      await applyStatus(await api(`?mode=request&requestId=${active.current}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (!ready || !pending || expired) return;
    if (!run.current) void check();
    const timer = setInterval(() => void check(), 3000);
    return () => clearInterval(timer);
  }, [ready, pending, expired]);
  async function prepare() {
    if (run.current || disabled || detail.archived) return;
    run.current = true;
    setBusy(true);
    setError("");
    const stamp = fingerprint;
    try {
      const value = await api("", {
        type: "preview",
        revision: detail.revision,
        input: body,
      });
      previewFor.current = stamp;
      setPreview(value);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      run.current = false;
      setBusy(false);
    }
  }
  async function send() {
    if (run.current || !validPreview || disabled || detail.archived) return;
    run.current = true;
    const generation = ++sendGeneration.current;
    setBusy(true);
    setError("");
    const id = crypto.randomUUID();
    cacheRequest(id);
    setUnknown(true);
    setShown(null);
    try {
      await applyStatus(
        await api("", {
          type: "send",
          requestId: id,
          revision: detail.revision,
          input: body,
          packetHash: preview.context.packetHash,
        }),
      );
    } catch (e) {
      if (generation !== sendGeneration.current) return;
      const status = (e as { status?: number }).status;
      if (status && status >= 400 && status < 500) {
        cacheRequest(null);
        setUnknown(false);
        setJob(null);
      }
      setError(
        `${(e as Error).message}${status && status < 500 ? "" : " 可查询或取消原请求；不会自动再次调用模型。"}`,
      );
    } finally {
      if (generation === sendGeneration.current) {
        run.current = false;
        setBusy(false);
      }
    }
  }
  async function cancel() {
    if (!active.current) return;
    try {
      await applyStatus(
        await api("", { type: "cancel", requestId: active.current }),
      );
      sendGeneration.current++;
      run.current = false;
      setBusy(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function resume() {
    const session = await authClient.getSession();
    if (session.data?.user.id !== userId) {
      setError("请使用原账号登录，当前输入没有交给其他账号。");
      return;
    }
    setExpired(false);
    setError("");
    if (active.current) await check();
  }
  const activeSource = catalog?.sources.find((s) => s.id === sourceId);
  return {
    open,
    setOpen,
    input,
    change,
    ready,
    catalog,
    preview,
    sourceIds,
    setSourceIds,
    sourceId,
    setSourceId,
    setPreview,
    busy,
    job,
    pending,
    locked,
    error,
    setError,
    expired,
    shown,
    setShown,
    history,
    nextOffset,
    active,
    inputRef,
    selection,
    container,
    validPreview,
    activeSource,
    prepare,
    send,
    cancel,
    check,
    resume,
    api,
    loadHistory,
  };
}
