import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { graphLayer } from "@/lib/star-map/model";
import { readStarGraph } from "@/lib/star-map/store";
import { StarMapWorkspace } from "@/components/star-map/workspace";
import "@/components/star-map/star-map.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "知识星图 · 学习中心" };
export default async function StarMapPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string; layer?: string;course?:string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const params = await searchParams;
  const focus = typeof params.focus === "string" ? params.focus : undefined;
  const layer = graphLayer(
    typeof params.layer === "string" ? params.layer : undefined,
    focus,
  );
  return (
    <StarMapWorkspace
      initial={await readStarGraph(session.user.id, layer)}
      layer={layer}
      userId={session.user.id}
      initialCourse={typeof params.course==="string"?params.course:undefined}
      initialFocus={typeof focus === "string" ? focus : undefined}
    />
  );
}
