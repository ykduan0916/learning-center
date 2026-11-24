"use client";
import { useState } from "react";
import type {
  CuratedLessonRewrite,
  CuratedVisualWidget,
} from "@/lib/learning/curated-rewrites";
import { KnowledgeMarkdown } from "../knowledge/markdown";

function VisualWidget({ kind }: { kind: CuratedVisualWidget }) {
  const [painted, setPainted] = useState(false);

  switch (kind) {
    case "sql-mini-tables":
      return (
        <div className="nl-mini-tables" aria-label="示例客户表与订单表">
          <div className="nl-table-card">
            <div className="nl-table-caption">customers（客户表 · 4 行）</div>
            <table className="nl-table">
              <thead>
                <tr>
                  <th>customer_id</th>
                  <th>city</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>c1</td>
                  <td>北京</td>
                </tr>
                <tr>
                  <td>c2</td>
                  <td>上海</td>
                </tr>
                <tr>
                  <td>c3</td>
                  <td>广州</td>
                </tr>
                <tr>
                  <td>c4</td>
                  <td>深圳</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="nl-table-card">
            <div className="nl-table-caption">orders（订单表 · 6 行）</div>
            <table className="nl-table">
              <thead>
                <tr>
                  <th>order_id</th>
                  <th>customer_id</th>
                  <th>status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>o1</td>
                  <td>c1</td>
                  <td>paid</td>
                </tr>
                <tr>
                  <td>o2</td>
                  <td>c1</td>
                  <td>cancelled</td>
                </tr>
                <tr>
                  <td>o3</td>
                  <td>c1</td>
                  <td>paid</td>
                </tr>
                <tr>
                  <td>o4</td>
                  <td>c2</td>
                  <td>paid</td>
                </tr>
                <tr>
                  <td>o5</td>
                  <td>c2</td>
                  <td>pending</td>
                </tr>
                <tr>
                  <td>o6</td>
                  <td>c3</td>
                  <td>cancelled</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      );

    case "sql-pipeline":
      return (
        <figure className="nl-figure" aria-label="左连接与 WHERE 筛选两道工序流水线图">
          <div className="nl-pipeline">
            <div className="nl-stage">
              <div className="nl-stage-head">
                ① 配对工序：<code>ON c.customer_id = o.customer_id</code>
              </div>
              <table className="nl-table">
                <tbody>
                  <tr>
                    <td>c1</td>
                    <td>o1</td>
                    <td>paid</td>
                  </tr>
                  <tr>
                    <td>c1</td>
                    <td>o2</td>
                    <td>cancelled</td>
                  </tr>
                  <tr>
                    <td>c1</td>
                    <td>o3</td>
                    <td>paid</td>
                  </tr>
                  <tr>
                    <td>c2</td>
                    <td>o4</td>
                    <td>paid</td>
                  </tr>
                  <tr>
                    <td>c2</td>
                    <td>o5</td>
                    <td>pending</td>
                  </tr>
                  <tr>
                    <td>c3</td>
                    <td>o6</td>
                    <td>cancelled</td>
                  </tr>
                  <tr className="nl-row-null">
                    <td>c4</td>
                    <td>NULL</td>
                    <td>NULL</td>
                  </tr>
                </tbody>
              </table>
              <p className="nl-stage-note">
                共 7 行。c4 没有订单，靠左连接留下一行空扩展行，订单列填 NULL。
              </p>
            </div>
            <div className="nl-pipeline-arrow" aria-hidden="true">
              →
            </div>
            <div className="nl-stage">
              <div className="nl-stage-head">
                ② 筛选工序：<code>WHERE o.status = &apos;paid&apos;</code>
              </div>
              <table className="nl-table">
                <tbody>
                  <tr>
                    <td>c1</td>
                    <td>o1</td>
                    <td>paid</td>
                  </tr>
                  <tr className="nl-row-cut">
                    <td>c1</td>
                    <td>o2</td>
                    <td>cancelled</td>
                  </tr>
                  <tr>
                    <td>c1</td>
                    <td>o3</td>
                    <td>paid</td>
                  </tr>
                  <tr>
                    <td>c2</td>
                    <td>o4</td>
                    <td>paid</td>
                  </tr>
                  <tr className="nl-row-cut">
                    <td>c2</td>
                    <td>o5</td>
                    <td>pending</td>
                  </tr>
                  <tr className="nl-row-cut">
                    <td>c3</td>
                    <td>o6</td>
                    <td>cancelled</td>
                  </tr>
                  <tr className="nl-row-cut nl-row-null">
                    <td>c4</td>
                    <td>NULL</td>
                    <td>NULL</td>
                  </tr>
                </tbody>
              </table>
              <p className="nl-stage-note">
                c3 唯一一行是 cancelled 被删；c4 的 status 是 NULL（结果非真），也被整行删掉！
              </p>
            </div>
          </div>
          <figcaption>
            图 1 · 左连接好不容易留下的零订单客户，被后面的 WHERE 又删掉了
          </figcaption>
        </figure>
      );

    case "sql-rule-card":
      return (
        <div className="nl-rule-grid" aria-label="外连接分组计数三条铁律">
          <div className="nl-rule-item">
            <strong>1. 谁做主表</strong>
            <p>「一位客户一行」→ 客户表在左，左连接订单表。</p>
          </div>
          <div className="nl-rule-item">
            <strong>2. 条件放哪</strong>
            <p>
              挑「能配哪些订单」放 <code>ON</code>；挑「留哪些客户」放{" "}
              <code>WHERE</code>。
            </p>
          </div>
          <div className="nl-rule-item">
            <strong>3. 计数数什么</strong>
            <p>
              数右表主键 <code>COUNT(o.order_id)</code>，绝不数{" "}
              <code>COUNT(*)</code>。
            </p>
          </div>
        </div>
      );

    case "sales-dialogue":
      return (
        <div className="nl-dialogue" aria-label="小林与晨湾烘焙门店经理的首访对话">
          <div className="nl-bubble is-them">
            <span className="nl-speaker">门店经理</span>
            <p>
              最头疼的是早高峰烤箱出问题。报修要在微信群里来回问设备编号，维修师傅过来又得再问一遍。
            </p>
          </div>
          <div className="nl-bubble is-us">
            <span className="nl-speaker">小林（销售）</span>
            <p>那用我们的系统，贴个二维码扫码报修，设备编号自动带上！</p>
          </div>
          <div className="nl-bubble is-them">
            <span className="nl-speaker">门店经理</span>
            <p>听着挺方便，你先发份资料和报价过来吧。</p>
          </div>
        </div>
      );

    case "sales-rolemap":
      return (
        <figure className="nl-figure" aria-label="晨湾烘焙四格最小角色地图">
          <div className="nl-rolemap">
            <div className="nl-rm-cell">
              <h4>① 被问题直接影响的人</h4>
              <p>
                <strong>门店经理（已见）</strong>：「报修要来回问设备编号」
              </p>
              <p>
                <strong>维修主管（未见）</strong>：「群里信息散，排班靠人记」
              </p>
            </div>
            <div className="nl-rm-cell">
              <h4>② 承担业务后果的人</h4>
              <p>
                <strong>运营总监（未见）</strong>：「总部每月问故障率，拿不出统一统计」
              </p>
            </div>
            <div className="nl-rm-cell">
              <h4>③ 掌握决策条件的人</h4>
              <p>
                <strong>运营总监 / 采购？</strong>
                <span className="nl-tag-unknown">
                  未知：预算谁批、立项要什么证据还不知道
                </span>
              </p>
            </div>
            <div className="nl-rm-cell">
              <h4>④ 客户外部受影响的人</h4>
              <p>
                <strong>门店常客</strong>：大众点评反馈「早高峰出炉时间延后」
              </p>
            </div>
          </div>
          <figcaption>
            图 1 · 晨湾烘焙的角色地图：小林首访只见到了左上角一格，就急着发了报价
          </figcaption>
        </figure>
      );

    case "sales-ladder":
      return (
        <figure className="nl-figure" aria-label="3Ls 三层业务处境阶梯">
          <div className="nl-ladder">
            <div className="nl-rung">
              <span className="nl-rung-lv">L1 表层症状</span>
              <p>报修缺设备编号，信息散在聊天群里，维修排班靠人脑记</p>
            </div>
            <div className="nl-rung">
              <span className="nl-rung-lv">L2 业务后果</span>
              <p>拿不出跨店统一故障率与停机时长，维保预算与备件采购无法向总部论证</p>
            </div>
            <div className="nl-rung">
              <span className="nl-rung-lv">L3 落到人身上</span>
              <p>门店经理早高峰被顾客催单，维修师傅每天花一小时重复核对型号</p>
            </div>
          </div>
          <figcaption>
            图 2 · 同一件事的 3Ls 三层结构：每一层只写有客户原话或事实支撑的内容
          </figcaption>
        </figure>
      );

    case "sales-qa-swap":
      return (
        <div className="nl-qa-swap" aria-label="封闭推销问法与开放处境问法对照">
          <div className="nl-qa-pair">
            <div className="nl-qa-bad">
              <span>封闭臆断问法</span>
              <p>「你们是不是预算比较紧张？」</p>
            </div>
            <div className="nl-qa-good">
              <span>开放核实决策条件</span>
              <p>「这类维保改进如果要进月度评审，一般需要准备哪些数据，由谁来审？」</p>
            </div>
          </div>
          <div className="nl-qa-pair">
            <div className="nl-qa-bad">
              <span>直接抛功能方案</span>
              <p>「那直接用我们的扫码报修模块吧。」</p>
            </div>
            <div className="nl-qa-good">
              <span>顺着 L1 往上追 L2</span>
              <p>「报修慢的时候，除了门店着急，总部运营会看到什么报表或考核影响？」</p>
            </div>
          </div>
        </div>
      );

    case "reading-paint-notice":
      return (
        <div className="nl-paint-box" data-testid="reading-paint-widget">
          <blockquote
            className={`nl-notice-quote${painted ? " is-painted" : ""}`}
          >
            <p className="nl-notice-by">青岚社区学习中心 · 公告摘录</p>
            <p>
              <span className="nl-sent" data-sent-kind="F">
                本中心从 3 月 1 日起把晚间开放从 18:00 延长到 21:00。
              </span>
              <span className="nl-sent" data-sent-kind="F">
                三个月内，晚间到馆人次从每月 320 增至 480，
              </span>
              <span className="nl-sent" data-sent-kind="I">
                说明延长开放满足了居民学习需求。
              </span>
              <span className="nl-sent" data-sent-kind="V">
                既然居民需要，中心就应当长期延长开放，并把周末也纳入。
              </span>
            </p>
          </blockquote>
          <div className="nl-paint-controls">
            <button
              type="button"
              className="ll-btn-secondary"
              aria-pressed={painted}
              onClick={() => setPainted((v) => !v)}
              data-testid="reading-paint-btn"
            >
              {painted ? "取消公告上色" : "给公告上色（区分事实 / 解释 / 价值判断）"}
            </button>
            <div className="nl-paint-legend" aria-label="句子性质图例">
              <span className="nl-chip is-f">F 可核查事实（查考勤/台账可核实）</span>
              <span className="nl-chip is-i">I 解释推断（作者对原因的解读）</span>
              <span className="nl-chip is-v">V 价值判断 / 主张（「应当……」需评价标准）</span>
            </div>
          </div>
        </div>
      );

    case "reading-three-col":
      return (
        <div className="nl-rule-grid" aria-label="事实、解释与价值判断三种检验方式">
          <div className="nl-rule-item">
            <span className="nl-chip is-f">可核查事实（F）</span>
            <p>
              <strong>核心追问：查得到吗？</strong>{" "}
              对照原始台账与统计口径。注意「可核查」不等于「已经核实为真」。
            </p>
          </div>
          <div className="nl-rule-item">
            <span className="nl-chip is-i">解释推断（I）</span>
            <p>
              <strong>核心追问：还有别的竞争性原因吗？</strong>{" "}
              同一组事实往往可以被统计口径变化或外部环境解释。
            </p>
          </div>
          <div className="nl-rule-item">
            <span className="nl-chip is-v">价值判断（V）</span>
            <p>
              <strong>核心追问：凭什么评价标准？</strong>{" "}
              从「现状如此」到「应当行动」，必须亮出成本与收益的权衡标准。
            </p>
          </div>
        </div>
      );

    case "reading-argmap":
      return (
        <figure className="nl-figure" aria-label="公告论证骨架 SVG 图">
          <svg
            viewBox="0 0 640 320"
            className="nl-argmap-svg"
            role="img"
            aria-label="公告论证骨架：事实 P1 与 P2 联合支持解释 I，解释 I 与隐含评价标准联合支持主张 C1，而周末开放 C2 缺乏证据"
          >
            <rect x="20" y="16" width="185" height="54" rx="12" className="nl-svg-f" />
            <text x="112" y="39" textAnchor="middle" className="nl-svg-title">
              P1 延长开放至 21:00
            </text>
            <text x="112" y="57" textAnchor="middle" className="nl-svg-sub">
              可核查事实
            </text>

            <rect x="225" y="16" width="205" height="54" rx="12" className="nl-svg-f" />
            <text x="327" y="39" textAnchor="middle" className="nl-svg-title">
              P2 月人次 320 → 480
            </text>
            <text x="327" y="57" textAnchor="middle" className="nl-svg-sub">
              可核查事实（口径已变）
            </text>

            <line x1="112" y1="70" x2="205" y2="125" className="nl-svg-edge" />
            <line x1="327" y1="70" x2="235" y2="125" className="nl-svg-edge" />
            <text x="220" y="106" textAnchor="middle" className="nl-svg-plus">
              + 联合支持
            </text>

            <rect x="110" y="128" width="220" height="54" rx="12" className="nl-svg-i" />
            <text x="220" y="151" textAnchor="middle" className="nl-svg-title">
              I 居民学习需求被满足
            </text>
            <text x="220" y="169" textAnchor="middle" className="nl-svg-sub">
              解释（存在地铁/扫码竞争解释）
            </text>

            <rect
              x="380"
              y="122"
              width="240"
              height="66"
              rx="12"
              className="nl-svg-hidden"
            />
            <text x="500" y="145" textAnchor="middle" className="nl-svg-title">
              未说出的评价标准（隐含前提）
            </text>
            <text x="500" y="164" textAnchor="middle" className="nl-svg-sub">
              只要需求增加且收益大于晚班成本，
            </text>
            <text x="500" y="180" textAnchor="middle" className="nl-svg-sub">
              就应当长期延长开放
            </text>

            <line x1="220" y1="182" x2="285" y2="242" className="nl-svg-edge" />
            <line
              x1="500"
              y1="188"
              x2="345"
              y2="242"
              className="nl-svg-edge is-dashed"
            />

            <rect x="190" y="244" width="230" height="54" rx="12" className="nl-svg-v" />
            <text x="305" y="267" textAnchor="middle" className="nl-svg-title">
              C1 应当长期延长晚间开放
            </text>
            <text x="305" y="285" textAnchor="middle" className="nl-svg-sub">
              价值判断（主张）
            </text>

            <rect
              x="445"
              y="244"
              width="175"
              height="54"
              rx="12"
              className="nl-svg-missing"
            />
            <text x="532" y="267" textAnchor="middle" className="nl-svg-title">
              C2 周末也一并纳入
            </text>
            <text x="532" y="285" textAnchor="middle" className="nl-svg-sub">
              证据缺口（无周末数据）
            </text>
          </svg>
          <figcaption>
            图 1 · 论证骨架图：虚线框是作者没写出来的评价标准，右侧是缺乏证据支撑的范围扩张
          </figcaption>
        </figure>
      );

    case "reading-before-after":
      return (
        <div className="nl-qa-swap" aria-label="原公告结论与材料可支持结论对照">
          <div className="nl-qa-pair">
            <div className="nl-qa-bad">
              <span>原公告的膨胀结论</span>
              <p>「说明延长开放满足了居民学习需求，中心应当长期延长开放并把周末也纳入。」</p>
            </div>
            <div className="nl-qa-good">
              <span>材料实际能支持的审慎结论</span>
              <p>
                「延长开放期间登记到馆人次上升，但同期存在扫码口径变更与地铁通车；是否长期延长及纳入周末，需补齐同口径数据、周末试行记录与晚班成本评估。」
              </p>
            </div>
          </div>
        </div>
      );

    case "agent-watershed":
      return (
        <div className="nl-rule-grid" aria-label="增强调用、确定性工作流与自主循环三层对照">
          <div className="nl-rule-item">
            <strong>① 单步增强调用</strong>
            <p>程序固定输入输出，模型只做一次摘要、分类或结构化提取，不自己选下一步。</p>
          </div>
          <div className="nl-rule-item">
            <strong>② 确定性工作流（Workflow）</strong>
            <p>
              多步顺序、分支阈值与写操作门禁由<strong>预设代码锁死</strong>（如报销与退款风控）。
            </p>
          </div>
          <div className="nl-rule-item">
            <strong>③ 有限自主循环（Agent）</strong>
            <p>
              下一步查什么由模型按中间证据动态决定，但外层代码强制锁死<strong>停止条件</strong>与只读边界。
            </p>
          </div>
        </div>
      );

    case "quant-walkforward":
      return (
        <figure className="nl-figure" aria-label="时间序列滚动起点验证窗口图">
          <div className="nl-ladder">
            <div className="nl-rung">
              <span className="nl-rung-lv">窗口 1（原点 W4）</span>
              <p>训练集：[W1, W2, W3, W4] → 样本外预测检验：W5（绝不读取 W5 之后信息）</p>
            </div>
            <div className="nl-rung">
              <span className="nl-rung-lv">窗口 2（原点 W5）</span>
              <p>训练集：[W1, W2, W3, W4, W5] → 样本外预测检验：W6</p>
            </div>
            <div className="nl-rung">
              <span className="nl-rung-lv">窗口 3（原点 W6）</span>
              <p>训练集：[W1 .. W6] → 样本外预测检验：W7 · 汇总对比候选模型与朴素基线 RMSE</p>
            </div>
          </div>
          <figcaption>
            图 1 · 滚动起点验证（Walk-Forward）：每一期预测只用当时已公开的历史，杜绝未来信息泄漏
          </figcaption>
        </figure>
      );

    case "valuation-matrix":
      return (
        <figure className="nl-figure" aria-label="现金流归属与折现率配比矩阵">
          <table className="nl-table">
            <thead>
              <tr>
                <th>现金流口径</th>
                <th>归属对象</th>
                <th>是否已扣债务利息</th>
                <th>唯一匹配折现率</th>
                <th>折现直接产出</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>股利（Dividends）</strong>
                </td>
                <td>股东（Equity）</td>
                <td>已扣利息与留存</td>
                <td>股权成本 Ke</td>
                <td>股权价值（适用于分红稳定公司）</td>
              </tr>
              <tr>
                <td>
                  <strong>股东自由现金流（FCFE）</strong>
                </td>
                <td>股东（Equity）</td>
                <td>已扣税后利息与净还债</td>
                <td>股权成本 Ke</td>
                <td>股权价值（适用于杠杆稳定公司）</td>
              </tr>
              <tr>
                <td>
                  <strong>企业自由现金流（FCFF）</strong>
                </td>
                <td>全体出资人（股东+债权人）</td>
                <td>未扣利息（债主股东共有）</td>
                <td>加权平均资本成本 WACC</td>
                <td>企业价值 EV（减净债务得股权价值）</td>
              </tr>
            </tbody>
          </table>
          <figcaption>
            图 1 · 估值一致性铁律：分子是谁的现金流，分母就必须用谁的要求回报率
          </figcaption>
        </figure>
      );
  }
}

