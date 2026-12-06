"use client";
import { navigate } from "@/components/site-navigation";
import { conceptNodeId } from "@/lib/star-map/model";
import { useState } from "react";
import { courseTrack } from "@/lib/curriculum/tracks";
import type { Pathway } from "@/lib/pathways/catalog";
import type { RouteCatalog } from "@/lib/routes/schema";
import { entryPlan, type CourseEntry } from "@/lib/curriculum/entry";
import {
  levelLabels,
  levels,
  lessonPrerequisites,
  type EntryLevel,
} from "@/lib/curriculum/catalog";
import { useRouteWrite } from "../routes/use-route-write";
import { StudyNavigation } from "../pathways/navigation";
import { AuthForm } from "../auth-form";
import { KnowledgeInline } from "../knowledge/markdown";
import { CourseAfterSection } from "../learning/lesson-guidance";
import type { CourseAfterGuidance } from "@/lib/curriculum/guidance";
export function CoursePreview({
  path,
  userId,
  context,
  existing,
  suggested,
  matched,
  fromStar = false,
  afterGuidance,
}: {
  path: Pathway;
  userId: string;
  context: RouteCatalog["context"];
  existing?: RouteCatalog["routes"][number];
  suggested: EntryLevel;
  matched: boolean;
  fromStar?: boolean;
  afterGuidance?: CourseAfterGuidance;
}) {
  const [entry, setEntry] = useState<CourseEntry>(
      existing?.guidance?.entry ?? { level: suggested, answers: {} },
    ),
    [bind, setBind] = useState(matched && !!context.currentGoal);
  const write = useRouteWrite(userId, async (r) => {
    if (r.id) navigate(`/paths/${r.id}?version=${r.version}&begin=1`);
  });
  const all = [
      ...(path.prerequisites?.flatMap((p) => p.lessons) ?? []),
      ...path.lessons,
    ],
    checks = Object.fromEntries(
      all.flatMap((l) => (l.entryCheck ? [[l.id, l.entryCheck]] : [])),
    ),
    plan = entryPlan(path.course!, entry, checks);
  const same =
    existing?.guidance?.entry &&
    (existing.goalBinding?.id ?? null) ===
      (bind ? (context.currentGoal?.id ?? null) : null) &&
    (existing.goalBinding?.fingerprint ?? null) ===
      (bind ? (context.currentGoal?.fingerprint ?? null) : null) &&
    existing.guidance.contentFingerprint === path.contentFingerprint &&
    JSON.stringify(existing.guidance.entry) === JSON.stringify(entry);
  const diagnose = all.filter(
    (l) => plan.skipped.includes(l.id) || plan.needsReview.includes(l.id),
  );
  return (
    <main className="study-main course-page" id="main">
      <StudyNavigation starNode={fromStar ? `course:${path.id}` : undefined} />
      <a
        className="study-back"
        href={`/courses?domain=${path.course!.domainId}&track=${path.course!.trackId ?? ""}`}
      >
        {courseTrack(path.course!)?.title ?? "全部课程"}
      </a>
      <header className="course-heading">
        <span>{path.domain}</span>
        <h1>{path.title}</h1>
        <p>{path.outcome}</p>
      </header>
      <div className="course-layout">
        <section
          className="course-modules"
          aria-labelledby="course-modules-title"
        >
          <h2 id="course-modules-title">课程模块</h2>
          {(path.prerequisites?.length ?? 0) > 0 && (
            <section className="course-bridges">
              <h3>进入这门课前</h3>
              {path.prerequisites!.map((p) => (
                <a href={`/explore/${p.id}`} key={p.id}>
                  {p.title}
                  <span>补学入口 ↗</span>
                </a>
              ))}
            </section>
          )}
          {path.course!.modules.map((module) => (
            <section key={module.id} aria-labelledby={`group-${module.id}`}>
              <h3 className="course-module-group" id={`group-${module.id}`}>
                {module.title}
              </h3>
              <ol
                className="course-module-list"
                start={
                  path.lessons.findIndex((l) => l.id === module.lessonIds[0]) +
                  1
                }
              >
                {module.lessonIds.map((id) => {
                  const i = path.lessons.findIndex((l) => l.id === id),
                    l = path.lessons[i];
                  return (
                    <li
                      id={`module-${i + 1}`}
                      key={l.id}
                      className={
                        plan.skipped.includes(l.id) ? "course-skipped" : ""
                      }
                    >
                      <span className="course-module-number">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <article>
                        <div className="course-module-top">
                          <span>
                            {levelLabels[path.course!.lessons[i].level]}
                          </span>
                          <span>
                            {l.minutes.min}—{l.minutes.max} 分钟
                          </span>
                        </div>
                        <h4>{l.title}</h4>
                        <ul className="course-outcomes">
                          {l.outcomes.map((o) => (
                            <li key={o}>{o}</li>
                          ))}
                        </ul>
                        <div className="course-concepts">
                          {l.concepts?.map((c) => (
                            <a
                              key={c}
                              href={`/star-map?course=${path.id}&focus=${encodeURIComponent(conceptNodeId(l.id, c))}`}
                            >
                              {c}
                            </a>
                          ))}
                        </div>
                        {lessonPrerequisites(path.course!, l.id).map(
                          (before) => (
                            <a
                              key={before.id}
                              className="course-prerequisite"
                              href={`/learn/topics/${before.id}?course=${path.id}`}
                            >
                              先修：{before.title}
                            </a>
                          ),
                        )}
                        <div className="course-module-actions">
                          <a
                            className="study-primary"
                            href={`/learn/topics/${l.id}?course=${path.id}`}
                          >
                            阅读与练习
                          </a>
                          <a href={`/star-map?course=${path.id}`}>
                            查看知识关系
                          </a>
                          {plan.skipped.includes(l.id) && (
                            <span>本次暂时跳过</span>
                          )}
                        </div>
                        <details>
                          <summary>讲解目录与检验方式</summary>
                          <ol>
                            {l.chapters.map((c) => (
                              <li key={c.id}>
                                <a
                                  href={`/learn/topics/${l.id}?course=${path.id}#${c.id}`}
                                >
                                  {c.title}
                                </a>
                              </li>
                            ))}
                          </ol>
                          <p>
                            先完成练习，再用新的情境检验；保存原答并对照分项标准自评。
                          </p>
                        </details>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          <CourseAfterSection afterGuidance={afterGuidance} />
          <details className="course-coverage">
            <summary>课程覆盖与依据</summary>
            <p>{path.limit}</p>
            {path.lessons.map((l) => (
              <div key={l.id}>
                <h3>{l.title}</h3>
                <p>{l.startingPoint.join("；")}</p>
                <ul>
                  {l.sources.map((s) => (
                    <li key={s.url}>
                      <a href={s.url} target="_blank" rel="noopener noreferrer">
                        {s.title}
                      </a>{" "}
                      · {s.checkedAt}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
        </section>
        <aside className="course-entry" aria-labelledby="course-entry-title">
          <h2 id="course-entry-title">这门课，从哪里开始</h2>
          <fieldset className="course-levels">
            <legend>我在这个主题的基础</legend>
            {levels.map((level) => (
              <label key={level}>
                <input
                  type="radio"
                  name="course-level"
                  checked={entry.level === level}
                  onChange={() => setEntry({ ...entry, level })}
                />
                {levelLabels[level]}
              </label>
            ))}
          </fieldset>
          {entry.level !== "foundation" && (
            <details className="course-diagnostic" open>
              <summary>用短题核对起点</summary>
              {diagnose.map((l) => (
                <fieldset key={l.id}>
                  <legend>
                    <KnowledgeInline source={l.entryCheck?.question ?? ""} />
                  </legend>
                  {l.entryCheck?.options.map((o, i) => (
                    <label key={i}>
                      <input
                        type="radio"
                        name={`check-${l.id}`}
                        checked={entry.answers[l.id] === i}
                        onChange={() =>
                          setEntry({
                            ...entry,
                            answers: { ...entry.answers, [l.id]: i },
                          })
                        }
                      />
                      <KnowledgeInline source={o} />
                    </label>
                  ))}
                  {entry.answers[l.id] !== undefined && (
                    <div className="course-check-result" role="status">
                      <strong>
                        {entry.answers[l.id] === l.entryCheck?.correctIndex
                          ? "这道题判断正确"
                          : "建议补学这一节"}
                      </strong>
                      <p>
                        <KnowledgeInline
                          source={l.entryCheck?.explanation ?? ""}
                        />
                      </p>
                      <a href={`/learn/topics/${l.id}`}>查看对应讲解</a>
                    </div>
                  )}
                </fieldset>
              ))}
            </details>
          )}
          <div className="course-entry-result" aria-live="polite">
            <strong>本次安排 {plan.included.length} 节</strong>
            {plan.skipped.length > 0 && (
              <p>
                {plan.skipped.length} 节可随时返回补学；短题答对不等于掌握。
              </p>
            )}
            {plan.needsReview.length > 0 && (
              <p>
                {plan.needsReview.length} 节基础尚未通过短题核对，会先安排补学。
              </p>
            )}
          </div>
          {context.currentGoal && (
            <label className="study-check">
              <input
                type="checkbox"
                checked={bind}
                onChange={(e) => setBind(e.target.checked)}
              />
              关联总目标：
              {context.currentGoal.topic || context.currentGoal.outcome}
            </label>
          )}
          {same ? (
            <a
              className="study-primary"
              href={`/paths/${existing!.id}?version=${existing!.latestVersion}`}
            >
              继续这门课
            </a>
          ) : (
            <button
              type="button"
              className="study-primary"
              disabled={write.busy || !!write.pending || write.expired}
              onClick={() =>
                write.execute({
                  type: "adopt",
                  id: crypto.randomUUID(),
                  templateId: path.id,
                  templateVersion: path.version,
                  contentFingerprint: path.contentFingerprint,
                  entry,
                  goalId: bind ? (context.currentGoal?.id ?? null) : null,
                  goalFingerprint: bind
                    ? (context.currentGoal?.fingerprint ?? null)
                    : null,
                  acknowledgeExploration: true,
                })
              }
            >
              {write.busy ? "正在保存…" : "保存起点，开始学习"}
            </button>
          )}
          {existing && !same && (
            <a href={`/paths/${existing.id}?version=${existing.latestVersion}`}>
              返回之前的学习安排
            </a>
          )}
          {write.error && (
            <div role="alert">
              <p>{write.error}</p>
              {write.pending && (
                <button
                  onClick={() => void write.retry()}
                  disabled={write.busy}
                >
                  重试保存
                </button>
              )}
            </div>
          )}
          {write.expired && <AuthForm onSuccess={() => void write.resume()} />}
        </aside>
      </div>
    </main>
  );
}
