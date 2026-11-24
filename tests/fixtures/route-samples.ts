import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  emptyRoute,
  type RouteContext,
  type RoutePlan,
  type RouteStep,
} from "../../src/lib/routes/schema";

// Verification data only: these references do not create notes, users or published units.
export async function sampleRoute(domain: "quant-cost" | "sales-discovery") {
  const base = new URL(`../../content/samples/v1/${domain}/`, import.meta.url);
  const unit = JSON.parse(
    await readFile(new URL("unit.json", base), "utf8"),
  ) as {
    title: string;
    domain: string;
    version: string;
    goals: { id: string; statement: string; evidence: string }[];
    prerequisites: { statement: string }[];
    activities: { instructions: string }[];
  };
  const assessment = JSON.parse(
    await readFile(new URL("assessment.json", base), "utf8"),
  ) as {
    transfer: { prompt: string; fields: { label: string }[] };
    criteria: {
      label: string;
      anchors: { level: number; description: string }[];
    }[];
  };
  const noteId = randomUUID(),
    nodeId = randomUUID(),
    materialId = randomUUID(),
    stageId = randomUUID();
  const plan: RoutePlan = {
    ...emptyRoute(randomUUID()),
    title: unit.title,
    topic: unit.domain,
    outcome: unit.goals.map((g) => g.evidence).join("；"),
    startingPoint: "未诊断；必要前置保持未验证",
    prerequisites: unit.prerequisites.map((p) => ({
      id: randomUUID(),
      title: p.statement,
      status: "unknown",
      evidenceMaterialId: null,
      locator: "",
      skipReason: "",
    })),
    goals: unit.goals.map((g) => ({
      id: randomUUID(),
      title: g.statement,
      required: true,
    })),
    stages: [
      { id: stageId, title: unit.domain, outcome: "带证据和边界的说明" },
    ],
    materials: [
      {
        id: materialId,
        title: `${unit.title}（测试笔记引用）`,
        author: "内部样本；合成引用",
        language: "中文",
        cost: "无",
        equipment: "浏览器",
        source: { type: "note", noteId, nodeId, revision: 1 },
      },
    ],
    orderingBasis:
      "参照已存在的内部样本：理解、练习、新情境；尚待专业审核和试学",
    materialsBasis: `合成上下文模拟引用内部样本 ${unit.version}；未写入任何账号`,
  };
  const step = (purpose: "learn" | "check"): RouteStep => ({
    id: randomUUID(),
    stageId,
    title: purpose === "learn" ? "讲解与练习" : "在新情境中检验",
    included: true,
    purpose,
    activity: domain === "quant-cost" ? "analysis" : "scenario",
    goalIds: plan.goals.map((g) => g.id),
    materials: [
      {
        materialId,
        role: "main",
        locator:
          purpose === "learn"
            ? "lesson.md；练习"
            : "assessment.json / transfer",
        purpose: "保留实际输入、任务和评价依据",
      },
    ],
    action:
      purpose === "learn"
        ? unit.activities[0].instructions
        : assessment.transfer.prompt,
    output:
      purpose === "learn"
        ? unit.goals.map((g) => g.evidence).join("；")
        : assessment.transfer.fields.map((f) => f.label).join("；"),
    assessment: {
      method: "human",
      criteria: assessment.criteria.map((c) => ({
        id: randomUUID(),
        dimension: c.label,
        description: c.anchors.find((a) => a.level === 2)!.description,
      })),
    },
    environment: {
      status: "available",
      description: "已有固定参数/情境预览；不是任意代码沙箱",
    },
    estimate: {
      min: null,
      max: null,
      basis: "原样本只有整单元估计，尚未细分至步骤或试学",
    },
  });
  plan.steps = [step("learn"), step("check")];
  const context: RouteContext = {
    currentGoal: null,
    notes: [{ nodeId, noteId, revision: 1, title: unit.title }],
  };
  return { plan, context };
}
