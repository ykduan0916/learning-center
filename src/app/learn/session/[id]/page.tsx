import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { ProfileError } from "@/lib/profiles";
import { readLearningSession } from "@/lib/learning/store";
import { currentLessonVersion } from "@/lib/learning/lesson-revisions";
import { LearningWorkspace } from "@/components/learning/workspace";
import "@/components/knowledge/knowledge.css";
import "@/components/learning/learning.css";
import "@/components/pathways/pathways.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "学习工作区 · 学习中心" };
export default async function SessionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  try {
    const detail = await readLearningSession(session.user.id, id);
    const runtimeOrigin =
      process.env.NEXT_PUBLIC_EXPERIMENT_ORIGIN ||
      (process.env.VERCEL === "1"
        ? "/api/experiment-runtime"
        : `http://learning-runtime.localhost:${process.env.LEARNING_E2E === "1" ? 3228 : 3227}`);
    return (
      <LearningWorkspace
        runtimeOrigin={runtimeOrigin}
        userId={session.user.id}
        initial={detail}
        currentVersion={currentLessonVersion(detail.unitId)}
      />
    );
  } catch (e) {
    if (e instanceof ProfileError && e.status === 404) notFound();
    throw e;
  }
}
