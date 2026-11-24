-- Search is derived data. No private domain or query is enabled by default.
CREATE TABLE search_preferences (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0), selection jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE search_vectors (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 document_key text NOT NULL, parent_key text NOT NULL, source_hash text NOT NULL,
 chunk_index integer NOT NULL CHECK(chunk_index>=0), input_hash text NOT NULL,
 model text NOT NULL CHECK(model='text-embedding-v4'), embedding double precision[] NOT NULL CHECK(array_length(embedding,1)=1024),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,document_key,chunk_index)
);
CREATE INDEX search_vectors_parent ON search_vectors(user_id,parent_key);
-- No query text, note text, account email or credential is logged here.
CREATE TABLE search_cloud_usage (
 id uuid PRIMARY KEY, day date NOT NULL, purpose text NOT NULL CHECK(purpose IN ('query','document')),
 reserved_micros integer NOT NULL CHECK(reserved_micros>0), reserved_tokens integer NOT NULL,
 actual_tokens integer, status text NOT NULL CHECK(status IN ('reserved','ok','failed','exceeded')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX search_cloud_usage_day ON search_cloud_usage(day);
-- Writers and post-call validation share the existing user-row lock; never wait for network.
CREATE FUNCTION invalidate_search_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u text; k text; r jsonb;
BEGIN
 r := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 u := r->>'user_id';
 PERFORM 1 FROM "user" WHERE id=u FOR UPDATE;
 IF TG_TABLE_NAME='knowledge_nodes' THEN k:='note:'||(r->>'id');
 ELSIF TG_TABLE_NAME='knowledge_notes' THEN k:='note:'||(r->>'node_id');
 ELSIF TG_TABLE_NAME='knowledge_sources' THEN
  DELETE FROM search_vectors WHERE user_id=u AND document_key='source:'||(r->>'id'); RETURN COALESCE(NEW,OLD);
 ELSIF TG_TABLE_NAME='learning_routes' THEN k:='route:'||(r->>'id');
 ELSIF TG_TABLE_NAME IN ('route_plans','route_steps') THEN k:='route:'||(r->>'route_id');
 ELSIF TG_TABLE_NAME='learning_sessions' THEN
  IF TG_OP='UPDATE' AND OLD.archived IS NOT DISTINCT FROM NEW.archived THEN RETURN NEW; END IF;
  k:='session:'||(r->>'id');
 ELSE k:='session:'||(r->>'session_id');
 END IF;
 DELETE FROM search_vectors WHERE user_id=u AND parent_key=k;
 RETURN COALESCE(NEW,OLD);
END $$;
CREATE TRIGGER search_node BEFORE UPDATE OR DELETE ON knowledge_nodes FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_note BEFORE UPDATE OR DELETE ON knowledge_notes FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_source BEFORE UPDATE OR DELETE ON knowledge_sources FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_route BEFORE UPDATE OR DELETE ON learning_routes FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_plan BEFORE UPDATE OR DELETE ON route_plans FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_step BEFORE UPDATE OR DELETE ON route_steps FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_session BEFORE UPDATE OR DELETE ON learning_sessions FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_submission BEFORE UPDATE OR DELETE ON learning_submissions FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_calculation BEFORE UPDATE OR DELETE ON learning_runs FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
CREATE TRIGGER search_code BEFORE UPDATE OR DELETE ON learning_code_runs FOR EACH ROW EXECUTE FUNCTION invalidate_search_source();
