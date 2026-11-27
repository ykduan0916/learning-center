"use client";
import { useEffect } from "react";
import type {
  CodeDraft,
  ExperimentDataset,
  ExperimentPayload,
  ExperimentOutput,
  ExperimentRecord,
} from "@/lib/experiment/schema";
import {
  initialCodeDraft,
  codeExamplesForUnit,
} from "@/lib/experiment/examples";
import { getUnitExperimentSpec } from "@/lib/experiment/datasets";
import { useExperiment } from "./use-experiment";
import { downloadJson } from "../knowledge/use-mutation";
import { formatTime } from "./shared";
export function CodeOutput({ output }: { output: ExperimentOutput }) {
  return (
    <div
      className="learn-code-output"
      tabIndex={0}
      role="region"
      aria-label="代码运行输出，宽表可横向滚动"
    >
      {output.kind === "text" ? (
        <pre>{output.text || "运行完成，没有文本输出。"}</pre>
      ) : (
        <table>
          <thead>
            <tr>
              {output.fields.map((field, i) => (
                <th key={i} scope="col">
                  {field}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {output.rows.map((row, i) => (
              <tr key={i}>
                {row.map((value, j) => (
                  <td key={j}>{value === null ? "NULL" : value}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
export function CodeHistory({
  records,
  linkedId,
}: {
  records: ExperimentRecord[];
  linkedId?: string;
}) {
  if (!records.length) return null;
  return (
    <section className="learn-code-history">
      <h3>已保存的代码运行</h3>
      <p className="learn-muted">
        浏览器运行记录；服务器未执行这些代码，不据此判定答案正确。
      </p>
      {[...records].reverse().map((record) => (
        <details
          key={record.id}
          id={`learning-code-${record.id}`}
          open={linkedId === record.id || undefined}
        >
          <summary>
            {record.report.language === "sql" ? "SQL" : "Python"} ·{" "}
            {formatTime(record.createdAt)} ·{" "}
            {
              {
                completed: "运行完成",
                failed: "运行失败",
                stopped: "已停止",
                timed_out: "已超时",
              }[record.report.status]
            }
          </summary>
          <p className="learn-muted">
            数据 {record.dataset.version} · {record.report.environmentId}
          </p>
          <small>记录编号：{record.id}</small>
          <pre
            className="learn-code-original"
            tabIndex={0}
            aria-label="当时运行的代码"
          >
            {record.report.code}
          </pre>
          {record.report.output && <CodeOutput output={record.report.output} />}
          <p>{record.report.message}</p>
          <small>
            数据摘要：{record.dataset.sha256}
            ；这是当时保存的记录，之后编辑代码不会覆盖它。
          </small>
        </details>
      ))}
    </section>
  );
}
export function CodeExperiment({
  unitId,
  userId,
  sessionId,
  runtimeOrigin,
  dataset,
  draft,
  disabled,
  saveDisabled,
  records,
  onChange,
  onSave,
}: {
  unitId?: string;
  userId: string;
  sessionId: string;
  runtimeOrigin: string;
  dataset: ExperimentDataset;
  draft: CodeDraft | undefined;
  disabled: boolean;
  saveDisabled: boolean;
  records: ExperimentRecord[];
  onChange: (d: CodeDraft) => void;
  onSave: (p: ExperimentPayload) => void;
}) {
  const examples = codeExamplesForUnit(unitId);
  const spec = unitId ? getUnitExperimentSpec(unitId) : null;
  const value = draft ?? initialCodeDraft(unitId),
    run = useExperiment({
      userId,
      sessionId,
      dataset,
      runtimeOrigin,
      disabled,
    });
  const saved = run.pending
    ? records.some((r) => r.executionId === run.pending?.executionId)
    : false;
  useEffect(() => {
    if (saved) run.markSaved();
  }, [saved]); // Saved record is the acknowledgement; retries cannot add a duplicate.
  return (
    <details className="learn-code-experiment">
      <summary>用代码再算一次（SQL / Python）</summary>
      <p>
        用同一份教学数据亲手计算。这里只提供小型预置数据；运行成功与保存到账号分别显示。
      </p>
      <p className="learn-muted">
        {spec
          ? `${spec.description}（SQL 表名：${spec.tableName}；Python 文件路径：/${spec.filename}）`
          : "示例使用训练窗口、合计成本6 bps。代码里的参数独立编辑，不会随上方滑块变化。"}
      </p>
      <div className="learn-code-toolbar">
        <label htmlFor="experiment-language">使用语言</label>
        <select
          id="experiment-language"
          name="experiment-language"
          value={value.language}
          disabled={disabled || run.busy}
          onChange={(e) =>
            onChange({
              ...value,
              language: e.target.value as CodeDraft["language"],
            })
          }
        >
          <option value="sql">SQL</option>
          <option value="python">Python</option>
        </select>
        <button
          type="button"
          disabled={disabled || run.busy}
          onClick={() => {
            if (
              value[value.language] !== examples[value.language] &&
              !confirm("载入示例会替换当前语言的代码，是否继续？")
            )
              return;
            onChange({
              ...value,
              [value.language]: examples[value.language],
            });
          }}
        >
          载入示例
        </button>
      </div>
      <label htmlFor="experiment-code">
        {value.language === "sql" ? "SQL" : "Python"}代码
      </label>
      <textarea
        id="experiment-code"
        name="experiment-code"
        className="learn-code-editor"
        spellCheck={false}
        autoComplete="off"
        wrap="off"
        maxLength={20000}
        value={value[value.language]}
        disabled={disabled}
        onChange={(e) =>
          onChange({ ...value, [value.language]: e.target.value })
        }
        aria-describedby="experiment-limits"
      />
      <div className="learn-code-actions">
        <button
          type="button"
          className="learn-primary"
          disabled={disabled || run.busy}
          onClick={() => {
            if (!draft) onChange(value);
            run.run(value.language, value[value.language]);
          }}
        >
          运行代码
        </button>
        <button type="button" disabled={!run.busy} onClick={run.stop}>
          停止运行
        </button>
        <span role="status" aria-live="polite">
          {run.phase}
        </span>
      </div>
      <p id="experiment-limits" className="learn-muted">
        代码稿随本条学习记录保存。计算最多5秒；表格100行、文本约60KB。长代码和宽表可横向滚动。Python仅标准库，SQL使用DuckDB方言；不支持联网安装，也无法保证浏览器硬内存上限。
      </p>
      {run.error && (
        <p className="learn-notice" role="alert">
          {run.error}
        </p>
      )}
      {run.pending && (
        <section className="learn-code-result">
          <h3>本次运行 · 尚未保存</h3>
          {run.pending.output && <CodeOutput output={run.pending.output} />}
          <p>{run.pending.message}</p>
          <p className="learn-muted">
            浏览器报告，不代表服务器验证正确。保存的是点击运行时的代码。
          </p>
          <div className="learn-code-actions">
            <button
              type="button"
              className="learn-primary"
              disabled={saveDisabled || disabled}
              onClick={() => onSave(run.pending!)}
            >
              保存这次运行
            </button>
            <button
              type="button"
              onClick={() =>
                downloadJson(
                  {
                    format: "learning-center/pending-code-run",
                    version: 1,
                    report: run.pending,
                  },
                  "pending-code-run.json",
                )
              }
            >
              下载未保存结果
            </button>
          </div>
          {saveDisabled && !disabled && (
            <small>请等待当前草稿保存完成，再保存运行结果。</small>
          )}
        </section>
      )}
      <CodeHistory records={records} />
    </details>
  );
}
