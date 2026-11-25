"use client";
import { useEffect, useRef } from "react";

const ANCHORS = [
  { x: 0.23, y: 0.34, color: "#38bdf8", name: "软件与数据库" },
  { x: 0.54, y: 0.27, color: "#a78bfa", name: "AI 与 Agent" },
  { x: 0.74, y: 0.56, color: "#f59e0b", name: "量化与投研" },
  { x: 0.34, y: 0.69, color: "#34d399", name: "数据分析" },
] as const;

const LINKS: readonly [number, number][] = [
  [0, 1],
  [0, 3],
  [1, 2],
  [3, 2],
  [0, 2],
];

/**
 * 首页右侧实时 3D 星空渐进穿梭预览视窗（遵循 frontend-design 单一视觉焦点原则）。
 * 使用纯冷白 3D 透视星光穿梭 + 锐利静止星团骨架，点击直接进入全屏三维知识星图；
 * 开启系统减少动态效果（prefers-reduced-motion）时自动静帧呈现。
 */
export function HomePortalCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let seed = 20261125;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const stars = Array.from({ length: 240 }, (_, i) => {
      const z = ((i * 73) % 900) + 15;
      return {
        x: (rand() - 0.5) * 1000,
        y: (rand() - 0.5) * 680,
        z,
        prevZ: z + 14,
      };
    });

    let raf = 0;
    let alive = true;

    const draw = () => {
      if (!alive) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(canvas.clientWidth * dpr);
      const th = Math.round(canvas.clientHeight * dpr);
      if (tw > 0 && th > 0) {
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }
        const w = canvas.width;
        const h = canvas.height;
        const cx = w * 0.5;
        const cy = h * 0.5;
        const focal = 340 * dpr;

        ctx.fillStyle = "#040814";
        ctx.fillRect(0, 0, w, h);

        const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * 0.65);
        bg.addColorStop(0, "rgba(18, 42, 74, 0.44)");
        bg.addColorStop(1, "rgba(4, 8, 20, 0)");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        for (const s of stars) {
          if (!reducedMotion) {
            s.prevZ = s.z + 16;
            s.z -= 4.0;
            if (s.z <= 12) {
              s.x = (rand() - 0.5) * 1000;
              s.y = (rand() - 0.5) * 680;
              s.z = 900;
              s.prevZ = 900;
            }
          }
          const sx = (s.x / s.z) * focal + cx;
          const sy = (s.y / s.z) * focal + cy;
          const px = (s.x / s.prevZ) * focal + cx;
          const py = (s.y / s.prevZ) * focal + cy;
          const k = 1 - s.z / 900;
          ctx.strokeStyle = `rgba(196, 228, 255, ${Math.max(0.08, k * 0.62)})`;
          ctx.lineWidth = Math.max(0.6, k * 1.45 * dpr);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(sx, sy);
          ctx.stroke();
        }

        ctx.strokeStyle = "rgba(125, 211, 252, 0.34)";
        ctx.lineWidth = 1.2 * dpr;
        for (const [a, b] of LINKS) {
          ctx.beginPath();
          ctx.moveTo(ANCHORS[a]!.x * w, ANCHORS[a]!.y * h);
          ctx.lineTo(ANCHORS[b]!.x * w, ANCHORS[b]!.y * h);
          ctx.stroke();
        }

        ctx.font = `600 ${11.5 * dpr}px "PingFang SC", Inter, sans-serif`;
        for (const a of ANCHORS) {
          const ax = a.x * w;
          const ay = a.y * h;
          ctx.fillStyle = a.color;
          ctx.beginPath();
          ctx.arc(ax, ay, 5.2 * dpr, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(ax, ay, 2.2 * dpr, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(241, 245, 249, 0.94)";
          ctx.fillText(a.name, ax + 10 * dpr, ay + 4 * dpr);
        }
      }

      if (!reducedMotion) {
        raf = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="home-portal-canvas"
      aria-hidden="true"
    />
  );
}
