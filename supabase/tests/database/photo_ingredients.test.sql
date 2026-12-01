-- Packaging photos of ingredients: lot and best-before, who may set them, and the warning period
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(11);

-- Brewery A: a1 admin, a2 brewer, a3 taster
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000001a1', 'ing-admin@test.local'),
  ('00000000-0000-0000-0000-0000000001a2', 'ing-brewer@test.local'),
  ('00000000-0000-0000-0000-0000000001a3', 'ing-taster@test.local');
CREATE TEMP TABLE t AS SELECT
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000001a1') AS brewery_a;
GRANT SELECT ON t TO authenticated;
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'brewer'
  WHERE id = '00000000-0000-0000-0000-0000000001a2';
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'taster'
  WHERE id = '00000000-0000-0000-0000-0000000001a3';
INSERT INTO hops (id, data, user_id, brewery_id) SELECT 'ing-h1', '{"name":"Saaz"}', '00000000-0000-0000-0000-0000000001a1', brewery_a FROM t;

SELECT is((SELECT expiry_warning_days FROM breweries WHERE id = (SELECT brewery_a FROM t)), 30, 'the warning period starts at 30 days');

-- The brewery admin
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000001a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO photos (id, brewery_id, kind, target_type, target_id, bytes, lot, best_before)
    SELECT '00000000-0000-0000-0000-0000000001f1', brewery_a, 'ingredient', 'hop', 'ing-h1', 1000, 'L2412-07', '2027-03-31' FROM t$$,
  'the admin adds a packaging photo with lot and best-before');
UPDATE photos SET lot = 'L2412-08', best_before = '2027-04-30' WHERE id = '00000000-0000-0000-0000-0000000001f1';
SELECT is((SELECT lot || ' ' || best_before FROM photos WHERE id = '00000000-0000-0000-0000-0000000001f1'),
  'L2412-08 2027-04-30', 'and can correct them later');
SELECT throws_ok(
  $$UPDATE photos SET lot = repeat('x', 61) WHERE id = '00000000-0000-0000-0000-0000000001f1'$$,
  '23514', NULL, 'a lot number is at most 60 characters');
INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'ingredient', 'hop', 'ing-h1', 1000 FROM t;
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'ingredient', 'hop', 'ing-h1', 1000 FROM t$$,
  'P0001', 'photo_item_limit', 'at most 2 photos per ingredient');
UPDATE breweries SET expiry_warning_days = 14 WHERE id = (SELECT brewery_a FROM t);
SELECT is((SELECT expiry_warning_days FROM breweries WHERE id = (SELECT brewery_a FROM t)), 14, 'the admin sets the warning period');
SELECT throws_ok(
  $$UPDATE breweries SET expiry_warning_days = 400 WHERE id = (SELECT brewery_a FROM t)$$,
  '23514', NULL, 'the warning period is at most a year');
RESET ROLE;

-- The brewer sees the best-before dates but changes nothing
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000001a2","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT best_before::text FROM photos WHERE id = '00000000-0000-0000-0000-0000000001f1'), '2027-04-30', 'a brewer sees the best-before date');
UPDATE photos SET best_before = '2030-01-01' WHERE id = '00000000-0000-0000-0000-0000000001f1';
UPDATE breweries SET expiry_warning_days = 90 WHERE id = (SELECT brewery_a FROM t);
RESET ROLE;
SELECT is((SELECT best_before::text FROM photos WHERE id = '00000000-0000-0000-0000-0000000001f1'), '2027-04-30', 'a brewer cannot change it');
SELECT is((SELECT expiry_warning_days FROM breweries WHERE id = (SELECT brewery_a FROM t)), 14, 'nor the warning period');

-- The taster does not see packaging photos
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000001a3","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM photos WHERE target_id = 'ing-h1'), 0, 'a taster does not see packaging photos');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
