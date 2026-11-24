"use client";
import { navigate } from "@/components/site-navigation";
import { useState } from "react";
import type { Pathway } from "@/lib/pathways/catalog";
import type { RouteCatalog } from "@/lib/routes/schema";
import { useRouteWrite } from "../routes/use-route-write";
import { AuthForm } from "../auth-form";
import { StudyNavigation } from "./navigation";
import { teachingLink } from "@/lib/learning/units";
import { KnowledgeMarkdown } from "../knowledge/markdown";
export function PathPreview({
  path,
  reason,
  userId,
  context,
  existing,
  matched,
}: {
  path: Pathway;
  reason: string;
  userId: string;
  context: RouteCatalog["context"];
  existing?: RouteCatalog["routes"][number];
  matched: boolean;
}) {
  const [bind, setBind] = useState(matched && !!context.currentGoal);
  const write = useRouteWrite(userId, async (r) => {
    if (r.id) navigate(`/paths/${r.id}?version=${r.version}&begin=1`);
  });
  return (
    <main className="study-main" id="main">
      <StudyNavigation />
      <a href="/courses" className="study-back">
        返回学习内容
      </a>
      <header className="study-path-heading">
        <p className="study-label">{path.domain}</p>
        <h1>{path.title}</h1>
        <p>{path.question}</p>
      </header>
      <div className="study-path-layout">
        <section className="study-path-main">
          <section className="study-path-goal">
            <h2>这条路线的学习目标</h2>
            <p>{path.outcome}</p>
            <p className="study-muted">{reason}</p>
          </section>
          <section>
            <h2>从这里走到成果</h2>
            <p>{path.reason}</p>
            <ol className="study-unit-list">
              {path.lessons.map((u, i) => (
                <li key={u.id}>
                  <span className="study-unit-number">{i + 1}</span>
                  <div>
                    <p className="study-muted">
                      {u.minutes.min}—{u.minutes.max} 分钟，可分次
                    </p>
                    <h3>
                      <a href={`/learn/topics/${u.id}`}>{u.title}</a>
                    </h3>
                    <p>{u.subtitle}</p>
                    <div className="study-unit-output">
                      <span>本节要能做到</span>
                      <p>{u.outcomes.join("；")}</p>
                    </div>
                    <div className="study-lesson-preview">
                      <p className="study-label">从这个问题开始</p>
                      <KnowledgeMarkdown source={u.readingPreview} />
                      <details className="study-chapter-preview">
                        <summary>
                          本节怎样讲 · {u.chapters.length} 个章节
                        </summary>
                        <ol>
                          {u.chapters.map((chapter) => (
                            <li key={chapter.id}>
                              <a href={`/learn/topics/${u.id}#${chapter.id}`}>
                                {chapter.title}
                              </a>
                            </li>
                          ))}
                        </ol>
                      </details>
                      <a
                        className="study-primary"
                        href={`/learn/topics/${u.id}`}
                      >
                        阅读这节讲解
                        <span className="visually-hidden">：{u.title}</span>
                      </a>
                    </div>
                    <details>
                      <summary>开始前需要了解什么</summary>
                      {u.startingPoint.map((p) => (
                        <p key={p}>{p}</p>
                      ))}
                    </details>
                    <details>
                      <summary>参考来源</summary>

                      <ul className="study-source-list">
                        {u.sources.map((m) => (
                          <li key={m.url}>
                            <a
                              href={teachingLink(m.url).href}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {m.title}（
                              {teachingLink(m.url).internal
                                ? "站内内容"
                                : "外部来源"}
                              ）
                            </a>
                            <p>{m.teachingUse}</p>
                            <small>
                              {m.locator}；核对日期 {m.checkedAt}
                            </small>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <section className="study-path-evaluation">
            <h2>怎样检验这次学习</h2>
            <p>
              每节先留下自己的起点判断，再阅读讲解、完成练习、换个情境作答。原答与使用过的提示分别保存；最后对照评价锚点自评，也能整理成独立笔记。
            </p>
            <p>
              顺序是教学建议，可以先查看任一节。尚未诊断你的基础，跳过和看完都不会自动成为“掌握”。
            </p>
          </section>
        </section>
        <aside className="study-path-aside">
          <h2>准备开始</h2>
          <p>
            {path.lessons.length} 个单元，
            {path.lessons.reduce((n, u) => n + u.minutes.min, 0)}—
            {path.lessons.reduce((n, u) => n + u.minutes.max, 0)} 分钟。
          </p>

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
          <p className="study-muted">
            这是一条可试学的专题路线，尚未领域审核。{path.limit}
          </p>
          {existing ? (
            <a
              className="study-primary"
              href={`/paths/${existing.id}?version=${existing.latestVersion}`}
            >
              打开已选路线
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
                  goalId: bind ? context.currentGoal?.id || null : null,
                  goalFingerprint: bind
                    ? context.currentGoal?.fingerprint || null
                    : null,
                  acknowledgeExploration: true,
                })
              }
            >
              {write.busy ? "正在保存路线…" : "采用路线，开始第一节"}
            </button>
          )}
          {write.error && (
            <div role="alert" className="learn-error">
              <p>{write.error}</p>
              {write.pending && (
                <button
                  onClick={() => void write.retry()}
                  disabled={write.busy}
                >
                  重试原请求
                </button>
              )}
            </div>
          )}
          {write.expired && <AuthForm onSuccess={() => void write.resume()} />}
          <small>
            确认后保存在“我的路线”。学习内容和作答会按本次版本保留。
          </small>
        </aside>
      </div>
    </main>
  );
}
