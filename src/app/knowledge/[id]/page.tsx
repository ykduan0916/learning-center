import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { readCatalog, readNode } from "@/lib/knowledge/store";
import { ProfileError } from "@/lib/profiles";
import { KnowledgeReader } from "@/components/knowledge/reader";
import "@/components/knowledge/knowledge.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "知识与笔记 · 学习中心" };
export default async function NodePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string; from?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  try {
    const record = await readNode(session.user.id, id);
    const { view, from } = await searchParams;
    const initialView =
      view === "edit" || view === "connections" || view === "read"
        ? view
        : record.note.body
          ? "read"
          : "edit";
    return (
      <KnowledgeReader
        initial={record}
        initialCatalog={await readCatalog(session.user.id)}
        user={session.user}
        initialView={initialView}
        returnToStarMap={from === "star-map"}
      />
    );
  } catch (e) {
    if (e instanceof ProfileError && e.status === 404) notFound();
    throw e;
  }
}
