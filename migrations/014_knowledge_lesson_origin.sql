-- M2-10/D53: a personal knowledge entry may be collected from a public lesson.
-- The entry is the user's own copy; the reference only lets them return to the lesson.
ALTER TABLE knowledge_nodes ADD COLUMN origin_lesson_id text
  CHECK (origin_lesson_id IS NULL OR (length(origin_lesson_id) BETWEEN 1 AND 120 AND origin_lesson_id ~ '^[a-z0-9-]+$'));
CREATE UNIQUE INDEX knowledge_nodes_origin_lesson ON knowledge_nodes(user_id, origin_lesson_id) WHERE origin_lesson_id IS NOT NULL;
