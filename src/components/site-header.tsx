"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/components/ui/theme-toggle";

const primary = [
  { href: "/", label: "首页", match: (p: string) => p === "/" },
  {
    href: "/courses",
    label: "课程",
    match: (p: string) =>
      /^\/(courses|explore|learn\/topics|paths)/.test(p),
  },
  {
    href: "/knowledge",
    label: "我的知识",
    match: (p: string) => /^\/(knowledge|memory)/.test(p),
  },
  { href: "/star-map", label: "星图", match: (p: string) => p.startsWith("/star-map") },
  {
    href: "/learn",
    label: "学习记录",
    match: (p: string) => p === "/learn" || p.startsWith("/learn/session"),
  },
  { href: "/routes", label: "路线", match: (p: string) => p.startsWith("/routes") },
  { href: "/updates", label: "更新", match: (p: string) => p.startsWith("/updates") },
];

const bare = /^\/(login|register|setup|mail-setup|samples)/;

export function SiteHeader() {
  const path = usePathname() || "/";
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  if (bare.test(path))
    return (
      <header className="site-header is-bare">
        <a className="site-brand" href="/">
          <BrandMark />
          学习中心
        </a>
        <div className="site-tools">
          <ThemeToggle />
        </div>
      </header>
    );
  return (
    <header className={`site-header${open ? " is-open" : ""}`}>
      <a className="site-brand" href="/">
        <BrandMark />
        学习中心
      </a>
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
        {primary.map((item) => (
          <a
            key={item.href}
            href={item.href}
            aria-current={item.match(path) ? "page" : undefined}
          >
            {item.label}
          </a>
        ))}
      </nav>
      <div className="site-tools">
        <a
          href="/search"
          className="site-search"
          aria-label="搜索"
          aria-current={path.startsWith("/search") ? "page" : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4.5 4.5" />
          </svg>
          <span>搜索</span>
        </a>
        <ThemeToggle />
        <a
          href="/profile"
          className="site-account"
          aria-label="画像与账号"
          aria-current={path.startsWith("/profile") ? "page" : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8.5" r="3.6" />
            <path d="M4.8 20c1.2-3.6 4-5.4 7.2-5.4s6 1.8 7.2 5.4" />
          </svg>
        </a>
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
