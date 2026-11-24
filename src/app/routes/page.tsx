import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readRoutes } from "@/lib/routes/store";
import { RouteWorkspace } from "@/components/routes/workspace";
import "@/components/knowledge/knowledge.css";
import "@/components/routes/routes.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "学习路线 · 学习中心" };
export default async function RoutesPage({
  searchParams,
}: {
  searchParams: Promise<{ route?: string }>;
}) {
  const params = await searchParams;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  return (
    <RouteWorkspace
      initial={await readRoutes(session.user.id)}
      userId={session.user.id}
      initialRoute={typeof params.route === "string" ? params.route : undefined}
    />
  );
}
