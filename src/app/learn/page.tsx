import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readLearningCatalog } from "@/lib/learning/store";
import { LearningCatalogView } from "@/components/learning/catalog";
import "@/components/learning/learning.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "我的学习 · 学习中心" };
export default async function LearnPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  return (
    <LearningCatalogView
      userId={session.user.id}
      initial={await readLearningCatalog(session.user.id)}
    />
  );
}
