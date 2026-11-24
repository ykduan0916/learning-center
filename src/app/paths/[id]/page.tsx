import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { readRoute } from "@/lib/routes/store";
import { readLearningCatalog } from "@/lib/learning/store";
import { ProfileError } from "@/lib/errors";
import { PathPlan } from "@/components/pathways/plan";
import "@/components/learning/learning.css";
import "@/components/pathways/pathways.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "我的学习路线 · 学习中心" };
export default async function PathPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string; begin?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const { id } = await params,
    q = await searchParams;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const version = q.version ? Number(q.version) : 1;
  if (!Number.isSafeInteger(version) || version < 1) notFound();
  try {
    const [detail, learning] = await Promise.all([
      readRoute(session.user.id, id, version),
      readLearningCatalog(session.user.id),
    ]);
    return (
      <PathPlan
        detail={detail}
        learning={learning}
        userId={session.user.id}
        begin={q.begin === "1"}
      />
    );
  } catch (e) {
    if (e instanceof ProfileError && e.status === 404) notFound();
    throw e;
  }
}
