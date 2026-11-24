import { snapshotSchema, type LearningSnapshot } from "../learning/schema";
import { domainTitle } from "./domains";
import type { SourceDocument, TeachingDraft } from "./schema";
export function compileLesson(
  draft: TeachingDraft,
  doc: SourceDocument,
  lessonId: string,
  version: string,
  reviewed = false,
  documents: SourceDocument[] = [doc],
): LearningSnapshot {
  const sourceId = doc.sourceId,
    materialVersion = doc.bodyHash;
  const cite = (ids: string[]) =>
    ids
      .map((id) => {
        const source = documents.find(d => d.blocks.some(b => b.id === id));
        const block = source?.blocks.find((b) => b.id === id);
        if (!block) throw Error("REFERENCE_NOT_FOUND");
        const url = new URL(source!.url);
        if (block.locator.startsWith("#")) url.hash = block.locator.slice(1);
        return `[${block.heading || source!.title} / ${block.locator}](${url.href})`;
      })
      .filter((s, i, a) => a.indexOf(s) === i)
      .join("；");
  const sections = [...draft.sections, draft.example, draft.counterexample];
  const lesson = [
    `# ${draft.title}`,
    draft.summary,
    `## 学完能做什么\n\n${draft.goals.map((g) => `- ${g}`).join("\n")}`,
    ...sections.map(
      (s) => `## ${s.title}\n\n${s.body}\n\n依据：${cite(s.references)}`,
    ),
    `## 使用时注意\n\n${draft.limitations.map((l) => `- ${l}`).join("\n")}\n\n教学案例为虚构情境。内容${reviewed ? "已经编辑核对" : "当前为自动整理的待审核草稿"}，尚未领域专家审核。`,
  ].join("\n\n");
  const goals = draft.goals.map((statement, i) => ({
    id: `${lessonId}-goal-${i + 1}`,
    statement,
    evidence: "完成本节练习与变式，保留判断及其依据。",
  }));
  return snapshotSchema.parse({
    unit: {
      id: lessonId,
      version,
      title: draft.title,
      subtitle: draft.summary,
      domain: draft.domainIds.map(domainTitle).join(" / "),
      status: "internal-draft",
      author: reviewed
        ? "学习中心自动整理，维护者编辑核对"
        : "学习中心自动整理，待编辑核对",
      goals,
      prerequisites: draft.prerequisites.map((statement, i) => ({
        id: `${lessonId}-start-${i + 1}`,
        statement,
        checkPrompt: draft.baseline,
        ifUnknown: "先尝试起点问题，再按具体卡点补学；跳过不视为已掌握。",
      })),
      estimatedMinutes: {
        min: 20,
        max: 45,
        basis: "按阅读与练习量粗估，尚未真人试学验证。",
      },
      materials: documents.map(d=>({id:d.sourceId,version:d.bodyHash})),
      activities: [
        {
          id: `${lessonId}-practice`,
          version,
          type: "scenario-judgment",
          instructions: `${draft.practice.task}\n\n${draft.practice.inputs}`,
          hints: [
            { id: "practice-hint", text: draft.practice.hint, kind: "hint" },
            {
              id: "practice-reference",
              text: draft.practice.reference,
              kind: "reference",
            },
          ],
          evaluation: { id: `${lessonId}-rubric`, version },
        },
      ],
    },
    assessment: {
      id: `${lessonId}-rubric`,
      version,
      baselinePrompt: draft.baseline,
      transfer: {
        id: `${lessonId}-transfer`,
        version,
        prompt: draft.transfer.task,
        fields: [
          { id: "reasoning", label: "你的判断与依据", type: "text" },
          {
            id: "uncertainty",
            label: "适用边界与仍不确定的地方",
            type: "text",
          },
        ],
        reference: draft.transfer.reference,
        assistancePolicy: "查看示范后与独立作答分开记录。",
      },
      criteria: draft.criteria.map((c, i) => ({
        id: `criterion-${i + 1}`,
        label: c.label,
        anchors: c.levels.map((description, level) => ({ level, description })),
        remediation: c.remediation,
        goalIds: draft.criteria.length === goals.length ? [goals[i].id] : goals.map((g) => g.id),
      })),
      judgment:
        "开放判断采用分项自评，程序只检查输入完整；未进行自动掌握认证或专家评分。",
    },
    dataset: {
      id: `${lessonId}-scenario`,
      version,
      title: "本节合成教学情境",
      provenance: "本站整理的合成情境，不是真实公司数据或真实投资结果。",
      purpose: "检验解释、判断与迁移",
      grain: "一个练习情境",
      coverage: "仅覆盖本节给定条件",
      timeSemantics: "教学情境，无实时时点数据",
      limitations: draft.limitations,
      fields: [],
      files: [],
    },
    lesson,
    materials: documents.map(source => (
      {
        id: source.sourceId,
        version: source.bodyHash,
        title: source.title,
        author: new URL(source.url).hostname,
        url: source.url,
        locator: "各节末尾可查看对应出处",
        teachingUse: "用于核对本节的概念与方法",
        access: "公开网页",
        checkedAt: source.fetchedAt.slice(0, 10),
      }
    )),
    files: {},
    rulesVersion: "fixed-learning-v1",
  });
}
