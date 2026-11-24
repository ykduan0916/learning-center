export function StudyNavigation({ starFocus, starNode }: { starFocus?: string; starNode?: string } = {}) {
  return (
    <nav className="study-nav" aria-label="学习导航">
      <a href="/">学习首页</a>
      <a href="/courses">全部课程</a>
      <a href="/learn">学习记录</a>
      <a href="/routes">我的路线</a>
      <a href="/knowledge">笔记</a>
      <a
        href={
          (starFocus || starNode)
            ? `/star-map?layer=public&focus=${encodeURIComponent(starNode || `lesson:${starFocus}`)}`
            : "/star-map"
        }
      >
        {(starFocus || starNode) ? "返回知识星图" : "知识星图"}
      </a>
      <a href="/updates">知识更新</a>
      <span />
      <a href="/search">搜索</a>
      <a href="/profile">画像与账号</a>
    </nav>
  );
}
