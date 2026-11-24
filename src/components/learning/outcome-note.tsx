"use client";
import { useEffect, useRef, useState } from "react";
import type { DomainRecord, NodeData } from "@/lib/knowledge/schema";
import {
  learningNoteCommandSchema,
  type LearningNoteCommand,
} from "@/lib/learning/note-schema";
import { stageNames, stages, type LearningDetail } from "@/lib/learning/schema";
import { KnowledgeDialog } from "../knowledge/dialog";
import { KnowledgeMarkdown } from "../knowledge/markdown";
import { AuthForm } from "../auth-form";
import { formatTime } from "./shared";

export function OutcomeNote({
  detail: d,
  userId,
  disabled,
}: {
  detail: LearningDetail;
  userId: string;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false),
    [domains, setDomains] = useState<DomainRecord[] | null>(null),
    [domainId, setDomainId] = useState(""),
    [title, setTitle] = useState(`${d.title} · 学习笔记`.slice(0, 160)),
    [selected, setSelected] = useState<string[]>([]),
    [preview, setPreview] = useState<NodeData | null>(null),
    [command, setCommand] = useState<LearningNoteCommand | null>(null),
    [pending, setPending] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [expired, setExpired] = useState(false),
    [created, setCreated] = useState("");
  const active = useRef(false),
    retry = useRef<null | (() => Promise<void>)>(null),
    previewHeading = useRef<HTMLHeadingElement>(null),
    savedHeading = useRef<HTMLHeadingElement>(null);
  const key = `learning-note-write:${userId}:${d.id}`;
  const choices = [
    ...d.submissionsList.map((s) => ({
      key: `submission:${s.id}`,
      kind: "submission" as const,
      id: s.id,
      label: `${stageNames[stages.indexOf(s.stage)]}原答`,
      time: s.createdAt,
      description: "保留原文和提交时的帮助记录",
    })),
    ...d.runs.map((r) => ({
      key: `calculation:${r.id}`,
      kind: "calculation" as const,
      id: r.id,
      label: "固定参数计算",
      time: r.createdAt,
      description: `${r.result.parameters.window === "training" ? "训练窗口" : "验证窗口"}，费用${r.result.parameters.fee}、滑点${r.result.parameters.slippage} bps`,
    })),
    ...d.codeRuns.map((r) => ({
      key: `code:${r.id}`,
      kind: "code" as const,
      id: r.id,
      label: `${r.report.language.toUpperCase()}运行记录`,
      time: r.createdAt,
      description: "浏览器报告，包含代码与已保存输出",
    })),
  ];
  useEffect(() => {
    try {
      const cached = learningNoteCommandSchema.safeParse(
        JSON.parse(sessionStorage.getItem(key) ?? "null"),
      );
      if (cached.success) {
        setCommand(cached.data);
        setPending(true);
        setTitle(cached.data.title);
        setDomainId(cached.data.domainId);
        setSelected(cached.data.items.map((i) => `${i.kind}:${i.id}`));
        setError("上次创建结果尚未确认，请重试原请求。");
      }
    } catch {
      setError("暂时无法读取本机重试记录，请保留本页。");
    }
  }, [key]);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (pending || busy) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [pending, busy]);
  useEffect(() => {
    if (preview) previewHeading.current?.focus();
  }, [preview]);
  useEffect(() => {
    if (created) savedHeading.current?.focus();
  }, [created]);
  async function loadDomains() {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    retry.current = loadDomains;
    try {
      const r = await fetch(`/api/learning/${d.id}/note`, {
          headers: { "X-Learning-User": userId },
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        }),
        v = await r.json();
      if (!r.ok) {
        if (r.status === 401) setExpired(true);
        setError(v.message || "领域暂时无法读取，请重试。");
        return;
      }
      setDomains(v.domains);
      setExpired(false);
      retry.current = null;
    } catch {
      setError("连接中断或读取超时，请重试读取领域。当前选择仍保留。");
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  async function send(mode: "preview" | "create", c: LearningNoteCommand) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    retry.current = () => send(mode, c);
    let sent = false;
    try {
      if (mode === "create") {
        // Keep exactly this request across uncertain responses and page reloads.
        sessionStorage.setItem(key, JSON.stringify(c));
        setPending(true);
      }
      sent = true;
      const r = await fetch(`/api/learning/${d.id}/note`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Learning-User": userId,
          },
          body: JSON.stringify({ mode, command: c }),
          signal: AbortSignal.timeout(12000),
        }),
        v = await r.json();
      if (!r.ok) {
        if (r.status === 401) setExpired(true);
        else if (r.status < 500) {
          retry.current = null;
          if (mode === "create") {
            try {
              sessionStorage.removeItem(key);
            } catch {}
            setPending(false);
            setCommand(null);
            setPreview(null);
          }
        }
        setError(v.message || "这次操作尚未完成，请保留选择后重试。");
        return;
      }
      setExpired(false);
      retry.current = null;
      if (mode === "preview") {
        setCommand(c);
        setPreview(v.node);
      } else {
        setCreated(v.id);
        setPending(false);
        try {
          sessionStorage.removeItem(key);
        } catch {}
      }
    } catch {
      setError(
        !sent
          ? "本机重试记录无法保存，未提交创建请求。请保留本页后重试。"
          : mode === "create"
            ? "连接中断或请求超时，创建结果尚未确认。请重试原请求，不会重复创建。"
            : "连接中断或读取超时，未创建笔记。当前选择保留，请重试读取。",
      );
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  function prepare() {
    const c = {
      requestId: crypto.randomUUID(),
      nodeId: crypto.randomUUID(),
      noteId: crypto.randomUUID(),
      domainId,
      title,
      formatVersion: 1 as const,
      items: choices
        .filter((i) => selected.includes(i.key))
        .map((i) => ({
          kind: i.kind,
          id: i.id,
          sourceId: crypto.randomUUID(),
        })),
    };
    const parsed = learningNoteCommandSchema.safeParse(c);
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message || "请检查标题、领域和成果选择。",
      );
      return;
    }
    void send("preview", parsed.data);
  }
  const fieldsLocked = busy || pending;
  return (
    <section className="learn-note-entry">
      <div>
        <h3>把这次的判断留成笔记</h3>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setOpen(true);
          if (!pending && choices.length > 0) void loadDomains();
        }}
      >
        {pending ? "继续确认笔记保存" : "整理为独立笔记"}
      </button>
      {open && (
        <KnowledgeDialog
          title="整理为独立笔记"
          className={
            preview && !created && !error && !expired
              ? "learn-note-dialog-preview"
              : ""
          }
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <div className="learn-note-composer" aria-busy={busy}>
            {error && (
              <div className="learn-error" role="alert">
                <p>{error}</p>
                {!expired &&
                  (pending && command ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void send("create", command)}
                    >
                      重试原请求
                    </button>
                  ) : retry.current ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void retry.current?.()}
                    >
                      重试读取
                    </button>
                  ) : null)}
              </div>
            )}
            {expired && (
              <AuthForm
                onSuccess={() =>
                  void (pending && command
                    ? send("create", command)
                    : (retry.current?.() ?? loadDomains()))
                }
              />
            )}
            {busy && (
              <p role="status">
                {pending ? "正在确认笔记保存…" : "正在读取并核对…"}
              </p>
            )}
            {created ? (
              <div className="learn-note-success" role="status">
                <h3 tabIndex={-1} ref={savedHeading}>
                  笔记已保存到账号
                </h3>
                <p>
                  这是一份独立副本。编辑笔记不会改动原答；归档学习记录也会保留笔记。
                </p>
                <a
                  href={`/knowledge/${created}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  打开笔记继续编辑
                  <span className="visually-hidden">（新标签页）</span>
                </a>
              </div>
            ) : preview ? (
              <>
                <h3 tabIndex={-1} ref={previewHeading}>
                  确认要保存的内容
                </h3>
                <p>
                  将新建独立笔记。所选来源和版本随笔记保留，未选择的草稿不会复制。
                </p>
                <div
                  className="learn-note-preview"
                  tabIndex={0}
                  role="region"
                  aria-label="独立笔记预览"
                >
                  <KnowledgeMarkdown source={preview.note.body} />
                </div>
                <div className="learn-actions">
                  <button
                    type="button"
                    disabled={fieldsLocked}
                    onClick={() => {
                      setPreview(null);
                      setCommand(null);
                      setError("");
                    }}
                  >
                    返回选择
                  </button>
                  <button
                    className="learn-primary"
                    type="button"
                    disabled={fieldsLocked || expired}
                    onClick={() => command && void send("create", command)}
                  >
                    确认创建独立笔记
                  </button>
                </div>
              </>
            ) : pending ? (
              <p>
                保留了上次创建请求。核对原账号后重试，已有结果不会重复创建。
              </p>
            ) : (
              <>
                {!choices.length ? (
                  <p className="learn-empty">
                    还没有可以整理的成果。先记录一次作答或运行；草稿不会自动作为原答。
                  </p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      prepare();
                    }}
                  >
                    <label
                      className="learn-field"
                      htmlFor="learning-note-title"
                    >
                      <span>笔记标题</span>
                      <input
                        id="learning-note-title"
                        name="noteTitle"
                        autoComplete="off"
                        required
                        maxLength={160}
                        value={title}
                        disabled={fieldsLocked}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </label>
                    <label
                      className="learn-field"
                      htmlFor="learning-note-domain"
                    >
                      <span>放入哪个领域</span>
                      <select
                        id="learning-note-domain"
                        name="noteDomain"
                        required
                        value={domainId}
                        disabled={fieldsLocked}
                        onChange={(e) => setDomainId(e.target.value)}
                      >
                        <option value="">选择自己的领域</option>
                        {domains?.map((domain) => (
                          <option key={domain.id} value={domain.id}>
                            {domain.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    {domains?.length === 0 && (
                      <p>
                        还没有自定义领域。
                        <a
                          href="/knowledge"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          先创建领域（新标签页）
                        </a>
                        ，回来刷新即可。
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={fieldsLocked}
                      onClick={() => void loadDomains()}
                    >
                      刷新领域
                    </button>
                    <fieldset
                      className="learn-note-choices"
                      disabled={fieldsLocked}
                    >
                      <legend>选择成果（最多12项）</legend>
                      {choices.map((i) => (
                        <label key={i.key}>
                          <input
                            type="checkbox"
                            name="noteEvidence"
                            value={i.key}
                            checked={selected.includes(i.key)}
                            disabled={
                              !selected.includes(i.key) && selected.length >= 12
                            }
                            onChange={(e) =>
                              setSelected(
                                e.target.checked
                                  ? [...selected, i.key]
                                  : selected.filter((x) => x !== i.key),
                              )
                            }
                          />
                          <span>
                            <strong>{i.label}</strong>
                            <small>
                              {formatTime(i.time)} · {i.description}
                            </small>
                          </span>
                        </label>
                      ))}
                    </fieldset>
                    <p className="learn-muted">
                      已选{selected.length}
                      项。单篇笔记最多5万字符，超过时会提示减少选择。
                    </p>
                    <button
                      className="learn-primary"
                      type="submit"
                      disabled={fieldsLocked || expired || !domains?.length}
                    >
                      预览笔记
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </KnowledgeDialog>
      )}
    </section>
  );
}
