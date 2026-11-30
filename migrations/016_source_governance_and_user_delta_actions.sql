-- D74 / M3-10: Source-level governance overrides and per-user Delta self-review ledger.
-- Strictly additive migration: zero changes to existing 49 tables.

CREATE TABLE content_source_governance (
  source_id text PRIMARY KEY REFERENCES content_source_state(source_id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  evolution_mode text NOT NULL DEFAULT 'off' CHECK (
    evolution_mode IN (
      'off',
      'spec_standard',
      'milestone_release',
      'curated_editorial',
      'academic_high_signal'
    )
  ),
  review_note text NOT NULL DEFAULT '' CHECK (length(review_note) <= 1000),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_delta_reviews (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  delta_id text NOT NULL REFERENCES content_delta_patches(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('adopted', 'dismissed')),
  note_id uuid,
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, delta_id)
);

CREATE INDEX user_delta_reviews_user_idx ON user_delta_reviews(user_id, decided_at DESC);
CREATE INDEX user_delta_reviews_delta_idx ON user_delta_reviews(delta_id);