export function NarrativeLessonView({
  rewrite,
}: {
  rewrite: CuratedLessonRewrite;
}) {
  return (
    <div className="nl-container" data-testid="narrative-lesson-view">
      <div className="nl-banner">
        <span className="nl-shape-badge">课型：{rewrite.shapeLabel}</span>
        <p className="nl-lede">{rewrite.lede}</p>
      </div>
      {rewrite.chapters.map((chapter, index) => (
        <section
          key={chapter.id}
          className={`lesson-chapter${chapter.isTakeaway ? " nl-takeaway-chapter" : ""}`}
          aria-labelledby={chapter.id}
        >
          <h2 id={chapter.id} tabIndex={-1} data-num={index + 1}>
            {chapter.title}
          </h2>
          <KnowledgeMarkdown source={chapter.bodyMarkdown} />
          {chapter.visualWidget && <VisualWidget kind={chapter.visualWidget} />}
          {chapter.guesses &&
            chapter.guesses.map((g) => (
              <details
                key={g.id}
                className="nl-guess"
                data-testid={`lesson-guess-${g.id}`}
              >
                <summary>
                  <span className="nl-guess-tag">{g.tag}</span>
                  <span>{g.question}</span>
                </summary>
                <div className="nl-guess-body">
                  <KnowledgeMarkdown source={g.answerMarkdown} />
                </div>
              </details>
            ))}
        </section>
      ))}
    </div>
  );
}

