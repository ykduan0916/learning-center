-- D43/D44/D45: explicit per-request preview, reference-only context and archive.
CREATE TABLE recommendation_requests (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 id uuid NOT NULL, payload_hash text NOT NULL CHECK(length(payload_hash)=64),
 packet_hash text NOT NULL CHECK(length(packet_hash)=64),
 state text NOT NULL CHECK(state IN ('pending','succeeded','failed','cancelled','expired')),
 code text, model text NOT NULL, prompt_version text NOT NULL,
 parameters jsonb NOT NULL, usage jsonb,
 dependencies text[] NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '120 seconds',
 finished_at timestamptz, PRIMARY KEY(user_id,id)
);
CREATE UNIQUE INDEX recommendation_one_pending ON recommendation_requests(user_id) WHERE state='pending';
CREATE TABLE recommendation_batches (
 user_id text NOT NULL, id uuid NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 archived boolean NOT NULL DEFAULT false,
 scope_hash text NOT NULL CHECK(length(scope_hash)=64),
 source_refs jsonb NOT NULL CHECK(jsonb_typeof(source_refs)='array'),
 dependencies text[] NOT NULL,
 answer jsonb, invalidation text,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,id),
 FOREIGN KEY(user_id,id) REFERENCES recommendation_requests(user_id,id) ON DELETE CASCADE,
 CHECK((answer IS NOT NULL AND invalidation IS NULL) OR (answer IS NULL AND invalidation IS NOT NULL))
);
CREATE INDEX recommendation_history ON recommendation_batches(user_id,created_at DESC,id);
CREATE TABLE recommendation_feedback (
 user_id text NOT NULL,batch_id uuid NOT NULL,material_key text NOT NULL,
 reason text CHECK(reason IN ('basic','hard','learned','irrelevant','no_time')),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,batch_id,material_key),
 FOREIGN KEY(user_id,batch_id) REFERENCES recommendation_batches(user_id,id) ON DELETE CASCADE
);
CREATE FUNCTION invalidate_recommendation_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u text; keys text[]; r jsonb;
BEGIN
 r := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 u := r->>'user_id'; keys := ARRAY[]::text[];
 IF TG_TABLE_NAME='learner_profiles' THEN
  IF TG_OP='DELETE' THEN keys:=ARRAY['time:'||u,'current-goal:'||u];
  ELSE
   IF (OLD.weekly_minutes,OLD.session_style,OLD.conditions) IS DISTINCT FROM (NEW.weekly_minutes,NEW.session_style,NEW.conditions) THEN keys:=array_append(keys,'time:'||u); END IF;
   IF OLD.current_goal_id IS DISTINCT FROM NEW.current_goal_id THEN keys:=array_append(keys,'current-goal:'||u); END IF;
  END IF;
 ELSIF TG_TABLE_NAME='learning_goals' THEN
  IF TG_OP='UPDATE' AND (OLD.topic,OLD.outcome,OLD.familiarity) IS NOT DISTINCT FROM (NEW.topic,NEW.outcome,NEW.familiarity) THEN RETURN NEW; END IF;
  keys:=ARRAY['goal:'||(r->>'id')];
 ELSIF TG_TABLE_NAME='learning_memories' THEN keys:=ARRAY['memory:'||(r->>'id')];
 ELSIF TG_TABLE_NAME='knowledge_nodes' THEN keys:=ARRAY['note:'||(r->>'id')];
 ELSIF TG_TABLE_NAME='knowledge_notes' THEN keys:=ARRAY['note:'||(r->>'node_id')];
 ELSIF TG_TABLE_NAME='knowledge_sources' THEN keys:=ARRAY['source:'||(r->>'id')];
 ELSIF TG_TABLE_NAME='learning_routes' THEN keys:=ARRAY['route:'||(r->>'id')];
 ELSIF TG_TABLE_NAME IN ('route_plans','route_steps') THEN keys:=ARRAY['route:'||(r->>'route_id')];
 ELSIF TG_TABLE_NAME='learning_sessions' THEN
  IF TG_OP='UPDATE' AND OLD.archived IS NOT DISTINCT FROM NEW.archived THEN RETURN NEW; END IF;
  keys:=ARRAY['session:'||(r->>'id')];
 ELSE keys:=ARRAY['session:'||(r->>'session_id')];
 END IF;
 IF cardinality(keys)=0 THEN RETURN COALESCE(NEW,OLD); END IF;
 PERFORM 1 FROM "user" WHERE id=u FOR UPDATE;
 UPDATE recommendation_batches SET answer=NULL,invalidation=CASE WHEN TG_OP='DELETE' THEN 'source_deleted' ELSE 'source_changed' END,revision=revision+1 WHERE user_id=u AND dependencies&&keys AND answer IS NOT NULL;
 UPDATE recommendation_requests SET state='cancelled',code='SOURCE_CHANGED',finished_at=now() WHERE user_id=u AND dependencies&&keys AND state='pending';
 RETURN COALESCE(NEW,OLD);
END $$;
CREATE TRIGGER recommendation_profile BEFORE UPDATE OR DELETE ON learner_profiles FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_goal BEFORE UPDATE OR DELETE ON learning_goals FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_memory BEFORE UPDATE OR DELETE ON learning_memories FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_node BEFORE UPDATE OR DELETE ON knowledge_nodes FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_note BEFORE UPDATE OR DELETE ON knowledge_notes FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_source BEFORE UPDATE OR DELETE ON knowledge_sources FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_route BEFORE UPDATE OR DELETE ON learning_routes FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_plan BEFORE UPDATE OR DELETE ON route_plans FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_step BEFORE UPDATE OR DELETE ON route_steps FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_session BEFORE UPDATE OR DELETE ON learning_sessions FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_submission BEFORE UPDATE OR DELETE ON learning_submissions FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_calculation BEFORE UPDATE OR DELETE ON learning_runs FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
CREATE TRIGGER recommendation_code BEFORE UPDATE OR DELETE ON learning_code_runs FOR EACH ROW EXECUTE FUNCTION invalidate_recommendation_source();
