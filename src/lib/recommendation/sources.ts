import type { PoolClient } from "pg";
import { loadPublicCatalog } from "./public-catalog";
import { readDocuments } from "../search/sources";
import { memoryCatalogInTransaction } from "../memory/store";
import { hash, buildContext, type RecommendationContext } from "./context";
import type { Source, Feedback } from "./types";
const clip = (s: string) =>
  s.length > 1500 ? s.slice(0, 1470) + "\n（仅发送此节选，全文未包含）" : s;
export async function sources(
  db: Pick<PoolClient, "query">,
  user: string,
): Promise<Source[]> {
  const rows = (
    await db.query(
      "SELECT p.*,g.id AS goal_id,g.topic,g.outcome,g.familiarity FROM learner_profiles p LEFT JOIN learning_goals g ON g.user_id=p.user_id AND g.id=p.current_goal_id WHERE p.user_id=$1",
      [user],
    )
  ).rows;
  const p = rows[0],
    items: Source[] = [];
  const add = (
    s: Omit<Source, "eligible" | "versionLabel"> & { versionLabel?: string },
  ) =>
    items.push({
      ...s,
      eligible: true,
      versionLabel: s.versionLabel || "当前内容",
    });
  add({
    key: "goal:explore",
    version: "1",
    role: "goal",
    title: "探索已选材料",
    text: "从我本次选中的材料中找一个可以开始的学习动作，方向与基础未知，不推断职业。",
    domain: "本次目标",
    dependencies: [],
    public: true,
  });
  if (p?.goal_id && (p.topic || p.outcome)) {
    add({
      key: `goal:${p.goal_id}`,
      version: hash([p.topic, p.outcome]),
      role: "goal",
      title: p.topic || "当前目标",
      text: clip(`${p.topic}\n希望做到：${p.outcome || "尚未填写"}`),
      domain: "本次目标",
      dependencies: [`goal:${p.goal_id}`, `current-goal:${user}`],
      public: false,
    });
    const familiar = (
      {
        new: "未接触",
        read: "看过但不熟",
        used: "用过",
        deeper: "较熟，想深入",
      } as Record<string, string>
    )[p.familiarity];
    if (familiar)
      add({
        key: `foundation:${p.goal_id}`,
        version: hash([p.topic, p.outcome, p.familiarity]),
        role: "foundation",
        title: "自报基础",
        text: `针对${p.topic || "当前目标"}：${familiar}。仅自报，未认证能力。`,
        domain: "可选背景",
        dependencies: [`goal:${p.goal_id}`, `current-goal:${user}`],
        public: false,
      });
  }
  if (p && (p.weekly_minutes !== null || p.session_style || p.conditions)) {
    const text = clip(
      [
        p.weekly_minutes !== null
          ? `每周预计${p.weekly_minutes}分钟`
          : "每周时间未知",
        `节奏：${({ short: "零碎时段", focused: "集中时段", flexible: "灵活安排" } as Record<string, string>)[p.session_style] || "未知"}`,
        p.conditions ? `自己填写的条件：${p.conditions}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
    add({
      key: `time:${user}`,
      version: hash(text),
      role: "time",
      title: "时间与学习条件",
      text,
      domain: "可选背景",
      dependencies: [`time:${user}`],
      public: false,
    });
  }
  const memory = await memoryCatalogInTransaction(db, user);
  for (const m of memory.records.filter(
    (m) =>
      m.effective &&
      p?.goal_id &&
      (m.goalBinding?.id === p.goal_id ||
        (!m.goalBinding && m.topic === p.topic)),
  )) {
    add({
      key: `memory:${m.id}`,
      version: hash([m.revision, m.goalBinding, m.source]),
      role: "memory",
      title: `${m.topic} · ${m.category}`,
      text: clip(m.body),
      domain: "相关且已确认的记忆",
      dependencies: [
        `memory:${m.id}`,
        `goal:${p.goal_id}`,
        `current-goal:${user}`,
        ...(m.source.type === "note_reference"
          ? [`note:${m.source.nodeId}`]
          : []),
      ],
      public: false,
    });
  }
  const catalog = await loadPublicCatalog();
  if (
    new Set(catalog.materials.map((m) => m.id)).size !==
    catalog.materials.length
  )
    throw Error("DUPLICATE_PUBLIC_MATERIAL");
  for (const m of catalog.materials) {
    const text = [
      m.summary,
      `从这里看：${m.startingPoint}`,
      `先修：${m.prerequisites}`,
      `建议练习（本项目编辑）：${m.practice}`,
      `语言：${m.language}；访问：${m.access}`,
      `限制：${m.limits}`,
      `核验：${m.checkedAt || catalog.checkedAt}；${catalog.reviewStatus}`,
    ].join("\n");
    add({
      key: `public:${m.id}`,
      version: hash(m),
      versionLabel: m.sourceVersion,
      role: "material",
      title: m.title,
      text,
      coverage: m.coverage,
      domain: m.domain,
      href: m.url,
      dependencies: [],
      public: true,
    });
  }
  for (const d of await readDocuments(db, user)) {
    if (d.archived) continue;
    add({
      key: d.key,
      version: d.hash,
      versionLabel: d.version,
      role: "material",
      title: d.title.slice(0, 200),
      text: clip(`${d.position}\n${d.body || "只有登记标题：" + d.title}`),
      coverage: d.kind === "source" ? "metadata_only" : "text",
      domain: (
        {
          note: "我的知识与笔记",
          source: "我的登记来源",
          route: "我的私人路线",
          outcome: "我的学习成果",
          unit: "内部教学单元",
        } as const
      )[d.kind],
      href: d.href,
      dependencies: d.kind === "unit" ? [] : [d.parent, d.key],
      public: d.kind === "unit",
    });
  }
  return items;
}
export function selectedContext(
  all: Source[],
  selection: string[],
): RecommendationContext {
  const selected = selection.map((k) => all.find((s) => s.key === k));
  const goal = selected.find((s) => s?.role === "goal");
  // Topic-bound memories/foundation cannot follow the generic exploration goal.
  if (
    goal?.key === "goal:explore" &&
    selected.some((s) => s?.role === "memory" || s?.role === "foundation")
  )
    throw Error("BACKGROUND_SCOPE_MISMATCH");
  return buildContext(
    all.map(({ key, version, role, title, text, eligible, coverage }) => ({
      key,
      version,
      role,
      title,
      text,
      eligible,
      coverage,
    })),
    selection,
  );
}
export const goalScope = (c: RecommendationContext) =>
  hash(
    c.references
      .filter((r) =>
        c.packet.items.some((i) => i.id === r.alias && i.role === "goal"),
      )
      .map((r) => [r.key, r.version]),
  );
export async function recentFeedback(
  db: Pick<PoolClient, "query">,
  user: string,
  scope: string,
) {
  return (
    await db.query(
      `SELECT DISTINCT ON (f.material_key) f.material_key,f.reason FROM recommendation_feedback f JOIN recommendation_batches b ON b.user_id=f.user_id AND b.id=f.batch_id WHERE f.user_id=$1 AND b.scope_hash=$2 AND NOT b.archived AND b.answer IS NOT NULL ORDER BY f.material_key,f.updated_at DESC`,
      [user, scope],
    )
  ).rows as { material_key: string; reason: Feedback | null }[];
}
