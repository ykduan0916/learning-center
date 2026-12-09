"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AiIslandData,
  IslandCourse,
  IslandDomainSummary,
} from "@/lib/star-map/living-island-data";
import type { UserWorldExplorationState } from "@/lib/star-map/exploration-store";
import type { KnowledgeGraph } from "@/lib/star-map/model";
import type { ProgressState } from "@/lib/star-map/expedition";
import { resolveSolarState } from "@/lib/star-map/solar-clock";
import {
  LivingIslandCanvas,
  type LivingIslandCanvasHandle,
} from "./living-island-canvas";
import type {
  IslandPersonalNote,
  IslandSelection,
  NodeSignals,
} from "./hud-painter";
import "./living-island.css";

type LinkedNote = NonNullable<KnowledgeGraph["nodes"][number]["linkedNotes"]>[number];

type Props = {
  data: AiIslandData;
  domains: IslandDomainSummary[];
  initialExploration: UserWorldExplorationState;
  publicGraph: KnowledgeGraph;
  personalGraph: KnowledgeGraph;
  userId: string;
  initialLayer: "public" | "personal";
  initialCourse?: string;
  initialFocus?: string;
};

const ROUTE_PRESETS = [
  { id: "multi-agent-orchestration-safety", sub: "多智能体编排与安全主线" },
  { id: "agent-memory-and-protocols", sub: "记忆、MCP 与 A2A 协议主线" },
  { id: "rag-evidence-reranking", sub: "检索增强与重排主线" },
  { id: "ai-evaluation", sub: "评测基准与校准主线" },
  { id: "llm-engineering", sub: "机器学习 → 深度学习 → 大模型工程" },
  { id: "mcp-and-llm-inference-systems", sub: "机器学习 → 深度学习 → 推理系统" },
] as const;

function statusBadge(st: ProgressState) {
  if (st === 2) return { label: "已掌握", cls: "green" };
  if (st === 1) return { label: "学习中", cls: "cyan" };
  return { label: "未开始", cls: "gold" };
}

