"use client";
import { useEffect, useRef, useState } from "react";
import { contentDomains, domainTitle } from "@/lib/content-pipeline/domains";
import type {
  TeachingDraft,
  ContentBlock,
} from "@/lib/content-pipeline/schema";
import { StudyNavigation } from "../pathways/navigation";
import { LessonArticle, LessonContents } from "../learning/lesson-article";
import { KnowledgeMarkdown } from "../knowledge/markdown";
import { TeachingEditor } from "./editor";
import { SourceHistory } from "./source-history";
type Topic = {
  id: string;
  lesson_id: string;
  title: string;
  summary: string;
  domain_ids: string[];
  topics: string[];
  status?: string;
  source_changed: boolean;
  course?:{courseId:string;courseTitle:string;title:string}|null;
};
type Source = {
  id: string;
  title: string;
  url: string;
  domainIds: string[];
  courses?:{id:string;title:string}[];
  status?: string;
  checked_at?: string;
  next_check_at?: string;
  error_code?: string;
};
type Catalog = {
  worker?: { status: string; lastSeen: string | null };
  sources: Source[];
  drafts: Topic[];
  published: Topic[];
  jobs: {
    id: string;
    source_id: string;
    status: string;
    error_code?: string;
    attempts: number;
    current: boolean;
  }[];
};
type Detail = {
  id: string;
  lessonId: string;
  status: string;
  draft: TeachingDraft;
  digest: string;
  lesson: string;
  source: {
    title: string;
    url: string;
    at: string;
    version: string;
    warnings: string[];
    blocks: (ContentBlock&{sourceTitle?:string;sourceUrl?:string})[];
  };
  sources?:{id:string;title:string;url:string;version:string;at:string}[];
  course?:{courseId:string;courseTitle:string;title:string}|null;
  sourceChanged: boolean;
  sourceStatus: string;
  omittedBlocks: number;
  reviewNote: string | null;
};
const labels: Record<string, string> = {
  pending: "等待检查",
  checking: "正在取得正文",
  ready: "正文已取得",
  unchanged: "与上次一致",
  limited: "正文不完整",
  failed: "未完成",
  queued: "等待整理",
  running: "正在整理讲解",
  review: "待核对",
  published: "已发布",
  superseded: "已有新版本",
};
const errors: Record<string, string> = {
  BODY_INCOMPLETE: "页面没有提供足够正文",
  FORMAT_NOT_CONNECTED: "这个来源格式还没有接入",
  CHARSET_NOT_CONNECTED: "需要补充字符编码支持",
  REDIRECT_REQUIRES_REVIEW: "页面转到其他来源，需要核对",
  PROCESSING_FAILED: "请求或处理未成功，可以重新检查",
  MODEL_INCOMPLETE: "模型未返回完整讲解，请重试整理",
  INVALID_SOURCE_REFERENCE: "草稿引用未通过核验",
  INSUFFICIENT_TEACHING: "讲解深度检查未通过",
  TIMEOUT: "来源响应超时",
  INTERRUPTED: "上次处理中断",
};
const describe = (code?: string) =>
  code
    ? errors[code] ||
      (/^HTTP_/.test(code)
        ? `来源返回 ${code.slice(5)}`
        : /^MODEL_HTTP_/.test(code)
          ? `模型服务返回 ${code.slice(11)}`
          : "处理尚未通过，请重试并核对来源")
    : "";
const date = (value?: string) =>
  value
    ? new Date(value).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "尚未检查";
