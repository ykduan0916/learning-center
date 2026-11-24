CREATE TABLE learning_goals (
 id uuid PRIMARY KEY, user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 topic text NOT NULL DEFAULT '', outcome text NOT NULL DEFAULT '',
 familiarity text CHECK (familiarity IN ('new','read','used','deeper')),
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,user_id)
);
CREATE INDEX learning_goals_owner ON learning_goals(user_id);
CREATE TABLE learner_profiles (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 entry text NOT NULL CHECK(entry IN ('goal','materials','explore')),
 background text NOT NULL DEFAULT '', motives text[] NOT NULL DEFAULT '{}',
 weekly_minutes integer CHECK(weekly_minutes BETWEEN 0 AND 10080),
 session_style text CHECK(session_style IN ('short','focused','flexible')),
 materials text CHECK(materials IN ('own','provided','both')), conditions text NOT NULL DEFAULT '',
 current_goal_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(current_goal_id,user_id) REFERENCES learning_goals(id,user_id)
);
CREATE TABLE profile_revisions (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0), snapshot jsonb NOT NULL,
 source text NOT NULL DEFAULT 'user' CHECK(source='user'), created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,revision)
);
CREATE TABLE profile_writes (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 request_id uuid NOT NULL, payload_hash text NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,request_id)
);
