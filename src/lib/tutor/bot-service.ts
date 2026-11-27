import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool } from "../db";
import { ProfileError } from "../errors";
import { loadLearningContent, publicContent } from "../learning/content";
import { readMemories } from "../memory/store";

export const botIntentSchema = z.enum([
  "explain",
  "hint",
  "review",
  "demonstrate",
]);
export type BotIntent = z.infer<typeof botIntentSchema>;

export const botIntentLabels: Record<BotIntent, string> = {
  explain: "解释这段",
  hint: "给个提示",
  review: "检查思路",
  demonstrate: "换个例子",
};

export const botRequestSchema = z
  .object({
    mode: z.enum(["reader", "workspace"]),
    unitId: z.string().trim().min(1).max(120),
    sessionId: z.string().uuid().optional(),
    stage: z
      .enum(["start", "understand", "practice", "transfer", "outcome"])
      .optional(),
    intent: botIntentSchema,
    question: z.string().trim().min(1).max(2000),
    quote: z.string().trim().max(2000).optional(),
    attachDraft: z.boolean().default(false),
    draftText: z.string().max(6000).optional(),
    codeText: z.string().max(6000).optional(),
    attachMemory: z.boolean().default(true),
    history: z
      .array(
        z
          .object({
            role: z.enum(["user", "assistant"]),
            text: z.string().max(2000),
          })
          .strict(),
      )
      .max(8)
      .default([]),
  })
  .strict();

export type BotRequest = z.infer<typeof botRequestSchema>;

const modelReplySchema = z.object({
  reply: z.string().trim().min(1).max(6000),
  cites: z.array(z.string().trim().min(1).max(120)).max(5).default([]),
  memoryHint: z.string().trim().max(400).optional(),
});

export type BotResponse = {
  reply: string;
  cites: string[];
  memoryHint: string;
  model: string;
  helpRecorded: boolean;
  contextSummary: string[];
};

export type BotProviderConfig = {
  baseUrl: string;
  model: string;
  apiKey: string;
};

export function resolveBotConfig(): BotProviderConfig | null {
  const apiKey = process.env.LEARNING_TUTOR_API_KEY?.trim() || "";
  if (!apiKey || /\s/.test(apiKey)) return null;
  const rawBase =
    process.env.LEARNING_TUTOR_BASE_URL?.trim() ||
    "https://api.deepseek.com/v1";
  const baseUrl = rawBase.replace(/\/+$/, "");
  const model = process.env.LEARNING_TUTOR_MODEL?.trim() || "deepseek-flash";
  return { baseUrl, model, apiKey };
}

export function isIsolatedTutorEnv(): boolean {
  const url = process.env.DATABASE_URL;
  if (process.env.LEARNING_E2E === "1") return true;
  if (!url) return false;
  try {
    return /^learning_(test|e2e|restore)_/.test(new URL(url).pathname.slice(1));
  } catch {
    return false;
  }
}

