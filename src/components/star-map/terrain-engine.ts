import type { ContinentId, WorldMapData } from "@/lib/star-map/world-layout";
import type { MapTheme } from "@/lib/star-map/exploration-store";

const GRID_W = 520;
const GRID_H = 336;
const C_GRID_W = 208;
const C_GRID_H = 136;
export const COAST_TH = 0.255;
const CONTOUR_LEVELS = [COAST_TH, 0.37, 0.50, 0.63, 0.76, 0.88];

const CONTINENT_INDEX: Record<ContinentId, number> = {
  tech: 0,
  evidence: 1,
  capital: 2,
  governance: 3,
};

function hash2(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm(x: number, y: number): number {
  return (
    0.52 * valueNoise(x, y) +
    0.28 * valueNoise(x * 2.04 + 17.1, y * 2.04 + 9.4) +
    0.14 * valueNoise(x * 4.13 + 5.3, y * 4.13 + 31.7) +
    0.06 * valueNoise(x * 8.19 + 12.2, y * 8.19 + 2.8)
  );
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixRgb(
  c1: readonly [number, number, number],
  c2: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

function distToPolyline(
  px: number,
  py: number,
  pts: readonly [number, number][],
): number {
  let minD = 999;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[i + 1]!;
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy || 1e-6;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < minD) minD = d;
  }
  return minD;
}

function marchingSquares(
  field: Float32Array,
  gw: number,
  gh: number,
  bounds: WorldMapData["bounds"],
  threshold: number,
): [number, number, number, number][] {
  const segs: [number, number, number, number][] = [];
  const dx = (bounds.maxX - bounds.minX) / (gw - 1);
  const dy = (bounds.maxY - bounds.minY) / (gh - 1);
  const interp = (v1: number, v2: number) =>
    Math.abs(v2 - v1) < 1e-6 ? 0.5 : (threshold - v1) / (v2 - v1);

  for (let y = 0; y < gh - 1; y++) {
    const wy = bounds.minY + y * dy;
    for (let x = 0; x < gw - 1; x++) {
      const wx = bounds.minX + x * dx;
      const v0 = field[y * gw + x]!;
      const v1 = field[y * gw + x + 1]!;
      const v2 = field[(y + 1) * gw + x + 1]!;
      const v3 = field[(y + 1) * gw + x]!;
      const idx =
        (v0 >= threshold ? 8 : 0) |
        (v1 >= threshold ? 4 : 0) |
        (v2 >= threshold ? 2 : 0) |
        (v3 >= threshold ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const top = (): [number, number] => [wx + interp(v0, v1) * dx, wy];
      const right = (): [number, number] => [wx + dx, wy + interp(v1, v2) * dy];
      const bottom = (): [number, number] => [
        wx + interp(v3, v2) * dx,
        wy + dy,
      ];
      const left = (): [number, number] => [wx, wy + interp(v0, v3) * dy];
      const add = (p1: [number, number], p2: [number, number]) =>
        segs.push([p1[0], p1[1], p2[0], p2[1]]);
      switch (idx) {
        case 1:
        case 14:
          add(left(), bottom());
          break;
        case 2:
        case 13:
          add(bottom(), right());
          break;
        case 3:
        case 12:
          add(left(), right());
          break;
        case 4:
        case 11:
          add(top(), right());
          break;
        case 5:
          add(left(), top());
          add(bottom(), right());
          break;
        case 6:
        case 9:
          add(top(), bottom());
          break;
        case 7:
        case 8:
          add(left(), top());
          break;
        case 10:
          add(top(), right());
          add(left(), bottom());
          break;
      }
    }
  }
  return segs;
}

export type DecoFeature = { x: number; y: number; provIdx: number; scale: number };

export class WorldTerrainEngine {
  readonly world: WorldMapData;
  readonly gridW = GRID_W;
  readonly gridH = GRID_H;

  readonly noiseA = new Float32Array(GRID_W * GRID_H);
  readonly noiseB = new Float32Array(GRID_W * GRID_H);
  readonly elevField = new Float32Array(GRID_W * GRID_H);
  readonly shelfField = new Float32Array(GRID_W * GRID_H);
  readonly provField = new Int8Array(GRID_W * GRID_H); // -1 ocean, 0..10 province index
  readonly contField = new Int8Array(GRID_W * GRID_H); // -1 ocean, 0..3 continent index
  readonly borderMask = new Uint8Array(GRID_W * GRID_H);
  readonly lifeField = new Float32Array(GRID_W * GRID_H);

  readonly contours: [number, number, number, number][][];
  readonly decoTrees: DecoFeature[] = [];
  readonly decoPeaks: DecoFeature[] = [];

  readonly oceanCanvas: HTMLCanvasElement;
  readonly terrainCompCanvas: HTMLCanvasElement;
  readonly provFogCanvases: HTMLCanvasElement[];
  private readonly fogBaseBuffers: Uint8ClampedArray[] = [];

  private dormantData: Uint8ClampedArray | null = null;
  private livingData: Uint8ClampedArray | null = null;
  private currentTheme: MapTheme = "day";

  constructor(world: WorldMapData) {
    this.world = world;
    this.oceanCanvas = document.createElement("canvas");
    this.oceanCanvas.width = GRID_W;
    this.oceanCanvas.height = GRID_H;

    this.terrainCompCanvas = document.createElement("canvas");
    this.terrainCompCanvas.width = GRID_W;
    this.terrainCompCanvas.height = GRID_H;

    this.provFogCanvases = world.provinces.map(() => {
      const c = document.createElement("canvas");
      c.width = GRID_W;
      c.height = GRID_H;
      return c;
    });

    this.computeGeometry();
    this.contours = this.extractContours();
    this.generateMicroDetails();
    this.bakeTheme("day");
  }

  private computeGeometry() {
    const { bounds, courses, provinces, rivers } = this.world;
    const provIdxById = new Map(provinces.map((p, i) => [p.id, i]));
    const coursesByCont: typeof courses[] = [[], [], [], []];
    for (const c of courses) {
      coursesByCont[CONTINENT_INDEX[c.continentId]]!.push(c);
    }

    const sigShelf = 0.118;
    const inv2s = 1 / (2 * sigShelf * sigShelf);
    const sigPeak = 0.056;
    const inv2p = 1 / (2 * sigPeak * sigPeak);
    let maxElev = 0.01;

    for (let gy = 0; gy < GRID_H; gy++) {
      const wy = bounds.minY + (gy / (GRID_H - 1)) * (bounds.maxY - bounds.minY);
      for (let gx = 0; gx < GRID_W; gx++) {
        const idx = gy * GRID_W + gx;
        const wx = bounds.minX + (gx / (GRID_W - 1)) * (bounds.maxX - bounds.minX);
        const n1 = fbm(wx * 5.8 + 11.4, wy * 5.8 + 7.2);
        const n2 = fbm(wx * 15.0 + 3.7, wy * 15.0 + 19.3);
        this.noiseA[idx] = n1;
        this.noiseB[idx] = n2;

        // Compute per-continent shelf independently so distinct continents NEVER glue together!
        let bestCont = -1;
        let bestShelf = 0;
        let secondShelf = 0;

        for (let ci = 0; ci < 4; ci++) {
          const list = coursesByCont[ci]!;
          let sum = 0;
          for (let k = 0; k < list.length; k++) {
            const c = list[k]!;
            const dx = wx - c.x;
            const dy = wy - c.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < 0.14) sum += Math.exp(-d2 * inv2s);
          }
          const plateau = 0.44 * (1 - Math.exp(-sum * 0.78));
          const warp = (n1 - 0.5) * 0.24 + (n2 - 0.5) * 0.08;
          const sh = Math.max(0, plateau + warp * Math.min(1, plateau * 3.0));
          if (sh > bestShelf) {
            secondShelf = bestShelf;
            bestShelf = sh;
            bestCont = ci;
          } else if (sh > secondShelf) {
            secondShelf = sh;
          }
        }

        // Enforce a real navigable ocean strait wherever two different continents approach each other!
        const straitCarve =
          secondShelf > 0.08
            ? Math.min(0.24, (secondShelf - 0.08) * 1.45)
            : 0;
        const finalShelf = Math.max(0, bestShelf - straitCarve);
        this.shelfField[idx] = finalShelf;

        if (finalShelf >= COAST_TH && bestCont >= 0) {
          this.contField[idx] = bestCont;
          const list = coursesByCont[bestCont]!;
          const wwx = wx + (n1 - 0.5) * 0.075;
          const wwy = wy + (n2 - 0.5) * 0.055;
          let bestProv = 0;
          let bestD2 = Infinity;
          let pkSum = 0;

          for (let k = 0; k < list.length; k++) {
            const c = list[k]!;
            const dx = wx - c.x;
            const dy = wy - c.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < 0.035) pkSum += (c.weight / 6.3) * Math.exp(-d2 * inv2p);

            const wdx = wwx - c.x;
            const wdy = wwy - c.y;
            const wd2 = wdx * wdx + wdy * wdy;
            if (wd2 < bestD2) {
              bestD2 = wd2;
              bestProv = provIdxById.get(c.domainId) ?? 0;
            }
          }
          this.provField[idx] = bestProv;

          let minRiv = 999;
          for (const riv of rivers) {
            if (CONTINENT_INDEX[riv.continentId] !== bestCont) continue;
            const rd = distToPolyline(wx, wy, riv.points);
            if (rd < minRiv) minRiv = rd;
          }
          const valleyCarve = minRiv < 0.036 ? (1 - minRiv / 0.036) * 0.1 : 0;
          const peak = 1.06 * (1 - Math.exp(-pkSum * 0.75));
          const ridge = 1 - Math.abs(n2 * 2 - 1);
          const h = Math.max(
            COAST_TH + 0.005,
            finalShelf + peak * (0.42 + 0.14 * ridge) - valleyCarve,
          );
          this.elevField[idx] = h;
          if (h > maxElev) maxElev = h;
        } else {
          this.contField[idx] = -1;
          this.provField[idx] = -1;
          this.elevField[idx] = finalShelf;
        }
      }
    }

    for (let i = 0; i < this.elevField.length; i++) {
      if (this.elevField[i]! >= COAST_TH) {
        this.elevField[i] =
          COAST_TH +
          ((this.elevField[i]! - COAST_TH) / Math.max(0.2, maxElev - COAST_TH)) *
            (0.98 - COAST_TH);
      }
    }

    for (let gy = 1; gy < GRID_H - 1; gy++) {
      for (let gx = 1; gx < GRID_W - 1; gx++) {
        const i = gy * GRID_W + gx;
        const p = this.provField[i]!;
        if (p < 0) continue;
        if (
          (this.provField[i + 1]! >= 0 && this.provField[i + 1]! !== p) ||
          (this.provField[i + GRID_W]! >= 0 && this.provField[i + GRID_W]! !== p)
        ) {
          this.borderMask[i] = 1;
        }
      }
    }
  }

  private extractContours(): [number, number, number, number][][] {
    const cf = new Float32Array(C_GRID_W * C_GRID_H);
    const sx = (GRID_W - 1) / (C_GRID_W - 1);
    const sy = (GRID_H - 1) / (C_GRID_H - 1);
    for (let cy = 0; cy < C_GRID_H; cy++) {
      const gy = Math.round(cy * sy);
      for (let cx = 0; cx < C_GRID_W; cx++) {
        cf[cy * C_GRID_W + cx] = this.elevField[gy * GRID_W + Math.round(cx * sx)]!;
      }
    }
    return CONTOUR_LEVELS.map((lv) =>
      marchingSquares(cf, C_GRID_W, C_GRID_H, this.world.bounds, lv),
    );
  }

  private generateMicroDetails() {
    const { bounds, courses } = this.world;
    for (let k = 0; k < 420; k++) {
      const rx = hash2(k, 19.3);
      const ry = hash2(k, 83.7);
      const wx = bounds.minX + rx * (bounds.maxX - bounds.minX);
      const wy = bounds.minY + ry * (bounds.maxY - bounds.minY);
      const gx = Math.round(((wx - bounds.minX) / (bounds.maxX - bounds.minX)) * (GRID_W - 1));
      const gy = Math.round(((wy - bounds.minY) / (bounds.maxY - bounds.minY)) * (GRID_H - 1));
      const i = gy * GRID_W + gx;
      const p = this.provField[i]!;
      if (p < 0) continue;
      if (courses.some((c) => Math.hypot(c.x - wx, c.y - wy) < 0.036)) continue;
      const h = this.elevField[i]!;
      if (h > 0.62 && this.decoPeaks.length < 72) {
        this.decoPeaks.push({ x: wx, y: wy, provIdx: p, scale: 0.72 + hash2(k, 4.1) * 0.55 });
      } else if (h > 0.31 && h < 0.57 && this.decoTrees.length < 130) {
        this.decoTrees.push({ x: wx, y: wy, provIdx: p, scale: 0.7 + hash2(k, 9.2) * 0.5 });
      }
    }
  }

  bakeTheme(theme: MapTheme) {
    this.currentTheme = theme;
    const isDay = theme === "day";

    // Harmonious painterly biome palettes per continent (never neon!)
    const livingPalsDay: readonly {
      low: [number, number, number];
      mid: [number, number, number];
      high: [number, number, number];
      peak: [number, number, number];
    }[] = [
      // tech: lush emerald-forest coast & bronze-ivory peaks
      { low: [108, 164, 114], mid: [154, 170, 112], high: [172, 146, 104], peak: [244, 240, 230] },
      // evidence: clear alpine sage & golden sunlit meadow
      { low: [114, 166, 144], mid: [166, 174, 116], high: [176, 142, 98], peak: [246, 242, 232] },
      // capital: warm ochre-gold steppe & sandstone highlands
      { low: [168, 172, 108], mid: [198, 164, 96], high: [184, 132, 78], peak: [248, 240, 224] },
      // governance: serene terracotta-jade sovereign island
      { low: [112, 160, 140], mid: [176, 152, 122], high: [170, 126, 108], peak: [244, 238, 230] },
    ];
    const livingPalsNight: readonly {
      low: [number, number, number];
      mid: [number, number, number];
      high: [number, number, number];
      peak: [number, number, number];
    }[] = [
      { low: [28, 70, 58], mid: [48, 96, 78], high: [86, 130, 112], peak: [188, 208, 200] },
      { low: [28, 66, 74], mid: [48, 92, 102], high: [86, 128, 136], peak: [192, 214, 220] },
      { low: [64, 54, 30], mid: [104, 84, 44], high: [148, 118, 66], peak: [216, 198, 158] },
      { low: [62, 42, 48], mid: [98, 66, 74], high: [140, 102, 108], peak: [212, 194, 198] },
    ];
    const pals = isDay ? livingPalsDay : livingPalsNight;

    const oCtx = this.oceanCanvas.getContext("2d")!;
    const oImg = oCtx.createImageData(GRID_W, GRID_H);
    const dBuf = new Uint8ClampedArray(GRID_W * GRID_H * 4);
    const lBuf = new Uint8ClampedArray(GRID_W * GRID_H * 4);
    const fImgs = this.provFogCanvases.map((c) =>
      c.getContext("2d")!.createImageData(GRID_W, GRID_H),
    );

    for (let gy = 1; gy < GRID_H - 1; gy++) {
      for (let gx = 1; gx < GRID_W - 1; gx++) {
        const i = gy * GRID_W + gx;
        const p4 = i * 4;
        const h = this.elevField[i]!;
        const sh = this.shelfField[i]!;
        const p = this.provField[i]!;
        const ci = this.contField[i]!;

        // Shallow turquoise/slate coastal bathymetry rings
        if (sh > 0.045 && h < COAST_TH) {
          const band = sh > 0.20 ? 3 : sh > 0.135 ? 2 : sh > 0.085 ? 1 : 0;
          if (band > 0) {
            const colsDay = [null, [184, 206, 212], [170, 198, 206], [154, 192, 202]] as const;
            const colsNight = [null, [18, 36, 54], [22, 46, 68], [28, 62, 88]] as const;
            const c = (isDay ? colsDay : colsNight)[band]!;
            oImg.data[p4] = c[0];
            oImg.data[p4 + 1] = c[1];
            oImg.data[p4 + 2] = c[2];
            oImg.data[p4 + 3] = band === 3 ? 210 : band === 2 ? 138 : 78;
          }
        }

        if (p < 0 || ci < 0) continue;

        // 3D Directional Hillshade from heightfield gradient
        const dzdx = (this.elevField[i + 1]! - this.elevField[i - 1]!) * 20.0;
        const dzdy = (this.elevField[i + GRID_W]! - this.elevField[i - GRID_W]!) * 20.0;
        const invLen = 1 / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
        const nx = -dzdx * invLen;
        const ny = -dzdy * invLen;
        const nz = invLen;
        const hill = nx * -0.62 + ny * -0.62 + nz * 0.48;
        const shadeDay = Math.max(0.76, Math.min(1.14, 0.72 + hill * 0.46));
        const shadeNight = Math.max(0.42, Math.min(1.22, 0.48 + hill * 0.85));

        const t = Math.min(1, (h - COAST_TH) / (0.98 - COAST_TH));
        const shoreDist = h - COAST_TH;
        const alpha = shoreDist < 0.012 ? Math.round((shoreDist / 0.012) * 255) : 255;

        // Dormant engraved sepia topography
        let dr: number, dg: number, db: number;
        if (isDay) {
          const dRgb =
            t < 0.5
              ? mixRgb([219, 211, 194], [198, 188, 170], t * 2)
              : mixRgb([198, 188, 170], [234, 228, 216], (t - 0.5) * 2);
          dr = dRgb[0] * shadeDay;
          dg = dRgb[1] * shadeDay;
          db = dRgb[2] * shadeDay;
        } else {
          const dRgb =
            t < 0.5
              ? mixRgb([24, 30, 38], [38, 44, 54], t * 2)
              : mixRgb([38, 44, 54], [64, 70, 82], (t - 0.5) * 2);
          dr = dRgb[0] * shadeNight;
          dg = dRgb[1] * shadeNight;
          db = dRgb[2] * shadeNight;
        }
        if (this.borderMask[i] && (gx + gy) % 4 < 2) {
          dr *= 0.82;
          dg *= 0.82;
          db *= 0.82;
        }
        dBuf[p4] = Math.min(255, Math.max(0, dr));
        dBuf[p4 + 1] = Math.min(255, Math.max(0, dg));
        dBuf[p4 + 2] = Math.min(255, Math.max(0, db));
        dBuf[p4 + 3] = alpha;

        // Living watercolor biome terrain
        const pal = pals[ci]!;
        let lRgb: [number, number, number];
        if (t < 0.36) lRgb = mixRgb(pal.low, pal.mid, t / 0.36);
        else if (t < 0.74) lRgb = mixRgb(pal.mid, pal.high, (t - 0.36) / 0.38);
        else lRgb = mixRgb(pal.high, pal.peak, (t - 0.74) / 0.26);
        const shMul = isDay ? shadeDay : shadeNight;
        let lr = lRgb[0] * shMul;
        let lg = lRgb[1] * shMul;
        let lb = lRgb[2] * shMul;
        if (this.borderMask[i] && (gx + gy) % 4 < 2) {
          lr *= 0.84;
          lg *= 0.84;
          lb *= 0.84;
        }
        lBuf[p4] = Math.min(255, Math.max(0, lr));
        lBuf[p4 + 1] = Math.min(255, Math.max(0, lg));
        lBuf[p4 + 2] = Math.min(255, Math.max(0, lb));
        lBuf[p4 + 3] = alpha;

        // Per-province organic parchment-cloud fog base
        const cloud = 0.66 + 0.34 * this.noiseA[i]!;
        const wisp = 0.5 + 0.5 * this.noiseB[i]!;
        const fi = fImgs[p]!;
        if (isDay) {
          fi.data[p4] = Math.round(236 * cloud + 18 * wisp);
          fi.data[p4 + 1] = Math.round(232 * cloud + 16 * wisp);
          fi.data[p4 + 2] = Math.round(224 * cloud + 14 * wisp);
          fi.data[p4 + 3] = Math.round(alpha * 0.96);
        } else {
          fi.data[p4] = Math.round(13 * cloud + 6 * wisp);
          fi.data[p4 + 1] = Math.round(20 * cloud + 8 * wisp);
          fi.data[p4 + 2] = Math.round(32 * cloud + 12 * wisp);
          fi.data[p4 + 3] = Math.round(alpha * 0.95);
        }
      }
    }

    oCtx.putImageData(oImg, 0, 0);
    this.dormantData = dBuf;
    this.livingData = lBuf;
    this.fogBaseBuffers.length = 0;
    this.provFogCanvases.forEach((c, idx) => {
      const img = fImgs[idx]!;
      c.getContext("2d")!.putImageData(img, 0, 0);
      this.fogBaseBuffers.push(new Uint8ClampedArray(img.data));
    });
  }

  /**
   * Genshin / Assassin's Creed organic fractal cloud dissolution wave for a single unlocking province!
   * Updates only the target province's offscreen fog canvas with a jagged noise-warped wave front.
   */
  updateProvinceFogWave(
    provIdx: number,
    revealProgress: number,
    originX: number,
    originY: number,
  ) {
    const base = this.fogBaseBuffers[provIdx];
    const canvas = this.provFogCanvases[provIdx];
    if (!base || !canvas) return;
    const ctx = canvas.getContext("2d")!;
    const out = ctx.createImageData(GRID_W, GRID_H);
    const od = out.data;
    const { bounds } = this.world;
    const waveR = revealProgress * 0.56;
    const softBand = 0.085;
    const isDay = this.currentTheme === "day";

    for (let gy = 0; gy < GRID_H; gy++) {
      const wy = bounds.minY + (gy / (GRID_H - 1)) * (bounds.maxY - bounds.minY);
      for (let gx = 0; gx < GRID_W; gx++) {
        const i = gy * GRID_W + gx;
        const p4 = i * 4;
        const a0 = base[p4 + 3]!;
        if (a0 === 0) continue;

        const wx = bounds.minX + (gx / (GRID_W - 1)) * (bounds.maxX - bounds.minX);
        // Organic fractal jagged wave edge (never a stiff geometric circle!)
        const warp = (this.noiseA[i]! - 0.5) * 0.13 + (this.noiseB[i]! - 0.5) * 0.05;
        const dist = Math.hypot(wx - originX, wy - originY) + warp;

        if (dist <= waveR - softBand) {
          od[p4 + 3] = 0;
        } else if (dist < waveR + softBand) {
          const t = (dist - (waveR - softBand)) / (softBand * 2);
          const rim = Math.sin(t * Math.PI); // subtle luminous cloud-burn edge
          od[p4] = Math.min(255, Math.round(lerp(base[p4]!, isDay ? 250 : 72, rim * 0.65)));
          od[p4 + 1] = Math.min(255, Math.round(lerp(base[p4 + 1]!, isDay ? 245 : 210, rim * 0.65)));
          od[p4 + 2] = Math.min(255, Math.round(lerp(base[p4 + 2]!, isDay ? 226 : 240, rim * 0.65)));
          od[p4 + 3] = Math.round(a0 * t);
        } else {
          od[p4] = base[p4]!;
          od[p4 + 1] = base[p4 + 1]!;
          od[p4 + 2] = base[p4 + 2]!;
          od[p4 + 3] = a0;
        }
      }
    }
    ctx.putImageData(out, 0, 0);
  }

  resetProvinceFogCanvas(provIdx: number) {
    const base = this.fogBaseBuffers[provIdx];
    const canvas = this.provFogCanvases[provIdx];
    if (!base || !canvas) return;
    const ctx = canvas.getContext("2d")!;
    const img = ctx.createImageData(GRID_W, GRID_H);
    img.data.set(base);
    ctx.putImageData(img, 0, 0);
  }

  /**
   * Real-time ecological restoration compositor: smoothly blooms living watercolor biome
   * over dormant sepia engraving around every learned / mastered course.
   */
  compositeLivingTerrain(courseBlooms: Float32Array) {
    if (!this.dormantData || !this.livingData) return;
    const ctx = this.terrainCompCanvas.getContext("2d")!;
    const out = ctx.createImageData(GRID_W, GRID_H);
    const od = out.data;
    const { bounds, courses } = this.world;

    const active: { x: number; y: number; r: number; s: number }[] = [];
    for (let i = 0; i < courses.length; i++) {
      const s = courseBlooms[i] ?? 0;
      if (s > 0.008) {
        const c = courses[i]!;
        active.push({ x: c.x, y: c.y, r: 0.055 + s * 0.082, s });
      }
    }

    const isDay = this.currentTheme === "day";
    const dBuf = this.dormantData;
    const lBuf = this.livingData;

    for (let gy = 0; gy < GRID_H; gy++) {
      const wy = bounds.minY + (gy / (GRID_H - 1)) * (bounds.maxY - bounds.minY);
      for (let gx = 0; gx < GRID_W; gx++) {
        const i = gy * GRID_W + gx;
        const p4 = i * 4;
        const a = dBuf[p4 + 3]!;
        if (a === 0) {
          this.lifeField[i] = 0;
          continue;
        }

        let life = 0;
        if (active.length > 0) {
          const wx = bounds.minX + (gx / (GRID_W - 1)) * (bounds.maxX - bounds.minX);
          const edgeWarp = (this.noiseA[i]! - 0.5) * 0.048 + (this.noiseB[i]! - 0.5) * 0.018;
          for (let k = 0; k < active.length; k++) {
            const ac = active[k]!;
            const dx = wx - ac.x;
            const dy = wy - ac.y;
            if (Math.abs(dx) > ac.r + 0.04 || Math.abs(dy) > ac.r + 0.04) continue;
            const dist = Math.hypot(dx, dy) + edgeWarp;
            if (dist < ac.r) {
              const f = Math.min(1, ((ac.r - dist) / (ac.r * 0.42)) * ac.s);
              if (f > life) life = f;
            }
          }
        }

        life = life * life * (3 - 2 * life);
        this.lifeField[i] = life;

        const rim =
          life > 0.1 && life < 0.46
            ? (1 - Math.abs(life - 0.28) / 0.18) * 0.26
            : 0;
        let r = lerp(dBuf[p4]!, lBuf[p4]!, life);
        let g = lerp(dBuf[p4 + 1]!, lBuf[p4 + 1]!, life);
        let b = lerp(dBuf[p4 + 2]!, lBuf[p4 + 2]!, life);
        if (rim > 0) {
          r = lerp(r, isDay ? 114 : 94, rim);
          g = lerp(g, isDay ? 168 : 220, rim);
          b = lerp(b, isDay ? 112 : 186, rim);
        }
        od[p4] = r;
        od[p4 + 1] = g;
        od[p4 + 2] = b;
        od[p4 + 3] = a;
      }
    }
    ctx.putImageData(out, 0, 0);
  }

  sampleElevAt(wx: number, wy: number): number {
    const { bounds } = this.world;
    const gx = Math.max(
      0,
      Math.min(GRID_W - 1, Math.round(((wx - bounds.minX) / (bounds.maxX - bounds.minX)) * (GRID_W - 1))),
    );
    const gy = Math.max(
      0,
      Math.min(GRID_H - 1, Math.round(((wy - bounds.minY) / (bounds.maxY - bounds.minY)) * (GRID_H - 1))),
    );
    return this.elevField[gy * GRID_W + gx]!;
  }

  sampleLifeAt(wx: number, wy: number): number {
    const { bounds } = this.world;
    const gx = Math.max(
      0,
      Math.min(GRID_W - 1, Math.round(((wx - bounds.minX) / (bounds.maxX - bounds.minX)) * (GRID_W - 1))),
    );
    const gy = Math.max(
      0,
      Math.min(GRID_H - 1, Math.round(((wy - bounds.minY) / (bounds.maxY - bounds.minY)) * (GRID_H - 1))),
    );
    return this.lifeField[gy * GRID_W + gx]!;
  }
}
