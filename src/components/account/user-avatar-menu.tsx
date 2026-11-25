"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/components/auth-form";
import {
  AVATAR_PRESETS,
  defaultAvatarForUser,
  findAvatarPreset,
  isCustomAvatarDataUrl,
} from "@/lib/account/avatar";

type AccountUser = {
  id: string;
  name: string;
  email: string;
  displayIdentifier: string;
  image: string | null;
  isAdmin: boolean;
};

type ManagedUser = {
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

function AvatarGlyph({
  image,
  isAdmin,
  size,
}: {
  image: string | null | undefined;
  isAdmin: boolean;
  size: number;
}) {
  const custom = isCustomAvatarDataUrl(image) ? image! : null;
  const preset = findAvatarPreset(image) ?? defaultAvatarForUser(isAdmin);
  return (
    <span
      className="uam-avatar-badge"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {custom ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={custom}
          alt=""
          className="uam-avatar-img"
          width={size}
          height={size}
        />
      ) : (
        <span
          className="uam-avatar-preset"
          style={{
            background: preset.gradient,
            fontSize: Math.round(size * 0.5),
          }}
        >
          {preset.icon}
        </span>
      )}
      {isAdmin && <span className="uam-admin-star">★</span>}
    </span>
  );
}

async function compressAvatarFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 160;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("无法处理所选图片。");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close();
  const webp = canvas.toDataURL("image/webp", 0.82);
  if (webp.startsWith("data:image/webp;base64,")) return webp;
  return canvas.toDataURL("image/jpeg", 0.84);
}

