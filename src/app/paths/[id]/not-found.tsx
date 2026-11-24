export default function PathMissing() {
  return (
    <main id="main" className="error-page">
      <h1>这条路线现在无法打开</h1>
      <p>
        它可能已被移除，或不属于当前账号。独立保存的学习记录仍可从自己的学习列表找回。
      </p>
      <a href="/learn">查看我的学习记录</a>　<a href="/">回学习首页</a>
    </main>
  );
}
