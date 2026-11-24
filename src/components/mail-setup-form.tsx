"use client";
import { useEffect, useRef, useState } from "react";
export function MailSetupForm() {
  const token = useRef("");
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false);
  const [configured, setConfigured] = useState(false),
    [from, setFrom] = useState("");
  const [message, setMessage] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    if (token.current) return;
    token.current = location.hash.slice(1);
    history.replaceState(null, "", location.pathname);
    setReady(/^[a-f0-9]{64}$/.test(token.current));
    if (token.current)
      void call({ action: "status" })
        .then((data) => {
          setConfigured(data.configured);
          setFrom(data.from ?? "");
        })
        .catch((e) => setError(e.message));
  }, []);
  async function call(body: object) {
    const response = await fetch("/api/mail-setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-mail-setup-token": token.current,
      },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.message);
    return data;
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const email = String(data.get("email")).trim().toLowerCase();
      const result = await call({
        action: "save",
        config: {
          version: 1,
          host: data.get("host"),
          port: Number(data.get("port")),
          user: email,
          from: email,
          password: data.get("authorization"),
        },
      });
      setConfigured(true);
      setFrom(result.from);
      setMessage(result.message);
      (form.elements.namedItem("authorization") as HTMLInputElement).value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "连接未完成，请稍后再试。");
    } finally {
      setBusy(false);
    }
  }
  async function sendTest() {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      setMessage((await call({ action: "test" })).message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "测试邮件未能发送。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="auth-form surface">
      <p className="step-caption">仅供本机维护</p>
      <h1>连接验证码发信邮箱</h1>
      <p className="muted">
        这是学习中心的发件人配置，只需维护者设置一次。注册用户不需要填写这些信息。
      </p>
      {!ready ? (
        <p className="error">
          请通过项目内“配置发信邮箱”入口打开。
          <a href="/register">前往普通注册页面</a>
        </p>
      ) : (
        <>
          <p className="mail-setup-help">
            个人试用可使用专门的QQ邮箱：在邮箱设置的“账号与安全 →
            安全设置”开启SMTP，并生成授权码。这里填授权码，不填QQ登录密码。
            <a
              href="https://help.mail.qq.com/detail/106/985"
              target="_blank"
              rel="noreferrer"
            >
              查看官方步骤
            </a>
          </p>
          <form onSubmit={save}>
            <label>
              发件邮箱
              <input
                name="email"
                type="email"
                autoComplete="off"
                required
                maxLength={254}
              />
            </label>
            <div className="mail-setup-server">
              <label>
                SMTP服务器
                <input
                  name="host"
                  defaultValue="smtp.qq.com"
                  autoComplete="off"
                  required
                  maxLength={253}
                />
              </label>
              <label>
                加密端口
                <select name="port" defaultValue="465">
                  <option value="465">465 · TLS</option>
                  <option value="587">587 · STARTTLS</option>
                </select>
              </label>
            </div>
            <label>
              SMTP授权码
              <input
                name="authorization"
                type="password"
                autoComplete="off"
                required
                maxLength={512}
              />
            </label>
            <p className="footnote">
              配置仅保存到本项目私有目录，不进入聊天、日志或学习资料。连接验证成功后才替换旧配置。
            </p>
            <button className="primary" disabled={busy}>
              {busy ? "正在处理…" : "验证连接并保存"}
            </button>
          </form>
          {configured && (
            <div className="mail-setup-ready">
              <p>已配置发件人：{from}</p>
              <button type="button" onClick={sendTest} disabled={busy}>
                向发件邮箱发送测试邮件
              </button>
              <a href="/register">打开注册页面</a>
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="registration-notice">
          {message}
        </p>
      )}
      <p className="footnote">
        <a href="/login">返回登录</a>
      </p>
    </section>
  );
}