export function UserAvatarMenu({ activePath }: { activePath: string }) {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(
    null,
  );
  const [confirmSelfDelete, setConfirmSelfDelete] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const loadAccount = useCallback(async () => {
    try {
      const res = await fetch("/api/account/me", { cache: "no-store" });
      if (!res.ok) {
        setUser(null);
        setUsers([]);
        return;
      }
      const data = (await res.json()) as {
        user?: AccountUser;
        users?: ManagedUser[];
      };
      if (data.user) {
        setUser(data.user);
        setUsers(Array.isArray(data.users) ? data.users : []);
      }
    } catch {
      // 网络波动时保留回退图标，不影响导航
    }
  }, []);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount, activePath]);

  useEffect(() => {
    setOpen(false);
    setConfirmDeleteUserId(null);
    setConfirmSelfDelete(false);
  }, [activePath]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  async function saveAvatar(image: string | null, okMessage: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/account/avatar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        image?: string | null;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.message || "头像保存失败，请稍后重试。");
        return;
      }
      setUser((prev) => (prev ? { ...prev, image: data.image ?? null } : prev));
      setUsers((prev) =>
        prev.map((item) =>
          user && item.id === user.id
            ? { ...item, image: data.image ?? null }
            : item,
        ),
      );
      setNotice(okMessage);
    } catch {
      setError("暂时连接不上服务，头像未保存。");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setError("仅支持上传 PNG、JPG 或 WebP 图片。");
      return;
    }
    try {
      const dataUrl = await compressAvatarFile(file);
      await saveAvatar(dataUrl, "自定义头像已保存。");
    } catch {
      setError("图片读取失败，请换一张再试。");
    }
  }

  async function handleAdminDeleteUser(targetId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/account/users/${encodeURIComponent(targetId)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        deletedEmail?: string;
        users?: ManagedUser[];
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.message || "注销用户失败，请稍后重试。");
        return;
      }
      if (Array.isArray(data.users)) setUsers(data.users);
      setConfirmDeleteUserId(null);
      setNotice(`已注销用户 ${data.deletedEmail ?? targetId}。`);
    } catch {
      setError("暂时连接不上服务，注销操作未执行。");
    } finally {
      setBusy(false);
    }
  }

  async function handleSelfDelete() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/account/me", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.message || "注销账号失败，请稍后重试。");
        setBusy(false);
        return;
      }
      await authClient.signOut().catch(() => {});
      location.assign("/login");
    } catch {
      setError("暂时连接不上服务，账号未注销。");
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await authClient.signOut();
    } finally {
      location.assign("/login");
    }
  }

  if (!user) {
    return (
      <a
        href="/profile"
        className="site-account"
        aria-label="画像与账号"
        aria-current={activePath.startsWith("/profile") ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8.5" r="3.6" />
          <path d="M4.8 20c1.2-3.6 4-5.4 7.2-5.4s6 1.8 7.2 5.4" />
        </svg>
      </a>
    );
  }

  return (
    <div className="uam-wrap" ref={rootRef}>
      <button
        type="button"
        className="uam-trigger"
        data-testid="user-avatar-trigger"
        aria-label="账号与头像菜单"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadAccount();
        }}
      >
        <AvatarGlyph image={user.image} isAdmin={user.isAdmin} size={28} />
        <span className="uam-name">{user.name}</span>
        <span className="uam-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <div
          className="uam-popover"
          role="dialog"
          aria-label="账号与专属头像"
          data-testid="user-avatar-popover"
        >
          <div className="uam-head">
            <AvatarGlyph image={user.image} isAdmin={user.isAdmin} size={44} />
            <div className="uam-head-info">
              <div className="uam-head-row">
                <strong>{user.name}</strong>
                <span
                  className={`uam-role-pill ${user.isAdmin ? "is-admin" : "is-user"}`}
                >
                  {user.isAdmin ? "管理员 · admin" : "个人学习账号"}
                </span>
              </div>
              <div className="uam-identifier">{user.displayIdentifier}</div>
            </div>
          </div>

          {notice && (
            <p className="uam-notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="uam-error" role="alert">
              {error}
            </p>
          )}

          <div className="uam-section">
            <div className="uam-section-title">
              <span>专属头像</span>
              <label className="uam-upload-btn">
                上传图片
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  disabled={busy}
                  onChange={handleFileUpload}
                />
              </label>
            </div>
            <div className="uam-avatar-grid">
              {AVATAR_PRESETS.map((preset) => {
                const selected =
                  !isCustomAvatarDataUrl(user.image) &&
                  (user.image === preset.token ||
                    (!user.image &&
                      defaultAvatarForUser(user.isAdmin).token === preset.token));
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`uam-avatar-choice${selected ? " is-selected" : ""}`}
                    disabled={busy}
                    title={preset.label}
                    aria-label={`选择头像：${preset.label}`}
                    data-testid={`avatar-preset-${preset.id}`}
                    onClick={() => void saveAvatar(preset.token, `头像已切换为「${preset.label}」。`)}
                  >
                    <AvatarGlyph image={preset.token} isAdmin={false} size={26} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="uam-section">
            <div className="uam-quick-links">
              <a
                href="/profile"
                className="uam-link-btn"
                onClick={() => setOpen(false)}
              >
                画像与账号设置
              </a>
              <a
                href="/memory"
                className="uam-link-btn"
                onClick={() => setOpen(false)}
              >
                学习记忆管理
              </a>
            </div>
          </div>

          {user.isAdmin && (
            <div className="uam-section" data-testid="admin-user-management">
              <div className="uam-section-title">
                <span>用户管理</span>
                <span>{users.length} 位用户</span>
              </div>
              <div className="uam-user-list">
                {users.map((item) => {
                  const confirming = confirmDeleteUserId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="uam-user-row"
                      data-testid={`managed-user-${item.displayIdentifier}`}
                    >
                      <AvatarGlyph
                        image={item.image}
                        isAdmin={item.isAdmin}
                        size={26}
                      />
                      <div className="uam-user-meta">
                        <div className="uam-user-title">
                          <span>{item.name}</span>
                          <small>({item.displayIdentifier})</small>
                        </div>
                        <div className="uam-user-stats">
                          {item.isAdmin
                            ? "独立系统管理员"
                            : `${item.learningCount} 节记录 · ${item.noteCount} 篇笔记`}
                        </div>
                      </div>
                      {item.isAdmin ? (
                        <span className="uam-admin-tag">管理员</span>
                      ) : confirming ? (
                        <div className="uam-confirm-pair">
                          <button
                            type="button"
                            className="uam-btn-danger-solid"
                            disabled={busy}
                            onClick={() => void handleAdminDeleteUser(item.id)}
                          >
                            确认注销
                          </button>
                          <button
                            type="button"
                            className="uam-btn-soft"
                            disabled={busy}
                            onClick={() => setConfirmDeleteUserId(null)}
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="uam-btn-danger-outline"
                          disabled={busy}
                          onClick={() => setConfirmDeleteUserId(item.id)}
                        >
                          注销用户
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="uam-footer">
            <button
              type="button"
              className="uam-btn-soft"
              disabled={busy}
              onClick={() => void handleSignOut()}
            >
              退出登录
            </button>
            {!user.isAdmin &&
              (confirmSelfDelete ? (
                <div className="uam-confirm-pair">
                  <button
                    type="button"
                    className="uam-btn-danger-solid"
                    disabled={busy}
                    data-testid="confirm-self-delete-btn"
                    onClick={() => void handleSelfDelete()}
                  >
                    确认注销
                  </button>
                  <button
                    type="button"
                    className="uam-btn-soft"
                    disabled={busy}
                    onClick={() => setConfirmSelfDelete(false)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="uam-btn-danger-outline"
                  disabled={busy}
                  data-testid="self-delete-account-btn"
                  onClick={() => setConfirmSelfDelete(true)}
                >
                  注销账号
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
