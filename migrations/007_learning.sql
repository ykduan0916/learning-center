-- Authored internal content is fixed by version and checksum, separate from private work.
CREATE TABLE teaching_snapshots (
 id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{64}$'),
 unit_id text NOT NULL, unit_version text NOT NULL,
 dataset_id text NOT NULL, dataset_version text NOT NULL,
 rubric_id text NOT NULL, rubric_version text NOT NULL, rules_version text NOT NULL,
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object'),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(unit_id,unit_version)
);
CREATE TABLE learning_sessions (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 id uuid NOT NULL, snapshot_id text NOT NULL REFERENCES teaching_snapshots(id),
 revision integer NOT NULL CHECK(revision>0), archived boolean NOT NULL DEFAULT false,
 stage text NOT NULL CHECK(stage IN ('start','understand','practice','transfer','outcome')),
 goal_reference jsonb, draft jsonb NOT NULL CHECK(jsonb_typeof(draft)='object'),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,id)
);
CREATE TABLE learning_help (
 user_id text NOT NULL, session_id uuid NOT NULL, id uuid NOT NULL,
 help_id text NOT NULL, kind text NOT NULL CHECK(kind IN ('hint','reference')), content text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,session_id,id),
 UNIQUE(user_id,session_id,help_id),
 FOREIGN KEY(user_id,session_id) REFERENCES learning_sessions(user_id,id) ON DELETE CASCADE
);
CREATE TABLE learning_runs (
 user_id text NOT NULL, session_id uuid NOT NULL, id uuid NOT NULL,
 environment text NOT NULL CHECK(environment='server-fixed-model'),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'), created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,session_id,id),
 FOREIGN KEY(user_id,session_id) REFERENCES learning_sessions(user_id,id) ON DELETE CASCADE
);
CREATE TABLE learning_submissions (
 user_id text NOT NULL, session_id uuid NOT NULL, id uuid NOT NULL,
 stage text NOT NULL CHECK(stage IN ('start','practice','transfer')),
 activity_id text NOT NULL, activity_version text NOT NULL,
 draft jsonb NOT NULL CHECK(jsonb_typeof(draft)='object'),
 numeric_checks jsonb NOT NULL, calculation jsonb,
 assistance jsonb NOT NULL, explanation_review text NOT NULL CHECK(explanation_review='not_reviewed'),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,session_id,id),
 FOREIGN KEY(user_id,session_id) REFERENCES learning_sessions(user_id,id) ON DELETE CASCADE
);
CREATE TABLE learning_self_reviews (
 user_id text NOT NULL, session_id uuid NOT NULL, id uuid NOT NULL, submission_id uuid NOT NULL,
 criterion_id text NOT NULL, level integer NOT NULL CHECK(level BETWEEN 0 AND 2), basis text NOT NULL,
 supersedes_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,session_id,id),
 FOREIGN KEY(user_id,session_id,submission_id) REFERENCES learning_submissions(user_id,session_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,session_id,supersedes_id) REFERENCES learning_self_reviews(user_id,session_id,id)
);
CREATE TABLE learning_writes (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, request_id uuid NOT NULL,
 session_id uuid NOT NULL, revision integer NOT NULL, payload_hash text NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,request_id),
 FOREIGN KEY(user_id,session_id) REFERENCES learning_sessions(user_id,id) ON DELETE CASCADE
);
CREATE INDEX learning_sessions_recent ON learning_sessions(user_id,archived,updated_at DESC);
CREATE INDEX learning_submissions_history ON learning_submissions(user_id,session_id,created_at);
CREATE INDEX learning_reviews_history ON learning_self_reviews(user_id,session_id,submission_id,criterion_id,created_at);
