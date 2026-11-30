"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/components/auth-form";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import {
  defaultAvatarForUser,
  findAvatarPreset,
  isCustomAvatarDataUrl,
} from "@/lib/account/avatar";
import type {
  AdminOverview,
  AdminSystemStatus,
  ManagedUserPageItem,
  ManagedUsersPageResult,
} from "@/lib/account/admin";

type AdminTab = "overview" | "users" | "updates" | "system";

function SmallAvatar({
  image,
  isAdmin,
  size = 30,
}: {
  image: string | null | undefined;
  isAdmin: boolean;
  size?: number;
}) {
  const custom = isCustomAvatarDataUrl(image) ? image! : null;
  const preset = findAvatarPreset(image) ?? defaultAvatarForUser(isAdmin);
  return (
    <span
      className="adm-avatar"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {custom ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={custom} alt="" width={size} height={size} />
      ) : (
        <span
          className="adm-avatar-preset"
          style={{
            background: preset.gradient,
            fontSize: Math.round(size * 0.52),
          }}
        >
          {preset.icon}
        </span>
      )}
    </span>
  );
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "暂无记录";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso.slice(0, 10);
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatShortDay(isoDate: string): string {
  return isoDate.slice(5);
}

export function AdminConsole({
  adminUser,
  initialOverview,
  initialUsersPage,
  initialSystemStatus,
}: {
  adminUser: { id: string; name: string; image: string | null };
  initialOverview: AdminOverview;
  initialUsersPage: ManagedUsersPageResult;
  initialSystemStatus: AdminSystemStatus;
}) {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [overview, setOverview] = useState<AdminOverview>(initialOverview);
  const [usersPage, setUsersPage] =
    useState<ManagedUsersPageResult>(initialUsersPage);
  const [systemStatus, setSystemStatus] =
    useState<AdminSystemStatus>(initialSystemStatus);

  // 用户管理筛选与服务端分页状态
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "learner" | "admin">("all");
  const [sortBy, setSortBy] = useState<"created_desc" | "created_asc" | "name_asc">(
    "created_desc",
  );
  const [page, setPage] = useState(initialUsersPage.page);
  const [pageSize, setPageSize] = useState(initialUsersPage.pageSize);
  const [jumpInput, setJumpInput] = useState("");
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [usersNotice, setUsersNotice] = useState("");

  // 防误删二次确认弹窗
  const [deleteTarget, setDeleteTarget] = useState<ManagedUserPageItem | null>(
    null,
  );
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // 一键切换本人账号
  const [switchBusy, setSwitchBusy] = useState(false);
  const [globalNotice, setGlobalNotice] = useState("");
  const [globalError, setGlobalError] = useState("");

  // 安全与系统状态：改密 & SMTP 探活
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNotice, setPwNotice] = useState("");
  const [pwError, setPwError] = useState("");
  const [mailTestBusy, setMailTestBusy] = useState(false);

  const firstRenderRef = useRef(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.ok) {
        setOverview((await res.json()) as AdminOverview);
      }
    } catch {}
  }, []);

  const fetchUsersPage = useCallback(
    async (opts?: {
      q?: string;
      role?: "all" | "learner" | "admin";
      sort?: "created_desc" | "created_asc" | "name_asc";
      page?: number;
      pageSize?: number;
    }) => {
      setUsersLoading(true);
      setUsersError("");
      try {
        const qVal = opts?.q ?? debouncedQuery;
        const roleVal = opts?.role ?? roleFilter;
        const sortVal = opts?.sort ?? sortBy;
        const pageVal = opts?.page ?? page;
        const sizeVal = opts?.pageSize ?? pageSize;
        const params = new URLSearchParams();
        if (qVal) params.set("q", qVal);
        params.set("role", roleVal);
        params.set("sort", sortVal);
        params.set("page", String(pageVal));
        params.set("pageSize", String(sizeVal));
        const res = await fetch(`/api/admin/users?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          setUsersError("用户列表加载失败，请刷新重试。");
          return;
        }
        const data = (await res.json()) as ManagedUsersPageResult;
        setUsersPage(data);
        if (data.page !== pageVal) setPage(data.page);
      } catch {
        setUsersError("网络波动，无法加载用户列表。");
      } finally {
        setUsersLoading(false);
      }
    },
    [debouncedQuery, roleFilter, sortBy, page, pageSize],
  );

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    void fetchUsersPage();
  }, [fetchUsersPage]);

  async function handleSwitchToOwner() {
    setSwitchBusy(true);
    setGlobalError("");
    setGlobalNotice("");
    try {
      const res = await fetch("/api/admin/switch-to-owner", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        redirectTo?: string;
      };
      if (!res.ok || !data.ok) {
        setGlobalError(data.message || "切换至本人学习账号失败。");
        setSwitchBusy(false);
        return;
      }
      location.assign(data.redirectTo || "/");
    } catch {
      setGlobalError("暂时连接不上服务，请稍后重试。");
      setSwitchBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const res = await fetch(
        `/api/account/users/${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        deletedEmail?: string;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setDeleteError(data.message || "注销用户失败，请稍后重试。");
        return;
      }
      const deletedMail = data.deletedEmail || deleteTarget.email;
      setDeleteTarget(null);
      setDeleteConfirmEmail("");
      setUsersNotice(`已永久注销用户账号：${deletedMail}`);
      await Promise.all([fetchUsersPage(), fetchOverview()]);
    } catch {
      setDeleteError("暂时连接不上服务，注销操作未执行。");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handlePasswordChange(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPwError("");
    setPwNotice("");
    if (newPassword.length < 12 || newPassword.length > 128) {
      setPwError("新密码长度需为 12—128 位。");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError("两次输入的新密码不一致。");
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setPwError(data.message || "密码修改失败，请检查当前密码。");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPwNotice(data.message || "管理员密码已更新。");
    } catch {
      setPwError("暂时连接不上服务，请稍后重试。");
    } finally {
      setPwBusy(false);
    }
  }

  async function handleTestMail() {
    setMailTestBusy(true);
    try {
      const res = await fetch("/api/admin/system-status", { method: "POST" });
      if (res.ok) {
        setSystemStatus((await res.json()) as AdminSystemStatus);
      }
    } finally {
      setMailTestBusy(false);
    }
  }

  async function handleSignOut() {
    try {
      await authClient.signOut();
    } finally {
      location.assign("/admin/login");
    }
  }

  const pendingReviewsTotal =
    overview.updates.pendingDeltaReviews + overview.updates.pendingDraftReviews;
  const maxTrend = Math.max(
    1,
    ...overview.registrationsTrend.map((d) => d.count),
  );
  const startIndex =
    usersPage.total === 0 ? 0 : (usersPage.page - 1) * usersPage.pageSize + 1;
  const endIndex = Math.min(
    usersPage.total,
    usersPage.page * usersPage.pageSize,
  );

  function selectTab(next: AdminTab) {
    setTab(next);
    setMobileNavOpen(false);
    if (next === "overview") void fetchOverview();
    if (next === "users") void fetchUsersPage();
  }

  function handlePageJump(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const target = Math.floor(Number(jumpInput));
    if (Number.isFinite(target) && target >= 1 && target <= usersPage.totalPages) {
      setPage(target);
      setJumpInput("");
    }
  }

  return (
    <div className="admin-shell" data-testid="admin-console-shell">
      {/* 手机端顶部管理条 */}
      <header className="admin-mobile-bar">
        <div className="admin-mobile-brand">
          <span className="admin-brand-dot" aria-hidden="true" />
          <strong>管理控制台</strong>
        </div>
        <div className="admin-mobile-actions">
          <ThemeToggle />
          <button
            type="button"
            className="admin-btn is-soft is-sm"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((v) => !v)}
          >
            {mobileNavOpen ? "收起菜单" : "导航菜单"}
          </button>
        </div>
      </header>

      {/* 专属管理员左侧控制台导航 */}
      <aside
        className={`admin-sidebar${mobileNavOpen ? " is-open" : ""}`}
        aria-label="管理控制台导航"
      >
        <div className="admin-sb-brand">
          <div className="admin-sb-mark">
            <span className="admin-brand-dot" aria-hidden="true" />
            <div>
              <strong>StudyLab 管理台</strong>
              <small>独立系统管理视角</small>
            </div>
          </div>
          <ThemeToggle />
        </div>

        <nav className="admin-nav">
          <button
            type="button"
            className={`admin-nav-item${tab === "overview" ? " is-active" : ""}`}
            data-testid="admin-tab-overview"
            onClick={() => selectTab("overview")}
          >
            <span>概览仪表盘</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item${tab === "users" ? " is-active" : ""}`}
            data-testid="admin-tab-users"
            onClick={() => selectTab("users")}
          >
            <span>用户管理</span>
            <span className="admin-nav-badge">{overview.users.learnerCount}</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item${tab === "updates" ? " is-active" : ""}`}
            data-testid="admin-tab-updates"
            onClick={() => selectTab("updates")}
          >
            <span>内容更新审核</span>
            {pendingReviewsTotal > 0 && (
              <span className="admin-nav-badge is-warn">
                {pendingReviewsTotal}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`admin-nav-item${tab === "system" ? " is-active" : ""}`}
            data-testid="admin-tab-system"
            onClick={() => selectTab("system")}
          >
            <span>安全与系统状态</span>
          </button>
        </nav>

        <div className="admin-sb-divider" />

        <div className="admin-sb-switchers">
          <div className="admin-owner-box">
            <div className="admin-owner-label">本人学习账号快捷切换</div>
            <div className="admin-owner-email">
              {overview.ownerAccount.configuredEmail}
            </div>
            <button
              type="button"
              className="admin-btn is-primary is-full is-sm"
              disabled={switchBusy || !overview.ownerAccount.exists}
              data-testid="admin-switch-owner-btn"
              onClick={() => void handleSwitchToOwner()}
            >
              {switchBusy
                ? "正在切换…"
                : overview.ownerAccount.exists
                  ? "一键切换至我的学习账号"
                  : "尚未注册该学习账号"}
            </button>
            <p className="admin-owner-hint">
              服务端严格锁定白名单，绝不可切至其他用户
            </p>
          </div>

          <a
            href="/?preview=1"
            className="admin-btn is-soft is-full is-sm"
            data-testid="admin-learner-preview-link"
          >
            切换到前台学习视角 →
          </a>
        </div>

        <div className="admin-sb-foot">
          <div className="admin-identity">
            <SmallAvatar image={adminUser.image} isAdmin size={30} />
            <div>
              <strong>{adminUser.name}</strong>
              <small>系统管理员</small>
            </div>
          </div>
          <button
            type="button"
            className="admin-btn is-ghost is-sm"
            data-testid="admin-signout-btn"
            onClick={() => void handleSignOut()}
          >
            退出
          </button>
        </div>
      </aside>

      {/* 主工作区 */}
      <main id="main" className="admin-main">
        {globalNotice && (
          <p className="admin-alert is-ok" role="status">
            {globalNotice}
          </p>
        )}
        {globalError && (
          <p className="admin-alert is-error" role="alert">
            {globalError}
          </p>
        )}

        {/* ==================== 1. 概览仪表盘 ==================== */}
        {tab === "overview" && (
          <section className="admin-view" data-testid="admin-overview-section">
            <header className="admin-page-head">
              <div>
                <p className="admin-kicker">SYSTEM OVERVIEW</p>
                <h1>系统运营概览</h1>
                <p className="admin-lead">
                  实时汇总全站学习者增长、内容沉淀与前沿更新待审队列；不展示任何用户的私密笔记正文。
                </p>
              </div>
              <div className="admin-head-actions">
                <button
                  type="button"
                  className="admin-btn is-soft"
                  onClick={() => selectTab("users")}
                >
                  管理用户 ({overview.users.learnerCount})
                </button>
                <a href="/updates" className="admin-btn is-primary">
                  前往更新审核 ({pendingReviewsTotal})
                </a>
              </div>
            </header>

            <div className="admin-kpi-grid">
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">注册学习者总数</span>
                <strong className="admin-kpi-value" data-testid="kpi-learner-count">
                  {overview.users.learnerCount.toLocaleString("zh-CN")}
                </strong>
                <span className="admin-kpi-sub">
                  近 7 日新增 +{overview.users.newLast7Days} · 管理员{" "}
                  {overview.users.adminCount}
                </span>
              </article>

              <article className="admin-kpi-card">
                <span className="admin-kpi-label">近 7 日活跃用户</span>
                <strong className="admin-kpi-value">
                  {overview.users.activeLast7Days.toLocaleString("zh-CN")}
                </strong>
                <span className="admin-kpi-sub">
                  统计近期会话、课程练习与笔记更新
                </span>
              </article>

              <article className="admin-kpi-card">
                <span className="admin-kpi-label">全站学习与知识沉淀</span>
                <strong className="admin-kpi-value">
                  {overview.activity.learningSessionsTotal.toLocaleString("zh-CN")}
                </strong>
                <span className="admin-kpi-sub">
                  节学习记录 · {overview.activity.knowledgeNotesTotal} 篇笔记 ·{" "}
                  {overview.activity.activeMemoriesTotal} 条记忆
                </span>
              </article>

              <article className="admin-kpi-card">
                <span className="admin-kpi-label">待核验前沿增量</span>
                <strong
                  className={`admin-kpi-value${pendingReviewsTotal > 0 ? " is-warn" : ""}`}
                >
                  {pendingReviewsTotal.toLocaleString("zh-CN")}
                </strong>
                <span className="admin-kpi-sub">
                  已登记 {overview.updates.totalSources} 项权威公开来源
                </span>
              </article>
            </div>

            <div className="admin-two-col">
              <article className="admin-card">
                <div className="admin-card-head">
                  <div>
                    <h2>近 7 日新用户注册趋势</h2>
                    <p>按自然日统计（不含管理员账号）</p>
                  </div>
                </div>
                <div className="admin-trend-bars" role="img" aria-label="近 7 日注册趋势柱状图">
                  {overview.registrationsTrend.map((point) => {
                    const pct = Math.max(
                      6,
                      Math.round((point.count / maxTrend) * 100),
                    );
                    return (
                      <div key={point.date} className="admin-trend-col">
                        <span className="admin-trend-num">{point.count}</span>
                        <div className="admin-trend-track">
                          <div
                            className={`admin-trend-fill${point.count === 0 ? " is-zero" : ""}`}
                            style={{ height: `${point.count === 0 ? 4 : pct}%` }}
                          />
                        </div>
                        <span className="admin-trend-day">
                          {formatShortDay(point.date)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </article>

              <article className="admin-card">
                <div className="admin-card-head">
                  <div>
                    <h2>待审核前沿增量速览</h2>
                    <p>所有自动抓取条目均须人工确认后才挂载课程页</p>
                  </div>
                  <a href="/updates" className="admin-link">
                    进入完整审核台 →
                  </a>
                </div>
                {overview.updates.recentPendingDeltas.length === 0 ? (
                  <p className="admin-empty">当前没有待核验的前沿增量草稿。</p>
                ) : (
                  <ul className="admin-delta-list">
                    {overview.updates.recentPendingDeltas.map((item) => (
                      <li key={item.id}>
                        <span className="admin-tier-pill">{item.authorityTier}</span>
                        <div className="admin-delta-meta">
                          <strong>{item.title}</strong>
                          <small>
                            来源：{item.sourceId} · {formatDateTime(item.createdAt)}
                          </small>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>

            <article className="admin-card admin-owner-banner">
              <div>
                <p className="admin-kicker">PERSONAL WORKSPACE SHORTCUT</p>
                <h2>本人学习账号直通</h2>
                <p>
                  {overview.ownerAccount.exists ? (
                    <>
                      当前绑定账号：<strong>{overview.ownerAccount.name || "本人账号"}</strong>（
                      <code>{overview.ownerAccount.configuredEmail}</code>），已累计{" "}
                      <strong>{overview.ownerAccount.learningCount}</strong> 节学习记录与{" "}
                      <strong>{overview.ownerAccount.noteCount}</strong> 篇私人笔记。点击切换将销毁当前管理员会话并安全切入你的个人学习工作台。
                    </>
                  ) : (
                    <>
                      当前服务端白名单绑定邮箱为 <code>{overview.ownerAccount.configuredEmail}</code>，但本库中尚未找到该注册账号。
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                className="admin-btn is-primary"
                disabled={switchBusy || !overview.ownerAccount.exists}
                onClick={() => void handleSwitchToOwner()}
              >
                {switchBusy ? "正在切换…" : "切换到我的学习账号"}
              </button>
            </article>
          </section>
        )}

        {/* ==================== 2. 万级用户分页管理台 ==================== */}
        {tab === "users" && (
          <section className="admin-view" data-testid="admin-users-section">
            <header className="admin-page-head">
              <div>
                <p className="admin-kicker">USER DIRECTORY · SERVER PAGINATION</p>
                <h1>用户管理</h1>
                <p className="admin-lead">
                  服务端 SQL 真分页与按页聚合统计，支持万级以上用户毫秒级检索、排序与防误删级联注销。
                </p>
              </div>
            </header>

            {usersNotice && (
              <p className="admin-alert is-ok" role="status" data-testid="admin-users-notice">
                {usersNotice}
              </p>
            )}
            {usersError && (
              <p className="admin-alert is-error" role="alert">
                {usersError}
              </p>
            )}

            <article className="admin-card">
              <div className="admin-toolbar">
                <div className="admin-search-box">
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="按昵称或邮箱搜索用户…"
                    aria-label="搜索用户"
                    data-testid="admin-users-search"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      className="admin-search-clear"
                      onClick={() => {
                        setSearchInput("");
                        setDebouncedQuery("");
                        setPage(1);
                      }}
                    >
                      清空
                    </button>
                  )}
                </div>

                <div className="admin-filter-row">
                  <div className="admin-segmented" role="group" aria-label="角色筛选">
                    {(
                      [
                        ["all", "全部"],
                        ["learner", "学习者"],
                        ["admin", "管理员"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        className={roleFilter === val ? "is-active" : ""}
                        data-testid={`admin-role-filter-${val}`}
                        onClick={() => {
                          setRoleFilter(val);
                          setPage(1);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <select
                    className="admin-select"
                    aria-label="排序方式"
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(
                        e.target.value as
                          | "created_desc"
                          | "created_asc"
                          | "name_asc",
                      );
                      setPage(1);
                    }}
                    data-testid="admin-users-sort"
                  >
                    <option value="created_desc">最新注册优先</option>
                    <option value="created_asc">最早注册优先</option>
                    <option value="name_asc">按昵称 A–Z</option>
                  </select>

                  <select
                    className="admin-select"
                    aria-label="每页显示条数"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    data-testid="admin-users-pagesize"
                  >
                    <option value={10}>10 条 / 页</option>
                    <option value={20}>20 条 / 页</option>
                    <option value={50}>50 条 / 页</option>
                  </select>
                </div>
              </div>

              <div className="admin-table-wrap">
                <table className="admin-table" data-testid="admin-users-table">
                  <thead>
                    <tr>
                      <th>用户</th>
                      <th>身份</th>
                      <th>学习沉淀</th>
                      <th>注册时间</th>
                      <th>最近活跃</th>
                      <th className="is-right">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersLoading && usersPage.items.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="admin-table-empty">
                          正在加载用户数据…
                        </td>
                      </tr>
                    ) : usersPage.items.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="admin-table-empty">
                          没有匹配的用户记录。
                        </td>
                      </tr>
                    ) : (
                      usersPage.items.map((item) => {
                        const isOwner =
                          !item.isAdmin &&
                          item.email.toLowerCase() ===
                            overview.ownerAccount.configuredEmail;
                        return (
                          <tr
                            key={item.id}
                            data-testid={`admin-user-row-${item.displayIdentifier}`}
                          >
                            <td>
                              <div className="admin-user-cell">
                                <SmallAvatar
                                  image={item.image}
                                  isAdmin={item.isAdmin}
                                  size={32}
                                />
                                <div>
                                  <div className="admin-user-name">
                                    <strong>{item.name}</strong>
                                    {isOwner && (
                                      <span className="admin-owner-pill">
                                        本人账号
                                      </span>
                                    )}
                                  </div>
                                  <div className="admin-user-email">
                                    {item.displayIdentifier}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td>
                              <span
                                className={`admin-role-pill ${item.isAdmin ? "is-admin" : "is-learner"}`}
                              >
                                {item.isAdmin ? "系统管理员" : "学习者"}
                              </span>
                            </td>
                            <td>
                              {item.isAdmin ? (
                                <span className="admin-muted">后台管理账号</span>
                              ) : (
                                <span className="admin-stats-cell">
                                  {item.learningCount} 记录 · {item.noteCount}{" "}
                                  笔记 · {item.memoryCount} 记忆
                                </span>
                              )}
                            </td>
                            <td className="admin-time-cell">
                              {formatDateTime(item.createdAt)}
                            </td>
                            <td className="admin-time-cell">
                              {formatDateTime(item.lastActiveAt)}
                            </td>
                            <td className="is-right">
                              {item.isAdmin ? (
                                <span className="admin-protected-tag">
                                  受保护主账号
                                </span>
                              ) : (
                                <div className="admin-row-actions">
                                  {isOwner && (
                                    <button
                                      type="button"
                                      className="admin-btn is-soft is-sm"
                                      disabled={switchBusy}
                                      onClick={() => void handleSwitchToOwner()}
                                    >
                                      切入学习
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="admin-btn is-danger-outline is-sm"
                                    data-testid={`admin-delete-user-${item.email}`}
                                    onClick={() => {
                                      setDeleteTarget(item);
                                      setDeleteConfirmEmail("");
                                      setDeleteError("");
                                    }}
                                  >
                                    注销用户
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="admin-pagination" data-testid="admin-pagination">
                <div className="admin-page-summary">
                  显示第 <strong>{startIndex}</strong>–<strong>{endIndex}</strong>{" "}
                  条，共 <strong>{usersPage.total.toLocaleString("zh-CN")}</strong>{" "}
                  位用户{usersLoading ? "（更新中…）" : ""}
                </div>
                <div className="admin-page-controls">
                  <button
                    type="button"
                    className="admin-btn is-soft is-sm"
                    disabled={usersPage.page <= 1 || usersLoading}
                    onClick={() => setPage(1)}
                  >
                    首页
                  </button>
                  <button
                    type="button"
                    className="admin-btn is-soft is-sm"
                    disabled={usersPage.page <= 1 || usersLoading}
                    data-testid="admin-page-prev"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    上一页
                  </button>
                  <span className="admin-page-indicator" data-testid="admin-page-indicator">
                    第 {usersPage.page} / {usersPage.totalPages} 页
                  </span>
                  <button
                    type="button"
                    className="admin-btn is-soft is-sm"
                    disabled={usersPage.page >= usersPage.totalPages || usersLoading}
                    data-testid="admin-page-next"
                    onClick={() =>
                      setPage((p) => Math.min(usersPage.totalPages, p + 1))
                    }
                  >
                    下一页
                  </button>
                  <button
                    type="button"
                    className="admin-btn is-soft is-sm"
                    disabled={usersPage.page >= usersPage.totalPages || usersLoading}
                    onClick={() => setPage(usersPage.totalPages)}
                  >
                    末页
                  </button>
                  {usersPage.totalPages > 1 && (
                    <form className="admin-page-jump" onSubmit={handlePageJump}>
                      <input
                        type="number"
                        min={1}
                        max={usersPage.totalPages}
                        value={jumpInput}
                        onChange={(e) => setJumpInput(e.target.value)}
                        placeholder="页码"
                        aria-label="跳转页码"
                      />
                      <button type="submit" className="admin-btn is-soft is-sm">
                        跳转
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </article>
          </section>
        )}

        {/* ==================== 3. 内容更新审核 ==================== */}
        {tab === "updates" && (
          <section className="admin-view" data-testid="admin-updates-section">
            <header className="admin-page-head">
              <div>
                <p className="admin-kicker">CONTENT PIPELINE & REVIEW</p>
                <h1>前沿内容更新审核</h1>
                <p className="admin-lead">
                  严守人工审核后发布原则（D50 / D73）：自动抓取的增量草稿与教材修订均在此核验后再挂载课程阅读页。
                </p>
              </div>
              <a href="/updates" className="admin-btn is-primary">
                打开完整审核工作台 (/updates) →
              </a>
            </header>

            <div className="admin-kpi-grid is-3">
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">待审前沿增量草稿</span>
                <strong className="admin-kpi-value">
                  {overview.updates.pendingDeltaReviews}
                </strong>
                <span className="admin-kpi-sub">arXiv / GitHub Releases / 央行与顶校 RSS</span>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">待审教材草稿</span>
                <strong className="admin-kpi-value">
                  {overview.updates.pendingDraftReviews}
                </strong>
                <span className="admin-kpi-sub">来源变化触发的站内教材修订</span>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">已登记权威来源</span>
                <strong className="admin-kpi-value">
                  {overview.updates.totalSources}
                </strong>
                <span className="admin-kpi-sub">支持网页手动同步与每日定时增量拉取</span>
              </article>
            </div>

            <article className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>最新待审前沿增量条目</h2>
                  <p>点击右侧进入 `/updates` 执行查看正文对比、审核发布或驳回</p>
                </div>
                <a href="/updates" className="admin-btn is-soft is-sm">
                  前往处理 →
                </a>
              </div>
              {overview.updates.recentPendingDeltas.length === 0 ? (
                <p className="admin-empty">
                  目前所有前沿增量草稿都已处理完毕，可前往 `/updates` 手动触发一次增量拉取。
                </p>
              ) : (
                <ul className="admin-delta-list">
                  {overview.updates.recentPendingDeltas.map((item) => (
                    <li key={item.id}>
                      <span className="admin-tier-pill">{item.authorityTier}</span>
                      <div className="admin-delta-meta">
                        <strong>{item.title}</strong>
                        <small>
                          来源：{item.sourceId} · 抓取于{" "}
                          {formatDateTime(item.createdAt)}
                        </small>
                      </div>
                      <a href="/updates" className="admin-link">
                        审核
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>
        )}

        {/* ==================== 4. 安全与系统状态 ==================== */}
        {tab === "system" && (
          <section className="admin-view" data-testid="admin-system-section">
            <header className="admin-page-head">
              <div>
                <p className="admin-kicker">SECURITY & HEALTH</p>
                <h1>安全与系统状态</h1>
                <p className="admin-lead">
                  管理独立管理员口令并查看基础设施只读体检状态（严禁在页面或接口暴露任何明文密钥与数据库连接串）。
                </p>
              </div>
            </header>

            <div className="admin-two-col">
              <article className="admin-card">
                <div className="admin-card-head">
                  <div>
                    <h2>修改管理员密码</h2>
                    <p>更新后会立即强制吊销其他设备上的管理员会话</p>
                  </div>
                </div>
                <form
                  className="admin-form-stack"
                  onSubmit={handlePasswordChange}
                  data-testid="admin-password-form"
                >
                  <label>
                    <span>当前密码</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      data-testid="admin-current-password"
                    />
                  </label>
                  <label>
                    <span>新密码（12—128 位）</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={12}
                      maxLength={128}
                      data-testid="admin-new-password"
                    />
                    <small className="admin-field-hint">
                      {newPassword.length === 0
                        ? "建议混合大小写字母、数字与符号"
                        : newPassword.length < 12
                          ? `还差 ${12 - newPassword.length} 位（至少 12 位）`
                          : `长度符合要求（${newPassword.length} 位） ✓`}
                    </small>
                  </label>
                  <label>
                    <span>确认新密码</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      required
                      minLength={12}
                      maxLength={128}
                      data-testid="admin-confirm-password"
                    />
                  </label>

                  {pwError && (
                    <p className="admin-alert is-error" role="alert">
                      {pwError}
                    </p>
                  )}
                  {pwNotice && (
                    <p
                      className="admin-alert is-ok"
                      role="status"
                      data-testid="admin-password-notice"
                    >
                      {pwNotice}
                    </p>
                  )}

                  <button
                    type="submit"
                    className="admin-btn is-primary"
                    disabled={pwBusy}
                    data-testid="admin-password-submit"
                  >
                    {pwBusy ? "正在更新密码…" : "更新管理员密码"}
                  </button>
                </form>
              </article>

              <article className="admin-card">
                <div className="admin-card-head">
                  <div>
                    <h2>基础设施只读体检</h2>
                    <p>所有凭证均由环境变量或本机私密文件加密托管</p>
                  </div>
                </div>

                <dl className="admin-status-list">
                  <div>
                    <dt>数据库状态</dt>
                    <dd>
                      <span className="admin-status-dot is-ok" />
                      在线 · {systemStatus.database.tableCount} 张表 ·{" "}
                      {systemStatus.database.migrationCount} 项迁移（
                      {systemStatus.database.mode === "serverless"
                        ? "云端 Serverless"
                        : "本机 PostgreSQL"}
                      ）
                    </dd>
                  </div>

                  <div>
                    <dt>验证码邮件通道</dt>
                    <dd>
                      <span
                        className={`admin-status-dot ${systemStatus.mail.configured ? "is-ok" : "is-warn"}`}
                      />
                      {systemStatus.mail.configured
                        ? `已配置（${systemStatus.mail.source === "env" ? "环境变量" : "本机私有文件"} · ${systemStatus.mail.host}:${systemStatus.mail.port} · ${systemStatus.mail.fromMasked}）`
                        : "尚未配置发信通道"}
                      <div className="admin-inline-act">
                        <button
                          type="button"
                          className="admin-btn is-soft is-sm"
                          disabled={mailTestBusy || !systemStatus.mail.configured}
                          data-testid="admin-test-mail-btn"
                          onClick={() => void handleTestMail()}
                        >
                          {mailTestBusy ? "检测中…" : "测试 SMTP 连通性"}
                        </button>
                        {systemStatus.mail.verifyMessage && (
                          <span
                            className={`admin-verify-msg ${systemStatus.mail.verified ? "is-ok" : "is-err"}`}
                          >
                            {systemStatus.mail.verifyMessage}
                          </span>
                        )}
                      </div>
                    </dd>
                  </div>

                  <div>
                    <dt>小星助教模型通道</dt>
                    <dd>
                      <span
                        className={`admin-status-dot ${systemStatus.tutorModel.configured ? "is-ok" : "is-warn"}`}
                      />
                      {systemStatus.tutorModel.configured
                        ? `已配置 · ${systemStatus.tutorModel.model}（${systemStatus.tutorModel.host || "已设置端点"}）`
                        : "未配置模型密钥（仅本地降级响应）"}
                      {systemStatus.tutorModel.isolatedTestMode && (
                        <span className="admin-muted"> · 当前为隔离测试模式</span>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt>安全隔离策略</dt>
                    <dd>
                      独立入口 <code>{systemStatus.security.adminLoginPath}</code> ·
                      普通 <code>/login</code> 已彻底隐藏并拒绝管理员登录 ·
                      本人账号白名单锁定{" "}
                      <code>{systemStatus.security.ownerSwitchEmail}</code>
                    </dd>
                  </div>
                </dl>
              </article>
            </div>
          </section>
        )}
      </main>

      {/* 防误删二次确认弹窗 */}
      {deleteTarget && (
        <div
          className="admin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="确认注销用户账号"
          data-testid="admin-delete-modal"
        >
          <div className="admin-modal">
            <h2>永久注销用户账号</h2>
            <p className="admin-modal-warn">
              此操作不可撤销。将原子级联删除{" "}
              <strong>{deleteTarget.name}</strong>（
              <code>{deleteTarget.email}</code>）的全部会话、画像、
              <strong>{deleteTarget.learningCount}</strong> 节学习记录、
              <strong>{deleteTarget.noteCount}</strong> 篇私人笔记与{" "}
              <strong>{deleteTarget.memoryCount}</strong> 条学习记忆。
            </p>
            <label className="admin-modal-field">
              <span>
                请输入该用户的完整邮箱 <code>{deleteTarget.email}</code> 以确认：
              </span>
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder={deleteTarget.email}
                value={deleteConfirmEmail}
                onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                data-testid="admin-delete-confirm-input"
              />
            </label>
            {deleteError && (
              <p className="admin-alert is-error" role="alert">
                {deleteError}
              </p>
            )}
            <div className="admin-modal-actions">
              <button
                type="button"
                className="admin-btn is-soft"
                disabled={deleteBusy}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmEmail("");
                  setDeleteError("");
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="admin-btn is-danger"
                disabled={
                  deleteBusy ||
                  deleteConfirmEmail.trim().toLowerCase() !==
                    deleteTarget.email.toLowerCase()
                }
                data-testid="admin-delete-confirm-submit"
                onClick={() => void handleConfirmDelete()}
              >
                {deleteBusy ? "正在注销…" : "永久注销此账号"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
