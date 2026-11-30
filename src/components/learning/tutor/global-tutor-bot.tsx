"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { TutorBot } from "./tutor-bot";

const BARE_ROUTE =
  /^\/(login|register|reset-password|setup|mail-setup|samples|profile|admin)(?:\/|$)/;
const DEDICATED_TUTOR_ROUTE =
  /^\/(?:learn\/(?:topics|session)\/|knowledge\/[0-9a-f-]{36}(?:\/|$))/i;

export function GlobalTutorBot() {
  const path = usePathname() || "/";
  const [userId, setUserId] = useState<string | null>(null);

  const suppressed = BARE_ROUTE.test(path) || DEDICATED_TUTOR_ROUTE.test(path);

  useEffect(() => {
    if (suppressed) return;
    let active = true;
    fetch("/api/account/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: { id?: string } } | null) => {
        if (!active) return;
        setUserId(data?.user?.id ?? null);
      })
      .catch(() => {
        if (active) setUserId(null);
      });
    return () => {
      active = false;
    };
  }, [path, suppressed]);

  if (suppressed || !userId) return null;

  return (
    <TutorBot
      mode="global"
      pathname={path}
      unitTitle="全站随行助手"
      domainTitle="学习中心"
      userId={userId}
      sectionCount={0}
    />
  );
}
