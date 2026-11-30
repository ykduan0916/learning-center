"use client";
import { useId, useState } from "react";

export function AdminLoginForm() {
  const idInputId = useId();
  const pwInputId = useId();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        redirectTo?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.message || "管理员账号或密码不正确。");
        return;
      }
      location.assign(data.redirectTo || "/admin");
    } catch {
      setError("暂时连接不上认证服务，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="admin-login-card"
      aria-label="系统管理员登录"
      data-testid="admin-login-card"
    >
      <div className="admin-login-badge">
        <span className="admin-shield-dot" aria-hidden="true" />
        <span>ADMIN CONSOLE</span>
      </div>
      <h1>系统管理控制台</h1>
      <p className="admin-login-sub">
        独立管理员认证通道。与普通学习者账号完全分离，仅限授权运维人员访问。
      </p>

      <form className="admin-login-form" onSubmit={handleSubmit}>
        <label htmlFor={idInputId}>
          <span>管理员账号</span>
          <input
            id={idInputId}
            name="identifier"
            type="text"
            autoComplete="username"
            spellCheck={false}
            placeholder="输入管理员标识符"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
            maxLength={128}
            data-testid="admin-login-identifier"
          />
        </label>

        <label htmlFor={pwInputId}>
          <span>管理员密码</span>
          <input
            id={pwInputId}
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="输入管理员密码"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={1}
            maxLength={128}
            data-testid="admin-login-password"
          />
        </label>

        {error && (
          <p role="alert" className="admin-alert is-error" data-testid="admin-login-error">
            {error}
          </p>
        )}

        <button
          type="submit"
          className="admin-btn is-primary is-full"
          disabled={busy}
          data-testid="admin-login-submit"
        >
          {busy ? "正在验证身份…" : "进入管理控制台"}
        </button>
      </form>

      <div className="admin-login-foot">
        <a href="/login">返回学习者登录</a>
      </div>
    </section>
  );
}
