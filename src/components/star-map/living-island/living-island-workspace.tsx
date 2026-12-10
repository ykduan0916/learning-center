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
import {
  evaluateDomainFog,
  type FogZoneId,
} from "@/lib/star-map/fog-rules";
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
type SheetMode = "inspect" | "atlas" | null;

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
  const sheetBodyRef = useRef<HTMLDivElement>(null);

  const [layer, setLayer] = useState<"public" | "personal">(initialLayer);
  const [spawnDomainId, setSpawnDomainId] = useState<string | null>(
    initialExploration.spawnDomainId,
  );
  const [unlockedFogTokens, setUnlockedFogTokens] = useState<string[]>(
    () => initialExploration.unlockedFogTokens,
  );
  useEffect(() => {
    setUnlockedFogTokens(initialExploration.unlockedFogTokens);
  }, [initialExploration.unlockedFogTokens]);
  const [clockNow, setClockNow] = useState<Date | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [errorBanner, setErrorBanner] = useState("");
  const [toast, setToast] = useState("");
  const [atlasQuery, setAtlasQuery] = useState("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 2600);
  }, []);

  // Silent, minute-accurate real local clock for automatic solar atmosphere (Dawn / Day / Dusk / Night)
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

  // Linked private notes & memory blocker signals from publicGraph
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

  // Project personal knowledge notes onto verified sunlit dry-land clearings
  const personalNotes: IslandPersonalNote[] = useMemo(() => {
    const domainTitleById = new Map(
      personalGraph.domains.map((d) => [d.id, d.title]),
    );
    const bucketCount = new Map<string, number>();
    // Curated dry-land sunlit meadow clearings for unlinked personal notes (zero water/river overlap)
    const CLEARINGS: readonly [number, number][] = [
      [0.278, 0.548],
      [0.348, 0.468],
      [0.215, 0.495],
      [0.365, 0.688],
      [0.372, 0.275],
      [0.295, 0.375],
      [0.425, 0.562],
      [0.685, 0.425],
      [0.735, 0.625],
      [0.605, 0.255],
    ];
    let unlinkedIdx = 0;

    return personalGraph.nodes.map((node) => {
      const domainTitle = domainTitleById.get(node.domainId) ?? "个人知识";
      const linked = noteLinkAnchorById.get(node.id);
      const linkedLesson = linked?.lessonId
        ? lessonById.get(linked.lessonId)
        : undefined;
      const linkedCourse = linked?.courseId
        ? courseById.get(linked.courseId)
        : undefined;

      let u: number;
      let v: number;

      if (linkedLesson || linkedCourse) {
        const anchorU = linkedLesson ? linkedLesson.u : linkedCourse!.u;
        const anchorV = linkedLesson ? linkedLesson.v : linkedCourse!.v;
        const bucketKey = linkedLesson
          ? `lesson:${linkedLesson.id}`
          : `course:${linkedCourse!.id}`;
        const slot = bucketCount.get(bucketKey) ?? 0;
        bucketCount.set(bucketKey, slot + 1);
        // Gentle orderly arc beside linked landmark (kept inland)
        const side = anchorU < 0.48 ? -1 : 1;
        const stepAngles = [-0.6, 0.6, -1.2, 1.2, -1.8, 1.8];
        const ang = stepAngles[slot % stepAngles.length]! + Math.floor(slot / 6) * 0.35;
        const dist = 0.026 + Math.floor(slot / 6) * 0.015;
        u = Math.max(0.15, Math.min(0.84, anchorU + Math.cos(ang) * dist * side));
        v = Math.max(0.16, Math.min(0.80, anchorV + Math.sin(ang) * dist * 1.15));
      } else {
        const matchedPort = data.ports.find(
          (p) =>
            domainTitle.includes(p.name.slice(0, 2)) ||
            p.name.includes(domainTitle.slice(0, 2)),
        );
        if (matchedPort) {
          const bucketKey = `port:${matchedPort.domainId}`;
          const slot = bucketCount.get(bucketKey) ?? 0;
          bucketCount.set(bucketKey, slot + 1);
          const inwardU = matchedPort.pierU < 0.5 ? 0.025 : -0.025;
          u = Math.max(0.15, Math.min(0.84, matchedPort.pierU + inwardU + (slot % 3) * 0.018));
          v = Math.max(0.16, Math.min(0.80, matchedPort.pierV - 0.015 - Math.floor(slot / 3) * 0.028));
        } else {
          const [cu, cv] = CLEARINGS[unlinkedIdx % CLEARINGS.length]!;
          const ring = Math.floor(unlinkedIdx / CLEARINGS.length);
          unlinkedIdx += 1;
          u = Math.max(0.15, Math.min(0.84, cu + ring * 0.022));
          v = Math.max(0.16, Math.min(0.80, cv - ring * 0.018));
        }
      }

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
          const errBody = (await res.json().catch(() => null)) as
            | { code?: string; message?: string }
            | null;
          if (
            errBody?.code === "FOG_ZONE_LOCKED" ||
            errBody?.code === "EAST_RIDGE_LOCKED"
          ) {
            showToast(errBody.message ?? "尚未满足该迷雾区域的解锁条件。");
            return null;
          }
          setErrorBanner("当前账号已切换，请刷新页面后继续。");
          return null;
        }
        if (!res.ok) return null;
        const saved = (await res.json()) as UserWorldExplorationState;
        setSpawnDomainId(saved.spawnDomainId);
        setUnlockedFogTokens(saved.unlockedFogTokens);
        return saved;
      } catch {
        setErrorBanner("进度同步暂时失败，本地浏览不受影响。");
        return null;
      }
    },
    [showToast, userId],
  );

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
  useEffect(() => {
    if (!courseById.has(windTargetCourseId)) {
      setWindTargetCourseId(routePresets[0]?.id ?? data.courses[0]?.id ?? "");
    }
  }, [courseById, windTargetCourseId, routePresets, data.courses]);

  const fogEval = useMemo(
    () =>
      evaluateDomainFog({
        domainId: data.domainId,
        lessonProgress: initialExploration.lessonProgress,
        courseProgress: initialExploration.courseProgress,
        persistedTokens: unlockedFogTokens,
      }),
    [
      data.domainId,
      initialExploration.lessonProgress,
      initialExploration.courseProgress,
      unlockedFogTokens,
    ],
  );
  const unlockedZoneSet = useMemo(
    () => new Set<FogZoneId>(fogEval.unlockedZones),
    [fogEval.unlockedZones],
  );
  const lockedZoneIds = useMemo(
    () => ([1, 2, 3] as const).filter((z) => !fogEval.zones[z].unlocked),
    [fogEval.zones],
  );

  // Exploration defaults: 100% fullscreen clean map (sheetMode = null) & zero-line mode (graphFocus = false)!
  const [graphFocus, setGraphFocus] = useState<boolean>(false);
  const [sheetMode, setSheetMode] = useState<SheetMode>(null);
  const [selected, setSelected] = useState<IslandSelection>(null);

  // Latch last rendered sheet content so closing animation smoothly glides out with content intact
  const [latchedMode, setLatchedMode] = useState<"inspect" | "atlas">("atlas");
  const [latchedSelected, setLatchedSelected] = useState<IslandSelection>(null);

  useEffect(() => {
    if (sheetMode) setLatchedMode(sheetMode);
  }, [sheetMode]);

  useEffect(() => {
    if (selected) setLatchedSelected(selected);
  }, [selected]);

  // Esc key smoothly dismisses slide-out sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSheetMode(null);
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
      setSheetMode("inspect");
      handle.flyTo(pn.u, pn.v, 2.8);
      return;
    }
    if (initialCourse && courseById.has(initialCourse)) {
      const c = courseById.get(initialCourse)!;
      if (!unlockedZoneSet.has(c.fogZone)) {
        const zInfo = fogEval.zones[c.fogZone as 1 | 2 | 3];
        const tower = courseById.get(zInfo.towerCourseId) ?? c;
        setSelected({ type: "course", id: tower.id });
        setSheetMode("inspect");
        handle.flyTo(tower.u, tower.v, 1.45);
        return;
      }
      setSelected({ type: "course", id: c.id });
      setSheetMode("inspect");
      handle.flyTo(c.u, c.v, 4.4);
      return;
    }
    if (initialFocus) {
      const cleanCourse = initialFocus.replace(/^course:/, "");
      if (courseById.has(cleanCourse)) {
        const c = courseById.get(cleanCourse)!;
        if (!unlockedZoneSet.has(c.fogZone)) {
          const zInfo = fogEval.zones[c.fogZone as 1 | 2 | 3];
          const tower = courseById.get(zInfo.towerCourseId) ?? c;
          setSelected({ type: "course", id: tower.id });
          setSheetMode("inspect");
          handle.flyTo(tower.u, tower.v, 1.45);
          return;
        }
        setSelected({ type: "course", id: c.id });
        setSheetMode("inspect");
        handle.flyTo(c.u, c.v, 4.4);
        return;
      }
      const cleanLesson = initialFocus.replace(/^lesson:/, "");
      if (lessonById.has(cleanLesson)) {
        const l = lessonById.get(cleanLesson)!;
        if (!unlockedZoneSet.has(l.fogZone)) {
          const zInfo = fogEval.zones[l.fogZone as 1 | 2 | 3];
          const tower = courseById.get(zInfo.towerCourseId);
          if (tower) {
            setSelected({ type: "course", id: tower.id });
            setSheetMode("inspect");
            handle.flyTo(tower.u, tower.v, 1.45);
          }
          return;
        }
        setSelected({ type: "lesson", id: l.id });
        setSheetMode("inspect");
        handle.flyTo(l.conceptCenterU, l.conceptCenterV, 6.5);
      }
    }
  }, [
    courseById,
    lessonById,
    personalNoteById,
    initialCourse,
    initialFocus,
    fogEval.zones,
    unlockedZoneSet,
  ]);

  const routeChain = useMemo(
    () => computeRouteChain(data.courses, windTargetCourseId),
    [data.courses, windTargetCourseId],
  );
  const activeRouteObjectiveId = useMemo(
    () =>
      routeChain.find(
        (c) => (initialExploration.courseProgress[c.id] ?? 0) < 2,
      )?.id ?? routeChain[0]?.id ?? null,
    [routeChain, initialExploration.courseProgress],
  );

  const completedLessons = useMemo(
    () =>
      allLessons.filter(
        (l) => (initialExploration.lessonProgress[l.id] ?? 0) === 2,
      ).length,
    [allLessons, initialExploration.lessonProgress],
  );
  const explorePct = Math.round(
    (completedLessons / Math.max(1, allLessons.length)) * 100,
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

  const filteredDomains = useMemo(() => {
    const q = atlasQuery.trim().toLowerCase();
    if (!q) return domains;
    return domains.filter(
      (d) =>
        d.title.toLowerCase().includes(q) || d.id.toLowerCase().includes(q),
    );
  }, [domains, atlasQuery]);

  const handleSwitchLayer = useCallback((next: "public" | "personal") => {
    setLayer(next);
    setSelected(null);
    setSheetMode(null);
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

  const handleActivateFogZone = useCallback(
    async (zone: 1 | 2 | 3) => {
      const zInfo = fogEval.zones[zone];
      const towerCourse = courseById.get(zInfo.towerCourseId);
      // Strict real unlock gate: NEVER disperse fog unless learner genuinely mastered required lessons!
      if (!zInfo.eligible) {
        if (towerCourse) {
          setSelected({ type: "course", id: towerCourse.id });
          setSheetMode("inspect");
          canvasRef.current?.flyTo(towerCourse.u, towerCourse.v, 1.45);
        }
        showToast(`「${zInfo.title}」云海封印中：需${zInfo.requirementText}`);
        return;
      }

      const saved = await patchExploration({
        unlockFogZone: { domainId: data.domainId, zone },
        ...(spawnDomainId ? {} : { setSpawnDomainId: data.domainId }),
      });
      if (!saved) {
        return;
      }

      canvasRef.current?.triggerZoneUnlockAnim(zone);
      if (towerCourse) {
        canvasRef.current?.flyTo(towerCourse.u, towerCourse.v, 2.05);
        setSelected({ type: "course", id: towerCourse.id });
        setSheetMode("inspect");
      }
      showToast(`已驱散「${zInfo.title}」云海，新路线与聚落已显影！`);
    },
    [
      courseById,
      data.domainId,
      fogEval.zones,
      patchExploration,
      showToast,
      spawnDomainId,
    ],
  );

  const handleSelectWindRoute = useCallback(
    (courseId: string) => {
      const c = courseById.get(courseId);
      if (!c) return;
      if (!unlockedZoneSet.has(c.fogZone)) {
        const z = c.fogZone as 1 | 2 | 3;
        const zInfo = fogEval.zones[z];
        if (!zInfo.eligible) {
          const tower = courseById.get(zInfo.towerCourseId) ?? c;
          setSelected({ type: "course", id: tower.id });
          setSheetMode("inspect");
          canvasRef.current?.flyTo(tower.u, tower.v, 1.45);
          showToast(
            `「${c.shortLabel}」位于未解锁迷雾区：需${zInfo.requirementText}`,
          );
          return;
        }
        void handleActivateFogZone(z);
      }
      setWindTargetCourseId(courseId);
      setSheetMode(null);
      void patchExploration({ expeditionTargetCourseId: courseId });
      showToast(`引导之风已指向「${c.shortLabel}」`);
    },
    [
      courseById,
      fogEval.zones,
      handleActivateFogZone,
      patchExploration,
      showToast,
      unlockedZoneSet,
    ],
  );

  const handleSelectOnCanvas = useCallback((sel: IslandSelection) => {
    setSelected(sel);
    setSheetMode(sel ? "inspect" : null);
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

  const activeMode = sheetMode ?? latchedMode;
  const activeSel = selected ?? latchedSelected;
  const contentKey =
    activeMode === "atlas"
      ? `atlas:${layer}:${data.domainId}`
      : activeSel
        ? `${activeSel.type}:${activeSel.id}`
        : "empty";

  useEffect(() => {
    if (sheetBodyRef.current) {
      sheetBodyRef.current.scrollTop = 0;
    }
  }, [contentKey]);

  const sheetEyebrow =
    activeMode === "atlas"
      ? layer === "personal"
        ? `我的知识 · ${personalNotes.length} 条笔记`
        : "区域图集与学习路线"
      : !activeSel
        ? data.domainTitle
        : activeSel.type === "course"
          ? `${data.domainTitle} · 课程`
          : activeSel.type === "lesson"
            ? `${lessonById.get(activeSel.id)?.courseShort ?? ""} · 第 ${lessonById.get(activeSel.id)?.index ?? ""} 节`
            : activeSel.type === "concept"
              ? `核心概念 · ${lessonById.get(activeSel.lessonId)?.courseShort ?? ""}`
              : activeSel.type === "microLink"
                ? "知识关系详情"
                : activeSel.type === "personalNote"
                  ? `我的知识 · ${personalNoteById.get(activeSel.id)?.domainTitle ?? ""}`
                  : "跨领域港湾";

  return (
    <section
      className="li-shell"
      aria-label="知识地图"
      data-layer={layer}
      data-solar-phase={solar.phase}
      data-drawer-open={Boolean(sheetMode)}
      data-graph-focus={graphFocus}
    >
      <LivingIslandCanvas
        ref={canvasRef}
        data={data}
        solar={solar}
        fogEval={fogEval}
        windTargetCourseId={windTargetCourseId}
        courseProgress={initialExploration.courseProgress}
        lessonProgress={initialExploration.lessonProgress}
        signalsByLessonId={signalsByLessonId}
        signalsByCourseId={signalsByCourseId}
        layer={layer}
        personalNotes={personalNotes}
        personalRelations={personalGraph.relations}
        showRelations={graphFocus}
        drawerOpen={Boolean(sheetMode)}
        selected={selected}
        reducedMotion={reducedMotion}
        onSelect={handleSelectOnCanvas}
        onActivateFogZone={handleActivateFogZone}
        onZoomChange={() => {}}
      />

      {/* Soft Top-Left Corner Feather (guarantees bare serif legibility over snow peaks) */}
      <div className="li-tl-vignette" aria-hidden="true" />

      {/* Top-Left Whisper-Quiet Cartographic HUD */}
      <div className="li-tl-hud">
        <nav className="li-layer-switch" aria-label="知识范围">
          <button
            type="button"
            className="li-layer-btn"
            data-active={layer === "public"}
            aria-current={layer === "public" ? "page" : undefined}
            onClick={() => handleSwitchLayer("public")}
          >
            公共知识
          </button>
          <button
            type="button"
            className="li-layer-btn"
            data-active={layer === "personal"}
            aria-current={layer === "personal" ? "page" : undefined}
            onClick={() => handleSwitchLayer("personal")}
          >
            我的知识
          </button>
        </nav>

        <div className="li-region-stamp">
          <div className="li-region-row">
            <div className="li-region-name">
              {layer === "personal" ? "我的知识" : data.domainTitle}
            </div>
            <div className="li-region-progress">
              {layer === "personal"
                ? `${personalNotes.length} 条笔记 · ${personalGraph.relations.length} 条关系`
                : `探索度 ${explorePct}%`}
            </div>
          </div>
          <div className="li-region-rule" />
          {layer === "public" && (
            <button
              type="button"
              className="li-route-whisper"
              title="点击切换学习路线"
              onClick={() => {
                setSelected(null);
                setSheetMode("atlas");
              }}
            >
              <span className="li-route-ico">༄</span>
              <span data-testid="li-route-summary">
                路线 ·{" "}
                {routeChain.map((rc, i) => {
                  const prog = initialExploration.courseProgress[rc.id] ?? 0;
                  const state =
                    prog === 2
                      ? "done"
                      : rc.id === activeRouteObjectiveId
                        ? "current"
                        : "upcoming";
                  return (
                    <span key={rc.id}>
                      {i > 0 && <span className="li-route-sep"> → </span>}
                      <span className="li-route-step" data-state={state}>
                        {rc.shortLabel}
                      </span>
                    </span>
                  );
                })}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Left Minimal Game Controls + Outer-Wilds `✦ 关系全景` Lens */}
      <div className="li-bl-hud">
        <div className="li-zoom-stack" aria-label="缩放">
          <button
            type="button"
            className="li-zbtn"
            aria-label="放大地图"
            title="放大"
            onClick={() => canvasRef.current?.zoomBy(1.38)}
          >
            +
          </button>
          <button
            type="button"
            className="li-zbtn"
            aria-label="缩小地图"
            title="缩小"
            onClick={() => canvasRef.current?.zoomBy(0.72)}
          >
            −
          </button>
          <button
            type="button"
            className="li-zbtn"
            aria-label="重置视角"
            title="重置全岛"
            onClick={() => {
              setSelected(null);
              setSheetMode(null);
              canvasRef.current?.resetView();
            }}
          >
            ⌖
          </button>
        </div>

        <button
          type="button"
          className="li-graph-btn"
          data-testid="li-graph-lens-btn"
          data-active={graphFocus}
          aria-pressed={graphFocus}
          onClick={() => setGraphFocus((v) => !v)}
        >
          <span>✦</span>
          <span>关系全景</span>
        </button>

        <div
          className="li-legend-inline"
          data-show={graphFocus}
          aria-hidden={!graphFocus}
        >
          <span className="li-lg-gold">→ 先修</span>
          <span className="li-lg-green">→ 应用</span>
          <span className="li-lg-cyan">
            {layer === "personal" ? "— 相关" : "↔ 对照"}
          </span>
        </div>
      </div>

      {/* Bottom-Right Genshin-Style Region Atlas Compass Button */}
      <button
        type="button"
        className="li-br-atlas"
        data-testid="li-atlas-btn"
        data-open={sheetMode === "atlas"}
        onClick={() =>
          setSheetMode((m) => (m === "atlas" ? null : "atlas"))
        }
      >
        <svg className="li-atlas-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.2" stroke="currentColor" strokeWidth="1.4" opacity="0.65" />
          <path d="M12 2.8L14.5 9.5L21.2 12L14.5 14.5L12 21.2L9.5 14.5L2.8 12L9.5 9.5L12 2.8Z" stroke="currentColor" strokeWidth="1.4" fill="rgba(235,208,138,0.18)" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
        </svg>
        <span>{layer === "personal" ? "笔记目录" : "区域图集"}</span>
      </button>

      {/* Graceful Always-Mounted Slide-Out Inspect / Atlas Sheet (Zero abrupt snapping!) */}
      <aside
        className="li-sheet"
        data-open={Boolean(sheetMode)}
        aria-label="知识详情面板"
        aria-hidden={!sheetMode}
      >
        <div className="li-sheet-head">
          <span className="li-sheet-eyebrow">{sheetEyebrow}</span>
          <div className="li-sheet-head-actions">
            {activeMode === "inspect" && (
              <button
                type="button"
                className="li-sheet-back"
                onClick={() => {
                  setSelected(null);
                  setSheetMode("atlas");
                }}
              >
                {layer === "personal" ? "全部笔记" : "区域图集"}
              </button>
            )}
            <button
              type="button"
              className="li-sheet-close"
              aria-label="关闭面板"
              onClick={() => {
                setSelected(null);
                setSheetMode(null);
              }}
            >
              ×
            </button>
          </div>
        </div>

        <div className="li-sheet-body" ref={sheetBodyRef}>
          <div key={contentKey} className="li-sheet-content">
            {/* 1A. ATLAS SHEET — PERSONAL (`我的知识`) */}
            {activeMode === "atlas" && layer === "personal" && (
              <>
                <div className="li-sec-block">
                  <h3 className="li-sec-title">
                    私人知识星标（{personalNotes.length}）
                  </h3>
                  {personalNotes.length === 0 ? (
                    <p className="li-sheet-desc">
                      还没有记录私人知识点。学习过程中随时沉淀笔记，就会直接浮现在地图上并连出你的个人知识关系网。
                    </p>
                  ) : (
                    <div className="li-item-list">
                      {personalNotes.map((pn) => {
                        const relCount = personalGraph.relations.filter(
                          (r) => r.fromId === pn.id || r.toId === pn.id,
                        ).length;
                        return (
                          <button
                            key={pn.id}
                            type="button"
                            className="li-item-row"
                            onClick={() => {
                              setSelected({ type: "personalNote", id: pn.id });
                              setSheetMode("inspect");
                              canvasRef.current?.flyTo(pn.u, pn.v, 2.8);
                            }}
                          >
                            <div className="li-item-top">
                              <span className="li-item-name">{pn.title}</span>
                              <span className="li-badge cyan">{pn.domainTitle}</span>
                            </div>
                            <div className="li-item-desc">
                              {relCount} 条关系
                              {pn.blockerCount > 0 ? ` · ${pn.blockerCount} 处卡点` : ""}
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

                {studiedCourses.length > 0 && (
                  <div className="li-sec-block">
                    <h3 className="li-sec-title">
                      已点亮课程足迹（{studiedCourses.length}）
                    </h3>
                    <div className="li-item-list">
                      {studiedCourses.map((c) => {
                        const sb = statusBadge(
                          initialExploration.courseProgress[c.id] ?? 0,
                        );
                        const cSig = signalsByCourseId.get(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            className="li-item-row"
                            onClick={() => {
                              setSelected({ type: "course", id: c.id });
                              setSheetMode("inspect");
                              canvasRef.current?.flyTo(c.u, c.v, 4.2);
                            }}
                          >
                            <div className="li-item-top">
                              <span className="li-item-name">{c.shortLabel}</span>
                              <span className={`li-badge ${sb.cls}`}>{sb.label}</span>
                            </div>
                            <div className="li-item-desc">
                              {cSig && cSig.noteCount > 0
                                ? `${cSig.noteCount} 条关联笔记`
                                : `${c.lessons.length} 节课`}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* 1B. ATLAS SHEET — PUBLIC (`公共知识`: 17 Domains + Learning Routes + Course Directory) */}
            {activeMode === "atlas" && layer === "public" && (
              <>
                {lockedZoneIds.length > 0 && (
                  <div
                    className="li-sec-block"
                    data-testid="li-east-locked-card"
                  >
                    <h3 className="li-sec-title">
                      迷雾区域探索（已开启 {4 - lockedZoneIds.length} / 4 区）
                    </h3>
                    <div className="li-item-list">
                      {lockedZoneIds.map((z) => {
                        const zInfo = fogEval.zones[z];
                        return (
                          <div
                            key={z}
                            className="li-item-row"
                            data-testid={`li-fog-zone-row-${z}`}
                          >
                            <div className="li-item-top">
                              <span className="li-item-name">{zInfo.title}</span>
                              <span
                                className={`li-badge ${zInfo.eligible ? "green" : "gold"}`}
                              >
                                {zInfo.eligible
                                  ? "可驱散"
                                  : `封印 ${Math.min(zInfo.requiredMasteredLessons, zInfo.currentMasteredLessons)}/${zInfo.requiredMasteredLessons} 节`}
                              </span>
                            </div>
                            <div className="li-item-desc">{zInfo.requirementText}</div>
                            {zInfo.eligible && (
                              <button
                                type="button"
                                className="li-cta"
                                style={{ marginTop: 8 }}
                                data-testid={
                                  z === 3 ? "li-sync-east-btn" : `li-unlock-zone-${z}`
                                }
                                onClick={() => void handleActivateFogZone(z)}
                              >
                                点亮信号塔 · 驱散「{zInfo.title}」
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {lockedZoneIds.every((z) => !fogEval.zones[z].eligible) && (
                      <button
                        type="button"
                        className="li-cta cyan"
                        data-testid="li-east-goto-prereq-btn"
                        onClick={() => {
                          const root =
                            courseById.get(fogEval.starterCourseId) ??
                            data.courses[0];
                          if (root) {
                            setSelected({ type: "course", id: root.id });
                            setSheetMode("inspect");
                            canvasRef.current?.flyTo(root.u, root.v, 4.2);
                          }
                        }}
                      >
                        前往起点「
                        {courseById.get(fogEval.starterCourseId)?.shortLabel ??
                          "起点主课"}
                        」推进解锁 →
                      </button>
                    )}
                  </div>
                )}

                <div className="li-sec-block">
                  <h3 className="li-sec-title">
                    知识领域（{domains.length}）
                  </h3>
                  <input
                    type="search"
                    className="li-atlas-search"
                    placeholder="搜索全部 17 个知识领域…"
                    value={atlasQuery}
                    onChange={(e) => setAtlasQuery(e.target.value)}
                  />
                  <div className="li-item-list">
                    {filteredDomains.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className="li-item-row"
                        data-testid={`li-domain-item-${d.id}`}
                        data-active={d.id === data.domainId}
                        onClick={() => handleSwitchDomain(d.id)}
                      >
                        <div className="li-item-top">
                          <span className="li-item-name">{d.title}</span>
                          <span className="li-badge gold">{d.courseCount} 课</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="li-sec-block">
                  <h3 className="li-sec-title">引导之风 · 学习路线</h3>
                  <div className="li-item-list">
                    {routePresets.map((preset) => {
                      const c = courseById.get(preset.id);
                      if (!c) return null;
                      const active = windTargetCourseId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className="li-item-row"
                          data-testid={`li-wind-preset-${preset.id}`}
                          data-active={active}
                          onClick={() => handleSelectWindRoute(preset.id)}
                        >
                          <div className="li-item-top">
                            <span className="li-item-name">
                              {active ? "༄ " : ""}
                              {c.shortLabel}
                            </span>
                            <span className="li-badge cyan">
                              {!unlockedZoneSet.has(c.fogZone)
                                ? fogEval.zones[c.fogZone as 1 | 2 | 3].eligible
                                  ? "可解锁"
                                  : "迷雾封印"
                                : `${c.lessons.length} 节`}
                            </span>
                          </div>
                          <div className="li-item-desc">{preset.sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="li-sec-block">
                  <h3 className="li-sec-title">
                    已显影课程目录（
                    {
                      data.courses.filter((c) => unlockedZoneSet.has(c.fogZone))
                        .length
                    }{" "}
                    / {data.courses.length} 门）
                  </h3>
                  <div className="li-item-list">
                    {data.courses.map((c) => {
                      if (!unlockedZoneSet.has(c.fogZone)) {
                        return null;
                      }
                      const sb = statusBadge(
                        initialExploration.courseProgress[c.id] ?? 0,
                      );
                      return (
                        <button
                          key={c.id}
                          type="button"
                          className="li-item-row"
                          data-testid={`li-course-item-${c.id}`}
                          onClick={() => {
                            setSelected({ type: "course", id: c.id });
                            setSheetMode("inspect");
                            canvasRef.current?.flyTo(c.u, c.v, 4.2);
                          }}
                        >
                          <div className="li-item-top">
                            <span className="li-item-name">{c.shortLabel}</span>
                            <span className={`li-badge ${sb.cls}`}>{sb.label}</span>
                          </div>
                          <div className="li-item-desc">{c.title}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* 2. INSPECT — PERSONAL NOTE */}
            {activeMode === "inspect" &&
              activeSel?.type === "personalNote" &&
              (() => {
                const pn = personalNoteById.get(activeSel.id);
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
                    <div className="li-hero-block">
                      <h2 className="li-sheet-title">{pn.title}</h2>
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
                      {pn.summary && (
                        <p className="li-sheet-desc">{pn.summary}</p>
                      )}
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
                                linkedLesson.conceptCenterU,
                                linkedLesson.conceptCenterV,
                                6.5,
                              );
                            }}
                          >
                            定位对应课节
                          </button>
                        ) : linkedCourse ? (
                          <button
                            type="button"
                            className="li-cta cyan"
                            onClick={() => {
                              setSelected({ type: "course", id: linkedCourse.id });
                              canvasRef.current?.flyTo(linkedCourse.u, linkedCourse.v, 4.2);
                            }}
                          >
                            定位对应课程
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="li-sec-block">
                      <h3 className="li-sec-title">
                        个人知识关系（{rels.length}）
                      </h3>
                      {rels.length === 0 ? (
                        <p className="li-sheet-desc">
                          尚未登记与其他个人笔记的连接，可前往笔记页建立「先修 / 应用 / 相关」关系。
                        </p>
                      ) : (
                        <div className="li-item-list">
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
                                className="li-item-row"
                                onClick={() => {
                                  setSelected({ type: "personalNote", id: other.id });
                                  canvasRef.current?.flyTo(other.u, other.v, 2.8);
                                }}
                              >
                                <div className="li-item-top">
                                  <span className="li-item-name">
                                    {isOut ? "→ " : "← "}
                                    {other.title}
                                  </span>
                                  <span className={`li-badge ${rl.cls}`}>
                                    {rl.label}
                                  </span>
                                </div>
                                {r.reason && (
                                  <div className="li-item-desc">{r.reason}</div>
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

            {/* 3. INSPECT — COURSE */}
            {activeMode === "inspect" &&
              activeSel?.type === "course" &&
              (() => {
                const c = courseById.get(activeSel.id);
                if (!c) return null;
                if (!unlockedZoneSet.has(c.fogZone)) {
                  const z = c.fogZone as 1 | 2 | 3;
                  const zInfo = fogEval.zones[z];
                  const starterCourse = courseById.get(fogEval.starterCourseId);
                  return (
                    <>
                      <div
                        className="li-hero-block"
                        data-testid="li-east-locked-inspect"
                      >
                        <h2 className="li-sheet-title">{zInfo.title}</h2>
                        <div className="li-meta-row">
                          <span className="li-badge gold">
                            {zInfo.eligible ? "解锁条件已达成" : "云海封印中"}
                          </span>
                          <span className="li-badge cyan">
                            已掌握{" "}
                            {Math.min(
                              zInfo.requiredMasteredLessons,
                              zInfo.currentMasteredLessons,
                            )}{" "}
                            / {zInfo.requiredMasteredLessons} 节
                          </span>
                        </div>
                        <p className="li-sheet-desc">
                          云海之下分布着{zInfo.subtitle}。需先{zInfo.requirementText}，才可激活该区域信号塔驱散迷雾，打通后续路网与聚落。
                        </p>
                        {zInfo.eligible ? (
                          <button
                            type="button"
                            className="li-cta"
                            data-testid={
                              z === 3 ? "li-sync-east-btn" : `li-unlock-zone-${z}`
                            }
                            onClick={() => void handleActivateFogZone(z)}
                          >
                            激活信号塔 · 驱散「{zInfo.title}」
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="li-cta"
                            data-testid="li-east-goto-prereq-btn"
                            onClick={() => {
                              const root =
                                starterCourse ?? data.courses[0];
                              if (root) {
                                setSelected({ type: "course", id: root.id });
                                canvasRef.current?.flyTo(root.u, root.v, 4.2);
                              }
                            }}
                          >
                            前往「{starterCourse?.shortLabel ?? "起点主课"}」完成前置 →
                          </button>
                        )}
                      </div>

                      <div className="li-sec-block">
                        <h3 className="li-sec-title">
                          解锁前置 · {starterCourse?.shortLabel ?? "起点主课"}进度
                        </h3>
                        <div className="li-item-list">
                          {fogEval.starterLessons.map((rl) => {
                            const rsb = statusBadge(rl.state);
                            return (
                              <Link
                                key={rl.id}
                                href={`/learn/topics/${encodeURIComponent(rl.id)}?from=star-map`}
                                className="li-item-row"
                              >
                                <div className="li-item-top">
                                  <span className="li-item-name">
                                    L{rl.index} · {rl.title}
                                  </span>
                                  <span className={`li-badge ${rsb.cls}`}>
                                    {rsb.label}
                                  </span>
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  );
                }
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
                    <div className="li-hero-block">
                      <h2 className="li-sheet-title">{c.title}</h2>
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
                      {c.question && (
                        <p className="li-sheet-desc">{c.question}</p>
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
                          onClick={() => {
                            canvasRef.current?.flyTo(c.u, c.v, 4.4);
                            setSheetMode(null);
                          }}
                        >
                          展开本课锚点
                        </button>
                      </div>
                      <button
                        type="button"
                        className="li-cta cyan"
                        onClick={() => handleSelectWindRoute(c.id)}
                      >
                        ༄ 设为引导之风目标
                      </button>
                    </div>

                    <div className="li-sec-block">
                      <h3 className="li-sec-title">包含课节</h3>
                      <div className="li-item-list">
                        {c.lessons.map((l) => {
                          const lsb = statusBadge(
                            initialExploration.lessonProgress[l.id] ?? 0,
                          );
                          const lSig = signalsByLessonId.get(l.id);
                          return (
                            <button
                              key={l.id}
                              type="button"
                              className="li-item-row"
                              onClick={() => {
                                setSelected({ type: "lesson", id: l.id });
                                canvasRef.current?.flyTo(
                                  l.conceptCenterU,
                                  l.conceptCenterV,
                                  6.5,
                                );
                              }}
                            >
                              <div className="li-item-top">
                                <span className="li-item-name">
                                  L{l.index} · {l.title}
                                </span>
                                <span className={`li-badge ${lsb.cls}`}>
                                  {lsb.label}
                                </span>
                              </div>
                              <div className="li-item-desc">
                                {l.conceptNodes.map((n) => n.title).join(" · ")}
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
                      <div className="li-sec-block">
                        <h3 className="li-sec-title">知识关系</h3>
                        <div className="li-item-list">
                          {c.prereqs.map((pid) => {
                            const p = courseById.get(pid);
                            if (!p) return null;
                            return (
                              <button
                                key={`pre-${pid}`}
                                type="button"
                                className="li-item-row"
                                onClick={() => {
                                  if (!unlockedZoneSet.has(p.fogZone)) {
                                    void handleActivateFogZone(p.fogZone as 1 | 2 | 3);
                                    return;
                                  }
                                  setSelected({ type: "course", id: p.id });
                                  canvasRef.current?.flyTo(p.u, p.v, 2.6);
                                }}
                              >
                                <div className="li-item-top">
                                  <span className="li-item-name">← {p.shortLabel}</span>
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
                                className="li-item-row"
                                onClick={() => {
                                  if (!unlockedZoneSet.has(s.fogZone)) {
                                    void handleActivateFogZone(s.fogZone as 1 | 2 | 3);
                                    return;
                                  }
                                  setSelected({ type: "course", id: s.id });
                                  canvasRef.current?.flyTo(s.u, s.v, 2.6);
                                }}
                              >
                                <div className="li-item-top">
                                  <span className="li-item-name">→ {s.shortLabel}</span>
                                  <span className="li-badge gold">后续</span>
                                </div>
                              </button>
                            );
                          })}
                          {crossLinks.slice(0, 6).map((lk) => {
                            const isOut = lk.fromCourseId === c.id;
                            return (
                              <button
                                key={lk.id}
                                type="button"
                                className="li-item-row"
                                onClick={() =>
                                  setSelected({ type: "microLink", id: lk.id })
                                }
                              >
                                <div className="li-item-top">
                                  <span className="li-item-name">
                                    {isOut ? "→ " : "← "}
                                    {isOut ? lk.toCourseTitle : lk.fromCourseTitle}
                                  </span>
                                  <span
                                    className={`li-badge ${lk.kind === "application" ? "green" : "cyan"}`}
                                  >
                                    {lk.kind === "application" ? "应用" : "对照"}
                                  </span>
                                </div>
                                <div className="li-item-desc">
                                  {isOut ? lk.toDomainName : lk.fromDomainName} ·{" "}
                                  {isOut ? lk.toLessonTitle : lk.fromLessonTitle}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {notes.length > 0 && (
                      <div className="li-sec-block">
                        <h3 className="li-sec-title">关联笔记（{notes.length}）</h3>
                        <div className="li-item-list">
                          {notes.map((n) => (
                            <Link
                              key={n.id}
                              href={`/knowledge/${encodeURIComponent(n.id)}?view=read&from=star-map`}
                              className="li-item-row"
                            >
                              <div className="li-item-top">
                                <span className="li-item-name">{n.title}</span>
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

            {/* 4. INSPECT — LESSON */}
            {activeMode === "inspect" &&
              activeSel?.type === "lesson" &&
              (() => {
                const l = lessonById.get(activeSel.id);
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
                    <div className="li-hero-block">
                      <h2 className="li-sheet-title">{l.title}</h2>
                      <div className="li-meta-row">
                        <span className={`li-badge ${sb.cls}`}>{sb.label}</span>
                        <span className="li-badge gold">
                          {l.courseShort} · L{l.index}
                        </span>
                        {lSig && lSig.blockerCount > 0 && (
                          <span className="li-badge rose">
                            卡点 {lSig.blockerCount}
                          </span>
                        )}
                      </div>
                      {l.subtitle && (
                        <p className="li-sheet-desc">{l.subtitle}</p>
                      )}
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
                          onClick={() => {
                            canvasRef.current?.flyTo(
                              l.conceptCenterU,
                              l.conceptCenterV,
                              6.5,
                            );
                            setSheetMode(null);
                          }}
                        >
                          查看沿路概念图谱
                        </button>
                      </div>
                    </div>

                    <div className="li-sec-block">
                      <h3 className="li-sec-title">
                        核心知识概念（{l.conceptNodes.length}）
                      </h3>
                      <div className="li-chip-wrap">
                        {l.conceptNodes.map((cn) => (
                          <button
                            key={cn.id}
                            type="button"
                            className="li-concept-chip"
                            onClick={() => {
                              setSelected({
                                type: "concept",
                                id: cn.id,
                                lessonId: l.id,
                              });
                              canvasRef.current?.flyTo(cn.u, cn.v, 6.8);
                            }}
                          >
                            {cn.title}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="li-sec-block">
                      <h3 className="li-sec-title">
                        关联课节与跨领域证据（{relLinks.length}）
                      </h3>
                      {relLinks.length === 0 ? (
                        <p className="li-sheet-desc">
                          属于「{parentCourse?.title ?? l.courseShort}」第 {l.index} 节。
                        </p>
                      ) : (
                        <div className="li-item-list">
                          {relLinks.map((lk) => {
                            const isOut = lk.fromLessonId === l.id;
                            return (
                              <button
                                key={lk.id}
                                type="button"
                                className="li-item-row"
                                onClick={() =>
                                  setSelected({ type: "microLink", id: lk.id })
                                }
                              >
                                <div className="li-item-top">
                                  <span className="li-item-name">
                                    {isOut ? "→ " : "← "}
                                    {isOut ? lk.toLessonTitle : lk.fromLessonTitle}
                                  </span>
                                  <span
                                    className={`li-badge ${lk.kind === "application" ? "green" : "cyan"}`}
                                  >
                                    {lk.kind === "application" ? "应用" : "对照"}
                                  </span>
                                </div>
                                <div className="li-item-desc">
                                  {isOut ? lk.toDomainName : lk.fromDomainName} ·{" "}
                                  {isOut ? lk.toCourseTitle : lk.fromCourseTitle}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {notes.length > 0 && (
                      <div className="li-sec-block">
                        <h3 className="li-sec-title">关联笔记（{notes.length}）</h3>
                        <div className="li-item-list">
                          {notes.map((n) => (
                            <Link
                              key={n.id}
                              href={`/knowledge/${encodeURIComponent(n.id)}?view=read&from=star-map`}
                              className="li-item-row"
                            >
                              <div className="li-item-top">
                                <span className="li-item-name">{n.title}</span>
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

            {/* 5. INSPECT — CORE CONCEPT */}
            {activeMode === "inspect" &&
              activeSel?.type === "concept" &&
              (() => {
                const l = lessonById.get(activeSel.lessonId);
                const cn = l?.conceptNodes.find((x) => x.id === activeSel.id);
                const parentCourse = l ? courseById.get(l.courseId) : undefined;
                if (!l || !cn) return null;
                return (
                  <div className="li-hero-block">
                    <h2 className="li-sheet-title">{cn.title}</h2>
                    <div className="li-meta-row">
                      <span className="li-badge gold">
                        {parentCourse?.shortLabel ?? l.courseShort}
                      </span>
                      <span className="li-badge cyan">L{l.index} · {l.shortLabel}</span>
                    </div>
                    <div className="li-quote-box">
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

            {/* 6. INSPECT — KNOWLEDGE RELATIONSHIP */}
            {activeMode === "inspect" &&
              activeSel?.type === "microLink" &&
              (() => {
                const lk = linkById.get(activeSel.id);
                if (!lk) return null;
                const fromInDomain = lessonById.has(lk.fromLessonId);
                const toInDomain = lessonById.has(lk.toLessonId);
                return (
                  <div className="li-hero-block">
                    <h2 className="li-sheet-title">
                      {lk.fromLessonTitle} ↔ {lk.toLessonTitle}
                    </h2>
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
                      {fromInDomain ? (
                        <button
                          type="button"
                          className="li-cta cyan"
                          onClick={() => {
                            const fl = lessonById.get(lk.fromLessonId)!;
                            setSelected({ type: "lesson", id: fl.id });
                            canvasRef.current?.flyTo(
                              fl.conceptCenterU,
                              fl.conceptCenterV,
                              6.5,
                            );
                          }}
                        >
                          定位出发课
                        </button>
                      ) : (
                        <Link
                          href={`/learn/topics/${encodeURIComponent(lk.fromLessonId)}?from=star-map`}
                          className="li-cta cyan"
                        >
                          打开{lk.fromCourseTitle}
                        </Link>
                      )}

                      {toInDomain ? (
                        <button
                          type="button"
                          className="li-cta"
                          onClick={() => {
                            const tl = lessonById.get(lk.toLessonId)!;
                            setSelected({ type: "lesson", id: tl.id });
                            canvasRef.current?.flyTo(
                              tl.conceptCenterU,
                              tl.conceptCenterV,
                              6.5,
                            );
                          }}
                        >
                          定位目标课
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

            {/* 7. INSPECT — CROSS-DOMAIN HARBOR */}
            {activeMode === "inspect" &&
              activeSel?.type === "port" &&
              (() => {
                const pt = portById.get(activeSel.id);
                if (!pt) return null;
                return (
                  <>
                    <div className="li-hero-block">
                      <h2 className="li-sheet-title">{pt.name}</h2>
                      <div className="li-meta-row">
                        <span className="li-badge cyan">
                          {pt.totalCount} 条跨领域关联
                        </span>
                      </div>
                      <button
                        type="button"
                        className="li-cta"
                        data-testid="li-port-sail-btn"
                        onClick={() => handleSwitchDomain(pt.domainId)}
                      >
                        跨海前往「{pt.name}」地图 →
                      </button>
                    </div>

                    <div className="li-sec-block">
                      <h3 className="li-sec-title">代表性跨领域关联</h3>
                      <div className="li-item-list">
                        {pt.samples.map((sp, i) => (
                          <Link
                            key={`${sp.aiLessonId}-${i}`}
                            href={`/learn/topics/${encodeURIComponent(sp.otherLessonId)}?from=star-map`}
                            className="li-item-row"
                          >
                            <div className="li-item-top">
                              <span className="li-item-name">
                                {sp.aiLessonTitle} ↔ {sp.otherCourseTitle}
                              </span>
                            </div>
                            <div className="li-item-desc">
                              {sp.evidence.from}
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  </>
                );
              })()}
          </div>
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
