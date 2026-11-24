import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { readProfile } from "@/lib/profiles";
import { readLearningCatalog } from "@/lib/learning/store";
import { readRoutes, readRoute } from "@/lib/routes/store";
import { ProfileError } from "@/lib/errors";
import "@/components/curriculum/curriculum.css";
import { readPathway, readPathways } from "@/lib/pathways/catalog";
import { LearningHome } from "@/components/pathways/home";
import "@/components/pathways/pathways.css";
import "@/components/pathways/home.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "学习首页 · 学习中心" };
export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const record = await readProfile(session.user.id);
  if (!record.profile.onboardingCompleted) redirect("/profile");
  const [paths, learning, routes] = await Promise.all([
    readPathways(),
    readLearningCatalog(session.user.id),
    readRoutes(session.user.id),
  ]);
  const recent = learning.entries.find((e) => !e.archived),
    chosen = recent
      ? recent.path
        ? routes.routes.find((r) => r.id === recent.path!.routeId)
        : undefined
      : routes.routes.find((r) => r.guidance && r.latestVersion);
  const activeRoute = chosen?.latestVersion
    ? await readRoute(
        session.user.id,
        chosen.id,
        recent?.path?.version || chosen.latestVersion,
      ).catch((e) => {
        if (e instanceof ProfileError && e.status === 404) return null;
        throw e;
      })
    : null;
  if(chosen?.guidance&&!paths.some(p=>p.id===chosen.guidance!.templateId)){
    const legacy=await readPathway(chosen.guidance.templateId);if(legacy)paths.push(legacy);
  }
  return (
    <LearningHome
      initial={record}
      userId={session.user.id}
      paths={paths}
      learning={learning}
      routes={routes}
      activeRoute={activeRoute}
    />
  );
}
