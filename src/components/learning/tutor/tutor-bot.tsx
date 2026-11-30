"use client";
import { useEffect, useRef, useState } from "react";
import type {
  BotActionLink,
  BotIntent,
  BotResponse,
} from "@/lib/tutor/bot-service";
import "./tutor-bot.css";

type BotMood = "idle" | "listening" | "thinking" | "eureka";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  quote?: string;
  cites?: string[];
  actions?: BotActionLink[];
  memoryHint?: string;
  helpRecorded?: boolean;
  thinking?: boolean;
  streaming?: boolean;
};

const INTENTS: { id: BotIntent; label: string }[] = [
  { id: "explain", label: "解释这段" },
  { id: "hint", label: "给个提示" },
  { id: "review", label: "检查思路" },
  { id: "demonstrate", label: "换个例子" },
];

const KNOWLEDGE_INTENTS: { id: BotIntent; label: string }[] = [
  { id: "explain", label: "梳理结构" },
  { id: "hint", label: "追问盲点" },
  { id: "review", label: "找反例漏洞" },
  { id: "demonstrate", label: "对照公共课" },
];

const PAGE_LABELS: Record<string, string> = {
  "/": "首页工作台",
  "/courses": "全部课程",
  "/star-map": "三维知识星图",
  "/knowledge": "我的知识",
  "/learn": "学习记录",
  "/routes": "我的路线",
  "/memory": "学习记忆",
  "/profile": "学习画像",
  "/updates": "知识更新",
  "/search": "全站搜索",
};

function labelForPath(pathname?: string): string {
  if (!pathname) return "全站工作台";
  if (PAGE_LABELS[pathname]) return PAGE_LABELS[pathname];
  for (const [prefix, label] of Object.entries(PAGE_LABELS)) {
    if (prefix !== "/" && pathname.startsWith(prefix)) return label;
  }
  return "全站工作台";
}

