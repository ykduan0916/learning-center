import type { LearnerProfile } from "../profile-schema";
// Local, inspectable matching only. Never infers ability from occupation or seniority.
export function matchPathway(
  path: { keywords: readonly string[]; domain: string },
  profile: LearnerProfile,
) {
  const goal = `${profile.goal.topic} ${profile.goal.outcome}`
    .trim()
    .toLowerCase();
  const hits = path.keywords.filter((k) => goal.includes(k.toLowerCase()));
  return {
    matched: hits.length > 0,
    score: hits.length,
    reason: goal
      ? hits.length
        ? `你的目标提到了“${hits.join("、")}”，这条路线覆盖其中的一个具体问题。`
        : "这条路线与当前目标尚无明确词语对应，可作为另一个方向比较。"
      : `你还没有确定总目标，可以从${path.domain}里的这个实际问题开始比较。`,
  };
}
