"use client";
import { HomePortalCanvas } from "./home-portal-canvas";

export type LearningHomeProps = {
  domainCount: number;
  courseCount: number;
  lessonCount: number;
  conceptCount: number;
  inProgressCount: number;
};

/**
 * 消费者视角产品首页（D67 / M5-02）。
 * 严格遵循 copywriting、copy-editing、frontend-design 与 lenso-ui-design 联合规范：
 * - 全页采用统一浅色/深色清透画布（选项 A），彻底消除上下视觉割裂；
 * - 零内部工程术语，用普通学习者一眼懂的语言讲清三大核心卖点；
 * - 右侧嵌入实时 3D 星空渐进穿梭视窗直达全景三维知识星图；
 * - 底部留出干净克制的个性化推荐预留位，待推荐闭环方案确定后接入。
 */
export function LearningHome({
  domainCount,
  courseCount,
  lessonCount,
  conceptCount,
  inProgressCount,
}: LearningHomeProps) {
  return (
    <div className="study-main learning-home">
      <main className="home-wrap home-reveal" id="main" tabIndex={-1}>
        <section className="hero-editorial" aria-labelledby="home-hero-title">
          <div>
            <h1 id="home-hero-title">
              把看过的课，
              <br />
              真正变成手上的本事
            </h1>
            <p className="hero-sub">
              覆盖软件、数据、量化、投研与商业沟通的 {courseCount} 门系统课。每一节都配真实案例与动手练习，让你从“听懂了”走到“自己做得出来”。
            </p>

            <div className="hero-cta-row">
              <a href="/star-map" className="home-btn-primary">
                打开三维知识星图
              </a>
              <a href="/courses" className="home-btn-secondary">
                浏览 {domainCount} 个领域课程
              </a>
            </div>

            <dl className="hero-proof-strip" aria-label="全站学习规模">
              <div className="hero-proof-item">
                <dt>{domainCount} 个领域</dt>
                <dd>从编程、数据到投研与商业沟通</dd>
              </div>
              <div className="hero-proof-item">
                <dt>{courseCount} 门系统课</dt>
                <dd>{lessonCount} 篇案例精讲与网页动手实验</dd>
              </div>
              <div className="hero-proof-item">
                <dt>{conceptCount.toLocaleString("en-US")} 个知识点</dt>
                <dd>先修依赖清晰，笔记与课程双向关联</dd>
              </div>
            </dl>
          </div>

          <a
            href="/star-map"
            className="hero-portal-card"
            aria-label="进入全屏三维知识星图"
          >
            <div className="hero-portal-viewport">
              <HomePortalCanvas />
            </div>
            <div className="hero-portal-foot">
              <strong>三维知识星图实时预览</strong>
              <span>点击进入全屏探索</span>
            </div>
          </a>
        </section>

        <section className="selling-points" aria-label="核心特色">
          <div className="selling-points-grid">
            <article className="selling-item">
              <span className="selling-kicker">练得出来</span>
              <h2>学完就能动手验，告别“看懂了，一用就忘”</h2>
              <p>
                学数据库和量化，直接在网页里跑代码看结果；学商业沟通和公司估值，逐段拆解真实会谈与财报案例。做完立刻知道自己哪一步还没吃透。
              </p>
            </article>

            <article className="selling-item">
              <span className="selling-kicker">记得住卡点</span>
              <h2>记住你在哪卡壳，下次回来直接接着练</h2>
              <p>
                哪道题看过提示才做对、哪块内容隔了两周容易生疏，系统会替你记好。不用自己整理错题本，也不用每次从头翻找，所有记录随时能改、能删。
              </p>
            </article>

            <article className="selling-item">
              <span className="selling-kicker">连得成体系</span>
              <h2>把零散课程和笔记，连成一张全景知识星图</h2>
              <p>
                跨领域的知识不再散落在几十个收藏夹里。打开星图一眼看清“学这门课之前要先补什么”，自己写的笔记也能直接挂在对应课程旁边随时回查。
              </p>
            </article>
          </div>
        </section>

        <section
          className="rec-reserved"
          aria-label="个性化推荐预留区"
          data-testid="home-recommendation-slot"
        >
          <div>
            <h3>个性化推荐区（预留）</h3>
            <p>
              后续将结合你的学习目标、做题卡点和复习节奏，直接在这里推荐下一步最值得学的内容。
            </p>
          </div>
          <div className="rec-reserved-actions">
            {inProgressCount > 0 && (
              <a href="/learn" className="rec-reserved-link">
                继续未完成的 {inProgressCount} 项练习
              </a>
            )}
            <span className="rec-reserved-tag">待确定推荐方案后接入</span>
          </div>
        </section>
      </main>
    </div>
  );
}
