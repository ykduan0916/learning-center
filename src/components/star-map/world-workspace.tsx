"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KnowledgeGraph } from "@/lib/star-map/model";
import type { WorldMapData } from "@/lib/star-map/world-layout";
import type {
  MapTheme,
  UserWorldExplorationState,
} from "@/lib/star-map/exploration-store";
import {
  computeWorldExpedition,
  type ProgressState,
} from "@/lib/star-map/expedition";
import type { AiIslandData } from "@/lib/star-map/living-island-data";
import { resolveSolarState } from "@/lib/star-map/solar-clock";
import { LivingIslandWorkspace } from "./living-island/living-island-workspace";
import {
  WorldCanvas,
  type LodBand,
  type NodeSignals,
  type WorldCanvasHandle,
  type WorldMapMode,
  type WorldSelection,
} from "./world-canvas";
import "./world-map.css";

type Props = {
  world: WorldMapData;
  aiIsland: AiIslandData;
  initialView?: "island" | "world";
  initialExploration: UserWorldExplorationState;
  graphSignals: KnowledgeGraph;
  userId: string;
  initialFocus?: string;
  initialCourse?: string;
};

const EXPEDITION_PRESETS = [
  { id: "operational-ontology-and-graphrag", tag: "工程大陆 · 本体与语义" },
  { id: "multi-agent-orchestration-safety", tag: "工程大陆 · AI 与 Agent" },
  { id: "causal-analysis", tag: "数据科研大陆 · 数据分析" },
  { id: "quant-risk-sizing-and-strategy-lifecycle", tag: "量化金融大陆 · 量化预测" },
  { id: "compliance-audit-and-dispute-resolution", tag: "规则之岛 · 法律合规" },
];

const LOD_LABELS: Record<LodBand, string> = {
  0: "群岛",
  1: "山峰",
  2: "课节",
  3: "微距",
};

function statusLabel(st: ProgressState) {
  return st === 2 ? "✓ 已学完" : st === 1 ? "◐ 学过" : "○ 未学";
}

