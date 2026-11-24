"use client";
import { useEffect, useState } from "react";
import type { LearningDetail, LearningOperation } from "@/lib/learning/schema";
import { stageNames, stages } from "@/lib/learning/schema";
import { TextAnswer, formatTime } from "./shared";
import { CodeHistory } from "./code-experiment";
export function Outcome({
  detail: d,
  disabled,
  onReview,
}: {
  detail: LearningDetail;
  disabled: boolean;
  onReview: (op: Extract<LearningOperation, { type: "self-review" }>) => void;
}) {
  const eligible = d.submissionsList.filter((s) => s.stage !== "start"),
    [selected, setSelected] = useState(eligible.at(-1)?.id ?? ""),
    [criterion, setCriterion] = useState(d.content.assessment.criteria[0].id),
    [level, setLevel] = useState(""),
    [basis, setBasis] = useState("");
  const [linked, setLinked] = useState("");
  useEffect(() => {
    const requested =
      new URLSearchParams(location.search).get("evidence") ?? "";
    if (
      [
        ...d.submissionsList.map((s) => `submission:${s.id}`),
        ...d.runs.map((r) => `calculation:${r.id}`),
        ...d.codeRuns.map((r) => `code:${r.id}`),
      ].includes(requested)
    )
      setLinked(requested);
  }, [d.id]);
  useEffect(() => {
    if (!linked) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(
        `learning-${linked.replace(":", "-")}`,
      );
      element?.querySelector("summary")?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [linked]);
  const submission = eligible.find((s) => s.id === selected) ?? eligible.at(-1),
    item = d.content.assessment.criteria.find((c) => c.id === criterion)!;
  const previous = d.selfReviews.filter(
      (r) => r.submissionId === submission?.id && r.criterionId === criterion,
    ),
    superseded = new Set(previous.map((r) => r.supersedesId)),
    latest = previous.find((r) => !superseded.has(r.id));
  useEffect(() => {
    setLevel(latest ? String(latest.level) : "");
    setBasis(latest?.basis ?? "");
  }, [submission?.id, criterion, latest?.id, latest?.level, latest?.basis]);
  return (
    <>
      <h2>留下原答，也留下判断的依据</h2>
      <p>
        数值核对、自评和人工评议分别记录。这里不设置总分，不根据自评宣布掌握。
      </p>
      <CodeHistory
        records={d.codeRuns}
        linkedId={linked.startsWith("code:") ? linked.slice(5) : undefined}
      />
      {d.runs.length > 0 && (
        <section className="learn-submissions">
          <h3>已保存的固定计算</h3>
          {d.runs.map((r) => (
            <details
              key={r.id}
              id={`learning-calculation-${r.id}`}
              open={linked === `calculation:${r.id}` || undefined}
            >
              <summary>固定计算 · {formatTime(r.createdAt)}</summary>
              <small>记录编号：{r.id}</small>
              <p>
                {r.result.parameters.window === "training"
                  ? "训练窗口"
                  : "验证窗口"}
                ；费用{r.result.parameters.fee}、滑点
                {r.result.parameters.slippage} bps。固定计算规则：
                {r.result.rulesVersion}
              </p>
              <div
                className="learn-table"
                tabIndex={0}
                role="region"
                aria-label="已保存计算结果"
              >
                <table>
                  <thead>
                    <tr>
                      <th>方案</th>
                      <th>毛结果</th>
                      <th>成交额 / 资金</th>
                      <th>成本</th>
                      <th>净结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.result.rows.map((row) => (
                      <tr key={row.strategy}>
                        <th>{row.strategy}</th>
                        <td>{row.grossBps}</td>
                        <td>{row.tradedMultiple}</td>
                        <td>{row.costBps}</td>
                        <td>{row.netBps}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="learn-muted">
                结果单位为bps /
                资金；成交额列为倍数。来自服务器固定规则复算，不代表未来结果。
              </p>
            </details>
          ))}
        </section>
      )}
      {!d.submissionsList.length ? (
        <p className="learn-empty">
          还没有记录作答。草稿已经单独保存，完成练习或变式后再来对照。
        </p>
      ) : (
        <>
          <div className="learn-submissions">
            <h3>已经提交的原答</h3>
            {d.submissionsList.map((s) => (
              <details
                key={s.id}
                id={`learning-submission-${s.id}`}
                open={linked === `submission:${s.id}` || undefined}
              >
                <summary>
                  {stageNames[stages.indexOf(s.stage)]} ·{" "}
                  {formatTime(s.createdAt)}
                  {s.numericChecks.length
                    ? ` · ${s.numericChecks.filter((n) => n.correct).length}/${s.numericChecks.length} 项数值相符`
                    : ""}
                </summary>
                <small>记录编号：{s.id}</small>
                <dl>
                  {Object.entries(s.draft.answers)
                    .filter(([, v]) => v)
                    .map(([key, value]) => (
                      <div key={key}>
                        <dt>
                          {d.content.assessment.transfer.fields.find(
                            (f) => f.id === key,
                          )?.label ??
                            {
                              baseline: "起点判断",
                              prediction: "原先预测",
                              interpretation: "判断解释",
                            }[key] ??
                            key}
                        </dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                </dl>
                <p className="learn-muted">
                  提交时已记录 {s.assistance.helpIds.length}{" "}
                  类提示/示范；外部帮助：
                  {s.assistance.externalHelp ? "自报使用" : "未自报使用"}
                  。此前同阶段作答 {s.assistance.previousSubmissions}{" "}
                  次。解释未人工评议。
                  {!!s.assistance.tutorUses?.length &&
                    ` 提交前同单元已使用 ${s.assistance.tutorUses.length} 次 AI 辅导，其中完整示范 ${s.assistance.tutorUses.filter((t) => t.intent === "demonstrate").length} 次；不能据此认定独立完成。`}
                </p>
              </details>
            ))}
          </div>
          {submission && (
            <section className="learn-review">
              <h3>对照这一次作答</h3>
              <div className="learn-field">
                <label htmlFor="learning-submission">选择作答</label>
                <select
                  id="learning-submission"
                  name="submission"
                  value={submission.id}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  {eligible.map((s, i) => (
                    <option key={s.id} value={s.id}>
                      第 {i + 1} 份 · {stageNames[stages.indexOf(s.stage)]} ·{" "}
                      {formatTime(s.createdAt)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="learn-criterion-nav" aria-label="评价维度">
                {d.content.assessment.criteria.map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    aria-pressed={criterion === c.id}
                    onClick={() => setCriterion(c.id)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <h4>{item.label}</h4>
              <ul className="learn-anchors">
                {item.anchors.map((a) => (
                  <li key={a.level}>
                    <strong>
                      {["证据不足", "部分支持", "本任务支持"][a.level]}
                    </strong>
                    <span>{a.description}</span>
                  </li>
                ))}
              </ul>
              <p className="learn-remediation">可以补：{item.remediation}</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onReview({
                    type: "self-review",
                    id: d.id,
                    revision: d.revision,
                    submissionId: submission.id,
                    criterionId: criterion,
                    level: Number(level),
                    basis,
                    supersedesId: latest?.id ?? null,
                  });
                }}
              >
                <div className="learn-field">
                  <label htmlFor="learning-review-level">你的自评</label>
                  <select
                    id="learning-review-level"
                    name="level"
                    required
                    value={level}
                    disabled={disabled}
                    onChange={(e) => setLevel(e.target.value)}
                  >
                    <option value="">先保留未知</option>
                    <option value="0">证据不足</option>
                    <option value="1">部分支持</option>
                    <option value="2">本任务支持</option>
                  </select>
                </div>
                <TextAnswer
                  id="review-basis"
                  label="依据哪段作答？更正时说明原因"
                  value={basis}
                  disabled={disabled}
                  onChange={setBasis}
                  rows={3}
                />
                <button
                  className="learn-primary"
                  disabled={disabled || !basis.trim() || !level}
                  type="submit"
                >
                  {latest ? "保存自评更正" : "保存这项自评"}
                </button>
              </form>
              {previous.length > 0 && (
                <details>
                  <summary>这项自评的 {previous.length} 条记录</summary>
                  <ul>
                    {previous.map((r) => (
                      <li key={r.id}>
                        <strong>
                          {["证据不足", "部分支持", "本任务支持"][r.level]} ·{" "}
                          {formatTime(r.createdAt)}
                        </strong>
                        <p>{r.basis}</p>
                        {r.supersedesId && (
                          <small>更正上一条自评；原评价保留</small>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
