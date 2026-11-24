"use client";
import { useState, useEffect, useRef, type RefObject } from "react";
import type { Catalog, Preview, Status } from "@/lib/recommendation/types";
import { feedbackLabels } from "@/lib/recommendation/types";
import { RecommendationHistory } from "./history";
function SelectionPreview({
  preview,
  onClose,
  onSend,
  onExclude,
  returnFocus,
}: {
  preview: Preview;
  onClose: () => void;
  onSend: () => void;
  onExclude: (key: string) => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      requestAnimationFrame(() => returnFocus.current?.focus());
    };
  }, [returnFocus]);
  return (
    <dialog
      className="rec-dialog"
      ref={ref}
      aria-labelledby="rec-preview-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="rec-preview-title">此次发送内容</h2>
        <button aria-label="关闭预览" onClick={onClose}>
          ×
        </button>
      </header>
      <p>
        点击下方按钮后，这些文字会交给百炼云端 AI。你可以排除内容，再重新预览。
      </p>
      <div className="rec-packet">
        {preview.context.packet.items.map((item) => (
          <section key={item.id}>
            <div>
              <h3>{item.title}</h3>
              {item.role !== "goal" && (
                <button
                  onClick={() =>
                    onExclude(
                      preview.context.references.find(
                        (r) => r.alias === item.id,
                      )!.key,
                    )
                  }
                >
                  排除
                </button>
              )}
            </div>
            <pre>{item.text}</pre>
          </section>
        ))}
      </div>
      <footer>
        <p>
          成功建议保存到账号，可归档找回。完整背景只保留来源引用，不另存副本。
        </p>
        <button className="rec-primary" onClick={onSend}>
          确认内容，发送并生成
        </button>
        <button onClick={onClose}>返回选材</button>
      </footer>
    </dialog>
  );
}
export function RecommendationWorkspace({ initial }: { initial: Catalog }) {
  const [state, setState] = useState(initial),
    [selection, setSelection] = useState([initial.defaultGoal]),
    [tab, setTab] = useState<"choose" | "history" | "archive">("choose"),
    [domain, setDomain] = useState("全部"),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [offset, setOffset] = useState(0),
    [preview, setPreview] = useState<Preview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [pending, setPending] = useState<string | null>(
      initial.pending?.id || null,
    );
  const operationSequence = useRef(0),
    previewTrigger = useRef<HTMLButtonElement>(null),
    sequence = useRef(0),
    mounted = useRef(true),
    mutating = useRef(false);
  async function request<T>(data?: unknown, at = offset): Promise<T> {
    const r = await fetch(`/api/recommendation${data ? "" : `?offset=${at}`}`, {
      method: data ? "POST" : "GET",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-Learning-User": initial.userId,
      },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    const v = await r.json();
    if (!r.ok) throw Error(v.message || "暂时无法处理，请保留选择并重试。");
    return v;
  }
  async function reload(at = offset) {
    const next = await request<Catalog>(undefined, at);
    if (!mounted.current) return;
    setState(next);
    setPending(next.pending?.id || null);
    setOffset(at);
    setSelection((old) => {
      const keys = old.filter((k) => next.sources.some((s) => s.key === k));
      return keys.some((k) =>
        next.sources.some((s) => s.key === k && s.role === "goal"),
      )
        ? keys
        : [next.defaultGoal, ...keys];
    });
  }
  useEffect(() => {
    mounted.current = true;
    const refresh = () => {
      if (document.visibilityState !== "visible" || mutating.current) return;
      setPreview(null);
      setState((s) => ({ ...s, history: [] }));
      void reload().catch((e) => setError(e.message));
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      mounted.current = false;
      sequence.current++;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []); // Revalidate after another tab changes/deletes a source.
  const goals = state.sources.filter((s) => s.role === "goal"),
    goal = selection.find((k) => goals.some((g) => g.key === k));
  const background = state.sources.filter(
    (s) =>
      ["foundation", "time", "memory"].includes(s.role) &&
      (goal !== "goal:explore" || s.role === "time"),
  );
  const materials = state.sources
    .filter((s) => s.role === "material")
    .map((s) => ({
      ...s,
      feedback: s.feedbackByGoal?.[goal || state.defaultGoal],
    }));
  const domains = ["全部", ...new Set(materials.map((s) => s.domain))];
  const selectedMaterials = materials.filter((s) => selection.includes(s.key));
  const filtered = materials
    .filter(
      (s) =>
        (domain === "全部" || domain === "已选"
          ? domain !== "已选" || selection.includes(s.key)
          : s.domain === domain) &&
        `${s.title} ${s.text}`.toLowerCase().includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(!!a.feedback && a.feedback !== "no_time") -
        Number(!!b.feedback && b.feedback !== "no_time"),
    );
  const pages = Math.max(1, Math.ceil(filtered.length / 6)),
    shown = filtered.slice(
      Math.min(page, pages - 1) * 6,
      Math.min(page, pages - 1) * 6 + 6,
    );
  function toggle(key: string) {
    setPreview(null);
    setError("");
    setSelection((old) =>
      old.includes(key)
        ? old.filter((k) => k !== key)
        : old.length >= 24
          ? (setError("每次最多24项，请先减少选择。"), old)
          : [...old, key],
    );
  }
  async function act(fn: () => Promise<void>) {
    if (mutating.current) return;
    const operation = ++operationSequence.current;
    mutating.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (operation === operationSequence.current)
        setError((e as Error).message);
    } finally {
      if (operation === operationSequence.current) {
        mutating.current = false;
        if (mounted.current) setBusy(false);
      }
    }
  }
  async function prepare() {
    await act(async () => {
      setPreview(await request<Preview>({ action: "preview", selection }));
    });
  }
  function acceptStatus(s: Status) {
    if (s.state === "succeeded") {
      setNotice(
        s.batch?.invalidated
          ? "依据已变化，请重新选材生成。"
          : "建议已保存到账号。",
      );
      setTab("history");
      setPending(null);
    } else if (s.state === "pending") {
      setPending(s.id);
      setNotice("请求仍在处理中，可稍后查回。");
    } else {
      setPending(null);
      setNotice("");
      setError(
        s.code === "SOURCE_CHANGED"
          ? "来源已变化，旧结果没有保存。请重新预览。"
          : s.state === "cancelled"
            ? "已取消等待，不再保存这次结果。"
            : `这次没有生成可保存的建议（${s.code || s.state}）。可调整选择后重试。`,
      );
    }
  }
  async function send() {
    if (!preview || mutating.current) return;
    const cmd = {
      action: "send",
      requestId: crypto.randomUUID(),
      selection: [...selection],
      packetHash: preview.context.packetHash,
    };
    setPreview(null);
    const seq = ++sequence.current;
    setPending(cmd.requestId);
    setNotice("正在根据选中的材料整理建议…");
    await act(async () => {
      try {
        const s = await request<Status>(cmd);
        if (seq !== sequence.current || !mounted.current) return;
        acceptStatus(s);
        await reload(0);
      } catch (e) {
        if (seq !== sequence.current) return;
        setError("结果尚未确认。先查回这次请求，避免重复发送。");
        throw e;
      }
    });
  }
  async function cancel() {
    if (!pending) return;
    const id = pending;
    sequence.current++;
    mutating.current = false;
    setBusy(false);
    await act(async () => {
      const s = await request<Status>({ action: "cancel", id });
      acceptStatus(s);
      await reload(0);
    });
  }
  async function historyCommand(command: unknown) {
    await act(async () => {
      await request(command);
      await reload();
    });
  }
  return (
    <main id="main" className="rec-main">
      <header className="rec-heading">
        <div>
          <h1>下一步，学点什么</h1>
        </div>
        <a href="/profile">调整学习目标</a>
      </header>
      <div className="rec-tabs" role="group" aria-label="推荐视图">
        {(["choose", "history", "archive"] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {{ choose: "选择材料", history: "我的推荐", archive: "归档" }[t]}
          </button>
        ))}
        <button
          disabled={busy}
          className="rec-reload"
          onClick={() =>
            act(async () => {
              setState((s) => ({ ...s, history: [] }));
              setPreview(null);
              await reload();
            })
          }
        >
          重新载入
        </button>
      </div>
      {error && (
        <div role="alert" className="rec-message rec-error">
          {error}
          <a href="/login">需要时重新登录</a>
        </div>
      )}
      {notice && (
        <p role="status" className="rec-message">
          {notice}
        </p>
      )}
      {pending && (
        <div className="rec-pending">
          <p>这次请求还可以查回。取消等待不会撤回云端已经收到的文字。</p>
          <button
            disabled={busy}
            onClick={() =>
              act(async () => {
                const s = await request<Status>({
                  action: "status",
                  id: pending,
                });
                acceptStatus(s);
                await reload(0);
              })
            }
          >
            查回这次请求
          </button>
          <button onClick={cancel}>取消等待</button>
        </div>
      )}
      {tab === "choose" ? (
        <div className="rec-layout">
          <aside className="rec-context">
            <h2>这次想学什么</h2>
            <label htmlFor="rec-goal">本次目标</label>
            <select
              id="rec-goal"
              value={goal}
              disabled={busy || !!pending}
              onChange={(e) => {
                setPreview(null);
                setSelection((old) => [
                  e.target.value,
                  ...old.filter((k) =>
                    state.sources.some(
                      (s) =>
                        s.key === k &&
                        (s.role === "material" || s.role === "time"),
                    ),
                  ),
                ]);
              }}
            >
              {goals.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.title}
                </option>
              ))}
            </select>
            <p>{goals.find((g) => g.key === goal)?.text}</p>
            <details className="rec-background-options">
              <summary>
                可选背景 · {background.length} 项
                {background.some((s) => selection.includes(s.key))
                  ? "，已选择"
                  : "，尚未选择"}
              </summary>

              {!background.length && (
                <p className="rec-subtle">
                  目前没有这个目标的有效背景，也可以先探索材料。
                </p>
              )}
              {background.map((s) => (
                <div className="rec-background" key={s.key}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selection.includes(s.key)}
                      disabled={busy || !!pending}
                      onChange={() => toggle(s.key)}
                    />
                    {s.title}
                  </label>
                  <details>
                    <summary>查看内容</summary>
                    <p>{s.text}</p>
                  </details>
                </div>
              ))}
              <a href="/memory">管理学习记忆</a>
            </details>
          </aside>
          <section className="rec-shelf" aria-label="材料书架">
            <div className="rec-shelf-top">
              <div>
                <h2>挑几份想用的材料</h2>
              </div>
              <button
                ref={previewTrigger}
                className="rec-primary"
                disabled={busy || !!pending || !selectedMaterials.length}
                onClick={prepare}
              >
                预览 {selectedMaterials.length} 份材料
              </button>
            </div>
            <div className="rec-filters">
              <label>
                领域
                <select
                  value={domain}
                  onChange={(e) => {
                    setDomain(e.target.value);
                    setPage(0);
                  }}
                >
                  {[...domains, "已选"].map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
              <label>
                在材料中找
                <input
                  type="search"
                  value={query}
                  placeholder="试试：本体、估值、销售"
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                  }}
                />
              </label>
            </div>
            <div className="rec-materials">
              {shown.map((s) => (
                <article
                  key={s.key}
                  className={`rec-material ${selection.includes(s.key) ? "is-selected" : ""}`}
                >
                  <div className="rec-material-meta">
                    <span>{s.domain}</span>
                    <span>{s.public ? "公开材料" : "自己的材料"}</span>
                  </div>
                  <h3>{s.title}</h3>
                  <p>{s.text.split("\n")[0]}</p>
                  <small>
                    {s.coverage === "metadata_only"
                      ? "仅核验介绍或登记说明"
                      : s.coverage === "editorial_card"
                        ? "已核验页面的导读卡"
                        : "实际文字或节选"}
                  </small>
                  {s.feedback && (
                    <small className="rec-last-feedback">
                      上次反馈：{feedbackLabels[s.feedback]}；仍可选择
                    </small>
                  )}
                  <details>
                    <summary>阅读起点与条件</summary>
                    <p>{s.text}</p>
                    <small>{s.versionLabel}</small>
                    {s.href && (
                      <a
                        href={s.href}
                        target={
                          s.href.startsWith("https:") ? "_blank" : undefined
                        }
                        rel="noreferrer"
                      >
                        查看来源
                      </a>
                    )}
                  </details>
                  <label className="rec-select">
                    <input
                      type="checkbox"
                      checked={selection.includes(s.key)}
                      disabled={busy || !!pending}
                      onChange={() => toggle(s.key)}
                    />
                    {selection.includes(s.key) ? "已选入本次" : "选入本次推荐"}
                  </label>
                </article>
              ))}
            </div>
            {!shown.length && (
              <div className="rec-empty">
                <h3>还没有找到合适材料</h3>
                <p>
                  可以换个词、查看其他领域，或先把自己的资料加入知识与笔记。
                </p>
                <a href="/knowledge">整理我的资料</a>
              </div>
            )}
            <div className="rec-pagination">
              <span>
                第 {Math.min(page, pages - 1) + 1} / {pages} 页，共{" "}
                {filtered.length} 份
              </span>
              <button disabled={!page} onClick={() => setPage((p) => p - 1)}>
                上一页
              </button>
              <button
                disabled={page >= pages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                下一页
              </button>
            </div>
          </section>
        </div>
      ) : (
        <>
          <RecommendationHistory
            items={state.history.filter(
              (b) => b.archived === (tab === "archive"),
            )}
            busy={busy}
            onCommand={historyCommand}
          />
          <div className="rec-pagination">
            <span>历史第 {offset / 20 + 1} 页</span>
            <button
              disabled={busy || offset === 0}
              onClick={() => act(() => reload(Math.max(0, offset - 20)))}
            >
              上一页记录
            </button>
            <button
              disabled={busy || !state.hasMore}
              onClick={() => act(() => reload(offset + 20))}
            >
              下一页记录
            </button>
          </div>
        </>
      )}
      {preview && (
        <SelectionPreview
          preview={preview}
          onClose={() => setPreview(null)}
          onSend={send}
          onExclude={toggle}
          returnFocus={previewTrigger}
        />
      )}
    </main>
  );
}
