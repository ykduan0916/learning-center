import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { readProfile } from "@/lib/profiles";
import { readLearningCatalog } from "@/lib/learning/store";
import { curriculum } from "@/lib/curriculum/catalog";
import { readCoursePackage } from "@/lib/curriculum/content";
import { LearningHome } from "@/components/pathways/home";
import "@/components/pathways/pathways.css";
import "@/components/pathways/home.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "首页 · 学习中心" };

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const record = await readProfile(session.user.id);
  if (!record.profile.onboardingCompleted) redirect("/profile");

  const [learning, packs] = await Promise.all([
    readLearningCatalog(session.user.id),
    Promise.all(
      curriculum.courses.flatMap((course) =>
        course.lessons.map((lesson) => readCoursePackage(lesson.id)),
      ),
    ),
  ]);

  const domainCount = new Set(curriculum.courses.map((c) => c.domainId)).size;
  const courseCount = curriculum.courses.length;
  const lessonCount = curriculum.courses.reduce(
    (sum, course) => sum + course.lessons.length,
    0,
  );
  const conceptCount = packs.reduce(
    (sum, pkg) => sum + (pkg?.concepts.length ?? 0),
    0,
  );

  const inProgressCount = learning.entries.filter(
    (entry) =>
      !entry.archived &&
      !(
        entry.submittedStages?.includes("practice") &&
        entry.submittedStages.includes("transfer")
      ),
  ).length;

  return (
    <LearningHome
      domainCount={domainCount}
      courseCount={courseCount}
      lessonCount={lessonCount}
      conceptCount={conceptCount}
      inProgressCount={inProgressCount}
    />
  );
}
