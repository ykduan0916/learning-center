"use client";
import { navigate } from "@/components/site-navigation";
import { visibleGraphNodes, graphDetail } from "@/lib/star-map/semantic-view";
import { tracksInDomain } from "@/lib/curriculum/tracks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent } from "react";
import {
  graphNodeHref,
  nodeInDomain,
  visibleKnowledge,
  computeGraphCloud,
  type CloudLens,
  type KnowledgeGraph,
  type GraphLayer,
} from "@/lib/star-map/model";
import {
  initialGraphView,
  restoreGraphView,
  restoreCloudLens,
  type GraphView,
  type GraphPose,
} from "@/lib/star-map/view-state";
import { GraphLabelLayer } from "./label-layer";
import { KnowledgeDetail } from "./knowledge-detail";
import type { KnowledgeScene, Projection } from "./renderer";
type Props = {
  initial: KnowledgeGraph;
  userId: string;
  initialFocus?: string;
  initialCourse?: string;
  layer: GraphLayer;
};
const emptyGraph: KnowledgeGraph = { domains: [], nodes: [], relations: [] };

export function StarMapWorkspace({
  initial,
  userId,
  initialFocus,
  initialCourse,
  layer,
}: Props) {
  const [zoomLevel, setZoomLevel] = useState(1);
  const zoomBand = useRef(0);
  const [graph, setGraph] = useState(initial),
    [view, setView] = useState<GraphView>({ ...initialGraphView }),
    [lens, setLens] = useState<CloudLens>("structure");
  const lensRef = useRef<CloudLens>(lens);
  lensRef.current = lens;
  const lastFrameRef = useRef<{
    points: Projection[];
    groups: Projection[];
    zoom: number;
  } | null>(null);
  const cloudMap = useMemo(() => computeGraphCloud(graph), [graph]);
  const [restored, setRestored] = useState(false),
    [ready, setReady] = useState(false),
    [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState(""),
    [locked, setLocked] = useState(false),
    [refreshing, setRefreshing] = useState(false),
    [reduced, setReduced] = useState(false);
  const hoverRef = useRef<string | null>(null),
    [listLimit, setListLimit] = useState(100);
  const domainColorById = useMemo(
    () => new Map(graph.domains.map((d) => [d.id, d.color])),
    [graph.domains],
  );
  const scene = useRef<KnowledgeScene | null>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    surface = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null),
    dialog = useRef<HTMLDialogElement>(null),
    listButton = useRef<HTMLButtonElement>(null),
    zoomText = useRef<HTMLSpanElement>(null);
  const labels = useRef(new Map<string, HTMLAnchorElement>()),
    domainLabels = useRef(new Map<string, HTMLSpanElement>());
  const viewRef = useRef(view),
    graphRef = useRef(graph),
    blocked = useRef(locked),
    abort = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const detailReturnFocus = useRef<HTMLElement | null>(null);
  const focusDetailHeading = useRef(false);
  viewRef.current = view;
  graphRef.current = graph;
  blocked.current = locked;
  const personal = layer === "personal";
  const directionChoices = personal
    ? []
    : tracksInDomain(view.domain.replace(/^domain:/, "")).filter((t) =>
        graph.nodes.some((n) => n.kind === "course" && n.trackId === t.id),
      );
  const domainCountsMap = useMemo(() => {
    const map = new Map<string, string>();
    const computeFor = (id: string) => {
      const nodes = id
        ? graph.nodes.filter((n) => nodeInDomain(n, id))
        : graph.nodes;
      if (personal) return `${nodes.length}`;
      const courses = nodes.filter((n) => n.kind === "course").length;
      return courses
        ? `${courses} 门课`
        : `${nodes.filter((n) => n.kind === "lesson").length} 篇`;
    };
    map.set("", computeFor(""));
    for (const d of graph.domains) {
      map.set(d.id, computeFor(d.id));
    }
    return map;
  }, [graph.nodes, graph.domains, personal]);
  const domainCount = (id: string) => domainCountsMap.get(id) ?? "0";
  const storageKey = `learning-star-view:${userId}${personal ? "" : ":public"}`;
  const lensStorageKey = `learning-star-lens:${userId}${personal ? "" : ":public"}`;
  const visible = useMemo(
    () => visibleGraphNodes(graph, view, zoomLevel, lens),
    [graph, view, zoomLevel, lens],
  );
  const visibleIds = useMemo(
    () => new Set(visible.map((n) => n.id)),
    [visible],
  );
  const visibleEdges = useMemo(
    () =>
      graph.relations.filter(
        (r) => visibleIds.has(r.fromId) && visibleIds.has(r.toId),
      ),
    [graph, visibleIds],
  );
  const selected = graph.nodes.find((n) => n.id === view.focus);
  const inspecting = view.mode === "inspect" && !!selected;
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => {
    if (inspecting && focusDetailHeading.current) {
      focusDetailHeading.current = false;
      page.current
        ?.querySelector<HTMLElement>("#sgm-detail-title")
        ?.focus({ preventScroll: true });
    }
  }, [inspecting, selected?.id]);
  const remember = useCallback(
    (next: GraphView) => {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* UI-only state; reading and navigation still work. */
      }
    },
    [storageKey],
  );
  const change = useCallback(
    (patch: Partial<GraphView>) =>
      setView((previous) => ({ ...previous, ...patch })),
    [],
  );
  useEffect(() => {
    alive.current = true;
    let raw = null,
      rawLens = null;
    try {
      raw = sessionStorage.getItem(storageKey);
      rawLens = sessionStorage.getItem(lensStorageKey);
    } catch {}
    setLens(restoreCloudLens(rawLens));
    const saved = restoreGraphView(
      raw,
      new Set(initial.domains.map((d) => d.id)),
      new Set(initial.nodes.map((n) => n.id)),
    );
    if (!personal) saved.notesOnly = false;
    if (saved.track && !initial.nodes.some((n) => n.trackId === saved.track))
      saved.track = "";
    if (
      initialCourse &&
      initial.nodes.some(
        (n) => n.kind === "course" && n.courseId === initialCourse,
      )
    ) {
      saved.course = initialCourse;
      saved.track = "";
      saved.domain = "";
      saved.detail = "concept";
      if (!initialFocus && saved.focus !== `course:${initialCourse}`) {
        saved.focus = `course:${initialCourse}`;
        saved.pose = null;
      }
    } else if (
      saved.course &&
      !initial.nodes.some((n) => n.courseId === saved.course)
    )
      saved.course = "";
    if (
      initialFocus &&
      initial.nodes.some((n) => n.id === initialFocus) &&
      saved.focus !== initialFocus
    ) {
      saved.focus = initialFocus;
      saved.pose = null;
      const focusNode = initial.nodes.find((n) => n.id === initialFocus);
      if (saved.track && focusNode?.trackId !== saved.track) saved.track = "";
      if (saved.course && focusNode?.courseId !== saved.course)
        saved.course = "";
      if (
        !visibleKnowledge(
          initial,
          saved.domain,
          saved.query,
          saved.notesOnly,
        ).some((n) => n.id === initialFocus)
      ) {
        saved.domain = "";
        saved.query = "";
        saved.notesOnly = false;
      }
    }
    setView(saved);
    setRestored(true);
    const media = matchMedia("(prefers-reduced-motion: reduce)"),
      update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => {
      alive.current = false;
      media.removeEventListener("change", update);
      abort.current?.abort();
    };
  }, [initial, initialFocus, initialCourse, storageKey, personal]);
  useEffect(() => {
    if (restored && !locked) remember(view);
  }, [view, remember, restored, locked]);
  useEffect(() => {
    if (!restored || locked) return;
    try {
      sessionStorage.setItem(lensStorageKey, lens);
    } catch {}
    if (lastFrameRef.current) {
      labelLayer.current.render({
        surface: surface.current,
        page: page.current,
        labels: labels.current,
        domainLabels: domainLabels.current,
        graph: graphRef.current,
        view: viewRef.current,
        points: lastFrameRef.current.points,
        groups: lastFrameRef.current.groups,
        zoom: lastFrameRef.current.zoom,
        lens,
      });
    }
  }, [lens, lensStorageKey, restored, locked]);
  const prepareNavigation = useCallback(
    (id: string) => {
      remember({
        ...viewRef.current,
        focus: id,
        pose: scene.current?.pose() ?? viewRef.current.pose,
      });
    },
    [remember],
  );
  const activate = useCallback(
    (id: string, event?: PointerEvent) => {
      if (blocked.current) return;
      const node = graphRef.current.nodes.find((n) => n.id === id);
      if (!node) return;
      if (viewRef.current.mode === "read") {
        prepareNavigation(id);
        if (event?.metaKey || event?.ctrlKey || event?.shiftKey)
          window.open(graphNodeHref(node), "_blank", "noopener,noreferrer");
        else navigate(graphNodeHref(node));
      } else {
        detailReturnFocus.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        change({ focus: id });
        scene.current?.focusNode(id);
      }
    },
    [change, prepareNavigation],
  );
  const latestActivate = useRef(activate);
  latestActivate.current = activate;
  const latestFrame = useRef<
    (nodes: Projection[], domains: Projection[], zoom: number) => void
  >(() => {});
  const labelLayer = useRef(new GraphLabelLayer());
  latestFrame.current = (points, groups, zoom) => {
    lastFrameRef.current = { points, groups, zoom };
    const band = zoom < 1.35 ? 0 : zoom < 2.15 ? 1 : 2;
    if (band !== zoomBand.current) {
      zoomBand.current = band;
      setZoomLevel(zoom);
    }
    labelLayer.current.render({
      surface: surface.current,
      page: page.current,
      labels: labels.current,
      domainLabels: domainLabels.current,
      graph: graphRef.current,
      view: viewRef.current,
      points,
      groups,
      zoom,
      lens: lensRef.current,
    });
    if (zoomText.current)
      zoomText.current.textContent = `${Math.round(zoom * 100)}%`;
  };
  useEffect(() => {
    if (!restored || locked || !canvas.current || !graph.nodes.length) return;
    let cancelled = false;
    setReady(false);
    setUnavailable(false);
    void import("./renderer")
      .then(({ KnowledgeScene }) => {
        if (cancelled || !canvas.current) return;
        try {
          const state = viewRef.current;
          const instance = new KnowledgeScene(
            canvas.current,
            graph,
            {
              frame: (nodes, domains, zoom) =>
                latestFrame.current(nodes, domains, zoom),
              activate: (id, event) => latestActivate.current(id, event),
              ready: () => {
                if (cancelled) return;
                setReady(true);
                if (!state.pose && state.focus)
                  scene.current?.focusNode(state.focus);
              },
              unavailable: () => {
                if (!cancelled) setUnavailable(true);
              },
              settled: (pose: GraphPose) => {
                if (!cancelled) change({ pose });
              },
            },
            {
              ids: new Set(
                visibleGraphNodes(graph, state, state.pose?.zoom ?? 1, lensRef.current).map(
                  (n) => n.id,
                ),
              ),
              active: state.mode === "inspect" ? state.focus : null,
              paused: state.paused,
              reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
            },
            state.pose,
          );
          scene.current = instance;
        } catch {
          setUnavailable(true);
        }
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [graph, restored, locked, change]);
  const visibleIdsRef = useRef(visibleIds);
  visibleIdsRef.current = visibleIds;
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  useEffect(() => {
    scene.current?.setState({
      ids: visibleIds,
      active: (view.mode === "inspect" ? view.focus : null) ?? hoverRef.current,
      paused: view.paused,
      reduced,
    });
  }, [visibleIds, view.mode, view.focus, view.paused, reduced]);
  const refresh = useCallback(async () => {
    if (abort.current) return;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    abort.current = controller;
    setRefreshing(true);
    try {
      const response = await fetch(`/api/star-map?layer=${layer}`, {
        headers: { "X-Learning-User": userId },
        cache: "no-store",
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setGraph(emptyGraph);
          setLocked(true);
          try {
            sessionStorage.removeItem(storageKey);
          } catch {}
        }
        throw Error(result.message || "知识目录暂时无法读取，请重试。");
      }
      if (!alive.current) return;
      setGraph((previous) =>
        JSON.stringify(previous) === JSON.stringify(result) ? previous : result,
      );
      setView((previous) => ({
        ...previous,
        domain: result.domains.some(
          (d: { id: string }) => d.id === previous.domain,
        )
          ? previous.domain
          : "",
        focus: result.nodes.some((n: { id: string }) => n.id === previous.focus)
          ? previous.focus
          : null,
        pose:
          previous.focus &&
          !result.nodes.some((n: { id: string }) => n.id === previous.focus)
            ? null
            : previous.pose,
      }));
      setError("");
    } catch (e) {
      if (
        alive.current &&
        (timedOut || !(e instanceof DOMException && e.name === "AbortError"))
      )
        setError(
          timedOut
            ? "知识目录读取超时，请重试。"
            : e instanceof Error
              ? e.message
              : "目录读取失败，请重试。",
        );
    } finally {
      window.clearTimeout(timeout);
      abort.current = null;
      if (alive.current) setRefreshing(false);
    }
  }, [storageKey, userId, layer]);
  useEffect(() => {
    const visible = () => {
        if (!document.hidden) void refresh();
      },
      shown = (event: PageTransitionEvent) => {
        if (event.persisted) void refresh();
      };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", shown);
    window.addEventListener("focus", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", shown);
      window.removeEventListener("focus", visible);
    };
  }, [refresh]);
  function reset() {
    change({
      course: "",
      track: "",
      detail: "auto",
      domain: "",
      query: "",
      notesOnly: false,
      focus: null,
      pose: null,
    });
    scene.current?.home();
  }
  function selectDomain(id: string) {
    change({ domain: id, course: "", track: "", focus: null, query: "" });
    scene.current?.focusDomain(id);
  }
  function anchorClick(event: MouseEvent<HTMLAnchorElement>, id: string) {
    if (locked) {
      event.preventDefault();
      return;
    }
    if (
      view.mode === "inspect" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      detailReturnFocus.current = event.currentTarget.closest("dialog")
        ? listButton.current
        : event.currentTarget;
      focusDetailHeading.current = event.detail === 0;
      dialog.current?.close();
      setListOpen(false);
      change({ focus: id });
      scene.current?.focusNode(id);
    } else prepareNavigation(id);
  }
  function openList() {
    setListLimit(100);
    dialog.current?.showModal();
    setListOpen(true);
  }
  function closeList() {
    dialog.current?.close();
    setListOpen(false);
    listButton.current?.focus();
  }
  function closeDetail() {
    change({ focus: null });
    const target = detailReturnFocus.current;
    if (target?.isConnected && target.offsetWidth)
      target.focus({ preventScroll: true });
    else listButton.current?.focus();
  }
  useEffect(() => {
    scene.current?.setDrawerOffset(Boolean(inspecting && selected));
  }, [inspecting, selected, ready]);
  const labelFor = (id: string) =>
    graph.domains.find((d) => d.id === id)?.title ?? "所在领域";
  return (
    <main
      id="main"
      ref={page}
      data-graph-layer={layer}
      className={`star-map-page${inspecting ? " is-inspecting" : ""}`}
    >
      <section className="sgm-exploration" aria-label="知识图谱">
        <div className="sgm-intro" data-scene-ui>
          <h1>知识星图</h1>
          <div className="sgm-top-switches">
            <nav className="sgm-layers" aria-label="知识范围">
              <a href="/star-map" aria-current={!personal ? "page" : undefined}>
                公共知识
              </a>
              <a
                href="/star-map?layer=personal"
                aria-current={personal ? "page" : undefined}
              >
                我的知识
              </a>
            </nav>
            <div className="sgm-lens-switch" role="group" aria-label="词云权重">
              <button
                type="button"
                aria-pressed={lens === "structure"}
                onClick={() => {
                  setLens("structure");
                  if (view.mode !== "inspect" && !view.domain) {
                    scene.current?.home();
                  }
                }}
              >
                知识骨干
              </button>
              <button
                type="button"
                aria-pressed={lens === "cognitive"}
                onClick={() => {
                  setLens("cognitive");
                  if (view.mode !== "inspect") {
                    const target =
                      graph.nodes.find((n) => (n.memory?.blockerCount ?? 0) > 0) ||
                      graph.nodes.find((n) => Boolean(n.learning)) ||
                      graph.nodes.find(
                        (n) => (n.linkedNotes?.length ?? 0) > 0 || n.noteLength > 0,
                      );
                    if (target) scene.current?.focusDomain(target.domainId);
                  }
                }}
              >
                我的状态
              </button>
            </div>
          </div>
          <div className="sgm-caption" role="status">
            {view.domain
              ? labelFor(view.domain)
              : lens === "cognitive"
                ? "我的学习状态"
                : personal
                  ? "我的知识"
                  : "跨领域全景"}
            <span>
              {lens === "cognitive"
                ? `${graph.nodes.filter((n) => Boolean(n.learning)).length} 项正在学 · ${graph.nodes.filter((n) => n.noteLength > 0 || (n.linkedNotes?.length ?? 0) > 0 || (n.memory?.activeCount ?? 0) > 0).length} 处笔记/记忆 · ${graph.nodes.filter((n) => (n.memory?.blockerCount ?? 0) + (n.memory?.questionCount ?? 0) > 0).length} 处卡点`
                : !personal && graph.nodes.some((n) => n.kind === "course")
                  ? `${graph.domains.length} 领域 · ${graph.nodes.filter((n) => n.kind === "course").length} 课程 · ${graph.nodes.filter((n) => n.kind === "concept").length} 概念`
                  : `${visible.length} 个知识点 · ${visibleEdges.length} 条关系`}
            </span>
          </div>
        </div>
        <div className="sgm-top-right" data-scene-ui>
          <div className="sgm-top-right-row">
            <form
              className="sgm-search"
              data-scene-ui
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                openList();
              }}
            >
              <label className="sr-only" htmlFor="sgm-search">
                搜索图谱知识
              </label>
              <span aria-hidden="true">⌕</span>
              <input
                id="sgm-search"
                name="knowledge-query"
                type="search"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={view.query}
                maxLength={160}
                placeholder="寻找知识，如 SQL、现金流…"
                disabled={locked}
                onChange={(e) => change({ query: e.target.value, focus: null })}
              />
              {view.query && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => change({ query: "" })}
                >
                  ×
                </button>
              )}
            </form>
            <button
              ref={listButton}
              className="sgm-list-toggle"
              data-scene-ui
              onClick={openList}
              aria-haspopup="dialog"
              disabled={locked}
            >
              知识列表
            </button>
          </div>
          {!personal && graph.nodes.some((n) => n.kind === "course") && (
            <div className="sgm-hierarchy" data-scene-ui>
              <div role="group" aria-label="星图层级">
                {(
                  [
                    ["auto", "随缩放"],
                    ["course", "课程"],
                    ["lesson", "单元"],
                    ["concept", "概念"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={view.detail === value}
                    onClick={() => change({ detail: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {directionChoices.length > 0 && (
                <label className="sgm-course-select">
                  <span className="sr-only">学习方向</span>
                  <select
                    aria-label="学习方向"
                    value={view.track}
                    onChange={(e) => {
                      change({
                        track: e.target.value,
                        course: "",
                        focus: null,
                        query: "",
                        detail: "course",
                      });
                      scene.current?.focusDomain(view.domain);
                    }}
                  >
                    <option value="">全部学习方向</option>
                    {directionChoices.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                  <a
                    className="sgm-track-courses"
                    href={`/courses?domain=${view.domain.replace(/^domain:/, "")}&track=${view.track}`}
                  >
                    浏览这一领域的课程 ↗
                  </a>
                </label>
              )}
              <label className="sgm-course-select">
                <span className="sr-only">聚焦课程</span>
                <select
                  aria-label="聚焦课程"
                  value={view.course}
                  onChange={(e) => {
                    const id = e.target.value;
                    change({
                      track: "",
                      course: id,
                      focus: id ? `course:${id}` : null,
                      detail: id ? "concept" : "auto",
                      query: "",
                      domain: "",
                    });
                    if (id) scene.current?.focusNode(`course:${id}`);
                    else scene.current?.home();
                  }}
                >
                  <option value="">全部课程</option>
                  {graph.nodes
                    .filter((n) => n.kind === "course")
                    .map((n) => (
                      <option key={n.id} value={n.courseId}>
                        {n.title}
                      </option>
                    ))}
                </select>
              </label>
              {graph.nodes.some((n) => n.learning) && (
                <button
                  className="sgm-location"
                  onClick={() => {
                    const n =
                      graph.nodes.find(
                        (n) => n.kind === "lesson" && n.learning,
                      ) ?? graph.nodes.find((n) => n.learning)!;
                    change({
                      track: "",
                      course: n.courseId ?? "",
                      detail: "concept",
                      focus: n.id,
                      mode: "inspect",
                      domain: "",
                      query: "",
                    });
                    scene.current?.focusNode(n.id);
                  }}
                >
                  定位我正在学的内容 ↗
                </button>
              )}
            </div>
          )}
        </div>
        <nav className="sgm-domains" aria-label="探索领域" data-scene-ui>
          <button
            className={!view.domain ? "active" : ""}
            aria-pressed={!view.domain}
            onClick={() => selectDomain("")}
          >
            全部领域 <small>{domainCount("")}</small>
          </button>
          {graph.domains.map((d) => (
            <button
              key={d.id}
              style={{ "--domain-color": d.color } as CSSProperties}
              className={view.domain === d.id ? "active" : ""}
              aria-pressed={view.domain === d.id}
              onClick={() => selectDomain(d.id)}
            >
              <i />
              {d.title}
              <small>{domainCount(d.id)}</small>
            </button>
          ))}
        </nav>
        <div
          ref={surface}
          className="sgm-universe"
          aria-label="拖动旋转、滚动缩放的知识图谱"
        >
          <canvas
            ref={canvas}
            aria-hidden="true"
            hidden={locked || unavailable || !graph.nodes.length}
          />
          <div className="sgm-labels" hidden={unavailable || locked || !ready}>
            {graph.nodes.map((n) => (
              <a
                key={n.id}
                ref={(el) => {
                  if (el) labels.current.set(n.id, el);
                  else labels.current.delete(n.id);
                }}
                hidden
                data-graph-node={n.id}
                href={graphNodeHref(n)}
                title={n.title}
                onClick={(e) => anchorClick(e, n.id)}
                onPointerEnter={() => {
                  hoverRef.current = n.id;
                  scene.current?.setState({
                    ids: visibleIdsRef.current,
                    active:
                      (viewRef.current.mode === "inspect"
                        ? viewRef.current.focus
                        : null) ?? n.id,
                    paused: viewRef.current.paused,
                    reduced: reducedRef.current,
                  });
                }}
                onPointerLeave={() => {
                  if (hoverRef.current === n.id) hoverRef.current = null;
                  scene.current?.setState({
                    ids: visibleIdsRef.current,
                    active:
                      viewRef.current.mode === "inspect"
                        ? viewRef.current.focus
                        : null,
                    paused: viewRef.current.paused,
                    reduced: reducedRef.current,
                  });
                }}
                className={`sgm-label${n.noteLength || n.learning ? " has-note" : ""}${view.mode === "inspect" && n.id === view.focus ? " is-selected" : ""}`}
                style={
                  {
                    "--domain-color": domainColorById.get(n.domainId),
                  } as CSSProperties
                }
                aria-label={`${n.title}，${view.mode === "read" ? "打开知识正文" : "查看知识联系"}`}
              >
                <i />
                <span>{n.title}</span>
              </a>
            ))}
          </div>
          <div
            className="sgm-domain-labels"
            aria-hidden="true"
            hidden={unavailable || locked || !ready}
          >
            {graph.domains.map((d) => (
              <span
                key={d.id}
                ref={(el) => {
                  if (el) domainLabels.current.set(d.id, el);
                  else domainLabels.current.delete(d.id);
                }}
                hidden
                style={{ color: d.color }}
              >
                {d.title}
              </span>
            ))}
          </div>
          {!graph.nodes.length && !locked ? (
            <div className="sgm-empty">
              <span aria-hidden="true">✧</span>
              <h2>{personal ? "从你的第一个知识点开始" : "暂无已发布知识"}</h2>
              {personal && <a href="/knowledge">去整理知识</a>}
              <a href={personal ? "/star-map" : "/updates"}>
                {personal ? "探索公共知识" : "查看知识更新"}
              </a>
            </div>
          ) : !locked && !visible.length ? (
            <div className="sgm-empty">
              <h2>这个范围还没有知识点</h2>
              <p>可以切换领域或清空搜索。</p>
              <button onClick={reset}>返回全部知识</button>
            </div>
          ) : null}
          {!ready && !unavailable && !!graph.nodes.length && !locked && (
            <p className="sgm-loading" role="status">
              正在展开知识关系…
            </p>
          )}
          {unavailable && !locked && (
            <div className="sgm-empty">
              <h2>空间画面暂时不可用</h2>
              <p>仍可从列表打开所有知识和笔记。</p>
              <button onClick={openList}>打开知识列表</button>
            </div>
          )}
        </div>
        <div className="sgm-bottom-dock" data-scene-ui>
          <div
            className="sgm-mode"
            role="group"
            aria-label="节点操作"
            data-scene-ui
          >
            <button
              aria-pressed={view.mode === "read"}
              onClick={() => change({ mode: "read" })}
            >
              点击阅读
            </button>
            <button
              aria-pressed={view.mode === "inspect"}
              onClick={() => change({ mode: "inspect" })}
            >
              查看关系
            </button>
          </div>
          <span className="sgm-dock-sep" aria-hidden="true" />
          <div className="sgm-tools" data-scene-ui>
            {personal && (
              <button
                aria-pressed={view.notesOnly}
                onClick={() =>
                  change({ notesOnly: !view.notesOnly, focus: null })
                }
              >
                有笔记 {graph.nodes.filter((n) => n.noteLength > 0).length}
              </button>
            )}
            <button
              disabled={reduced || !ready || unavailable || locked}
              aria-pressed={view.paused || reduced}
              onClick={() => change({ paused: !view.paused })}
            >
              {reduced ? "已减少动画" : view.paused ? "开启漂移" : "暂停漂移"}
            </button>
            <div className="sgm-zoom">
              <button
                aria-label="缩小图谱"
                disabled={!ready || unavailable || locked}
                onClick={() => scene.current?.zoom(1 / 1.2)}
              >
                −
              </button>
              <span ref={zoomText}>100%</span>
              <button
                aria-label="放大图谱"
                disabled={!ready || unavailable || locked}
                onClick={() => scene.current?.zoom(1.2)}
              >
                ＋
              </button>
            </div>
            <button aria-label="回到全景" title="回到全景" onClick={reset}>
              ↺
            </button>
          </div>
          <span className="sgm-dock-sep sgm-dock-sep-legend" aria-hidden="true" />
          <div className="sgm-legend" data-scene-ui aria-label="知识关系图例">
            <span className="prior">⟶ 先修</span>
            <span className="application">⟶ 应用</span>
            <span>┄ 相关</span>
            {!personal && <span>— 包含</span>}
            {personal && <small>外圈：已留笔记，不代表掌握</small>}
          </div>
          <span className="sgm-dock-sep sgm-dock-sep-refresh" aria-hidden="true" />
          <div className="sgm-refresh" data-scene-ui>
            <button
              disabled={refreshing || locked}
              onClick={() => void refresh()}
            >
              {refreshing ? "正在读取…" : "刷新知识"}
            </button>
            <a href={personal ? "/knowledge" : "/updates"}>
              {personal ? "整理知识与关系" : "知识更新"}
            </a>
          </div>
        </div>
        {error && (
          <div className="sgm-alert" role="alert" data-scene-ui>
            <p>{error}</p>
            {locked ? (
              <a href={`/star-map?layer=${layer}`}>重新打开星图</a>
            ) : (
              <button onClick={() => void refresh()}>重试读取</button>
            )}
          </div>
        )}
        {inspecting && selected && (
          <KnowledgeDetail
            key={selected.id}
            graph={graph}
            selected={selected}
            cloudSignal={cloudMap.get(selected.id)}
            lens={lens}
            onNavigate={prepareNavigation}
            onClose={closeDetail}
            onLocate={(id) => {
              change({
                domain: "",
                course: "",
                track: "",
                detail: "concept",
                query: "",
                notesOnly: false,
                focus: id,
              });
              scene.current?.focusNode(id);
            }}
          />
        )}
      </section>
      <dialog
        className="sgm-list"
        ref={dialog}
        aria-labelledby="sgm-list-title"
        onClose={() => {
          setListOpen(false);
          if (document.activeElement?.id !== "sgm-detail-title")
            listButton.current?.focus();
        }}
      >
        <header>
          <div>
            <h2 id="sgm-list-title">知识列表</h2>
          </div>
          <button type="button" aria-label="关闭知识列表" onClick={closeList}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5" />
            </svg>
          </button>
        </header>
        <div className="sgm-list-scroll">
          {listOpen &&
            visible.slice(0, listLimit).map((n) => (
              <a
                key={n.id}
                href={graphNodeHref(n)}
                onClick={(e) => anchorClick(e, n.id)}
              >
                <span>
                  <strong>{n.title}</strong>
                  <small>{labelFor(n.domainId)}</small>
                </span>
                <span>
                  {n.kind === "course"
                    ? "查看课程 →"
                    : n.publicLesson
                      ? "阅读讲解 →"
                      : n.noteLength
                        ? "有笔记"
                        : "尚无笔记"}
                </span>
              </a>
            ))}
          {!visible.length && <p>当前范围没有匹配的知识。</p>}
          {visible.length > listLimit && (
            <button onClick={() => setListLimit((v) => v + 100)}>
              继续显示知识（还有 {visible.length - listLimit} 条）
            </button>
          )}
        </div>
      </dialog>
    </main>
  );
}
