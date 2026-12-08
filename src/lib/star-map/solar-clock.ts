import type { MapTheme } from "./exploration-store";

export type SolarPhase = "dawn" | "day" | "dusk" | "night";

export type SolarState = {
  preference: MapTheme;
  effectiveTheme: "day" | "night";
  phase: SolarPhase;
  phaseLabel: string;
  /** Smooth 0 (full daylight) -> 1 (full starlit night) */
  nightFactor: number;
  /** Smooth 0 -> 1 warm rose-amber dawn/dusk horizon glow */
  warmTwilight: number;
  /** Formatted local HH:MM clock string */
  clockText: string;
  /** Fractional local hour [0, 24) */
  localHour: number;
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Resolves the live map atmosphere from the user's actual local device clock
 * (or explicit manual 'day' / 'night' override):
 * - 05:30 - 07:30: 晨曦 (Dawn transition night -> day with warm rose-gold tint)
 * - 07:30 - 17:00: 白昼 (Sunlit daylight)
 * - 17:00 - 19:30: 暮色 (Golden dusk transition day -> night with warm amber tint)
 * - 19:30 - 05:30: 星夜 (Serene starlit night with glowing water & fireflies)
 */
export function resolveSolarState(
  date: Date,
  preference: MapTheme = "auto",
): SolarState {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const localHour = hours + minutes / 60;
  const clockText = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;

  if (preference === "day") {
    return {
      preference,
      effectiveTheme: "day",
      phase: "day",
      phaseLabel: "白昼",
      nightFactor: 0,
      warmTwilight: 0,
      clockText,
      localHour,
    };
  }
  if (preference === "night") {
    return {
      preference,
      effectiveTheme: "night",
      phase: "night",
      phaseLabel: "星夜",
      nightFactor: 1,
      warmTwilight: 0,
      clockText,
      localHour,
    };
  }

  let nightFactor = 1;
  let warmTwilight = 0;
  let phase: SolarPhase = "night";
  let phaseLabel = "星夜";

  if (localHour >= 5.5 && localHour < 7.5) {
    // Dawn: smooth easing 1 -> 0
    const t = smoothstep(5.5, 7.5, localHour);
    nightFactor = 1 - t;
    warmTwilight = Math.sin(t * Math.PI);
    phase = "dawn";
    phaseLabel = "晨曦";
  } else if (localHour >= 7.5 && localHour < 17.0) {
    nightFactor = 0;
    warmTwilight = 0;
    phase = "day";
    phaseLabel = "白昼";
  } else if (localHour >= 17.0 && localHour < 19.5) {
    // Golden Dusk: smooth easing 0 -> 1
    const t = smoothstep(17.0, 19.5, localHour);
    nightFactor = t;
    warmTwilight = Math.sin(t * Math.PI);
    phase = "dusk";
    phaseLabel = "暮色";
  } else {
    nightFactor = 1;
    warmTwilight = 0;
    phase = "night";
    phaseLabel = "星夜";
  }

  return {
    preference,
    effectiveTheme: nightFactor >= 0.5 ? "night" : "day",
    phase,
    phaseLabel,
    nightFactor,
    warmTwilight,
    clockText,
    localHour,
  };
}
