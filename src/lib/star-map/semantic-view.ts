import { visibleKnowledge, type KnowledgeGraph } from "./model";
import type { GraphView } from "./view-state";
export function graphDetail(view: GraphView, zoom: number) {
  return view.detail === "auto"
    ? zoom < 1.35
      ? "course"
      : zoom < 2.15
        ? "lesson"
        : "concept"
    : view.detail;
}
export function visibleGraphNodes(
  graph: KnowledgeGraph,
  view: GraphView,
  zoom: number,
) {
  const base = visibleKnowledge(graph, view.domain, view.query, view.notesOnly);
  if (!graph.nodes.some((n) => n.kind === "course")) return base;
  const scoped = base.filter(
    (n) =>
      (!view.course || n.courseId === view.course) &&
      (!view.track || n.trackId === view.track),
  );
  if (view.query.trim()) return scoped;
  const level = graphDetail(view, zoom);
  return scoped.filter(
    (n) =>
      n.id === view.focus ||
      level === "concept" ||
      n.kind === "course" ||
      (level === "lesson" && n.kind !== "concept"),
  );
}
