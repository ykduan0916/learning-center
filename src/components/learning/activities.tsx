"use client";
import type {
  LearningDraft,
  LearningDetail,
  PublicContent,
} from "@/lib/learning/schema";
import { TextAnswer, formatTime } from "./shared";
import { LessonArticle } from "./lesson-article";
import { KnowledgeMarkdown } from "../knowledge/markdown";
export function Lesson({ source, unitId }: { source: string; unitId: string }) {
  return <LessonArticle source={source} unitId={unitId} />;
}
export function Evidence({
  rows,
  selected,
  onSelect,
}: {
  rows: NonNullable<PublicContent["caseData"]>["evidence"];
  selected?: string[];
  onSelect?: (id: string) => void;
}) {
  return (
    <div className="learn-evidence">
      {rows.map((row) => (
        <article key={row.id}>
          {onSelect ? (
            <label className="learn-check">
              <input
                type="checkbox"
                name="evidence"
                checked={selected?.includes(row.id) ?? false}
                onChange={() => onSelect(row.id)}
              />
              <strong>
                {row.id} · {row.kind}
              </strong>
            </label>
          ) : (
            <strong>
              {row.id} · {row.kind}
            </strong>
          )}
          <p>{row.text}</p>
          <small>{row.source}</small>
        </article>
      ))}
    </div>
  );
}
export function QuantPractice({
  content: c,
  draft: d,
  onChange,
  disabled,
  runDisabled,
  onRun,
  detail,
}: {
  content: PublicContent;
  draft: LearningDraft;
  onChange: (d: LearningDraft) => void;
  disabled: boolean;
  runDisabled: boolean;
  onRun: () => void;
  detail: LearningDetail;
}) {
  const rows = c.strategies
    .filter((r) => r.window === d.parameters.window)
    .map((r) => ({
      ...r,
      net:
        r.grossBps -
        r.tradedMultiple * (d.parameters.fee + d.parameters.slippage),
    }));
  const min = Math.min(0, ...rows.map((r) => r.net)),
    max = Math.max(1, ...rows.map((r) => r.grossBps)),
    scale = (x: number) => 100 + ((x - min) / (max - min)) * 370;
  const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
  return (
    <>
      <div className="learn-experiment">
        <div className="learn-plot">
          <h2>成本以后，还剩下多少？</h2>
          <p className="learn-muted">
            同一资金基准下，比较当前窗口的累计比率。
          </p>
          <svg
            viewBox="0 0 570 220"
            role="img"
            aria-label={rows
              .map((r) => `${r.strategy}毛结果${r.grossBps}，净结果${r.net}bps`)
              .join("；")}
          >
            <line
              x1={scale(0)}
              x2={scale(0)}
              y1="15"
              y2="205"
              stroke="#718da0"
            />
            {rows.flatMap((r, i) => [
              <g key={`${r.strategy}-gross`}>
                <text x="4" y={44 + i * 100}>
                  {r.strategy} 毛结果
                </text>
                <rect
                  x={scale(0)}
                  y={24 + i * 100}
                  width={scale(r.grossBps) - scale(0)}
                  height="26"
                  rx="3"
                  fill="#718697"
                />
                <text className="learn-chart-number" x="480" y={44 + i * 100}>
                  {number.format(r.grossBps)}
                </text>
              </g>,
              <g key={`${r.strategy}-net`}>
                <text x="4" y={86 + i * 100}>
                  {r.strategy} 净结果
                </text>
                <rect
                  x={Math.min(scale(0), scale(r.net))}
                  y={66 + i * 100}
                  width={Math.max(0.5, Math.abs(scale(r.net) - scale(0)))}
                  height="26"
                  rx="3"
                  fill="#b2d8df"
                />
                <text className="learn-chart-number" x="480" y={86 + i * 100}>
                  {number.format(r.net)}
                </text>
              </g>,
            ])}
          </svg>
          <p className="learn-muted">
            单位：bps / 资金。当前图为调参预览，尚不代表已保存计算。
          </p>
          <div
            className="learn-table"
            tabIndex={0}
            role="region"
            aria-label="计算预览表"
          >
            <table>
              <thead>
                <tr>
                  <th>方案</th>
                  <th>成交额 / 资金</th>
                  <th>成本（bps）</th>
                  <th>净结果（bps）</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.strategy}>
                    <th>{r.strategy}</th>
                    <td>{r.tradedMultiple} 倍</td>
                    <td>{number.format(r.grossBps - r.net)}</td>
                    <td>{number.format(r.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="learn-parameters">
          <label className="learn-field">
            研究窗口
            <select
              name="window"
              value={d.parameters.window}
              disabled={disabled}
              onChange={(e) =>
                onChange({
                  ...d,
                  parameters: {
                    ...d.parameters,
                    window: e.target.value as "training" | "validation",
                  },
                })
              }
            >
              <option value="training">训练窗口</option>
              <option value="validation">另一个窗口</option>
            </select>
          </label>
          <label className="learn-field">
            改变参数前，你预计谁领先？
            <select
              name="prediction"
              value={d.answers.prediction ?? ""}
              disabled={disabled}
              onChange={(e) =>
                onChange({
                  ...d,
                  answers: { ...d.answers, prediction: e.target.value },
                })
              }
            >
              <option value="">先保留未知</option>
              <option value="A">方案 A</option>
              <option value="B">方案 B</option>
              <option value="tie">可能持平</option>
            </select>
          </label>
          {(
            [
              ["fee", "费用"],
              ["slippage", "平均不利滑点"],
            ] as const
          ).map(([key, label]) => (
            <label className="learn-field" key={key} htmlFor={key}>
              <span>
                {label}（bps / 成交额）{" "}
                <strong>{number.format(d.parameters[key])}</strong>
              </span>
              <input
                id={key}
                name={key}
                type="range"
                min={0}
                max={12}
                step={0.5}
                value={d.parameters[key]}
                disabled={disabled}
                onChange={(e) =>
                  onChange({
                    ...d,
                    parameters: {
                      ...d.parameters,
                      [key]: Number(e.target.value),
                    },
                  })
                }
              />
            </label>
          ))}
          <p className="learn-muted">
            各0—12 bps，合计后按累计买卖成交额计算。固定教学模型。
          </p>
          <button
            type="button"
            className="learn-primary"
            disabled={disabled || runDisabled}
            onClick={onRun}
          >
            保存这次计算
          </button>
        </div>
      </div>
      {detail.runs.length > 0 && (
        <details className="learn-history">
          <summary>已保存 {detail.runs.length} 次计算</summary>
          <ul>
            {detail.runs.map((r) => (
              <li key={r.id}>
                <strong>{formatTime(r.createdAt)}</strong> · 费用{" "}
                {r.result.parameters.fee} / 滑点 {r.result.parameters.slippage}
                <p>
                  {r.result.rows
                    .map(
                      (row) =>
                        `${row.strategy}：${number.format(row.netBps)} bps`,
                    )
                    .join("；")}{" "}
                  · 服务器固定规则复算
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
export function TransferInputs({
  content: c,
  draft: d,
  onChange,
  disabled,
}: {
  content: PublicContent;
  draft: LearningDraft;
  onChange: (d: LearningDraft) => void;
  disabled: boolean;
}) {
  return (
    <>
      <h2>
        {c.unit.id === "quant-cost"
          ? "换一组数据，还能解释吗？"
          : (c.caseData?.variant.title ?? "换个情境，还能用吗？")}
      </h2>
      <div className="learn-task"><KnowledgeMarkdown source={c.assessment.transfer.prompt} /></div>
      {c.information.length > 0 && (
        <details>
          <summary>查看四条信息的可得时点</summary>
          <p className="learn-muted">合成时间；空值代表未知。</p>
          <div
            className="learn-table"
            role="region"
            aria-label="信息可得时点"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>片段</th>
                  <th>事件发生</th>
                  <th>公开可得</th>
                  <th>系统取得</th>
                  <th>决策</th>
                </tr>
              </thead>
              <tbody>
                {c.information.map((r) => (
                  <tr key={r.id}>
                    <th>{r.id}</th>
                    {[
                      "event_at",
                      "available_at",
                      "ingested_at",
                      "decision_at",
                    ].map((f) => (
                      <td key={f}>{r[f] || "未知"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {c.caseData && <Evidence rows={c.caseData.variant.evidence} />}
      <div className="learn-answers">
        {c.assessment.transfer.fields.map((f) =>
          f.type === "text" ? (
            <TextAnswer
              key={f.id}
              id={f.id}
              label={f.label}
              value={d.answers[f.id] ?? ""}
              disabled={disabled}
              onChange={(v) =>
                onChange({ ...d, answers: { ...d.answers, [f.id]: v } })
              }
            />
          ) : (
            <label className="learn-field" key={f.id} htmlFor={f.id}>
              <span>{f.label}</span>
              <input
                id={f.id}
                name={f.id}
                type="number"
                inputMode="decimal"
                step="any"
                value={d.answers[f.id] ?? ""}
                autoComplete="off"
                disabled={disabled}
                onChange={(e) =>
                  onChange({
                    ...d,
                    answers: { ...d.answers, [f.id]: e.target.value },
                  })
                }
              />
            </label>
          ),
        )}
      </div>
      <label className="learn-check">
        <input
          name="externalHelp"
          type="checkbox"
          checked={d.externalHelp}
          disabled={disabled}
          onChange={(e) => onChange({ ...d, externalHelp: e.target.checked })}
        />
        这次也用了页面之外的帮助
      </label>
    </>
  );
}
