"use client";

import { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import type { WorldMapData } from "@/lib/star-map/world-layout";
import type { MapTheme } from "@/lib/star-map/exploration-store";
import type { ProgressState, WorldExpeditionPlan } from "@/lib/star-map/expedition";
import { COAST_TH, WorldTerrainEngine } from "./terrain-engine";

export type WorldMapMode = "explore" | "expedition" | "vein";

export type WorldSelection =
  | { type: "province"; id: string }
  | { type: "course"; id: string }
  | { type: "lesson"; id: string }
  | null;

export type LodBand = 0 | 1 | 2 | 3;

export type NodeSignals = {
  noteCount: number;
  blockerCount: number;
};

export type WorldCanvasHandle = {
  flyTo: (wx: number, wy: number, zoom: number, durationMs?: number) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  triggerTowerUnlockWave: (domainId: string, originX: number, originY: number) => void;
  triggerCourseBloom: (courseIds: string[]) => void;
  getCamera: () => { x: number; y: number; zoom: number; lod: LodBand };
};

type Props = {
  world: WorldMapData;
  mode: WorldMapMode;
  theme: MapTheme;
  unlockedDomainIds: readonly string[];
  courseProgress: Record<string, ProgressState>;
  lessonProgress: Record<string, ProgressState>;
  signalsByLessonId: ReadonlyMap<string, NodeSignals>;
  signalsByCourseId: ReadonlyMap<string, NodeSignals>;
  selected: WorldSelection;
  expedition: WorldExpeditionPlan | null;
  activeVeinIndex: number;
  reducedMotion: boolean;
  onSelect: (sel: WorldSelection) => void;
  onDoubleClickTower: (domainId: string, courseId: string) => void;
  onZoomChange: (zoom: number, lod: LodBand) => void;
};

export function computeLodBand(zoom: number): LodBand {
  if (zoom < 0.78) return 0;
  if (zoom < 1.45) return 1;
  if (zoom < 2.25) return 2;
  return 3;
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function smoothStep(edge0: number, edge1: number, x: number) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export const WorldCanvas = forwardRef<WorldCanvasHandle, Props>(function WorldCanvas(
  {
    world,
    mode,
    theme,
    unlockedDomainIds,
    courseProgress,
    lessonProgress,
    signalsByLessonId,
    signalsByCourseId,
    selected,
    expedition,
    activeVeinIndex,
    reducedMotion,
    onSelect,
    onDoubleClickTower,
    onZoomChange,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<WorldTerrainEngine | null>(null);

  // Latest React props in ref so 60fps rAF loop never restarts on state change
  const stateRef = useRef({
    world,
    mode,
    theme,
    unlockedSet: new Set(unlockedDomainIds),
    courseProgress,
    lessonProgress,
    signalsByLessonId,
    signalsByCourseId,
    selected,
    expedition,
    activeVeinIndex,
    reducedMotion,
    onSelect,
    onDoubleClickTower,
    onZoomChange,
  });

  stateRef.current = {
    world,
    mode,
    theme,
    unlockedSet: new Set(unlockedDomainIds),
    courseProgress,
    lessonProgress,
    signalsByLessonId,
    signalsByCourseId,
    selected,
    expedition,
    activeVeinIndex,
    reducedMotion,
    onSelect,
    onDoubleClickTower,
    onZoomChange,
  };

  // Mutable animation & camera refs
  const camRef = useRef({ x: -0.02, y: 0.0, zoom: 0.88 });
  const flyRef = useRef<{
    sx: number;
    sy: number;
    sz: number;
    tx: number;
    ty: number;
    tz: number;
    start: number;
    dur: number;
  } | null>(null);

  const provWaveRef = useRef<
    Map<
      number,
      {
        originX: number;
        originY: number;
        start: number;
        dur: number;
        progress: number;
        lastStep: number;
      }
    >
  >(new Map());

  const bloomCurRef = useRef<Float32Array>(new Float32Array(world.courses.length));
  const bloomTargetRef = useRef<Float32Array>(new Float32Array(world.courses.length));
  const bloomRippleRef = useRef<
    { x: number; y: number; start: number; dur: number }[]
  >([]);
  const bloomInitializedRef = useRef(false);

  const hoveredRef = useRef<WorldSelection>(null);
  const hitTargetsRef = useRef<
    { sel: NonNullable<WorldSelection>; sx: number; sy: number; r: number; prio: number }[]
  >([]);
  const lastReportedZoomRef = useRef({ zoom: -1, lod: -1 as number });

  // Sync bloom targets whenever courseProgress changes
  useEffect(() => {
    const cur = bloomCurRef.current;
    const tgt = bloomTargetRef.current;
    world.courses.forEach((c, idx) => {
      const st = courseProgress[c.id] ?? 0;
      const val = st === 2 ? 1.0 : st === 1 ? 0.56 : 0;
      tgt[idx] = val;
      if (!bloomInitializedRef.current) {
        cur[idx] = val;
      }
    });
    bloomInitializedRef.current = true;
    engineRef.current?.compositeLivingTerrain(cur);
  }, [world, courseProgress]);

  // Re-bake terrain palette on day/night theme switch
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.bakeTheme(theme);
    eng.compositeLivingTerrain(bloomCurRef.current);
  }, [theme]);

  // Imperative API for workspace controls & return-to-map replay
  useImperativeHandle(
    ref,
    () => ({
      flyTo(wx, wy, zoom, durationMs = 540) {
        const clampedZ = Math.max(0.56, Math.min(3.4, zoom));
        if (stateRef.current.reducedMotion || durationMs <= 0) {
          camRef.current = { x: wx, y: wy, zoom: clampedZ };
          flyRef.current = null;
          return;
        }
        flyRef.current = {
          sx: camRef.current.x,
          sy: camRef.current.y,
          sz: camRef.current.zoom,
          tx: wx,
          ty: wy,
          tz: clampedZ,
          start: performance.now(),
          dur: durationMs,
        };
      },
      zoomBy(factor) {
        const targetZ = Math.max(0.56, Math.min(3.4, camRef.current.zoom * factor));
        if (stateRef.current.reducedMotion) {
          camRef.current.zoom = targetZ;
          return;
        }
        flyRef.current = {
          sx: camRef.current.x,
          sy: camRef.current.y,
          sz: camRef.current.zoom,
          tx: camRef.current.x,
          ty: camRef.current.y,
          tz: targetZ,
          start: performance.now(),
          dur: 300,
        };
      },
      resetView() {
        const tz = 0.76;
        if (stateRef.current.reducedMotion) {
          camRef.current = { x: -0.02, y: 0.0, zoom: tz };
          flyRef.current = null;
          return;
        }
        flyRef.current = {
          sx: camRef.current.x,
          sy: camRef.current.y,
          sz: camRef.current.zoom,
          tx: -0.02,
          ty: 0.0,
          tz,
          start: performance.now(),
          dur: 460,
        };
      },
      triggerTowerUnlockWave(domainId, originX, originY) {
        const provIdx = world.provinces.findIndex((p) => p.id === domainId);
        if (provIdx < 0) return;
        if (stateRef.current.reducedMotion) {
          provWaveRef.current.delete(provIdx);
          return;
        }
        engineRef.current?.resetProvinceFogCanvas(provIdx);
        provWaveRef.current.set(provIdx, {
          originX,
          originY,
          start: performance.now(),
          dur: 1750,
          progress: 0.01,
          lastStep: -1,
        });
      },
      triggerCourseBloom(courseIds) {
        if (!courseIds.length) return;
        const now = performance.now();
        const courseIdxById = new Map(world.courses.map((c, i) => [c.id, i]));
        for (const cid of courseIds) {
          const idx = courseIdxById.get(cid);
          if (idx === undefined) continue;
          const c = world.courses[idx]!;
          if (!stateRef.current.reducedMotion) {
            bloomCurRef.current[idx] = 0;
            bloomRippleRef.current.push({
              x: c.x,
              y: c.y,
              start: now,
              dur: 1550,
            });
          }
        }
        engineRef.current?.compositeLivingTerrain(bloomCurRef.current);
      },
      getCamera() {
        const c = camRef.current;
        return { ...c, lod: computeLodBand(c.zoom) };
      },
    }),
    [world],
  );

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const engine = new WorldTerrainEngine(world);
    engine.bakeTheme(stateRef.current.theme);
    engine.compositeLivingTerrain(bloomCurRef.current);
    engineRef.current = engine;

    const courseById = new Map(world.courses.map((c) => [c.id, c]));
    const lessonById = new Map(world.lessons.map((l) => [l.id, l]));
    const provIdxById = new Map(world.provinces.map((p, i) => [p.id, i]));

    // Pre-subdivide smooth meandering river polylines clipped cleanly at ocean coastline
    const riverSamples = world.rivers.map((riv) => {
      const pts = riv.points;
      const samples: [number, number][] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)]!;
        const p1 = pts[i]!;
        const p2 = pts[i + 1]!;
        const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
        const steps = 8;
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const t2 = t * t;
          const t3 = t2 * t;
          const x =
            0.5 *
            (2 * p1[0] +
              (-p0[0] + p2[0]) * t +
              (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
              (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
          const y =
            0.5 *
            (2 * p1[1] +
              (-p0[1] + p2[1]) * t +
              (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
              (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
          if (engine.sampleElevAt(x, y) < COAST_TH - 0.006) break;
          samples.push([x, y]);
        }
      }
      return { id: riv.id, samples };
    });

    let viewW = 900;
    let viewH = 640;
    let dpr = 1;

    function resize() {
      const rect = container!.getBoundingClientRect();
      viewW = Math.max(300, rect.width);
      viewH = Math.max(240, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.round(viewW * dpr);
      canvas!.height = Math.round(viewH * dpr);
      canvas!.style.width = `${viewW}px`;
      canvas!.style.height = `${viewH}px`;
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    function baseScale() {
      return Math.min(viewW * 0.45, viewH * 0.68);
    }
    function worldToScreen(wx: number, wy: number): [number, number] {
      const cam = camRef.current;
      const s = baseScale() * cam.zoom;
      return [viewW * 0.5 + (wx - cam.x) * s, viewH * 0.5 + (wy - cam.y) * s];
    }
    function screenToWorld(sx: number, sy: number): [number, number] {
      const cam = camRef.current;
      const s = baseScale() * cam.zoom;
      return [cam.x + (sx - viewW * 0.5) / s, cam.y + (sy - viewH * 0.5) / s];
    }

    function isPointRevealed(domainId: string, wx: number, wy: number): boolean {
      const provIdx = provIdxById.get(domainId) ?? -1;
      const wave = provWaveRef.current.get(provIdx);
      if (wave) {
        return Math.hypot(wx - wave.originX, wy - wave.originY) <= wave.progress * 0.56;
      }
      return stateRef.current.unlockedSet.has(domainId);
    }

    function drawRoad(
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      bend: number,
      color: string,
      width: number,
      dashed: number[] | null,
      arrow: boolean,
    ) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const cx = mx - (dy / len) * len * bend;
      const cy = my + (dx / len) * len * bend;
      ctx!.save();
      ctx!.beginPath();
      ctx!.moveTo(x1, y1);
      ctx!.quadraticCurveTo(cx, cy, x2, y2);
      ctx!.strokeStyle = color;
      ctx!.lineWidth = width;
      ctx!.lineCap = "round";
      if (dashed) ctx!.setLineDash(dashed);
      ctx!.stroke();
      if (arrow) {
        const t = 0.62;
        const ax = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * cx + t * t * x2;
        const ay = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * cy + t * t * y2;
        const tx = 2 * (1 - t) * (cx - x1) + 2 * t * (x2 - cx);
        const ty = 2 * (1 - t) * (cy - y1) + 2 * t * (y2 - cy);
        const ang = Math.atan2(ty, tx);
        const sz = Math.max(5.5, width * 2.3);
        ctx!.setLineDash([]);
        ctx!.fillStyle = color;
        ctx!.beginPath();
        ctx!.moveTo(ax, ay);
        ctx!.lineTo(ax - sz * Math.cos(ang - 0.48), ay - sz * Math.sin(ang - 0.48));
        ctx!.lineTo(ax - sz * Math.cos(ang + 0.48), ay - sz * Math.sin(ang + 0.48));
        ctx!.closePath();
        ctx!.fill();
      }
      ctx!.restore();
    }

    function drawTowerPin(
      sx: number,
      sy: number,
      unlocked: boolean,
      isSel: boolean,
      pulse: number,
      isDay: boolean,
    ) {
      ctx!.save();
      const col = unlocked
        ? isDay
          ? "#2a6f8f"
          : "#38bdf8"
        : isDay
          ? "#c24c28"
          : "#f97316";
      if (!unlocked) {
        ctx!.beginPath();
        ctx!.arc(sx, sy, 10 + pulse * 8, 0, Math.PI * 2);
        ctx!.strokeStyle = col;
        ctx!.globalAlpha = 0.48 * (1 - pulse);
        ctx!.lineWidth = 1.6;
        ctx!.stroke();
        ctx!.globalAlpha = 1;
      }
      const r = isSel ? 9.5 : 8;
      ctx!.translate(sx, sy);
      ctx!.rotate(Math.PI / 4);
      ctx!.fillStyle = isDay ? "#faf6ed" : "#0b1420";
      ctx!.fillRect(-r, -r, r * 2, r * 2);
      ctx!.strokeStyle = isSel ? (isDay ? "#1c1917" : "#ffffff") : col;
      ctx!.lineWidth = isSel ? 2.4 : 1.7;
      ctx!.strokeRect(-r, -r, r * 2, r * 2);
      ctx!.fillStyle = col;
      ctx!.fillRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
      ctx!.restore();
    }

    function drawSettlement(
      sx: number,
      sy: number,
      r: number,
      st: ProgressState,
      frontier: boolean,
      isSel: boolean,
      isHi: boolean,
      isDay: boolean,
    ) {
      ctx!.save();
      const doneCol = isDay ? "#2d6e58" : "#34d399";
      const frontCol = isDay ? "#c97b18" : "#fbbf24";
      const idleInk = isDay ? "#6f6454" : "#94a3b8";
      const bg = isDay ? "#f7f2e6" : "#0f1826";

      if (isSel || isHi) {
        ctx!.beginPath();
        ctx!.arc(sx, sy, r + 4.2, 0, Math.PI * 2);
        ctx!.strokeStyle = isSel
          ? isDay
            ? "#1c1917"
            : "#ffffff"
          : isDay
            ? "#b45309"
            : "#38bdf8";
        ctx!.lineWidth = 1.8;
        ctx!.stroke();
      }
      ctx!.beginPath();
      ctx!.arc(sx, sy, r, 0, Math.PI * 2);
      ctx!.fillStyle = st === 2 ? doneCol : bg;
      ctx!.fill();

      if (st === 2) {
        ctx!.strokeStyle = bg;
        ctx!.lineWidth = 1.5;
        ctx!.stroke();
        ctx!.beginPath();
        ctx!.arc(sx, sy, r * 0.32, 0, Math.PI * 2);
        ctx!.fillStyle = "#ffffff";
        ctx!.fill();
      } else if (st === 1) {
        ctx!.beginPath();
        ctx!.arc(sx, sy, r, Math.PI * 0.5, Math.PI * 1.5);
        ctx!.fillStyle = doneCol;
        ctx!.fill();
        ctx!.beginPath();
        ctx!.arc(sx, sy, r, 0, Math.PI * 2);
        ctx!.strokeStyle = doneCol;
        ctx!.lineWidth = 1.4;
        ctx!.stroke();
      } else if (frontier) {
        ctx!.strokeStyle = frontCol;
        ctx!.lineWidth = 1.9;
        ctx!.stroke();
        ctx!.beginPath();
        ctx!.arc(sx, sy, r * 0.35, 0, Math.PI * 2);
        ctx!.fillStyle = frontCol;
        ctx!.fill();
      } else {
        ctx!.strokeStyle = idleInk;
        ctx!.lineWidth = 1.25;
        ctx!.stroke();
      }
      ctx!.restore();
    }

    function drawFlag(sx: number, sy: number, isDay: boolean) {
      ctx!.save();
      const flagCol = isDay ? "#b91c1c" : "#f87171";
      ctx!.beginPath();
      ctx!.arc(sx, sy, 11.5, 0, Math.PI * 2);
      ctx!.strokeStyle = flagCol;
      ctx!.lineWidth = 1.6;
      ctx!.stroke();
      ctx!.strokeStyle = isDay ? "#1c1917" : "#f8fafc";
      ctx!.lineWidth = 2;
      ctx!.beginPath();
      ctx!.moveTo(sx, sy);
      ctx!.lineTo(sx, sy - 22);
      ctx!.stroke();
      ctx!.fillStyle = flagCol;
      ctx!.beginPath();
      ctx!.moveTo(sx, sy - 22);
      ctx!.lineTo(sx + 14, sy - 16.5);
      ctx!.lineTo(sx, sy - 11);
      ctx!.closePath();
      ctx!.fill();
      ctx!.restore();
    }

    function drawCompass(x: number, y: number, r: number, isDay: boolean) {
      ctx!.save();
      const ink = isDay ? "rgba(74, 88, 92, 0.34)" : "rgba(186, 174, 146, 0.24)";
      ctx!.strokeStyle = ink;
      ctx!.fillStyle = ink;
      ctx!.lineWidth = 1;
      ctx!.beginPath();
      ctx!.arc(x, y, r, 0, Math.PI * 2);
      ctx!.stroke();
      ctx!.beginPath();
      ctx!.arc(x, y, r * 0.72, 0, Math.PI * 2);
      ctx!.stroke();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 - Math.PI / 2;
        ctx!.beginPath();
        ctx!.moveTo(x + Math.cos(a) * r * 1.15, y + Math.sin(a) * r * 1.15);
        ctx!.lineTo(x + Math.cos(a + 0.28) * r * 0.24, y + Math.sin(a + 0.28) * r * 0.24);
        ctx!.lineTo(x, y);
        ctx!.closePath();
        ctx!.fill();
      }
      ctx!.font = "600 10px ui-serif, Georgia, serif";
      ctx!.textAlign = "center";
      ctx!.textBaseline = "bottom";
      ctx!.fillText("N", x, y - r * 1.22);
      ctx!.restore();
    }

    let rafId = 0;
    let alive = true;

    function drawFrame(now: number) {
      if (!alive) return;
      const st = stateRef.current;
      const cam = camRef.current;

      // 1. Animate camera flight
      if (flyRef.current) {
        const f = flyRef.current;
        const p = Math.min(1, (now - f.start) / f.dur);
        const ease = 1 - Math.pow(1 - p, 3);
        cam.x = f.sx + (f.tx - f.sx) * ease;
        cam.y = f.sy + (f.ty - f.sy) * ease;
        cam.zoom = f.sz + (f.tz - f.sz) * ease;
        if (p >= 1) flyRef.current = null;
      }

      // Report zoom/LOD updates cleanly to parent HUD
      const lod = computeLodBand(cam.zoom);
      if (
        Math.abs(cam.zoom - lastReportedZoomRef.current.zoom) > 0.015 ||
        lod !== lastReportedZoomRef.current.lod
      ) {
        lastReportedZoomRef.current = { zoom: cam.zoom, lod };
        st.onZoomChange(cam.zoom, lod);
      }

      // 2. Animate Genshin-style fractal cloud dissolution waves (~30fps raster updates for silky 60fps overall)
      for (const [provIdx, wave] of provWaveRef.current.entries()) {
        const p = Math.min(1, (now - wave.start) / wave.dur);
        wave.progress = 1 - Math.pow(1 - p, 2.3);
        const step = Math.floor(wave.progress * 32);
        if (step !== wave.lastStep) {
          wave.lastStep = step;
          engine.updateProvinceFogWave(
            provIdx,
            wave.progress,
            wave.originX,
            wave.originY,
          );
        }
        if (p >= 1) {
          provWaveRef.current.delete(provIdx);
        }
      }

      // 3. Animate organic living ecological bloom waves (领地荒芜复苏蔓延动画)
      let bloomDirty = false;
      const curB = bloomCurRef.current;
      const tgtB = bloomTargetRef.current;
      for (let i = 0; i < curB.length; i++) {
        const diff = tgtB[i]! - curB[i]!;
        if (Math.abs(diff) > 0.005) {
          curB[i] = st.reducedMotion ? tgtB[i]! : curB[i]! + diff * 0.065;
          bloomDirty = true;
        } else if (diff !== 0) {
          curB[i] = tgtB[i]!;
          bloomDirty = true;
        }
      }
      if (bloomDirty) engine.compositeLivingTerrain(curB);

      const isDay = st.theme === "day";
      const pulse = 0.5 + 0.5 * Math.sin(now / 520);
      const focusSel = st.mode === "explore" ? (st.selected ?? hoveredRef.current) : null;
      const expedition = st.mode === "expedition" ? st.expedition : null;
      const activeVein =
        st.mode === "vein" ? (world.veins[st.activeVeinIndex] ?? world.veins[0] ?? null) : null;

      // Smooth cross-fade weights for the 4 progressive LOD tiers
      const lod1Alpha = smoothStep(0.68, 0.88, cam.zoom);
      const lod2Alpha = smoothStep(1.32, 1.62, cam.zoom);
      const lod3Alpha = smoothStep(2.12, 2.45, cam.zoom);

      ctx!.save();
      ctx!.scale(dpr, dpr);

      // Background Sea
      const seaGrad = ctx!.createRadialGradient(
        viewW * 0.5,
        viewH * 0.5,
        40,
        viewW * 0.5,
        viewH * 0.5,
        Math.max(viewW, viewH) * 0.78,
      );
      if (isDay) {
        seaGrad.addColorStop(0, "#cfdce0");
        seaGrad.addColorStop(0.7, "#c1d0d5");
        seaGrad.addColorStop(1, "#aebfc6");
      } else {
        seaGrad.addColorStop(0, "#102033");
        seaGrad.addColorStop(0.7, "#0b1624");
        seaGrad.addColorStop(1, "#070f19");
      }
      ctx!.fillStyle = seaGrad;
      ctx!.fillRect(0, 0, viewW, viewH);

      // Subtle cartographic graticule
      ctx!.strokeStyle = isDay ? "rgba(74, 94, 102, 0.085)" : "rgba(186, 174, 146, 0.065)";
      ctx!.lineWidth = 1;
      for (let wx = -1.5; wx <= 1.5; wx += 0.25) {
        const [sx] = worldToScreen(wx, 0);
        if (sx >= 0 && sx <= viewW) {
          ctx!.beginPath();
          ctx!.moveTo(sx, 0);
          ctx!.lineTo(sx, viewH);
          ctx!.stroke();
        }
      }
      for (let wy = -1.0; wy <= 1.0; wy += 0.25) {
        const [, sy] = worldToScreen(0, wy);
        if (sy >= 0 && sy <= viewH) {
          ctx!.beginPath();
          ctx!.moveTo(0, sy);
          ctx!.lineTo(viewW, sy);
          ctx!.stroke();
        }
      }

      // Terrain: Bathymetry + 3 Continents & 1 Sovereign Island + Contours
      const [tlx, tly] = worldToScreen(world.bounds.minX, world.bounds.minY);
      const [brx, bry] = worldToScreen(world.bounds.maxX, world.bounds.maxY);
      const tw = brx - tlx;
      const th = bry - tly;

      ctx!.imageSmoothingEnabled = true;
      ctx!.drawImage(engine.oceanCanvas, tlx, tly, tw, th);
      ctx!.drawImage(engine.terrainCompCanvas, tlx, tly, tw, th);

      // Crisp elevation contour rings
      engine.contours.forEach((segs, lvIdx) => {
        ctx!.beginPath();
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i]!;
          const [x1, y1] = worldToScreen(s[0], s[1]);
          const [x2, y2] = worldToScreen(s[2], s[3]);
          ctx!.moveTo(x1, y1);
          ctx!.lineTo(x2, y2);
        }
        if (lvIdx === 0) {
          ctx!.strokeStyle = isDay ? "rgba(88, 76, 58, 0.62)" : "rgba(148, 198, 224, 0.42)";
          ctx!.lineWidth = 1.35;
        } else {
          const isIdx = lvIdx % 2 === 1;
          ctx!.strokeStyle = isDay
            ? isIdx
              ? "rgba(96, 82, 62, 0.21)"
              : "rgba(96, 82, 62, 0.09)"
            : isIdx
              ? "rgba(218, 204, 170, 0.19)"
              : "rgba(218, 204, 170, 0.08)";
          ctx!.lineWidth = isIdx ? 0.85 : 0.55;
        }
        ctx!.stroke();
      });

      // Micro cartographic flora & peak hachures
      for (const tr of engine.decoTrees) {
        const prov = world.provinces[tr.provIdx];
        if (!prov || !isPointRevealed(prov.id, tr.x, tr.y)) continue;
        const [sx, sy] = worldToScreen(tr.x, tr.y);
        if (sx < -10 || sx > viewW + 10 || sy < -10 || sy > viewH + 10) continue;
        const life = engine.sampleLifeAt(tr.x, tr.y);
        const s = tr.scale * Math.min(1.4, Math.max(0.7, cam.zoom)) * 3.4;
        ctx!.fillStyle = isDay
          ? life > 0.35
            ? "rgba(56, 108, 62, 0.42)"
            : "rgba(122, 110, 92, 0.20)"
          : life > 0.35
            ? "rgba(82, 168, 128, 0.36)"
            : "rgba(130, 142, 158, 0.14)";
        ctx!.beginPath();
        ctx!.moveTo(sx, sy - s);
        ctx!.lineTo(sx - s * 0.65, sy + s * 0.4);
        ctx!.lineTo(sx + s * 0.65, sy + s * 0.4);
        ctx!.closePath();
        ctx!.fill();
      }
      for (const pk of engine.decoPeaks) {
        const prov = world.provinces[pk.provIdx];
        if (!prov || !isPointRevealed(prov.id, pk.x, pk.y)) continue;
        const [sx, sy] = worldToScreen(pk.x, pk.y);
        if (sx < -10 || sx > viewW + 10 || sy < -10 || sy > viewH + 10) continue;
        const life = engine.sampleLifeAt(pk.x, pk.y);
        const s = pk.scale * Math.min(1.4, Math.max(0.7, cam.zoom)) * 4.6;
        ctx!.strokeStyle = isDay
          ? life > 0.35
            ? "rgba(104, 82, 54, 0.46)"
            : "rgba(120, 108, 92, 0.28)"
          : life > 0.35
            ? "rgba(218, 206, 178, 0.36)"
            : "rgba(138, 148, 164, 0.20)";
        ctx!.lineWidth = 0.95;
        ctx!.beginPath();
        ctx!.moveTo(sx - s, sy + s * 0.55);
        ctx!.lineTo(sx, sy - s * 0.45);
        ctx!.lineTo(sx + s, sy + s * 0.55);
        ctx!.stroke();
      }

      // Natural intra-continent rivers (turning vibrant blue inside awakened territory!)
      for (const riv of riverSamples) {
        const pts = riv.samples;
        if (pts.length < 2) continue;
        ctx!.save();
        ctx!.lineCap = "round";
        ctx!.lineJoin = "round";
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay] = pts[i]!;
          const [bx, by] = pts[i + 1]!;
          const life = engine.sampleLifeAt((ax + bx) / 2, (ay + by) / 2);
          const [x1, y1] = worldToScreen(ax, ay);
          const [x2, y2] = worldToScreen(bx, by);
          const w = (1.3 + (i / pts.length) * 2.0) * Math.min(1.5, Math.max(0.7, cam.zoom));
          ctx!.beginPath();
          ctx!.moveTo(x1, y1);
          ctx!.lineTo(x2, y2);
          ctx!.strokeStyle = isDay ? "rgba(86, 80, 68, 0.20)" : "rgba(4, 10, 18, 0.48)";
          ctx!.lineWidth = w + 1.2;
          ctx!.stroke();
          ctx!.strokeStyle = isDay
            ? `rgb(${Math.round(lerp(150, 42, life))}, ${Math.round(lerp(152, 134, life))}, ${Math.round(lerp(148, 180, life))})`
            : `rgb(${Math.round(lerp(42, 56, life))}, ${Math.round(lerp(56, 152, life))}, ${Math.round(lerp(72, 198, life))})`;
          ctx!.lineWidth = w;
          ctx!.stroke();
        }
        ctx!.restore();
      }

      // Cross-continent maritime shipping lanes (cleanly linking continents across straits!)
      if (st.mode === "explore" && !focusSel && cam.zoom < 1.35) {
        const laneFade = 1 - smoothStep(0.85, 1.32, cam.zoom);
        const provById = new Map(world.provinces.map((p) => [p.id, p]));
        for (const lane of world.seaLanes.slice(0, 7)) {
          const pa = provById.get(lane.fromDomainId);
          const pb = provById.get(lane.toDomainId);
          if (!pa || !pb) continue;
          const [x1, y1] = worldToScreen(pa.cx, pa.cy);
          const [x2, y2] = worldToScreen(pb.cx, pb.cy);
          const col = isDay
            ? `rgba(48, 102, 124, ${0.26 * laneFade})`
            : `rgba(88, 176, 212, ${0.28 * laneFade})`;
          drawRoad(x1, y1, x2, y2, 0.14, col, 1.3 + (lane.count / 28) * 1.4, [6, 5], false);
        }
      }

      // Intra-continent border stone bridges (shown when at least 1 bordering province is unlocked)
      for (const br of world.borderBridges) {
        if (!st.unlockedSet.has(br.provinces[0]) && !st.unlockedSet.has(br.provinces[1])) {
          continue;
        }
        const [sx, sy] = worldToScreen(br.x, br.y);
        ctx!.save();
        ctx!.translate(sx, sy);
        ctx!.rotate(br.angle);
        ctx!.fillStyle = isDay ? "#ede5d4" : "#324154";
        ctx!.strokeStyle = isDay ? "#6b5a42" : "#94a3b8";
        ctx!.lineWidth = 1.1;
        ctx!.fillRect(-6, -3, 12, 6);
        ctx!.strokeRect(-6, -3, 12, 6);
        ctx!.restore();
      }

      // Persistent quiet intra-province prerequisite trails (LOD 1+)
      if (lod1Alpha > 0.02) {
        const roadBaseAlpha = (st.mode === "explore" ? (focusSel ? 0.14 : 0.42) : 0.10) * lod1Alpha;
        for (const c of world.courses) {
          if (!isPointRevealed(c.domainId, c.x, c.y)) continue;
          const [x2, y2] = worldToScreen(c.x, c.y);
          for (const pid of c.prerequisiteCourseIds) {
            const p = courseById.get(pid);
            if (!p || !isPointRevealed(p.domainId, p.x, p.y)) continue;
            const [x1, y1] = worldToScreen(p.x, p.y);
            const lit = (st.courseProgress[p.id] ?? 0) >= 1 && (st.courseProgress[c.id] ?? 0) >= 1;
            const col = isDay
              ? lit
                ? `rgba(164, 102, 28, ${Math.min(0.78, roadBaseAlpha * 1.6)})`
                : `rgba(106, 94, 76, ${roadBaseAlpha})`
              : lit
                ? `rgba(245, 196, 86, ${Math.min(0.74, roadBaseAlpha * 1.6)})`
                : `rgba(164, 176, 194, ${roadBaseAlpha})`;
            drawRoad(x1, y1, x2, y2, 0.06, col, lit ? 1.5 : 0.95, lit ? null : [3, 3], false);
          }
        }
      }

      // ALWAYS-ON Fog of War per uncharted province (plus active Genshin fractal scan wave!)
      world.provinces.forEach((prov, provIdx) => {
        const wave = provWaveRef.current.get(provIdx);
        const unlocked = st.unlockedSet.has(prov.id);
        if (unlocked && !wave) return;

        ctx!.drawImage(engine.provFogCanvases[provIdx]!, tlx, tly, tw, th);

        if (wave) {
          const [ox, oy] = worldToScreen(wave.originX, wave.originY);
          const rPx = wave.progress * 0.56 * baseScale() * cam.zoom;
          const fade = Math.max(0, 1 - Math.pow(wave.progress, 2.2));
          ctx!.save();
          ctx!.beginPath();
          ctx!.arc(ox, oy, rPx, 0, Math.PI * 2);
          ctx!.strokeStyle = isDay
            ? `rgba(42, 111, 143, ${0.78 * fade})`
            : `rgba(56, 189, 248, ${0.88 * fade})`;
          ctx!.lineWidth = 2.6;
          ctx!.stroke();

          ctx!.beginPath();
          ctx!.arc(ox, oy, Math.max(2, rPx - 9), 0, Math.PI * 2);
          ctx!.strokeStyle = isDay
            ? `rgba(196, 134, 42, ${0.55 * fade})`
            : `rgba(253, 224, 71, ${0.65 * fade})`;
          ctx!.lineWidth = 1.2;
          ctx!.stroke();
          ctx!.restore();
        }
      });

      // Ecological bloom ripple rings (subtle expanding water-gold ring when territory awakens)
      bloomRippleRef.current = bloomRippleRef.current.filter((rip) => {
        const p = (now - rip.start) / rip.dur;
        if (p >= 1) return false;
        const [sx, sy] = worldToScreen(rip.x, rip.y);
        const ease = 1 - Math.pow(1 - p, 2.4);
        const rPx = ease * 0.145 * baseScale() * cam.zoom;
        ctx!.save();
        ctx!.beginPath();
        ctx!.arc(sx, sy, rPx, 0, Math.PI * 2);
        ctx!.strokeStyle = isDay
          ? `rgba(62, 132, 92, ${0.65 * (1 - p)})`
          : `rgba(52, 211, 153, ${0.75 * (1 - p)})`;
        ctx!.lineWidth = 2.0;
        ctx!.stroke();
        ctx!.restore();
        return true;
      });

      // Mode-specific primary overlay (strictly ONE at a time — clean & uncluttered!)
      const highlightCourses = new Set<string>();
      const highlightLessons = new Set<string>();

      if (st.mode === "explore" && focusSel) {
        const gold = isDay ? "#b45309" : "#fbbf24";
        const teal = isDay ? "#0f766e" : "#2dd4bf";
        if (focusSel.type === "course") {
          const c = courseById.get(focusSel.id);
          if (c) {
            highlightCourses.add(c.id);
            const [cx, cy] = worldToScreen(c.x, c.y);
            for (const pid of c.prerequisiteCourseIds) {
              const p = courseById.get(pid);
              if (!p) continue;
              highlightCourses.add(pid);
              const [px, py] = worldToScreen(p.x, p.y);
              drawRoad(px, py, cx, cy, 0.08, gold, 2.2, null, true);
            }
            for (const sid of c.successorCourseIds) {
              const s = courseById.get(sid);
              if (!s) continue;
              highlightCourses.add(sid);
              const [sx, sy] = worldToScreen(s.x, s.y);
              drawRoad(cx, cy, sx, sy, 0.08, gold, 2.2, null, true);
            }
            // Top 4 strongest cross-unit bridges cleanly
            const related = world.courseBridges
              .filter((b) => b.fromCourseId === c.id || b.toCourseId === c.id)
              .sort((a, b) => b.count - a.count)
              .slice(0, 4);
            for (const br of related) {
              const otherId = br.fromCourseId === c.id ? br.toCourseId : br.fromCourseId;
              const other = courseById.get(otherId);
              if (!other) continue;
              highlightCourses.add(otherId);
              const [tx, ty] = worldToScreen(other.x, other.y);
              drawRoad(cx, cy, tx, ty, 0.14, teal, 1.8, [5, 4], false);
            }
          }
        } else if (focusSel.type === "lesson") {
          const l = lessonById.get(focusSel.id);
          if (l) {
            highlightLessons.add(l.id);
            const [lx, ly] = worldToScreen(l.x, l.y);
            for (const br of l.bridgeTargets.slice(0, 6)) {
              const tl = lessonById.get(br.targetLessonId);
              if (!tl) continue;
              highlightLessons.add(tl.id);
              const [tx, ty] = worldToScreen(tl.x, tl.y);
              drawRoad(lx, ly, tx, ty, 0.15, teal, 1.9, [5, 4], false);
            }
          }
        }
      } else if (st.mode === "expedition" && expedition) {
        const routeCol = isDay ? "#b91c1c" : "#f87171";
        const shortCol = isDay ? "#0f766e" : "#2dd4bf";
        for (const id of expedition.orderedCourseIds) highlightCourses.add(id);
        for (const sc of expedition.shortcuts) highlightCourses.add(sc.fromCourseId);

        for (const sc of expedition.shortcuts) {
          const a = courseById.get(sc.fromCourseId);
          const b = courseById.get(sc.toCourseId);
          if (!a || !b) continue;
          const [x1, y1] = worldToScreen(a.x, a.y);
          const [x2, y2] = worldToScreen(b.x, b.y);
          drawRoad(x1, y1, x2, y2, 0.16, shortCol, 2.2, [6, 4], true);
        }
        for (const ed of expedition.edges) {
          const a = courseById.get(ed.fromCourseId);
          const b = courseById.get(ed.toCourseId);
          if (!a || !b) continue;
          const [x1, y1] = worldToScreen(a.x, a.y);
          const [x2, y2] = worldToScreen(b.x, b.y);
          drawRoad(
            x1,
            y1,
            x2,
            y2,
            0.08,
            isDay ? "rgba(255,252,245,0.86)" : "rgba(7,15,25,0.86)",
            5.0,
            null,
            false,
          );
          drawRoad(x1, y1, x2, y2, 0.08, routeCol, 2.7, null, true);
        }
      } else if (st.mode === "vein" && activeVein) {
        const col = isDay ? activeVein.colorDay : activeVein.colorNight;
        const pts: [number, number][] = [];
        for (const cid of activeVein.courseIds) {
          const c = courseById.get(cid);
          if (!c) continue;
          highlightCourses.add(cid);
          pts.push(worldToScreen(c.x, c.y));
        }
        if (pts.length >= 2) {
          ctx!.save();
          ctx!.beginPath();
          ctx!.moveTo(pts[0]![0], pts[0]![1]);
          for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[Math.max(0, i - 1)]!;
            const p1 = pts[i]!;
            const p2 = pts[i + 1]!;
            const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
            const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
            const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
            const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
            const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
            ctx!.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2[0], p2[1]);
          }
          ctx!.strokeStyle = col;
          ctx!.globalAlpha = isDay ? 0.22 : 0.28;
          ctx!.lineWidth = 10.5;
          ctx!.lineCap = "round";
          ctx!.lineJoin = "round";
          ctx!.stroke();
          ctx!.globalAlpha = 0.94;
          ctx!.lineWidth = 2.7;
          ctx!.stroke();
          ctx!.restore();
        }
      }

      // Draw Nodes & Collect Hit Targets
      const hits: typeof hitTargetsRef.current = [];
      for (const c of world.courses) {
        const revealed = isPointRevealed(c.domainId, c.x, c.y);
        const isHi = highlightCourses.has(c.id);
        const showInFog = c.isRoot || isHi || st.mode === "expedition";
        if (!revealed && !showInFog) continue;

        const [sx, sy] = worldToScreen(c.x, c.y);
        if (sx < -40 || sx > viewW + 40 || sy < -40 || sy > viewH + 40) continue;

        const cSt = st.courseProgress[c.id] ?? 0;
        const frontier =
          cSt === 0 &&
          revealed &&
          (c.isRoot ||
            (c.prerequisiteCourseIds.length > 0 &&
              c.prerequisiteCourseIds.every((pid) => (st.courseProgress[pid] ?? 0) >= 1)));
        const isSel = st.selected?.type === "course" && st.selected.id === c.id;
        const muted =
          (st.mode === "explore" && !!focusSel && !isHi) ||
          (st.mode === "expedition" && !isHi) ||
          (st.mode === "vein" && !isHi);

        ctx!.save();
        if (muted) ctx!.globalAlpha = revealed ? 0.3 : 0.13;

        if (c.isRoot) {
          drawTowerPin(sx, sy, st.unlockedSet.has(c.domainId), isSel, pulse, isDay);
          hits.push({ sel: { type: "course", id: c.id }, sx, sy, r: 16, prio: 10 });
        } else if (lod1Alpha > 0.05 || isHi) {
          if (!isHi && !muted) ctx!.globalAlpha = lod1Alpha;
          const r = 3.8 + Math.min(3.4, c.weight * 0.52);
          drawSettlement(sx, sy, r, cSt, frontier && st.mode === "explore", isSel, isHi && st.mode !== "explore", isDay);
          hits.push({ sel: { type: "course", id: c.id }, sx, sy, r: Math.max(12, r + 5), prio: 5 });
        }

        // Expedition numbered waypoints & crimson flag
        if (st.mode === "expedition" && expedition) {
          const pos = expedition.orderedCourseIds.indexOf(c.id);
          if (c.id === expedition.targetCourseId) {
            ctx!.globalAlpha = 1;
            drawFlag(sx, sy, isDay);
          } else if (pos >= 0) {
            ctx!.globalAlpha = 1;
            ctx!.beginPath();
            ctx!.arc(sx, sy, 9.2, 0, Math.PI * 2);
            ctx!.fillStyle = cSt === 2 ? (isDay ? "#2d6e58" : "#10b981") : isDay ? "#b91c1c" : "#ef4444";
            ctx!.fill();
            ctx!.strokeStyle = "#ffffff";
            ctx!.lineWidth = 1.4;
            ctx!.stroke();
            ctx!.fillStyle = "#ffffff";
            ctx!.font = "700 10.5px ui-sans-serif, system-ui, sans-serif";
            ctx!.textAlign = "center";
            ctx!.textBaseline = "middle";
            ctx!.fillText(cSt === 2 ? "✓" : String(pos + 1), sx, sy + 0.5);
          }
        }

        // Concept Ley-Line clean station medallions
        if (st.mode === "vein" && activeVein && activeVein.courseIds.includes(c.id)) {
          ctx!.globalAlpha = 1;
          const col = isDay ? activeVein.colorDay : activeVein.colorNight;
          ctx!.beginPath();
          ctx!.arc(sx, sy, 8.2, 0, Math.PI * 2);
          ctx!.fillStyle = isDay ? "#faf6ed" : "#0b1420";
          ctx!.fill();
          ctx!.strokeStyle = col;
          ctx!.lineWidth = 2.3;
          ctx!.stroke();
          ctx!.beginPath();
          ctx!.arc(sx, sy, 3.4, 0, Math.PI * 2);
          ctx!.fillStyle = col;
          ctx!.fill();
        }
        ctx!.restore();
      }

      // LOD 2 & LOD 3 Lesson Settlements (smooth fade-in as you scroll closer; ZERO intra-course 1->2->3 lines!)
      if (lod2Alpha > 0.04 || highlightLessons.size > 0) {
        for (const l of world.lessons) {
          const revealed = isPointRevealed(l.domainId, l.x, l.y);
          const isHi = highlightLessons.has(l.id);
          if (!((lod2Alpha > 0.04 && revealed && st.mode === "explore") || isHi)) continue;
          const [sx, sy] = worldToScreen(l.x, l.y);
          if (sx < -25 || sx > viewW + 25 || sy < -25 || sy > viewH + 25) continue;

          const lSt = st.lessonProgress[l.id] ?? 0;
          const isSel = st.selected?.type === "lesson" && st.selected.id === l.id;
          ctx!.save();
          ctx!.globalAlpha = isHi ? 1 : focusSel ? 0.25 * lod2Alpha : lod2Alpha;
          drawSettlement(sx, sy, isSel ? 5.4 : 4.0, lSt, false, isSel, isHi, isDay);

          // LOD 3 Micro Signals: Linked private notes & memory blocker badges!
          if (lod3Alpha > 0.1) {
            const sig = st.signalsByLessonId.get(l.id);
            if (sig && (sig.noteCount > 0 || sig.blockerCount > 0)) {
              ctx!.globalAlpha = lod3Alpha;
              if (sig.noteCount > 0) {
                ctx!.beginPath();
                ctx!.arc(sx + 6, sy - 5, 3, 0, Math.PI * 2);
                ctx!.fillStyle = isDay ? "#0284c7" : "#38bdf8";
                ctx!.fill();
              }
              if (sig.blockerCount > 0) {
                ctx!.beginPath();
                ctx!.arc(sx - 6, sy - 5, 3, 0, Math.PI * 2);
                ctx!.fillStyle = isDay ? "#d97706" : "#fbbf24";
                ctx!.fill();
              }
            }
          }
          ctx!.restore();
          hits.push({ sel: { type: "lesson", id: l.id }, sx, sy, r: 11, prio: 12 });
        }
      }
      hitTargetsRef.current = hits;

      // ---- 4-Tier Progressive Anti-Overlap Cartographic Typography ----
      const placedBoxes: { x: number; y: number; w: number; h: number }[] = [];
      const overlaps = (b: { x: number; y: number; w: number; h: number }) =>
        placedBoxes.some(
          (o) =>
            !(b.x + b.w < o.x || b.x > o.x + o.w || b.y + b.h < o.y || b.y > o.y + o.h),
        );

      function drawLabel(
        text: string,
        x: number,
        y: number,
        font: string,
        fill: string,
        halo: string,
        padH = 18,
        force = false,
      ) {
        ctx!.font = font;
        ctx!.textAlign = "center";
        ctx!.textBaseline = "middle";
        const w = ctx!.measureText(text).width + 13;
        const box = { x: x - w / 2, y: y - padH / 2, w, h: padH };
        if (!force && overlaps(box)) return false;
        placedBoxes.push(box);
        ctx!.lineWidth = 3.6;
        ctx!.lineJoin = "round";
        ctx!.strokeStyle = halo;
        ctx!.strokeText(text, x, y);
        ctx!.fillStyle = fill;
        ctx!.fillText(text, x, y);
        return true;
      }

      const halo = isDay ? "rgba(244, 239, 228, 0.94)" : "rgba(9, 17, 28, 0.94)";
      const inkStrong = isDay ? "#1f1b16" : "#f1f5f9";
      const inkMid = isDay ? "#453d32" : "#cbd5e1";
      const inkQuiet = isDay ? "#6f6556" : "#94a3b8";

      // Priority labels (Expedition / Ley-line / Active Focus)
      if (st.mode === "expedition" && expedition) {
        for (const cid of [...expedition.orderedCourseIds].reverse()) {
          const c = courseById.get(cid);
          if (!c) continue;
          const [sx, sy] = worldToScreen(c.x, c.y);
          const isT = cid === expedition.targetCourseId;
          drawLabel(
            isT ? `⚑ ${c.shortLabel}` : c.shortLabel,
            sx,
            sy + (isT ? 17 : 16),
            `700 ${isT ? 13 : 12}px ui-sans-serif, system-ui, sans-serif`,
            isT ? (isDay ? "#991b1b" : "#fca5a5") : inkStrong,
            halo,
            19,
          );
        }
      } else if (st.mode === "vein" && activeVein) {
        for (const cid of activeVein.courseIds) {
          const c = courseById.get(cid);
          if (!c) continue;
          const [sx, sy] = worldToScreen(c.x, c.y);
          drawLabel(
            c.shortLabel,
            sx,
            sy + 16,
            "700 12.5px ui-sans-serif, system-ui, sans-serif",
            isDay ? activeVein.colorDay : activeVein.colorNight,
            halo,
            19,
          );
        }
      } else if (focusSel) {
        if (focusSel.type === "lesson") {
          for (const lid of highlightLessons) {
            const l = lessonById.get(lid);
            if (!l) continue;
            const [sx, sy] = worldToScreen(l.x, l.y);
            drawLabel(l.shortLabel, sx, sy - 14, "600 12px ui-sans-serif, system-ui, sans-serif", inkStrong, halo, 18);
          }
        } else if (focusSel.type === "course") {
          for (const cid of highlightCourses) {
            const c = courseById.get(cid);
            if (!c) continue;
            const [sx, sy] = worldToScreen(c.x, c.y);
            drawLabel(c.shortLabel, sx, sy - 15, "700 12.5px ui-sans-serif, system-ui, sans-serif", inkStrong, halo, 18);
          }
        }
      }

      // Province & Continent Headers (Prominent at LOD 0, graceful watermark at LOD 1, fade out at LOD 2)
      const provTitleAlpha = 1 - smoothStep(1.25, 1.65, cam.zoom);
      if (provTitleAlpha > 0.04) {
        for (const prov of world.provinces) {
          const locked = !st.unlockedSet.has(prov.id);
          const [sx, sy] = worldToScreen(prov.cx, prov.cy - (lod === 0 ? 0.165 : 0.18));
          if (sx < -60 || sx > viewW + 60 || sy < -30 || sy > viewH + 30) continue;
          ctx!.save();
          ctx!.globalAlpha =
            provTitleAlpha *
            (st.mode === "explore" ? (lod === 0 ? 0.96 : locked ? 0.88 : 0.56) : 0.34);
          drawLabel(
            prov.name,
            sx,
            sy,
            `700 ${lod === 0 ? 13.5 : 12.5}px ui-serif, Georgia, system-ui, sans-serif`,
            isDay ? "#3a3126" : "#e2d6bc",
            halo,
            20,
            lod === 0,
          );
          if (locked && st.mode === "explore" && lod <= 1) {
            drawLabel(
              "点主塔开图",
              sx,
              sy + 16,
              "500 10.5px ui-sans-serif, system-ui, sans-serif",
              isDay ? "#9a4424" : "#fdba74",
              halo,
              15,
            );
          }
          ctx!.restore();
        }
      }

      // LOD 1 Progressive Course Labels (Sorted by real structural elevation weight; secondary peaks fade in as zoom increases!)
      const courseLabelFadeOut = 1 - smoothStep(1.65, 2.05, cam.zoom);
      const sortedCourses = [...world.courses].sort(
        (a, b) => Number(b.isRoot) - Number(a.isRoot) || b.weight - a.weight,
      );
      for (const c of sortedCourses) {
        if (highlightCourses.has(c.id)) continue;
        const revealed = isPointRevealed(c.domainId, c.x, c.y);
        if (!c.isRoot && !revealed) continue;
        if (!c.isRoot && lod === 0) continue;

        // Progressive reveal within LOD 1: hubs appear right at 0.78, foothills fade in smoothly by 1.15!
        const minZoomForCourse = c.isRoot ? 0.5 : c.weight >= 3.2 ? 0.76 : 1.02;
        const cFadeIn = smoothStep(minZoomForCourse, minZoomForCourse + 0.18, cam.zoom);
        const alpha = c.isRoot
          ? 0.94
          : cFadeIn * Math.max(0.24, courseLabelFadeOut);
        if (alpha < 0.06) continue;

        const [sx, sy] = worldToScreen(c.x, c.y);
        if (sx < 20 || sx > viewW - 20 || sy < 20 || sy > viewH - 20) continue;

        const lockedTower = c.isRoot && !st.unlockedSet.has(c.domainId);
        const size = c.isRoot ? 12 : c.weight >= 3.4 ? 12.5 : 11.5;
        const weight = c.isRoot || c.weight >= 3.4 ? 600 : 500;
        const fill = lockedTower
          ? isDay
            ? "#a63d1e"
            : "#fdba74"
          : c.weight >= 3.4
            ? inkStrong
            : inkMid;

        ctx!.save();
        ctx!.globalAlpha =
          (st.mode !== "explore" || focusSel ? 0.25 : 1) * alpha;
        const yOff = c.id === "machine-learning" || c.id === "programming-core" ? -15 : 14;
        drawLabel(
          c.shortLabel,
          sx,
          sy + yOff,
          `${weight} ${size}px ui-sans-serif, system-ui, sans-serif`,
          fill,
          halo,
        );
        ctx!.restore();
      }

      // LOD 2 & LOD 3 Lesson Labels (Fade in smoothly as you zoom past 1.45!)
      if (lod2Alpha > 0.08 && st.mode === "explore") {
        const sortedLessons = [...world.lessons].sort(
          (a, b) => b.bridgeTargets.length - a.bridgeTargets.length,
        );
        for (const l of sortedLessons) {
          if (highlightLessons.has(l.id)) continue;
          if (!isPointRevealed(l.domainId, l.x, l.y)) continue;
          const [sx, sy] = worldToScreen(l.x, l.y);
          if (sx < 24 || sx > viewW - 24 || sy < 24 || sy > viewH - 24) continue;

          const lSt = st.lessonProgress[l.id] ?? 0;
          const sig = lod3Alpha > 0.2 ? st.signalsByLessonId.get(l.id) : undefined;
          const tag =
            sig && sig.noteCount > 0
              ? `${l.shortLabel} · 记`
              : sig && sig.blockerCount > 0
                ? `${l.shortLabel} · 卡`
                : l.shortLabel;
          ctx!.save();
          ctx!.globalAlpha = (focusSel ? 0.24 : 0.94) * lod2Alpha;
          drawLabel(
            tag,
            sx,
            sy + 12,
            "500 11.5px ui-sans-serif, system-ui, sans-serif",
            lSt === 2 ? inkQuiet : inkStrong,
            halo,
          );
          ctx!.restore();
        }
      }

      // Subtle corner compass rose & antique inner border
      drawCompass(viewW - 42, viewH - 42, 18, isDay);
      ctx!.strokeStyle = isDay ? "rgba(88, 76, 58, 0.20)" : "rgba(186, 174, 146, 0.14)";
      ctx!.lineWidth = 1;
      ctx!.strokeRect(8, 8, viewW - 16, viewH - 16);

      ctx!.restore();
      rafId = requestAnimationFrame(drawFrame);
    }

    rafId = requestAnimationFrame(drawFrame);

    // ---- Pointer & Wheel Interactions ----
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;

    function pickTarget(mx: number, my: number): WorldSelection {
      let best: (typeof hitTargetsRef.current)[number] | null = null;
      let bestScore = Infinity;
      for (const t of hitTargetsRef.current) {
        const d = Math.hypot(mx - t.sx, my - t.sy);
        if (d <= t.r) {
          const score = d - t.prio * 0.55;
          if (score < bestScore) {
            bestScore = score;
            best = t;
          }
        }
      }
      return best ? best.sel : null;
    }

    const onPointerDown = (e: PointerEvent) => {
      flyRef.current = null;
      dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (Math.hypot(dx, dy) > 2) moved = true;
        const s = baseScale() * camRef.current.zoom;
        camRef.current.x -= dx / s;
        camRef.current.y -= dy / s;
        lastX = e.clientX;
        lastY = e.clientY;
      } else {
        hoveredRef.current = pickTarget(mx, my);
        canvas.style.cursor = hoveredRef.current ? "pointer" : "grab";
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (!moved) {
        const hit = pickTarget(mx, my);
        stateRef.current.onSelect(hit);
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      flyRef.current = null;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const [wxB, wyB] = screenToWorld(mx, my);
      const nextZoom = Math.max(
        0.56,
        Math.min(3.4, camRef.current.zoom * Math.exp(-e.deltaY * 0.00145)),
      );
      camRef.current.zoom = nextZoom;
      const [wxA, wyA] = screenToWorld(mx, my);
      camRef.current.x += wxB - wxA;
      camRef.current.y += wyB - wyA;
    };
    const onDblClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hit = pickTarget(mx, my);
      if (hit?.type === "course") {
        const c = courseById.get(hit.id);
        if (c?.isRoot && !stateRef.current.unlockedSet.has(c.domainId)) {
          stateRef.current.onDoubleClickTower(c.domainId, c.id);
          return;
        }
      }
      const [wx, wy] = screenToWorld(mx, my);
      const tz = Math.min(3.0, camRef.current.zoom * 1.6);
      if (stateRef.current.reducedMotion) {
        camRef.current = { x: wx, y: wy, zoom: tz };
      } else {
        flyRef.current = {
          sx: camRef.current.x,
          sy: camRef.current.y,
          sz: camRef.current.zoom,
          tx: wx,
          ty: wy,
          tz,
          start: performance.now(),
          dur: 420,
        };
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDblClick);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDblClick);
    };
  }, [world]);

  return (
    <div ref={containerRef} className="wm-stage">
      <canvas
        ref={canvasRef}
        className="wm-canvas"
        data-renderer="world-canvas"
        aria-label="开放世界知识大陆地图"
      />
    </div>
  );
});
