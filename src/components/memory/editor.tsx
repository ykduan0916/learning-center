"use client";
import {
  categories,
  type MemoryCatalog,
  type MemoryEdit,
  type MemoryRecord,
} from "@/lib/memory/schema";
export type Draft = { data: MemoryEdit; revision: number };
export function MemoryEditor({
  draft,
  catalog,
  record,
  disabled,
  onChange,
  onSave,
  onClose,
  onDownload,
}: {
  draft: Draft;
  catalog: MemoryCatalog;
  record: MemoryRecord | undefined;
  disabled: boolean;
  onChange: (d: Draft) => void;
  onSave: () => void;
  onClose: () => void;
  onDownload: () => void;
}) {
  const d = draft.data;
  const change = (v: Partial<MemoryEdit>) =>
    onChange({ ...draft, data: { ...d, ...v } });
  return (
    <form
      className="memory-edit"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
      aria-label="编辑学习记忆"
    >
      <div className="memory-detail-heading">
        <h2>{draft.revision ? "整理这条记忆" : "留给下次的自己"}</h2>
        <button type="button" onClick={onClose} disabled={disabled}>
          关闭编辑
        </button>
      </div>

      <fieldset disabled={disabled}>
        <div className="memory-field-pair">
          <label>
            类别
            <select
              name="category"
              value={d.category}
              onChange={(e) =>
                change({ category: e.target.value as MemoryEdit["category"] })
              }
            >
              {Object.entries(categories).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            主题
            <input
              name="topic"
              maxLength={120}
              required
              value={d.topic}
              onChange={(e) => change({ topic: e.target.value })}
              autoComplete="off"
              placeholder="例如：成本假设、需求核验"
            />
          </label>
        </div>
        <label>
          记忆内容
          <textarea
            name="body"
            rows={6}
            maxLength={4000}
            required
            value={d.body}
            onChange={(e) => change({ body: e.target.value })}
            placeholder="这次最想记住什么？"
          />
        </label>
        <div className="memory-field-pair">
          <label>
            记录性质
            <select
              name="nature"
              value={d.nature}
              onChange={(e) =>
                change({
                  nature: e.target.value as MemoryEdit["nature"],
                  confirmation:
                    e.target.value === "hypothesis"
                      ? "pending"
                      : d.confirmation,
                })
              }
            >
              <option value="self_report">我的自述</option>
              <option value="hypothesis">我的假设</option>
            </select>
          </label>
          <label>
            使用状态
            <select
              name="lifecycle"
              value={d.lifecycle}
              onChange={(e) =>
                change({ lifecycle: e.target.value as MemoryEdit["lifecycle"] })
              }
            >
              <option value="active">继续保留为背景</option>
              <option value="inactive">停用，仍在列表保留</option>
            </select>
          </label>
        </div>
        <details
          className="memory-source-edit"
          open={
            d.source.type === "note_reference" || !!record?.reviewReasons.length
          }
        >
          <summary>来源与目标关联</summary>
          <label>
            记录来源
            <select
              name="source"
              value={d.source.type}
              onChange={(e) => {
                if (e.target.value === "note_reference") {
                  const originalId =
                    record?.source.type === "note_reference"
                      ? record.source.nodeId
                      : null;
                  const n =
                    catalog.notes.find((n) => n.id === originalId) ??
                    catalog.notes[0];
                  if (n)
                    change({
                      source: {
                        type: "note_reference",
                        nodeId: n.id,
                        noteId: n.noteId,
                        revision: n.revision,
                        locator:
                          record?.source.type === "note_reference"
                            ? record.source.locator
                            : "",
                      },
                    });
                } else
                  change({
                    source: {
                      type: e.target.value as "keep" | "user_statement",
                    },
                  });
              }}
            >
              {record && <option value="keep">保留原来源</option>}
              <option value="user_statement">独立自述</option>
              <option value="note_reference" disabled={!catalog.notes.length}>
                引用我的笔记{!catalog.notes.length ? "（先建立知识笔记）" : ""}
              </option>
            </select>
          </label>
          {d.source.type === "keep" && (
            <p className="memory-muted">
              保留原来源不会自动确认新修订。
              {record?.source.type === "note_reference"
                ? `原笔记修订 ${record.source.revision}，${record.currentSource ? `当前修订 ${record.currentSource.revision}` : "来源已删除或未接回"}。`
                : "原来源为独立自述。"}
            </p>
          )}
          {d.source.type === "note_reference" && (
            <>
              <label>
                引用笔记
                <select
                  name="note"
                  value={d.source.nodeId}
                  onChange={(e) => {
                    const n = catalog.notes.find(
                      (n) => n.id === e.target.value,
                    );
                    if (n)
                      change({
                        source: {
                          type: "note_reference",
                          nodeId: n.id,
                          noteId: n.noteId,
                          revision: n.revision,
                          locator:
                            d.source.type === "note_reference"
                              ? d.source.locator
                              : "",
                        },
                      });
                  }}
                >
                  {catalog.notes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}（修订 {n.revision}）
                    </option>
                  ))}
                </select>
              </label>
              <label>
                笔记中的位置
                <input
                  name="locator"
                  maxLength={200}
                  value={d.source.locator}
                  onChange={(e) =>
                    d.source.type === "note_reference" &&
                    change({ source: { ...d.source, locator: e.target.value } })
                  }
                  placeholder="例如：第二段、成本公式旁"
                  autoComplete="off"
                />
              </label>
              <p className="memory-muted">
                保存时关联修订 {d.source.revision}。
                <a
                  href={`/knowledge/${d.source.nodeId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  打开笔记核对（新标签页）
                </a>
              </p>
            </>
          )}
          <label>
            关联学习目标
            <select
              name="goal"
              value={d.goal.type}
              onChange={(e) => {
                const type = e.target.value;
                if (type === "current" && catalog.goal)
                  change({
                    goal: {
                      type,
                      id: catalog.goal.id,
                      fingerprint: catalog.goal.fingerprint,
                    },
                  });
                else change({ goal: { type: type as "none" | "keep" } });
              }}
            >
              {record && <option value="keep">保留原关联</option>}
              <option value="none">只按主题保存</option>
              <option value="current" disabled={!catalog.goal}>
                关联当前目标
                {!catalog.goal ? "（暂未填写）" : ""}
              </option>
            </select>
          </label>
          {d.goal.type === "keep" && (
            <p className="memory-muted">
              保留原关联；目标变化时仍需重新核对。选择“关联当前目标”才会确认本次关联。
            </p>
          )}
          {record?.goalBinding && (
            <p className="memory-muted">
              原目标：{record.goalBinding.topic}；
              {record.goalBinding.outcome || "成果尚未填写"}
            </p>
          )}
          {d.goal.type === "current" && (
            <p className="memory-muted">
              本次目标：{catalog.goal?.topic}；
              {catalog.goal?.outcome || "成果尚未填写"}
            </p>
          )}
        </details>
        <label className="memory-check">
          <input
            name="confirmed"
            type="checkbox"
            checked={d.confirmation === "confirmed"}
            onChange={(e) =>
              change({
                confirmation: e.target.checked ? "confirmed" : "pending",
              })
            }
          />
          <span>
            我同意将这条记录作为当前背景
            <p>确认不等于证明掌握。来源或目标变化后，仍需复核。</p>
          </span>
        </label>
      </fieldset>
      <div className="memory-actions">
        <button type="submit" className="memory-primary" disabled={disabled}>
          保存记忆
        </button>
        <button type="button" onClick={onDownload}>
          下载当前草稿
        </button>
      </div>
    </form>
  );
}