const empty: Catalog = { sources: [], drafts: [], published: [], jobs: [] };
export function ContentUpdates({
  userId,
  initial,
}: {
  userId: string;
  initial: Catalog;
}) {
  const [catalog, setCatalog] = useState(initial),
    [tab, setTab] = useState<"published" | "review" | "sources">("published"),
    [domain, setDomain] = useState("all"),
    [detail, setDetail] = useState<Detail | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [token, setToken] = useState(""),
    [note, setNote] = useState(""),
    [checks, setChecks] = useState<string[]>([]),
    [locked, setLocked] = useState(false);
  const [editing, setEditing] = useState(false);
  const sequence = useRef(0),
    focus = useRef<HTMLHeadingElement>(null);
  async function api<T>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-Learning-User": userId,
        ...(token ? { "X-Content-Review-Token": token } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401) {
        setLocked(true);
        setToken("");
        setDetail(null);
        setCatalog(empty);
      }
      throw Error(result.message || "读取失败，请稍后重试。");
    }
    return result;
  }
  async function refresh() {
    try {
      setCatalog(await api<Catalog>("/api/content-updates"));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "读取失败。");
    }
  }
  useEffect(() => {
    const match = window.location.hash.match(/^#review=([a-f0-9]{64})$/);
    if (match) {
      setToken(match[1]);
      setTab("review");
      history.replaceState(
        {
          ...(typeof window.history.state === "object" && window.history.state
            ? window.history.state
            : {}),
          __NA: true,
        },
        "",
        location.pathname + location.search,
      );
    }
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 10000);
    return () => {
      clearInterval(timer);
      sequence.current++;
    };
    // This account is fixed for the lifetime of this page; server verifies it on every request.
  }, [userId]);
  async function openDraft(id: string) {
    const seq = ++sequence.current;
    setLoading(true);
    setMessage("");
    setNote("");
    setChecks([]);
    try {
      const d = await api<Detail>(`/api/content-updates?id=${id}`);
      if (seq === sequence.current) {
        setDetail(d);
        setTimeout(() => focus.current?.focus(), 0);
      }
    } catch (e) {
      if (seq === sequence.current)
        setMessage(e instanceof Error ? e.message : "读取未完成。");
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }
  async function requestCheck(sourceId: string | null) {
    setBusy(true);
    setMessage("");
    try {
      const r = await api<{ queued: number }>("/api/content-updates", {
        action: "refresh",
        sourceId,
      });
      setMessage(
        r.queued
          ? "已加入检查队列，进度会在这里更新。"
          : "来源已经在处理，或刚刚收到检查请求。",
      );
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "未能加入检查队列。");
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (!detail) return;
    setBusy(true);
    setMessage("");
    try {
      await api("/api/content-updates", {
        action: "publish",
        id: detail.id,
        digest: detail.digest,
        note,
        checks: Object.fromEntries(checks.map((k) => [k, true])),
      });
      setDetail({ ...detail, status: "published", reviewNote: note });
      setMessage("已发布。现在可以进入站内学习并保存练习。");
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "发布未完成。");
    } finally {
      setBusy(false);
    }
  }
  async function createRevision() {
    if (!detail) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ id: string }>("/api/content-updates", {
        action: "create-revision",
        id: detail.id,
        digest: detail.digest,
      });
      await openDraft(result.id);
      await refresh();
      setMessage("修订稿已准备好。原教材继续可用，重新核对并发布后才会更新。");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "修订稿未能创建。");
    } finally {
      setBusy(false);
    }
  }
  async function revise(draft: TeachingDraft, revisionNote: string) {
    if (!detail) return;
    setBusy(true);
    setMessage("");
    try {
      await api("/api/content-updates", {
        action: "revise",
        id: detail.id,
        digest: detail.digest,
        draft,
        note: revisionNote,
      });
      await openDraft(detail.id);
      setEditing(false);
      setMessage("修订已保存，请重新阅读并核对后发布。");
      await refresh();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "保存未完成，编辑内容仍保留。",
      );
    } finally {
      setBusy(false);
    }
  }
  const topics = (
    tab === "published"
      ? catalog.published
      : catalog.drafts.filter((d) => d.status === "review")
  ).filter((t) => domain === "all" || t.domain_ids.includes(domain));
  const sources = catalog.sources.filter(
    (s) => domain === "all" || s.domainIds.includes(domain),
  );
  return (
    <main className="study-main updates-page" id="main">
      <StudyNavigation />
      <header className="updates-heading">
        <div>
          <h1>知识更新</h1>
        </div>
        <a href="/" className="updates-back-link">
          返回首页
        </a>
      </header>
      {locked && (
        <p role="alert">
          账号已变更或登录失效，请<a href="/login">重新登录</a>后打开本页。
        </p>
      )}
      {message && (
        <p className="updates-message" role="status">
          {message}
        </p>
      )}
      {loading && <p role="status">正在打开讲解与来源…</p>}
      {editing && detail ? (
        <TeachingEditor
          initial={detail.draft}
          busy={busy}
          onSave={revise}
          onCancel={() => setEditing(false)}
        />
      ) : !detail ? (
        <>
          <div className="updates-controls">
            <div className="updates-tabs" aria-label="内容类型">
              {(
                [
                  ["published", "可学习专题"],
                  ["review", "待核对讲解"],
                  ["sources", "来源动态"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={tab === value}
                  onClick={() => {
                    setTab(value);
                    setMessage("");
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <label>
              领域
              <select
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              >
                <option value="all">全部领域</option>
                {contentDomains.map((d) => (
                  <option value={d.id} key={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {tab !== "sources" ? (
            <>
              {tab === "review" && (
                <p className="updates-intro">待核对，尚未发布。</p>
              )}
              {!!token && tab === "review" && (
                <p className="updates-maintainer">
                  本机维护模式：打开讲解后核对内容与出处，再填写结论并发布。
                </p>
              )}
              {topics.length ? (
                <div className="updates-topics">
                  {topics.map((t) => (
                    <article
                      key={t.id || t.lesson_id}
                      className="updates-topic"
                    >
                      <p className="updates-topic-domain">
                        {t.domain_ids.map(domainTitle).join(" / ")}
                      </p>
                      {t.course&&<a href={`/explore/${t.course.courseId}`}>{t.course.courseTitle}</a>}
                      <h2>
                        {tab === "published" ? (
                          <a href={`/learn/topics/${t.lesson_id}`}>{t.title}</a>
                        ) : (
                          t.title
                        )}
                      </h2>
                      <p>{t.summary}</p>
                      <div className="updates-keywords">
                        {t.topics.map((k) => (
                          <span key={k}>{k}</span>
                        ))}
                      </div>
                      {t.source_changed && (
                        <p className="updates-caution">
                          依据已有新版本，需要重新核对。
                        </p>
                      )}
                      <div className="updates-topic-action">
                        {token && tab === "published" && (
                          <button
                            disabled={loading || locked}
                            onClick={() => void openDraft(t.id)}
                          >
                            查看发布稿
                          </button>
                        )}
                        {tab === "published" ? (
                          <a href={`/learn/topics/${t.lesson_id}`}>
                            阅读并开始学习
                          </a>
                        ) : (
                          <button
                            disabled={loading || locked}
                            onClick={() => void openDraft(t.id)}
                          >
                            查看完整讲解
                          </button>
                        )}
                        <span>
                          {tab === "published" ? "编辑已核对" : "未发布草稿"}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="updates-empty">
                  <h2>
                    {tab === "published"
                      ? "新专题会从这里进入学习"
                      : "目前没有这一领域的待核对讲解"}
                  </h2>
                  <p>
                    {tab === "published"
                      ? "自动整理的内容先进入“待核对讲解”。核对后，会带着正文、例子和练习出现在这里。"
                      : "可以在来源动态查看正文获取和整理进度。没有取得正文的来源不会生成假讲解。"}
                  </p>
                  <div>
                    <button
                      onClick={() =>
                        setTab(tab === "published" ? "review" : "sources")
                      }
                    >
                      {tab === "published" ? "查看待核对讲解" : "查看来源动态"}
                    </button>
                    <a href="/courses">学习已有专题</a>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="updates-source-summary">
                <p>
                  服务运行时每天检查。内容没有变化就沿用原版；失败会保留上次结果。
                  <br />
                  <small>
                    手动检查也会重试上次未成功的整理任务，不读取你的私人资料。
                  </small>
                </p>
                <button
                  disabled={busy || locked}
                  onClick={() => void requestCheck(null)}
                >
                  检查全部来源
                </button>
              </div>
              {catalog.worker &&
                ["unavailable", "failed"].includes(catalog.worker.status) && (
                  <p role="status" className="updates-caution">
                    自动更新服务目前没有正常运行。检查请求会保留在队列中，请通过项目的一键启动入口重新打开服务；已有讲解和学习记录仍可使用。
                  </p>
                )}
              <div className="updates-source-list">
                {sources.map((s) => {
                  const job = catalog.jobs.find(
                    (j) => j.source_id === s.id && j.current,
                  );
                  return (
                    <article key={s.id}>
                      <div>
                        <h2>
                          <a href={s.url} target="_blank" rel="noreferrer">
                            {s.title}
                          </a>
                        </h2>
                        <p>{s.domainIds.map(domainTitle).join(" / ")}</p>
                        {!!s.courses?.length&&<div className="updates-courses">{s.courses.map(c=><a href={`/explore/${c.id}`} key={c.id}>{c.title} ↗</a>)}</div>}
                        <small>
                          上次检查 {date(s.checked_at)}
                          {s.next_check_at
                            ? `；下次 ${date(s.next_check_at)}`
                            : ""}
                        </small>
                      </div>
                      <div className="updates-source-status">
                        <strong>
                          {labels[s.status || "pending"] || "等待检查"}
                        </strong>
                        <span>{describe(s.error_code)}</span>
                        {job && (
                          <span>
                            {labels[job.status] || job.status}
                            {job.error_code
                              ? `：${describe(job.error_code)}`
                              : ""}
                          </span>
                        )}
                      </div>
                      <button
                        disabled={busy || locked || s.status === "checking"}
                        onClick={() => void requestCheck(s.id)}
                      >
                        重新检查
                      </button>
                      <SourceHistory sourceId={s.id} userId={userId} />
                    </article>
                  );
                })}
              </div>
              {!sources.length && (
                <p className="updates-empty">这个领域还没有登记来源。</p>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <button
            className="updates-back"
            onClick={() => {
              sequence.current++;
              setDetail(null);
              setMessage("");
            }}
          >
            返回内容目录
          </button>
          {!!token && detail.status === "review" && !detail.sourceChanged && (
            <button
              className="updates-back"
              onClick={() => {
                setEditing(true);
                setChecks([]);
                setNote("");
              }}
            >
              修订内容与分类
            </button>
          )}
          <div className="updates-reading-header">
            <p>{detail.draft.domainIds.map(domainTitle).join(" / ")}</p>
            <h2 tabIndex={-1} ref={focus}>
              {detail.draft.title}
            </h2>
            <p>{detail.draft.summary}</p>
            <span>
              {detail.status === "published"
                ? "此稿已发布"
                : "自动整理草稿，尚未发布"}
            </span>
          </div>
          <div className="updates-reading">
            <article>
              <LessonArticle source={detail.lesson} unitId={detail.lessonId} />
              <section className="updates-practice">
                <h2>检验自己是否会用</h2>
                <KnowledgeMarkdown
                  source={`${detail.draft.practice.task}\n\n${detail.draft.practice.inputs}`}
                />
                <details>
                  <summary>查看练习参考思路</summary>
                  <KnowledgeMarkdown source={detail.draft.practice.reference} />
                </details>
                <h3>换一个情境</h3>
                <KnowledgeMarkdown source={detail.draft.transfer.task} />
                <details>
                  <summary>查看变式参考思路</summary>
                  <KnowledgeMarkdown source={detail.draft.transfer.reference} />
                </details>
                <h3>判断是否做到了</h3>
                {detail.draft.criteria.map((c) => (
                  <div key={c.label}>
                    <strong>{c.label}</strong>
                    <p>{c.levels[2]}</p>
                  </div>
                ))}
              </section>
            </article>
            <aside className="updates-review">
              <div>
                <h3>本节目录</h3>
                <LessonContents
                  source={detail.lesson}
                  unitId={detail.lessonId}
                />
              </div>
              <div>
                <h3>核对依据</h3>
                <a href={detail.source.url} target="_blank" rel="noreferrer">
                  {detail.source.title}
                </a>
                <p>获取于 {date(detail.source.at)}</p>
                {detail.omittedBlocks > 0 && (
                  <p>本次整理只使用已选正文片段，未覆盖原材料的全部章节。</p>
                )}
                {detail.source.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
                {detail.sourceChanged && (
                  <p role="alert" className="updates-caution">
                    来源已经变化，此稿不能直接发布。
                  </p>
                )}
                {detail.source.blocks.map((b) => (
                  <details key={b.id}>
                    <summary>{b.heading || b.locator}</summary>
                    <p className="updates-evidence">{b.text}</p>
                  </details>
                ))}
              </div>
              {detail.status === "published" ? (
                <div>
                  <h3>已进入站内学习</h3>
                  <p>{detail.reviewNote}</p>
                  {!!token && !detail.sourceChanged && (
                    <button
                      disabled={busy || locked}
                      onClick={() => void createRevision()}
                    >
                      创建修订稿
                    </button>
                  )}
                  <a
                    className="updates-primary"
                    href={`/learn/topics/${detail.lessonId}`}
                  >
                    开始学习并保存练习
                  </a>
                </div>
              ) : token ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void publish();
                  }}
                >
                  <h3>核对并发布</h3>
                  <p>这是内容编辑核对，不会标记为专家审核。</p>
                  {(
                    [
                      ["explanation", "讲解完整，目标与内容一致"],
                      ["sources", "出处确实支持对应陈述"],
                      ["examples", "合成案例、计算和反例可核对"],
                      ["assessment", "练习、参考思路与评价一致"],
                      ["limits", "版本、授权和适用边界已检查"],
                    ] as const
                  ).map(([key, label]) => (
                    <label className="updates-check" key={key}>
                      <input
                        type="checkbox"
                        checked={checks.includes(key)}
                        onChange={(e) =>
                          setChecks((prev) =>
                            e.target.checked
                              ? [...prev, key]
                              : prev.filter((k) => k !== key),
                          )
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                  <label className="updates-note">
                    审核结论
                    <textarea
                      value={note}
                      minLength={12}
                      maxLength={2000}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="记录核对了什么、保留哪些限制。"
                      required
                    />
                  </label>
                  <button
                    className="updates-primary"
                    disabled={
                      busy ||
                      checks.length !== 5 ||
                      note.trim().length < 12 ||
                      detail.sourceChanged ||
                      locked ||
                      !["ready", "unchanged"].includes(detail.sourceStatus)
                    }
                  >
                    发布这份讲解
                  </button>
                </form>
              ) : (
                <p>这份草稿仍在核对中。发布后会提供学习与保存练习入口。</p>
              )}
            </aside>
          </div>
        </>
      )}
    </main>
  );
}
