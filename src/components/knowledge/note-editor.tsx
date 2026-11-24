"use client";
import { useEffect, useRef } from "react";
import type { NodeData, DomainRecord } from "@/lib/knowledge/schema";
export function NoteEditor({
  value,
  domains,
  onChange,
}: {
  value: NodeData;
  domains: DomainRecord[];
  onChange: (value: NodeData) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    const sync = () => {
      const el = field.current;
      const cur = valueRef.current;
      if (el && el.value !== cur.note.body) {
        onChangeRef.current({ ...cur, note: { ...cur.note, body: el.value } });
      }
    };
    sync();
    const el = field.current;
    el?.addEventListener("input", sync);
    const t1 = setTimeout(sync, 50);
    const t2 = setTimeout(sync, 200);
    return () => {
      el?.removeEventListener("input", sync);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);
  function insert(before: string, placeholder: string, after = "") {
    const el = field.current;
    if (!el) return;
    const start = el.selectionStart,
      end = el.selectionEnd;
    const selected = value.note.body.slice(start, end) || placeholder;
    const body =
      value.note.body.slice(0, start) +
      before +
      selected +
      after +
      value.note.body.slice(end);
    onChange({ ...value, note: { ...value.note, body } });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(
        start + before.length,
        start + before.length + selected.length,
      );
    });
  }
  return (
    <div className="knowledge-editor">
      <div className="knowledge-editor-meta">
        <label>
          知识标题
          <input
            name="node-title"
            autoComplete="off"
            required
            maxLength={160}
            value={value.title}
            onChange={(e) => onChange({ ...value, title: e.target.value })}
          />
        </label>
        <label>
          所在领域
          <select
            name="node-domain"
            autoComplete="off"
            value={value.domainId}
            onChange={(e) => onChange({ ...value, domainId: e.target.value })}
          >
            {domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="knowledge-summary-field">
        一句自己的概述
        <textarea
          name="node-summary"
          autoComplete="off"
          rows={2}
          maxLength={1000}
          value={value.summary}
          onChange={(e) => onChange({ ...value, summary: e.target.value })}
        />
      </label>
      <div className="knowledge-writing">
        <div className="knowledge-toolbar" aria-label="笔记格式工具">
          <button type="button" onClick={() => insert("## ", "小标题")}>
            标题
          </button>
          <button type="button" onClick={() => insert("**", "重点", "**")}>
            粗体
          </button>
          <button type="button" onClick={() => insert("- ", "一个要点")}>
            列表
          </button>
          <button type="button" onClick={() => insert("> ", "引用原文")}>
            引用
          </button>
          <button
            type="button"
            onClick={() =>
              insert(
                "\n| 项目 | 说明 |\n| --- | --- |\n| ",
                "内容",
                " | 解释 |\n",
              )
            }
          >
            表格
          </button>
          <button
            type="button"
            onClick={() => insert("\n```text\n", "代码", "\n```\n")}
          >
            代码
          </button>
          <button type="button" onClick={() => insert("$$", "x^2", "$$")}>
            行内公式
          </button>
          <button
            type="button"
            onClick={() => insert("\n$$\n", "\\frac{a}{b}", "\n$$\n")}
          >
            独立公式
          </button>
        </div>
        <label htmlFor="note-body" className="knowledge-note-label">
          我的笔记<span>用自己的话，写下理解与疑问</span>
        </label>
        <textarea
          id="note-body"
          name="note-body"
          ref={field}
          spellCheck={false}
          autoComplete="off"
          maxLength={50000}
          value={value.note.body}
          onChange={(e) =>
            onChange({
              ...value,
              note: { ...value.note, body: e.target.value },
            })
          }
          placeholder="可以从一个问题开始：它是什么，为什么值得理解，还有哪里没想明白…"
        />
        <div className="knowledge-writing-foot">
          <span>Markdown 格式 · 公式用 TeX</span>
          <span>
            {value.note.body.length.toLocaleString("zh-CN")} / 50,000 字符
          </span>
        </div>
      </div>
      <details className="knowledge-format-help">
        <summary>格式与公式怎么写</summary>
        <p>
          用上面的按钮插入常用格式，在“阅读”中查看效果。行内公式写成{" "}
          <code>$$x^2$$</code>；独立公式在前后各放一行 <code>$$</code>
          。普通金额如 $100 会保留原样。公式出错时只标出该公式，原文仍可修改。
        </p>
        <p>
          表格、代码和原文链接可以保存；外部图片当前显示说明和原链接，不自动加载。
        </p>
      </details>
    </div>
  );
}
