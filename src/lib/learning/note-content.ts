// Pure formatter: no DB, model, file, network or wall-clock dependencies.
import { ProfileError } from "../errors";
import { nodeSchema, type NodeData } from "../knowledge/schema";
import {
  stageNames,
  stages,
  type LearningDetail,
  type Calculation,
} from "./schema";
import type { LearningNoteCommand } from "./note-schema";

function literal(value: string, language = "text") {
  const fence = "`".repeat(
    Math.max(3, ...Array.from(value.matchAll(/`+/g), (m) => m[0].length + 1)),
  );
  return `${fence}${language}\n${value}\n${fence}`;
}
function text(value: string) {
  return value.replace(/[\\`*_{}[\]<>#+.!|$]/g, "\\$&").replaceAll("\n", " ");
}
function calculation(value: Calculation) {
  return `固定计算规则：${text(value.rulesVersion)}\n\n${literal(JSON.stringify(value, null, 2), "json")}`;
}
export function buildLearningNote(
  d: LearningDetail,
  c: LearningNoteCommand,
  baseURL: string,
): NodeData {
  const origin = new URL(baseURL).origin;
  if (!/^https?:\/\//.test(origin))
    throw new Error("Invalid application origin");
  const url = `${origin}/learn/session/${d.id}#outcome`;
  const blocks = [
    `# ${text(c.title)}`,
    "由你选择的已保存成果整理为独立笔记。可以继续编辑；修改不会回写原作答。内容仍为内部试学记录，不认证掌握。",
    `来源：[${text(d.title)}](${url})`,
  ];
  const sources: NodeData["sources"] = [];
  for (const item of c.items) {
    let title = "",
      at = "",
      body = "";
    if (item.kind === "submission") {
      const s = d.submissionsList.find((x) => x.id === item.id);
      if (!s)
        throw new ProfileError(
          404,
          "SOURCE_NOT_FOUND",
          "所选原答不存在或不属于这次学习，未创建笔记。",
        );
      title = `${stageNames[stages.indexOf(s.stage)]}原答`;
      at = s.createdAt;
      const fields =
        s.stage === "start"
          ? [{ id: "baseline" as const, label: "起点判断" }]
          : s.stage === "practice"
            ? [
                { id: "prediction" as const, label: "原先预测" },
                { id: "interpretation" as const, label: "判断解释" },
              ]
            : d.content.assessment.transfer.fields;
      const answers = fields
        .filter((f) => s.draft.answers[f.id])
        .map(
          (f) => `### ${text(f.label)}\n\n${literal(s.draft.answers[f.id]!)}`,
        );
      if (s.stage === "practice" && s.draft.selectedEvidence.length)
        answers.push(
          `选择的证据：${s.draft.selectedEvidence.map(text).join("、")}`,
        );
      if (s.calculation) answers.push(calculation(s.calculation));
      const checkText = s.numericChecks.length
        ? `固定数值核对：${s.numericChecks.filter((n) => n.correct).length}/${s.numericChecks.length}项相符。`
        : "本项没有自动数值核对。";
      answers.push(
        `${checkText} 文字解释未人工评议。提交时已记录${s.assistance.helpIds.length}类提示/示范，外部帮助${s.assistance.externalHelp ? "自报使用" : "未自报使用"}；此前同阶段作答${s.assistance.previousSubmissions}次。${s.assistance.tutorUses?.length ? `提交前同单元已有${s.assistance.tutorUses.length}次AI辅导，其中完整示范${s.assistance.tutorUses.filter((t) => t.intent === "demonstrate").length}次。` : ""}以上不认证独立掌握。`,
      );
      body = answers.join("\n\n");
    } else if (item.kind === "calculation") {
      const r = d.runs.find((x) => x.id === item.id);
      if (!r)
        throw new ProfileError(
          404,
          "SOURCE_NOT_FOUND",
          "所选计算不存在或不属于这次学习，未创建笔记。",
        );
      title = "固定参数计算";
      at = r.createdAt;
      body = calculation(r.result);
    } else {
      const r = d.codeRuns.find((x) => x.id === item.id);
      if (!r)
        throw new ProfileError(
          404,
          "SOURCE_NOT_FOUND",
          "所选代码运行不存在或不属于这次学习，未创建笔记。",
        );
      title = `${r.report.language.toUpperCase()}运行记录`;
      at = r.createdAt;
      const status = {
        completed: "已结束",
        failed: "运行失败",
        stopped: "已停止",
        timed_out: "达到时限",
      }[r.report.status];
      body = [
        "来源为浏览器报告（client_reported），服务器未执行或验证这段代码。",
        `状态：${status}。环境：${text(r.report.environmentId)}。`,
        `数据：${text(r.dataset.id)} / ${text(r.dataset.version)}；数据摘要：${r.dataset.sha256}；代码摘要：${r.codeHash}。`,
        "### 代码",
        literal(r.report.code, r.report.language),
        ...(r.report.output
          ? [
              "### 已保存输出",
              literal(
                r.report.output.kind === "text"
                  ? r.report.output.text
                  : JSON.stringify(r.report.output, null, 2),
                r.report.output.kind === "text" ? "text" : "json",
              ),
              r.report.output.truncated
                ? "原运行已标记输出截断，以上不是完整输出。"
                : "原运行未标记输出截断。",
            ]
          : []),
        ...(r.report.message
          ? ["### 运行说明", literal(r.report.message)]
          : []),
      ].join("\n\n");
    }
    blocks.push(
      `## ${title}\n\n记录ID：${item.id}；保存时间（UTC）：${at}\n\n${body}`,
    );
    sources.push({
      id: item.sourceId,
      title: `${title} · ${d.title}`.slice(0, 160),
      url: `${origin}/learn/session/${d.id}?evidence=${encodeURIComponent(`${item.kind}:${item.id}`)}#outcome`,
      locator: `${item.kind}:${item.id}；单元${d.unitVersion}；快照${d.snapshotHash}`,
      purpose: `独立副本的学习来源。记录保存于${at}；数据${d.content.dataset.version}，评价${d.content.assessment.version}。原记录归档后仍可回查；编辑笔记不改原答。`,
    });
  }
  blocks.push(
    "## 来源与版本",
    `单元 ${text(d.unitId)} / ${text(d.unitVersion)}；数据 ${text(d.content.dataset.id)} / ${text(d.content.dataset.version)}；评价 ${text(d.content.assessment.id)} / ${text(d.content.assessment.version)}。`,
    `内容快照摘要：${d.snapshotHash}`,
  );
  const body = blocks.join("\n\n");
  if (body.length > 50000)
    throw new ProfileError(
      413,
      "NOTE_TOO_LARGE",
      "所选内容超过单篇笔记5万字符上限，请减少选择；没有截断或保存。可在原记录下载完整成果。",
    );
  return nodeSchema.parse({
    id: c.nodeId,
    domainId: c.domainId,
    title: c.title,
    summary:
      "从已保存学习成果整理的独立笔记；保留原记录和版本，内容可继续编辑。",
    note: { id: c.noteId, format: "markdown-math", formatVersion: 1, body },
    sources,
  });
}
