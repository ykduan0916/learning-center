import type { IslandCourse } from "@/lib/star-map/living-island-data";
import type { ProgressState } from "@/lib/star-map/expedition";

export const ISLAND_MAP_W = 2466;
export const ISLAND_MAP_H = 1372;
export const ISLAND_ASPECT = ISLAND_MAP_W / ISLAND_MAP_H;

export const PAINTED_RIVER_CTRL: readonly [number, number][] = [
  [0.506, 0.322],
  [0.52, 0.376],
  [0.486, 0.448],
  [0.505, 0.518],
  [0.514, 0.576],
  [0.503, 0.618],
];

export const PAINTED_WEST_MAIN_SPINE: readonly [number, number][] = [
  [0.334, 0.788],
  [0.354, 0.798],
  [0.370, 0.786],
  [0.353, 0.770],
  [0.346, 0.754],
  [0.342, 0.738],
  [0.339, 0.712],
  [0.3345, 0.680],
  [0.3295, 0.652],
  [0.3245, 0.635],
  [0.301, 0.620],
  [0.276, 0.605],
  [0.274, 0.590],
  [0.2697, 0.575],
  [0.2662, 0.560],
  [0.2678, 0.545],
  [0.2701, 0.530],
  [0.2766, 0.515],
  [0.285, 0.500],
  [0.2972, 0.485],
  [0.304, 0.470],
  [0.3104, 0.455],
  [0.3266, 0.440],
  [0.3431, 0.425],
  [0.3548, 0.410],
  [0.3589, 0.395],
  [0.3581, 0.380],
  [0.3601, 0.365],
  [0.376, 0.348],
  [0.385, 0.335],
  [0.3753, 0.320],
  [0.3717, 0.305],
  [0.3694, 0.275],
  [0.3737, 0.260],
  [0.3788, 0.245],
  [0.3755, 0.230],
  [0.3684, 0.215],
];

export const PAINTED_WEST_SPUR_SW: readonly [number, number][] = [
  [0.276, 0.605],
  [0.272, 0.620],
  [0.260, 0.635],
  [0.249, 0.650],
  [0.235, 0.666],
];

export const PAINTED_WEST_SPUR_FOREST: readonly [number, number][] = [
  [0.2766, 0.515],
  [0.2551, 0.515],
  [0.2374, 0.500],
  [0.2046, 0.500],
  [0.190, 0.530],
];

export const ALL_PAINTED_WEST_ROADS: readonly (readonly [number, number][])[] = [
  PAINTED_WEST_MAIN_SPINE,
  PAINTED_WEST_SPUR_SW,
  PAINTED_WEST_SPUR_FOREST,
];

export type SplineSample = {
  u: number;
  v: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  s: number;
};

export type FluidWindWisp = {
  u: number;
  v: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  turb: number;
  maxW: number;
  curlSign: 1 | -1;
  doesCurl: boolean;
  tint: "ivory" | "aqua";
  trail: [number, number][];
};

export type FluidWindLeaf = {
  u: number;
  v: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  drag: number;
  rot: number;
  spin: number;
  flipPhase: number;
  size: number;
  color: string;
};

export type RiverStreamline = {
  s: number;
  bankOff: number;
  life: number;
  age: number;
  seed: number;
  trail: [number, number][];
};

