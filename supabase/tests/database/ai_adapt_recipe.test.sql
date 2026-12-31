-- Adapting a recipe is an AI function of its own: counted, registered and with its own model
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(7);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000005a1', 'adapt-user@test.local'),
  ('00000000-0000-0000-0000-0000000005c1', 'adapt-admin@test.local');
UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-0000000005c1';
DELETE FROM ai_function_settings;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000005c1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$INSERT INTO ai_function_settings (endpoint, model) VALUES ('adapt-recipe', 'gemini-3.6-flash')$$, 'the app admin chooses its model');
SELECT throws_ok($$INSERT INTO ai_function_settings (endpoint, model) VALUES ('poem', 'gemini-3.6-flash')$$, '23514', NULL, 'other names are still refused');
RESET ROLE;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000005a1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE a1 AS SELECT public.start_ai_call('adapt-recipe') AS r;
SELECT is((SELECT r->>'model' FROM a1), 'gemini-3.6-flash', 'a call starts with the chosen model');
SELECT is((SELECT (r->>'used')::int FROM a1), 1, 'and counts for the daily limit');
SELECT throws_ok($$SELECT public.start_ai_call('poem')$$, '22023', NULL, 'an unknown function does not start');
RESET ROLE;

SELECT is((SELECT endpoint FROM ai_calls WHERE user_id = '00000000-0000-0000-0000-0000000005a1'), 'adapt-recipe', 'the call is registered');
SELECT is(has_function_privilege('anon', 'public.start_ai_call(text)', 'EXECUTE'), false, 'guests cannot start a call');

SELECT * FROM finish();
ROLLBACK;
