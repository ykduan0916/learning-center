"use client";
import { navigate } from "@/components/site-navigation";
import { useState } from "react";
import {
  type LearningCatalog,
  stageNames,
  stages,
} from "@/lib/learning/schema";
import { useLearningWrite } from "./use-learning-write";
import { LearningHeader, WriteFeedback, formatTime } from "./shared";
export function LearningCatalogView({
  initial,
  userId,
}: {
  initial: LearningCatalog;
  userId: string;
}) {
  const [archived, setArchived] = useState(false),
    [showAll, setShowAll] = useState(false),
    [bindGoal, setBindGoal] = useState(false);
  const write = useLearningWrite(userId, "catalog", async (result) => {
    navigate(`/learn/session/${result.id}`);
  });
  const records = initial.entries.filter((e) => e.archived === archived);
  const recordSection = (
    <section className="learn-records" aria-label="我的学习记录">
      <div className="learn-section-head">
        <h2>我的学习记录</h2>
        <div className="learn-segment" aria-label="记录范围">
          <button
            type="button"
            aria-pressed={!archived}
            onClick={() => {
              setArchived(false);
              setShowAll(false);
            }}
          >
            当前
          </button>
          <button
            type="button"
            aria-pressed={archived}
            onClick={() => {
              setArchived(true);
              setShowAll(false);
            }}
          >
            已归档
          </button>
        </div>
      </div>
      {records.length ? (
        <>
          <ul id="learning-records">
            {(showAll ? records : records.slice(0, 5)).map((r) => (
              <li key={r.id}>
                <a href={`/learn/session/${r.id}`}>
                  <span className="learn-record-title">
                    <strong>{r.title}</strong>
                    <small>
                      {archived
                        ? "归档保留，可恢复继续"
                        : `接着看：${stageNames[stages.indexOf(r.stage)]}`}{" "}
                      · 版本 {r.unitVersion}
                    </small>
                    <small>
                      {formatTime(r.updatedAt)} 保存 · {r.submissions}{" "}
                      次已记录作答
                    </small>
                  </span>
                  <span className="learn-record-clue">
                    {r.goalLabel && (
                      <small className="learn-record-goal">
                        开始时的目标：{r.goalLabel}
                        {r.goalLabelTruncated ? "…" : ""}
                      </small>
                    )}
                    {r.resumeNote.trim() ? (
                      <>
                        <small>你记下的下一步</small>
                        <span className="learn-record-excerpt">
                          {r.resumeNote}
                          {r.resumeNoteTruncated ? "…" : ""}
                        </span>
                      </>
                    ) : null}
                  </span>
                  <span className="learn-record-open">
                    {archived ? "查看" : "继续"}
                    <span aria-hidden="true"> ↗</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {records.length > 5 && (
            <button
              type="button"
              aria-controls="learning-records"
              aria-expanded={showAll}
              onClick={() => setShowAll(!showAll)}
            >
              {showAll
                ? "收起为最近 5 条"
                : `查看其余 ${records.length - 5} 条记录`}
            </button>
          )}
        </>
      ) : (
        <p className="learn-empty">
          {archived
            ? "还没有归档记录。归档后，作答和评价仍能在这里找回。"
            : "还没有学习记录。选一个单元开始，之后可以从这里接着学。"}
        </p>
      )}
    </section>
  );
  return (
    <main className="learn-main" id="main">
      <WriteFeedback write={write} />
      <header className="learn-page-heading">
        <h1>学习记录</h1>
        <p>每次练习的作答、评价与成果都保存在这里。</p>
      </header>
      {initial.entries.length > 0 && recordSection}
      <h2 className="learn-new-heading">开始新的学习</h2>
      {initial.currentGoal &&
        (initial.currentGoal.topic || initial.currentGoal.outcome) && (
          <label className="learn-check">
            <input
              type="checkbox"
              checked={bindGoal}
              onChange={(e) => setBindGoal(e.target.checked)}
            />
            将新记录关联到我的目标：
            {initial.currentGoal.topic || initial.currentGoal.outcome}
          </label>
        )}
      <section className="learn-choices" aria-label="可开始的学习单元">
        {initial.units.map((u) => (
          <article className={`learn-choice ${u.id}`} key={u.id}>
            <div className="learn-subject" aria-hidden="true">
              {u.id === "quant-cost" ? (
                <>
                  <span>毛结果</span>
                  <i className="gross" />
                  <span>成本之后</span>
                  <i className="net" />
                </>
              ) : u.id === "sales-discovery" ? (
                <>
                  <span>客户说法</span>
                  <i />
                  <span>证据支持什么</span>
                  <i />
                  <span>下一步</span>
                </>
              ) : (
                <>
                  <span>{u.domain}</span>
                  <i />
                  <span>讲解、练习与自己的判断</span>
                </>
              )}
            </div>
            <p className="learn-muted">{u.domain}</p>
            <h2>{u.title}</h2>
            <p>{u.subtitle}</p>
            <details>
              <summary>这次要练习什么</summary>
              <ul>
                {u.goals.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </details>
            <button
              className="learn-primary"
              type="button"
              disabled={write.busy || !!write.pending || write.expired}
              onClick={() =>
                write.execute({
                  type: "start",
                  id: crypto.randomUUID(),
                  unitId: u.id,
                  goalId: bindGoal ? (initial.currentGoal?.id ?? null) : null,
                  goalFingerprint: bindGoal
                    ? (initial.currentGoal?.fingerprint ?? null)
                    : null,
                  acknowledgeInternal: true,
                })
              }
            >
              开始这次试学
            </button>
          </article>
        ))}
      </section>
      {initial.entries.length === 0 && recordSection}
      <p className="learn-muted">
        <a href="/samples">查看旧教学小样与浏览器稿</a>
        。旧草稿保留在原入口，不会自动写入账号。
      </p>
    </main>
  );
}
