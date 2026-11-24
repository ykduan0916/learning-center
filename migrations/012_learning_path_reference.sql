-- A plan reference connects existing attempts to a confirmed route version.
-- No cascading deletion: attempts and outcomes remain independent of plans.
ALTER TABLE learning_sessions ADD COLUMN path_reference jsonb;
ALTER TABLE learning_sessions ADD CONSTRAINT learning_path_reference_shape CHECK (
 path_reference IS NULL OR (
  jsonb_typeof(path_reference) = 'object'
  AND path_reference ? 'routeId' AND path_reference ? 'version'
  AND jsonb_typeof(path_reference->'routeId') = 'string'
  AND (path_reference->>'routeId') ~ '^[0-9a-f-]{36}$'
  AND jsonb_typeof(path_reference->'version') = 'number'
  AND (path_reference->>'version') ~ '^[1-9][0-9]*$'
  AND (path_reference - 'routeId' - 'version') = '{}'::jsonb
 )
);
CREATE INDEX learning_sessions_path ON learning_sessions(user_id,(path_reference->>'routeId')) WHERE path_reference IS NOT NULL;
