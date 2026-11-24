"use client";
import { useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "learning-theme";

/**
 * 服务端首帧内联脚本：在浏览器绘制前读取本地主题偏好并写入 html[data-theme]，
 * 默认浅色（D56），避免页面加载或刷新时出现明暗闪烁。
 */
export function ThemeScript() {
  const code = `(function(){try{var t=localStorage.getItem("${STORAGE_KEY}");var m=(t==="dark"||t==="light")?t:"light";document.documentElement.dataset.theme=m;document.documentElement.style.colorScheme=m;}catch(e){document.documentElement.dataset.theme="light";}try{window.addEventListener("unhandledrejection",function(ev){var r=String(ev&&ev.reason||"");if(r.indexOf("Transition was aborted")!==-1||r.indexOf("ViewTransition")!==-1||r.indexOf("AbortError")!==-1){ev.preventDefault();}});if(typeof document.startViewTransition==="function"&&!document.__learningVtGuard){document.__learningVtGuard=true;var orig=document.startViewTransition.bind(document);document.startViewTransition=function(arg){if(document.hidden||!document.documentElement.classList.contains("has-navigated")||(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)){var fn=typeof arg==="function"?arg:(arg&&arg.update);var d=Promise.resolve().then(function(){return fn?fn():undefined;});var s=d.then(function(){},function(){});return{ready:s,finished:s,updateCallbackDone:d,skipTransition:function(){},types:new Set()};}var tr=orig(arg);if(tr){if(tr.ready&&tr.ready.catch)tr.ready.catch(function(){});if(tr.finished&&tr.finished.catch)tr.finished.catch(function(){});if(tr.updateCallbackDone&&tr.updateCallbackDone.catch)tr.updateCallbackDone.catch(function(){});}return tr;};}}catch(e){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>("light");

  useEffect(() => {
    const current =
      document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    setTheme(current);
  }, []);

  function toggle() {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {}
  }

  const isDark = theme === "dark";
  return (
    <button
      type="button"
      className="site-theme-toggle"
      onClick={toggle}
      aria-label={isDark ? "切换到浅色模式" : "切换到深色模式"}
      aria-pressed={isDark}
      title={isDark ? "切换到浅色模式" : "切换到深色模式"}
    >
      {isDark ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2.4M12 19.1v2.4M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M2.5 12h2.4M19.1 12h2.4M4.9 19.1l1.7-1.7M17.4 6.6l1.7-1.7" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20.2 14.6A8.2 8.2 0 0 1 9.4 3.8a8.2 8.2 0 1 0 10.8 10.8Z" />
        </svg>
      )}
    </button>
  );
}
