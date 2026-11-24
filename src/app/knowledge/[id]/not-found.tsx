export default function MissingKnowledge() {
  return (
    <main id="main" className="profile-main">
      <h1>这条知识暂时找不到</h1>
      <p>它可能已删除，或不属于当前登录的账号。</p>
      <a className="small-button" href="/knowledge">
        返回我的知识
      </a>
      <a className="small-button" href="/star-map?layer=personal">
        返回知识星图
      </a>
    </main>
  );
}
