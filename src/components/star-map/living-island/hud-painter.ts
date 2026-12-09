import type {
  AiIslandData,
  IslandConceptNode,
  IslandCourse,
  IslandDomainPort,
  IslandEvidenceLink,
  IslandLesson,
} from "@/lib/star-map/living-island-data";
import type { KnowledgeGraph } from "@/lib/star-map/model";
import { AI_ISLAND_MEADOW_TUFTS } from "@/lib/star-map/ai-island-tufts";
import type { ProgressState } from "@/lib/star-map/expedition";
import {
  ISLAND_ASPECT,
  PAINTED_RIVER_CTRL,
  breathingGust,
  clamp01,
  fbm2D,
  hash1,
  sampleCatmullRom2D,
  smooth01,
  type FluidIslandSim,
} from "./fluid-sim";

export type NodeSignals = {
  noteCount: number;
  blockerCount: number;
};

export type IslandPersonalNote = {
  id: string;
  title: string;
  summary: string;
  domainId: string;
  domainTitle: string;
  noteLength: number;
  sourceCount: number;
  blockerCount: number;
  linkedCourseId?: string;
  linkedLessonId?: string;
  u: number;
  v: number;
};

export type IslandHitNode =
  | { type: "course"; id: string; data: IslandCourse; sx: number; sy: number; r: number; prio: number }
  | { type: "lesson"; id: string; data: IslandLesson; sx: number; sy: number; r: number; prio: number }
  | { type: "concept"; id: string; data: IslandConceptNode & { lesson: IslandLesson }; sx: number; sy: number; r: number; prio: number }
  | { type: "microLink"; id: string; data: IslandEvidenceLink; sx: number; sy: number; r: number; prio: number }
  | { type: "port"; id: string; data: IslandDomainPort; sx: number; sy: number; r: number; prio: number }
  | { type: "personalNote"; id: string; data: IslandPersonalNote; sx: number; sy: number; r: number; prio: number };

export type IslandSelection =
  | { type: "course"; id: string }
  | { type: "lesson"; id: string }
  | { type: "concept"; id: string; lessonId: string }
  | { type: "microLink"; id: string }
  | { type: "port"; id: string }
  | { type: "personalNote"; id: string }
  | null;

export type MapRect = { x0: number; y0: number; w: number; h: number };

const RIVER_BRIDGES = [
  { u: 0.513, v: 0.392, angle: 0.34, spanU: 0.022 },
  { u: 0.509, v: 0.548, angle: -0.2, spanU: 0.025 },
] as const;

const GEO_SUBLABELS = [
  { u: 0.495, v: 0.288, text: "碧波明湖", ridge: "west" },
  { u: 0.502, v: 0.472, text: "星语河谷", ridge: "west" },
  { u: 0.485, v: 0.695, text: "翡翠南湾", ridge: "west" },
  { u: 0.295, v: 0.515, text: "风息草坡", ridge: "west" },
  { u: 0.205, v: 0.365, text: "晨露松林", ridge: "west" },
  { u: 0.68, v: 0.465, text: "赤岩梯田", ridge: "east" },
  { u: 0.772, v: 0.29, text: "极北雪巅", ridge: "east" },
] as const;

const SECONDARY_TRAILS: readonly (readonly [number, number][])[] = [
  [[0.36, 0.445], [0.405, 0.488], [0.445, 0.545], [0.485, 0.55], [0.509, 0.548]],
  [[0.36, 0.445], [0.388, 0.345], [0.395, 0.21]],
  [[0.395, 0.21], [0.46, 0.18], [0.525, 0.175], [0.585, 0.215]],
  [[0.511, 0.392], [0.595, 0.39], [0.695, 0.395]],
  [[0.695, 0.395], [0.735, 0.525], [0.745, 0.675]],
  [[0.695, 0.395], [0.755, 0.305], [0.79, 0.235]],
  [[0.235, 0.565], [0.205, 0.51], [0.18, 0.455]],
  [[0.18, 0.455], [0.22, 0.36], [0.25, 0.275]],
];

const TRAIL_SPLINES = SECONDARY_TRAILS.map((pts) => sampleCatmullRom2D(pts, 12));

const RIVER_REEDS: { u: number; v: number; seed: number }[] = (() => {
  const out: { u: number; v: number; seed: number }[] = [];
  const dense = sampleCatmullRom2D(PAINTED_RIVER_CTRL, 14);
  for (let i = 2; i < dense.length - 2; i += 2) {
    const p = dense[i]!;
    const prev = dense[i - 1]!;
    const next = dense[i + 1]!;
    const dx = (next[0] - prev[0]) * ISLAND_ASPECT;
    const dy = next[1] - prev[1];
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    for (const side of [-1, 1]) {
      const dist = 0.011 + hash1(i * 13 + side * 5) * 0.005;
      out.push({
        u: p[0] + (nx * side * dist) / ISLAND_ASPECT,
        v: p[1] + ny * side * dist,
        seed: i * 19 + side,
      });
    }
  }
  return out;
})();

const EAST_CLOUDS = Array.from({ length: 34 }, (_, i) => {
  const a = i * 2.39996;
  const rad = Math.sqrt((i + 0.5) / 34);
  const u = 0.72 + Math.cos(a) * rad * 0.21;
  const v = 0.45 + Math.sin(a) * rad * 0.34;
  return {
    u,
    v,
    r: 0.135 + (i % 5) * 0.025,
    phase: i * 0.85,
    dist: Math.hypot((u - 0.745) * ISLAND_ASPECT, v - 0.675),
  };
});

let cachedCloudSprite: HTMLCanvasElement | null = null;
function getCloudSprite(): HTMLCanvasElement {
  if (cachedCloudSprite) return cachedCloudSprite;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  if (g) {
    for (const [px, py, pr, pa] of [
      [0.5, 0.52, 0.34, 0.88],
      [0.32, 0.56, 0.26, 0.78],
      [0.68, 0.55, 0.26, 0.78],
      [0.45, 0.38, 0.25, 0.72],
      [0.6, 0.4, 0.23, 0.68],
    ] as const) {
      const gr = g.createRadialGradient(px * 256, py * 256, 0, px * 256, py * 256, pr * 256);
      gr.addColorStop(0, `rgba(255,253,248,${pa})`);
      gr.addColorStop(0.55, `rgba(238,245,252,${pa * 0.5})`);
      gr.addColorStop(1, "rgba(238,245,252,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(px * 256, py * 256, pr * 256, 0, Math.PI * 2);
      g.fill();
    }
  }
  cachedCloudSprite = c;
  return c;
}

function uvToScreen(u: number, v: number, rect: MapRect): [number, number] {
  return [rect.x0 + u * rect.w, rect.y0 + v * rect.h];
}

function drawPlaque(
  ctx: CanvasRenderingContext2D,
  text: string,
  sx: number,
  sy: number,
  font: string,
  fg: string,
  alpha: number,
  placed: { x: number; y: number; w: number; h: number }[],
  accent = false,
  force = false,
): boolean {
  if (alpha < 0.06) return false;
  ctx.save();
  ctx.font = font;
  const pw = ctx.measureText(text).width + 14;
  const ph = 20;
  const box = { x: sx - pw / 2, y: sy - ph / 2, w: pw, h: ph };
  if (
    !force &&
    placed.some(
      (o) =>
        !(
          box.x + box.w < o.x ||
          box.x > o.x + o.w ||
          box.y + box.h < o.y ||
          box.y > o.y + o.h
        ),
    )
  ) {
    ctx.restore();
    return false;
  }
  placed.push(box);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "rgba(14, 20, 29, 0.86)";
  ctx.strokeStyle = accent
    ? "rgba(230,198,124,0.72)"
    : "rgba(219,194,142,0.30)";
  ctx.lineWidth = accent ? 1.25 : 0.9;
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, sx, sy + 0.5);
  ctx.restore();
  return true;
}

