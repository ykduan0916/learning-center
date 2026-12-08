"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AiIslandData, IslandCourse, IslandLesson } from "@/lib/star-map/living-island-data";
import type { MapTheme } from "@/lib/star-map/exploration-store";
import type { ProgressState } from "@/lib/star-map/expedition";
import type { SolarState } from "@/lib/star-map/solar-clock";
import type { KnowledgeGraph } from "@/lib/star-map/model";
import type { NodeSignals } from "../world-canvas";
import {
  ISLAND_Z_MAX,
  ISLAND_Z_MIN,
  LivingIslandCanvas,
  type LivingIslandCanvasHandle,
} from "./living-island-canvas";
import type { IslandSelection } from "./hud-painter";
import "./living-island.css";

type LinkedNote = NonNullable<KnowledgeGraph["nodes"][number]["linkedNotes"]>[number];

type Props = {
  data: AiIslandData;
  solar: SolarState;
  liveClockSolar: SolarState;
  clockReady: boolean;
  themePref: MapTheme;
  onSwitchTheme: (next: MapTheme) => void;
  unlockedDomainIds: readonly string[];
  onUnlockAiDomain: () => void;
  courseProgress: Record<string, ProgressState>;
  lessonProgress: Record<string, ProgressState>;
  expeditionTargetCourseId: string | null;
  onPersistWindTarget: (courseId: string) => void;
  signalsByLessonId: ReadonlyMap<string, NodeSignals>;
  signalsByCourseId: ReadonlyMap<string, NodeSignals>;
  linkedNotesByCourseId: ReadonlyMap<string, LinkedNote[]>;
  linkedNotesByLessonId: ReadonlyMap<string, LinkedNote[]>;
  reducedMotion: boolean;
  initialCourse?: string;
  initialFocus?: string;
  errorBanner?: string;
  onSwitchToWorld: (focusDomainId?: string) => void;
};

const WIND_ROUTE_PRESETS = [
  { id: "multi-agent-orchestration-safety", tag: "西麓旗舰主线 · 多智能体编排与安全（4 站）" },
  { id: "agent-memory-and-protocols", tag: "Agent 记忆、MCP/A2A 协议与沙盒（3 站）" },
  { id: "rag-evidence-reranking", tag: "混合检索、RRF 重排与忠实度核验" },
  { id: "ai-evaluation", tag: "黄金评测集、Judge 校正与 CI 门禁" },
  { id: "llm-engineering", tag: "东麓理论深水 · 分词、LoRA 与蒸馏（3 站）" },
  { id: "mcp-and-llm-inference-systems", tag: "东麓推理系统 · KV Cache 与量化（3 站）" },
] as const;

const ZOOM_TICKS = [
  { zoom: 1.0, label: "1.0× 宏观全岛", min: 0, max: 1.65 },
  { zoom: 2.2, label: "2.2× 等高线·石桥", min: 1.65, max: 3.3 },
  { zoom: 4.5, label: "4.5× 课节水波", min: 3.3, max: 6.1 },
  { zoom: 7.5, label: "7.5× 风草·星盘", min: 6.1, max: 99 },
] as const;

function statusBadge(st: ProgressState) {
  if (st === 2) return { label: "✓ 已掌握", cls: "green" };
  if (st === 1) return { label: "◐ 学习中", cls: "cyan" };
  return { label: "○ 待探索", cls: "gold" };
}

function solarIcon(phase: SolarState["phase"]): string {
  if (phase === "dawn") return "🌅";
  if (phase === "day") return "☀️";
  if (phase === "dusk") return "🌇";
  return "🌙";
}

function zoomToSlider(z: number): number {
  return (
    Math.log(Math.max(ISLAND_Z_MIN, Math.min(ISLAND_Z_MAX, z)) / ISLAND_Z_MIN) /
    Math.log(ISLAND_Z_MAX / ISLAND_Z_MIN)
  );
}

function sliderToZoom(val: number): number {
  return ISLAND_Z_MIN * Math.pow(ISLAND_Z_MAX / ISLAND_Z_MIN, val);
}

function computeRouteChain(
  courses: readonly IslandCourse[],
  targetId: string,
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
  dfs(targetId);
  return chain;
}