function relationLabel(kind: string) {
  if (kind === "prerequisite") return { label: "先修", cls: "gold" };
  if (kind === "application") return { label: "应用", cls: "green" };
  return { label: "相关", cls: "cyan" };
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
  domains,
  initialExploration,
  publicGraph,
  personalGraph,
  userId,
  initialLayer,
  initialCourse,
  initialFocus,
}: Props) {
  const router = useRouter();
  const canvasRef = useRef<LivingIslandCanvasHandle>(null);

  const [layer, setLayer] = useState<"public" | "personal">(initialLayer);
  const [unlockedDomainIds, setUnlockedDomainIds] = useState<string[]>(
    initialExploration.unlockedDomainIds,
  );
  const [spawnDomainId, setSpawnDomainId] = useState<string | null>(
    initialExploration.spawnDomainId,
  );
  const [clockNow, setClockNow] = useState<Date | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [errorBanner, setErrorBanner] = useState("");
  const [toast, setToast] = useState("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 2600);
  }, []);

  // Silent, minute-accurate real local device clock for automatic day/night atmosphere
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const sync = () => {
      const now = new Date();
      setClockNow(now);
      const msUntilNextMinute =
        (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50;
      timer = setTimeout(sync, Math.max(500, msUntilNextMinute));
    };
    sync();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const solar = useMemo(
    () => resolveSolarState(clockNow ?? new Date(2026, 0, 1, 12, 0, 0), "auto"),
    [clockNow],
  );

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

  // Extract linked private notes & memory blocker signals from publicGraph
  const {
    signalsByLessonId,
    signalsByCourseId,
    linkedNotesByCourseId,
    linkedNotesByLessonId,
    noteLinkAnchorById,
  } = useMemo(() => {
    const sLesson = new Map<string, NodeSignals>();
    const sCourse = new Map<string, NodeSignals>();
    const nCourse = new Map<string, LinkedNote[]>();
    const nLesson = new Map<string, LinkedNote[]>();
    const anchorById = new Map<string, { courseId?: string; lessonId?: string }>();

    for (const n of publicGraph.nodes) {
      const noteCount = n.linkedNotes?.length ?? 0;
      const blockerCount = n.memory?.blockerCount ?? 0;
      if (n.kind === "course" && n.courseId) {
        sCourse.set(n.courseId, { noteCount, blockerCount });
        if (n.linkedNotes?.length) {
          nCourse.set(n.courseId, n.linkedNotes);
          for (const ln of n.linkedNotes) {
            if (!anchorById.has(ln.id)) anchorById.set(ln.id, { courseId: n.courseId });
          }
        }
      } else if (n.kind === "lesson" && n.publicLesson?.id) {
        sLesson.set(n.publicLesson.id, { noteCount, blockerCount });
        if (n.linkedNotes?.length) {
          nLesson.set(n.publicLesson.id, n.linkedNotes);
          for (const ln of n.linkedNotes) {
            anchorById.set(ln.id, {
              courseId: n.courseId,
              lessonId: n.publicLesson.id,
            });
          }
        }
      }
    }
    return {
      signalsByLessonId: sLesson,
      signalsByCourseId: sCourse,
      linkedNotesByCourseId: nCourse,
      linkedNotesByLessonId: nLesson,
      noteLinkAnchorById: anchorById,
    };
  }, [publicGraph.nodes]);

  // Project personal knowledge notes onto meaningful positions on the living island
  const personalNotes: IslandPersonalNote[] = useMemo(() => {
    const domainTitleById = new Map(
      personalGraph.domains.map((d) => [d.id, d.title]),
    );
    const bucketCount = new Map<string, number>();

    return personalGraph.nodes.map((node, idx) => {
      const domainTitle = domainTitleById.get(node.domainId) ?? "个人知识";
      const linked = noteLinkAnchorById.get(node.id);
      const linkedLesson = linked?.lessonId
        ? lessonById.get(linked.lessonId)
        : undefined;
      const linkedCourse = linked?.courseId
        ? courseById.get(linked.courseId)
        : undefined;

      let baseU = 0.43;
      let baseV = 0.46;
      let bucketKey = "center";

      if (linkedLesson) {
        baseU = linkedLesson.u;
        baseV = linkedLesson.v;
        bucketKey = `lesson:${linkedLesson.id}`;
      } else if (linkedCourse) {
        baseU = linkedCourse.u;
        baseV = linkedCourse.v;
        bucketKey = `course:${linkedCourse.id}`;
      } else {
        const matchedPort = data.ports.find(
          (p) =>
            domainTitle.includes(p.name.slice(0, 2)) ||
            p.name.includes(domainTitle.slice(0, 2)),
        );
        if (matchedPort) {
          baseU = matchedPort.pierU;
          baseV = matchedPort.pierV;
          bucketKey = `port:${matchedPort.domainId}`;
        }
      }

      const slot = bucketCount.get(bucketKey) ?? 0;
      bucketCount.set(bucketKey, slot + 1);
      const ang = (slot * 2.39996) + (idx * 0.41);
      const dist = bucketKey === "center" ? 0.045 + slot * 0.02 : 0.028 + slot * 0.014;
      const u = Math.max(0.11, Math.min(0.89, baseU + Math.cos(ang) * dist));
      const v = Math.max(0.14, Math.min(0.86, baseV + Math.sin(ang) * dist * 1.2));

      return {
        id: node.id,
        title: node.title,
        summary: node.summary,
        domainId: node.domainId,
        domainTitle,
        noteLength: node.noteLength,
        sourceCount: node.sourceCount,
        blockerCount: node.memory?.blockerCount ?? 0,
        linkedCourseId: linked?.courseId,
        linkedLessonId: linked?.lessonId,
        u,
        v,
      };
    });
  }, [
    personalGraph.domains,
    personalGraph.nodes,
    noteLinkAnchorById,
    lessonById,
    courseById,
    data.ports,
  ]);

  const personalNoteById = useMemo(
    () => new Map(personalNotes.map((n) => [n.id, n])),
    [personalNotes],
  );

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
          setErrorBanner("登录已失效，请重新登录以保存进度。");
          return null;
        }
        if (res.status === 403) {
          setErrorBanner("当前账号已切换，请刷新页面后继续。");
          return null;
        }
        if (!res.ok) return null;
        const saved = (await res.json()) as UserWorldExplorationState;
        setUnlockedDomainIds(saved.unlockedDomainIds);
        setSpawnDomainId(saved.spawnDomainId);
        return saved;
      } catch {
        setErrorBanner("进度同步暂时失败，本地浏览不受影响。");
        return null;
      }
    },
    [userId],
  );

  // Build dynamic learning route presets for the active domain (curated for AI, auto-derived terminal/deepest courses for all other 16 domains)
  const routePresets = useMemo(() => {
    if (data.domainId === "ai-agents") {
      return ROUTE_PRESETS.filter((p) => courseById.has(p.id));
    }
    const ranked = [...data.courses]
      .map((c) => ({
        course: c,
        chainLen: computeRouteChain(data.courses, c.id).length,
      }))
      .sort((a, b) => b.chainLen - a.chainLen || b.course.lessons.length - a.course.lessons.length)
      .slice(0, 6);
    return ranked.map(({ course, chainLen }) => ({
      id: course.id,
      sub: chainLen > 1 ? `共 ${chainLen} 门先修串联` : `${course.lessons.length} 节主线课程`,
    }));
  }, [data.domainId, data.courses, courseById]);

  const initialWindTarget =
    initialExploration.expeditionTargetCourseId &&
    courseById.has(initialExploration.expeditionTargetCourseId)
      ? initialExploration.expeditionTargetCourseId
      : routePresets[0]?.id ?? data.courses[0]?.id ?? "";

  const [windTargetCourseId, setWindTargetCourseId] =
    useState<string>(initialWindTarget);
  // Keep wind route reset cleanly when navigating to another domain island
  useEffect(() => {
    if (!courseById.has(windTargetCourseId)) {
      setWindTargetCourseId(routePresets[0]?.id ?? data.courses[0]?.id ?? "");
    }
  }, [courseById, windTargetCourseId, routePresets, data.courses]);

  const hasEastProgress = useMemo(
    () =>
      data.courses.some(
        (c) =>
          c.ridge === "east" &&
          (initialExploration.courseProgress[c.id] ?? 0) >= 1,
      ),
    [data.courses, initialExploration.courseProgress],
  );
  const [unlockedEast, setUnlockedEast] = useState<boolean>(
    () =>
      !data.hasEastFog ||
      unlockedDomainIds.includes(data.domainId) ||
      hasEastProgress,
  );
  useEffect(() => {
    setUnlockedEast(
      !data.hasEastFog ||
        unlockedDomainIds.includes(data.domainId) ||
        hasEastProgress,
    );
  }, [data.hasEastFog, data.domainId, unlockedDomainIds, hasEastProgress]);
  const [showRelations, setShowRelations] = useState<boolean>(true);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [selected, setSelected] = useState<IslandSelection>(null);

  useEffect(() => {
    if (unlockedDomainIds.includes("ai-agents")) {
      setUnlockedEast(true);
    }
  }, [unlockedDomainIds]);

  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    const handle = canvasRef.current;
    if (!handle) return;

    if (initialFocus && personalNoteById.has(initialFocus)) {
      const pn = personalNoteById.get(initialFocus)!;
      setLayer("personal");
      setSelected({ type: "personalNote", id: pn.id });
      handle.flyTo(pn.u, pn.v, 2.8);
      return;
    }
    if (initialCourse && courseById.has(initialCourse)) {
      const c = courseById.get(initialCourse)!;
      if (c.ridge === "east") setUnlockedEast(true);
      setSelected({ type: "course", id: c.id });
      handle.flyTo(c.u, c.v, 4.4);
      return;
    }
    if (initialFocus) {
      const cleanCourse = initialFocus.replace(/^course:/, "");
      if (courseById.has(cleanCourse)) {
        const c = courseById.get(cleanCourse)!;
        if (c.ridge === "east") setUnlockedEast(true);
        setSelected({ type: "course", id: c.id });
        handle.flyTo(c.u, c.v, 4.4);
        return;
      }
      const cleanLesson = initialFocus.replace(/^lesson:/, "");
      if (lessonById.has(cleanLesson)) {
        const l = lessonById.get(cleanLesson)!;
        if (l.ridge === "east") setUnlockedEast(true);
        setSelected({ type: "lesson", id: l.id });
        handle.flyTo(l.u, l.v, 7.2);
      }
    }
  }, [courseById, lessonById, personalNoteById, initialCourse, initialFocus]);

  const routeChain = useMemo(
    () => computeRouteChain(data.courses, windTargetCourseId),
    [data.courses, windTargetCourseId],
  );
  const routeSummary = useMemo(
    () => routeChain.map((c) => c.shortLabel).join(" → "),
    [routeChain],
  );

  const completedLessons = useMemo(
    () =>
      allLessons.filter(
        (l) => (initialExploration.lessonProgress[l.id] ?? 0) === 2,
      ).length,
    [allLessons, initialExploration.lessonProgress],
  );

  const studiedCourses = useMemo(
    () =>
      data.courses.filter(
        (c) =>
          (initialExploration.courseProgress[c.id] ?? 0) >= 1 ||
          (signalsByCourseId.get(c.id)?.noteCount ?? 0) > 0 ||
          (signalsByCourseId.get(c.id)?.blockerCount ?? 0) > 0,
      ),
    [data.courses, initialExploration.courseProgress, signalsByCourseId],
  );

  const westCourses = useMemo(
    () => data.courses.filter((c) => c.ridge === "west"),
    [data.courses],
  );
  const eastCourses = useMemo(
    () => data.courses.filter((c) => c.ridge === "east"),
    [data.courses],
  );

  const handleSwitchLayer = useCallback((next: "public" | "personal") => {
    setLayer(next);
    setSelected(null);
    canvasRef.current?.resetView();
    try {
      const url = new URL(window.location.href);
      if (next === "personal") {
        url.searchParams.set("layer", "personal");
      } else {
        url.searchParams.delete("layer");
      }
      window.history.replaceState(null, "", url.toString());
    } catch {
      // Ignore history API restrictions
    }
  }, []);

  const handleUnlockEast = useCallback(() => {
    setUnlockedEast(true);
    setUnlockedDomainIds((prev) =>
      prev.includes("ai-agents") ? prev : [...prev, "ai-agents"],
    );
    if (!spawnDomainId) setSpawnDomainId("ai-agents");
    canvasRef.current?.triggerEastUnlockAnim();
    const ml = courseById.get("machine-learning");
    if (ml) {
      canvasRef.current?.flyTo(ml.u, ml.v, 2.2);
      setSelected({ type: "course", id: ml.id });
    }
    showToast("已解锁东麓模型与底层课程");
    void patchExploration({
      unlockDomainId: "ai-agents",
      ...(spawnDomainId ? {} : { setSpawnDomainId: "ai-agents" }),
    });
  }, [courseById, spawnDomainId, patchExploration, showToast]);

  const handleSelectWindRoute = useCallback(
    (courseId: string) => {
      const c = courseById.get(courseId);
      if (!c) return;
      if (c.ridge === "east" && !unlockedEast) {
        setUnlockedEast(true);
        canvasRef.current?.triggerEastUnlockAnim();
        void patchExploration({
          unlockDomainId: "ai-agents",
          ...(spawnDomainId ? {} : { setSpawnDomainId: "ai-agents" }),
        });
      }
      setWindTargetCourseId(courseId);
      void patchExploration({ expeditionTargetCourseId: courseId });
      showToast(`已切换学习路线：${c.shortLabel}`);
    },
    [courseById, unlockedEast, spawnDomainId, patchExploration, showToast],
  );

  const handleSelectOnCanvas = useCallback((sel: IslandSelection) => {
    setSelected(sel);
    if (sel) {
      setDrawerOpen(true);
      setMobileDrawerOpen(true);
    }
  }, []);

  const handleSwitchDomain = useCallback(
    (nextDomainId: string) => {
      const qs = new URLSearchParams();
      if (nextDomainId !== "ai-agents") qs.set("domain", nextDomainId);
      if (layer === "personal") qs.set("layer", "personal");
      const q = qs.toString();
      router.push(q ? `/star-map?${q}` : "/star-map");
    },
    [layer, router],
  );

  const drawerEyebrow = !selected
    ? layer === "personal"
      ? `我的知识 · ${personalNotes.length} 条笔记`
      : `${data.domainTitle} · ${completedLessons}/${allLessons.length} 节`
    : selected.type === "course"
      ? `课程 · ${courseById.get(selected.id)?.shortLabel ?? ""}`
      : selected.type === "lesson"
        ? `${lessonById.get(selected.id)?.courseShort ?? ""} · 第 ${lessonById.get(selected.id)?.index ?? ""} 节`
        : selected.type === "concept"
          ? `核心概念 · ${lessonById.get(selected.lessonId)?.courseShort ?? ""}`
          : selected.type === "microLink"
            ? "知识关系详情"
            : selected.type === "personalNote"
              ? `我的笔记 · ${personalNoteById.get(selected.id)?.domainTitle ?? ""}`
              : "跨领域关联";

  return (
    <section
      className="li-shell"
      aria-label="知识地图"
      data-layer={layer}
      data-solar-phase={solar.phase}
      data-drawer-open={drawerOpen}
    >
      <LivingIslandCanvas
        ref={canvasRef}
        data={data}
        solar={solar}
        unlockedEast={unlockedEast}
        windTargetCourseId={windTargetCourseId}
        courseProgress={initialExploration.courseProgress}
        lessonProgress={initialExploration.lessonProgress}
        signalsByLessonId={signalsByLessonId}
        signalsByCourseId={signalsByCourseId}
        layer={layer}
        personalNotes={personalNotes}
        personalRelations={personalGraph.relations}
        showRelations={showRelations}
        drawerOpen={drawerOpen}
        selected={selected}
        reducedMotion={reducedMotion}
        onSelect={handleSelectOnCanvas}
        onUnlockEast={handleUnlockEast}
        onZoomChange={() => {}}
      />

      {/* Clean Unified Top Bar: `公共知识 | 我的知识` + Domain Selector + Active Route + Relation Toggle */}
      <div className="li-top-hud">
        <nav className="li-view-pill" aria-label="知识范围">
          <button
            type="button"
            className="li-view-tab"
            data-active={layer === "public"}
            aria-current={layer === "public" ? "page" : undefined}
            onClick={() => handleSwitchLayer("public")}
          >
            <span className="li-brand-dot" />
            <span>公共知识</span>
          </button>
          <button
            type="button"
            className="li-view-tab"
            data-active={layer === "personal"}
            aria-current={layer === "personal" ? "page" : undefined}
            onClick={() => handleSwitchLayer("personal")}
          >
            我的知识
          </button>
        </nav>

        <select
          className="li-domain-select"
          aria-label="切换知识领域"
          data-testid="li-domain-select"
          value={data.domainId}
          onChange={(e) => handleSwitchDomain(e.target.value)}
        >
          {domains.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title}（{d.courseCount}课）
            </option>
          ))}
        </select>

        {layer === "public" && (
          <button
            type="button"
            className="li-wind-pill"
            title="点击切换学习路线"
            onClick={() => {
              setSelected(null);
              setDrawerOpen(true);
              setMobileDrawerOpen(true);
            }}
          >
            <span>༄ 路线：</span>
            <strong data-testid="li-route-summary">{routeSummary}</strong>
          </button>
        )}

        <button
          type="button"
          className="li-toggle-btn"
          data-active={showRelations}
          aria-pressed={showRelations}
          onClick={() => setShowRelations((v) => !v)}
        >
          关系连线
        </button>
      </div>

      {/* Minimal Bottom-Left Relation Legend & Zoom Controls */}
      <div className="li-bottom-controls">
        {showRelations && (
          <div className="li-legend-pill" aria-label="关系图例">
            <span className="li-legend-gold">→ 先修</span>
            <span className="li-legend-green">→ 应用</span>
            <span className="li-legend-cyan">
              {layer === "personal" ? "— 相关" : "↔ 对照"}
            </span>
          </div>
        )}
        <div className="li-zoom-pill" aria-label="缩放控制">
          <button
            type="button"
            className="li-zbtn"
            aria-label="缩小地图"
            onClick={() => canvasRef.current?.zoomBy(0.72)}
          >
            −
          </button>
          <button
            type="button"
            className="li-zbtn"
            aria-label="放大地图"
            onClick={() => canvasRef.current?.zoomBy(1.38)}
          >
            +
          </button>
          <button
            type="button"
            className="li-zbtn li-zbtn-text"
            onClick={() => {
              setSelected(null);
              canvasRef.current?.resetView();
            }}
          >
            复位
          </button>
        </div>
      </div>

      {!drawerOpen && (
        <button
          type="button"
          className="li-reopen-btn"
          onClick={() => setDrawerOpen(true)}
        >
          {layer === "personal" ? "我的知识" : "课程与关系"}
        </button>
      )}

      <button
        type="button"
        className="li-mobile-toggle"
        onClick={() => setMobileDrawerOpen((o) => !o)}
      >
        {mobileDrawerOpen ? "收起面板" : layer === "personal" ? "我的知识" : "课程与关系"}
      </button>

      {/* Right Collapsible Panel */}
      {drawerOpen && (
        <aside
          className="li-drawer"
          data-mobile-open={mobileDrawerOpen}
          aria-label="知识详情面板"
        >
          <div className="li-drawer-head">
            <span className="li-drawer-eyebrow">{drawerEyebrow}</span>
            <div className="li-drawer-actions">
              {selected && (
                <button
                  type="button"
                  className="li-drawer-clear"
                  onClick={() => setSelected(null)}
                >
                  {layer === "personal" ? "全部笔记" : "全部课程"}
                </button>
              )}
              <button
                type="button"
                className="li-drawer-clear"
                onClick={() => {
                  setDrawerOpen(false);
                  setMobileDrawerOpen(false);
                }}
              >
                收起
              </button>
            </div>
          </div>

          <div className="li-drawer-body">
            {/* 1A. PERSONAL OVERVIEW (`我的知识` on the exact same hand-painted island) */}
            {!selected && layer === "personal" && (
              <>
                <div className="li-card">
                  <h3>我的知识笔记（{personalNotes.length}）</h3>
                  {personalNotes.length === 0 ? (
                    <p className="li-desc">
                      还没有记录私人知识点。学习过程中随时沉淀笔记，就会直接点亮在地图上并连出你的知识关系网。
                    </p>
                  ) : (
                    <div className="li-rel-list">
                      {personalNotes.map((pn) => {
                        const relCount = personalGraph.relations.filter(
                          (r) => r.fromId === pn.id || r.toId === pn.id,
                        ).length;
                        return (
                          <button
                            key={pn.id}
                            type="button"
                            className="li-rel-item"
                            onClick={() => {
                              setSelected({ type: "personalNote", id: pn.id });
                              canvasRef.current?.flyTo(pn.u, pn.v, 2.8);
                            }}
                          >
                            <div className="li-rel-top">
                              <span className="li-rel-target">{pn.title}</span>
                              <span className="li-badge cyan">
                                {pn.domainTitle}
                              </span>
                            </div>
                            <div className="li-rel-sub">
                              {relCount} 条关系
                              {pn.blockerCount > 0
                                ? ` · ${pn.blockerCount} 处卡点`
                                : ""}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <Link href="/knowledge" className="li-cta">
                    整理知识与关系 →
                  </Link>
                </div>

                <div className="li-card">
                  <h3>已点亮课程足迹（{studiedCourses.length}）</h3>
                  {studiedCourses.length === 0 ? (
                    <p className="li-desc">
                      暂未开始课程学习，可切回「公共知识」选择路线开始探索。
                    </p>
                  ) : (
                    <div className="li-rel-list">
                      {studiedCourses.map((c) => {
                        const sb = statusBadge(
                          initialExploration.courseProgress[c.id] ?? 0,
                        );
                        const cSig = signalsByCourseId.get(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            className="li-rel-item"
                            onClick={() => {
                              setSelected({ type: "course", id: c.id });
                              canvasRef.current?.flyTo(c.u, c.v, 4.2);
                            }}
                          >
                            <div className="li-rel-top">
                              <span className="li-rel-target">{c.shortLabel}</span>
                              <span className={`li-badge ${sb.cls}`}>{sb.label}</span>
                            </div>
                            <div className="li-rel-sub">
                              {cSig && cSig.noteCount > 0
                                ? `${cSig.noteCount} 条关联笔记`
                                : `${c.lessons.length} 节课`}
                              {cSig && cSig.blockerCount > 0
                                ? ` · ${cSig.blockerCount} 处卡点`
                                : ""}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* 1B. PUBLIC OVERVIEW (`公共知识`) */}
            {!selected && layer === "public" && (
              <>
                {data.hasEastFog && !unlockedEast && (
                  <div className="li-card">
                    <h3>模型与底层课程区</h3>
                    <p className="li-desc">
                      包含机器学习、深度学习、大模型工程与推理系统 4 门课程。
                    </p>
                    <button
                      type="button"
                      className="li-cta"
                      data-testid="li-sync-east-btn"
                      onClick={handleUnlockEast}
                    >
                      点亮「机器学习」解锁东麓课程
                    </button>
                  </div>
                )}

                <div className="li-card">
                  <h3>学习路线</h3>
                  <div className="li-rel-list">
                    {routePresets.map((preset) => {
                      const c = courseById.get(preset.id);
                      if (!c) return null;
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
                          <div className="li-rel-sub">{preset.sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {data.domainId === "ai-agents" ? (
                  <>
                    <div className="li-card">
                      <h3>应用与 Agent（{westCourses.length} 门）</h3>
                      <div className="li-rel-list">
                        {westCourses.map((c) => {
                          const sb = statusBadge(
                            initialExploration.courseProgress[c.id] ?? 0,
                          );
                          const relCount = data.courseRelations.filter(
                            (r) =>
                              r.fromCourseId === c.id || r.toCourseId === c.id,
                          ).length;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className="li-rel-item"
                              data-testid={`li-course-item-${c.id}`}
                              onClick={() => {
                                setSelected({ type: "course", id: c.id });
                                canvasRef.current?.flyTo(c.u, c.v, 4.2);
                              }}
                            >
                              <div className="li-rel-top">
                                <span className="li-rel-target">
                                  {c.shortLabel}
                                </span>
                                <span className={`li-badge ${sb.cls}`}>
                                  {sb.label}
                                </span>
                              </div>
                              <div className="li-rel-sub">
                                {c.lessons.length} 节课 · {relCount} 条课程关系
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {unlockedEast && (
                      <div className="li-card">
                        <h3>模型与底层（{eastCourses.length} 门）</h3>
                        <div className="li-rel-list">
                          {eastCourses.map((c) => {
                            const sb = statusBadge(
                              initialExploration.courseProgress[c.id] ?? 0,
                            );
                            const relCount = data.courseRelations.filter(
                              (r) =>
                                r.fromCourseId === c.id ||
                                r.toCourseId === c.id,
                            ).length;
                            return (
                              <button
                                key={c.id}
                                type="button"
                                className="li-rel-item"
                                data-testid={`li-course-item-${c.id}`}
                                onClick={() => {
                                  setSelected({ type: "course", id: c.id });
                                  canvasRef.current?.flyTo(c.u, c.v, 4.2);
                                }}
                              >
                                <div className="li-rel-top">
                                  <span className="li-rel-target">
                                    {c.shortLabel}
                                  </span>
                                  <span className={`li-badge ${sb.cls}`}>
                                    {sb.label}
                                  </span>
                                </div>
                                <div className="li-rel-sub">
                                  {c.lessons.length} 节课 · {relCount} 条课程关系
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="li-card">
                    <h3>
                      {data.domainTitle}（{data.courses.length} 门）
                    </h3>
                    <div className="li-rel-list">
                      {data.courses.map((c) => {
                        const sb = statusBadge(
                          initialExploration.courseProgress[c.id] ?? 0,
                        );
                        const relCount = data.courseRelations.filter(
                          (r) =>
                            r.fromCourseId === c.id || r.toCourseId === c.id,
                        ).length;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            className="li-rel-item"
                            data-testid={`li-course-item-${c.id}`}
                            onClick={() => {
                              setSelected({ type: "course", id: c.id });
                              canvasRef.current?.flyTo(c.u, c.v, 4.2);
                            }}
                          >
                            <div className="li-rel-top">
                              <span className="li-rel-target">
                                {c.shortLabel}
                              </span>
                              <span className={`li-badge ${sb.cls}`}>
                                {sb.label}
                              </span>
                            </div>
                            <div className="li-rel-sub">
                              {c.lessons.length} 节课 · {relCount} 条课程关系
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="li-card">
                  <h3>跨领域关联</h3>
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
                          <span className="li-rel-target">{pt.name}</span>
                          <span className="li-badge cyan">
                            {pt.totalCount} 条关系
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* 2. SELECTED PERSONAL NOTE */}
            {selected?.type === "personalNote" &&
              (() => {
                const pn = personalNoteById.get(selected.id);
                if (!pn) return null;
                const rels = personalGraph.relations.filter(
                  (r) => r.fromId === pn.id || r.toId === pn.id,
                );
                const linkedLesson = pn.linkedLessonId
                  ? lessonById.get(pn.linkedLessonId)
                  : undefined;
                const linkedCourse = pn.linkedCourseId
                  ? courseById.get(pn.linkedCourseId)
                  : undefined;

                return (
                  <>
                    <div className="li-card">
                      <div className="li-meta-row">
                        <span className="li-badge cyan">{pn.domainTitle}</span>
                        {pn.sourceCount > 0 && (
                          <span className="li-badge gold">
                            {pn.sourceCount} 条来源
                          </span>
                        )}
                        {pn.blockerCount > 0 && (
                          <span className="li-badge rose">
                            卡点 {pn.blockerCount}
                          </span>
                        )}
                      </div>
                      <h2>{pn.title}</h2>
                      {pn.summary && <p className="li-desc">{pn.summary}</p>}
                      <div className="li-cta-row">
                        <Link
                          href={`/knowledge/${encodeURIComponent(pn.id)}?view=read&from=star-map`}
                          className="li-cta"
                        >
                          阅读与编辑笔记 →
                        </Link>
                        {linkedLesson ? (
                          <button
                            type="button"
                            className="li-cta cyan"
                            onClick={() => {
                              setSelected({ type: "lesson", id: linkedLesson.id });
                              canvasRef.current?.flyTo(
                                linkedLesson.u,
                                linkedLesson.v,
                                7.2,
                              );
                            }}
                          >
                            查看对应课节
                          </button>
                        ) : linkedCourse ? (
                          <button
                            type="button"
                            className="li-cta cyan"
                            onClick={() => {
                              setSelected({ type: "course", id: linkedCourse.id });
                              canvasRef.current?.flyTo(
                                linkedCourse.u,
                                linkedCourse.v,
                                4.2,
                              );
                            }}
                          >
                            查看对应课程
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="li-card">
                      <h3>个人知识关系（{rels.length}）</h3>
                      {rels.length === 0 ? (
                        <p className="li-desc">
                          该笔记尚未登记与其他个人笔记的关系，可前往笔记页建立「先修 / 应用 / 相关」连接。
                        </p>
                      ) : (
                        <div className="li-rel-list">
                          {rels.map((r) => {
                            const isOut = r.fromId === pn.id;
                            const other = personalNoteById.get(
                              isOut ? r.toId : r.fromId,
                            );
                            if (!other) return null;
                            const rl = relationLabel(r.kind);
                            return (
                              <button
                                key={r.id}
                                type="button"
                                className="li-rel-item"
                                onClick={() => {
                                  setSelected({
                                    type: "personalNote",
                                    id: other.id,
                                  });
                                  canvasRef.current?.flyTo(other.u, other.v, 2.8);
                                }}
                              >
                                <div className="li-rel-top">
                                  <span className="li-rel-target">
                                    {isOut ? "→ " : "← "}
                                    {other.title}
                                  </span>
                                  <span className={`li-badge ${rl.cls}`}>
                                    {rl.label}
                                  </span>
                                </div>
                                {r.reason && (
                                  <div className="li-rel-sub">{r.reason}</div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}

            {/* 3. SELECTED COURSE */}
            {selected?.type === "course" &&
              (() => {
                const c = courseById.get(selected.id);
                if (!c) return null;
                const sb = statusBadge(
                  initialExploration.courseProgress[c.id] ?? 0,
                );
                const sig = signalsByCourseId.get(c.id);
                const notes = linkedNotesByCourseId.get(c.id) ?? [];
                const crossLinks = data.links.filter(
                  (lk) =>
                    (lk.fromCourseId === c.id || lk.toCourseId === c.id) &&
                    lk.fromCourseId !== lk.toCourseId,
                );

                return (
                  <>
                    <div className="li-card">
                      <h2>{c.title}</h2>
                      <div className="li-meta-row">
                        <span className={`li-badge ${sb.cls}`}>{sb.label}</span>
                        <span className="li-badge gold">{c.lessons.length} 节课</span>
                        {c.labTitle && (
                          <span className="li-badge cyan">{c.labTitle}</span>
                        )}
                        {sig && sig.blockerCount > 0 && (
                          <span className="li-badge rose">
                            卡点 {sig.blockerCount}
                          </span>
                        )}
                      </div>
                      {c.question && <p className="li-desc">{c.question}</p>}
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
                          设为学习路线
                        </button>
                      </div>
                    </div>

                    <div className="li-card">
                      <h3>包含课节（{c.lessons.length} 节）</h3>
                      <div className="li-rel-list">
                        {c.lessons.map((l) => {
                          const lsb = statusBadge(
                            initialExploration.lessonProgress[l.id] ?? 0,
                          );
                          const lSig = signalsByLessonId.get(l.id);
                          return (
                            <button
                              key={l.id}
                              type="button"
                              className="li-rel-item"
                              onClick={() => {
                                setSelected({ type: "lesson", id: l.id });
                                canvasRef.current?.flyTo(l.u, l.v, 7.2);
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
                                概念：{l.concepts.slice(0, 3).join("、")}
                                {lSig && lSig.noteCount > 0
                                  ? ` · ${lSig.noteCount} 条笔记`
                                  : ""}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {(c.prereqs.length > 0 ||
                      c.successors.length > 0 ||
                      crossLinks.length > 0) && (
                      <div className="li-card">
                        <h3>知识关系</h3>
                        <div className="li-rel-list">
                          {c.prereqs.map((pid) => {
                            const p = courseById.get(pid);
                            if (!p) return null;
                            return (
                              <button
                                key={`pre-${pid}`}
                                type="button"
                                className="li-rel-item"
                                onClick={() => {
                                  setSelected({ type: "course", id: p.id });
                                  canvasRef.current?.flyTo(p.u, p.v, 4.2);
                                }}
                              >
                                <div className="li-rel-top">
                                  <span className="li-rel-target">
                                    ← {p.shortLabel}
                                  </span>
                                  <span className="li-badge gold">先修</span>
                                </div>
                              </button>
                            );
                          })}
                          {c.successors.map((sid) => {
                            const s = courseById.get(sid);
                            if (!s) return null;
                            return (
                              <button
                                key={`suc-${sid}`}
                                type="button"
                                className="li-rel-item"
                                onClick={() => {
                                  setSelected({ type: "course", id: s.id });
                                  canvasRef.current?.flyTo(s.u, s.v, 4.2);
                                }}
                              >
                                <div className="li-rel-top">
                                  <span className="li-rel-target">
                                    → {s.shortLabel}
                                  </span>
                                  <span className="li-badge gold">后续</span>
                                </div>
                              </button>
                            );
                          })}
                          {crossLinks.slice(0, 8).map((lk) => {
                            const isOut = lk.fromCourseId === c.id;
                            const otherCourseName = isOut
                              ? lk.toCourseTitle
                              : lk.fromCourseTitle;
                            const otherLessonTitle = isOut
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
                                    {otherCourseName}
                                  </span>
                                  <span
                                    className={`li-badge ${lk.kind === "application" ? "green" : "cyan"}`}
                                  >
                                    {lk.kind === "application" ? "应用" : "对照"}
                                  </span>
                                </div>
                                <div className="li-rel-sub">
                                  {otherDomain} · {otherLessonTitle}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {notes.length > 0 && (
                      <div className="li-card">
                        <h3>关联笔记（{notes.length}）</h3>
                        <div className="li-rel-list">
                          {notes.map((n) => (
                            <Link
                              key={n.id}
                              href={`/knowledge/${encodeURIComponent(n.id)}?view=read&from=star-map`}
                              className="li-rel-item"
                            >
                              <div className="li-rel-top">
                                <span className="li-rel-target">{n.title}</span>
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

            {/* 4. SELECTED LESSON */}
            {selected?.type === "lesson" &&
              (() => {
                const l = lessonById.get(selected.id);
                if (!l) return null;
                const parentCourse = courseById.get(l.courseId);
                const sb = statusBadge(
                  initialExploration.lessonProgress[l.id] ?? 0,
                );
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
                          所属课程：{l.courseShort} · L{l.index}
                        </span>
                        {lSig && lSig.blockerCount > 0 && (
                          <span className="li-badge rose">
                            卡点 {lSig.blockerCount}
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
                        {parentCourse && (
                          <button
                            type="button"
                            className="li-cta cyan"
                            onClick={() => {
                              setSelected({ type: "course", id: parentCourse.id });
                              canvasRef.current?.flyTo(
                                parentCourse.u,
                                parentCourse.v,
                                4.2,
                              );
                            }}
                          >
                            所属课程
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="li-card">
                      <h3>核心知识概念（{l.conceptNodes.length}）</h3>
                      <div className="li-chip-wrap">
                        {l.conceptNodes.map((cn) => (
                          <button
                            key={cn.id}
                            type="button"
                            className="li-concept-chip"
                            onClick={() =>
                              setSelected({
                                type: "concept",
                                id: cn.id,
                                lessonId: l.id,
                              })
                            }
                          >
                            {cn.title}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="li-card">
                      <h3>关联课程与课节（{relLinks.length}）</h3>
                      {relLinks.length === 0 ? (
                        <p className="li-desc">
                          属于「{parentCourse?.title ?? l.courseShort}」第 {l.index} 节，可点击上方「所属课程」查看完整先修链。
                        </p>
                      ) : (
                        <div className="li-rel-list">
                          {relLinks.map((lk) => {
                            const isOut = lk.fromLessonId === l.id;
                            const otherCourse = isOut
                              ? lk.toCourseTitle
                              : lk.fromCourseTitle;
                            const otherLesson = isOut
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
                                    {otherLesson}
                                  </span>
                                  <span
                                    className={`li-badge ${lk.kind === "application" ? "green" : "cyan"}`}
                                  >
                                    {lk.kind === "application" ? "应用" : "对照"}
                                  </span>
                                </div>
                                <div className="li-rel-sub">
                                  {otherDomain} · {otherCourse}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {notes.length > 0 && (
                      <div className="li-card">
                        <h3>关联笔记（{notes.length}）</h3>
                        <div className="li-rel-list">
                          {notes.map((n) => (
                            <Link
                              key={n.id}
                              href={`/knowledge/${encodeURIComponent(n.id)}?view=read&from=star-map`}
                              className="li-rel-item"
                            >
                              <div className="li-rel-top">
                                <span className="li-rel-target">{n.title}</span>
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

            {/* 5. SELECTED REAL CONCEPT */}
            {selected?.type === "concept" &&
              (() => {
                const l = lessonById.get(selected.lessonId);
                const cn = l?.conceptNodes.find((x) => x.id === selected.id);
                const parentCourse = l ? courseById.get(l.courseId) : undefined;
                if (!l || !cn) return null;
                return (
                  <div className="li-card">
                    <div className="li-meta-row">
                      <span className="li-badge gold">
                        所属课程：{parentCourse?.shortLabel ?? l.courseShort}
                      </span>
                      <span className="li-badge cyan">第 {l.index} 节</span>
                    </div>
                    <h2>{cn.title}</h2>
                    <p className="li-desc">所在课节：{l.title}</p>
                    <div className="li-quote-box gold">
                      <div className="li-quote-label">{cn.chapterTitle}</div>
                      {cn.snippet}
                    </div>
                    <div className="li-cta-row">
                      <Link
                        href={`/learn/topics/${encodeURIComponent(l.id)}?from=star-map${cn.anchor ? `#${encodeURIComponent(cn.anchor)}` : ""}`}
                        className="li-cta"
                      >
                        阅读正文讲解 →
                      </Link>
                      <button
                        type="button"
                        className="li-cta cyan"
                        onClick={() => setSelected({ type: "lesson", id: l.id })}
                      >
                        返回本节
                      </button>
                    </div>
                  </div>
                );
              })()}

            {/* 6. SELECTED KNOWLEDGE RELATIONSHIP */}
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
                        {lk.kind === "application" ? "应用关系" : "对照关系"}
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
                        {lk.fromCourseTitle}
                        {lk.fromSection ? ` · ${lk.fromSection}` : ""}
                      </div>
                      {lk.evidence.from}
                    </div>

                    <div className="li-quote-box green">
                      <div className="li-quote-label">
                        {lk.toCourseTitle}
                        {lk.toSection ? ` · ${lk.toSection}` : ""}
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
                            canvasRef.current?.flyTo(fl.u, fl.v, 7.2);
                          }}
                        >
                          查看出发课
                        </button>
                      ) : (
                        <Link
                          href={`/learn/topics/${encodeURIComponent(lk.fromLessonId)}?from=star-map`}
                          className="li-cta cyan"
                        >
                          打开{lk.fromCourseTitle}
                        </Link>
                      )}

                      {toInAi ? (
                        <button
                          type="button"
                          className="li-cta"
                          onClick={() => {
                            const tl = lessonById.get(lk.toLessonId)!;
                            setSelected({ type: "lesson", id: tl.id });
                            canvasRef.current?.flyTo(tl.u, tl.v, 7.2);
                          }}
                        >
                          查看目标课
                        </button>
                      ) : (
                        <Link
                          href={`/learn/topics/${encodeURIComponent(lk.toLessonId)}?from=star-map`}
                          className="li-cta"
                        >
                          打开{lk.toCourseTitle}
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })()}

            {/* 7. SELECTED CROSS-DOMAIN PORT */}
            {selected?.type === "port" &&
              (() => {
                const pt = portById.get(selected.id);
                if (!pt) return null;
                return (
                  <>
                    <div className="li-card">
                      <div className="li-meta-row">
                        <span className="li-badge cyan">跨领域知识关系</span>
                        <span className="li-badge gold">
                          {pt.totalCount} 条关联
                        </span>
                      </div>
                      <h2>{pt.name}</h2>
                      <button
                        type="button"
                        className="li-cta"
                        data-testid="li-port-sail-btn"
                        onClick={() => handleSwitchDomain(pt.domainId)}
                      >
                        登岛探索「{pt.name}」地图 →
                      </button>
                    </div>

                    <div className="li-card">
                      <h3>典型跨领域课节关联</h3>
                      <div className="li-rel-list">
                        {pt.samples.map((sp, i) => (
                          <Link
                            key={`${sp.aiLessonId}-${i}`}
                            href={`/learn/topics/${encodeURIComponent(sp.otherLessonId)}?from=star-map`}
                            className="li-rel-item"
                          >
                            <div className="li-rel-top">
                              <span className="li-rel-target">
                                {sp.aiLessonTitle} ↔ {sp.otherCourseTitle}
                              </span>
                            </div>
                            <div className="li-rel-sub">
                              {sp.evidence.from.slice(0, 68)}
                              {sp.evidence.from.length > 68 ? "…" : ""}
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  </>
                );
              })()}
          </div>
        </aside>
      )}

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
