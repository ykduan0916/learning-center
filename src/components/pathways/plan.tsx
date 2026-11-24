import type { RouteDetail } from "@/lib/routes/schema";
import type { LearningCatalog } from "@/lib/learning/schema";
import { stageNames, stages } from "@/lib/learning/schema";
import { StudyNavigation } from "./navigation";
import { StartLesson } from "./start";
export function PathPlan({
  detail,
  learning,
  userId,
  begin,
}: {
  detail: RouteDetail;
  learning: LearningCatalog;
  userId: string;
  begin: boolean;
}) {
  const plan = detail.plan,
    steps = plan.steps.filter(
      (s) =>
        s.included &&
        s.purpose === "learn" &&
        s.learningTarget &&
        detail.inspection.selectedStepIds.includes(s.id),
    );
  const records = learning.entries.filter(
    (e) => e.path?.routeId === plan.id && e.path.version === detail.version,
  );
  const next =
    steps.find((s) => {
      const e = records.find((r) => r.unitId === s.learningTarget!.unitId);
      return (
        !e ||
        !e.submittedStages?.includes("practice") ||
        !e.submittedStages.includes("transfer")
      );
    }) || steps[0];
  return (
    <main id="main" className="study-main">
      <StudyNavigation />
      <header className="study-path-heading">
        <p className="study-label">我的学习路线</p>
        <h1>{plan.title}</h1>
        <p>{plan.outcome}</p>
      </header>
      <div className="study-path-layout">
        <section className="study-path-main">
          <section className="study-path-goal">
            <h2>总目标与这条路线</h2>
            <p>
              {plan.goalBinding
                ? `${plan.goalBinding.topic}：${plan.goalBinding.outcome}`
                : "这条路线独立探索，未绑定总目标。"}
            </p>
            <p>{plan.orderingBasis}</p>
          </section>
          <ol className="study-unit-list">
            {steps.map((s, i) => {
              const target = s.learningTarget!,
                entry = records.find((e) => e.unitId === target.unitId),
                current = learning.units.find((u) => u.id === target.unitId),
                changed = current?.version !== target.unitVersion;
              return (
                <li key={s.id}>
                  <span className="study-unit-number">{i + 1}</span>
                  <div>
                    <p className="study-muted">
                      {entry?.archived
                        ? "记录已归档，可恢复"
                        : entry
                          ? `${entry.submittedStages?.includes("practice") && entry.submittedStages?.includes("transfer") ? "练习与变式原答已保存" : "已有学习记录"}；停在${stageNames[stages.indexOf(entry.stage)]}`
                          : "还没开始"}
                    </p>
                    <h2>
                      {plan.stages.find((t) => t.id === s.stageId)?.title ||
                        s.title}
                    </h2>
                    <p>{s.action}</p>
                    <div className="study-unit-output">
                      <span>这次学习目标</span>
                      <p>
                        {plan.stages.find((t) => t.id === s.stageId)?.outcome}
                      </p>
                    </div>
                    {entry?.resumeNote && (
                      <blockquote>下次继续：{entry.resumeNote}</blockquote>
                    )}
                    {changed && !entry ? (
                      <p role="alert">
                        这节内容版本已变化，未自动替换已确认路线。请回候选路线重新核对。
                        {plan.guidance && (
                          <a href={`/explore/${plan.guidance.templateId}`}>
                            查看新版讲解与路线
                          </a>
                        )}
                      </p>
                    ) : (
                      <StartLesson
                        userId={userId}
                        unitId={target.unitId}
                        path={{ routeId: plan.id, version: detail.version }}
                        entry={entry}
                        auto={begin && s.id === next?.id}
                        label={i === 0 ? "开始第一节" : "开始这一节"}
                      />
                    )}
                    <details>
                      <summary>本节安排与评价</summary>
                      {plan.steps
                        .filter((x) => x.stageId === s.stageId)
                        .map((x) => (
                          <div key={x.id}>
                            <h3>{x.title}</h3>
                            <p>{x.action}</p>
                            <p>留下：{x.output}</p>
                            {x.purpose === "check" && (
                              <ul>
                                {x.assessment.criteria.map((c) => (
                                  <li key={c.id}>{c.dimension}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                    </details>
                  </div>
                </li>
              );
            })}
          </ol>
          {steps.length === 0 && (
            <p>
              这条路线尚未配置站内教学单元。
              <a href={`/routes?route=${plan.id}`}>查看并编辑计划</a>
            </p>
          )}
        </section>
        <aside className="study-path-aside">
          <h2>从哪继续</h2>
          <p>
            {next
              ? plan.stages.find((s) => s.id === next.stageId)?.title
              : "先完善路线安排"}
          </p>

          <p className="study-muted">
            固定路线版本 {detail.version}。{plan.materialsBasis}
          </p>
          <a href={`/routes?route=${plan.id}`}>编辑自己的路线</a>
          <a href={`/explore/${plan.guidance?.templateId || ""}`}>
            回看公开专题
          </a>
          <a href="/">回学习首页</a>
        </aside>
      </div>
    </main>
  );
}
