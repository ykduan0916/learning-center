import { lessonLocation } from "../curriculum/catalog";
import { findKnowledgePointsForUnit } from "../learning-layer/knowledge-points";
import { getCuratedLessonRewrite } from "./curated-rewrites";

export type LessonArchetypeId =
  | "debugging_story"
  | "meeting_debrief"
  | "sentence_deconstruction"
  | "architecture_tradeoff"
  | "experiment_derivation";

export type LessonArchetypeGuide = {
  unitId: string;
  archetypeId: LessonArchetypeId;
  shapeLabel: string;
  lede: string;
  guessId: string;
  guessTag: string;
  guessQuestion: string;
  guessAnswerMarkdown: string;
  selfCheckItems: string[];
};

const ARCHETYPE_META_BY_DOMAIN: Record<
  string,
  { id: LessonArchetypeId; shapeLabel: string; hookPrefix: string }
> = {
  "software-databases": {
    id: "debugging_story",
    shapeLabel: "排错故事",
    hookPrefix: "生产排错视角：先锁死输出粒度与状态不变量，再排查哪一步静默放大了错误。",
  },
  "data-analysis": {
    id: "debugging_story",
    shapeLabel: "排错故事",
    hookPrefix: "数据核验视角：语法不报错不等于数字对，先核对表粒度、分母口径与分组边界。",
  },
  industrial: {
    id: "debugging_story",
    shapeLabel: "排错故事",
    hookPrefix: "现场工程排障视角：区分偶然波动与系统性失控，先定位瓶颈工序与互锁条件。",
  },
  "ai-agents": {
    id: "architecture_tradeoff",
    shapeLabel: "架构排错复盘",
    hookPrefix: "系统边界视角：切分确定性代码工作流与模型动态决策，守住上下文预算与 Schema 出口。",
  },
  ontology: {
    id: "architecture_tradeoff",
    shapeLabel: "架构排错复盘",
    hookPrefix: "语义建模视角：区分名称相同与实体相同，明确关系方向、定义域/值域与合并证据边界。",
  },
  research: {
    id: "architecture_tradeoff",
    shapeLabel: "架构排错复盘",
    hookPrefix: "研究设计视角：先明确可证伪假设与识别策略，排查混淆变量与替代解释。",
  },
  quantitative: {
    id: "experiment_derivation",
    shapeLabel: "回测与算例拆解",
    hookPrefix: "量化实证视角：锁死决策当时的可见信息集，扣除换手放大后的真实成本再看净收益。",
  },
  finance: {
    id: "experiment_derivation",
    shapeLabel: "回测与算例拆解",
    hookPrefix: "投研勾稽视角：核对分子现金流归属方与分母折现率口径，压测核心假设的敏感性反转点。",
  },
  economics: {
    id: "experiment_derivation",
    shapeLabel: "回测与算例拆解",
    hookPrefix: "激励与约束推演：看清边际成本、价格弹性与均衡条件变化对结论方向的反转。",
  },
  sales: {
    id: "meeting_debrief",
    shapeLabel: "会谈复盘",
    hookPrefix: "客户现场复盘：剥离礼貌表态与过去行为证据，画清发起人、使用方、守门人与审批人处境。",
  },
  marketing: {
    id: "meeting_debrief",
    shapeLabel: "会谈复盘",
    hookPrefix: "增长归因复盘：拆解漏斗流失的真实阻塞点，区分自然转化与增量贡献。",
  },
  "product-research": {
    id: "meeting_debrief",
    shapeLabel: "会谈复盘",
    hookPrefix: "用户访谈复盘：把“我觉得好”还原为“上周二在哪一步卡住、花了多少替代成本”。",
  },
  management: {
    id: "meeting_debrief",
    shapeLabel: "会谈复盘",
    hookPrefix: "协同决策复盘：对齐跨部门权责边界、领先/滞后指标与可核查的下一步承诺。",
  },
  communication: {
    id: "sentence_deconstruction",
    shapeLabel: "逐句拆解",
    hookPrefix: "论证结构拆解：逐句剥离可核查事实、归因解释与价值判断，显影未言明的隐含假设。",
  },
  humanities: {
    id: "sentence_deconstruction",
    shapeLabel: "逐句拆解",
    hookPrefix: "概念与命题拆解：区分必要条件与充分条件，用极端反例测试论证链条的脆弱连接点。",
  },
  law: {
    id: "sentence_deconstruction",
    shapeLabel: "逐句拆解",
    hookPrefix: "要件与条款拆解：逐项核对构成要件、举证责任与风险分配触发边界。",
  },
  creation: {
    id: "sentence_deconstruction",
    shapeLabel: "逐句拆解",
    hookPrefix: "结构与层次拆解：在约束条件下对焦视觉/叙事主次，对比改写前后的信息信噪比。",
  },
};

/**
 * D62 / M2-16 引擎三：全量 142 篇单元的五课型互动带学编译器。
 * - 对于已手写 6 篇深度精编改写的单元，直接由 `getCuratedLessonRewrite` 接管；
 * - 对于其余 136 篇课程单元（及内部核心单元），自动匹配所属领域的五课型（排错故事 / 会谈复盘 / 逐句拆解 / 架构排错复盘 / 回测与算例拆解），
 *   生成顶部课型导读横幅与交互式「先猜一下」折叠预测卡，同时 100% 保持原 `#chapter-1..8` 与 `<h2>` 标题不变。
 */
export function getEngineLessonArchetypeGuide(
  unitId: string,
): LessonArchetypeGuide | null {
  if (getCuratedLessonRewrite(unitId)) {
    return null;
  }

  const loc = lessonLocation(unitId);
  const kps = findKnowledgePointsForUnit(unitId);
  const primaryKp = kps[0];
  const domainId = loc?.course.domainId ?? "software-databases";
  const meta =
    ARCHETYPE_META_BY_DOMAIN[domainId] ??
    ARCHETYPE_META_BY_DOMAIN["software-databases"]!;

  const lessonTitle = loc?.lesson.title ?? primaryKp?.title ?? unitId;
  const courseQuestion =
    loc?.course.question ??
    primaryKp?.externalMaterials[0]?.guidedQuestion ??
    `在「${lessonTitle}」中，最关键的边界判断在哪里？`;
  const courseOutcome =
    loc?.lesson.expectedGoals?.[0] ??
    loc?.course.outcome ??
    primaryKp?.summary ??
    "先明确对象边界与核验标准，再对比正反例得出可复查结论。";
  const secondGoal =
    loc?.lesson.expectedGoals?.[1] ??
    primaryKp?.disambiguationNote ??
    `在边界反例与干扰条件下核验「${lessonTitle}」是否仍然成立。`;

  return {
    unitId,
    archetypeId: meta.id,
    shapeLabel: meta.shapeLabel,
    lede: `${meta.hookPrefix} 本节围绕《${loc?.course.title ?? lessonTitle}》展开：${courseOutcome}`,
    guessId: `engine-guess-${unitId}`,
    guessTag: "先猜一下",
    guessQuestion: `带着问题读正文：${courseQuestion} 如果跳过边界与前提核对直接套公式/模板，最容易在哪一步踩坑？`,
    guessAnswerMarkdown: `**核心判断基准**：\n1. **先立边界**：${courseOutcome}\n2. **再防反例**：${secondGoal}\n\n阅读下方正文时，请重点核对「正面示范」与「边界反例」两节的对比条件。`,
    selfCheckItems: [
      courseOutcome,
      secondGoal,
    ],
  };
}
