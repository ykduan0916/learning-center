"use client";
import { intentLabels } from "@/lib/tutor/types";
import { AuthForm } from "../../auth-form";
import { downloadJson } from "../../knowledge/use-mutation";
import { formatTime } from "../shared";
import { TutorAnswerView } from "./answer";
import { useTutor, type TutorPanelProps, type Input } from "./use-tutor";
import "./tutor.css";
export function TutorPanel(props: TutorPanelProps) {
  const {
    detail,
    draft,
    stage,
    userId,
    disabled,
    onBusy,
    onSaved,
    onConflict,
  } = props;
  const {
    open,
    setOpen,
    input,
    change,
    ready,
    catalog,
    preview,
    sourceIds,
    setSourceIds,
    sourceId,
    setSourceId,
    setPreview,
    busy,
    job,
    pending,
    locked,
    error,
    setError,
    expired,
    shown,
    setShown,
    history,
    nextOffset,
    active,
    inputRef,
    selection,
    container,
    validPreview,
    activeSource,
    prepare,
    send,
    cancel,
    check,
    resume,
    api,
    loadHistory,
  } = useTutor(props);
  return (
    <details
      className="tutor-panel"
      ref={container}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <span>
          <strong>需要一点帮助？</strong>
        </span>
        <span className="tutor-badge">
          {detail.tutorCount ? `${detail.tutorCount} 条问答` : "AI 辅导"}
        </span>
      </summary>
      {open && (
        <div className="tutor-body">
          {!detail.archived && (
            <>
              <div className="tutor-intents" role="group" aria-label="辅导方式">
                {Object.entries(intentLabels).map(([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={input.intent === id}
                    disabled={locked}
                    onClick={() =>
                      change({ ...input, intent: id as Input["intent"] })
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="learn-field" htmlFor="tutor-question">
                <span>这一步，哪里还没想明白？</span>
                <textarea
                  id="tutor-question"
                  rows={3}
                  maxLength={2000}
                  value={input.question}
                  disabled={locked}
                  onChange={(e) =>
                    change({ ...input, question: e.target.value })
                  }
                  placeholder={
                    detail.unitId === "quant-cost"
                      ? "例如：为什么这里不把换手倍数再乘 2？"
                      : "例如：客户要报价，为什么还不能说明预算已经批准？"
                  }
                />
              </label>
              <label className="learn-check">
                <input
                  type="checkbox"
                  checked={input.attach}
                  disabled={locked}
                  onChange={(e) =>
                    change({ ...input, attach: e.target.checked })
                  }
                />
                主动附上我的思路（不勾选就不发送）
              </label>
              {input.attach && (
                <div className="tutor-attempt">
                  <label className="learn-field" htmlFor="tutor-attempt">
                    <span>本次愿意发送的思路</span>
                    <textarea
                      id="tutor-attempt"
                      rows={4}
                      maxLength={8000}
                      value={input.attempt}
                      disabled={locked}
                      onChange={(e) =>
                        change({ ...input, attempt: e.target.value })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    disabled={
                      locked || !Object.values(draft.answers).some(Boolean)
                    }
                    onClick={() => {
                      const text =
                        stage === "start"
                          ? (draft.answers.baseline ?? "")
                          : stage === "practice"
                            ? (draft.answers.interpretation ?? "")
                            : stage === "transfer"
                              ? detail.content.assessment.transfer.fields
                                  .map(
                                    (f) =>
                                      `${f.label}：${draft.answers[f.id] ?? ""}`,
                                  )
                                  .join("\n")
                              : "";
                      if (!text.trim()) {
                        setError(
                          "当前步骤没有可带入的作答，可以直接填写想法。",
                        );
                        return;
                      }
                      if (text.length > 8000) {
                        setError(
                          "当前作答超过 8000 字，请主动选择要附上的部分；没有截断或发送。",
                        );
                        return;
                      }
                      change({ ...input, attempt: text });
                    }}
                  >
                    带入当前步骤作答，供我核对
                  </button>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      void fetch(
                        `/api/learning-layer?unitId=${encodeURIComponent(detail.unitId)}`,
                      )
                        .then(async (res) => {
                          if (!res.ok) return;
                          const view = await res.json();
                          const board = view?.openLearnerBoard;
                          const hy = view?.hyCognitiveSystem;
                          const parts: string[] = [];
                          if (hy?.activatedL6ForCurrentUnit?.length) {
                            const topL6 = hy.activatedL6ForCurrentUnit[0];
                            if (topL6?.schema) {
                              parts.push(
                                `【逆向证据反查激活的 L6 跨领域心智模型 (${topL6.schema.invariantId})】${topL6.schema.centralProposition}`,
                              );
                            }
                          }
                          if (hy?.matchedCrossCourseExperiences?.length) {
                            const topExp = hy.matchedCrossCourseExperiences[0];
                            if (topExp) {
                              parts.push(
                                `【我可复用的跨课解题经验 (${topExp.kpTitle})】解法：${topExp.solution}；${topExp.boundaryEnvs}`,
                              );
                            }
                          }
                          if (board?.effectiveExplanations?.length) {
                            parts.push(
                              `【我已确认的有效讲法偏好】${board.effectiveExplanations
                                .slice(0, 2)
                                .map((e: { topic: string; body: string }) => `${e.topic}：${e.body}`)
                                .join("；")}`,
                            );
                          }
                          if (board?.activeBlockers?.length) {
                            parts.push(
                              `【我当前登记的卡点】${board.activeBlockers
                                .slice(0, 2)
                                .map((b: { topic: string; body: string }) => `${b.topic}：${b.body}`)
                                .join("；")}`,
                            );
                          }
                          const memoryContext =
                            parts.length > 0
                              ? parts.join("\n")
                              : `【我的学习偏好】请结合「${detail.content.unit.title}」的具体场景算例与反例边界进行解释。`;
                          const merged = input.attempt.trim()
                            ? `${input.attempt.trim()}\n\n${memoryContext}`
                            : memoryContext;
                          if (merged.length <= 8000) {
                            change({ ...input, attempt: merged });
                          }
                          // 主动引用记忆到 AI 辅导即触发 Retrieval Effect 提取强化 (bumpAccess)
                          void fetch("/api/learning-layer", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              type: "bump_memory_access",
                              targetId: detail.unitId,
                            }),
                          }).catch(() => {});
                        })
                        .catch(() => {});
                    }}
                  >
                    带入我已确认的讲法偏好与历史卡点（供核对）
                  </button>
                </div>
              )}
              {input.intent === "review" && !input.attach && (
                <p className="tutor-limit">
                  检查思路需要主动附上你愿意发送的那部分作答。
                </p>
              )}
              <details className="tutor-materials">
                <summary>
                  本次材料与选区
                  {catalog ? `（${sourceIds.length + 1} 项）` : ""}
                </summary>
                <p className="learn-muted">
                  系统已整理当前任务与本单元讲解。可取消不需要的材料；没有读取外链正文、画像、其他笔记或历史问答。
                </p>
                {catalog?.sources.map((source) => (
                  <div key={source.id}>
                    <label className="learn-check">
                      <input
                        type="checkbox"
                        disabled={locked || source.id === "task"}
                        checked={
                          source.id === "task" || sourceIds.includes(source.id)
                        }
                        onChange={(e) => {
                          setSourceIds((old) =>
                            e.target.checked
                              ? [...old, source.id]
                              : old.filter((id) => id !== source.id),
                          );
                          setPreview(null);
                          change({ ...input, selection: undefined });
                        }}
                      />
                      {source.title}
                      {source.availability === "metadata_only"
                        ? "（登记信息）"
                        : ""}
                    </label>
                    <details>
                      <summary>查看原文</summary>
                      <p className="tutor-plain">{source.text}</p>
                    </details>
                  </div>
                ))}
                <details>
                  <summary>指定一段原文（可选）</summary>
                  <label className="learn-field">
                    选择材料
                    <select
                      value={sourceId}
                      disabled={locked}
                      onChange={(e) => setSourceId(e.target.value)}
                    >
                      {catalog?.sources
                        .filter(
                          (s) =>
                            s.availability === "provided_text" &&
                            (s.id === "task" || sourceIds.includes(s.id)),
                        )
                        .map((s) => (
                          <option value={s.id} key={s.id}>
                            {s.title}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="learn-field">
                    在下面选中文字
                    <textarea
                      ref={selection}
                      readOnly
                      rows={5}
                      value={activeSource?.text ?? ""}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      const area = selection.current;
                      if (!area || !activeSource) return;
                      const start = area.selectionStart,
                        end = area.selectionEnd;
                      if (end <= start || end - start > 4000) {
                        setError("请先选中 1—4000 字原文。");
                        return;
                      }
                      change({
                        ...input,
                        selection: {
                          sourceId,
                          start,
                          end,
                          text: activeSource.text.slice(start, end),
                        },
                      });
                    }}
                  >
                    采用选中文字
                  </button>
                </details>
              </details>
              {input.selection && (
                <div className="tutor-selection">
                  <blockquote>{input.selection.text}</blockquote>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => change({ ...input, selection: undefined })}
                  >
                    移除选区
                  </button>
                </div>
              )}
              <p className="tutor-disclosure">
                发送给百炼北京的 DeepSeek
                辅导模型。成功问答自动保存在本条学习记录，归档后仍可找回。
              </p>
              {validPreview && preview && (
                <details className="tutor-preview" open>
                  <summary>已准备好的发送内容</summary>
                  <p>
                    教材 {preview.context.unit.version} ·{" "}
                    {preview.context.sources.length} 项材料 ·{" "}
                    {intentLabels[preview.context.intent]}
                  </p>
                  <p className="tutor-plain">
                    问题：{preview.context.question}
                  </p>
                  {preview.context.attachedAttempt && (
                    <details>
                      <summary>主动附上的思路</summary>
                      <p className="tutor-plain">
                        {preview.context.attachedAttempt}
                      </p>
                    </details>
                  )}
                  {preview.context.selection && (
                    <blockquote>{preview.context.selection.text}</blockquote>
                  )}
                  <details>
                    <summary>
                      逐项核对材料原文（{preview.context.sources.length}项）
                    </summary>
                    {preview.context.sources.map((s) => (
                      <details key={s.id}>
                        <summary>{s.title}</summary>
                        <p className="tutor-plain">{s.text}</p>
                      </details>
                    ))}
                  </details>
                  <small>
                    本次不带入历史问答。输入或学习版本改变后需重新核对。
                  </small>
                </details>
              )}
              {!pending && (
                <div className="tutor-actions">
                  <button
                    type="button"
                    disabled={
                      locked ||
                      disabled ||
                      !catalog ||
                      !input.question.trim() ||
                      (input.intent === "review" &&
                        (!input.attach || !input.attempt.trim()))
                    }
                    onClick={() => void prepare()}
                  >
                    核对发送内容
                  </button>
                  <button
                    type="button"
                    className="learn-primary"
                    disabled={locked || disabled || !validPreview}
                    onClick={() => void send()}
                  >
                    发送并保存回答
                  </button>
                </div>
              )}
              {disabled && !pending && (
                <p className="learn-muted">
                  当前学习内容保存并核对完成后，即可发送。
                </p>
              )}
            </>
          )}
          {pending && (
            <div className="tutor-wait">
              <p role="status">
                正在整理回答并保存… 通常需要 8—43 秒，最多等待约 90 秒。
              </p>
              <p className="learn-muted">
                这时暂缓编辑本条学习内容。离开后可查回原请求，取消不会撤回已送达服务商的输入。
              </p>
              <div className="tutor-actions">
                <button type="button" onClick={() => void check()}>
                  查询原请求状态
                </button>
                <button type="button" onClick={() => void cancel()}>
                  取消这次请求
                </button>
              </div>
            </div>
          )}
          {error && (
            <div className="tutor-error" role="alert">
              <p>{error}</p>
              <button
                type="button"
                onClick={() =>
                  downloadJson(
                    {
                      format: "learning-center/tutor-draft",
                      sessionId: detail.id,
                      input: inputRef.current,
                      requestId: active.current,
                    },
                    "辅导输入草稿.json",
                  )
                }
              >
                下载本次输入
              </button>
            </div>
          )}
          {expired && <AuthForm onSuccess={() => void resume()} />}
          {shown && <TutorAnswerView {...shown} />}
          <details className="tutor-history">
            <summary>
              回看已保存的问答（{detail.tutorCount}）
              {detail.archived ? " · 归档保留" : ""}
            </summary>
            {history.length === 0 ? (
              <p className="learn-muted">还没有成功保存的辅导问答。</p>
            ) : (
              <ul>
                {history.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() =>
                        void api(`?mode=record&requestId=${r.id}`)
                          .then(setShown)
                          .catch((e) => setError(e.message))
                      }
                    >
                      <span>
                        {intentLabels[r.input.intent]} ·{" "}
                        {formatTime(r.createdAt)}
                      </span>
                      <strong>{r.input.question}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {nextOffset !== null && (
              <button
                type="button"
                onClick={() =>
                  void loadHistory(nextOffset).catch((e) => setError(e.message))
                }
              >
                再读 20 条
              </button>
            )}
          </details>
        </div>
      )}
    </details>
  );
}
