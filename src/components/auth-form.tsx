"use client";
import { useId, useState } from "react";
import { createAuthClient } from "better-auth/react";
export const authClient = createAuthClient();
export function AuthForm({ onSuccess }: { onSuccess?: () => void }) {
  const passwordLabelId = useId();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const Heading = onSuccess ? "h2" : "h1";
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    try {
      const result = await authClient.signIn.email({ email, password });
      if (result.error) {
        setError(
          result.error.status === 429
            ? "登录尝试较频繁，请稍等后再试；当前草稿仍保留。"
            : "登录未成功，请检查邮箱和密码，稍后再试。",
        );
        return;
      }
      if (onSuccess) onSuccess();
      else location.assign("/");
    } catch {
      setError("暂时连接不上服务，请稍后再试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="auth-form surface" onSubmit={submit}>
      <Heading>欢迎回来</Heading>
      {onSuccess && <p className="muted">请登录原账号以继续保存。</p>}
      <label>
        邮箱
        <input
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          spellCheck={false}
          placeholder="输入注册邮箱"
          required
          maxLength={254}
        />
      </label>
      <label>
        <span id={passwordLabelId}>密码</span>
        <input
          aria-labelledby={passwordLabelId}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          minLength={1}
          maxLength={128}
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? "正在登录…" : "登录"}
      </button>
      {!onSuccess && (
        <p className="footnote">
          还没有账号？<a href="/register">注册账号</a>
          <span aria-hidden="true"> · </span>
          <a href="/reset-password">忘记密码</a>
        </p>
      )}
    </form>
  );
}
