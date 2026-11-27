import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import { PathScope, SiteNavigation } from "@/components/site-navigation";
import { PresenceHeartbeat } from "@/components/presence-heartbeat";
import { ThemeScript } from "@/components/ui/theme-toggle";
import { GlobalTutorBot } from "@/components/learning/tutor/global-tutor-bot";
import "./globals.css";
import "./design-system.css";
export const metadata: Metadata = {
  title: "学习中心",
  description: "系统课程、个人知识与学习记录。",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="zh-CN"
      data-theme="light"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body>
        <ThemeScript />
        <a className="skip-link" href="#main">
          跳到主要内容
        </a>
        <Suspense fallback={null}>
          <SiteNavigation />
        </Suspense>
        <SiteHeader />
        <PresenceHeartbeat />
        <PathScope>{children}</PathScope>
        <GlobalTutorBot />
      </body>
    </html>
  );
}
