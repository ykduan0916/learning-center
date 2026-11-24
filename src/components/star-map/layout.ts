import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCollide,
  forceCenter,
  forceX,
  forceY,
  forceZ,
} from "d3-force-3d";
import {
  computeGraphCloud,
  type KnowledgeGraph,
} from "@/lib/star-map/model";
export type Point3 = {
  id: string;
  domain: string;
  x: number;
  y: number;
  z: number;
};
export type GraphLayout = {
  nodes: Point3[];
  centers: Map<string, { x: number; y: number; z: number }>;
};
export function seededRandom(seed = 8071) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
/**
 * M2-10: the layout is deterministic (seeded), so a finished result can be reused when the
 * star map is reopened in the same tab (e.g. back from a lesson). Only positions are cached;
 * graph content itself is always reloaded from the server.
 */
const layoutCache = new Map<string, GraphLayout>();
function layoutKey(graph: KnowledgeGraph) {
  return [
    graph.domains.map((d) => d.id).sort().join(","),
    graph.nodes.map((n) => `${n.id}@${n.domainId}`).sort().join(","),
    graph.relations.map((r) => `${r.fromId}>${r.toId}:${r.kind}`).sort().join(","),
  ].join("|");
}
function cloneLayout(layout: GraphLayout): GraphLayout {
  return {
    nodes: layout.nodes.map((n) => ({ ...n })),
    centers: new Map([...layout.centers].map(([k, v]) => [k, { ...v }])),
  };
}
export function hasCachedLayout(graph: KnowledgeGraph) {
  return layoutCache.has(layoutKey(graph));
}
export async function layoutGraph(
  graph: KnowledgeGraph,
  signal: AbortSignal,
): Promise<GraphLayout> {
  if (signal.aborted) throw new DOMException("布局已取消", "AbortError");
  const key = layoutKey(graph),
    cached = layoutCache.get(key);
  if (cached) return cloneLayout(cached);
  const result = await computeLayout(graph, signal);
  layoutCache.delete(key);
  layoutCache.set(key, cloneLayout(result));
  while (layoutCache.size > 4) layoutCache.delete(layoutCache.keys().next().value!);
  return result;
}
/** Yield during large layouts so navigation and cancellation stay responsive. */
async function computeLayout(
  graph: KnowledgeGraph,
  signal: AbortSignal,
): Promise<GraphLayout> {
  const random = seededRandom();
  const occupied = graph.domains
    .filter((d) => graph.nodes.some((n) => n.domainId === d.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const anchors = new Map(
    occupied.map((d, i) => {
      const y = occupied.length === 1 ? 0 : 1 - (2 * i) / (occupied.length - 1),
        r = Math.sqrt(1 - y * y),
        angle = i * 2.39996;
      return [
        d.id,
        { x: r * Math.cos(angle) * 72, y: y * 66, z: r * Math.sin(angle) * 60 },
      ] as const;
    }),
  );
  const cloud = computeGraphCloud(graph);
  const allSorted = [...graph.nodes].sort((a, b) => a.id.localeCompare(b.id));
  if (!allSorted.length) return { nodes: [], centers: new Map() };
  const nodeIdSet = new Set(allSorted.map((n) => n.id));
  const isSatelliteConcept = (n: (typeof allSorted)[number]) =>
    n.kind === "concept" && Boolean(n.parentId && nodeIdSet.has(n.parentId));
  const isChildLesson = (n: (typeof allSorted)[number]) =>
    n.kind === "lesson" && Boolean(n.parentId && nodeIdSet.has(n.parentId));

  const backboneNodes = allSorted
    .filter((n) => !isSatelliteConcept(n) && !isChildLesson(n))
    .map((n) => {
      const p = anchors.get(n.domainId)!;
      const tier = cloud.get(n.id)?.structureTier ?? 3;
      return {
        id: n.id,
        domain: n.domainId,
        tier,
        x: p.x + (random() - 0.5) * 32,
        y: p.y + (random() - 0.5) * 32,
        z: p.z + (random() - 0.5) * 32,
      };
    });
  const backboneIds = new Set(backboneNodes.map((n) => n.id));
  const links = graph.relations
    .filter((r) => backboneIds.has(r.fromId) && backboneIds.has(r.toId))
    .map((r) => ({
      source: r.fromId,
      target: r.toId,
      kind: r.kind,
    }));
  const simulation = forceSimulation(backboneNodes, 3)
    .force(
      "link",
      forceLink(links)
        .id((n) => n.id)
        .distance((l) =>
          l.kind === "contains"
            ? 18
            : typeof l.source !== "string" &&
                typeof l.target !== "string" &&
                l.source.domain === l.target.domain
              ? 31
              : 65,
        )
        .strength((l) => (l.kind === "contains" ? 0.4 : 0.17)),
    )
    .force("charge", forceManyBody().strength(-24))
    .force(
      "collision",
      forceCollide((n: { tier?: number }) => 3.5 + (5 - (n.tier ?? 3)) * 2.2),
    )
    .force("center", forceCenter(0, 0, 0))
    .force("x", forceX((n) => anchors.get(n.domain)!.x).strength(0.018))
    .force("y", forceY((n) => anchors.get(n.domain)!.y).strength(0.018))
    .force("z", forceZ((n) => anchors.get(n.domain)!.z).strength(0.018))
    .stop();
  try {
    const totalTicks = backboneNodes.length > 80 ? 90 : 200;
    if (backboneNodes.length > 80) {
      simulation.alphaDecay(1 - Math.pow(0.001, 1 / totalTicks));
    }
    let ticks = 0;
    while (ticks < totalTicks) {
      if (signal.aborted) throw new DOMException("布局已取消", "AbortError");
      const start = performance.now();
      do {
        simulation.tick(1);
        ticks++;
      } while (ticks < totalTicks && performance.now() - start < 14);
      if (ticks < totalTicks)
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    simulation.stop();
  }

  const placedById = new Map(backboneNodes.map((n) => [n.id, n]));

  const lessonsByCourse = new Map<string, (typeof allSorted)[number][]>();
  for (const n of allSorted) {
    if (!isChildLesson(n)) continue;
    const pid = n.parentId!;
    const list = lessonsByCourse.get(pid);
    if (list) list.push(n);
    else lessonsByCourse.set(pid, [n]);
  }
  const lessonNodes: {
    id: string;
    domain: string;
    tier: number;
    x: number;
    y: number;
    z: number;
  }[] = [];
  for (const [cid, list] of lessonsByCourse) {
    const parent = placedById.get(cid);
    if (!parent) continue;
    const count = list.length;
    const phase = random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const l = list[i]!;
      const y = count === 1 ? 0.25 : 1 - (2 * (i + 0.5)) / count;
      const r = Math.sqrt(Math.max(0.15, 1 - y * y));
      const theta = phase + i * 2.15 + (random() - 0.5) * 0.25;
      const dist = 14 + (i % 2) * 3.2;
      const placed = {
        id: l.id,
        domain: l.domainId,
        tier: cloud.get(l.id)?.structureTier ?? 3,
        x: parent.x + r * Math.cos(theta) * dist,
        y: parent.y + y * dist * 0.85,
        z: parent.z + r * Math.sin(theta) * dist,
      };
      lessonNodes.push(placed);
      placedById.set(placed.id, placed);
    }
  }

  const conceptsByParent = new Map<string, (typeof allSorted)[number][]>();
  for (const n of allSorted) {
    if (!isSatelliteConcept(n)) continue;
    const pid = n.parentId!;
    const list = conceptsByParent.get(pid);
    if (list) list.push(n);
    else conceptsByParent.set(pid, [n]);
  }
  const satelliteNodes: {
    id: string;
    domain: string;
    tier: number;
    x: number;
    y: number;
    z: number;
  }[] = [];
  for (const [pid, list] of conceptsByParent) {
    const parent = placedById.get(pid);
    if (!parent) continue;
    const count = list.length;
    for (let i = 0; i < count; i++) {
      const c = list[i]!;
      const y = count === 1 ? 0.35 : 1 - (2 * (i + 0.5)) / count;
      const r = Math.sqrt(Math.max(0.15, 1 - y * y));
      const theta = i * 2.399963229728653 + (random() - 0.5) * 0.4;
      const dist = 8.5 + (i % 3) * 1.8 + random() * 1.5;
      satelliteNodes.push({
        id: c.id,
        domain: c.domainId,
        tier: cloud.get(c.id)?.structureTier ?? 4,
        x: parent.x + r * Math.cos(theta) * dist,
        y: parent.y + y * dist,
        z: parent.z + r * Math.sin(theta) * dist,
      });
    }
  }
  const nodes = [...backboneNodes, ...lessonNodes, ...satelliteNodes].sort(
    (a, b) => a.id.localeCompare(b.id),
  );
  const origin = nodes.reduce(
    (a, n) => ({
      x: a.x + n.x / nodes.length,
      y: a.y + n.y / nodes.length,
      z: a.z + n.z / nodes.length,
    }),
    { x: 0, y: 0, z: 0 },
  );
  const extent = Math.max(
    1,
    ...nodes.map((n) =>
      Math.hypot(n.x - origin.x, n.y - origin.y, n.z - origin.z),
    ),
  );
  const scale = nodes.length === 1 ? 1 : 105 / extent;
  for (const n of nodes) {
    n.x = (n.x - origin.x) * scale;
    n.y = (n.y - origin.y) * scale;
    n.z = (n.z - origin.z) * scale;
  }
  const centers = new Map(
    occupied.map((d) => {
      const ns = nodes.filter((n) => n.domain === d.id);
      return [
        d.id,
        ns.reduce(
          (a, n) => ({
            x: a.x + n.x / ns.length,
            y: a.y + n.y / ns.length,
            z: a.z + n.z / ns.length,
          }),
          { x: 0, y: 0, z: 0 },
        ),
      ] as const;
    }),
  );
  const cleanNodes: Point3[] = nodes.map(({ id, domain, x, y, z }) => ({
    id,
    domain,
    x,
    y,
    z,
  }));
  return { nodes: cleanNodes, centers };
}
