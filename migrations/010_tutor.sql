-- D41/D42: requests contain no private question/answer. Successful Q&A is separate.
CREATE TABLE tutor_requests (
  user_id text NOT NULL,
  id uuid NOT NULL,
  session_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  payload_hash text NOT NULL CHECK (length(payload_hash)=64),
  packet_hash text NOT NULL CHECK (length(packet_hash)=64),
  state text NOT NULL CHECK (state IN ('pending','succeeded','failed','cancelled','expired')),
  code text,
  model text NOT NULL,
  prompt_version text NOT NULL,
  parameters jsonb NOT NULL,
  usage jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '120 seconds',
  finished_at timestamptz,
  PRIMARY KEY (user_id,id),
  UNIQUE (user_id,session_id,id),
  FOREIGN KEY (user_id,session_id) REFERENCES learning_sessions(user_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX tutor_one_pending ON tutor_requests(user_id,session_id) WHERE state='pending';
CREATE TABLE tutor_answers (
  user_id text NOT NULL,
  session_id uuid NOT NULL,
  id uuid NOT NULL,
  snapshot_id text NOT NULL REFERENCES teaching_snapshots(id),
  saved_revision integer NOT NULL,
  intent text NOT NULL CHECK (intent IN ('explain','hint','review','demonstrate')),
  input jsonb NOT NULL,
  used_help_ids jsonb NOT NULL,
  answer jsonb NOT NULL,
  packet_hash text NOT NULL,
  model text NOT NULL,
  prompt_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,id),
  FOREIGN KEY (user_id,session_id,id) REFERENCES tutor_requests(user_id,session_id,id) ON DELETE CASCADE
);
CREATE INDEX tutor_answers_session ON tutor_answers(user_id,session_id,created_at DESC,id);
