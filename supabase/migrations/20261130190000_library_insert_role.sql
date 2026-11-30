-- Review #224 follow-up: adding an item to the brewery library takes the same role as
-- changing one (brewery admin or brewmaster, or the app admin). Before, the insert check
-- did not look at the role, so a brewer or taster could add a private item through the API.
-- The app already only offers this to admins and brewmasters (services/permissions.ts).
-- Idempotent.

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['recipes', 'fermentables', 'hops', 'cultures', 'styles', 'miscs',
                           'mash_profiles', 'equipment', 'waters']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Add ' || t, t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
      WITH CHECK ((SELECT public.is_admin())
                  OR (brewery_id = (SELECT public.get_user_brewery_id())
                      AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')
                      AND status <> 'approved'))$p$, 'Add ' || t, t);
  END LOOP;
END $$;
