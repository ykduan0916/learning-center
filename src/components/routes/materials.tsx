"use client";
import { useState } from "react";
import type { RouteMaterial } from "@/lib/routes/schema";
import { Field, Select, type EditorProps } from "./fields";
export function MaterialEditor({ plan, context, change }: EditorProps) {
  const [selected, setSelected] = useState(plan.materials[0]?.id ?? ""),
    [note, setNote] = useState("");
  const current =
    plan.materials.find((m) => m.id === selected) ?? plan.materials[0];
  function add(m: RouteMaterial) {
    change({ ...plan, materials: [...plan.materials, m] });
    setSelected(m.id);
  }
  function patch(v: Partial<RouteMaterial>) {
    if (current)
      change({
        ...plan,
        materials: plan.materials.map((m) =>
          m.id === current.id ? { ...m, ...v } : m,
        ),
      });
  }
  function remove() {
    if (!current) return;
    const id = current.id;
    if (!window.confirm("移除材料引用？步骤中的关联也会移除，原笔记保留。"))
      return;
    change({
      ...plan,
      materials: plan.materials.filter((m) => m.id !== id),
      steps: plan.steps.map((s) => ({
        ...s,
        materials: s.materials.filter((m) => m.materialId !== id),
      })),
      prerequisites: plan.prerequisites.map((p) =>
        p.evidenceMaterialId === id ? { ...p, evidenceMaterialId: null } : p,
      ),
      relations: plan.relations.map((e) =>
        e.priorEvidence?.materialId === id
          ? { ...e, priorEvidence: undefined }
          : e,
      ),
    });
  }
  return (
    <div className="route-panel">
      <h2>给资料一个明确的用途</h2>

      <div className="route-material-add">
        <Select label="引用自己的笔记" value={note} onChange={setNote}>
          <option value="">选择已有笔记</option>
          {context.notes.map((n) => (
            <option key={n.noteId} value={n.noteId}>
              {n.title}
            </option>
          ))}
        </Select>
        <button
          type="button"
          disabled={!context.notes.some((n) => n.noteId === note)}
          onClick={() => {
            const n = context.notes.find((n) => n.noteId === note);
            if (!n) return;
            add({
              id: crypto.randomUUID(),
              title: n.title,
              author: "自己",
              language: "中文",
              cost: "",
              equipment: "",
              source: {
                type: "note",
                nodeId: n.nodeId,
                noteId: n.noteId,
                revision: n.revision,
              },
            });
          }}
        >
          加入笔记引用
        </button>
        <button
          type="button"
          onClick={() =>
            add({
              id: crypto.randomUUID(),
              title: "",
              author: "",
              language: "",
              cost: "",
              equipment: "",
              source: {
                type: "external",
                url: "",
                version: "",
                checkedAt: null,
                content: "metadata",
                access: "unknown",
                constraintsMet: null,
              },
            })
          }
        >
          添加外部材料
        </button>
      </div>
      {!current ? (
        <div className="route-empty-small">
          还没有材料。已有笔记可直接引用；视频、博客、文档先保留链接与定位。
        </div>
      ) : (
        <div className="route-inner-split">
          <nav className="route-item-list" aria-label="路线材料">
            {plan.materials.map((m) => (
              <button
                type="button"
                key={m.id}
                aria-pressed={m.id === current.id}
                onClick={() => setSelected(m.id)}
              >
                {m.title || "未命名材料"}
                <small>
                  {m.source.type === "note" ? "私人笔记引用" : "外部材料"}
                </small>
              </button>
            ))}
          </nav>
          <div className="route-detail-form">
            <Field
              label="材料标题"
              value={current.title}
              limit={200}
              onChange={(title) => patch({ title })}
            />
            <div className="route-grid">
              <Field
                label="作者或机构"
                value={current.author}
                limit={200}
                onChange={(author) => patch({ author })}
              />
              <Field
                label="语言"
                value={current.language}
                limit={80}
                onChange={(language) => patch({ language })}
              />
            </div>
            <div className="route-grid">
              <Field
                label="费用条件"
                value={current.cost}
                limit={200}
                onChange={(cost) => patch({ cost })}
              />
              <Field
                label="设备要求"
                value={current.equipment}
                limit={300}
                onChange={(equipment) => patch({ equipment })}
              />
            </div>
            {current.source.type === "note" ? (
              <NoteSource
                material={current}
                context={context}
                update={(source) => patch({ source })}
              />
            ) : (
              <ExternalFields
                material={current}
                update={(source) => patch({ source })}
              />
            )}
            <button type="button" className="route-danger" onClick={remove}>
              移除材料引用
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
function NoteSource({
  material,
  context,
  update,
}: {
  material: RouteMaterial;
  context: EditorProps["context"];
  update: (source: RouteMaterial["source"]) => void;
}) {
  const s = material.source;
  if (s.type !== "note") return null;
  const n = context.notes.find(
    (n) => n.nodeId === s.nodeId && n.noteId === s.noteId,
  );
  return (
    <div className="route-source-status">
      <strong>
        {!n
          ? "来源已删除或未接回"
          : n.revision !== s.revision
            ? "笔记已更新，待核对"
            : "笔记引用可用"}
      </strong>
      <p>引用修订 {s.revision}。路线只保存引用和定位。</p>
      {n && (
        <a href={`/knowledge/${n.nodeId}`} target="_blank" rel="noreferrer">
          打开原笔记（新窗口）
        </a>
      )}
      {n && n.revision !== s.revision && (
        <button
          type="button"
          onClick={() => update({ ...s, revision: n.revision })}
        >
          已核对，采用最新修订
        </button>
      )}
    </div>
  );
}
function ExternalFields({
  material,
  update,
}: {
  material: RouteMaterial;
  update: (source: RouteMaterial["source"]) => void;
}) {
  const s = material.source;
  if (s.type !== "external") return null;
  const patch = (v: Partial<typeof s>) => update({ ...s, ...v });
  return (
    <>
      <Field
        label="材料链接"
        type="url"
        value={s.url}
        limit={2000}
        onChange={(url) => patch({ url })}
      />
      <Field
        label="版本或日期说明"
        value={s.version}
        limit={120}
        onChange={(version) => patch({ version })}
      />
      <div className="route-grid">
        <Select
          label="正文取得程度"
          value={s.content}
          onChange={(content) =>
            patch({ content: content as typeof s.content })
          }
        >
          <option value="metadata">只有标题或简介</option>
          <option value="missing">尚未取得正文</option>
          <option value="partial">所需部分已取得</option>
          <option value="full">全文已取得</option>
        </Select>
        <Select
          label="当前可得程度"
          value={s.access}
          onChange={(access) => patch({ access: access as typeof s.access })}
        >
          <option value="unknown">尚未核对</option>
          <option value="available">确认可用</option>
          <option value="restricted">有访问限制</option>
          <option value="unavailable">已不可用</option>
        </Select>
      </div>
      <label className="route-check">
        <input
          type="checkbox"
          checked={s.constraintsMet === true}
          onChange={(e) => patch({ constraintsMet: e.target.checked })}
        />
        本次的费用、设备和访问条件已满足
      </label>
      <div className="route-inline-info">
        <span>
          {s.checkedAt
            ? `上次核验：${new Date(s.checkedAt).toLocaleDateString("zh-CN")}`
            : "尚无核验时间"}
        </span>
        <button
          type="button"
          onClick={() => patch({ checkedAt: new Date().toISOString() })}
        >
          已查看，记录核验时间
        </button>
      </div>
    </>
  );
}