export type LakeRipple = {
  u: number;
  v: number;
  age: number;
  life: number;
};

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smooth01(x: number, e0: number, e1: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function nHash2(ix: number, iy: number): number {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function smoothNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = nHash2(ix, iy);
  const b = nHash2(ix + 1, iy);
  const c = nHash2(ix, iy + 1);
  const d = nHash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm2D(x: number, y: number): number {
  return (
    0.62 * smoothNoise2D(x, y) +
    0.38 * smoothNoise2D(x * 2.07 + 17.3, y * 2.07 + 9.1)
  );
}

/** Divergence-free 2D Curl Noise for organic, swirling, non-repeating aerodynamic wind currents. */
export function curl2D(x: number, y: number, t: number): [number, number] {
  const eps = 0.04;
  const tx = t * 0.23;
  const ty = t * 0.17;
  const pYp = fbm2D(x + tx, y + eps + ty);
  const pYm = fbm2D(x + tx, y - eps + ty);
  const pXp = fbm2D(x + eps + tx, y + ty);
  const pXm = fbm2D(x - eps + tx, y + ty);
  return [(pYp - pYm) / (2 * eps), -(pXp - pXm) / (2 * eps)];
}

/** Non-repeating irrational-frequency gust breath envelope. */
export function breathingGust(t: number): number {
  const g =
    0.48 +
    0.26 * Math.sin(t * 0.41 + 0.5) +
    0.18 * Math.sin(t * 0.73 + 2.1) +
    0.12 * Math.sin(t * 1.29 + 4.3) +
    0.08 * Math.cos(t * 0.19 + 1.1);
  return 0.25 + 0.95 * Math.pow(clamp01(g), 1.35);
}

export function sampleCatmullRom2D(
  pts: readonly [number, number][],
  segs = 18,
): [number, number][] {
  if (pts.length < 2) return pts.map((p) => [p[0], p[1]]);
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 *
          (2 * p1[0] +
            (-p0[0] + p2[0]) * t +
            (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
            (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 *
          (2 * p1[1] +
            (-p0[1] + p2[1]) * t +
            (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
            (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  const last = pts[pts.length - 1]!;
  out.push([last[0], last[1]]);
  return out;
}

function buildArcSpline(pts: readonly [number, number][], segs: number): SplineSample[] {
  const raw = sampleCatmullRom2D(pts, segs);
  const cum = [0];
  for (let i = 1; i < raw.length; i++) {
    cum.push(
      cum[i - 1]! +
        Math.hypot(
          (raw[i]![0] - raw[i - 1]![0]) * ISLAND_ASPECT,
          raw[i]![1] - raw[i - 1]![1],
        ),
    );
  }
  const total = cum[cum.length - 1] || 1;
  return raw.map((pt, i) => {
    const prev = raw[Math.max(0, i - 1)]!;
    const next = raw[Math.min(raw.length - 1, i + 1)]!;
    const dx = (next[0] - prev[0]) * ISLAND_ASPECT;
    const dy = next[1] - prev[1];
    const l = Math.hypot(dx, dy) || 1;
    return {
      u: pt[0],
      v: pt[1],
      tx: dx / l,
      ty: dy / l,
      nx: -dy / l,
      ny: dx / l,
      s: cum[i]! / total,
    };
  });
}

function sampleArcSpline(spline: readonly SplineSample[], s: number) {
  const cl = clamp01(s);
  const f = cl * (spline.length - 1);
  const i0 = Math.floor(f);
  const i1 = Math.min(spline.length - 1, i0 + 1);
  const t = f - i0;
  const a = spline[i0]!;
  const b = spline[i1]!;
  return {
    u: lerp(a.u, b.u, t),
    v: lerp(a.v, b.v, t),
    tx: lerp(a.tx, b.tx, t),
    ty: lerp(a.ty, b.ty, t),
    nx: lerp(a.nx, b.nx, t),
    ny: lerp(a.ny, b.ny, t),
  };
}

const LEAF_COLORS = ["#a7cf4a", "#d9e86a", "#78b33c", "#f3d86b", "#92c44c", "#c8df64"];

export class FluidIslandSim {
  public windSpline: SplineSample[] = [];
  public windDir: [number, number] = [0, -1];
  public windWisps: FluidWindWisp[] = [];
  public windLeaves: FluidWindLeaf[] = [];
  public riverSpine: SplineSample[];
  public riverStreamlines: RiverStreamline[];
  public lakeRipples: LakeRipple[];
  public activeRouteCourses: IslandCourse[] = [];
  public activeRouteCourseIds: Set<string> = new Set();
  public activeObjectiveCourseId: string | null = null;

  private rngState = 1337;

  constructor(seed = 4242) {
    this.rngState = seed >>> 0 || 1;
    this.riverSpine = buildArcSpline(PAINTED_RIVER_CTRL, 22);
    this.riverStreamlines = Array.from({ length: 16 }, (_, i) => ({
      s: this.rand(),
      bankOff: (this.rand() - 0.5) * 0.0115,
      life: 2.2 + this.rand() * 2.4,
      age: this.rand() * 3.0,
      seed: i * 17.3 + this.rand() * 10,
      trail: [],
    }));
    this.lakeRipples = Array.from({ length: 6 }, (_, i) => ({
      u: 0.466 + this.rand() * 0.056,
      v: 0.268 + this.rand() * 0.036,
      age: (i / 6) * 4.5,
      life: 4.2 + this.rand() * 2.2,
    }));
  }

  private rand(): number {
    // Fast Mulberry32 PRNG for deterministic smooth behavior across SSR/tests
    let t = (this.rngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public setRoute(
    courses: readonly IslandCourse[],
    targetCourseId: string,
    lessonProgress: Record<string, ProgressState>,
    unlockedZones?: ReadonlySet<number>,
  ): IslandCourse[] {
    const byId = new Map(courses.map((c) => [c.id, c]));
    const chain: IslandCourse[] = [];
    const seen = new Set<string>();
    const dfs = (cid: string) => {
      if (seen.has(cid)) return;
      seen.add(cid);
      const c = byId.get(cid);
      if (!c) return;
      for (const pid of c.prereqs) dfs(pid);
      chain.push(c);
    };
    dfs(targetCourseId);
    if (chain.length === 0 && courses.length > 0) chain.push(courses[0]!);
    this.activeRouteCourses = chain;
    this.activeRouteCourseIds = new Set(chain.map((c) => c.id));

    // Identify the exact first unmastered course on the active route (the learner's Next Actionable Objective),
    // falling back to the domain's unlocked Zone 0 starter course when the selected route starts inside a locked fog zone!
    const fallbackStarter =
      courses.find((c) => !unlockedZones || unlockedZones.has(c.fogZone)) ??
      courses[0];
    const nextObjCourse =
      chain.find(
        (c) =>
          (!unlockedZones || unlockedZones.has(c.fogZone)) &&
          (c.lessons.length > 0
            ? c.lessons.some((l) => (lessonProgress[l.id] ?? 0) < 2)
            : true),
      ) ?? fallbackStarter ?? chain[0];
    this.activeObjectiveCourseId = nextObjCourse?.id ?? null;

    // Weave the Guiding Wind spline smoothly through unlocked courses on the route,
    // terminating gently at the first fog-edge Signal Tower so wind never blows blindly over sealed clouds!
    const ctrl: [number, number][] = [];
    const effectiveChain =
      unlockedZones && chain[0] && !unlockedZones.has(chain[0].fogZone) && fallbackStarter
        ? [fallbackStarter, chain[0]]
        : chain;
    for (const c of effectiveChain) {
      const isLocked = Boolean(unlockedZones && !unlockedZones.has(c.fogZone));
      if (isLocked) {
        // Point wind gently toward the edge of the first locked zone, then stop!
        const prev = ctrl[ctrl.length - 1];
        if (prev) {
          ctrl.push([prev[0] + (c.u - prev[0]) * 0.45, prev[1] + (c.v - prev[1]) * 0.45]);
        } else if (fallbackStarter) {
          ctrl.push([fallbackStarter.u, fallbackStarter.v]);
        }
        break;
      }
      if (c.id === this.activeObjectiveCourseId && c.lessons.length >= 2) {
        const firstL = c.lessons[0]!;
        const midL = c.lessons[Math.floor(c.lessons.length / 2)]!;
        const lastL = c.lessons[c.lessons.length - 1]!;
        ctrl.push([firstL.u, firstL.v]);
        if (c.lessons.length >= 3) ctrl.push([midL.u, midL.v]);
        ctrl.push([lastL.u, lastL.v]);
      } else {
        ctrl.push([c.u, c.v]);
      }
    }
    if (ctrl.length < 2 && ctrl.length === 1) {
      ctrl.push([ctrl[0]![0] - 0.02, ctrl[0]![1] - 0.055]);
    }

    this.windSpline = buildArcSpline(ctrl, 24);
    const firstPt = ctrl[0]!;
    const endPt = ctrl[ctrl.length - 1]!;
    const dx = (endPt[0] - firstPt[0]) * ISLAND_ASPECT;
    const dy = endPt[1] - firstPt[1];
    const len = Math.hypot(dx, dy) || 1;
    this.windDir = [dx / len, dy / len];

    // 36 fluid wisps in 12 cohesive 3-wisp gust packs
    this.windWisps = [];
    for (let p = 0; p < 12; p++) {
      const anchor = {
        s: (p / 12) * 0.8,
        lat: (this.rand() - 0.5) * 0.055,
      };
      for (let k = 0; k < 3; k++) {
        const w = this.createWisp(true, anchor);
        this.windWisps.push(w);
      }
    }
    this.windLeaves = Array.from({ length: 160 }, () => this.createLeaf(true));

    // Pre-warm 85 fluid steps so frame 1 already shows sweeping natural ribbons
    for (let i = 0; i < 85; i++) {
      this.step(0.024, i * 0.024);
    }
    return chain;
  }

  private createWisp(
    stagger: boolean,
    anchor?: { s: number; lat: number },
  ): FluidWindWisp {
    const startS = anchor
      ? clamp01(anchor.s + (this.rand() - 0.5) * 0.08)
      : this.rand() * 0.78;
    const sp = sampleArcSpline(this.windSpline, startS);
    const lat = anchor
      ? anchor.lat + (this.rand() - 0.5) * 0.036
      : (this.rand() - 0.5) * 0.072;
    const u = sp.u + (sp.nx * lat) / ISLAND_ASPECT;
    const v = sp.v + sp.ny * lat;
    const spd = 0.088 + this.rand() * 0.048;
    const life = 2.4 + this.rand() * 1.9;
    return {
      u,
      v,
      vx: sp.tx * spd,
      vy: sp.ty * spd,
      life,
      age: stagger ? this.rand() * life : -this.rand() * 0.55,
      turb: 0.046 + this.rand() * 0.038,
      maxW: 1.95 + this.rand() * 1.35,
      curlSign: this.rand() > 0.5 ? 1 : -1,
      doesCurl: this.rand() < 0.48,
      tint: this.rand() > 0.42 ? "ivory" : "aqua",
      trail: [[u, v]],
    };
  }

  private createLeaf(stagger: boolean): FluidWindLeaf {
    const startS = stagger ? this.rand() * 0.94 : this.rand() * 0.65;
    const sp = sampleArcSpline(this.windSpline, startS);
    const lat = (this.rand() - 0.5) * 0.095;
    const u = sp.u + (sp.nx * lat) / ISLAND_ASPECT;
    const v = sp.v + sp.ny * lat;
    const spd = 0.042 + this.rand() * 0.038;
    const life = 3.8 + this.rand() * 3.8;
    return {
      u,
      v,
      vx: sp.tx * spd,
      vy: sp.ty * spd,
      life,
      age: stagger ? this.rand() * life : 0,
      drag: 0.72 + this.rand() * 0.58,
      rot: this.rand() * Math.PI * 2,
      spin: (this.rand() - 0.5) * 5.8,
      flipPhase: this.rand() * Math.PI * 2,
      size: 3.5 + this.rand() * 2.2,
      color: LEAF_COLORS[Math.floor(this.rand() * LEAF_COLORS.length)]!,
    };
  }

  private nearestGuide(u: number, v: number) {
    let bestD = 999;
    let bestIdx = 0;
    for (let i = 0; i < this.windSpline.length; i += 2) {
      const sp = this.windSpline[i]!;
      const d = Math.hypot((u - sp.u) * ISLAND_ASPECT, v - sp.v);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const sp = this.windSpline[bestIdx]!;
    return {
      sp,
      pullX: (sp.u - u) * ISLAND_ASPECT,
      pullY: sp.v - v,
      s: sp.s,
    };
  }

  public step(dtRaw: number, tSec: number): void {
    const dt = Math.min(0.036, Math.max(0.002, dtRaw));
    const gEnv = breathingGust(tSec);

    if (this.windSpline.length >= 2) {
      for (let i = 0; i < this.windWisps.length; i++) {
        const w = this.windWisps[i]!;
        w.age += dt;
        if (w.age < 0) continue;
        if (w.age >= w.life) {
          this.windWisps[i] = this.createWisp(false);
          continue;
        }
        const ratio = w.age / w.life;
        const guide = this.nearestGuide(w.u, w.v);
        if (guide.s > 0.97 && ratio > 0.35) {
          w.age = Math.max(w.age, w.life * 0.86);
        }

        const [cx, cy] = curl2D(w.u * ISLAND_ASPECT * 6.4, w.v * 6.4, tSec);
        const localSurge =
          0.76 +
          0.54 *
            Math.sin(
              (w.u * ISLAND_ASPECT * this.windDir[0] + w.v * this.windDir[1]) * 12.0 -
                tSec * 1.85 +
                cx * 2.2,
            );
        const speedMul = gEnv * clamp01(localSurge + 0.35);
        const baseSpd =
          (0.084 + 0.056 * speedMul) *
          (1.0 - 0.3 * Math.max(0, ratio - 0.72));

        let tvx =
          guide.sp.tx * baseSpd +
          guide.pullX * 0.52 +
          cx * w.turb * (0.75 + 0.65 * gEnv);
        let tvy =
          guide.sp.ty * baseSpd +
          guide.pullY * 0.52 +
          cy * w.turb * (0.75 + 0.65 * gEnv);

        if (w.doesCurl && ratio > 0.68) {
          const cAmt = (ratio - 0.68) / 0.32;
          const curSpeed = Math.hypot(w.vx, w.vy) || 0.07;
          const perpX = -w.vy / curSpeed;
          const perpY = w.vx / curSpeed;
          tvx = w.vx * 0.9 + perpX * w.curlSign * curSpeed * 1.85 * cAmt;
          tvy = w.vy * 0.9 + perpY * w.curlSign * curSpeed * 1.85 * cAmt;
        }

        const alpha = 1 - Math.exp(-4.6 * dt);
        w.vx += (tvx - w.vx) * alpha;
        w.vy += (tvy - w.vy) * alpha;
        w.u += (w.vx * dt) / ISLAND_ASPECT;
        w.v += w.vy * dt;

        const lastPt = w.trail[w.trail.length - 1];
        if (
          !lastPt ||
          Math.hypot((w.u - lastPt[0]) * ISLAND_ASPECT, w.v - lastPt[1]) > 0.0022
        ) {
          w.trail.push([w.u, w.v]);
          if (w.trail.length > 56) w.trail.shift();
        }
      }

      for (let i = 0; i < this.windLeaves.length; i++) {
        const lf = this.windLeaves[i]!;
        lf.age += dt;
        if (lf.age >= lf.life) {
          this.windLeaves[i] = this.createLeaf(false);
          continue;
        }
        const guide = this.nearestGuide(lf.u, lf.v);
        const [cx, cy] = curl2D(
          lf.u * ISLAND_ASPECT * 7.8 + 3.1,
          lf.v * 7.8 + 1.7,
          tSec * 0.9,
        );
        const baseSpd = (0.042 + 0.044 * gEnv) * lf.drag;
        const tvx =
          guide.sp.tx * baseSpd +
          guide.pullX * 0.36 +
          cx * 0.062 * (0.65 + 0.65 * gEnv);
        const tvy =
          guide.sp.ty * baseSpd +
          guide.pullY * 0.36 +
          cy * 0.062 * (0.65 + 0.65 * gEnv);
        const a = 1 - Math.exp(-3.0 * dt);
        lf.vx += (tvx - lf.vx) * a;
        lf.vy += (tvy - lf.vy) * a;
        lf.u += (lf.vx * dt) / ISLAND_ASPECT;
        lf.v += lf.vy * dt;
        lf.rot += lf.spin * (0.65 + 0.75 * gEnv) * dt;
      }
    }

    // Hydrodynamic river streamlines (center fast, banks slow) + lake ripples
    for (const rs of this.riverStreamlines) {
      rs.age += dt;
      if (rs.age >= rs.life || rs.s >= 0.98) {
        rs.s = this.rand() * 0.72;
        rs.bankOff = (this.rand() - 0.5) * 0.0115;
        rs.life = 2.0 + this.rand() * 2.4;
        rs.age = 0;
        rs.trail = [];
        continue;
      }
      const centerFactor = 1.0 - Math.min(1, Math.abs(rs.bankOff) / 0.0065) * 0.45;
      const speed = (0.082 + 0.042 * Math.sin(tSec * 0.7 + rs.seed)) * centerFactor;
      rs.s += speed * dt;
      const sp = sampleArcSpline(this.riverSpine, rs.s);
      const wander = (fbm2D(rs.s * 6.0 + rs.seed, tSec * 0.35) - 0.5) * 0.0042;
      rs.trail.push([
        sp.u + (sp.nx * (rs.bankOff + wander)) / ISLAND_ASPECT,
        sp.v + sp.ny * (rs.bankOff + wander),
      ]);
      if (rs.trail.length > 18) rs.trail.shift();
    }

    for (const lr of this.lakeRipples) {
      lr.age += dt;
      if (lr.age >= lr.life) {
        lr.age = 0;
        lr.life = 4.2 + this.rand() * 2.4;
        lr.u = 0.468 + this.rand() * 0.054;
        lr.v = 0.268 + this.rand() * 0.034;
      }
    }
  }
}
