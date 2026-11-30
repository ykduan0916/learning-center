import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool } from "../db";
import { ProfileError } from "../errors";
import { loadLearningContent, publicContent } from "../learning/content";
import { readMemories } from "../memory/store";
import { readCatalog, readNode } from "../knowledge/store";
import { extractPublicLinksFromNode } from "../knowledge/public-links";
import { curriculum } from "../curriculum/catalog";
import { contentDomains } from "../content-pipeline/domains";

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

export const knowledgeIntentLabels: Record<BotIntent, string> = {
  explain: "梳理结构",
  hint: "追问盲点",
  review: "找反例漏洞",
  demonstrate: "对照公共课",
};

export const botRequestSchema = z
  .object({
    mode: z.enum(["reader", "workspace", "global", "knowledge"]),
    unitId: z.string().trim().min(1).max(120).optional(),
    nodeId: z.string().uuid().optional(),
    pathname: z.string().trim().max(200).optional(),
    sessionId: z.string().uuid().optional(),
    stage: z
      .enum(["start", "understand", "practice", "transfer", "outcome"])
      .optional(),
    intent: botIntentSchema.default("explain"),
    question: z.string().trim().min(1).max(2000),
    quote: z.string().trim().max(2000).optional(),
    attachDraft: z.boolean().default(false),
    draftText: z.string().max(6000).optional(),
    codeText: z.string().max(6000).optional(),
    attachNoteBody: z.boolean().default(false),
    noteDraftBody: z.string().max(12000).optional(),
    attachMemory: z.boolean().default(true),
    stream: z.boolean().optional(),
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
  .strict()
  .superRefine((val, ctx) => {
    if ((val.mode === "reader" || val.mode === "workspace") && !val.unitId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "课程与练习模式必须指定 unitId。",
        path: ["unitId"],
      });
    }
    if (val.mode === "knowledge" && !val.nodeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "私人笔记伴学模式必须指定有效的 nodeId。",
        path: ["nodeId"],
      });
    }
  });

export type BotRequest = z.infer<typeof botRequestSchema>;

const modelReplySchema = z.object({
  reply: z.string().trim().min(1).max(6000),
  cites: z.array(z.string().trim().min(1).max(120)).max(5).default([]),
  memoryHint: z.string().trim().max(400).optional(),
});

export type BotActionLink = {
  label: string;
  href: string;
  sub?: string;
};

export type BotResponse = {
  reply: string;
  cites: string[];
  memoryHint: string;
  model: string;
  helpRecorded: boolean;
  contextSummary: string[];
  actions?: BotActionLink[];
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
      const rawHeading =
        lines[0]?.replace(/^#+\s*/, "").trim() || `第 ${idx + 1} 节`;
      return {
        index: idx + 1,
        title: rawHeading,
        body: chunk.trim().slice(0, 1400),
      };
    })
    .filter((s) => s.body.length > 0)
    .slice(0, 8);
}

