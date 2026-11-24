"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  emptyRoute,
  routePlanSchema,
  routePackageSchema,
  validateRouteReferences,
  type RoutePlan,
  type RouteCatalog,
  type RouteDetail,
  type RouteResult,
  type RouteOperation,
  type RoutePackage,
  type ImportPreview,
  type RouteInspection,
  type RouteContext,
} from "@/lib/routes/schema";
import { inspectRoute } from "@/lib/routes/inspect";
import { useRouteWrite } from "./use-route-write";
import { Field, GoalEditor } from "./fields";
import { MaterialEditor } from "./materials";
import { ArrangementEditor } from "./arrangement";
import { KnowledgeDialog } from "../knowledge/dialog";
import { downloadJson } from "../knowledge/use-mutation";
import { AuthForm } from "../auth-form";
import { UpdateSearchSource } from "../search/update-source";
type Draft = { plan: RoutePlan; revision: number };
const tabs = ["目标与起点", "材料", "学习安排", "检查与版本"];
export function RouteWorkspace({
  initial,
  userId,
  initialRoute,
}: {
  initial: RouteCatalog;
  userId: string;
  initialRoute?: string;
}) {
  const [catalog, setCatalog] = useState(initial),
    [draft, setDraft] = useState<Draft | null>(null),
    [baseline, setBaseline] = useState(""),
    [detail, setDetail] = useState<RouteDetail | null>(null),
    [version, setVersion] = useState(0),
    [tab, setTab] = useState(0),
    [query, setQuery] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(false),
    [dialog, setDialog] = useState<"files" | "confirm" | "delete" | null>(null),
    [pkg, setPkg] = useState<RoutePackage | null>(null),
    [preview, setPreview] = useState<ImportPreview | null>(null),
    [restoreConsent, setRestoreConsent] = useState(false),
    [loaded, setLoaded] = useState(false);
  const current = useRef(draft);
  current.current = draft;
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const key = `learning-route:draft:${userId}`,
    signal = `learning-route:changed:${userId}`;
  const headers = { "X-Learning-User": userId };
  const dirty =
    !!draft && version === 0 && JSON.stringify(draft.plan) !== baseline;
  const plan = version > 0 ? detail?.plan : draft?.plan;
  const parsed = useMemo(() => {
    if (!plan) return null;
    try {
      const p = routePlanSchema.parse(plan);
      validateRouteReferences(p);
      return { plan: p, inspection: inspectRoute(p, catalog.context) };
    } catch {
      return null;
    }
  }, [plan, catalog.context]);
  async function request(url: string, options?: RequestInit) {
    const r = await fetch(url, {
        cache: "no-store",
        ...options,
        headers: { ...headers, ...options?.headers },
        signal: AbortSignal.timeout(12000),
      }),
      v = await r.json();
    if (!r.ok) {
      if (r.status === 401) mutation.setExpired(true);
      throw Error(v.message || "暂时无法读取，草稿仍保留。");
    }
    return v;
  }
  async function refresh() {
    try {
      const c = await request("/api/routes");
      setCatalog(c);
      return c as RouteCatalog;
    } catch (e) {
      mutation.setError((e as Error).message);
      return null;
    }
  }
  async function open(id: string, targetVersion = 0, force = false) {
    if (
      !force &&
      dirty &&
      !window.confirm("离开当前未保存草稿？可以取消并先下载草稿。")
    )
      return;
    setLoading(true);
    mutation.setError("");
    try {
      const d: RouteDetail = await request(
        `/api/routes/${id}?version=${targetVersion}`,
      );
      setDetail(d);
      setVersion(targetVersion);
      setDraft({ plan: d.plan, revision: d.revision });
      setBaseline(JSON.stringify(d.plan));
      setCatalog((c) => ({ ...c, context: d.context }));
      sessionStorage.removeItem(key);
      if (!targetVersion) setTab(0);
    } catch (e) {
      mutation.setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function onSaved(result: RouteResult, op: RouteOperation) {
    if (op.type === "save") {
      const latest = current.current;
      const normalized = routePlanSchema.safeParse(latest?.plan);
      const changedWhileSaving =
        latest?.plan.id === op.plan.id &&
        JSON.stringify(normalized.success ? normalized.data : latest.plan) !==
          JSON.stringify(op.plan);
      const next = {
        plan: changedWhileSaving ? latest!.plan : op.plan,
        revision: result.revision!,
      };
      setDraft(next);
      setBaseline(JSON.stringify(op.plan));
      try {
        if (changedWhileSaving)
          sessionStorage.setItem(key, JSON.stringify(next));
        else sessionStorage.removeItem(key);
      } catch {
        setNotice("本机草稿缓存不可用，请下载草稿保留。");
      }
    } else if (op.type === "confirm") {
      setDialog(null);
      setNotice(`已固定版本 ${result.version}；这不表示专业审核或已经掌握。`);
      await open(op.id, result.version, true);
    } else if (op.type === "delete") {
      setDraft(null);
      setDetail(null);
      setVersion(0);
      setDialog(null);
      sessionStorage.removeItem(key);
      setNotice("路线已删除，原笔记保留。以后可明确确认导入旧文件恢复计划。");
    } else {
      setDialog(null);
      setPkg(null);
      setPreview(null);
      setNotice(
        `新增 ${result.added} 条，恢复 ${result.restored} 条，跳过 ${result.skipped} 条相同路线。来源缺口请重新核对。`,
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
    await refresh();
  }
  const mutation = useRouteWrite(userId, onSaved),
    locked = mutation.busy || !!mutation.pending || mutation.expired || loading,
    editingLocked =
      mutation.expired ||
      loading ||
      ((mutation.busy || !!mutation.pending) &&
        mutation.pending?.operation.type !== "save");
  function change(p: RoutePlan) {
    if (version || editingLocked) return;
    const d = { plan: p, revision: draft?.revision ?? 0 };
    setDraft(d);
    setNotice("");
    try {
      sessionStorage.setItem(key, JSON.stringify(d));
    } catch {
      setNotice("本机草稿缓存不可用，请下载草稿后保存。");
    }
  }
  function save() {
    if (draft && parsed && version === 0)
      mutation.execute({
        type: "save",
        revision: draft.revision,
        plan: parsed.plan,
      });
  }
  function create() {
    if (locked) return;
    if (dirty && !window.confirm("离开未保存草稿？建议先下载保留。")) return;
    const d = { plan: emptyRoute(crypto.randomUUID()), revision: 0 };
    setDraft(d);
    setDetail(null);
    setVersion(0);
    setBaseline("");
    setTab(0);
    setNotice("");
    mutation.setError("");
    sessionStorage.setItem(key, JSON.stringify(d));
  }
  useEffect(() => {
    try {
      const raw = JSON.parse(sessionStorage.getItem(key) ?? "null"),
        p = routePlanSchema.safeParse(raw?.plan);
      if (p.success && Number.isInteger(raw.revision) && raw.revision >= 0) {
        if (initial.deletedIds.includes(p.data.id)) {
          sessionStorage.removeItem(key);
          setNotice("这条路线已删除，本机旧草稿已清理。");
        } else {
          setDraft({ plan: p.data, revision: raw.revision });
          setBaseline("");
          const known = initial.routes.find((r) => r.id === p.data.id);
          if (known && known.revision !== raw.revision)
            mutation.setError(
              "本机草稿与服务端修订不同。请下载草稿后读回当前版本，未自动覆盖。",
            );
          else setNotice("已找回本机未提交草稿，将按原修订保存。");
        }
      }
    } catch {}
    setLoaded(true);
    if (initialRoute && !sessionStorage.getItem(key)) void open(initialRoute);
    else if (initialRoute)
      setNotice(
        "已保留未提交的本机草稿；请先处理草稿，再从左侧打开搜索到的路线。",
      );
  }, [key]);
  useEffect(() => {
    if (!loaded || !dirty || locked || mutation.error || !parsed) return;
    const timer = setTimeout(save, 1000);
    return () => clearTimeout(timer);
  }, [loaded, dirty, locked, mutation.error, draft, parsed]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (
        (current.current &&
          JSON.stringify(current.current.plan) !== baselineRef.current) ||
        mutation.pending
      ) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [mutation.pending]);
  useEffect(() => {
    const focus = () => void refresh();
    const changed = (e: StorageEvent) => {
      if (e.key !== signal) return;
      try {
        const v = JSON.parse(e.newValue ?? "{}");
        if (v.deleted && current.current?.plan.id === v.id) {
          sessionStorage.removeItem(key);
          setDraft(null);
          setDetail(null);
          setVersion(0);
          mutation.clearPending();
          setNotice("另一处删除了这条路线，本机旧草稿已清理。");
        }
        void refresh();
      } catch {}
    };
    window.addEventListener("focus", focus);
    window.addEventListener("storage", changed);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("storage", changed);
    };
  }, [userId]);
  async function loadFile(file: File) {
    setLoading(true);
    setPreview(null);
    setPkg(null);
    setRestoreConsent(false);
    mutation.setError("");
    try {
      if (file.size > 9 * 1024 * 1024) throw Error("文件超过9 MiB，未导入。");
      const data = routePackageSchema.parse(JSON.parse(await file.text()));
      const p: ImportPreview = await request("/api/routes/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview", package: data }),
      });
      setPkg(data);
      setPreview(p);
    } catch (e) {
      mutation.setError(
        e instanceof Error && !("issues" in e)
          ? e.message
          : "路线文件格式不正确，未导入。",
      );
    } finally {
      setLoading(false);
    }
  }
  const route = plan ? catalog.routes.find((r) => r.id === plan.id) : null;
  return (
    <main id="main" tabIndex={-1} className="knowledge-main route-main">
      <nav className="route-top-nav" aria-label="学习空间">
        <a href="/profile">个人起点</a>
        <a href="/knowledge">我的知识</a>
        <span aria-current="page">学习路线</span>
        <a href="/memory">学习记忆</a>
      </nav>
      <div className="route-page-heading">
        <div>
          <h1>我的学习路线</h1>
        </div>
        <div className="route-actions">
          <button
            type="button"
            className="knowledge-primary"
            disabled={locked}
            onClick={create}
          >
            新建路线
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setDialog("files");
              setPreview(null);
              setPkg(null);
              setRestoreConsent(false);
            }}
          >
            路线文件
          </button>
        </div>
      </div>
      {notice && (
        <p className="route-notice" role="status">
          {notice}
        </p>
      )}
      {mutation.error && (
        <div className="route-error" role="alert">
          <p>{mutation.error}</p>
          <div className="route-actions">
            {mutation.pending && (
              <button
                type="button"
                disabled={mutation.busy}
                onClick={() => void mutation.retry()}
              >
                重试原请求
              </button>
            )}
            {draft && (
              <button
                type="button"
                onClick={() =>
                  downloadJson(
                    {
                      format: "learning-center/route-draft",
                      version: 1,
                      ...draft,
                    },
                    "路线未保存草稿.json",
                  )
                }
              >
                下载当前草稿
              </button>
            )}
            {draft && route && !mutation.pending && (
              <button
                type="button"
                disabled={locked}
                onClick={() => void open(draft.plan.id)}
              >
                读回已保存版本
              </button>
            )}
          </div>
        </div>
      )}
      {mutation.expired && (
        <section className="route-reauth">
          <h2>重新登录原账号</h2>
          <AuthForm onSuccess={() => void mutation.resume()} />
          <button type="button" onClick={() => void mutation.resume()}>
            已登录，继续原操作
          </button>
        </section>
      )}
      <div className="route-workspace">
        <aside className="route-library">
          <label htmlFor="route-search">查找自己的路线</label>
          <input
            id="route-search"
            name="route-search"
            type="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="按名称或主题查找"
          />
          <nav aria-label="我的路线">
            {catalog.routes
              .filter((r) =>
                `${r.title} ${r.topic}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((r) => (
                <button
                  type="button"
                  key={r.id}
                  disabled={locked}
                  aria-pressed={r.id === plan?.id}
                  onClick={() => void open(r.id)}
                >
                  <strong>{r.title || "未命名路线"}</strong>
                  <span>{r.topic || "主题待定"}</span>
                  <small>
                    {r.versionCount
                      ? `${r.versionCount} 个固定版本`
                      : "正在编排"}
                  </small>
                </button>
              ))}
          </nav>
        </aside>
        <section className="route-paper" aria-label="路线工作区">
          {!plan ? (
            <div className="route-welcome">
              <div className="route-path-illustration" aria-hidden="true">
                <span>目标</span>
                <i />
                <span>材料</span>
                <i />
                <span>检验</span>
              </div>
              <h2>
                资料很多，
                <br />
                先走通一小段。
              </h2>

              <button
                type="button"
                className="knowledge-primary"
                disabled={locked}
                onClick={create}
              >
                规划第一条路线
              </button>
            </div>
          ) : (
            <>
              <header className="route-paper-heading">
                <div>
                  <h2>{plan.title || "还没命名的路线"}</h2>
                  <span className="route-status" role="status">
                    {version
                      ? `固定版本 ${version}`
                      : mutation.expired
                        ? "等待重新登录，草稿保留"
                        : mutation.error
                          ? "保存未完成，草稿保留"
                          : mutation.busy
                            ? "保存中…"
                            : dirty
                              ? parsed
                                ? "编辑中，稍后自动保存"
                                : "编辑中，需修正输入"
                              : draft?.revision
                                ? "已保存到账号"
                                : "新草稿"}
                  </span>
                </div>
                <div className="route-actions">
                  {version ? (
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => void open(plan.id, 0, true)}
                    >
                      回到当前草稿
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={locked || !dirty || !parsed}
                        onClick={save}
                      >
                        保存草稿
                      </button>
                      <button
                        type="button"
                        disabled={locked || !draft?.revision || dirty}
                        onClick={() => setDialog("delete")}
                      >
                        删除路线
                      </button>
                    </>
                  )}
                </div>
              </header>
              {!version && (
                <div className="route-actions route-search-actions">
                  <UpdateSearchSource
                    userId={userId}
                    documentKey={`route:${plan.id}`}
                    disabled={locked || dirty || !draft?.revision}
                  />
                  <a href="/search">找回资料</a>
                </div>
              )}
              {version ? (
                <ReadVersion
                  detail={detail!}
                  context={catalog.context}
                  inspection={parsed?.inspection ?? detail!.inspection}
                />
              ) : (
                <>
                  <div className="route-tabs" aria-label="路线编辑区域">
                    {tabs.map((label, i) => (
                      <button
                        type="button"
                        key={label}
                        aria-pressed={tab === i}
                        onClick={() => setTab(i)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {!parsed && (
                    <p className="route-error">
                      当前字段或内部引用不完整，暂未自动保存。请检查链接格式、重复关系或替代步骤。
                    </p>
                  )}
                  <fieldset
                    className="route-form-lock"
                    disabled={editingLocked}
                  >
                    {tab === 0 && (
                      <GoalEditor
                        plan={plan}
                        context={catalog.context}
                        change={change}
                      />
                    )}
                    {tab === 1 && (
                      <MaterialEditor
                        plan={plan}
                        context={catalog.context}
                        change={change}
                      />
                    )}
                    {tab === 2 && (
                      <ArrangementEditor
                        plan={plan}
                        context={catalog.context}
                        change={change}
                      />
                    )}
                    {tab === 3 && (
                      <div className="route-panel">
                        <h2>检查这条路线的依据</h2>
                        <Field
                          label="为什么这样排序"
                          value={plan.orderingBasis}
                          multiline
                          onChange={(orderingBasis) =>
                            change({ ...plan, orderingBasis })
                          }
                        />
                        <Field
                          label="为什么选择这些材料"
                          value={plan.materialsBasis}
                          multiline
                          onChange={(materialsBasis) =>
                            change({ ...plan, materialsBasis })
                          }
                        />
                        <Field
                          label="本次修订原因"
                          value={plan.revisionReason}
                          limit={1000}
                          onChange={(revisionReason) =>
                            change({ ...plan, revisionReason })
                          }
                        />
                        {parsed && (
                          <Inspection inspection={parsed.inspection} />
                        )}
                        <button
                          type="button"
                          className="knowledge-primary"
                          disabled={
                            dirty ||
                            !draft?.revision ||
                            parsed?.inspection.readiness !== "structure_ready"
                          }
                          onClick={() => setDialog("confirm")}
                        >
                          确认并固定这个版本
                        </button>
                        <p className="route-muted">
                          固定的是计划。以后可以改草稿并生成新版本，旧版保留。
                        </p>
                      </div>
                    )}
                  </fieldset>
                </>
              )}
              {detail?.versions.length || route?.versionCount ? (
                <div className="route-version-strip">
                  <span>已固定版本</span>
                  {(detail?.versions ?? []).map((v) => (
                    <button
                      type="button"
                      key={v.version}
                      disabled={locked}
                      aria-pressed={version === v.version}
                      onClick={() => void open(plan.id, v.version)}
                    >
                      版本 {v.version}
                    </button>
                  ))}
                  {!detail?.versions.length && (
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() =>
                        void open(plan.id, route?.latestVersion ?? 0)
                      }
                    >
                      查看版本
                    </button>
                  )}
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
      {dialog === "confirm" && draft && (
        <KnowledgeDialog
          title="固定这个计划版本"
          onClose={() => !locked && setDialog(null)}
        >
          <p>
            结构检查已通过，内容仍是私人探索，未经专业审核和试学。此操作不会记录掌握、成绩或游戏奖励。
          </p>
          <p>继续后，后续编辑保存在草稿中，不改写这个版本。</p>
          <button
            type="button"
            className="knowledge-primary"
            disabled={locked || dirty}
            onClick={() =>
              mutation.execute({
                type: "confirm",
                id: draft.plan.id,
                revision: draft.revision,
                acknowledgeExploration: true,
              })
            }
          >
            确认固定版本
          </button>
        </KnowledgeDialog>
      )}
      {dialog === "delete" && draft && (
        <KnowledgeDialog
          title="删除这条路线"
          onClose={() => !locked && setDialog(null)}
        >
          <p>将删除路线草稿、步骤和已保存的计划版本，原笔记与独立成果保留。</p>
          <p>
            以后可以主动导入旧路线文件，明确确认后恢复其中的计划。已删笔记不会因此恢复；历史备份按14天规则保留。
          </p>
          <button
            type="button"
            className="route-danger"
            disabled={locked}
            onClick={() =>
              mutation.execute({
                type: "delete",
                id: draft.plan.id,
                revision: draft.revision,
              })
            }
          >
            确认删除路线
          </button>
        </KnowledgeDialog>
      )}
      {dialog === "files" && (
        <KnowledgeDialog
          title="路线文件"
          onClose={() => !locked && setDialog(null)}
        >
          <p>导出已保存的计划与固定版本，不包含账号、学习成绩或笔记正文。</p>
          <button
            type="button"
            disabled={locked}
            onClick={async () => {
              setLoading(true);
              try {
                downloadJson(
                  await request("/api/routes/export"),
                  "我的学习路线.json",
                );
              } catch (e) {
                mutation.setError((e as Error).message);
              } finally {
                setLoading(false);
              }
            }}
          >
            导出已保存路线
          </button>
          <hr />
          <label className="route-field">
            选择路线文件
            <input
              type="file"
              accept="application/json,.json"
              disabled={locked || dirty}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadFile(f);
                e.target.value = "";
              }}
            />
          </label>
          {dirty && <p>先保存或保留当前草稿，再导入文件。</p>}
          {preview && pkg && (
            <>
              <ul className="route-import-list">
                {preview.items.map((i) => (
                  <li key={i.id}>
                    <strong>{i.title || "未命名路线"}</strong>
                    <span>
                      {i.action === "restore"
                        ? "曾删除 · 将恢复"
                        : i.action === "skip"
                          ? "相同内容 · 跳过"
                          : "将新增"}{" "}
                      / {i.gaps} 项待核对
                    </span>
                  </li>
                ))}
              </ul>
              <p>
                来源按当前账号重新核对；已删笔记不会恢复，缺失位置仍显示缺口。同ID不同内容会整包拒绝。
              </p>
              {preview.items.some((i) => i.action === "restore") && (
                <label className="route-check">
                  <input
                    type="checkbox"
                    checked={restoreConsent}
                    onChange={(e) => setRestoreConsent(e.target.checked)}
                  />
                  我确认恢复上面曾删除的路线
                </label>
              )}
              <button
                type="button"
                className="knowledge-primary"
                disabled={
                  locked ||
                  (preview.items.some((i) => i.action === "restore") &&
                    !restoreConsent)
                }
                onClick={() =>
                  mutation.execute({
                    type: "import",
                    package: pkg,
                    stateToken: preview.stateToken,
                    restoreDeletedIds: preview.items
                      .filter((i) => i.action === "restore")
                      .map((i) => i.id),
                  })
                }
              >
                确认导入路线
              </button>
            </>
          )}
        </KnowledgeDialog>
      )}
    </main>
  );
}
function Inspection({ inspection: i }: { inspection: RouteInspection }) {
  return (
    <section className="route-inspection">
      <div className="route-inspection-heading">
        <strong>
          {i.readiness === "structure_ready" ? "结构齐备" : "还有内容需要补齐"}
        </strong>
        <span>私人探索 · 未专业审核</span>
      </div>
      <p>
        {i.estimate.complete
          ? `预计 ${i.estimate.min}—${i.estimate.max} 分钟，尚未试学。`
          : "时间尚未估计完整，不给出整条路线耗时承诺。"}
      </p>
      {i.gaps.length ? (
        <ul>
          {i.gaps.map((g, index) => (
            <li key={index}>
              <span className={`route-gap-tag ${g.level}`}>
                {g.level === "blocking" ? "待补齐" : "待核对"}
              </span>
              <div>
                <strong>{g.message}</strong>
                <p>{g.nextAction}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>当前结构检查未发现缺口。教学质量、专业正确性和学习收益仍需验证。</p>
      )}
    </section>
  );
}
function ReadVersion({
  detail: d,
  inspection,
  context,
}: {
  detail: RouteDetail;
  inspection: RouteInspection;
  context: RouteContext;
}) {
  const [selected, setSelected] = useState(d.plan.steps[0]?.id ?? "");
  const s = d.plan.steps.find((s) => s.id === selected) ?? d.plan.steps[0];
  return (
    <div className="route-panel">
      <p className="route-muted">
        此版本只读。来源可用性按当前状态检查，正文不会藏在计划副本中。
      </p>
      <h3>期望成果</h3>
      <p>{d.plan.outcome}</p>
      <div className="route-inner-split">
        <nav className="route-item-list" aria-label="固定版步骤">
          {d.plan.stages
            .flatMap((stage) =>
              d.plan.steps.filter((s) => s.stageId === stage.id),
            )
            .map((s, i) => (
              <button
                type="button"
                key={s.id}
                aria-pressed={selected === s.id}
                onClick={() => setSelected(s.id)}
              >
                {i + 1}. {s.title || "未命名步骤"}
              </button>
            ))}
        </nav>
        {s && (
          <div>
            <h3>{s.title}</h3>
            <h4>做什么</h4>
            <p>{s.action}</p>
            <h4>留下什么</h4>
            <p>{s.output}</p>
            <h4>怎样判断</h4>
            <ul>
              {s.assessment.criteria.map((c) => (
                <li key={c.id}>
                  {c.dimension}：{c.description}
                </li>
              ))}
            </ul>
            <h4>材料位置</h4>
            {s.materials.map((l) => {
              const m = d.plan.materials.find((m) => m.id === l.materialId)!;
              const source = m.source;
              const note =
                source.type === "note" &&
                context.notes.find(
                  (n) =>
                    n.noteId === source.noteId && n.nodeId === source.nodeId,
                );
              const href =
                source.type === "external"
                  ? source.url
                  : note
                    ? `/knowledge/${note.nodeId}`
                    : null;
              return (
                <div className="route-subsection" key={l.materialId}>
                  <p>
                    {m.title}：{l.locator}。{l.purpose}
                  </p>
                  {href ? (
                    <a href={href} target="_blank" rel="noreferrer">
                      打开材料（新窗口）
                    </a>
                  ) : (
                    <span className="route-muted">来源已删除或未接回</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <h3>编排依据</h3>
      <p>{d.plan.orderingBasis}</p>
      <p>{d.plan.materialsBasis}</p>
      <Inspection inspection={inspection} />
    </div>
  );
}
