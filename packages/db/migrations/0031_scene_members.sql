-- 0031_scene_members.sql
--
-- Scenes store what to send, not a state: { target, commands } per member, like a Set entity block,
-- so a member can be a room or a tag and can set one thing alone. And how each apply went.
--
-- The scenes there are go: nothing reads their shape any more.
--
-- Rollback: none. Forward-only; restore a backup taken before the upgrade.

DELETE FROM registry.scenes;
DROP TABLE registry.scene_entities;
ALTER TABLE registry.scenes
  DROP COLUMN unresolved_members,
  ADD COLUMN members jsonb NOT NULL DEFAULT '[]'::jsonb;  -- sceneMembersSchema

CREATE TABLE history.scene_runs (
  time        timestamptz NOT NULL,
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  scene_id    uuid        NOT NULL,
  started_by  jsonb       NOT NULL,                          -- automationRunTriggerSchema
  result      text        NOT NULL,
  duration_ms integer     NOT NULL,
  entities    jsonb       NOT NULL DEFAULT '[]'::jsonb,      -- sceneOutcomeSchema.entities
  CONSTRAINT scene_runs_result CHECK (result IN ('applied', 'partial', 'rolled_back', 'failed'))
);
SELECT create_hypertable('history.scene_runs', by_range('time', INTERVAL '7 days'));
CREATE INDEX scene_runs_scene_id_time_idx ON history.scene_runs (scene_id, time DESC);
SELECT add_retention_policy('history.scene_runs', INTERVAL '30 days');
GRANT SELECT, INSERT, DELETE ON history.scene_runs TO nebula_core;
GRANT SELECT ON history.scene_runs TO nebula_api;
