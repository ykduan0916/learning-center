import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readPathways } from "@/lib/pathways/catalog";
import { CourseLibrary } from "@/components/curriculum/library";
import { StudyNavigation } from "@/components/pathways/navigation";
import "@/components/pathways/pathways.css";
import "@/components/curriculum/curriculum.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "课程与领域 · 学习中心" };
export default async function Courses({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string; q?: string; track?: string }>;
}) {
  if (!(await auth.api.getSession({ headers: await headers() })))
    redirect("/login");
  return (
    <main className="study-main" id="main">
      <StudyNavigation />
      <CourseLibrary
        paths={await readPathways()}
        initialDomain={(await searchParams).domain}
        initialQuery={(await searchParams).q}
        initialTrack={(await searchParams).track}
      />
    </main>
  );
}
