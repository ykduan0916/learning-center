import { visibleGraphNodes } from "@/lib/star-map/semantic-view";
import {
  computeGraphCloud,
  activeNodeTier,
  activeNodeScore,
  type CloudLens,
  type CloudNodeSignal,
  type CloudTier,
  type KnowledgeGraph,
} from "@/lib/star-map/model";
import type { GraphView } from "@/lib/star-map/view-state";
import type { Projection } from "./renderer";

type LabelFrame = {
  surface: HTMLDivElement | null;
  page: HTMLElement | null;
  labels: Map<string, HTMLAnchorElement>;
  domainLabels: Map<string, HTMLSpanElement>;
  graph: KnowledgeGraph;
  view: GraphView;
  points: Projection[];
  groups: Projection[];
  zoom: number;
  lens?: CloudLens;
};

type TierSpec = {
  fontSize: number;
  fontWeight: number;
  height: number;
  padX: number;
  maxW: number;
};

function tierSpec(tier: CloudTier, narrow: boolean): TierSpec {
  if (narrow) {
    switch (tier) {
      case 1:
        return { fontSize: 14, fontWeight: 700, height: 30, padX: 34, maxW: 224 };
      case 2:
        return { fontSize: 13, fontWeight: 600, height: 28, padX: 32, maxW: 212 };
      case 3:
        return { fontSize: 12, fontWeight: 500, height: 26, padX: 30, maxW: 200 };
      default:
        return { fontSize: 11, fontWeight: 400, height: 24, padX: 28, maxW: 188 };
    }
  }
  switch (tier) {
    case 1:
      return { fontSize: 17, fontWeight: 700, height: 34, padX: 38, maxW: 310 };
    case 2:
      return { fontSize: 15, fontWeight: 600, height: 31, padX: 36, maxW: 288 };
    case 3:
      return { fontSize: 13, fontWeight: 500, height: 28, padX: 34, maxW: 268 };
    default:
      return { fontSize: 12, fontWeight: 400, height: 26, padX: 32, maxW: 248 };
  }
}

/**
 * M4-03 / D57: Positions 4-tier dynamic-weight Word Cloud DOM links over the 3D scene.
 * Uses 8-direction spiral bounding-box search with frame-to-frame slot memory so rotating
 * or zooming the cloud stays smooth and never overlaps [data-scene-ui] controls.
 */
export class GraphLabelLayer {
  private textMeasure: CanvasRenderingContext2D | null = null;
  private measured = new Map<string, number>();
  private lastSlot = new Map<string, number>();
  private prevShown = new Set<string>();
  private syncedLabelCount = 0;
  private prevLens: CloudLens = "structure";
  private cachedUiKey = "";
  private cachedUiAt = 0;
  private cachedBounds: { left: number; top: number; width: number; height: number } | null = null;
  private cachedUiRects: { x: number; y: number; w: number; h: number }[] = [];

