import type { LearnerProfile } from "@/lib/profile-schema";

export const industries = [
  ["互联网 / 科技", "⌘"],
  ["金融 / 财会", "◈"],
  ["商业 / 服务", "▥"],
  ["制造 / 工程", "⬡"],
  ["教育 / 医疗", "⊕"],
  ["文化 / 创意", "✧"],
] as const;
export const experiences = [
  ["starting", "刚开始", ""],
  ["1-3", "1–3", "年"],
  ["3-5", "3–5", "年"],
  ["5-10", "5–10", "年"],
  ["10+", "10+", "年"],
  [null, "暂不填写", ""],
] as const;
export const learningModes = [
  [
    "light",
    "轻量探索",
    "随手学一点，遇到喜欢的再深入。",
    "M7 25c5-16 18-18 22-18 0 13-10 20-22 18Zm0 0 17-13",
  ],
  [
    "structured",
    "系统学习",
    "围绕一个方向，有路线地理解和练习。",
    "M7 8h9c3 0 4 2 4 4 0-2 1-4 4-4h9v22h-9c-3 0-4 2-4 3 0-1-1-3-4-3H7V8Zm13 4v21",
  ],
  [
    "organize",
    "整理已有资料",
    "把收藏的视频、文章，变成可走的学习路径。",
    "M7 12h12l4 4h10v16H7V12Zm4-5h14l5 5M12 22h15m-15 5h10",
  ],
] as const;
export function experienceLabel(profile: LearnerProfile) {
  const option = experiences.find(
    ([value]) => value === profile.workExperience,
  );
  return profile.workExperience && option
    ? `${option[1]}${option[2]}`
    : "未填写";
}
export function learningModeLabel(profile: LearnerProfile) {
  return (
    profile.learningIntent ||
    learningModes.find(([value]) => value === profile.learningMode)?.[1] ||
    "还没想好"
  );
}
