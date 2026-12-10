import type {
  AiIslandData,
  IslandCourse,
  IslandLesson,
  IslandWorldRoute,
} from "@/lib/star-map/living-island-data";
import type { FogZoneId } from "@/lib/star-map/fog-rules";
import { smooth01 } from "./fluid-sim";
import type { MapRect } from "./hud-painter";

function uvToPx(u: number, v: number, r: MapRect): [number, number] {
  return [r.x0 + u * r.w, r.y0 + v * r.h];
}

export type PaintSettlementsParams = {
  ctx: CanvasRenderingContext2D;
  data: AiIslandData;
  rect: MapRect;
  viewW: number;
  viewH: number;
  zoom: number;
  tSec: number;
  isNight: boolean;
  graphFocus: number;
  unlockedZones: ReadonlySet<FogZoneId>;
  towerCourseIds: ReadonlySet<string>;
  courseState: ReadonlyMap<string, { childT: number; parentIconA: number }>;
  microLesson: IslandLesson | null;
  microVisA: number;
};

/**
 * Ground roads, trails, carved terrace steps, forest glade paths, and limestone river bridges
 * are now rendered 100% inside the WebGL terrain shader (`webgl-renderer.ts`) occluded BEHIND
 * `canopy-mask.png` (ZERO 2D Canvas sticker roads, ZERO treetop collisions, ZERO cartoon bases!).
 *
 * Here on the 2D HUD layer we only paint the delicate miniature bobbing coastal sailboat
 * out on open bay water (`ferry_boat` crossings) when unlocked.
 */
export function paintIslandSettlements(p: PaintSettlementsParams) {
  const {
    ctx,
    data,
    rect: r,
    viewW,
    viewH,
    zoom,
    tSec,
    isNight,
    graphFocus,
    unlockedZones,
    microVisA,
  } = p;

  const sceneryFade = 1 - graphFocus * 0.72;
  const siblingFade = 1 - smooth01(microVisA, 0.06, 0.48);
  const boatAlpha =
    (1 - smooth01(zoom, 4.2, 5.5)) * sceneryFade * siblingFade * 0.92;
  if (boatAlpha < 0.05) return;

  const cMap = new Map<string, IslandCourse>(
    data.courses.map((c) => [c.id, c]),
  );

  for (let i = 0; i < data.worldRoutes.length; i++) {
    const wr: IslandWorldRoute = data.worldRoutes[i]!;
    if (wr.crossing?.kind !== "ferry_boat") continue;
    const fc = cMap.get(wr.fromCourseId);
    const tc = cMap.get(wr.toCourseId);
    if (!fc || !tc) continue;
    if (!unlockedZones.has(fc.fogZone) || !unlockedZones.has(tc.fogZone)) {
      continue;
    }

    const [sx, sy] = uvToPx(wr.crossing.u, wr.crossing.v, r);
    if (sx < -40 || sx > viewW + 40 || sy < -40 || sy > viewH + 40) continue;

    const sc = Math.max(0.82, Math.min(1.45, 0.72 + zoom * 0.18));
    const bob = Math.sin(tSec * 1.85 + sx * 0.03) * 1.5;

    ctx.save();
    ctx.globalAlpha = boatAlpha;
    ctx.translate(sx, sy + bob);
    ctx.scale(sc, sc);

    // Gentle water ripple ellipse around hull
    ctx.strokeStyle = isNight
      ? "rgba(150, 232, 248, 0.45)"
      : "rgba(240, 252, 255, 0.62)";
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.ellipse(0, 2.2, 11, 4.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Hand-inked wooden sailboat hull + cream triangular sail
    ctx.fillStyle = isNight ? "#564233" : "#9c6d41";
    ctx.strokeStyle = isNight ? "#101a24" : "#2d2118";
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(-7.8, 0.8);
    ctx.quadraticCurveTo(0, 5.4, 7.8, 0.8);
    ctx.lineTo(5.6, -1.6);
    ctx.lineTo(-5.6, -1.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isNight ? "#9ab3c4" : "#f2ead8";
    ctx.beginPath();
    ctx.moveTo(-0.8, -1.4);
    ctx.lineTo(-0.8, -10.8);
    ctx.lineTo(6.2, -2.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }
}
