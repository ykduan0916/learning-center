import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  AVATAR_PRESETS,
  MAX_AVATAR_DATA_URL_LENGTH,
  defaultAvatarForUser,
  findAvatarPreset,
  isCustomAvatarDataUrl,
  validateAvatarValue,
} from "../src/lib/account/avatar";
import {
  ADMIN_SPECIAL_IDENTIFIER,
  displayIdentifierForUser,
  getAdminEmail,
  getAdminPersonalOwnerEmail,
  isAdminIdentifier,
  isAdminUser,
  resolveLoginIdentifier,
} from "../src/lib/account/admin-config";
import { migrate } from "../scripts/migrate";
import { assertTestDatabase, closeTestDatabase } from "./database-cleanup";

describe("D67 / M5-02 专属头像校验与预设", () => {
  it("提供 8 款唯一预设头像并支持安全格式校验", () => {
    assert.equal(AVATAR_PRESETS.length, 8);
    assert.equal(new Set(AVATAR_PRESETS.map((p) => p.token)).size, 8);
    assert.equal(defaultAvatarForUser(true).token, "avatar:crown");
    assert.equal(defaultAvatarForUser(false).token, "avatar:planet");

    const okPreset = validateAvatarValue("avatar:nebula");
    assert.deepEqual(okPreset, { ok: true, value: "avatar:nebula" });
    assert.equal(findAvatarPreset("nebula")?.token, "avatar:nebula");

    const okEmpty = validateAvatarValue(null);
    assert.deepEqual(okEmpty, { ok: true, value: null });

    const validPng =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    assert.deepEqual(validateAvatarValue(validPng), {
      ok: true,
      value: validPng,
    });
    assert.equal(isCustomAvatarDataUrl(validPng), true);
  });

  it("拒绝 SVG 脚本注入、非法外链与超限图片数据", () => {
    const svg = validateAvatarValue(
      "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+",
    );
    assert.equal(svg.ok, false);

    const external = validateAvatarValue("https://evil.example/avatar.png");
    assert.equal(external.ok, false);

    const huge = validateAvatarValue(
      "data:image/png;base64," + "A".repeat(MAX_AVATAR_DATA_URL_LENGTH + 10),
    );
    assert.equal(huge.ok, false);
  });
});

describe("D67 / M5-06 独立管理员特殊标识符与身份隔离", () => {
  it("特殊标识符 admin 严格映射到独立管理员邮箱，不与个人邮箱混用", () => {
    const adminEmail = getAdminEmail();
    assert.equal(isAdminIdentifier(ADMIN_SPECIAL_IDENTIFIER), true);
    assert.equal(isAdminIdentifier("  ADMIN  "), true);
    assert.equal(isAdminIdentifier("dwfwxc@gmail.com"), false);

    const resolvedAdmin = resolveLoginIdentifier("admin");
    assert.deepEqual(resolvedAdmin, {
      isAdminIdentifier: true,
      email: adminEmail,
    });

    const resolvedPersonal = resolveLoginIdentifier("dwfwxc@gmail.com");
    assert.deepEqual(resolvedPersonal, {
      isAdminIdentifier: false,
      email: "dwfwxc@gmail.com",
    });

    assert.equal(isAdminUser({ email: adminEmail }), true);
    assert.equal(isAdminUser({ email: "dwfwxc@gmail.com" }), false);
    assert.equal(displayIdentifierForUser({ email: adminEmail }), "admin");
    assert.equal(
      displayIdentifierForUser({ email: "dwfwxc@gmail.com" }),
      "dwfwxc@gmail.com",
    );
    assert.equal(getAdminPersonalOwnerEmail().includes("@"), true);
  });
});

