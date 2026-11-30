import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { lessonLocation } from "@/lib/curriculum/catalog";
import { readCoursePackage } from "@/lib/curriculum/content";
import { readRoutes } from "@/lib/routes/store";
import { auth } from "@/lib/auth";
import { loadLearningContent, publicContent } from "@/lib/learning/content";
import { LessonReferences } from "@/components/learning/lesson-references";
import { LessonDeltas } from "@/components/learning/lesson-deltas";
import {
  LessonArticle,
  LessonContents,
} from "@/components/learning/lesson-article";
import { StartLesson } from "@/components/pathways/start";
import { CollectLesson } from "@/components/knowledge/collect-lesson";
import { LearningLayerPanel } from "@/components/learning/learning-layer-panel";
import { FlagshipLab } from "@/components/learning/flagship-lab";
import { TutorBot } from "@/components/learning/tutor/tutor-bot";
import { collectedFrom } from "@/lib/knowledge/collect";
import { readCatalog } from "@/lib/knowledge/store";
import { buildPublicToPrivateNoteMap } from "@/lib/knowledge/public-links";
import { readLearningCatalog } from "@/lib/learning/store";
import { ProfileError } from "@/lib/errors";
import { publicationState } from "@/lib/content-pipeline/published";
import { publishedDeltasForLesson } from "@/lib/content-pipeline/incremental";
import { existingTeachingUpdates } from "@/lib/content-pipeline/teaching-dependencies";
import "@/components/knowledge/knowledge.css";
import "@/components/learning/learning.css";
import "@/components/pathways/pathways.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "阅读学习内容 · 学习中心" };
export default async function TopicPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; node?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const { id } = await params;
  const { from, node } = await searchParams;
  const location = lessonLocation(id);
  const routes = location ? await readRoutes(session.user.id) : null;
  const courseRoute = routes?.routes.find(
    (r) => r.guidance?.templateId === location?.course.id && r.latestVersion,
  );
  const [snapshot, catalog] = await Promise.all([
      loadLearningContent(id).catch((e) => {
        if (e instanceof ProfileError && e.status === 404) notFound();
        throw e;
      }),
      readLearningCatalog(session.user.id),
    ]),
    c = publicContent(snapshot),
    entry = catalog.entries.find((e) => e.unitId === id && !e.archived);
  const publication = id.startsWith("public-")
    ? await publicationState(id)
    : null;
  const [coursePackage, collectedId, personalCatalog, publishedDeltas] =
    await Promise.all([
      location ? readCoursePackage(id) : null,
      location ? collectedFrom(session.user.id, id) : null,
      readCatalog(session.user.id).catch(() => null),
      publishedDeltasForLesson(c.unit.id, location?.course.id, undefined, session.user.id),
    ]);
  const linkedNotes = personalCatalog
    ? (buildPublicToPrivateNoteMap(personalCatalog.nodes).byUnitId.get(id) ??
      [])
    : [];
  const sourceUpdates = publication
    ? []
    : await existingTeachingUpdates(
        c.materials,
        undefined,
        coursePackage?.review.sourceHashes,
      );
  return (
    <main id="main" className="study-main" data-surface="desk">
      {from === "star-map" && (
        <a
          className="study-back"
          href={`/star-map?layer=public&focus=${encodeURIComponent(
            node?.startsWith(`concept:${id}:`) ? node : `lesson:${id}`,
          )}`}
        >
          返回知识星图
        </a>
      )}
      {location && (
        <nav className="lesson-course-trail" aria-label="课程位置">
          <a href="/courses">课程</a>
          <span aria-hidden="true">/</span>
          <a href={`/explore/${location.course.id}`}>{location.course.title}</a>
          <span aria-hidden="true">/</span>
          <span>
            第 {location.index + 1} 节，共 {location.course.lessons.length} 节
          </span>
          {courseRoute && (
            <a
              href={`/paths/${courseRoute.id}?version=${courseRoute.latestVersion}`}
            >
              我的学习安排 →
            </a>
          )}
        </nav>
      )}
      <header className="study-path-heading">
        <p className="study-label">{c.unit.domain}</p>
        <h1>{c.unit.title}</h1>
        <p>{c.unit.subtitle}</p>
        {publication?.source_changed && (
          <p role="status">
            参考来源有了新版本，新版讲解核对后发布。
          </p>
        )}
        {publication &&
          !publication.source_changed &&
          !["ready", "unchanged"].includes(publication.source_status) && (
            <p role="status">
              参考来源最近一次没有核验成功，本页仍是上次发布的内容。
            </p>
          )}
        {sourceUpdates.length > 0 && (
          <p role="status">
            参考来源有变化（{sourceUpdates.map((s) => s.title).join("、")}），新版讲解核对后发布。
            <a href="/updates">查看更新</a>
          </p>
        )}
      </header>
      <div className="study-reader-layout">
        <aside className="study-reader-aside">
          <div className="study-reader-action">
            {!location && (
              <>
                <h2>学完能做到</h2>
                <ul className="study-goal-list">
                  {c.unit.goals.map((g) => (
                    <li key={g.id}>{g.statement}</li>
                  ))}
                </ul>
              </>
            )}
            <StartLesson
              userId={session.user.id}
              unitId={c.unit.id}
              entry={entry}
              path={
                courseRoute
                  ? {
                      routeId: courseRoute.id,
                      version: courseRoute.latestVersion!,
                    }
                  : undefined
              }
              label="开始练习"
            />
            {entry && entry.unitVersion !== c.unit.version && (
              <p className="study-muted">
                你的练习记录基于 {entry.unitVersion} 版讲解，继续时打开原版本。
              </p>
            )}
            {location && (
              <CollectLesson lessonId={c.unit.id} collectedId={collectedId} />
            )}
            {linkedNotes.length > 0 && (
              <div
                className="study-linked-private-notes"
                aria-label="已关联私人笔记"
              >
                <small>我关联的私人笔记（{linkedNotes.length}）</small>
                <ul>
                  {linkedNotes.map((ln) => (
                    <li key={ln.id}>
                      <a href={`/knowledge/${encodeURIComponent(ln.id)}`}>
                        <span className="knowledge-meta-pill is-role">
                          {ln.roleLabel}
                        </span>{" "}
                        {ln.title} →
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="lesson-desktop-contents">
            <h2>本节目录</h2>
            <LessonContents source={c.lesson} unitId={c.unit.id} />
          </div>
          <details className="lesson-mobile-contents">
            <summary>本节目录</summary>
            <LessonContents source={c.lesson} unitId={c.unit.id} />
          </details>
        </aside>
        <article className="study-reading">
          <FlagshipLab
            unitId={c.unit.id}
            userId={session.user.id}
            mode="reader"
            entry={entry}
            courseRoute={
              courseRoute
                ? {
                    routeId: courseRoute.id,
                    version: courseRoute.latestVersion!,
                  }
                : undefined
            }
          />
          <LessonArticle
            source={c.lesson}
            unitId={c.unit.id}
            shownSummary={c.unit.subtitle}
          />
          <LessonReferences materials={c.materials} />
          <LessonDeltas deltas={publishedDeltas} />
          {location && (
            <nav className="lesson-course-next" aria-label="课程前后单元">
              {location.index > 0 ? (
                <a
                  href={`/learn/topics/${location.course.lessons[location.index - 1].id}`}
                >
                  <small>上一节</small>
                  {location.course.lessons[location.index - 1].title}
                </a>
              ) : (
                <a href={`/explore/${location.course.id}`}>
                  <small>回到课程</small>
                  {location.course.title}
                </a>
              )}
              {location.index + 1 < location.course.lessons.length ? (
                <a
                  href={`/learn/topics/${location.course.lessons[location.index + 1].id}`}
                >
                  <small>下一节</small>
                  {location.course.lessons[location.index + 1].title}
                </a>
              ) : (
                <a href={`/explore/${location.course.id}`}>
                  <small>本课最后一节</small>
                  回到课程目录
                </a>
              )}
            </nav>
          )}
          <div className="lesson-reading-end">
            <h2>读完了，动手试一次</h2>

            <StartLesson
              userId={session.user.id}
              unitId={c.unit.id}
              entry={entry}
              path={
                courseRoute
                  ? {
                      routeId: courseRoute.id,
                      version: courseRoute.latestVersion!,
                    }
                  : undefined
              }
              label="开始练习"
            />
            {location && (
              <CollectLesson lessonId={c.unit.id} collectedId={collectedId} />
            )}
            {linkedNotes.length > 0 && (
              <div
                className="study-linked-private-notes"
                aria-label="已关联私人笔记"
              >
                <small>我关联的私人笔记（{linkedNotes.length}）</small>
                <ul>
                  {linkedNotes.map((ln) => (
                    <li key={ln.id}>
                      <a href={`/knowledge/${encodeURIComponent(ln.id)}`}>
                        <span className="knowledge-meta-pill is-role">
                          {ln.roleLabel}
                        </span>{" "}
                        {ln.title} →
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </article>
      </div>
      <LearningLayerPanel unitId={c.unit.id} mode="reader" />
      <TutorBot
        mode="reader"
        unitId={c.unit.id}
        unitTitle={c.unit.title}
        domainTitle={c.unit.domain}
        userId={session.user.id}
        sectionCount={Math.max(1, c.lesson.split(/^## /m).length - 1)}
      />
    </main>
  );
}
