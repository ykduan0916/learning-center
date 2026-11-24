import {
  curriculum,
  courseById,
  courseDomain,
  prerequisiteCourses,
  type Course,
} from "../curriculum/catalog";
import { readCoursePackage } from "../curriculum/content";
import { entryPlan, type CourseEntry } from "../curriculum/entry";
import { randomUUID, createHash } from "node:crypto";
import { cache } from "react";
import { entryCheckSchema } from "../curriculum/content";
import { lessonExcerpt } from "../learning/units";
import { lessonSections } from "../learning/lesson-sections";
import { loadLearningContent } from "../learning/content";
import type { LearningSnapshot, UnitId } from "../learning/schema";
import {
  emptyRoute,
  routePlanSchema,
  type RoutePlan,
  type RouteContext,
} from "../routes/schema";

export const pathTemplates = [
  {
    id: "ai-systems",
    title: "让知识与 Agent 有据可依",
    domain: "本体与 AI",
    question: "怎样让跨系统的数据和 Agent 判断靠得住？",
    outcome: "留下实体对齐规则与 Agent 任务边界表。",
    units: ["entity-identity", "agent-boundary"],
    keywords: ["本体", "实体", "agent", "智能体", "知识图谱", "ai", "人工智能"],
    reason:
      "先辨明对象与证据，再看这些证据如何进入 Agent 决策。是场景中的应用顺序，不是所有 Agent 的必要先修。",
    limit: "不覆盖完整本体语言、实体匹配算法或 Agent 框架开发。",
  },
  {
    id: "sql-analysis",
    title: "从 SQL 结果到可信分析",
    domain: "数据与分析",
    question: "查询能跑通，结果和性能都可信么？",
    outcome: "写出不会重复汇总的查询，并解释执行计划里的重复工作。",
    units: ["data-grain", "plan-cardinality"],
    keywords: ["sql", "数据", "分析", "数据库", "查询", "bi"],
    reason:
      "先检验结果的业务口径，再调查行数与重复执行；正确性与性能分别验证。会写 JOIN 是起点，后一个单元可按需要选择。",
    limit: "不覆盖完整 SQL 语法、数据库运维与生产调优。",
  },
  {
    id: "quant-research",
    title: "检验一个看起来很好的策略",
    domain: "量化与预测",
    question: "回测漂亮，是有效还是提前知道了答案？",
    outcome: "做出信息时点检查与成本敏感性分析。",
    units: ["point-in-time", "quant-cost"],
    keywords: ["量化", "回测", "预测", "策略", "时间序列"],
    reason:
      "先确认当时可得信息，再在固定教学模型中计算成本。共同排查研究里的两种偏差，不保证未来收益。",
    limit: "仅限合成教学数据，不连接券商或实盘。",
  },
  {
    id: "investment-research",
    title: "读懂估值背后的假设",
    domain: "金融与投资",
    question: "一张估值表，究竟在计算谁的价值？",
    outcome: "配对现金流与折现率，识别不能直接套公式的情形。",
    units: ["valuation-cashflow"],
    keywords: ["投资", "股票", "金融", "估值", "现金流", "财务"],
    reason:
      "先辨别价值对象，再通过例子、练习和反例检查口径；在一个边界清楚的问题内走完学习与检验。",
    limit: "不是完整投资课程，也不构成个股或交易建议。",
  },
  {
    id: "customer-discovery",
    title: "从客户说法到需求证据",
    domain: "销售与客户",
    question: "客户很感兴趣，就意味着值得推进吗？",
    outcome: "形成可核查的需求判断和下一轮访谈计划。",
    units: ["demand-evidence", "sales-discovery"],
    keywords: ["销售", "客户", "需求", "商务", "采购"],
    reason:
      "先区分诉求、证据与采购条件，再在多条冲突线索中作判断；练习保留不确定性和更新依据。",
    limit: "不承诺成交率，不覆盖整个销售流程。",
  },
  {
    id: "marketing-growth",
    title: "分清渠道贡献与真实增量",
    domain: "营销与增长",
    question: "ROI 最高的渠道，应该继续加预算吗？",
    outcome: "写出增量效果的判断依据与追加预算需要的证据。",
    units: ["marketing-incrementality"],
    keywords: ["营销", "增长", "投放", "渠道", "roi", "广告", "运营"],
    reason:
      "从归因与增量的区别出发，经具体案例到预算变式，避免用历史平均直接外推追加回报。",
    limit: "不包含可上线的营销模型或自动预算分配。",
  },
  {
    id: "user-research",
    title: "把功能愿望问成真实问题",
    domain: "产品与用户研究",
    question: "用户说想要一个功能，下一句怎么问？",
    outcome: "设计不诱导的访谈问题，分开陈述、观察和解释。",
    units: ["research-question"],
    keywords: ["产品", "用户", "访谈", "研究", "设计", "体验"],
    reason:
      "先回到真实经历，再检验观察与说法不一致的情境，形成一份可复用的访谈记录。",
    limit: "小样本访谈不自动代表全体用户。",
  },
  {
    id: "collaboration",
    title: "在不同立场之间找到方案",
    domain: "沟通与协作",
    question: "都说不能让步时，还有什么可以谈？",
    outcome: "区分立场、利益与约束，比较可执行的协作方案。",
    units: ["negotiation-interests"],
    keywords: ["沟通", "协作", "谈判", "管理", "项目", "合作"],
    reason:
      "先理解各方利益，再提出方案并用新约束检验；不把任何一方的口头立场当成全部事实。",
    limit: "不替代监管、合同或专业事项的核验。",
  },
] as const;
export type PathTemplateId = (typeof pathTemplates)[number]["id"];
export type Pathway = {
  id: string;
  title: string;
  domain: string;
  question: string;
  outcome: string;
  keywords: readonly string[];
  reason: string;
  limit: string;
  course?: Course;
  contentFingerprint?: string;
  prerequisites?: { id: string; title: string; lessons: Pathway["lessons"] }[];
  version: "1.0.0" | "1.1.0" | "2.0.0";
  lessons: {
    id: UnitId;
    version: string;
    entryCheck?: {
      question: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    };
    concepts?: string[];
    title: string;
    subtitle: string;
    preview: string;
    readingPreview: string;
    chapters: { id: string; title: string }[];
    outcomes: string[];
    startingPoint: string[];
    minutes: { min: number; max: number };
    sources: {
      title: string;
      url: string;
      locator: string;
      checkedAt: string;
      teachingUse: string;
    }[];
  }[];
};
export const readPathway = cache(async function readPathway(
  id: string,
): Promise<Pathway | null> {
  const course = courseById(id);
  if (course) {
    const lessons = await Promise.all(
      course.lessons.map(async (l) => {
        const pack = await readCoursePackage(l.id);
        if (!pack) throw Error(`COURSE_CONTENT_GAP:${l.id}`);
        const snapshot = await loadLearningContent(l.id);
        const current =
          snapshot.unit.version === pack.snapshot.unit.version
            ? null
            : (
                await (
                  await import("../db")
                ).pool.query(
                  `SELECT d.draft->'entryCheck' AS check,d.draft->'topics' AS topics FROM content_publications p JOIN content_teaching_drafts d ON d.id=p.id WHERE p.lesson_id=$1 AND p.active`,
                  [l.id],
                )
              ).rows[0];
        return {
          ...summarizeLesson(snapshot),
          entryCheck: current?.check
            ? entryCheckSchema.parse(current.check)
            : pack.entryCheck,
          concepts: (current?.topics ?? pack.concepts).filter(
            (concept: string) =>
              lessonSections(snapshot.lesson).chapters.some((c) =>
                `${c.title}\n${c.body}`.includes(concept),
              ),
          ),
        };
      }),
    );
    const prerequisites = await Promise.all(
      prerequisiteCourses(course).map(async (p) => {
        const path = await readPathway(p.id);
        return { id: p.id, title: path!.title, lessons: path!.lessons };
      }),
    );
    return {
      id: course.id,
      title: course.title,
      domain: courseDomain(course),
      question: course.question,
      outcome: course.outcome,
      keywords: [...new Set([course.topic, ...course.keywords])],
      version: "2.0.0",
      course,
      prerequisites,
      lessons,
      contentFingerprint: createHash("sha256")
        .update(
          JSON.stringify([
            course,
            [...prerequisites.flatMap((p) => p.lessons), ...lessons].map(
              (l) => [l.id, l.version, l.entryCheck],
            ),
          ]),
        )
        .digest("hex"),
      reason:
        "按概念基础、方法应用、复杂条件与迁移检验逐步展开；必要基础可以诊断后补学。",
      limit: [
        course.scopeLimit,
        "开放题采用评价锚点自评，内容经过编辑核对，专业审核与实际学习效果另行验证。",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }
  const t = pathTemplates.find((p) => p.id === id);
  if (!t) return null;
  const snapshots = await Promise.all(t.units.map(loadLearningContent));
  const { units: _, ...rest } = t;
  return {
    ...rest,
    version: "1.1.0",
    lessons: snapshots.map(summarizeLesson),
  };
});
export function summarizeLesson({
  unit: u,
  materials,
  lesson,
}: LearningSnapshot): Pathway["lessons"][number] {
  return {
    id: u.id,
    version: u.version,
    title: u.title,
    subtitle: u.subtitle,
    preview: lessonExcerpt(lesson, u.subtitle),
    readingPreview: lessonSections(lesson).intro.split(/\n\s*\n/)[0],
    chapters: lessonSections(lesson).chapters.map(({ id, title }) => ({
      id,
      title,
    })),
    outcomes: u.goals.map((g) => g.statement),
    startingPoint: u.prerequisites.map((p) => p.statement),
    minutes: { min: u.estimatedMinutes.min, max: u.estimatedMinutes.max },
    sources: materials.map(
      ({ title, url, locator, checkedAt, teachingUse }) => ({
        title,
        url,
        locator,
        checkedAt,
        teachingUse,
      }),
    ),
  };
}
export async function readPathways() {
  return Promise.all(
    curriculum.courses.map(async (c) => (await readPathway(c.id))!),
  );
}

export async function planFromPathway(
  id: string,
  routeId: string,
  goal: RouteContext["currentGoal"],
  entry?: CourseEntry,
): Promise<RoutePlan> {
  const path = await readPathway(id);
  if (!path) throw Error("UNKNOWN_PATH");
  const chosen = entry ?? { level: "foundation", answers: {} };
  const checks = Object.fromEntries(
    [
      ...(path.prerequisites?.flatMap((p) => p.lessons) ?? []),
      ...path.lessons,
    ].flatMap((l) => (l.entryCheck ? [[l.id, l.entryCheck]] : [])),
  );
  const selection = path.course ? entryPlan(path.course, chosen, checks) : null;
  const plan: RoutePlan = {
    ...emptyRoute(routeId),
    title: path.title,
    topic: path.domain,
    outcome: path.outcome,
    goalBinding: goal,
    startingPoint:
      path.lessons.flatMap((u) => u.startingPoint).join("\n") +
      "\n起点尚未诊断；进入每节先写自己的判断，不把职业或跳过视为能力证明。",
    orderingBasis: path.reason,
    materialsBasis:
      "主材料为站内原创讲解、合成案例与任务，引用来源章节可回查；不是已审核的完整专业课程。" +
      path.limit,
    guidance: {
      templateId: path.id,
      templateVersion: path.version,
      ...(selection
        ? {
            entry: chosen,
            skippedLessonIds: selection.skipped,
            contentFingerprint: path.contentFingerprint,
          }
        : {}),
    },
    revisionReason: "从公开专题确认的首版学习计划。",
  };
  for (const unit of await Promise.all(
    (selection ? selection.included : path.lessons.map((u) => u.id)).map(
      loadLearningContent,
    ),
  ))
    addUnit(plan, unit);
  if (selection) {
    plan.startingPoint = `本主题起点：${chosen.level}。${selection.needsReview.length}节基础安排复核，${selection.skipped.length}节依据本次短诊断暂时跳过；不代表掌握。`;
    plan.revisionReason = "按课程模块、主题起点和短诊断确认的学习计划。";
  }
  for (let i = 1; i < plan.steps.length; i++)
    plan.relations.push({
      id: randomUUID(),
      from: plan.steps[i - 1].id,
      to: plan.steps[i].id,
      kind: "recommended",
      basis:
        path.reason +
        " 本节先理解，再练习与迁移；为本项目教学编排，尚未领域审核。",
      verification: "unverified",
    });
  return routePlanSchema.parse(plan);
}
function addUnit(plan: RoutePlan, s: LearningSnapshot) {
  const stageId = randomUUID(),
    goalIds = s.unit.goals.map(() => randomUUID()),
    materialId = randomUUID();
  plan.stages.push({
    id: stageId,
    title: s.unit.title,
    outcome: s.unit.goals
      .map((g) => g.statement)
      .join("；")
      .slice(0, 2000),
  });
  plan.goals.push(
    ...s.unit.goals.map((g, i) => ({
      id: goalIds[i],
      title: g.statement.slice(0, 200),
      required: true,
    })),
  );
  plan.materials.push({
    id: materialId,
    title: s.unit.title,
    author: s.unit.author,
    language: "中文",
    cost: "站内试学",
    equipment: "当前网页；量化代码实验为可选",
    source: {
      type: "external",
      url: `http://127.0.0.1:3210/learn/topics/${s.unit.id}`,
      version: s.unit.version,
      checkedAt: new Date().toISOString(),
      content: "full",
      access: "available",
      constraintsMet: true,
    },
  });
  for (const purpose of ["learn", "check"] as const) {
    const learning = purpose === "learn";
    plan.steps.push({
      id: randomUUID(),
      stageId,
      title: learning ? `理解：${s.unit.title}` : "练习、换个情境并留下成果",
      included: true,
      purpose,
      activity: learning ? "reading" : "scenario",
      goalIds,
      materials: [
        {
          materialId,
          role: "main",
          locator: learning ? "起点与讲解" : "练习、换个情境与留下成果",
          purpose: learning
            ? "建立概念并看具体例子"
            : "保存原答，对照评价锚点，保留提示与不确定性",
        },
      ],
      action: learning ? s.unit.subtitle : s.unit.activities[0].instructions,
      output: learning
        ? "记录起点想法，读讲解并解释关键区别。"
        : s.unit.goals[0].evidence,
      assessment: {
        method: "self",
        criteria: s.assessment.criteria.map((c) => ({
          id: randomUUID(),
          dimension: c.label,
          description: c.anchors
            .map((a) => `${a.level}：${a.description}`)
            .join("；")
            .slice(0, 1000),
        })),
      },
      environment: {
        status: "available",
        description:
          "站内可阅读、作答、自评和保存；新增开放题不执行代码、不自动评分。",
      },
      estimate: {
        min: learning ? 10 : 15,
        max: learning ? 20 : Math.max(25, s.unit.estimatedMinutes.max - 20),
        basis: "教学设计估计，可分次；实际时长待试学。",
      },
      learningTarget: {
        unitId: s.unit.id,
        unitVersion: s.unit.version,
        stage: learning ? "start" : "practice",
      },
    });
  }
}
