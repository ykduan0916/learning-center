"use client";
import { useState } from "react";
import type { ProfileRecord } from "@/lib/profile-schema";
import type { Pathway } from "@/lib/pathways/catalog";
import { matchPathway } from "@/lib/pathways/match";
import type { LearningCatalog } from "@/lib/learning/schema";
import { stages, stageNames } from "@/lib/learning/schema";
import type { RouteCatalog, RouteDetail } from "@/lib/routes/schema";
import { useProfileEditor } from "../use-profile-editor";
import { ProfileFeedback } from "../profile-feedback";
import { HomeIcon } from "./home-artwork";
import { StarPreview } from "./star-preview";
import { OutcomeSliceHub } from "@/components/learning/outcome-slice-hub";
export function LearningHome({
  initial,
  userId,
  paths,
  learning,
  routes,
  activeRoute,
}: {
  initial: ProfileRecord;
  userId: string;
  paths: Pathway[];
  learning: LearningCatalog;
  routes: RouteCatalog;
  activeRoute: RouteDetail | null;
}) {
  const editor = useProfileEditor(initial, userId),
    [filter, setFilter] = useState("全部方向");
  const profile = editor.record.profile,
    hasGoal = !!(profile.goal.topic || profile.goal.outcome),
    ranked = paths
      .map((p) => ({ path: p, match: matchPathway(p, profile) }))
      .sort((a, b) => b.match.score - a.match.score);
  const latest = learning.entries.find((e) => !e.archived),
    hasWork = (e: LearningCatalog["entries"][number]) =>
      e.submittedStages?.includes("practice") &&
      e.submittedStages.includes("transfer"),
    recent = latest,
    currentPath = recent
      ? recent.path
        ? routes.routes.find((r) => r.id === recent.path!.routeId)
        : undefined
      : routes.routes.find((r) => r.guidance),
    suggested = ranked[0]?.path;
  const currentLessons =
      activeRoute?.plan.steps
        .filter(
          (s) =>
            s.included &&
            s.purpose === "learn" &&
            s.learningTarget &&
            activeRoute.inspection.selectedStepIds.includes(s.id),
        )
        .flatMap((s) => {
          const t = s.learningTarget!,
            base = paths
              .flatMap((p) => p.lessons)
              .find((u) => u.id === t.unitId);
          if (!base) return [];
          const entry = learning.entries.find(
              (e) =>
                e.path?.routeId === activeRoute.plan.id &&
                e.path.version === activeRoute.version &&
                e.unitId === t.unitId,
            ),
            stage = activeRoute.plan.stages.find((g) => g.id === s.stageId);
          return [
            {
              ...base,
              ...entry?.learningSummary,
              id: t.unitId,
              version: t.unitVersion,
              title: stage?.title || entry?.title || base.title,
              outcomes: stage ? [stage.outcome] : base.outcomes,
              preview:
                entry?.learningSummary?.preview ||
                (base.version === t.unitVersion
                  ? base.preview
                  : "本路线使用的内容版本与当前目录不同，请回路线核对；旧学习记录仍保留。"),
            },
          ];
        }) || [],
    nextLesson =
      recent && hasWork(recent) && recent.path
        ? currentLessons.find(
            (u) =>
              !learning.entries.some(
                (e) =>
                  e.path?.routeId === recent.path!.routeId &&
                  e.path.version === recent.path!.version &&
                  e.unitId === u.id &&
                  hasWork(e),
              ),
          )
        : undefined,
    focusEntry = nextLesson
      ? learning.entries.find(
          (e) =>
            e.path?.routeId === recent?.path?.routeId &&
            e.path?.version === recent?.path?.version &&
            e.unitId === nextLesson.id,
        )
      : recent,
    lesson =
      nextLesson ||
      (recent?.learningSummary
        ? {
            ...recent.learningSummary,
            id: recent.unitId,
            title: recent.title,
            version: recent.unitVersion,
          }
        : currentLessons[0]);
  const resume = focusEntry
    ? `/learn/session/${focusEntry.id}`
    : currentPath?.guidance
      ? `/paths/${currentPath.id}?version=${recent?.path?.version || currentPath.latestVersion}&begin=1`
      : null;
  const featuredPath = lesson
    ? paths.find((p) => p.lessons.some((u) => u.id === lesson.id)) || suggested
    : suggested;
  const shownLesson = lesson || suggested.lessons[0];
  const shownLessons = currentLessons.length
    ? currentLessons
    : lesson
      ? [lesson]
      : suggested.lessons;
  const matching = ranked.some((x) => x.match.matched);
  const active = learning.entries.filter((e) => !e.archived);
  const completedCount = active.filter((e) => hasWork(e)).length;
  const inProgressCount = active.length - completedCount;
  const visiblePaths = ranked.filter(
    ({ path }) => filter === "全部方向" || path.domain === filter,
  );
  const domainCount = new Set(paths.map((p) => p.domain)).size;
  const courseCount = paths.length;
  const lessonCount = paths.reduce((n, p) => n + p.lessons.length, 0);
  return (
    <div className="study-main learning-home">
      <main className="home-content" id="main" tabIndex={-1}>
        <header className="home-intro">
          <div className="home-intro-main">
            <p className="eyebrow">继续学习</p>
            <h1>
              {hasGoal
                ? profile.goal.topic
                : "先定一个想学懂的主题"}
            </h1>
            {hasGoal && profile.goal.outcome && (
              <p className="home-intro-outcome">{profile.goal.outcome}</p>
            )}
            <details className="study-goal-edit home-goal-edit">
              <summary>
                <HomeIcon name="edit" />
                {hasGoal ? "修改目标" : "写下目标"}
              </summary>
              <div>
                <label htmlFor="home-topic">
                  主题
                  <input
                    id="home-topic"
                    name="learning-topic"
                    autoComplete="off"
                    value={editor.profile.goal.topic}
                    maxLength={200}
                    onChange={(e) =>
                      editor.update({
                        goal: { ...editor.profile.goal, topic: e.target.value },
                      })
                    }
                    placeholder="例如：理解本体与 Agent，能判断该怎么用"
                  />
                </label>
                <label htmlFor="home-outcome">
                  想做出的成果
                  <textarea
                    id="home-outcome"
                    name="learning-outcome"
                    autoComplete="off"
                    value={editor.profile.goal.outcome}
                    rows={3}
                    maxLength={1000}
                    onChange={(e) =>
                      editor.update({
                        goal: {
                          ...editor.profile.goal,
                          outcome: e.target.value,
                        },
                      })
                    }
                    placeholder="例如：为自己的研究任务设计一个有证据边界的方案"
                  />
                </label>
                <div className="study-actions">
                  <button
                    type="button"
                    onClick={() => void editor.save()}
                    disabled={
                      editor.saving || (!editor.dirty && !editor.blocked)
                    }
                  >
                    保存目标
                  </button>
                  <span role="status">{editor.status}</span>
                </div>
                <ProfileFeedback editor={editor} userId={userId} />
              </div>
            </details>
          </div>
          {(completedCount > 0 || inProgressCount > 0 || routes.routes.length > 0) && (
          <dl className="home-stats" data-lenso-slot="group">
            <div>
              <dt>学过的单元</dt>
              <dd>{completedCount}</dd>
            </div>
            <div>
              <dt>进行中</dt>
              <dd>{inProgressCount}</dd>
            </div>
            <div>
              <dt>我的路线</dt>
              <dd>{routes.routes.length}</dd>
            </div>
          </dl>
          )}
        </header>

        <section
          className="study-current home-learning-grid"
          aria-labelledby="focus-lesson"
        >
          <article className={`home-focus theme-${featuredPath.id}`} data-lenso-slot="group">
            <div className="home-focus-top">
              <span className="home-now-dot" />
              {resume ? (nextLesson ? "下一节" : "继续学习") : "推荐从这里开始"}
              <span>
                {learning.units.find((u) => u.id === shownLesson.id)?.domain ||
                  featuredPath.domain}
              </span>
            </div>
            <div className="home-focus-intro">
              <div>
                <h2 id="focus-lesson">{shownLesson.title}</h2>
                <p>{shownLesson.subtitle}</p>
              </div>
            </div>
            <div className="study-session-goal home-session-goal">
              <h3 id="this-session-goal">
                {resume ? "这次要做到" : "学完能做到"}
              </h3>
              <p>{shownLesson.outcomes[0]}</p>
            </div>
            {resume && recent?.resumeNote && (
              <blockquote className="home-resume-note">
                上次记下：{recent.resumeNote}
                {recent.resumeNoteTruncated ? "…" : ""}
              </blockquote>
            )}
            <div className="home-focus-bottom">
              <span className="home-duration">
                <HomeIcon name="clock" />
                {focusEntry
                  ? `停在「${stageNames[stages.indexOf(focusEntry.stage)]}」`
                  : `约 ${shownLesson.minutes.min}—${shownLesson.minutes.max} 分钟`}
              </span>
              <a
                className="study-primary"
                href={resume || `/learn/topics/${shownLesson.id}`}
              >
                {resume
                  ? focusEntry
                    ? "继续学习"
                    : nextLesson
                      ? "开始下一节"
                      : "开始第一节"
                  : "开始阅读"}
                <HomeIcon name="arrow" />
              </a>
            </div>
          </article>
          <aside className="home-itinerary" data-lenso-slot="group">
            <div className="home-panel-title">
              <HomeIcon name="route" />
              <h3>
                {currentPath ? "我的路线" : lesson ? "当前单元" : "这门课的顺序"}
              </h3>
            </div>
            <p className="home-route-name">
              {currentPath?.title ||
                (lesson ? shownLesson.title : suggested.title)}
            </p>
            <ol className="study-mini-path home-route-steps">
              {shownLessons.map((u, i) => {
                const evidence = learning.entries.find(
                  (e) =>
                    e.unitId === u.id &&
                    !e.archived &&
                    (recent?.path
                      ? e.path?.routeId === recent.path.routeId &&
                        e.path?.version === recent.path.version
                      : e.id === recent?.id),
                );
                return (
                  <li
                    key={u.id}
                    className={u.id === shownLesson.id ? "is-current" : ""}
                  >
                    <span>{i + 1}</span>
                    <div>
                      <strong>{u.title}</strong>
                      {evidence && (
                        <small>
                          {hasWork(evidence)
                            ? "已作答"
                            : `进行到「${stageNames[stages.indexOf(evidence.stage)]}」`}
                        </small>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            {currentPath ? (
              <a
                className="home-text-link"
                href={`/paths/${currentPath.id}?version=${recent?.path?.version || currentPath.latestVersion}`}
              >
                整条路线
                <HomeIcon name="arrow" />
              </a>
            ) : !lesson ? (
              <a className="home-text-link" href={`/explore/${suggested.id}`}>
                查看课程安排
                <HomeIcon name="arrow" />
              </a>
            ) : (
              <a className="home-text-link" href="/learn">
                学习记录
                <HomeIcon name="arrow" />
              </a>
            )}
            <div className="home-content-excerpt">
              <HomeIcon name="book" />
              <div>
                <span>本节开头</span>
                <p>{shownLesson.preview}</p>
              </div>
            </div>
          </aside>
        </section>

        <StarPreview
          domains={domainCount}
          courses={courseCount}
          lessons={lessonCount}
        />

        <OutcomeSliceHub
          surface="home"
          initialSessions={active.map((e) => ({
            id: e.id,
            unitId: e.unitId,
            stage: e.stage,
            submittedStages: e.submittedStages ?? [],
            updatedAt: e.updatedAt,
            archived: e.archived,
          }))}
        />

        {hasGoal && !matching && (
          <p className="study-gap">
            还没有专门讲“{profile.goal.topic || profile.goal.outcome}”的课程。可以从相近领域开始，或
            <a href="/recommend">结合自己的材料找方向</a>。
          </p>
        )}

      </main>
    </div>
  );
}