export function WorldMapWorkspace({
  world,
  aiIsland,
  initialView = "island",
  initialExploration,
  graphSignals,
  userId,
  initialFocus,
  initialCourse,
}: Props) {
  const canvasRef = useRef<WorldCanvasHandle>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [activeView, setActiveView] = useState<"island" | "world">(initialView);
  const [pendingWorldDomainId, setPendingWorldDomainId] = useState<string | null>(null);
  const [mode, setMode] = useState<WorldMapMode>("explore");
  const [themePref, setThemePref] = useState<MapTheme>(initialExploration.mapTheme);
  const [clockNow, setClockNow] = useState<Date | null>(null);
  const [unlockedDomainIds, setUnlockedDomainIds] = useState<string[]>(
    initialExploration.unlockedDomainIds,
  );
  const [spawnDomainId, setSpawnDomainId] = useState<string | null>(
    initialExploration.spawnDomainId,
  );
  const [expeditionTarget, setExpeditionTarget] = useState<string>(
    initialExploration.expeditionTargetCourseId ??
      "operational-ontology-and-graphrag",
  );

  // Sync map day/night atmosphere to the user's real local device clock every 30s
  useEffect(() => {
    setClockNow(new Date());
    const timer = setInterval(() => setClockNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const solar = useMemo(
    () => resolveSolarState(clockNow ?? new Date(2026, 0, 1, 12, 0, 0), themePref),
    [clockNow, themePref],
  );
  const liveClockSolar = useMemo(
    () => resolveSolarState(clockNow ?? new Date(2026, 0, 1, 12, 0, 0), "auto"),
    [clockNow],
  );
  const theme = solar.effectiveTheme;
  const [activeVeinIdx, setActiveVeinIdx] = useState(0);
  const [selected, setSelected] = useState<WorldSelection>(null);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [zoomInfo, setZoomInfo] = useState<{ zoom: number; lod: LodBand }>({
    zoom: 0.88,
    lod: 1,
  });
  const [toast, setToast] = useState("");
  const [errorBanner, setErrorBanner] = useState("");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [listQuery, setListQuery] = useState("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 2800);
  }, []);

  // Detect system prefers-reduced-motion
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const courseById = useMemo(
    () => new Map(world.courses.map((c) => [c.id, c])),
    [world.courses],
  );
  const lessonById = useMemo(
    () => new Map(world.lessons.map((l) => [l.id, l])),
    [world.lessons],
  );
  const provinceById = useMemo(
    () => new Map(world.provinces.map((p) => [p.id, p])),
    [world.provinces],
  );
  const unlockedSet = useMemo(() => new Set(unlockedDomainIds), [unlockedDomainIds]);

  // Extract linked private notes & memory blocker signals from existing graphSignals (three-way linkage R07/R11)
  const { signalsByLessonId, signalsByCourseId, linkedNotesByCourseId, linkedNotesByLessonId } =
    useMemo(() => {
      const sLesson = new Map<string, NodeSignals>();
      const sCourse = new Map<string, NodeSignals>();
      const nCourse = new Map<string, NonNullable<KnowledgeGraph["nodes"][number]["linkedNotes"]>>();
      const nLesson = new Map<string, NonNullable<KnowledgeGraph["nodes"][number]["linkedNotes"]>>();

      for (const n of graphSignals.nodes) {
        const noteCount = n.linkedNotes?.length ?? 0;
        const blockerCount = n.memory?.blockerCount ?? 0;
        if (n.kind === "course" && n.courseId) {
          sCourse.set(n.courseId, { noteCount, blockerCount });
          if (n.linkedNotes?.length) nCourse.set(n.courseId, n.linkedNotes);
        } else if (n.kind === "lesson" && n.publicLesson?.id) {
          sLesson.set(n.publicLesson.id, { noteCount, blockerCount });
          if (n.linkedNotes?.length) nLesson.set(n.publicLesson.id, n.linkedNotes);
        }
      }
      return {
        signalsByLessonId: sLesson,
        signalsByCourseId: sCourse,
        linkedNotesByCourseId: nCourse,
        linkedNotesByLessonId: nLesson,
      };
    }, [graphSignals.nodes]);

  const courseProgressMap = useMemo(() => {
    const m = new Map<string, ProgressState>();
    for (const [k, v] of Object.entries(initialExploration.courseProgress)) {
      m.set(k, v);
    }
    return m;
  }, [initialExploration.courseProgress]);

  const expeditionPlan = useMemo(
    () =>
      mode === "expedition"
        ? computeWorldExpedition(world, expeditionTarget, courseProgressMap)
        : null,
    [mode, world, expeditionTarget, courseProgressMap],
  );

  // Persist exploration state via authenticated API
  const patchExploration = useCallback(
    async (payload: Record<string, unknown>) => {
      try {
        const res = await fetch("/api/star-map/exploration", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-Learning-User": userId,
          },
          body: JSON.stringify(payload),
        });
        if (res.status === 401) {
          setErrorBanner("登录已失效，请重新登录以保存探索进度。");
          return null;
        }
        if (res.status === 403) {
          setErrorBanner("当前账号已切换，请刷新页面后继续探索。");
          return null;
        }
        if (!res.ok) return null;
        const data = (await res.json()) as UserWorldExplorationState;
        setUnlockedDomainIds(data.unlockedDomainIds);
        setSpawnDomainId(data.spawnDomainId);
        return data;
      } catch {
        setErrorBanner("探索进度同步暂时失败，本地画面不受影响。");
        return null;
      }
    },
    [userId],
  );

  // Handle initial URL focus (?course= or ?focus=) + return-to-map automatic restoration replay when World view mounts
  const didInitRef = useRef(false);
  useEffect(() => {
    if (activeView !== "world") return;
    const handle = canvasRef.current;
    if (!handle) return;

    if (pendingWorldDomainId) {
      const prov = provinceById.get(pendingWorldDomainId);
      setPendingWorldDomainId(null);
      didInitRef.current = true;
      if (prov) {
        const rootId = prov.rootCourseIds[0];
        if (rootId) setSelected({ type: "course", id: rootId });
        handle.flyTo(prov.cx, prov.cy, 1.26, 520);
        showToast(`⚓ 已跨海抵达「${prov.name}」行省`);
        return;
      }
    }

    if (didInitRef.current) return;
    didInitRef.current = true;

    // 1. Check URL focus
    if (initialCourse && courseById.has(initialCourse)) {
      const c = courseById.get(initialCourse)!;
      setSelected({ type: "course", id: c.id });
      handle.flyTo(c.x, c.y, 1.38, 0);
      return;
    }
    if (initialFocus) {
      const cleanCourse = initialFocus.replace(/^course:/, "");
      if (courseById.has(cleanCourse)) {
        const c = courseById.get(cleanCourse)!;
        setSelected({ type: "course", id: c.id });
        handle.flyTo(c.x, c.y, 1.38, 0);
        return;
      }
      const cleanLesson = initialFocus.replace(/^lesson:/, "");
      if (lessonById.has(cleanLesson)) {
        const l = lessonById.get(cleanLesson)!;
        setSelected({ type: "lesson", id: l.id });
        handle.flyTo(l.x, l.y, 1.95, 0);
        return;
      }
    }

    // 2. If user just returned from studying a lesson, replay organic living restoration bloom animation!
    const newlyDone = initialExploration.newlyCompletedCourseIds;
    if (newlyDone.length > 0) {
      const first = courseById.get(newlyDone[0]!);
      if (first) {
        handle.flyTo(first.x, first.y, 1.25, 650);
        setTimeout(() => {
          handle.triggerCourseBloom(newlyDone);
          showToast(
            `领地复苏：「${first.shortLabel}」${newlyDone.length > 1 ? `等 ${newlyDone.length} 座山峰` : ""}已焕发生机`,
          );
        }, 380);
        void patchExploration({ markSeenCompletedCourseIds: newlyDone });
        return;
      }
    }

    // 3. Otherwise frame spawn province gently if already chosen, or panoramic archipelago if brand-new
    if (initialExploration.spawnDomainId) {
      const sp = provinceById.get(initialExploration.spawnDomainId);
      if (sp) handle.flyTo(sp.cx * 0.55, sp.cy * 0.55, 0.92, 0);
    } else {
      handle.flyTo(-0.02, 0.0, 0.76, 0);
    }
  }, [
    activeView,
    pendingWorldDomainId,
    courseById,
    lessonById,
    provinceById,
    initialCourse,
    initialFocus,
    initialExploration,
    patchExploration,
    showToast,
  ]);

  // Genshin / Assassin's Creed Tower Sync Unlock Action
  const handleUnlockProvince = useCallback(
    (domainId: string, towerCourseId?: string) => {
      const prov = provinceById.get(domainId);
      if (!prov) return;
      const rootId = towerCourseId ?? prov.rootCourseIds[0];
      const rootCourse = rootId ? courseById.get(rootId) : null;
      const ox = rootCourse ? rootCourse.x : prov.cx;
      const oy = rootCourse ? rootCourse.y : prov.cy;

      // Optimistic unlock + fractal dissolution wave animation
      setUnlockedDomainIds((prev) =>
        prev.includes(domainId) ? prev : [...prev, domainId],
      );
      if (!spawnDomainId) setSpawnDomainId(domainId);

      canvasRef.current?.flyTo(ox, oy, 1.18, 420);
      setTimeout(() => {
        canvasRef.current?.triggerTowerUnlockWave(domainId, ox, oy);
      }, 180);

      showToast(
        `⚡「${rootCourse?.shortLabel ?? prov.name}」主塔同步完成 · 正在绘制「${prov.name}」地形`,
      );
      void patchExploration({
        unlockDomainId: domainId,
        ...(spawnDomainId ? {} : { setSpawnDomainId: domainId }),
      });
    },
    [courseById, provinceById, spawnDomainId, patchExploration, showToast],
  );

  const handleSelectOnCanvas = useCallback(
    (sel: WorldSelection) => {
      if (mode === "expedition" && sel?.type === "course") {
        setExpeditionTarget(sel.id);
        setMobilePanelOpen(true);
        const c = courseById.get(sel.id);
        if (c) showToast(`已插旗目标「${c.shortLabel}」· 远征路线已更新`);
        void patchExploration({ expeditionTargetCourseId: sel.id });
        return;
      }
      setSelected(sel);
      if (sel) setMobilePanelOpen(true);
    },
    [mode, courseById, patchExploration, showToast],
  );

  const handleSetExpeditionFlag = useCallback(
    (courseId: string) => {
      setExpeditionTarget(courseId);
      setMode("expedition");
      setMobilePanelOpen(true);
      const c = courseById.get(courseId);
      if (c) showToast(`已插旗目标「${c.shortLabel}」· 跨省远征路线已规划`);
      canvasRef.current?.flyTo(-0.02, 0.0, 0.78, 520);
      void patchExploration({ expeditionTargetCourseId: courseId });
    },
    [courseById, patchExploration, showToast],
  );

  const handleSwitchTheme = useCallback(
    (next: MapTheme) => {
      setThemePref(next);
      void patchExploration({ mapTheme: next });
    },
    [patchExploration],
  );

  const handleSwitchView = useCallback(
    (nextView: "island" | "world", focusDomainId?: string) => {
      if (nextView === "world" && focusDomainId) {
        setPendingWorldDomainId(focusDomainId);
      }
      setActiveView(nextView);
      try {
        const url = new URL(window.location.href);
        if (nextView === "world") {
          url.searchParams.set("view", "world");
        } else {
          url.searchParams.delete("view");
        }
        window.history.replaceState(null, "", url.toString());
      } catch {
        // Ignore history errors in restricted environments
      }
    },
    [],
  );

  const handleUnlockAiFromIsland = useCallback(() => {
    setUnlockedDomainIds((prev) =>
      prev.includes("ai-agents") ? prev : [...prev, "ai-agents"],
    );
    if (!spawnDomainId) setSpawnDomainId("ai-agents");
    void patchExploration({
      unlockDomainId: "ai-agents",
      ...(spawnDomainId ? {} : { setSpawnDomainId: "ai-agents" }),
    });
  }, [spawnDomainId, patchExploration]);

  const handlePersistIslandWindTarget = useCallback(
    (courseId: string) => {
      setExpeditionTarget(courseId);
      void patchExploration({ expeditionTargetCourseId: courseId });
    },
    [patchExploration],
  );

  const handleSwitchMode = useCallback((next: WorldMapMode) => {
    setMode(next);
    if (next !== "explore") {
      canvasRef.current?.flyTo(-0.02, 0.0, 0.76, 480);
    }
  }, []);

  // Directory dialog filtered list (accessible fallback covering all 11 core + 6 deferred domains)
  const filteredDirectory = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    return world.courses.filter((c) => {
      if (!q) return true;
      const p = provinceById.get(c.domainId);
      return `${c.title} ${c.shortLabel} ${p?.name ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [world.courses, provinceById, listQuery]);

  // Derived counters
  const totalDoneLessons = Object.values(initialExploration.lessonProgress).filter(
    (v) => v === 2,
  ).length;
  const totalStartedLessons = Object.values(
    initialExploration.lessonProgress,
  ).filter((v) => v >= 1).length;

  if (activeView === "island") {
    return (
      <LivingIslandWorkspace
        data={aiIsland}
        solar={solar}
        liveClockSolar={liveClockSolar}
        clockReady={clockNow !== null}
        themePref={themePref}
        onSwitchTheme={handleSwitchTheme}
        unlockedDomainIds={unlockedDomainIds}
        onUnlockAiDomain={handleUnlockAiFromIsland}
        courseProgress={initialExploration.courseProgress}
        lessonProgress={initialExploration.lessonProgress}
        expeditionTargetCourseId={expeditionTarget}
        onPersistWindTarget={handlePersistIslandWindTarget}
        signalsByLessonId={signalsByLessonId}
        signalsByCourseId={signalsByCourseId}
        linkedNotesByCourseId={linkedNotesByCourseId}
        linkedNotesByLessonId={linkedNotesByLessonId}
        reducedMotion={reducedMotion}
        initialCourse={initialCourse}
        initialFocus={initialFocus}
        errorBanner={errorBanner}
        onSwitchToWorld={(focusDomainId) =>
          handleSwitchView("world", focusDomainId)
        }
      />
    );
  }

  return (
    <section className="wm-shell" aria-label="开放世界知识大陆工作台">
      {/* Clean Minimal Top Bar (Zero Fog Cheat Toggle!) */}
      <header className="wm-header">
        <div className="wm-header-left">
          <h1 className="wm-brand">知识大陆</h1>
          <nav className="wm-scope-nav" aria-label="知识范围">
            <button
              type="button"
              className="wm-scope-link"
              style={{ border: 0, background: "transparent", cursor: "pointer" }}
              onClick={() => handleSwitchView("island")}
            >
              AI 活体岛
            </button>
            <Link
              href="/star-map?view=world"
              className="wm-scope-link"
              aria-current="page"
            >
              世界群岛 (11省)
            </Link>
            <Link href="/star-map?layer=personal" className="wm-scope-link">
              我的知识
            </Link>
          </nav>
        </div>

        <div className="wm-modes" role="tablist" aria-label="地图模式">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "explore"}
            data-active={mode === "explore"}
            className="wm-mode-btn"
            onClick={() => handleSwitchMode("explore")}
          >
            探索与复苏
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "expedition"}
            data-active={mode === "expedition"}
            className="wm-mode-btn"
            onClick={() => handleSwitchMode("expedition")}
          >
            插旗远征
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "vein"}
            data-active={mode === "vein"}
            className="wm-mode-btn"
            onClick={() => handleSwitchMode("vein")}
          >
            概念地脉
          </button>
        </div>

        <div className="wm-tools">
          <div className="wm-seg" role="group" aria-label="海图配色">
            <button
              type="button"
              className="wm-seg-btn"
              data-active={themePref === "auto"}
              title={
                clockNow
                  ? `跟随本机时间（${solar.clockText} · ${solar.phaseLabel}）`
                  : "跟随本机时间"
              }
              onClick={() => handleSwitchTheme("auto")}
            >
              跟随时间
            </button>
            <button
              type="button"
              className="wm-seg-btn"
              data-active={themePref === "day"}
              onClick={() => handleSwitchTheme("day")}
            >
              日光古图
            </button>
            <button
              type="button"
              className="wm-seg-btn"
              data-active={themePref === "night"}
              onClick={() => handleSwitchTheme("night")}
            >
              夜色海图
            </button>
          </div>

          <button
            type="button"
            className="wm-btn"
            onClick={() => dialogRef.current?.showModal()}
          >
            知识列表
          </button>

          <div className="wm-zoom-group" aria-label="缩放控制">
            <button
              type="button"
              className="wm-btn"
              aria-label="缩小地图"
              onClick={() => canvasRef.current?.zoomBy(0.74)}
            >
              −
            </button>
            <span className="wm-zoom-badge" data-testid="wm-zoom-badge">
              {LOD_LABELS[zoomInfo.lod]} · {Math.round(zoomInfo.zoom * 100)}%
            </span>
            <button
              type="button"
              className="wm-btn"
              aria-label="放大地图"
              onClick={() => canvasRef.current?.zoomBy(1.36)}
            >
              +
            </button>
            <button
              type="button"
              className="wm-btn"
              onClick={() => {
                setSelected(null);
                canvasRef.current?.resetView();
              }}
            >
              全图
            </button>
          </div>
        </div>
      </header>

      <div className="wm-body">
        <div className="wm-map-wrap">
          <WorldCanvas
            ref={canvasRef}
            world={world}
            mode={mode}
            theme={theme}
            unlockedDomainIds={unlockedDomainIds}
            courseProgress={initialExploration.courseProgress}
            lessonProgress={initialExploration.lessonProgress}
            signalsByLessonId={signalsByLessonId}
            signalsByCourseId={signalsByCourseId}
            selected={selected}
            expedition={expeditionPlan}
            activeVeinIndex={activeVeinIdx}
            reducedMotion={reducedMotion}
            onSelect={handleSelectOnCanvas}
            onDoubleClickTower={(domainId, courseId) =>
              handleUnlockProvince(domainId, courseId)
            }
            onZoomChange={(zoom, lod) => setZoomInfo({ zoom, lod })}
          />

          {toast && (
            <div className="wm-toast" role="status" aria-live="polite">
              {toast}
            </div>
          )}

          {errorBanner && (
            <div className="wm-alert" role="alert">
              {errorBanner}
            </div>
          )}

          <div className="wm-key" data-theme={theme}>
            <span className="wm-key-item">
              <span className="wm-dot wm-dot-tower" />
              主塔
            </span>
            <span className="wm-key-item">
              <span className="wm-dot wm-dot-living" />
              复苏领地
            </span>
            <span className="wm-key-item">
              <span className="wm-dot wm-dot-dormant" />
              沉睡古图
            </span>
            <span className="wm-key-item">
              <span className="wm-dot wm-dot-frontier" />
              知识前沿
            </span>
          </div>

          <button
            type="button"
            className="wm-mobile-toggle"
            onClick={() => setMobilePanelOpen((o) => !o)}
          >
            {mobilePanelOpen ? "收起面板" : "探索面板"}
          </button>
        </div>

        {/* Right Contextual Inspector Panel */}
        <aside
          className="wm-panel"
          data-open={mobilePanelOpen}
          aria-label="知识大陆详情面板"
        >
          <div className="wm-panel-head">
            <span>
              {mode === "expedition"
                ? "插旗远征 · 跨省学习路径"
                : mode === "vein"
                  ? "概念地脉 · 跨学科脉络"
                  : selected?.type === "course"
                    ? `${provinceById.get(courseById.get(selected.id)?.domainId ?? "")?.name ?? ""} · ${courseById.get(selected.id)?.isRoot ? "区域主塔" : "主题山峰"}`
                    : selected?.type === "lesson"
                      ? `${provinceById.get(lessonById.get(selected.id)?.domainId ?? "")?.name ?? ""} · 课节聚落`
                      : "知识大陆总览 · 11 省 3 陆 1 岛"}
            </span>
            {(selected || mobilePanelOpen) && (
              <button
                type="button"
                className="wm-btn"
                onClick={() => {
                  setSelected(null);
                  setMobilePanelOpen(false);
                }}
              >
                总览
              </button>
            )}
          </div>

          <div className="wm-panel-body">
            {/* MODE 2: EXPEDITION GPS */}
            {mode === "expedition" && expeditionPlan && (
              <>
                <div className="wm-card">
                  <div className="wm-muted">
                    当前远征目标（点击地图任意山峰可改旗）
                  </div>
                  <div className="wm-section-title" style={{ fontSize: 15 }}>
                    ⚑ {courseById.get(expeditionPlan.targetCourseId)?.title}
                  </div>
                  <div className="wm-muted">
                    共 {expeditionPlan.orderedCourseIds.length} 站 · 待推进{" "}
                    {expeditionPlan.remainingCount} 站
                    {expeditionPlan.shortcuts.length > 0
                      ? ` · 发现 ${expeditionPlan.shortcuts.length} 条跨省共振捷径`
                      : ""}
                  </div>
                  <Link
                    href={`/explore/${encodeURIComponent(expeditionPlan.nextStepCourseId)}?from=star-map`}
                    className="wm-primary-btn"
                  >
                    前往当前下一站：{courseById.get(expeditionPlan.nextStepCourseId)?.shortLabel}
                  </Link>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div className="wm-section-title">远征主线行程（红色实箭头）</div>
                  {expeditionPlan.orderedCourseIds.map((cid, idx) => {
                    const c = courseById.get(cid);
                    if (!c) return null;
                    const st = initialExploration.courseProgress[cid] ?? 0;
                    const isNext = cid === expeditionPlan.nextStepCourseId && st < 2;
                    return (
                      <div
                        key={cid}
                        className="wm-row-btn"
                        data-active={isNext}
                        onClick={() => canvasRef.current?.flyTo(c.x, c.y, 1.35)}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                          <span className="wm-pill">
                            {st === 2 ? "✓" : idx + 1}
                          </span>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {c.shortLabel}
                          </span>
                        </span>
                        <Link
                          href={`/explore/${encodeURIComponent(cid)}?from=star-map`}
                          className="wm-pill"
                          style={{ textDecoration: "none", flexShrink: 0 }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {statusLabel(st)}
                        </Link>
                      </div>
                    );
                  })}
                </div>

                {expeditionPlan.shortcuts.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div className="wm-section-title">已学领地 → 跨省共振捷径（青色虚线）</div>
                    {expeditionPlan.shortcuts.map((sc) => (
                      <div
                        key={`${sc.fromCourseId}-${sc.toCourseId}`}
                        className="wm-card"
                        style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
                      >
                        <span>
                          {courseById.get(sc.fromCourseId)?.shortLabel} →{" "}
                          {courseById.get(sc.toCourseId)?.shortLabel}
                        </span>
                        <span className="wm-muted">{sc.count} 处呼应</span>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div className="wm-section-title">切换旗舰目标</div>
                  {EXPEDITION_PRESETS.filter((pr) => courseById.has(pr.id)).map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      className="wm-row-btn"
                      data-active={expeditionTarget === pr.id}
                      onClick={() => handleSetExpeditionFlag(pr.id)}
                    >
                      <strong>{courseById.get(pr.id)?.shortLabel}</strong>
                      <span className="wm-muted">{pr.tag}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* MODE 3: CONCEPT LEY-LINES */}
            {mode === "vein" && (
              <>
                <p className="wm-muted">
                  取代传统静态词云：6 条贯穿多省多大陆的真实跨学科核心概念地脉，每次仅亮一条，直接看清同一工程/科学原理如何跨领域演化。
                </p>

                <div className="wm-vein-grid">
                  {world.veins.map((v, idx) => (
                    <button
                      key={v.id}
                      type="button"
                      className="wm-row-btn"
                      data-active={idx === activeVeinIdx}
                      style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}
                      onClick={() => setActiveVeinIdx(idx)}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                        <span
                          className="wm-dot"
                          style={{ background: theme === "day" ? v.colorDay : v.colorNight }}
                        />
                        {v.name}
                      </span>
                      <span className="wm-muted">{v.courseIds.length} 站贯通</span>
                    </button>
                  ))}
                </div>

                {world.veins[activeVeinIdx] && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div className="wm-section-title">
                      {world.veins[activeVeinIdx]!.name}
                    </div>
                    <p className="wm-muted">
                      {world.veins[activeVeinIdx]!.subtitle}
                    </p>
                    {world.veins[activeVeinIdx]!.courseIds.map((cid) => {
                      const c = courseById.get(cid);
                      if (!c) return null;
                      const prov = provinceById.get(c.domainId);
                      const st = initialExploration.courseProgress[cid] ?? 0;
                      return (
                        <button
                          key={cid}
                          type="button"
                          className="wm-row-btn"
                          onClick={() => {
                            setMode("explore");
                            setSelected({ type: "course", id: cid });
                            canvasRef.current?.flyTo(c.x, c.y, 1.38);
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600 }}>{c.shortLabel}</div>
                            <div className="wm-muted">{prov?.name}</div>
                          </div>
                          <span className="wm-muted" style={{ flexShrink: 0 }}>
                            {statusLabel(st)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {/* MODE 1: EXPLORE & RESTORATION OVERVIEW */}
            {mode === "explore" && !selected && (
              <>
                {unlockedDomainIds.length === 0 ? (
                  <div className="wm-card">
                    <div className="wm-section-title" style={{ fontSize: 14 }}>
                      选择你的第一座起始主塔（出生点）
                    </div>
                    <p className="wm-muted">
                      所有行省默认覆有战争迷雾。点击地图任意橙色主塔，或在下方点选一个最贴近你当前目标的行省作为出生点，立即体验登塔同步开图。
                    </p>
                    <p className="wm-muted" style={{ fontSize: 11.5 }}>
                      （待办路线：后续接入用户画像与智能推荐引擎后，将自动为你推荐最佳起始出生点。）
                    </p>
                  </div>
                ) : (
                  <div className="wm-card">
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <span className="wm-section-title">大陆探索与复苏</span>
                      <span className="wm-pill">
                        已开图 {unlockedDomainIds.length}/11 省
                      </span>
                    </div>
                    <div className="wm-muted">
                      已涉足 {totalStartedLessons} 节 · 已学完 {totalDoneLessons} /{" "}
                      {world.lessons.length} 节。滚轮放大可由「群岛 → 山峰 → 课节 → 微距」逐级细化。
                    </div>
                  </div>
                )}

                {world.continents.map((cont) => (
                  <div
                    key={cont.id}
                    style={{ display: "flex", flexDirection: "column", gap: 6 }}
                  >
                    <div className="wm-section-title">{cont.name}</div>
                    {cont.domainIds.map((did) => {
                      const prov = provinceById.get(did);
                      if (!prov) return null;
                      const isOpen = unlockedSet.has(did);
                      const root = prov.rootCourseIds[0]
                        ? courseById.get(prov.rootCourseIds[0])
                        : null;
                      return (
                        <div key={did} className="wm-row-btn" style={{ cursor: "default" }}>
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontWeight: 600,
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <span
                                className="wm-dot"
                                style={{
                                  background:
                                    theme === "day"
                                      ? prov.accentDay
                                      : prov.accentNight,
                                }}
                              />
                              <span>{prov.name}</span>
                              {spawnDomainId === did && (
                                <span className="wm-pill">出生点</span>
                              )}
                            </div>
                            <div className="wm-muted">
                              {isOpen
                                ? `已开图 · ${prov.courseCount} 门课 · ${prov.lessonCount} 节`
                                : `迷雾封锁 · 主塔「${root?.shortLabel ?? prov.shortName}」`}
                            </div>
                          </div>

                          {!isOpen ? (
                            <button
                              type="button"
                              className="wm-btn"
                              onClick={() =>
                                handleUnlockProvince(did, root?.id)
                              }
                            >
                              登塔同步
                            </button>
                          ) : did === "ai-agents" ? (
                            <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="wm-btn"
                                onClick={() => handleSwitchView("island")}
                              >
                                活体岛
                              </button>
                              <button
                                type="button"
                                className="wm-btn"
                                onClick={() => {
                                  canvasRef.current?.flyTo(prov.cx, prov.cy, 1.25);
                                  if (root) setSelected({ type: "course", id: root.id });
                                }}
                              >
                                定位
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="wm-btn"
                              onClick={() => {
                                canvasRef.current?.flyTo(prov.cx, prov.cy, 1.25);
                                if (root) setSelected({ type: "course", id: root.id });
                              }}
                            >
                              定位
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </>
            )}

            {/* MODE 1: SELECTED COURSE (OR LOCKED TOWER SYNC CARD) */}
            {mode === "explore" && selected?.type === "course" && (() => {
              const c = courseById.get(selected.id);
              if (!c) return null;
              const prov = provinceById.get(c.domainId)!;
              const isLocked = !unlockedSet.has(c.domainId);
              const st = initialExploration.courseProgress[c.id] ?? 0;
              const notes = linkedNotesByCourseId.get(c.id) ?? [];
              const sig = signalsByCourseId.get(c.id);
              const bridges = world.courseBridges
                .filter((b) => b.fromCourseId === c.id || b.toCourseId === c.id)
                .map((b) => {
                  const otherId = b.fromCourseId === c.id ? b.toCourseId : b.fromCourseId;
                  return { course: courseById.get(otherId)!, count: b.count };
                })
                .filter((x) => !!x.course)
                .sort(
                  (a, b) =>
                    (initialExploration.courseProgress[a.course.id] ?? 0) -
                      (initialExploration.courseProgress[b.course.id] ?? 0) ||
                    b.count - a.count,
                );

              return (
                <>
                  <div className="wm-card">
                    <h2
                      id="wm-detail-title"
                      style={{ margin: 0, fontSize: 15, fontWeight: 700, lineHeight: 1.4 }}
                    >
                      {c.title}
                    </h2>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <span className="wm-pill">{statusLabel(st)}</span>
                      <span className="wm-pill">{c.lessonIds.length} 节</span>
                      {sig && sig.blockerCount > 0 && (
                        <span className="wm-pill">卡点记忆 {sig.blockerCount}</span>
                      )}
                      {notes.length > 0 && (
                        <span className="wm-pill">关联笔记 {notes.length}</span>
                      )}
                    </div>
                    {c.question && <p className="wm-muted">{c.question}</p>}

                    {c.isRoot && isLocked ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
                        <p className="wm-muted">
                          <strong>{prov.name}</strong>：{prov.summary}（共{" "}
                          {prov.courseCount} 门课 · {prov.lessonCount} 节）。登塔同步仅展开本省地形视野，不代表已掌握。
                        </p>
                        <button
                          type="button"
                          className="wm-primary-btn"
                          onClick={() => handleUnlockProvince(c.domainId, c.id)}
                        >
                          ⚡ 登塔同步 · 驱散「{prov.name}」迷雾
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                        <Link
                          href={`/explore/${encodeURIComponent(c.id)}?from=star-map`}
                          className="wm-primary-btn"
                        >
                          进入课程学习
                        </Link>
                        <button
                          type="button"
                          className="wm-btn"
                          onClick={() => handleSetExpeditionFlag(c.id)}
                        >
                          ⚑ 设为远征目标
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Lessons inside course (ZERO linear 1->2->3 waste lines on map!) */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="wm-section-title">山脊课节（{c.lessonIds.length} 节）</span>
                      <button
                        type="button"
                        className="wm-btn"
                        onClick={() => canvasRef.current?.flyTo(c.x, c.y, 1.95)}
                      >
                        放大看课节
                      </button>
                    </div>
                    {c.lessonIds.map((lid) => {
                      const l = lessonById.get(lid);
                      if (!l) return null;
                      const lSt = initialExploration.lessonProgress[lid] ?? 0;
                      return (
                        <button
                          key={lid}
                          type="button"
                          className="wm-row-btn"
                          onClick={() => {
                            setSelected({ type: "lesson", id: lid });
                            canvasRef.current?.flyTo(l.x, l.y, 2.0);
                          }}
                        >
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {l.shortLabel}
                          </span>
                          <span className="wm-muted" style={{ flexShrink: 0 }}>
                            {statusLabel(lSt)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Prerequisite DAG */}
                  {(c.prerequisiteCourseIds.length > 0 || c.successorCourseIds.length > 0) && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div className="wm-section-title">先修分叉</div>
                      {c.prerequisiteCourseIds.map((pid) => {
                        const p = courseById.get(pid);
                        if (!p) return null;
                        return (
                          <button
                            key={pid}
                            type="button"
                            className="wm-row-btn"
                            onClick={() => {
                              setSelected({ type: "course", id: pid });
                              canvasRef.current?.flyTo(p.x, p.y, 1.35);
                            }}
                          >
                            <span>← 前置：{p.shortLabel}</span>
                            <span className="wm-muted">
                              {statusLabel(initialExploration.courseProgress[pid] ?? 0)}
                            </span>
                          </button>
                        );
                      })}
                      {c.successorCourseIds.map((sid) => {
                        const s = courseById.get(sid);
                        if (!s) return null;
                        return (
                          <button
                            key={sid}
                            type="button"
                            className="wm-row-btn"
                            onClick={() => {
                              setSelected({ type: "course", id: sid });
                              canvasRef.current?.flyTo(s.x, s.y, 1.35);
                            }}
                          >
                            <span>→ 延伸：{s.shortLabel}</span>
                            <span className="wm-muted">
                              {statusLabel(initialExploration.courseProgress[sid] ?? 0)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Cross-unit Bridges (D87: strictly no reason copy, no relationship type labels!) */}
                  {bridges.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div className="wm-section-title">跨单元呼应</div>
                      {bridges.slice(0, 6).map(({ course: other }) => {
                        const oProv = provinceById.get(other.domainId);
                        return (
                          <button
                            key={other.id}
                            type="button"
                            className="wm-row-btn"
                            onClick={() => {
                              setSelected({ type: "course", id: other.id });
                              canvasRef.current?.flyTo(other.x, other.y, 1.35);
                            }}
                          >
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                              <span
                                className="wm-dot"
                                style={{
                                  background:
                                    theme === "day"
                                      ? oProv?.accentDay
                                      : oProv?.accentNight,
                                  flexShrink: 0,
                                }}
                              />
                              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {other.shortLabel}
                              </span>
                            </span>
                            <span className="wm-muted" style={{ flexShrink: 0 }}>
                              {statusLabel(initialExploration.courseProgress[other.id] ?? 0)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Linked Private Notes */}
                  {notes.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div className="wm-section-title">我的关联笔记</div>
                      {notes.map((n) => (
                        <Link
                          key={n.id}
                          href={`/knowledge/${encodeURIComponent(n.id)}?view=read&from=star-map`}
                          className="wm-row-btn"
                        >
                          <span>{n.title}</span>
                          <span className="wm-muted">{n.roleLabel}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}

            {/* MODE 1: SELECTED LESSON */}
            {mode === "explore" && selected?.type === "lesson" && (() => {
              const l = lessonById.get(selected.id);
              if (!l) return null;
              const parentCourse = courseById.get(l.courseId);
              const lSt = initialExploration.lessonProgress[l.id] ?? 0;
              const notes = linkedNotesByLessonId.get(l.id) ?? [];
              const sortedTargets = [...l.bridgeTargets].sort(
                (a, b) =>
                  (initialExploration.lessonProgress[a.targetLessonId] ?? 0) -
                  (initialExploration.lessonProgress[b.targetLessonId] ?? 0),
              );

              return (
                <>
                  <div className="wm-card">
                    <h2
                      id="wm-detail-title"
                      style={{ margin: 0, fontSize: 15, fontWeight: 700, lineHeight: 1.4 }}
                    >
                      {l.title}
                    </h2>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                      <span className="wm-pill">{statusLabel(lSt)}</span>
                      {parentCourse && (
                        <button
                          type="button"
                          className="wm-btn"
                          onClick={() => {
                            setSelected({ type: "course", id: parentCourse.id });
                            canvasRef.current?.flyTo(parentCourse.x, parentCourse.y, 1.38);
                          }}
                        >
                          返回山峰：{parentCourse.shortLabel}
                        </button>
                      )}
                    </div>
                    <Link
                      href={`/learn/topics/${encodeURIComponent(l.id)}?from=star-map`}
                      className="wm-primary-btn"
                      style={{ marginTop: 4 }}
                    >
                      打开正文与练习
                    </Link>
                  </div>

                  {/* Cross-unit lesson bridges (D87: location + section + learning status only!) */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div className="wm-section-title">
                      跨单元延伸（{sortedTargets.length} 条）
                    </div>
                    {sortedTargets.length === 0 ? (
                      <p className="wm-muted">本节暂无登记的跨单元延伸。</p>
                    ) : (
                      sortedTargets.map((b) => {
                        const tl = lessonById.get(b.targetLessonId);
                        if (!tl) return null;
                        const tProv = provinceById.get(b.targetDomainId);
                        const tSt = initialExploration.lessonProgress[b.targetLessonId] ?? 0;
                        return (
                          <button
                            key={`${b.targetLessonId}-${b.toSection}`}
                            type="button"
                            className="wm-row-btn"
                            style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}
                            onClick={() => {
                              setSelected({ type: "lesson", id: tl.id });
                              canvasRef.current?.flyTo(tl.x, tl.y, 2.0);
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                              <span className="wm-muted">
                                {tProv?.shortName} · {courseById.get(b.targetCourseId)?.shortLabel}
                              </span>
                              <span className="wm-muted">{statusLabel(tSt)}</span>
                            </div>
                            <div style={{ fontWeight: 600 }}>{tl.shortLabel}</div>
                            {b.toSection && (
                              <div className="wm-muted" style={{ fontSize: 11.5 }}>
                                小节：{b.toSection}
                              </div>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>

                  {notes.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div className="wm-section-title">关联私人笔记</div>
                      {notes.map((n) => (
                        <Link
                          key={n.id}
                          href={`/knowledge/${encodeURIComponent(n.id)}?view=read&from=star-map`}
                          className="wm-row-btn"
                        >
                          <span>{n.title}</span>
                          <span className="wm-muted">{n.roleLabel}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </aside>
      </div>

      {/* Accessible Full Knowledge Directory Dialog (Alternative Entry + Deferred Tier-3 Domains) */}
      <dialog ref={dialogRef} className="wm-dialog" aria-label="知识大陆目录列表">
        <div className="wm-dialog-head">
          <strong>全部课程与领域目录（11 核心省 + 6 暂缓域）</strong>
          <button
            type="button"
            className="wm-btn"
            onClick={() => dialogRef.current?.close()}
          >
            关闭
          </button>
        </div>
        <div style={{ padding: "10px 16px 0" }}>
          <input
            type="search"
            className="wm-dialog-search"
            placeholder="搜索课程或行省名称…"
            value={listQuery}
            onChange={(e) => setListQuery(e.target.value)}
            aria-label="搜索课程或行省"
          />
        </div>
        <div className="wm-dialog-list">
          {filteredDirectory.map((c) => {
            const prov = provinceById.get(c.domainId);
            const st = initialExploration.courseProgress[c.id] ?? 0;
            return (
              <div key={c.id} className="wm-row-btn" style={{ cursor: "default" }}>
                <button
                  type="button"
                  style={{
                    border: "none",
                    background: "transparent",
                    textAlign: "left",
                    cursor: "pointer",
                    color: "inherit",
                    minWidth: 0,
                    flex: 1,
                  }}
                  onClick={() => {
                    dialogRef.current?.close();
                    setMode("explore");
                    setSelected({ type: "course", id: c.id });
                    setMobilePanelOpen(true);
                    canvasRef.current?.flyTo(c.x, c.y, 1.38);
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{c.title}</div>
                  <div className="wm-muted">
                    {prov?.name} · {c.lessonIds.length} 节 · {statusLabel(st)}
                  </div>
                </button>
                <Link
                  href={`/explore/${encodeURIComponent(c.id)}?from=star-map`}
                  className="wm-btn"
                  style={{ textDecoration: "none" }}
                >
                  去学习
                </Link>
              </div>
            );
          })}

          {!listQuery && world.deferredDomains.length > 0 && (
            <div style={{ paddingTop: 10, borderTop: "1px solid var(--line, #e2e8f0)" }}>
              <div className="wm-section-title" style={{ marginBottom: 6 }}>
                三级通用与人文领域（暂缓深挖，不强行粘入核心群岛）
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {world.deferredDomains.map((d) => (
                  <Link
                    key={d.id}
                    href={`/explore?domain=${encodeURIComponent(d.id)}`}
                    className="wm-btn"
                    style={{ textDecoration: "none" }}
                  >
                    {d.name}（{d.courseCount} 课）
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </dialog>
    </section>
  );
}
