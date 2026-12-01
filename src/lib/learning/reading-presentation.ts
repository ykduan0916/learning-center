import reviewedNotes from "../../../content/lesson-display-notes.json";
import { lessonSections } from "./lesson-sections";
import type { LearningSnapshot } from "./schema";

export type ReadingNote = {
  kind: "scope" | "source";
  label: string;
  text: string;
};
const notes = new Map(reviewedNotes.map((n) => [n.original, n]));
/** Exact text matches only: historical/new unreviewed wording must remain visible. */
export function readingNote(original: string): ReadingNote {
  const n = notes.get(original);
  return n
    ? { kind: n.kind as ReadingNote["kind"], label: n.label, text: n.text }
    : { kind: "scope", label: "使用时注意", text: original };
}
export function humanizeCourseProse(text: string, isCourseLesson: boolean) {
  if (!isCourseLesson) return text;
  return text
    .replace(/以下合成记录。题设规定：/g, "来看一个具体场景：")
    .replace(/以下为合成情境。题设规定：/g, "来看一个具体场景：")
    .replace(/在这套合成数据中/g, "在这组数据中")
    .replace(/在这份合成材料中/g, "在这份材料中")
    .replace(/本合成案例/g, "本案例");
}

export function humanizeCourseHeading(title: string, isCourseLesson: boolean) {
  if (!isCourseLesson) return title;
  return title
    .replace(/^合成案例：/, "场景推演：")
    .replace(/^合成例：/, "场景推演：")
    .replace(/^合成推演：/, "场景推演：")
    .replace(/^反例：/, "边界反例：");
}

export type BridgeCardMeta = {
  kind: "fast" | "prereq" | "optional";
  badge: string;
  hint: string;
  cleanTitle: string;
};

export function parseBridgeChapter(title: string): BridgeCardMeta | null {
  const fast = title.match(/^【10\s*分钟速通卡】\s*(.+)$/);
  if (fast) {
    return {
      kind: "fast",
      badge: "10 分钟速通卡",
      hint: "熟悉可跳过 · 点击展开",
      cleanTitle: fast[1].trim(),
    };
  }
  const prereq = title.match(/^【前置速通卡】\s*(.+)$/);
  if (prereq) {
    return {
      kind: "prereq",
      badge: "前置速通卡",
      hint: "按需补齐 · 点击展开",
      cleanTitle: prereq[1].trim(),
    };
  }
  const optional = title.match(/^【可选深读】\s*(.+)$/);
  if (optional) {
    return {
      kind: "optional",
      badge: "可选深读",
      hint: "进阶拓展 · 点击展开",
      cleanTitle: optional[1].trim(),
    };
  }
  return null;
}

export function readingSections(source: string, unitId: string) {
  const parsed = lessonSections(source);
  const isCourseLesson = unitId.startsWith("public-course-");
  return {
    ...parsed,
    intro: humanizeCourseProse(parsed.intro, isCourseLesson),
    chapters: parsed.chapters.map((chapter) => {
      const isGenerated = unitId.startsWith("public-");
      const scope =
        isGenerated &&
        ["适用范围与仍需核查", "使用时注意"].includes(chapter.title);
      const citation = isGenerated
        ? chapter.body.match(/\n\n依据：(\[[\s\S]+)$/)
        : null;
      // No snapshot changes. Original anchors and source URLs stay stable.
      const rawBody = citation
        ? chapter.body.slice(0, citation.index)
        : chapter.body;
      const body = humanizeCourseProse(rawBody, isCourseLesson);
      const legacyFooter = /\n\n本站根据实际取得的公开段落组织讲解。[\s\S]*$/;
      const scopeBody = rawBody
        .replace(legacyFooter, "")
        .replace(/\n\n教学案例为虚构情境。[\s\S]*$/, "");
      const bulletLines = scopeBody.split("\n").filter((l) => l.trim());
      // Only the compiler's known list shape is reformatted. Unrecognized content is rendered intact.
      const scopeNotes =
        scope &&
        bulletLines.length > 0 &&
        bulletLines.every((l) => l.startsWith("- "))
          ? bulletLines.map((l) => readingNote(l.slice(2)))
          : null;
      return {
        ...chapter,
        title: scopeNotes ? "使用时注意" : chapter.title,
        body,
        citation:
          citation?.[1].replace(/\/ 结构块 (\d+)/g, "· 第 $1 段") || null,
        scopeNotes,
      };
    }),
  };
}
export function materialPresentation(
  material: Pick<
    LearningSnapshot["materials"][number],
    "locator" | "teachingUse" | "access"
  >,
) {
  return {
    locator: [
      "实际获取正文的结构块，段落定位见讲解",
      "各节末尾可查看对应出处",
    ].includes(material.locator)
      ? ""
      : material.locator,
    use:
      material.teachingUse === "解释与任务的依据，未取得的部分不视为已覆盖"
        ? "用于核对本节的概念与方法；具体出处见各节末尾。"
        : material.teachingUse,
    access:
      material.access === "公开页面；来源图像等缺口保留"
        ? "公开网页"
        : material.access,
  };
}
