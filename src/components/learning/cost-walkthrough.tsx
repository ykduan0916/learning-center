"use client";
import { useState } from "react";

const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
/** Reading demonstration only: it never writes an attempt or learning evidence. */
export function CostWalkthrough() {
  const [slippage, setSlippage] = useState(6);
  const cost = 2 + slippage;
  const rows = [
    { name: "A", gross: 18, turnover: 120 },
    { name: "B", gross: 12, turnover: 30 },
  ].map((row) => ({
    ...row,
    expense: (row.turnover * cost) / 100,
    net: row.gross - (row.turnover * cost) / 100,
  }));
  return (
    <figure
      className="lesson-cost-example"
      aria-labelledby="cost-example-title"
    >
      <figcaption id="cost-example-title">
        动手看：成本怎样吃掉毛结果
      </figcaption>
      <p>
        沿用上面的合成案例，资金基准都是 100 万元。费用固定为 2
        bps，调整滑点，观察同一成本率对不同成交额的影响。
      </p>
      <label htmlFor="reading-slippage">
        平均不利滑点：{number.format(slippage)} bps
      </label>
      <input
        id="reading-slippage"
        type="range"
        min="0"
        max="10"
        step="0.5"
        value={slippage}
        onChange={(e) => setSlippage(Number(e.target.value))}
      />
      <div className="lesson-cost-presets">
        <button
          type="button"
          aria-pressed={slippage === 3}
          onClick={() => setSlippage(3)}
        >
          合计 5 bps
        </button>
        <button
          type="button"
          aria-pressed={slippage === 6}
          onClick={() => setSlippage(6)}
        >
          合计 8 bps
        </button>
      </div>
      <div className="lesson-cost-rows" aria-live="polite" aria-atomic="true">
        <p>
          当前合计成本：2 + {number.format(slippage)} = {number.format(cost)}{" "}
          bps
        </p>
        {rows.map((row) => (
          <div className="lesson-cost-row" key={row.name}>
            <strong>方案 {row.name}</strong>
            <div className="lesson-cost-track" aria-hidden="true">
              <span
                className="lesson-cost-net"
                style={{ width: `${(row.net / 18) * 100}%` }}
              />
              <span
                className="lesson-cost-expense"
                style={{ width: `${(row.expense / 18) * 100}%` }}
              />
            </div>
            <p>
              {row.gross} 万毛盈亏 − {number.format(row.expense)} 万成本 ={" "}
              <strong>{number.format(row.net)} 万净盈亏</strong>
            </p>
            <small>
              成交额 {row.turnover * 100} 万元 × {number.format(cost)} / 10000 ={" "}
              {number.format(row.expense)} 万元
            </small>
          </div>
        ))}
        <p className="lesson-cost-result">
          {Math.abs(rows[0].net - rows[1].net) < 1e-8
            ? "两者净结果相同。"
            : `在这个成本假设下，${rows[0].net > rows[1].net ? "A" : "B"} 的净结果较高。`}
          毛结果不变，比较结论仍会随成本改变。
        </p>
      </div>
      <p className="study-muted">
        青色为净盈亏，斜纹为成本。这里用于看懂例子；进入练习后再保存自己的参数和判断。
      </p>
    </figure>
  );
}
