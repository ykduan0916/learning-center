import { z } from "zod";
import raw from "../../../content/curriculum/v1/lesson-links.json" with { type: "json" };

/**
 * D87 / M2-35 第 3 层：课程内容跨单元关联推荐（教学编排上的阅读推荐，不是知识本体断言）。
 * - application：有方向（from 的方法在 to 中被应用），两侧都会显示；
 * - contrast：不分方向（同一问题的另一种视角），两侧都会显示。
 * 界面不显示 kind 与 evidence；evidence 只供编写与审核时核对原文。
 */
export const lessonLinkKinds = ["application", "contrast"] as const;
const lessonId = z.string().regex(/^public-course-[a-z0-9-]+$/);
const sectionTitle = z.string().min(1).optional();
export const lessonLinkSchema = z
  .object({
    from: lessonId,
    fromSection: sectionTitle,
    to: lessonId,
    toSection: sectionTitle,
    kind: z.enum(lessonLinkKinds),
    evidence: z.object({ from: z.string().min(1), to: z.string().min(1) }).strict(),
  })
  .strict();
export const lessonLinksFileSchema = z
  .object({
    version: z.string(),
    status: z.literal("teaching-suggestion-unreviewed").or(z.literal("teaching-suggestion-spot-checked")),
    links: z.array(lessonLinkSchema),
  })
  .strict();
export type LessonLink = z.infer<typeof lessonLinkSchema>;
export const lessonLinksFile = lessonLinksFileSchema.parse(raw);
export const lessonLinks: readonly LessonLink[] = lessonLinksFile.links;

/** 不是知识点的固定小节：既不能作为推荐起点，也不能作为推荐终点。 */
export const NON_KNOWLEDGE_SECTIONS = new Set(["学完能做什么", "使用时注意", "适用范围与仍需核查"]);
export const MAX_LINKS_PER_SECTION = 2;
export const MAX_OUTBOUND_LINKS_PER_LESSON = 4;
const EVIDENCE_MIN = 8;
const EVIDENCE_MAX = 160;

