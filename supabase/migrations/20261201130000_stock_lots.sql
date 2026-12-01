
-- Batches of an ingredient in stock (#242 follow-up): lot number, date, best-before (THT) or
-- use-by (TGT), and how much of the stock they hold. Up to 2 packaging photos per batch
-- (photos.target_type 'stock_lot'). Existing packaging photos with their lot and date become
-- one batch each. Rights as the stock: admin and brewmaster change, brewers read, tasters not.
-- Backward compatible: new table; photos keep accepting the old ingredient targets.

CREATE TABLE IF NOT EXISTS public.stock_lots (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text CHECK (char_length(id) BETWEEN 1 AND 100),
  brewery_id UUID NOT NULL REFERENCES public.breweries(id) ON DELETE CASCADE,
  ingredient_type TEXT NOT NULL CHECK (ingredient_type IN ('fermentable', 'hop', 'culture', 'misc')),
  ingredient_id TEXT NOT NULL CHECK (char_length(ingredient_id) BETWEEN 1 AND 100),
  lot TEXT CHECK (char_length(lot) <= 60),
  date DATE,
  date_kind TEXT NOT NULL DEFAULT 'best_before' CHECK (date_kind IN ('best_before', 'use_by')),
  quantity NUMERIC CHECK (quantity IS NULL OR (quantity >= 0 AND quantity < 1000000)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_lots_brewery ON public.stock_lots (brewery_id);
CREATE INDEX IF NOT EXISTS stock_lots_ingredient ON public.stock_lots (ingredient_type, ingredient_id);

-- At most 20 batches per ingredient
CREATE OR REPLACE FUNCTION public.stock_lots_before_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('stock_lots:' || NEW.ingredient_type || ':' || NEW.ingredient_id, 0));
  IF (SELECT count(*) FROM stock_lots WHERE ingredient_type = NEW.ingredient_type AND ingredient_id = NEW.ingredient_id) >= 20 THEN
    RAISE EXCEPTION 'stock_lot_limit' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.stock_lots_before_insert() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS stock_lots_before_insert ON public.stock_lots;
CREATE TRIGGER stock_lots_before_insert BEFORE INSERT ON public.stock_lots
  FOR EACH ROW EXECUTE FUNCTION public.stock_lots_before_insert();

-- A batch stays with its brewery and ingredient
CREATE OR REPLACE FUNCTION public.stock_lots_before_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.id := OLD.id; NEW.brewery_id := OLD.brewery_id;
  NEW.ingredient_type := OLD.ingredient_type; NEW.ingredient_id := OLD.ingredient_id;
  NEW.created_at := OLD.created_at; NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS stock_lots_before_update ON public.stock_lots;
CREATE TRIGGER stock_lots_before_update BEFORE UPDATE ON public.stock_lots
  FOR EACH ROW EXECUTE FUNCTION public.stock_lots_before_update();

ALTER TABLE public.stock_lots ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_lots TO authenticated;
REVOKE ALL ON public.stock_lots FROM anon;

DROP POLICY IF EXISTS "Read stock lots" ON public.stock_lots;
CREATE POLICY "Read stock lots" ON public.stock_lots FOR SELECT TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster', 'brewer')));
DROP POLICY IF EXISTS "Add stock lots" ON public.stock_lots;
CREATE POLICY "Add stock lots" ON public.stock_lots FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_admin())
              OR (brewery_id = (SELECT public.get_user_brewery_id())
                  AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')));
DROP POLICY IF EXISTS "Change stock lots" ON public.stock_lots;
CREATE POLICY "Change stock lots" ON public.stock_lots FOR UPDATE TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')))
  WITH CHECK ((SELECT public.is_admin())
              OR (brewery_id = (SELECT public.get_user_brewery_id())
                  AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')));
DROP POLICY IF EXISTS "Delete stock lots" ON public.stock_lots;
CREATE POLICY "Delete stock lots" ON public.stock_lots FOR DELETE TO authenticated
  USING ((SELECT public.is_admin())
         OR (brewery_id = (SELECT public.get_user_brewery_id())
             AND (SELECT public.get_user_brewery_role()) IN ('admin', 'brewmaster')));

-- Photos of a batch
ALTER TABLE public.photos DROP CONSTRAINT IF EXISTS photos_target_type_check;
ALTER TABLE public.photos ADD CONSTRAINT photos_target_type_check
  CHECK (target_type IN ('tasting_note', 'recipe', 'brew_log', 'fermentable', 'hop', 'culture', 'misc', 'stock_lot'));
ALTER TABLE public.photos DROP CONSTRAINT IF EXISTS photos_kind_target;
ALTER TABLE public.photos ADD CONSTRAINT photos_kind_target CHECK (
  (kind = 'tasting' AND target_type = 'tasting_note')
  OR (kind = 'label' AND target_type IN ('recipe', 'brew_log'))
  OR (kind = 'ingredient' AND target_type IN ('fermentable', 'hop', 'culture', 'misc', 'stock_lot')));

CREATE OR REPLACE FUNCTION public.photo_target_exists(p_brewery UUID, p_type TEXT, p_id TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE p_type
    WHEN 'tasting_note' THEN EXISTS (SELECT 1 FROM tasting_notes WHERE id = p_id AND brewery_id = p_brewery)
    WHEN 'brew_log' THEN EXISTS (SELECT 1 FROM brew_logs WHERE id = p_id AND brewery_id = p_brewery)
    WHEN 'recipe' THEN EXISTS (SELECT 1 FROM recipes WHERE id = p_id AND brewery_id = p_brewery)
    WHEN 'fermentable' THEN EXISTS (SELECT 1 FROM fermentables WHERE id = p_id AND (brewery_id = p_brewery OR status = 'approved'))
    WHEN 'hop' THEN EXISTS (SELECT 1 FROM hops WHERE id = p_id AND (brewery_id = p_brewery OR status = 'approved'))
    WHEN 'culture' THEN EXISTS (SELECT 1 FROM cultures WHERE id = p_id AND (brewery_id = p_brewery OR status = 'approved'))
    WHEN 'misc' THEN EXISTS (SELECT 1 FROM miscs WHERE id = p_id AND (brewery_id = p_brewery OR status = 'approved'))
    WHEN 'stock_lot' THEN EXISTS (SELECT 1 FROM stock_lots WHERE id = p_id AND brewery_id = p_brewery)
    ELSE FALSE END;
$$;

-- When a batch goes, its photos go; when an ingredient goes, its batches go
DROP TRIGGER IF EXISTS delete_photos ON public.stock_lots;
CREATE TRIGGER delete_photos AFTER DELETE ON public.stock_lots
  FOR EACH ROW EXECUTE FUNCTION public.delete_item_photos('stock_lot');
CREATE OR REPLACE FUNCTION public.delete_ingredient_lots() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM stock_lots WHERE ingredient_type = TG_ARGV[0] AND ingredient_id = OLD.id;
  RETURN OLD;
END $$;
REVOKE EXECUTE ON FUNCTION public.delete_ingredient_lots() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('fermentables', 'fermentable'), ('hops', 'hop'), ('cultures', 'culture'), ('miscs', 'misc')) AS v(tbl, typ) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS delete_stock_lots ON public.%I', r.tbl);
    EXECUTE format('CREATE TRIGGER delete_stock_lots AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.delete_ingredient_lots(%L)', r.tbl, r.typ);
  END LOOP;
END $$;

-- Existing packaging photos become a batch each (same id), with their lot and best-before date
INSERT INTO public.stock_lots (id, brewery_id, ingredient_type, ingredient_id, lot, date, date_kind, created_at)
SELECT p.id::text, p.brewery_id, p.target_type, p.target_id, p.lot, p.best_before, 'best_before', p.created_at
FROM public.photos p
WHERE p.kind = 'ingredient' AND p.target_type IN ('fermentable', 'hop', 'culture', 'misc')
ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.photos DISABLE TRIGGER photos_before_update;
UPDATE public.photos SET target_type = 'stock_lot', target_id = id::text
WHERE kind = 'ingredient' AND target_type IN ('fermentable', 'hop', 'culture', 'misc')
  AND EXISTS (SELECT 1 FROM public.stock_lots l WHERE l.id = photos.id::text);
ALTER TABLE public.photos ENABLE TRIGGER photos_before_update;

-- Backups: batches in the brewery backup and the full backup
CREATE OR REPLACE FUNCTION public.restore_brewery_backup(p_tables JSONB)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public
AS $$
DECLARE
  v_brewery UUID := get_user_brewery_id();
  v_counts JSONB := '{}'::jsonb;
  v_n INT;
  t TEXT;
  status_tables TEXT[] := ARRAY['recipes', 'fermentables', 'hops', 'cultures', 'styles', 'miscs',
                                'mash_profiles', 'equipment', 'waters'];
BEGIN
  IF v_brewery IS NULL OR (get_user_brewery_role() IS DISTINCT FROM 'admin' AND NOT is_admin()) THEN
    RAISE EXCEPTION 'Only the brewery admin can restore a backup' USING ERRCODE = '42501', HINT = 'restore_admin_only';
  END IF;

  FOREACH t IN ARRAY status_tables || ARRAY['brew_logs', 'tasting_notes'] LOOP
    IF t = ANY (status_tables) THEN
      EXECUTE format($q$
        INSERT INTO %I (id, data, brewery_id, status)
        SELECT r.id, r.data, $1, CASE WHEN r.status = 'submitted' THEN 'submitted' ELSE 'private' END
        FROM jsonb_to_recordset(coalesce($2 -> %L, '[]'::jsonb)) AS r(id TEXT, data JSONB, status TEXT)
        ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, status = EXCLUDED.status
          WHERE %I.status IS DISTINCT FROM 'approved'
      $q$, t, t, t) USING v_brewery, p_tables;
    ELSE
      EXECUTE format($q$
        INSERT INTO %I (id, data, brewery_id)
        SELECT r.id, r.data, $1
        FROM jsonb_to_recordset(coalesce($2 -> %L, '[]'::jsonb)) AS r(id TEXT, data JSONB)
        ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data
      $q$, t, t) USING v_brewery, p_tables;
    END IF;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_counts := v_counts || jsonb_build_object(t, v_n);
  END LOOP;

  INSERT INTO stock (ingredient_type, ingredient_id, brewery_id, amount, unit, target)
  SELECT s.ingredient_type, s.ingredient_id, v_brewery, coalesce(s.amount, 0), coalesce(s.unit, 'kg'), s.target
  FROM jsonb_to_recordset(coalesce(p_tables -> 'stock', '[]'::jsonb))
    AS s(ingredient_type TEXT, ingredient_id TEXT, amount NUMERIC, unit TEXT, target NUMERIC)
  ON CONFLICT (ingredient_type, ingredient_id) DO UPDATE
    SET amount = EXCLUDED.amount, unit = EXCLUDED.unit, target = EXCLUDED.target, updated_at = now();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('stock', v_n);

  -- Batches (lot, date) of the stock; absent in backups made before they existed
  INSERT INTO stock_lots (id, ingredient_type, ingredient_id, brewery_id, lot, date, date_kind, quantity)
  SELECT l.id, l.ingredient_type, l.ingredient_id, v_brewery, l.lot, l.date, coalesce(l.date_kind, 'best_before'), l.quantity
  FROM jsonb_to_recordset(coalesce(p_tables -> 'stock_lots', '[]'::jsonb))
    AS l(id TEXT, ingredient_type TEXT, ingredient_id TEXT, lot TEXT, date DATE, date_kind TEXT, quantity NUMERIC)
  ON CONFLICT (id) DO UPDATE
    SET lot = EXCLUDED.lot, date = EXCLUDED.date, date_kind = EXCLUDED.date_kind, quantity = EXCLUDED.quantity, updated_at = now()
    WHERE stock_lots.brewery_id = v_brewery;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_counts || jsonb_build_object('stock_lots', v_n);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_full_backup()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_tables JSONB := '{}'::jsonb;
  v_rows JSONB;
  t TEXT;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Only the app admin can make a full backup' USING ERRCODE = '42501';
  END IF;
  FOREACH t IN ARRAY ARRAY['recipes', 'brew_logs', 'tasting_notes', 'fermentables', 'hops', 'cultures',
                           'styles', 'miscs', 'mash_profiles', 'equipment', 'waters'] LOOP
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id), ''[]''::jsonb) FROM %I x', t) INTO v_rows;
    v_tables := v_tables || jsonb_build_object(t, v_rows);
  END LOOP;
  v_tables := v_tables || jsonb_build_object('stock',
    (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.ingredient_type, s.ingredient_id), '[]'::jsonb) FROM stock s));
  v_tables := v_tables || jsonb_build_object('stock_lots',
    (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) FROM stock_lots l));
  RETURN jsonb_build_object(
    'format', 'brewbindr-full-backup',
    'version', 1,
    'exported_at', now(),
    'breweries', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'created_at', b.created_at) ORDER BY b.created_at), '[]'::jsonb) FROM breweries b),
    'profiles', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'email', p.email, 'role', p.role,
                   'brewery_id', p.brewery_id, 'brewery_role', p.brewery_role, 'preferences', p.preferences) ORDER BY p.email), '[]'::jsonb) FROM profiles p),
    'tables', v_tables
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_full_restore(p_backup JSONB, p_dry_run BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_counts JSONB := '{}'::jsonb;
  v_rows JSONB;
  v_added INT;
  v_updated INT;
  t TEXT;
  status_tables TEXT[] := ARRAY['recipes', 'fermentables', 'hops', 'cultures', 'styles', 'miscs',
                                'mash_profiles', 'equipment', 'waters'];
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Only the app admin can restore a full backup' USING ERRCODE = '42501';
  END IF;
  IF p_backup ->> 'format' IS DISTINCT FROM 'brewbindr-full-backup' THEN
    RAISE EXCEPTION 'Not a full BrewBindr backup' USING ERRCODE = '22023', HINT = 'not_full_backup';
  END IF;

  -- Breweries
  v_rows := coalesce(p_backup -> 'breweries', '[]'::jsonb);
  SELECT count(*) FILTER (WHERE b.id IS NULL), count(*) FILTER (WHERE b.id IS NOT NULL) INTO v_added, v_updated
  FROM jsonb_to_recordset(v_rows) AS r(id UUID) LEFT JOIN breweries b ON b.id = r.id;
  v_counts := v_counts || jsonb_build_object('breweries', jsonb_build_object('added', v_added, 'updated', v_updated));
  IF NOT p_dry_run THEN
    INSERT INTO breweries (id, name, created_at)
    SELECT r.id, r.name, coalesce(r.created_at, now()) FROM jsonb_to_recordset(v_rows) AS r(id UUID, name TEXT, created_at TIMESTAMPTZ)
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;
  END IF;

  -- Profiles of users that still exist (not the caller's own)
  v_rows := coalesce(p_backup -> 'profiles', '[]'::jsonb);
  SELECT count(*) INTO v_updated FROM jsonb_to_recordset(v_rows) AS r(id UUID) JOIN profiles p ON p.id = r.id WHERE r.id <> auth.uid();
  v_counts := v_counts || jsonb_build_object('profiles', jsonb_build_object('added', 0, 'updated', v_updated,
    'skipped', jsonb_array_length(v_rows) - v_updated));
  IF NOT p_dry_run THEN
    UPDATE profiles p SET
      role = coalesce(r.role, p.role),
      brewery_id = CASE WHEN EXISTS (SELECT 1 FROM breweries b WHERE b.id = r.brewery_id) THEN r.brewery_id ELSE p.brewery_id END,
      brewery_role = r.brewery_role,
      preferences = coalesce(r.preferences, p.preferences)
    FROM jsonb_to_recordset(v_rows) AS r(id UUID, role TEXT, brewery_id UUID, brewery_role TEXT, preferences JSONB)
    WHERE p.id = r.id AND r.id <> auth.uid();
  END IF;

  -- Data rows: a maker or brewery that no longer exists is left empty
  FOREACH t IN ARRAY status_tables || ARRAY['brew_logs', 'tasting_notes'] LOOP
    v_rows := coalesce(p_backup -> 'tables' -> t, '[]'::jsonb);
    EXECUTE format('SELECT count(*) FILTER (WHERE x.id IS NULL), count(*) FILTER (WHERE x.id IS NOT NULL)
                    FROM jsonb_to_recordset($1) AS r(id TEXT) LEFT JOIN %I x ON x.id = r.id', t)
      INTO v_added, v_updated USING v_rows;
    v_counts := v_counts || jsonb_build_object(t, jsonb_build_object('added', v_added, 'updated', v_updated));
    IF NOT p_dry_run THEN
      EXECUTE format($q$
        INSERT INTO %1$I (id, data, user_id, brewery_id%2$s)
        SELECT r.id, r.data,
          CASE WHEN EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.user_id) THEN r.user_id END,
          CASE WHEN EXISTS (SELECT 1 FROM breweries b WHERE b.id = r.brewery_id) THEN r.brewery_id END
          %3$s
        FROM jsonb_to_recordset($1) AS r(id TEXT, data JSONB, user_id UUID, brewery_id UUID, status TEXT)
        ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, user_id = EXCLUDED.user_id, brewery_id = EXCLUDED.brewery_id%4$s
      $q$, t,
        CASE WHEN t = ANY (status_tables) THEN ', status' ELSE '' END,
        CASE WHEN t = ANY (status_tables) THEN ', coalesce(r.status, ''private'')' ELSE '' END,
        CASE WHEN t = ANY (status_tables) THEN ', status = EXCLUDED.status' ELSE '' END)
      USING v_rows;
    END IF;
  END LOOP;

  -- Stock of breweries that exist
  v_rows := coalesce(p_backup -> 'tables' -> 'stock', '[]'::jsonb);
  SELECT count(*) FILTER (WHERE s.ingredient_id IS NULL), count(*) FILTER (WHERE s.ingredient_id IS NOT NULL) INTO v_added, v_updated
  FROM jsonb_to_recordset(v_rows) AS r(ingredient_type TEXT, ingredient_id TEXT)
  LEFT JOIN stock s ON s.ingredient_type = r.ingredient_type AND s.ingredient_id = r.ingredient_id;
  v_counts := v_counts || jsonb_build_object('stock', jsonb_build_object('added', v_added, 'updated', v_updated));
  IF NOT p_dry_run THEN
    INSERT INTO stock (ingredient_type, ingredient_id, brewery_id, amount, unit, target)
    SELECT r.ingredient_type, r.ingredient_id, r.brewery_id, coalesce(r.amount, 0), coalesce(r.unit, 'kg'), r.target
    FROM jsonb_to_recordset(v_rows) AS r(ingredient_type TEXT, ingredient_id TEXT, brewery_id UUID, amount NUMERIC, unit TEXT, target NUMERIC)
    WHERE EXISTS (SELECT 1 FROM breweries b WHERE b.id = r.brewery_id)
    ON CONFLICT (ingredient_type, ingredient_id) DO UPDATE
      SET brewery_id = EXCLUDED.brewery_id, amount = EXCLUDED.amount, unit = EXCLUDED.unit, target = EXCLUDED.target, updated_at = now();
  END IF;

  -- Batches of breweries that exist
  v_rows := coalesce(p_backup -> 'tables' -> 'stock_lots', '[]'::jsonb);
  SELECT count(*) FILTER (WHERE l.id IS NULL), count(*) FILTER (WHERE l.id IS NOT NULL) INTO v_added, v_updated
  FROM jsonb_to_recordset(v_rows) AS r(id TEXT) LEFT JOIN stock_lots l ON l.id = r.id;
  v_counts := v_counts || jsonb_build_object('stock_lots', jsonb_build_object('added', v_added, 'updated', v_updated));
  IF NOT p_dry_run THEN
    INSERT INTO stock_lots (id, ingredient_type, ingredient_id, brewery_id, lot, date, date_kind, quantity)
    SELECT r.id, r.ingredient_type, r.ingredient_id, r.brewery_id, r.lot, r.date, coalesce(r.date_kind, 'best_before'), r.quantity
    FROM jsonb_to_recordset(v_rows) AS r(id TEXT, ingredient_type TEXT, ingredient_id TEXT, brewery_id UUID, lot TEXT, date DATE, date_kind TEXT, quantity NUMERIC)
    WHERE EXISTS (SELECT 1 FROM breweries b WHERE b.id = r.brewery_id)
    ON CONFLICT (id) DO UPDATE
      SET brewery_id = EXCLUDED.brewery_id, lot = EXCLUDED.lot, date = EXCLUDED.date, date_kind = EXCLUDED.date_kind,
          quantity = EXCLUDED.quantity, updated_at = now();
  END IF;

  RETURN v_counts;
END;
$$;

