-- Public source processing is separate from private learning records.
CREATE TABLE content_source_state (
 source_id text PRIMARY KEY,
 definition_hash text NOT NULL,
 checked_at timestamptz,
 next_check_at timestamptz NOT NULL DEFAULT now(),
 snapshot_id text,
 previous_snapshot_id text,
 etag text NOT NULL DEFAULT '', last_modified text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','checking','ready','unchanged','limited','failed')),
 error_code text, attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 requested_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE content_source_snapshots (
 id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{64}$'),
 source_id text NOT NULL REFERENCES content_source_state(source_id),
 document jsonb NOT NULL CHECK(jsonb_typeof(document)='object'),
 raw_body text NOT NULL CHECK(octet_length(raw_body)<=2097152),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE content_source_state ADD CONSTRAINT content_source_snapshot_fk FOREIGN KEY(snapshot_id) REFERENCES content_source_snapshots(id);
ALTER TABLE content_source_state ADD CONSTRAINT content_previous_snapshot_fk FOREIGN KEY(previous_snapshot_id) REFERENCES content_source_snapshots(id);
CREATE TABLE content_generation_jobs (
 id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{64}$'),
 snapshot_id text NOT NULL REFERENCES content_source_snapshots(id),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','review','failed','superseded')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 error_code text, usage jsonb, context jsonb,
 processor_version text NOT NULL DEFAULT 'public-teaching-v1',
 history jsonb NOT NULL DEFAULT '[]'::jsonb,
 started_at timestamptz, finished_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE content_teaching_drafts (
 id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{64}$'),
 job_id text NOT NULL REFERENCES content_generation_jobs(id),
 lesson_id text NOT NULL CHECK(lesson_id ~ '^public-[a-z0-9-]{1,100}$'),
 snapshot_id text NOT NULL REFERENCES content_source_snapshots(id),
 draft jsonb NOT NULL CHECK(jsonb_typeof(draft)='object'),
 status text NOT NULL DEFAULT 'review' CHECK(status IN ('review','published','rejected')),
 review_note text, reviewed_at timestamptz, reviewed_by text,
 edit_history jsonb NOT NULL DEFAULT '[]'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(job_id,lesson_id)
);
CREATE TABLE content_publications (
 id text PRIMARY KEY REFERENCES content_teaching_drafts(id),
 lesson_id text NOT NULL, version text NOT NULL,
 snapshot_id text NOT NULL REFERENCES content_source_snapshots(id),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object'),
 domain_ids jsonb NOT NULL CHECK(jsonb_typeof(domain_ids)='array'),
 topic_labels jsonb NOT NULL CHECK(jsonb_typeof(topic_labels)='array'),
 review_note text NOT NULL, reviewed_by text NOT NULL, published_at timestamptz NOT NULL DEFAULT now(),
 active boolean NOT NULL DEFAULT true,
 UNIQUE(lesson_id,version)
);
CREATE UNIQUE INDEX content_active_lesson ON content_publications(lesson_id) WHERE active;
CREATE INDEX content_generation_queue ON content_generation_jobs(status,created_at);
CREATE INDEX content_review_queue ON content_teaching_drafts(status,created_at);
