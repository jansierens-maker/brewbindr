-- The AI model per function: who may choose it, what start_ai_call returns, tokens and the usage per model
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(15);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000004a1', 'model-user@test.local'),
  ('00000000-0000-0000-0000-0000000004c1', 'model-admin@test.local');
UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-0000000004c1';
DELETE FROM ai_function_settings;
DELETE FROM ai_calls;

SELECT is(
  (SELECT count(*)::int FROM information_schema.role_table_grants WHERE table_name = 'ai_function_settings' AND grantee = 'anon'),
  0, 'guests cannot reach the settings');
SELECT is((SELECT count(*)::int FROM pg_proc WHERE proname = 'finish_ai_call'), 1, 'one version of finish_ai_call');

-- The app admin chooses
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000004c1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$INSERT INTO ai_function_settings (endpoint, model, fallback_model) VALUES ('read-lot', 'gemini-3.6-flash', 'gemini-3.5-flash-lite')$$,
  'the app admin chooses a model');
SELECT lives_ok($$INSERT INTO ai_function_settings (endpoint, model) VALUES ('generate-recipe', 'gemini-3.8-flash')$$, 'a fallback is optional');
SELECT throws_ok($$INSERT INTO ai_function_settings (endpoint, model) VALUES ('poem', 'gemini-3.8-flash')$$, '23514', NULL, 'only known AI functions');
SELECT throws_ok($$UPDATE ai_function_settings SET fallback_model = model WHERE endpoint = 'read-lot'$$, '23514', NULL, 'the fallback is another model');
RESET ROLE;

-- A user
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000004a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM ai_function_settings), 0, 'a user does not see the settings');
SELECT throws_ok($$INSERT INTO ai_function_settings (endpoint, model) VALUES ('analyze-recipe', 'gemini-3.8-flash')$$, '42501', NULL, 'a user cannot choose');
CREATE TEMP TABLE m1 AS SELECT public.start_ai_call('read-lot') AS r;
CREATE TEMP TABLE m2 AS SELECT public.start_ai_call('analyze-recipe') AS r;
SELECT is((SELECT (r->>'model') || ',' || (r->>'fallback_model') FROM m1), 'gemini-3.6-flash,gemini-3.5-flash-lite', 'a call gets the chosen models');
SELECT is((SELECT r->>'model' FROM m2), NULL, 'none without a choice: the app uses its default');
SELECT ok(public.finish_ai_call(p_id => (SELECT (r->>'call_id')::bigint FROM m1), p_secret => (SELECT (r->>'secret')::uuid FROM m1), p_status => 'ok',
  p_model => 'gemini-3.6-flash', p_input_tokens => 1000, p_output_tokens => 200), 'a call is finished with its tokens');
SELECT ok(public.finish_ai_call(p_id => (SELECT (r->>'call_id')::bigint FROM m2), p_secret => (SELECT (r->>'secret')::uuid FROM m2), p_status => 'ok',
  p_model => 'gemini-3.8-flash', p_duration_ms => 10, p_attempts => 1, p_error_kind => NULL, p_error => NULL),
  'and without them, as the previous app version does');
SELECT throws_ok($$SELECT * FROM public.ai_model_usage()$$, '42501', NULL, 'only the app admin sees the usage per model');
RESET ROLE;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000004c1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM public.ai_model_usage()), 1, 'only calls with tokens count');
SELECT is((SELECT endpoint || ':' || model || ':' || calls || ':' || input_tokens || ':' || output_tokens FROM public.ai_model_usage()),
  'read-lot:gemini-3.6-flash:1:1000:200', 'calls and tokens per function and model');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