function drawDomainCrestPort(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  domainId: string,
  color: string,
  isHi: boolean,
) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = "rgba(15,22,32,0.92)";
  ctx.strokeStyle = isHi ? "#fff" : color;
  ctx.lineWidth = isHi ? 2.2 : 1.7;
  ctx.beginPath();
  ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (domainId === "law") {
    ctx.beginPath();
    ctx.moveTo(0, -7.2);
    ctx.lineTo(0, 6.2);
    ctx.moveTo(-4.2, 6.2);
    ctx.lineTo(4.2, 6.2);
    ctx.moveTo(-7.2, -4.4);
    ctx.lineTo(7.2, -4.4);
    ctx.stroke();
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-7.2, -4.4);
    ctx.lineTo(-9.2, 0.6);
    ctx.lineTo(-5.2, 0.6);
    ctx.closePath();
    ctx.moveTo(7.2, -4.4);
    ctx.lineTo(5.2, 0.6);
    ctx.lineTo(9.2, 0.6);
    ctx.closePath();
    ctx.stroke();
  } else if (domainId === "ontology") {
    const pts = [
      [0, -6.5],
      [-6.2, 4.2],
      [6.2, 4.2],
    ] as const;
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(-6.2, 4.2);
    ctx.lineTo(6.2, 4.2);
    ctx.closePath();
    for (const [x, y] of pts) {
      ctx.moveTo(0, 0.5);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (const [x, y] of pts) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(0, 0.5, 2.1, 0, Math.PI * 2);
    ctx.fill();
  } else if (domainId === "data-analysis") {
    ctx.fillRect(-6.8, 1.5, 2.8, 5.2);
    ctx.fillRect(-1.6, -2, 2.8, 8.7);
    ctx.fillRect(3.6, -5.2, 2.8, 11.9);
    ctx.strokeStyle = "#fde68a";
    ctx.beginPath();
    ctx.moveTo(-6.8, -1.2);
    ctx.quadraticCurveTo(-0.5, -5.8, 6.2, -7.2);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.ellipse(0, -4.6, 6.4, 2.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-6.4, -4.6);
    ctx.lineTo(-6.4, 4.8);
    ctx.moveTo(6.4, -4.6);
    ctx.lineTo(6.4, 4.8);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0.2, 6.4, 2.3, 0, 0, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 4.8, 6.4, 2.5, 0, 0, Math.PI);
    ctx.stroke();
  }
  ctx.restore();
}

