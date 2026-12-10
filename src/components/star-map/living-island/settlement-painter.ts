import type {
  AiIslandData,
  ConceptArchKind,
  IslandConceptNode,
  IslandLandmarkKind,
  IslandLesson,
} from "@/lib/star-map/living-island-data";
import { hash1, sampleCatmullRom2D, smooth01 } from "./fluid-sim";
import type { MapRect } from "./hud-painter";

function uvToPx(u: number, v: number, r: MapRect): [number, number] {
  return [r.x0 + u * r.w, r.y0 + v * r.h];
}

type CartoPalette = {
  ink: string;
  inkSoft: string;
  shadow: string;
  stoneLight: string;
  stoneMid: string;
  stoneDark: string;
  roadVerge: string;
  roadFill: string;
  roadStone: string;
  roofRed: string;
  roofRedShade: string;
  roofSlate: string;
  roofSlateShade: string;
  marble: string;
  marbleShade: string;
  foliage: string;
  foliageDark: string;
  windowGlow: string;
  lanternGlow: string;
  isNight: boolean;
};

function getPalette(isNight: boolean): CartoPalette {
  if (isNight) {
    return {
      ink: "#101a24",
      inkSoft: "rgba(14, 24, 34, 0.54)",
      shadow: "rgba(5, 11, 18, 0.52)",
      stoneLight: "#6f8699",
      stoneMid: "#506578",
      stoneDark: "#344656",
      roadVerge: "rgba(18, 32, 42, 0.48)",
      roadFill: "rgba(76, 94, 104, 0.84)",
      roadStone: "#6f838f",
      roofRed: "#6d4e4f",
      roofRedShade: "#4b3438",
      roofSlate: "#435c6e",
      roofSlateShade: "#2c404f",
      marble: "#8fa9ba",
      marbleShade: "#5f7a8c",
      foliage: "#25494a",
      foliageDark: "#163034",
      windowGlow: "#ffd97d",
      lanternGlow: "rgba(255, 212, 118, 0.52)",
      isNight: true,
    };
  }
  return {
    ink: "#2d2118",
    inkSoft: "rgba(56, 42, 28, 0.42)",
    shadow: "rgba(24, 20, 14, 0.34)",
    stoneLight: "#e5d5b2",
    stoneMid: "#c7b28a",
    stoneDark: "#9c855e",
    roadVerge: "rgba(88, 76, 48, 0.36)",
    roadFill: "rgba(186, 165, 116, 0.84)",
    roadStone: "#cbb684",
    roofRed: "#c26948",
    roofRedShade: "#914830",
    roofSlate: "#5a727f",
    roofSlateShade: "#3d525e",
    marble: "#ede6d6",
    marbleShade: "#c7bea9",
    foliage: "#4b7532",
    foliageDark: "#315222",
    windowGlow: "#ffe296",
    lanternGlow: "rgba(255, 224, 138, 0.22)",
    isNight: false,
  };
}

