-- Review #224, points 2 and 3
-- 2. multiple_permissive_policies: per table, role and action there is now one policy. The
--    rules are the same as before (the old policies combined with OR); helper calls are
--    wrapped in (select ...) so Postgres runs them once per query instead of once per row.
-- 3. anon_security_definer_function_executable: guests (anon) only read approved library
--    items, with a policy that calls no helper. All other policies are for `authenticated`,
--    so anon no longer needs is_admin(), get_user_brewery_id() and get_user_brewery_role().
-- Idempotent and compatible with the app in production: signed-in users and guests see and
-- may change exactly what they could before.

-- Library tables: own brewery, approved items, app admin
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['recipes', 'fermentables', 'hops', 'cultures', 'styles', 'miscs',
                           'mash_profiles', 'equipment', 'waters']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Allow admin/brewmaster manage ' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Allow brewery members read ' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Allow global admin manage ' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Allow read approved ' || t, t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Guests read approved ' || t, t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR SELECT TO anon
      USING (status = 'approved')$p$, 'Guests read approved ' || t, t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Read ' || t, t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
      USING (status = 'approved'
             OR brewery_id = (SELECT public.get_user_brewery_id())
             OR (SELECT public.is_admin()))$p$, 'Read ' || t, t);

    -- As before: the insert check does not look at the role (the old "manage" policy only
    -- had a role in its USING part, which an insert does not use)
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Add ' || t, t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
      WITH CHECK ((SELECT public.is_admin())
                  OR (brewery_id = (SELECT public.get_user_brewery_id()) AND status <> 'approved'))$p$, 'Add ' || t, t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Change ' || t, t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
      USING ((SELECT public.is_admin())
             OR (brewery_id = (SELECT public.get_user_brewery_id())
                 AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')))
      WITH CHECK ((SELECT public.is_admin())
                  OR (brewery_id = (SELECT public.get_user_brewery_id()) AND status <> 'approved'))$p$, 'Change ' || t, t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Delete ' || t, t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
      USING ((SELECT public.is_admin())
             OR (brewery_id = (SELECT public.get_user_brewery_id())
                 AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')))$p$, 'Delete ' || t, t);
  END LOOP;
END $$;

-- brew_logs: brewery members read; admin, brewmaster and brewer manage
DROP POLICY IF EXISTS "Allow admin/brewmaster/brewer manage brew_logs" ON public.brew_logs;
DROP POLICY IF EXISTS "Allow brewery members read brew_logs" ON public.brew_logs;
DROP POLICY IF EXISTS "Allow global admin manage brew_logs" ON public.brew_logs;

DROP POLICY IF EXISTS "Read brew_logs" ON public.brew_logs;
CREATE POLICY "Read brew_logs" ON public.brew_logs FOR SELECT TO authenticated
  USING (brewery_id = (SELECT public.get_user_brewery_id()) OR (SELECT public.is_admin()));
DROP POLICY IF EXISTS "Add brew_logs" ON public.brew_logs;
CREATE POLICY "Add brew_logs" ON public.brew_logs FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_admin())
              OR (brewery_id = (SELECT public.get_user_brewery_id())
                  AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster', 'brewer')));
DROP POLICY IF EXISTS "Change brew_logs" ON public.brew_logs;
CREATE POLICY "Change brew_logs" ON public.brew_logs FOR UPDATE TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster', 'brewer')))
  WITH CHECK ((SELECT public.is_admin())
              OR (brewery_id = (SELECT public.get_user_brewery_id())
                  AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster', 'brewer')));
DROP POLICY IF EXISTS "Delete brew_logs" ON public.brew_logs;
CREATE POLICY "Delete brew_logs" ON public.brew_logs FOR DELETE TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster', 'brewer')));

-- tasting_notes: members read and add their own; the taster, admin and brewmaster change them
DROP POLICY IF EXISTS "Allow brewery members read tasting_notes" ON public.tasting_notes;
DROP POLICY IF EXISTS "Allow global admin manage tasting_notes" ON public.tasting_notes;
DROP POLICY IF EXISTS "Members add own tasting_notes" ON public.tasting_notes;
DROP POLICY IF EXISTS "Members change own tasting_notes" ON public.tasting_notes;
DROP POLICY IF EXISTS "Members delete own tasting_notes" ON public.tasting_notes;

DROP POLICY IF EXISTS "Read tasting_notes" ON public.tasting_notes;
CREATE POLICY "Read tasting_notes" ON public.tasting_notes FOR SELECT TO authenticated
  USING (brewery_id = (SELECT public.get_user_brewery_id()) OR (SELECT public.is_admin()));
DROP POLICY IF EXISTS "Add tasting_notes" ON public.tasting_notes;
CREATE POLICY "Add tasting_notes" ON public.tasting_notes FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_admin())
              OR (brewery_id = (SELECT public.get_user_brewery_id()) AND user_id = (SELECT auth.uid())));
DROP POLICY IF EXISTS "Change tasting_notes" ON public.tasting_notes;
CREATE POLICY "Change tasting_notes" ON public.tasting_notes FOR UPDATE TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (user_id = (SELECT auth.uid())
                  OR (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster'))))
  WITH CHECK ((SELECT public.is_admin())
              OR (brewery_id = (SELECT public.get_user_brewery_id())
                  AND (user_id = (SELECT auth.uid())
                       OR (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster'))));
DROP POLICY IF EXISTS "Delete tasting_notes" ON public.tasting_notes;
CREATE POLICY "Delete tasting_notes" ON public.tasting_notes FOR DELETE TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (user_id = (SELECT auth.uid())
                  OR (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster'))));

-- stock: admin and brewmaster manage, brewers read too
DROP POLICY IF EXISTS "Stock managed by admin and brewmaster" ON public.stock;
DROP POLICY IF EXISTS "Stock readable by brewers" ON public.stock;

DROP POLICY IF EXISTS "Read stock" ON public.stock;
CREATE POLICY "Read stock" ON public.stock FOR SELECT TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster', 'brewer')));
DROP POLICY IF EXISTS "Add stock" ON public.stock;
CREATE POLICY "Add stock" ON public.stock FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_admin())
              OR (brewery_id = (SELECT public.get_user_brewery_id())
                  AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')));
DROP POLICY IF EXISTS "Change stock" ON public.stock;
CREATE POLICY "Change stock" ON public.stock FOR UPDATE TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')))
  WITH CHECK ((SELECT public.is_admin())
              OR (brewery_id = (SELECT public.get_user_brewery_id())
                  AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')));
DROP POLICY IF EXISTS "Delete stock" ON public.stock;
CREATE POLICY "Delete stock" ON public.stock FOR DELETE TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')));

-- profiles: own profile, brewery members, app admin
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can view brewery members" ON public.profiles;
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;

DROP POLICY IF EXISTS "Read profiles" ON public.profiles;
CREATE POLICY "Read profiles" ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid())
         OR brewery_id = (SELECT public.get_user_brewery_id())
         OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK (
    (SELECT auth.uid()) = id
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
  );

-- breweries and invitations: one policy per action already; only for signed-in users now
DROP POLICY IF EXISTS "Members can view their brewery" ON public.breweries;
CREATE POLICY "Members can view their brewery" ON public.breweries FOR SELECT TO authenticated
  USING (id = (SELECT public.get_user_brewery_id()));
DROP POLICY IF EXISTS "Admins can update brewery" ON public.breweries;
CREATE POLICY "Admins can update brewery" ON public.breweries FOR UPDATE TO authenticated
  USING (id = (SELECT public.get_user_brewery_id()) AND (SELECT public.get_user_brewery_role()) = 'admin');

DROP POLICY IF EXISTS "Admins can manage invitations" ON public.invitations;
CREATE POLICY "Admins can manage invitations" ON public.invitations FOR ALL TO authenticated
  USING (brewery_id = (SELECT public.get_user_brewery_id()) AND (SELECT public.get_user_brewery_role()) = 'admin');

-- The helpers are for signed-in users only
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_user_brewery_id() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_user_brewery_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_brewery_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_brewery_role() TO authenticated;
