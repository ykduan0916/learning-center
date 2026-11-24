"use client";
import { type ReactNode, useId } from "react";
import type { RoutePlan, RouteContext } from "@/lib/routes/schema";
export type EditorProps = {
  plan: RoutePlan;
  context: RouteContext;
  change: (plan: RoutePlan) => void;
};
export function Field({
  label,
  value,
  onChange,
  multiline = false,
  limit = 4000,
  hint,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  limit?: number;
  hint?: string;
  type?: "text" | "url";
}) {
  const id = useId();
  return (
    <div className="route-field">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea
          id={id}
          name={label}
          autoComplete="off"
          value={value}
          maxLength={limit}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
        />
      ) : (
        <input
          id={id}
          name={label}
          type={type}
          autoComplete="off"
          spellCheck={type === "url" ? false : undefined}
          value={value}
          maxLength={limit}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {hint && <small>{hint}</small>}
    </div>
  );
}
export function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="route-field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        name={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </div>
  );
}
export function GoalEditor({ plan, context, change }: EditorProps) {
  const patch = (v: Partial<RoutePlan>) => change({ ...plan, ...v });
  return (
    <div className="route-panel">
      <h2>先确定想带走的成果</h2>

      <div className="route-grid">
        <Field
          label="路线名称"
          value={plan.title}
          limit={200}
          onChange={(title) => patch({ title })}
        />
        <Field
          label="主题或方向"
          value={plan.topic}
          limit={500}
          onChange={(topic) => patch({ topic })}
        />
      </div>
      <Field
        label="期望成果"
        value={plan.outcome}
        multiline
        limit={2000}
        onChange={(outcome) => patch({ outcome })}
      />
      <div className="route-inline-info">
        <span>
          {plan.goalBinding
            ? `关联画像目标：${plan.goalBinding.topic}`
            : "未绑定画像目标，可以独立规划"}
        </span>
        {context.currentGoal && (
          <button
            type="button"
            onClick={() => patch({ goalBinding: context.currentGoal })}
          >
            沿用当前目标
          </button>
        )}
        {plan.goalBinding && (
          <button type="button" onClick={() => patch({ goalBinding: null })}>
            解除关联
          </button>
        )}
      </div>
      <div className="route-section-heading">
        <h3>具体目标</h3>
        <button
          type="button"
          onClick={() =>
            patch({
              goals: [
                ...plan.goals,
                { id: crypto.randomUUID(), title: "", required: true },
              ],
            })
          }
        >
          添加目标
        </button>
      </div>

      {plan.goals.map((g, i) => (
        <div className="route-edit-row" key={g.id}>
          <Field
            label={`目标 ${i + 1}`}
            value={g.title}
            limit={200}
            onChange={(title) =>
              patch({
                goals: plan.goals.map((x) =>
                  x.id === g.id ? { ...x, title } : x,
                ),
              })
            }
          />
          <label className="route-check">
            <input
              type="checkbox"
              checked={g.required}
              onChange={(e) =>
                patch({
                  goals: plan.goals.map((x) =>
                    x.id === g.id ? { ...x, required: e.target.checked } : x,
                  ),
                })
              }
            />
            必要
          </label>
          <button
            type="button"
            aria-label={`移除目标 ${i + 1}`}
            onClick={() =>
              patch({
                goals: plan.goals.filter((x) => x.id !== g.id),
                steps: plan.steps.map((s) => ({
                  ...s,
                  goalIds: s.goalIds.filter((id) => id !== g.id),
                })),
              })
            }
          >
            移除
          </button>
        </div>
      ))}
      <Field
        label="我的起点"
        value={plan.startingPoint}
        multiline
        onChange={(startingPoint) => patch({ startingPoint })}
      />
      <details className="route-details">
        <summary>必要前置与已有证据（{plan.prerequisites.length}）</summary>
        {plan.prerequisites.map((p, i) => (
          <div className="route-subsection" key={p.id}>
            <Field
              label={`前置 ${i + 1}`}
              value={p.title}
              limit={200}
              onChange={(title) =>
                patch({
                  prerequisites: plan.prerequisites.map((x) =>
                    x.id === p.id ? { ...x, title } : x,
                  ),
                })
              }
            />
            <Select
              label="前置状态"
              value={p.status}
              onChange={(status) =>
                patch({
                  prerequisites: plan.prerequisites.map((x) =>
                    x.id === p.id
                      ? { ...x, status: status as typeof p.status }
                      : x,
                  ),
                })
              }
            >
              <option value="unknown">尚未确认</option>
              <option value="self_report">自报基础，未验证</option>
              <option value="evidence">提供了可回查证据</option>
            </Select>
            <Select
              label="证据材料"
              value={p.evidenceMaterialId ?? ""}
              onChange={(v) =>
                patch({
                  prerequisites: plan.prerequisites.map((x) =>
                    x.id === p.id ? { ...x, evidenceMaterialId: v || null } : x,
                  ),
                })
              }
            >
              <option value="">尚未选择</option>
              {plan.materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title || "未命名材料"}
                </option>
              ))}
            </Select>
            <Field
              label="证据位置"
              value={p.locator}
              limit={300}
              onChange={(locator) =>
                patch({
                  prerequisites: plan.prerequisites.map((x) =>
                    x.id === p.id ? { ...x, locator } : x,
                  ),
                })
              }
            />
            <Field
              label="跳过理由（如有）"
              value={p.skipReason}
              limit={500}
              onChange={(skipReason) =>
                patch({
                  prerequisites: plan.prerequisites.map((x) =>
                    x.id === p.id ? { ...x, skipReason } : x,
                  ),
                })
              }
            />
            <button
              type="button"
              onClick={() =>
                patch({
                  prerequisites: plan.prerequisites.filter(
                    (x) => x.id !== p.id,
                  ),
                })
              }
            >
              移除这项前置
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            patch({
              prerequisites: [
                ...plan.prerequisites,
                {
                  id: crypto.randomUUID(),
                  title: "",
                  status: "unknown",
                  evidenceMaterialId: null,
                  locator: "",
                  skipReason: "",
                },
              ],
            })
          }
        >
          添加必要前置
        </button>
      </details>
    </div>
  );
}
