import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { isAdminUser } from "@/lib/account/admin";
import { readProfile } from "@/lib/profiles";
import { readLearningCatalog } from "@/lib/learning/store";
import { readRoutes } from "@/lib/routes/store";
import { readMemories } from "@/lib/memory/store";
import { readCatalog } from "@/lib/knowledge/store";
import {
  LearningHome,
  type HomeContinueItem,
  type HomeRouteItem,
  type HomeClueItem,
} from "@/components/pathways/home";
import "@/components/pathways/pathways.css";
import "@/components/pathways/home.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "首页 · 学习中心" };

const STAGE_LABELS: Record<string, string> = {
  start: "第 1 步 · 明确起点",
  understand: "第 2 步 · 核心理解",
  practice: "第 3 步 · 动手练习",
  transfer: "第 4 步 · 迁移检验",
  outcome: "第 5 步 · 成果总结",
};

function formatRelativeDate(iso: string) {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffDays = Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return "今天";
  if (diffDays === 1) return "昨天";
  if (diffDays < 7) return `${diffDays} 天前`;
  return iso.slice(0, 10);
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const sp = await searchParams;
  if (isAdminUser(session.user) && sp?.preview !== "1") {
    redirect("/admin");
  }
  const record = await readProfile(session.user.id);
  if (!record.profile.onboardingCompleted) redirect("/profile");

  const [learning, routesCatalog, memoriesCatalog, knowledgeCatalog] =
    await Promise.all([
      readLearningCatalog(session.user.id),
      readRoutes(session.user.id).catch(() => ({ routes: [] })),
      readMemories(session.user.id).catch(() => ({ records: [] })),
      readCatalog(session.user.id).catch(() => ({ nodes: [] })),
    ]);

  const activeEntries = learning.entries.filter((e) => !e.archived);
  const inProgressEntries = activeEntries.filter(
    (e) =>
      !(
        e.submittedStages?.includes("practice") &&
        e.submittedStages.includes("transfer")
      ),
  );

  const resumeEntry = inProgressEntries[0] ?? activeEntries[0] ?? null;
  let continueItem: HomeContinueItem | null = null;
  if (resumeEntry) {
    const submittedCount = resumeEntry.submittedStages?.length ?? 0;
    const progressPct = Math.min(100, Math.max(20, submittedCount * 25 + 25));
    const activeStage = resumeEntry.stage || "practice";
    continueItem = {
      sessionId: resumeEntry.id,
      unitId: resumeEntry.unitId,
      title: resumeEntry.title,
      domain: resumeEntry.learningSummary?.domain ?? "",
      stageLabel: STAGE_LABELS[activeStage] ?? "继续练习",
      updatedLabel: formatRelativeDate(resumeEntry.updatedAt),
      progressPct,
      href: `/learn/session/${resumeEntry.id}`,
    };
  }

  const routeItems: HomeRouteItem[] = routesCatalog.routes
    .slice(0, 4)
    .map((r) => ({
      id: r.id,
      title: r.title,
      subtitle: [
        r.topic ? r.topic : null,
        r.versionCount > 0 ? `已确认 v${r.latestVersion ?? r.versionCount}` : "草稿",
        r.updatedAt ? `更新于 ${formatRelativeDate(r.updatedAt)}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      statusLabel: r.versionCount > 0 ? "进行中" : "草稿",
      href: "/routes",
    }));

  const activeMemories = memoriesCatalog.records.filter(
    (m) =>
      m.lifecycle === "active" &&
      !m.topic.startsWith("动态成果切片：") &&
      !m.topic.startsWith("掌握估计纠正："),
  );

  const clueItems: HomeClueItem[] = [];
  for (const m of activeMemories
    .filter((item) => item.category === "blocker")
    .slice(0, 2)) {
    clueItems.push({
      id: `mem-${m.id}`,
      title: m.topic || "学习卡点",
      subtitle: m.body.replace(/\s+/g, " ").slice(0, 68),
      tag: "待回看",
      urgent: true,
      href: "/memory",
    });
  }

  const recentNotes = [...knowledgeCatalog.nodes]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, Math.max(1, 3 - clueItems.length));

  for (const note of recentNotes) {
    clueItems.push({
      id: `note-${note.id}`,
      title: note.title,
      subtitle:
        note.summary?.trim() ||
        `更新于 ${formatRelativeDate(note.updatedAt)} · 点击回看笔记`,
      tag: "笔记",
      urgent: false,
      href: `/knowledge/${note.id}`,
    });
  }

  return (
    <LearningHome
      userName={session.user.name || ""}
      continueItem={continueItem}
      inProgressCount={inProgressEntries.length}
      routes={routeItems}
      clues={clueItems.slice(0, 4)}
      activeBlockerCount={
        activeMemories.filter((m) => m.category === "blocker").length
      }
    />
  );
}
