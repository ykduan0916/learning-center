"use client";

export default function StarMapError() {
  return (
    <main id="main" className="profile-main">
      <h1>知识星图暂时无法读取</h1>
      <p>请重新读取，或返回知识与笔记稍后再试。</p>
      <button className="small-button" onClick={() => location.reload()}>
        重新读取星图
      </button>
      <a className="small-button" href="/knowledge">
        返回知识与笔记
      </a>
    </main>
  );
}
