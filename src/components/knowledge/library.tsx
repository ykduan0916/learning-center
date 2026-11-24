"use client";
import { navigate } from "@/components/site-navigation";
import { useEffect, useRef, useState } from "react";
import {
  packageSchema,
  type Catalog,
  type KnowledgePackage,
  type DomainRecord,
  type NodeData,
} from "@/lib/knowledge/schema";
import { KnowledgeDialog } from "./dialog";
import {
  downloadJson,
  MutationFeedback,
  useKnowledgeMutation,
} from "./use-mutation";

function EmptyShelf() {
  return (
    <svg className="empty-shelf" viewBox="0 0 280 150" aria-hidden="true">
      <path d="m55 104 77-38 93 32-77 39z" fill="#23394d" stroke="#668899" />
      <path d="m55 95 77-38 93 32-77 39z" fill="#1b2c40" stroke="#829ea9" />
      <path d="m79 68 54-27 68 24-54 27z" fill="#2e4759" stroke="#b1d7dd" />
      <path
        d="m134 41 13 51m-52-25 31 10m-22-16 31 10"
        stroke="#acc6d0"
        fill="none"
      />
      <circle cx="210" cy="43" r="12" fill="none" stroke="#d9bc86" />
      <path d="M210 37v12m-6-6h12" stroke="#d9bc86" />
      <path d="M50 134h176" stroke="#344458" />
    </svg>
  );
}
export function KnowledgeLibrary({
  initial,
  selectedDomain,
  user,
}: {
  initial: Catalog;
  selectedDomain: string;
  user: { id: string; name: string };
}) {
  const [catalog, setCatalog] = useState(initial),
    [query, setQuery] = useState(""),
    [modal, setModal] = useState<
      null | "domain-new" | "domain-edit" | "node-new" | "data"
    >(null),
    [title, setTitle] = useState(""),
    [description, setDescription] = useState(""),
    [domainId, setDomainId] = useState(
      selectedDomain || initial.domains[0]?.id || "",
    ),
    [imported, setImported] = useState<KnowledgePackage | null>(null),
    [notice, setNotice] = useState("");
  const mutation = useKnowledgeMutation(user.id);
  const leavingSaved = useRef(false);
  const domain = catalog.domains.find((d) => d.id === selectedDomain);
  const nodes = catalog.nodes.filter(
    (n) =>
      (!domain || n.domainId === domain.id) &&
      (!query ||
        `${n.title} ${n.summary}`
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase())),
  );
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (
        !leavingSaved.current &&
        modal &&
        modal !== "data" &&
        (title || description)
      )
        e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [modal, title, description]);
  async function refresh() {
    try {
      const r = await fetch("/api/knowledge");
      const data = await r.json();
      if (!r.ok) throw Error(data.message);
      setCatalog(data);
    } catch {
      mutation.setError("操作已完成，但列表读取失败。请重新读取列表。");
    }
  }
  function open(type: NonNullable<typeof modal>) {
    if (mutation.uncertain) return;
    mutation.reset();
    setTitle(type === "domain-edit" ? domain?.title || "" : "");
    setDescription(type === "domain-edit" ? domain?.description || "" : "");
    setDomainId(domain?.id || catalog.domains[0]?.id || "");
    setImported(null);
    setNotice("");
    setModal(type);
  }
  function close() {
    if (mutation.busy || mutation.uncertain) {
      mutation.setError("请先确认本次保存结果，当前输入仍保留。");
      return;
    }
    const oldTitle = modal === "domain-edit" ? domain?.title || "" : "";
    const oldDescription =
      modal === "domain-edit" ? domain?.description || "" : "";
    if (
      modal !== "data" &&
      (title !== oldTitle || description !== oldDescription) &&
      !confirm("还未保存这些填写，关闭会放弃当前表单。仍要关闭吗？")
    )
      return;
    mutation.reset();
    setModal(null);
  }
  function create(event: React.FormEvent) {
    event.preventDefault();
    setNotice("");
    if (modal === "node-new") {
      const data: NodeData = {
        id: crypto.randomUUID(),
        domainId,
        title,
        summary: description,
        note: {
          id: crypto.randomUUID(),
          format: "markdown-math",
          formatVersion: 1,
          body: "",
        },
        sources: [],
      };
      void mutation.execute({ type: "node.create", data }, (result) => {
        setTitle("");
        setDescription("");
        setModal(null);
        leavingSaved.current = true;
        navigate(`/knowledge/${result.id}`);
      });
    } else {
      const data = {
        id: modal === "domain-edit" ? domain!.id : crypto.randomUUID(),
        title,
        description,
      };
      const operation =
        modal === "domain-edit"
          ? { type: "domain.update" as const, data, revision: domain!.revision }
          : { type: "domain.create" as const, data };
      void mutation.execute(operation, () => {
        setModal(null);
        setTitle("");
        setDescription("");
        setNotice("领域已保存");
        void refresh();
      });
    }
  }
  async function exportSaved() {
    try {
      const r = await fetch("/api/knowledge/export");
      const data = await r.json();
      if (!r.ok) {
        if (r.status === 401) mutation.setExpired(true);
        mutation.setError(data.message);
        return;
      }
      downloadJson(data, "learning-knowledge.json");
    } catch {
      mutation.setError("导出失败，没有生成备份文件，请重试。");
    }
  }
  async function pick(file?: File) {
    if (!file) return;
    setImported(null);
    try {
      if (file.size > 10 * 1024 * 1024) throw Error();
      const parsed = packageSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw Error();
      setImported(parsed.data);
      mutation.reset();
    } catch {
      mutation.setError(
        "文件格式、引用或大小不符合要求，未改动知识库。请选择本项目导出的知识包（不超过 10 MiB）。",
      );
    }
  }
  const downloadDraft = () =>
    downloadJson(
      { title, description, domainId, imported },
      "knowledge-form-draft.json",
    );
  return (
    <main id="main" className="knowledge-main" data-surface="desk">
      <div className="knowledge-heading">
        <div>
          <h1>我的知识</h1>
        </div>
        <nav className="knowledge-actions" aria-label="知识库操作">
          <button onClick={() => open("data")}>导入与导出</button>
          <button
            className="knowledge-primary"
            onClick={() => open("domain-new")}
          >
            ＋ 新建领域
          </button>
        </nav>
      </div>
      {notice && (
        <p className="knowledge-feedback" role="status">
          {notice}
        </p>
      )}
      {!modal && (
        <MutationFeedback mutation={mutation} onReload={() => void refresh()} />
      )}
      {!catalog.domains.length ? (
        <section className="knowledge-empty welcome-empty">
          <EmptyShelf />
          <div>
            <h2>给你的好奇，留一个位置。</h2>

            <button
              className="knowledge-primary"
              onClick={() => open("domain-new")}
            >
              建立第一个领域
            </button>
          </div>
        </section>
      ) : (
        <div className="knowledge-shell">
          <aside className="knowledge-sidebar">
            <p className="knowledge-sidebar-title">我的领域</p>
            <nav aria-label="领域目录">
              <a
                className={!domain ? "active" : ""}
                href="/knowledge"
                aria-current={!domain ? "page" : undefined}
              >
                <span>全部知识</span>
                <small>{catalog.nodes.length}</small>
              </a>
              {catalog.domains.map((d) => (
                <a
                  href={`/knowledge?domain=${d.id}`}
                  className={domain?.id === d.id ? "active" : ""}
                  aria-current={domain?.id === d.id ? "page" : undefined}
                  key={d.id}
                >
                  <span>{d.title}</span>
                  <small>
                    {catalog.nodes.filter((n) => n.domainId === d.id).length}
                  </small>
                </a>
              ))}
            </nav>
            <button
              className="knowledge-add-domain"
              onClick={() => open("domain-new")}
            >
              ＋ 添加领域
            </button>
          </aside>
          <section className="knowledge-shelf">
            <div className="knowledge-shelf-heading">
              <div>
                <h2>{domain?.title || "所有积累"}</h2>
                {domain?.description && <p>{domain.description}</p>}
              </div>
              <div className="knowledge-actions">
                {domain && (
                  <button
                    onClick={() => open("domain-edit")}
                    aria-label={`编辑领域 ${domain.title}`}
                  >
                    编辑领域
                  </button>
                )}
                <button
                  className="knowledge-primary"
                  onClick={() => open("node-new")}
                >
                  ＋ 添加知识
                </button>
              </div>
            </div>
            <label className="knowledge-search">
              <span>查找知识</span>
              <input
                type="search"
                name="knowledge-search"
                autoComplete="off"
                placeholder="搜索标题或概述…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            {nodes.length ? (
              <ul className="knowledge-list">
                {nodes.map((n) => (
                  <li key={n.id}>
                    <a href={`/knowledge/${n.id}`}>
                      <span className="knowledge-bookmark" aria-hidden="true" />
                      <div>
                        <span className="knowledge-node-domain">
                          {
                            catalog.domains.find((d) => d.id === n.domainId)
                              ?.title
                          }
                        </span>
                        <h3>{n.title}</h3>
                        {n.summary && <p>{n.summary}</p>}
                        <div className="knowledge-node-meta">
                          <span>{n.noteLength ? "已有笔记" : "待写笔记"}</span>
                          <span>{n.sourceCount} 份来源</span>
                          {n.relationCount > 0 && (
                            <span>{n.relationCount} 条关系</span>
                          )}
                          {n.originLessonId && (
                            <span className="knowledge-from-course">
                              来自课程
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="knowledge-open" aria-hidden="true">
                        ↗
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="knowledge-empty compact-empty">
                <EmptyShelf />
                <h3>{query ? "没有找到匹配的知识" : "从第一个知识点开始"}</h3>
                {query && <p>试试更短的关键词，或清空搜索。</p>}
                {!query && (
                  <button onClick={() => open("node-new")}>添加知识</button>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {modal && (
        <KnowledgeDialog
          title={
            modal === "domain-new"
              ? "建立一个领域"
              : modal === "domain-edit"
                ? "编辑领域"
                : modal === "node-new"
                  ? "留下一个知识点"
                  : "知识由你保管"
          }
          onClose={close}
        >
          <MutationFeedback mutation={mutation} onDraft={downloadDraft} />
          {modal === "data" ? (
            <div className="knowledge-data">
              <section>
                <h3>导出已保存的知识</h3>
                <p>
                  包含领域、知识、笔记原文、资料来源与关系。未保存的草稿需要单独下载。
                </p>
                <button onClick={() => void exportSaved()}>导出知识包</button>
              </section>
              <section>
                <h3>导入已有知识包</h3>
                <p>
                  相同内容会跳过；相同 ID
                  内容不同会整包拒绝，不覆盖现有内容。文件中的已删除内容可能被重新加入。
                </p>
                <label className="knowledge-file">
                  选择知识包
                  <input
                    name="knowledge-import"
                    aria-label="导入知识包"
                    type="file"
                    disabled={mutation.busy || mutation.uncertain}
                    accept="application/json,.json"
                    onChange={(e) => void pick(e.target.files?.[0])}
                  />
                </label>
                {imported && (
                  <div className="knowledge-import-review">
                    <p>
                      待导入 {imported.domains.length} 个领域、
                      {imported.nodes.length} 条知识、
                      {imported.relations.length} 条关系。
                    </p>
                    <button
                      className="knowledge-primary"
                      disabled={mutation.busy || mutation.uncertain}
                      onClick={() =>
                        void mutation.execute(
                          { type: "import", data: imported },
                          (r) => {
                            setImported(null);
                            setNotice(
                              `已加入 ${r.added} 条记录，跳过 ${r.skipped} 条相同记录（含领域和关系）。`,
                            );
                            void refresh();
                          },
                        )
                      }
                    >
                      {mutation.busy ? "导入中…" : "确认追加导入"}
                    </button>
                  </div>
                )}
              </section>
              {notice && <p role="status">{notice}</p>}
            </div>
          ) : (
            <form className="knowledge-form" onSubmit={create}>
              {modal === "node-new" && (
                <label>
                  所在领域
                  <select
                    name="domain"
                    disabled={mutation.busy || mutation.uncertain}
                    value={domainId}
                    onChange={(e) => setDomainId(e.target.value)}
                    autoComplete="off"
                    required
                  >
                    {catalog.domains.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {modal === "node-new" ? "知识标题" : "领域名称"}
                <input
                  name="title"
                  disabled={mutation.busy || mutation.uncertain}
                  autoComplete="off"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={modal === "node-new" ? 160 : 100}
                  required
                  placeholder={
                    modal === "node-new"
                      ? "例如：现金流与利润的区别…"
                      : "例如：行业研究、设计与表达…"
                  }
                />
              </label>
              <label>
                {modal === "node-new"
                  ? "一句自己的概述（选填）"
                  : "想在这个领域探索什么（选填）"}
                <textarea
                  name="description"
                  disabled={mutation.busy || mutation.uncertain}
                  autoComplete="off"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={1000}
                  rows={3}
                />
              </label>
              <div className="knowledge-form-footer">
                {modal === "domain-edit" && (
                  <button
                    type="button"
                    className="knowledge-danger"
                    disabled={mutation.busy}
                    onClick={() => {
                      if (
                        confirm(
                          "仅能删除空领域，删除后不会出现在目录中。确认删除？",
                        )
                      )
                        void mutation.execute(
                          {
                            type: "domain.delete",
                            id: domain!.id,
                            revision: domain!.revision,
                          },
                          () => {
                            setTitle("");
                            setDescription("");
                            setModal(null);
                            leavingSaved.current = true;
                            navigate("/knowledge");
                          },
                        );
                    }}
                  >
                    删除空领域
                  </button>
                )}
                <button
                  type="submit"
                  className="knowledge-primary"
                  disabled={mutation.busy || mutation.uncertain}
                >
                  {mutation.busy
                    ? "保存中…"
                    : modal === "node-new"
                      ? "创建并打开"
                      : "保存领域"}
                </button>
              </div>
            </form>
          )}
        </KnowledgeDialog>
      )}
    </main>
  );
}
