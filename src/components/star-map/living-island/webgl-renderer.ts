import type {
  AiIslandData,
  IslandWorldRoute,
  RouteStyleKind,
} from "@/lib/star-map/living-island-data";
import type { FogZoneId } from "@/lib/star-map/fog-rules";
import {
  ALL_PAINTED_WEST_ROADS,
  ISLAND_ASPECT,
  hash1,
  sampleCatmullRom2D,
} from "./fluid-sim";

const TRAIL_TEX_W = 2048;
const TRAIL_TEX_H = 1140;

function minDistToNativeWestRoad(u: number, v: number): number {
  let best = 999;
  for (const poly of ALL_PAINTED_WEST_ROADS) {
    for (let i = 0; i < poly.length - 1; i++) {
      const [ax, ay] = poly[i]!;
      const [bx, by] = poly[i + 1]!;
      const dx = (bx - ax) * ISLAND_ASPECT;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const t =
        l2 > 1e-9
          ? Math.max(
              0,
              Math.min(1, ((u - ax) * ISLAND_ASPECT * dx + (v - ay) * dy) / l2),
            )
          : 0;
      const pu = ax + (bx - ax) * t;
      const pv = ay + (by - ay) * t;
      const d = Math.hypot((u - pu) * ISLAND_ASPECT, v - pv);
      if (d < best) best = d;
    }
  }
  return best;
}

