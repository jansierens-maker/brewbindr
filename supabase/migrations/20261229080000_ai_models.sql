-- The AI model per function: the app admin chooses it under Beheer (AI models).
--
-- ai_function_settings holds one row per AI function whose model was chosen; no row means the
-- app's default. Model names are not checked here: the API only calls models from its own list
-- (api/_lib/aiModels.ts) and uses the default for any other name.
--
-- start_ai_call() also returns the choice, so a request needs no extra round trip.
-- finish_ai_call() also records the tokens; the app version in production calls it without them,
-- which keeps working (both parameters have a default). ai_model_usage() adds up calls and tokens
-- per month, function and model for the cost estimate.
-- Idempotent.

CREATE TABLE IF NOT EXISTS ai_function_settings (
  endpoint TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  -- NULL: no fallback
  fallback_model TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_function_settings_endpoint_check') THEN
    ALTER TABLE ai_function_settings ADD CONSTRAINT ai_function_settings_endpoint_check CHECK (endpoint IN
      ('generate-recipe', 'analyze-recipe', 'analyze-tasting', 'estimate-colour', 'read-lot', 'translate-items'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_function_settings_model_check') THEN
    ALTER TABLE ai_function_settings ADD CONSTRAINT ai_function_settings_model_check CHECK (
      model ~ '^[a-z0-9][a-z0-9.-]{0,59}$' AND fallback_model ~ '^[a-z0-9][a-z0-9.-]{0,59}$' AND fallback_model <> model);
  END IF;
END $$;

ALTER TABLE ai_function_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_function_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE ai_function_settings TO authenticated;

DROP POLICY IF EXISTS "App admin manages AI models" ON ai_function_settings;
CREATE POLICY "App admin manages AI models" ON ai_function_settings FOR ALL TO authenticated
  USING ((SELECT is_admin())) WITH CHECK ((SELECT is_admin()));

ALTER TABLE ai_calls ADD COLUMN IF NOT EXISTS input_tokens INT;
-- Answer and thinking together: both are billed as output
ALTER TABLE ai_calls ADD COLUMN IF NOT EXISTS output_tokens INT;

-- As before, and returns the chosen model and fallback (absent without a choice).
CREATE OR REPLACE FUNCTION public.start_ai_call(p_endpoint TEXT)
RETURNS JSON AS $$
DECLARE
  uid UUID := auth.uid();
  quota JSON;
  new_id BIGINT;
  new_secret UUID;
  choice ai_function_settings;
BEGIN
  IF p_endpoint NOT IN ('generate-recipe', 'analyze-recipe', 'analyze-tasting', 'estimate-colour', 'read-lot', 'translate-items') THEN
    RAISE EXCEPTION 'unknown AI function' USING ERRCODE = '22023';
  END IF;
  quota := public.consume_ai_quota();
  IF uid IS NULL OR NOT (quota->>'allowed')::boolean THEN
    RETURN quota;
  END IF;

  INSERT INTO ai_calls (user_id, endpoint) VALUES (uid, p_endpoint) RETURNING id, secret INTO new_id, new_secret;
  -- Keep the table small
  DELETE FROM ai_calls WHERE created_at < now() - interval '90 days';

  SELECT * INTO choice FROM ai_function_settings WHERE endpoint = p_endpoint;
  RETURN json_strip_nulls(json_build_object('allowed', true, 'used', quota->'used', 'limit', quota->'limit',
    'call_id', new_id, 'secret', new_secret, 'model', choice.model, 'fallback_model', choice.fallback_model));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- As before, with the tokens. The version without them goes: with both, a call without tokens would be ambiguous.
DROP FUNCTION IF EXISTS public.finish_ai_call(BIGINT, UUID, TEXT, TEXT, INT, INT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.finish_ai_call(
  p_id BIGINT, p_secret UUID, p_status TEXT, p_model TEXT DEFAULT NULL, p_duration_ms INT DEFAULT NULL,
  p_attempts INT DEFAULT NULL, p_error_kind TEXT DEFAULT NULL, p_error TEXT DEFAULT NULL,
  p_input_tokens INT DEFAULT NULL, p_output_tokens INT DEFAULT NULL)
RETURNS BOOLEAN AS $$
DECLARE
  uid UUID := auth.uid();
  call_day DATE;
BEGIN
  IF p_status NOT IN ('ok', 'failed') THEN
    RAISE EXCEPTION 'status is ok or failed' USING ERRCODE = '22023';
  END IF;
  UPDATE ai_calls SET
    status = p_status,
    model = left(p_model, 60),
    duration_ms = greatest(0, p_duration_ms),
    attempts = least(10, greatest(0, p_attempts)),
    error_kind = CASE WHEN p_status = 'failed' THEN coalesce(p_error_kind, 'other') END,
    error_message = CASE WHEN p_status = 'failed' THEN left(p_error, 300) END,
    input_tokens = CASE WHEN p_input_tokens >= 0 THEN p_input_tokens END,
    output_tokens = CASE WHEN p_output_tokens >= 0 THEN p_output_tokens END
  WHERE id = p_id AND secret = p_secret AND user_id = uid AND status = 'running'
  RETURNING day INTO call_day;
  IF call_day IS NULL THEN
    RETURN false;
  END IF;
  IF p_status = 'failed' THEN
    UPDATE ai_usage SET count = count - 1 WHERE user_id = uid AND day = call_day AND count > 0;
  END IF;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- App admin: calls and tokens per function and model, this month and the month before.
CREATE OR REPLACE FUNCTION public.ai_model_usage()
RETURNS TABLE (month DATE, endpoint TEXT, model TEXT, calls INT, input_tokens BIGINT, output_tokens BIGINT) AS $$
#variable_conflict use_column
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'only the app admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT date_trunc('month', c.day)::date, c.endpoint, c.model, count(*)::int,
    coalesce(sum(c.input_tokens), 0)::bigint, coalesce(sum(c.output_tokens), 0)::bigint
  FROM ai_calls c
  WHERE c.output_tokens IS NOT NULL
    AND c.day >= (date_trunc('month', now() AT TIME ZONE 'Europe/Brussels') - interval '1 month')::date
  GROUP BY 1, 2, 3
  ORDER BY 1 DESC, 2, 3;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.start_ai_call(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.finish_ai_call(BIGINT, UUID, TEXT, TEXT, INT, INT, TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.ai_model_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_ai_call(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finish_ai_call(BIGINT, UUID, TEXT, TEXT, INT, INT, TEXT, TEXT, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_model_usage() TO authenticated;
