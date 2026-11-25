import { describe, it } from "node:test";
import assert from "node:assert/strict";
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
  isAdminIdentifier,
  isAdminUser,
  resolveLoginIdentifier,
} from "../src/lib/account/admin";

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

    const validPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    assert.deepEqual(validateAvatarValue(validPng), { ok: true, value: validPng });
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

describe("D67 / M5-02 独立管理员特殊标识符与身份隔离", () => {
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
  });
});
