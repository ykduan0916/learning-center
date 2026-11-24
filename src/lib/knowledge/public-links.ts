import rawRegistry from "../../../content/sources/registry.json" with { type: "json" };
import { curriculum, courseDomain } from "../curriculum/catalog";
import {
  KNOWLEDGE_POINTS,
  findKnowledgePointByIdOrAlias,
  matchKnowledgePointByConceptTitle,
} from "../learning-layer/knowledge-points";
import type { NodeData, NodeSummary } from "./schema";

export type SourceRole = "primary" | "supplement" | "alternative" | "practice";
export type SourceAccess =
  | "full_text"
  | "summary_only"
  | "restricted"
  | "broken";

export const SOURCE_ROLE_LABELS: Record<SourceRole, string> = {
  primary: "主材料",
  supplement: "补充资料",
  alternative: "替代讲法",
  practice: "练习依据",
};

export const SOURCE_ACCESS_LABELS: Record<SourceAccess, string> = {
  full_text: "公开全文",
  summary_only: "仅摘要或目录线索",
  restricted: "需登录或付费",
  broken: "链接已失效",
};

const ROLE_BY_LABEL = new Map<string, SourceRole>(
  Object.entries(SOURCE_ROLE_LABELS).map(([k, v]) => [v, k as SourceRole]),
);
const ACCESS_BY_LABEL = new Map<string, SourceAccess>(
  Object.entries(SOURCE_ACCESS_LABELS).map(([k, v]) => [v, k as SourceAccess]),
);

export type ParsedSourceMeta = {
  role: SourceRole;
  roleLabel: string;
  access: SourceAccess;
  accessLabel: string;
  version: string;
  cleanLocator: string;
  hasCustomMeta: boolean;
};

const META_PREFIX_RE =
  /^【(主材料|补充资料|替代讲法|练习依据)·(公开全文|仅摘要或目录线索|需登录或付费|链接已失效)(?:·([^】]{1,40}))?】(.*)$/;

export function parseSourceLocator(rawLocator: string): ParsedSourceMeta {
  const trimmed = (rawLocator ?? "").trim();
  const match = trimmed.match(META_PREFIX_RE);
  if (!match) {
    return {
      role: "supplement",
      roleLabel: SOURCE_ROLE_LABELS.supplement,
      access: "full_text",
      accessLabel: SOURCE_ACCESS_LABELS.full_text,
      version: "",
      cleanLocator: trimmed,
      hasCustomMeta: false,
    };
  }
  const role = ROLE_BY_LABEL.get(match[1]!) ?? "supplement";
  const access = ACCESS_BY_LABEL.get(match[2]!) ?? "full_text";
  const version = (match[3] ?? "").trim();
  const cleanLocator = (match[4] ?? "").trim();
  return {
    role,
    roleLabel: SOURCE_ROLE_LABELS[role],
    access,
    accessLabel: SOURCE_ACCESS_LABELS[access],
    version,
    cleanLocator,
    hasCustomMeta:
      role !== "supplement" || access !== "full_text" || version.length > 0,
  };
}

export function formatSourceLocator(input: {
  role?: SourceRole;
  access?: SourceAccess;
  version?: string;
  locator?: string;
}): string {
  const role = input.role ?? "supplement";
  const access = input.access ?? "full_text";
  const version = (input.version ?? "")
    .trim()
    .replace(/[【】·|]/g, " ")
    .slice(0, 32);
  const cleanLocator = (input.locator ?? "").trim();
  if (role === "supplement" && access === "full_text" && !version) {
    return cleanLocator.slice(0, 200);
  }
  const prefix = `【${SOURCE_ROLE_LABELS[role]}·${SOURCE_ACCESS_LABELS[access]}${version ? `·${version}` : ""}】`;
  return `${prefix}${cleanLocator}`.slice(0, 200);
}

export type PublicLinkRole =
  | "understanding"
  | "supplement"
  | "counterexample"
  | "practice_outcome";

