"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, ViewTransition, useEffect, useRef, useState } from "react";

/**
 * 全站客户端导航（M2-10）。
 * 页面里的站内 <a href> 统一走 App Router，页头与外壳常驻，不再整页刷新。
 * 有未保存内容时（任一 beforeunload 守卫会阻止离开），退回浏览器整页跳转，
 * 保持各页面原有的离开确认，不静默丢弃草稿。
 */
type Router = ReturnType<typeof useRouter>;
let activeRouter: Router | null = null;
let startPending: (() => void) | null = null;

/** Any registered beforeunload guard would block leaving this page. */
export function hasUnsavedWork() {
  const probe = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(probe);
  return probe.defaultPrevented;
}

/**
 * 只有路径变化才走客户端切换。只改查询参数时页面组件不会重新挂载，
 * 依赖初始数据的状态（如领域列表、筛选）会停在旧值，所以保持整页跳转。
 */
function eligible(url: URL) {
  return (
    url.origin === location.origin &&
    url.pathname !== location.pathname &&
    !url.pathname.startsWith("/api/") &&
    !url.pathname.startsWith("/samples") &&
    !/\.[a-z0-9]{2,5}$/i.test(url.pathname)
  );
}

/** Programmatic navigation with the same rules as link clicks. */
export function navigate(href: string, options: { replace?: boolean } = {}) {
  const url = new URL(href, location.href);
  if (!activeRouter || !eligible(url) || hasUnsavedWork()) {
    if (options.replace) location.replace(url.href);
    else location.assign(url.href);
    return;
  }
  const target = url.pathname + url.search + url.hash;
  document.documentElement.classList.add("has-navigated");
  startPending?.();
  if (options.replace) activeRouter.replace(target);
  else activeRouter.push(target);
}

/**
 * 浏览器在后台标签、页面隐藏等状态下会中止视图过渡并拒绝其 Promise；导航本身不受影响。
 * 统一兜底，避免把正常中止当成未捕获错误；页面隐藏时直接更新、不做动画。
 */
function guardViewTransitions() {
  const doc = document as Document & { __learningVtGuard?: boolean };
  if (doc.__learningVtGuard || typeof doc.startViewTransition !== "function") return;
  doc.__learningVtGuard = true;
  if (typeof window !== "undefined") {
    window.addEventListener("unhandledrejection", (event) => {
      const reason = String(event.reason ?? "");
      if (
        reason.includes("Transition was aborted") ||
        reason.includes("ViewTransition") ||
        reason.includes("AbortError")
      ) {
        event.preventDefault();
      }
    });
  }
  const original = doc.startViewTransition.bind(doc);
  doc.startViewTransition = ((arg?: Parameters<Document["startViewTransition"]>[0]) => {
    if (
      document.hidden ||
      !document.documentElement.classList.contains("has-navigated") ||
      (typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
    ) {
      const update = typeof arg === "function" ? arg : arg?.update;
      const done = Promise.resolve().then(() => update?.());
      const settled = done.then(
        () => undefined,
        () => undefined,
      );
      return {
        ready: settled,
        finished: settled,
        updateCallbackDone: done,
        skipTransition() {},
        types: new Set<string>(),
      } as unknown as ViewTransition;
    }
    const transition = original(arg as never);
    for (const p of [transition.ready, transition.finished, transition.updateCallbackDone])
      p?.catch(() => {});
    return transition;
  }) as Document["startViewTransition"];
}

export function SiteNavigation() {
  const router = useRouter();
  const path = usePathname();
  const search = useSearchParams();
  const [pending, setPending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    guardViewTransitions();
    activeRouter = router;
    startPending = () => {
      if (timer.current) clearTimeout(timer.current);
      // Fast navigations finish before the bar would be noticed.
      timer.current = setTimeout(() => setPending(true), 120);
    };
    return () => {
      activeRouter = null;
      startPending = null;
    };
  }, [router]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPending(false);
  }, [path, search]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (event.target as Element | null)?.closest?.("a");
      if (
        !anchor ||
        !anchor.hasAttribute("href") ||
        anchor.hasAttribute("download") ||
        anchor.hasAttribute("data-full-reload") ||
        (anchor.target && anchor.target !== "_self")
      )
        return;
      const url = new URL(anchor.href, location.href);
      // Same path (query or hash change) stays native, as do other origins/APIs.
      if (!eligible(url)) return;
      if (hasUnsavedWork()) return;
      event.preventDefault();
      navigate(url.href);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return (
    <div
      className={`site-progress${pending ? " is-active" : ""}`}
      role="progressbar"
      aria-hidden={!pending}
      aria-label="正在打开页面"
    />
  );
}

/** Remount the page whenever the path changes, matching the old full-reload state semantics. */
export function PathScope({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const sync = () => {
      const reduce = !!mq?.matches;
      setEnabled(!reduce);
      if (reduce && typeof document.getAnimations === "function") {
        for (const anim of document.getAnimations()) {
          try {
            anim.cancel();
          } catch {}
        }
      }
    };
    sync();
    mq?.addEventListener?.("change", sync);
    return () => mq?.removeEventListener?.("change", sync);
  }, []);
  return (
    <ViewTransition default={enabled ? "page-swap" : "none"}>
      <Fragment key={path}>{children}</Fragment>
    </ViewTransition>
  );
}
