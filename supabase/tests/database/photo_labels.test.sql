-- Labels: one per recipe or brew; recipe labels follow the recipe rights, brew labels the brew rights
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(6);

-- Brewery A: a1 admin, a2 taster, a3 brewer
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'admin-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 'taster-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', 'brewer-a@test.local');
CREATE TEMP TABLE t AS SELECT
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000a1') AS brewery_a;
GRANT SELECT ON t TO authenticated;
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'taster' WHERE id = '00000000-0000-0000-0000-0000000000a2';
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'brewer' WHERE id = '00000000-0000-0000-0000-0000000000a3';
INSERT INTO recipes (id, data, user_id, brewery_id) SELECT 'label-r1', '{"name":"Saison"}', '00000000-0000-0000-0000-0000000000a1', brewery_a FROM t;
INSERT INTO brew_logs (id, data, user_id, brewery_id) SELECT 'label-b1', '{"recipeId":"label-r1"}', '00000000-0000-0000-0000-0000000000a1', brewery_a FROM t;

-- The brewer
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'label', 'brew_log', 'label-b1', 1000 FROM t$$,
  'a brewer adds a label to a brew');
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'label', 'brew_log', 'label-b1', 1000 FROM t$$,
  'P0001', 'photo_item_limit', 'one label per brew');
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'label', 'recipe', 'label-r1', 1000 FROM t$$,
  '42501', NULL, 'a brewer cannot add a recipe label');
RESET ROLE;

-- The taster sees labels but adds none
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM photos WHERE kind = 'label' AND target_id LIKE 'label-%'), 1, 'a taster sees the labels');
DELETE FROM photos WHERE kind = 'label' AND target_id LIKE 'label-%';
RESET ROLE;
SELECT is((SELECT count(*)::int FROM photos WHERE kind = 'label' AND target_id LIKE 'label-%'), 1, 'a taster cannot delete a label');

-- The admin adds the recipe label
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'label', 'recipe', 'label-r1', 1000 FROM t$$,
  'a brewery admin adds a recipe label');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
