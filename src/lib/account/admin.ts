import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import { createAuth } from "@/lib/auth";
import { emptyProfile } from "@/lib/profile-schema";
import { readProfile, writeProfile } from "@/lib/profiles";

export const ADMIN_SPECIAL_IDENTIFIER = "admin";
const DEFAULT_ADMIN_EMAIL = "admin@learning-center.local";
const DEFAULT_ADMIN_PASSWORD = "admin12345678";

export function getAdminEmail(): string {
  return (process.env.LEARNING_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL)
    .trim()
    .toLowerCase();
}

export function getAdminInitialPassword(): string {
  const configured = process.env.LEARNING_ADMIN_PASSWORD?.trim();
  if (configured && configured.length >= 12) return configured;
  return DEFAULT_ADMIN_PASSWORD;
}

export function isAdminIdentifier(raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  return normalized === ADMIN_SPECIAL_IDENTIFIER || normalized === getAdminEmail();
}

export function resolveLoginIdentifier(raw: string): {
  isAdminIdentifier: boolean;
  email: string;
} {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase() === ADMIN_SPECIAL_IDENTIFIER) {
    return { isAdminIdentifier: true, email: getAdminEmail() };
  }
  return {
    isAdminIdentifier: trimmed.toLowerCase() === getAdminEmail(),
    email: trimmed.toLowerCase(),
  };
}

export function isAdminUser(user: { email?: string | null } | null | undefined): boolean {
  if (!user?.email) return false;
  return user.email.trim().toLowerCase() === getAdminEmail();
}

export function displayIdentifierForUser(user: { email: string }): string {
  return isAdminUser(user) ? ADMIN_SPECIAL_IDENTIFIER : user.email;
}

/**
 * 幂等初始化独立系统管理员账户（与个人学习账号完全分离）。
 * 仅在首次使用特殊标识符 `admin` 登录时确保账号记录存在，不暴露密码、不绕过 Better Auth 密码校验。
 */
export async function ensureAdminAccount(): Promise<{
  id: string;
  email: string;
  created: boolean;
}> {
  const adminEmail = getAdminEmail();
  const existing = await pool.query<{ id: string }>(
    'SELECT id FROM "user" WHERE lower(email) = $1 LIMIT 1',
    [adminEmail],
  );
  if (existing.rows[0]) {
    return { id: existing.rows[0].id, email: adminEmail, created: false };
  }

  let userId = "";
  try {
    const result = await createAuth(true).api.signUpEmail({
      body: {
        name: "系统管理员",
        email: adminEmail,
        password: getAdminInitialPassword(),
      },
    });
    userId = result.user.id;
  } catch {
    // 并发首次请求时可能已由另一请求创建，回查确认
    const retry = await pool.query<{ id: string }>(
      'SELECT id FROM "user" WHERE lower(email) = $1 LIMIT 1',
      [adminEmail],
    );
    if (!retry.rows[0]) {
      throw new Error("ADMIN_BOOTSTRAP_FAILED");
    }
    return { id: retry.rows[0].id, email: adminEmail, created: false };
  }

  // 为管理员预置皇冠头像、标记邮箱已验证并完成初始起点，使管理员登录后直达首页
  await pool.query(
    'UPDATE "user" SET "emailVerified" = true, "image" = COALESCE("image", $2), "updatedAt" = NOW() WHERE id = $1',
    [userId, "avatar:crown"],
  );

  const currentProfile = await readProfile(userId);
  if (currentProfile.revision === 0) {
    await writeProfile(userId, {
      revision: 0,
      requestId: randomUUID(),
      profile: {
        ...emptyProfile,
        onboardingStep: 3,
        onboardingCompleted: true,
        goal: {
          id: null,
          topic: "全站课程与账号管理",
          outcome: "维护学习中心课程、星图与用户账号状态",
          familiarity: null,
        },
      },
    });
  }

  return { id: userId, email: adminEmail, created: true };
}

export type ManagedUserSummary = {
  id: string;
  name: string;
  email: string;
  displayIdentifier: string;
  image: string | null;
  isAdmin: boolean;
  learningCount: number;
  noteCount: number;
  createdAt: string;
};

export async function listManagedUsers(): Promise<ManagedUserSummary[]> {
  const { rows } = await pool.query<{
    id: string;
    name: string;
    email: string;
    image: string | null;
    created_at: Date;
    learning_count: string;
    note_count: string;
  }>(
    `SELECT
       u.id,
       u.name,
       u.email,
       u.image,
       u."createdAt" AS created_at,
       (SELECT COUNT(*) FROM learning_sessions ls WHERE ls.user_id = u.id AND NOT ls.archived) AS learning_count,
       (SELECT COUNT(*) FROM knowledge_nodes kn WHERE kn.user_id = u.id) AS note_count
     FROM "user" u
     ORDER BY CASE WHEN lower(u.email) = $1 THEN 0 ELSE 1 END, u."createdAt" DESC`,
    [getAdminEmail()],
  );

  return rows.map((row) => {
    const adminFlag = isAdminUser({ email: row.email });
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      displayIdentifier: adminFlag ? ADMIN_SPECIAL_IDENTIFIER : row.email,
      image: row.image,
      isAdmin: adminFlag,
      learningCount: Number(row.learning_count || 0),
      noteCount: Number(row.note_count || 0),
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at),
    };
  });
}

export type AccountDeleteResult =
  | { ok: true; deletedUserId: string; deletedEmail: string }
  | { ok: false; status: number; code: string; message: string };

/**
 * 在 PostgreSQL 事务中注销指定用户，依赖外键 ON DELETE CASCADE 原子清理全部会话、画像、记忆、路线、笔记与学习记录。
 * 严格禁止删除独立系统管理员主账号；非管理员仅允许注销本人账号。
 */
export async function deleteUserAccountTransactional(
  targetUserId: string,
  actor: { id: string; isAdmin: boolean },
): Promise<AccountDeleteResult> {
  if (!actor.isAdmin && actor.id !== targetUserId) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "无权注销其他用户账号。",
    };
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const targetRes = await client.query<{ id: string; email: string }>(
      'SELECT id, email FROM "user" WHERE id = $1 FOR UPDATE',
      [targetUserId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      await client.query("ROLLBACK");
      return {
        ok: false,
        status: 404,
        code: "USER_NOT_FOUND",
        message: "未找到要注销的用户账号。",
      };
    }

    if (isAdminUser(target)) {
      await client.query("ROLLBACK");
      return {
        ok: false,
        status: 403,
        code: "CANNOT_DELETE_ADMIN",
        message: "独立系统管理员主账号受保护，不能被注销。",
      };
    }

    await client.query('DELETE FROM "session" WHERE "userId" = $1', [target.id]);
    await client.query('DELETE FROM "account" WHERE "userId" = $1', [target.id]);
    await client.query('DELETE FROM "user" WHERE id = $1', [target.id]);
    await client.query("COMMIT");

    return {
      ok: true,
      deletedUserId: target.id,
      deletedEmail: target.email,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
