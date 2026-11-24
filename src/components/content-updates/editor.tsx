"use client";
import { useState } from "react";
import type { TeachingDraft } from "@/lib/content-pipeline/schema";
import { contentDomains } from "@/lib/content-pipeline/domains";
export function TeachingEditor({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: TeachingDraft;
  busy: boolean;
  onSave: (draft: TeachingDraft, note: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(initial)),
    [note, setNote] = useState("");
  const field = (
    label: string,
    value: string,
    change: (value: string) => void,
    large = false,
  ) => (
    <label className="updates-editor-field">
      {label}
      {large ? (
        <textarea
          value={value}
          onChange={(e) => change(e.target.value)}
          rows={6}
          required={!label.includes("可留空")}
        />
      ) : (
        <input
          value={value}
          onChange={(e) => change(e.target.value)}
          required
        />
      )}
    </label>
  );
  const section = (key: "example" | "counterexample") => (
    <fieldset>
      <legend>{key === "example" ? "合成案例" : "反例与边界"}</legend>
      {field("标题", draft[key].title, (v) =>
        setDraft({ ...draft, [key]: { ...draft[key], title: v } }),
      )}
      {field(
        "讲解正文（Markdown）",
        draft[key].body,
        (v) => setDraft({ ...draft, [key]: { ...draft[key], body: v } }),
        true,
      )}
    </fieldset>
  );
  return (
    <form
      className="updates-editor"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(draft, note);
      }}
    >
      <h2>修订讲解与分类</h2>
      <p>
        修改保留原稿和修订说明。段落仍须由原有出处支持；保存后重新阅读，再决定发布。
      </p>
      {field("专题标题", draft.title, (v) => setDraft({ ...draft, title: v }))}
      {field("学习收获", draft.summary, (v) =>
        setDraft({ ...draft, summary: v }),
      )}
      <fieldset>
        <legend>领域（最多四个）</legend>
        <div className="updates-domain-choices">
          {contentDomains.map((d) => (
            <label className="updates-check" key={d.id}>
              <input
                type="checkbox"
                checked={draft.domainIds.includes(d.id)}
                disabled={
                  !draft.domainIds.includes(d.id) && draft.domainIds.length >= 4
                }
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    domainIds: e.target.checked
                      ? [...draft.domainIds, d.id]
                      : draft.domainIds.filter((x) => x !== d.id),
                  })
                }
              />
              {d.title}
            </label>
          ))}
        </div>
      </fieldset>
      {field(
        "主题（每行一个）",
        draft.topics.join("\n"),
        (v) => setDraft({ ...draft, topics: v.split("\n") }),
        true,
      )}
      {field("适合谁", draft.audience, (v) =>
        setDraft({ ...draft, audience: v }),
      )}
      {field(
        "学习目标（每行一个）",
        draft.goals.join("\n"),
        (v) => setDraft({ ...draft, goals: v.split("\n") }),
        true,
      )}
      {field(
        "起点建议（每行一个，可留空）",
        draft.prerequisites.join("\n"),
        (v) => setDraft({ ...draft, prerequisites: v ? v.split("\n") : [] }),
        true,
      )}
      {field("起点判断题", draft.baseline, (v) =>
        setDraft({ ...draft, baseline: v }),
      )}
      {draft.sections.map((s, i) => (
        <fieldset key={i}>
          <legend>章节 {i + 1}</legend>
          {field("章节标题", s.title, (v) =>
            setDraft({
              ...draft,
              sections: draft.sections.map((x, j) =>
                j === i ? { ...x, title: v } : x,
              ),
            }),
          )}
          {field(
            "章节正文（Markdown）",
            s.body,
            (v) =>
              setDraft({
                ...draft,
                sections: draft.sections.map((x, j) =>
                  j === i ? { ...x, body: v } : x,
                ),
              }),
            true,
          )}
        </fieldset>
      ))}
      {section("example")}
      {section("counterexample")}
      <fieldset>
        <legend>练习与参考思路</legend>
        {(["task", "inputs", "hint", "reference"] as const).map((k, i) => (
          <div key={k}>
            {field(
              ["任务", "输入条件", "提示", "参考思路"][i],
              draft.practice[k],
              (v) =>
                setDraft({ ...draft, practice: { ...draft.practice, [k]: v } }),
              true,
            )}
          </div>
        ))}
      </fieldset>
      <fieldset>
        <legend>迁移任务</legend>
        {field(
          "换一个情境",
          draft.transfer.task,
          (v) =>
            setDraft({ ...draft, transfer: { ...draft.transfer, task: v } }),
          true,
        )}
        {field(
          "变式参考思路",
          draft.transfer.reference,
          (v) =>
            setDraft({
              ...draft,
              transfer: { ...draft.transfer, reference: v },
            }),
          true,
        )}
      </fieldset>
      {draft.criteria.map((c, i) => (
        <fieldset key={i}>
          <legend>评价维度 {i + 1}</legend>
          {field("维度名称", c.label, (v) =>
            setDraft({
              ...draft,
              criteria: draft.criteria.map((x, j) =>
                j === i ? { ...x, label: v } : x,
              ),
            }),
          )}
          {c.levels.map((level, l) => (
            <div key={l}>
              {field(["尚未做到", "部分做到", "充分做到"][l], level, (v) =>
                setDraft({
                  ...draft,
                  criteria: draft.criteria.map((x, j) =>
                    j === i
                      ? {
                          ...x,
                          levels: x.levels.map((a, b) => (b === l ? v : a)) as [
                            string,
                            string,
                            string,
                          ],
                        }
                      : x,
                  ),
                }),
              )}
            </div>
          ))}
          {field("怎样补学", c.remediation, (v) =>
            setDraft({
              ...draft,
              criteria: draft.criteria.map((x, j) =>
                j === i ? { ...x, remediation: v } : x,
              ),
            }),
          )}
        </fieldset>
      ))}
      {field(
        "适用限制（每行一个）",
        draft.limitations.join("\n"),
        (v) => setDraft({ ...draft, limitations: v.split("\n") }),
        true,
      )}
      {field("本次修订说明", note, setNote, true)}
      <div className="updates-editor-actions">
        <button
          type="submit"
          disabled={busy || note.trim().length < 12 || !draft.domainIds.length}
        >
          保存修订，返回阅读
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>
          取消修订
        </button>
      </div>
    </form>
  );
}
