import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { graphLayer } from "@/lib/star-map/model";
import { readStarGraph } from "@/lib/star-map/store";
import { buildWorldMapData } from "@/lib/star-map/world-layout";
import { readWorldExplorationState } from "@/lib/star-map/exploration-store";
import { StarMapWorkspace } from "@/components/star-map/workspace";
import { WorldMapWorkspace } from "@/components/star-map/world-workspace";
import "@/components/star-map/star-map.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "知识大陆 · 学习中心" };

export default async function StarMapPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string; layer?: string; course?: string }>;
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

  const [graphSignals, initialExploration] = await Promise.all([
    readStarGraph(session.user.id, "public"),
    readWorldExplorationState(session.user.id),
  ]);
  const world = buildWorldMapData();

  return (
    <WorldMapWorkspace
      world={world}
      initialExploration={initialExploration}
      graphSignals={graphSignals}
      userId={session.user.id}
      initialCourse={course}
      initialFocus={focus}
    />
  );
}
