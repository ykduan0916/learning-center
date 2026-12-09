import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { graphLayer } from "@/lib/star-map/model";
import { readStarGraph } from "@/lib/star-map/store";
import { buildAiIslandData } from "@/lib/star-map/living-island-data";
import { readWorldExplorationState } from "@/lib/star-map/exploration-store";
import { LivingIslandWorkspace } from "@/components/star-map/living-island/living-island-workspace";

export const dynamic = "force-dynamic";
export const metadata = { title: "知识地图 · 学习中心" };

export default async function StarMapPage({
  searchParams,
}: {
  searchParams: Promise<{
    focus?: string;
    layer?: string;
    course?: string;
  }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  const params = await searchParams;
  const focus = typeof params.focus === "string" ? params.focus : undefined;
  const course = typeof params.course === "string" ? params.course : undefined;
  const layer = graphLayer(
    typeof params.layer === "string" ? params.layer : undefined,
    focus,
  );

  const [publicGraph, personalGraph, initialExploration, aiIsland] =
    await Promise.all([
      readStarGraph(session.user.id, "public"),
      readStarGraph(session.user.id, "personal"),
      readWorldExplorationState(session.user.id),
      buildAiIslandData(),
    ]);

  return (
    <LivingIslandWorkspace
      data={aiIsland}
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
