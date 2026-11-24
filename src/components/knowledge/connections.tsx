"use client";
import { useEffect, useState } from "react";
import {
  sourceSchema,
  relationLabels,
  type NodeData,
  type Catalog,
  type Relation,
} from "@/lib/knowledge/schema";
export function KnowledgeConnections({
  value,
  catalog,
  busy,
  onChange,
  onRelation,
  onRemoveRelation,
  onError,
  onStagedChange,
}: {
  value: NodeData;
  catalog: Catalog;
  busy: boolean;
  onChange: (value: NodeData) => void;
  onRelation: (relation: Relation, onSaved: () => void) => Promise<boolean>;
  onRemoveRelation: (id: string) => void;
  onError: (s: string) => void;
  onStagedChange: (dirty: boolean) => void;
}) {
  const [sourceTitle, setSourceTitle] = useState(""),
    [url, setUrl] = useState(""),
    [locator, setLocator] = useState(""),
    [purpose, setPurpose] = useState("");
  const [target, setTarget] = useState(""),
    [kind, setKind] = useState<Relation["kind"]>("related"),
    [reverse, setReverse] = useState(false),
    [reason, setReason] = useState("");
  const [editingSource, setEditingSource] = useState<string | null>(null);
  useEffect(() => {
    onStagedChange(
      Boolean(sourceTitle || url || locator || purpose || target || reason),
    );
  }, [sourceTitle, url, locator, purpose, target, reason, onStagedChange]);
  function clearSource() {
    setEditingSource(null);
    setSourceTitle("");
    setUrl("");
    setLocator("");
    setPurpose("");
  }
  const related = catalog.relations.filter(
      (r) => r.fromId === value.id || r.toId === value.id,
    ),
    otherNodes = catalog.nodes.filter((n) => n.id !== value.id);
  function saveSource(event: React.FormEvent) {
    event.preventDefault();
    const parsed = sourceSchema.safeParse({
      id: editingSource || crypto.randomUUID(),
      title: sourceTitle,
      url,
      locator,
      purpose,
    });
    if (!parsed.success) {
      onError(
        "请填写来源标题和有效的 HTTP(S) 链接，不要在链接中包含账号密码。",
      );
      return;
    }
    if (!editingSource && value.sources.length >= 32) {
      onError("每条知识最多记录 32 份来源，请先整理已有来源。");
      return;
    }
    onChange({
      ...value,
      sources: editingSource
        ? value.sources.map((s) => (s.id === editingSource ? parsed.data : s))
        : [...value.sources, parsed.data],
    });
    clearSource();
  }
  return (
    <div className="knowledge-connections">
      <section>
        <div className="knowledge-section-heading">
          <h2>资料来源</h2>
          <span>{value.sources.length} 份</span>
        </div>
        <p className="knowledge-help">
          留下出处，以及它帮助你理解了什么。这里保存你填写的说明，不会自动读取链接正文。
        </p>
        {value.sources.length ? (
          <ul className="knowledge-source-list">
            {value.sources.map((s) => (
              <li key={s.id}>
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.title}
                  <span aria-hidden="true"> ↗</span>
                  <span className="visually-hidden">（在新标签页打开）</span>
                </a>
                <span className="knowledge-source-url">{s.url}</span>
                {s.locator && <p>定位：{s.locator}</p>}
                {s.purpose && <p>{s.purpose}</p>}
                <div className="knowledge-actions">
                  <button
                    disabled={busy}
                    onClick={() => {
                      setEditingSource(s.id);
                      setSourceTitle(s.title);
                      setUrl(s.url);
                      setLocator(s.locator);
                      setPurpose(s.purpose);
                    }}
                  >
                    修改来源
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (confirm("移除这份来源说明？笔记正文会保留。"))
                        onChange({
                          ...value,
                          sources: value.sources.filter((x) => x.id !== s.id),
                        });
                    }}
                  >
                    移除来源
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="knowledge-soft-empty">
            还没有来源。你自己的观察与疑问也可以先记在笔记里。
          </p>
        )}
        <details
          className="knowledge-disclosure"
          open={editingSource ? true : undefined}
        >
          <summary>{editingSource ? "修改这份来源" : "添加一份来源"}</summary>
          <form className="knowledge-form" onSubmit={saveSource}>
            <label>
              来源标题
              <input
                name="source-title"
                disabled={busy}
                autoComplete="off"
                value={sourceTitle}
                onChange={(e) => setSourceTitle(e.target.value)}
                maxLength={160}
                required
              />
            </label>
            <label>
              原文链接
              <input
                type="url"
                name="source-url"
                disabled={busy}
                autoComplete="off"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                maxLength={2048}
                placeholder="https://…"
                required
              />
            </label>
            <label>
              页码、章节或时间位置（选填）
              <input
                name="source-locator"
                disabled={busy}
                autoComplete="off"
                value={locator}
                onChange={(e) => setLocator(e.target.value)}
                maxLength={200}
              />
            </label>
            <label>
              它帮助你理解什么（选填）
              <textarea
                name="source-purpose"
                disabled={busy}
                autoComplete="off"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                maxLength={1000}
                rows={2}
              />
            </label>
            <div className="knowledge-actions">
              <button
                className="knowledge-primary"
                disabled={busy}
                type="submit"
              >
                {editingSource ? "更新来源" : "加入来源"}
              </button>
              <button type="button" disabled={busy} onClick={clearSource}>
                取消填写来源
              </button>
            </div>
          </form>
        </details>
      </section>
      <section>
        <div className="knowledge-section-heading">
          <h2>知识之间的关系</h2>
          <span>{related.length} 条</span>
        </div>
        <p className="knowledge-help">
          关系由你定义。先修表示学习顺序，相关表示相互联系，应用表示概念被用在哪里；这些关系还未经过教学验证。
        </p>
        {related.length ? (
          <ul className="knowledge-relation-list">
            {related.map((r) => (
              <li key={r.id}>
                <div>
                  <a href={`/knowledge/${r.fromId}`}>
                    {catalog.nodes.find((n) => n.id === r.fromId)?.title ||
                      "知识"}
                  </a>
                  <span className="relation-kind">
                    {relationLabels[r.kind]} {r.kind === "related" ? "↔" : "→"}
                  </span>
                  <a href={`/knowledge/${r.toId}`}>
                    {catalog.nodes.find((n) => n.id === r.toId)?.title ||
                      "知识"}
                  </a>
                </div>
                {r.reason && <p>{r.reason}</p>}
                <button
                  disabled={busy}
                  onClick={() => {
                    if (confirm("移除这条关系？两端的知识和笔记会保留。"))
                      onRemoveRelation(r.id);
                  }}
                >
                  移除关系
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {otherNodes.length ? (
          <details className="knowledge-disclosure">
            <summary>建立一条关系</summary>
            <form
              className="knowledge-form"
              onSubmit={(event) => {
                event.preventDefault();
                void onRelation(
                  {
                    id: crypto.randomUUID(),
                    fromId: kind !== "related" && reverse ? target : value.id,
                    toId: kind !== "related" && reverse ? value.id : target,
                    kind,
                    reason,
                  },
                  () => {
                    setTarget("");
                    setReason("");
                  },
                );
              }}
            >
              <label>
                关联到哪条知识
                <select
                  name="relation-target"
                  disabled={busy}
                  autoComplete="off"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  required
                >
                  <option value="">选择一条知识</option>
                  {otherNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                关系类型
                <select
                  name="relation-kind"
                  disabled={busy}
                  autoComplete="off"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as Relation["kind"])}
                >
                  <option value="related">相关：两条知识相互联系</option>
                  <option value="prerequisite">先修：先学起点，再学终点</option>
                  <option value="application">
                    应用：概念用在另一条知识中
                  </option>
                </select>
              </label>
              {kind !== "related" && (
                <label className="knowledge-check">
                  <input
                    name="reverse-relation"
                    disabled={busy}
                    type="checkbox"
                    checked={reverse}
                    onChange={(e) => setReverse(e.target.checked)}
                  />
                  对方是起点，当前知识是终点
                </label>
              )}
              <label>
                为什么存在这个关系（选填）
                <textarea
                  name="relation-reason"
                  disabled={busy}
                  autoComplete="off"
                  rows={3}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <div className="knowledge-actions">
                <button
                  type="submit"
                  className="knowledge-primary"
                  disabled={busy}
                >
                  保存关系
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setTarget("");
                    setReason("");
                    setKind("related");
                    setReverse(false);
                    onError("");
                  }}
                >
                  取消填写关系
                </button>
              </div>
            </form>
          </details>
        ) : (
          <p className="knowledge-help">
            再添加一条知识，就可以建立彼此的联系。
          </p>
        )}
      </section>
    </div>
  );
}
