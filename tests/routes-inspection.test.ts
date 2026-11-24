import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  emptyRoute,
  routePlanSchema,
  validateRouteReferences,
  type RoutePlan,
  type RouteContext,
  type RouteStep,
} from "../src/lib/routes/schema";
import { inspectRoute } from "../src/lib/routes/inspect";
import { sampleRoute } from "./fixtures/route-samples";

function sample() {
  const goal = randomUUID(),
    stage = randomUUID(),
    material = randomUUID(),
    node = randomUUID(),
    note = randomUUID();
  const plan: RoutePlan = {
    ...emptyRoute(randomUUID()),
    title: "比较研究方案",
    topic: "量化成本口径",
    outcome: "写出有条件与边界的比较说明",
    startingPoint: "已看过基本定义，尚未诊断",
    orderingBasis: "先统一分母，再用变式检查",
    materialsBasis: "主笔记含定义与例子",
    goals: [{ id: goal, title: "区分成本分母", required: true }],
    stages: [{ id: stage, title: "口径与判断", outcome: "可复查的说明" }],
    materials: [
      {
        id: material,
        title: "个人成本笔记",
        author: "自己",
        language: "中文",
        cost: "无",
        equipment: "浏览器",
        source: { type: "note", nodeId: node, noteId: note, revision: 1 },
      },
    ],
  };
  const step = (purpose: "learn" | "check"): RouteStep => ({
    id: randomUUID(),
    stageId: stage,
    title: purpose === "learn" ? "理解口径" : "解释新的情境",
    included: true,
    purpose,
    activity: "explanation",
    goalIds: [goal],
    materials: [
      {
        materialId: material,
        role: "main",
        locator: "定义与例子",
        purpose: "作为本步骤判断依据",
      },
    ],
    action: "写出两种分母的区别",
    output: "一段带条件的说明",
    assessment: {
      method: "self",
      criteria: [
        {
          id: randomUUID(),
          dimension: "口径",
          description: "分母与比较对象一致",
        },
      ],
    },
    environment: { status: "not_needed", description: "" },
    estimate: { min: 20, max: 30, basis: "按一段材料和一份说明估计，未试学" },
  });
  plan.steps = [step("learn"), step("check")];
  const context: RouteContext = {
    currentGoal: null,
    notes: [{ nodeId: node, noteId: note, revision: 1, title: "个人成本笔记" }],
  };
  return { plan, context };
}
const codes = (p: RoutePlan, c: RouteContext) =>
  inspectRoute(p, c).gaps.map((x) => x.code);