export function extractLessonSections(markdown: string) {
  return markdown
    .split(/(?=^## )/m)
    .map((chunk, idx) => {
      const lines = chunk.trim().split("\n");
      const rawHeading = lines[0]?.replace(/^#+\s*/, "").trim() || `第 ${idx + 1} 节`;
      return {
        index: idx + 1,
        title: rawHeading,
        body: chunk.trim().slice(0, 1400),
      };
    })
    .filter((s) => s.body.length > 0)
    .slice(0, 8);
}

function buildSystemPrompt(mode: "reader" | "workspace", intent: BotIntent) {
  const modeRule =
    mode === "workspace" && (intent === "hint" || intent === "review")
      ? "当前处于【练习工作区 · 防剧透苏格拉底模式】：绝不直接代写完整标准答案或完整可执行代码；请先肯定学习者思路中合理的部分，指出 1–2 处关键反例或遗漏点，并用 1 个具体引导问题促使其自己动手修正。"
      : mode === "workspace"
        ? "当前处于【练习工作区】：可清晰解释概念与举例，但涉及当前作业题的最终答案时仍以启发为主，不替学习者直接完成作答。"
        : "当前处于【课程阅读伴学模式】：请用通俗、具体、接地气的中文讲透概念，多用反例对照或实际业务场景，不要堆砌空泛套话。";

  return [
    "你是「学习中心」的侧边学习助教「小星」。",
    modeRule,
    "严格遵守以下事实约束：",
    "1. 只依据下方提供的本节讲解、任务说明和学习者主动附上的草稿作答，不得编造未提供的出处或虚构课程章节。",
    "2. 严禁宣称学习者已经「完全掌握」或给出能力认证分数。",
    "3. 回答要简洁清晰，善用分段或编号（通常 120–320 字）。",
    '4. 必须严格输出合法 JSON 对象，字段如下：{"reply":"你的中文回复正文","cites":["出处：章节名或任务名"],"memoryHint":"可选：一句话总结最值得记住的要点或易错卡点"}。',
  ].join("\n");
}

function parseJsonReply(raw: string): z.infer<typeof modelReplySchema> {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const parsed = JSON.parse(cleaned);
  return modelReplySchema.parse(parsed);
}

async function callOpenAiCompat(
  config: BotProviderConfig,
  chatMessages: { role: "system" | "user" | "assistant"; content: string }[],
  requestFetch: typeof fetch = fetch,
) {
  const endpoint = config.baseUrl.endsWith("/chat/completions")
    ? config.baseUrl
    : `${config.baseUrl}/chat/completions`;
  const response = await requestFetch(endpoint, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(45000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages: chatMessages,
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 1400,
      stream: false,
    }),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new ProfileError(
      502,
      "TUTOR_UPSTREAM_ERROR",
      `辅导模型暂时响应异常（HTTP ${response.status}），你的问题已保留，请稍后重试。`,
    );
  }
  const reader = response.body?.getReader();
  if (!reader) {
    throw new ProfileError(
      502,
      "TUTOR_EMPTY_BODY",
      "辅导模型未返回正文，请稍后重试。",
    );
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 131072) {
        await reader.cancel();
        throw new ProfileError(
          502,
          "TUTOR_BODY_TOO_LARGE",
          "模型返回内容超出安全上限，已中止显示。",
        );
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  let payload: {
    model?: string;
    choices?: { message?: { content?: string } }[];
  };
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ProfileError(
      502,
      "TUTOR_INVALID_JSON",
      "模型返回格式异常，请稍后重试。",
    );
  }
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ProfileError(
      502,
      "TUTOR_EMPTY_CONTENT",
      "模型返回了空白内容，请换个问法重试。",
    );
  }
  try {
    const structured = parseJsonReply(content);
    return {
      ...structured,
      model: String(payload.model || config.model),
    };
  } catch {
    // Graceful fallback if provider returned plain Chinese prose without JSON wrapper
    return {
      reply: content.trim().slice(0, 4000),
      cites: [],
      memoryHint: "",
      model: String(payload.model || config.model),
    };
  }
}

async function recordWorkspaceHelpIfNeeded(
  userId: string,
  sessionId: string,
  intent: BotIntent,
  question: string,
): Promise<boolean> {
  if (intent !== "hint" && intent !== "review") return false;
  const own = await pool.query(
    "SELECT id, archived FROM learning_sessions WHERE user_id=$1 AND id=$2",
    [userId, sessionId],
  );
  if (!own.rowCount) {
    throw new ProfileError(404, "SESSION_NOT_FOUND", "未找到对应的学习记录。");
  }
  if (own.rows[0].archived) return false;
  const helpId = `tutor-bot-${intent}`;
  const existing = await pool.query(
    "SELECT id FROM learning_help WHERE user_id=$1 AND session_id=$2 AND help_id=$3",
    [userId, sessionId, helpId],
  );
  if (!existing.rowCount) {
    await pool.query(
      "INSERT INTO learning_help(user_id,session_id,id,help_id,kind,content) VALUES($1,$2,$3,$4,'hint',$5)",
      [
        userId,
        sessionId,
        randomUUID(),
        helpId,
        `通过侧边小星助教发起「${botIntentLabels[intent]}」：${question.slice(0, 300)}`,
      ],
    );
  }
  return true;
}

function buildIsolatedReply(
  req: BotRequest,
  unitTitle: string,
  sections: { title: string; body: string }[],
  helpRecorded: boolean,
  contextSummary: string[],
): BotResponse {
  const firstSec = sections[0]?.title || unitTitle;
  const quotePrefix = req.quote
    ? `围绕你引用的「${req.quote.slice(0, 60)}」：\n\n`
    : "";
  const reply =
    req.mode === "workspace" && (req.intent === "hint" || req.intent === "review")
      ? `${quotePrefix}我先不直接给出完整答案，给你两条排查线索：\n1. 对照「${firstSec}」核对前提边界，是否存在靠调单一阈值拦不住的反例？\n2. ${req.attachDraft && req.draftText ? "结合你附上的草稿，试着写明需要补充哪项硬约束条件。" : "如果希望我帮你检查具体思路，可以勾选顶部「附上当前草稿」再问一次。"}\n\n想清楚后把你的判断写进练习区再验证。`
      : `${quotePrefix}结合本节《${unitTitle}》的「${firstSec}」来看，最关键的是先分清业务语义边界与表面统计特征：\n• 先确认对象口径与必要前提，避免把不同角色或不同粒度的记录混为一谈；\n• 再结合本节的反例场景检验结论在边界条件下是否仍然成立。\n\n你可以继续针对某一步追问，或点击「换个例子」。`;

  return {
    reply,
    cites: [`出处：${firstSec}`, `单元：《${unitTitle}》`],
    memoryHint: `${unitTitle}：区分表面统计特征与核心业务边界约束，并用反例核验。`,
    model: "isolated-test-tutor",
    helpRecorded,
    contextSummary,
  };
}

export async function runTutorBot(
  userId: string,
  raw: unknown,
  opts?: {
    fetchImpl?: typeof fetch;
    configOverride?: BotProviderConfig | null;
    forceLive?: boolean;
  },
): Promise<BotResponse> {
  const parsed = botRequestSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProfileError(
      400,
      "INVALID_TUTOR_BOT_INPUT",
      "提问内容格式不正确或超过长度限制。",
    );
  }
  const req = parsed.data;
  const snapshot = await loadLearningContent(req.unitId);
  const pub = publicContent(snapshot);
  const sections = extractLessonSections(snapshot.lesson);

  const contextSummary: string[] = [
    `本节讲解（${sections.length} 节）`,
  ];
  if (req.mode === "workspace") contextSummary.push("当前练习任务说明");
  if (req.quote) contextSummary.push("你划选的正文引文");

  // Optional memory context (only active memories matching topic/domain, never private notes body)
  let memorySnippet = "";
  if (req.attachMemory) {
    try {
      const mem = await readMemories(userId);
      const keywords = [pub.unit.title, pub.unit.domain]
        .join(" ")
        .toLowerCase();
      const matched = mem.records
        .filter(
          (r) =>
            r.lifecycle === "active" &&
            (r.category === "blocker" || r.category === "explanation") &&
            (keywords.includes(r.topic.toLowerCase().slice(0, 6)) ||
              r.topic.toLowerCase().includes(pub.unit.domain.toLowerCase())),
        )
        .slice(0, 3);
      if (matched.length > 0) {
        contextSummary.push(`相关学习记忆（${matched.length} 条）`);
        memorySnippet = matched
          .map((m) => `- [${m.category === "blocker" ? "历史卡点" : "有效讲法"}] ${m.body.slice(0, 220)}`)
          .join("\n");
      }
    } catch {
      // Non-fatal: continue without memory enrichment
    }
  }

  let draftBlock = "";
  if (req.attachDraft) {
    const parts: string[] = [];
    if (req.draftText?.trim()) parts.push(`【学习者当前草稿】\n${req.draftText.trim()}`);
    if (req.codeText?.trim()) parts.push(`【学习者当前代码】\n${req.codeText.trim()}`);
    if (parts.length > 0) {
      contextSummary.push("当前练习草稿/代码（主动附上）");
      draftBlock = parts.join("\n\n");
    }
  }

  // Record honest workspace help fact when asking for hint/review
  const helpRecorded =
    req.mode === "workspace" && req.sessionId
      ? await recordWorkspaceHelpIfNeeded(
          userId,
          req.sessionId,
          req.intent,
          req.question,
        )
      : false;

  if (!opts?.forceLive && isIsolatedTutorEnv()) {
    return buildIsolatedReply(
      req,
      pub.unit.title,
      sections,
      helpRecorded,
      contextSummary,
    );
  }

  const config =
    opts?.configOverride !== undefined
      ? opts.configOverride
      : resolveBotConfig();
  if (!config) {
    throw new ProfileError(
      503,
      "TUTOR_NOT_CONFIGURED",
      "当前环境尚未配置辅导模型凭证（LEARNING_TUTOR_API_KEY），你的问题已保留。",
    );
  }

  const lessonText = sections
    .map((s) => `### [${s.index}] ${s.title}\n${s.body}`)
    .join("\n\n")
    .slice(0, 9000);

  const taskText =
    req.mode === "workspace"
      ? `\n\n【当前练习任务】\n${pub.unit.activities[0]?.instructions || pub.assessment.baselinePrompt}`
      : "";

  const userContextBlock = [
    `【课程单元】${pub.unit.domain} · ${pub.unit.title}`,
    `【辅导意图】${botIntentLabels[req.intent]}`,
    `【本节讲解正文（仅供依据，不得越界编造）】\n${lessonText}${taskText}`,
    memorySnippet ? `【学习者历史记忆参考】\n${memorySnippet}` : "",
    req.quote ? `【学习者划选引文】\n「${req.quote}」` : "",
    draftBlock,
    `【学习者本次提问】\n${req.question}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const chatMessages: {
    role: "system" | "user" | "assistant";
    content: string;
  }[] = [
    { role: "system", content: buildSystemPrompt(req.mode, req.intent) },
    ...req.history.slice(-6).map((h) => ({
      role: h.role,
      content: h.text,
    })),
    { role: "user", content: userContextBlock },
  ];

  const modelOut = await callOpenAiCompat(
    config,
    chatMessages,
    opts?.fetchImpl ?? fetch,
  );

  return {
    reply: modelOut.reply,
    cites:
      modelOut.cites.length > 0
        ? modelOut.cites
        : [`出处：${sections[0]?.title || pub.unit.title}`],
    memoryHint:
      modelOut.memoryHint ||
      `${pub.unit.title}：${modelOut.reply.split(/[。\n]/)[0]?.slice(0, 120) || req.question.slice(0, 80)}`,
    model: modelOut.model,
    helpRecorded,
    contextSummary,
  };
}
