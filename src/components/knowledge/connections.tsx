"use client";
import { useEffect, useMemo, useState } from "react";
import {
  sourceSchema,
  relationLabels,
  type NodeData,
  type Catalog,
  type Relation,
} from "@/lib/knowledge/schema";
import {
  SOURCE_ROLE_LABELS,
  SOURCE_ACCESS_LABELS,
  PUBLIC_LINK_ROLE_LABELS,
  parseSourceLocator,
  formatSourceLocator,
  isPublicLinkLocator,
  formatPublicLinkLocator,
  buildPublicLinkSourceUrl,
  extractPublicLinksFromNode,
  recommendPublicCandidatesForNote,
  searchPublicCatalogTargets,
  checkUrlDuplication,
  type SourceRole,
  type SourceAccess,
  type PublicLinkRole,
} from "@/lib/knowledge/public-links";

export function KnowledgeConnections({
  value,
  originLessonId,
  catalog,
  busy,
  onChange,
  onRelation,
  onRemoveRelation,
  onError,
  onStagedChange,
}: {
  value: NodeData;
  originLessonId?: string | null;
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
    [purpose, setPurpose] = useState(""),
    [sourceRole, setSourceRole] = useState<SourceRole>("supplement"),
    [sourceAccess, setSourceAccess] = useState<SourceAccess>("full_text"),
    [sourceVersion, setSourceVersion] = useState("");
  const [target, setTarget] = useState(""),
    [kind, setKind] = useState<Relation["kind"]>("related"),
    [reverse, setReverse] = useState(false),
    [reason, setReason] = useState("");
  const [editingSource, setEditingSource] = useState<string | null>(null);
  const [publicLinkRole, setPublicLinkRole] =
    useState<PublicLinkRole>("understanding");
  const [publicSearchQuery, setPublicSearchQuery] = useState("");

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
    setSourceRole("supplement");
    setSourceAccess("full_text");
    setSourceVersion("");
  }

  const externalSources = useMemo(
    () => value.sources.filter((s) => !isPublicLinkLocator(s.locator)),
    [value.sources],
  );

  const publicLinks = useMemo(
    () =>
      extractPublicLinksFromNode({
        originLessonId,
        sources: value.sources,
      }),
    [originLessonId, value.sources],
  );

  const candidates = useMemo(
    () =>
      recommendPublicCandidatesForNote(
        {
          ...value,
          originLessonId,
        },
        4,
      ),
    [value, originLessonId],
  );

  const searchedTargets = useMemo(
    () =>
      searchPublicCatalogTargets(
        publicSearchQuery,
        publicLinks.map((l) => l.unitId),
        6,
      ),
    [publicSearchQuery, publicLinks],
  );

  const dupCheck = useMemo(
    () =>
      checkUrlDuplication({
        rawUrl: url,
        currentNoteId: value.id,
        currentSources: value.sources,
        editingSourceId: editingSource,
        catalogNodes: catalog.nodes,
      }),
    [url, value.id, value.sources, editingSource, catalog.nodes],
  );

  const related = catalog.relations.filter(
      (r) => r.fromId === value.id || r.toId === value.id,
    ),
    otherNodes = catalog.nodes.filter((n) => n.id !== value.id);

  function bindPublicUnit(input: {
    unitId: string;
    unitTitle: string;
    kpId?: string;
    kpTitle?: string;
    reasonText?: string;
  }) {
    if (publicLinks.some((l) => l.unitId === input.unitId)) return;
    if (value.sources.length >= 32) {
      onError("每条知识最多记录 32 份来源/关联，请先整理已有条目。");
      return;
    }
    const newEntry = {
      id: crypto.randomUUID(),
      title: input.unitTitle.slice(0, 160),
      url: buildPublicLinkSourceUrl(input.unitId),
      locator: formatPublicLinkLocator({
        role: publicLinkRole,
        unitId: input.unitId,
        kpId: input.kpId,
      }),
      purpose: (
        input.reasonText ||
        (input.kpTitle
          ? `关联跨课唯一知识点：${input.kpTitle}`
          : `关联公共课程单元：${input.unitTitle}`)
      ).slice(0, 1000),
    };
    onChange({
      ...value,
      sources: [...value.sources, newEntry],
    });
  }

  function saveSource(event: React.FormEvent) {
    event.preventDefault();
    const formattedLocator = formatSourceLocator({
      role: sourceRole,
      access: sourceAccess,
      version: sourceVersion,
      locator,
    });
    const parsed = sourceSchema.safeParse({
      id: editingSource || crypto.randomUUID(),
      title: sourceTitle,
      url,
      locator: formattedLocator,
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
      <section
        className="knowledge-public-bridge"
        aria-label="与公共课程及跨课知识点关联"
      >
        <div className="knowledge-section-heading">
          <h2>公共课程与跨课知识点关联</h2>
          <span>{publicLinks.length} 项已绑定</span>
        </div>
        <p className="knowledge-help">
          将这篇私人笔记显式关联到平台公共课程单元与跨课唯一知识点（不会自动改写你的笔记正文）。关联后可在知识星图全景「我的状态」词云、详情抽屉与课程阅读页双向直达。
        </p>

        {publicLinks.length > 0 ? (
          <ul className="knowledge-public-link-list">
            {publicLinks.map((link) => (
              <li key={link.unitId} className="knowledge-public-link-card">
                <div className="knowledge-source-badges">
                  <span className="knowledge-meta-pill is-role">
                    {link.roleLabel}
                  </span>
                  <span className="knowledge-meta-pill">
                    {link.domainTitle} · {link.courseTitle}
                  </span>
                  {link.kpTitle && (
                    <span className="knowledge-meta-pill is-kp">
                      跨课唯一知识点：{link.kpTitle}
                    </span>
                  )}
                </div>
                <div className="knowledge-public-link-main">
                  <strong>{link.unitTitle}</strong>
                  {link.note && <p>{link.note}</p>}
                </div>
                <div className="knowledge-actions">
                  <a
                    className="knowledge-pill-link"
                    href={`/learn/topics/${encodeURIComponent(link.unitId)}`}
                  >
                    阅读公共课讲解 →
                  </a>
                  <a
                    className="knowledge-pill-link"
                    href={`/star-map?layer=public&focus=${encodeURIComponent(`lesson:${link.unitId}`)}`}
                  >
                    在公共星图定位
                  </a>
                  {link.sourceId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        onChange({
                          ...value,
                          sources: value.sources.filter(
                            (s) => s.id !== link.sourceId,
                          ),
                        });
                      }}
                    >
                      解除关联
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="knowledge-soft-empty">
            尚未绑定公共课程单元或跨课知识点。可从下方智能推荐候选一键确认绑定，或展开搜索绑定。
          </p>
        )}

        <div className="knowledge-public-role-bar">
          <span>绑定角色：</span>
          <div
            className="knowledge-pill-group"
            role="radiogroup"
            aria-label="公共课程绑定角色"
          >
            {(
              Object.entries(PUBLIC_LINK_ROLE_LABELS) as [
                PublicLinkRole,
                string,
              ][]
            ).map(([rKey, rLabel]) => (
              <button
                key={rKey}
                type="button"
                disabled={busy}
                aria-pressed={publicLinkRole === rKey}
                className={`knowledge-choice-pill ${publicLinkRole === rKey ? "is-active" : ""}`}
                onClick={() => setPublicLinkRole(rKey)}
              >
                {rLabel}
              </button>
            ))}
          </div>
        </div>

        {candidates.length > 0 && (
          <div className="knowledge-candidate-box">
            <h3>智能推荐关联候选（需您确认后绑定）</h3>
            <ul className="knowledge-candidate-list">
              {candidates.map((cand) => (
                <li key={cand.unitId}>
                  <div className="knowledge-candidate-info">
                    <div className="knowledge-source-badges">
                      <span className="knowledge-meta-pill">
                        {cand.domainTitle} · {cand.courseTitle}
                      </span>
                      {cand.kpTitle && (
                        <span className="knowledge-meta-pill is-kp">
                          知识点：{cand.kpTitle}
                        </span>
                      )}
                    </div>
                    <strong>{cand.unitTitle}</strong>
                    <small>{cand.matchReason}</small>
                  </div>
                  <button
                    type="button"
                    className="knowledge-primary"
                    disabled={busy}
                    onClick={() =>
                      bindPublicUnit({
                        unitId: cand.unitId,
                        unitTitle: cand.unitTitle,
                        kpId: cand.kpId,
                        kpTitle: cand.kpTitle,
                        reasonText: cand.matchReason,
                      })
                    }
                  >
                    ＋ 确认绑定
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <details className="knowledge-disclosure">
          <summary>手动搜索并绑定公共课程单元或跨课知识点</summary>
          <div className="knowledge-public-search-panel">
            <label className="knowledge-public-search-field">
              <span>搜索课程单元、概念或跨课知识点</span>
              <input
                type="search"
                value={publicSearchQuery}
                disabled={busy}
                onChange={(e) => setPublicSearchQuery(e.target.value)}
                placeholder="输入关键词，例如：SQL、滑点、估值、Agent、销售…"
              />
            </label>
            <ul className="knowledge-candidate-list">
              {searchedTargets.map((item) => (
                <li key={item.unitId}>
                  <div className="knowledge-candidate-info">
                    <div className="knowledge-source-badges">
                      <span className="knowledge-meta-pill">
                        {item.domainTitle} · {item.courseTitle}
                      </span>
                      {item.kpTitle && (
                        <span className="knowledge-meta-pill is-kp">
                          知识点：{item.kpTitle}
                        </span>
                      )}
                    </div>
                    <strong>{item.unitTitle}</strong>
                    <small>核心概念：{item.concepts.join(" · ")}</small>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      bindPublicUnit({
                        unitId: item.unitId,
                        unitTitle: item.unitTitle,
                        kpId: item.kpId,
                        kpTitle: item.kpTitle,
                      })
                    }
                  >
                    ＋ 绑定此单元
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </details>
      </section>

      <section>
        <div className="knowledge-section-heading">
          <h2>资料来源</h2>
          <span>{externalSources.length} 份</span>
        </div>
        <p className="knowledge-help">
          留下出处，以及它帮助你理解了什么。这里保存你填写的说明，不会自动读取链接正文。
        </p>
        {externalSources.length ? (
          <ul className="knowledge-source-list">
            {externalSources.map((s) => {
              const meta = parseSourceLocator(s.locator);
              return (
                <li key={s.id}>
                  <div className="knowledge-source-badges">
                    <span className="knowledge-meta-pill is-role">
                      {meta.roleLabel}
                    </span>
                    <span
                      className={`knowledge-meta-pill is-access-${meta.access}`}
                    >
                      {meta.accessLabel}
                    </span>
                    {meta.version && (
                      <span className="knowledge-meta-pill is-version">
                        版本：{meta.version}
                      </span>
                    )}
                  </div>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.title}
                    <span aria-hidden="true"> ↗</span>
                    <span className="visually-hidden">（在新标签页打开）</span>
                  </a>
                  <span className="knowledge-source-url">{s.url}</span>
                  {meta.cleanLocator && <p>定位：{meta.cleanLocator}</p>}
                  {s.purpose && <p>{s.purpose}</p>}
                  <div className="knowledge-actions">
                    <button
                      disabled={busy}
                      onClick={() => {
                        setEditingSource(s.id);
                        setSourceTitle(s.title);
                        setUrl(s.url);
                        setLocator(meta.cleanLocator);
                        setPurpose(s.purpose);
                        setSourceRole(meta.role);
                        setSourceAccess(meta.access);
                        setSourceVersion(meta.version);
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
              );
            })}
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
            {dupCheck && (
              <div className="knowledge-url-dup-hint" role="status">
                {dupCheck.inCurrentNote && (
                  <p>💡 当前笔记已收录过相同链接的来源。</p>
                )}
                {dupCheck.publicMatches.map((m) => (
                  <div key={m.unitId} className="knowledge-url-dup-row">
                    <p>
                      💡 该链接在公共课《{m.unitTitle}》
                      {m.kpTitle ? `（知识点：${m.kpTitle}）` : ""}中已收录。
                    </p>
                    {!publicLinks.some((l) => l.unitId === m.unitId) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          bindPublicUnit({
                            unitId: m.unitId,
                            unitTitle: m.unitTitle,
                            kpId: m.kpId,
                            kpTitle: m.kpTitle,
                            reasonText: `与公共课共享来源《${m.materialTitle}》`,
                          })
                        }
                      >
                        同时绑定该公共课单元
                      </button>
                    )}
                  </div>
                ))}
                {dupCheck.privateMatches.map((pm) => (
                  <p key={pm.nodeId}>
                    💡 该链接在您的另一篇私人笔记{" "}
                    <a href={`/knowledge/${pm.nodeId}`}>《{pm.nodeTitle}》</a>{" "}
                    中已收录。
                  </p>
                ))}
              </div>
            )}
            <div className="knowledge-meta-selector">
              <span>材料角色</span>
              <div
                className="knowledge-pill-group"
                role="radiogroup"
                aria-label="材料角色"
              >
                {(
                  Object.entries(SOURCE_ROLE_LABELS) as [SourceRole, string][]
                ).map(([rKey, rLabel]) => (
                  <button
                    key={rKey}
                    type="button"
                    disabled={busy}
                    aria-pressed={sourceRole === rKey}
                    className={`knowledge-choice-pill ${sourceRole === rKey ? "is-active" : ""}`}
                    onClick={() => setSourceRole(rKey)}
                  >
                    {rLabel}
                  </button>
                ))}
              </div>
            </div>
            <div className="knowledge-meta-selector">
              <span>可获取程度</span>
              <div
                className="knowledge-pill-group"
                role="radiogroup"
                aria-label="可获取程度"
              >
                {(
                  Object.entries(SOURCE_ACCESS_LABELS) as [
                    SourceAccess,
                    string,
                  ][]
                ).map(([aKey, aLabel]) => (
                  <button
                    key={aKey}
                    type="button"
                    disabled={busy}
                    aria-pressed={sourceAccess === aKey}
                    className={`knowledge-choice-pill ${sourceAccess === aKey ? "is-active" : ""}`}
                    onClick={() => setSourceAccess(aKey)}
                  >
                    {aLabel}
                  </button>
                ))}
              </div>
            </div>
            <label>
              版本或年份标记（选填，如 PG 17、React 19、2026版）
              <input
                name="source-version"
                disabled={busy}
                autoComplete="off"
                value={sourceVersion}
                onChange={(e) => setSourceVersion(e.target.value)}
                maxLength={32}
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
                maxLength={150}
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
