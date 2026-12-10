"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { AiIslandData } from "@/lib/star-map/living-island-data";
import type { DomainFogEvaluation } from "@/lib/star-map/fog-rules";
import type { KnowledgeGraph } from "@/lib/star-map/model";
import type { ProgressState } from "@/lib/star-map/expedition";
import type { SolarState } from "@/lib/star-map/solar-clock";
import {
  FluidIslandSim,
  ISLAND_ASPECT,
  breathingGust,
} from "./fluid-sim";
import {
  paintLivingIslandHud,
  type IslandHitNode,
  type IslandPersonalNote,
  type IslandSelection,
  type MapRect,
  type NodeSignals,
} from "./hud-painter";
import { LivingPaintingWebGL } from "./webgl-renderer";

export const ISLAND_Z_MIN = 0.9;
export const ISLAND_Z_MAX = 8.5;

export type LivingIslandCanvasHandle = {
  flyTo: (u: number, v: number, zoom: number) => void;
  setZoom: (zoom: number) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  triggerZoneUnlockAnim: (zone: 1 | 2 | 3) => void;
};

type Props = {
  data: AiIslandData;
  solar: SolarState;
  fogEval: DomainFogEvaluation;
  windTargetCourseId: string;
  courseProgress: Record<string, ProgressState>;
  lessonProgress: Record<string, ProgressState>;
  signalsByLessonId: ReadonlyMap<string, NodeSignals>;
  signalsByCourseId: ReadonlyMap<string, NodeSignals>;
  layer: "public" | "personal";
  personalNotes: readonly IslandPersonalNote[];
  personalRelations: readonly KnowledgeGraph["relations"][number][];
  showRelations: boolean;
  drawerOpen: boolean;
  selected: IslandSelection;
  reducedMotion: boolean;
  onSelect: (sel: IslandSelection) => void;
  onActivateFogZone: (zone: 1 | 2 | 3) => void;
  onZoomChange: (zoom: number) => void;
};

