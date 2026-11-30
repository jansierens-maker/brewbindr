-- Adding to the brewery library: brewery admin, brewmaster or app admin only
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(6);

-- Brewery A: a1 admin, a2 brewmaster, a3 brewer, a4 taster
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'admin-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 'master-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', 'brewer-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a4', 'taster-a@test.local');
CREATE TEMP TABLE t AS SELECT
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000a1') AS brewery_a;
GRANT SELECT ON t TO authenticated;
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'brewmaster'
  WHERE id = '00000000-0000-0000-0000-0000000000a2';
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'brewer'
  WHERE id = '00000000-0000-0000-0000-0000000000a3';
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'taster'
  WHERE id = '00000000-0000-0000-0000-0000000000a4';

-- The brewer
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$INSERT INTO recipes (id, data, user_id, brewery_id, status)
    SELECT 'rb', '{"name":"Brewer Ale"}', auth.uid(), brewery_a, 'private' FROM t$$,
  '42501', NULL, 'a brewer cannot add a recipe');
SELECT throws_ok(
  $$INSERT INTO hops (id, data, user_id, brewery_id, status)
    SELECT 'hb', '{"name":"Brewer Hop"}', auth.uid(), brewery_a, 'private' FROM t$$,
  '42501', NULL, 'a brewer cannot add an ingredient');
RESET ROLE;

-- The taster
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$INSERT INTO waters (id, data, user_id, brewery_id, status)
    SELECT 'wt', '{"name":"Taster Water"}', auth.uid(), brewery_a, 'private' FROM t$$,
  '42501', NULL, 'a taster cannot add a water profile');
RESET ROLE;

-- The brewmaster and the brewery admin can
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO recipes (id, data, user_id, brewery_id, status)
    SELECT 'rm', '{"name":"Master Ale"}', auth.uid(), brewery_a, 'private' FROM t$$,
  'a brewmaster adds a recipe');
RESET ROLE;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO hops (id, data, user_id, brewery_id, status)
    SELECT 'ha', '{"name":"Admin Hop"}', auth.uid(), brewery_a, 'private' FROM t$$,
  'the brewery admin adds an ingredient');
SELECT throws_ok(
  $$INSERT INTO hops (id, data, user_id, brewery_id, status)
    SELECT 'hx', '{"name":"Approved Hop"}', auth.uid(), brewery_a, 'approved' FROM t$$,
  '42501', NULL, 'the brewery admin cannot add an approved item');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
