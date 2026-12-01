-- Review #244: the photo trigger functions and photo_target_exists() are not callable by app users,
-- while adding and deleting photos keeps working
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(17);

SELECT ok(NOT has_function_privilege(r, f, 'EXECUTE'), r || ' cannot execute ' || f)
FROM unnest(ARRAY['anon', 'authenticated']) AS r,
     unnest(ARRAY['public.breweries_guard_photo_limit()', 'public.photos_before_insert()',
                  'public.photos_after_delete()', 'public.delete_item_photos()',
                  'public.photo_target_exists(uuid, text, text)']) AS f;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'admin-a@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin-c@test.local');
CREATE TEMP TABLE t AS SELECT
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000a1') AS brewery_a,
  (SELECT brewery_id FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000c1') AS brewery_c;
GRANT SELECT ON t TO authenticated;
INSERT INTO recipes (id, data, user_id, brewery_id, status)
  SELECT 'ra', '{"name":"House Ale"}', '00000000-0000-0000-0000-0000000000a1', brewery_a, 'private' FROM t;

-- The admin of brewery C cannot probe brewery A
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$SELECT public.photo_target_exists((SELECT brewery_a FROM t), 'recipe', 'ra')$$,
  '42501', NULL, 'photo_target_exists cannot be called directly');
RESET ROLE;

-- The admin of brewery A still adds and deletes a label (insert trigger, policy, delete trigger)
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$INSERT INTO photos (id, brewery_id, kind, target_type, target_id, bytes)
    SELECT '00000000-0000-0000-0000-0000000000e1', brewery_a, 'label', 'recipe', 'ra', 1000 FROM t$$,
  'a photo can still be added');
SELECT is((SELECT created_by FROM photos WHERE id = '00000000-0000-0000-0000-0000000000e1'),
  '00000000-0000-0000-0000-0000000000a1'::uuid, 'the insert trigger still runs');
SELECT throws_ok(
  $$INSERT INTO photos (brewery_id, kind, target_type, target_id, bytes) SELECT brewery_a, 'label', 'recipe', 'nope', 1000 FROM t$$,
  '42501', NULL, 'a photo for an item that does not exist is still refused');
SELECT lives_ok($$DELETE FROM photos WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'a photo can still be deleted');
SELECT is((SELECT count(*)::int FROM photo_trash WHERE path LIKE '%00000000-0000-0000-0000-0000000000e1%'), 2,
  'the delete trigger still queues both files');
RESET ROLE;

-- Deleting the item still removes its photos
INSERT INTO photos (id, brewery_id, kind, target_type, target_id, bytes)
  SELECT '00000000-0000-0000-0000-0000000000e2', brewery_a, 'label', 'recipe', 'ra', 1000 FROM t;
DELETE FROM recipes WHERE id = 'ra';
SELECT is((SELECT count(*)::int FROM photos WHERE id = '00000000-0000-0000-0000-0000000000e2'), 0,
  'deleting the item still deletes its photos');

SELECT * FROM finish();
ROLLBACK;
