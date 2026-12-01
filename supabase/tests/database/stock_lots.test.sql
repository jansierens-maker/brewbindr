-- Batches of an ingredient (lot, date, THT/TGT, quantity): rights, limits, photos and cleanup
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(15);

-- Brewery A: a1 admin, a2 brewer, a3 taster. Brewery C: c1 admin.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000002a1', 'lots-admin@test.local'),
  ('00000000-0000-0000-0000-0000000002a2', 'lots-brewer@test.local'),
  ('00000000-0000-0000-0000-0000000002a3', 'lots-taster@test.local'),
  ('00000000-0000-0000-0000-0000000002c1', 'lots-other@test.local');
CREATE TEMP TABLE t AS SELECT
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000002a1') AS brewery_a,
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000002c1') AS brewery_c;
GRANT SELECT ON t TO authenticated;
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'brewer' WHERE id = '00000000-0000-0000-0000-0000000002a2';
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'taster' WHERE id = '00000000-0000-0000-0000-0000000002a3';
INSERT INTO cultures (id, data, user_id, brewery_id) SELECT 'lots-c1', '{"name":"US-05"}', '00000000-0000-0000-0000-0000000002a1', brewery_a FROM t;
INSERT INTO cultures (id, data, user_id, brewery_id) SELECT 'lots-c2', '{"name":"S-04"}', '00000000-0000-0000-0000-0000000002a1', brewery_a FROM t;

-- The admin
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO stock_lots (id, brewery_id, ingredient_type, ingredient_id, lot, date, date_kind, quantity)
    SELECT 'lots-l1', brewery_a, 'culture', 'lots-c1', 'G0921', '2027-03-31', 'use_by', 2 FROM t$$,
  'the admin adds a batch with lot, use-by date and quantity');
SELECT throws_ok(
  $$INSERT INTO stock_lots (brewery_id, ingredient_type, ingredient_id, date_kind) SELECT brewery_a, 'culture', 'lots-c1', 'expiry' FROM t$$,
  '23514', NULL, 'the date is a best-before or a use-by date');
SELECT throws_ok(
  $$INSERT INTO stock_lots (brewery_id, ingredient_type, ingredient_id, quantity) SELECT brewery_a, 'culture', 'lots-c1', -1 FROM t$$,
  '23514', NULL, 'a quantity is not negative');
SELECT throws_ok(
  $$INSERT INTO stock_lots (brewery_id, ingredient_type, ingredient_id) SELECT brewery_c, 'culture', 'lots-c1' FROM t$$,
  '42501', NULL, 'not in another brewery');
UPDATE stock_lots SET quantity = 1, ingredient_id = 'lots-c2' WHERE id = 'lots-l1';
SELECT is((SELECT quantity::text || ' ' || ingredient_id FROM stock_lots WHERE id = 'lots-l1'), '1 lots-c1',
  'the quantity changes, the ingredient does not');
SELECT lives_ok(
  $$INSERT INTO photos (id, brewery_id, kind, target_type, target_id, bytes)
    SELECT '00000000-0000-0000-0000-0000000002f1', brewery_a, 'ingredient', 'stock_lot', 'lots-l1', 1000 FROM t$$,
  'a batch gets a packaging photo');
INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'ingredient', 'stock_lot', 'lots-l1', 1000 FROM t;
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'ingredient', 'stock_lot', 'lots-l1', 1000 FROM t$$,
  'P0001', 'photo_item_limit', 'at most 2 photos per batch');
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'ingredient', 'stock_lot', 'no-such-lot', 1000 FROM t$$,
  '42501', NULL, 'no photo for a batch that does not exist');
INSERT INTO stock_lots (brewery_id, ingredient_type, ingredient_id) SELECT brewery_a, 'culture', 'lots-c2' FROM t, generate_series(1, 20);
SELECT throws_ok(
  $$INSERT INTO stock_lots (brewery_id, ingredient_type, ingredient_id) SELECT brewery_a, 'culture', 'lots-c2' FROM t$$,
  'P0001', 'stock_lot_limit', 'at most 20 batches per ingredient');
RESET ROLE;

-- The brewer reads, changes nothing
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002a2","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT date_kind FROM stock_lots WHERE id = 'lots-l1'), 'use_by', 'a brewer sees the batches');
UPDATE stock_lots SET quantity = 9 WHERE id = 'lots-l1';
SELECT throws_ok(
  $$INSERT INTO stock_lots (brewery_id, ingredient_type, ingredient_id) SELECT brewery_a, 'culture', 'lots-c1' FROM t$$,
  '42501', NULL, 'a brewer cannot add a batch');
RESET ROLE;
SELECT is((SELECT quantity FROM stock_lots WHERE id = 'lots-l1'), 1::numeric, 'nor change one');

-- The taster sees nothing
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002a3","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM stock_lots), 0, 'a taster does not see batches');
RESET ROLE;

-- Cleanup: an ingredient takes its batches along, a batch its photos
SELECT set_config('request.jwt.claims', '', true);
DELETE FROM cultures WHERE id = 'lots-c1';
SELECT is((SELECT count(*)::int FROM stock_lots WHERE ingredient_id = 'lots-c1'), 0, 'deleting an ingredient deletes its batches');
SELECT is((SELECT count(*)::int FROM photos WHERE target_id = 'lots-l1'), 0, 'and their photos (files go to the trash)');

SELECT * FROM finish();
ROLLBACK;
