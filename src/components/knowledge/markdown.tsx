"use client";
import {
  Children,
  isValidElement,
  memo,
  useEffect,
  useRef,
  useState,
} from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import katex from "katex";
import "katex/dist/katex.min.css";

export function Formula({
  source,
  display,
  copyable = true,
}: {
  source: string;
  display: boolean;
  copyable?: boolean;
}) {
  const [copied, setCopied] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  let output = "",
    error = "";
  try {
    if (source.length > 4000) throw Error("单个公式过长，请拆分后展示。");
    output = katex.renderToString(source, {
      displayMode: display,
      output: "htmlAndMathml",
      trust: false,
      throwOnError: true,
      maxExpand: 100,
      maxSize: 10,
      strict: "warn",
    });
  } catch (e) {
    error = e instanceof Error ? e.message : "公式无法渲染";
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setCopied("已复制");
    } catch {
      setCopied("复制失败，请在编辑中选择源码");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(""), 2500);
  }
  return (
    <span
      className={display ? "knowledge-math-block" : "knowledge-math-inline"}
    >
      {error ? (
        <span className="knowledge-math-error">
          <strong>公式待修正</strong>
          <code>{source}</code>
          <span>{error}</span>
        </span>
      ) : (
        <span
          className="knowledge-math-output"
          tabIndex={display ? 0 : undefined}
          role={display ? "region" : undefined}
          aria-label={display ? "公式，可横向滚动" : undefined}
          dangerouslySetInnerHTML={{ __html: output }}
        />
      )}
      {copyable && <button
        type="button"
        className="math-copy"
        onClick={() => void copy()}
        aria-label="复制公式源码"
        title="复制公式源码"
      >
        ⧉
      </button>}
      <span className="visually-hidden" role="status">
        {copied}
      </span>
    </span>
  );
}
const components: import("react-markdown").Components = {
  h1: ({ children }) => <h2>{children}</h2>,
  a: ({ href, children }) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
        <span className="visually-hidden">（在新标签页打开）</span>
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ alt, src }) => (
    <span className="knowledge-image-placeholder">
      图片：{alt || "未填写说明"}
      {typeof src === "string" && src && (
        <a href={src} target="_blank" rel="noopener noreferrer">
          打开原链接<span className="visually-hidden">（新标签页）</span>
        </a>
      )}
    </span>
  ),
  table: ({ children }) => (
    <div
      className="knowledge-table"
      tabIndex={0}
      role="region"
      aria-label="可横向滚动的表格"
    >
      <table>{children}</table>
    </div>
  ),
  pre: ({ children }) => {
    const child = Children.toArray(children)[0];
    const math =
      isValidElement<{ className?: string }>(child) &&
      child.props.className?.includes("math-display");
    return math ? (
      <div className="knowledge-formula-flow">{children}</div>
    ) : (
      <pre tabIndex={0} aria-label="代码">
        {children}
      </pre>
    );
  },
  code: ({ className, children }) =>
    className?.includes("math-inline") ||
    className?.includes("math-display") ? (
      <Formula
        source={String(children).replace(/\n$/, "")}
        display={className.includes("math-display")}
      />
    ) : (
      <code className={className}>{children}</code>
    ),
};
export const KnowledgeMarkdown = memo(function KnowledgeMarkdown({
  source,
}: {
  source: string;
}) {
  return (
    <div className="knowledge-prose">
      <Markdown
        remarkPlugins={[
          remarkGfm,
          [remarkMath, { singleDollarTextMath: false }],
        ]}
        components={components}
      >
        {source}
      </Markdown>
    </div>
  );
});

/** Compact questions and radio labels retain math without nested action buttons. */
export function KnowledgeInline({source}:{source:string}) {
  return <span className="knowledge-inline"><Markdown remarkPlugins={[remarkGfm,[remarkMath,{singleDollarTextMath:false}]]} allowedElements={["p","strong","em","code","br"]} unwrapDisallowed components={{p:({children})=><span>{children}</span>,code:({className,children})=>className?.includes("math-")?<Formula source={String(children).trim()} display={false} copyable={false}/>:<code>{children}</code>}}>{source}</Markdown></span>;
}