export const PUBLIC_LINK_ROLE_LABELS: Record<PublicLinkRole, string> = {
  understanding: "我的理解",
  supplement: "补充笔记",
  counterexample: "边界反例",
  practice_outcome: "实操与练习成果",
};

export type PublicCourseLink = {
  sourceId?: string;
  unitId: string;
  unitTitle: string;
  courseId?: string;
  courseTitle: string;
  domainTitle: string;
  kpId?: string;
  kpTitle?: string;
  role: PublicLinkRole;
  roleLabel: string;
  note: string;
  isOriginLesson?: boolean;
};

const PUBLIC_LINK_PREFIX = "【公共关联:";
const PUBLIC_LINK_RE =
  /^【公共关联:(understanding|supplement|counterexample|practice_outcome)\|([a-z0-9-]+)\|([a-z0-9:-]*)】$/;

export function isPublicLinkLocator(locator: string): boolean {
  return (locator ?? "").trim().startsWith(PUBLIC_LINK_PREFIX);
}

export function formatPublicLinkLocator(input: {
  role: PublicLinkRole;
  unitId: string;
  kpId?: string;
}): string {
  return `【公共关联:${input.role}|${input.unitId}|${input.kpId ?? ""}】`.slice(
    0,
    200,
  );
}

export function buildPublicLinkSourceUrl(unitId: string): string {
  return `https://learning-center.local/learn/topics/${encodeURIComponent(unitId)}`;
}

export type PublicTargetCatalogItem = {
  unitId: string;
  unitTitle: string;
  courseId: string;
  courseTitle: string;
  domainId: string;
  domainTitle: string;
  concepts: string[];
  searchTerms: string[];
  courseKeywords: string[];
  expectedGoals: string[];
  kpId?: string;
  kpTitle?: string;
  materialUrls: { url: string; normUrl: string; title: string }[];
  searchTokens: string[];
};

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "spm",
  "from",
  "ref",
]);