export function NarrativeLessonContainer({
  rewrite,
  rawChildren,
}: {
  rewrite: CuratedLessonRewrite;
  rawChildren: React.ReactNode;
}) {
  const [mode, setMode] = useState<"narrative" | "raw">("narrative");
  return (
    <div className="nl-switch-root">
      <div className="nl-mode-bar" data-testid="narrative-mode-bar">
        <div className="ui-segmented" role="group" aria-label="讲解呈现方式">
          <button
            type="button"
            className={`ui-segmented-item${mode === "narrative" ? " is-active" : ""}`}
            aria-pressed={mode === "narrative"}
            onClick={() => setMode("narrative")}
          >
            精编讲法（{rewrite.shapeLabel}）
          </button>
          <button
            type="button"
            className={`ui-segmented-item${mode === "raw" ? " is-active" : ""}`}
            aria-pressed={mode === "raw"}
            onClick={() => setMode("raw")}
          >
            原始核对稿
          </button>
        </div>
        <span className="nl-mode-hint">
          {mode === "narrative"
            ? "当前为去模板化场景带学版（含先猜再看、图示与进阶补充）"
            : "当前为逐段绑定来源结构块的原始核对稿"}
        </span>
      </div>
      {mode === "narrative" ? (
        <NarrativeLessonView rewrite={rewrite} />
      ) : (
        rawChildren
      )}
    </div>
  );
}
