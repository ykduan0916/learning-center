export default function TopicMissing() {
  return (
    <main id="main" className="error-page">
      <h1>这节内容暂时无法打开</h1>
      <p>
        链接可能已失效，或内容尚未发布。已经保存的学习记录仍可从学习列表找回。
      </p>
      <a href="/learn">查看我的学习记录</a>　<a href="/">回学习首页</a>
    </main>
  );
}
