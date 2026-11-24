"use client";
import { useState } from "react";
import type { TutorContext } from "@/lib/tutor/context";
import type { TutorRecord } from "@/lib/tutor/types";
import { intentLabels } from "@/lib/tutor/types";
import { KnowledgeMarkdown } from "../../knowledge/markdown";
import { formatTime } from "../shared";

export function TutorAnswerView({
  record,
  context,
}: {
  record: TutorRecord;
  context: TutorContext;
}) {
  const [savedToMemory, setSavedToMemory] = useState(false);
  const [savingMemory, setSavingMemory] = useState(false);

  async function saveExplanationToMemory() {
    if (savingMemory || savedToMemory) return;
    setSavingMemory(true);
    try {
      const res = await fetch(
        `/api/learning-layer?unitId=${encodeURIComponent(context.unit.id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "capture_memory_candidate",
            category: "explanation",
            topic: context.unit.title.slice(0, 110),
            body: `【AI 辅导有效解释】问题：${record.input.question}\n解释摘要：${record.answer.summary}`.slice(
              0,
              3800,
            ),
            confirmation: "confirmed",
          }),
        },
      );
      if (res.ok) setSavedToMemory(true);
    } catch {
      /* ignore transient error */
    } finally {
      setSavingMemory(false);
    }
  }

  return (
    <article className="tutor-answer" aria-label="已保存辅导回答" tabIndex={-1}>
      <div className="tutor-answer-heading">
        <strong>{intentLabels[record.input.intent]}</strong>
        <span>已保存到本条学习记录 · {formatTime(record.createdAt)}</span>
      </div>
      <p className="tutor-question">{record.input.question}</p>
      {record.input.attachedAttempt && (
        <details>
          <summary>当时主动附上的思路</summary>
          <p className="tutor-plain">{record.input.attachedAttempt}</p>
        </details>
      )}
      {record.input.intent === "demonstrate" && (
        <p className="tutor-limit">
          本次使用了完整示范。同题复现不能据此认定独立掌握。
        </p>
      )}
      {record.answer.status === "needs_information" && (
        <p className="tutor-limit">目前材料不足，下面保留了需要补充的条件。</p>
      )}
      <KnowledgeMarkdown source={record.answer.summary} />
      <div className="tutor-explanation">
        {record.answer.steps.map((step, i) => (
          <section key={i}>
            <KnowledgeMarkdown source={step.text} />
            {step.citations.length > 0 && (
              <details className="tutor-citations">
                <summary>查看这一段的依据（{step.citations.length}处）</summary>
                {step.citations.map((cite, j) => {
                  const source = context.sources.find(
                    (s) => s.id === cite.sourceId,
                  );
                  return (
                    <div key={j}>
                      <strong>{source?.title ?? cite.sourceId}</strong>
                      <blockquote>{cite.quote}</blockquote>
                      <details>
                        <summary>展开原材料</summary>
                        <p className="tutor-plain">{source?.text}</p>
                        <small>
                          来源：{cite.sourceId} · 教材版本{" "}
                          {context.unit.version}
                        </small>
                        {source?.availability === "metadata_only" && (
                          <p>仅登记信息，没有获取外链正文。</p>
                        )}
                      </details>
                    </div>
                  );
                })}
              </details>
            )}
          </section>
        ))}
      </div>
      <div className="tutor-limit">
        <strong>这次结论的边界</strong>
        <ul>
          {record.answer.limits.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      </div>
      <div className="tutor-next">
        <strong>接下来，自己想一步</strong>
        <KnowledgeMarkdown source={record.answer.nextQuestion} />
        <div style={{ marginTop: "8px" }}>
          <button
            type="button"
            disabled={savingMemory || savedToMemory}
            onClick={() => void saveExplanationToMemory()}
          >
            {savedToMemory
              ? "✓ 已记入学习记忆（有效讲法）"
              : savingMemory
                ? "正在记入记忆…"
                : "将本次辅导解释记入学习记忆（有效讲法）"}
          </button>
        </div>
      </div>
      <details>
        <summary>本次使用的材料与版本</summary>
        <p>
          AI
          辅导，未经专业审核。引用核对不等于事实一定正确；可用原材料复查或在下一次问题中提出异议。
        </p>
        <p>
          模型 {record.model} · 提示 {record.promptVersion} · 教材{" "}
          {context.unit.version}
        </p>
        <p className="tutor-fingerprint">内容摘要：{record.snapshotHash}</p>
        {context.sources.map((s) => (
          <details key={s.id}>
            <summary>
              {s.title}
              {s.availability === "metadata_only" ? "（只有登记信息）" : ""}
            </summary>
            <p className="tutor-plain">{s.text}</p>
          </details>
        ))}
      </details>
    </article>
  );
}