describe("M5-06 管理后台真 SQL 分页、概览统计、只读体检与白名单本人切换", () => {
  it("支持多页真分页、LIKE 转义检索、防误删保护及严格锁定本人账号切换", async () => {
    const originalUrl = process.env.DATABASE_URL!;
    const dbName = `learning_test_${randomUUID().replaceAll("-", "")}`;
    const adminPool = new Pool({ connectionString: originalUrl });
    const parsed = new URL(originalUrl);
    parsed.pathname = `/${dbName}`;
    const testUrl = parsed.toString();

    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    const prevUrl = process.env.DATABASE_URL;
    const prevE2E = process.env.LEARNING_E2E;
    process.env.DATABASE_URL = testUrl;
    process.env.LEARNING_E2E = "1";

    let testPool: Pool | null = null;
    try {
      const { pool } = await import("../src/lib/db");
      testPool = pool;
      await assertTestDatabase(pool, dbName);
      await migrate(pool);

      const {
        ensureAdminAccount,
        listManagedUsersPage,
        getAdminOverview,
        getAdminSystemStatus,
        switchAdminToOwnerAccount,
        deleteUserAccountTransactional,
      } = await import("../src/lib/account/admin");

      const adminAcct = await ensureAdminAccount();
      const ownerEmail = getAdminPersonalOwnerEmail();

      // 构造 25 个学习者 + 1 个绑定的本人学习账号（共 26 个普通学习者 + 1 个管理员 = 27）
      await pool.query(
        `INSERT INTO "user"(id, name, email, "emailVerified", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, true, NOW() - INTERVAL '2 days', NOW())`,
        ["owner-user-id", "本人账号", ownerEmail],
      );
      for (let i = 1; i <= 25; i++) {
        const padded = String(i).padStart(2, "0");
        await pool.query(
          `INSERT INTO "user"(id, name, email, "emailVerified", "createdAt", "updatedAt")
           VALUES ($1, $2, $3, true, NOW() - ($4::int * INTERVAL '1 hour'), NOW())`,
          [
            `learner-${padded}`,
            `试学用户-${padded}`,
            `learner-${padded}@example.test`,
            i,
          ],
        );
      }

      // 1. 真 SQL 分页：每页 10 条，共 27 条 -> 3 页且页间无重复
      const p1 = await listManagedUsersPage({ page: 1, pageSize: 10 });
      const p2 = await listManagedUsersPage({ page: 2, pageSize: 10 });
      const p3 = await listManagedUsersPage({ page: 3, pageSize: 10 });
      assert.equal(p1.total, 27);
      assert.equal(p1.totalPages, 3);
      assert.equal(p1.items.length, 10);
      assert.equal(p2.items.length, 10);
      assert.equal(p3.items.length, 7);
      const allIds = new Set([
        ...p1.items.map((u) => u.id),
        ...p2.items.map((u) => u.id),
        ...p3.items.map((u) => u.id),
      ]);
      assert.equal(allIds.size, 27);

      // 2. 服务端关键词搜索与 LIKE 通配符安全转义
      const hit = await listManagedUsersPage({ q: "learner-07" });
      assert.equal(hit.total, 1);
      assert.equal(hit.items[0]?.email, "learner-07@example.test");

      const wildcardAttack = await listManagedUsersPage({ q: "%" });
      assert.equal(wildcardAttack.total, 0);

      // 3. 角色筛选
      const onlyAdmins = await listManagedUsersPage({ role: "admin" });
      assert.equal(onlyAdmins.total, 1);
      assert.equal(onlyAdmins.items[0]?.isAdmin, true);

      const onlyLearners = await listManagedUsersPage({ role: "learner" });
      assert.equal(onlyLearners.total, 26);
      assert.equal(
        onlyLearners.items.every((u) => !u.isAdmin),
        true,
      );

      // 4. 概览统计与系统体检（严守零密钥泄露）
      const overview = await getAdminOverview();
      assert.equal(overview.users.learnerCount, 26);
      assert.equal(overview.users.adminCount, 1);
      assert.equal(overview.registrationsTrend.length, 7);
      assert.equal(overview.ownerAccount.exists, true);
      assert.equal(overview.ownerAccount.configuredEmail, ownerEmail);

      const status = await getAdminSystemStatus({ testMail: true });
      assert.equal(status.database.ready, true);
      assert.equal(status.security.adminLoginPath, "/admin/login");
      const serializedStatus = JSON.stringify(status);
      assert.equal(serializedStatus.includes("password"), false);

      // 5. 严格单向白名单切换本人账号：普通用户拒绝；管理员仅切至本人白名单并销毁旧管理员会话
      const dummyReq = new Request("http://127.0.0.1:3210/api/admin/switch-to-owner", {
        method: "POST",
        headers: { "user-agent": "unit-test" },
      });
      const denied = await switchAdminToOwnerAccount(dummyReq, {
        user: { id: "learner-01", email: "learner-01@example.test" },
        session: { token: "non-admin-token" },
      });
      assert.equal(denied.ok, false);
      if (!denied.ok) assert.equal(denied.status, 403);

      const switched = await switchAdminToOwnerAccount(dummyReq, {
        user: { id: adminAcct.id, email: adminAcct.email },
        session: { token: "admin-prev-token" },
      });
      assert.equal(switched.ok, true);
      if (switched.ok) {
        assert.equal(switched.owner.email, ownerEmail);
        assert.equal(switched.owner.id, "owner-user-id");
        assert.equal(
          switched.setCookieHeader.includes("better-auth.session_token="),
          true,
        );
      }

      // 6. 删除权限与管理员自保校验
      const delAdmin = await deleteUserAccountTransactional(adminAcct.id, {
        id: adminAcct.id,
        isAdmin: true,
      });
      assert.equal(delAdmin.ok, false);
      if (!delAdmin.ok) assert.equal(delAdmin.status, 403);

      const delOtherByLearner = await deleteUserAccountTransactional("learner-02", {
        id: "learner-01",
        isAdmin: false,
      });
      assert.equal(delOtherByLearner.ok, false);
      if (!delOtherByLearner.ok) assert.equal(delOtherByLearner.status, 403);

      const delOk = await deleteUserAccountTransactional("learner-25", {
        id: adminAcct.id,
        isAdmin: true,
      });
      assert.equal(delOk.ok, true);
    } finally {
      process.env.DATABASE_URL = prevUrl;
      if (prevE2E === undefined) delete process.env.LEARNING_E2E;
      else process.env.LEARNING_E2E = prevE2E;
      if (testPool) {
        await closeTestDatabase(adminPool, testPool, dbName);
      }
      await adminPool.end();
    }
  });
});
