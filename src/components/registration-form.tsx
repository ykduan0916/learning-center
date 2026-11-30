"use client";
import { useEffect, useRef, useState } from "react";
import { authClient } from "./auth-form";
type Step = "email" | "code" | "password";
export function RegistrationForm() {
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
    [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const heading = useRef<HTMLHeadingElement>(null),
    prior = useRef(step);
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
    const response = await fetch("/api/register", {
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
      setNotice("验证码邮件已发出，请查收收件箱，也可以检查垃圾邮件。");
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
      const result = await authClient.signUp.email(
        { email, password, name: name.trim() || "学习者" },
        { headers: { "x-registration-ticket": ticket } },
      );
      if (result.error)
        throw Error(
          result.error.message || "注册未完成，请重新验证邮箱后再试。",
        );
      setPassword("");
      setTicket("");
      location.assign("/profile");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "暂时连接不上服务。若注册已完成，可以使用邮箱和密码登录。",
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
  return (
    <form className="auth-form surface registration-form" onSubmit={submit}>
      <ol className="registration-steps" aria-label="注册进度">
        {(
          [
            ["email", "邮箱"],
            ["code", "验证"],
            ["password", "密码"],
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
          ? "创建你的学习账号"
          : step === "code"
            ? "查收一封验证码邮件"
            : "设置你的登录密码"}
      </h1>

      {step === "email" ? (
        <label>
          邮箱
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
            aria-describedby={error ? "registration-error" : undefined}
          />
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
          <span id="registration-code-label">邮箱验证码</span>
          <input
            className="verification-code"
            aria-labelledby="registration-code-label"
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
            aria-describedby="verification-hint"
          />
          <small id="verification-hint">
            输入邮件里的6位数字，10分钟内有效。
          </small>
        </label>
      )}
      {step === "password" && (
        <>
          <label>
            怎么称呼你（可选）
            <input
              name="name"
              autoComplete="nickname"
              placeholder="例如：小王 / Alex，可留空"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            <span id="registration-password-label">设置密码</span>
            <div className="registration-password">
              <input
                name="password"
                aria-labelledby="registration-password-label"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby="registration-password-hint"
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
            <small id="registration-password-hint" data-testid="registration-password-hint">
              {password.length === 0
                ? "12—128位"
                : password.length < 12
                  ? `12—128位 · 已输入 ${password.length} 位，还差 ${12 - password.length} 位`
                  : `12—128位 · 长度符合要求（${password.length} 位）✓`}
            </small>
          </label>
        </>
      )}
      {notice && (
        <p className="registration-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p id="registration-error" className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy
          ? step === "email"
            ? "正在发送…"
            : step === "code"
              ? "正在验证…"
              : "正在创建…"
          : step === "email"
            ? "发送验证码"
            : step === "code"
              ? "验证并继续"
              : "创建账号并开始"}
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
        已有账号？<a href="/login">用邮箱密码登录</a>
      </p>
    </form>
  );
}
