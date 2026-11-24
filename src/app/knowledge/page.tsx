import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readCatalog } from "@/lib/knowledge/store";
import { KnowledgeLibrary } from "@/components/knowledge/library";
import "@/components/knowledge/knowledge.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "我的知识 · 学习中心" };
export default async function KnowledgePage({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const params = await searchParams;
  return (
    <KnowledgeLibrary
      initial={await readCatalog(session.user.id)}
      selectedDomain={typeof params.domain === "string" ? params.domain : ""}
      user={session.user}
    />
  );
}
