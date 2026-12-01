-- AI usage per call: an overview for every user (Settings), per user and of what went wrong for
-- the app admin (Beheer), and failed calls no longer count toward the daily limit (#218).
--
-- ai_calls holds one row per AI request: the function, when, how long, which model answered and,
-- when it failed, the kind of error and Gemini's error message (no user input, no content).
-- Rows go after 90 days. Only reachable through the functions below: RLS on, no policies, no grants.
--
-- The API calls start_ai_call() instead of consume_ai_quota() and finish_ai_call() afterwards.
-- consume_ai_quota() stays for the app version in production until this one is deployed.
-- Idempotent.

CREATE TABLE IF NOT EXISTS ai_calls (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  day DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  endpoint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  model TEXT,
  duration_ms INT,
  attempts SMALLINT,
  error_kind TEXT,
  error_message TEXT,
  -- Known only to the API request that started the call: nobody else can finish it
  secret UUID NOT NULL DEFAULT gen_random_uuid()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_calls_endpoint_check') THEN
    ALTER TABLE ai_calls ADD CONSTRAINT ai_calls_endpoint_check CHECK (endpoint IN
      ('generate-recipe', 'analyze-recipe', 'analyze-tasting', 'estimate-colour', 'read-lot', 'translate-items'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_calls_status_check') THEN
    ALTER TABLE ai_calls ADD CONSTRAINT ai_calls_status_check CHECK (status IN ('running', 'ok', 'failed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_calls_error_kind_check') THEN
    ALTER TABLE ai_calls ADD CONSTRAINT ai_calls_error_kind_check CHECK (error_kind IS NULL OR error_kind IN ('timeout', 'overloaded', 'gemini', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_calls_sizes_check') THEN
    ALTER TABLE ai_calls ADD CONSTRAINT ai_calls_sizes_check CHECK (
      char_length(error_message) <= 300 AND char_length(model) <= 60 AND duration_ms >= 0 AND attempts BETWEEN 0 AND 10);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ai_calls_user_day_idx ON ai_calls (user_id, day);
CREATE INDEX IF NOT EXISTS ai_calls_created_at_idx ON ai_calls (created_at);

ALTER TABLE ai_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_calls FROM anon, authenticated;

-- Counts the request (same daily limit as consume_ai_quota) and, when allowed, registers the call.
-- Returns {allowed, used, limit} and, when allowed, {call_id, secret} for finish_ai_call().
CREATE OR REPLACE FUNCTION public.start_ai_call(p_endpoint TEXT)
RETURNS JSON AS $$
DECLARE
  uid UUID := auth.uid();
  quota JSON;
  new_id BIGINT;
  new_secret UUID;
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

  RETURN json_build_object('allowed', true, 'used', quota->'used', 'limit', quota->'limit', 'call_id', new_id, 'secret', new_secret);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Records how a call ended. A failed call is given back to the daily limit (#218).
-- Only the request that started it can finish it (secret), and only once.
CREATE OR REPLACE FUNCTION public.finish_ai_call(
  p_id BIGINT, p_secret UUID, p_status TEXT, p_model TEXT DEFAULT NULL, p_duration_ms INT DEFAULT NULL,
  p_attempts INT DEFAULT NULL, p_error_kind TEXT DEFAULT NULL, p_error TEXT DEFAULT NULL)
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
    error_message = CASE WHEN p_status = 'failed' THEN left(p_error, 300) END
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

-- The signed-in user's own usage: today against the limit, and per day and function.
CREATE OR REPLACE FUNCTION public.my_ai_usage(p_days INT DEFAULT 30)
RETURNS JSON AS $$
DECLARE
  uid UUID := auth.uid();
  today DATE := (now() AT TIME ZONE 'Europe/Brussels')::date;
  since DATE := today - (least(greatest(coalesce(p_days, 30), 1), 90) - 1);
BEGIN
  IF uid IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN json_build_object(
    'limit', CASE WHEN is_admin() THEN 100 ELSE 10 END,
    'used_today', coalesce((SELECT count FROM ai_usage WHERE user_id = uid AND day = today), 0),
    'days', coalesce((
      SELECT json_agg(json_build_object('day', day, 'count', count) ORDER BY day)
      FROM ai_usage WHERE user_id = uid AND day >= since), '[]'::json),
    'calls', coalesce((
      SELECT json_agg(json_build_object('day', day, 'endpoint', endpoint, 'ok', ok, 'failed', failed) ORDER BY day, endpoint)
      FROM (
        SELECT day, endpoint, count(*) FILTER (WHERE status <> 'failed') AS ok, count(*) FILTER (WHERE status = 'failed') AS failed
        FROM ai_calls WHERE user_id = uid AND day >= since GROUP BY day, endpoint
      ) c), '[]'::json)
  );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- App admin: usage per user over the last days.
CREATE OR REPLACE FUNCTION public.ai_usage_overview(p_days INT DEFAULT 30)
RETURNS TABLE (user_id UUID, email TEXT, display_name TEXT, today INT, calls INT, failed INT, by_endpoint JSONB) AS $$
#variable_conflict use_column
DECLARE
  today_d DATE := (now() AT TIME ZONE 'Europe/Brussels')::date;
  since DATE := today_d - (least(greatest(coalesce(p_days, 30), 1), 90) - 1);
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'only the app admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH per_endpoint AS (
    SELECT c.user_id, c.endpoint, count(*)::int AS n, count(*) FILTER (WHERE c.status = 'failed')::int AS f
    FROM ai_calls c WHERE c.day >= since GROUP BY c.user_id, c.endpoint
  ), users AS (
    SELECT u.user_id FROM ai_usage u WHERE u.day >= since
    UNION SELECT p.user_id FROM per_endpoint p
  )
  SELECT us.user_id, pr.email, pr.display_name,
    coalesce((SELECT a.count FROM ai_usage a WHERE a.user_id = us.user_id AND a.day = today_d), 0),
    coalesce((SELECT sum(p.n)::int FROM per_endpoint p WHERE p.user_id = us.user_id), 0),
    coalesce((SELECT sum(p.f)::int FROM per_endpoint p WHERE p.user_id = us.user_id), 0),
    coalesce((SELECT jsonb_object_agg(p.endpoint, p.n) FROM per_endpoint p WHERE p.user_id = us.user_id), '{}'::jsonb)
  FROM users us LEFT JOIN profiles pr ON pr.id = us.user_id
  ORDER BY 5 DESC, 4 DESC;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- App admin: what went wrong. Failed calls, calls that needed a retry or the lighter model, and
-- calls that never finished (the function was stopped, e.g. at its time limit).
CREATE OR REPLACE FUNCTION public.ai_problems(p_days INT DEFAULT 14, p_limit INT DEFAULT 100)
RETURNS TABLE (id BIGINT, created_at TIMESTAMPTZ, endpoint TEXT, email TEXT, display_name TEXT, status TEXT,
  model TEXT, duration_ms INT, attempts SMALLINT, error_kind TEXT, error_message TEXT) AS $$
#variable_conflict use_column
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'only the app admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.id, c.created_at, c.endpoint, pr.email, pr.display_name,
    CASE WHEN c.status = 'running' THEN 'stopped' ELSE c.status END,
    c.model, c.duration_ms, c.attempts, c.error_kind, c.error_message
  FROM ai_calls c LEFT JOIN profiles pr ON pr.id = c.user_id
  WHERE c.created_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 14), 1), 90))
    AND (c.status = 'failed' OR c.attempts > 1 OR (c.status = 'running' AND c.created_at < now() - interval '5 minutes'))
  ORDER BY c.created_at DESC
  LIMIT least(greatest(coalesce(p_limit, 100), 1), 500);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.start_ai_call(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.finish_ai_call(BIGINT, UUID, TEXT, TEXT, INT, INT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_ai_usage(INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.ai_usage_overview(INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.ai_problems(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_ai_call(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finish_ai_call(BIGINT, UUID, TEXT, TEXT, INT, INT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_ai_usage(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_usage_overview(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ai_problems(INT, INT) TO authenticated;
