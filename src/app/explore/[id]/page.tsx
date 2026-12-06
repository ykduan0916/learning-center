import {CoursePreview} from "@/components/curriculum/course";
import {suggestEntry} from "@/lib/curriculum/entry";
import {loadCourseAfterGuidance} from "@/lib/curriculum/guidance";
import {readLearningCatalog} from "@/lib/learning/store";
import "@/components/curriculum/curriculum.css";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readProfile } from "@/lib/profiles";
import { readRoutes } from "@/lib/routes/store";
import { readPathway } from "@/lib/pathways/catalog";
import { matchPathway } from "@/lib/pathways/match";
import { PathPreview } from "@/components/pathways/preview";
import "@/components/learning/learning.css";
import "@/components/knowledge/knowledge.css";
import "@/components/pathways/pathways.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "选择学习路线 · 学习中心" };
export default async function ExplorePage({
  params,searchParams,
}: {
  params: Promise<{ id: string }>; searchParams:Promise<{from?:string}>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const path = await readPathway((await params).id);
  if (!path) notFound();
  const [record, routes, learningCatalog] = await Promise.all([
    readProfile(session.user.id),
    readRoutes(session.user.id),
    path.course ? readLearningCatalog(session.user.id).catch(() => null) : null,
  ]);
  if (path.course) {
    const afterGuidance = loadCourseAfterGuidance(path.course.id, {
      entries: learningCatalog?.entries,
      currentGoal: learningCatalog?.currentGoal,
    });
    return (
      <CoursePreview
        fromStar={(await searchParams).from === "star-map"}
        path={path}
        userId={session.user.id}
        context={routes.context}
        matched={matchPathway(path, record.profile).matched}
        suggested={suggestEntry(path.course, record.profile)}
        afterGuidance={afterGuidance}
        existing={routes.routes.find(
          (r) =>
            r.guidance?.templateId === path.id &&
            r.guidance.templateVersion === path.version &&
            r.latestVersion,
        )}
      />
    );
  }
  return (
    <PathPreview
      path={path}
      userId={session.user.id}
      reason={matchPathway(path, record.profile).reason}
      matched={matchPathway(path, record.profile).matched}
      context={routes.context}
      existing={routes.routes.find(
        (r) =>
          r.guidance?.templateId === path.id &&
          r.guidance.templateVersion === path.version &&
          r.latestVersion,
      )}
    />
  );
}