const VS_SRC = `
  attribute vec2 aPos;
  varying vec2 vScreenUv;
  void main() {
    vScreenUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

function buildFragmentShader(hasDeriv: boolean): string {
  return `
    ${hasDeriv ? "#extension GL_OES_standard_derivatives : enable" : ""}
    precision highp float;
    varying vec2 vScreenUv;

    uniform sampler2D uMapL1;
    uniform sampler2D uFlow;
    uniform sampler2D uLive;
    uniform sampler2D uElev;
    uniform sampler2D uDetail;
    uniform sampler2D uRiverCoords;
    uniform sampler2D uCanopy;
    uniform sampler2D uTrailTex;
    uniform vec2 uRes;
    uniform vec2 uMapOrigin;
    uniform vec2 uMapSize;
    uniform float uTime;
    uniform float uZoom;
    uniform float uNight;
    uniform float uWarmTwilight;
    uniform float uGust;
    uniform vec2 uWindDir;
    uniform vec3 uBiomeTint;
    uniform float uGraphFocus;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    float fbm3(vec2 p) {
      return 0.55 * vnoise(p) + 0.30 * vnoise(p * 2.13 + 5.7) + 0.15 * vnoise(p * 4.37 + 11.2);
    }

    vec3 sampleCrispTerrain(vec2 uv, float zoom) {
      vec2 texSize = vec2(2466.0, 1372.0);
      vec2 px = 1.0 / texSize;
      vec3 c = texture2D(uMapL1, uv).rgb;
      if (zoom < 1.85) return c;

      // Smooth 8-neighbor watercolor wash filter (eliminates 8x8 JPEG macroblock halos at high zoom!)
      vec3 n  = texture2D(uMapL1, uv + vec2(0.0, -px.y)).rgb;
      vec3 s  = texture2D(uMapL1, uv + vec2(0.0,  px.y)).rgb;
      vec3 e  = texture2D(uMapL1, uv + vec2( px.x, 0.0)).rgb;
      vec3 w  = texture2D(uMapL1, uv + vec2(-px.x, 0.0)).rgb;
      vec3 ne = texture2D(uMapL1, uv + vec2( px.x, -px.y) * 1.35).rgb;
      vec3 nw = texture2D(uMapL1, uv + vec2(-px.x, -px.y) * 1.35).rgb;
      vec3 se = texture2D(uMapL1, uv + vec2( px.x,  px.y) * 1.35).rgb;
      vec3 sw = texture2D(uMapL1, uv + vec2(-px.x,  px.y) * 1.35).rgb;
      vec3 avgNear = (n + s + e + w) * 0.25;
      vec3 avgWide = (ne + nw + se + sw) * 0.25;
      vec3 smoothWash = c * 0.36 + avgNear * 0.40 + avgWide * 0.24;

      // Gentle hue-preserving watercolor wash: melts 8x8 JPEG macroblocks on flat washes while keeping
      // the artist's original warm olive/umber brushstroke colors 100% intact (ZERO harsh black blotches!)
      float lumC = dot(c, vec3(0.299, 0.587, 0.114));
      float lumW = dot(avgWide, vec3(0.299, 0.587, 0.114));
      float zoomT = smoothstep(1.85, 5.8, zoom);
      float edgeKeep = smoothstep(0.032, 0.145, abs(lumW - lumC));
      vec3 cleanBase = mix(c, smoothWash, zoomT * 0.58 * (1.0 - edgeKeep * 0.65));
      return cleanBase;
    }

    void main() {
      vec2 cssPx = vec2(vScreenUv.x * uRes.x, (1.0 - vScreenUv.y) * uRes.y);
      vec2 uv = (cssPx - uMapOrigin) / uMapSize;

      vec2 clUv = clamp(uv, vec2(0.004), vec2(0.996));
      // Wide C1-smooth perimeter feather (ZERO rectangular seam at any pan, zoom, dusk, or midnight!)
      float borderX = smoothstep(-0.02, 0.085, uv.x) * smoothstep(1.02, 0.915, uv.x);
      float borderY = smoothstep(-0.02, 0.085, uv.y) * smoothstep(1.02, 0.915, uv.y);
      float inBounds = borderX * borderY;

      vec4 flowTex = texture2D(uFlow, clUv);
      vec4 liveTex = texture2D(uLive, clUv);
      vec4 elevTex = texture2D(uElev, clUv);
      vec4 rcTex   = texture2D(uRiverCoords, clUv);

      float riverMask = flowTex.r * inBounds;
      vec2 flowVec = (flowTex.gb - 0.5) * 2.0;
      float oceanMask = mix(1.0, liveTex.r, inBounds);
      float folMask = liveTex.g * inBounds;
      float meadowMask = liveTex.b * inBounds;
      float elev = elevTex.r;
      float landMask = elevTex.g * inBounds;
      float riverS = rcTex.r;
      float riverT = rcTex.g;
      float rcExtra = rcTex.b;

      float microDetailA = smoothstep(2.15, 5.20, uZoom);

      // 1. Domain-warped organic forest canopy & meadow wind gusts
      vec2 aspectUv = vec2(uv.x * 1.797, uv.y);
      float frontWarp = fbm3(aspectUv * 4.8 + vec2(uTime * 0.08, -uTime * 0.06)) * 1.35;
      float gustFront1 = sin((dot(aspectUv, uWindDir) * 15.0 + frontWarp * 4.2) - uTime * 1.75) * 0.5 + 0.5;
      float gustFront2 = fbm3(aspectUv * 9.5 - uWindDir * uTime * 0.95);
      float gust = (gustFront1 * 0.55 + gustFront2 * 0.45) * (0.45 + 0.65 * uGust);
      float tremble = (fbm3(aspectUv * 42.0 + vec2(uTime * 1.6, -uTime * 1.1)) - 0.5) * 0.65;
      vec2 treeShift = (uWindDir * (0.00145 * (gust - 0.30)) + vec2(-uWindDir.y, uWindDir.x) * (0.00048 * tremble)) * folMask;
      treeShift.x /= 1.797;

      // 2. Multi-directional domain-warped ocean swells
      float w1 = fbm3(aspectUv * 12.0 + vec2(uTime * 0.24, uTime * 0.16));
      float w2 = fbm3(aspectUv * 22.0 + vec2(-uTime * 0.19, uTime * 0.27) + w1 * 1.4);
      vec2 oceanShift = vec2(w1 - 0.5, w2 - 0.5) * 0.0022 * oceanMask;

      vec2 sampleUv = clamp(clUv - treeShift + oceanShift, vec2(0.004), vec2(0.996));
      vec3 mapCol = sampleCrispTerrain(sampleUv, uZoom);

      // Sample 2.5D tree/bush canopy mask in lockstep with swaying foliage, and ground trails on static earth
      vec4 canopySway = texture2D(uCanopy, clamp(clUv - treeShift, vec2(0.004), vec2(0.996)));
      vec4 canopyStatic = texture2D(uCanopy, clUv);
      float treeOcc = smoothstep(0.08, 0.42, max(canopySway.r, canopyStatic.r * 0.85)) * inBounds;
      float nativeRoad = canopyStatic.b * inBounds;

      vec2 brushWarp = vec2(
        fbm3(aspectUv * 74.0 + vec2(2.7, 5.1)) - 0.5,
        fbm3(aspectUv * 74.0 + vec2(8.3, 1.9)) - 0.5
      ) * 0.0023;
      vec4 tr = texture2D(uTrailTex, clamp(clUv + brushWarp, vec2(0.004), vec2(0.996)));
      float fineEdgeJit = (fbm3(aspectUv * 210.0) - 0.5) * 0.085;

      // Color-matched infinite ocean derived from full-res L1 + wide smooth fade (zero seam, zero streaks!)
      vec2 periUv = clamp(uv, vec2(0.018), vec2(0.982));
      vec3 periSea = texture2D(uMapL1, periUv).rgb;
      vec3 cornerSea = (
        texture2D(uMapL1, vec2(0.02, 0.02)).rgb +
        texture2D(uMapL1, vec2(0.98, 0.02)).rgb +
        texture2D(uMapL1, vec2(0.02, 0.98)).rgb +
        texture2D(uMapL1, vec2(0.98, 0.98)).rgb
      ) * 0.25;
      float outDist = length(uv - periUv);
      vec3 baseSea = mix(periSea, cornerSea, smoothstep(0.0, 0.12, outDist));
      float seaVar = fbm3(aspectUv * 7.2 + vec2(uTime * 0.07, -uTime * 0.05));
      float seaVar2 = fbm3(aspectUv * 15.0 + vec2(-uTime * 0.06, uTime * 0.07) + 3.4);
      vec3 outerOcean = baseSea * (0.94 + 0.11 * seaVar) + vec3(0.018, 0.032, 0.038) * smoothstep(0.58, 0.86, seaVar2);
      vec3 col = mix(outerOcean, mapCol, inBounds);

      // 2B. Native Painted West Road: 0.0px shape shift, subtle close-zoom watercolor earth & mineral grain!
      if (nativeRoad > 0.12 && treeOcc < 0.88 && microDetailA > 0.02) {
        float nrMask = smoothstep(0.14, 0.58, nativeRoad) * (1.0 - treeOcc) * microDetailA;
        float grit = fbm3(aspectUv * 240.0) - 0.5;
        float peb = smoothstep(0.85, 0.95, vnoise(aspectUv * 420.0 + 4.2));
        col += vec3(0.042, 0.036, 0.015) * grit * nrMask;
        col = mix(col, col * 0.85 + vec3(0.035, 0.032, 0.018), peb * nrMask * 0.38);
      }

      // 2C. Ground-Layer Watercolor Trails (100% occluded BEHIND 2.5D tree canopies & bushes, seamless SDF union!)
      float groundClear = (1.0 - treeOcc)
        * (1.0 - smoothstep(0.10, 0.58, nativeRoad))
        * (1.0 - smoothstep(0.10, 0.34, oceanMask))
        * (1.0 - smoothstep(0.16, 0.44, riverMask))
        * inBounds;
      float rVal = tr.r + fineEdgeJit;
      float gVal = tr.g + fineEdgeJit;
      float landTrail = max(rVal, gVal);
      if (landTrail > 0.24 && groundClear > 0.01) {
        float isWoodOrCauseway = step(rVal, gVal);
        float terLum = dot(col, vec3(0.299, 0.587, 0.114));
        float shadeMod = clamp(0.56 + 0.68 * terLum, 0.42, 1.16);

        float vergeA  = smoothstep(0.26, 0.48, landTrail) * groundClear;
        float coreA   = smoothstep(0.46, 0.72, landTrail) * groundClear;
        float rimLine = smoothstep(0.40, 0.50, landTrail) * (1.0 - smoothstep(0.52, 0.63, landTrail)) * groundClear;

        float stairZone  = smoothstep(0.46, 0.60, elev) * (1.0 - smoothstep(0.75, 0.84, elev));
        float alpineZone = smoothstep(0.74, 0.84, elev);

        vec3 earthPigment  = vec3(0.73, 0.70, 0.44) * shadeMod;
        vec3 stairPigment  = vec3(0.75, 0.70, 0.56) * shadeMod;
        vec3 alpinePigment = vec3(0.74, 0.79, 0.84) * clamp(0.62 + 0.54 * terLum, 0.52, 1.14);
        vec3 rPigment = mix(mix(earthPigment, stairPigment, stairZone), alpinePigment, alpineZone);

        vec3 woodPigment     = vec3(0.78, 0.68, 0.42) * shadeMod;
        vec3 causewayPigment = vec3(0.76, 0.72, 0.58) * shadeMod;
        float nearRiver = smoothstep(0.36, 0.45, clUv.x) * (1.0 - smoothstep(0.56, 0.65, clUv.x));
        vec3 gPigment = mix(woodPigment, causewayPigment, nearRiver);

        vec3 trailPigment = mix(rPigment, gPigment, isWoodOrCauseway);

        // Organic close-zoom watercolor earth & mineral texture (ZERO mechanical sine-wave zebra stripes!)
        float grainVis = smoothstep(2.0, 4.2, uZoom);
        if (grainVis > 0.02) {
          float washVar = fbm3(aspectUv * 165.0 + vec2(4.1, 7.3)) - 0.5;
          float finePeb = smoothstep(0.84, 0.94, vnoise(aspectUv * 380.0 + 2.1));
          trailPigment += vec3(0.045, 0.038, 0.020) * washVar * grainVis;
          trailPigment = mix(trailPigment, trailPigment * 0.84, finePeb * grainVis * 0.35);
        }

        vec3 vergeTint = col * mix(vec3(0.84, 0.86, 0.72), vec3(0.76, 0.72, 0.64), max(stairZone, isWoodOrCauseway));
        col = mix(col, vergeTint, vergeA * 0.56);
        col = mix(col, trailPigment, coreA * 0.86);
        vec3 sepiaRim = mix(vec3(0.25, 0.27, 0.16), vec3(0.22, 0.17, 0.12), max(stairZone, isWoodOrCauseway));
        col = mix(col, sepiaRim, rimLine * 0.42);
      }

      // 3. Hydrodynamic curvilinear river & alpine lake
      if (riverMask > 0.02) {
        float bankDist = abs(riverT - 0.5) * 2.0;
        float chanSpeed = 0.52 + 0.72 * (1.0 - pow(clamp(bankDist, 0.0, 1.0), 1.6));
        float phaseJitter = fbm3(aspectUv * 13.0);
        float tFlow = uTime * 0.26 * chanSpeed + phaseJitter;
        float ph0 = fract(tFlow), ph1 = fract(tFlow + 0.5);
        float blend = abs(2.0 * ph0 - 1.0);
        vec2 fv = vec2(flowVec.x / 1.797, flowVec.y) * (0.0052 * chanSpeed);
        vec3 r0 = sampleCrispTerrain(clamp(clUv - fv * ph0, vec2(0.004), vec2(0.996)), uZoom);
        vec3 r1 = sampleCrispTerrain(clamp(clUv - fv * ph1, vec2(0.004), vec2(0.996)), uZoom);
        vec3 riverCol = mix(r0, r1, blend);

        float wS = riverS * 19.0 - uTime * 0.92 * chanSpeed;
        float wT = riverT * 6.5;
        float warp = fbm3(vec2(wS * 0.55, wT * 0.85));
        float crest = fbm3(vec2(wS + warp * 2.1, wT + warp * 1.45));
        float filament = smoothstep(0.64, 0.74, crest) * (1.0 - smoothstep(0.77, 0.88, crest));
        float bankFoam = smoothstep(0.62, 0.88, crest) * (smoothstep(0.55, 0.95, bankDist) * 0.35 + rcExtra * 0.65);
        float glintA = vnoise(vec2(wS * 2.6 + warp * 2.2, wT * 3.8));
        float glintB = vnoise(aspectUv * 88.0 - vec2(uTime * 1.3, uTime * 1.7));
        float spark = smoothstep(0.79, 0.94, glintA * glintB * 1.45);

        vec3 foamCol = mix(vec3(0.95, 0.99, 1.0), vec3(0.48, 0.90, 0.98), uNight);
        riverCol = mix(riverCol, foamCol, clamp(filament * 0.34 + bankFoam * 0.38, 0.0, 0.56));
        riverCol += mix(vec3(0.45, 0.54, 0.55), vec3(0.22, 0.52, 0.64), uNight) * spark * 0.72;
        col = mix(col, riverCol, riverMask);

        // 3B. Hand-Inked Watercolor Limestone Arch Bridges spanning the flowing river
        if (riverMask > 0.08 && tr.g > 0.24) {
          float bVal = tr.g + fineEdgeJit * 0.42;
          vec4 trShadow = texture2D(uTrailTex, clamp(clUv + vec2(-0.0012, -0.0028), vec2(0.004), vec2(0.996)));
          float bShad = smoothstep(0.34, 0.62, trShadow.g) * riverMask * (1.0 - smoothstep(0.42, 0.56, bVal));
          col *= 1.0 - bShad * 0.36;

          float deckA = smoothstep(0.38, 0.52, bVal) * smoothstep(0.08, 0.28, riverMask) * (1.0 - treeOcc);
          if (deckA > 0.01) {
            float parapet = smoothstep(0.38, 0.48, bVal) * (1.0 - smoothstep(0.51, 0.63, bVal));
            float crown = smoothstep(0.58, 0.78, bVal);
            float masonry = smoothstep(0.80, 0.95, sin(aspectUv.x * 280.0 + aspectUv.y * 90.0)) * smoothstep(1.5, 3.3, uZoom);
            vec3 bridgeCol = mix(vec3(0.72, 0.67, 0.55), vec3(0.86, 0.81, 0.69), crown);
            bridgeCol *= 1.0 - masonry * 0.14;
            bridgeCol = mix(bridgeCol, vec3(0.20, 0.17, 0.13), parapet * 0.74);
            col = mix(col, bridgeCol, deckA * 0.96);
          }
        }
      }

      // 4. Tier-2 sepia-ink topographic elevation contour lines
      float contourVis = smoothstep(1.45, 2.05, uZoom) * (1.0 - smoothstep(3.40, 4.80, uZoom));
      if (contourVis > 0.01 && landMask > 0.25 && riverMask < 0.2) {
        float bands = elev * 13.0;
        float f = abs(fract(bands - 0.5) - 0.5);
        ${hasDeriv ? "float fw = max(0.001, fwidth(bands)); float line = 1.0 - smoothstep(0.0, fw * 1.45, f);" : "float line = 1.0 - smoothstep(0.0, 0.045, f);"}
        float major = 1.0 - smoothstep(0.0, 0.06, abs(fract(elev * 4.333 - 0.5) - 0.5));
        float strength = line * (0.20 + 0.16 * major) * contourVis * smoothstep(0.06, 0.16, elev) * (1.0 - oceanMask);
        vec3 contourInk = mix(vec3(0.24, 0.18, 0.12), vec3(0.42, 0.72, 0.78), uNight);
        col = mix(col, contourInk, clamp(strength, 0.0, 0.42));
      }

      // 5. Breathing coastal surf & ocean glints
      if (oceanMask > 0.15) {
        float coastProx = rcExtra * inBounds;
        if (coastProx > 0.04) {
          float cNoise = fbm3(aspectUv * 18.0 + vec2(uTime * 0.11, -uTime * 0.09));
          float surfWave = sin(coastProx * 13.5 + uTime * 1.15 + cNoise * 5.8);
          float surfFoam = smoothstep(0.72, 0.94, surfWave) * smoothstep(0.05, 0.65, coastProx) * (1.0 - smoothstep(0.86, 1.0, coastProx));
          col = mix(col, mix(vec3(0.95, 0.99, 1.0), vec3(0.42, 0.72, 0.84), uNight), surfFoam * 0.34);
        }
        float s1 = vnoise(aspectUv * 36.0 + vec2(uTime * 0.26, uTime * 0.17) + w1 * 1.5);
        float s2 = vnoise(aspectUv * 64.0 + vec2(-uTime * 0.22, uTime * 0.19) + w2 * 1.5);
        float glint = smoothstep(0.79, 0.95, s1 * s2 * 1.4) * oceanMask;
        col += mix(vec3(0.32, 0.46, 0.48), vec3(0.14, 0.34, 0.44), uNight) * glint * 0.42;

        // 5B. Coastal Bay Sea-Ferry Wake
        if (tr.b > 0.16 && inBounds > 0.2) {
          float wakeWave = sin((aspectUv.x * 96.0 - aspectUv.y * 54.0) - uTime * 2.1 + fbm3(aspectUv * 24.0) * 3.0);
          float wakeDash = smoothstep(0.10, 0.66, wakeWave);
          float wakeA = smoothstep(0.26, 0.68, tr.b) * smoothstep(0.20, 0.55, oceanMask) * (0.32 + 0.68 * wakeDash);
          vec3 wakeCol = mix(vec3(0.91, 0.98, 0.99), vec3(0.48, 0.86, 0.96), uNight);
          col = mix(col, wakeCol, wakeA * 0.48);
        }
      }

      // 6. Sunlit wind-wave shimmer across treetops & meadows
      float grassLight = (gust - 0.38) * (folMask * 0.55 + meadowMask * 0.65);
      col += mix(vec3(0.08, 0.09, 0.025), vec3(0.018, 0.072, 0.092), uNight) * max(0.0, grassLight);

      // 7. Multi-Scale Procedural Botanical, Foliage & Cliff Micro-Detail at Close Zoom (2.2x -> 8.5x)
      if (microDetailA > 0.01 && inBounds > 0.1) {
        vec3 det1 = texture2D(uDetail, aspectUv * 16.0).rgb;
        vec3 det2 = texture2D(uDetail, aspectUv * 38.0 + vec2(0.37, 0.61)).rgb;
        vec3 det3 = texture2D(uDetail, aspectUv * 76.0 + vec2(0.71, 0.19)).rgb;
        float fineBlend = smoothstep(4.2, 7.6, uZoom);
        float detLuma = mix(det1.r, mix(det2.g, det3.b, fineBlend * 0.65), smoothstep(2.8, 6.2, uZoom));
        float landWeight = (1.0 - oceanMask) * (1.0 - riverMask);
        float strength = (0.30 + 0.22 * meadowMask + 0.14 * folMask) * microDetailA * landWeight;
        vec3 overlayCol = mix(2.0 * col * detLuma, 1.0 - 2.0 * (1.0 - col) * (1.0 - detLuma), step(0.5, col));
        col = mix(col, overlayCol, strength);

        // Crisp procedural sunlit clover patches & tiny wildflower specks on close-up meadows
        if (meadowMask > 0.2 && fineBlend > 0.02) {
          float clover = fbm3(aspectUv * 95.0);
          col += vec3(0.035, 0.055, -0.015) * (clover - 0.48) * meadowMask * fineBlend;
          float flower = smoothstep(0.935, 0.975, vnoise(aspectUv * 260.0));
          col = mix(col, vec3(0.97, 0.93, 0.68), flower * meadowMask * fineBlend * 0.55);
        }

        float paper = ((vnoise(cssPx * 0.52) - 0.5) * 0.65 + (hash21(floor(cssPx * 0.7)) - 0.5) * 0.35) * 0.024 * microDetailA;
        col += vec3(paper);
      }

      // 8. Luminous Sunlit Cartography Grading (crisp, bright, vibrant daytime clarity — ZERO muddy grey veil!)
      float baseLuma = dot(col, vec3(0.299, 0.587, 0.114));
      float microSoft = smoothstep(4.5, 7.5, uZoom);
      float satKeep = mix(1.02, 0.92, microSoft);
      col = mix(vec3(baseLuma), col, satKeep);
      col = col * mix(1.02, 0.98, microSoft);

      float landTintWeight = (1.0 - oceanMask) * 0.42 + oceanMask * 0.16;
      col *= mix(vec3(1.0), uBiomeTint, landTintWeight);

      // Whisper-light corner framing (never dims the island!)
      float distCenter = length((vScreenUv - vec2(0.5)) * vec2(1.12, 1.0));
      col *= 1.0 - smoothstep(0.52, 0.98, distCenter) * 0.08;

      // Real-time Local Solar Atmosphere (Rich Golden Dusk/Dawn + Serene Starlit Night)
      if (uWarmTwilight > 0.005) {
        float dl = dot(col, vec3(0.299, 0.587, 0.114));
        float hiSun = smoothstep(0.32, 0.86, dl);
        vec3 warmHigh = col * vec3(1.24, 0.90, 0.60) + vec3(0.11, 0.048, 0.008) * hiSun;
        vec3 coolShad = col * vec3(0.76, 0.64, 0.74) + vec3(0.035, 0.015, 0.045) * (1.0 - hiSun);
        vec3 twilightTint = mix(coolShad, warmHigh, smoothstep(0.16, 0.64, dl));
        float seaGlint = smoothstep(0.55, 0.85, fbm3(vec2(aspectUv.x * 10.0 + uTime * 0.12, aspectUv.y * 12.0 - uTime * 0.06)));
        twilightTint += vec3(0.20, 0.11, 0.04) * (oceanMask * 0.45 + riverMask * 0.85) * seaGlint;
        col = mix(col, twilightTint, uWarmTwilight * 0.88);
      }
      if (uNight > 0.005) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 moonCol = col * vec3(0.34, 0.49, 0.67) + vec3(0.014, 0.042, 0.082) * (1.0 - lum);
        moonCol += vec3(0.045, 0.20, 0.26) * (riverMask * 0.72 + oceanMask * 0.10);
        col = mix(col, moonCol, uNight);
      }

      // 9. Outer Wilds / Zelda Hero's Path Relation Panorama Lens (uGraphFocus)
      if (uGraphFocus > 0.005) {
        float gl = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 mutedSlate = mix(vec3(gl), col, 0.34) * vec3(0.42, 0.48, 0.56);
        col = mix(col, mutedSlate, uGraphFocus);
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;
}

