CREATE TABLE learning_routes (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
 deleted boolean NOT NULL DEFAULT false, max_version integer NOT NULL DEFAULT 0 CHECK(max_version>=0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,id)
);
CREATE TABLE route_plans (
 user_id text NOT NULL, route_id uuid NOT NULL, version integer NOT NULL CHECK(version>=0),
 definition jsonb NOT NULL CHECK(jsonb_typeof(definition)='object'), confirmed_at timestamptz,
 PRIMARY KEY(user_id,route_id,version),
 CHECK ((version=0 AND confirmed_at IS NULL) OR (version>0 AND confirmed_at IS NOT NULL)),
 FOREIGN KEY(user_id,route_id) REFERENCES learning_routes(user_id,id) ON DELETE CASCADE
);
CREATE TABLE route_steps (
 user_id text NOT NULL, route_id uuid NOT NULL, version integer NOT NULL,
 id uuid NOT NULL, stage_id uuid NOT NULL, position integer NOT NULL CHECK(position>=0),
 definition jsonb NOT NULL CHECK(jsonb_typeof(definition)='object'),
 PRIMARY KEY(user_id,route_id,version,id), UNIQUE(user_id,route_id,version,position),
 FOREIGN KEY(user_id,route_id,version) REFERENCES route_plans(user_id,route_id,version) ON DELETE CASCADE
);
CREATE TABLE route_relations (
 user_id text NOT NULL, route_id uuid NOT NULL, version integer NOT NULL,
 id uuid NOT NULL, position integer NOT NULL CHECK(position>=0), from_id uuid NOT NULL, to_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('necessary','recommended','related','application','alternative')),
 basis text NOT NULL, verification text NOT NULL CHECK(verification IN ('unverified','source_checked')), prior_evidence jsonb,
 PRIMARY KEY(user_id,route_id,version,id), CHECK(from_id<>to_id),
 UNIQUE(user_id,route_id,version,from_id,to_id,kind),
 FOREIGN KEY(user_id,route_id,version,from_id) REFERENCES route_steps(user_id,route_id,version,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,route_id,version,to_id) REFERENCES route_steps(user_id,route_id,version,id) ON DELETE CASCADE
);
-- Retain only fingerprints after deletion; restoring cannot silently replace a historical version.
CREATE TABLE route_version_fingerprints (
 user_id text NOT NULL, route_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 content_hash text NOT NULL CHECK(content_hash ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(user_id,route_id,version),
 FOREIGN KEY(user_id,route_id) REFERENCES learning_routes(user_id,id) ON DELETE CASCADE
);
CREATE TABLE route_writes (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 request_id uuid NOT NULL, payload_hash text NOT NULL, result jsonb NOT NULL, affected jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,request_id)
);
CREATE INDEX learning_routes_recent ON learning_routes(user_id,deleted,updated_at DESC);
