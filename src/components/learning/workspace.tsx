"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  draftSchema,
  stages,
  stageNames,
  type LearningDraft,
  type LearningDetail,
  type LearningOperation,
  type LearningResult,
} from "@/lib/learning/schema";
import { useLearningWrite } from "./use-learning-write";
import { LearningHeader, WriteFeedback, TextAnswer } from "./shared";
import { Lesson, Evidence, QuantPractice, TransferInputs } from "./activities";
import { Outcome } from "./outcome";
import { OutcomeNote } from "./outcome-note";
import { CodeExperiment } from "./code-experiment";
import { KnowledgeDialog } from "../knowledge/dialog";
import { downloadJson } from "../knowledge/use-mutation";
import { TutorPanel } from "./tutor/panel";
import { TutorBot } from "./tutor/tutor-bot";
import { supportsTutor } from "@/lib/learning/units";
import { LessonReferences } from "./lesson-references";
import { LearningLayerPanel } from "./learning-layer-panel";
import { KnowledgeMarkdown } from "../knowledge/markdown";
import { FlagshipLab } from "./flagship-lab";
import {
  getFlagshipLabByUnitId,
  labHandoffStorageKey,
  type LabHandoffPayload,
} from "@/lib/learning/flagship-labs";
export function LearningWorkspace({
  initial,
  userId,
  runtimeOrigin,
  currentVersion,
}: {
  initial: LearningDetail;
  userId: string;
  runtimeOrigin: string;
  currentVersion?: string;
}) {
  const [detail, setDetail] = useState(initial),
    [draft, setDraft] = useState(initial.draft),
    [baseline, setBaseline] = useState(JSON.stringify(initial.draft)),
    [stage, setStage] = useState(initial.draft.stage),
    [loaded, setLoaded] = useState(false),
    [notice, setNotice] = useState(""),
    [dialog, setDialog] = useState(false),
    [reading, setReading] = useState(false),
    [tutorBusy, setTutorBusy] = useState(false),
    [handoffSnap, setHandoffSnap] = useState<LabHandoffPayload | null>(null);
  const current = useRef(draft),
    latestDetail = useRef(detail),
    baselineRef = useRef(baseline),
    panel = useRef<HTMLElement>(null),
    focusAfterStageChange = useRef(false);
  current.current = draft;
  latestDetail.current = detail;
  baselineRef.current = baseline;
  const key = `learning-draft:${userId}:${initial.id}`,
    signal = `learning-changed:${userId}`,
    dirty = JSON.stringify(draft) !== baseline;
  async function read() {
    const r = await fetch(`/api/learning/${initial.id}`, {
        headers: { "X-Learning-User": userId },
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      }),
      v = await r.json();
    if (!r.ok) {
      if (r.status === 401) write.setExpired(true);
      throw Error(v.message || "暂时无法读取，草稿仍保留。");
    }
    return v as LearningDetail;
  }
  function cache(d: LearningDraft, revision: number) {
    try {
      sessionStorage.setItem(key, JSON.stringify({ draft: d, revision }));
    } catch {
      setNotice("本机草稿缓存不可用，请下载草稿保留。");
    }
  }
  async function saved(result: LearningResult, op: LearningOperation) {
    latestDetail.current = {
      ...latestDetail.current,
      revision: result.revision,
    };
    const savedDraft = "draft" in op ? op.draft : null;
    if (savedDraft) {
      setBaseline(JSON.stringify(savedDraft));
      baselineRef.current = JSON.stringify(savedDraft);
      if (JSON.stringify(current.current) === JSON.stringify(savedDraft)) {
        try {
          sessionStorage.removeItem(key);
        } catch {}
      } else cache(current.current, result.revision);
    }
    if (op.type === "save") {
      setDetail((d) => ({
        ...d,
        revision: result.revision,
        draft: op.draft,
        stage: op.draft.stage,
      }));
    } else {
      try {
        const fresh = await read();
        setDetail(fresh);
        latestDetail.current = fresh;
        if (op.type === "archive") {
          setDialog(false);
          if (JSON.stringify(current.current) === baselineRef.current) {
            setDraft(fresh.draft);
            setBaseline(JSON.stringify(fresh.draft));
            setStage(fresh.draft.stage);
            try {
              sessionStorage.removeItem(key);
            } catch {}
          }
          setNotice(
            fresh.archived
              ? "已归档，作答、计算、提示和评价完整保留。"
              : "已恢复到当前学习列表，可以接着学。",
          );
        } else
          setNotice(
            op.type === "submit"
              ? "这次原答已保存；后续修改不会覆盖它。"
              : op.type === "run"
                ? "这次计算已由服务器复算并保存。"
                : op.type === "save-code-run"
                  ? "浏览器运行记录已保存到账号；它不代表服务器验证正确。"
                  : op.type === "self-review"
                    ? "自评已保存，原有评价仍保留。"
                    : "提示展示已记录。查看后不作为独立首答。",
          );
      } catch (e) {
        write.setError(`操作已保存，但最新记录未读回。${(e as Error).message}`);
        setDetail((d) => ({ ...d, revision: result.revision }));
      }
    }
    try {
      localStorage.setItem(
        signal,
        JSON.stringify({
          id: initial.id,
          revision: result.revision,
          archived: result.archived,
          time: Date.now(),
        }),
      );
    } catch {}
  }
  const write = useLearningWrite(userId, initial.id, saved);
  const locked =
      !loaded ||
      write.busy ||
      !!write.pending ||
      write.expired ||
      reading ||
      tutorBusy,
    editLocked = !loaded || detail.archived || reading;
  function change(next: LearningDraft) {
    if (!loaded || detail.archived) return;
    if (
      write.error.startsWith("请先填写") ||
      write.error.startsWith("请选出两条资料")
    )
      write.setError("");
    current.current = next;
    setDraft(next);
    cache(next, latestDetail.current.revision);
    setNotice("");
  }
  function navigate(next: LearningDraft["stage"], focus = true) {
    if (tutorBusy) return;
    if (next === stage) {
      if (focus) panel.current?.focus();
      return;
    }
    focusAfterStageChange.current = focus;
    setStage(next);
    history.replaceState(
      { ...(window.history.state ?? {}), __NA: true },
      "",
      `#${next}`,
    );
    if (!latestDetail.current.archived)
      change({ ...current.current, stage: next });
  }
  useLayoutEffect(() => {
    if (focusAfterStageChange.current) {
      focusAfterStageChange.current = false;
      panel.current?.focus();
    }
  }, [stage]);
  useEffect(() => {
    try {
      const raw = JSON.parse(sessionStorage.getItem(key) ?? "null"),
        parsed = draftSchema.safeParse(raw?.draft);
      if (parsed.success && !initial.archived) {
        setDraft(parsed.data);
        current.current = parsed.data;
        setStage(parsed.data.stage);
        if (raw.revision !== initial.revision)
          write.setError(
            "本机草稿与账号记录版本不同，请下载草稿后重新读取核对。",
          );
      }
    } catch {}
    const hash = location.hash.slice(1);
    if (stages.includes(hash as LearningDraft["stage"]))
      setStage(hash as LearningDraft["stage"]);
    try {
      const rawSnap = sessionStorage.getItem(
        labHandoffStorageKey(userId, initial.unitId),
      );
      if (rawSnap) {
        const parsedSnap = JSON.parse(rawSnap) as LabHandoffPayload;
        if (parsedSnap?.unitId === initial.unitId && parsedSnap.summary) {
          setHandoffSnap(parsedSnap);
        }
      }
    } catch {}
    setLoaded(true);
    // One record per mounted page; never reload local state over live typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!loaded || !dirty || detail.archived || locked || write.error) return;
    const timer = setTimeout(
      () =>
        write.execute({
          type: "save",
          id: detail.id,
          revision: detail.revision,
          draft,
        }),
      1000,
    );
    return () => clearTimeout(timer);
  }, [
    loaded,
    dirty,
    detail.archived,
    locked,
    write.error,
    draft,
    detail.id,
    detail.revision,
    write.execute,
  ]);
  useEffect(() => {
    const prevent = (e: BeforeUnloadEvent) => {
      if (dirty || write.pending) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty, write.pending]);
  useEffect(() => {
    const changed = async (e: StorageEvent) => {
      if (e.key !== signal || !e.newValue) return;
      try {
        const message = JSON.parse(e.newValue);
        if (
          message.id !== initial.id ||
          message.revision <= latestDetail.current.revision
        )
          return;
        const fresh = await read();
        if (fresh.revision <= latestDetail.current.revision) return;
        write.invalidate();
        setDetail(fresh);
        latestDetail.current = fresh;
        write.setError(
          fresh.archived
            ? "另一页面已归档此记录。已保存内容保留；本页未保存草稿可以下载。"
            : "另一页面已更新此记录。请下载本页草稿，再重新读取核对。",
        );
      } catch {
        write.setError("记录状态可能已变化，当前草稿保留，请重新读取核对。");
      }
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [signal, initial.id]);
  async function reload() {
    if (locked) return;
    if (
      dirty &&
      !confirm(
        "重新读取会替换本页未保存草稿。请先下载需要保留的内容，是否继续？",
      )
    )
      return;
    setReading(true);
    try {
      const fresh = await read();
      write.invalidate();
      setDetail(fresh);
      latestDetail.current = fresh;
      setDraft(fresh.draft);
      current.current = fresh.draft;
      setBaseline(JSON.stringify(fresh.draft));
      baselineRef.current = JSON.stringify(fresh.draft);
      setStage(fresh.draft.stage);
      write.setError("");
      setNotice("已读取账号中保存的记录。");
      sessionStorage.removeItem(key);
    } catch (e) {
      write.setError((e as Error).message);
    } finally {
      setReading(false);
    }
  }
  function submit(target: "start" | "practice" | "transfer") {
    const latestDraft = current.current;
    const fields =
      target === "start"
        ? [{ id: "baseline", label: "现在的想法", type: "text" }]
        : target === "practice"
          ? [{ id: "interpretation", label: "判断的解释", type: "text" }]
          : detail.content.assessment.transfer.fields;
    const missing = fields.find((f) => {
      const v = latestDraft.answers[f.id as keyof LearningDraft["answers"]];
      return !v?.trim() || (f.type === "number" && !Number.isFinite(Number(v)));
    });
    if (missing) {
      write.setError(`请先填写“${missing.label}”，草稿仍保留。`);
      document.getElementById(missing.id)?.focus();
      return;
    }
    write.execute({
      type: "submit",
      id: detail.id,
      revision: detail.revision,
      stage: target,
      draft: latestDraft,
    });
  }
  async function exportSaved() {
    setReading(true);
    try {
      const r = await fetch(`/api/learning/${detail.id}?export=1`, {
          headers: { "X-Learning-User": userId },
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        }),
        v = await r.json();
      if (!r.ok) throw Error(v.message);
      downloadJson(v, "我的学习成果.json");
    } catch (e) {
      write.setError((e as Error).message || "下载未完成，请重试。");
    } finally {
      setReading(false);
    }
  }
  const c = detail.content,
    index = stages.indexOf(stage),
    quant = detail.unitId === "quant-cost";
  const status = !loaded
    ? "正在准备学习记录…"
    : detail.archived
      ? "已归档，内容保留"
      : write.expired
        ? "等待重新登录，草稿保留"
        : write.error
          ? "操作未完成，请核对提示"
          : write.busy
            ? "正在保存…"
            : dirty
              ? "编辑中，稍后自动保存"
              : "已保存到账号";
  return (
    <main className="learn-main" id="main" data-surface="desk">
      <LearningHeader />
      <div className="learn-work-heading">
        <div>
          <a
            className="learn-back"
            href={
              detail.path
                ? `/paths/${detail.path.routeId}?version=${detail.path.version}`
                : "/"
            }
          >
            {detail.path ? "返回这条学习路线" : "返回学习首页"}
          </a>
          <p className="learn-muted">{c.unit.domain}</p>
          <h1>{c.unit.title}</h1>
          <p>{c.unit.subtitle}</p>
        </div>
        <div className="learn-save">
          <span role="status">{status}</span>
          <button
            type="button"
            disabled={editLocked}
            aria-controls="nextStep"
            onClick={() => {
              const input = document.getElementById("nextStep");
              const panel = input?.closest("details");
              if (panel) panel.open = true;
              input?.focus();
            }}
          >
            记下下一步
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => void exportSaved()}
          >
            下载已保存成果
          </button>
        </div>
      </div>
      {currentVersion && currentVersion !== detail.content.unit.version && (
        <p className="learn-notice lesson-version-notice">
          这次学习保留 {detail.content.unit.version} 版讲解与原答。本站已有
          {currentVersion} 版讲解，补充了推导与完整例子。
          <a
            href={`/learn/topics/${detail.unitId}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            阅读新版讲解（新窗口）
          </a>
        </p>
      )}
      <WriteFeedback write={write}>
        <button
          type="button"
          onClick={() =>
            downloadJson(
              {
                format: "learning-center/unsaved-learning-draft",
                unitId: detail.unitId,
                sessionId: detail.id,
                draft,
              },
              "未保存学习草稿.json",
            )
          }
        >
          下载本页草稿
        </button>
        <button type="button" disabled={locked} onClick={() => void reload()}>
          重新读取账号记录
        </button>
      </WriteFeedback>
      {notice && (
        <p className="learn-notice" role="status">
          {notice}
        </p>
      )}
      {detail.archived && (
        <div className="learn-internal">
          <span>归档记录</span>
          <p>
            原答、计算、提示和自评都保留，可以查看与下载。恢复后才能继续编辑。
          </p>
          <button
            type="button"
            disabled={locked || dirty}
            onClick={() =>
              write.execute({
                type: "archive",
                id: detail.id,
                revision: detail.revision,
                archived: false,
              })
            }
          >
            恢复到当前学习
          </button>
        </div>
      )}
      <nav className="learn-steps" aria-label="学习步骤">
        {stages.map((s, i) => (
          <button
            type="button"
            key={s}
            aria-current={stage === s ? "step" : undefined}
            onClick={() => navigate(s)}
            disabled={!loaded || reading || tutorBusy}
          >
            <span aria-hidden="true">{i + 1}</span>
            {stageNames[i]}
          </button>
        ))}
      </nav>
      <div className="learn-workspace">
        <section
          className="learn-stage"
          ref={panel}
          tabIndex={-1}
          aria-label={stageNames[index]}
        >
          {stage === "start" && (
            <>
              <h2>这次，带走一个能复查的判断</h2>
              <ul className="learn-goals">
                {c.unit.goals.map((g) => (
                  <li key={g.id}>{g.statement}</li>
                ))}
              </ul>
              <p className="learn-muted">
                预计 {c.unit.estimatedMinutes.min}—{c.unit.estimatedMinutes.max}{" "}
                分钟，可分几次完成。
              </p>
              <details>
                <summary>起点要求，或者先补一点</summary>
                {c.unit.prerequisites.map((p) => (
                  <div key={p.id}>
                    <p>{p.statement}</p>
                    <KnowledgeMarkdown source={p.checkPrompt} />
                    <p className="learn-muted">{p.ifUnknown}</p>
                  </div>
                ))}
              </details>
              <div className="learn-writing">
                <h3>先留一个现在的想法</h3>
                <KnowledgeMarkdown source={c.assessment.baselinePrompt} />
                <TextAnswer
                  id="baseline"
                  label="现在的想法（不确定也可以）"
                  value={draft.answers.baseline ?? ""}
                  disabled={editLocked}
                  onChange={(v) =>
                    change({
                      ...current.current,
                      answers: { ...current.current.answers, baseline: v },
                    })
                  }
                />
                <div className="learn-actions">
                  <button
                    type="button"
                    className="learn-primary"
                    disabled={locked || detail.archived}
                    onClick={() => submit("start")}
                  >
                    记录这个起点
                  </button>
                  <span className="learn-muted">
                    可跳过；没有作答就保留未知。
                  </span>
                </div>
              </div>
            </>
          )}
          {stage === "understand" && (
            <Lesson source={c.lesson} unitId={c.unit.id} />
          )}
          {stage === "practice" && (
            <>
              {quant ? (
                <QuantPractice
                  content={c}
                  draft={draft}
                  onChange={change}
                  disabled={editLocked}
                  runDisabled={locked}
                  onRun={() =>
                    write.execute({
                      type: "run",
                      id: detail.id,
                      revision: detail.revision,
                      draft,
                    })
                  }
                  detail={detail}
                />
              ) : c.caseData ? (
                <>
                  <h2>哪些线索，应该先核实？</h2>
                  <p>
                    选择最影响下一步的两条资料，并说明它们支持什么、还不能证明什么。
                  </p>
                  <Evidence
                    rows={c.caseData!.evidence}
                    selected={draft.selectedEvidence}
                    onSelect={
                      editLocked
                        ? undefined
                        : (id) =>
                            change({
                              ...current.current,
                              selectedEvidence:
                                current.current.selectedEvidence.includes(id)
                                  ? current.current.selectedEvidence.filter(
                                      (v) => v !== id,
                                    )
                                  : [...current.current.selectedEvidence, id],
                            })
                    }
                  />
                  <p className="learn-muted">
                    已选择 {draft.selectedEvidence.length} 条资料
                  </p>
                </>
              ) : (
                <>
                  <h2>把理解用一次</h2>
                  <div className="learn-task">
                    <KnowledgeMarkdown source={c.unit.activities[0].instructions} />
                  </div>
                  <details>
                    <summary>对照哪些方面</summary>
                    <ul>
                      {c.assessment.criteria.map((x) => (
                        <li key={x.id}>{x.label}</li>
                      ))}
                    </ul>
                  </details>
                </>
              )}
              {handoffSnap && !detail.archived && (
                <div
                  className="flab-workspace-banner"
                  data-testid="workspace-lab-handoff"
                >
                  <div>
                    <strong>已从阅读页带入交互实验室快照</strong>
                    <p>{handoffSnap.summary}</p>
                  </div>
                  <button
                    type="button"
                    className="flab-btn is-primary"
                    disabled={editLocked}
                    data-testid="workspace-apply-handoff-btn"
                    onClick={() => {
                      const prev = current.current.answers.interpretation?.trim();
                      const nextText = prev
                        ? `${prev}\n\n${handoffSnap.summary}`
                        : handoffSnap.summary;
                      change({
                        ...current.current,
                        answers: {
                          ...current.current.answers,
                          interpretation: nextText,
                        },
                      });
                      setHandoffSnap(null);
                      try {
                        sessionStorage.removeItem(
                          labHandoffStorageKey(userId, initial.unitId),
                        );
                      } catch {}
                    }}
                  >
                    填入下方练习草稿
                  </button>
                </div>
              )}
              {getFlagshipLabByUnitId(detail.unitId) && (
                <details className="flab-workspace-fold">
                  <summary>
                    展开本节交互实验室（边调参边写判断，可一键回填草稿）
                  </summary>
                  <FlagshipLab
                    unitId={detail.unitId}
                    userId={userId}
                    mode="workspace"
                    onApplySnapshot={(summary) => {
                      const prev = current.current.answers.interpretation?.trim();
                      change({
                        ...current.current,
                        answers: {
                          ...current.current.answers,
                          interpretation: prev
                            ? `${prev}\n\n${summary}`
                            : summary,
                        },
                      });
                    }}
                  />
                </details>
              )}
              <TextAnswer
                id="interpretation"
                label={
                  quant
                    ? "解释变化：什么条件会改变你的结论？"
                    : c.caseData
                      ? "它们支持什么、不能证明什么？下一步先问谁？"
                      : "你的练习答案与判断依据"
                }
                value={draft.answers.interpretation ?? ""}
                disabled={editLocked}
                onChange={(v) =>
                  change({
                    ...current.current,
                    answers: { ...current.current.answers, interpretation: v },
                  })
                }
              />
              {c.experimentDataset && (
                <CodeExperiment
                  unitId={detail.unitId}
                  userId={userId}
                  sessionId={detail.id}
                  runtimeOrigin={runtimeOrigin}
                  dataset={c.experimentDataset}
                  draft={draft.code}
                  disabled={editLocked}
                  saveDisabled={locked || dirty || !!write.error}
                  records={detail.codeRuns}
                  onChange={(code) => change({ ...current.current, code })}
                  onSave={(report) =>
                    write.execute({
                      type: "save-code-run",
                      id: detail.id,
                      revision: detail.revision,
                      draft: current.current,
                      report,
                    })
                  }
                />
              )}
              <button
                type="button"
                className="learn-primary"
                disabled={locked || detail.archived}
                onClick={() => submit("practice")}
              >
                记录这次练习
              </button>
              {!supportsTutor(detail.unitId) && (
                <section className="learn-help">
                  <h3>需要时再看提示</h3>
                  {c.helps
                    .filter((h) => h.id !== "transfer-reference")
                    .map((h) => {
                      const seen = detail.help.find((x) => x.helpId === h.id);
                      return seen ? (
                        <details key={h.id}>
                          <summary>{h.label} · 已记录展示</summary>
                          <KnowledgeMarkdown source={seen.content} />
                        </details>
                      ) : (
                        <button
                          key={h.id}
                          type="button"
                          disabled={locked || dirty || detail.archived}
                          onClick={() =>
                            write.execute({
                              type: "help",
                              id: detail.id,
                              revision: detail.revision,
                              helpId: h.id,
                            })
                          }
                        >
                          {h.label}
                        </button>
                      );
                    })}
                  {dirty && (
                    <small>
                      输入保存后可查看；使用提示会记录在本次学习中。
                    </small>
                  )}
                </section>
              )}
            </>
          )}
          {stage === "transfer" && (
            <>
              <TransferInputs
                content={c}
                draft={draft}
                onChange={change}
                disabled={editLocked}
              />
              <button
                type="button"
                className="learn-primary"
                disabled={locked || detail.archived}
                onClick={() => submit("transfer")}
              >
                {quant ? "核对数值并保存原答" : "保存这次原答"}
              </button>
              <p className="learn-muted">
                {quant
                  ? "数值只核对固定模型里的计算；文字解释不会自动判分。"
                  : "先保存自己的判断，再对照参考与评价锚点。开放题不会自动判分。"}
              </p>
              {detail.submissionsList
                .filter((s) => s.stage === "transfer")
                .at(-1) && (
                <p className="learn-notice" role="status">
                  {(() => {
                    const s = detail.submissionsList
                      .filter((s) => s.stage === "transfer")
                      .at(-1)!;
                    return s.numericChecks.length
                      ? `最近一次提交：${s.numericChecks.filter((n) => n.correct).length}/${s.numericChecks.length} 项数值相符；解释未人工评议。`
                      : "最近一次原答已保存，开放判断未人工评议。";
                  })()}
                </p>
              )}
              <section className="learn-help">
                <h3>卡住时，再看提示</h3>
                <p className="learn-muted">
                  先保存展示记录，再显示内容。已有 {detail.previousSubmissions}{" "}
                  次同单元变式作答；不会把重复作答认证为独立掌握。
                </p>
                {c.helps.map((h) => {
                  const seen = detail.help.find((x) => x.helpId === h.id);
                  return (
                    <div key={h.id}>
                      {seen ? (
                        <details open>
                          <summary>{h.label} · 已记录展示</summary>
                          <KnowledgeMarkdown source={seen.content} />
                        </details>
                      ) : (
                        <button
                          type="button"
                          disabled={locked || detail.archived || dirty}
                          onClick={() =>
                            write.execute({
                              type: "help",
                              id: detail.id,
                              revision: detail.revision,
                              helpId: h.id,
                            })
                          }
                        >
                          {h.label}
                          {h.id === "transfer-reference"
                            ? "（会记录使用示范）"
                            : ""}
                        </button>
                      )}
                    </div>
                  );
                })}
                {dirty && <small>当前输入保存后即可展开提示。</small>}
              </section>
            </>
          )}
          {stage === "outcome" && (
            <>
              <OutcomeNote
                detail={detail}
                userId={userId}
                disabled={locked || dirty}
              />
              <Outcome
                detail={detail}
                disabled={locked || detail.archived}
                onReview={(op) => write.execute(op)}
              />
              <TextAnswer
                id="nextStep"
                label="下次从哪里继续？也可以写仍有疑问的地方"
                value={draft.nextStep}
                disabled={editLocked}
                onChange={(v) => change({ ...current.current, nextStep: v })}
                rows={3}
              />
              <div className="learn-next-action">
                <h3>带着这次成果继续</h3>
                <p>
                  {detail.submissionsList.some((x) => x.stage === "transfer")
                    ? "变式原答已保存。你可以对照锚点自评，或回到路线选择下一节。"
                    : "本次还没有保存变式原答。可以返回补上，也可以保留疑问以后继续。"}
                </p>
                <a
                  className="learn-primary"
                  href={
                    detail.path
                      ? `/paths/${detail.path.routeId}?version=${detail.path.version}`
                      : "/"
                  }
                >
                  {" "}
                  {detail.path ? "查看路线与下一节" : "回学习首页"}
                </a>
              </div>
            </>
          )}
          {supportsTutor(detail.unitId) && (
            <TutorPanel
              detail={detail}
              draft={draft}
              stage={stage}
              userId={userId}
              disabled={
                dirty ||
                write.busy ||
                !!write.pending ||
                write.expired ||
                reading ||
                !!write.error
              }
              onBusy={setTutorBusy}
              onConflict={() =>
                write.setError(
                  "学习记录已变化，请重新读取账号记录并核对；辅导输入保留。",
                )
              }
              onSaved={async (savedRevision) => {
                try {
                  const fresh = await read();
                  setDetail(fresh);
                  latestDetail.current = fresh;
                  if (
                    fresh.revision !== savedRevision ||
                    JSON.stringify(fresh.draft) !== baselineRef.current
                  )
                    write.setError(
                      "辅导已保存，但学习记录随后又被更新。请下载本页草稿并重新读取核对。",
                    );
                  localStorage.setItem(
                    signal,
                    JSON.stringify({
                      id: fresh.id,
                      revision: fresh.revision,
                      archived: fresh.archived,
                      time: Date.now(),
                    }),
                  );
                } catch {
                  write.setError(
                    "辅导已保存，学习记录状态未读回，请重新读取核对。",
                  );
                }
              }}
            />
          )}
          <div className="learn-step-footer">
            {index > 0 ? (
              <button
                type="button"
                disabled={tutorBusy}
                onClick={() => navigate(stages[index - 1])}
              >
                上一步：{stageNames[index - 1]}
              </button>
            ) : (
              <span />
            )}
            {index < 4 && (
              <button
                className="learn-primary"
                type="button"
                disabled={tutorBusy}
                onClick={() => navigate(stages[index + 1])}
              >
                {index === 0 ? "进入讲解" : `继续：${stageNames[index + 1]}`}
              </button>
            )}
          </div>
        </section>
        <aside className="learn-aside">
          <section>
            <h2>这次留下了什么</h2>
            <dl>
              <div>
                <dt>原答</dt>
                <dd>{detail.submissionsList.length} 份</dd>
              </div>
              <div>
                <dt>计算</dt>
                <dd>{detail.runs.length} 次</dd>
              </div>
              <div>
                <dt>代码运行</dt>
                <dd>{detail.codeRuns.length} 次</dd>
              </div>
              <div>
                <dt>提示 / 示范</dt>
                <dd>{detail.help.length} 类</dd>
              </div>
              <div>
                <dt>AI 辅导</dt>
                <dd>{detail.tutorCount} 条</dd>
              </div>
              <div>
                <dt>自评</dt>
                <dd>{detail.selfReviews.length} 条</dd>
              </div>
            </dl>

            {detail.goal && (
              <p>开始时关联目标：{detail.goal.topic || detail.goal.outcome}</p>
            )}
          </section>
          {stage !== "outcome" && (
            <details className="learn-resume-editor">
              <summary>记下下次从哪里继续</summary>

              <TextAnswer
                id="nextStep"
                label="下次从哪里继续？也可以写仍有疑问的地方"
                value={draft.nextStep}
                disabled={editLocked}
                onChange={(v) => change({ ...current.current, nextStep: v })}
                rows={4}
              />
            </details>
          )}
          <details>
            <summary>材料与版本</summary>
            <p>
              单元 {detail.unitVersion} · 数据 {c.dataset.version} · 评价{" "}
              {c.assessment.version}
            </p>
            <p>{c.dataset.provenance}</p>
            <p>{c.dataset.grain}</p>
            <p>{c.dataset.coverage}</p>
            <p>{c.dataset.timeSemantics}</p>
            {!detail.unitId.startsWith("public-") && (
              <ul>
                {c.dataset.limitations.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
            <p className="learn-muted">
              教材保持为开始学习时的版本。试学内容仍待领域专家审核。
            </p>
          </details>
          <LessonReferences materials={c.materials} />
          <a href="/knowledge" target="_blank" rel="noopener noreferrer">
            打开我的笔记<span className="visually-hidden">（新标签页）</span>
          </a>
          {!detail.archived && (
            <button
              type="button"
              className="learn-quiet-button"
              disabled={locked || dirty}
              onClick={() => setDialog(true)}
            >
              归档这次记录
            </button>
          )}
        </aside>
      </div>
      <LearningLayerPanel unitId={detail.unitId} mode="workspace" />
      {dialog && (
        <KnowledgeDialog
          title="归档这次学习记录"
          onClose={() => !locked && setDialog(false)}
        >
          <p>
            记录会移到“已归档”，草稿、原答、计算、提示和自评全部保留。你可以随时找回并恢复继续。
          </p>
          <p>学习目标和独立笔记不受影响。这不是删除。</p>
          <button
            className="learn-primary"
            type="button"
            disabled={locked || dirty}
            onClick={() =>
              write.execute({
                type: "archive",
                id: detail.id,
                revision: detail.revision,
                archived: true,
              })
            }
          >
            确认归档
          </button>
        </KnowledgeDialog>
      )}
      <TutorBot
        mode="workspace"
        unitId={detail.unitId}
        unitTitle={c.unit.title}
        domainTitle={c.unit.domain}
        userId={userId}
        sectionCount={Math.max(1, c.lesson.split(/^## /m).length - 1)}
        sessionId={detail.id}
        stage={stage}
        draftText={Object.values(draft.answers)
          .filter(Boolean)
          .join("\n")}
        codeText={draft.code ? draft.code[draft.code.language] : undefined}
        archived={detail.archived}
      />
    </main>
  );
}
