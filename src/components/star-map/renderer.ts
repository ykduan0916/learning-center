import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  computeGraphCloud,
  type CloudNodeSignal,
  type KnowledgeGraph,
} from "@/lib/star-map/model";
import type { GraphPose } from "@/lib/star-map/view-state";
import { layoutGraph, seededRandom, type GraphLayout } from "./layout";

export type Projection = {
  id: string;
  x: number;
  y: number;
  visible: boolean;
  depth: number;
};
export type SceneState = {
  ids: Set<string>;
  active: string | null;
  paused: boolean;
  reduced: boolean;
};
type Callbacks = {
  frame: (nodes: Projection[], domains: Projection[], zoom: number) => void;
  activate: (id: string, event: PointerEvent) => void;
  ready: () => void;
  unavailable: () => void;
  settled: (pose: GraphPose) => void;
};
type FocusMotion = {
  start: number;
  /** ms; grows with travel distance so short hops stay brisk and long flights stay readable. */
  duration: number;
  /** Extra pull-back at mid-flight (fraction of the orbit radius) for long jumps. */
  lift: number;
  from: T.Vector3;
  to: T.Vector3;
  fromTarget: T.Vector3;
  toTarget: T.Vector3;
};
const unitZ = new T.Vector3(0, 0, 1);
/** Smootherstep: zero velocity and acceleration at both ends. */
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export class KnowledgeScene {
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(42, 1, 0.1, 5000);
  private renderer: T.WebGLRenderer;
  private controls: OrbitControls;
  private abort = new AbortController();
  private observer: ResizeObserver;
  private frame = 0;
  private rendering = false;
  private dirty = false;
  private disposed = false;
  private failed = false;
  private ready = false;
  private last = 0;
  private clock = 0;
  private draws = 0;
  private timings: number[] = [];
  private width = 1;
  private height = 1;
  private baseDistance = 320;
  private state: SceneState;
  private layout: GraphLayout = { nodes: [], centers: new Map() };
  private locations = new Map<string, T.Vector3>();
  private nodeById = new Map<string, KnowledgeGraph["nodes"][number]>();
  private cloud = new Map<string, CloudNodeSignal>();
  private neighborsByNode = new Map<string, Set<string>>();
  private precomputedEdgesByKind = new Map<
    KnowledgeGraph["relations"][number]["kind"],
    { fromId: string; toId: string; vertices: Float32Array }[]
  >();
  private scratchMatrix = new T.Matrix4();
  private scratchScale = new T.Vector3();
  private scratchQuat = new T.Quaternion();
  private scratchVec = new T.Vector3();
  private camForward = new T.Vector3();
  private camRight = new T.Vector3();
  private camUp = new T.Vector3();
  private core: T.InstancedMesh | null = null;
  private halos: T.Points | null = null;
  private rings: T.Points | null = null;
  private edges: T.LineSegments[] = [];
  private fog: T.Points | null = null;
  private dust: T.Points | null = null;
  private skyDome: T.Mesh | null = null;
  private skyMat: T.ShaderMaterial | null = null;
  private distantStars: T.Points | null = null;
  private distantStarMat: T.ShaderMaterial | null = null;
  private warpLines: T.LineSegments | null = null;
  private warpGeo: T.BufferGeometry | null = null;
  private warpSeeds: {
    rx: number;
    ry: number;
    z: number;
    speedScale: number;
    brightness: number;
  }[] = [];
  private warpBurst = 0;
  private drawerOpen = false;
  private drawerShiftPx = 0;
  private visibleIds: string[] = [];
  private textures: T.Texture[] = [];
  private raycaster = new T.Raycaster();
  private motion: FocusMotion | null = null;
  private zoomTarget: number | null = null;
  private initialPose: GraphPose | null;
  private changed = false;
  private projectionDirty = true;
  private pointers = new Set<number>();
  private multi = false;
  private moved = false;
  private pointerStart = { x: 0, y: 0 };
  private startNode: string | null = null;
  private scenePointer = false;
  constructor(
    private canvas: HTMLCanvasElement,
    private graph: KnowledgeGraph,
    private callbacks: Callbacks,
    state: SceneState,
    pose: GraphPose | null,
  ) {
    this.state = state;
    this.initialPose = pose;
    this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor("#02050c", 1);
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    const surface = canvas.parentElement!,
      signal = this.abort.signal;
    surface.addEventListener(
      "pointerdown",
      (e) => {
        const target = e.target as HTMLElement,
          label = target.closest<HTMLElement>("[data-graph-node]");
        this.startNode = label?.dataset.graphNode ?? null;
        this.scenePointer = !!label || target === canvas;
        if (!this.scenePointer) {
          e.stopPropagation();
          return;
        }
        if (!this.pointers.size) {
          this.moved = false;
          this.multi = false;
        }
        this.pointers.add(e.pointerId);
        this.multi ||= this.pointers.size > 1;
        this.pointerStart = { x: e.clientX, y: e.clientY };
      },
      { capture: true, signal },
    );
    surface.addEventListener(
      "pointermove",
      (e) => {
        if (
          this.pointers.has(e.pointerId) &&
          Math.hypot(
            e.clientX - this.pointerStart.x,
            e.clientY - this.pointerStart.y,
          ) > 6
        )
          this.moved = true;
      },
      { capture: true, signal },
    );
    surface.addEventListener(
      "pointercancel",
      (e) => {
        this.pointers.delete(e.pointerId);
        this.moved = true;
      },
      { capture: true, signal },
    );
    surface.addEventListener(
      "click",
      (e) => {
        if (e.detail > 0 && this.scenePointer) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true, signal },
    );
    surface.addEventListener(
      "contextmenu",
      (e) => {
        if ((e.target as HTMLElement).closest("a")) e.stopPropagation();
      },
      { capture: true, signal },
    );
    // Consume only wheel here; OrbitControls keeps native pinch and rotation.
    surface.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.motion = null;
        const delta =
          e.deltaY *
          (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.height : 1);
        this.zoom(Math.exp(-Math.max(-160, Math.min(160, delta)) * 0.0018));
      },
      { capture: true, passive: false, signal },
    );
    this.controls = new OrbitControls(this.camera, surface);
    this.controls.enableDamping = !state.reduced;
    this.controls.dampingFactor = 0.1;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 45;
    this.controls.maxDistance = 1400;
    this.controls.addEventListener("change", () => {
      this.changed = true;
      this.projectionDirty = true;
      this.invalidate();
    });
    this.controls.addEventListener("start", () => {
      this.motion = null;
      this.zoomTarget = null;
    });
    surface.addEventListener(
      "pointerup",
      (e) => {
        this.pointers.delete(e.pointerId);
        if (e.button !== 0 || !this.scenePointer || this.moved || this.multi)
          return;
        const id = this.startNode ?? this.hit(e.clientX, e.clientY);
        if (id) this.callbacks.activate(id, e);
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (!e.buttons)
          canvas.style.cursor = this.hit(e.clientX, e.clientY)
            ? "pointer"
            : "grab";
      },
      { signal },
    );
    canvas.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        this.failed = true;
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        callbacks.unavailable();
      },
      { signal },
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) {
          cancelAnimationFrame(this.frame);
          this.frame = 0;
          this.last = 0;
        } else this.invalidate();
      },
      { signal },
    );
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(surface);
    this.resize();
    void this.prepare().catch((e) => {
      if (e?.name !== "AbortError" && !this.disposed) {
        this.failed = true;
        callbacks.unavailable();
      }
    });
  }
  private texture(kind: "glow" | "ring" | "fog") {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    if (kind === "ring") {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(64, 64, 45, 0, Math.PI * 2);
      ctx.stroke();
    } else if (kind === "glow") {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 63);
      g.addColorStop(0, "#ffffffee");
      g.addColorStop(0.12, "#ffffff88");
      g.addColorStop(0.35, "#ffffff25");
      g.addColorStop(1, "#ffffff00");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    } else {
      const random = seededRandom(812);
      for (let i = 0; i < 65; i++) {
        const x = 32 + random() * 64,
          y = 32 + random() * 64,
          r = 10 + random() * 24;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "#ffffff1c");
        g.addColorStop(1, "#ffffff00");
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = "destination-in";
      const g = ctx.createRadialGradient(64, 64, 16, 64, 64, 64);
      g.addColorStop(0, "white");
      g.addColorStop(1, "transparent");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
    const texture = new T.CanvasTexture(canvas);
    this.textures.push(texture);
    return texture;
  }
  private points(
    positions: number[],
    colors: number[],
    size: number,
    map: T.Texture,
    opacity: number,
  ) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    return new T.Points(
      geometry,
      new T.PointsMaterial({
        size,
        map,
        transparent: true,
        opacity,
        vertexColors: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
  }
  private async prepare() {
    this.layout = await layoutGraph(this.graph, this.abort.signal);
    if (this.disposed) return;
    this.locations = new Map(
      this.layout.nodes.map((n) => [n.id, new T.Vector3(n.x, n.y, n.z)]),
    );
    this.nodeById = new Map(this.graph.nodes.map((n) => [n.id, n]));
    this.cloud = computeGraphCloud(this.graph);
    this.neighborsByNode.clear();
    for (const r of this.graph.relations) {
      let fromSet = this.neighborsByNode.get(r.fromId);
      if (!fromSet) {
        fromSet = new Set<string>([r.fromId]);
        this.neighborsByNode.set(r.fromId, fromSet);
      }
      fromSet.add(r.toId);
      let toSet = this.neighborsByNode.get(r.toId);
      if (!toSet) {
        toSet = new Set<string>([r.toId]);
        this.neighborsByNode.set(r.toId, toSet);
      }
      toSet.add(r.fromId);
    }
    this.precomputeEdgeCurves();
    const colorByDomain = new Map(
      this.graph.domains.map((d) => [d.id, new T.Color(d.color)]),
    );
    this.core = new T.InstancedMesh(
      new T.SphereGeometry(1.25, 10, 7),
      new T.MeshBasicMaterial(),
      Math.max(1, this.graph.nodes.length),
    );
    this.core.frustumCulled = false;
    this.scene.add(this.core);
    this.halos = this.points([], [], 12, this.texture("glow"), 0.65);
    this.rings = this.points([], [], 6, this.texture("ring"), 0.75);
    this.scene.add(this.halos, this.rings);
    const random = seededRandom(718),
      normal = () =>
        Math.sqrt(-2 * Math.log(Math.max(1e-9, random()))) *
        Math.cos(2 * Math.PI * random());
    const dust: number[] = [],
      dc: number[] = [],
      fog: number[] = [],
      fc: number[] = [];
    const total = Math.min(
      3600,
      Math.max(900, this.graph.nodes.length * 16),
    );
    for (let i = 0; i < total && this.layout.nodes.length; i++) {
      const n =
          this.layout.nodes[Math.floor(random() * this.layout.nodes.length)],
        color = colorByDomain.get(n.domain)!;
      dust.push(n.x + normal() * 14, n.y + normal() * 12, n.z + normal() * 13);
      dc.push(color.r, color.g, color.b);
    }
    for (const [id, p] of this.layout.centers) {
      const color = colorByDomain.get(id)!;
      for (let i = 0; i < 4; i++) {
        fog.push(p.x + normal() * 11, p.y + normal() * 10, p.z + normal() * 13);
        fc.push(color.r, color.g, color.b);
      }
    }
    this.dust = this.points(dust, dc, 1.15, this.textures[0], 0.42);
    this.fog = this.points(fog, fc, 92, this.texture("fog"), 0.22);
    this.scene.add(this.dust, this.fog);
    this.initCosmicBackdrop(random);
    this.ready = true;
    this.updateObjects();
    if (this.initialPose) {
      this.restorePose(this.initialPose);
    } else if (!this.state.reduced && !this.state.paused) {
      // 超空间跳跃切入（Hyperspace Jump）：从远方深空沿透视轴平滑飞入知识星云，680ms 内精准停稳
      const dir = new T.Vector3(0.17, 0.16, 1).normalize();
      const target = new T.Vector3();
      const farPos = dir.clone().multiplyScalar(this.baseDistance * 2.1);
      const restPos = dir.clone().multiplyScalar(this.baseDistance);
      this.camera.position.copy(farPos);
      this.controls.target.copy(target);
      this.controls.update();
      this.motion = {
        start: performance.now(),
        duration: 680,
        lift: 0,
        from: farPos,
        to: restPos,
        fromTarget: target.clone(),
        toTarget: target,
      };
      this.warpBurst = 1.0;
    } else {
      this.home(true);
    }
    this.initialPose = null;
    this.canvas.dataset.renderer = "webgl";
    this.callbacks.ready();
    this.invalidate();
  }
  /**
   * 融合 procedural-stars-threejs 与 threejs-shaders：
   * 构建三层统一三维宇宙背景（GLSL 实时流体银河与暗尘星云天球 + 黑体光谱多频闪烁深空星海 + GPU 三维超空间穿梭星流），
   * 与前景静止的知识星团和星云光雾共享同一台三维透视摄像机。
   */
  private initCosmicBackdrop(random: () => number) {
    // 1. GLSL 域扭曲流体银河与深空暗尘星云天球（亮度严格克制在深邃天文夜空区间，绝不糊成发灰纯色）
    const skyGeo = new T.SphereGeometry(2200, 48, 32);
    this.skyMat = new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldDir;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
                mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
                mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }

        float fbm(vec3 p) {
          float s = 0.0;
          float a = 0.52;
          for (int i = 0; i < 5; i++) {
            s += a * noise3(p);
            p = p * 2.04 + vec3(1.7, -1.2, 0.9);
            a *= 0.5;
          }
          return s;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float t = uTime * 0.05;
          float tilt = 0.42;
          float galLat = dir.y * cos(tilt) - dir.z * sin(tilt);
          float band = exp(-galLat * galLat * 5.8);

          vec3 p = dir * 2.4;
          vec3 q = vec3(
            fbm(p + vec3(t, -t * 0.6, 0.0)),
            fbm(p + vec3(-t * 0.5, t * 0.8, 3.1)),
            fbm(p + vec3(1.4, 2.2, t * 0.4))
          );
          float flow = fbm(p * 1.45 + q * 1.55 + vec3(t * 0.4, 0.0, -t * 0.3));
          float dust = smoothstep(0.42, 0.68, fbm(dir * 5.2 + vec3(0.0, t * 0.35, 2.1)));
          float nebulaMask = smoothstep(0.28, 0.78, flow) * (0.28 + 0.95 * band) * (1.0 - dust * 0.72);

          vec3 voidCol = vec3(0.005, 0.011, 0.024);
          vec3 deepIndigo = vec3(0.016, 0.038, 0.098);
          vec3 abyssTeal = vec3(0.010, 0.062, 0.092);
          vec3 subtleViolet = vec3(0.044, 0.022, 0.088);

          vec3 nebCol = mix(deepIndigo, abyssTeal, smoothstep(0.32, 0.68, q.x));
          nebCol = mix(nebCol, subtleViolet, smoothstep(0.55, 0.85, q.y) * 0.48);

          vec3 finalCol = min(voidCol + nebCol * nebulaMask * 0.82, vec3(0.115, 0.145, 0.19));
          gl_FragColor = vec4(finalCol, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.skyDome = new T.Mesh(skyGeo, this.skyMat);
    this.skyDome.renderOrder = -3;
    this.scene.add(this.skyDome);

    // 2. 黑体光谱多频闪烁深空恒星海（2,400 颗锐利冷白/微暖针点星光，零彩色大圆点干扰）
    const distantCount = 2400;
    const starPos = new Float32Array(distantCount * 3);
    const starData = new Float32Array(distantCount * 4);
    const palette: readonly [number, number, number][] = [
      [0.68, 0.82, 1.0],
      [0.92, 0.96, 1.0],
      [1.0, 0.95, 0.86],
      [1.0, 0.87, 0.72],
    ];
    for (let i = 0; i < distantCount; i++) {
      const u = random();
      const v = random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 1050 + random() * 820;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      starPos[i * 3 + 2] = r * Math.cos(phi);
      const spec = palette[Math.floor(random() * palette.length)]!;
      starData[i * 4] = spec[0];
      starData[i * 4 + 1] = spec[1];
      starData[i * 4 + 2] = spec[2];
      starData[i * 4 + 3] = 0.65 + Math.pow(random(), 0.55) * 3.3;
    }
    const distantGeo = new T.BufferGeometry();
    distantGeo.setAttribute("position", new T.BufferAttribute(starPos, 3));
    distantGeo.setAttribute("aStarData", new T.BufferAttribute(starData, 4));
    this.distantStarMat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(devicePixelRatio, 2) },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aStarData;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vBrightness;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        void main() {
          vec3 starColor = aStarData.rgb;
          float mag = aStarData.w;
          float brightness = pow(2.512, -mag) * 0.92;
          float phase = hash(position.xy * 0.01) * 6.28318;
          float twinkle = 1.0
            + sin(uTime * 2.1 + phase) * 0.16
            + sin(uTime * 4.9 + phase * 1.9) * 0.08;
          float twinkleAmt = mix(1.0, twinkle, clamp(1.0 - brightness * 0.5, 0.25, 1.0));

          vColor = starColor;
          vBrightness = brightness * twinkleAmt;

          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp(3.6 * pow(brightness, 0.45) * twinkleAmt * uPixelRatio, 1.0, 4.8);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vBrightness;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          float core = smoothstep(0.5, 0.06, d);
          float glow = exp(-d * d * 18.0) * 0.55;
          float spike = 0.0;
          if (vBrightness > 0.42) {
            float angle = atan(c.y, c.x);
            spike = pow(abs(cos(angle * 2.0)), 28.0) * max(0.0, 1.0 - d * 2.4) * 0.26;
          }
          float alpha = (core + glow + spike) * clamp(vBrightness * 1.12, 0.08, 0.82);
          gl_FragColor = vec4(vColor * 0.72, alpha);
        }
      `,
    });
    this.distantStars = new T.Points(distantGeo, this.distantStarMat);
    this.distantStars.renderOrder = -2;
    this.scene.add(this.distantStars);

    // 3. GPU 3D 超空间跳跃与持续星空渐进穿梭光束（620 条冷白微青细丝，绕开中心阅读区）
    const warpCount = 620;
    this.warpSeeds = Array.from({ length: warpCount }, () => {
      const angle = random() * Math.PI * 2;
      const radial = 105 + Math.pow(random(), 0.75) * 620;
      return {
        rx: Math.cos(angle) * radial,
        ry: Math.sin(angle) * radial * 0.72,
        z: random() * 1400 + 20,
        speedScale: 0.75 + random() * 0.65,
        brightness: 0.35 + random() * 0.65,
      };
    });
    const warpPositions = new Float32Array(warpCount * 2 * 3);
    const warpColors = new Float32Array(warpCount * 2 * 3);
    this.warpGeo = new T.BufferGeometry();
    this.warpGeo.setAttribute("position", new T.BufferAttribute(warpPositions, 3));
    this.warpGeo.setAttribute("color", new T.BufferAttribute(warpColors, 3));
    const warpMat = new T.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: T.AdditiveBlending,
      depthWrite: false,
    });
    this.warpLines = new T.LineSegments(this.warpGeo, warpMat);
    this.warpLines.frustumCulled = false;
    this.warpLines.renderOrder = -1;
    this.scene.add(this.warpLines);
  }
  private updateWarpStream(dtSec: number) {
    if (!this.warpGeo || !this.warpLines) return;
    if (this.state.reduced) {
      this.warpLines.visible = false;
      return;
    }
    this.warpLines.visible = true;
    this.camera.getWorldDirection(this.camForward);
    this.camRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    this.camUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();

    if (!this.state.paused) {
      this.warpBurst *= Math.pow(0.06, dtSec);
      if (this.warpBurst < 0.002) this.warpBurst = 0;
    }

    const baseSpeed = this.state.paused ? 0 : 88 + this.warpBurst * 540;
    const trailLen = this.state.paused ? 14 : 20 + this.warpBurst * 155;
    const posArr = this.warpGeo.attributes.position.array as Float32Array;
    const colArr = this.warpGeo.attributes.color.array as Float32Array;
    const fx = this.camForward.x,
      fy = this.camForward.y,
      fz = this.camForward.z;
    const rx = this.camRight.x,
      ry = this.camRight.y,
      rz = this.camRight.z;
    const ux = this.camUp.x,
      uy = this.camUp.y,
      uz = this.camUp.z;
    const cx = this.camera.position.x,
      cy = this.camera.position.y,
      cz = this.camera.position.z;

    for (let i = 0; i < this.warpSeeds.length; i++) {
      const s = this.warpSeeds[i]!;
      if (baseSpeed > 0) {
        s.z -= baseSpeed * s.speedScale * dtSec;
        if (s.z < 14) {
          s.z = 1260 + ((i * 37) % 220);
        }
      }
      const headDepth = s.z;
      const tailDepth = s.z + trailLen * s.speedScale;
      const idx = i * 6;
      posArr[idx] = cx + fx * tailDepth + rx * s.rx + ux * s.ry;
      posArr[idx + 1] = cy + fy * tailDepth + ry * s.rx + uy * s.ry;
      posArr[idx + 2] = cz + fz * tailDepth + rz * s.rx + uz * s.ry;
      posArr[idx + 3] = cx + fx * headDepth + rx * s.rx + ux * s.ry;
      posArr[idx + 4] = cy + fy * headDepth + ry * s.rx + uy * s.ry;
      posArr[idx + 5] = cz + fz * headDepth + rz * s.rx + uz * s.ry;

      const closeness = Math.max(0, Math.min(1, 1 - headDepth / 1400));
      const headI = closeness * s.brightness * (0.46 + this.warpBurst * 0.54);
      colArr[idx] = 0;
      colArr[idx + 1] = 0;
      colArr[idx + 2] = 0;
      colArr[idx + 3] = 0.45 * headI;
      colArr[idx + 4] = 0.62 * headI;
      colArr[idx + 5] = 0.78 * headI;
    }
    this.warpGeo.attributes.position.needsUpdate = true;
    this.warpGeo.attributes.color.needsUpdate = true;
  }
  private precomputeEdgeCurves() {
    this.precomputedEdgesByKind.clear();
    for (const kind of [
      "prerequisite",
      "application",
      "related",
      "contains",
    ] as const) {
      this.precomputedEdgesByKind.set(kind, []);
    }
    const up = new T.Vector3(0, 1, 0);
    for (const [i, r] of this.graph.relations.entries()) {
      const a = this.locations.get(r.fromId),
        b = this.locations.get(r.toId);
      if (!a || !b) continue;
      const mid = a.clone().add(b).multiplyScalar(0.5),
        normal = b
          .clone()
          .sub(a)
          .cross(new T.Vector3(Math.sin(i * 2.3), 1, Math.cos(i * 1.7)))
          .normalize();
      mid.addScaledVector(normal, a.distanceTo(b) * 0.13);
      const curve = new T.QuadraticBezierCurve3(a, mid, b);
      const segments = r.kind === "contains" ? 6 : 10;
      const points = curve.getPoints(segments);
      const coords: number[] = [];
      const add = (p: T.Vector3) => {
        coords.push(p.x, p.y, p.z);
      };
      for (let j = 1; j < points.length; j++) {
        add(points[j - 1]!);
        add(points[j]!);
      }
      if (r.kind === "prerequisite" || r.kind === "application") {
        const at = curve.getPoint(0.65),
          t = curve.getTangent(0.65),
          side = t.clone().cross(up).normalize();
        for (const sign of [-1, 1]) {
          add(at);
          add(
            at
              .clone()
              .addScaledVector(t, -2)
              .addScaledVector(side, sign * 0.9),
          );
        }
      }
      this.precomputedEdgesByKind.get(r.kind)!.push({
        fromId: r.fromId,
        toId: r.toId,
        vertices: new Float32Array(coords),
      });
    }
  }
  private replacePoints(
    points: T.Points,
    positions: number[],
    colors: number[],
  ) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    points.geometry.dispose();
    points.geometry = geometry;
  }
  private updateObjects() {
    if (!this.ready || !this.core || !this.halos || !this.rings) return;
    const { ids, active } = this.state,
      neighbors = active
        ? (this.neighborsByNode.get(active) ?? new Set<string>([active]))
        : new Set<string>();
    const colors = new Map(
      this.graph.domains.map((d) => [d.id, new T.Color(d.color)]),
    );
    const cloud = this.cloud.size ? this.cloud : computeGraphCloud(this.graph);
    const matrix = this.scratchMatrix,
      scale = this.scratchScale,
      rotation = this.scratchQuat;
    const hp: number[] = [],
      hc: number[] = [],
      rp: number[] = [],
      rc: number[] = [];
    this.visibleIds = [];
    for (const n of this.graph.nodes) {
      if (!ids.has(n.id)) continue;
      const p = this.locations.get(n.id)!,
        baseColor = colors.get(n.domainId)!,
        sig = cloud.get(n.id),
        tier = sig?.structureTier ?? 3;
      const dim = active && n.id !== active && !neighbors.has(n.id) ? 0.38 : 1;
      const cr = baseColor.r * dim,
        cg = baseColor.g * dim,
        cb = baseColor.b * dim;
      const tierScale = tier === 1 ? 1.35 : tier === 2 ? 1.15 : tier === 3 ? 0.95 : 0.78;
      scale.setScalar(
        (n.id === active ? 1.65 : 1) *
          (n.kind === "course" ? 1.55 : n.kind === "concept" ? 0.68 : 1) *
          tierScale,
      );
      matrix.compose(p, rotation, scale);
      this.core.setMatrixAt(this.visibleIds.length, matrix);
      this.core.setColorAt(
        this.visibleIds.length,
        new T.Color(cr, cg, cb),
      );
      this.visibleIds.push(n.id);
      hp.push(p.x, p.y, p.z);
      hc.push(cr, cg, cb);
      if (sig?.status === "blocker") {
        rp.push(p.x, p.y, p.z);
        rc.push(0.98, 0.68, 0.25);
      } else if (n.noteLength > 0 || n.learning || sig?.noted) {
        rp.push(p.x, p.y, p.z);
        rc.push(0.7, 0.85, 1);
      }
    }
    this.core.count = this.visibleIds.length;
    this.core.instanceMatrix.needsUpdate = true;
    this.core.computeBoundingSphere();
    if (this.core.instanceColor) this.core.instanceColor.needsUpdate = true;
    this.replacePoints(this.halos, hp, hc);
    this.replacePoints(this.rings, rp, rc);
    for (const edge of this.edges) {
      this.scene.remove(edge);
      edge.geometry.dispose();
      (edge.material as T.Material).dispose();
    }
    this.edges = [];
    const currentZoom = this.pose().zoom;
    const overviewCloud = !active && currentZoom < 1.45;
    for (const kind of ["prerequisite", "application", "related", "contains"] as const) {
      const preEdges = this.precomputedEdgesByKind.get(kind) ?? [];
      const activeEdges: { vertices: Float32Array; factor: number }[] = [];
      let totalFloats = 0;
      for (let i = 0; i < preEdges.length; i++) {
        const e = preEdges[i]!;
        if (!ids.has(e.fromId) || !ids.has(e.toId)) continue;
        const factor = active
          ? e.fromId === active || e.toId === active
            ? 1.75
            : 0.08
          : overviewCloud
            ? kind === "contains"
              ? 0.25
              : 0.65
            : 1;
        activeEdges.push({ vertices: e.vertices, factor });
        totalFloats += e.vertices.length;
      }
      const vertices = new Float32Array(totalFloats);
      const cs = new Float32Array(totalFloats);
      const base = new T.Color(
        kind === "prerequisite"
          ? "#e5bd82"
          : kind === "application"
            ? "#80caba"
            : "#829fca",
      );
      let offset = 0;
      for (let i = 0; i < activeEdges.length; i++) {
        const { vertices: ev, factor } = activeEdges[i]!;
        vertices.set(ev, offset);
        const r = base.r * factor,
          g = base.g * factor,
          b = base.b * factor;
        for (let k = offset; k < offset + ev.length; k += 3) {
          cs[k] = r;
          cs[k + 1] = g;
          cs[k + 2] = b;
        }
        offset += ev.length;
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute(
        "position",
        new T.BufferAttribute(vertices, 3),
      );
      geometry.setAttribute("color", new T.BufferAttribute(cs, 3));
      const material =
        kind === "related"
          ? new T.LineDashedMaterial({
              vertexColors: true,
              transparent: true,
              opacity: active ? 0.55 : overviewCloud ? 0.14 : 0.35,
              dashSize: 1.8,
              gapSize: 1.2,
              depthWrite: false,
            })
          : new T.LineBasicMaterial({
              vertexColors: true,
              transparent: true,
              opacity:
                kind === "contains"
                  ? active
                    ? 0.32
                    : overviewCloud
                      ? 0.05
                      : 0.2
                  : active
                    ? 0.82
                    : overviewCloud
                      ? 0.18
                      : 0.55,
              depthWrite: false,
            });
      const line = new T.LineSegments(geometry, material);
      if (kind === "related") line.computeLineDistances();
      line.renderOrder = 2;
      this.edges.push(line);
      this.scene.add(line);
    }
  }
  private hit(x: number, y: number) {
    if (!this.core || !this.ready) return null;
    const bounds = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(
      new T.Vector2(
        ((x - bounds.left) / bounds.width) * 2 - 1,
        (-(y - bounds.top) / bounds.height) * 2 + 1,
      ),
      this.camera,
    );
    const hit = this.raycaster.intersectObject(this.core)[0];
    if (hit?.instanceId !== undefined)
      return this.visibleIds[hit.instanceId] ?? null;
    // The luminous core has a small, predictable pointer target in screen space.
    // This only selects actual visible knowledge, never decorative dust.
    let closest: { id: string; distance: number } | null = null;
    for (const id of this.visibleIds) {
      const p = this.project(id, this.locations.get(id)!);
      const distance = Math.hypot(
        p.x - (x - bounds.left),
        p.y - (y - bounds.top),
      );
      if (
        p.visible &&
        distance <= 9 &&
        (!closest || distance < closest.distance)
      )
        closest = { id, distance };
    }
    return closest?.id ?? null;
  }
  private applyCameraViewOffset() {
    if (this.width <= 0 || this.height <= 0) return;
    const shift = this.width >= 1024 ? Math.round(this.drawerShiftPx) : 0;
    if (shift > 0) {
      this.camera.setViewOffset(
        this.width,
        this.height,
        shift,
        0,
        this.width,
        this.height,
      );
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }
  setDrawerOffset(open: boolean) {
    if (this.drawerOpen === open) return;
    this.drawerOpen = open;
    if (this.state.reduced) {
      this.drawerShiftPx = open && this.width >= 1024 ? 176 : 0;
      this.applyCameraViewOffset();
    }
    this.projectionDirty = true;
    this.invalidate();
  }
  private resize() {
    const prior = this.baseDistance;
    const bounds = this.canvas.parentElement!.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    this.width = bounds.width;
    this.height = bounds.height;
    this.renderer.setSize(this.width, this.height, false);
    if (this.width < 1024) this.drawerShiftPx = 0;
    this.applyCameraViewOffset();
    this.baseDistance = Math.max(320, 260 / this.camera.aspect);
    this.controls.minDistance = Math.max(45, this.baseDistance / 8);
    this.controls.maxDistance = Math.min(1400, this.baseDistance / 0.2);
    this.projectionDirty = true;
    if (this.ready) {
      const ratio = this.baseDistance / prior;
      const rescale = (position: T.Vector3, target: T.Vector3) =>
        position.sub(target).multiplyScalar(ratio).add(target);
      rescale(this.camera.position, this.controls.target);
      if (this.motion) {
        rescale(this.motion.from, this.motion.fromTarget);
        rescale(this.motion.to, this.motion.toTarget);
      }
      if (this.zoomTarget !== null) this.zoomTarget *= ratio;
      this.controls.update();
    } else this.home(true);
    this.invalidate();
  }
  setState(next: SceneState) {
    this.projectionDirty = true;
    const changed =
      next.active !== this.state.active ||
      next.ids.size !== this.state.ids.size ||
      [...next.ids].some((id) => !this.state.ids.has(id));
    this.state = next;
    this.controls.enableDamping = !next.reduced;
    if (next.reduced) {
      if (this.motion) {
        this.camera.position.copy(this.motion.to);
        this.controls.target.copy(this.motion.toTarget);
        this.motion = null;
      }
      if (this.zoomTarget !== null) {
        this.setDistance(this.zoomTarget);
        this.zoomTarget = null;
      }
      this.controls.update();
    }
    if (changed) this.updateObjects();
    this.invalidate();
  }
  private move(position: T.Vector3, target: T.Vector3, immediate = false) {
    this.zoomTarget = null;
    // Clear residual drag inertia without painting an intermediate camera pose.
    // A newly requested focus must begin exactly where the user left the camera.
    const currentPosition = this.camera.position.clone();
    const currentTarget = this.controls.target.clone();
    const damping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.camera.position.copy(currentPosition);
    this.controls.target.copy(currentTarget);
    this.controls.update();
    this.controls.enableDamping = damping;
    if (immediate || this.state.reduced) {
      this.motion = null;
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.update();
      this.changed = true;
    } else {
      const fromRadius = this.camera.position.distanceTo(this.controls.target),
        toRadius = position.distanceTo(target),
        travel =
          this.controls.target.distanceTo(target) +
          Math.abs(fromRadius - toRadius) * 0.5 +
          this.camera.position.distanceTo(position) * 0.25,
        scale = Math.max(1, Math.max(fromRadius, toRadius));
      this.motion = {
        start: performance.now(),
        duration: Math.min(
          1100,
          Math.max(450, 420 + 260 * Math.log2(1 + travel / (0.25 * this.baseDistance))),
        ),
        lift: Math.min(0.32, this.controls.target.distanceTo(target) / (3 * scale)),
        from: this.camera.position.clone(),
        to: position,
        fromTarget: this.controls.target.clone(),
        toTarget: target,
      };
    }
    this.invalidate();
  }
  home(immediate = false) {
    this.move(
      new T.Vector3(0.17, 0.16, 1)
        .normalize()
        .multiplyScalar(this.baseDistance),
      new T.Vector3(),
      immediate,
    );
  }
  focusNode(id: string) {
    const p = this.locations.get(id);
    if (!p) return;
    const node = this.graph.nodes.find(n => n.id === id);
    let distance = this.width < 620 ? 170 : 200;
    let target = p.clone();
    if (node?.courseId) {
      const group = this.graph.nodes.filter(n => n.courseId === node.courseId)
        .flatMap(n => { const point = this.locations.get(n.id); return point ? [point] : []; });
      if (node.kind === "course" && group.length) {
        target = group.reduce((sum, point) => sum.add(point), new T.Vector3()).divideScalar(group.length);
        const radius = Math.max(12, ...group.map(point => point.distanceTo(target)));
        distance = Math.max(45, Math.min(170, radius / Math.tan(T.MathUtils.degToRad(this.camera.fov / 2)) * (this.width < 620 ? 1.8 : 1.35)));
      } else distance = this.width < 620 ? 75 : 65;
    }
    const direction = this.camera.position
      .clone()
      .sub(this.controls.target)
      .normalize();
    this.move(
      target.clone().addScaledVector(direction, distance),
      target,
    );
    if (!this.state.reduced && !this.state.paused) {
      this.warpBurst = Math.max(this.warpBurst, 0.5);
    }
  }
  focusDomain(id: string) {
    const p = this.layout.centers.get(id);
    if (!p) {
      this.home();
      return;
    }
    const point = new T.Vector3(p.x, p.y, p.z),
      dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.move(point.clone().addScaledVector(dir, 220), point);
    if (!this.state.reduced && !this.state.paused) {
      this.warpBurst = Math.max(this.warpBurst, 0.65);
    }
  }
  private setDistance(distance: number) {
    const dir = this.camera.position
      .clone()
      .sub(this.controls.target)
      .normalize();
    this.camera.position
      .copy(this.controls.target)
      .addScaledVector(dir, distance);
    this.controls.update();
    this.changed = true;
  }
  zoom(factor: number) {
    this.motion = null;
    const current =
      this.zoomTarget ?? this.camera.position.distanceTo(this.controls.target);
    const target = Math.max(
      this.controls.minDistance,
      Math.min(this.controls.maxDistance, current / factor),
    );
    if (this.state.reduced) {
      this.setDistance(target);
      this.zoomTarget = null;
    } else {
      this.zoomTarget = target;
      if (factor > 1 && !this.state.paused) {
        this.warpBurst = Math.max(this.warpBurst, 0.3);
      }
    }
    this.invalidate();
  }
  pose(): GraphPose {
    return {
      direction: this.camera.position
        .clone()
        .sub(this.controls.target)
        .normalize()
        .toArray(),
      target: this.controls.target.toArray(),
      zoom: Math.max(
        0.2,
        Math.min(
          8,
          this.baseDistance /
            Math.max(1, this.camera.position.distanceTo(this.controls.target)),
        ),
      ),
    };
  }
  private restorePose(pose: GraphPose) {
    this.move(
      new T.Vector3(...pose.target).addScaledVector(
        new T.Vector3(...pose.direction).normalize(),
        Math.max(45, Math.min(1400, this.baseDistance / pose.zoom)),
      ),
      new T.Vector3(...pose.target),
      true,
    );
  }
  private project(id: string, p: T.Vector3): Projection {
    const v = this.scratchVec.copy(p).project(this.camera);
    return {
      id,
      x: ((v.x + 1) * this.width) / 2,
      y: ((1 - v.y) * this.height) / 2,
      depth: v.z,
      visible: v.z > -1 && v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1,
    };
  }
  private limitProjectedSizes() {
    if (!this.core) return;
    // Keep the spatial layout, but keep close-up stars from covering their neighbours.
    this.camera.updateMatrixWorld();
    const matrix = this.scratchMatrix,
      scale = this.scratchScale,
      rotation = this.scratchQuat,
      vec = this.scratchVec;
    const pixelToWorld =
      (2 * Math.tan(T.MathUtils.degToRad(this.camera.fov / 2))) / this.height;
    const byId = this.nodeById;
    const invCam = this.camera.matrixWorldInverse;
    for (let i = 0; i < this.visibleIds.length; i++) {
      const id = this.visibleIds[i]!;
      const n = byId.get(id)!,
        p = this.locations.get(id)!;
      const depth = Math.max(0.1, -vec.copy(p).applyMatrix4(invCam).z);
      const normal =
        (id === this.state.active ? 1.6 : 1) *
        (n.kind === "course" ? 1.7 : n.kind === "concept" ? 0.65 : 1);
      const radius = n.kind === "course" ? 12 : n.kind === "concept" ? 5 : 8;
      scale.setScalar(Math.min(normal, (radius * depth * pixelToWorld) / 1.25));
      matrix.compose(p, rotation, scale);
      this.core.setMatrixAt(i, matrix);
    }
    this.core.instanceMatrix.needsUpdate = true;
    const closeUp = Math.min(
      1,
      this.camera.position.distanceTo(this.controls.target) / this.baseDistance,
    );
    if (this.dust) (this.dust.material as T.PointsMaterial).size = 1.6 * Math.sqrt(closeUp);
    if (this.halos) (this.halos.material as T.PointsMaterial).size = 12 * Math.sqrt(closeUp);
    if (this.rings) (this.rings.material as T.PointsMaterial).size = 6 * Math.sqrt(closeUp);
  }
  private tick = (now: number) => {
    this.frame = 0;
    if (this.disposed || this.failed || document.hidden) return;
    this.rendering = true;
    this.dirty = false;
    const start = performance.now(),
      dt = Math.min(50, Math.max(1, now - (this.last || now - 16)));
    this.last = now;
    if (this.motion) {
      const m = this.motion,
        t = Math.min(1, (now - m.start) / m.duration),
        ease = smoother(t);
      // Orbit around the moving target instead of cutting straight through the cloud:
      // interpolate the viewing direction on the sphere and the radius separately.
      this.controls.target.lerpVectors(m.fromTarget, m.toTarget, ease);
      const fromOffset = m.from.clone().sub(m.fromTarget),
        toOffset = m.to.clone().sub(m.toTarget),
        fromLength = fromOffset.length(),
        toLength = toOffset.length();
      if (t === 1 || fromLength < 1e-6 || toLength < 1e-6) {
        this.camera.position.lerpVectors(m.from, m.to, ease);
        if (t === 1) {
          this.camera.position.copy(m.to);
          this.controls.target.copy(m.toTarget);
        }
      } else {
        const a = fromOffset.divideScalar(fromLength),
          b = toOffset.divideScalar(toLength),
          turn = new T.Quaternion().slerpQuaternions(
            new T.Quaternion(),
            new T.Quaternion().setFromUnitVectors(a, b.dot(a) < -0.9999 ? unitZ : b),
            ease,
          ),
          radius =
            T.MathUtils.lerp(fromLength, toLength, ease) *
            (1 + m.lift * Math.sin(Math.PI * ease));
        this.camera.position
          .copy(a.applyQuaternion(turn))
          .multiplyScalar(radius)
          .add(this.controls.target);
      }
      this.changed = true;
      if (t === 1) this.motion = null;
    }
    if (this.zoomTarget !== null) {
      const distance = this.camera.position.distanceTo(this.controls.target),
        next = T.MathUtils.lerp(
          distance,
          this.zoomTarget,
          1 - Math.exp(-dt / 85),
        );
      this.setDistance(
        Math.abs(next - this.zoomTarget) < 0.03 ? this.zoomTarget : next,
      );
      if (Math.abs(next - this.zoomTarget) < 0.03) this.zoomTarget = null;
    }
    const targetShift = this.drawerOpen && this.width >= 1024 ? 176 : 0;
    let shifting = false;
    if (Math.abs(this.drawerShiftPx - targetShift) > 0.4) {
      this.drawerShiftPx = this.state.reduced
        ? targetShift
        : T.MathUtils.lerp(
            this.drawerShiftPx,
            targetShift,
            1 - Math.exp(-dt / 95),
          );
      if (Math.abs(this.drawerShiftPx - targetShift) <= 0.4)
        this.drawerShiftPx = targetShift;
      else shifting = true;
      this.applyCameraViewOffset();
      this.projectionDirty = true;
    }
    const damping = this.controls.update();
    if (!this.state.paused && !this.state.reduced) {
      this.clock += dt;
      const elapsedSec = this.clock * 0.001;
      if (this.skyMat) this.skyMat.uniforms.uTime.value = elapsedSec;
      if (this.distantStarMat)
        this.distantStarMat.uniforms.uTime.value = elapsedSec;
      if (this.fog)
        this.fog.rotation.y = Math.sin(this.clock * 0.000025) * 0.014;
      if (this.dust)
        this.dust.rotation.y = Math.sin(this.clock * 0.00002) * 0.006;
    }
    this.updateWarpStream(dt * 0.001);
    if (this.ready && this.projectionDirty) this.limitProjectedSizes();
    this.renderer.render(this.scene, this.camera);
    this.draws++;
    if (this.ready && this.projectionDirty) {
      this.projectionDirty = false;
      this.callbacks.frame(
        [...this.locations].map(([id, p]) => this.project(id, p)),
        [...this.layout.centers].map(([id, p]) =>
          this.project(id, new T.Vector3(p.x, p.y, p.z)),
        ),
        this.pose().zoom,
      );
    }
    this.timings.push(performance.now() - start);
    if (this.timings.length > 180) this.timings.shift();
    if (
      !this.motion &&
      this.zoomTarget === null &&
      !damping &&
      !this.pointers.size &&
      this.changed
    ) {
      this.changed = false;
      this.callbacks.settled(this.pose());
    }
    this.rendering = false;
    if (
      this.dirty ||
      this.motion ||
      this.zoomTarget !== null ||
      damping ||
      shifting ||
      (!this.state.paused && !this.state.reduced)
    )
      this.invalidate();
    else this.last = 0;
  };
  private invalidate() {
    if (this.disposed || this.failed || document.hidden) return;
    if (this.rendering) {
      this.dirty = true;
      return;
    }
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }
  diagnostics() {
    return {
      ready: this.ready,
      draws: this.draws,
      drawMs: [...this.timings],
      drawCalls: this.renderer.info.render.calls,
      pose: this.pose(),
      moving: !!this.motion || this.zoomTarget !== null,
      running: !!this.frame,
    };
  }
  dispose() {
    this.disposed = true;
    this.abort.abort();
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls.dispose();
    const geometries = new Set<T.BufferGeometry>(),
      materials = new Set<T.Material>();
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Line) {
        geometries.add(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material])
          materials.add(m);
      }
    });
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.renderer.dispose();
    delete this.canvas.dataset.renderer;
  }
}
