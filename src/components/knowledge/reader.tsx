"use client";
import { navigate } from "@/components/site-navigation";
import { useEffect, useRef, useState } from "react";
import {
  nodeSchema,
  type NodeData,
  type NodeRecord,
  type Catalog,
  type Relation,
} from "@/lib/knowledge/schema";
import { KnowledgeMarkdown } from "./markdown";
import { NoteEditor } from "./note-editor";
import { UpdateSearchSource } from "../search/update-source";
import { KnowledgeConnections } from "./connections";
import { extractPublicLinksFromNode } from "@/lib/knowledge/public-links";
import { TutorBot } from "../learning/tutor/tutor-bot";
import {
  downloadJson,
  MutationFeedback,
  useKnowledgeMutation,
} from "./use-mutation";
function dataOf(n: NodeRecord): NodeData {
  return {
    id: n.id,
    domainId: n.domainId,
    title: n.title,
    summary: n.summary,
    note: n.note,
    sources: n.sources,
  };
}
const serialize = (n: NodeData) => JSON.stringify(n);
type View = "read" | "edit" | "connections";
export function KnowledgeReader({
  initial,
  initialCatalog,
  user,
  initialView,
  returnToStarMap = false,
}: {
  initial: NodeRecord;
  initialCatalog: Catalog;
  user: { id: string };
  initialView: View;
  returnToStarMap?: boolean;
}) {
  const [record, setRecord] = useState(initial),
    [value, setValue] = useState<NodeData>(dataOf(initial)),
    [catalog, setCatalog] = useState(initialCatalog),
    [view, setView] = useState<View>(initialView),
    [previousDraft, setPreviousDraft] = useState<NodeData | null>(null),
    [stagedDirty, setStagedDirty] = useState(false),
    [hold, setHold] = useState(false);
  const current = useRef(value),
    saved = useRef(initial),
    heading = useRef<HTMLHeadingElement>(null),
    leavingSaved = useRef(false),
    lastView = useRef(view);
  const mutation = useKnowledgeMutation(user.id);
  const draftKey = `learning-knowledge:${user.id}:${initial.id}`;
  current.current = value;
  const dirty = serialize(value) !== serialize(dataOf(record));
  const domain = catalog.domains.find((d) => d.id === value.domainId);
  const publicLinks = extractPublicLinksFromNode({
    originLessonId: record.originLessonId,
    sources: value.sources,
  });
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      if (raw) {
        const p = nodeSchema.safeParse(JSON.parse(raw).node);
        if (
          p.success &&
          p.data.id === initial.id &&
          serialize(p.data) !== serialize(dataOf(initial))
        )
          setPreviousDraft(p.data);
      }
    } catch {}
  }, [draftKey, initial]);
  useEffect(() => {
    if (!dirty) return;
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          format: "learning-center/note-draft",
          version: 1,
          revision: saved.current.revision,
          node: value,
        }),
      );
    } catch {}
  }, [value, dirty, draftKey]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (leavingSaved.current) return;
      if (
        stagedDirty ||
        serialize(current.current) !== serialize(dataOf(saved.current)) ||
        mutation.busy ||
        mutation.uncertain
      )
        event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [mutation.busy, mutation.uncertain, stagedDirty]);
  useEffect(() => {
    if (lastView.current !== view) heading.current?.focus();
    lastView.current = view;
    const url = new URL(location.href);
    if (url.searchParams.get("view") !== view) {
      url.searchParams.set("view", view);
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
  }, [view]);
  async function refreshCatalog() {
    try {
      const r = await fetch("/api/knowledge");
      const next = await r.json();
      if (r.ok) setCatalog(next);
      else
        mutation.setError("内容已经保存，但目录读取失败，请重新打开页面查看。");
    } catch {
      mutation.setError("内容已经保存，但目录读取失败，请重新打开页面查看。");
    }
  }
  async function save() {
    if (serialize(current.current) === serialize(dataOf(saved.current)))
      return true;
    if (!current.current.title.trim()) {
      setHold(true);
      mutation.setError("请先填写知识标题，笔记内容仍保留。");
      return false;
    }
    return mutation.execute(
      {
        type: "node.update",
        data: structuredClone(current.current),
        revision: saved.current.revision,
      },
      (result, op) => {
        if (op.type !== "node.update") return;
        const next = {
          ...nodeSchema.parse(op.data),
          revision: result.revision!,
          updatedAt: new Date().toISOString(),
        };
        saved.current = next;
        setRecord(next);
        setHold(false);
        if (serialize(current.current) === serialize(op.data)) {
          current.current = dataOf(next);
          setValue(dataOf(next));
          try {
            sessionStorage.removeItem(draftKey);
          } catch {}
        }
        void refreshCatalog();
      },
    );
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!dirty || hold || mutation.busy || mutation.error || previousDraft)
      return;
    const timer = setTimeout(() => void saveRef.current(), 1000);
    return () => clearTimeout(timer);
  }, [value, dirty, hold, mutation.busy, mutation.error, previousDraft]);
  function change(next: NodeData) {
    setValue(next);
    if (!mutation.uncertain && !mutation.expired && !mutation.busy) {
      mutation.reset();
      setHold(false);
    }
  }
  function downloadDraft() {
    downloadJson(
      {
        format: "learning-center/note-draft",
        version: 1,
        exportedAt: new Date().toISOString(),
        revision: record.revision,
        node: value,
      },
      "learning-note-draft.json",
    );
  }
  async function reload() {
    if (
      !confirm(
        "重新读取会替换当前编辑内容。需要保留时请先下载草稿，仍要继续吗？",
      )
    )
      return;
    try {
      const r = await fetch(`/api/knowledge/${initial.id}`);
      const next = await r.json();
      if (!r.ok) {
        mutation.setError(next.message);
        if (r.status === 401) mutation.setExpired(true);
        return;
      }
      saved.current = next;
      current.current = dataOf(next);
      setRecord(next);
      setValue(dataOf(next));
      setPreviousDraft(null);
      setHold(false);
      mutation.reset();
      try {
        sessionStorage.removeItem(draftKey);
      } catch {}
      void refreshCatalog();
    } catch {
      mutation.setError("读取失败，当前内容未改变。");
    }
  }
  async function addRelation(relation: Relation, onSaved: () => void) {
    if (!(await saveRef.current())) return false;
    return mutation.execute({ type: "relation.create", data: relation }, () => {
      onSaved();
      void refreshCatalog();
    });
  }
  async function removeRelation(id: string) {
    if (!(await saveRef.current())) return;
    await mutation.execute(
      { type: "relation.delete", id },
      () => void refreshCatalog(),
    );
  }
  async function removeNode() {
    if (
      !confirm(
        "删除这条知识？主笔记、全部来源、相连关系及在线内容修订会一起删除。旧备份仍按保留期到期清理。",
      )
    )
      return;
    if (!(await saveRef.current())) return;
    await mutation.execute(
      { type: "node.delete", id: initial.id, revision: saved.current.revision },
      () => {
        leavingSaved.current = true;
        try {
          sessionStorage.removeItem(draftKey);
        } catch {}
        navigate(`/knowledge?domain=${saved.current.domainId}`);
      },
    );
  }
  const status = mutation.busy
    ? "保存中…"
    : mutation.error
      ? "需要处理"
      : dirty
        ? "编辑中"
        : stagedDirty
          ? "内容待确认"
          : "已保存";
  return (
    <main id="main" className="knowledge-reader" data-surface="desk">
      <nav className="knowledge-breadcrumb" aria-label="当前位置">
        <a href={`/star-map?focus=${initial.id}`}>
          {returnToStarMap ? "返回知识星图" : "在星图中定位"}
        </a>
        <a href="/knowledge">我的知识</a>
        <a href={`/memory?source=${initial.id}`}>留下学习记忆</a>
        <span aria-hidden="true">/</span>
        <a href={`/knowledge?domain=${value.domainId}`}>
          {domain?.title || "所在领域"}
        </a>
        {initial.originLessonId && (
          <a
            className="knowledge-origin-lesson"
            href={`/learn/topics/${initial.originLessonId}`}
          >
            原课程讲解
          </a>
        )}
        <a className="knowledge-profile-link" href="/profile">
          我的起点
        </a>
      </nav>
      <header className="knowledge-reader-heading">
        <div>
          <h1 ref={heading} tabIndex={-1}>
            {value.title || "未命名知识"}
          </h1>
          {value.summary && (
            <p className="knowledge-reader-summary">{value.summary}</p>
          )}
          {publicLinks.length > 0 && (
            <div
              className="knowledge-reader-public-pills"
              aria-label="已关联公共课程与跨课知识点"
            >
              {publicLinks.map((link) => (
                <a
                  key={link.unitId}
                  className="knowledge-reader-public-pill"
                  href={`/learn/topics/${encodeURIComponent(link.unitId)}`}
                >
                  <span className="pill-role">{link.roleLabel}</span>
                  <span>{link.unitTitle}</span>
                  {link.kpTitle && (
                    <small>· {link.kpTitle}</small>
                  )}
                </a>
              ))}
            </div>
          )}
        </div>
        <div className="knowledge-reader-tools">
          <span
            className={`knowledge-save ${dirty || stagedDirty || mutation.error ? "pending" : ""}`}
            role="status"
          >
            {status}
          </span>
          <button
            className="knowledge-primary"
            disabled={mutation.busy || (!dirty && !mutation.uncertain)}
            onClick={() =>
              void (mutation.uncertain ? mutation.retry() : save())
            }
          >
            立即保存
          </button>
          <details className="knowledge-more">
            <summary>更多</summary>
            <div>
              <button onClick={downloadDraft}>下载当前草稿</button>
              <button disabled={mutation.busy} onClick={() => void reload()}>
                读取已保存版本
              </button>
              <button
                className="knowledge-danger"
                disabled={mutation.busy || mutation.uncertain}
                onClick={() => void removeNode()}
              >
                删除知识
              </button>
            </div>
          </details>
        </div>
      </header>
      <MutationFeedback
        mutation={mutation}
        onDraft={downloadDraft}
        onReload={() => void reload()}
      />
      {previousDraft && (
        <div className="knowledge-notice">
          <p>发现上次未保存的草稿。恢复后请核对内容，再手动保存。</p>
          <div className="knowledge-actions">
            <button
              onClick={() => {
                setValue({
                  ...previousDraft,
                  note: { ...previousDraft.note, id: record.note.id },
                });
                setPreviousDraft(null);
                setHold(true);
                setView("edit");
              }}
            >
              恢复草稿
            </button>
            <button
              onClick={() => {
                downloadJson(
                  {
                    format: "learning-center/note-draft",
                    version: 1,
                    node: previousDraft,
                  },
                  "previous-note-draft.json",
                );
              }}
            >
              下载旧草稿
            </button>
            <button
              onClick={() => {
                setPreviousDraft(null);
                try {
                  sessionStorage.removeItem(draftKey);
                } catch {}
              }}
            >
              忽略旧草稿
            </button>
          </div>
        </div>
      )}
      {hold && !mutation.error && (
        <p className="knowledge-feedback">
          草稿已恢复，请核对后点击“立即保存”。
        </p>
      )}
      <nav className="knowledge-view-nav" aria-label="知识视图">
        {(
          [
            ["read", "阅读"],
            ["edit", "编辑笔记"],
            ["connections", "来源与关系"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            aria-pressed={view === v}
            className={view === v ? "active" : ""}
            onClick={() => setView(v)}
          >
            {label}
          </button>
        ))}
      </nav>
      {view === "edit" && (
        <div
          className="knowledge-actions"
          style={{ marginTop: 16, marginBottom: 16 }}
        >
          <UpdateSearchSource
            userId={user.id}
            documentKey={`note:${initial.id}`}
            disabled={
              dirty ||
              mutation.busy ||
              mutation.uncertain ||
              !!mutation.error ||
              stagedDirty
            }
          />
          <a href="/search">找回资料</a>
        </div>
      )}
      {stagedDirty && view !== "connections" && (
        <p className="knowledge-feedback">
          来源或关系还在填写，切回“来源与关系”可以继续确认或取消。
        </p>
      )}
      {view !== "connections" && (
        <section className="knowledge-page-content" key={view}>
          {view === "read" ? (
            value.note.body ? (
              <>
                <KnowledgeMarkdown source={value.note.body} />
                <div className="knowledge-reading-end">
                  <span aria-hidden="true">◇</span>
                </div>
              </>
            ) : (
              <div className="knowledge-empty">
                <h2>先写下你现在的理解</h2>

                <button
                  className="knowledge-primary"
                  onClick={() => setView("edit")}
                >
                  开始写笔记
                </button>
              </div>
            )
          ) : (
            <NoteEditor
              value={value}
              domains={catalog.domains}
              onChange={change}
            />
          )}
        </section>
      )}
      <section
        className="knowledge-page-content"
        hidden={view !== "connections"}
      >
        <KnowledgeConnections
          value={value}
          originLessonId={record.originLessonId}
          catalog={catalog}
          busy={mutation.busy || mutation.uncertain}
          onChange={change}
          onRelation={addRelation}
          onRemoveRelation={(id) => void removeRelation(id)}
          onError={mutation.setError}
          onStagedChange={setStagedDirty}
        />
      </section>
      <TutorBot
        mode="knowledge"
        nodeId={record.id}
        unitTitle={value.title.trim() || "未命名笔记"}
        domainTitle={domain?.title || "我的知识"}
        userId={user.id}
        sectionCount={0}
        noteBody={value.note.body}
        linkedCourseCount={publicLinks.length}
      />
    </main>
  );
}
