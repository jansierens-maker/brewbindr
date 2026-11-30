-- Review #224 (Supabase performance advisors)
-- 1. auth_rls_initplan: the policies below call auth.uid() once per row. Wrapped in
--    (select auth.uid()) Postgres evaluates it once per query. The rules stay the same.
-- 2. unindexed_foreign_keys: indexes on the foreign keys used by RLS, joins and deletes.
-- Idempotent and compatible with the app in production (no columns or rules change).

-- profiles
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile" ON public.profiles FOR SELECT
  USING ((select auth.uid()) = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT
  WITH CHECK ((select auth.uid()) = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE
  USING ((select auth.uid()) = id)
  -- The role stays what it was. A subquery on profiles here would recurse now that the
  -- select policies on profiles use (select ...); is_admin() reads the same column, and
  -- role can only be 'admin' or 'user'.
  WITH CHECK (
    (select auth.uid()) = id
    AND role = (CASE WHEN (select public.is_admin()) THEN 'admin' ELSE 'user' END)
  );

DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;
CREATE POLICY "Admins can view all profiles" ON public.profiles FOR SELECT
  USING ((select auth.uid()) <> id AND public.is_admin());

-- tasting_notes
DROP POLICY IF EXISTS "Members add own tasting_notes" ON public.tasting_notes;
CREATE POLICY "Members add own tasting_notes" ON public.tasting_notes FOR INSERT
  WITH CHECK (brewery_id = public.get_user_brewery_id() AND user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Members change own tasting_notes" ON public.tasting_notes;
CREATE POLICY "Members change own tasting_notes" ON public.tasting_notes FOR UPDATE
  USING (
    brewery_id = public.get_user_brewery_id()
    AND (user_id = (select auth.uid()) OR public.get_user_brewery_role() IN ('admin', 'brewmaster'))
  )
  WITH CHECK (
    brewery_id = public.get_user_brewery_id()
    AND (user_id = (select auth.uid()) OR public.get_user_brewery_role() IN ('admin', 'brewmaster'))
  );

DROP POLICY IF EXISTS "Members delete own tasting_notes" ON public.tasting_notes;
CREATE POLICY "Members delete own tasting_notes" ON public.tasting_notes FOR DELETE
  USING (
    brewery_id = public.get_user_brewery_id()
    AND (user_id = (select auth.uid()) OR public.get_user_brewery_role() IN ('admin', 'brewmaster'))
  );

-- Foreign key indexes
CREATE INDEX IF NOT EXISTS brew_logs_brewery_id_idx ON public.brew_logs (brewery_id);
CREATE INDEX IF NOT EXISTS brew_logs_user_id_idx ON public.brew_logs (user_id);
CREATE INDEX IF NOT EXISTS cultures_user_id_idx ON public.cultures (user_id);
CREATE INDEX IF NOT EXISTS equipment_brewery_id_idx ON public.equipment (brewery_id);
CREATE INDEX IF NOT EXISTS equipment_user_id_idx ON public.equipment (user_id);
CREATE INDEX IF NOT EXISTS fermentables_user_id_idx ON public.fermentables (user_id);
CREATE INDEX IF NOT EXISTS hops_user_id_idx ON public.hops (user_id);
CREATE INDEX IF NOT EXISTS invitations_brewery_id_idx ON public.invitations (brewery_id);
CREATE INDEX IF NOT EXISTS mash_profiles_user_id_idx ON public.mash_profiles (user_id);
CREATE INDEX IF NOT EXISTS miscs_user_id_idx ON public.miscs (user_id);
CREATE INDEX IF NOT EXISTS profiles_brewery_id_idx ON public.profiles (brewery_id);
CREATE INDEX IF NOT EXISTS recipes_user_id_idx ON public.recipes (user_id);
CREATE INDEX IF NOT EXISTS styles_user_id_idx ON public.styles (user_id);
CREATE INDEX IF NOT EXISTS tasting_notes_brewery_id_idx ON public.tasting_notes (brewery_id);
CREATE INDEX IF NOT EXISTS tasting_notes_user_id_idx ON public.tasting_notes (user_id);
CREATE INDEX IF NOT EXISTS waters_brewery_id_idx ON public.waters (brewery_id);
CREATE INDEX IF NOT EXISTS waters_user_id_idx ON public.waters (user_id);
