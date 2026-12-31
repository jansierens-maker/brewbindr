-- A new AI function: adapting an existing recipe ("adapt-recipe").
--
-- The list of functions stands in three places: the checks on ai_calls and ai_function_settings,
-- and start_ai_call(). Only the list grows, so the app version in production keeps working.
-- Idempotent.

ALTER TABLE ai_calls DROP CONSTRAINT IF EXISTS ai_calls_endpoint_check, ADD CONSTRAINT ai_calls_endpoint_check CHECK (endpoint IN
  ('generate-recipe', 'adapt-recipe', 'analyze-recipe', 'analyze-tasting', 'estimate-colour', 'read-lot', 'translate-items'));
ALTER TABLE ai_function_settings DROP CONSTRAINT IF EXISTS ai_function_settings_endpoint_check, ADD CONSTRAINT ai_function_settings_endpoint_check CHECK (endpoint IN
  ('generate-recipe', 'adapt-recipe', 'analyze-recipe', 'analyze-tasting', 'estimate-colour', 'read-lot', 'translate-items'));

-- As before, with the new function in the list.
CREATE OR REPLACE FUNCTION public.start_ai_call(p_endpoint TEXT)
RETURNS JSON AS $$
DECLARE
  uid UUID := auth.uid();
  quota JSON;
  new_id BIGINT;
  new_secret UUID;
  choice ai_function_settings;
BEGIN
  IF p_endpoint NOT IN ('generate-recipe', 'adapt-recipe', 'analyze-recipe', 'analyze-tasting', 'estimate-colour', 'read-lot', 'translate-items') THEN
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

REVOKE EXECUTE ON FUNCTION public.start_ai_call(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_ai_call(TEXT) TO authenticated;
