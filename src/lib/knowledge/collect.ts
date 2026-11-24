import { randomUUID } from "node:crypto";
import { pool } from "../db";
import { ProfileError } from "../errors";
import { lessonLocation, courseDomain } from "../curriculum/catalog";
import { loadLearningContent, publicContent } from "../learning/content";

/**
 * D53: collect a public lesson into the user's own knowledge.
 * Creates a personal copy (title/summary/sources from the current lesson, empty note);
 * the lesson reference only allows returning to it. Later lesson revisions never
 * overwrite the copy, and nothing here records mastery.
 */
export async function collectLesson(userId: string, lessonId: string) {
  const location = lessonLocation(lessonId);
  if (!location)
    throw new ProfileError(404, "NOT_FOUND", "只能收藏站内课程的讲解。");
  const c = publicContent(await loadLearningContent(lessonId));
  const domainTitle = courseDomain(location.course);
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (
      !(await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [userId]))
        .rowCount
    )
      throw new ProfileError(401, "UNAUTHORIZED", "请重新登录。");
    const existing = (
      await db.query(
        "SELECT id FROM knowledge_nodes WHERE user_id=$1 AND origin_lesson_id=$2",
        [userId, lessonId],
      )
    ).rows[0];
    if (existing) {
      await db.query("COMMIT");
      return { id: existing.id as string, created: false };
    }
    let domainId = (
      await db.query(
        "SELECT id FROM knowledge_domains WHERE user_id=$1 AND title=$2 ORDER BY created_at LIMIT 1",
        [userId, domainTitle],
      )
    ).rows[0]?.id as string | undefined;
    if (!domainId) {
      domainId = randomUUID();
      await db.query(
        "INSERT INTO knowledge_domains(user_id,id,title,description) VALUES($1,$2,$3,'')",
        [userId, domainId, domainTitle],
      );
    }
    const id = randomUUID(),
      summary = c.unit.subtitle.slice(0, 1000),
      title = c.unit.title.slice(0, 160);
    await db.query(
      "INSERT INTO knowledge_nodes(user_id,id,domain_id,title,summary,origin_lesson_id) VALUES($1,$2,$3,$4,$5,$6)",
      [userId, id, domainId, title, summary, lessonId],
    );
    await db.query(
      "INSERT INTO knowledge_notes(user_id,id,node_id,content_format,format_version,body_source) VALUES($1,$2,$3,'markdown-math',1,'')",
      [userId, randomUUID(), id],
    );
    const sources = c.materials.slice(0, 31).map((m) => ({
      id: randomUUID(),
      title: m.title.slice(0, 160),
      url: m.url,
      locator: "",
      purpose: "课程讲解引用的公开出处",
    }));
    for (const [position, s] of sources.entries())
      await db.query(
        "INSERT INTO knowledge_sources(user_id,id,node_id,title,url,locator,purpose,position) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        [userId, s.id, id, s.title, s.url, s.locator, s.purpose, position],
      );
    await db.query(
      "INSERT INTO knowledge_revisions(user_id,node_id,revision,snapshot) VALUES($1,$2,1,$3)",
      [
        userId,
        id,
        JSON.stringify({ id, domainId, title, summary, originLessonId: lessonId, sources }),
      ],
    );
    await db.query("COMMIT");
    return { id, created: true };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

export async function collectedFrom(userId: string, lessonId: string) {
  return (
    (
      await pool.query(
        "SELECT id FROM knowledge_nodes WHERE user_id=$1 AND origin_lesson_id=$2",
        [userId, lessonId],
      )
    ).rows[0]?.id ?? null
  ) as string | null;
}
