import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { curriculum, lessonLocation } from "@/lib/curriculum/catalog";
import { graphLayer } from "@/lib/star-map/model";
import { readStarGraph } from "@/lib/star-map/store";
import {
  buildDomainIslandData,
  listIslandDomains,
} from "@/lib/star-map/living-island-data";
import { readWorldExplorationState } from "@/lib/star-map/exploration-store";
import { LivingIslandWorkspace } from "@/components/star-map/living-island/living-island-workspace";

export const dynamic = "force-dynamic";
export const metadata = { title: "知识地图 · 学习中心" };

function resolveTargetDomain(
  requestedDomain: string | undefined,
  course: string | undefined,
  focus: string | undefined,
): string {
  if (requestedDomain) return requestedDomain;
  const cleanCourse = course ?? focus?.replace(/^course:/, "");
  if (cleanCourse) {
    const found = curriculum.courses.find((c) => c.id === cleanCourse);
    if (found) return found.domainId;
  }
  const cleanLesson = focus?.replace(/^lesson:/, "");
  if (cleanLesson) {
    const loc = lessonLocation(cleanLesson);
    if (loc) return loc.course.domainId;
  }
  return "ai-agents";
}

export default async function StarMapPage({
  searchParams,
}: {
  searchParams: Promise<{
    focus?: string;
    layer?: string;
    course?: string;
    domain?: string;
  }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  const params = await searchParams;
  const focus = typeof params.focus === "string" ? params.focus : undefined;
  const course = typeof params.course === "string" ? params.course : undefined;
  const requestedDomain =
    typeof params.domain === "string" ? params.domain : undefined;
  const layer = graphLayer(
    typeof params.layer === "string" ? params.layer : undefined,
    focus,
  );

  const activeDomainId = resolveTargetDomain(requestedDomain, course, focus);
  const domains = listIslandDomains();

  const [publicGraph, personalGraph, initialExploration, islandData] =
    await Promise.all([
      readStarGraph(session.user.id, "public"),
      readStarGraph(session.user.id, "personal"),
      readWorldExplorationState(session.user.id),
      buildDomainIslandData(activeDomainId),
    ]);

  return (
    <LivingIslandWorkspace
      key={islandData.domainId}
      data={islandData}
      domains={domains}
      initialExploration={initialExploration}
      publicGraph={publicGraph}
      personalGraph={personalGraph}
      userId={session.user.id}
      initialLayer={layer}
      initialCourse={course}
      initialFocus={focus}
    />
  );
}