function RobotAvatar({
  mood = "idle",
  size = 38,
}: {
  mood?: BotMood;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <line
        x1={24}
        y1={7}
        x2={24}
        y2={13}
        stroke="#0f766e"
        strokeWidth={2.4}
        strokeLinecap="round"
      />
      <circle
        cx={24}
        cy={6}
        r={3}
        fill={mood === "thinking" ? "#fbbf24" : "#2dd4bf"}
      />
      {mood === "eureka" && <circle cx={38} cy={10} r={3.2} fill="#fbbf24" />}
      <rect x={7} y={12} width={34} height={28} rx={11} fill="#0f766e" />
      <rect
        x={7}
        y={12}
        width={34}
        height={28}
        rx={11}
        fill="none"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth={1}
      />
      <rect x={11.5} y={16.5} width={25} height={18.5} rx={7} fill="#0f172a" />
      {mood === "thinking" ? (
        <>
          <circle className="tbot-think-dot" cx={18} cy={25} r={2.2} fill="#5eead4" />
          <circle className="tbot-think-dot" cx={24} cy={25} r={2.2} fill="#5eead4" />
          <circle className="tbot-think-dot" cx={30} cy={25} r={2.2} fill="#5eead4" />
        </>
      ) : mood === "eureka" ? (
        <>
          <path
            d="M15.5 24 Q18.5 20.5 21.5 24"
            fill="none"
            stroke="#5eead4"
            strokeWidth={2.3}
            strokeLinecap="round"
          />
          <path
            d="M26.5 24 Q29.5 20.5 32.5 24"
            fill="none"
            stroke="#5eead4"
            strokeWidth={2.3}
            strokeLinecap="round"
          />
          <path
            d="M20.5 29 Q24 32 27.5 29"
            fill="none"
            stroke="#99f6e4"
            strokeWidth={2}
            strokeLinecap="round"
          />
        </>
      ) : mood === "listening" ? (
        <>
          <circle cx={19.5} cy={23.5} r={2.7} fill="#5eead4" />
          <circle cx={29.5} cy={23.5} r={2.7} fill="#5eead4" />
          <circle cx={24} cy={29.2} r={1.6} fill="#99f6e4" />
        </>
      ) : (
        <>
          <g className="tbot-eye-blink">
            <rect x={16.2} y={21.2} width={4.4} height={5.2} rx={2.2} fill="#5eead4" />
            <rect x={27.4} y={21.2} width={4.4} height={5.2} rx={2.2} fill="#5eead4" />
          </g>
          <path
            d="M20.5 29.2 Q24 31.8 27.5 29.2"
            fill="none"
            stroke="#99f6e4"
            strokeWidth={1.9}
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}

export function TutorBot({
  mode,
  unitId,
  nodeId,
  pathname,
  unitTitle,
  domainTitle,
  userId,
  sectionCount,
  sessionId,
  stage,
  draftText,
  codeText,
  noteBody,
  linkedCourseCount = 0,
  archived = false,
}: {
  mode: "reader" | "workspace" | "global" | "knowledge";
  unitId?: string;
  nodeId?: string;
  pathname?: string;
  unitTitle: string;
  domainTitle: string;
  userId: string;
  sectionCount: number;
  sessionId?: string;
  stage?: "start" | "understand" | "practice" | "transfer" | "outcome";
  draftText?: string;
  codeText?: string;
  noteBody?: string;
  linkedCourseCount?: number;
  archived?: boolean;
}) {
  const isGlobal = mode === "global";
  const isKnowledge = mode === "knowledge";
  const intentOptions = isKnowledge ? KNOWLEDGE_INTENTS : INTENTS;
  const storageKey = `tutor-bot-chat:${userId}:${mode}:${unitId || nodeId || "global"}`;
  const welcomeMsg: ChatMessage = {
    id: "welcome",
    role: "assistant",
    text:
      mode === "global"
        ? "你好！我是小星，平时安静待在右下角不打扰你。需要找某门课、问概念，或想去某个功能页时，直接告诉我就行。"
        : mode === "knowledge"
          ? `你好！我是小星，可以在《${unitTitle}》这篇笔记旁帮你梳理结构、追问盲点或找反例。默认严守隐私不读取正文全文；你可以划选句子提问，或勾选上方「授权本次发送当前笔记正文」。`
          : mode === "reader"
            ? `你好！我是小星，已经读完本节《${unitTitle}》了。可以直接在页面划选看不懂的句子问我，或者回车直接开聊。`
            : `你好！我是小星，正在陪你完成《${unitTitle}》的练习。默认防剧透只给思路线索；想让我检查你的作答时，点上方「上下文」勾选附上草稿即可。`,
    cites: isGlobal
      ? ["全站课程目录（不读私密笔记）"]
      : isKnowledge
        ? ["私人笔记元信息（默认不发全文）"]
        : [`本节讲解（${sectionCount} 节）`],
  };

  const [open, setOpen] = useState(false);
  const [ctxOpen, setCtxOpen] = useState(false);
  const [intent, setIntent] = useState<BotIntent>(
    mode === "workspace" ? "hint" : "explain",
  );
  const [mood, setMood] = useState<BotMood>("idle");
  const [attachDraft, setAttachDraft] = useState(false);
  const [attachNoteBody, setAttachNoteBody] = useState(false);
  const [attachMemory, setAttachMemory] = useState(!isGlobal);
  const [quote, setQuote] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMsg]);
  const [savedMarks, setSavedMarks] = useState<Record<string, boolean>>({});
  const [savingMark, setSavingMark] = useState<string | null>(null);
  const [selPopup, setSelPopup] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Restore session conversation
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed.filter((m) => !m.thinking && !m.streaming));
          return;
        }
      }
    } catch {}
    setMessages([welcomeMsg]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Persist conversation
  useEffect(() => {
    try {
      const clean = messages.filter((m) => !m.thinking && !m.streaming).slice(-20);
      sessionStorage.setItem(storageKey, JSON.stringify(clean));
    } catch {}
  }, [messages, storageKey]);

  // Auto scroll chat stream
  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open]);

  // Escape to minimize drawer cleanly
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setMood("idle");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Text selection listener inside reading/lesson areas (disabled in global mode)
  useEffect(() => {
    if (isGlobal) return;
    function onMouseUp() {
      const sel = window.getSelection();
      const text = sel ? sel.toString().trim() : "";
      if (text.length < 4 || text.length > 800 || !sel?.anchorNode) {
        setSelPopup(null);
        return;
      }
      const el =
        sel.anchorNode instanceof HTMLElement
          ? sel.anchorNode
          : sel.anchorNode.parentElement;
      if (
        !el?.closest(
          ".study-reading, .learn-lesson, .learn-task, .knowledge-prose",
        )
      ) {
        setSelPopup(null);
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect.width && !rect.height) {
        setSelPopup(null);
        return;
      }
      setSelPopup({
        text: text.slice(0, 240),
        x: Math.min(window.innerWidth - 110, Math.max(110, rect.left + rect.width / 2)),
        y: Math.max(54, rect.top - 8),
      });
    }
    document.addEventListener("mouseup", onMouseUp);
    return () => document.removeEventListener("mouseup", onMouseUp);
  }, [isGlobal]);

  async function sendMessage() {
    const question = input.trim();
    if (!question || busy) return;
    const currentQuote = quote;
    setQuote("");
    setInput("");
    setError("");
    setBusy(true);
    setMood("thinking");

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: question,
      quote: currentQuote || undefined,
    };
    const pendingId = `b-${Date.now()}`;
    const pendingMsg: ChatMessage = {
      id: pendingId,
      role: "assistant",
      text: "",
      thinking: true,
      streaming: true,
    };

    const historyForApi = messages
      .filter((m) => !m.thinking && !m.streaming && m.id !== "welcome")
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 1500) }));

    setMessages((prev) => [...prev, userMsg, pendingMsg]);

    try {
      const res = await fetch("/api/tutor/bot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Learning-User": userId,
        },
        body: JSON.stringify({
          mode,
          ...(unitId ? { unitId } : {}),
          ...(nodeId ? { nodeId } : {}),
          ...(pathname ? { pathname } : {}),
          sessionId,
          stage,
          intent,
          question,
          quote: currentQuote || undefined,
          attachDraft: mode === "workspace" ? attachDraft : false,
          draftText: mode === "workspace" && attachDraft ? draftText : undefined,
          codeText: mode === "workspace" && attachDraft ? codeText : undefined,
          attachNoteBody: isKnowledge ? attachNoteBody : false,
          noteDraftBody:
            isKnowledge && attachNoteBody
              ? (noteBody ?? "").slice(0, 12000)
              : undefined,
          attachMemory: isGlobal ? false : attachMemory,
          stream: true,
          history: historyForApi,
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        throw new Error(errJson.message || "小星暂时没有回复，请稍后重试。");
      }

      if (contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let eventName = "message";
        let accumulated = "";
        let finalized = false;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line) {
                eventName = "message";
                continue;
              }
              if (line.startsWith("event:")) {
                eventName = line.slice(6).trim();
                continue;
              }
              if (!line.startsWith("data:")) continue;
              const payload = JSON.parse(line.slice(5).trim()) as
                | { text?: string }
                | (BotResponse & { message?: string });

              if (eventName === "delta" && "text" in payload && payload.text) {
                accumulated += payload.text;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === pendingId
                      ? { ...m, thinking: false, streaming: true, text: accumulated }
                      : m,
                  ),
                );
              } else if (eventName === "done") {
                const doneRes = payload as BotResponse;
                finalized = true;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === pendingId
                      ? {
                          id: pendingId,
                          role: "assistant",
                          text: doneRes.reply || accumulated,
                          cites: doneRes.cites,
                          actions: doneRes.actions,
                          memoryHint: doneRes.memoryHint,
                          helpRecorded: doneRes.helpRecorded,
                          thinking: false,
                          streaming: false,
                        }
                      : m,
                  ),
                );
              } else if (eventName === "error") {
                throw new Error(
                  (payload as { message?: string }).message ||
                    "流式回复中断，你的问题已保留。",
                );
              }
            }
          }
        } finally {
          reader.releaseLock();
        }

        if (!finalized && accumulated.trim()) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingId
                ? { ...m, text: accumulated, thinking: false, streaming: false }
                : m,
            ),
          );
        } else if (!finalized) {
          throw new Error("小星未返回内容，请稍后重试。");
        }
        setMood("eureka");
        return;
      }

      // Fallback JSON path
      const json = (await res.json().catch(() => ({}))) as Partial<BotResponse> & {
        message?: string;
      };
      if (!json.reply) {
        throw new Error(json.message || "小星暂时没有回复，请稍后重试。");
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingId
            ? {
                id: pendingId,
                role: "assistant",
                text: json.reply!,
                cites: json.cites,
                actions: json.actions,
                memoryHint: json.memoryHint,
                helpRecorded: json.helpRecorded,
                thinking: false,
                streaming: false,
              }
            : m,
        ),
      );
      setMood("eureka");
    } catch (e) {
      setMessages((prev) => prev.filter((m) => m.id !== pendingId));
      setInput(question);
      if (currentQuote) setQuote(currentQuote);
      setError((e as Error).message || "请求失败，问题已为你保留。");
      setMood("idle");
    } finally {
      setBusy(false);
    }
  }

  async function saveToMemory(
    msg: ChatMessage,
    kind: "explanation" | "blocker",
  ) {
    const key = `${msg.id}-${kind}`;
    if (savedMarks[key] || savingMark) return;
    setSavingMark(key);
    setError("");
    const bodyText =
      msg.memoryHint?.trim() ||
      `${unitTitle}：${msg.text.replace(/\s+/g, " ").slice(0, 260)}`;
    try {
      const res = await fetch("/api/memory", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Learning-User": userId,
        },
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          operation: {
            type: "save",
            revision: 0,
            data: {
              id: crypto.randomUUID(),
              category: kind,
              topic: `${domainTitle} · ${unitTitle}`.slice(0, 120),
              body: bodyText,
              source: { type: "user_statement" },
              goal: { type: "none" },
              nature: "hypothesis",
              confirmation: "pending",
              lifecycle: "active",
            },
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || "写入学习记忆失败。");
      }
      setSavedMarks((prev) => ({ ...prev, [key]: true }));
    } catch (e) {
      setError((e as Error).message || "写入学习记忆失败。");
    } finally {
      setSavingMark(null);
    }
  }

  const moodLabel =
    mood === "thinking"
      ? isGlobal
        ? "小星正在为你查找站内入口…"
        : isKnowledge
          ? "小星正在结合授权笔记线索思考…"
          : "小星正在对照本节证据思考…"
      : mood === "listening"
        ? "正在看你的问题，回车即可发送…"
        : mood === "eureka"
          ? isGlobal
            ? "已整理好建议与直达入口"
            : "找到关键依据啦！点下方可存进学习记忆"
          : isGlobal
            ? "帮你找课、解释概念或带你去任何页面"
            : isKnowledge
              ? "私人笔记伴学 · 默认不读正文全文"
              : mode === "reader"
                ? "已读完本节讲解 · 随时可以问我"
                : "苏格拉底防剧透模式 · 帮你理清思路";

  const noteCharCount = (noteBody ?? "").trim().length;

  return (
    <>
      {selPopup && !isGlobal && (
        <button
          type="button"
          className="tbot-sel-pill"
          style={{ left: selPopup.x, top: selPopup.y }}
          data-testid="tbot-sel-ask-pill"
          onClick={() => {
            setQuote(selPopup.text);
            setSelPopup(null);
            setOpen(true);
            setIntent("explain");
            setMood("listening");
            setTimeout(() => inputRef.current?.focus(), 40);
          }}
        >
          问小星：解释这段
        </button>
      )}

      {!open && (
        <button
          type="button"
          className={`tbot-fab${isGlobal ? " is-quiet" : ""}`}
          data-testid="tutor-bot-fab"
          aria-label="打开小星 AI 辅导机器人"
          onClick={() => {
            setOpen(true);
            setTimeout(() => inputRef.current?.focus(), 40);
          }}
        >
          <RobotAvatar mood={mood} size={isGlobal ? 30 : 36} />
          <span className="tbot-fab-copy">
            <span className="tbot-fab-title">小星助教</span>
            {!isGlobal && (
              <span className="tbot-fab-sub">
                {isKnowledge
                  ? "笔记伴学 · 默认护隐私"
                  : mode === "reader"
                    ? "划词或随时提问"
                    : "思路线索 · 不剧透"}
              </span>
            )}
          </span>
          {messages.length > 1 && (
            <span className="tbot-unread">{messages.length - 1}</span>
          )}
        </button>
      )}

      {open && (
        <aside
          className="tbot-drawer"
          aria-label="小星 AI 辅导对话窗口"
          data-testid="tutor-bot-drawer"
        >
          <div className="tbot-header">
            <div className="tbot-id">
              <RobotAvatar mood={mood} size={36} />
              <div style={{ minWidth: 0 }}>
                <div className="tbot-name">
                  小星助教
                  <span className="tbot-pill">
                    {isGlobal
                      ? "随行助手"
                      : isKnowledge
                        ? "笔记伴学"
                        : mode === "reader"
                          ? "阅读伴学"
                          : "工作区私教"}
                  </span>
                </div>
                <div className="tbot-mood">{moodLabel}</div>
              </div>
            </div>
            <button
              type="button"
              className="tbot-icon-btn"
              aria-label="收起小星助教窗口"
              data-testid="tutor-bot-minimize"
              onClick={() => {
                setOpen(false);
                setMood("idle");
              }}
            >
              —
            </button>
          </div>

          <div className="tbot-ctx-bar">
            {isGlobal ? (
              <div className="tbot-global-ctx">
                <span>
                  当前：<strong>{labelForPath(pathname)}</strong> ·
                  默认不读私密笔记
                </span>
                <span className="tbot-stream-badge">流式</span>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="tbot-ctx-toggle"
                  aria-expanded={ctxOpen}
                  data-testid="tutor-bot-ctx-toggle"
                  onClick={() => setCtxOpen((v) => !v)}
                >
                  <span>
                    上下文：
                    <strong>
                      {isKnowledge
                        ? "当前笔记元信息"
                        : mode === "reader"
                          ? `本节讲解（${sectionCount} 节）`
                          : "本节任务与讲解"}
                    </strong>{" "}
                    ·{" "}
                    {isKnowledge
                      ? attachNoteBody
                        ? `已授权正文（${Math.min(noteCharCount, 4500)} 字）`
                        : "未发送私密正文"
                      : attachDraft && mode === "workspace"
                        ? "已附当前草稿"
                        : "未附个人草稿"}
                  </span>
                  <span>{ctxOpen ? "收起 ▴" : "展开核对 ▾"}</span>
                </button>
                {ctxOpen && (
                  <div className="tbot-ctx-panel" data-testid="tutor-bot-ctx-panel">
                    <div>
                      {isKnowledge
                        ? "以下范围会随提问发给模型（默认绝不发送私密笔记正文，除非你主动勾选下方授权）："
                        : "以下范围会随提问发给模型（绝不自动发送私人笔记正文）："}
                    </div>
                    <div className="tbot-ctx-chips">
                      {isKnowledge ? (
                        <>
                          <span className="tbot-ctx-chip">笔记标题与领域</span>
                          {linkedCourseCount > 0 && (
                            <span className="tbot-ctx-chip">
                              已关联公共课（{linkedCourseCount}）
                            </span>
                          )}
                          {attachNoteBody ? (
                            <span className="tbot-ctx-chip">
                              当前笔记正文（已授权 · {Math.min(noteCharCount, 4500)} 字）
                            </span>
                          ) : (
                            <span className="tbot-ctx-chip">未发送正文全文</span>
                          )}
                        </>
                      ) : (
                        <span className="tbot-ctx-chip">本节讲解正文</span>
                      )}
                      {mode === "workspace" && (
                        <span className="tbot-ctx-chip">练习任务说明</span>
                      )}
                      {quote && (
                        <span className="tbot-ctx-chip">划选正文引文</span>
                      )}
                      {attachMemory && (
                        <span className="tbot-ctx-chip">同主题学习记忆摘要</span>
                      )}
                      {mode === "workspace" && attachDraft && (
                        <span className="tbot-ctx-chip">当前练习草稿/代码</span>
                      )}
                    </div>
                    {isKnowledge && (
                      <label className="tbot-ctx-check">
                        <input
                          type="checkbox"
                          checked={attachNoteBody}
                          data-testid="tutor-bot-attach-note"
                          onChange={(e) => setAttachNoteBody(e.target.checked)}
                        />
                        授权本次发送当前笔记正文（共 {noteCharCount} 字，上限 4,500 字，默认关闭）
                      </label>
                    )}
                    {mode === "workspace" && (
                      <label className="tbot-ctx-check">
                        <input
                          type="checkbox"
                          checked={attachDraft}
                          data-testid="tutor-bot-attach-draft"
                          onChange={(e) => setAttachDraft(e.target.checked)}
                        />
                        附上我当前的练习草稿 / 代码（默认不发送）
                      </label>
                    )}
                    <label className="tbot-ctx-check">
                      <input
                        type="checkbox"
                        checked={attachMemory}
                        onChange={(e) => setAttachMemory(e.target.checked)}
                      />
                      带入本节关联的历史卡点与有效讲法偏好
                    </label>
                  </div>
                )}
              </>
            )}
          </div>

          {!isGlobal && (
            <div className="tbot-intent-bar" role="group" aria-label="辅导意图">
              {intentOptions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="tbot-intent-chip"
                  aria-pressed={intent === item.id}
                  data-tbot-intent={item.id}
                  onClick={() => setIntent(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          <div
            className="tbot-messages"
            ref={listRef}
            aria-live="polite"
            data-testid="tutor-bot-messages"
          >
            {messages.map((m) => (
              <div
                key={m.id}
                className={`tbot-msg ${m.role === "user" ? "is-user" : "is-bot"}`}
              >
                {m.role === "assistant" && (
                  <RobotAvatar
                    mood={m.thinking || m.streaming ? "thinking" : "eureka"}
                    size={28}
                  />
                )}
                <div className="tbot-bubble">
                  {m.quote && (
                    <div className="tbot-quote-in-msg">引用：「{m.quote}」</div>
                  )}
                  <div className="tbot-msg-text">
                    {m.thinking && !m.text
                      ? "小星正在思考…"
                      : m.text}
                    {m.streaming && !m.thinking && (
                      <span className="tbot-stream-cursor" aria-hidden="true" />
                    )}
                  </div>
                  {m.actions && m.actions.length > 0 && (
                    <div className="tbot-actions-list">
                      {m.actions.map((act) => (
                        <a
                          key={act.href}
                          href={act.href}
                          className="tbot-action-link"
                          data-testid="tbot-action-link"
                          onClick={() => setOpen(false)}
                        >
                          <span>
                            <strong>{act.label}</strong>
                            {act.sub && <small>{act.sub}</small>}
                          </span>
                          <span aria-hidden="true">→</span>
                        </a>
                      ))}
                    </div>
                  )}
                  {!isGlobal && m.cites && m.cites.length > 0 && (
                    <div className="tbot-cites">
                      {m.cites.map((c, idx) => (
                        <span key={idx} className="tbot-cite-tag">
                          📎 {c}
                        </span>
                      ))}
                    </div>
                  )}
                  {m.helpRecorded && (
                    <div className="tbot-help-note">
                      已诚实记入本次工作区帮助记录（区分借力完成与独立完成）。
                    </div>
                  )}
                  {!isGlobal &&
                    m.role === "assistant" &&
                    !m.thinking &&
                    !m.streaming &&
                    m.id !== "welcome" && (
                      <div className="tbot-msg-actions">
                        <button
                          type="button"
                          className={`tbot-mini-act ${
                            savedMarks[`${m.id}-explanation`] ? "is-done" : ""
                          }`}
                          disabled={
                            savedMarks[`${m.id}-explanation`] ||
                            savingMark !== null
                          }
                          data-testid="tbot-save-explanation"
                          onClick={() => saveToMemory(m, "explanation")}
                        >
                          {savedMarks[`${m.id}-explanation`]
                            ? "✓ 已存为有效讲法"
                            : "+ 存为有效讲法"}
                        </button>
                        <button
                          type="button"
                          className={`tbot-mini-act ${
                            savedMarks[`${m.id}-blocker`] ? "is-done" : ""
                          }`}
                          disabled={
                            savedMarks[`${m.id}-blocker`] ||
                            savingMark !== null
                          }
                          data-testid="tbot-save-blocker"
                          onClick={() => saveToMemory(m, "blocker")}
                        >
                          {savedMarks[`${m.id}-blocker`]
                            ? "✓ 已记入卡点记忆"
                            : "+ 记成卡点"}
                        </button>
                      </div>
                    )}
                </div>
              </div>
            ))}
          </div>

          {error && (
            <div className="tbot-error-bar" role="alert">
              {error}
            </div>
          )}

          {quote && !isGlobal && (
            <div className="tbot-quote-draft">
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                已引用：「{quote}」
              </span>
              <button
                type="button"
                aria-label="移除引用"
                onClick={() => setQuote("")}
              >
                ×
              </button>
            </div>
          )}

          <div className="tbot-composer">
            <div className="tbot-composer-box">
              <textarea
                ref={inputRef}
                rows={1}
                disabled={busy || archived}
                value={input}
                placeholder={
                  archived
                    ? "该学习记录已归档，恢复后可继续提问"
                    : isGlobal
                      ? "问问题、找课程，或说想去哪…（回车发送）"
                      : isKnowledge
                        ? "帮我梳理这篇笔记、找反例或追问盲点…（回车发送）"
                        : "问本节问题…（回车直接发送）"
                }
                aria-label="向小星助教提问"
                data-testid="tutor-bot-input"
                onChange={(e) => {
                  setInput(e.target.value);
                  if (!busy) setMood(e.target.value.trim() ? "listening" : "idle");
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
              />
              <button
                type="button"
                className="tbot-send-btn"
                disabled={busy || archived || !input.trim()}
                data-testid="tutor-bot-send"
                onClick={() => void sendMessage()}
              >
                {busy ? "思考中" : "发送"}
              </button>
            </div>
            <div className="tbot-composer-foot">
              <span>Enter 发送 · Esc 收起</span>
              <span>
                {isGlobal
                  ? "支持找课答疑与一键直达"
                  : isKnowledge
                    ? "默认不读私密正文 · 绝不自动改写你的笔记"
                    : mode === "workspace"
                      ? "提示会记入帮助记录（区分独立完成）"
                      : "阅读答疑不影响独立练习判定"}
              </span>
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
