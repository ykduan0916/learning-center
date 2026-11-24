import type { Catalog, Relation } from "../knowledge/schema";

export type GraphDomain = { id: string; title: string; color: string };
export type GraphNode = {
  id: string;
  domainId: string;
  title: string;
  summary: string;
  noteLength: number;
  sourceCount: number;
  revision: number;
  domainIds?: string[];
  publicLesson?: { id: string; version: string };
  kind?: "course" | "lesson" | "concept";
  courseId?: string;
  trackId?: string;
  parentId?: string;
  anchor?: string;
  learning?: { recordId: string; stage: string };
  memory?: {
    blockerCount: number;
    questionCount: number;
    activeCount: number;
  };
  linkedNotes?: {
    id: string;
    title: string;
    roleLabel: string;
    noteLength: number;
    sourceCount: number;
  }[];
};
export type KnowledgeGraph = {
  domains: GraphDomain[];
  nodes: GraphNode[];
  relations: (Omit<Relation, "kind"> & {
    kind: Relation["kind"] | "contains";
    basis?: string;
    teachingSuggestion?: boolean;
  })[];
};
export type GraphLayer = "public" | "personal";
export function graphLayer(layer?: string, focus?: string): GraphLayer {
  // Preserve links from the existing private knowledge reader.
  return layer === "personal" ||
    (!layer && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(focus ?? ""))
    ? "personal"
    : "public";
}
const colors = [
  "#99b9ff",
  "#e5bd82",
  "#80caba",
  "#c7a6dd",
  "#e6a6ad",
  "#ab9fe4",
  "#a7bdc9",
  "#88c6e2",
];
export function domainColor(id: string) {
  let hash = 2166136261;
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return colors[(hash >>> 0) % colors.length];
}
/** A view of saved facts: no inferred edges, mastery or copied note bodies. */
export function knowledgeGraph(catalog: Catalog): KnowledgeGraph {
  const domainIds = new Set(catalog.domains.map((d) => d.id));
  const nodeIds = new Set(catalog.nodes.map((n) => n.id));
  if (
    nodeIds.size !== catalog.nodes.length ||
    domainIds.size !== catalog.domains.length ||
    catalog.nodes.some((n) => !domainIds.has(n.domainId)) ||
    catalog.relations.some(
      (r) => !nodeIds.has(r.fromId) || !nodeIds.has(r.toId),
    )
  ) {
    throw new Error("知识目录的身份或关系不完整，请重新读取。");
  }
  return {
    domains: catalog.domains.map((d) => ({
      id: d.id,
      title: d.title,
      color: domainColor(d.id),
    })),
    nodes: catalog.nodes.map(
      ({
        id,
        domainId,
        title,
        summary,
        noteLength,
        sourceCount,
        revision,
      }) => ({
        id,
        domainId,
        title,
        summary,
        noteLength,
        sourceCount,
        revision,
      }),
    ),
    relations: catalog.relations.map((r) => ({ ...r })),
  };
}
export function knowledgeHref(
  id: string,
  view: "read" | "connections" = "read",
) {
  return `/knowledge/${encodeURIComponent(id)}?view=${view}&from=star-map`;
}
export function graphNodeHref(node: GraphNode) {
  if (node.kind === "course")
    return `/explore/${encodeURIComponent(node.courseId!)}?from=star-map`;
  return node.publicLesson
    ? `/learn/topics/${encodeURIComponent(node.publicLesson.id)}?from=star-map${node.kind === "concept" ? `&node=${encodeURIComponent(node.id)}` : ""}${node.anchor ? `#${node.anchor}` : ""}`
    : knowledgeHref(node.id);
}
export function conceptNodeId(lessonId: string, title: string) {
  let h = 2166136261;
  for (const c of title) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return `concept:${lessonId}:${(h >>> 0).toString(36)}`;
}
export const nodeInDomain = (node: GraphNode, domain: string) =>
  node.domainId === domain || !!node.domainIds?.includes(domain);
export function visibleKnowledge(
  graph: KnowledgeGraph,
  domain: string,
  query: string,
  notesOnly: boolean,
) {
  const domains = new Map(graph.domains.map((d) => [d.id, d.title]));
  const q = query.trim().toLocaleLowerCase();
  return graph.nodes.filter(
    (n) =>
      (!domain || nodeInDomain(n, domain)) &&
      (!notesOnly || n.noteLength > 0) &&
      (!q ||
        `${n.title} ${n.summary} ${(n.domainIds ?? [n.domainId]).map((id) => domains.get(id)).join(" ")}`
          .toLocaleLowerCase()
          .includes(q)),
  );
}

export {
  computeGraphCloud,
  activeNodeTier,
  activeNodeScore,
  type CloudLens,
  type CloudTier,
  type CloudStatus,
  type CloudNodeSignal,
  type SharedLessonRef,
} from "./cloud";
