"use client";
import { useEffect } from "react";

/** D54 / P1-1：页面打开期间每60秒报告一次在用；失败时显式记录错误日志，避免静默吞异常。 */
export function PresenceHeartbeat() {
  useEffect(() => {
    const ping = () => {
      void fetch("/api/local-presence", { method: "POST", keepalive: true })
        .then((r) => {
          if (!r.ok) {
            console.error("在用报告失败，空闲停止可能提前触发。", r.status);
          }
        })
        .catch(() => {
          console.error("在用报告失败，空闲停止可能提前触发。");
        });
    };
    ping();
    const timer = setInterval(ping, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") ping();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