function drawWarmLanternPool(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  pal: CartoPalette,
  alpha: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(x, y, 0.8, x, y, radius);
  g.addColorStop(0, pal.isNight ? "rgba(255, 226, 138, 0.85)" : "rgba(255, 232, 165, 0.35)");
  g.addColorStop(0.35, pal.lanternGlow);
  g.addColorStop(1, "rgba(255, 200, 100, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.windowGlow;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(1.3, radius * 0.14), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws an organic hand-inked cobblestone/dirt road along screen-space points,
 * complete with earthy verge, stone borders, individual flagstones, steps, and warm lanterns.
 */
function drawIllustratedRoad(
  ctx: CanvasRenderingContext2D,
  pts: readonly [number, number][],
  roadW: number,
  pal: CartoPalette,
  alpha: number,
  seed: number,
  detailed: boolean,
) {
  if (pts.length < 2 || alpha < 0.03) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i]![0], pts[i]![1]);
    }
  };

  // Pass 1: Wide soft feathered watercolor earth verge blending naturally into painted grass
  trace();
  ctx.strokeStyle = pal.roadVerge;
  ctx.lineWidth = roadW + Math.max(8, roadW * 0.78);
  ctx.globalAlpha = alpha * 0.45;
  ctx.stroke();

  // Pass 2: Inner earthy worn track shadow (soft — NO harsh dark railroad-track outline!)
  trace();
  ctx.strokeStyle = pal.roadVerge;
  ctx.lineWidth = roadW + 3.2;
  ctx.globalAlpha = alpha * 0.72;
  ctx.stroke();

  // Pass 3: Terrain-matched warm ochre / moonlit slate dirt roadbed
  trace();
  ctx.strokeStyle = pal.roadFill;
  ctx.lineWidth = roadW;
  ctx.globalAlpha = alpha * 0.92;
  ctx.stroke();

  // Pass 4: Soft sun-warmed inner dirt highlight
  trace();
  ctx.strokeStyle = pal.roadStone;
  ctx.lineWidth = Math.max(2.0, roadW * 0.52);
  ctx.globalAlpha = alpha * 0.55;
  ctx.stroke();

  if (detailed && roadW >= 6) {
    // Pass 5: Individual hand-inked flagstones, stone steps, and warm roadside lanterns
    ctx.globalAlpha = alpha;
    let distAcc = 0;
    let stoneIdx = 0;
    const stoneStep = Math.max(8, roadW * 0.72);
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1]!;
      const [x1, y1] = pts[i]!;
      const segLen = Math.hypot(x1 - x0, y1 - y0);
      if (segLen < 0.5) continue;
      const ux = (x1 - x0) / segLen;
      const uy = (y1 - y0) / segLen;
      const nx = -uy;
      const ny = ux;
      const ang = Math.atan2(uy, ux);

      while (distAcc < segLen) {
        const px = x0 + ux * distAcc;
        const py = y0 + uy * distAcc;
        const h1 = hash1(seed * 41 + stoneIdx * 13);
        const h2 = hash1(seed * 67 + stoneIdx * 23);
        const h3 = hash1(seed * 83 + stoneIdx * 31);

        // Occasional carved stone step bar across the road
        if (stoneIdx > 1 && stoneIdx % 9 === 0) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang);
          ctx.fillStyle = pal.stoneLight;
          ctx.strokeStyle = pal.inkSoft;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(-2.4, -roadW * 0.44, 4.8, roadW * 0.88, 1.5);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else {
          // Organic irregular cobblestones
          const lat = (h1 - 0.5) * roadW * 0.42;
          const sw = roadW * (0.28 + h2 * 0.22);
          const sh = roadW * (0.22 + h3 * 0.16);
          ctx.save();
          ctx.translate(px + nx * lat, py + ny * lat);
          ctx.rotate(ang + (h2 - 0.5) * 0.35);
          ctx.fillStyle = h3 > 0.5 ? pal.roadStone : pal.stoneMid;
          ctx.strokeStyle = pal.inkSoft;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.roundRect(-sw * 0.5, -sh * 0.5, sw, sh, 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // Roadside boulders, shrub tufts & warm glowing lantern posts
        if (stoneIdx % 5 === 2) {
          const side = stoneIdx % 10 === 2 ? 1 : -1;
          const ox = px + nx * side * (roadW * 0.72 + 4 + h1 * 4);
          const oy = py + ny * side * (roadW * 0.72 + 4 + h1 * 4);
          if (h2 > 0.48) {
            // Tiny mossy shrub tuft
            ctx.fillStyle = pal.shadow;
            ctx.beginPath();
            ctx.arc(ox + 1.5, oy + 1.8, 3.6 + h3 * 2.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = pal.foliageDark;
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.arc(ox, oy, 3.4 + h3 * 2.0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = pal.foliage;
            ctx.beginPath();
            ctx.arc(ox - 0.9, oy - 0.9, 2.0 + h3 * 1.1, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Roadside stone lantern post
            ctx.fillStyle = pal.stoneMid;
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.arc(ox, oy, 2.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            if (pal.isNight || stoneIdx % 10 === 2) {
              drawWarmLanternPool(ctx, ox, oy, pal.isNight ? 13 : 7, pal, alpha * 0.85);
            }
          }
        }

        distAcc += stoneStep * (0.82 + h3 * 0.36);
        stoneIdx += 1;
      }
      distAcc -= segLen;
    }
  }

  ctx.restore();
}

/**
 * Draws a miniature hand-inked watercolor top-down RPG building / village settlement
 * directly on the terrain under every Macro Course landmark.
 */
function drawCourseSettlement(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  kind: IslandLandmarkKind,
  scale: number,
  pal: CartoPalette,
  alpha: number,
  seed: number,
) {
  if (alpha < 0.04) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy);
  ctx.scale(scale, scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // Soft ground clearing + directional cast shadow (top-left sunlit)
  const apron = ctx.createRadialGradient(0, 0, 4, 0, 0, 26);
  apron.addColorStop(0, pal.roadVerge);
  apron.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = apron;
  ctx.beginPath();
  ctx.ellipse(0, 1, 26, 17, 0, 0, Math.PI * 2);
  ctx.fill();

  if (kind === "statue") {
    // Grand Entry Watchtower & Stone Gate Plaza
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(3, 3.5, 17, 11.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Circular flagstone plaza
    ctx.fillStyle = pal.stoneMid;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 15.5, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner light stone plinth
    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.ellipse(0, -0.5, 9.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Flanking stone watchtower keep (left-back)
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.arc(-8.5, -5.5, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.arc(-10, -7, 5.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.roofSlate;
    ctx.beginPath();
    ctx.arc(-10, -7.5, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Small flanking stone gate pillar (right-back)
    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.roundRect(7.5, -9, 5.2, 5.2, 1.4);
    ctx.fill();
    ctx.stroke();

    if (pal.isNight) {
      drawWarmLanternPool(ctx, -10, -7, 13, pal, alpha * 0.9);
      drawWarmLanternPool(ctx, 10, -6.5, 10, pal, alpha * 0.75);
    }
  } else if (kind === "citadel") {
    // Crossroads Guild Village & Walled Courtyard
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.roundRect(-14, -9, 31, 21, 5);
    ctx.fill();

    // Stone courtyard wall
    ctx.fillStyle = pal.stoneMid;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.roundRect(-15.5, -10.5, 31, 20.5, 4.5);
    ctx.fill();
    ctx.stroke();

    // Paved courtyard interior
    ctx.fillStyle = pal.roadFill;
    ctx.beginPath();
    ctx.roundRect(-12.5, -7.8, 25, 15, 2.5);
    ctx.fill();

    // Main Guild Hall (pitched terracotta roof)
    const drawHouse = (hx: number, hy: number, hw: number, hh: number, rot: number, red: boolean) => {
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(rot);
      ctx.fillStyle = pal.shadow;
      ctx.fillRect(-hw * 0.5 + 2, -hh * 0.5 + 2, hw, hh);
      ctx.fillStyle = red ? pal.roofRed : pal.roofSlate;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.2;
      ctx.fillRect(-hw * 0.5, -hh * 0.5, hw, hh);
      ctx.fillStyle = red ? pal.roofRedShade : pal.roofSlateShade;
      ctx.fillRect(-hw * 0.5, 0, hw, hh * 0.5);
      ctx.strokeRect(-hw * 0.5, -hh * 0.5, hw, hh);
      // Roof ridge line
      ctx.beginPath();
      ctx.moveTo(-hw * 0.5, 0);
      ctx.lineTo(hw * 0.5, 0);
      ctx.stroke();
      ctx.restore();
    };
    drawHouse(-5.5, -5.5, 13.5, 8.2, -0.1, true);
    drawHouse(8.5, -4.5, 9.2, 6.8, 0.22, false);
    drawHouse(7.5, 5.2, 8.6, 6.0, -0.18, true);

    if (pal.isNight) {
      drawWarmLanternPool(ctx, -4, -3, 12, pal, alpha * 0.85);
      drawWarmLanternPool(ctx, 8, 5, 10, pal, alpha * 0.72);
    }
  } else if (kind === "summit") {
    // Tiered Alpine Snow-Peak Marble Temple Sanctuary
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(3, 3.5, 18, 12.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stepped stone sanctuary terraces
    ctx.fillStyle = pal.marbleShade;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 16.5, 11.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.marble;
    ctx.beginPath();
    ctx.ellipse(0, -1.2, 11.5, 7.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Domed rotunda sanctuary roof
    ctx.fillStyle = pal.roofSlate;
    ctx.beginPath();
    ctx.arc(0, -3.5, 6.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.marble;
    ctx.beginPath();
    ctx.arc(-1.4, -4.8, 2.3, 0, Math.PI * 2);
    ctx.fill();

    if (pal.isNight) {
      drawWarmLanternPool(ctx, 0, -2, 15, pal, alpha * 0.9);
    }
  } else {
    // Scholar Library / Observatory Courtyard
    const tilt = (hash1(seed * 17) - 0.5) * 0.35;
    ctx.rotate(tilt);
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(2.5, 3, 15.5, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.stoneMid;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 14.5, 9.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Main winged hall + domed observatory
    ctx.fillStyle = pal.roofRed;
    ctx.fillRect(-11.5, -4.8, 12.5, 7.6);
    ctx.fillStyle = pal.roofRedShade;
    ctx.fillRect(-11.5, -1, 12.5, 3.8);
    ctx.strokeRect(-11.5, -4.8, 12.5, 7.6);

    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.arc(6.2, -2.5, 5.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.roofSlate;
    ctx.beginPath();
    ctx.arc(6.2, -3.2, 4.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (pal.isNight) {
      drawWarmLanternPool(ctx, -5, -1, 11, pal, alpha * 0.8);
      drawWarmLanternPool(ctx, 6.2, -2.5, 11, pal, alpha * 0.85);
    }
  }

  ctx.restore();
}

/**
 * Draws a detailed Meso-zoom roadside sanctuary building directly under each Lesson (`L1, L2, L3...`).
 */
function drawLessonSanctuary(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  lessonIndex: number,
  totalLessons: number,
  scale: number,
  pal: CartoPalette,
  alpha: number,
  seed: number,
) {
  if (alpha < 0.04) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy);
  ctx.scale(scale, scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const isFirst = lessonIndex === 1;
  const isLast = lessonIndex === totalLessons && totalLessons >= 3;
  const rot = (hash1(seed * 23) - 0.5) * 0.3;
  ctx.rotate(rot);

  // Soft courtyard stone apron
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(2.5, 3, 19, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = pal.stoneMid;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, 17.5, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = pal.roadFill;
  ctx.beginPath();
  ctx.ellipse(0, -0.5, 13.5, 8.8, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isFirst) {
    // Entry Stone Gatehouse flanking the road
    for (const side of [-1, 1]) {
      ctx.fillStyle = pal.stoneLight;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(side * 9.5 - 3.6, -5.5, 7.2, 8.2, 1.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.roofRed;
      ctx.beginPath();
      ctx.roundRect(side * 9.5 - 3.0, -4.6, 6.0, 5.0, 1.0);
      ctx.fill();
      ctx.stroke();
    }
    if (pal.isNight) {
      drawWarmLanternPool(ctx, -9.5, -1, 12, pal, alpha * 0.85);
      drawWarmLanternPool(ctx, 9.5, -1, 12, pal, alpha * 0.85);
    }
  } else if (isLast) {
    // Domed Octagonal Capstone Sanctuary Keep
    ctx.fillStyle = pal.marble;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.arc(0, -2.5, 9.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.roofSlate;
    ctx.beginPath();
    ctx.arc(0, -3.5, 6.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.arc(-1.5, -5.0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    if (pal.isNight) {
      drawWarmLanternPool(ctx, 0, -2, 15, pal, alpha * 0.9);
    }
  } else {
    // Timber-Roofed Scholar Workshop Hall
    ctx.fillStyle = pal.shadow;
    ctx.fillRect(-9.5 + 2, -6.5 + 2, 19, 10.5);
    ctx.fillStyle = pal.roofRed;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.3;
    ctx.fillRect(-9.5, -6.5, 19, 10.5);
    ctx.fillStyle = pal.roofRedShade;
    ctx.fillRect(-9.5, -1.2, 19, 5.2);
    ctx.strokeRect(-9.5, -6.5, 19, 10.5);
    ctx.beginPath();
    ctx.moveTo(-9.5, -1.2);
    ctx.lineTo(9.5, -1.2);
    ctx.stroke();
    if (pal.isNight) {
      drawWarmLanternPool(ctx, 0, 4.5, 13, pal, alpha * 0.85);
    }
  }

  ctx.restore();
}

/**
 * Draws a crisp top-down illustrated roadside stone monument / courtyard / pavilion / bastion / sanctuary
 * directly under EVERY Micro Concept along the difficulty-ascending road.
 */
function drawConceptMonument(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  archKind: ConceptArchKind,
  pal: CartoPalette,
  alpha: number,
  seed: number,
) {
  if (alpha < 0.04) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const rot = (hash1(seed * 37) - 0.5) * 0.35;
  ctx.rotate(rot);

  // Soft courtyard stone foundation pad
  const padRx = archKind === "sanctuary" || archKind === "bastion" ? 24 : 19;
  const padRy = padRx * 0.72;
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(3, 3.5, padRx, padRy, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = pal.stoneMid;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.ellipse(0, 0, padRx - 1.5, padRy - 1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = pal.roadStone;
  ctx.beginPath();
  ctx.ellipse(0, -0.5, padRx - 6, padRy - 4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (archKind === "gate") {
    // Difficulty 1: Stone Entry Archway Pillars
    for (const s of [-1, 1]) {
      ctx.fillStyle = pal.stoneLight;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(s * 10 - 3.5, -5.5, 7, 9, 1.5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = pal.roofRed;
    ctx.beginPath();
    ctx.roundRect(-12, -8, 24, 4.5, 1.5);
    ctx.fill();
    ctx.stroke();
  } else if (archKind === "stele") {
    // Difficulty 1: Carved Stone Stele & Lantern Alcove
    ctx.fillStyle = pal.stoneLight;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.roundRect(-7.5, -6.5, 15, 10, 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.roofSlate;
    ctx.beginPath();
    ctx.roundRect(-5, -4.2, 10, 5.4, 1.2);
    ctx.fill();
    ctx.stroke();
  } else if (archKind === "courtyard") {
    // Difficulty 2: Walled Scholar Courtyard & Side Timber Study
    ctx.fillStyle = pal.roofRed;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.35;
    ctx.fillRect(-13.5, -7.5, 14, 9.5);
    ctx.fillStyle = pal.roofRedShade;
    ctx.fillRect(-13.5, -2.5, 14, 4.5);
    ctx.strokeRect(-13.5, -7.5, 14, 9.5);
    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.roundRect(4.5, -5.5, 8.5, 8.5, 1.8);
    ctx.fill();
    ctx.stroke();
  } else if (archKind === "pavilion") {
    // Difficulty 2: Octagonal Scholar Pavilion with Pitched Slate Roof
    ctx.fillStyle = pal.roofSlate;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const rx = Math.cos(a) * 11.5;
      const ry = Math.sin(a) * 9.2 - 1.5;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.arc(0, -1.5, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (archKind === "bastion") {
    // Difficulty 3: Stepped Stone Watch-Bastion & Corner Turrets
    ctx.fillStyle = pal.stoneLight;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.roundRect(-13, -9.5, 26, 17, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.roofRed;
    ctx.fillRect(-8.5, -5.8, 17, 9.6);
    ctx.fillStyle = pal.roofRedShade;
    ctx.fillRect(-8.5, -1, 17, 4.8);
    ctx.strokeRect(-8.5, -5.8, 17, 9.6);
    // Corner battlements
    for (const cx of [-12, 12]) {
      for (const cy of [-8.5, 7]) {
        ctx.fillStyle = pal.marble;
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  } else {
    // Difficulty 3 Capstone: Grand Marble Sanctuary Temple & Stepped Summit Plinth
    ctx.fillStyle = pal.marbleShade;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, -1, 17.5, 12.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.marble;
    ctx.beginPath();
    ctx.ellipse(0, -2, 12.5, 8.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.roofSlate;
    ctx.beginPath();
    ctx.arc(0, -3.5, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.windowGlow;
    ctx.beginPath();
    ctx.arc(0, -3.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  if (pal.isNight) {
    drawWarmLanternPool(ctx, 0, 2, 17, pal, alpha * 0.85);
  }
  ctx.restore();
}

export type PaintSettlementsParams = {
  ctx: CanvasRenderingContext2D;
  data: AiIslandData;
  rect: MapRect;
  viewW: number;
  viewH: number;
  zoom: number;
  isNight: boolean;
  graphFocus: number;
  unlockedEast: boolean;
  courseState: ReadonlyMap<string, { childT: number; parentIconA: number }>;
  microLesson: IslandLesson | null;
  microVisA: number;
};

/**
 * Renders the full inhabited hand-inked RPG architecture & winding road network on the terrain plane
 * (Macro Course Settlements -> Meso Lesson Cobblestone Roads & Sanctuaries -> Micro Difficulty Roads & Monuments).
 */
export function paintIslandSettlements(p: PaintSettlementsParams) {
  const {
    ctx,
    data,
    rect: r,
    viewW,
    viewH,
    zoom,
    isNight,
    graphFocus,
    unlockedEast,
    courseState,
    microLesson,
    microVisA,
  } = p;

  const pal = getPalette(isNight);
  const sceneryFade = 1 - graphFocus * 0.72;
  if (sceneryFade < 0.05) return;

  // 1. Macro Hand-Inked Architectural Settlements directly underneath every Course
  // (Zero spiderweb lines at macro exploration scale — Guiding Wind & painted island trails carry macro flow!)
  for (const c of data.courses) {
    const locked = data.hasEastFog && c.ridge === "east" && !unlockedEast;
    if (locked && !c.isRoot) continue;
    const cs = courseState.get(c.id);
    const settleA = (locked ? 0.92 : cs?.parentIconA ?? 1) * sceneryFade;
    if (settleA < 0.05) continue;
    const [sx, sy] = uvToPx(c.u, c.v, r);
    if (sx < -40 || sx > viewW + 40 || sy < -40 || sy > viewH + 40) continue;
    const scale = 0.72 + Math.min(1.5, zoom * 0.24);
    drawCourseSettlement(ctx, sx, sy + 2, c.kind, scale, pal, settleA, c.seed);
  }

  // 3. Meso Winding Cobblestone Lesson Roads (`L1 -> L2 -> L3`) + Roadside Lesson Sanctuaries (2.8x+)
  const siblingFade = 1 - smooth01(microVisA, 0.06, 0.48);
  for (const c of data.courses) {
    const cs = courseState.get(c.id);
    if ((data.hasEastFog && c.ridge === "east" && !unlockedEast) || !cs || cs.childT < 0.1) {
      continue;
    }
    const mesoA = smooth01(cs.childT, 0.1, 0.75) * sceneryFade * siblingFade;
    if (mesoA < 0.04) continue;

    // Winding cobblestone road connecting L1 -> L2 -> L3 -> ...
    if (c.lessons.length >= 2) {
      const roadCtrl: [number, number][] = c.lessons.map((l) => [l.u, l.v]);
      const dense = sampleCatmullRom2D(roadCtrl, 10).map(([u, v]) => uvToPx(u, v, r));
      const rw = Math.max(6.5, Math.min(15, 2.5 * zoom));
      drawIllustratedRoad(ctx, dense, rw, pal, mesoA * 0.94, c.seed * 13, true);
    }

    // Illustrated top-down sanctuary structure under each lesson
    for (const l of c.lessons) {
      const [lx, ly] = uvToPx(l.u, l.v, r);
      if (lx < -50 || lx > viewW + 50 || ly < -50 || ly > viewH + 50) continue;
      const sc = 0.72 + Math.min(0.6, (zoom - 2.5) * 0.16);
      drawLessonSanctuary(
        ctx,
        lx,
        ly + 3,
        l.index,
        c.lessons.length,
        sc,
        pal,
        mesoA * 0.95,
        l.seed,
      );
    }
  }

  // 4. Micro Difficulty-Ascending Winding Mountain Road & Roadside Monuments (5.2x+)
  if (microLesson && microVisA > 0.04) {
    const l = microLesson;
    const microRoadA = microVisA * sceneryFade;

    // Draw the organic winding cobblestone road curving from Entry Gateway through 1 -> N concepts
    if (l.conceptRoad.length >= 2) {
      const roadPts = l.conceptRoad.map(([u, v]) => uvToPx(u, v, r));
      const rw = Math.max(12, Math.min(20, 2.25 * zoom));
      drawIllustratedRoad(ctx, roadPts, rw, pal, microRoadA * 0.96, l.seed * 29, true);
    }

    // Draw short cobblestone spurs branching from the main road into each roadside monument
    for (let i = 0; i < l.conceptNodes.length; i++) {
      const cn: IslandConceptNode = l.conceptNodes[i]!;
      const [rx, ry] = uvToPx(cn.roadU, cn.roadV, r);
      const [cx, cy] = uvToPx(cn.u, cn.v, r);
      if (Math.hypot(cx - rx, cy - ry) > 6) {
        drawIllustratedRoad(
          ctx,
          [
            [rx, ry],
            [cx, cy + 3],
          ],
          Math.max(6.5, Math.min(10, zoom * 1.15)),
          pal,
          microRoadA * 0.92,
          l.seed * 43 + i * 7,
          false,
        );
      }
    }

    // Draw the Entry Courtyard Gatehouse right underneath the Lesson Hero Beacon
    const [elx, ely] = uvToPx(l.u, l.v, r);
    drawLessonSanctuary(
      ctx,
      elx,
      ely + 4,
      1,
      3,
      1.18,
      pal,
      microRoadA * 0.98,
      l.seed,
    );

    // Draw each Concept's roadside stone monument scaling with learning difficulty
    for (let i = 0; i < l.conceptNodes.length; i++) {
      const cn = l.conceptNodes[i]!;
      const [cx, cy] = uvToPx(cn.u, cn.v, r);
      if (cx < -60 || cx > viewW + 60 || cy < -60 || cy > viewH + 60) continue;
      drawConceptMonument(
        ctx,
        cx,
        cy + 4,
        cn.archKind,
        pal,
        microRoadA * 0.98,
        l.seed * 53 + i * 17,
      );
    }
  }
}
