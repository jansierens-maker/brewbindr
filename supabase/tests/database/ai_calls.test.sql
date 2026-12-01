-- AI usage per call: counting, giving failed calls back (#218), own overview, admin overviews
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(16);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000003a1', 'ai-user@test.local'),
  ('00000000-0000-0000-0000-0000000003b1', 'ai-other@test.local'),
  ('00000000-0000-0000-0000-0000000003c1', 'ai-admin@test.local');
UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-0000000003c1';

SELECT has_table('public', 'ai_calls', 'ai_calls exists');
SELECT is(
  (SELECT count(*)::int FROM information_schema.role_table_grants
   WHERE table_name = 'ai_calls' AND grantee IN ('anon', 'authenticated')),
  0, 'nobody reads or writes ai_calls directly');

-- A user starts and finishes calls
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000003a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE c1 AS SELECT public.start_ai_call('read-lot') AS r;
CREATE TEMP TABLE c2 AS SELECT public.start_ai_call('estimate-colour') AS r;
SELECT ok((SELECT (r->>'allowed')::boolean AND r->>'call_id' IS NOT NULL AND r->>'secret' IS NOT NULL FROM c1), 'start_ai_call counts the request and returns a call');
SELECT is((SELECT (r->>'used')::int FROM c2), 2, 'each start counts toward the daily limit');
SELECT throws_ok($$SELECT public.start_ai_call('poem')$$, '22023', NULL, 'only known AI functions');

SELECT ok(public.finish_ai_call((SELECT (r->>'call_id')::bigint FROM c1), (SELECT (r->>'secret')::uuid FROM c1), 'ok', 'gemini-3.5-flash', 1200, 1),
  'the request that started a call finishes it');
SELECT ok(NOT public.finish_ai_call((SELECT (r->>'call_id')::bigint FROM c1), (SELECT (r->>'secret')::uuid FROM c1), 'failed'),
  'a call is finished only once');
SELECT ok(NOT public.finish_ai_call((SELECT (r->>'call_id')::bigint FROM c2), gen_random_uuid(), 'failed'),
  'not without the secret');
SELECT ok(public.finish_ai_call((SELECT (r->>'call_id')::bigint FROM c2), (SELECT (r->>'secret')::uuid FROM c2), 'failed',
  'gemini-3.5-flash-lite', 50000, 2, 'timeout', 'Timed out after 25 s'), 'a failed call is recorded');
SELECT is((public.my_ai_usage()->>'used_today')::int, 1, 'a failed call is given back to the daily limit (#218)');
SELECT is((SELECT count(*)::int FROM json_array_elements(public.my_ai_usage()->'calls')), 2, 'the own overview shows the calls per function');
SELECT throws_ok($$SELECT * FROM public.ai_problems()$$, '42501', NULL, 'only the app admin sees what went wrong');
RESET ROLE;

-- Another user cannot finish the first user's call
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000003b1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE c3 AS SELECT public.start_ai_call('generate-recipe') AS r;
RESET ROLE;
GRANT SELECT ON c3 TO authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000003a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT ok(NOT public.finish_ai_call((SELECT (r->>'call_id')::bigint FROM c3), (SELECT (r->>'secret')::uuid FROM c3), 'failed'),
  'not another user''s call');
RESET ROLE;

-- The app admin
UPDATE ai_calls SET created_at = now() - interval '10 minutes'
  WHERE user_id = '00000000-0000-0000-0000-0000000003b1';
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000003c1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT calls FROM public.ai_usage_overview() WHERE email = 'ai-user@test.local'), 2, 'the admin sees the usage per user');
SELECT is((SELECT failed FROM public.ai_usage_overview() WHERE email = 'ai-user@test.local'), 1, 'with the failed calls');
SELECT is(
  (SELECT string_agg(status || ':' || coalesce(error_kind, '-'), ',' ORDER BY status) FROM public.ai_problems()
   WHERE email IN ('ai-user@test.local', 'ai-other@test.local')),
  'failed:timeout,stopped:-', 'what went wrong: failed calls and calls that never finished');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
