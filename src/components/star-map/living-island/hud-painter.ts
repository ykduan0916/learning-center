import type {
  AiIslandData,
  ConceptIconKind,
  IslandConceptNode,
  IslandCourse,
  IslandDomainPort,
  IslandEvidenceLink,
  IslandLesson,
} from "@/lib/star-map/living-island-data";
import type { DomainFogEvaluation, FogZoneId } from "@/lib/star-map/fog-rules";
import type { KnowledgeGraph } from "@/lib/star-map/model";
import { AI_ISLAND_MEADOW_TUFTS } from "@/lib/star-map/ai-island-tufts";
import type { ProgressState } from "@/lib/star-map/expedition";
import {
  ISLAND_ASPECT,
  PAINTED_RIVER_CTRL,
  breathingGust,
  clamp01,
  hash1,
  sampleCatmullRom2D,
  smooth01,
  type FluidIslandSim,
} from "./fluid-sim";
import { paintIslandSettlements } from "./settlement-painter";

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

type LabelBox = { x: number; y: number; w: number; h: number };

export type HudPaintParams = {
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
  graphFocus: number;
  fogEval: DomainFogEvaluation;
  zoneUnlockAnims: Partial<Record<1 | 2 | 3, { start: number; dur: number }>>;
  windTargetCourseId: string;
  courseProgress: Record<string, ProgressState>;
  lessonProgress: Record<string, ProgressState>;
  signalsByLessonId: ReadonlyMap<string, NodeSignals>;
  signalsByCourseId: ReadonlyMap<string, NodeSignals>;
  layer: "public" | "personal";
  personalNotes: readonly IslandPersonalNote[];
  personalRelations: readonly KnowledgeGraph["relations"][number][];
  selected: IslandSelection;
  hovered: IslandHitNode | null;
  markerLift: Map<string, number>;
};

const GEO_SUBLABELS = [
  { u: 0.495, v: 0.288, text: "碧波明湖", zone: 2 as FogZoneId },
  { u: 0.502, v: 0.472, text: "星语河谷", zone: 1 as FogZoneId },
  { u: 0.485, v: 0.695, text: "翡翠南湾", zone: 0 as FogZoneId },
  { u: 0.295, v: 0.515, text: "风息草坡", zone: 1 as FogZoneId },
  { u: 0.205, v: 0.365, text: "晨露松林", zone: 1 as FogZoneId },
  { u: 0.68, v: 0.465, text: "赤岩梯田", zone: 3 as FogZoneId },
  { u: 0.772, v: 0.29, text: "极北雪巅", zone: 3 as FogZoneId },
] as const;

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

type CloudPuffSpec = {
  zone: 1 | 2 | 3;
  u: number;
  v: number;
  r: number;
  phase: number;
  epicU: number;
  epicV: number;
  dist: number;
};

// 3 Regional Cloud Banks covering ~82% of the island at 0% exploration
// (Leaving ONLY the Zone 0 sunlit Southern Starter Peninsula around (0.348, 0.772) clear!)
const ZONE_CLOUD_BANKS: readonly CloudPuffSpec[] = (() => {
  const out: CloudPuffSpec[] = [];
  const addBank = (
    zone: 1 | 2 | 3,
    count: number,
    uMin: number,
    uSpan: number,
    vMin: number,
    vSpan: number,
    epicU: number,
    epicV: number,
    seedOff: number,
  ) => {
    for (let i = 0; i < count; i++) {
      const s = seedOff + i;
      const u = uMin + hash1(s * 17 + 3) * uSpan;
      const v = vMin + hash1(s * 29 + 11) * vSpan;
      out.push({
        zone,
        u,
        v,
        r: 0.098 + hash1(s * 41) * 0.092,
        phase: hash1(s * 53) * 6.28,
        epicU,
        epicV,
        dist: Math.hypot((u - epicU) * ISLAND_ASPECT, v - epicV),
      });
    }
  };
  // Zone 1: West Midlands Crossroads, Pine Woods & Terraces (stops cleanly north of v=0.635 so Starter Cape stays sunlit!)
  addBank(1, 22, 0.15, 0.31, 0.38, 0.245, 0.272, 0.578, 100);
  // Zone 2: Northern Ancient Road & NW Snow Peak
  addBank(2, 18, 0.18, 0.30, 0.15, 0.21, 0.376, 0.232, 300);
  // Zone 3: East River Canyon, Terraces & Glacier Summits
  addBank(3, 26, 0.545, 0.28, 0.18, 0.53, 0.745, 0.675, 500);
  return out;
})();