test("不完整路线可以作为草稿，检查不编造覆盖或学习进度", () => {
  const plan = emptyRoute(randomUUID());
  assert.doesNotThrow(() => routePlanSchema.parse(plan));
  const r = inspectRoute(plan, { currentGoal: null, notes: [] });
  assert.equal(r.readiness, "incomplete");
  assert.ok(r.gaps.some((x) => x.code === "goals_missing"));
  assert.deepEqual(r.selectedStepIds, []);
  assert.equal("progress" in r, false);
});
test("学习与检验分别覆盖目标，时间汇总只包含选中步骤，成熟度保持私人探索", () => {
  const { plan, context } = sample();
  const r = inspectRoute(plan, context);
  assert.equal(r.readiness, "structure_ready");
  assert.equal(r.maturity, "private_exploration");
  assert.deepEqual(r.estimate, { min: 40, max: 60, complete: true });
  plan.steps[1].included = false;
  assert.ok(codes(plan, context).includes("assessment_coverage"));
  assert.equal(inspectRoute(plan, context).estimate.max, 30);
});
test("D26 删除或更新来源笔记只产生缺口，不修改固定计划或补入正文", () => {
  const { plan, context } = sample(),
    before = JSON.stringify(plan);
  assert.ok(codes(plan, { ...context, notes: [] }).includes("source_missing"));
  context.notes[0].revision = 2;
  assert.ok(codes(plan, context).includes("source_changed"));
  assert.equal(JSON.stringify(plan), before);
  assert.throws(() =>
    routePlanSchema.parse({
      ...plan,
      materials: plan.materials.map((m) => ({
        ...m,
        source: { ...m.source, body: "不能复制的笔记正文" },
      })),
    }),
  );
});
test("目标ID未变但语义指纹变化，也要求重新关联", () => {
  const { plan, context } = sample();
  plan.goalBinding = {
    id: randomUUID(),
    topic: "旧主题",
    outcome: "旧成果",
    fingerprint: "a".repeat(64),
  };
  context.currentGoal = { ...plan.goalBinding };
  assert.ok(!codes(plan, context).includes("goal_changed"));
  context.currentGoal = {
    ...context.currentGoal,
    topic: "新主题",
    fingerprint: "b".repeat(64),
  };
  assert.ok(codes(plan, context).includes("goal_changed"));
});
test("只有标题、未核对访问条件、缺少评价与执行环境都显示具体缺口", () => {
  const { plan, context } = sample();
  plan.materials[0].source = {
    type: "external",
    url: "https://example.test/material",
    version: "",
    checkedAt: null,
    content: "metadata",
    access: "unknown",
    constraintsMet: null,
  };
  plan.steps[1].assessment.criteria = [];
  plan.steps[1].environment.status = "pending";
  const actual = codes(plan, context);
  for (const code of [
    "material_content",
    "material_access",
    "material_constraints",
    "material_version",
    "assessment_missing",
    "environment_pending",
  ])
    assert.ok(actual.includes(code), code);
});
test("必要先修循环与顺序冲突会阻断，普通相关环不会", () => {
  const { plan, context } = sample();
  const [a, b] = plan.steps;
  plan.relations = [
    {
      id: randomUUID(),
      from: a.id,
      to: b.id,
      kind: "necessary",
      basis: "来源顺序要求",
      verification: "source_checked",
    },
    {
      id: randomUUID(),
      from: b.id,
      to: a.id,
      kind: "necessary",
      basis: "需要复核",
      verification: "source_checked",
    },
  ];
  const before = JSON.stringify(plan);
  assert.ok(codes(plan, context).includes("necessary_cycle"));
  assert.ok(codes(plan, context).includes("prerequisite_order"));
  assert.equal(JSON.stringify(plan), before);
  plan.relations.forEach((e) => {
    e.kind = "related";
  });
  assert.equal(inspectRoute(plan, context).readiness, "structure_ready");
});
test("替代组只选一个步骤；未选择、缺条件、失去必要目标覆盖不能伪装完整", () => {
  const { plan, context } = sample();
  const alternative = structuredClone(plan.steps[0]);
  alternative.id = randomUUID();
  alternative.title = "另一份讲解";
  plan.steps.push(alternative);
  plan.choices = [
    {
      id: randomUUID(),
      title: "选择解释方式",
      condition: "按可用材料择一",
      stepIds: [plan.steps[0].id, alternative.id],
      selectedStepId: alternative.id,
    },
  ];
  assert.deepEqual(inspectRoute(plan, context).selectedStepIds, [
    plan.steps[1].id,
    alternative.id,
  ]);
  assert.equal(inspectRoute(plan, context).estimate.max, 60);
  plan.choices[0].selectedStepId = null;
  assert.ok(codes(plan, context).includes("choice_pending"));
  assert.ok(codes(plan, context).includes("learning_coverage"));
  plan.choices[0].condition = "";
  assert.ok(codes(plan, context).includes("choice_condition"));
});
test("悬空内部引用、重复标识和越界替代选择在保存前拒绝", () => {
  const changes: Array<(p: RoutePlan) => void> = [
    (p) => {
      p.steps[0].stageId = randomUUID();
    },
    (p) => {
      p.steps[0].goalIds = [randomUUID()];
    },
    (p) => {
      p.steps[0].materials[0].materialId = randomUUID();
    },
    (p) => {
      p.goals.push({ ...p.goals[0] });
    },
    (p) => {
      p.choices = [
        {
          id: randomUUID(),
          title: "",
          condition: "",
          stepIds: p.steps.map((x) => x.id),
          selectedStepId: randomUUID(),
        },
      ];
    },
  ];
  for (const change of changes) {
    const { plan } = sample();
    change(plan);
    assert.throws(() => validateRouteReferences(plan));
  }
});
test("起点自报与跳过不自动豁免必要前置", () => {
  const { plan, context } = sample();
  plan.prerequisites = [
    {
      id: randomUUID(),
      title: "必要基础",
      status: "self_report",
      evidenceMaterialId: null,
      locator: "",
      skipReason: "觉得自己会",
    },
  ];
  assert.ok(codes(plan, context).includes("prerequisite_unverified"));
  assert.equal(inspectRoute(plan, context).readiness, "incomplete");
});
test("版本/核验信息与链接安全结构受约束，不能伪造专业审核字段", () => {
  const { plan } = sample();
  assert.throws(() =>
    routePlanSchema.parse({ ...plan, maturity: "expert_reviewed" }),
  );
  for (const url of [
    "javascript:alert(1)",
    "https://someone:secret@example.test/",
  ]) {
    plan.materials[0].source = {
      type: "external",
      url,
      version: "v1",
      checkedAt: null,
      content: "full",
      access: "available",
      constraintsMet: true,
    };
    assert.throws(() => routePlanSchema.parse(plan));
  }
});

