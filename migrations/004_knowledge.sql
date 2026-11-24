CREATE TABLE knowledge_domains (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 id uuid NOT NULL, title text NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=1000),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,id)
);
CREATE TABLE knowledge_nodes (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, id uuid NOT NULL, domain_id uuid NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 summary text NOT NULL DEFAULT '' CHECK(length(summary)<=1000),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,id), FOREIGN KEY(user_id,domain_id) REFERENCES knowledge_domains(user_id,id)
);
CREATE TABLE knowledge_notes (
 user_id text NOT NULL, id uuid NOT NULL, node_id uuid NOT NULL,
 content_format text NOT NULL CHECK(content_format='markdown-math'),
 format_version integer NOT NULL CHECK(format_version=1),
 body_source text NOT NULL DEFAULT '' CHECK(length(body_source)<=50000),
 PRIMARY KEY(user_id,id), UNIQUE(user_id,node_id),
 FOREIGN KEY(user_id,node_id) REFERENCES knowledge_nodes(user_id,id) ON DELETE CASCADE
);
CREATE TABLE knowledge_sources (
 user_id text NOT NULL, id uuid NOT NULL, node_id uuid NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 url text NOT NULL CHECK(length(url)<=2048 AND url ~* '^https?://'),
 locator text NOT NULL DEFAULT '' CHECK(length(locator)<=200),
 purpose text NOT NULL DEFAULT '' CHECK(length(purpose)<=1000),
 position integer NOT NULL CHECK(position>=0),
 PRIMARY KEY(user_id,id), FOREIGN KEY(user_id,node_id) REFERENCES knowledge_nodes(user_id,id) ON DELETE CASCADE
);
CREATE TABLE knowledge_relations (
 user_id text NOT NULL, id uuid NOT NULL, from_id uuid NOT NULL, to_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('prerequisite','related','application')),
 reason text NOT NULL DEFAULT '' CHECK(length(reason)<=1000),
 PRIMARY KEY(user_id,id), UNIQUE(user_id,from_id,to_id,kind), CHECK(from_id<>to_id),
 FOREIGN KEY(user_id,from_id) REFERENCES knowledge_nodes(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,to_id) REFERENCES knowledge_nodes(user_id,id) ON DELETE CASCADE
);
CREATE TABLE knowledge_revisions (
 user_id text NOT NULL, node_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
 snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,node_id,revision),
 FOREIGN KEY(user_id,node_id) REFERENCES knowledge_nodes(user_id,id) ON DELETE CASCADE
);
CREATE TABLE knowledge_writes (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 request_id uuid NOT NULL, payload_hash text NOT NULL, result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,request_id)
);
CREATE INDEX knowledge_nodes_domain ON knowledge_nodes(user_id,domain_id,updated_at DESC);
CREATE INDEX knowledge_sources_node ON knowledge_sources(user_id,node_id);
CREATE INDEX knowledge_relations_target ON knowledge_relations(user_id,to_id);
