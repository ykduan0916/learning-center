"use client";
import { useEffect, useRef, useState } from "react";
import {
  categories,
  editSchema,
  draftEditSchema,
  packageSchema,
  type MemoryCatalog,
  type MemoryRecord,
  type MemoryPackage,
  type MemoryResult,
  type MemoryOperation,
} from "@/lib/memory/schema";
import { MemoryEditor, type Draft } from "./editor";
import { HyCognitiveExplorer } from "./hy-cognitive-explorer";
import { useMemoryWrite } from "./use-memory-write";
import { AuthForm } from "../auth-form";
import { downloadJson } from "../knowledge/use-mutation";
import { KnowledgeDialog } from "../knowledge/dialog";
const reviewLabels = {
  goal_changed: "目标已变化，待重新关联",
  goal_missing: "原目标已不可用",
  source_changed: "笔记已更新，待核对",
  source_missing: "原笔记已删除或未接回",
};
const time = (s: string) =>
  new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Shanghai",
  }).format(new Date(s));
function fromRecord(r: MemoryRecord): Draft {
  return {
    revision: r.revision,
    data: {
      id: r.id,
      category: r.category,
      body: r.body,
      topic: r.topic,
      nature: r.nature,
      confirmation: r.confirmation,
      lifecycle: r.lifecycle,
      source: { type: "keep" },
      goal: { type: "keep" },
    },
  };
}
function status(r: MemoryRecord) {
  return r.lifecycle === "inactive"
    ? "已停用"
    : r.reviewReasons.length
      ? "待复核"
      : r.confirmation === "pending"
        ? "待确认"
        : "已确认背景";
}
export function MemoryWorkspace({
  initial,
  user,
  sourceId,
  recordId,
}: {
  initial: MemoryCatalog;
  user: { id: string };
  sourceId: string;
  recordId: string;
}) {
  const [catalog, setCatalog] = useState(initial),
    [selected, setSelected] = useState<string | null>(
      initial.records.some((r) => r.id === recordId) ? recordId : null,
    ),
    [draft, setDraft] = useState<Draft | null>(null),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [goalOnly, setGoalOnly] = useState(false),
    [notice, setNotice] = useState(""),
    [fileDialog, setFileDialog] = useState(false),
    [imported, setImported] = useState<MemoryPackage | null>(null);
  const heading = useRef<HTMLHeadingElement>(null),
    queryInputRef = useRef<HTMLInputElement>(null),
    filterSelectRef = useRef<HTMLSelectElement>(null),
    goalCheckRef = useRef<HTMLInputElement>(null),
    draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => {
    if (queryInputRef.current && queryInputRef.current.value !== query)
      setQuery(queryInputRef.current.value);
    if (filterSelectRef.current && filterSelectRef.current.value !== filter)
      setFilter(filterSelectRef.current.value);
    if (goalCheckRef.current && goalCheckRef.current.checked !== goalOnly)
      setGoalOnly(goalCheckRef.current.checked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const prefix = `learning-memory:draft:${user.id}:`,
    pointer = `learning-memory:editing:${user.id}`,
    signal = `learning-memory:changed:${user.id}`;
  function removeDraft(id: string) {
    try {
      localStorage.removeItem(prefix + id);
      if (localStorage.getItem(pointer) === id)
        localStorage.removeItem(pointer);
    } catch {}
  }
  async function reload(): Promise<MemoryCatalog | null> {
    try {
      const r = await fetch("/api/memory", { cache: "no-store" }),
        v = await r.json();
      if (!r.ok) {
        mutation.setError(v.message || "暂时无法读回，当前草稿仍保留。");
        if (r.status === 401) mutation.setExpired(true);
        return null;
      }
      setCatalog(v);
      return v;
    } catch {
      mutation.setError("暂时无法读回，当前内容仍保留。");
      return null;
    }
  }
  function onSaved(result: MemoryResult, op: MemoryOperation) {
    if (op.type === "save") {
      removeDraft(op.data.id);
      setDraft(null);
      setSelected(op.data.id);
      setNotice("服务端已保存。确认只表示这条记录可作为背景。");
    }
    if (op.type === "delete") {
      removeDraft(op.id);
      setDraft(null);
      setSelected(null);
      setNotice(
        "记忆已删除，旧包不能恢复这条记录。历史备份按 14 天规则保留，恢复时会重新应用删除记录。",
      );
    }
    if (op.type === "import") {
      setImported(null);
      setFileDialog(false);
      setNotice(
        `已导入 ${result.added} 条，跳过 ${result.skipped} 条相同记录。请核对来源和确认状态。`,
      );
    }
    try {
      localStorage.setItem(
        signal,
        JSON.stringify({
          id: result.id,
          deleted: result.deleted,
          time: Date.now(),
        }),
      );
    } catch {}
    void reload();
  }
  const mutation = useMemoryWrite(user.id, onSaved, initial.deletedIds);
  const locked = mutation.busy || !!mutation.pending || mutation.expired;
  const INTERNAL_SYSTEM_TOPIC_PREFIXES = [
    "动态成果切片：",
    "掌握估计纠正：",
    "记忆提取强化：",
    "认知画像遗忘：",
    "过程推荐设置",
  ];
  const visibleRecords = catalog.records.filter(
    (r) =>
      !INTERNAL_SYSTEM_TOPIC_PREFIXES.some((prefix) =>
        r.topic.startsWith(prefix),
      ),
  );
  const current = visibleRecords.find((r) => r.id === selected);
  const filtered = visibleRecords.filter(
    (r) =>
      (!query ||
        `${r.topic} ${r.body}`
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase())) &&
      (!goalOnly ||
        (r.goalBinding?.id === catalog.goal?.id &&
          r.goalBinding?.fingerprint === catalog.goal?.fingerprint)) &&
      (filter === "all" ||
        (filter === "review"
          ? r.reviewReasons.length > 0
          : filter === "pending"
            ? r.confirmation === "pending"
            : r.lifecycle === "inactive")),
  );
  function cache(d: Draft) {
    setDraft(d);
    try {
      localStorage.setItem(prefix + d.data.id, JSON.stringify(d));
      localStorage.setItem(pointer, d.data.id);
    } catch {
      setNotice("本机草稿缓存失败，请下载草稿；服务端保存仍需点击按钮。");
    }
  }
  function blank(noteId?: string): Draft {
    const n = catalog.notes.find((n) => n.id === noteId);
    return {
      revision: 0,
      data: {
        id: crypto.randomUUID(),
        category: "blocker",
        body: "",
        topic: n?.title.slice(0, 120) ?? "",
        source: n
          ? {
              type: "note_reference",
              nodeId: n.id,
              noteId: n.noteId,
              revision: n.revision,
              locator: "",
            }
          : { type: "user_statement" },
        goal: { type: "none" },
        nature: "self_report",
        confirmation: "confirmed",
        lifecycle: "active",
      },
    };
  }
  function stored(id: string): Draft | null {
    if (initial.deletedIds.includes(id)) {
      removeDraft(id);
      return null;
    }
    try {
      const raw = JSON.parse(localStorage.getItem(prefix + id) ?? "null"),
        p = draftEditSchema.safeParse(raw?.data);
      if (
        p.success &&
        p.data.id === id &&
        Number.isInteger(raw.revision) &&
        raw.revision >= 0
      ) {
        if (raw.revision > 0 && !initial.records.some((r) => r.id === id)) {
          removeDraft(id);
          return null;
        }
        return { data: p.data, revision: raw.revision };
      }
    } catch {}
    return null;
  }
  useEffect(() => {
    try {
      for (const id of initial.deletedIds) removeDraft(id);
      const id = localStorage.getItem(pointer),
        saved = id ? stored(id) : null;
      if (saved) {
        setDraft(saved);
        setSelected(saved.revision ? saved.data.id : null);
        setNotice("已恢复本机未提交草稿，尚未确认服务端保存。");
        return;
      }
    } catch {}
    if (sourceId) {
      const d = blank(sourceId);
      cache(d);
    }
    // Only restore on this account's initial mount; a refresh never silently rebases a draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (draftRef.current || mutation.pending || mutation.busy)
        e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [mutation.pending, mutation.busy]);
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key !== signal) return;
      try {
        const v = JSON.parse(e.newValue ?? "{}");
        if (v.deleted) {
          removeDraft(v.id);
          if (draftRef.current?.data.id === v.id) {
            setDraft(null);
            setNotice("这条记忆已在另一页面删除，本机草稿已清除。");
          }
          setSelected((s) => (s === v.id ? null : s));
        }
      } catch {}
      void reload();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  });
  useEffect(() => {
    heading.current?.focus();
    const url = new URL(location.href);
    url.searchParams.delete("source");
    if (selected) url.searchParams.set("record", selected);
    else url.searchParams.delete("record");
    if (url.href !== location.href) {
      history.replaceState(
        {
          ...(typeof window.history.state === "object" && window.history.state
            ? window.history.state
            : {}),
          __NA: true,
        },
        "",
        url,
      );
    }
  }, [selected]);
  function canLeave() {
    return (
      !locked && (!draft || confirm("编辑内容已保留为本机草稿。先离开编辑吗？"))
    );
  }
  function choose(r: MemoryRecord) {
    if (!canLeave()) return;
    setDraft(null);
    mutation.setError("");
    setNotice("");
    setSelected(r.id);
  }
  function edit() {
    if (!current || locked) return;
    setDraft(stored(current.id) ?? fromRecord(current));
    setNotice("");
  }
  function create() {
    if (!canLeave()) return;
    setSelected(null);
    cache(blank());
    setNotice("");
  }
  function download() {
    if (draft)
      downloadJson(
        { format: "learning-center/memory-draft", version: 1, ...draft },
        "learning-memory-draft.json",
      );
    else if (mutation.pending)
      downloadJson(mutation.pending, "learning-memory-pending.json");
  }
  async function reloadEditor() {
    if (locked) return;
    if (!confirm("读取最新保存会替换编辑框，请先下载需要保留的草稿。继续吗？"))
      return;
    const c = await reload();
    if (!c) return;
    if (draft) {
      const r = c.records.find((r) => r.id === draft.data.id);
      if (r) {
        removeDraft(r.id);
        setDraft(fromRecord(r));
      } else if (draft.revision > 0) {
        removeDraft(draft.data.id);
        setDraft(null);
        setSelected(null);
      }
    }
    mutation.setError("");
  }
  function save() {
    if (!draft) return;
    const p = editSchema.safeParse(draft.data);
    if (!p.success) {
      mutation.setError("请填写主题和记忆内容，并核对来源。");
      return;
    }
    mutation.execute({ type: "save", data: p.data, revision: draft.revision });
  }
  function toggle() {
    if (!current) return;
    const d = fromRecord(current);
    mutation.execute({
      type: "save",
      revision: d.revision,
      data: {
        ...d.data,
        lifecycle: current.lifecycle === "active" ? "inactive" : "active",
      },
    });
  }
  async function exportFile() {
    try {
      const r = await fetch("/api/memory/export");
      if (!r.ok) {
        mutation.setError("导出未完成，请确认登录状态后重试。");
        return;
      }
      downloadJson(await r.json(), "learning-memory.json");
    } catch {
      mutation.setError("导出失败，请重试；记录未改动。");
    }
  }
  async function importFile(file: File | undefined) {
    setImported(null);
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw Error("文件超过 2 MiB。");
      const p = packageSchema.safeParse(JSON.parse(await file.text()));
      if (!p.success)
        throw Error("不是有效的记忆包（最多 1000 条），未写入任何记录。");
      setImported(p.data);
    } catch (e) {
      mutation.setError(
        e instanceof Error ? e.message : "无法读取文件，未导入。",
      );
    }
  }
  return (
    <div className="memory-page">
      <header className="memory-nav">
        <nav aria-label="学习导航">
          <a href="/profile">个人起点</a>
          <a href="/knowledge">我的知识</a>
          <a href="/routes">学习路线</a>
          <a href="/samples">教学小样</a>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        <div className="memory-heading">
          <div>
            <h1>学习记忆</h1>
          </div>
          <div className="memory-actions">
            <button onClick={() => setFileDialog(true)} disabled={locked}>
              导入与导出
            </button>
            <button
              className="memory-primary"
              onClick={create}
              disabled={locked}
            >
              记一条
            </button>
          </div>
        </div>
        <div className="memory-filters">
          <label>
            找主题或内容
            <input
              ref={queryInputRef}
              type="search"
              name="query"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="找回上次的想法"
              autoComplete="off"
            />
          </label>
          <label>
            记录状态
            <select
              ref={filterSelectRef}
              name="filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">全部记录</option>
              <option value="pending">待确认</option>
              <option value="review">待复核</option>
              <option value="inactive">已停用</option>
            </select>
          </label>
          <label className="memory-check">
            <input
              ref={goalCheckRef}
              type="checkbox"
              checked={goalOnly}
              onChange={(e) => setGoalOnly(e.target.checked)}
              disabled={!catalog.goal}
            />
            只看当前目标
          </label>
        </div>
        <div className="memory-feedback" aria-live="polite">
          {mutation.busy ? "正在保存，请稍候…" : notice}
        </div>
        {mutation.error && (
          <div className="memory-error" role="alert">
            <p>{mutation.error}</p>
            <div className="memory-actions">
              {mutation.pending && !mutation.expired && (
                <button
                  disabled={mutation.busy}
                  onClick={() => void mutation.retry()}
                >
                  重试保存
                </button>
              )}
              {(draft || mutation.pending) && (
                <button onClick={download}>下载当前草稿</button>
              )}
              {!locked && (
                <button onClick={() => void reloadEditor()}>
                  读取已保存版本
                </button>
              )}
            </div>
          </div>
        )}
        {mutation.expired && (
          <section className="memory-login">
            <h2>登录原账号后继续</h2>
            <p>草稿仍保留，不会提交给不同账号。</p>
            <AuthForm onSuccess={() => void mutation.resume()} />
          </section>
        )}
        <div
          className={`memory-workspace ${selected || draft ? "show-detail" : ""}`}
        >
          <aside className="memory-list" aria-label="记忆目录">
            <p className="memory-list-summary">
              {filtered.length} 条记录
              {filter !== "all" || query || goalOnly ? "（当前筛选）" : ""}
            </p>
            {filtered.map((r) => (
              <button
                key={r.id}
                className={`memory-item ${selected === r.id ? "selected" : ""}`}
                onClick={() => choose(r)}
                aria-pressed={selected === r.id}
              >
                <span className="memory-item-meta">
                  <span>{categories[r.category]}</span>
                  <span
                    className={r.reviewReasons.length ? "needs-review" : ""}
                  >
                    {status(r)}
                  </span>
                </span>
                <strong>{r.topic}</strong>
                <span className="memory-excerpt">{r.body}</span>
                <span className="memory-item-source">
                  {r.source.type === "note_reference" ? "来自笔记" : "你记录的"}{" "}
                  · {time(r.updatedAt)}
                </span>
              </button>
            ))}
            {!filtered.length && (
              <p className="memory-list-empty">
                {visibleRecords.length
                  ? "没有符合筛选的记录。可以换个主题或查看全部。"
                  : "还没有记录。先记下一个想继续弄懂的问题。"}
              </p>
            )}
          </aside>
          <section className="memory-detail" aria-label="记忆详情">
            <button
              className="memory-back"
              onClick={() => {
                if (canLeave()) {
                  setSelected(null);
                  setDraft(null);
                }
              }}
            >
              返回记忆目录
            </button>
            {draft ? (
              <MemoryEditor
                draft={draft}
                catalog={catalog}
                record={catalog.records.find((r) => r.id === draft.data.id)}
                disabled={locked}
                onChange={cache}
                onSave={save}
                onClose={() => {
                  if (canLeave()) setDraft(null);
                }}
                onDownload={download}
              />
            ) : current ? (
              <>
                <div className="memory-detail-heading">
                  <span className="memory-category">
                    {categories[current.category]}
                  </span>
                  <span
                    className={
                      current.reviewReasons.length
                        ? "needs-review"
                        : "memory-muted"
                    }
                  >
                    {status(current)}
                  </span>
                </div>
                <h2 ref={heading} tabIndex={-1}>
                  {current.topic}
                </h2>
                <p className="memory-body">{current.body}</p>
                <dl className="memory-meta">
                  <div>
                    <dt>记录性质</dt>
                    <dd>
                      {current.nature === "hypothesis"
                        ? "你提出的假设"
                        : "你的自述"}
                      ；
                      {current.confirmation === "confirmed"
                        ? "已同意用作背景"
                        : "尚待确认"}
                      ，不是能力评价。
                    </dd>
                  </div>
                  <div>
                    <dt>保存时间</dt>
                    <dd>
                      {time(current.updatedAt)}，修订 {current.revision}
                    </dd>
                  </div>
                  <div>
                    <dt>当前用途</dt>
                    <dd>
                      {current.effective
                        ? "已确认的学习背景，可由你随时调整。"
                        : "暂不用于背景读取；可编辑、复核或停用。"}
                    </dd>
                  </div>
                </dl>
                <div className="memory-provenance">
                  <h3>从哪里来</h3>
                  {current.source.type === "user_statement" ? (
                    <p>独立自述，记录于 {time(current.source.recordedAt)}。</p>
                  ) : (
                    <>
                      <p>
                        保存时：笔记修订 {current.source.revision}，位置：
                        {current.source.locator || "未填写"}。
                      </p>
                      {current.currentSource ? (
                        <p>
                          现在：
                          <a href={`/knowledge/${current.source.nodeId}`}>
                            {current.currentSource.title}
                          </a>
                          ，修订 {current.currentSource.revision}。
                        </p>
                      ) : (
                        <p className="needs-review">
                          笔记已删除或尚未接回。这条单独保存的记忆仍保留。
                        </p>
                      )}
                    </>
                  )}
                  <h3>关联的目标</h3>
                  <p>
                    {current.goalBinding
                      ? `${current.goalBinding.topic}；${current.goalBinding.outcome || "成果未填写"}`
                      : "未绑定目标，只按主题保存。"}
                  </p>
                  {current.reviewReasons.length > 0 && (
                    <div className="memory-review">
                      <strong>需要你核对</strong>
                      <ul>
                        {current.reviewReasons.map((r) => (
                          <li key={r}>{reviewLabels[r]}</li>
                        ))}
                      </ul>
                      {current.currentGoal && current.goalBinding && (
                        <p>
                          当前目标：{current.currentGoal.topic}；
                          {current.currentGoal.outcome || "成果未填写"}
                        </p>
                      )}
                      <p>
                        编辑“来源与目标关联”，查看最新内容后明确重新关联；也可以改成独立自述。
                      </p>
                    </div>
                  )}
                </div>
                <div className="memory-actions">
                  <button
                    className="memory-primary"
                    onClick={edit}
                    disabled={locked}
                  >
                    编辑与复核
                  </button>
                  <button onClick={toggle} disabled={locked}>
                    {current.lifecycle === "active" ? "停用记录" : "重新启用"}
                  </button>
                  <button
                    className="memory-danger"
                    disabled={locked}
                    onClick={() => {
                      if (
                        confirm(
                          "删除这条记忆及在线内容？旧包不能恢复。历史备份保留最多 14 天，恢复时会重新应用删除记录。若只是不再使用，请选择停用。",
                        )
                      )
                        mutation.execute({
                          type: "delete",
                          id: current.id,
                          revision: current.revision,
                        });
                    }}
                  >
                    删除记忆
                  </button>
                </div>
              </>
            ) : (
              <div className="memory-empty">
                <div className="memory-bookmark" aria-hidden="true">
                  ↳
                </div>
                <h2>下次，从这里继续。</h2>

                <button
                  className="memory-primary"
                  onClick={create}
                  disabled={locked}
                >
                  {visibleRecords.length ? "写下一条记忆" : "写下第一条记忆"}
                </button>
              </div>
            )}
          </section>
        </div>
        <HyCognitiveExplorer />
      </main>
      {fileDialog && (
        <KnowledgeDialog
          title="记忆文件"
          onClose={() => {
            if (!mutation.busy) {
              setFileDialog(false);
              setImported(null);
              if (!mutation.pending) mutation.setError("");
            }
          }}
        >
          <div className="memory-file">
            {mutation.expired && (
              <p>请关闭此窗口，在原页面登录原账号。待确认的导入请求仍保留。</p>
            )}
            {mutation.error && <p role="alert">{mutation.error}</p>}
            {mutation.pending && !mutation.expired && (
              <button
                disabled={mutation.busy}
                onClick={() => void mutation.retry()}
              >
                重试导入
              </button>
            )}
            <p>
              导出已保存记录，包含待确认、待复核与停用。不会导出账号凭证、已删除内容或整篇笔记。
            </p>
            <button onClick={() => void exportFile()}>导出已保存记忆</button>
            <hr />
            <label>
              选择记忆包（JSON，最多 2 MiB / 1000 条）
              <input
                type="file"
                accept=".json,application/json"
                disabled={locked}
                onChange={(e) => void importFile(e.target.files?.[0])}
              />
            </label>
            <p>
              相同 ID 内容不同或包含已删除
              ID，整包拒绝。跨账号导入默认待确认；缺少来源笔记需另导入知识包。
            </p>
            {imported && (
              <>
                <p>已检查 {imported.records.length} 条记录，尚未写入。</p>
                <button
                  className="memory-primary"
                  disabled={locked}
                  onClick={() =>
                    mutation.execute({ type: "import", package: imported })
                  }
                >
                  确认导入记忆
                </button>
              </>
            )}
          </div>
        </KnowledgeDialog>
      )}
    </div>
  );
}