let cachedCloudSprite: HTMLCanvasElement | null = null;
function getCloudSprite(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (cachedCloudSprite) return cachedCloudSprite;
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 140;
  const g = c.getContext("2d");
  if (!g) return null;
  const puffs: [number, number, number][] = [
    [80, 74, 56],
    [52, 78, 40],
    [112, 78, 42],
    [72, 54, 36],
    [96, 58, 34],
  ];
  for (const [x, y, r] of puffs) {
    const rg = g.createRadialGradient(x, y - r * 0.2, 4, x, y, r);
    rg.addColorStop(0, "rgba(248,250,252,0.52)");
    rg.addColorStop(0.65, "rgba(232,240,248,0.24)");
    rg.addColorStop(1, "rgba(220,234,246,0)");
    g.fillStyle = rg;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  cachedCloudSprite = c;
  return c;
}

function uvToPx(u: number, v: number, r: MapRect): [number, number] {
  return [r.x0 + u * r.w, r.y0 + v * r.h];
}

function stepLift(map: Map<string, number>, key: string, target: number): number {
  const prev = map.get(key) ?? 0;
  const next = prev + (target - prev) * 0.16;
  const clamped = Math.abs(next - target) < 0.004 ? target : next;
  map.set(key, clamped);
  return clamped;
}

// =========================================================================
// 1. PILL-FREE 3-PASS HALOED CARTOGRAPHIC TYPOGRAPHY (ZERO BLACK STICKERS!)
// =========================================================================
function drawCartoLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: string,
  color: string,
  alpha: number,
  placed: LabelBox[],
  highlightT = 0,
  force = false,
): boolean {
  if (alpha < 0.05) return false;
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const box: LabelBox = { x: x - tw * 0.5 - 5, y: y - 9, w: tw + 10, h: 18 };
  if (!force) {
    for (const b of placed) {
      if (
        box.x < b.x + b.w &&
        box.x + box.w > b.x &&
        box.y < b.y + b.h &&
        box.y + box.h > b.y
      ) {
        ctx.restore();
        return false;
      }
    }
  }
  placed.push(box);
  ctx.globalAlpha = alpha;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  // Pass 1: Soft warm-ink atmospheric halo
  ctx.shadowColor = "rgba(9, 15, 22, 0.88)";
  ctx.shadowBlur = 7;
  ctx.strokeStyle = "rgba(12, 19, 28, 0.72)";
  ctx.lineWidth = 3.5;
  ctx.strokeText(text, x, y);

  // Pass 2: Crisp hairline ink contour
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(13, 20, 29, 0.90)";
  ctx.lineWidth = 1.45;
  ctx.strokeText(text, x, y);

  // Pass 3: Luminous ivory/gold core glyph
  ctx.fillStyle = highlightT > 0.4 ? "#ffffff" : color;
  ctx.fillText(text, x, y);

  // Smoothly expanding tapered antique-gold underline on hover/selection
  if (highlightT > 0.04) {
    const hw = Math.min(50, tw * 0.52) * highlightT;
    const g = ctx.createLinearGradient(x - hw, 0, x + hw, 0);
    g.addColorStop(0, "rgba(235,208,138,0)");
    g.addColorStop(0.5, `rgba(235,208,138,${(0.95 * highlightT).toFixed(3)})`);
    g.addColorStop(1, "rgba(235,208,138,0)");
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x - hw, y + 10.5);
    ctx.lineTo(x + hw, y + 10.5);
    ctx.stroke();

    ctx.globalAlpha = alpha * highlightT;
    ctx.fillStyle = "#f4d88e";
    ctx.beginPath();
    ctx.moveTo(x, y + 8);
    ctx.lineTo(x + 2.6, y + 10.5);
    ctx.lineTo(x, y + 13);
    ctx.lineTo(x - 2.6, y + 10.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  return true;
}

// =========================================================================
// 2. TRUE 3-LAYER Z-ELEVATION PHYSICS (Ground Shadow + Air Gap + Floating Token)
// =========================================================================
function drawElevationBase(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  floatH: number,
  rx: number,
  ry: number,
  glowRgb: string,
  hiT: number,
  isPulse: boolean,
  alpha: number,
  t: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const liftRatio = Math.max(0, (floatH - 14) / 16);
  const sRx = rx * (1 + liftRatio * 0.24);
  const sRy = ry * (1 + liftRatio * 0.24);

  // Layer A: Soft diffused ground-cast drop shadow anchored ON the terrain plane (+2.5px sun offset)
  const sg = ctx.createRadialGradient(sx + 2.5, sy + 1.5, 1, sx + 2.5, sy + 1.5, sRx);
  sg.addColorStop(0, `rgba(6, 12, 18, ${(0.58 - liftRatio * 0.12).toFixed(3)})`);
  sg.addColorStop(0.55, `rgba(8, 15, 22, ${(0.30 - liftRatio * 0.06).toFixed(3)})`);
  sg.addColorStop(1, "rgba(8, 15, 22, 0)");
  ctx.save();
  ctx.translate(sx + 2.5, sy + 1.5);
  ctx.scale(1, sRy / sRx);
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(0, 0, sRx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Expanding ground anchor ripple on active / resonant / hovered targets
  if (hiT > 0.08 || isPulse) {
    const p = (t * 0.85 + sx * 0.01) % 1;
    const baseOp = hiT > 0.08 ? 0.44 + hiT * 0.28 : 0.42;
    ctx.strokeStyle = `rgba(${glowRgb},${((1 - p) * baseOp).toFixed(3)})`;
    ctx.lineWidth = 1.1 + hiT * 0.45;
    ctx.beginPath();
    ctx.ellipse(
      sx,
      sy,
      rx * 0.45 + p * rx * 1.15,
      ry * 0.45 + p * ry * 1.15,
      0,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }

  // Ground contact anchor pin sparkle
  ctx.fillStyle = `rgba(${glowRgb}, ${(0.68 + hiT * 0.28).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(sx, sy, 2.7, 1.35, 0, 0, Math.PI * 2);
  ctx.fill();

  // Layer B: Whisper-thin vertical altitude light filament spanning the visible ~12px air gap
  const tetherTop = sy - floatH + 12;
  if (tetherTop < sy - 2) {
    const tether = ctx.createLinearGradient(sx, tetherTop, sx, sy);
    tether.addColorStop(0, `rgba(${glowRgb}, ${(0.44 + hiT * 0.30).toFixed(3)})`);
    tether.addColorStop(1, `rgba(${glowRgb}, 0.08)`);
    ctx.strokeStyle = tether;
    ctx.lineWidth = 1.15 + hiT * 0.45;
    ctx.beginPath();
    ctx.moveTo(sx, tetherTop);
    ctx.lineTo(sx, sy);
    ctx.stroke();
  }
  ctx.restore();
}

// Smoothly animating Zelda TotK 4-Corner Targeting Reticle (ONLY on hover/selection!)
function drawTargetingReticle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rad: number,
  color: string,
  alpha: number,
  hiT: number,
  t: number,
) {
  if (hiT < 0.04) return;
  ctx.save();
  ctx.globalAlpha = alpha * hiT;
  ctx.translate(x, y);
  const breathe = rad * (1.28 - 0.28 * hiT) + Math.sin(t * 4.2) * 1.5;
  const arm = 5.5;
  const drawCorners = () => {
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate(i * Math.PI * 0.5);
      ctx.beginPath();
      ctx.moveTo(-breathe, -breathe + arm);
      ctx.lineTo(-breathe, -breathe);
      ctx.lineTo(-breathe + arm, -breathe);
      ctx.stroke();
      ctx.restore();
    }
  };
  ctx.lineCap = "round";
  ctx.strokeStyle = "#0b131c";
  ctx.lineWidth = 3.4;
  drawCorners();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.65;
  drawCorners();
  ctx.restore();
}

// Tier 0: Floating Genshin Statue Winged Crystal Obelisk (Root Course)
function drawStatueSpire(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  unlocked: boolean,
  hiT: number,
  isPrimaryObjective: boolean,
  prog: ProgressState,
  alpha: number,
  t: number,
): number {
  const bob = Math.sin(t * 2.1 + sx * 0.03) * (isPrimaryObjective ? 2.8 : 2.1);
  const floatH = 22 + bob + hiT * 7 + (isPrimaryObjective ? 5 : 0);
  const glowRgb = !unlocked
    ? "251,182,92"
    : isPrimaryObjective
      ? "94,242,255"
      : prog === 2
        ? "246,214,122"
        : "160,232,245";

  drawElevationBase(
    ctx,
    sx,
    sy,
    floatH,
    isPrimaryObjective ? 19 : 15,
    isPrimaryObjective ? 7 : 5.6,
    glowRgb,
    isPrimaryObjective ? Math.max(0.55, hiT) : hiT,
    !unlocked || isPrimaryObjective,
    alpha,
    t,
  );

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy - floatH);

  const pulse = 0.72 + Math.sin(t * 2.4) * 0.28;
  const beamH = !unlocked ? 64 : isPrimaryObjective ? 66 + hiT * 18 : 24 + hiT * 18;
  const beam = ctx.createLinearGradient(0, -10, 0, -10 - beamH);
  beam.addColorStop(
    0,
    `rgba(${glowRgb},${((!unlocked ? 0.56 : isPrimaryObjective ? 0.54 : 0.22) * pulse).toFixed(3)})`,
  );
  beam.addColorStop(1, `rgba(${glowRgb},0)`);
  ctx.fillStyle = beam;
  const bw = !unlocked || isPrimaryObjective ? 6.0 : 3.6;
  ctx.fillRect(-bw * 0.5, -10 - beamH, bw, beamH);

  const glowR = (isPrimaryObjective ? 34 : 26) + hiT * 10;
  const glow = ctx.createRadialGradient(0, -6, 2, 0, -6, glowR);
  glow.addColorStop(0, `rgba(${glowRgb},${((isPrimaryObjective ? 0.56 : 0.36) * pulse).toFixed(3)})`);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -6, glowR, 0, Math.PI * 2);
  ctx.fill();

  const sc = (isPrimaryObjective ? 1.12 : 1.0) * (1 + hiT * 0.14);
  ctx.scale(sc, sc);
  ctx.lineJoin = "round";

  const rimCol =
    hiT > 0.4
      ? "#ffffff"
      : !unlocked
        ? "#fbd088"
        : prog === 2
          ? "#f8dc88"
          : "#fcf6e8";
  ctx.strokeStyle = "#0e1722";
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(-13, 1);
  ctx.quadraticCurveTo(-7.5, -10, -3.2, -16);
  ctx.moveTo(13, 1);
  ctx.quadraticCurveTo(7.5, -10, 3.2, -16);
  ctx.stroke();
  ctx.strokeStyle = rimCol;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // 3D dual-facet crystal obelisk
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(7.5, -8);
  ctx.lineTo(9.2, 6);
  ctx.lineTo(0, 10.5);
  ctx.lineTo(-9.2, 6);
  ctx.lineTo(-7.5, -8);
  ctx.closePath();
  ctx.strokeStyle = "#0d1620";
  ctx.lineWidth = 3.8;
  ctx.stroke();

  ctx.fillStyle = unlocked ? "#ffffff" : "#fde3b0";
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(0, 10.5);
  ctx.lineTo(-9.2, 6);
  ctx.lineTo(-7.5, -8);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = unlocked ? "#bce8f2" : "#e7a554";
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(7.5, -8);
  ctx.lineTo(9.2, 6);
  ctx.lineTo(0, 10.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = unlocked ? "#43ebfc" : "#fb923c";
  ctx.beginPath();
  ctx.moveTo(0, -16.5);
  ctx.lineTo(3.8, -6.5);
  ctx.lineTo(0, 3.2);
  ctx.lineTo(-3.8, -6.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(0, -12.5);
  ctx.lineTo(1.8, -6.5);
  ctx.lineTo(0, -1.5);
  ctx.lineTo(-1.8, -6.5);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
  drawTargetingReticle(
    ctx,
    sx,
    sy - floatH - 5,
    22,
    unlocked ? "#7cf5ff" : "#fbd088",
    alpha,
    hiT,
    t,
  );
  return floatH;
}

// Tier 1: Elevated 3D Sculpted Genshin Domain Crest (Course Target)
function drawDomainEmblem(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  prog: ProgressState,
  hasLab: boolean,
  hiT: number,
  isPrimaryObjective: boolean,
  isRouteGoal: boolean,
  isFutureLocked: boolean,
  isResonant: boolean,
  alpha: number,
  t: number,
): number {
  const bob =
    Math.sin(t * 2.0 + sx * 0.025 + sy * 0.02) *
    (prog >= 1 || hiT > 0.2 || isPrimaryObjective ? 2.6 : isFutureLocked ? 0.9 : 1.5);
  const floatH =
    (isFutureLocked ? 21 : 25) +
    bob +
    hiT * 7 +
    (isResonant ? 4 : 0) +
    (isPrimaryObjective ? 5.5 : isRouteGoal ? 2 : 0);
  const glowRgb =
    isPrimaryObjective
      ? "94,242,255"
      : prog === 2
        ? "246,214,122"
        : prog === 1 || hiT > 0.2 || isResonant
          ? "94,242,255"
          : isRouteGoal
            ? "248,220,136"
            : isFutureLocked
              ? "180,192,204"
              : "245,235,212";

  drawElevationBase(
    ctx,
    sx,
    sy,
    floatH,
    isPrimaryObjective ? 18.5 : isFutureLocked ? 13.5 : 16,
    isPrimaryObjective ? 6.8 : isFutureLocked ? 5 : 6,
    glowRgb,
    isPrimaryObjective ? Math.max(0.5, hiT) : hiT,
    prog === 1 || isPrimaryObjective || isResonant,
    alpha,
    t,
  );

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy - floatH);

  // Radiant upward sky-beacon ONLY on the learner's single active Next Objective course
  if (isPrimaryObjective) {
    const pulse = 0.72 + Math.sin(t * 2.5) * 0.28;
    const beam = ctx.createLinearGradient(0, -14, 0, -68);
    beam.addColorStop(0, `rgba(108,242,255,${(0.56 * pulse).toFixed(3)})`);
    beam.addColorStop(1, "rgba(108,242,255,0)");
    ctx.fillStyle = beam;
    ctx.fillRect(-2.8, -68, 5.6, 54);
  }

  const glowR = (isPrimaryObjective ? 32 : isFutureLocked ? 18 : 25) + hiT * 10;
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, glowR);
  glow.addColorStop(
    0,
    `rgba(${glowRgb},${(
      (isPrimaryObjective ? 0.44 : isFutureLocked ? 0.1 : 0.22) +
      (prog >= 1 ? 0.14 : 0) +
      hiT * 0.24
    ).toFixed(3)})`,
  );
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, glowR, 0, Math.PI * 2);
  ctx.fill();

  const sc =
    (isPrimaryObjective ? 1.12 : isFutureLocked ? 0.89 : 1.0) *
    (1 + hiT * 0.15 + (isResonant ? 0.05 : 0));
  ctx.scale(sc, sc);

  const R = 15.5;
  const rimCol =
    hiT > 0.5
      ? "#ffffff"
      : isPrimaryObjective
        ? "#7cf5ff"
        : prog === 2
          ? "#f8dc88"
          : prog === 1
            ? "#6cf2ff"
            : isFutureLocked
              ? "#c7c0ae"
              : "#faf2df";
  const coreTop =
    isPrimaryObjective
      ? "#14546b"
      : prog === 2
        ? "#4d3912"
        : prog === 1
          ? "#124b60"
          : isFutureLocked
            ? "#1c2834"
            : "#223344";
  const coreBot =
    isPrimaryObjective
      ? "#082435"
      : prog === 2
        ? "#211706"
        : prog === 1
          ? "#092130"
          : "#0e1722";
  const jewelCol =
    hiT > 0.5
      ? "#ffffff"
      : isPrimaryObjective
        ? "#8cf7ff"
        : prog === 2
          ? "#fde68a"
          : prog === 1
            ? "#7cf5ff"
            : isFutureLocked
              ? "#a7a194"
              : "#ebd292";

  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(0, -R);
  ctx.lineTo(R, 0);
  ctx.lineTo(0, R);
  ctx.lineTo(-R, 0);
  ctx.closePath();
  const bg = ctx.createLinearGradient(0, -R, 0, R);
  bg.addColorStop(0, coreTop);
  bg.addColorStop(1, coreBot);
  ctx.fillStyle = bg;
  ctx.fill();

  // Top-left sunlit bevel sheen
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.beginPath();
  ctx.moveTo(0, -R);
  ctx.lineTo(R, 0);
  ctx.lineTo(0, 0);
  ctx.lineTo(-R, 0);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, -R);
  ctx.lineTo(R, 0);
  ctx.lineTo(0, R);
  ctx.lineTo(-R, 0);
  ctx.closePath();
  ctx.strokeStyle = "#0a121b";
  ctx.lineWidth = 4.6;
  ctx.stroke();
  ctx.strokeStyle = rimCol;
  ctx.lineWidth = 2.25;
  ctx.stroke();

  const Ri = 9.5;
  ctx.beginPath();
  ctx.moveTo(0, -Ri);
  ctx.lineTo(Ri, 0);
  ctx.lineTo(0, Ri);
  ctx.lineTo(-Ri, 0);
  ctx.closePath();
  ctx.strokeStyle = `rgba(${glowRgb}, 0.55)`;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.fillStyle = jewelCol;
  if (prog === 2) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI) / 4;
      const rr = i % 2 === 0 ? 6.2 : 2.3;
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -5.2);
    ctx.lineTo(4.2, 0);
    ctx.lineTo(0, 5.2);
    ctx.lineTo(-4.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -2.6);
    ctx.lineTo(2.0, 0);
    ctx.lineTo(0, 2.6);
    ctx.lineTo(-2.0, 0);
    ctx.closePath();
    ctx.fill();
  }

  if (isRouteGoal && !isPrimaryObjective) {
    // Subtle golden wind-destination summit crown star above crest (does not compete with Primary Objective pillar)
    ctx.fillStyle = "#f8dc88";
    ctx.strokeStyle = "#0a121b";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -R - 11);
    ctx.lineTo(2.4, -R - 7.4);
    ctx.lineTo(6.0, -R - 5.2);
    ctx.lineTo(2.4, -R - 3.0);
    ctx.lineTo(0, -R + 0.4);
    ctx.lineTo(-2.4, -R - 3.0);
    ctx.lineTo(-6.0, -R - 5.2);
    ctx.lineTo(-2.4, -R - 7.4);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  } else if (hasLab) {
    ctx.fillStyle = "#6cf2ff";
    ctx.strokeStyle = "#0a121b";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -R - 7.5);
    ctx.lineTo(3.2, -R - 4.3);
    ctx.lineTo(0, -R - 1.1);
    ctx.lineTo(-3.2, -R - 4.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  drawTargetingReticle(ctx, sx, sy - floatH, 21, rimCol, alpha, hiT, t);
  return floatH;
}

// Tier 2: Floating 3D-Faceted Genshin Teleport Waypoint Crystal (Lesson Target)
function drawTeleportStar(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  prog: ProgressState,
  hasNote: boolean,
  hasBlocker: boolean,
  hiT: number,
  isHero: boolean,
  isNextLesson: boolean,
  alpha: number,
  t: number,
): number {
  const activeCyan = isHero || isNextLesson || prog === 1;
  const bob = Math.sin(t * 2.3 + sx * 0.03) * (activeCyan ? 2.6 : 1.8);
  const floatH = (isHero ? 27 : isNextLesson ? 25 : 22) + bob + hiT * 7;
  const glowRgb =
    prog === 2 ? "248,220,136" : activeCyan ? "94,242,255" : "245,235,212";

  drawElevationBase(
    ctx,
    sx,
    sy,
    floatH,
    isHero ? 18 : isNextLesson ? 15.5 : 13,
    isHero ? 6.5 : isNextLesson ? 5.8 : 4.8,
    glowRgb,
    isHero ? Math.max(0.55, hiT) : isNextLesson ? Math.max(0.35, hiT) : hiT,
    activeCyan,
    alpha,
    t,
  );

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy - floatH);

  if (isHero || isNextLesson) {
    const beamH = isHero ? 58 : 40;
    const beam = ctx.createLinearGradient(0, -14, 0, -beamH);
    beam.addColorStop(0, `rgba(${glowRgb}, ${isHero ? 0.44 : 0.36})`);
    beam.addColorStop(1, `rgba(${glowRgb}, 0)`);
    ctx.fillStyle = beam;
    ctx.fillRect(-2.2, -beamH, 4.4, beamH - 14);
  }

  const grR = isHero ? 34 : isNextLesson ? 28 : 22 + hiT * 8;
  const gr = ctx.createRadialGradient(0, -2, 2, 0, -2, grR);
  gr.addColorStop(0, `rgba(${glowRgb},${isHero || isNextLesson || hiT > 0.3 ? 0.5 : 0.28})`);
  gr.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.arc(0, -2, grR, 0, Math.PI * 2);
  ctx.fill();

  const sc = (isHero ? 1.24 : isNextLesson ? 1.12 : prog === 2 ? 1.04 : 0.94) * (1 + hiT * 0.12);
  ctx.scale(sc, sc);
  ctx.lineJoin = "round";

  const leftCol =
    hiT > 0.5
      ? "#ffffff"
      : prog === 2
        ? "#fff6cf"
        : activeCyan
          ? "#d6fcff"
          : "#f5efe0";
  const rightCol =
    hiT > 0.5
      ? "#d8f8ff"
      : prog === 2
        ? "#e8bd58"
        : activeCyan
          ? "#45d8f0"
          : "#bfb49b";

  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.quadraticCurveTo(2.8, -6.5, 9.8, -4.2);
  ctx.quadraticCurveTo(3.0, -1.6, 0, 9.2);
  ctx.quadraticCurveTo(-3.0, -1.6, -9.8, -4.2);
  ctx.quadraticCurveTo(-2.8, -6.5, 0, -17);
  ctx.closePath();
  ctx.strokeStyle = "#0b131d";
  ctx.lineWidth = 4.2;
  ctx.stroke();

  ctx.fillStyle = leftCol;
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.lineTo(0, 9.2);
  ctx.quadraticCurveTo(-3.0, -1.6, -9.8, -4.2);
  ctx.quadraticCurveTo(-2.8, -6.5, 0, -17);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = rightCol;
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.quadraticCurveTo(2.8, -6.5, 9.8, -4.2);
  ctx.quadraticCurveTo(3.0, -1.6, 0, 9.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(0, -8.5);
  ctx.lineTo(2.4, -4.2);
  ctx.lineTo(0, 0.2);
  ctx.lineTo(-2.4, -4.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = leftCol;
  ctx.strokeStyle = "#0b131d";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, -21.5, 2.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fill();

  if (hasNote) {
    ctx.fillStyle = "#6cf2ff";
    ctx.strokeStyle = "#0b131d";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(10.5, -12, 3.0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
  }
  if (hasBlocker) {
    ctx.fillStyle = "#fb7185";
    ctx.strokeStyle = "#0b131d";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(-10.5, -12, 3.0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
  }
  ctx.restore();

  drawTargetingReticle(ctx, sx, sy - floatH - 3, isHero ? 24 : 18, "#8cf6ff", alpha, hiT, t);
  return floatH;
}

// Tier 3: Elevated Floating Zelda Reliquary Concept Medallion
function drawConceptMedallion(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  kind: ConceptIconKind,
  difficulty: 1 | 2 | 3,
  hiT: number,
  alpha: number,
  t: number,
  phaseIdx: number,
): number {
  const bob = Math.sin(t * 2.1 + phaseIdx * 1.15) * 2.2;
  const floatH = 26 + bob + hiT * 7 + (difficulty - 1) * 1.6;
  const glowRgb =
    hiT > 0.3
      ? "120,246,255"
      : difficulty === 1
        ? "186,238,208"
        : difficulty === 2
          ? "248,226,162"
          : "255,204,116";

  drawElevationBase(ctx, sx, sy, floatH, 16, 6, glowRgb, hiT, false, alpha, t);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy - floatH);

  const auraR = 25 + hiT * 9;
  const aura = ctx.createRadialGradient(0, 0, 4, 0, 0, auraR);
  aura.addColorStop(0, `rgba(${glowRgb},${(0.24 + hiT * 0.22).toFixed(3)})`);
  aura.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, auraR, 0, Math.PI * 2);
  ctx.fill();

  const sc = 1 + hiT * 0.14;
  ctx.scale(sc, sc);

  const R = 16.2;
  const c = 6.8;
  const traceOct = () => {
    ctx.beginPath();
    ctx.moveTo(-c, -R);
    ctx.lineTo(c, -R);
    ctx.lineTo(R, -c);
    ctx.lineTo(R, c);
    ctx.lineTo(c, R);
    ctx.lineTo(-c, R);
    ctx.lineTo(-R, c);
    ctx.lineTo(-R, -c);
    ctx.closePath();
  };

  ctx.lineJoin = "round";
  traceOct();
  const face = ctx.createLinearGradient(0, -R, 0, R);
  face.addColorStop(0, hiT > 0.4 ? "#1b364a" : "#1d2d3a");
  face.addColorStop(1, hiT > 0.4 ? "#0c1c29" : "#0e1720");
  ctx.fillStyle = face;
  ctx.fill();

  ctx.fillStyle = "rgba(255, 250, 232, 0.11)";
  ctx.beginPath();
  ctx.moveTo(-c, -R);
  ctx.lineTo(c, -R);
  ctx.lineTo(R, -c);
  ctx.lineTo(R, 0);
  ctx.lineTo(-R, 0);
  ctx.lineTo(-R, -c);
  ctx.closePath();
  ctx.fill();

  traceOct();
  ctx.strokeStyle = "#081018";
  ctx.lineWidth = 4.2;
  ctx.stroke();
  ctx.strokeStyle =
    hiT > 0.4
      ? "#98f7ff"
      : difficulty === 1
        ? "#c9ebd6"
        : difficulty === 2
          ? "#f1d796"
          : "#ffcb6b";
  ctx.lineWidth = 2.0;
  ctx.stroke();

  const col = hiT > 0.4 ? "#ffffff" : "#fcf5e3";
  const ink = (drawPath: () => void) => {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    drawPath();
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.05;
    ctx.stroke();
  };

  if (kind === "shield") {
    ink(() => {
      ctx.beginPath();
      ctx.moveTo(0, -8.5);
      ctx.lineTo(6.8, -5.4);
      ctx.lineTo(6.0, 1.8);
      ctx.quadraticCurveTo(0, 8.2, 0, 8.2);
      ctx.quadraticCurveTo(0, 8.2, -6.0, 1.8);
      ctx.lineTo(-6.8, -5.4);
      ctx.closePath();
    });
    ink(() => {
      ctx.beginPath();
      ctx.moveTo(0, -4.5);
      ctx.lineTo(0, 3.8);
      ctx.moveTo(-3.4, -0.8);
      ctx.lineTo(3.4, -0.8);
    });
  } else if (kind === "lock") {
    ink(() => {
      ctx.beginPath();
      ctx.roundRect(-6.2, -1.2, 12.4, 8.6, 2.0);
      ctx.moveTo(-3.8, -1.2);
      ctx.lineTo(-3.8, -4.4);
      ctx.arc(0, -4.4, 3.8, Math.PI, 0, false);
      ctx.lineTo(3.8, -1.2);
    });
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 2.9, 1.7, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "filter") {
    ink(() => {
      ctx.beginPath();
      ctx.moveTo(-7.8, -6.6);
      ctx.lineTo(7.8, -6.6);
      ctx.lineTo(2.0, 0.4);
      ctx.lineTo(2.0, 7.2);
      ctx.lineTo(-2.0, 5.2);
      ctx.lineTo(-2.0, 0.4);
      ctx.closePath();
    });
  } else if (kind === "layers") {
    ink(() => {
      ctx.beginPath();
      ctx.moveTo(0, -7.8);
      ctx.lineTo(7.8, -3.4);
      ctx.lineTo(0, 1.0);
      ctx.lineTo(-7.8, -3.4);
      ctx.closePath();
      ctx.moveTo(-7.8, 1.4);
      ctx.lineTo(0, 5.8);
      ctx.lineTo(7.8, 1.4);
      ctx.moveTo(-6.2, 4.8);
      ctx.lineTo(0, 8.2);
      ctx.lineTo(6.2, 4.8);
    });
  } else if (kind === "scroll") {
    ink(() => {
      ctx.beginPath();
      ctx.roundRect(-6.4, -6.0, 12.8, 12.0, 1.8);
      ctx.moveTo(-8.2, -6.0);
      ctx.lineTo(8.2, -6.0);
      ctx.moveTo(-8.2, 6.0);
      ctx.lineTo(8.2, 6.0);
      ctx.moveTo(-3.4, -1.6);
      ctx.lineTo(3.4, -1.6);
      ctx.moveTo(-3.4, 1.9);
      ctx.lineTo(2.2, 1.9);
    });
  } else if (kind === "scale") {
    ink(() => {
      ctx.beginPath();
      ctx.moveTo(0, -7.8);
      ctx.lineTo(0, 7.0);
      ctx.moveTo(-3.8, 7.0);
      ctx.lineTo(3.8, 7.0);
      ctx.moveTo(-6.8, -4.2);
      ctx.lineTo(6.8, -4.2);
      ctx.moveTo(-6.8, -4.2);
      ctx.lineTo(-8.8, 1.4);
      ctx.lineTo(-4.8, 1.4);
      ctx.closePath();
      ctx.moveTo(6.8, -4.2);
      ctx.lineTo(8.8, 1.4);
      ctx.lineTo(4.8, 1.4);
      ctx.closePath();
    });
  } else if (kind === "gear") {
    ink(() => {
      ctx.beginPath();
      ctx.arc(0, 0, 5.4, 0, Math.PI * 2);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.moveTo(Math.cos(a) * 5.4, Math.sin(a) * 5.4);
        ctx.lineTo(Math.cos(a) * 8.5, Math.sin(a) * 8.5);
      }
    });
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "vortex") {
    ink(() => {
      ctx.beginPath();
      ctx.arc(0, 0, 6.8, -0.35, Math.PI * 1.08);
      ctx.moveTo(Math.cos(Math.PI - 0.35) * 6.8, Math.sin(Math.PI - 0.35) * 6.8);
      ctx.arc(0, 0, 6.8, Math.PI - 0.35, Math.PI * 2.08);
    });
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "crystal") {
    ink(() => {
      ctx.beginPath();
      ctx.moveTo(0, -9.2);
      ctx.lineTo(5.0, -1.2);
      ctx.lineTo(3.3, 6.8);
      ctx.lineTo(-3.3, 6.8);
      ctx.lineTo(-5.0, -1.2);
      ctx.closePath();
      ctx.moveTo(0, -9.2);
      ctx.lineTo(0, 6.8);
    });
  } else {
    ink(() => {
      ctx.beginPath();
      ctx.moveTo(0, -9.0);
      ctx.quadraticCurveTo(6.2, -2.5, 4.6, 4.0);
      ctx.quadraticCurveTo(0, 8.4, 0, 8.4);
      ctx.quadraticCurveTo(0, 8.4, -4.6, 4.0);
      ctx.quadraticCurveTo(-6.2, -2.5, 0, -9.0);
      ctx.closePath();
    });
    ctx.fillStyle = "#f6d882";
    ctx.beginPath();
    ctx.arc(0, 1.0, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  drawTargetingReticle(ctx, sx, sy - floatH, 22, "#98f7ff", alpha, hiT, t);
  return floatH;
}

// Tier 4: Floating Zelda Luminous Star Pin (Personal Knowledge Note)
function drawPersonalStarPin(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  hasBlocker: boolean,
  hiT: number,
  alpha: number,
  t: number,
): number {
  const bob = Math.sin(t * 2.4 + sx * 0.04) * 2.6;
  const floatH = 26 + bob + hiT * 7;
  const glowRgb = hasBlocker ? "251,146,168" : "108,238,248";

  drawElevationBase(ctx, sx, sy, floatH, 15, 5.5, glowRgb, hiT, true, alpha, t);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy - floatH);

  const beam = ctx.createLinearGradient(0, -8, 0, -40);
  beam.addColorStop(0, `rgba(${glowRgb}, 0.42)`);
  beam.addColorStop(1, `rgba(${glowRgb}, 0)`);
  ctx.fillStyle = beam;
  ctx.fillRect(-1.8, -40, 3.6, 32);

  const grR = 22 + hiT * 9;
  const gr = ctx.createRadialGradient(0, 0, 2, 0, 0, grR);
  gr.addColorStop(0, `rgba(${glowRgb}, 0.56)`);
  gr.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.arc(0, 0, grR, 0, Math.PI * 2);
  ctx.fill();

  const r1 = 12.2 + hiT * 2.4;
  const r2 = 3.8;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI * 0.5 + (i * Math.PI) / 4;
    const r = i % 2 === 0 ? r1 : r2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.strokeStyle = "#0b131e";
  ctx.lineWidth = 4.0;
  ctx.stroke();
  ctx.fillStyle = hiT > 0.5 ? "#ffffff" : hasBlocker ? "#fda4af" : "#9df6fc";
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawTargetingReticle(
    ctx,
    sx,
    sy - floatH,
    20,
    hasBlocker ? "#fda4af" : "#9df6fc",
    alpha,
    hiT,
    t,
  );
  return floatH;
}

// Peripheral Coastal Harbor Anchor
function drawHarborCompass(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  hiT: number,
  alpha: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy - hiT * 3);
  const col = hiT > 0.4 ? "#ffffff" : "#ebd08a";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const drawAnchor = () => {
    ctx.beginPath();
    ctx.arc(0, -6.5, 2.6, 0, Math.PI * 2);
    ctx.moveTo(0, -3.8);
    ctx.lineTo(0, 7.2);
    ctx.moveTo(-4.8, -1.2);
    ctx.lineTo(4.8, -1.2);
    ctx.moveTo(-6.8, 3.2);
    ctx.quadraticCurveTo(0, 9.8, 6.8, 3.2);
  };
  drawAnchor();
  ctx.strokeStyle = "rgba(10, 18, 26, 0.9)";
  ctx.lineWidth = 4.0;
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.75;
  ctx.stroke();
  ctx.restore();
}

// Curved Knowledge Relationship Arc (ONLY drawn when `✦ 关系全景` is toggled ON!)
function drawRelArc(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
  alpha: number,
  dashed: boolean,
  arrow: "none" | "single" | "double",
  sign: number,
  midLabel?: string,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 20) return;
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const bend = Math.min(46, dist * 0.17) * sign;
  const cx = (x1 + x2) * 0.5 + nx * bend;
  const cy = (y1 + y2) * 0.5 + ny * bend;
  const pad = Math.min(20, dist * 0.2);
  const sx = x1 + ux * pad;
  const sy = y1 + uy * pad;
  const ex = x2 - ux * pad;
  const ey = y2 - uy * pad;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.shadowColor = color;
  ctx.shadowBlur = width > 2 ? 7 : 3;
  if (dashed) ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(cx, cy, ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.shadowBlur = 0;

  const drawHead = (px: number, py: number, tx: number, ty: number) => {
    const tl = Math.hypot(tx, ty) || 1;
    const fx = tx / tl;
    const fy = ty / tl;
    const sz = Math.max(6, width * 3.0);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - fx * sz - fy * sz * 0.52, py - fy * sz + fx * sz * 0.52);
    ctx.lineTo(px - fx * sz + fy * sz * 0.52, py - fy * sz - fx * sz * 0.52);
    ctx.closePath();
    ctx.fill();
  };
  if (arrow === "single" || arrow === "double") drawHead(ex, ey, ex - cx, ey - cy);
  if (arrow === "double") drawHead(sx, sy, sx - cx, sy - cy);

  if (midLabel) {
    const mx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
    const my = 0.25 * sy + 0.5 * cy + 0.25 * ey;
    ctx.font = "700 10.5px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = "rgba(8, 14, 22, 0.94)";
    ctx.lineWidth = 3.6;
    ctx.strokeText(midLabel, mx, my);
    ctx.fillStyle = color;
    ctx.fillText(midLabel, mx, my);
  }
  ctx.restore();
}

// =========================================================================
// MAIN 60FPS HUD PAINTER
// =========================================================================
export function paintLivingIslandHud(p: HudPaintParams): IslandHitNode[] {
  const {
    ctx,
    data,
    sim,
    rect: r,
    viewW,
    viewH,
    drawerInsetRight,
    camU,
    camV,
    zoom,
    tSec,
    nowMs,
    graphFocus,
    fogEval,
    zoneUnlockAnims,
    windTargetCourseId,
    courseProgress,
    lessonProgress,
    signalsByLessonId,
    layer,
    personalNotes,
    personalRelations,
    selected,
    hovered,
    markerLift,
  } = p;

  const isNight = p.isNight || graphFocus >= 0.55;
  const isPersonal = layer === "personal";
  const unlockedZones = new Set<FogZoneId>(fogEval.unlockedZones);
  const towerZoneByCourseId = new Map<string, 1 | 2 | 3>();
  for (const z of [1, 2, 3] as const) {
    const tid = fogEval.zones[z].towerCourseId;
    if (tid) towerZoneByCourseId.set(tid, z);
  }
  const towerCourseIds = new Set<string>(towerZoneByCourseId.keys());
  const cMap = new Map(data.courses.map((c) => [c.id, c]));
  const lessons = data.courses.flatMap((c) => c.lessons);
  const lMap = new Map(lessons.map((l) => [l.id, l]));
  const pNoteMap = new Map(personalNotes.map((n) => [n.id, n]));

  const focusCourseId =
    hovered?.type === "course"
      ? hovered.id
      : hovered?.type === "lesson"
        ? hovered.data.courseId
        : selected?.type === "course"
          ? selected.id
          : selected?.type === "lesson"
            ? lMap.get(selected.id)?.courseId ?? null
            : selected?.type === "concept"
              ? lMap.get(selected.lessonId)?.courseId ?? null
              : null;

  const focusLessonId =
    hovered?.type === "lesson"
      ? hovered.id
      : selected?.type === "lesson"
        ? selected.id
        : selected?.type === "concept"
          ? selected.lessonId
          : null;

  const focusNoteId =
    hovered?.type === "personalNote"
      ? hovered.id
      : selected?.type === "personalNote"
        ? selected.id
        : null;

  const connectedCourses = new Set<string>();
  if (focusCourseId) {
    connectedCourses.add(focusCourseId);
    for (const rel of data.courseRelations) {
      if (rel.fromCourseId === focusCourseId) connectedCourses.add(rel.toCourseId);
      if (rel.toCourseId === focusCourseId) connectedCourses.add(rel.fromCourseId);
    }
  }

  let microLesson: IslandLesson | null = null;
  let bestD = 999;
  for (const l of lessons) {
    if (!unlockedZones.has(l.fogZone)) continue;
    const dEntry = Math.hypot((l.u - camU) * ISLAND_ASPECT, l.v - camV);
    const dRoad = Math.hypot(
      (l.conceptCenterU - camU) * ISLAND_ASPECT,
      l.conceptCenterV - camV,
    );
    const d = Math.min(dEntry, dRoad);
    if (d < bestD) {
      bestD = d;
      microLesson = l;
    }
  }
  // Game-grade LOD hysteresis (Genshin/Zelda pattern): once triggered, smoothly animates ALL THE WAY to 1.0
  const effMicroZoom = microLesson ? zoom + Math.max(0, 0.72 - bestD * 4.2) : 0;
  const prevMicroOn = (markerLift.get("__microOn") ?? 0) > 0.5;
  const microOn = Boolean(microLesson) && (prevMicroOn ? effMicroZoom >= 4.75 : effMicroZoom >= 5.25);
  markerLift.set("__microOn", microOn ? 1 : 0);
  const microT = stepLift(markerLift, "__microAnim", microOn ? 1 : 0);
  const microVisA = microT;

  const courseState = new Map<string, { childT: number; parentIconA: number }>();
  for (const c of data.courses) {
    const d = Math.hypot((c.u - camU) * ISLAND_ASPECT, c.v - camV);
    const boost = Math.max(0, 0.62 - d * 1.35);
    const childT = smooth01(zoom + boost, 2.85, 4.15);
    const parentIconA = 1 - smooth01(childT, 0.22, 0.84);
    courseState.set(c.id, { childT, parentIconA });
  }

  // 1. Living Scenery (River streamlines, lake ripples, stone bridges, swaying reeds & grass tufts)
  const sceneryFade = 1 - graphFocus * 0.75;
  const waterVis = smooth01(zoom, 1.35, 2.35) * sceneryFade;
  if (waterVis > 0.03) {
    ctx.save();
    for (const rs of sim.riverStreamlines) {
      if (rs.trail.length < 4) continue;
      const env = Math.sin(clamp01(rs.age / rs.life) * Math.PI);
      if (env < 0.04) continue;
      const pts = rs.trail.map(([u, v]) => uvToPx(u, v, r));
      ctx.strokeStyle = isNight
        ? `rgba(125,228,244,${(0.30 * waterVis * env).toFixed(3)})`
        : `rgba(244,252,255,${(0.38 * waterVis * env).toFixed(3)})`;
      ctx.lineWidth = 1.2 + 0.16 * Math.min(zoom, 4.5);
      ctx.lineCap = "round";
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    for (const lr of sim.lakeRipples) {
      const t = clamp01(lr.age / lr.life);
      const a = Math.sin(t * Math.PI) * 0.26 * waterVis;
      if (a < 0.02) continue;
      const [sx, sy] = uvToPx(lr.u, lr.v, r);
      const rad = (2.5 + t * 14) * (0.55 + 0.24 * Math.min(zoom, 4.5));
      ctx.strokeStyle = `rgba(240,250,255,${a.toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rad, rad * 0.56, 0.14, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  const subA = smooth01(zoom, 1.6, 2.2) * (1 - smooth01(zoom, 3.3, 4.3)) * sceneryFade;
  if (subA > 0.04) {
    ctx.save();
    ctx.font = "italic 600 12px ui-serif, 'Songti SC', Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const lb of GEO_SUBLABELS) {
      if (!unlockedZones.has(lb.zone)) continue;
      const [sx, sy] = uvToPx(lb.u, lb.v, r);
      ctx.globalAlpha = subA * 0.58;
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = isNight ? "rgba(8,16,24,0.72)" : "rgba(248,240,218,0.62)";
      ctx.strokeText(lb.text, sx, sy);
      ctx.fillStyle = isNight ? "#98d4e0" : "#3f3222";
      ctx.fillText(lb.text, sx, sy);
    }
    ctx.restore();
  }

  const tuftA = smooth01(zoom, 3.0, 5.2) * sceneryFade;
  if (tuftA > 0.03) {
    const gEnv = breathingGust(tSec);
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 0; i < AI_ISLAND_MEADOW_TUFTS.length; i++) {
      const [tu, tv, kind] = AI_ISLAND_MEADOW_TUFTS[i]!;
      const sx = r.x0 + tu * r.w;
      const sy = r.y0 + tv * r.h;
      if (sx < -20 || sx > viewW + 20 || sy < -20 || sy > viewH + 20) continue;
      const gust =
        (Math.sin((tu * ISLAND_ASPECT * sim.windDir[0] + tv * sim.windDir[1]) * 15 - tSec * 1.75) *
          0.5 +
          0.5) *
        (0.45 + 0.65 * gEnv);
      const sc = clamp01((zoom - 2.6) / 4.2) * 0.82 + 0.42;
      const hBase = (6.0 + kind * 4.5) * sc;
      const lx = sim.windDir[0] * (2.2 + gust * 7.6) * sc;
      const ly = sim.windDir[1] * (1.1 + gust * 3.2) * sc;
      ctx.globalAlpha = tuftA * (0.36 + 0.22 * gust);
      ctx.strokeStyle = isNight ? "#326d6b" : kind > 0.55 ? "#527c2e" : "#406526";
      ctx.lineWidth = 1.0;
      for (let b = -1; b <= 1; b++) {
        const bx = sx + b * 2.4 * sc;
        const bh = hBase * (b === 0 ? 1.1 : 0.82);
        ctx.beginPath();
        ctx.moveTo(bx, sy);
        ctx.quadraticCurveTo(
          bx + lx * 0.35,
          sy - bh * 0.58,
          bx + lx + b * 2 * sc,
          sy - bh + ly * 0.3,
        );
        ctx.stroke();
      }
    }
    // Swaying riverside reeds
    for (const rd of RIVER_REEDS) {
      const [sx, sy] = uvToPx(rd.u, rd.v, r);
      if (sx < -20 || sx > viewW + 20 || sy < -20 || sy > viewH + 20) continue;
      const sway = Math.sin(tSec * 2.1 + rd.seed) * 2.8;
      ctx.globalAlpha = tuftA * 0.42;
      ctx.strokeStyle = isNight ? "#2f6b69" : "#456b2e";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + sway * 0.5, sy - 6, sx + sway, sy - 11);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 1B. Inhabited Hand-Inked RPG Settlements, 6-Style World Route Network & Biome Monuments
  if (!isPersonal) {
    paintIslandSettlements({
      ctx,
      data,
      rect: r,
      viewW,
      viewH,
      zoom,
      tSec,
      isNight,
      graphFocus,
      unlockedZones,
      towerCourseIds,
      courseState,
      microLesson,
      microVisA,
    });
  }

  // 2. Macro Region Calligraphy (skip on narrow mobile screens where markers fill the island width)
  const macroA =
    viewW >= 720 ? (1 - smooth01(zoom, 1.25, 1.82)) * (1 - graphFocus * 0.55) : 0;
  if (macroA > 0.05) {
    ctx.save();
    ctx.font = "700 15px ui-serif, 'Songti SC', Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const labels =
      data.domainId === "ai-agents"
        ? [
            { u: 0.275, v: 0.658, t: "西 脉 · 应 用 绿 洲", s: unlockedZones.has(1) },
            { u: 0.725, v: 0.498, t: "东 脉 · 原 理 雪 峰", s: unlockedZones.has(3) },
          ]
        : [{ u: 0.5, v: 0.84, t: data.domainTitle.split("").join(" "), s: true }];
    for (const rt of labels) {
      if (!rt.s) continue;
      const [rx, ry] = uvToPx(rt.u, rt.v, r);
      ctx.globalAlpha = macroA * 0.78;
      ctx.shadowColor = "rgba(8,14,22,0.88)";
      ctx.shadowBlur = 10;
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = "rgba(12,20,30,0.68)";
      ctx.strokeText(rt.t, rx, ry);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#f4e1b8";
      ctx.fillText(rt.t, rx, ry);
    }
    ctx.restore();
  }

  // 3. Multi-Zone Progressive Volumetric Cloud Sea (~82% of island shrouded at 0%, parting zone by zone!)
  const cloudSprite = getCloudSprite();
  if (cloudSprite && !isPersonal) {
    ctx.save();
    for (const cp of ZONE_CLOUD_BANKS) {
      const zOpen = unlockedZones.has(cp.zone);
      const anim = zoneUnlockAnims[cp.zone];
      if (zOpen && !anim) continue;

      let wp = 0;
      if (anim) {
        const prog = Math.min(1, (nowMs - anim.start) / anim.dur);
        wp = 1 - Math.pow(1 - prog, 2.2);
      }
      let a = (isNight ? 0.64 : 0.88) * (1 - graphFocus * 0.35);
      let pu = 0;
      let pv = 0;
      if (wp > 0) {
        const pass = clamp01((wp * 0.62 - cp.dist + 0.08) / 0.14);
        a *= 1 - pass;
        const ang = Math.atan2(cp.v - cp.epicV, cp.u - cp.epicU);
        pu = Math.cos(ang) * pass * 0.14;
        pv = Math.sin(ang) * pass * 0.14;
      }
      if (a < 0.02) continue;
      const [sx, sy] = uvToPx(
        cp.u + Math.sin(tSec * 0.35 + cp.phase) * 0.005 + pu,
        cp.v + Math.cos(tSec * 0.3 + cp.phase) * 0.004 + pv,
        r,
      );
      const sz = cp.r * r.w;
      ctx.globalAlpha = a;
      ctx.drawImage(cloudSprite, sx - sz * 0.5, sy - sz * 0.44, sz, sz * 0.88);
    }
    ctx.restore();
  }

  // 4. Curl-Noise Guiding Wind (Pure Ghost-of-Tsushima Wayfinding — Sole Route Force in Exploration!)
  const windVis =
    (isPersonal ? 0 : 1) *
    (1 - graphFocus * 0.82) *
    (1 - smooth01(microVisA, 0.08, 0.85) * 0.68);
  if (windVis > 0.04) {
    ctx.save();
    for (const w of sim.windWisps) {
      if (w.age < 0 || w.trail.length < 5) continue;
      const env = Math.sin(clamp01(w.age / w.life) * Math.PI);
      if (env < 0.04) continue;
      const pts = w.trail.map(([u, v]) => uvToPx(u, v, r));
      const left: [number, number][] = [];
      const right: [number, number][] = [];
      const ws = (0.76 + 0.14 * Math.min(zoom, 5)) * env;
      for (let i = 0; i < pts.length; i++) {
        const f = i / (pts.length - 1);
        const p0 = pts[Math.max(0, i - 1)]!;
        const p1 = pts[Math.min(pts.length - 1, i + 1)]!;
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l;
        const ny = dx / l;
        const hw = w.maxW * Math.pow(Math.sin(f * Math.PI), 0.9) * (0.35 + 0.65 * f) * ws;
        left.push([pts[i]![0] + nx * hw, pts[i]![1] + ny * hw]);
        right.push([pts[i]![0] - nx * hw, pts[i]![1] - ny * hw]);
      }
      const pFirst = pts[0]!;
      const pLast = pts[pts.length - 1]!;
      const grad = ctx.createLinearGradient(pFirst[0], pFirst[1], pLast[0], pLast[1]);
      const pk = 0.9 * Math.pow(env, 0.72) * windVis;
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(
        0.45,
        w.tint === "aqua" || isNight
          ? `rgba(164,248,255,${(pk * 0.72).toFixed(3)})`
          : `rgba(255,253,242,${(pk * 0.68).toFixed(3)})`,
      );
      grad.addColorStop(0.84, `rgba(255,255,252,${pk.toFixed(3)})`);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.save();
      ctx.shadowColor =
        w.tint === "aqua" || isNight ? "rgba(108,232,240,0.42)" : "rgba(24,54,58,0.28)";
      ctx.shadowBlur = 5;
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
      if (lf.age < 0) continue;
      const env = Math.sin(clamp01(lf.age / lf.life) * Math.PI);
      if (env < 0.04) continue;
      const [sx, sy] = uvToPx(lf.u, lf.v, r);
      const sz = lf.size * (0.68 + 0.13 * Math.min(zoom, 5));
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(lf.rot);
      ctx.globalAlpha = 0.78 * env * windVis;
      ctx.fillStyle = isNight ? "#86efac" : lf.color;
      ctx.beginPath();
      ctx.moveTo(-sz, 0);
      ctx.quadraticCurveTo(0, -sz * 0.52, sz, 0);
      ctx.quadraticCurveTo(0, sz * 0.52, -sz, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // 5. PURE ZERO-LINE EXPLORATION MODE!
  // Relationship arcs ONLY appear when the user explicitly toggles `✦ 关系全景` (`graphFocus > 0.03`).
  const courseRelFade = (1 - smooth01(zoom, 3.5, 5.0)) * graphFocus;
  if (!isPersonal && courseRelFade > 0.03) {
    data.courseRelations.forEach((rel, idx) => {
      const fc = cMap.get(rel.fromCourseId);
      const tc = cMap.get(rel.toCourseId);
      if (!fc || !tc) return;
      if (!unlockedZones.has(fc.fogZone) || !unlockedZones.has(tc.fogZone)) {
        return;
      }
      const [x1, y1] = uvToPx(fc.u, fc.v, r);
      const [x2, y2] = uvToPx(tc.u, tc.v, r);
      const isConn =
        Boolean(focusCourseId) &&
        (rel.fromCourseId === focusCourseId || rel.toCourseId === focusCourseId);
      const color =
        rel.kind === "prerequisite"
          ? "#f2d07b"
          : rel.kind === "application"
            ? "#6ee7b7"
            : "#7dd3fc";
      const alpha = focusCourseId
        ? isConn
          ? 0.94
          : 0.14
        : rel.kind === "prerequisite"
          ? 0.78
          : 0.64;
      const width = isConn ? 2.5 : rel.kind === "prerequisite" ? 1.85 : 1.45;
      const lbl = isConn
        ? rel.kind === "prerequisite"
          ? "先修"
          : rel.kind === "application"
            ? "应用"
            : "对照"
        : undefined;
      drawRelArc(
        ctx,
        x1,
        y1 - 24,
        x2,
        y2 - 24,
        color,
        width,
        alpha * courseRelFade,
        rel.kind === "contrast",
        rel.kind === "contrast" ? "double" : "single",
        idx % 2 === 0 ? 1 : -1,
        lbl,
      );
    });
  }

  if (isPersonal && graphFocus > 0.03 && personalNotes.length) {
    personalRelations.forEach((rel, idx) => {
      const fn = pNoteMap.get(rel.fromId);
      const tn = pNoteMap.get(rel.toId);
      if (!fn || !tn) return;
      const [x1, y1] = uvToPx(fn.u, fn.v, r);
      const [x2, y2] = uvToPx(tn.u, tn.v, r);
      const isConn =
        Boolean(focusNoteId) && (rel.fromId === focusNoteId || rel.toId === focusNoteId);
      const color =
        rel.kind === "prerequisite"
          ? "#f2d07b"
          : rel.kind === "application"
            ? "#6ee7b7"
            : "#7dd3fc";
      const alpha = (focusNoteId ? (isConn ? 0.96 : 0.2) : 0.88) * graphFocus;
      const lbl =
        rel.kind === "prerequisite" ? "先修" : rel.kind === "application" ? "应用" : "相关";
      drawRelArc(
        ctx,
        x1,
        y1 - 26,
        x2,
        y2 - 26,
        color,
        isConn ? 2.6 : 1.9,
        alpha,
        rel.kind === "related",
        rel.kind === "related" ? "none" : "single",
        idx % 2 === 0 ? 1 : -1,
        lbl,
      );
    });
  }

  const lessonRelA = smooth01(zoom, 2.95, 4.1) * (1 - microT * 0.7) * graphFocus;
  if (lessonRelA > 0.03) {
    data.links.forEach((lk, idx) => {
      if (lk.fromDomainId !== data.domainId || lk.toDomainId !== data.domainId) return;
      const fl = lMap.get(lk.fromLessonId);
      const tl = lMap.get(lk.toLessonId);
      if (!fl || !tl) return;
      if (!unlockedZones.has(fl.fogZone) || !unlockedZones.has(tl.fogZone)) return;
      const isConn =
        Boolean(focusLessonId) &&
        (lk.fromLessonId === focusLessonId || lk.toLessonId === focusLessonId);
      const [x1, y1] = uvToPx(fl.u, fl.v, r);
      const [x2, y2] = uvToPx(tl.u, tl.v, r);
      const color = lk.kind === "application" ? "#6ee7b7" : "#7dd3fc";
      drawRelArc(
        ctx,
        x1,
        y1 - 22,
        x2,
        y2 - 22,
        color,
        isConn ? 2.3 : 1.5,
        (isConn ? 0.94 : 0.55) * lessonRelA,
        lk.kind !== "application",
        lk.kind === "application" ? "single" : "double",
        idx % 2 === 0 ? 1 : -1,
        isConn ? (lk.kind === "application" ? "应用" : "对照") : undefined,
      );
    });
  }

  // 6. INTERACTIVE FLOATING TARGET LANDMARKS (TARGET-FIRST HIERARCHY!)
  const hits: IslandHitNode[] = [];
  const placed: LabelBox[] = [
    { x: 0, y: 0, w: 360, h: 124 },
    { x: 0, y: viewH - 80, w: 380, h: 80 },
    { x: viewW - 290, y: viewH - 84, w: 290, h: 84 },
  ];
  if (drawerInsetRight > 0) {
    placed.push({ x: viewW - drawerInsetRight, y: 0, w: drawerInsetRight, h: viewH });
  }

  const inCornerHud = (x: number, y: number) =>
    (x < 340 && y < 118) ||
    (x < 350 && y > viewH - 84) ||
    (x > viewW - 285 && y > viewH - 84);

  // Personal Knowledge Star Beacons (primary floating focus in `我的知识`)
  if (isPersonal && personalNotes.length) {
    for (const pn of personalNotes) {
      const [sx, sy] = uvToPx(pn.u, pn.v, r);
      if (sx < 36 || sx > viewW - 36 || sy < 72 || sy > viewH - 72 || inCornerHud(sx, sy)) continue;
      const isHi =
        (selected?.type === "personalNote" && selected.id === pn.id) ||
        (hovered?.type === "personalNote" && hovered.id === pn.id);
      const hiT = stepLift(markerLift, `pn:${pn.id}`, isHi ? 1 : 0);
      const fh = drawPersonalStarPin(ctx, sx, sy, pn.blockerCount > 0, hiT, 1, tSec);
      const st = pn.title.length > 14 ? `${pn.title.slice(0, 14)}…` : pn.title;
      drawCartoLabel(
        ctx,
        st,
        sx,
        sy + 16,
        "600 12.2px system-ui, sans-serif",
        "#dcfcff",
        1,
        placed,
        hiT,
        true,
      );
      hits.push({
        type: "personalNote",
        id: pn.id,
        data: pn,
        sx,
        sy: sy - fh,
        r: 26,
        prio: 25,
      });
    }
  }

  // Coastal Harbors (quiet tertiary peripheral anchors in Public layer only)
  const portA = isPersonal ? 0 : (1 - smooth01(zoom, 2.0, 2.9)) * 0.78;
  if (portA > 0.05) {
    for (const pt of data.ports) {
      const [sx, sy] = uvToPx(pt.u, pt.v, r);
      if (sx < 36 || sx > viewW - 36 || sy < 68 || sy > viewH - 76 || inCornerHud(sx, sy)) continue;
      const isHi =
        (hovered?.type === "port" && hovered.id === pt.domainId) ||
        (selected?.type === "port" && selected.id === pt.domainId);
      const hiT = stepLift(markerLift, `port:${pt.domainId}`, isHi ? 1 : 0);
      drawHarborCompass(ctx, sx, sy, hiT, portA);
      drawCartoLabel(
        ctx,
        pt.name,
        sx,
        sy + 19,
        "600 10.8px system-ui, sans-serif",
        "#d8c494",
        portA * 0.88,
        placed,
        hiT,
        false,
      );
      hits.push({ type: "port", id: pt.domainId, data: pt, sx, sy, r: 19, prio: 8 });
    }
  }

  // Determine the ONE immediate actionable objective course on the active Guiding Wind route
  const activeObjectiveCourseId = !isPersonal
    ? (sim.activeRouteCourses.find(
        (rc) =>
          unlockedZones.has(rc.fogZone) &&
          (courseProgress[rc.id] ?? 0) < 2,
      )?.id ??
      data.courses.find(
        (c) =>
          unlockedZones.has(c.fogZone) &&
          (courseProgress[c.id] ?? 0) < 2 &&
          (c.isRoot || c.prereqs.every((pid) => (courseProgress[pid] ?? 0) >= 2)),
      )?.id ??
      data.courses.find((c) => unlockedZones.has(c.fogZone))?.id ??
      windTargetCourseId)
    : null;

  // Course Floating Targets (Clear AAA Visual Priority: Primary Objective -> Ready/On-Route -> Regional Fog Towers)
  for (const c of data.courses) {
    const locked = !unlockedZones.has(c.fogZone);
    const towerZone = towerZoneByCourseId.get(c.id);
    const cSig = p.signalsByCourseId.get(c.id);
    const prog = courseProgress[c.id] ?? 0;

    // In `我的知识` (`isPersonal`), NEVER smear ghosted 18% fog-lock or unstudied public course labels across the painting!
    // Only show courses where the user has real study footprints or linked personal notes.
    if (isPersonal) {
      if (prog === 0 && (cSig?.noteCount ?? 0) === 0 && (cSig?.blockerCount ?? 0) === 0) {
        continue;
      }
      if (locked) continue;
    }
    if (locked && !towerZone) continue;

    const zDetail = towerZone ? fogEval.zones[towerZone] : undefined;
    const canUnlockThisTower = Boolean(zDetail?.eligible);

    const cs = courseState.get(c.id)!;
    const isSel = selected?.type === "course" && selected.id === c.id;
    const isHov = hovered?.type === "course" && hovered.id === c.id;
    const isPrimaryObj = !isPersonal && !locked && c.id === activeObjectiveCourseId;
    const isRouteGoal = !isPersonal && !locked && c.id === windTargetCourseId;
    const isOnRoute = !isPersonal && sim.activeRouteCourseIds.has(c.id);
    const isReady = c.isRoot || c.prereqs.every((pid) => (courseProgress[pid] ?? 0) >= 2);
    const isResonant = Boolean(focusCourseId && connectedCourses.has(c.id) && !isSel && !isHov);
    const isFutureLocked =
      !isPersonal &&
      !locked &&
      !isPrimaryObj &&
      !isReady &&
      prog === 0 &&
      !isSel &&
      !isHov &&
      !isResonant &&
      graphFocus < 0.2;

    let dim = 1;
    if (isPersonal) dim = 0.78;
    else if (locked) dim = canUnlockThisTower ? 1 : 0.88;
    else if (isFutureLocked) dim *= isOnRoute ? 0.82 : 0.66;
    if (focusCourseId && !connectedCourses.has(c.id) && !isSel) dim *= 0.3;

    const iconA = (locked ? 1 : cs.parentIconA) * dim;
    if (iconA < 0.05) continue;
    const [sx, sy] = uvToPx(c.u, c.v, r);
    if (sx < 40 || sx > viewW - 40 || sy < 72 || sy > viewH - 76 || inCornerHud(sx, sy)) continue;

    const hiT = stepLift(markerLift, `course:${c.id}`, isSel || isHov ? 1 : 0);
    // Locked regional fog towers ALWAYS render as mysterious signal spires emerging from the clouds!
    const fh =
      c.kind === "statue" || locked
        ? drawStatueSpire(
            ctx,
            sx,
            sy,
            !locked || canUnlockThisTower,
            hiT,
            isPrimaryObj || (locked && canUnlockThisTower),
            prog,
            iconA,
            tSec,
          )
        : drawDomainEmblem(
            ctx,
            sx,
            sy,
            prog,
            Boolean(c.labTitle),
            hiT,
            isPrimaryObj,
            isRouteGoal,
            isFutureLocked,
            isResonant,
            iconA,
            tSec,
          );

    const lbl = locked
      ? canUnlockThisTower
        ? `${c.shortLabel} · 点击驱散迷雾`
        : `${c.shortLabel} · 迷雾封印`
      : c.shortLabel;
    const lblCol = locked
      ? canUnlockThisTower
        ? "#a6f8ff"
        : "#fbd088"
      : isPrimaryObj || isResonant
        ? "#a6f8ff"
        : prog === 2
          ? "#fae29c"
          : isFutureLocked
            ? "#dcd5c4"
            : "#fbf4e2";
    const forceLbl =
      !isPersonal &&
      (c.isRoot || locked || isSel || isHov || isPrimaryObj || isRouteGoal || isResonant);
    drawCartoLabel(
      ctx,
      lbl,
      sx,
      sy + 16,
      isPrimaryObj ? "700 13.2px system-ui, sans-serif" : "700 12.4px system-ui, sans-serif",
      lblCol,
      iconA,
      placed,
      hiT,
      forceLbl,
    );
    if (locked && zDetail && !canUnlockThisTower) {
      drawCartoLabel(
        ctx,
        `需掌握 ${Math.min(zDetail.requiredMasteredLessons, zDetail.currentMasteredLessons)}/${zDetail.requiredMasteredLessons} 节`,
        sx,
        sy + 31.5,
        "600 10.6px system-ui, sans-serif",
        "#f6d884",
        iconA * 0.92,
        placed,
        0,
        true,
      );
    } else if (isPrimaryObj && !focusCourseId && cs.parentIconA > 0.45) {
      const cue = prog === 1 ? "继续推进" : c.isRoot ? "当前起点" : "下一站";
      drawCartoLabel(
        ctx,
        cue,
        sx,
        sy + 31.5,
        "600 10.6px system-ui, sans-serif",
        "#f6d884",
        iconA * 0.94,
        placed,
        0,
        true,
      );
    }
    hits.push({
      type: "course",
      id: c.id,
      data: c,
      sx,
      sy: sy - fh,
      r: 26,
      prio: isPrimaryObj ? 16 : c.kind === "statue" || locked ? 14 : 11,
    });
  }

  // Lesson Floating Teleport Crystals (3.0x+ — Ordered L1 -> L2 -> L3 along terrain ascent trail)
  for (const c of data.courses) {
    const cs = courseState.get(c.id)!;
    if (!unlockedZones.has(c.fogZone) || cs.childT < 0.14) continue;
    const childA = smooth01(cs.childT, 0.14, 0.78);
    const [cx, cy] = uvToPx(c.u, c.v, r);
    const wmY = cy - 0.075 * r.h;
    const wmFade = 1 - smooth01(microVisA, 0.05, 0.35);
    if (
      cx > 50 &&
      cx < viewW - 50 &&
      wmY > 70 &&
      wmY < viewH - 80 &&
      !inCornerHud(cx, wmY) &&
      childA * wmFade > 0.08
    ) {
      drawCartoLabel(
        ctx,
        `〔 ${c.shortLabel} 〕`,
        cx,
        wmY,
        "700 14.5px ui-serif, 'Songti SC', Georgia, serif",
        "#f5e2b5",
        childA * wmFade * 0.9,
        placed,
        0,
        false,
      );
    }
    const nextLessonId =
      c.lessons.find((ls) => (lessonProgress[ls.id] ?? 0) < 2)?.id ?? null;

    for (const l of c.lessons) {
      const [lx, ly] = uvToPx(l.u, l.v, r);
      if (lx < 36 || lx > viewW - 36 || ly < 70 || ly > viewH - 76 || inCornerHud(lx, ly)) continue;
      const isMicro = Boolean(microLesson && microLesson.id === l.id && microT > 0.08);
      const lp = lessonProgress[l.id] ?? 0;
      const isNextL = !isPersonal && l.id === nextLessonId && lp < 2;
      const baseVis = lp === 2 || isNextL ? 1 : 0.84;
      const siblingFade = 1 - smooth01(microVisA, 0.06, 0.42);
      const la = isMicro ? 1 : childA * siblingFade * baseVis;
      if (la < 0.06) continue;
      const sig = signalsByLessonId.get(l.id);
      const hasNote = (sig?.noteCount ?? 0) > 0;
      const hasBlocker = (sig?.blockerCount ?? 0) > 0;
      const isHi =
        (selected?.type === "lesson" && selected.id === l.id) ||
        (hovered?.type === "lesson" && hovered.id === l.id);
      const hiT = stepLift(markerLift, `lesson:${l.id}`, isHi ? 1 : 0);
      const fh = drawTeleportStar(
        ctx,
        lx,
        ly,
        lp,
        hasNote,
        hasBlocker,
        hiT,
        isMicro && microVisA > 0.35,
        isNextL,
        la,
        tSec,
      );
      // Single clean label handoff (ZERO double-exposed overlapping labels!)
      if (!(isMicro && microVisA > 0.25)) {
        drawCartoLabel(
          ctx,
          `L${l.index} ${l.shortLabel}`,
          lx,
          ly + 16,
          isNextL ? "700 12.4px system-ui, sans-serif" : "700 11.8px system-ui, sans-serif",
          lp === 2 ? "#fae29c" : isNextL ? "#a6f8ff" : "#fbf4e2",
          la,
          placed,
          hiT,
          isHi || isNextL,
        );
      }
      hits.push({
        type: "lesson",
        id: l.id,
        data: l,
        sx: lx,
        sy: ly - fh,
        r: 25,
        prio: isNextL ? 17 : 15,
      });
    }
  }

  // Close-Zoom Elevated Floating Reliquary Concept Medallions
  // World-space organic placement along the lesson's winding cobblestone road by ascending learning difficulty (ZERO rings!)
  if (microLesson && microVisA > 0.05) {
    const l = microLesson;
    const [lcx, lcy] = uvToPx(l.u, l.v, r);
    const maxSafeX = Math.max(240, viewW - drawerInsetRight - 52);

    const cPts = l.conceptNodes.slice(0, 6).map((cn, i) => {
      const [sx, sy] = uvToPx(cn.u, cn.v, r);
      return { ...cn, lesson: l, sx, sy, idx: i };
    });

    for (const cp of cPts) {
      if (
        cp.sx < 44 ||
        cp.sx > maxSafeX ||
        cp.sy < 86 ||
        cp.sy > viewH - 76 ||
        inCornerHud(cp.sx, cp.sy)
      ) {
        continue;
      }
      const isHi =
        (selected?.type === "concept" && selected.id === cp.id) ||
        (hovered?.type === "concept" && hovered.id === cp.id);
      const hiT = stepLift(markerLift, `concept:${cp.id}`, isHi ? 1 : 0);
      const fh = drawConceptMedallion(
        ctx,
        cp.sx,
        cp.sy,
        cp.iconKind,
        cp.difficulty,
        hiT,
        microVisA,
        tSec,
        cp.idx,
      );
      const labelColor =
        cp.difficulty === 1
          ? "#eefbf2"
          : cp.difficulty === 2
            ? "#ffffff"
            : "#fff5d6";
      drawCartoLabel(
        ctx,
        `${cp.idx + 1} · ${cp.title}`,
        cp.sx,
        cp.sy + 18,
        "700 12.6px system-ui, sans-serif",
        labelColor,
        microVisA,
        placed,
        hiT,
        true,
      );
      hits.push({
        type: "concept",
        id: cp.id,
        data: cp,
        sx: cp.sx,
        sy: cp.sy - fh,
        r: 26,
        prio: 20,
      });
    }

    if (
      microVisA > 0.25 &&
      lcx > 52 &&
      lcx < maxSafeX &&
      lcy > 76 &&
      lcy < viewH - 74
    ) {
      drawCartoLabel(
        ctx,
        `${l.courseShort} · L${l.index} ${l.shortLabel}`,
        lcx,
        lcy + 19,
        "700 13.0px system-ui, sans-serif",
        "#f8dc88",
        1,
        placed,
        1,
        true,
      );
    }
  }

  return hits;
}