/** 摘句比对时忽略空白与 Markdown 强调符号，避免因排版差异误判。 */
export const normalizeQuote = (s: string) => s.replace(/[\s*`_]/g, "");

export type LinkCourse = {
  id: string;
  domainId: string;
  prerequisiteCourseIds: string[];
  lessons: { id: string }[];
};
export type LinkLessonSection = { title: string; body: string };
export type LinkValidationContext = {
  courses: readonly LinkCourse[];
  /** 返回课节的二级小节（原文标题与正文）；课节教材缺失时返回 null。 */
  sections: (lessonId: string) => readonly LinkLessonSection[] | null;
  /** 只允许这些领域参与第 3 层（首期为一二级 11 个领域）。 */
  allowedDomains: ReadonlySet<string>;
  /** 精编叙事版课节默认不渲染原文小节锚点，终点不能指定小节。 */
  isCurated?: (lessonId: string) => boolean;
};

/** 课程先修链闭包：祖先与后代课程都属于第 2 层，第 3 层不得重复。 */
export function coursePrerequisiteChain(courses: readonly LinkCourse[]) {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const ancestorsCache = new Map<string, Set<string>>();
  const ancestors = (id: string): Set<string> => {
    const cached = ancestorsCache.get(id);
    if (cached) return cached;
    const result = new Set<string>();
    ancestorsCache.set(id, result);
    for (const p of byId.get(id)?.prerequisiteCourseIds ?? []) {
      if (!byId.has(p)) continue;
      result.add(p);
      for (const a of ancestors(p)) result.add(a);
    }
    return result;
  };
  const sameChain = (a: string, b: string) => ancestors(a).has(b) || ancestors(b).has(a);
  return { ancestors, sameChain };
}

/** 纯函数校验：返回全部问题（空数组代表通过），便于测试列出具体是哪几条。 */
export function validateLessonLinks(links: readonly LessonLink[], ctx: LinkValidationContext): string[] {
  const errors: string[] = [];
  const lessonCourse = new Map<string, LinkCourse>();
  for (const c of ctx.courses) for (const l of c.lessons) lessonCourse.set(l.id, c);
  const { sameChain } = coursePrerequisiteChain(ctx.courses);
  const pairs = new Set<string>();
  const perSection = new Map<string, number>();
  const perLesson = new Map<string, number>();
  const findSection = (lesson: string, title: string) => ctx.sections(lesson)?.find((s) => s.title === title);
  const quoteIn = (lesson: string, section: string | undefined, quote: string) => {
    const q = normalizeQuote(quote);
    if (q.length < EVIDENCE_MIN || q.length > EVIDENCE_MAX) return false;
    const secs = ctx.sections(lesson) ?? [];
    const text = section ? (findSection(lesson, section)?.body ?? "") : secs.map((s) => `${s.title}\n${s.body}`).join("\n");
    return normalizeQuote(text).includes(q);
  };
  links.forEach((link, i) => {
    const at = `#${i} ${link.from}${link.fromSection ? `「${link.fromSection}」` : ""} → ${link.to}${link.toSection ? `「${link.toSection}」` : ""}`;
    const fail = (msg: string) => errors.push(`${at}: ${msg}`);
    const fromCourse = lessonCourse.get(link.from),
      toCourse = lessonCourse.get(link.to);
    if (!fromCourse) return fail("起点课节不存在");
    if (!toCourse) return fail("终点课节不存在");
    if (!ctx.allowedDomains.has(fromCourse.domainId) || !ctx.allowedDomains.has(toCourse.domainId))
      fail("只允许在一二级领域之间建立推荐");
    if (link.from === link.to) fail("不能推荐到自己");
    if (fromCourse.id === toCourse.id) fail("同一门课内由「上一节 / 下一节」承担，不写推荐");
    else if (sameChain(fromCourse.id, toCourse.id)) fail("两门课在同一条先修链上，由「先修进阶」承担，不写推荐");
    for (const [lesson, title, side] of [
      [link.from, link.fromSection, "起点"],
      [link.to, link.toSection, "终点"],
    ] as const) {
      if (!ctx.sections(lesson)) {
        fail(`${side}课节教材缺失`);
        continue;
      }
      if (title === undefined) continue;
      if (NON_KNOWLEDGE_SECTIONS.has(title)) fail(`${side}小节「${title}」不是知识点小节`);
      else if (!findSection(lesson, title)) fail(`${side}小节标题与教材原文不一致`);
    }
    if (link.toSection && ctx.isCurated?.(link.to)) fail("终点是精编叙事版课节，不能指定小节");
    if (!quoteIn(link.from, link.fromSection, link.evidence.from)) fail("起点摘句不在对应原文中（或长度不在 8–160 字）");
    if (!quoteIn(link.to, link.toSection, link.evidence.to)) fail("终点摘句不在对应原文中（或长度不在 8–160 字）");
    const pair = [link.from, link.to].sort().join("|");
    if (pairs.has(pair)) fail("同一对课节只保留一条推荐");
    pairs.add(pair);
    if (link.fromSection) {
      const key = `${link.from}|${link.fromSection}`;
      perSection.set(key, (perSection.get(key) ?? 0) + 1);
      if (perSection.get(key)! > MAX_LINKS_PER_SECTION) fail(`同一小节最多 ${MAX_LINKS_PER_SECTION} 条推荐`);
    }
    perLesson.set(link.from, (perLesson.get(link.from) ?? 0) + 1);
    if (perLesson.get(link.from)! > MAX_OUTBOUND_LINKS_PER_LESSON)
      fail(`同一节最多 ${MAX_OUTBOUND_LINKS_PER_LESSON} 条向外推荐`);
  });
  return errors;
}

/** 覆盖率报告：出 / 入推荐计数、跨领域占比、领域连通度与无推荐课节。 */
export function lessonLinkCoverage(links: readonly LessonLink[], courses: readonly LinkCourse[], allowedDomains: ReadonlySet<string>) {
  const lessonDomain = new Map<string, string>();
  for (const c of courses) if (allowedDomains.has(c.domainId)) for (const l of c.lessons) lessonDomain.set(l.id, c.domainId);
  const touched = new Set<string>();
  const domainPeers = new Map<string, Set<string>>();
  let cross = 0;
  for (const l of links) {
    touched.add(l.from);
    touched.add(l.to);
    const a = lessonDomain.get(l.from),
      b = lessonDomain.get(l.to);
    if (!a || !b) continue;
    if (a !== b) {
      cross++;
      (domainPeers.get(a) ?? domainPeers.set(a, new Set()).get(a)!).add(b);
      (domainPeers.get(b) ?? domainPeers.set(b, new Set()).get(b)!).add(a);
    }
  }
  const lessons = [...lessonDomain.keys()];
  return {
    links: links.length,
    lessons: lessons.length,
    coveredLessons: lessons.filter((id) => touched.has(id)).length,
    uncoveredLessons: lessons.filter((id) => !touched.has(id)),
    crossDomainShare: links.length ? cross / links.length : 0,
    domainPeers: Object.fromEntries([...allowedDomains].map((d) => [d, [...(domainPeers.get(d) ?? [])].sort()])),
  };
}
