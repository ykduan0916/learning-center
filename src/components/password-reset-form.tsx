"use client";
import { useEffect, useRef, useState } from "react";
type Step = "email" | "code" | "password" | "done";
export function PasswordResetForm() {
  const [step, setStep] = useState<Step>("email"),
    [email, setEmail] = useState("");
  const [code, setCode] = useState(""),
    [challenge, setChallenge] = useState("");
  const [ticket, setTicket] = useState(""),
    [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now()),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [showPassword, setShowPassword] = useState(false),
    [password, setPassword] = useState("");
  const heading = useRef<HTMLHeadingElement>(null),
    prior = useRef<Step>(step);
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (step !== prior.current) {
      heading.current?.focus();
      prior.current = step;
    }
  }, [step]);
  async function request(body: object) {
    const response = await fetch("/api/password-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) {
      const retry = Number(response.headers.get("retry-after"));
      if (retry > 0 && Number.isFinite(retry))
        setResendAt(Date.now() + retry * 1000);
      throw Error(data.message || "暂时无法完成，请稍后重试。");
    }
    return data;
  }
  async function sendCode() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const address = email.trim().toLowerCase(),
        result = await request({ action: "send", email: address });
      setEmail(address);
      setChallenge(result.challenge);
      setResendAt(result.resendAt);
      setNow(Date.now());
      setCode("");
      setTicket("");
      setStep("code");
      setNotice(
        "如果这个邮箱有账号，验证码邮件已发出，请查收收件箱，也可以检查垃圾邮件。",
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "邮件暂时无法发送，请稍后再试。",
      );
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (step === "email") {
      await sendCode();
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (step === "code") {
        const result = await request({
          action: "verify",
          email,
          challenge,
          code,
        });
        setTicket(result.ticket);
        setStep("password");
        return;
      }
      await request({ action: "reset", email, ticket, password });
      setPassword("");
      setTicket("");
      setStep("done");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "暂时连接不上服务，请稍后重试。当前输入仍保留。",
      );
    } finally {
      setBusy(false);
    }
  }
  function changeEmail() {
    setStep("email");
    setCode("");
    setTicket("");
    setPassword("");
    setError("");
    setNotice("");
  }
  if (step === "done")
    return (
      <div className="auth-form surface registration-form">
        <h1 ref={heading} tabIndex={-1}>
          密码已重置
        </h1>
        <p className="registration-notice" role="status">
          新密码已保存到原账号，学习记录、画像、知识和路线都保留。为了安全，之前的登录已全部退出，请用新密码重新登录。
        </p>
        <a className="primary" href="/login">
          用新密码登录
        </a>
        <p className="footnote">
          想不起来新密码？<a href="/reset-password">重新找回</a>
        </p>
      </div>
    );
  return (
    <form className="auth-form surface registration-form" onSubmit={submit}>
      <ol className="registration-steps" aria-label="找回密码进度">
        {(
          [
            ["email", "邮箱"],
            ["code", "验证"],
            ["password", "新密码"],
          ] as const
        ).map(([value, label], i) => (
          <li key={value} aria-current={step === value ? "step" : undefined}>
            <span aria-hidden="true">{i + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <h1 ref={heading} tabIndex={-1}>
        {step === "email"
          ? "找回你的账号密码"
          : step === "code"
            ? "查收一封验证码邮件"
            : "设置新的登录密码"}
      </h1>

      {step === "email" ? (
        <label>
          注册时用的邮箱
          <input
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby={error ? "reset-error" : "reset-email-hint"}
          />
          <small id="reset-email-hint">
            验证码只发到这个邮箱。原账号和学习记录都会保留。
          </small>
        </label>
      ) : (
        <div className="registration-address">
          <span>{email}</span>
          <button type="button" onClick={changeEmail} disabled={busy}>
            修改邮箱
          </button>
        </div>
      )}
      {step === "code" && (
        <label>
          <span id="reset-code-label">邮箱验证码</span>
          <input
            className="verification-code"
            aria-labelledby="reset-code-label"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            minLength={6}
            maxLength={6}
            required
            value={code}
            onChange={(e) =>
              setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            aria-describedby="reset-code-hint"
          />
          <small id="reset-code-hint">
            输入邮件里的6位数字，10分钟内有效。
          </small>
        </label>
      )}
      {step === "password" && (
        <label>
          <span id="reset-password-label">新密码</span>
          <div className="registration-password">
            <input
              name="password"
              aria-labelledby="reset-password-label"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby="reset-password-hint"
            />
            <button
              type="button"
              aria-label={showPassword ? "隐藏密码" : "显示密码"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? "隐藏" : "显示"}
            </button>
          </div>
          <small id="reset-password-hint">
            12—128位。重置后旧密码立即失效，其他已登录的设备会退出。
          </small>
        </label>
      )}
      {notice && (
        <p className="registration-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p id="reset-error" className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy
          ? step === "email"
            ? "正在发送…"
            : step === "code"
              ? "正在验证…"
              : "正在重置…"
          : step === "email"
            ? "发送验证码"
            : step === "code"
              ? "验证并继续"
              : "重置密码"}
      </button>
      {step === "code" && (
        <button
          className="registration-resend"
          type="button"
          onClick={sendCode}
          disabled={busy || wait > 0}
        >
          {wait > 0 ? `${wait}秒后可重新发送` : "重新发送验证码"}
        </button>
      )}
      <p className="footnote">
        想起来了？<a href="/login">用邮箱密码登录</a>
      </p>
    </form>
  );
}