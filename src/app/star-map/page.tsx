import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { graphLayer } from "@/lib/star-map/model";
import { readStarGraph } from "@/lib/star-map/store";
import { buildWorldMapData } from "@/lib/star-map/world-layout";
import { buildAiIslandData } from "@/lib/star-map/living-island-data";
import { readWorldExplorationState } from "@/lib/star-map/exploration-store";
import { StarMapWorkspace } from "@/components/star-map/workspace";
import { WorldMapWorkspace } from "@/components/star-map/world-workspace";
import "@/components/star-map/star-map.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "知识大陆 · 学习中心" };

export default async function StarMapPage({
  searchParams,
}: {
  searchParams: Promise<{
    focus?: string;
    layer?: string;
    course?: string;
    view?: string;
  }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  const params = await searchParams;
  const focus = typeof params.focus === "string" ? params.focus : undefined;
  const course = typeof params.course === "string" ? params.course : undefined;
  const view = typeof params.view === "string" ? params.view : undefined;
  const layer = graphLayer(
    typeof params.layer === "string" ? params.layer : undefined,
    focus,
  );

  if (layer === "personal") {
    return (
      <StarMapWorkspace
        initial={await readStarGraph(session.user.id, "personal")}
        layer="personal"
        userId={session.user.id}
        initialCourse={course}
        initialFocus={focus}
      />
    );
  }

  const [graphSignals, initialExploration, aiIsland] = await Promise.all([
    readStarGraph(session.user.id, "public"),
    readWorldExplorationState(session.user.id),
    buildAiIslandData(),
  ]);
  const world = buildWorldMapData();

  const aiCourseIds = new Set(aiIsland.courses.map((c) => c.id));
  const aiLessonIds = new Set(
    aiIsland.courses.flatMap((c) => c.lessons.map((l) => l.id)),
  );
  const cleanCourse = course ?? focus?.replace(/^course:/, "");
  const cleanLesson = focus?.replace(/^lesson:/, "");
  const pointsOutsideAi = Boolean(
    (course && !aiCourseIds.has(course)) ||
      (focus &&
        !(
          (cleanCourse && aiCourseIds.has(cleanCourse)) ||
          (cleanLesson && aiLessonIds.has(cleanLesson))
        )),
  );

  const initialView: "island" | "world" =
    view === "world"
      ? "world"
      : view === "island"
        ? "island"
        : pointsOutsideAi
          ? "world"
          : "island";

  return (
    <WorldMapWorkspace
      world={world}
      aiIsland={aiIsland}
      initialView={initialView}
      initialExploration={initialExploration}
      graphSignals={graphSignals}
      userId={session.user.id}
      initialCourse={course}
      initialFocus={focus}
    />
  );
}
