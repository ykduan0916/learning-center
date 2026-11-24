import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readRecommendations } from "@/lib/recommendation/store";
import { RecommendationWorkspace } from "@/components/recommendation/workspace";
import "@/components/recommendation/recommendation.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "下一步学什么 · 学习中心" };
export default async function RecommendationPage() {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) redirect("/login");
  return (
    <RecommendationWorkspace initial={await readRecommendations(s.user.id)} />
  );
}
