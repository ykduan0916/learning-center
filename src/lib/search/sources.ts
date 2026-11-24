import {curriculumSnapshots} from "../curriculum/content";
import type { PoolClient } from "pg";
import { document } from "./text";
import type { SearchDocument } from "./schema";
import type { RoutePlan, RouteStep } from "../routes/schema";
import { loadLearningContent } from "../learning/content";
import { unitIds } from "../learning/units";
import { publishedLessons } from "../content-pipeline/published";
import type { LearningDraft, Calculation } from "../learning/schema";
import type { ExperimentPayload } from "../experiment/schema";
// Projection only: never serialize database rows or entire user profiles to the provider.
export async function readDocuments(
  db: Pick<PoolClient, "query">,
  userId: string,
): Promise<SearchDocument[]> {
  const docs: SearchDocument[] = [];
  const nodes = (
    await db.query(
      `SELECT n.id,n.domain_id,n.title,n.summary,n.revision,b.body_source
 FROM knowledge_nodes n JOIN knowledge_notes b ON b.user_id=n.user_id AND b.node_id=n.id WHERE n.user_id=$1 ORDER BY n.id`,
      [userId],
    )
  ).rows;
  const byNode = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes)
    docs.push(
      document({
        key: `note:${n.id}`,
        parent: `note:${n.id}`,
        kind: "note",
        title: n.title,
        body: [n.summary, n.body_source].filter(Boolean).join("\n\n"),
        version: `修订 ${n.revision}`,
        href: `/knowledge/${n.id}?view=read`,
        position: "知识与笔记正文",
        domainId: n.domain_id,
        nodeId: n.id,
        archived: false,
      }),
    );
  for (const s of (
    await db.query(
      "SELECT id,node_id,title,purpose FROM knowledge_sources WHERE user_id=$1 ORDER BY id",
      [userId],
    )
  ).rows) {
    const n = byNode.get(s.node_id);
    if (!n) continue;
    docs.push(
      document({
        key: `source:${s.id}`,
        parent: `note:${n.id}`,
        kind: "source",
        title: s.title,
        body: s.purpose,
        version: `所属知识修订 ${n.revision}`,
        href: `/knowledge/${n.id}?view=connections`,
        position: "登记的标题与用途，未读取外链正文",
        domainId: n.domain_id,
        nodeId: n.id,
        archived: false,
      }),
    );
  }
  const routes = (
    await db.query(
      `SELECT r.id,r.revision,p.definition FROM learning_routes r JOIN route_plans p ON p.user_id=r.user_id AND p.route_id=r.id AND p.version=0 WHERE r.user_id=$1 AND NOT r.deleted ORDER BY r.id`,
      [userId],
    )
  ).rows;
  const steps = (
    await db.query(
      "SELECT route_id,definition FROM route_steps WHERE user_id=$1 AND version=0 ORDER BY route_id,position",
      [userId],
    )
  ).rows;
  for (const r of routes) {
    const p = r.definition as RoutePlan;
    const body = [
      p.topic,
      p.outcome,
      ...(p.goals ?? []).map((g) => g.title),
      ...steps
        .filter((s) => s.route_id === r.id)
        .map((s) => {
          const v = s.definition as RouteStep;
          return [v.title, v.action, v.output].join("\n");
        }),
    ]
      .filter(Boolean)
      .join("\n\n");
    docs.push(
      document({
        key: `route:${r.id}`,
        parent: `route:${r.id}`,
        kind: "route",
        title: p.title || "未命名路线",
        body,
        version: `当前计划修订 ${r.revision}`,
        href: `/routes?route=${r.id}`,
        position: "路线目标、步骤与任务；不展开引用笔记",
        archived: false,
      }),
    );
  }
  const records = (
    await db.query(
      `SELECT s.id,s.archived,t.unit_version,t.content->'unit'->>'title' AS title,t.content->'assessment'->'transfer'->'fields' AS transfer_fields FROM learning_sessions s JOIN teaching_snapshots t ON t.id=s.snapshot_id WHERE s.user_id=$1`,
      [userId],
    )
  ).rows;
  const sessions = new Map(records.map((s) => [s.id, s]));
  const addOutcome = (
    kind: "submission" | "calculation" | "code",
    row: { id: string; session_id: string; created_at: Date },
    label: string,
    body: string,
  ) => {
    const s = sessions.get(row.session_id);
    if (!s) return;
    docs.push(
      document({
        key: `${kind}:${s.id}:${row.id}`,
        parent: `session:${s.id}`,
        kind: "outcome",
        title: `${s.title} · ${label}`,
        body,
        version: `单元 ${s.unit_version} · ${row.created_at.toISOString()}`,
        href: `/learn/session/${s.id}?evidence=${encodeURIComponent(`${kind}:${row.id}`)}#outcome`,
        position:
          kind === "code"
            ? "已保存的浏览器运行报告，未认证正确"
            : "主动保存的学习成果，未认证掌握",
        archived: s.archived,
      }),
    );
  };
  const labels: Record<string, string> = {
    baseline: "起点判断",
    prediction: "预测",
    interpretation: "判断解释",
    netX: "方案X净结果",
    netY: "方案Y净结果",
    threshold: "阈值",
    timeJudgment: "时点判断",
    reasoning: "判断依据",
    evidence: "证据",
    questions: "待核实的问题",
    plan: "后续计划",
    uncertainty: "尚不确定",
  };
  for (const r of (
    await db.query(
      "SELECT id,session_id,stage,draft,created_at FROM learning_submissions WHERE user_id=$1 ORDER BY created_at,id",
      [userId],
    )
  ).rows) {
    const d = r.draft as LearningDraft;
    addOutcome(
      "submission",
      r,
      (
        {
          start: "起点原答",
          practice: "练习原答",
          transfer: "变式原答",
        } as Record<string, string>
      )[r.stage],
      Object.entries(d.answers)
        .filter(([key]) =>
          (r.stage === "start"
            ? ["baseline"]
            : r.stage === "practice"
              ? ["prediction", "interpretation"]
              : (sessions.get(r.session_id)?.transfer_fields ?? []).map(
                  (f: { id: string }) => f.id,
                )
          ).includes(key),
        )
        .map(([k, v]) => `${labels[k] || "作答"}：${v}`)
        .join("\n\n"),
    );
  }
  for (const r of (
    await db.query(
      "SELECT id,session_id,result,created_at FROM learning_runs WHERE user_id=$1 ORDER BY created_at,id",
      [userId],
    )
  ).rows) {
    const c = r.result as Calculation;
    addOutcome(
      "calculation",
      r,
      "固定参数计算",
      JSON.stringify({ parameters: c.parameters, rows: c.rows }, null, 2),
    );
  }
  for (const r of (
    await db.query(
      "SELECT id,session_id,report,created_at FROM learning_code_runs WHERE user_id=$1 ORDER BY created_at,id",
      [userId],
    )
  ).rows) {
    const p = r.report as ExperimentPayload;
    addOutcome(
      "code",
      r,
      `${p.language.toUpperCase()}运行`,
      [p.code, p.output ? JSON.stringify(p.output) : "", p.message || ""]
        .filter(Boolean)
        .join("\n\n"),
    );
  }
  // Explicit own-content allowlist: no arbitrary external fetch or file traversal.
  for (const s of new Map([
    ...(await Promise.all(unitIds.map(loadLearningContent))),
    ...(await curriculumSnapshots()),
    ...(await publishedLessons(db)),
  ].map(s=>[s.unit.id,s])).values()) {
    const id = s.unit.id;
    docs.push(
      document({
        key: `unit:${id}`,
        parent: `unit:${id}`,
        kind: "unit",
        title: s.unit.title,
        body: [s.unit.subtitle, s.lesson].join("\n\n"),
        version: `教学版本 ${s.unit.version}`,
        href: `/learn/topics/${id}`,
        position: "站内教学正文，专业审核未完成",
        archived: false,
      }),
    );
  }
  return docs;
}