  render({
    surface,
    page,
    labels,
    domainLabels,
    graph,
    view,
    points,
    groups,
    zoom,
    lens = "structure",
  }: LabelFrame) {
    if (!surface) return;
    if (!this.textMeasure)
      this.textMeasure = document.createElement("canvas").getContext("2d");
    const measure = this.textMeasure;
    if (!measure) return;

    type Rect = { x: number; y: number; w: number; h: number };
    const now = performance.now();
    const uiKey = `${surface.clientWidth}x${surface.clientHeight}|${view.domain}|${view.course}|${view.track}|${view.focus ?? ""}|${view.mode}`;
    if (
      !this.cachedBounds ||
      this.cachedUiKey !== uiKey ||
      now - this.cachedUiAt > 180
    ) {
      const b = surface.getBoundingClientRect();
      if (!b.width || !b.height) return;
      this.cachedBounds = {
        left: b.left,
        top: b.top,
        width: b.width,
        height: b.height,
      };
      this.cachedUiRects = [];
      for (const el of page?.querySelectorAll<HTMLElement>("[data-scene-ui]") ??
        []) {
        const r = el.getBoundingClientRect();
        if (r.width && r.height)
          this.cachedUiRects.push({
            x: r.left - b.left,
            y: r.top - b.top,
            w: r.width,
            h: r.height,
          });
      }
      this.cachedUiKey = uiKey;
      this.cachedUiAt = now;
    }
    const bounds = this.cachedBounds;

    const current = view,
      data = graph,
      narrow = bounds.width < 620,
      cloud = computeGraphCloud(data);

    const rawAvailable = visibleGraphNodes(data, current, zoom, lens);
    const focusId = current.focus;
    const active = current.mode === "inspect" ? current.focus : null;
    const deduplicateConcepts =
      !current.query.trim() && !current.course && zoom >= 2.15;
    const available = deduplicateConcepts
      ? rawAvailable.filter((n) => {
          if (n.kind !== "concept" || n.id === focusId) return true;
          const sig = cloud.get(n.id);
          return !sig || sig.isCanonicalPrimary;
        })
      : rawAvailable;

    const positions = new Map(points.map((p) => [p.id, p]));
    const neighbors = active
      ? new Set(
          data.relations
            .filter((r) => r.fromId === active || r.toId === active)
            .flatMap((r) => [r.fromId, r.toId]),
        )
      : new Set<string>();

    const used: Rect[] = [...this.cachedUiRects];
    const intersects = (a: Rect, b: Rect) =>
      a.x < b.x + b.w + 5 &&
      a.x + a.w + 5 > b.x &&
      a.y < b.y + b.h + 4 &&
      a.y + a.h + 4 > b.y;

    const score = (n: (typeof data.nodes)[number], depth: number) => {
      const sig = cloud.get(n.id);
      const tier = activeNodeTier(sig, lens);
      const val = activeNodeScore(sig, lens);
      const status = sig?.status ?? "idle";
      const cognitiveBoost =
        lens === "cognitive"
          ? status === "blocker"
            ? 260
            : status === "active"
              ? 220
              : status === "noted"
                ? 180
                : 0
          : 0;
      const focusBoost =
        n.id === active
          ? 500
          : lens === "structure" && n.id === focusId
            ? 500
            : 0;
      return (
        focusBoost +
        cognitiveBoost +
        (neighbors.has(n.id) ? 90 : 0) +
        (5 - tier) * 18 +
        val * 3 +
        (n.noteLength || n.learning || n.linkedNotes?.length ? 12 : 0) -
        depth * 10
      );
    };

    const onScreenNodes: {
      node: (typeof data.nodes)[number];
      proj: Projection;
      score: number;
    }[] = [];
    for (let i = 0; i < available.length; i++) {
      const n = available[i]!;
      const p = positions.get(n.id);
      if (!p?.visible) continue;
      onScreenNodes.push({ node: n, proj: p, score: score(n, p.depth) });
    }
    onScreenNodes.sort((a, b) => b.score - a.score);
    const visibleProjections = onScreenNodes.map((item) => item.proj);

    const shown = new Set<string>(),
      maxShown = narrow ? 14 : 36;

    for (let idx = 0; idx < onScreenNodes.length; idx++) {
      if (shown.size >= maxShown) break;
      const { node: n, proj: p } = onScreenNodes[idx]!;
      const el = labels.get(n.id);
      if (!el) continue;

      const sig = cloud.get(n.id);
      const tier = activeNodeTier(sig, lens);
      const status = sig?.status ?? "idle";
      const spec = tierSpec(tier, narrow);
      const font = `${spec.fontWeight} ${spec.fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;

      const title =
        narrow && n.kind === "course" ? n.title.split(/[：:]/)[0]! : n.title;
      const statusTag =
        lens === "cognitive"
          ? status === "blocker"
            ? "卡点"
            : status === "active"
              ? "正在学"
              : status === "noted"
                ? "已记笔记"
                : ""
          : "";
      const text = el.querySelector("span");
      if (text && text.textContent !== title) text.textContent = title;
      if (el.title !== n.title) el.title = n.title;

      const tagExtraW = statusTag ? 52 : 0;
      const cacheKey = `${font}|${narrow ? "n" : "w"}|${statusTag}|${title}`;
      let w = this.measured.get(cacheKey);
      if (w === undefined) {
        measure.font = font;
        w = Math.min(
          spec.maxW + tagExtraW,
          Math.ceil(measure.measureText(title).width) + spec.padX + tagExtraW,
        );
        this.measured.set(cacheKey, w);
      }
      const h = spec.height;
      const halfH = Math.round(h / 2);

      // 8-direction spiral candidates anchored around the projected 3D node coordinate
      const candidates: (Rect & { side: "right" | "left" | "center" })[] = [
        { x: Math.round(p.x - 5), y: Math.round(p.y - halfH), w, h, side: "right" },
        { x: Math.round(p.x - w + 5), y: Math.round(p.y - halfH), w, h, side: "left" },
        { x: Math.round(p.x - w / 2), y: Math.round(p.y - h - 5), w, h, side: "center" },
        { x: Math.round(p.x - w / 2), y: Math.round(p.y + 6), w, h, side: "center" },
        { x: Math.round(p.x + 4), y: Math.round(p.y - h - 2), w, h, side: "right" },
        { x: Math.round(p.x + 4), y: Math.round(p.y + 4), w, h, side: "right" },
        { x: Math.round(p.x - w - 4), y: Math.round(p.y - h - 2), w, h, side: "left" },
        { x: Math.round(p.x - w - 4), y: Math.round(p.y + 4), w, h, side: "left" },
      ];

      const validSpot = (r: Rect) =>
        r.x > 8 &&
        r.y > 8 &&
        r.x + r.w < bounds.width - 8 &&
        r.y + r.h < bounds.height - 8 &&
        !used.some((u) => intersects(u, r)) &&
        (n.id === active ||
          (lens === "structure" && n.id === focusId) ||
          (lens === "cognitive" && status !== "idle") ||
          !visibleProjections.some(
            (o) =>
              o.id !== n.id &&
              o.x > r.x - 5 &&
              o.x < r.x + r.w + 5 &&
              o.y > r.y - 4 &&
              o.y < r.y + r.h + 4,
          ));

      const prevIdx = this.lastSlot.get(n.id);
      let chosenIdx = -1;
      if (prevIdx !== undefined && prevIdx < 2 && validSpot(candidates[prevIdx]!)) {
        chosenIdx = prevIdx;
      } else {
        chosenIdx = candidates.findIndex(validSpot);
      }

      if (chosenIdx !== -1) {
        const spot = candidates[chosenIdx]!;
        this.lastSlot.set(n.id, chosenIdx);
        shown.add(n.id);
        used.push(spot);
        if (el.hidden) el.hidden = false;
        el.dataset.cloudTier = String(tier);
        el.dataset.cloudStatus = status;
        el.dataset.cloudLens = lens;
        el.dataset.statusTag = statusTag;
        el.style.width = `${spot.w}px`;
        el.style.height = `${spot.h}px`;
        el.style.fontSize = `${spec.fontSize}px`;
        el.style.fontWeight = String(spec.fontWeight);
        el.style.transform = `translate3d(${spot.x}px,${spot.y}px,0)`;
        el.classList.toggle("is-left", spot.side === "left");
        el.classList.toggle(
          "is-dimmed",
          Boolean(
            (active && n.id !== active && !neighbors.has(n.id)) ||
              (lens === "cognitive" && status === "idle" && n.id !== active),
          ),
        );
      }
    }

    if (this.syncedLabelCount !== labels.size || this.prevLens !== lens) {
      for (const [id, el] of labels) {
        const hidden = !shown.has(id);
        if (el.hidden !== hidden) el.hidden = hidden;
      }
      this.syncedLabelCount = labels.size;
      this.prevLens = lens;
    } else {
      for (const id of this.prevShown) {
        if (!shown.has(id)) {
          const el = labels.get(id);
          if (el && !el.hidden) el.hidden = true;
        }
      }
    }
    this.prevShown = shown;

    measure.font = `600 ${narrow ? 12 : 13}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    for (const d of data.domains) {
      const p = groups.find((g) => g.id === d.id),
        el = domainLabels.get(d.id);
      if (!el) continue;
      const w = Math.ceil(measure.measureText(d.title).width) + 22,
        h = narrow ? 24 : 28,
        r = { x: Math.round((p?.x ?? 0) - w / 2), y: Math.round((p?.y ?? 0) - 52), w, h };
      const allowed =
        !!p?.visible &&
        !current.domain &&
        !current.query &&
        !active &&
        zoom < 1.4 &&
        available.some((n) => n.domainId === d.id) &&
        r.x > 8 &&
        r.y > 8 &&
        r.x + w < bounds.width - 8 &&
        r.y + h < bounds.height - 8 &&
        !used.some((u) => intersects(u, r));
      el.hidden = !allowed;
      if (allowed) {
        used.push(r);
        el.style.transform = `translate3d(${r.x}px,${r.y}px,0)`;
      }
    }
  }
}