test("空白文本不能充当成果或版本；缺口不被非空字符数蒙混", () => {
  const { plan, context } = sample();
  plan.outcome = " \n ";
  plan.stages[0].outcome = "\t";
  plan.materials[0].source = {
    type: "external",
    url: "https://example.test/material",
    version: "  ",
    checkedAt: "2026-11-06T12:00:00Z",
    content: "partial",
    access: "available",
    constraintsMet: true,
  };
  for (const code of ["route_goal", "stage_outcome", "material_version"])
    assert.ok(codes(plan, context).includes(code), code);
});

test("已有前置证据可解释跳过顺序，但引用失效后重新阻断，且不认证能力", () => {
  const { plan, context } = sample();
  const [learn, check] = plan.steps;
  plan.steps.reverse();
  plan.relations = [
    {
      id: randomUUID(),
      from: learn.id,
      to: check.id,
      kind: "necessary",
      basis: "先明确口径，或已有可回查的相关作品",
      verification: "source_checked",
      priorEvidence: {
        materialId: plan.materials[0].id,
        locator: "相关作品中的口径说明",
      },
    },
  ];
  const r = inspectRoute(plan, context);
  assert.equal(r.readiness, "structure_ready");
  assert.ok(
    r.gaps.some(
      (g) => g.code === "prerequisite_evidence" && g.level === "review",
    ),
  );
  assert.equal(r.maturity, "private_exploration");
  assert.ok(
    codes(plan, { ...context, notes: [] }).includes("prerequisite_order"),
  );
  plan.relations[0].priorEvidence!.materialId = randomUUID();
  assert.throws(() => validateRouteReferences(plan));
});

for (const domain of ["quant-cost", "sales-discovery"] as const)
  test(`${domain} 实际样本的目标与开放评价可表达；未知起点和缺少检验仍如实显示`, async () => {
    const { plan, context } = await sampleRoute(domain);
    const r = inspectRoute(plan, context);
    assert.equal(plan.goals.length, 3);
    assert.equal(plan.steps[1].assessment.method, "human");
    assert.equal(plan.steps[1].assessment.criteria.length, 4);
    assert.ok(
      plan.steps[1].assessment.criteria.some(
        (c) =>
          c.dimension ===
          (domain === "quant-cost" ? "可复查成果" : "随新证据修订"),
      ),
    );
    assert.equal(r.maturity, "private_exploration");
    assert.equal(r.readiness, "incomplete");
    assert.ok(r.gaps.some((g) => g.code === "prerequisite_unverified"));
    assert.ok(
      !r.gaps.some((g) =>
        [
          "learning_coverage",
          "assessment_coverage",
          "assessment_missing",
        ].includes(g.code),
      ),
    );
    assert.equal(r.estimate.complete, false);
    plan.steps[1].included = false;
    assert.equal(
      inspectRoute(plan, context).gaps.filter(
        (g) => g.code === "assessment_coverage",
      ).length,
      3,
    );
  });