export function matchGlobalActions(
  question: string,
  pathname = "/",
): { actions: BotActionLink[]; matchedCatalogSummary: string } {
  const q = question.toLowerCase();
  const actions: BotActionLink[] = [];
  const seen = new Set<string>();
  const add = (item: BotActionLink) => {
    if (!item.href.startsWith("/") || seen.has(item.href)) return;
    seen.add(item.href);
    actions.push(item);
  };

  // Dynamic keyword matching against real curriculum catalog (zero hardcoded domain bias)
  const tokens = q
    .split(/[\s,，。？！?!、/·：:；;（）()「」""'']+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const domainTitleMap = new Map(contentDomains.map((d) => [d.id, d.title]));

  const scored = curriculum.courses
    .map((course) => {
      const domainTitle = domainTitleMap.get(course.domainId) ?? course.domainId;
      const hay = [
        course.title,
        domainTitle,
        course.topic,
        course.outcome,
        ...(course.keywords ?? []),
        ...course.lessons.map((l) => l.title),
      ]
        .join(" ")
        .toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += tok.length >= 3 ? 3 : 2;
      }
      if (q.includes(domainTitle.toLowerCase())) score += 5;
      if (q.includes(course.title.toLowerCase())) score += 6;
      return { course, domainTitle, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  for (const { course, domainTitle } of scored) {
    const firstLesson = course.lessons[0];
    if (firstLesson) {
      add({
        label: `进入课程：《${firstLesson.title}》`,
        href: `/learn/topics/${firstLesson.id}`,
        sub: `${domainTitle} · ${course.title}`,
      });
    }
  }

  // Page intent shortcuts
  if (/星图|全景|先修|脉络|关系/.test(q) && pathname !== "/star-map") {
    add({
      label: "打开三维知识星图",
      href: "/star-map",
      sub: "查看跨领域知识结构与先修关系",
    });
  }
  if (/记忆|卡点|复习|遗忘/.test(q) && pathname !== "/memory") {
    add({
      label: "打开学习记忆管理",
      href: "/memory",
      sub: "查看与管理卡点、有效讲法和复习线索",
    });
  }
  if (/路线|计划|规划|目标/.test(q) && pathname !== "/routes") {
    add({
      label: "打开自定义学习路线",
      href: "/routes",
      sub: "编排目标、课程与笔记路线",
    });
  }
  if (/笔记|我的知识|收藏/.test(q) && !pathname.startsWith("/knowledge")) {
    add({
      label: "前往「我的知识」",
      href: "/knowledge",
      sub: "管理个人笔记与跨课关联",
    });
  }
  if (/练习|记录|继续|上次/.test(q) && pathname !== "/learn") {
    add({
      label: "打开学习记录与练习",
      href: "/learn",
      sub: "查看进行中练习与历史作答",
    });
  }
  if (/更新|来源/.test(q) && pathname !== "/updates") {
    add({
      label: "查看知识来源更新",
      href: "/updates",
      sub: "公开来源检查与教材修订",
    });
  }

  if (actions.length === 0) {
    add({
      label: "浏览全部课程目录",
      href: "/courses",
      sub: "按领域筛选系统课程与互动实验",
    });
    if (pathname !== "/star-map") {
      add({
        label: "打开三维知识星图",
        href: "/star-map",
        sub: "探索跨领域知识脉络",
      });
    }
  }

  const matchedCatalogSummary =
    scored.length > 0
      ? scored
          .map(
            ({ course, domainTitle }) =>
              `- 课程《${course.title}》（领域：${domainTitle}），首节《${course.lessons[0]?.title ?? ""}》`,
          )
          .join("\n")
      : `当前全站共覆盖 ${new Set(curriculum.courses.map((c) => c.domainId)).size} 个领域、${curriculum.courses.length} 门课程，可引导至 /courses、/star-map、/routes、/learn、/memory、/knowledge、/updates 或 /search。`;

  return { actions: actions.slice(0, 3), matchedCatalogSummary };
}

function buildSystemPrompt(
  mode: "reader" | "workspace" | "global" | "knowledge",
  intent: BotIntent,
  streamingPlainText = false,
) {
  const modeRule =
    mode === "global"
      ? "当前处于【全站随行学习助手模式】：帮助学习者快速理解概念、按其真实需求定位站内课程或页面入口。绝不强行推销特定领域，也绝不声称读取过其私密笔记正文。"
      : mode === "knowledge"
        ? "当前处于【我的知识 · 私人笔记伴学模式】：只依据下方明确授权提供的笔记元信息、划选引文或已授权正文进行讨论，帮助学习者梳理结构、追问隐含假设、挑出边界反例或对照已关联公共课。若用户未授权发送笔记正文，绝不假装读过全文，而是礼貌提示可勾选「授权本次发送当前笔记正文」或划选关键句。"
        : mode === "workspace" && (intent === "hint" || intent === "review")
          ? "当前处于【练习工作区 · 防剧透苏格拉底模式】：绝不直接代写完整标准答案或完整可执行代码；请先肯定学习者思路中合理的部分，指出 1–2 处关键反例或遗漏点，并用 1 个具体引导问题促使其自己动手修正。"
          : mode === "workspace"
            ? "当前处于【练习工作区】：可清晰解释概念与举例，但涉及当前作业题的最终答案时仍以启发为主，不替学习者直接完成作答。"
            : "当前处于【课程阅读伴学模式】：请用通俗、具体、接地气的中文讲透概念，多用反例对照或实际业务场景，不要堆砌空泛套话。";

  const formatRule = streamingPlainText
    ? "4. 直接输出自然清晰的中文正文（不要输出 JSON、不要包裹 ``` 代码块外壳），系统会自动附加站内出处与跳转卡片。"
    : '4. 必须严格输出合法 JSON 对象，字段如下：{"reply":"你的中文回复正文","cites":["出处：章节名或任务名"],"memoryHint":"可选：一句话总结最值得记住的要点或易错卡点"}。';

  return [
    "你是「学习中心」的随行学习助教「小星」。",
    modeRule,
    "严格遵守以下事实约束：",
    "1. 只依据下方提供的真实上下文作答，不得编造不存在的课程章节、URL 或未提供的出处。",
    "2. 严禁宣称学习者已经「完全掌握」或给出能力认证分数。",
    "3. 回答简洁清晰，善用分段或编号（通常 100–280 字）。",
    formatRule,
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
      "模型返回格式无法解析，你的问题已保留。",
    );
  }
  const rawText = payload.choices?.[0]?.message?.content?.trim();
  if (!rawText) {
    throw new ProfileError(
      502,
      "TUTOR_EMPTY_ANSWER",
      "模型返回为空，请稍后重试。",
    );
  }
  try {
    const parsed = parseJsonReply(rawText);
    return {
      ...parsed,
      model: payload.model || config.model,
    };
  } catch {
    return {
      reply: rawText.slice(0, 4000),
      cites: [] as string[],
      memoryHint: undefined,
      model: payload.model || config.model,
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
  sections: { index: number; title: string }[],
  helpRecorded: boolean,
  contextSummary: string[],
  actions?: BotActionLink[],
): BotResponse {
  if (req.mode === "global") {
    const targetNames = (actions ?? []).map((a) => a.label).join("、");
    return {
      reply: `收到你的问题「${req.question.slice(0, 60)}」。我已结合全站目录帮你整理了最直接的入口（${targetNames || "课程目录与知识星图"}），点下方卡片可直接前往；也可以继续告诉我你想学什么。`,
      cites: ["全站课程目录与学习导航"],
      memoryHint: "",
      model: "isolated-test-tutor",
      helpRecorded: false,
      contextSummary,
      actions,
    };
  }

  if (req.mode === "knowledge") {
    const quotePrefix = req.quote
      ? `针对你划选的笔记片段「${req.quote.slice(0, 48)}${req.quote.length > 48 ? "…" : ""}」，`
      : "";
    const bodyNotice = req.attachNoteBody
      ? "已结合你本次显式授权的笔记正文做结构与反例体检："
      : "当前处于默认隐私保护态（未发送笔记全文，仅依据标题/摘要与引文）：";
    const intentLabel = knowledgeIntentLabels[req.intent];
    return {
      reply: `${quotePrefix}${bodyNotice}\n1. 围绕《${unitTitle}》的「${intentLabel}」，建议先写明核心结论依赖的前提条件与适用边界；\n2. 补 1 个反例检验该结论在何种边界下会失效，再与已关联的公共课程核对口径。\n${req.attachNoteBody ? "" : "\n若希望我直接通读全文帮你找漏洞，可勾选上方「授权本次发送当前笔记正文」。"}`.trim(),
      cites: [
        `我的笔记：《${unitTitle}》`,
        req.attachNoteBody ? "已授权笔记正文" : "仅元信息/选区（未发正文）",
      ],
      memoryHint: `${unitTitle}：记录核心结论时同步写清前提边界与失效反例。`,
      model: "isolated-test-tutor",
      helpRecorded: false,
      contextSummary,
      actions,
    };
  }

  const firstSec = sections[0]?.title || unitTitle;
  const quotePrefix = req.quote
    ? `针对你划选的「${req.quote.slice(0, 48)}${req.quote.length > 48 ? "…" : ""}」，`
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

type PreparedTutorTurn = {
  req: BotRequest;
  unitTitle: string;
  sections: { index: number; title: string; body: string }[];
  helpRecorded: boolean;
  contextSummary: string[];
  actions?: BotActionLink[];
  userContextBlock: string;
};

async function prepareTutorTurn(
  userId: string,
  raw: unknown,
): Promise<PreparedTutorTurn> {
  const parsed = botRequestSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProfileError(
      400,
      "INVALID_TUTOR_BOT_INPUT",
      "提问内容格式不正确或超过长度限制。",
    );
  }
  const req = parsed.data;

  if (req.mode === "global") {
    const pathname = req.pathname || "/";
    const { actions, matchedCatalogSummary } = matchGlobalActions(
      req.question,
      pathname,
    );
    const contextSummary = [
      `当前页面（${pathname}）`,
      "全站公开课程目录（不读私密笔记）",
    ];
    const userContextBlock = [
      `【当前所在页面】${pathname}`,
      `【站内匹配到的真实课程与入口参考】\n${matchedCatalogSummary}`,
      `【学习者提问】\n${req.question}`,
    ].join("\n\n");
    return {
      req,
      unitTitle: "全站导览",
      sections: [],
      helpRecorded: false,
      contextSummary,
      actions,
      userContextBlock,
    };
  }

  if (req.mode === "knowledge") {
    const node = await readNode(userId, req.nodeId!);
    const catalog = await readCatalog(userId).catch(() => null);
    const domainTitle =
      catalog?.domains.find((d) => d.id === node.domainId)?.title || "我的知识";
    const publicLinks = extractPublicLinksFromNode({
      originLessonId: node.originLessonId,
      sources: node.sources,
    });
    const noteTitle = node.title.trim() || "未命名笔记";

    const contextSummary: string[] = [
      `笔记标题与领域（${domainTitle} · 《${noteTitle}》）`,
    ];
    if (node.summary?.trim()) contextSummary.push("笔记摘要");
    if (publicLinks.length > 0) {
      contextSummary.push(`已关联公共课（${publicLinks.length} 项）`);
    }
    if (req.quote) contextSummary.push("你划选的笔记片段");

    let noteBodyBlock = "";
    if (req.attachNoteBody) {
      const sourceText = (req.noteDraftBody ?? node.note.body ?? "").trim();
      if (sourceText) {
        const truncated = sourceText.length > 4500;
        const bodySlice = sourceText.slice(0, 4500);
        contextSummary.push(
          `当前笔记正文（已授权 · ${bodySlice.length} 字${truncated ? "，已截断" : ""}）`,
        );
        noteBodyBlock = `【学习者显式授权发送的私人笔记正文】\n${bodySlice}${truncated ? "\n…（后续内容因长度上限未发送）" : ""}`;
      } else {
        contextSummary.push("当前笔记正文为空");
      }
    } else {
      contextSummary.push("未发送私密笔记正文（默认隐私保护）");
    }

    let memorySnippet = "";
    if (req.attachMemory) {
      try {
        const mem = await readMemories(userId);
        const hay = `${noteTitle} ${domainTitle}`.toLowerCase();
        const matched = mem.records
          .filter(
            (r) =>
              r.lifecycle === "active" &&
              (r.category === "blocker" || r.category === "explanation") &&
              (hay.includes(r.topic.toLowerCase().slice(0, 6)) ||
                r.topic.toLowerCase().includes(domainTitle.toLowerCase())),
          )
          .slice(0, 3);
        if (matched.length > 0) {
          contextSummary.push(`相关学习记忆（${matched.length} 条）`);
          memorySnippet = matched
            .map(
              (m) =>
                `- [${m.category === "blocker" ? "历史卡点" : "有效讲法"}] ${m.body.slice(0, 220)}`,
            )
            .join("\n");
        }
      } catch {
        // Non-fatal
      }
    }

    const actions: BotActionLink[] = publicLinks
      .filter((l) => l.unitId)
      .slice(0, 2)
      .map((l) => ({
        label: `对照公共课：${l.unitTitle || l.courseTitle || l.unitId}`,
        href: `/learn/topics/${l.unitId}`,
        sub: l.roleLabel || l.courseTitle || "已关联课程单元",
      }));

    const linkedDesc =
      publicLinks.length > 0
        ? publicLinks
            .map(
              (l) =>
                `- ${l.courseTitle ? `${l.courseTitle} · ` : ""}${l.unitTitle || l.kpTitle || l.unitId}${l.roleLabel ? `（${l.roleLabel}）` : ""}`,
            )
            .join("\n")
        : "";

    const userContextBlock = [
      `【私人笔记元信息】领域：${domainTitle} · 标题：《${noteTitle}》`,
      node.summary?.trim() ? `【笔记摘要】\n${node.summary.trim()}` : "",
      linkedDesc ? `【该笔记已显式关联的公共课/知识点】\n${linkedDesc}` : "",
      `【伴学意图】${knowledgeIntentLabels[req.intent]}`,
      noteBodyBlock ||
        "【隐私边界说明】学习者未勾选发送笔记全文，请仅基于标题、摘要、关联公共课与划选引文作答，切勿编造或臆测正文细节。",
      memorySnippet ? `【学习者历史记忆参考】\n${memorySnippet}` : "",
      req.quote ? `【学习者划选片段】\n「${req.quote}」` : "",
      `【学习者本次提问】\n${req.question}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    return {
      req,
      unitTitle: noteTitle,
      sections: [{ index: 1, title: `我的笔记：《${noteTitle}》`, body: "" }],
      helpRecorded: false,
      contextSummary,
      actions: actions.length > 0 ? actions : undefined,
      userContextBlock,
    };
  }

  const snapshot = await loadLearningContent(req.unitId!);
  const pub = publicContent(snapshot);
  const sections = extractLessonSections(snapshot.lesson);

  const contextSummary: string[] = [`本节讲解（${sections.length} 节）`];
  if (req.mode === "workspace") contextSummary.push("当前练习任务说明");
  if (req.quote) contextSummary.push("你划选的正文引文");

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
          .map(
            (m) =>
              `- [${m.category === "blocker" ? "历史卡点" : "有效讲法"}] ${m.body.slice(0, 220)}`,
          )
          .join("\n");
      }
    } catch {
      // Non-fatal
    }
  }

  let draftBlock = "";
  if (req.attachDraft) {
    const parts: string[] = [];
    if (req.draftText?.trim())
      parts.push(`【学习者当前草稿】\n${req.draftText.trim()}`);
    if (req.codeText?.trim())
      parts.push(`【学习者当前代码】\n${req.codeText.trim()}`);
    if (parts.length > 0) {
      contextSummary.push("当前练习草稿/代码（主动附上）");
      draftBlock = parts.join("\n\n");
    }
  }

  const helpRecorded =
    req.mode === "workspace" && req.sessionId
      ? await recordWorkspaceHelpIfNeeded(
          userId,
          req.sessionId,
          req.intent,
          req.question,
        )
      : false;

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

  return {
    req,
    unitTitle: pub.unit.title,
    sections,
    helpRecorded,
    contextSummary,
    userContextBlock,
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
  const prepared = await prepareTutorTurn(userId, raw);

  if (!opts?.forceLive && isIsolatedTutorEnv()) {
    return buildIsolatedReply(
      prepared.req,
      prepared.unitTitle,
      prepared.sections,
      prepared.helpRecorded,
      prepared.contextSummary,
      prepared.actions,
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

  const chatMessages: {
    role: "system" | "user" | "assistant";
    content: string;
  }[] = [
    {
      role: "system",
      content: buildSystemPrompt(prepared.req.mode, prepared.req.intent, false),
    },
    ...prepared.req.history.slice(-6).map((h) => ({
      role: h.role,
      content: h.text,
    })),
    { role: "user", content: prepared.userContextBlock },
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
        : prepared.req.mode === "global"
          ? ["全站课程目录"]
          : [`出处：${prepared.sections[0]?.title || prepared.unitTitle}`],
    memoryHint:
      modelOut.memoryHint ||
      `${prepared.unitTitle}：${modelOut.reply.split(/[。\n]/)[0]?.slice(0, 120) || prepared.req.question.slice(0, 80)}`,
    model: modelOut.model,
    helpRecorded: prepared.helpRecorded,
    contextSummary: prepared.contextSummary,
    ...(prepared.actions ? { actions: prepared.actions } : {}),
  };
}

function sseChunk(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
  );
}

export async function createTutorBotStream(
  userId: string,
  raw: unknown,
  opts?: {
    fetchImpl?: typeof fetch;
    configOverride?: BotProviderConfig | null;
    forceLive?: boolean;
  },
): Promise<ReadableStream<Uint8Array>> {
  const prepared = await prepareTutorTurn(userId, raw);

  if (!opts?.forceLive && isIsolatedTutorEnv()) {
    const fallback = buildIsolatedReply(
      prepared.req,
      prepared.unitTitle,
      prepared.sections,
      prepared.helpRecorded,
      prepared.contextSummary,
      prepared.actions,
    );
    return new ReadableStream<Uint8Array>({
      start(controller) {
        const pieceSize = 18;
        for (let i = 0; i < fallback.reply.length; i += pieceSize) {
          controller.enqueue(
            sseChunk("delta", {
              text: fallback.reply.slice(i, i + pieceSize),
            }),
          );
        }
        controller.enqueue(sseChunk("done", fallback));
        controller.close();
      },
    });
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

  const endpoint = config.baseUrl.endsWith("/chat/completions")
    ? config.baseUrl
    : `${config.baseUrl}/chat/completions`;
  const chatMessages: {
    role: "system" | "user" | "assistant";
    content: string;
  }[] = [
    {
      role: "system",
      content: buildSystemPrompt(prepared.req.mode, prepared.req.intent, true),
    },
    ...prepared.req.history.slice(-6).map((h) => ({
      role: h.role,
      content: h.text,
    })),
    { role: "user", content: prepared.userContextBlock },
  ];

  const requestFetch = opts?.fetchImpl ?? fetch;
  const upstream = await requestFetch(endpoint, {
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
      temperature: 0.25,
      max_tokens: 1400,
      stream: true,
    }),
  });

  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel().catch(() => {});
    throw new ProfileError(
      502,
      "TUTOR_UPSTREAM_ERROR",
      `辅导模型暂时响应异常（HTTP ${upstream.status}），你的问题已保留，请稍后重试。`,
    );
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let fullReply = "";
  let modelName = config.model;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = "";
      let totalBytes = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          totalBytes += value.byteLength;
          if (totalBytes > 163840) {
            await reader.cancel();
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr || payloadStr === "[DONE]") continue;
            try {
              const json = JSON.parse(payloadStr) as {
                model?: string;
                choices?: { delta?: { content?: string } }[];
              };
              if (json.model) modelName = json.model;
              const delta = json.choices?.[0]?.delta?.content;
              if (delta) {
                fullReply += delta;
                controller.enqueue(sseChunk("delta", { text: delta }));
              }
            } catch {
              // Skip partial/heartbeat lines
            }
          }
        }
        const finalText = fullReply.trim();
        if (!finalText) {
          controller.enqueue(
            sseChunk("error", { message: "模型未返回正文，请稍后重试。" }),
          );
          controller.close();
          return;
        }
        const cites =
          prepared.req.mode === "global"
            ? ["全站课程目录"]
            : prepared.req.mode === "knowledge"
              ? [
                  `我的笔记：《${prepared.unitTitle}》`,
                  prepared.req.attachNoteBody
                    ? "已授权笔记正文"
                    : "仅元信息/选区（未发正文）",
                ]
              : [
                  `出处：${prepared.sections[0]?.title || prepared.unitTitle}`,
                  `单元：《${prepared.unitTitle}》`,
                ];
        const donePayload: BotResponse = {
          reply: finalText,
          cites,
          memoryHint: `${prepared.unitTitle}：${finalText.split(/[。\n]/)[0]?.slice(0, 120) || prepared.req.question.slice(0, 80)}`,
          model: modelName,
          helpRecorded: prepared.helpRecorded,
          contextSummary: prepared.contextSummary,
          ...(prepared.actions ? { actions: prepared.actions } : {}),
        };
        controller.enqueue(sseChunk("done", donePayload));
        controller.close();
      } catch {
        controller.enqueue(
          sseChunk("error", {
            message: "流式连接中断，你的问题已保留，请稍后重试。",
          }),
        );
        controller.close();
      } finally {
        reader.releaseLock();
      }
    },
    cancel() {
      void reader.cancel().catch(() => {});
    },
  });
}
