import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readMemories } from "@/lib/memory/store";
import { MemoryWorkspace } from "@/components/memory/workspace";
import "@/components/knowledge/knowledge.css";
import "@/components/memory/memory.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "学习记忆 · 学习中心" };
export default async function MemoryPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; record?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const params = await searchParams;
  return (
    <MemoryWorkspace
      initial={await readMemories(session.user.id)}
      user={{ id: session.user.id }}
      sourceId={typeof params.source === "string" ? params.source : ""}
      recordId={typeof params.record === "string" ? params.record : ""}
    />
  );
}
