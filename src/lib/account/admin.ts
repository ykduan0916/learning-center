import { randomUUID } from "node:crypto";
import { serializeSignedCookie } from "better-call";
import { pool } from "@/lib/db";
import { auth, createAuth } from "@/lib/auth";
import { emptyProfile } from "@/lib/profile-schema";
import { readProfile, writeProfile } from "@/lib/profiles";
import {
  readMailConfig,
  verifyMailConnection,
  mailConfigPath,
} from "@/lib/registration/mail";
import { stat } from "node:fs/promises";
import {
  ADMIN_SPECIAL_IDENTIFIER,
  displayIdentifierForUser,
  getAdminEmail,
  getAdminInitialPassword,
  getAdminPersonalOwnerEmail,
  hasConfiguredAdminPassword,
  isAdminIdentifier,
  isAdminUser,
  resolveLoginIdentifier,
} from "./admin-config";

export {
  ADMIN_SPECIAL_IDENTIFIER,
  displayIdentifierForUser,
  getAdminEmail,
  getAdminInitialPassword,
  getAdminPersonalOwnerEmail,
  hasConfiguredAdminPassword,
  isAdminIdentifier,
  isAdminUser,
  resolveLoginIdentifier,
};

/**
 * 幂等初始化独立系统管理员账户（与个人学习账号完全分离）。
 * 若管理员账号已存在，直接返回记录，绝不覆盖已修改密码。
 * 若在云端正式环境尚未创建且未配置强口令 LEARNING_ADMIN_PASSWORD，拒绝以弱默认口令自动初始化。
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

  if (
    process.env.VERCEL === "1" &&
    process.env.LEARNING_E2E !== "1" &&
    !hasConfiguredAdminPassword()
  ) {
    throw new Error("ADMIN_PASSWORD_NOT_CONFIGURED");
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
    const retry = await pool.query<{ id: string }>(
      'SELECT id FROM "user" WHERE lower(email) = $1 LIMIT 1',
      [adminEmail],
    );
    if (!retry.rows[0]) {
      throw new Error("ADMIN_BOOTSTRAP_FAILED");
    }
    return { id: retry.rows[0].id, email: adminEmail, created: false };
  }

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

export type ManagedUserPageItem = ManagedUserSummary & {
  emailVerified: boolean;
  memoryCount: number;
  lastActiveAt: string | null;
};

export type ManagedUserPageQuery = {
  q?: string;
  role?: "all" | "learner" | "admin";
  sort?: "created_desc" | "created_asc" | "name_asc";
  page?: number;
  pageSize?: number;
};

export type ManagedUsersPageResult = {
  items: ManagedUserPageItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, (m) => `\\${m}`);
}

const ALLOWED_PAGE_SIZES = new Set([10, 20, 50]);

/**
 * 面向万级/十万级用户的服务端真 SQL 分页检索：
 * 1. 先执行参数化 WHERE 过滤 + COUNT(*)；
 * 2. LIMIT/OFFSET 仅提取当前页（最多 50 条）用户主记录；
 * 3. 仅针对当前页 user_id 集合做单次分组聚合（O(pageSize)，杜绝全表关联子查询）。
 */
