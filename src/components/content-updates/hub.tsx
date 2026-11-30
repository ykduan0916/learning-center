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
  kind?: "html" | "rss" | "atom" | "arxiv" | "github_release" | "openalex";
  authorityTier?: "S1" | "S2" | "S3";
  cadence?: "daily" | "weekly" | "monthly";
  publisher?: string;
  isCore?: boolean;
  evolutionMode?:
    | "off"
    | "spec_standard"
    | "milestone_release"
    | "curated_editorial"
    | "academic_high_signal";
  evolutionEnabled?: boolean;
  courses?: { id: string; title: string }[];
  status?: string;
  checked_at?: string;
  next_check_at?: string;
  error_code?: string;
};
type DeltaPatch = {
  id: string;
  source_id: string;
  source_title: string;
  source_publisher: string;
  source_kind: string;
  domain_ids: string[];
  target_course_ids: string[];
  target_courses: { id: string; title: string }[];
  target_lesson_ids: string[];
  authority_tier: "S1" | "S2" | "S3";
  change_kind:
    | "new_research"
    | "new_release"
    | "standard_update"
    | "policy_shift"
    | "correction";
  title: string;
  source_url: string;
  published_at: string | null;
  key_changes: string[];
  prior_delta: string;
  study_takeaway: string;
  synthesizer: string;
  status: "review" | "published" | "dismissed";
  review_note: string | null;
  created_at: string;
  user_decision?: "adopted" | "dismissed" | null;
  user_note_id?: string | null;
};
type Catalog = {
  worker?: { status: string; lastSeen: string | null };
  sources: Source[];
  deltas?: DeltaPatch[];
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
  NON_PUBLIC_ADDRESS: "本地代理虚拟解析或非公网地址（云端抓取不受影响）",
  SOURCE_TOO_LARGE: "来源页面超过 2 MiB 限额，未抓取全文",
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
const SOURCE_KIND_TEXT: Record<string, string> = {
  html: "权威文档",
  rss: "RSS 订阅流",
  atom: "Atom 订阅流",
  arxiv: "arXiv 论文流",
  github_release: "GitHub 版本发布",
  openalex: "OpenAlex 高引学术流",
};
const EVOLUTION_MODE_SHORT: Record<string, string> = {
  off: "经典教材参考",
  spec_standard: "协议标准演进",
  milestone_release: "里程碑版本",
  curated_editorial: "深度博客",
  academic_high_signal: "学术高引流",
};
const CADENCE_TEXT: Record<string, string> = {
  daily: "每日增量",
  weekly: "每周检查",
  monthly: "每月复核",
};
const CHANGE_KIND_TEXT: Record<string, string> = {
  new_research: "高引前沿论文",
  new_release: "里程碑版本",
  standard_update: "标准协议演进",
  policy_shift: "监管/央行研究",
  correction: "口径修订",
};
const empty: Catalog = {
  sources: [],
  deltas: [],
  drafts: [],
  published: [],
  jobs: [],
};
export function ContentUpdates({
  userId,
  isAdmin = false,
  initial,
}: {
  userId: string;
  isAdmin?: boolean;
  initial: Catalog;
}) {
  const [catalog, setCatalog] = useState(initial),
    [tab, setTab] = useState<"published" | "deltas" | "review" | "sources">(
      (initial.deltas ?? []).some((d) => d.status === "published")
        ? "deltas"
        : "published",
    ),
    [domain, setDomain] = useState("all"),
    [sourceScope, setSourceScope] = useState<"core" | "active" | "all">("core"),
    [deltaView, setDeltaView] = useState<
      "all" | "pending" | "adopted" | "dismissed"
    >("all"),
    [deltaBusyId, setDeltaBusyId] = useState<string | null>(null),
    [deltaNotes, setDeltaNotes] = useState<Record<string, string>>({}),
    [detail, setDetail] = useState<Detail | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [token, setToken] = useState(""),
    [note, setNote] = useState(""),
    [checks, setChecks] = useState<string[]>([]),
    [locked, setLocked] = useState(false);
  const [editing, setEditing] = useState(false);
  const canReview = Boolean(token || isAdmin);
  const sequence = useRef(0),
    focus = useRef<HTMLHeadingElement>(null);
  async function api<T>(
    path: string,
    body?: unknown,
    timeoutMs = 20000,
  ): Promise<T> {
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-Learning-User": userId,
        ...(token ? { "X-Content-Review-Token": token } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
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
  async function syncIncremental(opts?: {
    sourceId?: string;
    domainId?: string;
  }) {
    setBusy(true);
    setMessage("正在按双闸门规则检查已认证权威源的高认知价值演进…");
    try {
      const r = await api<{
        busy: boolean;
        cooldownActive?: boolean;
        lastCheckedAt?: string;
        checkedSources: number;
        newItems: number;
        createdPatches: number;
        filteredNoise?: number;
        failedSources: number;
        e2eSkipped?: boolean;
      }>(
        "/api/content-updates",
        {
          action: "sync-incremental",
          tier: "core",
          ...(opts?.sourceId ? { sourceId: opts.sourceId } : {}),
          ...(opts?.domainId && opts.domainId !== "all"
            ? { domainId: opts.domainId }
            : {}),
          maxSources: opts?.sourceId ? 1 : 4,
        },
        58000,
      );
      if (r.e2eSkipped) {
        setMessage("当前为隔离测试环境，已跳过外部网络抓取。");
      } else if (r.cooldownActive) {
        setMessage(
          `权威源刚刚于 ${date(r.lastCheckedAt)} 检查过，当前已是最新状态（系统每周一也会自动更新）。`,
        );
      } else if (r.busy) {
        setMessage("另一项演进同步任务正在运行中，请稍候刷新查看。");
      } else {
        setMessage(
          `检查完成：扫描 ${r.checkedSources} 个已认证高信号源，新增 ${r.createdPatches} 条高认知价值演进${r.filteredNoise ? `，双闸门自动过滤 ${r.filteredNoise} 条低价值噪音` : ""}${r.failedSources ? `（${r.failedSources} 个暂不可达）` : ""}。`,
        );
        if (r.createdPatches > 0) setTab("deltas");
      }
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "演进检查未完成。");
    } finally {
      setBusy(false);
    }
  }
  async function decideDeltaForMe(
    deltaId: string,
    decision: "adopted" | "dismissed" | "clear",
    saveToKnowledge = false,
  ) {
    setDeltaBusyId(deltaId);
    setMessage("");
    try {
      const res = await api<{
        deltaId: string;
        decision: "adopted" | "dismissed" | null;
        noteId: string | null;
        noteCreated: boolean;
      }>("/api/content-updates", {
        action: "user-delta-decision",
        deltaId,
        decision,
        saveToKnowledge,
      });
      if (decision === "adopted" && saveToKnowledge) {
        setMessage(
          res.noteCreated
            ? "已核验并收进「我的知识」，保留原始权威出处链接（不影响其他学习者）。"
            : "已标记采纳，并关联你已保存的个人知识笔记。",
        );
      } else if (decision === "adopted") {
        setMessage("已标记为「我已采纳」。");
      } else if (decision === "dismissed") {
        setMessage("已仅对你本人隐藏，其他学习者不受影响；随时可在「我已隐藏」恢复。");
      } else {
        setMessage("已恢复为待我核验状态。");
      }
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "个人核验操作未完成。");
    } finally {
      setDeltaBusyId(null);
    }
  }
  async function reviewDelta(
    id: string,
    decision: "published" | "dismissed",
  ) {
    const reviewNote =
      (deltaNotes[id] || "").trim() ||
      (decision === "published"
        ? "已核对原始权威出处与摘要，确认挂载至关联课程。"
        : "与当前核心课程目标相关度较低，暂不挂载。");
    setBusy(true);
    setMessage("");
    try {
      await api("/api/content-updates", {
        action: "review-delta",
        id,
        decision,
        note: reviewNote,
      });
      setMessage(
        decision === "published"
          ? "增量演进补丁已核验发布，现已自动挂载到对应课程与单元阅读页。"
          : "该条增量动态已归档不挂载。",
      );
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "审核操作未完成。");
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
  const domainDeltas = (catalog.deltas ?? []).filter(
    (d) =>
      (domain === "all" || d.domain_ids.includes(domain)) &&
      (d.status === "published" || (canReview && d.status === "review")),
  );
  const publishedDomainDeltas = domainDeltas.filter(
    (d) => d.status === "published",
  );
  const legacyReviewCount = domainDeltas.filter(
    (d) => d.status === "review",
  ).length;
  const deltas = domainDeltas.filter((d) => {
    if (d.status === "review") return deltaView === "all";
    if (deltaView === "all") return d.user_decision !== "dismissed";
    if (deltaView === "pending") return !d.user_decision;
    if (deltaView === "adopted") return d.user_decision === "adopted";
    return d.user_decision === "dismissed";
  });
  const tabCounts = {
    published: catalog.published.filter(
      (t) => domain === "all" || t.domain_ids.includes(domain),
    ).length,
    deltas: publishedDomainDeltas.filter((d) => d.user_decision !== "dismissed")
      .length,
    review: catalog.drafts.filter(
      (d) =>
        d.status === "review" &&
        (domain === "all" || d.domain_ids.includes(domain)),
    ).length,
    sources: catalog.sources.filter(
      (s) => domain === "all" || s.domainIds.includes(domain),
    ).length,
  };
  const deltaCounts = {
    all: publishedDomainDeltas.filter((d) => d.user_decision !== "dismissed")
      .length,
    pending: publishedDomainDeltas.filter((d) => !d.user_decision).length,
    adopted: publishedDomainDeltas.filter((d) => d.user_decision === "adopted")
      .length,
    dismissed: publishedDomainDeltas.filter(
      (d) => d.user_decision === "dismissed",
    ).length,
  };
  const sources = catalog.sources.filter(
    (s) =>
      (domain === "all" || s.domainIds.includes(domain)) &&
      (sourceScope === "all" ||
        (sourceScope === "core" && s.isCore !== false) ||
        (sourceScope === "active" &&
          s.evolutionEnabled !== false &&
          Boolean(s.evolutionMode && s.evolutionMode !== "off"))),
  );
  return (
    <main className="study-main updates-page" id="main">
      <StudyNavigation />
      <header className="updates-heading">
        <div>
          <h1>知识更新</h1>
        </div>
        <a href={isAdmin ? "/admin" : "/"} className="updates-back-link">
          {isAdmin ? "返回管理控制台" : "返回首页"}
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
                  ["deltas", "前沿知识演进"],
                  ["published", "可学习专题"],
                  ["review", "待核对讲解"],
                  ["sources", "来源动态"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={tab === value}
                  data-updates-tab={value}
                  onClick={() => {
                    setTab(value);
                    setMessage("");
                  }}
                >
                  {label}
                  {tabCounts[value] > 0 && (
                    <span className="updates-tab-count" aria-hidden="true">
                      {tabCounts[value]}
                    </span>
                  )}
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
                    {d.tier === "core" ? "★ " : ""}
                    {d.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {tab === "deltas" ? (
            <section
              className="updates-deltas-wrap"
              data-testid="updates-deltas-panel"
            >
              <div className="updates-source-summary">
                <p>
                  <strong>
                    权威前沿知识演进（OpenAlex 高引论文 · 开放协议标准 · 里程碑版本 · 深度博客）
                  </strong>
                  <br />
                  <small>
                    经已认证来源与双闸门（规则去噪 + 认知四问）筛选，不改写经典教材底稿；你可以对照原文自主核验，一键收进「我的知识」或仅对自己隐藏。
                  </small>
                </p>
                <div className="updates-summary-actions">
                  <button
                    type="button"
                    disabled={busy || locked}
                    data-testid="sync-incremental-btn"
                    onClick={() =>
                      void syncIncremental({
                        domainId: domain !== "all" ? domain : undefined,
                      })
                    }
                  >
                    {busy ? "正在检查演进…" : "检查最新演进"}
                  </button>
                  {isAdmin && (
                    <a href="/admin" className="updates-back-link">
                      管理权威来源 →
                    </a>
                  )}
                </div>
              </div>
              <div className="updates-subfilter" role="group" aria-label="个人核验筛选">
                {(
                  [
                    ["all", "全部可见"],
                    ["pending", "待我核验"],
                    ["adopted", "我已采纳"],
                    ["dismissed", "我已隐藏"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={deltaView === v}
                    data-delta-filter={v}
                    onClick={() => setDeltaView(v)}
                  >
                    {label}
                    <span className="updates-tab-count" aria-hidden="true">
                      {deltaCounts[v]}
                    </span>
                  </button>
                ))}
              </div>
              {isAdmin && legacyReviewCount > 0 && (
                <p className="updates-reviewer-hint" role="note">
                  检测到 {legacyReviewCount} 条旧版待核对草稿，可在{" "}
                  <a href="/admin">管理控制台 → 知识来源治理</a> 一键归档清理。
                </p>
              )}
              {deltas.length ? (
                <div className="updates-delta-grid">
                  {deltas.map((d) => (
                    <article
                      key={d.id}
                      className={`updates-delta-card is-${d.user_decision || d.status}`}
                      data-testid="delta-patch-card"
                    >
                      <div className="updates-delta-badges">
                        <span
                          className={`updates-tier-pill is-${d.authority_tier.toLowerCase()}`}
                        >
                          {d.authority_tier}
                        </span>
                        <span className="updates-kind-pill">
                          {CHANGE_KIND_TEXT[d.change_kind] || d.change_kind}
                        </span>
                        <span className="updates-pub-label">
                          {d.source_publisher}
                        </span>
                        {d.user_decision === "adopted" ? (
                          <span className="updates-status-pill is-adopted">
                            {d.user_note_id ? "已收进我的知识 ✓" : "我已采纳 ✓"}
                          </span>
                        ) : d.user_decision === "dismissed" ? (
                          <span className="updates-status-pill is-dismissed">
                            仅对我隐藏
                          </span>
                        ) : d.status === "review" ? (
                          <span className="updates-status-pill">旧版待清理草稿</span>
                        ) : (
                          <span className="updates-status-pill">待我核验</span>
                        )}
                      </div>
                      <h2>
                        <a href={d.source_url} target="_blank" rel="noreferrer">
                          {d.title} ↗
                        </a>
                      </h2>
                      <p className="updates-topic-domain">
                        {d.domain_ids.map(domainTitle).join(" / ")}
                        {d.published_at ? ` · ${d.published_at.slice(0, 10)}` : ""}
                      </p>
                      <p className="updates-provenance-note">
                        来源已认证 · 模型提炼摘要，请对照
                        <a href={d.source_url} target="_blank" rel="noreferrer">
                          原文出处
                        </a>
                        核验
                      </p>
                      {d.key_changes.length > 0 && (
                        <ul className="updates-delta-bullets">
                          {d.key_changes.map((c, idx) => (
                            <li key={idx}>{c}</li>
                          ))}
                        </ul>
                      )}
                      {d.prior_delta && (
                        <p className="updates-delta-note">
                          <strong>基线差异：</strong>
                          {d.prior_delta}
                        </p>
                      )}
                      {d.study_takeaway && (
                        <p className="updates-delta-note">
                          <strong>核验建议：</strong>
                          {d.study_takeaway}
                        </p>
                      )}
                      {d.target_courses.length > 0 && (
                        <div className="updates-courses">
                          {d.target_courses.map((c) => (
                            <a href={`/explore/${c.id}`} key={c.id}>
                              关联课程：{c.title} →
                            </a>
                          ))}
                        </div>
                      )}
                      {d.status === "published" && (
                        <div
                          className="updates-learner-actions"
                          data-testid="delta-learner-actions"
                        >
                          {d.user_decision !== "adopted" ? (
                            <>
                              <button
                                type="button"
                                className="is-primary"
                                disabled={deltaBusyId === d.id || locked}
                                data-delta-adopt-note={d.id}
                                onClick={() =>
                                  void decideDeltaForMe(d.id, "adopted", true)
                                }
                              >
                                {deltaBusyId === d.id
                                  ? "保存中…"
                                  : "核验并收进我的知识"}
                              </button>
                              <button
                                type="button"
                                className="is-secondary"
                                disabled={deltaBusyId === d.id || locked}
                                data-delta-adopt={d.id}
                                onClick={() =>
                                  void decideDeltaForMe(d.id, "adopted", false)
                                }
                              >
                                标记已采纳
                              </button>
                            </>
                          ) : (
                            <>
                              {d.user_note_id ? (
                                <a
                                  href={`/knowledge/${encodeURIComponent(d.user_note_id)}`}
                                  className="updates-note-link"
                                  data-delta-note-link={d.id}
                                >
                                  打开已收录笔记 →
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  className="is-primary"
                                  disabled={deltaBusyId === d.id || locked}
                                  data-delta-adopt-note={d.id}
                                  onClick={() =>
                                    void decideDeltaForMe(d.id, "adopted", true)
                                  }
                                >
                                  补充收进我的知识
                                </button>
                              )}
                              <button
                                type="button"
                                className="is-ghost"
                                disabled={deltaBusyId === d.id || locked}
                                onClick={() =>
                                  void decideDeltaForMe(d.id, "clear", false)
                                }
                              >
                                取消已采纳
                              </button>
                            </>
                          )}
                          {d.user_decision !== "dismissed" ? (
                            <button
                              type="button"
                              className="is-ghost"
                              disabled={deltaBusyId === d.id || locked}
                              data-delta-dismiss={d.id}
                              title="仅对你本人隐藏，不影响其他学习者"
                              onClick={() =>
                                void decideDeltaForMe(d.id, "dismissed", false)
                              }
                            >
                              暂不关注
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="is-secondary"
                              disabled={deltaBusyId === d.id || locked}
                              data-delta-restore={d.id}
                              onClick={() =>
                                void decideDeltaForMe(d.id, "clear", false)
                              }
                            >
                              恢复显示
                            </button>
                          )}
                        </div>
                      )}
                      {d.status === "review" && canReview && (
                        <div className="updates-delta-review">
                          <input
                            type="text"
                            placeholder="填写简短核验意见（可选）"
                            value={deltaNotes[d.id] ?? ""}
                            onChange={(e) =>
                              setDeltaNotes((prev) => ({
                                ...prev,
                                [d.id]: e.target.value,
                              }))
                            }
                          />
                          <div className="updates-delta-review-btns">
                            <button
                              type="button"
                              disabled={busy}
                              data-delta-publish={d.id}
                              onClick={() => void reviewDelta(d.id, "published")}
                            >
                              核验并发布
                            </button>
                            <button
                              type="button"
                              className="is-secondary"
                              disabled={busy}
                              onClick={() => void reviewDelta(d.id, "dismissed")}
                            >
                              归档清理
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="updates-empty">
                  <h2>
                    {deltaView === "adopted"
                      ? "你还没有采纳过前沿演进"
                      : deltaView === "dismissed"
                        ? "当前没有已隐藏的演进条目"
                        : "当前领域暂无新的高信号前沿演进"}
                  </h2>
                  <p>
                    {deltaView === "adopted"
                      ? "在「全部可见」中对照原文核验任意高信号演进，点击「核验并收进我的知识」即可沉淀为你的个人笔记。"
                      : deltaView === "dismissed"
                        ? "你选择「暂不关注」的条目仅对你本人隐藏，并会保留在这里供随时恢复。"
                        : "系统每周一会自动扫描已认证的高信号源并经双闸门过滤，你也可以点击上方「检查最新演进」手动检查。"}
                  </p>
                </div>
              )}
            </section>
          ) : tab !== "sources" ? (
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
                  <strong>权威知识来源目录（持续演进高信号源 · 经典教材参考出处）</strong>
                  <br />
                  <small>
                    经认证的高信号源按周自动追踪并经双闸门过滤，经典教材参考源保持稳定不推日常噪音；绝不读取你的私人笔记。
                  </small>
                </p>
                <div className="updates-summary-actions">
                  <button
                    type="button"
                    disabled={busy || locked}
                    onClick={() =>
                      void syncIncremental({
                        domainId: domain !== "all" ? domain : undefined,
                      })
                    }
                  >
                    检查高信号演进
                  </button>
                  <button
                    type="button"
                    className="is-secondary"
                    disabled={busy || locked}
                    onClick={() => void requestCheck(null)}
                  >
                    检查全部来源
                  </button>
                </div>
              </div>
              <div className="updates-subfilter" role="group" aria-label="来源分层筛选">
                {(
                  [
                    ["core", "一级核心工作技能"],
                    ["active", "仅持续演进高信号源"],
                    ["all", "全部已登记来源"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={sourceScope === v}
                    onClick={() => setSourceScope(v)}
                  >
                    {label}
                  </button>
                ))}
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
                        <div className="updates-delta-badges">
                          {s.authorityTier && (
                            <span
                              className={`updates-tier-pill is-${s.authorityTier.toLowerCase()}`}
                            >
                              {s.authorityTier}
                            </span>
                          )}
                          {s.kind && (
                            <span className="updates-kind-pill">
                              {SOURCE_KIND_TEXT[s.kind] || s.kind}
                            </span>
                          )}
                          {s.evolutionMode && (
                            <span
                              className={`updates-mode-pill ${s.evolutionEnabled !== false && s.evolutionMode !== "off" ? "is-active" : "is-ref"}`}
                            >
                              {s.evolutionEnabled === false
                                ? "已停用"
                                : EVOLUTION_MODE_SHORT[s.evolutionMode] ||
                                  s.evolutionMode}
                            </span>
                          )}
                          {s.cadence && (
                            <span className="updates-pub-label">
                              {CADENCE_TEXT[s.cadence] || s.cadence}
                            </span>
                          )}
                          {s.publisher && (
                            <span className="updates-pub-label">
                              {s.publisher}
                            </span>
                          )}
                        </div>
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
                        onClick={() =>
                          s.kind && s.kind !== "html"
                            ? void syncIncremental({ sourceId: s.id })
                            : void requestCheck(s.id)
                        }
                      >
                        {s.kind && s.kind !== "html" ? "立即增量拉取" : "重新检查"}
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
