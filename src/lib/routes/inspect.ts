import {
  routePlanSchema,
  validateRouteReferences,
  type RouteContext,
  type RouteGap,
  type RouteInspection,
  type RoutePlan,
} from "./schema";

export function inspectRoute(
  input: RoutePlan,
  context: RouteContext,
): RouteInspection {
  const plan = routePlanSchema.parse(input);
  validateRouteReferences(plan);
  const gaps: RouteGap[] = [];
  const add = (
    code: string,
    message: string,
    nextAction: string,
    extra: Partial<RouteGap> = {},
  ) => gaps.push({ code, level: "blocking", message, nextAction, ...extra });
  if (!plan.title || !plan.topic || !plan.outcome.trim())
    add(
      "route_goal",
      "路线的主题或期望成果还不完整",
      "补充希望解释、判断或做出的成果",
    );
  if (!plan.startingPoint.trim())
    add(
      "starting_point",
      "尚未说明起点",
      "填写相关基础，或明确写下尚未确认的部分",
      { level: "review" },
    );
  if (!plan.orderingBasis.trim())
    add("ordering_basis", "尚未说明为什么这样排序", "补充顺序依据");
  if (!plan.materialsBasis.trim())
    add("materials_basis", "尚未说明材料取舍", "说明主材料、补充材料的用途");
  if (
    plan.goalBinding &&
    (!context.currentGoal ||
      context.currentGoal.id !== plan.goalBinding.id ||
      context.currentGoal.fingerprint !== plan.goalBinding.fingerprint)
  )
    add(
      "goal_changed",
      "关联的画像目标已变化",
      "核对后重新关联；旧路线保留原目标",
    );
  const choiceByStep = new Map(
    plan.choices.flatMap((c) => c.stepIds.map((id) => [id, c] as const)),
  );
  for (const c of plan.choices) {
    if (!c.condition.trim())
      add(
        "choice_condition",
        `替代组“${c.title || "未命名"}”没有选择条件`,
        "写明按什么条件择一",
      );
    if (!c.selectedStepId)
      add(
        "choice_pending",
        `替代组“${c.title || "未命名"}”尚未选择`,
        "选择本版本采用的一个步骤",
      );
    if (
      c.selectedStepId &&
      !plan.steps.find((s) => s.id === c.selectedStepId)?.included
    )
      add(
        "choice_excluded",
        "选中的替代步骤被排除",
        "纳入选中的步骤或调整选择",
      );
  }
  const selected = plan.stages.flatMap((stage) =>
    plan.steps.filter(
      (s) =>
        s.stageId === stage.id &&
        s.included &&
        (!choiceByStep.has(s.id) ||
          choiceByStep.get(s.id)!.selectedStepId === s.id),
    ),
  );
  const order = new Map(selected.map((s, i) => [s.id, i]));
  if (!selected.length)
    add("steps_missing", "尚未安排学习步骤", "加入一个阶段，再安排材料与任务");
  for (const stage of plan.stages)
    if (!stage.title || !stage.outcome.trim())
      add(
        "stage_outcome",
        `阶段“${stage.title || "未命名"}”的成果尚未说明`,
        "补充阶段名称与产出",
      );
  const requiredGoals = plan.goals.filter((g) => g.required);
  if (!requiredGoals.length)
    add("goals_missing", "尚未明确必要目标", "增加本路线必须覆盖的具体目标");
  for (const g of plan.goals) {
    if (!g.title)
      add("goal_unnamed", "有未命名的目标", "写出可检验的目标", {
        goalId: g.id,
      });
    if (!g.required) continue;
    for (const purpose of ["learn", "check"] as const)
      if (
        !selected.some((s) => s.purpose === purpose && s.goalIds.includes(g.id))
      )
        add(
          purpose === "learn" ? "learning_coverage" : "assessment_coverage",
          `目标“${g.title}”缺少${purpose === "learn" ? "学习步骤" : "检验任务"}`,
          "在已纳入的步骤中关联该目标",
          { goalId: g.id },
        );
  }
  const materialGaps = new Map<string, RouteGap[]>();
  for (const m of plan.materials) {
    const own: RouteGap[] = [];
    const missing = (code: string, message: string, nextAction: string) =>
      own.push({
        code,
        message,
        nextAction,
        level: "blocking",
        materialId: m.id,
      });
    if (!m.title) missing("material_title", "材料没有标题", "补充可辨认的名称");
    if (m.source.type === "note") {
      const source = m.source;
      const note = context.notes.find(
        (n) => n.nodeId === source.nodeId && n.noteId === source.noteId,
      );
      if (!note)
        missing(
          "source_missing",
          "来源笔记已删除或未接回",
          "从当前账号重新选择可用材料；不会读取路线中的正文副本",
        );
      else if (note.revision !== m.source.revision)
        missing(
          "source_changed",
          "来源笔记已有新修订",
          "查看笔记后明确更新引用版本",
        );
    } else {
      if (!m.source.url)
        missing("material_url", "材料链接未填写", "填写并人工核对来源");
      if (["metadata", "missing"].includes(m.source.content))
        missing(
          "material_content",
          "只有标题线索或尚未取得正文",
          "先取得并核对实际需要的章节，不能仅凭标题宣称覆盖",
        );
      if (m.source.access !== "available")
        missing(
          "material_access",
          "材料尚未确认可获取",
          "核对可得程度，或选择可用替代",
        );
      if (m.source.constraintsMet !== true)
        missing(
          "material_constraints",
          "费用、设备或访问条件尚未确认满足",
          "核对本次能否实际使用这份材料",
        );
      if (!m.source.checkedAt || !m.source.version.trim())
        missing(
          "material_version",
          "材料版本或核验时间未记录",
          "记录实际核验时间与版本；没有日期时写明版本说明",
        );
    }
    materialGaps.set(m.id, own);
  }
  for (const p of plan.prerequisites) {
    if (
      p.status !== "evidence" ||
      !p.evidenceMaterialId ||
      !p.locator.trim() ||
      (materialGaps.get(p.evidenceMaterialId)?.length ?? 1) > 0
    )
      add(
        "prerequisite_unverified",
        `起点要求“${p.title || "未命名"}”尚未有可回查证据`,
        "补充证据材料及定位；自报或跳过不等于通过",
        { level: "blocking" },
      );
    else
      add(
        "prerequisite_evidence",
        `起点要求“${p.title}”已有用户提供的证据，仍未做独立诊断`,
        "进入学习时核验是否满足该前置",
        { level: "review" },
      );
  }
  let min = 0,
    max = 0,
    complete = true;
  for (const step of selected) {
    const x = { stepId: step.id };
    if (!step.title || !step.action.trim() || !step.output.trim())
      add(
        "step_action",
        `步骤“${step.title || "未命名"}”的动作或提交物未写清`,
        "补充做什么与留下什么",
        x,
      );
    if (!step.goalIds.length)
      add(
        "step_goals",
        `步骤“${step.title}”没有关联目标`,
        "选择该步骤服务的目标",
        x,
      );
    if (
      step.purpose === "check" &&
      (!step.assessment.criteria.length ||
        step.assessment.criteria.some(
          (c) => !c.dimension.trim() || !c.description.trim(),
        ))
    )
      add(
        "assessment_missing",
        `检验“${step.title}”缺少评价维度`,
        "写出如何对照成果判断；不能只写点击完成",
        x,
      );
    const main = step.materials.filter((m) => m.role === "main");
    if (!main.length)
      add(
        "main_material",
        `步骤“${step.title}”没有主材料`,
        "选择实际使用的材料与位置",
        x,
      );
    for (const link of step.materials) {
      const level = link.role === "main" ? "blocking" : "review";
      for (const gap of materialGaps.get(link.materialId) || [])
        gaps.push({ ...gap, stepId: step.id, level });
      if (!link.locator.trim() || !link.purpose.trim())
        add(
          "material_mapping",
          `步骤“${step.title}”的材料定位或用途未写清`,
          "填写真实章节/段落；不虚构视频时间戳",
          { ...x, materialId: link.materialId, level },
        );
    }
    if (
      step.environment.status === "pending" ||
      (step.environment.status === "available" &&
        !step.environment.description.trim())
    )
      add(
        "environment_pending",
        `步骤“${step.title}”的运行环境未确定`,
        "说明已可用的环境；本页不会执行任意代码",
        x,
      );
    const e = step.estimate;
    if (e.min === null || e.max === null || e.min > e.max || !e.basis.trim()) {
      complete = false;
      add(
        "estimate_missing",
        `步骤“${step.title}”的时间范围或依据未完整`,
        "补充投入范围与估计依据",
        { ...x, level: "review" },
      );
    } else {
      min += e.min;
      max += e.max;
    }
  }
  const necessary = plan.relations.filter((e) => e.kind === "necessary"),
    next = new Map<string, string[]>();
  for (const e of necessary)
    next.set(e.from, [...(next.get(e.from) || []), e.to]);
  const visiting = new Set<string>(),
    done = new Set<string>();
  function cycle(id: string): boolean {
    if (visiting.has(id)) return true;
    if (done.has(id)) return false;
    visiting.add(id);
    if ((next.get(id) || []).some(cycle)) return true;
    visiting.delete(id);
    done.add(id);
    return false;
  }
  if (plan.steps.some((s) => cycle(s.id)))
    add(
      "necessary_cycle",
      "必要先修形成循环",
      "复核关系或把相互依赖内容合并为一个共同单元",
    );
  for (const e of plan.relations) {
    if (e.kind === "alternative") {
      const c = choiceByStep.get(e.from);
      if (!c || c !== choiceByStep.get(e.to))
        add(
          "alternative_group",
          "替代关系尚未配置明确的择一组",
          "建立替代组、选择条件和本版选择",
        );
    }
    if (!order.has(e.to)) continue;
    if (e.kind === "necessary" || e.kind === "recommended") {
      const level = e.kind === "necessary" ? "blocking" : "review";
      if (!order.has(e.from) || order.get(e.from)! >= order.get(e.to)!) {
        const evidence = e.priorEvidence;
        if (
          evidence?.locator.trim() &&
          (materialGaps.get(evidence.materialId)?.length ?? 1) === 0
        )
          add(
            "prerequisite_evidence",
            "此处以前置证据代替先完成前置步骤，尚未独立诊断",
            "核对证据适用范围；材料可回查不等于能力已认证",
            { stepId: e.to, materialId: evidence.materialId, level: "review" },
          );
        else
          add(
            "prerequisite_order",
            "前置步骤不在本次顺序中，或排在后面，且没有可回查的已有证据",
            "调整顺序或补充证据材料与定位，不自动替换整条路线",
            { stepId: e.to, level },
          );
      }
      if (!e.basis.trim() || e.verification !== "source_checked")
        add(
          "prerequisite_basis",
          "先修关系依据尚未核对",
          "补充可回查的来源依据；不能用相关性代替必要先修",
          { stepId: e.to, level },
        );
    }
  }
  return {
    readiness: gaps.some((g) => g.level === "blocking")
      ? "incomplete"
      : "structure_ready",
    maturity: "private_exploration",
    gaps,
    selectedStepIds: selected.map((s) => s.id),
    estimate: { min, max, complete },
  };
}