export class LivingPaintingWebGL {
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private quadBuf: WebGLBuffer | null = null;
  private textures: WebGLTexture[] = [];
  private trailTex: WebGLTexture | null = null;
  private trailCanvas: HTMLCanvasElement | null = null;
  private lastTrailKey = "";
  private disposed = false;
  private uLoc: Record<string, WebGLUniformLocation | null> = {};
  public readyCount = 0;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: true,
      powerPreference: "high-performance",
    });
    if (!gl) return;
    this.gl = gl;

    const extDeriv = gl.getExtension("OES_standard_derivatives");
    const vs = this.compile(gl, gl.VERTEX_SHADER, VS_SRC);
    const fs = this.compile(gl, gl.FRAGMENT_SHADER, buildFragmentShader(Boolean(extDeriv)));
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.useProgram(prog);
    this.program = prog;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    this.quadBuf = buf;

    for (const name of [
      "uMapL1",
      "uFlow",
      "uLive",
      "uElev",
      "uDetail",
      "uRiverCoords",
      "uCanopy",
      "uTrailTex",
      "uRes",
      "uMapOrigin",
      "uMapSize",
      "uTime",
      "uZoom",
      "uNight",
      "uWarmTwilight",
      "uGust",
      "uWindDir",
      "uBiomeTint",
      "uGraphFocus",
    ]) {
      this.uLoc[name] = gl.getUniformLocation(prog, name);
    }

    this.loadImageTex(1, "/maps/ai-island/island-l1.jpg?v=hd2", "uMapL1", true);
    this.loadImageTex(2, "/maps/ai-island/flow-mask.png", "uFlow", false);
    this.loadImageTex(3, "/maps/ai-island/living-mask.png", "uLive", false);
    this.loadImageTex(4, "/maps/ai-island/elevation-mask.png", "uElev", false);
    this.buildDetailTex(5, "uDetail");
    this.loadImageTex(6, "/maps/ai-island/river-coords.png", "uRiverCoords", false);
    this.loadImageTex(7, "/maps/ai-island/canopy-mask.png?v=2", "uCanopy", false);
    this.initTrailTex(8, "uTrailTex");
  }

  public get available(): boolean {
    return Boolean(this.gl && this.program);
  }

  private compile(gl: WebGLRenderingContext, type: number, src: string) {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  private loadImageTex(unit: number, url: string, uniformName: string, highAniso = false) {
    const gl = this.gl;
    if (!gl) return;
    const tex = gl.createTexture();
    if (!tex) return;
    this.textures.push(tex);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([32, 86, 102, 255]),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (highAniso) {
      const aniso =
        gl.getExtension("EXT_texture_filter_anisotropic") ||
        gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic");
      if (aniso) {
        const max = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4;
        gl.texParameterf(
          gl.TEXTURE_2D,
          aniso.TEXTURE_MAX_ANISOTROPY_EXT,
          Math.min(8, max),
        );
      }
    }
    gl.uniform1i(this.uLoc[uniformName] ?? null, unit);

    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (this.disposed || !this.gl) return;
      this.gl.activeTexture(this.gl.TEXTURE0 + unit);
      this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
      this.gl.texImage2D(
        this.gl.TEXTURE_2D,
        0,
        this.gl.RGBA,
        this.gl.RGBA,
        this.gl.UNSIGNED_BYTE,
        img,
      );
      this.readyCount += 1;
    };
    img.src = url;
  }

  private buildDetailTex(unit: number, uniformName: string) {
    const gl = this.gl;
    if (!gl) return;
    const S = 512;
    const c = document.createElement("canvas");
    c.width = S;
    c.height = S;
    const g = c.getContext("2d");
    if (!g) return;

    g.fillStyle = "#808080";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 420; i++) {
      const x = hash1(i * 17 + 1) * S;
      const y = hash1(i * 29 + 3) * S;
      const r = 8 + hash1(i * 43) * 26;
      const bright = hash1(i * 59) > 0.5;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          if (x + ox < -r || x + ox > S + r || y + oy < -r || y + oy > S + r) continue;
          const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          gr.addColorStop(0, bright ? "rgba(176,176,176,0.16)" : "rgba(86,86,86,0.16)");
          gr.addColorStop(1, "rgba(128,128,128,0)");
          g.fillStyle = gr;
          g.beginPath();
          g.arc(x + ox, y + oy, r, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    g.lineCap = "round";
    for (let i = 0; i < 1500; i++) {
      const x = hash1(i * 31 + 7) * S;
      const y = hash1(i * 47 + 11) * S;
      const len = 3.5 + hash1(i * 71) * 7.5;
      const ang = -Math.PI * 0.5 + (hash1(i * 83) - 0.5) * 0.9;
      const dark = hash1(i * 97) > 0.36;
      g.strokeStyle = dark ? "rgba(62,62,62,0.34)" : "rgba(196,196,196,0.32)";
      g.lineWidth = 0.7 + hash1(i * 103) * 0.75;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          if (x + ox < -12 || x + ox > S + 12 || y + oy < -12 || y + oy > S + 12) continue;
          g.beginPath();
          g.moveTo(x + ox, y + oy);
          g.quadraticCurveTo(
            x + ox + Math.cos(ang) * len * 0.5 + 1.4,
            y + oy + Math.sin(ang) * len * 0.5,
            x + ox + Math.cos(ang) * len,
            y + oy + Math.sin(ang) * len,
          );
          g.stroke();
        }
      }
    }

    const tex = gl.createTexture();
    if (!tex) return;
    this.textures.push(tex);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(this.uLoc[uniformName] ?? null, unit);
  }

  private initTrailTex(unit: number, uniformName: string) {
    const gl = this.gl;
    if (!gl) return;
    const tex = gl.createTexture();
    if (!tex) return;
    this.textures.push(tex);
    this.trailTex = tex;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 255]),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(this.uLoc[uniformName] ?? null, unit);
  }

  /**
   * Rebuilds the seamless `lighten`-union SDF Ground Trail texture ONLY when domain,
   * unlocked fog zones, layer, or active micro lesson changes (0 per-frame redraws!).
   */
  public syncGroundTrails(params: {
    data: AiIslandData;
    unlockedZones: readonly FogZoneId[];
    layer: "public" | "personal";
    activeCourseId?: string | null;
    microLessonId: string | null;
  }) {
    const gl = this.gl;
    if (!gl || !this.trailTex) return;
    const key = `${params.data.domainId}|${params.layer}|${[...params.unlockedZones].sort().join(",")}|${params.activeCourseId ?? ""}|${params.microLessonId ?? ""}`;
    if (key === this.lastTrailKey) return;
    this.lastTrailKey = key;

    if (!this.trailCanvas) {
      const c = document.createElement("canvas");
      c.width = TRAIL_TEX_W;
      c.height = TRAIL_TEX_H;
      this.trailCanvas = c;
    }
    const canvas = this.trailCanvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, TRAIL_TEX_W, TRAIL_TEX_H);

    if (params.layer !== "personal") {
      ctx.globalCompositeOperation = "lighten";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const unlocked = new Set<FogZoneId>(params.unlockedZones);
      const cMap = new Map(params.data.courses.map((c) => [c.id, c]));

      const strokeSdf = (
        pts: readonly [number, number][],
        style: RouteStyleKind,
        baseWidthPx: number,
        intensity = 1,
      ) => {
        if (pts.length < 2) return;
        const chan: "r" | "g" | "b" =
          style === "coastal_ferry_pier"
            ? "b"
            : style === "forest_boardwalk" || style === "river_bridge_causeway"
              ? "g"
              : "r";

        const ramps: readonly [number, number][] = [
          [1.82, 32],
          [1.54, 72],
          [1.28, 114],
          [1.04, 156],
          [0.80, 196],
          [0.56, 230],
          [0.32, 255],
        ];
        for (const [mult, rawV] of ramps) {
          const v = Math.round(rawV * intensity);
          ctx.strokeStyle =
            chan === "r"
              ? `rgb(${v},0,0)`
              : chan === "g"
                ? `rgb(0,${v},0)`
                : `rgb(0,0,${v})`;
          ctx.lineWidth = baseWidthPx * mult;
          ctx.beginPath();
          ctx.moveTo(pts[0]![0] * TRAIL_TEX_W, pts[0]![1] * TRAIL_TEX_H);
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i]![0] * TRAIL_TEX_W, pts[i]![1] * TRAIL_TEX_H);
          }
          ctx.stroke();
        }
      };

      // 1. Unlocked Island-Wide World Routes (skipping routes that already walk along Nano Banana 3's native painted West road)
      for (const wr of params.data.worldRoutes) {
        const fc = cMap.get(wr.fromCourseId);
        const tc = cMap.get(wr.toCourseId);
        if (!fc || !tc) continue;
        const fOpen = unlocked.has(fc.fogZone);
        const tOpen = unlocked.has(tc.fogZone);
        if (!fOpen && !tOpen) continue;

        if (wr.style !== "coastal_ferry_pier" && !wr.crossing) {
          // West lowland/midland courses (South Cape -> Crossroads -> Forest Glade -> Highland Plateau -> North Sanctuary)
          // are ALREADY connected by Nano Banana 3's hand-painted West road & forest spur on `island-l1.jpg`!
          const bothOnWestPaintedNetwork =
            fc.ridge === "west" &&
            tc.ridge === "west" &&
            wr.style !== "alpine_snow_trail" &&
            fc.u < 0.40 &&
            tc.u < 0.40 &&
            fc.v > 0.21 &&
            tc.v > 0.21;
          if (bothOnWestPaintedNetwork) continue;

          const nearNative = wr.pts.filter(
            ([u, v]) => minDistToNativeWestRoad(u, v) < 0.026,
          ).length;
          if (nearNative / Math.max(1, wr.pts.length) >= 0.72) {
            continue;
          }
        }

        let pts: readonly [number, number][] = wr.pts;
        let intensity = 1.0;
        if (!fOpen || !tOpen) {
          const half = Math.max(2, Math.floor(pts.length * 0.46));
          pts = fOpen ? pts.slice(0, half) : pts.slice(pts.length - half);
          intensity = 0.72;
        }
        const widthPx =
          wr.crossing?.kind === "stone_bridge" ? 17.5 : 15.2;
        strokeSdf(pts, wr.style, widthPx, intensity);
      }

      // 2. Active Off-Spine Meso Course Lesson Spine (ONLY when inspecting that course so neighbor courses never draw stray spurs into crossroads!)
      if (params.activeCourseId && !params.microLessonId) {
        const c = cMap.get(params.activeCourseId);
        if (c && unlocked.has(c.fogZone) && c.lessons.length >= 2) {
          const allNative = c.lessons.every(
            (l) => l.snappedToNativeRoad || minDistToNativeWestRoad(l.u, l.v) < 0.022,
          );
          if (!allNative) {
            const ctrl: [number, number][] = c.lessons.map((l) => [l.u, l.v]);
            const dense = sampleCatmullRom2D(ctrl, 8);
            strokeSdf(dense, c.routeStyle, 14.2, 0.96);
          }
        }
      }

      // 3. Active Micro Lesson Concept Trail (when off-spine, e.g. Forest Glade / River / Terraces / Alpine)
      if (params.microLessonId) {
        const lesson = params.data.courses
          .flatMap((c) => c.lessons)
          .find((l) => l.id === params.microLessonId);
        if (
          lesson &&
          unlocked.has(lesson.fogZone) &&
          !lesson.snappedToNativeRoad &&
          lesson.conceptRoad.length >= 2
        ) {
          strokeSdf(lesson.conceptRoad, lesson.routeStyle, 13.8, 1.0);
        }
      }
    }

    gl.activeTexture(gl.TEXTURE0 + 8);
    gl.bindTexture(gl.TEXTURE_2D, this.trailTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      canvas,
    );
  }

  public resize(widthPx: number, heightPx: number) {
    if (!this.gl) return;
    this.gl.viewport(0, 0, widthPx, heightPx);
  }

  public render(params: {
    viewW: number;
    viewH: number;
    mapOriginX: number;
    mapOriginY: number;
    mapW: number;
    mapH: number;
    tSec: number;
    zoom: number;
    nightFactor: number;
    warmTwilight: number;
    gust: number;
    windDir: [number, number];
    biomeTint?: [number, number, number];
    graphFocus?: number;
  }) {
    const gl = this.gl;
    if (!gl || !this.program) return;
    gl.useProgram(this.program);
    gl.uniform2f(this.uLoc.uRes ?? null, params.viewW, params.viewH);
    gl.uniform2f(this.uLoc.uMapOrigin ?? null, params.mapOriginX, params.mapOriginY);
    gl.uniform2f(this.uLoc.uMapSize ?? null, params.mapW, params.mapH);
    gl.uniform1f(this.uLoc.uTime ?? null, params.tSec);
    gl.uniform1f(this.uLoc.uZoom ?? null, params.zoom);
    gl.uniform1f(this.uLoc.uNight ?? null, params.nightFactor);
    gl.uniform1f(this.uLoc.uWarmTwilight ?? null, params.warmTwilight);
    gl.uniform1f(this.uLoc.uGust ?? null, params.gust);
    gl.uniform2f(this.uLoc.uWindDir ?? null, params.windDir[0], params.windDir[1]);
    const bt = params.biomeTint ?? [1, 1, 1];
    gl.uniform3f(this.uLoc.uBiomeTint ?? null, bt[0], bt[1], bt[2]);
    gl.uniform1f(this.uLoc.uGraphFocus ?? null, params.graphFocus ?? 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  public dispose() {
    this.disposed = true;
    const gl = this.gl;
    if (!gl) return;
    for (const tex of this.textures) gl.deleteTexture(tex);
    this.textures = [];
    if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
    this.quadBuf = null;
    this.gl = null;
  }
}
