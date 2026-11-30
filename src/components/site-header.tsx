"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { UserAvatarMenu } from "@/components/account/user-avatar-menu";

type NavItem = {
  href: string;
  label: string;
  match: (p: string) => boolean;
  icon: React.ReactNode;
};

const CORE_NAV: NavItem[] = [
  {
    href: "/",
    label: "首页",
    match: (p) => p === "/",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
      </svg>
    ),
  },
  {
    href: "/courses",
    label: "课程",
    match: (p) => /^\/(courses|explore|learn\/topics|paths)/.test(p),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z" />
        <path d="M4 5.5v16" />
      </svg>
    ),
  },
  {
    href: "/star-map",
    label: "星图",
    match: (p) => p.startsWith("/star-map"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="2.5" />
        <circle cx="5" cy="7" r="1.5" />
        <circle cx="19" cy="8" r="1.5" />
        <circle cx="17" cy="18" r="1.5" />
        <path d="m6.5 8 3.5 2.5M14 10.5 17.5 8.8M13.6 13.8 16 16.7" />
      </svg>
    ),
  },
  {
    href: "/knowledge",
    label: "我的知识",
    match: (p) => /^\/knowledge(?:\/|$)/.test(p),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 4h11a2 2 0 0 1 2 2v14l-5-3-5 3-3-2V6a2 2 0 0 1 2-2z" />
      </svg>
    ),
  },
];

const PROCESS_NAV: NavItem[] = [
  {
    href: "/learn",
    label: "学习记录",
    match: (p) => p === "/learn" || p.startsWith("/learn/session"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
  {
    href: "/routes",
    label: "路线",
    match: (p) => p.startsWith("/routes"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 18c4 0 4-12 8-12s4 12 8 12" />
        <circle cx="4" cy="18" r="2" />
        <circle cx="20" cy="18" r="2" />
      </svg>
    ),
  },
  {
    href: "/memory",
    label: "学习记忆",
    match: (p) => p.startsWith("/memory"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9.5 4A4.5 4.5 0 0 0 5 8.5c0 1.4.6 2.6 1.6 3.5A4 4 0 0 0 9 19.5h1V4zM14.5 4A4.5 4.5 0 0 1 19 8.5c0 1.4-.6 2.6-1.6 3.5A4 4 0 0 1 15 19.5h-1V4z" />
      </svg>
    ),
  },
  {
    href: "/updates",
    label: "更新",
    match: (p) => p.startsWith("/updates"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-2.6-6.4L21 8" />
        <path d="M21 3v5h-5" />
      </svg>
    ),
  },
  {
    href: "/search",
    label: "搜索",
    match: (p) => p.startsWith("/search"),
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4.5 4.5" />
      </svg>
    ),
  },
];

const bare =
  /^\/(login|register|reset-password|setup|mail-setup|samples|admin\/login)(?:\/|$)/;
const adminConsoleRoute = /^\/admin(?:\/|$)/;
const SIDEBAR_STORAGE_KEY = "lc-sidebar-collapsed";

export function SiteHeader() {
  const path = usePathname() || "/";
  const isStarMap = path.startsWith("/star-map");
  const [open, setOpen] = useState(false);
  const [userCollapsed, setUserCollapsed] = useState(false);
  const [starMapOverride, setStarMapOverride] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      setUserCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1");
    } catch {}
  }, []);

  useEffect(() => {
    setOpen(false);
    setStarMapOverride(null);
  }, [path]);

  const collapsed = isStarMap
    ? starMapOverride !== null
      ? starMapOverride
      : true
    : userCollapsed;

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  function toggleCollapse() {
    if (isStarMap) {
      setStarMapOverride(!collapsed);
      return;
    }
    const next = !userCollapsed;
    setUserCollapsed(next);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
    } catch {}
  }

  if (bare.test(path)) {
    return (
      <header className="site-header is-bare">
        <a className="site-brand" href="/">
          <BrandMark />
          <span className="site-brand-text">学习中心</span>
        </a>
        <div className="site-tools">
          <ThemeToggle />
        </div>
      </header>
    );
  }

  if (adminConsoleRoute.test(path)) {
    return null;
  }

  return (
    <header
      className={`site-header${open ? " is-open" : ""}${collapsed ? " is-collapsed" : ""}`}
    >
      <div className="site-sb-head">
        <a className="site-brand" href="/">
          <BrandMark />
          <span className="site-brand-text">学习中心</span>
        </a>
        <button
          type="button"
          className="site-collapse-btn"
          aria-label={collapsed ? "展开侧边栏" : "折叠侧边栏"}
          title={collapsed ? "展开侧边栏" : "折叠侧边栏"}
          data-testid="sidebar-collapse-toggle"
          onClick={toggleCollapse}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
          </svg>
        </button>
      </div>

      <button
        type="button"
        className="site-menu-toggle"
        aria-expanded={open}
        aria-controls="site-nav"
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true" />
        <span className="sr-only">{open ? "收起菜单" : "打开菜单"}</span>
      </button>

      <nav id="site-nav" className="site-nav" aria-label="主导航">
        {CORE_NAV.map((item) => (
          <a
            key={item.href}
            href={item.href}
            title={collapsed ? item.label : undefined}
            aria-current={item.match(path) ? "page" : undefined}
          >
            <span className="site-nav-ico">{item.icon}</span>
            <span className="site-nav-label">{item.label}</span>
          </a>
        ))}
        <div className="site-nav-group" aria-hidden="true">
          学习过程
        </div>
        {PROCESS_NAV.map((item) => (
          <a
            key={item.href}
            href={item.href}
            title={collapsed ? item.label : undefined}
            aria-current={item.match(path) ? "page" : undefined}
          >
            <span className="site-nav-ico">{item.icon}</span>
            <span className="site-nav-label">{item.label}</span>
          </a>
        ))}
      </nav>

      <div className="site-tools">
        <ThemeToggle />
        <UserAvatarMenu activePath={path} />
      </div>
    </header>
  );
}

function BrandMark() {
  return (
    <svg viewBox="0 0 28 28" aria-hidden="true" className="site-mark">
      <circle cx="14" cy="14" r="3.2" />
      <path d="M14 3.5v5M14 19.5v5M3.5 14h5M19.5 14h5" />
      <path d="m7.2 7.2 2.6 2.6M18.2 18.2l2.6 2.6M7.2 20.8l2.6-2.6M18.2 9.8l2.6-2.6" />
    </svg>
  );
}
