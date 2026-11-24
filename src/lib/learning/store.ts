import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { ProfileError } from "../errors";
import { planAt } from "../routes/store";
import { unitIds, lessonExcerpt } from "./units";
import {
  loadLearningContent,
  availableLearningContent,
  publicContent,
  contentHash,
  revealHelp,
  calculateSaved,
  validateDraft,
  evaluateSubmission,
} from "./content";
import {
  learningCommandSchema,
  snapshotSchema,
  blankDraft,
  type LearningSnapshot,
  type LearningEntry,
  type LearningDetail,
  type LearningResult,
  type LearningCatalog,
  type GoalReference,
} from "./schema";
type DB = Pick<PoolClient, "query">;
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fail(status: number, code: string, message: string): never {
  throw new ProfileError(status, code, message);
}
async function tx<T>(
  userId: string | null,
  fn: (db: DB) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query(
      userId ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    if (
      userId &&
      !(
        await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [userId])
      ).rowCount
    )
      fail(401, "UNAUTHORIZED", "请重新登录。");
    const value = await fn(db);
    await db.query("COMMIT");
    return value;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
async function goal(
  db: DB,
  userId: string,
  id?: string,
): Promise<GoalReference | null> {
  const rows = id
    ? (
        await db.query(
          "SELECT id,topic,outcome FROM learning_goals WHERE user_id=$1 AND id=$2",
          [userId, id],
        )
      ).rows
    : (
        await db.query(
          "SELECT g.id,g.topic,g.outcome FROM learner_profiles p JOIN learning_goals g ON g.user_id=p.user_id AND g.id=p.current_goal_id WHERE p.user_id=$1",
          [userId],
        )
      ).rows;
  return rows[0]
    ? { ...rows[0], fingerprint: hash([rows[0].topic, rows[0].outcome]) }
    : null;
}
// Bounded display projections only; the saved draft and goal snapshot stay intact.
const entrySelect = `SELECT s.id,s.revision,s.archived,s.stage,s.created_at,s.updated_at,s.path_reference,
 t.unit_id,t.unit_version,t.content->'unit'->>'title' AS title,
 t.content->'unit' AS unit_summary,left(t.content->>'lesson',4000) AS lesson_lead,
 left(coalesce(s.draft->>'nextStep',''),320) AS resume_note,
 char_length(coalesce(s.draft->>'nextStep',''))>320 AS resume_note_truncated,
 left(coalesce(nullif(s.goal_reference->>'topic',''),s.goal_reference->>'outcome'),160) AS goal_label,
 coalesce(char_length(coalesce(nullif(s.goal_reference->>'topic',''),s.goal_reference->>'outcome'))>160,false) AS goal_label_truncated,
 (SELECT count(*)::int FROM learning_submissions x WHERE x.user_id=s.user_id AND x.session_id=s.id) AS submissions,
 (SELECT coalesce(jsonb_agg(DISTINCT x.stage),'[]'::jsonb) FROM learning_submissions x WHERE x.user_id=s.user_id AND x.session_id=s.id) AS submitted_stages
 FROM learning_sessions s JOIN teaching_snapshots t ON t.id=s.snapshot_id`;
type EntryRow = {
  unit_summary: LearningSnapshot["unit"];
  lesson_lead: string;
  path_reference: LearningEntry["path"];
  submitted_stages: NonNullable<LearningEntry["submittedStages"]>;
  id: string;
  revision: number;
  archived: boolean;
  stage: LearningEntry["stage"];
  created_at: Date;
  updated_at: Date;
  unit_id: LearningEntry["unitId"];
  unit_version: string;
  title: string;
  submissions: number;
  resume_note: string;
  resume_note_truncated: boolean;
  goal_label: string | null;
  goal_label_truncated: boolean;
};
function entry(r: EntryRow): LearningEntry {
  return {
    path: r.path_reference ?? null,
    learningSummary: {
      subtitle: r.unit_summary.subtitle,
      domain: r.unit_summary.domain,
      outcomes: r.unit_summary.goals.map((g) => g.statement),
      preview: lessonExcerpt(r.lesson_lead, r.unit_summary.subtitle),
      minutes: {
        min: r.unit_summary.estimatedMinutes.min,
        max: r.unit_summary.estimatedMinutes.max,
      },
    },
    submittedStages: r.submitted_stages,
    id: r.id,
    revision: r.revision,
    archived: r.archived,
    stage: r.stage,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    unitId: r.unit_id,
    unitVersion: r.unit_version,
    title: r.title,
    submissions: r.submissions,
    resumeNote: r.resume_note,
    resumeNoteTruncated: r.resume_note_truncated,
    goalLabel: r.goal_label,
    goalLabelTruncated: r.goal_label_truncated,
  };
}
export async function readLearningCatalog(
  userId: string,
): Promise<LearningCatalog> {
  const snapshots = await availableLearningContent();
  return tx(null, async (db) => ({
    units: snapshots.map(({ unit: u }) => ({
      id: u.id,
      version: u.version,
      title: u.title,
      subtitle: u.subtitle,
      domain: u.domain,
      goals: u.goals.map((g) => g.statement),
    })),
    currentGoal: await goal(db, userId),
    entries: (
      await db.query(
        `${entrySelect} WHERE s.user_id=$1 ORDER BY s.updated_at DESC,s.id`,
        [userId],
      )
    ).rows.map(entry),
  }));
}
async function session(db: DB, userId: string, id: string) {
  const r = (
    await db.query(
      "SELECT s.*,t.content FROM learning_sessions s JOIN teaching_snapshots t ON t.id=s.snapshot_id WHERE s.user_id=$1 AND s.id=$2",
      [userId, id],
    )
  ).rows[0];
  if (!r) fail(404, "NOT_FOUND", "这条学习记录不存在，或不属于当前账号。");
  return r as {
    id: string;
    snapshot_id: string;
    revision: number;
    archived: boolean;
    draft: LearningDetail["draft"];
    goal_reference: GoalReference | null;
    content: unknown;
  };
}
async function history(
  db: DB,
  userId: string,
  id: string,
  s: LearningSnapshot,
  stage = "transfer",
) {
  const rows = (
    await db.query(
      "SELECT x.help_id FROM learning_help x JOIN learning_sessions a ON a.user_id=x.user_id AND a.id=x.session_id JOIN teaching_snapshots t ON t.id=a.snapshot_id WHERE x.user_id=$1 AND t.unit_id=$2",
      [userId, s.unit.id],
    )
  ).rows;
  const count = (
    await db.query(
      "SELECT count(*)::int AS n FROM learning_submissions x JOIN learning_sessions a ON a.user_id=x.user_id AND a.id=x.session_id JOIN teaching_snapshots t ON t.id=a.snapshot_id WHERE x.user_id=$1 AND t.unit_id=$2 AND x.stage=$3",
      [userId, s.unit.id, stage],
    )
  ).rows[0].n;
  const tutorUses = (
    await db.query(
      "SELECT x.id,x.session_id,x.intent FROM tutor_answers x JOIN learning_sessions s ON s.user_id=x.user_id AND s.id=x.session_id JOIN teaching_snapshots t ON t.id=s.snapshot_id WHERE x.user_id=$1 AND t.unit_id=$2 ORDER BY x.created_at,x.id",
      [userId, s.unit.id],
    )
  ).rows.map((r) => ({ id: r.id, sessionId: r.session_id, intent: r.intent }));
  return {
    helpIds: [...new Set<string>(rows.map((r) => r.help_id))],
    count,
    tutorUses,
  };
}
export async function readLearningSession(
  userId: string,
  id: string,
): Promise<LearningDetail> {
  return tx(null, async (db) => {
    const row = await session(db, userId, id),
      s = snapshotSchema.parse(row.content),
      base = entry(
        (
          await db.query(`${entrySelect} WHERE s.user_id=$1 AND s.id=$2`, [
            userId,
            id,
          ])
        ).rows[0],
      );
    const [helps, runs, submissions, reviews, prior, codeRuns] =
      await Promise.all([
        db.query(
          "SELECT id,help_id,kind,content,created_at FROM learning_help WHERE user_id=$1 AND session_id=$2 ORDER BY created_at,id",
          [userId, id],
        ),
        db.query(
          "SELECT id,result,created_at FROM learning_runs WHERE user_id=$1 AND session_id=$2 ORDER BY created_at,id",
          [userId, id],
        ),
        db.query(
          "SELECT * FROM learning_submissions WHERE user_id=$1 AND session_id=$2 ORDER BY created_at,id",
          [userId, id],
        ),
        db.query(
          "SELECT * FROM learning_self_reviews WHERE user_id=$1 AND session_id=$2 ORDER BY created_at,id",
          [userId, id],
        ),
        history(db, userId, id, s),
        db.query(
          "SELECT id,execution_id,code_hash,provenance,report,dataset,created_at FROM learning_code_runs WHERE user_id=$1 AND session_id=$2 ORDER BY created_at,id",
          [userId, id],
        ),
      ]);
    return {
      ...base,
      snapshotHash: row.snapshot_id,
      goal: row.goal_reference,
      draft: row.draft,
      content: publicContent(s),
      help: helps.rows.map((r) => ({
        id: r.id,
        helpId: r.help_id,
        kind: r.kind,
        content: r.content,
        createdAt: r.created_at.toISOString(),
      })),
      runs: runs.rows.map((r) => ({
        id: r.id,
        result: r.result,
        createdAt: r.created_at.toISOString(),
      })),
      codeRuns: codeRuns.rows.map((r) => ({
        id: r.id,
        executionId: r.execution_id,
        codeHash: r.code_hash,
        provenance: r.provenance,
        report: r.report,
        dataset: r.dataset,
        createdAt: r.created_at.toISOString(),
      })),
      submissionsList: submissions.rows.map((r) => ({
        id: r.id,
        stage: r.stage,
        createdAt: r.created_at.toISOString(),
        draft: r.draft,
        numericChecks: r.numeric_checks,
        calculation: r.calculation,
        assistance: r.assistance,
        explanationReview: r.explanation_review,
      })),
      selfReviews: reviews.rows.map((r) => ({
        id: r.id,
        submissionId: r.submission_id,
        criterionId: r.criterion_id,
        level: r.level,
        basis: r.basis,
        supersedesId: r.supersedes_id,
        createdAt: r.created_at.toISOString(),
        kind: "self_review",
      })),
      previousSubmissions: prior.count,
      previousHelpIds: prior.helpIds,
      tutorCount: prior.tutorUses.filter((r) => r.sessionId === id).length,
    };
  });
}
async function requireRoom(
  db: DB,
  table:
    | "learning_help"
    | "learning_runs"
    | "learning_code_runs"
    | "learning_submissions"
    | "learning_self_reviews",
  userId: string,
  id: string,
  max: number,
) {
  if (
    (
      await db.query(
        `SELECT count(*)::int AS n FROM ${table} WHERE user_id=$1 AND session_id=$2`,
        [userId, id],
      )
    ).rows[0].n >= max
  )
    fail(
      422,
      "RECORD_LIMIT",
      "本条记录达到保存上限，请下载成果后开启另一条记录。旧内容不会被覆盖。",
    );
}
export async function mutateLearning(
  userId: string,
  raw: unknown,
): Promise<LearningResult> {
  const parsed = learningCommandSchema.safeParse(raw);
  if (!parsed.success)
    fail(
      400,
      "INVALID_LEARNING_INPUT",
      "输入格式不完整或超过限制，草稿仍保留。",
    );
  const command = parsed.data,
    op = command.operation,
    payloadHash = hash(command.operation);
  const fresh =
    op.type === "start" ? await loadLearningContent(op.unitId) : null;
  return tx(userId, async (db) => {
    const receipt = (
      await db.query(
        "SELECT * FROM learning_writes WHERE user_id=$1 AND request_id=$2",
        [userId, command.requestId],
      )
    ).rows[0];
    if (receipt) {
      if (receipt.payload_hash !== payloadHash)
        fail(
          409,
          "REQUEST_REUSED",
          "同一请求不能改换内容，请保留草稿并重新核对。",
        );
      const current = await session(db, userId, receipt.session_id);
      if (current.revision !== receipt.revision)
        fail(
          409,
          "REQUEST_OUTDATED",
          "该请求之后已有新操作，请重新读取记录；草稿仍保留。",
        );
      return receipt.result;
    }
    let result: LearningResult;
    if (op.type === "start") {
      const s = fresh!,
        fingerprint = contentHash(s);
      let pathGoal: GoalReference | null = null;
      if (op.path) {
        const owner = await db.query(
          "SELECT 1 FROM learning_routes WHERE user_id=$1 AND id=$2 AND NOT deleted",
          [userId, op.path.routeId],
        );
        if (!owner.rowCount)
          fail(
            404,
            "PATH_NOT_FOUND",
            "路线已删除或不属于当前账号；已有学习记录仍可找回。",
          );
        const plan = await planAt(db, userId, op.path.routeId, op.path.version);
        pathGoal = plan.goalBinding;
        if (
          !plan.steps.some(
            (step) =>
              step.included &&
              step.learningTarget?.unitId === s.unit.id &&
              step.learningTarget.unitVersion === s.unit.version,
          )
        )
          fail(
            409,
            "PATH_CONTENT_CHANGED",
            "此单元版本与已确认路线不一致，请回路线核对，未自动替换内容。",
          );
        const previous = (
          await db.query(
            `${entrySelect} WHERE s.user_id=$1 AND s.path_reference=$2::jsonb AND t.unit_id=$3 ORDER BY s.created_at LIMIT 1`,
            [userId, JSON.stringify(op.path), s.unit.id],
          )
        ).rows[0];
        if (previous) {
          if (previous.archived)
            fail(
              409,
              "PATH_ATTEMPT_ARCHIVED",
              "这节的学习记录已归档，请在学习记录中恢复后继续，未新建重复记录。",
            );
          const result = {
            id: previous.id,
            revision: previous.revision,
            archived: false,
          };
          await db.query(
            "INSERT INTO learning_writes(user_id,request_id,session_id,revision,payload_hash,result) VALUES($1,$2,$3,$4,$5,$6)",
            [
              userId,
              command.requestId,
              previous.id,
              previous.revision,
              payloadHash,
              JSON.stringify(result),
            ],
          );
          return result;
        }
      }
      if (
        (
          await db.query(
            "SELECT count(*)::int AS n FROM learning_sessions WHERE user_id=$1",
            [userId],
          )
        ).rows[0].n >= 500
      )
        fail(
          422,
          "SESSION_LIMIT",
          "本账号已达500条试学记录上限，现有记录仍可继续与下载。",
        );
      if (
        (
          await db.query(
            "SELECT 1 FROM learning_sessions WHERE user_id=$1 AND id=$2",
            [userId, op.id],
          )
        ).rowCount
      )
        fail(409, "ALREADY_EXISTS", "这条记录已经存在，请重新读取。");
      const boundGoal = op.goalId
        ? await goal(db, userId, op.goalId)
        : pathGoal;
      if (
        op.goalId &&
        (!boundGoal || boundGoal.fingerprint !== op.goalFingerprint)
      )
        fail(409, "GOAL_CHANGED", "目标已变化，请回到学习入口重新选择。");
      await db.query(
        "INSERT INTO teaching_snapshots(id,unit_id,unit_version,dataset_id,dataset_version,rubric_id,rubric_version,rules_version,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(unit_id,unit_version) DO NOTHING",
        [
          fingerprint,
          s.unit.id,
          s.unit.version,
          s.dataset.id,
          s.dataset.version,
          s.assessment.id,
          s.assessment.version,
          s.rulesVersion,
          JSON.stringify(s),
        ],
      );
      const registered = (
        await db.query(
          "SELECT id FROM teaching_snapshots WHERE unit_id=$1 AND unit_version=$2",
          [s.unit.id, s.unit.version],
        )
      ).rows[0];
      if (registered.id !== fingerprint)
        fail(
          409,
          "CONTENT_VERSION_REUSED",
          "同一内容版本的文件发生变化，需要维护者发布新版本；旧记录仍可继续。",
        );
      await db.query(
        "INSERT INTO learning_sessions(user_id,id,snapshot_id,revision,stage,goal_reference,draft,path_reference) VALUES($1,$2,$3,1,'start',$4,$5,$6)",
        [
          userId,
          op.id,
          fingerprint,
          boundGoal ? JSON.stringify(boundGoal) : null,
          JSON.stringify(blankDraft()),
          op.path ? JSON.stringify(op.path) : null,
        ],
      );
      result = { id: op.id, revision: 1, archived: false };
    } else {
      const row = await session(db, userId, op.id),
        s = snapshotSchema.parse(row.content);
      if (row.revision !== op.revision)
        fail(
          409,
          "REVISION_CONFLICT",
          "其他页面已更新这条记录。当前草稿保留，请下载或重新读取后核对。",
        );
      if (row.archived && !(op.type === "archive" && !op.archived))
        fail(
          409,
          "SESSION_ARCHIVED",
          "这条记录已归档，请先在归档列表恢复，当前草稿仍保留。",
        );
      let recordId: string | undefined;
      if (
        op.type === "save" ||
        op.type === "run" ||
        op.type === "submit" ||
        op.type === "save-code-run"
      ) {
        validateDraft(s, op.draft);
        await db.query(
          "UPDATE learning_sessions SET draft=$3,stage=$4 WHERE user_id=$1 AND id=$2",
          [userId, op.id, JSON.stringify(op.draft), op.draft.stage],
        );
      }
      if (op.type === "help") {
        const help = revealHelp(s, op.helpId);
        const existing = (
          await db.query(
            "SELECT id FROM learning_help WHERE user_id=$1 AND session_id=$2 AND help_id=$3",
            [userId, op.id, op.helpId],
          )
        ).rows[0];
        recordId = existing?.id ?? randomUUID();
        if (!existing) {
          await requireRoom(db, "learning_help", userId, op.id, 30);
          await db.query(
            "INSERT INTO learning_help(user_id,session_id,id,help_id,kind,content) VALUES($1,$2,$3,$4,$5,$6)",
            [userId, op.id, recordId, op.helpId, help.kind, help.content],
          );
        }
      } else if (op.type === "run") {
        const calculation = calculateSaved(s, op.draft.parameters);
        await requireRoom(db, "learning_runs", userId, op.id, 100);
        recordId = randomUUID();
        await db.query(
          "INSERT INTO learning_runs(user_id,session_id,id,environment,result) VALUES($1,$2,$3,'server-fixed-model',$4)",
          [userId, op.id, recordId, JSON.stringify(calculation)],
        );
      } else if (op.type === "save-code-run") {
        const dataset = publicContent(s).experimentDataset;
        if (!dataset) fail(400, "NO_CODE_ACTIVITY", "这个单元不包含代码实验。");
        if (dataset.sha256 !== op.report.datasetHash)
          fail(
            409,
            "EXPERIMENT_DATA_CHANGED",
            "运行数据与本条学习记录的快照不符，请保留结果并重新核对。",
          );
        const payloadHash = hash(op.report);
        const existing = (
          await db.query(
            "SELECT id,payload_hash FROM learning_code_runs WHERE user_id=$1 AND session_id=$2 AND execution_id=$3",
            [userId, op.id, op.report.executionId],
          )
        ).rows[0];
        if (existing && existing.payload_hash !== payloadHash)
          fail(
            409,
            "EXECUTION_REUSED",
            "同一次运行不能改换内容，请保留原记录并重新运行。",
          );
        recordId = existing?.id ?? randomUUID();
        if (!existing) {
          await requireRoom(db, "learning_code_runs", userId, op.id, 100);
          const { csv: _, ...reference } = dataset;
          await db.query(
            "INSERT INTO learning_code_runs(user_id,session_id,id,execution_id,payload_hash,code_hash,provenance,report,dataset) VALUES($1,$2,$3,$4,$5,$6,'client_reported',$7,$8)",
            [
              userId,
              op.id,
              recordId,
              op.report.executionId,
              payloadHash,
              createHash("sha256").update(op.report.code).digest("hex"),
              JSON.stringify(op.report),
              JSON.stringify(reference),
            ],
          );
        }
      } else if (op.type === "submit") {
        const numericChecks = evaluateSubmission(s, op.stage, op.draft);
        await requireRoom(db, "learning_submissions", userId, op.id, 100);
        const prior = await history(db, userId, op.id, s, op.stage),
          activity =
            op.stage === "transfer"
              ? s.assessment.transfer
              : op.stage === "practice"
                ? s.unit.activities[0]
                : { id: `${s.unit.id}-baseline`, version: s.unit.version };
        recordId = randomUUID();
        await db.query(
          "INSERT INTO learning_submissions(user_id,session_id,id,stage,activity_id,activity_version,draft,numeric_checks,calculation,assistance,explanation_review) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'not_reviewed')",
          [
            userId,
            op.id,
            recordId,
            op.stage,
            activity.id,
            activity.version,
            JSON.stringify(op.draft),
            JSON.stringify(numericChecks),
            op.stage === "practice" && s.unit.id === "quant-cost"
              ? JSON.stringify(calculateSaved(s, op.draft.parameters))
              : null,
            JSON.stringify({
              helpIds: prior.helpIds,
              externalHelp: op.draft.externalHelp,
              previousSubmissions: prior.count,
              tutorUses: prior.tutorUses,
              scope: "同单元保留记录中的帮助与同阶段作答；不认证独立掌握",
            }),
          ],
        );
      } else if (op.type === "self-review") {
        if (!s.assessment.criteria.some((c) => c.id === op.criterionId))
          fail(400, "UNKNOWN_CRITERION", "评价维度与该版本不符。");
        if (
          !(
            await db.query(
              "SELECT 1 FROM learning_submissions WHERE user_id=$1 AND session_id=$2 AND id=$3 AND stage<>'start'",
              [userId, op.id, op.submissionId],
            )
          ).rowCount
        )
          fail(
            404,
            "SUBMISSION_NOT_FOUND",
            "请先选择属于本条记录的练习或变式作答。",
          );
        const latest =
          (
            await db.query(
              "SELECT r.id FROM learning_self_reviews r WHERE r.user_id=$1 AND r.session_id=$2 AND r.submission_id=$3 AND r.criterion_id=$4 AND NOT EXISTS(SELECT 1 FROM learning_self_reviews n WHERE n.user_id=r.user_id AND n.session_id=r.session_id AND n.supersedes_id=r.id)",
              [userId, op.id, op.submissionId, op.criterionId],
            )
          ).rows[0]?.id ?? null;
        if (latest !== op.supersedesId)
          fail(
            409,
            "REVIEW_CONFLICT",
            "这项自评已更新，请读取最新依据后再更正。",
          );
        await requireRoom(db, "learning_self_reviews", userId, op.id, 400);
        recordId = randomUUID();
        await db.query(
          "INSERT INTO learning_self_reviews(user_id,session_id,id,submission_id,criterion_id,level,basis,supersedes_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            userId,
            op.id,
            recordId,
            op.submissionId,
            op.criterionId,
            op.level,
            op.basis,
            op.supersedesId,
          ],
        );
      } else if (op.type === "archive")
        await db.query(
          "UPDATE learning_sessions SET archived=$3 WHERE user_id=$1 AND id=$2",
          [userId, op.id, op.archived],
        );
      await db.query(
        "UPDATE learning_sessions SET revision=revision+1,updated_at=now() WHERE user_id=$1 AND id=$2",
        [userId, op.id],
      );
      result = {
        id: op.id,
        revision: row.revision + 1,
        archived: op.type === "archive" ? op.archived : row.archived,
        ...(recordId ? { recordId } : {}),
      };
    }
    await db.query(
      "INSERT INTO learning_writes(user_id,request_id,session_id,revision,payload_hash,result) VALUES($1,$2,$3,$4,$5,$6)",
      [
        userId,
        command.requestId,
        result.id,
        result.revision,
        payloadHash,
        JSON.stringify(result),
      ],
    );
    return result;
  });
}
