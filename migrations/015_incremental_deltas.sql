-- D73 / M3-09: Item-level incremental feed cursor and structured Delta evolution patches.
-- Strictly additive migration: zero changes to existing 47 tables.
CREATE TABLE content_feed_items (
  id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{64}$'),
  source_id text NOT NULL REFERENCES content_source_state(source_id) ON DELETE CASCADE,
  item_key text NOT NULL,
  title text NOT NULL,
  url text NOT NULL,
  published_at timestamptz,
  summary text NOT NULL DEFAULT '',
  authors jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(authors) = 'array'),
  content_hash text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source_id, item_key)
);

CREATE TABLE content_delta_patches (
  id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{64}$'),
  source_id text NOT NULL REFERENCES content_source_state(source_id) ON DELETE CASCADE,
  feed_item_id text REFERENCES content_feed_items(id) ON DELETE SET NULL,
  domain_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(domain_ids) = 'array'),
  target_course_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(target_course_ids) = 'array'),
  target_lesson_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(target_lesson_ids) = 'array'),
  authority_tier text NOT NULL DEFAULT 'S2' CHECK(authority_tier IN ('S1', 'S2', 'S3')),
  change_kind text NOT NULL DEFAULT 'new_research' CHECK(change_kind IN ('new_research', 'new_release', 'standard_update', 'policy_shift', 'correction')),
  title text NOT NULL,
  source_url text NOT NULL,
  published_at timestamptz,
  key_changes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(key_changes) = 'array'),
  prior_delta text NOT NULL DEFAULT '',
  study_takeaway text NOT NULL DEFAULT '',
  synthesizer text NOT NULL DEFAULT 'deterministic-extract',
  status text NOT NULL DEFAULT 'review' CHECK(status IN ('review', 'published', 'dismissed')),
  review_note text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX content_feed_items_source_idx ON content_feed_items(source_id, first_seen_at DESC);
CREATE INDEX content_delta_patches_status_idx ON content_delta_patches(status, created_at DESC);
CREATE INDEX content_delta_patches_source_idx ON content_delta_patches(source_id, created_at DESC);
