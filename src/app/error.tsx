"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="error-page">
      <h1>暂时无法读回你的数据</h1>
      <p>服务可能尚未准备好。已保存的数据没有被清除，请稍后重试。</p>
      <button className="primary" onClick={reset}>
        重新读取
      </button>
    </main>
  );
}