export async function listManagedUsersPage(
  query: ManagedUserPageQuery = {},
): Promise<ManagedUsersPageResult> {
  const adminEmail = getAdminEmail();
  const q = (query.q ?? "").trim().slice(0, 120);
  const role =
    query.role === "admin" || query.role === "learner" ? query.role : "all";
  const sort =
    query.sort === "created_asc" || query.sort === "name_asc"
      ? query.sort
      : "created_desc";
  const requestedSize = Number(query.pageSize ?? 20);
  const pageSize = ALLOWED_PAGE_SIZES.has(requestedSize) ? requestedSize : 20;
  const requestedPage = Math.max(1, Math.floor(Number(query.page ?? 1) || 1));

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (q) {
    params.push(`%${escapeLike(q)}%`);
    const idx = params.length;
    conditions.push(
      `(u.name ILIKE $${idx} ESCAPE '\\' OR u.email ILIKE $${idx} ESCAPE '\\')`,
    );
  }
  if (role === "admin") {
    params.push(adminEmail);
    conditions.push(`lower(u.email) = $${params.length}`);
  } else if (role === "learner") {
    params.push(adminEmail);
    conditions.push(`lower(u.email) <> $${params.length}`);
  }

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const countRes = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM "user" u ${whereSql}`,
    params,
  );
  const total = countRes.rows[0]?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  let orderSql = 'u."createdAt" DESC, u.id DESC';
  if (sort === "created_asc") orderSql = 'u."createdAt" ASC, u.id ASC';
  else if (sort === "name_asc") orderSql = 'lower(u.name) ASC, u."createdAt" DESC';

  const pageParams = [...params, pageSize, offset];
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;

  const { rows } = await pool.query<{
    id: string;
    name: string;
    email: string;
    image: string | null;
    email_verified: boolean;
    created_at: Date;
  }>(
    `SELECT
       u.id,
       u.name,
       u.email,
       u.image,
       u."emailVerified" AS email_verified,
       u."createdAt" AS created_at
     FROM "user" u
     ${whereSql}
     ORDER BY ${orderSql}
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    pageParams,
  );

  if (rows.length === 0) {
    return { items: [], total, page, pageSize, totalPages };
  }

  const ids = rows.map((r) => r.id);
  const [learningRes, notesRes, memoriesRes, sessionsRes] = await Promise.all([
    pool.query<{ user_id: string; c: number; last_at: Date | null }>(
      `SELECT user_id, COUNT(*)::int AS c, MAX(updated_at) AS last_at
       FROM learning_sessions
       WHERE user_id = ANY($1::text[]) AND NOT archived
       GROUP BY user_id`,
      [ids],
    ),
    pool.query<{ user_id: string; c: number; last_at: Date | null }>(
      `SELECT user_id, COUNT(*)::int AS c, MAX(updated_at) AS last_at
       FROM knowledge_nodes
       WHERE user_id = ANY($1::text[])
       GROUP BY user_id`,
      [ids],
    ),
    pool.query<{ user_id: string; c: number }>(
      `SELECT user_id, COUNT(*)::int AS c
       FROM learning_memories
       WHERE user_id = ANY($1::text[]) AND lifecycle = 'active'
       GROUP BY user_id`,
      [ids],
    ),
    pool.query<{ user_id: string; last_at: Date | null }>(
      `SELECT "userId" AS user_id, MAX("updatedAt") AS last_at
       FROM "session"
       WHERE "userId" = ANY($1::text[])
       GROUP BY "userId"`,
      [ids],
    ),
  ]);

  const learningMap = new Map(
    learningRes.rows.map((r) => [r.user_id, { c: r.c, lastAt: r.last_at }]),
  );
  const notesMap = new Map(
    notesRes.rows.map((r) => [r.user_id, { c: r.c, lastAt: r.last_at }]),
  );
  const memoriesMap = new Map(memoriesRes.rows.map((r) => [r.user_id, r.c]));
  const sessionsMap = new Map(
    sessionsRes.rows.map((r) => [r.user_id, r.last_at]),
  );

  const items: ManagedUserPageItem[] = rows.map((row) => {
    const adminFlag = isAdminUser({ email: row.email });
    const l = learningMap.get(row.id);
    const n = notesMap.get(row.id);
    const sLast = sessionsMap.get(row.id);
    const candidates = [l?.lastAt, n?.lastAt, sLast]
      .filter((d): d is Date => d instanceof Date && !Number.isNaN(d.getTime()))
      .map((d) => d.getTime());
    const lastActiveAt =
      candidates.length > 0
        ? new Date(Math.max(...candidates)).toISOString()
        : null;

    return {
      id: row.id,
      name: row.name,
      email: row.email,
      displayIdentifier: adminFlag ? ADMIN_SPECIAL_IDENTIFIER : row.email,
      image: row.image,
      isAdmin: adminFlag,
      emailVerified: Boolean(row.email_verified),
      learningCount: l?.c ?? 0,
      noteCount: n?.c ?? 0,
      memoryCount: memoriesMap.get(row.id) ?? 0,
      lastActiveAt,
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at),
    };
  });

  return { items, total, page, pageSize, totalPages };
}

