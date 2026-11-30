"use client";

export type HomeContinueItem = {
  sessionId: string;
  unitId: string;
  title: string;
  domain: string;
  stageLabel: string;
  updatedLabel: string;
  progressPct: number;
  href: string;
};

export type HomeRouteItem = {
  id: string;
  title: string;
  subtitle: string;
  statusLabel: string;
  href: string;
};

export type HomeClueItem = {
  id: string;
  title: string;
  subtitle: string;
  tag: string;
  urgent: boolean;
  href: string;
};

export type LearningHomeProps = {
  userName: string;
  continueItem: HomeContinueItem | null;
  inProgressCount: number;
  routes: HomeRouteItem[];
  clues: HomeClueItem[];
  activeBlockerCount: number;
};

function greetingByHour(): string {
  const hour = new Date().getHours();
  if (hour < 6) return "夜深了";
  if (hour < 12) return "早上好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

/**
 * 个人学习工作台主页（D71 / M5-04）：
 * - 回归「学习中心」基调：既不做官网宣传海报，也不做对话大模型壳子；
 * - 有真实学习记录时，仅展示属于用户自己的「继续上次学习」「我的路线」「待复习与记忆线索」；
 * - 全新空白账号仅呈现 3 个完全中性的起步入口，不替用户预设任何具体领域。
 */
export function LearningHome({
  userName,
  continueItem,
  inProgressCount,
  routes,
  clues,
  activeBlockerCount,
}: LearningHomeProps) {
  const hasAnyActivity =
    continueItem !== null || routes.length > 0 || clues.length > 0;
  const greeting = greetingByHour();
  const displayTitle = userName ? `${greeting}，${userName}` : greeting;

  const summaryLine = hasAnyActivity
    ? [
        inProgressCount > 0 ? `${inProgressCount} 项进行中的练习` : null,
        routes.length > 0 ? `${routes.length} 条个人路线` : null,
        activeBlockerCount > 0 ? `${activeBlockerCount} 条待回看卡点` : null,
      ]
        .filter(Boolean)
        .join(" · ") || "你的个人学习工作台已就绪，随时接着上次进度继续。"
    : "这里只展示属于你自己的学习进度与积累，不替你预设任何方向。";

  return (
    <div className="study-main learning-home">
      <main
        className="wb-wrap home-reveal"
        id="main"
        tabIndex={-1}
        data-testid="home-workbench"
      >
        <header className="wb-header">
          <h1 data-testid="home-greeting">{displayTitle}</h1>
          <p className="wb-sub">{summaryLine}</p>
        </header>

        {continueItem ? (
          <section
            className="wb-focus-card"
            aria-label="继续上次学习"
            data-testid="home-continue-card"
          >
            <div className="wb-focus-row">
              <div className="wb-focus-copy">
                <div className="wb-eyebrow">
                  继续上次学习{continueItem.domain ? ` · ${continueItem.domain}` : ""}
                </div>
                <h2 className="wb-focus-title">{continueItem.title}</h2>
                <p className="wb-focus-meta">
                  {continueItem.stageLabel}
                  {continueItem.updatedLabel
                    ? ` · ${continueItem.updatedLabel} 保存过记录`
                    : ""}
                </p>
                <div
                  className="wb-progress-track"
                  role="progressbar"
                  aria-valuenow={continueItem.progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="当前练习进度"
                >
                  <div
                    className="wb-progress-fill"
                    style={{ width: `${continueItem.progressPct}%` }}
                  />
                </div>
              </div>
              <a href={continueItem.href} className="wb-btn-primary">
                继续学习 →
              </a>
            </div>
          </section>
        ) : (
          <section
            className="wb-focus-card"
            aria-label="选择你的学习起点"
            data-testid="home-starter-card"
          >
            <div className="wb-eyebrow">开始第一步</div>
            <h2 className="wb-focus-title">
              挑选一个你感兴趣的方向，按自己的节奏开始
            </h2>
            <p className="wb-focus-meta">
              你可以按领域自由挑选系统课与浏览器交互实验室，先在三维知识星图看全局脉络，或者直接搭一条自己的学习路线。
            </p>
            <div className="wb-starter-grid">
              <a href="/courses" className="wb-starter-tile">
                <strong>浏览全部课程</strong>
                <span>按领域挑课，内嵌可动手调参的交互实验室</span>
              </a>
              <a href="/star-map" className="wb-starter-tile">
                <strong>探索知识星图</strong>
                <span>先看跨领域知识脉络与先修关系</span>
              </a>
              <a href="/routes" className="wb-starter-tile">
                <strong>定制学习路线</strong>
                <span>把目标、课程和自己的笔记编成路线</span>
              </a>
            </div>
          </section>
        )}

        <div className="wb-columns">
          <section className="wb-panel" aria-label="我的路线">
            <div className="wb-panel-head">
              <h2>我的路线</h2>
              <a href="/routes" className="wb-panel-link">
                {routes.length > 0 ? "全部路线 →" : "新建路线 →"}
              </a>
            </div>
            {routes.length > 0 ? (
              <div className="wb-item-list">
                {routes.map((route) => (
                  <a key={route.id} href={route.href} className="wb-list-row">
                    <div className="wb-row-copy">
                      <strong>{route.title}</strong>
                      <span>{route.subtitle}</span>
                    </div>
                    <span className="wb-row-tag">{route.statusLabel}</span>
                  </a>
                ))}
              </div>
            ) : (
              <div className="wb-empty-quiet">
                还没有保存的学习路线。选定一门课或创建自定义路线后，会出现在这里方便每天接续。
              </div>
            )}
          </section>

          <section className="wb-panel" aria-label="待复习与记忆线索">
            <div className="wb-panel-head">
              <h2>待复习与记忆线索</h2>
              <a href="/memory" className="wb-panel-link">
                管理记忆 →
              </a>
            </div>
            {clues.length > 0 ? (
              <div className="wb-item-list">
                {clues.map((clue) => (
                  <a key={clue.id} href={clue.href} className="wb-list-row">
                    <div className="wb-row-copy">
                      <strong>{clue.title}</strong>
                      <span>{clue.subtitle}</span>
                    </div>
                    <span
                      className={`wb-row-tag${clue.urgent ? " is-due" : ""}`}
                    >
                      {clue.tag}
                    </span>
                  </a>
                ))}
              </div>
            ) : (
              <div className="wb-empty-quiet">
                完成练习、整理笔记或记录卡点后，这里会按遗忘节奏提醒你回看，所有记录随时可修改或删除。
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