export function LivingIslandWorkspace({
  data,
  solar,
  liveClockSolar,
  clockReady,
  themePref,
  onSwitchTheme,
  unlockedDomainIds,
  onUnlockAiDomain,
  courseProgress,
  lessonProgress,
  expeditionTargetCourseId,
  onPersistWindTarget,
  signalsByLessonId,
  signalsByCourseId,
  linkedNotesByCourseId,
  linkedNotesByLessonId,
  reducedMotion,
  initialCourse,
  initialFocus,
  errorBanner,
  onSwitchToWorld,
}: Props) {
  const canvasRef = useRef<LivingIslandCanvasHandle>(null);

  const courseById = useMemo(
    () => new Map(data.courses.map((c) => [c.id, c])),
    [data.courses],
  );
  const allLessons = useMemo(
    () => data.courses.flatMap((c) => c.lessons),
    [data.courses],
  );
  const lessonById = useMemo(
    () => new Map(allLessons.map((l) => [l.id, l])),
    [allLessons],
  );
  const linkById = useMemo(
    () => new Map(data.links.map((l) => [l.id, l])),
    [data.links],
  );
  const portById = useMemo(
    () => new Map(data.ports.map((p) => [p.domainId, p])),
    [data.ports],
  );

  // Default wind route uses persisted AI expedition target if valid, else flagship multi-agent route
  const initialWindTarget =
    expeditionTargetCourseId && courseById.has(expeditionTargetCourseId)
      ? expeditionTargetCourseId
      : "multi-agent-orchestration-safety";

  const [windTargetCourseId, setWindTargetCourseId] =
    useState<string>(initialWindTarget);
  // East Ridge starts unlocked if the user has already synced ai-agents or started any east-ridge course
  const hasEastProgress = useMemo(
    () =>
      data.courses.some(
        (c) => c.ridge === "east" && (courseProgress[c.id] ?? 0) >= 1,
      ),
    [data.courses, courseProgress],
  );
  const [unlockedEast, setUnlockedEast] = useState<boolean>(
    () => unlockedDomainIds.includes("ai-agents") || hasEastProgress,
  );
  const [selected, setSelected] = useState<IslandSelection>(null);
  const [zoom, setZoom] = useState<number>(1.0);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<string>("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 2800);
  }, []);

  // Keep unlockedEast synced if parent unlocks ai-agents remotely
  useEffect(() => {
    if (unlockedDomainIds.includes("ai-agents")) {
      setUnlockedEast(true);
    }
  }, [unlockedDomainIds]);

  // Handle initial deep links (?course= or ?focus=) cleanly on mount
  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    const handle = canvasRef.current;
    if (!handle) return;

    if (initialCourse && courseById.has(initialCourse)) {
      const c = courseById.get(initialCourse)!;
      if (c.ridge === "east") setUnlockedEast(true);
      setSelected({ type: "course", id: c.id });
      handle.flyTo(c.u, c.v, 4.5);
      return;
    }
    if (initialFocus) {
      const cleanCourse = initialFocus.replace(/^course:/, "");
      if (courseById.has(cleanCourse)) {
        const c = courseById.get(cleanCourse)!;
        if (c.ridge === "east") setUnlockedEast(true);
        setSelected({ type: "course", id: c.id });
        handle.flyTo(c.u, c.v, 4.5);
        return;
      }
      const cleanLesson = initialFocus.replace(/^lesson:/, "");
      if (lessonById.has(cleanLesson)) {
        const l = lessonById.get(cleanLesson)!;
        if (l.ridge === "east") setUnlockedEast(true);
        setSelected({ type: "lesson", id: l.id });
        handle.flyTo(l.u, l.v, 7.5);
      }
    }
  }, [courseById, lessonById, initialCourse, initialFocus]);

  const routeChain = useMemo(
    () => computeRouteChain(data.courses, windTargetCourseId),
    [data.courses, windTargetCourseId],
  );
  const routeSummary = useMemo(
    () => routeChain.map((c) => c.shortLabel).join(" → "),
    [routeChain],
  );

  // Real AI Island progress counters
  const stats = useMemo(() => {
    let completedLessons = 0;
    let startedLessons = 0;
    for (const l of allLessons) {
      const st = lessonProgress[l.id] ?? 0;
      if (st === 2) completedLessons++;
      if (st >= 1) startedLessons++;
    }
    return {
      totalCourses: data.courses.length,
      totalLessons: allLessons.length,
      completedLessons,
      startedLessons,
      totalLinks: data.links.length,
    };
  }, [allLessons, data.courses.length, data.links.length, lessonProgress]);

  const handleUnlockEast = useCallback(() => {
    setUnlockedEast(true);
    canvasRef.current?.triggerEastUnlockAnim();
    const ml = courseById.get("machine-learning");
    if (ml) {
      canvasRef.current?.flyTo(ml.u, ml.v, 2.3);
      setSelected({ type: "course", id: ml.id });
    }
    showToast("⚡「机器学习」主塔同步完成 · 东麓理论群峰云海正在散开");
    onUnlockAiDomain();
  }, [courseById, onUnlockAiDomain, showToast]);

  const handleResetFog = useCallback(() => {
    setUnlockedEast(false);
    setSelected(null);
    canvasRef.current?.resetView();
    showToast("☁️ 东麓云海已重置，可再次点击「机器学习」主塔体验开图");
  }, [showToast]);

  const handleSelectWindRoute = useCallback(
    (courseId: string) => {
      const c = courseById.get(courseId);
      if (!c) return;
      if (c.ridge === "east" && !unlockedEast) {
        setUnlockedEast(true);
        canvasRef.current?.triggerEastUnlockAnim();
        onUnlockAiDomain();
      }
      setWindTargetCourseId(courseId);
      onPersistWindTarget(courseId);
      showToast(`༄ 引导之风已转向「${c.shortLabel}」主线`);
    },
    [courseById, unlockedEast, onUnlockAiDomain, onPersistWindTarget, showToast],
  );

  const handleFocusMicro = useCallback(() => {
    const targetCourse =
      courseById.get("agent-engineering") ?? courseById.get(windTargetCourseId);
    const targetLesson: IslandLesson | undefined =
      lessonById.get("public-course-agent-engineering-3") ??
      targetCourse?.lessons.find((l) => (lessonProgress[l.id] ?? 0) < 2) ??
      targetCourse?.lessons[0];
    if (!targetLesson) return;
    if (targetLesson.ridge === "east" && !unlockedEast) setUnlockedEast(true);
    setSelected({ type: "lesson", id: targetLesson.id });
    canvasRef.current?.flyTo(targetLesson.u, targetLesson.v, 7.5);
  }, [courseById, lessonById, lessonProgress, unlockedEast, windTargetCourseId]);

  const handleSelectOnCanvas = useCallback((sel: IslandSelection) => {
    setSelected(sel);
    if (sel) setMobileDrawerOpen(true);
  }, []);

  const stageLabel =
    zoom < 1.65
      ? "1 · 宏观山海"
      : zoom < 3.3
        ? "2 · 地形细节显影"
        : zoom < 6.1
          ? "3 · 超清地貌 · 课节展开"
          : "4 · 风动微距 · 希卡星盘";

  const drawerEyebrow = !selected
    ? "AI 活体岛 · 探索总览"
    : selected.type === "course"
      ? `课程山峰 · ${courseById.get(selected.id)?.role ?? ""}`
      : selected.type === "lesson"
        ? `课节营地 · ${lessonById.get(selected.id)?.courseShort ?? ""}`
        : selected.type === "section"
          ? `希卡星盘 · 教材第 ${selected.idx} 小节`
          : selected.type === "microLink"
            ? "跨课原文双侧证据桥"
            : "四方跨岛港湾";

  return (
    <section
      className="li-shell"
      aria-label="AI 知识群岛四阶渐进手绘活体地图"
      data-solar-phase={solar.phase}
      data-theme-pref={themePref}
    >
      <LivingIslandCanvas
        ref={canvasRef}
        data={data}
        solar={solar}
        unlockedEast={unlockedEast}
        windTargetCourseId={windTargetCourseId}
        courseProgress={courseProgress}
        lessonProgress={lessonProgress}
        signalsByLessonId={signalsByLessonId}
        selected={selected}
        reducedMotion={reducedMotion}
        onSelect={handleSelectOnCanvas}
        onUnlockEast={handleUnlockEast}
        onZoomChange={setZoom}
      />

      {/* Top Floating HUD */}
      <div className="li-top-hud">
        <nav className="li-view-pill" aria-label="地图视图切换">
          <button
            type="button"
            className="li-view-tab"
            data-active="true"
            onClick={() => {
              setSelected(null);
              canvasRef.current?.resetView();
            }}
          >
            <span className="li-brand-dot" />
            <span>AI 活体岛</span>
          </button>
          <button
            type="button"
            className="li-view-tab"
            data-active="false"
            onClick={() => onSwitchToWorld()}
          >
            世界群岛 (11省)
          </button>
          <Link href="/star-map?layer=personal" className="li-view-tab">
            我的知识
          </Link>
        </nav>

        <button
          type="button"
          className="li-wind-pill"
          title="点击展开引导之风路线切换"
          onClick={() => {
            setSelected(null);
            setMobileDrawerOpen(true);
          }}
        >
          <span>༄ 引导之风：</span>
          <strong data-testid="li-route-summary">{routeSummary}</strong>
        </button>

        <div className="li-quick-bar" aria-label="视角快捷定位">
          <button
            type="button"
            className="li-qbtn"
            onClick={() => {
              setSelected(null);
              canvasRef.current?.resetView();
            }}
          >
            全岛
          </button>
          <button
            type="button"
            className="li-qbtn"
            onClick={() => {
              const ae = courseById.get("agent-engineering");
              if (ae) {
                setSelected({ type: "course", id: ae.id });
                canvasRef.current?.flyTo(ae.u, ae.v, 4.5);
              }
            }}
          >
            Agent 工程
          </button>
          <button type="button" className="li-qbtn" onClick={handleFocusMicro}>
            风动微距
          </button>
          <button type="button" className="li-qbtn" onClick={handleResetFog}>
            重置云海
          </button>
        </div>

        {/* Real-Time Local Clock Day/Night Switcher */}
        <div
          className="li-quick-bar"
          role="group"
          aria-label="昼夜天色切换"
          data-testid="li-solar-switcher"
        >
          <button
            type="button"
            className="li-qbtn"
            data-active={themePref === "auto"}
            onClick={() => {
              onSwitchTheme("auto");
              showToast(
                `已同步本机时间（${liveClockSolar.clockText} · ${liveClockSolar.phaseLabel}）`,
              );
            }}
          >
            {solarIcon(liveClockSolar.phase)} 跟随时间
            {clockReady && (
              <span className="li-solar-clock" data-testid="li-solar-clock">
                {liveClockSolar.clockText} · {liveClockSolar.phaseLabel}
              </span>
            )}
          </button>
          <button
            type="button"
            className="li-qbtn"
            data-active={themePref === "day"}
            onClick={() => onSwitchTheme("day")}
          >
            白昼
          </button>
          <button
            type="button"
            className="li-qbtn"
            data-active={themePref === "night"}
            onClick={() => onSwitchTheme("night")}
          >
            星夜
          </button>
        </div>
      </div>

      {/* Bottom 4-Tier Progressive LOD Zoom Dock */}
      <div className="li-zoom-dock" aria-label="四阶渐进缩放控制台">
        <div className="li-zoom-top">
          <span className="li-stage-badge" data-testid="li-stage-badge">
            {stageLabel}
          </span>
          <div className="li-lod-chips">
            <span className="li-lod-chip" data-on="true">
              山海轮廓
            </span>
            <span className="li-lod-chip" data-on={zoom >= 1.55}>
              等高线·石桥·地名
            </span>
            <span className="li-lod-chip" data-on={zoom >= 3.1}>
              高清地貌·罗盘课节
            </span>
            <span className="li-lod-chip" data-on={zoom >= 5.6}>
              风草微距·希卡星盘
            </span>
          </div>
          <span className="li-zoom-val" data-testid="li-zoom-badge">
            {zoom.toFixed(2)}×
          </span>
        </div>

        <div className="li-zoom-row">
          <button
            type="button"
            className="li-zstep"
            aria-label="缩小地图"
            onClick={() => canvasRef.current?.zoomBy(0.72)}
          >
            −
          </button>
          <input
            type="range"
            className="li-zoom-slider"
            aria-label="地图缩放倍率"
            min={0}
            max={1}
            step={0.002}
            value={zoomToSlider(zoom)}
            onChange={(e) =>
              canvasRef.current?.setZoom(sliderToZoom(Number(e.target.value)))
            }
          />
          <button
            type="button"
            className="li-zstep"
            aria-label="放大地图"
            onClick={() => canvasRef.current?.zoomBy(1.38)}
          >
            +
          </button>
        </div>

        <div className="li-zoom-ticks">
          {ZOOM_TICKS.map((tk) => (
            <button
              key={tk.label}
              type="button"
              className="li-zoom-tick"
              data-lit={zoom >= tk.min && zoom < tk.max}
              onClick={() => {
                if (tk.zoom >= 7) {
                  handleFocusMicro();
                } else if (tk.zoom >= 4) {
                  const ae = courseById.get("agent-engineering");
                  if (ae) canvasRef.current?.flyTo(ae.u, ae.v, tk.zoom);
                } else if (tk.zoom >= 2) {
                  canvasRef.current?.flyTo(0.49, 0.48, tk.zoom);
                } else {
                  canvasRef.current?.resetView();
                }
              }}
            >
              {tk.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Drawer Toggle */}
      <button
        type="button"
        className="li-mobile-toggle"
        onClick={() => setMobileDrawerOpen((o) => !o)}
      >
        {mobileDrawerOpen ? "收起探索抽屉" : "探索抽屉"}
      </button>

      {/* Right Glass Inspector Drawer (100% Real StudyLab Data) */}
      <aside
        className="li-drawer"
        data-open={mobileDrawerOpen}
        aria-label="AI 知识群岛详情抽屉"
      >
        <div className="li-drawer-head">
          <span className="li-drawer-eyebrow">{drawerEyebrow}</span>
          {(selected || mobileDrawerOpen) && (
            <button
              type="button"
              className="li-drawer-clear"
              onClick={() => {
                setSelected(null);
                setMobileDrawerOpen(false);
              }}
            >
              返回总览
            </button>
          )}
        </div>

        <div className="li-drawer-body">
          {/* 1. OVERVIEW */}
          {!selected && (
            <>
              <div className="li-card">
                <h2>AI 知识群岛 · 四阶手绘活体地图</h2>
                <div className="li-meta-row">
                  <span className="li-badge gold">
                    {stats.totalCourses} 门真实课程
                  </span>
                  <span className="li-badge green">
                    已掌握 {stats.completedLessons}/{stats.totalLessons} 节
                  </span>
                  <span className="li-badge cyan">
                    {stats.totalLinks} 条原文证据桥
                  </span>
                </div>
                <p className="li-desc">
                  天色默认跟随本机时间（
                  <strong>
                    {clockReady
                      ? `${liveClockSolar.clockText} · ${liveClockSolar.phaseLabel}`
                      : liveClockSolar.phaseLabel}
                  </strong>
                  ）。滚动鼠标滚轮可从 <strong>1.0× 宏观山海</strong> 无缝推近至{" "}
                  <strong>7.5× 风草微距与希卡小节星盘</strong>；流动的引导之风即你当前真实学习路径。
                </p>
              </div>

              {/* East Ridge Tower Sync */}
              <div className="li-card">
                <h3>东麓理论群峰 · 迷雾同步</h3>
                {!unlockedEast ? (
                  <>
                    <p className="li-desc">
                      东侧高原被层叠云海覆盖，藏有「机器学习 → 深度学习 → 大模型底层」三座原理雪峰。点击主塔即可驱动云海散开并持久化同步进度。
                    </p>
                    <button
                      type="button"
                      className="li-cta"
                      data-testid="li-sync-east-btn"
                      onClick={handleUnlockEast}
                    >
                      ⚡ 同步「机器学习」主塔 · 驱散东麓云海
                    </button>
                  </>
                ) : (
                  <>
                    <div className="li-meta-row">
                      <span className="li-badge green">✓ 东麓云海已散开</span>
                    </div>
                    <div className="li-rel-list">
                      {(
                        [
                          "machine-learning",
                          "deep-learning",
                          "llm-engineering",
                          "mcp-and-llm-inference-systems",
                        ] as const
                      )
                        .map((id) => courseById.get(id))
                        .filter((c): c is IslandCourse => !!c)
                        .map((c) => {
                          const sb = statusBadge(courseProgress[c.id] ?? 0);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className="li-rel-item"
                              onClick={() => {
                                setSelected({ type: "course", id: c.id });
                                canvasRef.current?.flyTo(c.u, c.v, 4.5);
                              }}
                            >
                              <div className="li-rel-top">
                                <span className="li-rel-target">{c.title}</span>
                                <span className={`li-badge ${sb.cls}`}>{sb.label}</span>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  </>
                )}
              </div>

              {/* Guiding Wind Route Selector */}
              <div className="li-card">
                <h3>༄ 引导之风 · 切换学习路线</h3>
                <div className="li-rel-list">
                  {WIND_ROUTE_PRESETS.filter((p) => courseById.has(p.id)).map(
                    (preset) => {
                      const c = courseById.get(preset.id)!;
                      const active = windTargetCourseId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className="li-rel-item"
                          data-testid={`li-wind-preset-${preset.id}`}
                          data-active={active}
                          onClick={() => handleSelectWindRoute(preset.id)}
                        >
                          <div className="li-rel-top">
                            <span className="li-rel-target">
                              {active ? "༄ " : ""}
                              {c.shortLabel}
                            </span>
                            <span className="li-badge cyan">
                              {c.lessons.length} 节
                            </span>
                          </div>
                          <div className="li-rel-sub">{preset.tag}</div>
                        </button>
                      );
                    },
                  )}
                </div>
              </div>

              {/* 4 Neighboring Domain Ports */}
              <div className="li-card">
                <h3>四方跨岛港湾 · 前往世界群岛</h3>
                <div className="li-rel-list">
                  {data.ports.map((pt) => (
                    <button
                      key={pt.domainId}
                      type="button"
                      className="li-rel-item"
                      onClick={() => {
                        setSelected({ type: "port", id: pt.domainId });
                        canvasRef.current?.flyTo(pt.u, pt.v, 2.2);
                      }}
                    >
                      <div className="li-rel-top">
                        <span className="li-rel-target">⚓ {pt.name}</span>
                        <span className="li-badge cyan">
                          {pt.totalCount} 条原文桥
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* 2. SELECTED COURSE */}
          {selected?.type === "course" &&
            (() => {
              const c = courseById.get(selected.id);
              if (!c) return null;
              const sb = statusBadge(courseProgress[c.id] ?? 0);
              const sig = signalsByCourseId.get(c.id);
              const notes = linkedNotesByCourseId.get(c.id) ?? [];

              return (
                <>
                  <div className="li-card">
                    <h2>{c.title}</h2>
                    <div className="li-meta-row">
                      <span className={`li-badge ${sb.cls}`}>{sb.label}</span>
                      <span className="li-badge gold">{c.lessons.length} 节课</span>
                      {c.labTitle && (
                        <span className="li-badge cyan">🧪 {c.labTitle}</span>
                      )}
                      {sig && sig.blockerCount > 0 && (
                        <span className="li-badge rose">
                          卡点记忆 {sig.blockerCount}
                        </span>
                      )}
                    </div>
                    {c.question && <p className="li-desc">{c.question}</p>}
                    {c.outcome && (
                      <div className="li-quote-box gold">
                        <div className="li-quote-label">核心学习产出</div>
                        {c.outcome}
                      </div>
                    )}
                    <div className="li-cta-row">
                      <Link
                        href={`/explore/${encodeURIComponent(c.id)}?from=star-map`}
                        className="li-cta"
                      >
                        进入课程学习 →
                      </Link>
                      <button
                        type="button"
                        className="li-cta cyan"
                        onClick={() => handleSelectWindRoute(c.id)}
                      >
                        ༄ 风吹向此
                      </button>
                    </div>
                    <button
                      type="button"
                      className="li-cta cyan"
                      onClick={() => canvasRef.current?.flyTo(c.u, c.v, 4.5)}
                    >
                      俯冲至 4.5× 查看全部课节晶标
                    </button>
                  </div>

                  {/* Course Lessons */}
                  <div className="li-card">
                    <h3>本山峰课节（{c.lessons.length} 节）</h3>
                    <div className="li-rel-list">
                      {c.lessons.map((l) => {
                        const lsb = statusBadge(lessonProgress[l.id] ?? 0);
                        const lSig = signalsByLessonId.get(l.id);
                        return (
                          <button
                            key={l.id}
                            type="button"
                            className="li-rel-item"
                            onClick={() => {
                              setSelected({ type: "lesson", id: l.id });
                              canvasRef.current?.flyTo(l.u, l.v, 7.5);
                            }}
                          >
                            <div className="li-rel-top">
                              <span className="li-rel-target">
                                L{l.index} · {l.title}
                              </span>
                              <span className={`li-badge ${lsb.cls}`}>
                                {lsb.label}
                              </span>
                            </div>
                            <div className="li-rel-sub">
                              {l.sections.length} 个教材小节
                              {lSig && lSig.noteCount > 0
                                ? ` · 📝 ${lSig.noteCount} 条笔记`
                                : ""}
                              {lSig && lSig.blockerCount > 0
                                ? ` · ⚠ ${lSig.blockerCount} 个卡点`
                                : ""}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Prereqs & Successors */}
                  {(c.prereqs.length > 0 || c.successors.length > 0) && (
                    <div className="li-card">
                      <h3>先修与延伸山脊</h3>
                      <div className="li-rel-list">
                        {c.prereqs.map((pid) => {
                          const p = courseById.get(pid);
                          if (!p) return null;
                          return (
                            <button
                              key={pid}
                              type="button"
                              className="li-rel-item"
                              onClick={() => {
                                setSelected({ type: "course", id: p.id });
                                canvasRef.current?.flyTo(p.u, p.v, 4.2);
                              }}
                            >
                              <div className="li-rel-top">
                                <span className="li-rel-target">
                                  ← 先修：{p.shortLabel}
                                </span>
                                <span className="li-badge gold">{p.role}</span>
                              </div>
                            </button>
                          );
                        })}
                        {c.successors.map((sid) => {
                          const s = courseById.get(sid);
                          if (!s) return null;
                          return (
                            <button
                              key={sid}
                              type="button"
                              className="li-rel-item"
                              onClick={() => {
                                setSelected({ type: "course", id: s.id });
                                canvasRef.current?.flyTo(s.u, s.v, 4.2);
                              }}
                            >
                              <div className="li-rel-top">
                                <span className="li-rel-target">
                                  → 延伸：{s.shortLabel}
                                </span>
                                <span className="li-badge cyan">{s.role}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Linked Private Notes */}
                  {notes.length > 0 && (
                    <div className="li-card">
                      <h3>关联私人笔记（{notes.length} 条）</h3>
                      <div className="li-rel-list">
                        {notes.map((n) => (
                          <Link
                            key={n.id}
                            href={`/knowledge/${encodeURIComponent(n.id)}?view=read&from=star-map`}
                            className="li-rel-item"
                          >
                            <div className="li-rel-top">
                              <span className="li-rel-target">📝 {n.title}</span>
                              <span className="li-badge gold">{n.roleLabel}</span>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}

          {/* 3. SELECTED LESSON */}
          {selected?.type === "lesson" &&
            (() => {
              const l = lessonById.get(selected.id);
              if (!l) return null;
              const parentCourse = courseById.get(l.courseId);
              const sb = statusBadge(lessonProgress[l.id] ?? 0);
              const lSig = signalsByLessonId.get(l.id);
              const notes = linkedNotesByLessonId.get(l.id) ?? [];
              const relLinks = data.links.filter(
                (k) => k.fromLessonId === l.id || k.toLessonId === l.id,
              );

              return (
                <>
                  <div className="li-card">
                    <h2>{l.title}</h2>
                    <div className="li-meta-row">
                      <span className={`li-badge ${sb.cls}`}>{sb.label}</span>
                      <span className="li-badge gold">
                        {l.courseShort} · L{l.index}
                      </span>
                      {lSig && lSig.blockerCount > 0 && (
                        <span className="li-badge rose">
                          卡点记忆 {lSig.blockerCount}
                        </span>
                      )}
                    </div>
                    {l.subtitle && <p className="li-desc">{l.subtitle}</p>}
                    <div className="li-cta-row">
                      <Link
                        href={`/learn/topics/${encodeURIComponent(l.id)}?from=star-map`}
                        className="li-cta"
                      >
                        打开正文与练习 →
                      </Link>
                      <button
                        type="button"
                        className="li-cta cyan"
                        onClick={() => canvasRef.current?.flyTo(l.u, l.v, 7.5)}
                      >
                        7.5× 希卡星盘
                      </button>
                    </div>
                    {parentCourse && (
                      <button
                        type="button"
                        className="li-rel-item"
                        style={{ marginTop: 8 }}
                        onClick={() => {
                          setSelected({ type: "course", id: parentCourse.id });
                          canvasRef.current?.flyTo(parentCourse.u, parentCourse.v, 4.5);
                        }}
                      >
                        <div className="li-rel-top">
                          <span className="li-rel-target">
                            ↑ 返回山峰：{parentCourse.title}
                          </span>
                        </div>
                      </button>
                    )}
                  </div>

                  {/* Real ## Textbook Sections */}
                  <div className="li-card">
                    <h3>教材小节星盘（{l.sections.length} 节）</h3>
                    <div className="li-rel-list">
                      {l.sections.map((sec, idx) => (
                        <button
                          key={sec.id}
                          type="button"
                          className="li-rel-item"
                          onClick={() =>
                            setSelected({
                              type: "section",
                              id: sec.id,
                              lessonId: l.id,
                              idx: idx + 1,
                            })
                          }
                        >
                          <div className="li-rel-top">
                            <span className="li-rel-target">
                              0{idx + 1} · {sec.title}
                            </span>
                            <span className="li-badge gold">正文</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Real Cross-Lesson Evidence Links */}
                  {relLinks.length > 0 && (
                    <div className="li-card">
                      <h3>跨课原文证据桥（{relLinks.length} 条）</h3>
                      <div className="li-rel-list">
                        {relLinks.slice(0, 8).map((lk) => {
                          const isOut = lk.fromLessonId === l.id;
                          const otherTitle = isOut
                            ? lk.toLessonTitle
                            : lk.fromLessonTitle;
                          const otherDomain = isOut
                            ? lk.toDomainName
                            : lk.fromDomainName;
                          return (
                            <button
                              key={lk.id}
                              type="button"
                              className="li-rel-item"
                              onClick={() =>
                                setSelected({ type: "microLink", id: lk.id })
                              }
                            >
                              <div className="li-rel-top">
                                <span className="li-rel-target">
                                  {isOut ? "→ " : "← "}
                                  {otherTitle}
                                </span>
                                <span
                                  className={`li-badge ${lk.kind === "application" ? "green" : "cyan"}`}
                                >
                                  {lk.kind === "application" ? "应用" : "对照"}
                                </span>
                              </div>
                              <div className="li-rel-sub">{otherDomain}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Linked Private Notes */}
                  {notes.length > 0 && (
                    <div className="li-card">
                      <h3>关联私人笔记（{notes.length} 条）</h3>
                      <div className="li-rel-list">
                        {notes.map((n) => (
                          <Link
                            key={n.id}
                            href={`/knowledge/${encodeURIComponent(n.id)}?view=read&from=star-map`}
                            className="li-rel-item"
                          >
                            <div className="li-rel-top">
                              <span className="li-rel-target">📝 {n.title}</span>
                              <span className="li-badge gold">{n.roleLabel}</span>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}

          {/* 4. SELECTED SECTION */}
          {selected?.type === "section" &&
            (() => {
              const l = lessonById.get(selected.lessonId);
              const sec = l?.sections[selected.idx - 1];
              if (!l || !sec) return null;
              return (
                <div className="li-card">
                  <div className="li-meta-row">
                    <span className="li-badge gold">
                      {l.courseShort} · 第 {selected.idx} 小节
                    </span>
                  </div>
                  <h2>{sec.title}</h2>
                  <div className="li-quote-box gold">
                    <div className="li-quote-label">教材核心段落摘录</div>
                    {sec.snippet}
                  </div>
                  <div className="li-cta-row">
                    <Link
                      href={`/learn/topics/${encodeURIComponent(l.id)}?from=star-map`}
                      className="li-cta"
                    >
                      阅读完整小节正文 →
                    </Link>
                    <button
                      type="button"
                      className="li-cta cyan"
                      onClick={() => setSelected({ type: "lesson", id: l.id })}
                    >
                      返回本课星盘
                    </button>
                  </div>
                </div>
              );
            })()}

          {/* 5. SELECTED EVIDENCE MICROLINK */}
          {selected?.type === "microLink" &&
            (() => {
              const lk = linkById.get(selected.id);
              if (!lk) return null;
              const fromInAi = lessonById.has(lk.fromLessonId);
              const toInAi = lessonById.has(lk.toLessonId);
              return (
                <div className="li-card">
                  <div className="li-meta-row">
                    <span
                      className={`li-badge ${lk.kind === "application" ? "green" : "cyan"}`}
                    >
                      {lk.kind === "application" ? "工程应用证据" : "原理对照证据"}
                    </span>
                    <span className="li-badge gold">
                      {lk.fromDomainName} ↔ {lk.toDomainName}
                    </span>
                  </div>
                  <h2>
                    {lk.fromLessonTitle} ↔ {lk.toLessonTitle}
                  </h2>

                  <div className="li-quote-box cyan">
                    <div className="li-quote-label">
                      出发侧 · {lk.fromCourseTitle}
                      {lk.fromSection ? ` / ${lk.fromSection}` : ""}
                    </div>
                    {lk.evidence.from}
                  </div>

                  <div className="li-quote-box green">
                    <div className="li-quote-label">
                      呼应侧 · {lk.toCourseTitle}
                      {lk.toSection ? ` / ${lk.toSection}` : ""}
                    </div>
                    {lk.evidence.to}
                  </div>

                  <div className="li-cta-row">
                    {fromInAi ? (
                      <button
                        type="button"
                        className="li-cta cyan"
                        onClick={() => {
                          const fl = lessonById.get(lk.fromLessonId)!;
                          setSelected({ type: "lesson", id: fl.id });
                          canvasRef.current?.flyTo(fl.u, fl.v, 7.5);
                        }}
                      >
                        定位出发课
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="li-cta cyan"
                        onClick={() => onSwitchToWorld(lk.fromDomainId)}
                      >
                        前往{lk.fromDomainName}
                      </button>
                    )}

                    {toInAi ? (
                      <button
                        type="button"
                        className="li-cta"
                        onClick={() => {
                          const tl = lessonById.get(lk.toLessonId)!;
                          setSelected({ type: "lesson", id: tl.id });
                          canvasRef.current?.flyTo(tl.u, tl.v, 7.5);
                        }}
                      >
                        定位呼应课
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="li-cta"
                        onClick={() => onSwitchToWorld(lk.toDomainId)}
                      >
                        前往{lk.toDomainName}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

          {/* 6. SELECTED NEIGHBORING DOMAIN PORT */}
          {selected?.type === "port" &&
            (() => {
              const pt = portById.get(selected.id);
              if (!pt) return null;
              return (
                <>
                  <div className="li-card">
                    <div className="li-meta-row">
                      <span className="li-badge cyan">四方跨岛港湾</span>
                      <span className="li-badge gold">
                        {pt.totalCount} 条真实原文桥
                      </span>
                    </div>
                    <h2>⚓ 航向「{pt.name}」</h2>
                    <p className="li-desc">
                      该港湾汇集了 AI 知识群岛与 <strong>{pt.name}</strong>{" "}
                      行省之间的真实教材双侧引文呼应。点击下方按钮即可无缝切入 11 省世界群岛并定位至该行省。
                    </p>
                    <button
                      type="button"
                      className="li-cta"
                      data-testid="li-port-sail-btn"
                      onClick={() => onSwitchToWorld(pt.domainId)}
                    >
                      ⚓ 跨海前往「{pt.name}」（世界群岛）→
                    </button>
                  </div>

                  <div className="li-card">
                    <h3>代表性跨岛原文呼应</h3>
                    <div className="li-rel-list">
                      {pt.samples.map((sp, i) => (
                        <div key={`${sp.aiLessonId}-${i}`} className="li-quote-box cyan">
                          <div className="li-quote-label">
                            {sp.aiLessonTitle} ↔ {sp.otherCourseTitle}
                          </div>
                          <div>{sp.evidence.from}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              );
            })()}
        </div>
      </aside>

      {toast && (
        <div className="li-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
      {errorBanner && (
        <div className="li-alert" role="alert">
          {errorBanner}
        </div>
      )}
    </section>
  );
}
