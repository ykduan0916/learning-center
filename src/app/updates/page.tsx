import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminUser } from "@/lib/account/admin";
import { updateCatalog } from "@/lib/content-pipeline/store";
import { ContentUpdates } from "@/components/content-updates/hub";
import "@/components/pathways/pathways.css";
import "@/components/knowledge/knowledge.css";
import "@/components/learning/learning.css";
import "@/components/content-updates/updates.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "知识更新 · 学习中心",
  referrer: "no-referrer" as const,
};

export default async function UpdatesPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const admin = isAdminUser(session.user);
  return (
    <ContentUpdates
      userId={session.user.id}
      isAdmin={admin}
      initial={JSON.parse(
        JSON.stringify(
          await updateCatalog(undefined, {
            userId: session.user.id,
            includeReviewDeltas: admin,
          }),
        ),
      )}
    />
  );
}
