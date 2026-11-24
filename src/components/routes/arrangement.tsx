"use client";
import { useState } from "react";
import type { RoutePlan, RouteStep } from "@/lib/routes/schema";
import { Field, Select, type EditorProps } from "./fields";
const activities = {
  reading: "阅读",
  explanation: "解释与辨析",
  analysis: "数据分析",
  scenario: "情境判断",
  design: "建模与设计",
  work: "作品提交",
};
const relations = {
  necessary: "必要先修",
  recommended: "建议前置",
  related: "普通相关",
  application: "应用",
  alternative: "替代",
};
function freshStep(stageId: string): RouteStep {
  return {
    id: crypto.randomUUID(),
    stageId,
    title: "",
    included: true,
    purpose: "learn",
    activity: "reading",
    goalIds: [],
    materials: [],
    action: "",
    output: "",
    assessment: { method: "self", criteria: [] },
    environment: { status: "not_needed", description: "" },
    estimate: { min: null, max: null, basis: "" },
  };
}
export function ArrangementEditor({ plan, change }: EditorProps) {
  const [selected, setSelected] = useState(plan.steps[0]?.id ?? "");
  const current = plan.steps.find((s) => s.id === selected) ?? plan.steps[0];
  const patch = (v: Partial<RoutePlan>) => change({ ...plan, ...v });
  function add(stageId: string) {
    const s = freshStep(stageId);
    patch({ steps: [...plan.steps, s] });
    setSelected(s.id);
  }
  function move(id: string, direction: number) {
    const index = plan.steps.findIndex((s) => s.id === id),
      other = plan.steps
        .map((s, i) => (s.stageId === plan.steps[index].stageId ? i : -1))
        .filter((i) => i >= 0),
      target = other[other.indexOf(index) + direction];
    if (target === undefined) return;
    const steps = [...plan.steps];
    [steps[index], steps[target]] = [steps[target], steps[index]];
    patch({ steps });
  }
  function remove() {
    if (
      !current ||
      !window.confirm("移除这个步骤及它的路线关系？材料与原笔记保留。")
    )
      return;
    const id = current.id;
    patch({
      steps: plan.steps.filter((s) => s.id !== id),
      relations: plan.relations.filter((e) => e.from !== id && e.to !== id),
      choices: plan.choices
        .map((c) => ({
          ...c,
          stepIds: c.stepIds.filter((s) => s !== id),
          selectedStepId: c.selectedStepId === id ? null : c.selectedStepId,
        }))
        .filter((c) => c.stepIds.length >= 2),
    });
  }
  return (
    <div className="route-panel">
      <div className="route-section-heading">
        <div>
          <h2>安排一条走得通的顺序</h2>
        </div>
        <button
          type="button"
          onClick={() =>
            patch({
              stages: [
                ...plan.stages,
                { id: crypto.randomUUID(), title: "", outcome: "" },
              ],
            })
          }
        >
          添加阶段
        </button>
      </div>
      {!plan.stages.length ? (
        <div className="route-empty-small">
          先添加一个阶段，例如“读懂材料并做出第一次判断”。
        </div>
      ) : (
        <div className="route-arrangement">
          <div className="route-outline">
            {plan.stages.map((stage, stageIndex) => (
              <section key={stage.id}>
                <div className="route-stage-caption">
                  <span>阶段 {stageIndex + 1}</span>
                  <div className="route-mini-actions">
                    <button
                      type="button"
                      disabled={stageIndex === 0}
                      aria-label={`阶段 ${stageIndex + 1} 上移`}
                      onClick={() => {
                        const stages = [...plan.stages];
                        [stages[stageIndex - 1], stages[stageIndex]] = [
                          stages[stageIndex],
                          stages[stageIndex - 1],
                        ];
                        patch({ stages });
                      }}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={stageIndex === plan.stages.length - 1}
                      aria-label={`阶段 ${stageIndex + 1} 下移`}
                      onClick={() => {
                        const stages = [...plan.stages];
                        [stages[stageIndex + 1], stages[stageIndex]] = [
                          stages[stageIndex],
                          stages[stageIndex + 1],
                        ];
                        patch({ stages });
                      }}
                    >
                      ↓
                    </button>
                  </div>
                </div>
                <Field
                  label={`阶段 ${stageIndex + 1} 名称`}
                  value={stage.title}
                  limit={200}
                  onChange={(title) =>
                    patch({
                      stages: plan.stages.map((s) =>
                        s.id === stage.id ? { ...s, title } : s,
                      ),
                    })
                  }
                />
                <Field
                  label={`阶段 ${stageIndex + 1} 成果`}
                  value={stage.outcome}
                  limit={1000}
                  onChange={(outcome) =>
                    patch({
                      stages: plan.stages.map((s) =>
                        s.id === stage.id ? { ...s, outcome } : s,
                      ),
                    })
                  }
                />
                <ol className="route-step-list">
                  {plan.steps
                    .filter((s) => s.stageId === stage.id)
                    .map((s, i, group) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          className="route-step-pick"
                          aria-pressed={current?.id === s.id}
                          onClick={() => setSelected(s.id)}
                        >
                          <span className="route-step-number">{i + 1}</span>
                          <span>
                            {s.title || "未命名步骤"}
                            <small>
                              {s.purpose === "check" ? "检验任务" : "学习步骤"}
                              {!s.included ? " / 已排除" : ""}
                            </small>
                          </span>
                        </button>
                        <div className="route-mini-actions">
                          <button
                            type="button"
                            aria-label={`步骤 ${i + 1} 上移`}
                            disabled={i === 0}
                            onClick={() => move(s.id, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label={`步骤 ${i + 1} 下移`}
                            disabled={i === group.length - 1}
                            onClick={() => move(s.id, 1)}
                          >
                            ↓
                          </button>
                        </div>
                      </li>
                    ))}
                </ol>
                <div className="route-actions">
                  <button type="button" onClick={() => add(stage.id)}>
                    添加步骤
                  </button>
                  <button
                    type="button"
                    disabled={plan.steps.some((s) => s.stageId === stage.id)}
                    onClick={() =>
                      patch({
                        stages: plan.stages.filter((s) => s.id !== stage.id),
                      })
                    }
                  >
                    移除空阶段
                  </button>
                </div>
              </section>
            ))}
          </div>
          {current ? (
            <div className="route-detail-form">
              <StepEditor
                key={current.id}
                step={current}
                plan={plan}
                change={(step) =>
                  patch({
                    steps: plan.steps.map((s) => (s.id === step.id ? step : s)),
                  })
                }
              />
              <button type="button" className="route-danger" onClick={remove}>
                移除当前步骤
              </button>
            </div>
          ) : (
            <div className="route-empty-small">
              在阶段中添加步骤，从一份材料和一个动作开始。
            </div>
          )}
        </div>
      )}
      <details className="route-details">
        <summary>
          先后关系与替代分支（{plan.relations.length} 条关系，
          {plan.choices.length} 组替代）
        </summary>
        <RelationsEditor plan={plan} change={change} />
      </details>
    </div>
  );
}
function StepEditor({
  step: s,
  plan,
  change,
}: {
  step: RouteStep;
  plan: RoutePlan;
  change: (step: RouteStep) => void;
}) {
  const [material, setMaterial] = useState("");
  const [part, setPart] = useState(0);
  const patch = (v: Partial<RouteStep>) => change({ ...s, ...v });
  return (
    <>
      <h3>当前步骤</h3>
      <div className="route-step-tabs" aria-label="步骤编辑区域">
        {["动作与产出", "材料定位", "评价标准", "时间与环境"].map(
          (label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={part === i}
              onClick={() => setPart(i)}
            >
              {label}
            </button>
          ),
        )}
      </div>
      {part === 0 && (
        <>
          <Field
            label="步骤名称"
            value={s.title}
            limit={200}
            onChange={(title) => patch({ title })}
          />
          <div className="route-grid">
            <Select
              label="步骤用途"
              value={s.purpose}
              onChange={(purpose) =>
                patch({ purpose: purpose as typeof s.purpose })
              }
            >
              <option value="learn">学习步骤</option>
              <option value="check">检验任务</option>
            </Select>
            <Select
              label="活动类型"
              value={s.activity}
              onChange={(activity) =>
                patch({ activity: activity as typeof s.activity })
              }
            >
              {Object.entries(activities).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </div>
          <Select
            label="所属阶段"
            value={s.stageId}
            onChange={(stageId) => patch({ stageId })}
          >
            {plan.stages.map((x, i) => (
              <option key={x.id} value={x.id}>
                {x.title || `阶段 ${i + 1}`}
              </option>
            ))}
          </Select>
          <label className="route-check">
            <input
              type="checkbox"
              checked={s.included}
              onChange={(e) => patch({ included: e.target.checked })}
            />
            纳入本次计划（替代组仍按择一选择）
          </label>
          <div
            className="route-choice-grid"
            role="group"
            aria-label="步骤关联目标"
          >
            {plan.goals.map((g) => (
              <label className="route-check" key={g.id}>
                <input
                  type="checkbox"
                  checked={s.goalIds.includes(g.id)}
                  onChange={(e) =>
                    patch({
                      goalIds: e.target.checked
                        ? [...s.goalIds, g.id]
                        : s.goalIds.filter((id) => id !== g.id),
                    })
                  }
                />
                {g.title || "未命名目标"}
              </label>
            ))}
          </div>
          {!plan.goals.length && (
            <p className="route-muted">先在“目标与起点”添加具体目标。</p>
          )}
          <Field
            label="做什么"
            value={s.action}
            multiline
            onChange={(action) => patch({ action })}
          />
          <Field
            label="留下什么成果"
            value={s.output}
            multiline
            onChange={(output) => patch({ output })}
          />
        </>
      )}
      {part === 1 && (
        <>
          <h4>材料与位置</h4>
          <div className="route-edit-row">
            <Select
              label="添加步骤材料"
              value={material}
              onChange={setMaterial}
            >
              <option value="">选择材料</option>
              {plan.materials
                .filter((m) => !s.materials.some((x) => x.materialId === m.id))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title || "未命名材料"}
                  </option>
                ))}
            </Select>
            <button
              type="button"
              disabled={
                !plan.materials.some((m) => m.id === material) ||
                s.materials.some((m) => m.materialId === material)
              }
              onClick={() => {
                patch({
                  materials: [
                    ...s.materials,
                    {
                      materialId: material,
                      role: "main",
                      locator: "",
                      purpose: "",
                    },
                  ],
                });
                setMaterial("");
              }}
            >
              关联材料
            </button>
          </div>
          {s.materials.map((link) => (
            <div className="route-subsection" key={link.materialId}>
              <strong>
                {plan.materials.find((m) => m.id === link.materialId)?.title ||
                  "未命名材料"}
              </strong>
              <Select
                label="材料角色"
                value={link.role}
                onChange={(role) =>
                  patch({
                    materials: s.materials.map((x) =>
                      x.materialId === link.materialId
                        ? { ...x, role: role as typeof link.role }
                        : x,
                    ),
                  })
                }
              >
                <option value="main">主材料</option>
                <option value="supplement">补充</option>
                <option value="alternative">备选</option>
              </Select>
              <Field
                label="实际章节、段落或时间段"
                value={link.locator}
                limit={300}
                onChange={(locator) =>
                  patch({
                    materials: s.materials.map((x) =>
                      x.materialId === link.materialId ? { ...x, locator } : x,
                    ),
                  })
                }
              />
              <Field
                label="这段材料的用途"
                value={link.purpose}
                limit={500}
                onChange={(purpose) =>
                  patch({
                    materials: s.materials.map((x) =>
                      x.materialId === link.materialId ? { ...x, purpose } : x,
                    ),
                  })
                }
              />
              <button
                type="button"
                onClick={() =>
                  patch({
                    materials: s.materials.filter(
                      (x) => x.materialId !== link.materialId,
                    ),
                  })
                }
              >
                解除材料关联
              </button>
            </div>
          ))}
        </>
      )}
      {part === 2 && (
        <div className="route-subsection">
          <h4>怎样判断成果（{s.assessment.criteria.length} 个维度）</h4>
          <Select
            label="评价方式"
            value={s.assessment.method}
            onChange={(method) =>
              patch({
                assessment: {
                  ...s.assessment,
                  method: method as "self" | "human",
                },
              })
            }
          >
            <option value="self">自己对照标准</option>
            <option value="human">请人评议</option>
          </Select>
          {s.assessment.criteria.map((c, i) => (
            <div className="route-subsection" key={c.id}>
              <Field
                label={`评价维度 ${i + 1}`}
                value={c.dimension}
                limit={200}
                onChange={(dimension) =>
                  patch({
                    assessment: {
                      ...s.assessment,
                      criteria: s.assessment.criteria.map((x) =>
                        x.id === c.id ? { ...x, dimension } : x,
                      ),
                    },
                  })
                }
              />
              <Field
                label={`维度 ${i + 1} 的判断标准`}
                value={c.description}
                limit={1000}
                multiline
                onChange={(description) =>
                  patch({
                    assessment: {
                      ...s.assessment,
                      criteria: s.assessment.criteria.map((x) =>
                        x.id === c.id ? { ...x, description } : x,
                      ),
                    },
                  })
                }
              />
              <button
                type="button"
                onClick={() =>
                  patch({
                    assessment: {
                      ...s.assessment,
                      criteria: s.assessment.criteria.filter(
                        (x) => x.id !== c.id,
                      ),
                    },
                  })
                }
              >
                移除评价维度
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              patch({
                assessment: {
                  ...s.assessment,
                  criteria: [
                    ...s.assessment.criteria,
                    { id: crypto.randomUUID(), dimension: "", description: "" },
                  ],
                },
              })
            }
          >
            添加评价维度
          </button>
        </div>
      )}
      {part === 3 && (
        <div className="route-subsection">
          <h4>时间估计与运行环境</h4>
          <div className="route-grid">
            {(["min", "max"] as const).map((k) => (
              <label className="route-field" key={k}>
                {k === "min" ? "最少分钟" : "最多分钟"}
                <input
                  type="number"
                  name={`estimate-${k}`}
                  autoComplete="off"
                  min="0"
                  max="10080"
                  value={s.estimate[k] ?? ""}
                  onChange={(e) =>
                    patch({
                      estimate: {
                        ...s.estimate,
                        [k]:
                          e.target.value === ""
                            ? null
                            : Math.max(
                                0,
                                Math.min(
                                  10080,
                                  Math.round(Number(e.target.value)),
                                ),
                              ),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <Field
            label="时间估计依据"
            value={s.estimate.basis}
            limit={500}
            onChange={(basis) => patch({ estimate: { ...s.estimate, basis } })}
          />
          <Select
            label="运行环境"
            value={s.environment.status}
            onChange={(status) =>
              patch({
                environment: {
                  ...s.environment,
                  status: status as typeof s.environment.status,
                },
              })
            }
          >
            <option value="not_needed">不需要运行代码</option>
            <option value="available">已有可用环境</option>
            <option value="pending">环境尚未确定</option>
          </Select>
          <Field
            label="环境说明"
            value={s.environment.description}
            limit={1000}
            onChange={(description) =>
              patch({ environment: { ...s.environment, description } })
            }
          />
          <p className="route-muted">
            这里保存计划，不执行脚本；时间范围尚未经过试学。
          </p>
        </div>
      )}
    </>
  );
}
function RelationsEditor({
  plan,
  change,
}: {
  plan: RoutePlan;
  change: (p: RoutePlan) => void;
}) {
  const patch = (v: Partial<RoutePlan>) => change({ ...plan, ...v }),
    options = plan.steps.map((s, i) => (
      <option key={s.id} value={s.id}>
        {s.title || `步骤 ${i + 1}`}
      </option>
    ));
  return (
    <>
      <p className="route-muted">
        只有必要先修约束顺序；普通相关可以成环。关系依据需要自己核对。
      </p>
      {plan.relations.map((e, i) => (
        <div className="route-subsection" key={e.id}>
          <div className="route-grid">
            <Select
              label={`关系 ${i + 1} 起点`}
              value={e.from}
              onChange={(from) => {
                if (from !== e.to)
                  patch({
                    relations: plan.relations.map((x) =>
                      x.id === e.id ? { ...x, from } : x,
                    ),
                  });
              }}
            >
              {options}
            </Select>
            <Select
              label={`关系 ${i + 1} 终点`}
              value={e.to}
              onChange={(to) => {
                if (to !== e.from)
                  patch({
                    relations: plan.relations.map((x) =>
                      x.id === e.id ? { ...x, to } : x,
                    ),
                  });
              }}
            >
              {options}
            </Select>
          </div>
          <Select
            label={`关系 ${i + 1} 类型`}
            value={e.kind}
            onChange={(kind) =>
              patch({
                relations: plan.relations.map((x) =>
                  x.id === e.id ? { ...x, kind: kind as typeof e.kind } : x,
                ),
              })
            }
          >
            {Object.entries(relations).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Field
            label={`关系 ${i + 1} 依据`}
            value={e.basis}
            limit={1000}
            onChange={(basis) =>
              patch({
                relations: plan.relations.map((x) =>
                  x.id === e.id ? { ...x, basis } : x,
                ),
              })
            }
          />
          <label className="route-check">
            <input
              type="checkbox"
              checked={e.verification === "source_checked"}
              onChange={(event) =>
                patch({
                  relations: plan.relations.map((x) =>
                    x.id === e.id
                      ? {
                          ...x,
                          verification: event.target.checked
                            ? "source_checked"
                            : "unverified",
                        }
                      : x,
                  ),
                })
              }
            />
            已核对来源依据
          </label>
          {(e.kind === "necessary" || e.kind === "recommended") && (
            <>
              <Select
                label="替代前置步骤的已有证据（可选）"
                value={e.priorEvidence?.materialId ?? ""}
                onChange={(id) =>
                  patch({
                    relations: plan.relations.map((x) =>
                      x.id === e.id
                        ? {
                            ...x,
                            priorEvidence: id
                              ? {
                                  materialId: id,
                                  locator: e.priorEvidence?.locator ?? "",
                                }
                              : undefined,
                          }
                        : x,
                    ),
                  })
                }
              >
                <option value="">按步骤先后完成</option>
                {plan.materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title || "未命名材料"}
                  </option>
                ))}
              </Select>
              {e.priorEvidence && (
                <Field
                  label="已有证据定位"
                  value={e.priorEvidence.locator}
                  limit={300}
                  onChange={(locator) =>
                    patch({
                      relations: plan.relations.map((x) =>
                        x.id === e.id
                          ? {
                              ...x,
                              priorEvidence: { ...e.priorEvidence!, locator },
                            }
                          : x,
                      ),
                    })
                  }
                />
              )}
            </>
          )}
          <button
            type="button"
            onClick={() =>
              patch({ relations: plan.relations.filter((x) => x.id !== e.id) })
            }
          >
            移除关系
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={plan.steps.length < 2}
        onClick={() =>
          patch({
            relations: [
              ...plan.relations,
              {
                id: crypto.randomUUID(),
                from: plan.steps[0].id,
                to: plan.steps[1].id,
                kind: "recommended",
                basis: "",
                verification: "unverified",
              },
            ],
          })
        }
      >
        添加关系
      </button>
      <h3>择一分支</h3>
      {plan.choices.map((c, i) => (
        <div className="route-subsection" key={c.id}>
          <Field
            label={`替代组 ${i + 1} 名称`}
            value={c.title}
            limit={200}
            onChange={(title) =>
              patch({
                choices: plan.choices.map((x) =>
                  x.id === c.id ? { ...x, title } : x,
                ),
              })
            }
          />
          <Field
            label="选择条件"
            value={c.condition}
            limit={500}
            onChange={(condition) =>
              patch({
                choices: plan.choices.map((x) =>
                  x.id === c.id ? { ...x, condition } : x,
                ),
              })
            }
          />
          <div className="route-choice-grid">
            {plan.steps
              .filter(
                (s) =>
                  !plan.choices.some(
                    (x) => x.id !== c.id && x.stepIds.includes(s.id),
                  ),
              )
              .map((s) => (
                <label className="route-check" key={s.id}>
                  <input
                    type="checkbox"
                    checked={c.stepIds.includes(s.id)}
                    disabled={c.stepIds.includes(s.id) && c.stepIds.length <= 2}
                    onChange={(event) =>
                      patch({
                        choices: plan.choices.map((x) =>
                          x.id === c.id
                            ? {
                                ...x,
                                stepIds: event.target.checked
                                  ? [...x.stepIds, s.id]
                                  : x.stepIds.filter((id) => id !== s.id),
                                selectedStepId:
                                  !event.target.checked &&
                                  x.selectedStepId === s.id
                                    ? null
                                    : x.selectedStepId,
                              }
                            : x,
                        ),
                      })
                    }
                  />
                  {s.title || "未命名步骤"}
                </label>
              ))}
          </div>
          <Select
            label="本版本选择"
            value={c.selectedStepId ?? ""}
            onChange={(v) =>
              patch({
                choices: plan.choices.map((x) =>
                  x.id === c.id ? { ...x, selectedStepId: v || null } : x,
                ),
              })
            }
          >
            <option value="">尚未选择</option>
            {plan.steps
              .filter((s) => c.stepIds.includes(s.id))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title || "未命名步骤"}
                </option>
              ))}
          </Select>
          <button
            type="button"
            onClick={() =>
              patch({ choices: plan.choices.filter((x) => x.id !== c.id) })
            }
          >
            移除替代组
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={
          plan.steps.filter(
            (s) => !plan.choices.some((c) => c.stepIds.includes(s.id)),
          ).length < 2
        }
        onClick={() => {
          const ids = plan.steps
            .filter((s) => !plan.choices.some((c) => c.stepIds.includes(s.id)))
            .slice(0, 2)
            .map((s) => s.id);
          patch({
            choices: [
              ...plan.choices,
              {
                id: crypto.randomUUID(),
                title: "",
                condition: "",
                stepIds: ids,
                selectedStepId: null,
              },
            ],
          });
        }}
      >
        添加择一组
      </button>
    </>
  );
}