export const LivingIslandCanvas = forwardRef<LivingIslandCanvasHandle, Props>(
  function LivingIslandCanvas(
    {
      data,
      solar,
      fogEval,
      windTargetCourseId,
      courseProgress,
      lessonProgress,
      signalsByLessonId,
      signalsByCourseId,
      layer,
      personalNotes,
      personalRelations,
      showRelations,
      drawerOpen,
      selected,
      reducedMotion,
      onSelect,
      onActivateFogZone,
      onZoomChange,
    },
    ref,
  ) {
    const stageRef = useRef<HTMLDivElement>(null);
    const glCanvasRef = useRef<HTMLCanvasElement>(null);
    const hudCanvasRef = useRef<HTMLCanvasElement>(null);
    const fallbackImgRef = useRef<HTMLImageElement | null>(null);

    const [hoverTip, setHoverTip] = useState<{
      node: IslandHitNode;
      x: number;
      y: number;
    } | null>(null);

    const simRef = useRef<FluidIslandSim | null>(null);
    if (!simRef.current) simRef.current = new FluidIslandSim(4242);

    const camRef = useRef({ u: 0.5, v: 0.49, zoom: 1.0 });
    const tgtRef = useRef({ u: 0.5, v: 0.49, zoom: 1.0 });
    const solarAnimRef = useRef({
      night: solar.nightFactor,
      twilight: solar.warmTwilight,
      graphFocus: showRelations ? 1 : 0,
    });
    const markerLiftRef = useRef<Map<string, number>>(new Map());
    const zoneAnimsRef = useRef<
      Partial<Record<1 | 2 | 3, { start: number; dur: number }>>
    >({});
    const hitsRef = useRef<IslandHitNode[]>([]);
    const hoveredRef = useRef<IslandHitNode | null>(null);
    const layoutRef = useRef({
      viewW: 1200,
      viewH: 760,
      dpr: 1,
      baseMapW: 1000,
      baseMapH: 556,
      openCenterX: 600,
      targetCenterX: 600,
      openCenterY: 380,
      drawerInsetRight: 0,
    });

    const propsRef = useRef({
      data,
      solar,
      fogEval,
      windTargetCourseId,
      courseProgress,
      lessonProgress,
      signalsByLessonId,
      signalsByCourseId,
      layer,
      personalNotes,
      personalRelations,
      showRelations,
      drawerOpen,
      selected,
      reducedMotion,
      onSelect,
      onActivateFogZone,
      onZoomChange,
    });
    propsRef.current = {
      data,
      solar,
      fogEval,
      windTargetCourseId,
      courseProgress,
      lessonProgress,
      signalsByLessonId,
      signalsByCourseId,
      layer,
      personalNotes,
      personalRelations,
      showRelations,
      drawerOpen,
      selected,
      reducedMotion,
      onSelect,
      onActivateFogZone,
      onZoomChange,
    };

    // Rebuild Fluid Guiding Wind whenever learning route, lesson progress, or unlocked fog zones update
    useEffect(() => {
      simRef.current?.setRoute(
        data.courses,
        windTargetCourseId,
        lessonProgress,
        new Set(fogEval.unlockedZones),
      );
    }, [data.courses, windTargetCourseId, lessonProgress, fogEval.unlockedZones]);

    useImperativeHandle(
      ref,
      () => ({
        flyTo(u: number, v: number, zoom: number) {
          tgtRef.current.u = Math.max(0.08, Math.min(0.92, u));
          tgtRef.current.v = Math.max(0.08, Math.min(0.92, v));
          tgtRef.current.zoom = Math.max(
            ISLAND_Z_MIN,
            Math.min(ISLAND_Z_MAX, zoom),
          );
        },
        setZoom(zoom: number) {
          tgtRef.current.zoom = Math.max(
            ISLAND_Z_MIN,
            Math.min(ISLAND_Z_MAX, zoom),
          );
        },
        zoomBy(factor: number) {
          tgtRef.current.zoom = Math.max(
            ISLAND_Z_MIN,
            Math.min(ISLAND_Z_MAX, tgtRef.current.zoom * factor),
          );
        },
        resetView() {
          tgtRef.current = { u: 0.5, v: 0.49, zoom: 1.0 };
        },
        triggerZoneUnlockAnim(zone: 1 | 2 | 3) {
          zoneAnimsRef.current = {
            ...zoneAnimsRef.current,
            [zone]: { start: performance.now(), dur: 1850 },
          };
        },
      }),
      [],
    );

    useEffect(() => {
      const stage = stageRef.current;
      const glCanvas = glCanvasRef.current;
      const hudCanvas = hudCanvasRef.current;
      if (!stage || !glCanvas || !hudCanvas) return;

      const hctx = hudCanvas.getContext("2d");
      if (!hctx) return;

      const glRenderer = new LivingPaintingWebGL(glCanvas);
      // Graceful 2D fallback image if WebGL context is unavailable
      if (!glRenderer.available) {
        const img = new Image();
        img.src = "/maps/ai-island/island-l1.jpg";
        fallbackImgRef.current = img;
      }

      const computeRect = (): MapRect => {
        const l = layoutRef.current;
        const c = camRef.current;
        const w = l.baseMapW * c.zoom;
        const h = l.baseMapH * c.zoom;
        return {
          x0: l.openCenterX - c.u * w,
          y0: l.openCenterY - c.v * h,
          w,
          h,
        };
      };

      const updateSize = () => {
        const rect = stage.getBoundingClientRect();
        const viewW = Math.max(320, Math.round(rect.width));
        const viewH = Math.max(320, Math.round(rect.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        glCanvas.width = Math.round(viewW * dpr);
        glCanvas.height = Math.round(viewH * dpr);
        glCanvas.style.width = `${viewW}px`;
        glCanvas.style.height = `${viewH}px`;
        hudCanvas.width = Math.round(viewW * dpr);
        hudCanvas.height = Math.round(viewH * dpr);
        hudCanvas.style.width = `${viewW}px`;
        hudCanvas.style.height = `${viewH}px`;
        glRenderer.resize(glCanvas.width, glCanvas.height);

        const drawerInsetRight =
          viewW > 960 && propsRef.current.drawerOpen ? 356 : 0;
        const targetCenterX = (viewW - drawerInsetRight) * 0.5;
        const openCenterY = viewH * 0.505;
        // Always fit to 100% fullscreen viewport so opening a slide-out card glides camera rather than shrinking the world
        const fitW = viewW * 1.03;
        const fitH = viewH * 1.03;
        let baseMapW: number;
        let baseMapH: number;
        if (fitW / fitH > ISLAND_ASPECT) {
          baseMapH = fitH;
          baseMapW = fitH * ISLAND_ASPECT;
        } else {
          baseMapW = fitW;
          baseMapH = fitW / ISLAND_ASPECT;
        }
        layoutRef.current = {
          viewW,
          viewH,
          dpr,
          baseMapW,
          baseMapH,
          openCenterX: targetCenterX,
          targetCenterX,
          openCenterY,
          drawerInsetRight,
        };
      };
      updateSize();
      const ro = new ResizeObserver(updateSize);
      ro.observe(stage);

      // Pointer & wheel interaction
      let dragging = false;
      let moved = false;
      let dx0 = 0;
      let dy0 = 0;
      let u0 = 0;
      let v0 = 0;

      const pickNode = (sx: number, sy: number): IslandHitNode | null => {
        let best: IslandHitNode | null = null;
        let bp = -1;
        let bd = 999;
        for (const h of hitsRef.current) {
          const d = Math.hypot(sx - h.sx, sy - h.sy);
          if (d <= h.r && (h.prio > bp || (h.prio === bp && d < bd))) {
            best = h;
            bp = h.prio;
            bd = d;
          }
        }
        return best;
      };

      const toLocal = (e: { clientX: number; clientY: number }) => {
        const b = stage.getBoundingClientRect();
        return [e.clientX - b.left, e.clientY - b.top] as const;
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.target !== hudCanvas && e.target !== glCanvas) return;
        const [sx, sy] = toLocal(e);
        dragging = true;
        moved = false;
        dx0 = sx;
        dy0 = sy;
        u0 = tgtRef.current.u;
        v0 = tgtRef.current.v;
        hudCanvas.setPointerCapture(e.pointerId);
      };

      const onPointerMove = (e: PointerEvent) => {
        const [sx, sy] = toLocal(e);
        if (dragging) {
          const dx = sx - dx0;
          const dy = sy - dy0;
          if (Math.hypot(dx, dy) > 4) moved = true;
          const mr = computeRect();
          tgtRef.current.u = Math.max(0.06, Math.min(0.94, u0 - dx / mr.w));
          tgtRef.current.v = Math.max(0.06, Math.min(0.94, v0 - dy / mr.h));
          setHoverTip(null);
          return;
        }
        const hit = pickNode(sx, sy);
        hoveredRef.current = hit;
        hudCanvas.style.cursor = hit ? "pointer" : "grab";
        setHoverTip(hit ? { node: hit, x: sx, y: sy } : null);
      };

      const onPointerUp = (e: PointerEvent) => {
        if (!dragging) return;
        dragging = false;
        if (moved) return;
        const [sx, sy] = toLocal(e);
        const hit = pickNode(sx, sy);
        const p = propsRef.current;
        if (!hit) {
          p.onSelect(null);
          return;
        }
        if (
          hit.type === "course" &&
          hit.data.fogZone >= 1 &&
          !p.fogEval.unlockedZones.includes(hit.data.fogZone)
        ) {
          p.onActivateFogZone(hit.data.fogZone as 1 | 2 | 3);
          return;
        }
        if (hit.type === "concept") {
          p.onSelect({
            type: "concept",
            id: hit.id,
            lessonId: hit.data.lesson.id,
          });
        } else {
          p.onSelect({ type: hit.type, id: hit.id } as IslandSelection);
        }
      };

      const onDblClick = (e: MouseEvent) => {
        const [sx, sy] = toLocal(e);
        const hit = pickNode(sx, sy);
        if (!hit) return;
        if (hit.type === "course") {
          const p = propsRef.current;
          if (
            hit.data.fogZone >= 1 &&
            !p.fogEval.unlockedZones.includes(hit.data.fogZone)
          ) {
            p.onActivateFogZone(hit.data.fogZone as 1 | 2 | 3);
            return;
          }
          tgtRef.current = { u: hit.data.u, v: hit.data.v, zoom: 4.5 };
        } else if (hit.type === "lesson") {
          tgtRef.current = {
            u: hit.data.conceptCenterU,
            v: hit.data.conceptCenterV,
            zoom: 5.8,
          };
        }
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const [sx, sy] = toLocal(e);
        const l = layoutRef.current;
        const mr = computeRect();
        const mu = (sx - mr.x0) / mr.w;
        const mv = (sy - mr.y0) / mr.h;
        const factor = Math.exp(-e.deltaY * 0.0014);
        const nextZ = Math.max(
          ISLAND_Z_MIN,
          Math.min(ISLAND_Z_MAX, tgtRef.current.zoom * factor),
        );
        const nextW = l.baseMapW * nextZ;
        const nextH = l.baseMapH * nextZ;
        tgtRef.current.u = Math.max(
          0.06,
          Math.min(0.94, mu - (sx - l.openCenterX) / nextW),
        );
        tgtRef.current.v = Math.max(
          0.06,
          Math.min(0.94, mv - (sy - l.openCenterY) / nextH),
        );
        tgtRef.current.zoom = nextZ;
      };

      hudCanvas.addEventListener("pointerdown", onPointerDown);
      hudCanvas.addEventListener("pointermove", onPointerMove);
      hudCanvas.addEventListener("pointerup", onPointerUp);
      hudCanvas.addEventListener("dblclick", onDblClick);
      hudCanvas.addEventListener("wheel", onWheel, { passive: false });

      // Main 60fps animation loop
      let rafId = 0;
      let lastMs = 0;
      let lastZoomReport = -1;

      const tick = (nowMs: number) => {
        const dt = lastMs
          ? Math.min(0.036, Math.max(0.004, (nowMs - lastMs) * 0.001))
          : 0.016;
        lastMs = nowMs;
        const p = propsRef.current;
        const tSec = p.reducedMotion ? 0 : nowMs * 0.001;

        if (!p.reducedMotion) {
          simRef.current?.step(dt, tSec);
        }

        // Smooth real-time solar lighting & Outer-Wilds relation panorama interpolation
        solarAnimRef.current.night +=
          (p.solar.nightFactor - solarAnimRef.current.night) * 0.06;
        solarAnimRef.current.twilight +=
          (p.solar.warmTwilight - solarAnimRef.current.twilight) * 0.06;
        solarAnimRef.current.graphFocus +=
          ((p.showRelations ? 1 : 0) - solarAnimRef.current.graphFocus) * 0.10;

        camRef.current.u += (tgtRef.current.u - camRef.current.u) * 0.13;
        camRef.current.v += (tgtRef.current.v - camRef.current.v) * 0.13;
        camRef.current.zoom += (tgtRef.current.zoom - camRef.current.zoom) * 0.13;

        if (Math.abs(camRef.current.zoom - lastZoomReport) > 0.012) {
          lastZoomReport = camRef.current.zoom;
          p.onZoomChange(camRef.current.zoom);
        }

        for (const z of [1, 2, 3] as const) {
          const anim = zoneAnimsRef.current[z];
          if (anim && nowMs - anim.start >= anim.dur) {
            delete zoneAnimsRef.current[z];
          }
        }

        // Smooth camera reframing when the slide-out inspect sheet glides open/closed
        const l = layoutRef.current;
        const desiredInset = l.viewW > 960 && propsRef.current.drawerOpen ? 356 : 0;
        l.drawerInsetRight = desiredInset;
        l.targetCenterX = (l.viewW - desiredInset) * 0.5;
        l.openCenterX += (l.targetCenterX - l.openCenterX) * 0.12;
        if (Math.abs(l.targetCenterX - l.openCenterX) < 0.25) {
          l.openCenterX = l.targetCenterX;
        }
        const mr = computeRect();
        const sim = simRef.current!;

        if (glRenderer.available) {
          const unlockedSet = new Set(p.fogEval.unlockedZones);
          let activeMicroId: string | null =
            p.selected?.type === "lesson"
              ? p.selected.id
              : p.selected?.type === "concept"
                ? p.selected.lessonId
                : null;
          if (!activeMicroId && camRef.current.zoom >= 3.4) {
            let bestDist = 999;
            for (const c of p.data.courses) {
              if (!unlockedSet.has(c.fogZone)) continue;
              for (const ls of c.lessons) {
                const d1 = Math.hypot(
                  (ls.u - camRef.current.u) * ISLAND_ASPECT,
                  ls.v - camRef.current.v,
                );
                const d2 = Math.hypot(
                  (ls.conceptCenterU - camRef.current.u) * ISLAND_ASPECT,
                  ls.conceptCenterV - camRef.current.v,
                );
                const d = Math.min(d1, d2);
                if (d < bestDist) {
                  bestDist = d;
                  activeMicroId = ls.id;
                }
              }
            }
          }
          const activeCourseId: string | null =
            p.selected?.type === "course" ? p.selected.id : null;
          glRenderer.syncGroundTrails({
            data: p.data,
            unlockedZones: p.fogEval.unlockedZones,
            layer: p.layer,
            activeCourseId,
            microLessonId: activeMicroId,
          });
          glRenderer.render({
            viewW: l.viewW,
            viewH: l.viewH,
            mapOriginX: mr.x0,
            mapOriginY: mr.y0,
            mapW: mr.w,
            mapH: mr.h,
            tSec,
            zoom: camRef.current.zoom,
            nightFactor: solarAnimRef.current.night,
            warmTwilight: solarAnimRef.current.twilight,
            gust: breathingGust(tSec),
            windDir: sim.windDir,
            biomeTint: p.data.biomeTint,
            graphFocus: solarAnimRef.current.graphFocus,
          });
        }

        hctx.save();
        hctx.scale(l.dpr, l.dpr);
        hctx.clearRect(0, 0, l.viewW, l.viewH);

        if (!glRenderer.available) {
          hctx.fillStyle = p.solar.effectiveTheme === "night" ? "#0d1f2e" : "#2b6b7d";
          hctx.fillRect(0, 0, l.viewW, l.viewH);
          const fImg = fallbackImgRef.current;
          if (fImg && fImg.complete) {
            hctx.drawImage(fImg, mr.x0, mr.y0, mr.w, mr.h);
          }
        }

        hitsRef.current = paintLivingIslandHud({
          ctx: hctx,
          data: p.data,
          sim,
          rect: mr,
          viewW: l.viewW,
          viewH: l.viewH,
          drawerInsetRight: l.drawerInsetRight,
          camU: camRef.current.u,
          camV: camRef.current.v,
          zoom: camRef.current.zoom,
          tSec,
          nowMs,
          isNight: solarAnimRef.current.night >= 0.5,
          graphFocus: solarAnimRef.current.graphFocus,
          fogEval: p.fogEval,
          zoneUnlockAnims: zoneAnimsRef.current,
          windTargetCourseId: p.windTargetCourseId,
          courseProgress: p.courseProgress,
          lessonProgress: p.lessonProgress,
          signalsByLessonId: p.signalsByLessonId,
          signalsByCourseId: p.signalsByCourseId,
          layer: p.layer,
          personalNotes: p.personalNotes,
          personalRelations: p.personalRelations,
          selected: p.selected,
          hovered: hoveredRef.current,
          markerLift: markerLiftRef.current,
        });

        hctx.restore();
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(rafId);
        ro.disconnect();
        hudCanvas.removeEventListener("pointerdown", onPointerDown);
        hudCanvas.removeEventListener("pointermove", onPointerMove);
        hudCanvas.removeEventListener("pointerup", onPointerUp);
        hudCanvas.removeEventListener("dblclick", onDblClick);
        hudCanvas.removeEventListener("wheel", onWheel);
        glRenderer.dispose();
      };
    }, []);

    return (
      <div className="li-stage" ref={stageRef}>
        <canvas
          ref={glCanvasRef}
          className="li-canvas li-canvas-gl"
          data-renderer="living-island-webgl"
          aria-hidden="true"
        />
        <canvas
          ref={hudCanvasRef}
          className="li-canvas li-canvas-hud"
          data-renderer="living-island-hud"
          role="img"
          aria-label={`${data.domainTitle}知识地图`}
        />

        {hoverTip && (
          <div
            className="li-tip"
            style={{
              left: Math.min(
                Math.max(14, layoutRef.current.viewW - layoutRef.current.drawerInsetRight - 280),
                Math.max(14, hoverTip.x + 16),
              ),
              top: Math.min(
                Math.max(66, layoutRef.current.viewH - 120),
                Math.max(66, hoverTip.y - 12),
              ),
            }}
          >
            {hoverTip.node.type === "course" &&
              (() => {
                const fz = hoverTip.node.data.fogZone;
                const isLockedZone =
                  fz >= 1 && !fogEval.unlockedZones.includes(fz);
                const zInfo = isLockedZone
                  ? fogEval.zones[fz as 1 | 2 | 3]
                  : null;
                return (
                  <>
                    <span className="li-tip-badge gold">
                      {zInfo
                        ? zInfo.eligible
                          ? `${zInfo.title} · 已满足解锁条件`
                          : `${zInfo.title} · 迷雾封印中`
                        : `${data.domainTitle} · 课程`}
                    </span>
                    <div className="li-tip-title">
                      {zInfo ? `${zInfo.title} · 信号塔` : hoverTip.node.data.title}
                    </div>
                    <div className="li-tip-sub">
                      {zInfo
                        ? zInfo.eligible
                          ? "点击信号塔驱散本区云海，显影新聚落与路线"
                          : `${zInfo.requirementText} · 点击查看进度`
                        : `共 ${hoverTip.node.data.lessons.length} 节课 · 点击查看课节与知识关系`}
                    </div>
                  </>
                );
              })()}
            {hoverTip.node.type === "lesson" && (
              <>
                <span className="li-tip-badge cyan">
                  {hoverTip.node.data.courseShort} · 第 {hoverTip.node.data.index} 节
                </span>
                <div className="li-tip-title">{hoverTip.node.data.title}</div>
                <div className="li-tip-sub">
                  核心概念：{hoverTip.node.data.concepts.slice(0, 3).join("、")}
                </div>
              </>
            )}
            {hoverTip.node.type === "concept" && (
              <>
                <span className="li-tip-badge gold">
                  {hoverTip.node.data.courseShort} · L{hoverTip.node.data.lesson.index} · {hoverTip.node.data.difficultyLabel}
                </span>
                <div className="li-tip-title">{hoverTip.node.data.title}</div>
                <div className="li-tip-sub">
                  所属课节：{hoverTip.node.data.lesson.title}
                </div>
              </>
            )}
            {hoverTip.node.type === "microLink" && (
              <>
                <span
                  className={`li-tip-badge ${hoverTip.node.data.kind === "application" ? "green" : "cyan"}`}
                >
                  {hoverTip.node.data.kind === "application" ? "应用关系" : "对照关系"}
                </span>
                <div className="li-tip-title">
                  {hoverTip.node.data.fromCourseTitle} ↔ {hoverTip.node.data.toCourseTitle}
                </div>
                <div className="li-tip-sub">
                  {hoverTip.node.data.fromLessonTitle} ↔ {hoverTip.node.data.toLessonTitle}
                </div>
              </>
            )}
            {hoverTip.node.type === "port" && (
              <>
                <span className="li-tip-badge cyan">跨领域关联</span>
                <div className="li-tip-title">
                  {hoverTip.node.data.name}（{hoverTip.node.data.totalCount} 条跨领域关系）
                </div>
              </>
            )}
            {hoverTip.node.type === "personalNote" && (
              <>
                <span className="li-tip-badge cyan">
                  我的知识 · {hoverTip.node.data.domainTitle}
                </span>
                <div className="li-tip-title">{hoverTip.node.data.title}</div>
                <div className="li-tip-sub">点击查看笔记摘要、关系与原文</div>
              </>
            )}
          </div>
        )}
      </div>
    );
  },
);
