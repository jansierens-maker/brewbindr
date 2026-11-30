-- Review #224: auth.uid() once per query in RLS, and indexes on the foreign keys
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(9);

-- No policy on profiles or tasting_notes calls auth.uid() per row any more
SELECT is(
  (SELECT count(*)::int FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN ('profiles', 'tasting_notes')
      AND (regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                          '\(\s*SELECT\s+auth\.uid\(\)\s+AS\s+uid\s*\)', '', 'gi') ~ 'auth\.uid\(\)')),
  0, 'profiles and tasting_notes policies wrap auth.uid() in a subquery');

SELECT has_index('public', 'brew_logs', 'brew_logs_brewery_id_idx', 'brew_logs.brewery_id is indexed');
SELECT has_index('public', 'tasting_notes', 'tasting_notes_brewery_id_idx', 'tasting_notes.brewery_id is indexed');
SELECT has_index('public', 'profiles', 'profiles_brewery_id_idx', 'profiles.brewery_id is indexed');

-- The rules themselves did not change
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000c1', 'c1@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', 'd1@test.local');

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

SELECT is((SELECT count(*)::int FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000c1'), 1,
  'a user sees their own profile');
SELECT is((SELECT count(*)::int FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000d1'), 0,
  'a user does not see a profile from another brewery');
SELECT lives_ok(
  $$UPDATE profiles SET preferences = preferences WHERE id = auth.uid()$$,
  'a user can update their own profile');
DO $$
DECLARE n INT;
BEGIN
  UPDATE profiles SET preferences = preferences WHERE id = '00000000-0000-0000-0000-0000000000d1';
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('test.updated_other', n::text, true);
END $$;
SELECT is(current_setting('test.updated_other')::int, 0, 'a user cannot update another user''s profile');
SELECT throws_ok(
  $$UPDATE profiles SET role = 'admin' WHERE id = auth.uid()$$,
  'P0001', 'Only admins can change user roles', 'a user cannot make themselves app admin');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
