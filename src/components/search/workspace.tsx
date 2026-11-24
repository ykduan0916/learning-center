"use client";
import { useEffect, useRef, useState } from "react";
import type {
  SearchState,
  Selection,
  Preview,
  SearchResponse,
  SearchResult,
  SearchKind,
} from "@/lib/search/schema";
const kindNames: Record<SearchKind, string> = {
  note: "知识与笔记",
  source: "收藏来源",
  route: "学习路线",
  outcome: "学习成果",
  unit: "教学单元",
};
function searchClient(userId: string) {
  return async function request<T>(data?: unknown): Promise<T> {
    const r = await fetch(
      "/api/search",
      data
        ? {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Learning-User": userId,
            },
            body: JSON.stringify(data),
          }
        : { cache: "no-store", headers: { "X-Learning-User": userId } },
    );
    const v = await r.json();
    if (!r.ok) throw new Error(v.message || "暂时无法处理，请重试。");
    return v;
  };
}
function toggle(a: string[], id: string) {
  return a.includes(id) ? a.filter((x) => x !== id) : [...a, id];
}
function Results({ items }: { items: SearchResult[] }) {
  return (
    <ul className="search-results">
      {items.map((r) => (
        <li key={r.key}>
          <div className="search-result-meta">
            <span>{kindNames[r.kind]}</span>
            <span>{r.version}</span>
          </div>
          <a className="search-result-title" href={r.href}>
            {r.title}
          </a>
          <p>{r.excerpt || "这条资料目前只有标题。"}</p>
          <small>{r.position}</small>
        </li>
      ))}
    </ul>
  );
}
export function SearchWorkspace({ initial }: { initial: SearchState }) {
  const request = searchClient(initial.userId);
  const [state, setState] = useState(initial),
    [query, setQuery] = useState(""),
    [mode, setMode] = useState<"local" | "cloud">("local"),
    [kind, setKind] = useState<SearchKind | "all">("all"),
    [result, setResult] = useState<SearchResponse | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [scope, setScope] = useState(false),
    [expanded, setExpanded] = useState(false),
    [progress, setProgress] = useState(""),
    [updating, setUpdating] = useState(false);
  const stop = useRef(false),
    searchSequence = useRef(0);
  useEffect(() => {
    const sync = () => {
      const el = document.getElementById("search-query") as HTMLInputElement | null;
      if (el && el.value) {
        setQuery((prev) => (prev ? prev : el.value));
      }
    };
    sync();
    const t = setTimeout(sync, 60);
    document.addEventListener("input", sync, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener("input", sync, true);
      stop.current = true;
      searchSequence.current++;
    };
  }, []);
  const reload = async () => {
    const next = await request<SearchState>();
    setState(next);
    if (!next.selection.queries) setMode("local");
    return next;
  };
  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim() || busy) return;
    setBusy(true);
    setExpanded(false);
    setError("");
    const seq = ++searchSequence.current;
    try {
      const next = await request<SearchResponse>({
        action: "query",
        query,
        mode,
        revision: state.revision,
      });
      if (seq === searchSequence.current) setResult(next);
    } catch (e) {
      setError((e as Error).message);
      setResult(null);
    } finally {
      if (seq === searchSequence.current) setBusy(false);
    }
  }
  async function update() {
    stop.current = false;
    setUpdating(true);
    setError("");
    let total = 0;
    try {
      for (let batch = 0; batch < 100 && !stop.current; batch++) {
        const r = await request<{ processed: number; remaining: number }>({
          action: "refresh",
          revision: state.revision,
          fingerprint: state.indexFingerprint,
        });
        total += r.processed;
        setProgress(
          `已更新 ${total} 个片段${r.remaining ? `，还剩 ${r.remaining} 个` : "，本次更新完成"}`,
        );
        if (!r.remaining) break;
      }
      if (stop.current) setProgress("已停止后续批次，已完成的片段保留。");
      await reload();
    } catch (e) {
      setError((e as Error).message);
      await reload().catch(() => {});
    } finally {
      setUpdating(false);
    }
  }
  const visible = (items: SearchResult[]) =>
    items.filter((r) => kind === "all" || r.kind === kind);
  const selected = state.documents.filter((d) => d.allowed),
    ready = selected.filter((d) => d.indexed).length;
  return (
    <main id="main" className="search-main">
      <div className="search-heading">
        <div>
          <h1>找回资料</h1>
        </div>
        <button
          type="button"
          onClick={() => {
            setError("");
            setScope(true);
          }}
        >
          管理云端范围<span aria-hidden="true"> ↗</span>
        </button>
      </div>
      <form className="search-form" onSubmit={search}>
        <label htmlFor="search-query">搜索自己的资料与教学单元</label>
        <div className="search-input-row">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10" cy="10" r="6.5" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            id="search-query"
            name="query"
            autoComplete="off"
            spellCheck={false}
            type="search"
            value={query}
            maxLength={300}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="例如：回测为什么要扣掉交易成本"
          />
          <button
            type="submit"
            className="search-primary"
            disabled={busy || !query.trim()}
          >
            {busy ? "正在查找…" : "查找"}
          </button>
        </div>
        <div className="search-mode">
          <label>
            <input
              type="checkbox"
              checked={mode === "cloud"}
              disabled={!state.selection.queries}
              onChange={(e) => setMode(e.target.checked ? "cloud" : "local")}
            />
            按意思一起找
          </label>
          <span>
            {mode === "cloud"
              ? "点击查找后，搜索词会发送到百炼北京。"
              : "当前只做本地关键词查找，不发送搜索词。"}
          </span>
          {!state.selection.queries && (
            <button
              type="button"
              className="search-text-button"
              onClick={() => setScope(true)}
            >
              设置云端范围
            </button>
          )}
        </div>
      </form>
      {error && (
        <div className="search-feedback" role="alert">
          {error}
          <button
            type="button"
            onClick={() =>
              void reload()
                .then(() => setError(""))
                .catch((e) => setError(e.message))
            }
          >
            重新读取状态
          </button>
          <a href="/login">重新登录</a>
        </div>
      )}
      <div className="search-layout">
        <aside className="search-sidebar">
          <nav aria-label="结果类型">
            <button
              type="button"
              aria-pressed={kind === "all"}
              onClick={() => setKind("all")}
            >
              全部资料
            </button>
            {(Object.keys(kindNames) as SearchKind[]).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
              >
                {kindNames[k]}
                <small>
                  {
                    state.documents.filter((d) => d.kind === k && !d.archived)
                      .length
                  }
                </small>
              </button>
            ))}
          </nav>
          <div className="search-index-status">
            <strong>云端检索范围</strong>
            {!state.available && (
              <p>云端服务待配置。可以先查找关键词，或核对资料范围。</p>
            )}
            <p>
              {selected.length
                ? `${ready} / ${selected.length} 条资料已更新`
                : "尚未选择资料"}
            </p>
            <small>
              来源、正文与版本仍保存在本机。未更新的资料只参与关键词查找。
            </small>
            {selected.length > 0 && (
              <button
                type="button"
                disabled={updating}
                onClick={() => void update()}
              >
                {updating ? "更新中…" : "更新授权资料"}
              </button>
            )}
            {updating && (
              <button
                type="button"
                onClick={() => {
                  stop.current = true;
                  setProgress("当前请求结束后停止，不再发送下一批。");
                }}
              >
                停止后续更新
              </button>
            )}
            <p role="status">{progress}</p>
          </div>
        </aside>
        <section
          className="search-content"
          aria-label="搜索结果"
          aria-busy={busy}
        >
          {result ? (
            <>
              <div className="search-section-heading">
                <h2>关键词命中</h2>
                <span>最多显示 20 条</span>
              </div>
              {visible(result.results).length ? (
                <>
                  <Results
                    items={visible(result.results).slice(0, expanded ? 20 : 6)}
                  />
                  {visible(result.results).length > 6 && (
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpanded(!expanded)}
                    >
                      {expanded
                        ? "收起关键词结果"
                        : `查看其余 ${visible(result.results).length - 6} 条关键词结果`}
                    </button>
                  )}
                </>
              ) : (
                <p className="search-empty-inline">
                  这个范围没有关键词命中。可以换一个说法，或切换资料类型。
                </p>
              )}
              {result.semantic !== "off" && (
                <section className="search-semantic">
                  <div className="search-section-heading">
                    <h2>意思相近的线索</h2>
                    <span>需要核对原文</span>
                  </div>
                  <p className="search-explanation" role="status">
                    {result.message}
                    {result.pending > 0
                      ? ` 还有 ${result.pending} 条授权资料等待更新。`
                      : ""}
                  </p>
                  {visible(result.suggestions).length ? (
                    <Results items={visible(result.suggestions)} />
                  ) : (
                    <p className="search-empty-inline">
                      暂时没有可展示的语义线索。
                    </p>
                  )}
                </section>
              )}
            </>
          ) : (
            <div className="search-empty">
              <svg viewBox="0 0 260 155" aria-hidden="true">
                <path d="M30 104h200M52 104V45l58-17v76M110 104V28l68 17v59M178 104V45l30-12v71" />
                <path d="m65 51 30-9m-30 23 30-9m30-9 38 10m-38 6 38 10m-38 6 23 6" />
                <circle cx="186" cy="98" r="25" />
                <path d="m205 117 20 20" />
              </svg>
              <h2>从一个还记得的问题开始</h2>

              <div className="search-examples">
                {["回测中的交易成本", "如何判断客户的购买意愿"].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuery(q);
                      document.getElementById("search-query")?.focus();
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
      {scope && (
        <ScopeDialog
          state={state}
          onClose={() => setScope(false)}
          onSaved={(next) => {
            searchSequence.current++;
            setBusy(false);
            setResult(null);
            setState(next);
            if (!next.selection.queries) setMode("local");
            setScope(false);
            setProgress("范围已保存。点击“更新授权资料”建立或补齐索引。");
          }}
        />
      )}
    </main>
  );
}
function ScopeDialog({
  state,
  onClose,
  onSaved,
}: {
  state: SearchState;
  onClose: () => void;
  onSaved: (next: SearchState) => void;
}) {
  const request = searchClient(state.userId);
  const previewText = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    [selection, setSelection] = useState<Selection>(
      structuredClone(state.selection),
    ),
    [preview, setPreview] = useState<Preview | null>(null),
    [inspected, setInspected] = useState<{
      title: string;
      texts: string[];
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    if (inspected && matchMedia("(max-width:760px)").matches)
      previewText.current?.scrollIntoView({ block: "nearest" });
  }, [inspected]);
  function select(next: Selection) {
    setSelection(next);
    setPreview(null);
    setInspected(null);
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="search-dialog"
      aria-labelledby="search-scope-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <div>
          <h2 id="search-scope-title">
            {preview ? "核对将发送的内容" : "选择云端检索范围"}
          </h2>
          <p>先选择，再预览。保存范围不会立即上传正文。</p>
        </div>
        <button
          type="button"
          aria-label="关闭范围设置"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <div className="search-dialog-body">
        {error && (
          <p role="alert" className="search-feedback">
            {error}
          </p>
        )}
        {preview ? (
          <>
            <p className="search-preview-count">
              {preview.documents.length} 条资料，共 {preview.totalChunks}{" "}
              个文字片段
            </p>
            <p className="search-explanation">
              以下是将发送的标题与正文片段。系统不附加账号、画像和记忆字段；正文中自行写入的信息仍会包含在内，请逐项核对。
            </p>
            <div className="search-preview-layout">
              <ul className="search-preview-list">
                {preview.documents.map((d) => (
                  <li key={d.key}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(async () =>
                          setInspected(
                            await request({
                              action: "inspect",
                              selection,
                              key: d.key,
                            }),
                          ),
                        )
                      }
                    >
                      <strong>{d.title}</strong>
                      <small>
                        {kindNames[d.kind]} · {d.characters} 字 · {d.chunks}{" "}
                        个片段
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
              <div
                className="search-preview-text"
                ref={previewText}
                tabIndex={0}
                aria-label="完整发送文本"
              >
                {inspected ? (
                  <>
                    <h3>{inspected.title}</h3>
                    {inspected.texts.map((t, i) => (
                      <pre key={i}>
                        <span>片段 {i + 1}</span>
                        {t}
                      </pre>
                    ))}
                  </>
                ) : (
                  <p>选择一条资料，查看完整发送片段。</p>
                )}
              </div>
            </div>
            {selection.queries && (
              <p className="search-explanation">
                你同时开启了搜索词外发；只有选择“按意思一起找”并提交查询时才会发送。
              </p>
            )}
          </>
        ) : (
          <>
            <section>
              <h3>知识与笔记</h3>
              <p>
                按领域开启。该领域内的新笔记也属于此范围；可把个别笔记设为仅本地。
              </p>
              {state.domains.length ? (
                state.domains.map((d) => (
                  <div className="search-domain" key={d.id}>
                    <label className="search-option">
                      <input
                        type="checkbox"
                        checked={selection.domains.includes(d.id)}
                        onChange={() =>
                          select({
                            ...selection,
                            domains: toggle(selection.domains, d.id),
                          })
                        }
                      />
                      <strong>{d.title}</strong>
                    </label>
                    <details>
                      <summary>逐条排除笔记</summary>
                      {state.documents
                        .filter((n) => n.kind === "note" && n.domainId === d.id)
                        .map((n) => (
                          <label
                            className="search-option search-note-option"
                            key={n.key}
                          >
                            <span>{n.title}</span>
                            <input
                              type="checkbox"
                              checked={selection.excluded.includes(n.nodeId!)}
                              onChange={() =>
                                select({
                                  ...selection,
                                  excluded: toggle(
                                    selection.excluded,
                                    n.nodeId!,
                                  ),
                                })
                              }
                            />
                            仅本地
                          </label>
                        ))}
                    </details>
                  </div>
                ))
              ) : (
                <p className="search-muted">
                  还没有自定义领域。可以先去“知识与笔记”整理资料。
                </p>
              )}
            </section>
            <section>
              <h3>路线与学习成果</h3>
              <p>
                主动勾选；不会展开路线引用的笔记，也不会发送尚未提交的学习草稿。
              </p>
              {(["route", "outcome"] as const).map((k) => (
                <details className="search-options-group" key={k}>
                  <summary>
                    {kindNames[k]}（
                    {
                      state.documents.filter((d) => d.kind === k && !d.archived)
                        .length
                    }
                    ）
                  </summary>
                  {state.documents
                    .filter((d) => d.kind === k)
                    .map((d) => {
                      const field = k === "route" ? "routes" : "outcomes",
                        id = k === "route" ? d.key.slice(6) : d.key;
                      return (
                        <label className="search-option" key={d.key}>
                          <input
                            type="checkbox"
                            checked={selection[field].includes(id)}
                            disabled={
                              d.archived && !selection[field].includes(id)
                            }
                            onChange={() =>
                              select({
                                ...selection,
                                [field]: toggle(selection[field], id),
                              })
                            }
                          />
                          <span>
                            {d.title}
                            <small>
                              {d.archived ? "已归档，不参与检索" : d.version}
                            </small>
                          </span>
                        </label>
                      );
                    })}
                </details>
              ))}
            </section>
            <section>
              <h3>教学单元与搜索词</h3>
              <label className="search-option">
                <input
                  type="checkbox"
                  checked={selection.units}
                  onChange={() =>
                    select({ ...selection, units: !selection.units })
                  }
                />
                <span>
                  项目自有的两个内部教学单元
                  <small>
                    量化成本判断、销售需求判断；不代表专业审核完成。
                  </small>
                </span>
              </label>
              <label className="search-option">
                <input
                  type="checkbox"
                  checked={selection.queries}
                  onChange={() =>
                    select({ ...selection, queries: !selection.queries })
                  }
                />
                <span>
                  允许在云端模式发送搜索词
                  <small>
                    输入中的文字不发送。查询里的客户名称或业务数字也会随提交外发。
                  </small>
                </span>
              </label>
            </section>
            <p className="search-policy">
              服务：百炼北京。官方说明数据不用于训练，但会存储调用数据。关闭授权可停止后续发送，不能撤回服务商已收到的内容。
              <a
                href="https://help.aliyun.com/zh/model-studio/privacy-notice"
                target="_blank"
                rel="noreferrer"
              >
                查看说明
              </a>
            </p>
          </>
        )}
      </div>
      <footer>
        {preview ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setInspected(null);
              }}
            >
              返回调整
            </button>
            <button
              className="search-primary"
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () =>
                  onSaved(
                    await request({
                      action: "authorize",
                      selection,
                      revision: preview.revision,
                      fingerprint: preview.fingerprint,
                    }),
                  ),
                )
              }
            >
              {busy ? "保存中…" : "确认范围"}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={busy || state.revision === 0}
              onClick={() =>
                void run(async () =>
                  onSaved(
                    await request({
                      action: "revoke",
                      revision: state.revision,
                    }),
                  ),
                )
              }
            >
              全部改为仅本地
            </button>
            <button
              className="search-primary"
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () =>
                  setPreview(await request({ action: "preview", selection })),
                )
              }
            >
              {busy ? "准备预览…" : "预览发送内容"}
            </button>
          </>
        )}
      </footer>
    </dialog>
  );
}
