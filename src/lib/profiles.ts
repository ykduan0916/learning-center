import { createHash, randomUUID } from "node:crypto";
import { pool } from "./db";
import {
  emptyProfile,
  writeSchema,
  type ProfileRecord,
  type LearnerProfile,
} from "./profile-schema";
import { ProfileError } from "./errors";
export { ProfileError } from "./errors";
export async function readProfile(userId: string): Promise<ProfileRecord> {
  const { rows } = await pool.query(
    `SELECT p.*, g.id AS goal_id, g.topic, g.outcome, g.familiarity FROM learner_profiles p LEFT JOIN learning_goals g ON g.id=p.current_goal_id AND g.user_id=p.user_id WHERE p.user_id=$1`,
    [userId],
  );
  if (!rows.length)
    return {
      profile: structuredClone(emptyProfile),
      revision: 0,
      updatedAt: null,
    };
  const p = rows[0];
  return {
    revision: p.revision,
    updatedAt: p.updated_at.toISOString(),
    profile: {
      entry: p.entry,
      background: p.background,
      motives: p.motives,
      weeklyMinutes: p.weekly_minutes,
      sessionStyle: p.session_style,
      materials: p.materials,
      conditions: p.conditions,
      workExperience: p.work_experience,
      learningMode: p.learning_mode,
      learningIntent: p.learning_intent,
      onboardingStep: p.onboarding_step,
      onboardingCompleted: p.onboarding_completed,
      goal: {
        id: p.goal_id,
        topic: p.topic ?? "",
        outcome: p.outcome ?? "",
        familiarity: p.familiarity,
      },
    },
  };
}
export async function writeProfile(
  userId: string,
  input: unknown,
): Promise<ProfileRecord> {
  const parsed = writeSchema.safeParse(input);
  if (!parsed.success)
    throw new ProfileError(
      400,
      "INVALID_INPUT",
      "画像格式不正确，请检查输入。",
    );
  const { revision, requestId, profile } = parsed.data;
  const digest = createHash("sha256")
    .update(JSON.stringify(parsed.data))
    .digest("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Lock the owning identity, including the first save where no profile exists yet.
    const owner = await client.query(
      'SELECT id FROM "user" WHERE id=$1 FOR UPDATE',
      [userId],
    );
    if (!owner.rowCount)
      throw new ProfileError(401, "UNAUTHORIZED", "请重新登录。");
    const prior = await client.query(
      "SELECT payload_hash, result FROM profile_writes WHERE user_id=$1 AND request_id=$2",
      [userId, requestId],
    );
    if (prior.rowCount) {
      if (prior.rows[0].payload_hash !== digest)
        throw new ProfileError(
          409,
          "REQUEST_REUSED",
          "重复请求的内容不同，请重新载入已保存版本。",
        );
      await client.query("COMMIT");
      return prior.rows[0].result;
    }
    const current = await client.query(
      "SELECT revision, current_goal_id FROM learner_profiles WHERE user_id=$1",
      [userId],
    );
    const actual = current.rows[0]?.revision ?? 0;
    if (actual !== revision)
      throw new ProfileError(
        409,
        "REVISION_CONFLICT",
        "另一处已更新画像。当前草稿仍在，请先查看已保存版本再决定修改。",
      );
    const oldGoal = current.rows[0]?.current_goal_id;
    if (profile.goal.id && profile.goal.id !== oldGoal)
      throw new ProfileError(
        403,
        "FORBIDDEN",
        "不能修改不属于当前画像的目标。",
      );
    const goalId = oldGoal ?? randomUUID();
    await client.query(
      `INSERT INTO learning_goals(id,user_id,topic,outcome,familiarity) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET topic=EXCLUDED.topic,outcome=EXCLUDED.outcome,familiarity=EXCLUDED.familiarity,updated_at=now() WHERE learning_goals.user_id=EXCLUDED.user_id`,
      [
        goalId,
        userId,
        profile.goal.topic,
        profile.goal.outcome,
        profile.goal.familiarity,
      ],
    );
    const saved = await client.query(
      `INSERT INTO learner_profiles(user_id,entry,background,motives,weekly_minutes,session_style,materials,conditions,current_goal_id,revision,work_experience,learning_mode,learning_intent,onboarding_step,onboarding_completed) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT(user_id) DO UPDATE SET entry=EXCLUDED.entry,background=EXCLUDED.background,motives=EXCLUDED.motives,weekly_minutes=EXCLUDED.weekly_minutes,session_style=EXCLUDED.session_style,materials=EXCLUDED.materials,conditions=EXCLUDED.conditions,work_experience=EXCLUDED.work_experience,learning_mode=EXCLUDED.learning_mode,learning_intent=EXCLUDED.learning_intent,onboarding_step=EXCLUDED.onboarding_step,onboarding_completed=EXCLUDED.onboarding_completed,revision=EXCLUDED.revision,updated_at=now() RETURNING updated_at`,
      [
        userId,
        profile.entry,
        profile.background,
        profile.motives,
        profile.weeklyMinutes,
        profile.sessionStyle,
        profile.materials,
        profile.conditions,
        goalId,
        revision + 1,
        profile.workExperience,
        profile.learningMode,
        profile.learningIntent,
        profile.onboardingStep,
        profile.onboardingCompleted,
      ],
    );
    const result: ProfileRecord = {
      profile: { ...profile, goal: { ...profile.goal, id: goalId } },
      revision: revision + 1,
      updatedAt: saved.rows[0].updated_at.toISOString(),
    };
    await client.query(
      "INSERT INTO profile_revisions(user_id,revision,snapshot) VALUES($1,$2,$3)",
      [userId, result.revision, JSON.stringify(result.profile)],
    );
    await client.query(
      "INSERT INTO profile_writes(user_id,request_id,payload_hash,result) VALUES($1,$2,$3,$4)",
      [userId, requestId, digest, JSON.stringify(result)],
    );
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export function portableProfile(profile: LearnerProfile) {
  return { ...profile, goal: { ...profile.goal, id: null } };
}
