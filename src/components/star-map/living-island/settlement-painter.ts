import type {
  AiIslandData,
  ConceptArchKind,
  IslandBiomeKind,
  IslandConceptNode,
  IslandCourse,
  IslandLandmarkKind,
  IslandLesson,
  IslandWorldRoute,
  RouteStyleKind,
} from "@/lib/star-map/living-island-data";
import type { FogZoneId } from "@/lib/star-map/fog-rules";
import { ALL_PAINTED_WEST_ROADS, hash1, sampleCatmullRom2D, smooth01 } from "./fluid-sim";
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
  woodLight: string;
  woodMid: string;
  woodDark: string;
  waterDeep: string;
  waterMid: string;
  waterFoam: string;
  snowLight: string;
  snowShade: string;
  ravineDark: string;
  ravineRock: string;
  sandLight: string;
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
      inkSoft: "rgba(14, 24, 34, 0.56)",
      shadow: "rgba(5, 11, 18, 0.52)",
      stoneLight: "#6f8699",
      stoneMid: "#506578",
      stoneDark: "#344656",
      roadVerge: "rgba(18, 32, 42, 0.48)",
      roadFill: "rgba(76, 94, 104, 0.84)",
      roadStone: "#6f838f",
      woodLight: "#6e5846",
      woodMid: "#534031",
      woodDark: "#36281e",
      waterDeep: "#18475c",
      waterMid: "#27687f",
      waterFoam: "rgba(165, 236, 250, 0.55)",
      snowLight: "#8ca6ba",
      snowShade: "#5d778c",
      ravineDark: "#16222e",
      ravineRock: "#324454",
      sandLight: "#686657",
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
    inkSoft: "rgba(56, 42, 28, 0.44)",
    shadow: "rgba(24, 20, 14, 0.34)",
    stoneLight: "#e5d5b2",
    stoneMid: "#c7b28a",
    stoneDark: "#9c855e",
    roadVerge: "rgba(88, 76, 48, 0.36)",
    roadFill: "rgba(186, 165, 116, 0.86)",
    roadStone: "#cbb684",
    woodLight: "#c49460",
    woodMid: "#a17142",
    woodDark: "#6e4927",
    waterDeep: "#2c829c",
    waterMid: "#49a8be",
    waterFoam: "rgba(238, 252, 255, 0.72)",
    snowLight: "#f2f6fa",
    snowShade: "#cad8e6",
    ravineDark: "#3e372e",
    ravineRock: "#7a6f5d",
    sandLight: "#e3cf9b",
    roofRed: "#c26948",
    roofRedShade: "#914830",
    roofSlate: "#5a727f",
    roofSlateShade: "#3d525e",
    marble: "#ede6d6",
    marbleShade: "#c7bea9",
    foliage: "#4b7532",
    foliageDark: "#315222",
    windowGlow: "#ffe296",
    lanternGlow: "rgba(255, 224, 138, 0.24)",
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
  g.addColorStop(0, pal.isNight ? "rgba(255, 226, 138, 0.88)" : "rgba(255, 222, 138, 0.42)");
  g.addColorStop(0.38, pal.lanternGlow);
  g.addColorStop(1, "rgba(255, 200, 100, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.windowGlow;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(1.4, radius * 0.14), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws an arched stone bridge, swaying rope suspension bridge, or miniature coastal sailboat
 * at river / ravine / crevasse / bay crossings.
 */
function drawCrossingStructure(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  angle: number,
  kind: "stone_bridge" | "suspension_bridge" | "ferry_boat",
  spanPx: number,
  widPx: number,
  pal: CartoPalette,
  alpha: number,
  tSec: number,
) {
  if (alpha < 0.04) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sx, sy);

  if (kind === "ferry_boat") {
    const bob = Math.sin(tSec * 1.9 + sx * 0.04) * 1.6;
    ctx.translate(0, bob);
    // Water ripple rings under boat
    ctx.strokeStyle = pal.waterFoam;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, 2, spanPx * 0.48, spanPx * 0.22, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Wooden sailboat hull + cream triangular sail
    ctx.fillStyle = pal.woodMid;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-9, 1);
    ctx.quadraticCurveTo(0, 6.5, 9, 1);
    ctx.lineTo(6.5, -2);
    ctx.lineTo(-6.5, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.marble;
    ctx.beginPath();
    ctx.moveTo(-1, -1.5);
    ctx.lineTo(-1, -12.5);
    ctx.lineTo(7.2, -3.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.rotate(angle);
  const hl = spanPx * 0.5;
  const hw = widPx * 0.5;

  if (kind === "suspension_bridge") {
    // Drop shadow into chasm
    ctx.fillStyle = pal.shadow;
    ctx.fillRect(-hl, -hw + 3, spanPx, widPx);

    // Rope side cables curving slightly inward
    ctx.strokeStyle = pal.woodDark;
    ctx.lineWidth = 1.6;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-hl - 2, s * (hw + 1.5));
      ctx.quadraticCurveTo(0, s * (hw - 1.2), hl + 2, s * (hw + 1.5));
      ctx.stroke();
    }

    // Individual transverse wooden slats with visible gaps
    const slats = Math.max(5, Math.round(spanPx / 5.5));
    for (let i = 0; i < slats; i++) {
      const x = -hl + 2 + (i / Math.max(1, slats - 1)) * (spanPx - 4);
      ctx.fillStyle = i % 2 === 0 ? pal.woodLight : pal.woodMid;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.roundRect(x - 1.8, -hw, 3.6, widPx, 0.8);
      ctx.fill();
      ctx.stroke();
    }

    // 4 Anchor stone/timber bollards at bridge ends
    for (const ex of [-hl - 2, hl + 2]) {
      for (const ey of [-hw - 1.5, hw + 1.5]) {
        ctx.fillStyle = pal.stoneLight;
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(ex, ey, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  } else {
    // Arched Stone Bridge with twin carved stone parapets & keystone arch shadow
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.roundRect(-hl + 2, -hw + 3.5, spanPx, widPx + 2, 3);
    ctx.fill();

    // Stone deck
    ctx.fillStyle = pal.stoneMid;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-hl, -hw, spanPx, widPx, 2.5);
    ctx.fill();
    ctx.stroke();

    // Lighter flagstone crown center
    ctx.fillStyle = pal.stoneLight;
    ctx.fillRect(-hl + 2, -hw + 2.4, spanPx - 4, Math.max(2, widPx - 4.8));

    // Transverse arch stone joints
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = 0.9;
    const joints = Math.max(3, Math.round(spanPx / 7));
    for (let i = 1; i < joints; i++) {
      const jx = -hl + (i / joints) * spanPx;
      ctx.beginPath();
      ctx.moveTo(jx, -hw + 2);
      ctx.lineTo(jx, hw - 2);
      ctx.stroke();
    }

    // Twin raised stone parapets + 4 corner pillars
    for (const s of [-1, 1]) {
      const py = s * (hw - 1.1);
      ctx.fillStyle = pal.marble;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.roundRect(-hl - 1, py - 1.4, spanPx + 2, 2.8, 1);
      ctx.fill();
      ctx.stroke();
      for (const ex of [-hl - 1, 0, hl + 1]) {
        ctx.beginPath();
        ctx.arc(ex, py, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

/**
 * Draws any of the 6 distinct cartographic route styles along a polyline:
 * 1) imperial_highway (flagstone ochre road)
 * 2) forest_boardwalk (elevated cedar-plank walkway with posts)
 * 3) river_bridge_causeway (waterside stone causeway)
 * 4) cliff_stairway (carved mountain switchback stairs)
 * 5) coastal_ferry_pier (timber dock + nautical sea-lane wake)
 * 6) alpine_snow_trail (frost-dusted slate path + glowing fire cairns)
 */
function drawStyledRoute(
  ctx: CanvasRenderingContext2D,
  pts: readonly [number, number][],
  style: RouteStyleKind,
  roadW: number,
  pal: CartoPalette,
  alpha: number,
  seed: number,
  detailed: boolean,
  tSec: number,
) {
  if (pts.length < 2 || alpha < 0.03) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
  };

  // Style 5 (Macro Sea Ferry): Nautical dashed sea wake when crossing bay water at macro scale
  if (style === "coastal_ferry_pier" && !detailed) {
    trace();
    ctx.globalAlpha = alpha * 0.45;
    ctx.strokeStyle = pal.waterFoam;
    ctx.lineWidth = roadW + 3;
    ctx.setLineDash([6, 7]);
    ctx.stroke();
    trace();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = pal.isNight ? "#8ce6f5" : "#fff7dc";
    ctx.lineWidth = Math.max(1.6, roadW * 0.45);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  // Base ground integration pass tailored to each of the 6 styles
  if (style === "forest_boardwalk" || (style === "coastal_ferry_pier" && detailed)) {
    // Elevated wooden boardwalk cast stilt shadow
    ctx.save();
    ctx.translate(2, 2.8);
    trace();
    ctx.globalAlpha = alpha * 0.55;
    ctx.strokeStyle = pal.shadow;
    ctx.lineWidth = roadW + 2;
    ctx.stroke();
    ctx.restore();

    // Dark timber side stringers
    trace();
    ctx.globalAlpha = alpha * 0.92;
    ctx.strokeStyle = pal.woodDark;
    ctx.lineWidth = roadW + 2.2;
    ctx.stroke();

    // Warm cedar boardwalk deck
    trace();
    ctx.strokeStyle = pal.woodMid;
    ctx.lineWidth = roadW;
    ctx.stroke();

    trace();
    ctx.globalAlpha = alpha * 0.65;
    ctx.strokeStyle = pal.woodLight;
    ctx.lineWidth = Math.max(1.8, roadW * 0.56);
    ctx.stroke();
  } else if (style === "alpine_snow_trail") {
    // Soft snow-bank shoulder
    trace();
    ctx.globalAlpha = alpha * 0.52;
    ctx.strokeStyle = pal.snowLight;
    ctx.lineWidth = roadW + Math.max(8, roadW * 0.85);
    ctx.stroke();

    // Cool frost-slate stone track
    trace();
    ctx.globalAlpha = alpha * 0.88;
    ctx.strokeStyle = pal.stoneDark;
    ctx.lineWidth = roadW + 1.6;
    ctx.stroke();

    trace();
    ctx.strokeStyle = pal.marbleShade;
    ctx.lineWidth = roadW * 0.82;
    ctx.stroke();
  } else if (style === "river_bridge_causeway") {
    // Waterside stone embankment
    trace();
    ctx.globalAlpha = alpha * 0.45;
    ctx.strokeStyle = pal.waterDeep;
    ctx.lineWidth = roadW + Math.max(6, roadW * 0.65);
    ctx.stroke();

    trace();
    ctx.globalAlpha = alpha * 0.92;
    ctx.strokeStyle = pal.stoneDark;
    ctx.lineWidth = roadW + 2.2;
    ctx.stroke();

    trace();
    ctx.strokeStyle = pal.marbleShade;
    ctx.lineWidth = roadW;
    ctx.stroke();
  } else if (style === "cliff_stairway") {
    // Cliff rock ledge shadow + stepped sandstone mountain path
    trace();
    ctx.globalAlpha = alpha * 0.52;
    ctx.strokeStyle = pal.ravineDark;
    ctx.lineWidth = roadW + Math.max(6, roadW * 0.65);
    ctx.stroke();

    trace();
    ctx.globalAlpha = alpha * 0.92;
    ctx.strokeStyle = pal.stoneDark;
    ctx.lineWidth = roadW + 1.8;
    ctx.stroke();

    trace();
    ctx.strokeStyle = pal.stoneMid;
    ctx.lineWidth = roadW * 0.88;
    ctx.stroke();
  } else {
    // Imperial Highway: Hand-painted sunlit sandy-ochre earth road with soft natural warm-earth feather (ZERO green halo band!)
    trace();
    ctx.globalAlpha = alpha * 0.18;
    ctx.strokeStyle = pal.isNight ? "#3a4b56" : "#c79e52";
    ctx.lineWidth = roadW * 1.34;
    ctx.stroke();

    trace();
    ctx.globalAlpha = alpha * 0.38;
    ctx.strokeStyle = pal.isNight ? "#455864" : "#cfA557";
    ctx.lineWidth = roadW * 1.16;
    ctx.stroke();

    trace();
    ctx.globalAlpha = alpha * 0.96;
    ctx.strokeStyle = pal.isNight ? "#586d7a" : "#e2c074";
    ctx.lineWidth = roadW;
    ctx.stroke();

    // Subtle sunlit dual cart-track / worn center crown
    trace();
    ctx.globalAlpha = alpha * 0.65;
    ctx.strokeStyle = pal.isNight ? "#6c8390" : "#efd695";
    ctx.lineWidth = Math.max(2.2, roadW * 0.58);
    ctx.stroke();
  }

  // Detailed surface architecture along the route (planks, stairs, flagstones, trees, snow cairns!)
  if (detailed && roadW >= 5.5) {
    ctx.globalAlpha = alpha;
    let distAcc = 0;
    let elemIdx = 0;
    const stepDist =
      style === "forest_boardwalk" || style === "coastal_ferry_pier"
        ? Math.max(5.5, roadW * 0.44)
        : style === "cliff_stairway"
          ? Math.max(6.0, roadW * 0.48)
          : Math.max(8.5, roadW * 0.72);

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
        const h1 = hash1(seed * 41 + elemIdx * 13);
        const h2 = hash1(seed * 67 + elemIdx * 23);
        const h3 = hash1(seed * 83 + elemIdx * 31);

        if (style === "forest_boardwalk" || style === "coastal_ferry_pier") {
          // Individual wooden boardwalk planks + side pilings
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang);
          ctx.fillStyle = elemIdx % 2 === 0 ? pal.woodLight : pal.woodMid;
          ctx.strokeStyle = pal.woodDark;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.roundRect(-1.9, -roadW * 0.48, 3.8, roadW * 0.96, 0.7);
          ctx.fill();
          ctx.stroke();
          if (elemIdx % 4 === 0) {
            for (const s of [-1, 1]) {
              ctx.fillStyle = pal.woodDark;
              ctx.beginPath();
              ctx.arc(0, s * (roadW * 0.55), 1.7, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();

          // Forest pines or coastal sand boulders beside the boardwalk
          if (elemIdx % 6 === 3) {
            const side = elemIdx % 12 === 3 ? 1 : -1;
            const ox = px + nx * side * (roadW * 0.9 + 9 + h1 * 8);
            const oy = py + ny * side * (roadW * 0.9 + 9 + h1 * 8);
            if (style === "forest_boardwalk") {
              drawMiniPineCluster(ctx, ox, oy, 0.85 + h2 * 0.4, pal, alpha, false);
            } else {
              // Coastal tide pool / sandy boulder
              ctx.fillStyle = pal.sandLight;
              ctx.beginPath();
              ctx.ellipse(ox, oy, 6 + h2 * 3, 4 + h3 * 2, h1, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = pal.stoneMid;
              ctx.strokeStyle = pal.inkSoft;
              ctx.lineWidth = 0.9;
              ctx.beginPath();
              ctx.arc(ox, oy - 0.5, 3.2 + h3 * 1.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
        } else if (style === "cliff_stairway") {
          // Carved mountain stone stair flights alternating with landing slabs
          const isStairRun = elemIdx % 7 < 4;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang);
          if (isStairRun) {
            ctx.fillStyle = pal.stoneLight;
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 0.95;
            ctx.beginPath();
            ctx.roundRect(-2.1, -roadW * 0.46, 4.2, roadW * 0.92, 1.0);
            ctx.fill();
            ctx.stroke();
          }
          // Low cliff parapet blocks along outer edge
          if (elemIdx % 3 === 0) {
            ctx.fillStyle = pal.ravineRock;
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 0.9;
            ctx.fillRect(-2.5, roadW * 0.48, 5, 2.6);
            ctx.strokeRect(-2.5, roadW * 0.48, 5, 2.6);
          }
          ctx.restore();
        } else if (style === "alpine_snow_trail") {
          // Frost-dusted slate stones + snowdrifts + warm fire-brazier cairns!
          const lat = (h1 - 0.5) * roadW * 0.36;
          ctx.save();
          ctx.translate(px + nx * lat, py + ny * lat);
          ctx.rotate(ang + (h2 - 0.5) * 0.25);
          ctx.fillStyle = h3 > 0.45 ? pal.snowLight : pal.marbleShade;
          ctx.strokeStyle = pal.inkSoft;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.roundRect(-roadW * 0.2, -roadW * 0.16, roadW * 0.4, roadW * 0.32, 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          if (elemIdx % 6 === 2) {
            const side = elemIdx % 12 === 2 ? 1 : -1;
            const ox = px + nx * side * (roadW * 0.9 + 7 + h1 * 6);
            const oy = py + ny * side * (roadW * 0.9 + 7 + h1 * 6);
            if (h2 > 0.45) {
              drawMiniPineCluster(ctx, ox, oy, 0.82 + h3 * 0.35, pal, alpha, true);
            } else {
              // Glowing warm fire-brazier beacon in the snow!
              ctx.fillStyle = pal.snowLight;
              ctx.beginPath();
              ctx.ellipse(ox, oy + 1, 6.5, 4.2, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = pal.stoneDark;
              ctx.strokeStyle = pal.ink;
              ctx.lineWidth = 1.1;
              ctx.beginPath();
              ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              const flicker = 0.85 + Math.sin(tSec * 5.2 + elemIdx) * 0.15;
              drawWarmLanternPool(ctx, ox, oy, 14 * flicker, pal, alpha * 0.95);
            }
          }
        } else {
          // Imperial Highway & River Causeway: Organic clusters of irregular hand-inked flat cobbles & grit pebbles
          // scattered naturally across the roadbed (never a single uniform dotted centerline!)
          const cobbleCount = roadW >= 26 ? 2 : 1;
          for (let cIdx = 0; cIdx < cobbleCount; cIdx++) {
            const ch1 = hash1(seed * 113 + elemIdx * 29 + cIdx * 17);
            const ch2 = hash1(seed * 151 + elemIdx * 41 + cIdx * 23);
            const ch3 = hash1(seed * 197 + elemIdx * 53 + cIdx * 31);
            if (ch1 < 0.24) continue;
            const lat = ((cIdx === 0 ? ch2 * 0.52 - 0.36 : ch2 * 0.52 - 0.14)) * roadW;
            const alongJit = (ch3 - 0.5) * stepDist * 0.55;
            const sw = Math.max(3.2, Math.min(11.5, roadW * (0.11 + ch2 * 0.11)));
            const sh = Math.max(2.4, Math.min(8.2, roadW * (0.08 + ch3 * 0.08)));
            ctx.save();
            ctx.translate(px + ux * alongJit + nx * lat, py + uy * alongJit + ny * lat);
            ctx.rotate(ang + (ch1 - 0.5) * 0.75);
            ctx.fillStyle =
              style === "river_bridge_causeway"
                ? ch3 > 0.5
                  ? pal.marble
                  : pal.stoneMid
                : ch3 > 0.55
                  ? pal.isNight
                    ? "#758b98"
                    : "#efd697"
                  : ch3 > 0.25
                    ? pal.isNight
                      ? "#5b6f7b"
                      : "#d6b062"
                    : pal.isNight
                      ? "#4e616d"
                      : "#c8a052";
            ctx.strokeStyle = pal.isNight ? "rgba(15,24,34,0.52)" : "rgba(68, 50, 24, 0.44)";
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.roundRect(-sw * 0.5, -sh * 0.5, sw, sh, Math.min(sw, sh) * 0.38);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }

          // Broken hand-inked sepia road edge strokes + encroaching green grass-blade tufts
          for (const side of [-1, 1] as const) {
            const edgeGate = hash1(seed * 97 + elemIdx * 19 + (side > 0 ? 3 : 11));
            const wobble = (hash1(seed * 131 + elemIdx * 17 + side) - 0.5) * 1.8;
            const ex = px + nx * side * (roadW * 0.49 + wobble);
            const ey = py + ny * side * (roadW * 0.49 + wobble);
            if (edgeGate < 0.58) {
              const segHalf = stepDist * 0.42;
              ctx.strokeStyle = pal.ink;
              ctx.lineWidth = 1.15;
              ctx.globalAlpha = alpha * 0.56;
              ctx.beginPath();
              ctx.moveTo(ex - ux * segHalf, ey - uy * segHalf);
              ctx.lineTo(ex + ux * segHalf, ey + uy * segHalf);
              ctx.stroke();
              ctx.globalAlpha = alpha;
            } else if (edgeGate > 0.74) {
              ctx.strokeStyle = pal.isNight ? "#2a5752" : "#3a561e";
              ctx.lineWidth = 1.15;
              for (let b = -1; b <= 1; b++) {
                ctx.beginPath();
                ctx.moveTo(ex + ux * b * 2.1, ey + uy * b * 2.1 + 1.5);
                ctx.lineTo(ex + ux * b * 2.8 - nx * side * 1.6, ey + uy * b * 2.8 - 3.6);
                ctx.stroke();
              }
            }
          }
        }

        distAcc += stepDist * (0.86 + h3 * 0.28);
        elemIdx += 1;
      }
      distAcc -= segLen;
    }
  }

  ctx.restore();
}

function drawMiniPineCluster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  pal: CartoPalette,
  alpha: number,
  snowCapped: boolean,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(2.2, 3.2, 8.5, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const tiers: [number, number, number][] = [
    [0, 1, 7.6],
    [-0.4, -2.6, 5.8],
    [-0.6, -5.8, 3.8],
  ];
  for (const [tx, ty, rad] of tiers) {
    ctx.fillStyle = pal.foliageDark;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.arc(tx, ty, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = snowCapped ? pal.snowLight : pal.foliage;
    ctx.beginPath();
    ctx.arc(tx - 1.1, ty - 1.1, rad * 0.62, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function traceTaperedRibbon(
  ctx: CanvasRenderingContext2D,
  pts: readonly [number, number][],
  halfWidthAt: (t: number, i: number) => number,
) {
  const n = pts.length;
  if (n < 2) return;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = pts[i]!;
    const prev = pts[Math.max(0, i - 1)]!;
    const next = pts[Math.min(n - 1, i + 1)]!;
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const hw = Math.max(0, halfWidthAt(t, i));
    left.push([p[0] + nx * hw, p[1] + ny * hw]);
    right.push([p[0] - nx * hw, p[1] - ny * hw]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0]![0], left[0]![1]);
  for (let i = 1; i < n; i++) ctx.lineTo(left[i]![0], left[i]![1]);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i]![0], right[i]![1]);
  ctx.closePath();
}

function drawRiparianBoulderBush(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  pal: CartoPalette,
  alpha: number,
  seed: number,
  isRockyOnly: boolean,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft ground shadow
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(2, 2.8, 12, 7.5, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Mossy river boulders
  const rocks: [number, number, number, number][] = [
    [-4.5, 1.5, 6.2, 4.4],
    [4.2, 2.0, 5.4, 3.8],
    [0, -1.2, 5.0, 3.6],
  ];
  for (let i = 0; i < rocks.length; i++) {
    const [rx, ry, rw, rh] = rocks[i]!;
    ctx.fillStyle = i % 2 === 0 ? pal.stoneMid : pal.ravineRock;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.ellipse(rx, ry, rw, rh, (hash1(seed + i * 7) - 0.5) * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (!isRockyOnly) {
    // Lush riparian shrub canopy concealing stream headwater / outflow naturally
    const puffs: [number, number, number][] = [
      [-5.5, -2.5, 5.8],
      [4.5, -1.8, 5.2],
      [-0.5, -4.5, 6.4],
    ];
    for (const [px, py, pr] of puffs) {
      ctx.fillStyle = pal.foliageDark;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = pal.foliage;
      ctx.beginPath();
      ctx.arc(px - 1.1, py - 1.1, pr * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draws a tapered, hand-inked meandering creek, rocky mountain ravine, or jagged glacier crevasse
 * crossing a Micro Lesson's clearing BEFORE the road & bridge span over it (ZERO blunt round sausage caps!).
 */
function drawMicroCrossingTerrain(
  ctx: CanvasRenderingContext2D,
  feature: NonNullable<IslandLesson["crossingFeature"]>,
  r: MapRect,
  zoom: number,
  pal: CartoPalette,
  alpha: number,
  tSec: number,
) {
  const pts = feature.path.map(([u, v]) => uvToPx(u, v, r));
  if (pts.length < 3 || alpha < 0.04) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const halfBase = Math.max(7.5, Math.min(13.5, zoom * 1.55));
  const pStart = pts[0]!;
  const pEnd = pts[pts.length - 1]!;

  if (feature.kind === "creek") {
    const bankWave = (t: number) =>
      Math.pow(Math.sin(Math.PI * t), 0.72) *
      (0.88 + 0.18 * Math.sin(t * 13.4 + 1.2) + 0.1 * Math.cos(t * 21.7));

    // Soft end-feathered gradient so stream blends into meadow watercolor
    const makeGrad = (midColor: string, edgeAlpha: number) => {
      const g = ctx.createLinearGradient(pStart[0], pStart[1], pEnd[0], pEnd[1]);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(0.1, midColor);
      g.addColorStop(0.9, midColor);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = alpha * edgeAlpha;
      return g;
    };

    // 1. Tapered warm sandy/pebble bank
    traceTaperedRibbon(ctx, pts, (t) => (halfBase + 4.8) * bankWave(t));
    ctx.fillStyle = makeGrad(pal.sandLight, 0.52);
    ctx.fill();

    // 2. Tapered hand-inked bank rim + deep water channel
    traceTaperedRibbon(ctx, pts, (t) => (halfBase + 1.2) * bankWave(t));
    ctx.fillStyle = makeGrad(pal.inkSoft, 0.75);
    ctx.fill();

    traceTaperedRibbon(ctx, pts, (t) => halfBase * bankWave(t));
    ctx.fillStyle = makeGrad(pal.waterDeep, 0.9);
    ctx.fill();

    // 3. Inner turquoise sunlit flow ribbon
    traceTaperedRibbon(ctx, pts, (t) => halfBase * 0.62 * bankWave(t));
    ctx.fillStyle = makeGrad(pal.waterMid, 0.82);
    ctx.fill();

    // 4. Gentle flowing water-shimmer streamlines inside middle 68% of stream
    const i0 = Math.max(1, Math.floor(pts.length * 0.16));
    const i1 = Math.min(pts.length - 2, Math.ceil(pts.length * 0.84));
    if (i1 > i0) {
      ctx.beginPath();
      ctx.moveTo(pts[i0]![0], pts[i0]![1]);
      for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
      ctx.globalAlpha = alpha * 0.58;
      ctx.strokeStyle = pal.waterFoam;
      ctx.lineWidth = 1.45;
      ctx.setLineDash([9, 13]);
      ctx.lineDashOffset = -tSec * 20;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 5. Natural mossy boulder & bush clusters concealing headwater & outflow tips
    const headPt = pts[Math.min(pts.length - 1, 2)]!;
    const tailPt = pts[Math.max(0, pts.length - 3)]!;
    const bushScale = Math.max(0.85, Math.min(1.28, zoom * 0.16));
    drawRiparianBoulderBush(ctx, headPt[0], headPt[1], bushScale, pal, alpha * 0.95, 17, false);
    drawRiparianBoulderBush(ctx, tailPt[0], tailPt[1], bushScale * 0.95, pal, alpha * 0.95, 53, false);
  } else if (feature.kind === "ravine") {
    // Tapered jagged mountain rock cleft (sharp pointed tips, rocky stepped rim)
    const cleftWave = (t: number, i: number) =>
      Math.pow(Math.sin(Math.PI * t), 0.85) *
      (0.82 + 0.28 * hash1(i * 19 + 7));

    traceTaperedRibbon(ctx, pts, (t, i) => (halfBase + 4.5) * cleftWave(t, i));
    ctx.globalAlpha = alpha * 0.68;
    ctx.fillStyle = pal.ravineRock;
    ctx.fill();
    ctx.strokeStyle = pal.inkSoft;
    ctx.lineWidth = 1.0;
    ctx.stroke();

    traceTaperedRibbon(ctx, pts, (t, i) => halfBase * 0.88 * cleftWave(t, i));
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillStyle = pal.ravineDark;
    ctx.fill();

    const headPt = pts[1]!;
    const tailPt = pts[pts.length - 2]!;
    const rockScale = Math.max(0.75, Math.min(1.12, zoom * 0.14));
    drawRiparianBoulderBush(ctx, headPt[0], headPt[1], rockScale, pal, alpha * 0.9, 29, true);
    drawRiparianBoulderBush(ctx, tailPt[0], tailPt[1], rockScale, pal, alpha * 0.9, 71, true);
  } else {
    // Jagged Alpine Glacier Fissure: sharp hairline ice cracks at tips, frost rim, slate-ice wall & dark abyss!
    const iceJagged = (t: number, i: number) =>
      Math.pow(Math.sin(Math.PI * t), 0.92) *
      (0.76 + 0.34 * hash1(i * 23 + 11));

    // Frost-snow outer lip
    traceTaperedRibbon(ctx, pts, (t, i) => (halfBase + 4.2) * iceJagged(t, i));
    ctx.globalAlpha = alpha * 0.72;
    ctx.fillStyle = pal.snowLight;
    ctx.fill();

    // Slate-blue glacier ice wall
    traceTaperedRibbon(ctx, pts, (t, i) => (halfBase + 1.0) * iceJagged(t, i));
    ctx.globalAlpha = alpha * 0.88;
    ctx.fillStyle = pal.isNight ? "#2a4458" : "#56758a";
    ctx.fill();
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.05;
    ctx.stroke();

    // Deep dark mountain chasm core
    traceTaperedRibbon(ctx, pts, (t, i) => halfBase * 0.58 * iceJagged(t, i));
    ctx.globalAlpha = alpha * 0.94;
    ctx.fillStyle = pal.isNight ? "#0b141d" : "#1b2d3b";
    ctx.fill();
  }

  ctx.restore();
}

function drawCourseSettlement(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  kind: IslandLandmarkKind,
  biome: IslandBiomeKind,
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

  const apron = ctx.createRadialGradient(0, 0, 4, 0, 0, 26);
  apron.addColorStop(
    0,
    biome === "alpine" ? "rgba(225,236,246,0.34)" : pal.roadVerge,
  );
  apron.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = apron;
  ctx.beginPath();
  ctx.ellipse(0, 1, 26, 17, 0, 0, Math.PI * 2);
  ctx.fill();

  if (kind === "statue") {
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(3, 3.5, 17, 11.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.stoneMid;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 15.5, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.ellipse(0, -0.5, 9.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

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
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.roundRect(-14, -9, 31, 21, 5);
    ctx.fill();

    ctx.fillStyle = pal.stoneMid;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.roundRect(-15.5, -10.5, 31, 20.5, 4.5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.roadFill;
    ctx.beginPath();
    ctx.roundRect(-12.5, -7.8, 25, 15, 2.5);
    ctx.fill();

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
  } else if (kind === "summit" || biome === "alpine") {
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(3, 3.5, 18, 12.5, 0, 0, Math.PI * 2);
    ctx.fill();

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
    const tilt = (hash1(seed * 17) - 0.5) * 0.35;
    ctx.rotate(tilt);
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(2.5, 3, 15.5, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = biome === "forest" ? pal.woodMid : pal.stoneMid;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 14.5, 9.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = biome === "forest" ? pal.woodLight : pal.roofRed;
    ctx.fillRect(-11.5, -4.8, 12.5, 7.6);
    ctx.fillStyle = biome === "forest" ? pal.woodMid : pal.roofRedShade;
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

function drawLessonSanctuary(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  lessonIndex: number,
  totalLessons: number,
  biome: IslandBiomeKind,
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

  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(2.5, 3, 19, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle =
    biome === "forest" || biome === "harbor"
      ? pal.woodMid
      : biome === "alpine"
        ? pal.marbleShade
        : pal.stoneMid;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, 17.5, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle =
    biome === "forest" || biome === "harbor"
      ? pal.woodLight
      : biome === "alpine"
        ? pal.snowLight
        : pal.roadFill;
  ctx.beginPath();
  ctx.ellipse(0, -0.5, 13.5, 8.8, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isFirst) {
    for (const side of [-1, 1]) {
      ctx.fillStyle = pal.stoneLight;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(side * 9.5 - 3.6, -5.5, 7.2, 8.2, 1.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = biome === "alpine" ? pal.roofSlate : pal.roofRed;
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
    ctx.fillStyle = pal.shadow;
    ctx.fillRect(-9.5 + 2, -6.5 + 2, 19, 10.5);
    ctx.fillStyle = biome === "alpine" ? pal.roofSlate : pal.roofRed;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.3;
    ctx.fillRect(-9.5, -6.5, 19, 10.5);
    ctx.fillStyle = biome === "alpine" ? pal.roofSlateShade : pal.roofRedShade;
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

function drawConceptMonument(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  archKind: ConceptArchKind,
  biome: IslandBiomeKind,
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

  const isTimber = biome === "forest" || biome === "harbor";
  const isSnow = biome === "alpine";
  const padRx = archKind === "sanctuary" || archKind === "bastion" ? 24 : 19;
  const padRy = padRx * 0.72;
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(3, 3.5, padRx, padRy, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isTimber ? pal.woodMid : isSnow ? pal.marbleShade : pal.stoneMid;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.ellipse(0, 0, padRx - 1.5, padRy - 1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isTimber ? pal.woodLight : isSnow ? pal.snowLight : pal.roadStone;
  ctx.beginPath();
  ctx.ellipse(0, -0.5, padRx - 6, padRy - 4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (archKind === "gate") {
    for (const s of [-1, 1]) {
      ctx.fillStyle = isTimber ? pal.woodLight : pal.stoneLight;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(s * 10 - 3.5, -5.5, 7, 9, 1.5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = isSnow ? pal.roofSlate : pal.roofRed;
    ctx.beginPath();
    ctx.roundRect(-12, -8, 24, 4.5, 1.5);
    ctx.fill();
    ctx.stroke();
  } else if (archKind === "stele") {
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
    ctx.fillStyle = isSnow ? pal.roofSlate : pal.roofRed;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.35;
    ctx.fillRect(-13.5, -7.5, 14, 9.5);
    ctx.fillStyle = isSnow ? pal.roofSlateShade : pal.roofRedShade;
    ctx.fillRect(-13.5, -2.5, 14, 4.5);
    ctx.strokeRect(-13.5, -7.5, 14, 9.5);
    ctx.fillStyle = pal.stoneLight;
    ctx.beginPath();
    ctx.roundRect(4.5, -5.5, 8.5, 8.5, 1.8);
    ctx.fill();
    ctx.stroke();
  } else if (archKind === "pavilion") {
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
    ctx.fillStyle = pal.stoneLight;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.roundRect(-13, -9.5, 26, 17, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isSnow ? pal.roofSlate : pal.roofRed;
    ctx.fillRect(-8.5, -5.8, 17, 9.6);
    ctx.fillStyle = isSnow ? pal.roofSlateShade : pal.roofRedShade;
    ctx.fillRect(-8.5, -1, 17, 4.8);
    ctx.strokeRect(-8.5, -5.8, 17, 9.6);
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
  tSec: number;
  isNight: boolean;
  graphFocus: number;
  unlockedZones: ReadonlySet<FogZoneId>;
  towerCourseIds: ReadonlySet<string>;
  courseState: ReadonlyMap<string, { childT: number; parentIconA: number }>;
  microLesson: IslandLesson | null;
  microVisA: number;
};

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
    towerCourseIds,
    courseState,
    microLesson,
    microVisA,
  } = p;

  const pal = getPalette(isNight);
  const sceneryFade = 1 - graphFocus * 0.72;
  if (sceneryFade < 0.05) return;

  const cMap = new Map<string, IslandCourse>(data.courses.map((c) => [c.id, c]));
  const siblingFade = 1 - smooth01(microVisA, 0.06, 0.48);

  // 0. Progressive In-Place HD Upgrade of the Native Painted Island Roads!
  // As the camera zooms past 1.65x, overpaints the exact low-res JPEG dirt road splines on `island-l1.jpg`
  // at 1:1 matching world width (`0.0088 * r.w`) with infinite-resolution watercolor earth, cobbles & grass tufts!
  const nativeUpgradeA = smooth01(zoom, 1.65, 2.65) * sceneryFade;
  if (nativeUpgradeA > 0.03) {
    const nativeW = Math.max(9, 0.0102 * r.w);
    ALL_PAINTED_WEST_ROADS.forEach((branch, bIdx) => {
      // Filter branch vertices to currently unlocked fog zones (v>=0.625 -> Z0, 0.385..0.625 -> Z1, <0.385 -> Z2)
      const unlockedPts = branch.filter(([_, v]) => {
        const z: FogZoneId = v >= 0.625 ? 0 : v >= 0.385 ? 1 : 2;
        return unlockedZones.has(z);
      });
      if (unlockedPts.length < 2) return;
      const dense = sampleCatmullRom2D(unlockedPts, 8).map(([u, v]) => uvToPx(u, v, r));
      drawStyledRoute(
        ctx,
        dense,
        "imperial_highway",
        nativeW,
        pal,
        nativeUpgradeA * 0.98,
        701 + bIdx * 37,
        true,
        tSec,
      );
    });
  }

  // 1. Unified Island-Wide Travel Network (6 distinct road/boardwalk/stair/bridge/ferry styles!)
  const worldRouteA = (1 - smooth01(zoom, 4.3, 5.8)) * sceneryFade * siblingFade;
  if (worldRouteA > 0.04) {
    const detailedMacro = zoom >= 1.85;
    for (let i = 0; i < data.worldRoutes.length; i++) {
      const wr: IslandWorldRoute = data.worldRoutes[i]!;
      const fc = cMap.get(wr.fromCourseId);
      const tc = cMap.get(wr.toCourseId);
      if (!fc || !tc) continue;
      const fOpen = unlockedZones.has(fc.fogZone);
      const tOpen = unlockedZones.has(tc.fogZone);
      if (!fOpen && !tOpen) continue;

      let pts = wr.pts.map(([u, v]) => uvToPx(u, v, r));
      let routeAlpha = worldRouteA * (zoom < 1.5 ? 0.62 : 0.84);

      // If one end enters a sealed fog zone, draw only the starter-side half fading into the mist!
      if (!fOpen || !tOpen) {
        const half = Math.max(2, Math.floor(pts.length * 0.48));
        pts = fOpen ? pts.slice(0, half) : pts.slice(pts.length - half);
        routeAlpha *= 0.52;
      }

      const rw = Math.max(3.2, Math.min(11.5, 2.55 * Math.pow(zoom, 0.78)));
      drawStyledRoute(
        ctx,
        pts,
        wr.style,
        rw,
        pal,
        routeAlpha,
        i * 31 + 7,
        detailedMacro,
        tSec,
      );

      if (wr.crossing && fOpen && tOpen) {
        const [bx, by] = uvToPx(wr.crossing.u, wr.crossing.v, r);
        const span =
          wr.crossing.kind === "suspension_bridge"
            ? Math.max(13, Math.min(32, 11.2 * Math.pow(zoom, 0.72)))
            : Math.max(16, Math.min(38, 13.5 * Math.pow(zoom, 0.72)));
        const wid = Math.max(6.8, span * 0.42);
        drawCrossingStructure(
          ctx,
          bx,
          by,
          wr.crossing.angle,
          wr.crossing.kind,
          span,
          wid,
          pal,
          Math.min(1, routeAlpha * 1.2),
          tSec,
        );
      }
    }
  }

  // 2. Macro Hand-Inked Architectural Settlements under every visible Course
  for (const c of data.courses) {
    const locked = !unlockedZones.has(c.fogZone);
    if (locked && !towerCourseIds.has(c.id)) continue;
    const cs = courseState.get(c.id);
    const settleA = (locked ? 0.85 : cs?.parentIconA ?? 1) * sceneryFade;
    if (settleA < 0.05) continue;
    const [sx, sy] = uvToPx(c.u, c.v, r);
    if (sx < -40 || sx > viewW + 40 || sy < -40 || sy > viewH + 40) continue;
    const scale = 0.72 + Math.min(1.5, zoom * 0.24);
    drawCourseSettlement(ctx, sx, sy + 2, c.kind, c.biome, scale, pal, settleA, c.seed);
  }

  // 3. Meso Course Trails (`L1 -> L2 -> L3`) seamlessly tied into upstream/downstream World Routes!
  for (const c of data.courses) {
    const cs = courseState.get(c.id);
    if (!unlockedZones.has(c.fogZone) || !cs || cs.childT < 0.1) continue;
    const mesoA = smooth01(cs.childT, 0.1, 0.75) * sceneryFade * siblingFade;
    if (mesoA < 0.04) continue;

    if (c.lessons.length >= 1) {
      const roadCtrl: [number, number][] = [];
      // Connect incoming spur smoothly from nearest upstream course toward L1
      const inId = c.prereqs[0];
      const inC = inId ? cMap.get(inId) : undefined;
      const firstL = c.lessons[0]!;
      if (inC && unlockedZones.has(inC.fogZone)) {
        roadCtrl.push([
          firstL.u + (inC.u - firstL.u) * 0.28,
          firstL.v + (inC.v - firstL.v) * 0.28,
        ]);
      }
      for (const l of c.lessons) roadCtrl.push([l.u, l.v]);
      // Connect outgoing spur smoothly from Ln toward downstream successor
      const outId = c.successors[0];
      const outC = outId ? cMap.get(outId) : undefined;
      const lastL = c.lessons[c.lessons.length - 1]!;
      if (outC && unlockedZones.has(outC.fogZone)) {
        roadCtrl.push([
          lastL.u + (outC.u - lastL.u) * 0.28,
          lastL.v + (outC.v - lastL.v) * 0.28,
        ]);
      }

      if (roadCtrl.length >= 2) {
        const dense = sampleCatmullRom2D(roadCtrl, 10).map(([u, v]) => uvToPx(u, v, r));
        const rw = Math.max(8, Math.min(24, 0.0062 * r.w));
        // Skip duplicate ochre stroke if all lessons of this course already sit on the upgraded native road!
        const allNative = c.lessons.every((l) => l.snappedToNativeRoad) && c.routeStyle === "imperial_highway";
        if (!allNative) {
          drawStyledRoute(
            ctx,
            dense,
            c.routeStyle,
            rw,
            pal,
            mesoA * 0.94,
            c.seed * 13,
            true,
            tSec,
          );
        }
      }
    }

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
        l.biome,
        sc,
        pal,
        mesoA * 0.95,
        l.seed,
      );
    }
  }

  // 4. Micro Biome Environment (Creek/Ravine/Crevasse + Arched/Rope Bridges + Biome-Styled Difficulty Road)
  if (microLesson && microVisA > 0.04) {
    const l = microLesson;
    const microRoadA = microVisA * sceneryFade;

    // 4A. Meandering Creek / Mountain Ravine / Glacier Crevasse cutting across the clearing
    if (l.crossingFeature) {
      drawMicroCrossingTerrain(
        ctx,
        l.crossingFeature,
        r,
        zoom,
        pal,
        microRoadA,
        tSec,
      );
    }

    // 4B. When `l.snappedToNativeRoad` is true, the background's own upgraded road IS the road (ZERO duplicate road!).
    // Otherwise (off-spine forest boardwalk, river causeway, cliff stairs, alpine snow trail), render the biome trail at full terrain scale!
    if (!l.snappedToNativeRoad) {
      const parentC = cMap.get(l.courseId);
      const prevL = parentC?.lessons[l.index - 2];
      const nextL = parentC?.lessons[l.index];
      const microRw = Math.max(18, Math.min(34, 0.0068 * r.w));

      if (prevL) {
        const leadIn: [number, number][] = [
          uvToPx(l.u + (prevL.u - l.u) * 0.55, l.v + (prevL.v - l.v) * 0.55, r),
          uvToPx(l.u, l.v, r),
        ];
        drawStyledRoute(
          ctx,
          leadIn,
          l.routeStyle,
          microRw * 0.85,
          pal,
          microRoadA * 0.55,
          l.seed * 11,
          true,
          tSec,
        );
      }
      if (nextL && l.conceptRoad.length >= 2) {
        const endPt = l.conceptRoad[l.conceptRoad.length - 1]!;
        const dx = nextL.u - l.u;
        const dy = nextL.v - l.v;
        const leadOut: [number, number][] = [
          uvToPx(endPt[0], endPt[1], r),
          uvToPx(endPt[0] + dx * 0.45, endPt[1] + dy * 0.45, r),
        ];
        drawStyledRoute(
          ctx,
          leadOut,
          l.routeStyle,
          microRw * 0.82,
          pal,
          microRoadA * 0.48,
          l.seed * 17,
          true,
          tSec,
        );
      }

      if (l.conceptRoad.length >= 2) {
        const roadPts = l.conceptRoad.map(([u, v]) => uvToPx(u, v, r));
        drawStyledRoute(
          ctx,
          roadPts,
          l.routeStyle,
          microRw,
          pal,
          microRoadA * 0.96,
          l.seed * 29,
          true,
          tSec,
        );
      }
    }

    // 4C. Illustrated Arched Stone Bridge / Swaying Rope Suspension Bridge spanning right over the creek/ravine/crevasse!
    if (l.crossingFeature) {
      const [bx, by] = uvToPx(
        l.crossingFeature.bridgeU,
        l.crossingFeature.bridgeV,
        r,
      );
      const bridgeKind =
        l.crossingFeature.kind === "creek"
          ? "stone_bridge"
          : "suspension_bridge";
      const span = Math.max(36, Math.min(64, zoom * 7.2));
      const wid = Math.max(16, Math.min(25, zoom * 2.85));
      drawCrossingStructure(
        ctx,
        bx,
        by,
        l.crossingFeature.bridgeAngle,
        bridgeKind,
        span,
        wid,
        pal,
        microRoadA,
        tSec,
      );
    }

    // 4D. Short roadside courtyard stone spurs stepping off the road into each concept's monument
    for (let i = 0; i < l.conceptNodes.length; i++) {
      const cn: IslandConceptNode = l.conceptNodes[i]!;
      const [rx, ry] = uvToPx(cn.roadU, cn.roadV, r);
      const [cx, cy] = uvToPx(cn.u, cn.v, r);
      if (Math.hypot(cx - rx, cy - ry) > 10) {
        drawStyledRoute(
          ctx,
          [
            [rx, ry],
            [cx, cy + 3],
          ],
          l.snappedToNativeRoad ? "imperial_highway" : l.routeStyle,
          Math.max(9, Math.min(15, zoom * 1.65)),
          pal,
          microRoadA * 0.88,
          l.seed * 43 + i * 7,
          true,
          tSec,
        );
      }
    }

    // 4E. Entry Gatehouse + Difficulty-Scaling Biome Monuments
    const [elx, ely] = uvToPx(l.u, l.v, r);
    drawLessonSanctuary(
      ctx,
      elx,
      ely + 4,
      1,
      3,
      l.biome,
      1.18,
      pal,
      microRoadA * 0.98,
      l.seed,
    );

    for (let i = 0; i < l.conceptNodes.length; i++) {
      const cn = l.conceptNodes[i]!;
      const [cx, cy] = uvToPx(cn.u, cn.v, r);
      if (cx < -60 || cx > viewW + 60 || cy < -60 || cy > viewH + 60) continue;
      drawConceptMonument(
        ctx,
        cx,
        cy + 4,
        cn.archKind,
        l.biome,
        pal,
        microRoadA * 0.98,
        l.seed * 53 + i * 17,
      );
    }
  }
}