function drawWatchtowerSpire(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  unlocked: boolean,
  isSel: boolean,
  tSec: number,
) {
  ctx.save();
  ctx.translate(sx, sy);
  const col = unlocked ? "#5ce1e6" : "#fb923c";
  const glow = ctx.createRadialGradient(0, -10, 2, 0, -10, 26);
  glow.addColorStop(
    0,
    unlocked ? "rgba(92,225,230,0.42)" : "rgba(251,146,60,0.45)",
  );
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -10, 26, 0, Math.PI * 2);
  ctx.fill();
  if (unlocked) {
    const bg = ctx.createLinearGradient(0, -18, 0, -92);
    bg.addColorStop(0, "rgba(92,225,230,0.24)");
    bg.addColorStop(1, "rgba(92,225,230,0)");
    ctx.fillStyle = bg;
    ctx.fillRect(-5, -92, 10, 74);
  }
  ctx.fillStyle = "#182332";
  ctx.strokeStyle = isSel ? "#fff" : "#e6c67c";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.lineTo(8, 4);
  ctx.lineTo(12, 8);
  ctx.lineTo(-12, 8);
  ctx.lineTo(-8, 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const bob = Math.sin(tSec * 2.8) * 2.2;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(0, -22 + bob);
  ctx.lineTo(4.6, -13 + bob);
  ctx.lineTo(0, -4 + bob);
  ctx.lineTo(-4.6, -13 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(0, -13 + bob, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCourseCrest(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  courseId: string,
  hasLab: boolean,
  prog: ProgressState,
  isSel: boolean,
  scale = 1,
) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(scale, scale);
  const glowCol = prog === 2 ? "#4ade80" : prog === 1 ? "#5ce1e6" : "#e6c67c";
  const ringCol = prog === 2 ? "#4ade80" : prog === 1 ? "#38bdf8" : "#d8bc82";
  ctx.fillStyle = "rgba(8,14,22,0.42)";
  ctx.beginPath();
  ctx.arc(0, 3, 16.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(17,24,34,0.92)";
  ctx.strokeStyle = isSel ? "#fff" : ringCol;
  ctx.lineWidth = isSel ? 2.4 : 1.75;
  ctx.beginPath();
  ctx.arc(0, 0, 15.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (prog > 0) {
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      19,
      -Math.PI / 2,
      -Math.PI / 2 + (prog === 2 ? Math.PI * 2 : Math.PI * 1.18),
    );
    ctx.strokeStyle = glowCol;
    ctx.lineWidth = 2.3;
    ctx.lineCap = "round";
    ctx.stroke();
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (courseId === "agent-engineering") {
    ctx.strokeStyle = "#5ce1e6";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 7.6, -2.5, 0.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 7.6, 0.65, 3.5);
    ctx.stroke();
    ctx.fillStyle = "#fcd34d";
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (courseId === "rag-evidence-reranking") {
    ctx.strokeStyle = "#67e8f9";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(-2, -2, 5.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(2.4, 2.4);
    ctx.lineTo(7.4, 7.4);
    ctx.stroke();
  } else if (courseId === "ai-evaluation") {
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 7.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-3.2, 0.2);
    ctx.lineTo(-0.8, 2.8);
    ctx.lineTo(3.8, -2.6);
    ctx.stroke();
  } else if (courseId === "structured-prompt-contracts") {
    ctx.strokeStyle = "#e6c67c";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(7.5, -5.5);
    ctx.lineTo(6.8, 1.8);
    ctx.quadraticCurveTo(5.6, 6.8, 0, 9.5);
    ctx.quadraticCurveTo(-5.6, 6.8, -6.8, 1.8);
    ctx.lineTo(-7.5, -5.5);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = "#fef3c7";
    ctx.font = "700 9px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("{}", 0, 0.5);
  } else if (courseId === "agent-memory-and-protocols") {
    ctx.strokeStyle = "#c4b5fd";
    ctx.fillStyle = "rgba(196,181,253,0.22)";
    ctx.lineWidth = 1.4;
    for (const dy of [-4.8, 0, 4.8]) {
      ctx.beginPath();
      ctx.moveTo(0, dy - 3.2);
      ctx.lineTo(7.6, dy);
      ctx.lineTo(0, dy + 3.2);
      ctx.lineTo(-7.6, dy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (courseId === "multi-agent-orchestration-safety") {
    const pts = [
      [0, -6.8],
      [-6.6, 4.6],
      [6.6, 4.6],
    ] as const;
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -6.8);
    ctx.lineTo(-6.6, 4.6);
    ctx.lineTo(6.6, 4.6);
    ctx.closePath();
    ctx.stroke();
    pts.forEach(([px, py], i) => {
      ctx.fillStyle = i === 0 ? "#fde68a" : "#5ce1e6";
      ctx.beginPath();
      ctx.arc(px, py, 2.7, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (courseId === "deep-learning") {
    const L = [[-6.5, -5], [-6.5, 0], [-6.5, 5]] as const;
    const M = [[0, -3.5], [0, 3.5]] as const;
    const R = [[6.5, -5], [6.5, 0], [6.5, 5]] as const;
    ctx.strokeStyle = "rgba(244,198,118,0.55)";
    ctx.lineWidth = 1.05;
    for (const a of L) for (const b of M) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    for (const a of M) for (const b of R) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    for (const p of [...L, ...R]) { ctx.fillStyle = "#fcd34d"; ctx.beginPath(); ctx.arc(p[0], p[1], 1.8, 0, Math.PI * 2); ctx.fill(); }
    for (const p of M) { ctx.fillStyle = "#5ce1e6"; ctx.beginPath(); ctx.arc(p[0], p[1], 2.3, 0, Math.PI * 2); ctx.fill(); }
  } else if (courseId === "llm-engineering") {
    ctx.strokeStyle = "#f4c97a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-7.2, -5.8, 14.4, 11.6, 2.5);
    ctx.stroke();
    ctx.strokeStyle = "#93c5fd";
    ctx.beginPath();
    ctx.moveTo(-4.4, -2.4);
    ctx.lineTo(4.4, -2.4);
    ctx.moveTo(-4.4, 0.4);
    ctx.lineTo(2.4, 0.4);
    ctx.moveTo(-4.4, 3.2);
    ctx.lineTo(4.4, 3.2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = "#67e8f9";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-6.2, -6.2, 12.4, 12.4, 2);
    ctx.stroke();
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.moveTo(1.2, -4.5);
    ctx.lineTo(-2.8, 0.6);
    ctx.lineTo(0.2, 0.6);
    ctx.lineTo(-1.2, 4.5);
    ctx.lineTo(2.8, -0.6);
    ctx.lineTo(-0.2, -0.6);
    ctx.closePath();
    ctx.fill();
  }
  if (hasLab) {
    ctx.fillStyle = "#0e2230";
    ctx.strokeStyle = "#5ce1e6";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(11.5, -11.5, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#5ce1e6";
    ctx.beginPath();
    ctx.moveTo(11.5, -14.2);
    ctx.lineTo(13.6, -9.8);
    ctx.lineTo(9.4, -9.8);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawLessonWaypoint(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  prog: ProgressState,
  sig: NodeSignals | undefined,
  isSel: boolean,
  isHi: boolean,
  alpha: number,
  tSec: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy);
  const col = prog === 2 ? "#4ade80" : prog === 1 ? "#5ce1e6" : "#f5e3b8";
  const gr = ctx.createRadialGradient(0, -3, 1, 0, -3, 18);
  gr.addColorStop(
    0,
    prog === 2
      ? "rgba(74,222,128,0.34)"
      : prog === 1
        ? "rgba(92,225,230,0.36)"
        : "rgba(245,227,184,0.30)",
  );
  gr.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.arc(0, -3, 18, 0, Math.PI * 2);
  ctx.fill();

  const bob = Math.sin(tSec * 2.6 + sx * 0.04) * 1.8;
  ctx.fillStyle = "rgba(14,22,33,0.92)";
  ctx.strokeStyle = isSel || isHi ? "#fff" : col;
  ctx.lineWidth = isSel ? 2.0 : 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -16 + bob);
  ctx.lineTo(7.2, -4 + bob);
  ctx.lineTo(0, 5 + bob);
  ctx.lineTo(-7.2, -4 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(0, -11.5 + bob);
  ctx.lineTo(3.6, -4 + bob);
  ctx.lineTo(0, 1.4 + bob);
  ctx.lineTo(-3.6, -4 + bob);
  ctx.closePath();
  ctx.fill();

  // Real StudyLab personal note & memory blocker corner pips
  if (sig && sig.noteCount > 0) {
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(9.5, -10.5, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#09131d";
    ctx.font = "700 7.5px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("记", 9.5, -10);
  }
  if (sig && sig.blockerCount > 0) {
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.arc(-9.5, -10.5, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#09131d";
    ctx.font = "700 7.5px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("!", -9.5, -10);
  }
  ctx.restore();
}

export type PaintHudParams = {
  ctx: CanvasRenderingContext2D;
  data: AiIslandData;
  sim: FluidIslandSim;
  rect: MapRect;
  viewW: number;
  viewH: number;
  drawerInsetRight: number;
  camU: number;
  camV: number;
  zoom: number;
  tSec: number;
  nowMs: number;
  isNight: boolean;
  unlockedEast: boolean;
  eastUnlockAnim: { start: number; dur: number } | null;
  windTargetCourseId: string;
  courseProgress: Record<string, ProgressState>;
  lessonProgress: Record<string, ProgressState>;
  signalsByLessonId: ReadonlyMap<string, NodeSignals>;
  signalsByCourseId: ReadonlyMap<string, NodeSignals>;
  layer: "public" | "personal";
  personalNotes: readonly IslandPersonalNote[];
  personalRelations: readonly KnowledgeGraph["relations"][number][];
  showRelations: boolean;
  selected: IslandSelection;
  hovered: IslandHitNode | null;
};

function drawCurvedRelation(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
  alpha: number,
  dashed: boolean,
  arrow: "single" | "double" | "none",
  curveSign: number,
  midLabel?: string,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 18) return;
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const bend = Math.min(48, dist * 0.18) * curveSign;
  const cx = (x1 + x2) * 0.5 + nx * bend;
  const cy = (y1 + y2) * 0.5 + ny * bend;

  const pad = Math.min(20, dist * 0.22);
  const sx = x1 + ux * pad;
  const sy = y1 + uy * pad;
  const ex = x2 - ux * pad;
  const ey = y2 - uy * pad;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  if (dashed) ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(cx, cy, ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);

  const drawHead = (px: number, py: number, tx: number, ty: number) => {
    const tl = Math.hypot(tx, ty) || 1;
    const fx = tx / tl;
    const fy = ty / tl;
    const sz = Math.max(5.5, width * 3.1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - fx * sz - fy * sz * 0.55, py - fy * sz + fx * sz * 0.55);
    ctx.lineTo(px - fx * sz + fy * sz * 0.55, py - fy * sz - fx * sz * 0.55);
    ctx.closePath();
    ctx.fill();
  };

  if (arrow === "single" || arrow === "double") {
    drawHead(ex, ey, ex - cx, ey - cy);
  }
  if (arrow === "double") {
    drawHead(sx, sy, sx - cx, sy - cy);
  }

  if (midLabel) {
    const mx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
    const my = 0.25 * sy + 0.5 * cy + 0.25 * ey;
    ctx.font = "700 10px system-ui, sans-serif";
    const tw = ctx.measureText(midLabel).width;
    ctx.fillStyle = "rgba(12, 20, 30, 0.9)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(mx - tw * 0.5 - 6, my - 9, tw + 12, 18, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(midLabel, mx, my + 0.5);
  }
  ctx.restore();
}

export function paintLivingIslandHud(params: PaintHudParams): IslandHitNode[] {
  const {
    ctx,
    data,
    sim,
    rect,
    viewW,
    viewH,
    drawerInsetRight,
    camU,
    camV,
    zoom,
    tSec,
    nowMs,
    isNight,
    unlockedEast,
    eastUnlockAnim,
    windTargetCourseId,
    courseProgress,
    lessonProgress,
    signalsByLessonId,
    signalsByCourseId,
    layer,
    personalNotes,
    personalRelations,
    showRelations,
    selected,
    hovered,
  } = params;

  const isPersonal = layer === "personal";
  const personalNoteById = new Map(personalNotes.map((n) => [n.id, n]));

  const maxX = viewW - drawerInsetRight;
  const maxSafeX = viewW - drawerInsetRight - 22;
  const courseById = new Map(data.courses.map((c) => [c.id, c]));
  const allLessons = data.courses.flatMap((c) => c.lessons);
  const lessonById = new Map(allLessons.map((l) => [l.id, l]));

  // Focused course / lesson for highlighting real knowledge relationships
  const focusCourseId: string | null =
    hovered?.type === "course"
      ? hovered.id
      : hovered?.type === "lesson"
        ? hovered.data.courseId
        : selected?.type === "course"
          ? selected.id
          : selected?.type === "lesson"
            ? lessonById.get(selected.id)?.courseId ?? null
            : selected?.type === "concept"
              ? lessonById.get(selected.lessonId)?.courseId ?? null
              : null;

  const focusLessonId: string | null =
    hovered?.type === "lesson"
      ? hovered.id
      : selected?.type === "lesson"
        ? selected.id
        : selected?.type === "concept"
          ? selected.lessonId
          : null;

  // Nearest lesson for close-zoom concept orbital ring
  let activeMicroLesson: IslandLesson | null = null;
  let bestMD = 999;
  for (const l of allLessons) {
    if (l.ridge === "east" && !unlockedEast) continue;
    const d = Math.hypot((l.u - camU) * ISLAND_ASPECT, l.v - camV);
    if (d < bestMD) {
      bestMD = d;
      activeMicroLesson = l;
    }
  }
  const microT = activeMicroLesson
    ? smooth01(zoom + Math.max(0, 0.75 - bestMD * 4.5), 5.25, 6.75)
    : 0;

  const courseState = new Map<
    string,
    { enter: number; childT: number; parentIconA: number }
  >();
  for (const c of data.courses) {
    const d = Math.hypot((c.u - camU) * ISLAND_ASPECT, c.v - camV);
    const boost = Math.max(0, 0.65 - d * 1.4);
    // Show ALL unlocked courses immediately from 1.0x so the real curriculum & relations are never hidden
    const enter = 1;
    const childT = smooth01(zoom + boost, 2.85, 4.15);
    const parentIconA = enter * (1 - smooth01(childT, 0.22, 0.84));
    courseState.set(c.id, { enter, childT, parentIconA });
  }

  // ---- TIER 2: Fine Dotted Trails, Organic River Streamlines, Arched Stone Bridges, Shoreline Piers & Boats, Sub-Zone Names ----
  const tier2A = smooth01(zoom, 1.55, 2.35);
  if (tier2A > 0.04) {
    ctx.save();
    ctx.globalAlpha = tier2A * 0.62;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = isNight
      ? "rgba(135, 200, 210, 0.36)"
      : "rgba(68, 48, 28, 0.42)";
    ctx.lineWidth = 1.35;
    ctx.setLineDash([3.5, 6.5]);
    for (let tIdx = 0; tIdx < TRAIL_SPLINES.length; tIdx++) {
      if (tIdx >= 3 && tIdx <= 5 && !unlockedEast) continue;
      const pts = TRAIL_SPLINES[tIdx]!;
      ctx.beginPath();
      pts.forEach(([u, v], i) => {
        const [x, y] = uvToScreen(u, v, rect);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Organic Ghibli river streamlines & expanding lake ripples
  const waterVis = smooth01(zoom, 1.35, 2.35);
  if (waterVis > 0.03) {
    ctx.save();
    for (const rs of sim.riverStreamlines) {
      if (rs.trail.length < 4) continue;
      const env = Math.sin(clamp01(rs.age / rs.life) * Math.PI);
      if (env < 0.04) continue;
      const pts = rs.trail.map(([u, v]) => uvToScreen(u, v, rect));
      const head = pts[pts.length - 1]!;
      if (head[0] < -40 || head[0] > maxX + 40 || head[1] < -40 || head[1] > viewH + 40)
        continue;
      const left: [number, number][] = [];
      const right: [number, number][] = [];
      const maxW = (0.7 + 0.22 * Math.min(zoom, 5.0)) * env;
      for (let i = 0; i < pts.length; i++) {
        const frac = i / (pts.length - 1);
        const p0 = pts[Math.max(0, i - 1)]!;
        const p1 = pts[Math.min(pts.length - 1, i + 1)]!;
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l;
        const ny = dx / l;
        const hw = maxW * Math.sin(frac * Math.PI);
        left.push([pts[i]![0] + nx * hw, pts[i]![1] + ny * hw]);
        right.push([pts[i]![0] - nx * hw, pts[i]![1] - ny * hw]);
      }
      const grad = ctx.createLinearGradient(pts[0]![0], pts[0]![1], head[0], head[1]);
      const a = (isNight ? 0.34 : 0.44) * waterVis * env;
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(
        0.55,
        isNight
          ? `rgba(125,228,244,${(a * 0.85).toFixed(3)})`
          : `rgba(242,252,255,${a.toFixed(3)})`,
      );
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(left[0]![0], left[0]![1]);
      for (let i = 1; i < left.length; i++) ctx.lineTo(left[i]![0], left[i]![1]);
      for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i]![0], right[i]![1]);
      ctx.closePath();
      ctx.fill();
    }
    for (const lr of sim.lakeRipples) {
      const t = clamp01(lr.age / lr.life);
      const a = Math.sin(t * Math.PI) * (isNight ? 0.24 : 0.32) * waterVis;
      if (a < 0.02) continue;
      const [sx, sy] = uvToScreen(lr.u, lr.v, rect);
      if (sx < -40 || sx > maxX + 40 || sy < -40 || sy > viewH + 40) continue;
      const rad = (2.5 + t * 14.0) * (0.55 + 0.25 * Math.min(zoom, 4.5));
      ctx.strokeStyle = isNight
        ? `rgba(128,224,242,${a.toFixed(3)})`
        : `rgba(244,252,255,${a.toFixed(3)})`;
      ctx.lineWidth = 1.05 * (1 - t * 0.4);
      ctx.beginPath();
      ctx.ellipse(sx, sy, rad, rad * 0.58, 0.15, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Hand-inked arched stone river bridges
  if (tier2A > 0.04) {
    ctx.save();
    ctx.globalAlpha = tier2A * 0.9;
    for (const br of RIVER_BRIDGES) {
      const [sx, sy] = uvToScreen(br.u, br.v, rect);
      if (sx < -60 || sx > maxX + 60 || sy < -60 || sy > viewH + 60) continue;
      const len = br.spanU * rect.w;
      const wid = Math.max(7, len * 0.34);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(br.angle);
      ctx.fillStyle = "rgba(14, 34, 48, 0.38)";
      ctx.beginPath();
      ctx.roundRect(-len * 0.52 + 3, -wid * 0.45 + 4, len * 1.04, wid * 0.96, 4);
      ctx.fill();
      ctx.fillStyle = isNight ? "#485664" : "#decda8";
      ctx.strokeStyle = isNight ? "#121c26" : "#3a2b1d";
      ctx.lineWidth = Math.max(1.1, len * 0.032);
      ctx.beginPath();
      ctx.moveTo(-len * 0.54, -wid * 0.48);
      ctx.quadraticCurveTo(0, -wid * 0.64, len * 0.54, -wid * 0.48);
      ctx.lineTo(len * 0.54, wid * 0.48);
      ctx.quadraticCurveTo(0, wid * 0.32, -len * 0.54, wid * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = isNight ? "rgba(18,28,38,0.65)" : "rgba(62,46,30,0.52)";
      ctx.lineWidth = 0.9;
      for (let i = 1; i < 6; i++) {
        const tx = -len * 0.46 + (i / 6) * len * 0.92;
        ctx.beginPath();
        ctx.moveTo(tx, -wid * 0.44);
        ctx.lineTo(tx, wid * 0.4);
        ctx.stroke();
      }
      ctx.fillStyle = isNight ? "#5d6e7e" : "#efe2c2";
      ctx.strokeStyle = isNight ? "#111a24" : "#3b2c1e";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.roundRect(-len * 0.54, -wid * 0.56, len * 1.08, wid * 0.22, 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(-len * 0.54, wid * 0.34, len * 1.08, wid * 0.22, 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // Shoreline wooden piers & bobbing sailboats
  const pierA = tier2A * (1 - smooth01(zoom, 4.2, 5.5));
  if (pierA > 0.04) {
    ctx.save();
    ctx.globalAlpha = pierA * 0.92;
    data.ports.forEach((pt, i) => {
      const [sx, sy] = uvToScreen(pt.pierU, pt.pierV, rect);
      if (sx < -60 || sx > maxX + 60 || sy < -60 || sy > viewH + 60) return;
      const sc = Math.min(1.85, 0.45 + 0.3 * zoom);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(pt.pierAngle);
      ctx.fillStyle = "rgba(10,30,42,0.30)";
      ctx.fillRect(-4 * sc + 2, -3.2 * sc + 2, 22 * sc, 6.4 * sc);
      ctx.fillStyle = isNight ? "#4f4338" : "#a98356";
      ctx.strokeStyle = isNight ? "#181410" : "#3a291a";
      ctx.lineWidth = 0.95;
      ctx.fillRect(-4 * sc, -3.2 * sc, 22 * sc, 6.4 * sc);
      ctx.strokeRect(-4 * sc, -3.2 * sc, 22 * sc, 6.4 * sc);
      for (let k = 0; k <= 16; k += 4) {
        ctx.beginPath();
        ctx.moveTo(k * sc, -3.2 * sc);
        ctx.lineTo(k * sc, 3.2 * sc);
        ctx.stroke();
      }
      ctx.restore();

      const bobY = Math.sin(tSec * 2.1 + i * 1.9) * 1.6;
      const rock = Math.sin(tSec * 1.6 + i * 2.4) * 0.08;
      const bx = sx + Math.cos(pt.pierAngle + 0.35) * 26 * sc;
      const by = sy + Math.sin(pt.pierAngle + 0.35) * 22 * sc + bobY;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rock);
      ctx.strokeStyle = isNight ? "rgba(120,210,230,0.35)" : "rgba(255,255,255,0.48)";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.ellipse(0, 3 * sc, 8.5 * sc, 2.8 * sc, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = isNight ? "#5a4232" : "#8c5c36";
      ctx.strokeStyle = "#2b1d12";
      ctx.beginPath();
      ctx.moveTo(-6.5 * sc, 0);
      ctx.lineTo(6.5 * sc, 0);
      ctx.lineTo(4.2 * sc, 3.2 * sc);
      ctx.lineTo(-4.2 * sc, 3.2 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isNight ? "#cbd5e1" : "#faf4e2";
      ctx.beginPath();
      ctx.moveTo(0, -10.5 * sc);
      ctx.quadraticCurveTo(5.5 * sc, -4.8 * sc, 0.5 * sc, -0.5 * sc);
      ctx.lineTo(-1 * sc, -0.5 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });
    ctx.restore();
  }

  // Classic geographic sub-zone names (1.55x -> 4.4x)
  const subLabelA = smooth01(zoom, 1.55, 2.15) * (1 - smooth01(zoom, 3.35, 4.45));
  if (subLabelA > 0.04) {
    ctx.save();
    ctx.font = "600 12.5px ui-serif, Georgia, 'Songti SC', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const lb of GEO_SUBLABELS) {
      if (lb.ridge === "east" && !unlockedEast) continue;
      const [sx, sy] = uvToScreen(lb.u, lb.v, rect);
      if (sx < 50 || sx > maxSafeX || sy < 72 || sy > viewH - 94) continue;
      ctx.globalAlpha = subLabelA * 0.76;
      ctx.lineWidth = 3.0;
      ctx.strokeStyle = isNight ? "rgba(8, 16, 26, 0.78)" : "rgba(248, 240, 218, 0.72)";
      ctx.strokeText(lb.text, sx, sy);
      ctx.fillStyle = isNight ? "#9ad8e6" : "#3b2c1a";
      ctx.fillText(lb.text, sx, sy);
    }
    ctx.restore();
  }

  // ---- TIER 3: Engraved Sheikah Compass Rings & Sightlines ----
  for (const c of data.courses) {
    if (c.ridge === "east" && !unlockedEast) continue;
    const cs = courseState.get(c.id)!;
    const plazaA = smooth01(cs.childT, 0.08, 0.75);
    if (plazaA < 0.04) continue;
    const [cx, cy] = uvToScreen(c.u, c.v, rect);
    if (cx < -320 || cx > maxX + 320 || cy < -320 || cy > viewH + 320) continue;

    ctx.save();
    ctx.globalAlpha = plazaA;
    for (const l of c.lessons) {
      const [lx, ly] = uvToScreen(l.u, l.v, rect);
      const dx = lx - cx;
      const dy = ly - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const bend = (l.seed % 2 === 0 ? 1 : -1) * 0.13 * dist;
      const mx = (cx + lx) * 0.5 - (dy / dist) * bend;
      const my = (cy + ly) * 0.5 + (dx / dist) * bend;
      ctx.strokeStyle = isNight ? "rgba(130, 224, 232, 0.42)" : "rgba(246, 232, 188, 0.62)";
      ctx.lineWidth = 1.45;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(mx, my, lx, ly);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = isNight ? "rgba(92,225,230,0.34)" : "rgba(245,226,174,0.48)";
    ctx.lineWidth = 1.15;
    ctx.setLineDash([6, 7]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 0.044 * rect.w, 0.066 * rect.h, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const hubR = Math.max(14, 0.0085 * rect.w);
    const hubG = ctx.createRadialGradient(cx, cy, 2, cx, cy, hubR * 1.4);
    hubG.addColorStop(0, isNight ? "rgba(12, 28, 42, 0.56)" : "rgba(250, 238, 206, 0.42)");
    hubG.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = hubG;
    ctx.beginPath();
    ctx.arc(cx, cy, hubR * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = c.labTitle
      ? isNight ? "rgba(92,225,230,0.75)" : "rgba(32,148,168,0.72)"
      : isNight ? "rgba(230,198,124,0.75)" : "rgba(154,114,48,0.72)";
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, hubR * 0.58, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * hubR * 0.62, cy + Math.sin(a) * hubR * 0.62);
      ctx.lineTo(cx + Math.cos(a) * hubR * 1.24, cy + Math.sin(a) * hubR * 1.24);
      ctx.stroke();
    }
    for (const l of c.lessons) {
      const [lx, ly] = uvToScreen(l.u, l.v, rect);
      if (lx < -40 || lx > maxX + 40 || ly < -40 || ly > viewH + 40) continue;
      const prog = lessonProgress[l.id] ?? 0;
      ctx.strokeStyle =
        prog === 2
          ? "rgba(74,222,128,0.68)"
          : prog === 1
            ? "rgba(92,225,230,0.70)"
            : "rgba(245,227,184,0.68)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(lx, ly + 5, 13.5, 6.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- TIER 4: Counter-Rotating Ground Sheikah Ring & Warm Lantern Wisps ----
  if (activeMicroLesson && microT > 0.04) {
    const [lcx, lcy] = uvToScreen(activeMicroLesson.u, activeMicroLesson.v, rect);
    const rad = 136 * (0.72 + 0.28 * microT);
    ctx.save();
    ctx.globalAlpha = microT;
    const vg = ctx.createRadialGradient(lcx, lcy, 18, lcx, lcy, rad * 1.85);
    vg.addColorStop(0, isNight ? "rgba(6, 16, 26, 0.62)" : "rgba(14, 24, 30, 0.44)");
    vg.addColorStop(0.62, isNight ? "rgba(6, 16, 26, 0.30)" : "rgba(14, 24, 30, 0.16)");
    vg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = vg;
    ctx.beginPath();
    ctx.arc(lcx, lcy, rad * 1.85, 0, Math.PI * 2);
    ctx.fill();

    const pulse = 0.72 + Math.sin(tSec * 2.2) * 0.2;
    ctx.save();
    ctx.translate(lcx, lcy);
    ctx.rotate(-tSec * 0.09);
    ctx.strokeStyle = isNight
      ? `rgba(92,225,230,${(0.45 * pulse).toFixed(3)})`
      : `rgba(244,218,148,${(0.5 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, rad * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * rad * 0.56, Math.sin(a) * rad * 0.56);
      ctx.lineTo(Math.cos(a) * rad * 0.66, Math.sin(a) * rad * 0.66);
      ctx.stroke();
    }
    ctx.restore();

    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI * 0.5 + Math.PI * 0.25;
      const lx = lcx + Math.cos(a) * rad * 0.76;
      const ly = lcy + Math.sin(a) * rad * 0.76;
      const fl = 0.84 + Math.sin(tSec * 4.5 + k * 2.1) * 0.16;
      const pool = ctx.createRadialGradient(lx, ly, 1, lx, ly, (isNight ? 32 : 18) * fl);
      pool.addColorStop(0, isNight ? "rgba(145,245,250,0.75)" : "rgba(255,232,160,0.62)");
      pool.addColorStop(1, "rgba(255,200,100,0)");
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.arc(lx, ly, (isNight ? 32 : 18) * fl, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- LIVING FLORA: River Reeds, Verified Swaying Meadow Grass & Wildflowers, Drifting Motes ----
  const reedA = smooth01(zoom, 2.8, 4.8);
  if (reedA > 0.03) {
    ctx.save();
    ctx.lineCap = "round";
    for (const rd of RIVER_REEDS) {
      const [sx, sy] = uvToScreen(rd.u, rd.v, rect);
      if (sx < -20 || sx > maxX + 20 || sy < -20 || sy > viewH + 20) continue;
      const sway = Math.sin(tSec * 2.8 + rd.seed * 0.7) * 3.8 + sim.windDir[0] * 3.5;
      const sc = 0.65 + 0.16 * Math.min(zoom, 6.5);
      ctx.globalAlpha = reedA * 0.78;
      ctx.strokeStyle = isNight ? "#2a6b60" : "#446e2b";
      ctx.lineWidth = 1.25;
      for (let b = -1; b <= 1; b++) {
        const bx = sx + b * 2.4 * sc;
        const h = (9.5 + (b === 0 ? 3 : 0)) * sc;
        ctx.beginPath();
        ctx.moveTo(bx, sy);
        ctx.quadraticCurveTo(bx + sway * 0.4, sy - h * 0.55, bx + sway + b * 2.5, sy - h);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  const tuftA = smooth01(zoom, 2.9, 5.1);
  if (tuftA > 0.02) {
    const gEnv = breathingGust(tSec);
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 0; i < AI_ISLAND_MEADOW_TUFTS.length; i++) {
      const [tu, tv, kind] = AI_ISLAND_MEADOW_TUFTS[i]!;
      const sx = rect.x0 + tu * rect.w;
      const sy = rect.y0 + tv * rect.h;
      if (sx < -20 || sx > maxX + 20 || sy < -20 || sy > viewH + 20) continue;
      const frontW = fbm2D(tu * ISLAND_ASPECT * 4.8 + tSec * 0.08, tv * 4.8 - tSec * 0.06) * 1.35;
      const gust =
        (Math.sin(
          (tu * ISLAND_ASPECT * sim.windDir[0] + tv * sim.windDir[1]) * 15.0 +
            frontW * 4.2 -
            tSec * 1.75,
        ) *
          0.5 +
          0.5) *
        (0.45 + 0.65 * gEnv);
      const flutter = (fbm2D(tu * 36 + tSec * 1.9, tv * 36 - tSec * 1.3) - 0.5) * 0.9;
      const scale = clamp01((zoom - 2.4) / 4.2) * 0.9 + 0.45;
      const hBase = (6.8 + kind * 5.2) * scale;
      const leanX = sim.windDir[0] * (2.6 + gust * 8.6 + flutter * 2.2) * scale;
      const leanY = sim.windDir[1] * (1.4 + gust * 3.8) * scale;

      ctx.globalAlpha = tuftA * (0.52 + 0.3 * gust);
      ctx.strokeStyle = isNight
        ? kind > 0.5 ? "#3b8078" : "#285d5c"
        : kind > 0.62 ? "#4a7626" : kind > 0.28 ? "#63902c" : "#3a5c22";
      ctx.lineWidth = 1.1;
      for (let b = -1; b <= 1; b++) {
        const bx = sx + b * 2.8 * scale;
        const bh = hBase * (b === 0 ? 1.1 : 0.82);
        ctx.beginPath();
        ctx.moveTo(bx, sy);
        ctx.quadraticCurveTo(
          bx + leanX * 0.35 + b * 0.9,
          sy - bh * 0.58,
          bx + leanX + b * 2.2 * scale,
          sy - bh + leanY * 0.35,
        );
        ctx.stroke();
      }
      if (kind > 0.74) {
        const fx = sx + leanX * 1.05;
        const fy = sy - hBase * 1.12 + leanY * 0.35;
        ctx.fillStyle = isNight
          ? "#7dd3fc"
          : kind > 0.9 ? "#fffbeb" : kind > 0.82 ? "#fde047" : "#bae6fd";
        ctx.beginPath();
        ctx.arc(fx, fy, 1.65 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  const moteA = smooth01(zoom, 4.6, 6.4);
  if (moteA > 0.03) {
    ctx.save();
    for (let i = 0; i < 38; i++) {
      const mx =
        (hash1(i * 19 + 1) * maxX +
          tSec * (14 + (i % 5) * 4) * (sim.windDir[0] || 0.4) +
          maxX * 4) %
        Math.max(1, maxX);
      const my =
        (hash1(i * 31 + 7) * viewH +
          tSec * (10 + (i % 4) * 3) * (sim.windDir[1] || -0.6) +
          Math.sin(tSec * 1.8 + i) * 18 +
          viewH * 4) %
        Math.max(1, viewH);
      const pulse = 0.45 + Math.sin(tSec * 3.4 + i * 1.7) * 0.45;
      ctx.globalAlpha = moteA * pulse * (isNight ? 0.85 : 0.62);
      ctx.fillStyle = isNight ? "#9ef9e0" : "#fef3c7";
      ctx.beginPath();
      ctx.arc(mx, my, isNight ? 2.6 : 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- TIER 1 MACRO REGION CALLIGRAPHY ----
  const macroTitleA = 1 - smooth01(zoom, 1.3, 1.85);
  if (macroTitleA > 0.05) {
    ctx.save();
    ctx.font = "700 15px ui-serif, Georgia, 'Songti SC', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const rt of [
      { u: 0.275, v: 0.655, text: "西 脉 · 应 用 绿 洲", show: true },
      { u: 0.725, v: 0.495, text: "东 脉 · 原 理 雪 峰", show: unlockedEast },
    ]) {
      if (!rt.show) continue;
      const [rx, ry] = uvToScreen(rt.u, rt.v, rect);
      ctx.globalAlpha = macroTitleA * 0.85;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "rgba(16, 24, 34, 0.72)";
      ctx.strokeText(rt.text, rx, ry);
      ctx.fillStyle = "#f4dfb2";
      ctx.fillText(rt.text, rx, ry);
    }
    ctx.restore();
  }

  // ---- VOLUMETRIC EAST-RIDGE CLOUD SEA ----
  if (!unlockedEast || eastUnlockAnim) {
    let wp = 0;
    if (eastUnlockAnim) {
      const p = Math.min(1, (nowMs - eastUnlockAnim.start) / eastUnlockAnim.dur);
      wp = 1 - Math.pow(1 - p, 2.2);
    }
    const cloudSprite = getCloudSprite();
    ctx.save();
    for (const ec of EAST_CLOUDS) {
      const driftU = Math.sin(tSec * 0.35 + ec.phase) * 0.006;
      const driftV = Math.cos(tSec * 0.3 + ec.phase) * 0.005;
      let a = isNight ? 0.62 : 0.9;
      let pu = 0;
      let pv = 0;
      if (wp > 0) {
        const pass = clamp01((wp * 0.62 - ec.dist + 0.08) / 0.14);
        a *= 1 - pass;
        const ang = Math.atan2(ec.v - 0.675, ec.u - 0.745);
        pu = Math.cos(ang) * pass * 0.14;
        pv = Math.sin(ang) * pass * 0.14;
      }
      if (a < 0.02) continue;
      const [sx, sy] = uvToScreen(ec.u + driftU + pu, ec.v + driftV + pv, rect);
      const sz = ec.r * rect.w;
      ctx.globalAlpha = a;
      ctx.drawImage(cloudSprite, sx - sz * 0.5, sy - sz * 0.44, sz, sz * 0.88);
    }
    ctx.restore();
  }

  // ---- CURL-NOISE FLUID GUIDING WIND RIBBONS & FALLING HAND-INKED LEAVES ----
  ctx.save();
  for (const w of sim.windWisps) {
    if (w.age <= 0 || w.trail.length < 5) continue;
    const ratio = clamp01(w.age / w.life);
    const lifeEnv = Math.sin(ratio * Math.PI);
    if (lifeEnv < 0.03) continue;
    const pts = w.trail.map(([u, v]) => uvToScreen(u, v, rect));
    const head = pts[pts.length - 1]!;
    if (head[0] < -120 || head[0] > maxX + 120 || head[1] < -120 || head[1] > viewH + 120)
      continue;

    const left: [number, number][] = [];
    const right: [number, number][] = [];
    const widthScale = (0.82 + 0.15 * Math.min(zoom, 5.0)) * lifeEnv;
    for (let i = 0; i < pts.length; i++) {
      const frac = i / (pts.length - 1);
      const p0 = pts[Math.max(0, i - 1)]!;
      const p1 = pts[Math.min(pts.length - 1, i + 1)]!;
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      const profile = Math.pow(Math.sin(frac * Math.PI), 0.9) * (0.35 + 0.65 * frac);
      const hw = w.maxW * profile * widthScale;
      left.push([pts[i]![0] + nx * hw, pts[i]![1] + ny * hw]);
      right.push([pts[i]![0] - nx * hw, pts[i]![1] - ny * hw]);
    }
    const pStart = pts[0]!;
    const grad = ctx.createLinearGradient(pStart[0], pStart[1], head[0], head[1]);
    const peakA = (isNight ? 0.8 : 0.76) * Math.pow(lifeEnv, 0.72);
    if (w.tint === "aqua" || isNight) {
      grad.addColorStop(0.0, "rgba(180,248,255,0)");
      grad.addColorStop(0.42, `rgba(175,244,252,${(peakA * 0.64).toFixed(3)})`);
      grad.addColorStop(0.84, `rgba(246,254,255,${peakA.toFixed(3)})`);
      grad.addColorStop(1.0, "rgba(255,255,255,0)");
    } else {
      grad.addColorStop(0.0, "rgba(255,253,240,0)");
      grad.addColorStop(0.42, `rgba(248,253,246,${(peakA * 0.62).toFixed(3)})`);
      grad.addColorStop(0.84, `rgba(255,255,252,${peakA.toFixed(3)})`);
      grad.addColorStop(1.0, "rgba(255,255,255,0)");
    }
    ctx.save();
    ctx.shadowColor = isNight ? "rgba(92,225,230,0.38)" : "rgba(255,255,246,0.38)";
    ctx.shadowBlur = 4.5;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(left[0]![0], left[0]![1]);
    for (let i = 1; i < left.length; i++) ctx.lineTo(left[i]![0], left[i]![1]);
    for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i]![0], right[i]![1]);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  for (const lf of sim.windLeaves) {
    const env = Math.sin(clamp01(lf.age / lf.life) * Math.PI);
    if (env < 0.04) continue;
    const [sx, sy] = uvToScreen(lf.u, lf.v, rect);
    if (sx < -20 || sx > maxX + 20 || sy < -20 || sy > viewH + 20) continue;
    const sz = lf.size * (0.68 + 0.14 * Math.min(zoom, 6.0)) * (0.55 + 0.45 * env);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(lf.rot);
    ctx.scale(1, Math.max(0.24, Math.abs(Math.cos(lf.rot * 1.15 + lf.flipPhase))));
    ctx.globalAlpha = 0.86 * env;
    ctx.fillStyle = isNight ? "#86efac" : lf.color;
    ctx.strokeStyle = isNight ? "rgba(15,40,42,0.55)" : "rgba(42,58,24,0.52)";
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(-sz, 0);
    ctx.quadraticCurveTo(0, -sz * 0.54, sz, 0);
    ctx.quadraticCurveTo(0, sz * 0.54, -sz, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // ---- PERSONAL KNOWLEDGE RELATIONS (when viewing `我的知识` on the living island) ----
  if (isPersonal && showRelations && personalNotes.length > 0) {
    const focusNoteId =
      hovered?.type === "personalNote"
        ? hovered.id
        : selected?.type === "personalNote"
          ? selected.id
          : null;
    personalRelations.forEach((rel, idx) => {
      const fn = personalNoteById.get(rel.fromId);
      const tn = personalNoteById.get(rel.toId);
      if (!fn || !tn) return;
      const [x1, y1] = uvToScreen(fn.u, fn.v, rect);
      const [x2, y2] = uvToScreen(tn.u, tn.v, rect);
      const hi = focusNoteId === fn.id || focusNoteId === tn.id;
      const color =
        rel.kind === "prerequisite"
          ? "#e6c67c"
          : rel.kind === "application"
            ? "#4ade80"
            : "#a78bfa";
      const label = hi
        ? rel.kind === "prerequisite"
          ? "先修"
          : rel.kind === "application"
            ? "应用"
            : "相关"
        : undefined;
      drawCurvedRelation(
        ctx,
        x1,
        y1,
        x2,
        y2,
        color,
        hi ? 2.4 : 1.6,
        hi ? 0.94 : 0.72,
        rel.kind === "related",
        rel.kind === "related" ? "none" : "single",
        idx % 2 === 0 ? 1 : -1,
        label,
      );
    });
  }

  // ---- REAL KNOWLEDGE RELATIONSHIP NETWORK (Course Prerequisite / Application / Contrast) ----
  const courseRelFade = (1 - smooth01(zoom, 3.6, 5.2)) * (isPersonal ? 0.35 : 1);
  if (showRelations && courseRelFade > 0.04) {
    data.courseRelations.forEach((rel, idx) => {
      const fromC = courseById.get(rel.fromCourseId);
      const toC = courseById.get(rel.toCourseId);
      if (!fromC || !toC) return;
      if ((fromC.ridge === "east" || toC.ridge === "east") && !unlockedEast) {
        return;
      }
      const [x1, y1] = uvToScreen(fromC.u, fromC.v, rect);
      const [x2, y2] = uvToScreen(toC.u, toC.v, rect);
      const isConnected =
        focusCourseId !== null &&
        (rel.fromCourseId === focusCourseId || rel.toCourseId === focusCourseId);
      const color =
        rel.kind === "prerequisite"
          ? "#e6c67c"
          : rel.kind === "application"
            ? "#4ade80"
            : "#5ce1e6";
      const baseAlpha =
        focusCourseId !== null
          ? isConnected
            ? 0.92
            : 0.14
          : rel.kind === "prerequisite"
            ? 0.54
            : 0.36;
      const width = isConnected ? 2.4 : rel.kind === "prerequisite" ? 1.6 : 1.3;
      const label = isConnected
        ? rel.kind === "prerequisite"
          ? "先修"
          : rel.kind === "application"
            ? "应用"
            : "对照"
        : undefined;
      drawCurvedRelation(
        ctx,
        x1,
        y1,
        x2,
        y2,
        color,
        width,
        baseAlpha * courseRelFade,
        rel.kind === "contrast",
        rel.kind === "contrast" ? "double" : "single",
        idx % 2 === 0 ? 1 : -1,
        label,
      );
    });
  }

  // ---- LESSON-LEVEL KNOWLEDGE RELATIONSHIPS (Within-Course Progression + Cross-Course Application/Contrast) ----
  const lessonRelVis = smooth01(zoom, 2.95, 4.1) * (1 - microT * 0.65);
  if (showRelations && lessonRelVis > 0.04) {
    // 1. Within-course lesson sequence (L1 -> L2 -> L3)
    for (const c of data.courses) {
      if (c.ridge === "east" && !unlockedEast) continue;
      for (let i = 0; i < c.lessons.length - 1; i++) {
        const a = c.lessons[i]!;
        const b = c.lessons[i + 1]!;
        const [x1, y1] = uvToScreen(a.u, a.v, rect);
        const [x2, y2] = uvToScreen(b.u, b.v, rect);
        if (
          Math.max(x1, x2) < -40 ||
          Math.min(x1, x2) > maxX + 40 ||
          Math.max(y1, y2) < -40 ||
          Math.min(y1, y2) > viewH + 40
        ) {
          continue;
        }
        const hi =
          focusLessonId === a.id ||
          focusLessonId === b.id ||
          focusCourseId === c.id;
        drawCurvedRelation(
          ctx,
          x1,
          y1,
          x2,
          y2,
          "#e6c67c",
          hi ? 1.7 : 1.15,
          (hi ? 0.68 : 0.34) * lessonRelVis,
          false,
          "single",
          0.6,
        );
      }
    }

    // 2. Real intra-AI cross-lesson Application / Contrast arcs
    data.links.forEach((lk, idx) => {
      if (lk.fromDomainId !== "ai-agents" || lk.toDomainId !== "ai-agents") return;
      const fl = lessonById.get(lk.fromLessonId);
      const tl = lessonById.get(lk.toLessonId);
      if (!fl || !tl) return;
      if ((fl.ridge === "east" || tl.ridge === "east") && !unlockedEast) return;
      const [x1, y1] = uvToScreen(fl.u, fl.v, rect);
      const [x2, y2] = uvToScreen(tl.u, tl.v, rect);
      const hi =
        focusLessonId !== null &&
        (lk.fromLessonId === focusLessonId || lk.toLessonId === focusLessonId);
      const color = lk.kind === "application" ? "#4ade80" : "#5ce1e6";
      drawCurvedRelation(
        ctx,
        x1,
        y1,
        x2,
        y2,
        color,
        hi ? 2.4 : 1.25,
        (hi ? 0.92 : focusLessonId ? 0.14 : 0.42) * lessonRelVis,
        lk.kind !== "application",
        lk.kind === "application" ? "single" : "double",
        idx % 2 === 0 ? 1 : -1,
        hi ? (lk.kind === "application" ? "应用" : "对照") : undefined,
      );
    });
  }

  // ---- INTERACTIVE LANDMARKS, WAYPOINTS & CLOSE-ZOOM REAL CONCEPT RING ----
  const hits: IslandHitNode[] = [];
  const placed: { x: number; y: number; w: number; h: number }[] = [];

  // 4 Neighboring Domain Ports
  const portA = 1 - smooth01(zoom, 2.1, 3.0);
  if (portA > 0.06) {
    for (const pt of data.ports) {
      const [sx, sy] = uvToScreen(pt.u, pt.v, rect);
      if (sx < 40 || sx > maxSafeX || sy < 72 || sy > viewH - 96) continue;
      const isHi =
        (hovered?.type === "port" && hovered.id === pt.domainId) ||
        (selected?.type === "port" && selected.id === pt.domainId);
      ctx.save();
      ctx.globalAlpha = portA;
      drawDomainCrestPort(ctx, sx, sy, pt.domainId, pt.color, isHi);
      ctx.restore();
      drawPlaque(
        ctx,
        pt.name,
        sx,
        sy + 22,
        "600 10.5px system-ui, sans-serif",
        pt.color,
        portA * 0.92,
        placed,
        false,
        false,
      );
      hits.push({ type: "port", id: pt.domainId, data: pt, sx, sy, r: 18, prio: 8 });
    }
  }

  // Tier 1 & 2 Course Crests & Watchtower Spires
  for (const c of data.courses) {
    const locked = c.ridge === "east" && !unlockedEast;
    if (locked && !c.isRoot) continue;
    const cs = courseState.get(c.id)!;
    const prog = courseProgress[c.id] ?? 0;
    const cSig = signalsByCourseId.get(c.id);
    const hasPersonalTouch =
      prog >= 1 || (cSig?.noteCount ?? 0) > 0 || (cSig?.blockerCount ?? 0) > 0;
    const personalDim = isPersonal && !hasPersonalTouch ? 0.36 : 1;
    const iconA = (locked ? 1 : cs.parentIconA) * personalDim;
    if (iconA < 0.04) continue;
    const [sx, sy] = uvToScreen(c.u, c.v, rect);
    if (sx < 44 || sx > maxSafeX || sy < 74 || sy > viewH - 96) continue;
    const isSel = selected?.type === "course" && selected.id === c.id;
    const isWT = c.id === windTargetCourseId;

    ctx.save();
    ctx.globalAlpha = iconA;
    if (c.kind === "statue") {
      drawWatchtowerSpire(ctx, sx, sy, !locked, isSel || isWT, tSec);
    } else {
      drawCourseCrest(
        ctx,
        sx,
        sy,
        c.id,
        Boolean(c.labTitle),
        courseProgress[c.id] ?? 0,
        isSel || isWT,
        0.84 + 0.16 * iconA,
      );
    }
    ctx.restore();

    const lbl =
      locked && c.isRoot
        ? `${c.shortLabel} · 解锁东麓`
        : isWT
          ? `༄ ${c.shortLabel}`
          : c.shortLabel;
    drawPlaque(
      ctx,
      lbl,
      sx,
      sy + (c.kind === "statue" ? 19 : 25),
      "700 11.4px system-ui, sans-serif",
      locked ? "#fdba74" : isWT ? "#7df9ff" : "#f6edd8",
      iconA,
      placed,
      isWT || isSel || c.kind === "statue",
      true,
    );
    hits.push({
      type: "course",
      id: c.id,
      data: c,
      sx,
      sy,
      r: 22,
      prio: c.kind === "statue" ? 14 : 11,
    });
  }

  // Tier 3 Lesson Waypoints & Receded Territory Watermarks
  for (const c of data.courses) {
    const cs = courseState.get(c.id)!;
    if ((c.ridge === "east" && !unlockedEast) || cs.childT < 0.14) continue;
    const childA = smooth01(cs.childT, 0.14, 0.78);
    const [cx, cy] = uvToScreen(c.u, c.v, rect);
    const wmY = cy - 0.072 * rect.h;
    if (
      cx > 60 &&
      cx < maxSafeX &&
      wmY > 74 &&
      wmY < viewH - 94 &&
      childA * (1 - microT * 0.72) > 0.1
    ) {
      ctx.save();
      ctx.globalAlpha = 0.88 * childA * (1 - microT * 0.72);
      ctx.font = "700 13.5px ui-serif, Georgia, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "rgba(14,20,28,0.78)";
      ctx.strokeText(`〔 ${c.shortLabel} 〕`, cx, wmY);
      ctx.fillStyle = "#f4dfb0";
      ctx.fillText(`〔 ${c.shortLabel} 〕`, cx, wmY);
      ctx.restore();
    }
    for (const l of c.lessons) {
      const [lx, ly] = uvToScreen(l.u, l.v, rect);
      if (lx < 40 || lx > maxSafeX || ly < 74 || ly > viewH - 96) continue;
      const isMicro =
        activeMicroLesson !== null && activeMicroLesson.id === l.id && microT > 0.08;
      const la = isMicro ? 1 : childA * (1 - microT * 0.68);
      if (la < 0.08) continue;
      drawLessonWaypoint(
        ctx,
        lx,
        ly,
        lessonProgress[l.id] ?? 0,
        signalsByLessonId.get(l.id),
        selected?.type === "lesson" && selected.id === l.id,
        hovered?.type === "lesson" && hovered.id === l.id,
        la,
        tSec,
      );
      if (!(isMicro && microT > 0.35)) {
        drawPlaque(
          ctx,
          `L${l.index} ${l.shortLabel}`,
          lx,
          ly + 21,
          "700 11.2px system-ui, sans-serif",
          "#f6edd8",
          la,
          placed,
          selected?.type === "lesson" && selected.id === l.id,
          isMicro,
        );
      }
      hits.push({ type: "lesson", id: l.id, data: l, sx: lx, sy: ly, r: 20, prio: 15 });
    }
  }

  // Close-Zoom Real Concept Orbital Ring (real `lesson.concepts` + directional relationship rays to target courses/lessons)
  if (activeMicroLesson && microT > 0.05) {
    const l = activeMicroLesson;
    const [lcx, lcy] = uvToScreen(l.u, l.v, rect);
    const easeM = 1 - Math.pow(1 - microT, 2.3);
    // Dynamically bound orbital radius so concept nodes NEVER clip against top HUD or bottom controls
    const availR = Math.min(lcy - 88, viewH - lcy - 92, lcx - 72, maxX - lcx - 72);
    const rSec = Math.max(78, Math.min(124, availR)) * easeM;
    const rOut = Math.min(rSec + 68 * easeM, Math.max(rSec + 36, availR + 34));
    const lessonSig = signalsByLessonId.get(l.id);

    ctx.save();
    ctx.translate(lcx, lcy);
    ctx.globalAlpha = microT;
    ctx.strokeStyle = "rgba(92,225,230,0.52)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, rSec, 0, Math.PI * 2);
    ctx.stroke();
    ctx.save();
    ctx.rotate(tSec * 0.14);
    ctx.strokeStyle = "rgba(230,198,124,0.4)";
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, rOut, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    // Real knowledge concept nodes from `pack.concepts` (NEVER truncated raw `##` markdown titles!)
    const concepts = l.conceptNodes.slice(0, 6);
    const startOffset = concepts.length % 2 === 0 ? Math.PI / Math.max(2, concepts.length) : 0;
    const conceptPts = concepts.map((cn, idx) => {
      const ang =
        -Math.PI / 2 + startOffset + (idx / Math.max(1, concepts.length)) * Math.PI * 2;
      return {
        ...cn,
        lesson: l,
        ang,
        sx: lcx + Math.cos(ang) * rSec,
        sy: lcy + Math.sin(ang) * rSec,
      };
    });

    for (const cp of conceptPts) {
      ctx.save();
      ctx.strokeStyle = `rgba(230,198,124,${(0.68 * microT).toFixed(3)})`;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(lcx, lcy);
      ctx.lineTo(cp.sx, cp.sy);
      ctx.stroke();
      ctx.restore();
    }

    // Real cross-lesson knowledge relationships pointing toward actual connected course/lesson direction
    const realLinks = data.links
      .filter((x) => x.fromLessonId === l.id || x.toLessonId === l.id)
      .slice(0, 4);
    const usedAngles: number[] = [];
    realLinks.forEach((lnk, idx) => {
      const isF = lnk.fromLessonId === l.id;
      const otherLessonId = isF ? lnk.toLessonId : lnk.fromLessonId;
      const otherCourseId = isF ? lnk.toCourseId : lnk.fromCourseId;
      const otherDomainId = isF ? lnk.toDomainId : lnk.fromDomainId;
      const otherLesson = lessonById.get(otherLessonId);
      const otherCourse = courseById.get(otherCourseId);
      const otherPort = data.ports.find((p) => p.domainId === otherDomainId);

      // Compute true geographic direction toward the connected lesson/course/port on the map!
      let ang = idx * 1.45 + 0.55;
      if (otherLesson) {
        const [tx, ty] = uvToScreen(otherLesson.u, otherLesson.v, rect);
        ang = Math.atan2(ty - lcy, tx - lcx);
      } else if (otherCourse) {
        const [tx, ty] = uvToScreen(otherCourse.u, otherCourse.v, rect);
        ang = Math.atan2(ty - lcy, tx - lcx);
      } else if (otherPort) {
        const [tx, ty] = uvToScreen(otherPort.u, otherPort.v, rect);
        ang = Math.atan2(ty - lcy, tx - lcx);
      }
      // De-collide nearby rays cleanly
      for (const ua of usedAngles) {
        if (Math.abs(Math.atan2(Math.sin(ang - ua), Math.cos(ang - ua))) < 0.48) {
          ang += 0.52;
        }
      }
      usedAngles.push(ang);

      const px = lcx + Math.cos(ang) * rOut;
      const py = lcy + Math.sin(ang) * rOut;
      const app = lnk.kind === "application";
      const color = app ? "#4ade80" : "#5ce1e6";

      drawCurvedRelation(
        ctx,
        lcx + Math.cos(ang) * (rSec * 0.28),
        lcy + Math.sin(ang) * (rSec * 0.28),
        px,
        py,
        color,
        2.0,
        0.92 * microT,
        !app,
        app ? "single" : "double",
        0.3,
      );

      ctx.save();
      ctx.globalAlpha = microT;
      ctx.translate(px, py);
      ctx.fillStyle = "rgba(12,22,34,0.95)";
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = "700 11px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(app ? "→" : "↔", 0, 0.5);
      ctx.restore();

      const otherCourseLabel =
        otherDomainId === "ai-agents"
          ? otherCourse?.shortLabel ?? (isF ? lnk.toCourseTitle : lnk.fromCourseTitle)
          : isF
            ? lnk.toDomainName
            : lnk.fromDomainName;
      const otherLessonTag = otherLesson ? `·L${otherLesson.index}` : "";
      drawPlaque(
        ctx,
        `${app ? "应用" : "对照"} · ${otherCourseLabel}${otherLessonTag}`,
        px,
        py + 20,
        "700 10.5px system-ui, sans-serif",
        app ? "#86efac" : "#67e8f9",
        microT,
        placed,
        true,
        true,
      );
      hits.push({ type: "microLink", id: lnk.id, data: lnk, sx: px, sy: py, r: 19, prio: 22 });
    });

    for (const cp of conceptPts) {
      const isSelConcept = selected?.type === "concept" && selected.id === cp.id;
      ctx.save();
      ctx.globalAlpha = microT;
      ctx.translate(cp.sx, cp.sy);
      ctx.fillStyle = "rgba(14,24,36,0.96)";
      ctx.strokeStyle = isSelConcept ? "#ffffff" : "#e6c67c";
      ctx.lineWidth = isSelConcept ? 2.2 : 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isSelConcept ? "#7df9ff" : "#f4d996";
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      drawPlaque(
        ctx,
        cp.title,
        cp.sx,
        cp.sy + 18,
        "600 11px system-ui, sans-serif",
        "#f6edd8",
        microT,
        placed,
        isSelConcept,
        true,
      );
      hits.push({ type: "concept", id: cp.id, data: cp, sx: cp.sx, sy: cp.sy, r: 19, prio: 20 });
    }

    const badgeSuffix =
      lessonSig && (lessonSig.noteCount > 0 || lessonSig.blockerCount > 0)
        ? ` · ${lessonSig.noteCount > 0 ? `${lessonSig.noteCount}记` : ""}${lessonSig.noteCount > 0 && lessonSig.blockerCount > 0 ? " " : ""}${lessonSig.blockerCount > 0 ? `${lessonSig.blockerCount}卡` : ""}`
        : "";
    drawPlaque(
      ctx,
      `${l.courseShort} · L${l.index} ${l.shortLabel}${badgeSuffix}`,
      lcx,
      lcy + 25,
      "700 11.5px system-ui, sans-serif",
      "#f6edd8",
      microT,
      placed,
      true,
      true,
    );
  }

  // ---- PERSONAL KNOWLEDGE BEACONS (rendered brightly in `我的知识` mode!) ----
  if (isPersonal && personalNotes.length > 0) {
    for (const pn of personalNotes) {
      const [sx, sy] = uvToScreen(pn.u, pn.v, rect);
      if (sx < 36 || sx > maxSafeX || sy < 68 || sy > viewH - 86) continue;
      const isSel = selected?.type === "personalNote" && selected.id === pn.id;
      const isHov = hovered?.type === "personalNote" && hovered.id === pn.id;
      const pulse = 0.78 + Math.sin(tSec * 2.8 + sx * 0.03) * 0.22;

      ctx.save();
      const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, isSel || isHov ? 28 : 20);
      glow.addColorStop(0, `rgba(125, 249, 255, ${(0.55 * pulse).toFixed(3)})`);
      glow.addColorStop(0.55, `rgba(167, 139, 250, ${(0.24 * pulse).toFixed(3)})`);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, isSel || isHov ? 28 : 20, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(sx, sy);
      ctx.fillStyle = "rgba(14, 22, 36, 0.96)";
      ctx.strokeStyle = isSel || isHov ? "#ffffff" : "#7df9ff";
      ctx.lineWidth = isSel || isHov ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(10, 0);
      ctx.lineTo(0, 11);
      ctx.lineTo(-10, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = pn.blockerCount > 0 ? "#fb7185" : "#a78bfa";
      ctx.beginPath();
      ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const shortTitle =
        pn.title.length > 14 ? `${pn.title.slice(0, 14)}…` : pn.title;
      drawPlaque(
        ctx,
        `${pn.domainTitle} · ${shortTitle}`,
        sx,
        sy + 21,
        "700 11px system-ui, sans-serif",
        "#e0f9ff",
        0.98,
        placed,
        isSel || isHov,
        true,
      );
      hits.push({
        type: "personalNote",
        id: pn.id,
        data: pn,
        sx,
        sy,
        r: 20,
        prio: 24,
      });
    }
  }

  return hits;
}