export type AdminOverview = {
  users: {
    learnerCount: number;
    adminCount: number;
    newLast7Days: number;
    activeLast7Days: number;
  };
  activity: {
    learningSessionsTotal: number;
    knowledgeNotesTotal: number;
    activeMemoriesTotal: number;
  };
  updates: {
    pendingDeltaReviews: number;
    pendingDraftReviews: number;
    publishedDeltas: number;
    activeEvolutionSources: number;
    totalSources: number;
    recentPendingDeltas: Array<{
      id: string;
      title: string;
      sourceId: string;
      authorityTier: string;
      createdAt: string;
    }>;
  };
  registrationsTrend: Array<{
    date: string;
    count: number;
  }>;
  ownerAccount: {
    configuredEmail: string;
    exists: boolean;
    name: string | null;
    learningCount: number;
    noteCount: number;
  };
};

export async function getAdminOverview(): Promise<AdminOverview> {
  const adminEmail = getAdminEmail();
  const ownerEmail = getAdminPersonalOwnerEmail();

  const [
    userStatsRes,
    active7dRes,
    activityRes,
    updatesRes,
    recentDeltasRes,
    trendRes,
    ownerRes,
  ] = await Promise.all([
    pool.query<{
      learner_count: number;
      admin_count: number;
      new_7d: number;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE lower(email) <> $1)::int AS learner_count,
         COUNT(*) FILTER (WHERE lower(email) = $1)::int AS admin_count,
         COUNT(*) FILTER (WHERE lower(email) <> $1 AND "createdAt" >= NOW() - INTERVAL '7 days')::int AS new_7d
       FROM "user"`,
      [adminEmail],
    ),
    pool.query<{ active_7d: number }>(
      `SELECT COUNT(DISTINCT uid)::int AS active_7d
       FROM (
         SELECT s."userId" AS uid FROM "session" s
         JOIN "user" u ON u.id = s."userId"
         WHERE lower(u.email) <> $1 AND s."updatedAt" >= NOW() - INTERVAL '7 days'
         UNION
         SELECT ls.user_id AS uid FROM learning_sessions ls
         JOIN "user" u ON u.id = ls.user_id
         WHERE lower(u.email) <> $1 AND ls.updated_at >= NOW() - INTERVAL '7 days'
         UNION
         SELECT kn.user_id AS uid FROM knowledge_nodes kn
         JOIN "user" u ON u.id = kn.user_id
         WHERE lower(u.email) <> $1 AND kn.updated_at >= NOW() - INTERVAL '7 days'
       ) t`,
      [adminEmail],
    ),
    pool.query<{
      sessions_total: number;
      notes_total: number;
      memories_total: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM learning_sessions WHERE NOT archived) AS sessions_total,
         (SELECT COUNT(*)::int FROM knowledge_nodes) AS notes_total,
         (SELECT COUNT(*)::int FROM learning_memories WHERE lifecycle = 'active') AS memories_total`,
    ),
    pool.query<{
      pending_deltas: number;
      published_deltas: number;
      pending_drafts: number;
      total_sources: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM content_delta_patches WHERE status = 'review') AS pending_deltas,
         (SELECT COUNT(*)::int FROM content_delta_patches WHERE status = 'published') AS published_deltas,
         (SELECT COUNT(*)::int FROM content_teaching_drafts WHERE status = 'review') AS pending_drafts,
         (SELECT COUNT(*)::int FROM content_source_state) AS total_sources`,
    ),
    pool.query<{
      id: string;
      title: string;
      source_id: string;
      authority_tier: string;
      created_at: Date;
    }>(
      `SELECT id, title, source_id, authority_tier, created_at
       FROM content_delta_patches
       WHERE status = 'review'
       ORDER BY created_at DESC
       LIMIT 6`,
    ),
    pool.query<{ day: string; c: number }>(
      `WITH days AS (
         SELECT generate_series(
           (CURRENT_DATE - INTERVAL '6 days')::date,
           CURRENT_DATE::date,
           INTERVAL '1 day'
         )::date AS d
       )
       SELECT
         to_char(days.d, 'YYYY-MM-DD') AS day,
         COUNT(u.id)::int AS c
       FROM days
       LEFT JOIN "user" u
         ON u."createdAt"::date = days.d AND lower(u.email) <> $1
       GROUP BY days.d
       ORDER BY days.d ASC`,
      [adminEmail],
    ),
    pool.query<{
      id: string;
      name: string;
      email: string;
      learning_count: number;
      note_count: number;
    }>(
      `SELECT
         u.id,
         u.name,
         u.email,
         (SELECT COUNT(*)::int FROM learning_sessions ls WHERE ls.user_id = u.id AND NOT ls.archived) AS learning_count,
         (SELECT COUNT(*)::int FROM knowledge_nodes kn WHERE kn.user_id = u.id) AS note_count
       FROM "user" u
       WHERE lower(u.email) = $1
       LIMIT 1`,
      [ownerEmail],
    ),
  ]);

  const uRow = userStatsRes.rows[0];
  const actRow = activityRes.rows[0];
  const updRow = updatesRes.rows[0];
  const ownerRow = ownerRes.rows[0];

  const { listSourcesGovernance } = await import(
    "@/lib/content-pipeline/incremental"
  );
  const govSummary = (await listSourcesGovernance(pool)).summary;

  return {
    users: {
      learnerCount: uRow?.learner_count ?? 0,
      adminCount: uRow?.admin_count ?? 0,
      newLast7Days: uRow?.new_7d ?? 0,
      activeLast7Days: active7dRes.rows[0]?.active_7d ?? 0,
    },
    activity: {
      learningSessionsTotal: actRow?.sessions_total ?? 0,
      knowledgeNotesTotal: actRow?.notes_total ?? 0,
      activeMemoriesTotal: actRow?.memories_total ?? 0,
    },
    updates: {
      pendingDeltaReviews: updRow?.pending_deltas ?? 0,
      pendingDraftReviews: updRow?.pending_drafts ?? 0,
      publishedDeltas: updRow?.published_deltas ?? 0,
      activeEvolutionSources: govSummary.activeEvolutionSources,
      totalSources: govSummary.totalSources,
      recentPendingDeltas: recentDeltasRes.rows.map((r) => ({
        id: r.id,
        title: r.title,
        sourceId: r.source_id,
        authorityTier: r.authority_tier || "S2",
        createdAt:
          r.created_at instanceof Date
            ? r.created_at.toISOString()
            : String(r.created_at),
      })),
    },
    registrationsTrend: trendRes.rows.map((r) => ({
      date: r.day,
      count: r.c,
    })),
    ownerAccount: {
      configuredEmail: ownerEmail,
      exists: Boolean(ownerRow && !isAdminUser(ownerRow)),
      name: ownerRow?.name ?? null,
      learningCount: ownerRow?.learning_count ?? 0,
      noteCount: ownerRow?.note_count ?? 0,
    },
  };
}

function maskEmailAddress(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  if (local.length <= 2) return `${local[0] ?? "*"}*@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

export type AdminSystemStatus = {
  database: {
    ready: boolean;
    mode: "serverless" | "local-postgres";
    tableCount: number;
    migrationCount: number;
  };
  mail: {
    configured: boolean;
    source: "file" | "env" | "unconfigured";
    host: string | null;
    port: number | null;
    fromMasked: string | null;
    verified?: boolean;
    verifyMessage?: string;
  };
  tutorModel: {
    configured: boolean;
    host: string | null;
    model: string;
    isolatedTestMode: boolean;
  };
  security: {
    adminLoginPath: string;
    ownerSwitchEmail: string;
    customAdminPasswordEnvSet: boolean;
  };
};

export async function getAdminSystemStatus(options?: {
  testMail?: boolean;
}): Promise<AdminSystemStatus> {
  const [tablesRes, migsRes] = await Promise.all([
    pool.query<{ c: number }>(
      "SELECT COUNT(*)::int AS c FROM information_schema.tables WHERE table_schema = 'public'",
    ),
    pool.query<{ c: number }>("SELECT COUNT(*)::int AS c FROM schema_migrations"),
  ]);

  let mailStatus: AdminSystemStatus["mail"] = {
    configured: false,
    source: "unconfigured",
    host: null,
    port: null,
    fromMasked: null,
  };
  try {
    let hasFile = false;
    try {
      const info = await stat(/*turbopackIgnore: true*/ mailConfigPath());
      hasFile = info.isFile();
    } catch {}
    const cfg = await readMailConfig();
    mailStatus = {
      configured: true,
      source: hasFile ? "file" : "env",
      host: cfg.host,
      port: cfg.port,
      fromMasked: maskEmailAddress(cfg.from),
    };
    if (options?.testMail) {
      if (process.env.LEARNING_E2E === "1") {
        mailStatus.verified = true;
        mailStatus.verifyMessage = "隔离测试环境：跳过真实 SMTP 外连。";
      } else {
        try {
          await verifyMailConnection(cfg);
          mailStatus.verified = true;
          mailStatus.verifyMessage = "SMTP 握手连接正常。";
        } catch {
          mailStatus.verified = false;
          mailStatus.verifyMessage = "SMTP 握手失败，请检查发信配置或网络。";
        }
      }
    }
  } catch {
    if (options?.testMail) {
      mailStatus.verified = false;
      mailStatus.verifyMessage = "尚未配置发信通道。";
    }
  }

  const tutorBaseUrl =
    process.env.LEARNING_TUTOR_BASE_URL?.trim() || "https://api.deepseek.com/v1";
  let tutorHost: string | null = null;
  try {
    tutorHost = new URL(tutorBaseUrl).host;
  } catch {}

  return {
    database: {
      ready: true,
      mode: process.env.VERCEL === "1" ? "serverless" : "local-postgres",
      tableCount: tablesRes.rows[0]?.c ?? 0,
      migrationCount: migsRes.rows[0]?.c ?? 0,
    },
    mail: mailStatus,
    tutorModel: {
      configured: Boolean(process.env.LEARNING_TUTOR_API_KEY?.trim()),
      host: tutorHost,
      model: process.env.LEARNING_TUTOR_MODEL?.trim() || "deepseek-flash",
      isolatedTestMode: process.env.LEARNING_E2E === "1",
    },
    security: {
      adminLoginPath: "/admin/login",
      ownerSwitchEmail: getAdminPersonalOwnerEmail(),
      customAdminPasswordEnvSet: hasConfiguredAdminPassword(),
    },
  };
}

export type SwitchOwnerResult =
  | {
      ok: true;
      owner: { id: string; name: string; email: string };
      setCookieHeader: string;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
    };

/**
 * 严格单向白名单切换：仅允许已认证的系统管理员一键切换到服务端锁定的本人学习账号（默认 dwfwxc@gmail.com）。
 * 绝不接受调用方传入任何目标用户 ID 或邮箱，物理上杜绝切换到其他注册用户。
 */
export async function switchAdminToOwnerAccount(
  request: Request,
  adminSession: {
    user: { id: string; email: string };
    session: { token: string };
  },
): Promise<SwitchOwnerResult> {
  if (!isAdminUser(adminSession.user)) {
    return {
      ok: false,
      status: 403,
      code: "ADMIN_REQUIRED",
      message: "仅系统管理员可执行该操作。",
    };
  }

  const ownerEmail = getAdminPersonalOwnerEmail();
  if (!ownerEmail || ownerEmail === getAdminEmail()) {
    return {
      ok: false,
      status: 403,
      code: "INVALID_OWNER_BINDING",
      message: "未配置有效的本人学习账号绑定。",
    };
  }

  const targetRes = await pool.query<{
    id: string;
    name: string;
    email: string;
  }>('SELECT id, name, email FROM "user" WHERE lower(email) = $1 LIMIT 1', [
    ownerEmail,
  ]);
  const owner = targetRes.rows[0];
  if (!owner) {
    return {
      ok: false,
      status: 404,
      code: "OWNER_ACCOUNT_NOT_FOUND",
      message: `当前数据库未找到绑定的个人学习账号（${ownerEmail}）。`,
    };
  }
  if (isAdminUser(owner) || owner.email.trim().toLowerCase() !== ownerEmail) {
    return {
      ok: false,
      status: 403,
      code: "OWNER_MISMATCH",
      message: "目标账号不在本人学习账号白名单内。",
    };
  }

  const ctx = await auth.$context;
  const newSession = await ctx.internalAdapter.createSession(
    owner.id,
    false,
    {
      ipAddress:
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        request.headers.get("x-real-ip") ||
        undefined,
      userAgent: request.headers.get("user-agent") || undefined,
    },
  );

  const cookieSpec = ctx.authCookies.sessionToken;
  const setCookieHeader = await serializeSignedCookie(
    cookieSpec.name,
    newSession.token,
    ctx.secret,
    {
      ...cookieSpec.attributes,
      maxAge: ctx.sessionConfig.expiresIn,
    },
  );

  // 切换后清理原管理员会话，避免残留无主管理员 Session
  await ctx.internalAdapter
    .deleteSession(adminSession.session.token)
    .catch(() => {});

  return {
    ok: true,
    owner: { id: owner.id, name: owner.name, email: owner.email },
    setCookieHeader,
  };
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
