-- Review #224: one permissive policy per table, role and action; guests do not call the helpers
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(11);

-- At most one permissive policy per table, role and action (as the Supabase advisor counts them)
SELECT is(
  (SELECT count(*)::int FROM (
     SELECT p.tablename, r.role, c.cmd
     FROM pg_policies p
     CROSS JOIN LATERAL unnest(CASE WHEN p.roles = '{public}' THEN ARRAY['anon', 'authenticated']::name[] ELSE p.roles END) AS r(role)
     CROSS JOIN LATERAL unnest(CASE WHEN p.cmd = 'ALL' THEN ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] ELSE ARRAY[p.cmd] END) AS c(cmd)
     WHERE p.schemaname = 'public' AND p.permissive = 'PERMISSIVE'
     GROUP BY 1, 2, 3
     HAVING count(*) > 1) d),
  0, 'no table has two permissive policies for the same role and action');

SELECT is(
  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND 'anon' = ANY(roles)
     AND coalesce(qual, '') || coalesce(with_check, '') ~ 'is_admin|get_user_brewery'),
  0, 'no policy for guests calls a helper function');
SELECT is(
  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND roles = '{public}'),
  0, 'every policy names its role');

SELECT ok(NOT has_function_privilege('anon', 'public.is_admin()', 'execute'), 'guests cannot call is_admin()');
SELECT ok(NOT has_function_privilege('anon', 'public.get_user_brewery_id()', 'execute'), 'guests cannot call get_user_brewery_id()');
SELECT ok(NOT has_function_privilege('anon', 'public.get_user_brewery_role()', 'execute'), 'guests cannot call get_user_brewery_role()');
SELECT ok(has_function_privilege('authenticated', 'public.is_admin()', 'execute'), 'signed-in users can call is_admin()');

-- Guests still read the approved library, and nothing else
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000e1', 'e1@test.local');
INSERT INTO recipes (id, data, user_id, brewery_id, status)
  SELECT 'pub1', '{"name":"Public Ale"}', id, brewery_id, 'approved' FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000e1';
INSERT INTO recipes (id, data, user_id, brewery_id, status)
  SELECT 'priv1', '{"name":"Private Ale"}', id, brewery_id, 'private' FROM profiles WHERE id = '00000000-0000-0000-0000-0000000000e1';

SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
SELECT is((SELECT count(*)::int FROM recipes WHERE id IN ('pub1', 'priv1')), 1, 'a guest sees the approved recipe only');
SELECT is((SELECT count(*)::int FROM profiles), 0, 'a guest sees no profiles (and gets no error)');
SELECT is((SELECT count(*)::int FROM brew_logs), 0, 'a guest sees no brews (and gets no error)');
SELECT throws_ok($$SELECT public.is_admin()$$, '42501', NULL, 'a guest calling is_admin() is refused');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