export function normalizeSourceUrl(rawUrl: string): string {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    const keptParams: string[] = [];
    parsed.searchParams.forEach((val, key) => {
      const k = key.toLowerCase();
      if (!TRACKING_PARAMS.has(k)) {
        keptParams.push(`${encodeURIComponent(k)}=${encodeURIComponent(val)}`);
      }
    });
    keptParams.sort();
    const query = keptParams.length ? `?${keptParams.join("&")}` : "";
    return `${parsed.protocol.toLowerCase()}//${host}${pathname}${query}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }
}

let cachedCatalogItems: PublicTargetCatalogItem[] | null = null;
let cachedByUnitId: Map<string, PublicTargetCatalogItem> | null = null;
let cachedByNormUrl: Map<
  string,
  { item: PublicTargetCatalogItem; materialTitle: string }[]
> | null = null;

function ensurePublicCatalogIndex() {
  if (cachedCatalogItems && cachedByUnitId && cachedByNormUrl) {
    return {
      items: cachedCatalogItems,
      byUnitId: cachedByUnitId,
      byNormUrl: cachedByNormUrl,
    };
  }
  const registryById = new Map<string, { title: string; url: string }>();
  for (const entry of rawRegistry as {
    id: string;
    title: string;
    url: string;
  }[]) {
    registryById.set(entry.id, { title: entry.title, url: entry.url });
  }

  const items: PublicTargetCatalogItem[] = [];
  const byUnitId = new Map<string, PublicTargetCatalogItem>();
  const byNormUrl = new Map<
    string,
    { item: PublicTargetCatalogItem; materialTitle: string }[]
  >();

  const registerItem = (item: PublicTargetCatalogItem) => {
    items.push(item);
    byUnitId.set(item.unitId, item);
    for (const mat of item.materialUrls) {
      if (!mat.normUrl) continue;
      const list = byNormUrl.get(mat.normUrl) ?? [];
      if (!list.some((x) => x.item.unitId === item.unitId)) {
        list.push({ item, materialTitle: mat.title });
        byNormUrl.set(mat.normUrl, list);
      }
    }
  };

  const builtinDefs = [
    {
      unitId: "quant-cost",
      unitTitle: "交易成本与净结果判断",
      courseId: "public-course-quant-foundations",
      courseTitle: "量化与预测核心实验",
      domainId: "quant-forecasting",
      domainTitle: "量化与预测",
      concepts: ["交易成本", "滑点", "换手率", "Implementation Shortfall"],
    },
    {
      unitId: "sales-discovery",
      unitTitle: "销售需求证据与决策链核验",
      courseId: "public-course-sales-foundations",
      courseTitle: "销售与客户经营核心实验",
      domainId: "sales-customer",
      domainTitle: "销售与客户经营",
      concepts: ["客户处境", "需求证据", "采购决策链"],
    },
  ];

  for (const b of builtinDefs) {
    const kp = matchKnowledgePointByConceptTitle(b.unitTitle, b.unitId);
    const materialUrls = (kp?.externalMaterials ?? []).map((m) => ({
      url: m.url,
      normUrl: normalizeSourceUrl(m.url),
      title: m.title,
    }));
    registerItem({
      ...b,
      searchTerms: b.concepts,
      courseKeywords: b.concepts,
      expectedGoals: [],
      kpId: kp?.id,
      kpTitle: kp?.title,
      materialUrls,
      searchTokens: [
        b.unitTitle,
        b.courseTitle,
        b.domainTitle,
        ...b.concepts,
        kp?.title ?? "",
        ...(kp?.aliases ?? []),
      ]
        .filter(Boolean)
        .map((s) => s.toLowerCase()),
    });
  }

  for (const course of curriculum.courses) {
    const domainTitle = courseDomain(course);
    for (const lesson of course.lessons) {
      const kp = matchKnowledgePointByConceptTitle(lesson.title, lesson.id);
      const materialUrls: { url: string; normUrl: string; title: string }[] =
        [];
      for (const sid of lesson.sourceIds) {
        const reg = registryById.get(sid);
        if (reg) {
          materialUrls.push({
            url: reg.url,
            normUrl: normalizeSourceUrl(reg.url),
            title: reg.title,
          });
        }
      }
      for (const ext of kp?.externalMaterials ?? []) {
        const normUrl = normalizeSourceUrl(ext.url);
        if (!materialUrls.some((m) => m.normUrl === normUrl)) {
          materialUrls.push({
            url: ext.url,
            normUrl,
            title: ext.title,
          });
        }
      }
      registerItem({
        unitId: lesson.id,
        unitTitle: lesson.title,
        courseId: course.id,
        courseTitle: course.title,
        domainId: course.domainId,
        domainTitle,
        concepts: lesson.concepts.length > 0 ? lesson.concepts : (lesson.searchTerms ?? course.keywords),
        searchTerms: lesson.searchTerms ?? [],
        courseKeywords: course.keywords ?? [],
        expectedGoals: lesson.expectedGoals ?? [],
        kpId: kp?.id,
        kpTitle: kp?.title,
        materialUrls,
        searchTokens: [
          lesson.title,
          course.title,
          domainTitle,
          ...lesson.concepts,
          ...(lesson.searchTerms ?? []),
          ...(course.keywords ?? []),
          ...(lesson.expectedGoals ?? []),
          kp?.title ?? "",
          ...(kp?.aliases ?? []),
        ]
          .filter(Boolean)
          .map((s) => s.toLowerCase()),
      });
    }
  }

  cachedCatalogItems = items;
  cachedByUnitId = byUnitId;
  cachedByNormUrl = byNormUrl;
  return { items, byUnitId, byNormUrl };
}

export function getPublicTargetByUnitId(
  unitId: string,
): PublicTargetCatalogItem | null {
  const { byUnitId } = ensurePublicCatalogIndex();
  return byUnitId.get(unitId) ?? null;
}

export function extractPublicLinksFromNode(input: {
  originLessonId?: string | null;
  sources?: { id?: string; title: string; url: string; locator: string; purpose?: string }[];
}): PublicCourseLink[] {
  const { byUnitId } = ensurePublicCatalogIndex();
  const links: PublicCourseLink[] = [];
  const seenUnits = new Set<string>();

  for (const s of input.sources ?? []) {
    const match = (s.locator ?? "").trim().match(PUBLIC_LINK_RE);
    if (!match) continue;
    const role = match[1] as PublicLinkRole;
    const unitId = match[2]!;
    const rawKpId = match[3] || undefined;
    const target = byUnitId.get(unitId);
    const kp = rawKpId
      ? findKnowledgePointByIdOrAlias(rawKpId)
      : target?.kpId
        ? findKnowledgePointByIdOrAlias(target.kpId)
        : undefined;
    seenUnits.add(unitId);
    links.push({
      sourceId: s.id,
      unitId,
      unitTitle: target?.unitTitle ?? s.title,
      courseId: target?.courseId,
      courseTitle: target?.courseTitle ?? "公共课程单元",
      domainTitle: target?.domainTitle ?? "跨领域",
      kpId: kp?.id ?? target?.kpId,
      kpTitle: kp?.title ?? target?.kpTitle,
      role,
      roleLabel: PUBLIC_LINK_ROLE_LABELS[role],
      note: (s.purpose ?? "").trim(),
      isOriginLesson: input.originLessonId === unitId,
    });
  }

  if (input.originLessonId && !seenUnits.has(input.originLessonId)) {
    const target = byUnitId.get(input.originLessonId);
    if (target) {
      links.unshift({
        unitId: target.unitId,
        unitTitle: target.unitTitle,
        courseId: target.courseId,
        courseTitle: target.courseTitle,
        domainTitle: target.domainTitle,
        kpId: target.kpId,
        kpTitle: target.kpTitle,
        role: "understanding",
        roleLabel: PUBLIC_LINK_ROLE_LABELS.understanding,
        note: "从站内课程讲解收藏建立的个人知识条目",
        isOriginLesson: true,
      });
    }
  }

  return links;
}

export type PublicCandidateRecommendation = {
  unitId: string;
  unitTitle: string;
  courseId: string;
  courseTitle: string;
  domainTitle: string;
  kpId?: string;
  kpTitle?: string;
  score: number;
  matchReason: string;
};

export function recommendPublicCandidatesForNote(
  node: Pick<NodeData, "title" | "summary" | "note" | "sources"> & {
    originLessonId?: string | null;
  },
  limit = 4,
): PublicCandidateRecommendation[] {
  const { items, byNormUrl } = ensurePublicCatalogIndex();
  const alreadyLinked = new Set(
    extractPublicLinksFromNode(node).map((l) => l.unitId),
  );

  const externalSources = node.sources.filter(
    (s) => !isPublicLinkLocator(s.locator),
  );
  const noteText =
    `${node.title} ${node.summary} ${node.note.body.slice(0, 1200)}`.toLowerCase();
  const titleNorm = node.title.trim().toLowerCase();

  const scored = new Map<
    string,
    { item: PublicTargetCatalogItem; score: number; reasons: Set<string> }
  >();

  const addScore = (
    item: PublicTargetCatalogItem,
    delta: number,
    reason: string,
  ) => {
    if (alreadyLinked.has(item.unitId)) return;
    const cur = scored.get(item.unitId) ?? {
      item,
      score: 0,
      reasons: new Set<string>(),
    };
    cur.score += delta;
    cur.reasons.add(reason);
    scored.set(item.unitId, cur);
  };

  // 1. Exact URL match against public course / KP materials
  for (const src of externalSources) {
    const norm = normalizeSourceUrl(src.url);
    if (!norm) continue;
    const hits = byNormUrl.get(norm) ?? [];
    for (const hit of hits) {
      addScore(
        hit.item,
        100,
        `共享外部参考来源《${hit.materialTitle.slice(0, 28)}》`,
      );
    }
  }

  // 2. Title / concept / KP alias & keyword token match
  for (const item of items) {
    if (alreadyLinked.has(item.unitId)) continue;
    if (
      titleNorm.length >= 2 &&
      (item.unitTitle.toLowerCase().includes(titleNorm) ||
        titleNorm.includes(item.unitTitle.toLowerCase()))
    ) {
      addScore(item, 65, `标题直接对应课程单元《${item.unitTitle}》`);
    }
    for (const concept of item.concepts) {
      const cLower = concept.trim().toLowerCase();
      if (cLower.length >= 2 && noteText.includes(cLower)) {
        addScore(item, 28, `命中单元核心概念「${concept}」`);
      } else {
        const subParts = cLower
          .split(/[，、：；（）()\s/·,+&-]+/)
          .filter((p) => p.length >= 2);
        const hitParts = subParts.filter((p) => noteText.includes(p));
        if (hitParts.length >= 2 || (hitParts.length === 1 && hitParts[0]!.length >= 3)) {
          addScore(
            item,
            14 * hitParts.length,
            `命中单元概念关键词「${hitParts.slice(0, 2).join(" / ")}」`,
          );
        }
      }
    }
    const titleParts = `${item.unitTitle} ${item.courseTitle}`
      .toLowerCase()
      .split(/[，、：；（）()\s/·,+&-]+/)
      .filter((p) => p.length >= 2);
    for (const tp of titleParts) {
      if (titleNorm.includes(tp)) {
        addScore(item, 22, `标题命中「${tp}」`);
      } else if (noteText.includes(tp)) {
        addScore(item, 12, `正文命中「${tp}」`);
      }
    }
    for (const st of [...item.searchTerms, ...item.courseKeywords]) {
      const stLower = st.trim().toLowerCase();
      if (stLower.length >= 2 && noteText.includes(stLower)) {
        addScore(
          item,
          titleNorm.includes(stLower) ? 24 : 15,
          `命中检索词「${st}」`,
        );
      }
    }
    for (const goal of item.expectedGoals) {
      const gParts = goal
        .toLowerCase()
        .split(/[，、。：；（）()\s/·,+&-]+/)
        .filter((p) => p.length >= 2 && p.length <= 16);
      for (const gp of gParts) {
        if (gp.length >= 2 && noteText.includes(gp)) {
          addScore(item, 10, `关联学习目标「${gp}」`);
        }
      }
    }
    if (item.kpId) {
      const kp = findKnowledgePointByIdOrAlias(item.kpId);
      for (const alias of kp?.aliases ?? []) {
        const aLower = alias.trim().toLowerCase();
        if (aLower.length >= 2 && noteText.includes(aLower)) {
          addScore(item, 26, `命中跨课知识点「${alias}」`);
        } else {
          const aParts = aLower
            .split(/[，、：；（）()\s/·,+&-]+/)
            .filter((p) => p.length >= 2);
          const hitAliasParts = aParts.filter((p) => noteText.includes(p));
          if (hitAliasParts.length >= 2) {
            addScore(
              item,
              16 * hitAliasParts.length,
              `命中知识点术语「${hitAliasParts.slice(0, 2).join(" · ")}」`,
            );
          }
        }
      }
    }
  }

  return Array.from(scored.values())
    .sort(
      (a, b) =>
        b.score - a.score || a.item.unitId.localeCompare(b.item.unitId),
    )
    .slice(0, limit)
    .map(({ item, score, reasons }) => ({
      unitId: item.unitId,
      unitTitle: item.unitTitle,
      courseId: item.courseId,
      courseTitle: item.courseTitle,
      domainTitle: item.domainTitle,
      kpId: item.kpId,
      kpTitle: item.kpTitle,
      score,
      matchReason: Array.from(reasons).slice(0, 2).join(" · "),
    }));
}

export function searchPublicCatalogTargets(
  query: string,
  excludeUnitIds: Iterable<string> = [],
  limit = 12,
): PublicTargetCatalogItem[] {
  const { items } = ensurePublicCatalogIndex();
  const excluded = new Set(excludeUnitIds);
  const q = query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (excluded.has(item.unitId)) return false;
    if (!q) return true;
    return item.searchTokens.some((tok) => tok.includes(q));
  });
  return filtered.slice(0, limit);
}

export type UrlDuplicateCheckResult = {
  normUrl: string;
  inCurrentNote: boolean;
  privateMatches: { nodeId: string; nodeTitle: string; sourceTitle: string }[];
  publicMatches: {
    unitId: string;
    unitTitle: string;
    courseTitle: string;
    kpId?: string;
    kpTitle?: string;
    materialTitle: string;
  }[];
};

export function checkUrlDuplication(input: {
  rawUrl: string;
  currentNoteId: string;
  currentSources: { id: string; url: string; locator: string }[];
  editingSourceId?: string | null;
  catalogNodes?: NodeSummary[];
}): UrlDuplicateCheckResult | null {
  const normUrl = normalizeSourceUrl(input.rawUrl);
  if (!normUrl || !normUrl.startsWith("http")) return null;

  const inCurrentNote = input.currentSources.some(
    (s) =>
      s.id !== input.editingSourceId &&
      !isPublicLinkLocator(s.locator) &&
      normalizeSourceUrl(s.url) === normUrl,
  );

  const privateMatches: UrlDuplicateCheckResult["privateMatches"] = [];
  for (const node of input.catalogNodes ?? []) {
    if (node.id === input.currentNoteId) continue;
    for (const ref of node.sourceRefs ?? []) {
      if (isPublicLinkLocator(ref.locator)) continue;
      if (normalizeSourceUrl(ref.url) === normUrl) {
        privateMatches.push({
          nodeId: node.id,
          nodeTitle: node.title,
          sourceTitle: ref.title,
        });
        break;
      }
    }
  }

  const { byNormUrl } = ensurePublicCatalogIndex();
  const pubHits = byNormUrl.get(normUrl) ?? [];
  const publicMatches = pubHits.slice(0, 3).map(({ item, materialTitle }) => ({
    unitId: item.unitId,
    unitTitle: item.unitTitle,
    courseTitle: item.courseTitle,
    kpId: item.kpId,
    kpTitle: item.kpTitle,
    materialTitle,
  }));

  if (
    !inCurrentNote &&
    privateMatches.length === 0 &&
    publicMatches.length === 0
  ) {
    return null;
  }

  return {
    normUrl,
    inCurrentNote,
    privateMatches,
    publicMatches,
  };
}

export type LinkedPrivateNoteRef = {
  id: string;
  title: string;
  role: PublicLinkRole;
  roleLabel: string;
  noteLength: number;
  sourceCount: number;
};

export function buildPublicToPrivateNoteMap(
  nodes: NodeSummary[],
): {
  byUnitId: Map<string, LinkedPrivateNoteRef[]>;
  byKpId: Map<string, LinkedPrivateNoteRef[]>;
} {
  const byUnitId = new Map<string, LinkedPrivateNoteRef[]>();
  const byKpId = new Map<string, LinkedPrivateNoteRef[]>();

  const addRef = (
    map: Map<string, LinkedPrivateNoteRef[]>,
    key: string,
    ref: LinkedPrivateNoteRef,
  ) => {
    const list = map.get(key) ?? [];
    if (!list.some((x) => x.id === ref.id)) {
      list.push(ref);
      map.set(key, list);
    }
  };

  for (const n of nodes) {
    const links = extractPublicLinksFromNode({
      originLessonId: n.originLessonId,
      sources: n.sourceRefs ?? [],
    });
    for (const link of links) {
      const ref: LinkedPrivateNoteRef = {
        id: n.id,
        title: n.title,
        role: link.role,
        roleLabel: link.roleLabel,
        noteLength: n.noteLength,
        sourceCount: n.sourceCount,
      };
      addRef(byUnitId, link.unitId, ref);
      if (link.kpId) {
        addRef(byKpId, link.kpId, ref);
      }
    }
  }

  return { byUnitId, byKpId };
}
