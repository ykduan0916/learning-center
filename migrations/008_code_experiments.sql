-- Browser-reported execution evidence, never a server-verified assessment.
CREATE TABLE learning_code_runs (
 user_id text NOT NULL,
 session_id uuid NOT NULL,
 id uuid NOT NULL,
 execution_id uuid NOT NULL,
 payload_hash text NOT NULL CHECK(payload_hash ~ '^[a-f0-9]{64}$'),
 code_hash text NOT NULL CHECK(code_hash ~ '^[a-f0-9]{64}$'),
 provenance text NOT NULL CHECK(provenance='client_reported'),
 report jsonb NOT NULL CHECK(jsonb_typeof(report)='object'),
 dataset jsonb NOT NULL CHECK(jsonb_typeof(dataset)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,session_id,id),
 UNIQUE(user_id,session_id,execution_id),
 FOREIGN KEY(user_id,session_id) REFERENCES learning_sessions(user_id,id) ON DELETE CASCADE
);
CREATE INDEX learning_code_runs_history ON learning_code_runs(user_id,session_id,created_at);
