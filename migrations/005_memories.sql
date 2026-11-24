CREATE TABLE learning_memories (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 category text NOT NULL CHECK(category IN ('blocker','explanation','question','next_step','preference')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
 topic text NOT NULL CHECK(length(topic) BETWEEN 1 AND 120),
 goal_binding jsonb CHECK(goal_binding IS NULL OR jsonb_typeof(goal_binding)='object'),
 source jsonb NOT NULL CHECK(jsonb_typeof(source)='object' AND source->>'type' IN ('user_statement','note_reference')),
 nature text NOT NULL CHECK(nature IN ('self_report','hypothesis')),
 confirmation text NOT NULL CHECK(confirmation IN ('pending','confirmed')),
 lifecycle text NOT NULL CHECK(lifecycle IN ('active','inactive')),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 confirmed_at timestamptz,
 PRIMARY KEY(user_id,id)
);
-- References are deliberately snapshots: deleting a note must not delete this separately saved record.
CREATE INDEX learning_memories_topic ON learning_memories(user_id,topic,updated_at DESC);
CREATE TABLE memory_deletions (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 id uuid NOT NULL, deleted_at timestamptz NOT NULL DEFAULT now(),
 sequence bigint GENERATED ALWAYS AS IDENTITY,
 PRIMARY KEY(user_id,id), UNIQUE(sequence)
);
CREATE TABLE memory_writes (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 request_id uuid NOT NULL, payload_hash text NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,request_id)
);
