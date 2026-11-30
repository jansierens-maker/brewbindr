-- Photos: who sees and adds them, the limits, and the trash when a photo or its item goes
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(25);

-- Brewery A: a1 admin, a2 taster, a3 brewer. Brewery C: c1 admin.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'admin-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 'taster-a@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', 'brewer-a@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin-c@test.local');
CREATE TEMP TABLE t AS SELECT
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000a1') AS brewery_a,
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000c1') AS brewery_c;
GRANT SELECT ON t TO authenticated;
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'taster'
  WHERE id = '00000000-0000-0000-0000-0000000000a2';
UPDATE profiles SET brewery_id = (SELECT brewery_a FROM t), brewery_role = 'brewer'
  WHERE id = '00000000-0000-0000-0000-0000000000a3';

INSERT INTO tasting_notes (id, data, user_id, brewery_id) SELECT 'n2', '{}', '00000000-0000-0000-0000-0000000000a2', brewery_a FROM t;
INSERT INTO tasting_notes (id, data, user_id, brewery_id) SELECT 'n3', '{}', '00000000-0000-0000-0000-0000000000a3', brewery_a FROM t;
INSERT INTO fermentables (id, data, user_id, brewery_id) SELECT 'f1', '{"name":"Pils"}', '00000000-0000-0000-0000-0000000000a1', brewery_a FROM t;
INSERT INTO photos (id, brewery_id, kind, target_type, target_id, bytes)
  SELECT '00000000-0000-0000-0000-00000000f001', brewery_a, 'ingredient', 'fermentable', 'f1', 1000 FROM t;

SELECT is(public.photo_path('00000000-0000-0000-0000-000000000001', 'tasting', '00000000-0000-0000-0000-00000000000f', 'image/webp', TRUE),
  '00000000-0000-0000-0000-000000000001/tasting/00000000-0000-0000-0000-00000000000f_thumb.webp', 'thumbnail path');

-- The taster
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO photos (id, brewery_id, kind, target_type, target_id, bytes)
    SELECT '00000000-0000-0000-0000-0000000000b1', brewery_a, 'tasting', 'tasting_note', 'n2', 200000 FROM t$$,
  'a taster adds a photo to their own note');
SELECT is((SELECT created_by FROM photos WHERE id = '00000000-0000-0000-0000-0000000000b1'),
  '00000000-0000-0000-0000-0000000000a2'::uuid, 'the uploader is the caller');
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'tasting', 'tasting_note', 'n3', 1000 FROM t$$,
  '42501', NULL, 'a taster cannot add a photo to a colleague''s note');
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'tasting', 'tasting_note', 'n2', 700000 FROM t$$,
  '23514', NULL, 'a photo is at most 600 kB');
SELECT is((SELECT count(*)::int FROM photos WHERE kind = 'ingredient'), 0, 'a taster does not see ingredient photos');
SELECT ok(public.photo_upload_allowed((SELECT brewery_a FROM t)::text || '/tasting/00000000-0000-0000-0000-0000000000b1.webp'),
  'the uploader may upload the photo file');
SELECT ok(public.photo_upload_allowed((SELECT brewery_a FROM t)::text || '/tasting/00000000-0000-0000-0000-0000000000b1_thumb.webp'),
  'and its thumbnail');
SELECT ok(NOT public.photo_upload_allowed((SELECT brewery_a FROM t)::text || '/label/00000000-0000-0000-0000-0000000000b1.webp'),
  'but not at another path');
UPDATE photos SET bytes = 1, ai = '{"ebc":14}' WHERE id = '00000000-0000-0000-0000-0000000000b1';
SELECT is((SELECT bytes FROM photos WHERE id = '00000000-0000-0000-0000-0000000000b1'), 200000, 'the size cannot be changed');
SELECT is((SELECT ai->>'ebc' FROM photos WHERE id = '00000000-0000-0000-0000-0000000000b1'), '14', 'the AI estimate can');
INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'tasting', 'tasting_note', 'n2', 1000 FROM t;
INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'tasting', 'tasting_note', 'n2', 1000 FROM t;
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'tasting', 'tasting_note', 'n2', 1000 FROM t$$,
  'P0001', 'photo_item_limit', 'at most 3 photos per tasting note');
RESET ROLE;

-- The brewer: no ingredient photos
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM photos WHERE kind = 'ingredient'), 1, 'a brewer sees ingredient photos');
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'ingredient', 'fermentable', 'f1', 1000 FROM t$$,
  '42501', NULL, 'a brewer cannot add ingredient photos');
DELETE FROM photos WHERE id = '00000000-0000-0000-0000-0000000000b1';
RESET ROLE;
SELECT is((SELECT count(*)::int FROM photos WHERE id = '00000000-0000-0000-0000-0000000000b1'), 1,
  'a brewer cannot delete a colleague''s tasting photo');

-- Another brewery sees nothing
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM photos), 0, 'another brewery sees no photos');
SELECT ok(NOT public.photo_can_read((SELECT brewery_a FROM t), 'tasting'), 'nor their files');
RESET ROLE;

-- Limit per brewery (set as the system, without a signed-in user)
SELECT set_config('request.jwt.claims', '', true);
UPDATE breweries SET photo_limit = 4 WHERE id = (SELECT brewery_a FROM t);
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'tasting', 'tasting_note', 'n3', 1000 FROM t$$,
  'P0001', 'photo_limit_reached', 'the brewery limit holds');

-- The brewery admin deletes the taster's note: its photos go to the trash
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DELETE FROM tasting_notes WHERE id = 'n2';
SELECT is((SELECT count(*)::int FROM photos WHERE target_id = 'n2'), 0, 'deleting a note deletes its photos');
SELECT is((SELECT count(*)::int FROM photo_trash), 6, 'their files and thumbnails are queued for removal');
UPDATE breweries SET photo_limit = 5000 WHERE id = (SELECT brewery_a FROM t);
SELECT ok(public.photo_remove_allowed((SELECT brewery_a FROM t)::text || '/tasting/00000000-0000-0000-0000-0000000000b1.webp'),
  'a member may remove a trashed file');
RESET ROLE;
SELECT is((SELECT photo_limit FROM breweries WHERE id = (SELECT brewery_a FROM t)), 4, 'a brewery admin cannot raise the photo limit');

-- App admin: sees the use of every brewery and changes a limit
SELECT throws_ok($$SELECT public.admin_set_photo_limit((SELECT brewery_a FROM t), 300)$$, '42501', NULL,
  'a brewery admin cannot use the app admin function');
SELECT set_config('request.jwt.claims', '', true);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000ad', 'app-admin@test.local');
UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-0000000000ad';
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT public.admin_set_photo_limit((SELECT brewery_a FROM t), 300);
SELECT is((SELECT photo_limit FROM public.admin_photo_usage() WHERE brewery_id = (SELECT brewery_a FROM t)), 300,
  'an app admin changes a brewery''s photo limit');
SELECT is((SELECT photo_count FROM public.admin_photo_usage() WHERE brewery_id = (SELECT brewery_a FROM t)), 1::bigint,
  'and sees how many photos it has');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
