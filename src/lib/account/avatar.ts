export type AvatarPreset = {
  id: string;
  token: string;
  label: string;
  icon: string;
  gradient: string;
};

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  {
    id: "planet",
    token: "avatar:planet",
    label: "星环行者",
    icon: "🪐",
    gradient: "linear-gradient(135deg, #0d7a6f, #2dd4bf)",
  },
  {
    id: "crown",
    token: "avatar:crown",
    label: "星图掌舵",
    icon: "👑",
    gradient: "linear-gradient(135deg, #b45309, #f59e0b)",
  },
  {
    id: "nebula",
    token: "avatar:nebula",
    label: "极光星尘",
    icon: "✨",
    gradient: "linear-gradient(135deg, #4f46e5, #ec4899)",
  },
  {
    id: "compass",
    token: "avatar:compass",
    label: "深空罗盘",
    icon: "🧭",
    gradient: "linear-gradient(135deg, #0284c7, #38bdf8)",
  },
  {
    id: "crystal",
    token: "avatar:crystal",
    label: "棱镜晶体",
    icon: "💎",
    gradient: "linear-gradient(135deg, #059669, #34d399)",
  },
  {
    id: "flame",
    token: "avatar:flame",
    label: "恒星内核",
    icon: "🔥",
    gradient: "linear-gradient(135deg, #dc2626, #fb923c)",
  },
  {
    id: "star",
    token: "avatar:star",
    label: "北极指引",
    icon: "⭐",
    gradient: "linear-gradient(135deg, #1d4ed8, #60a5fa)",
  },
  {
    id: "sun",
    token: "avatar:sun",
    label: "晨曦跃迁",
    icon: "☀️",
    gradient: "linear-gradient(135deg, #d97706, #fcd34d)",
  },
] as const;

export const MAX_AVATAR_DATA_URL_LENGTH = 180_000;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function findAvatarPreset(token: string | null | undefined): AvatarPreset | null {
  if (!token) return null;
  return AVATAR_PRESETS.find((p) => p.token === token || p.id === token) ?? null;
}

export function defaultAvatarForUser(isAdmin: boolean): AvatarPreset {
  return isAdmin ? AVATAR_PRESETS[1]! : AVATAR_PRESETS[0]!;
}

export function validateAvatarValue(
  raw: unknown,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === "") {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "头像格式不正确。" };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };

  const preset = findAvatarPreset(trimmed);
  if (preset) {
    return { ok: true, value: preset.token };
  }

  if (trimmed.startsWith("data:image/")) {
    if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) {
      return { ok: false, error: "上传图片体积过大，请选择更小的图片。" };
    }
    if (!SAFE_DATA_IMAGE_RE.test(trimmed)) {
      return {
        ok: false,
        error: "仅支持 PNG、JPEG 或 WebP 格式的头像图片。",
      };
    }
    return { ok: true, value: trimmed };
  }

  return { ok: false, error: "不支持的头像地址或预设标识。" };
}

export function isCustomAvatarDataUrl(value: string | null | undefined): boolean {
  return Boolean(
    value &&
      value.length <= MAX_AVATAR_DATA_URL_LENGTH &&
      SAFE_DATA_IMAGE_RE.test(value),
  );
}
