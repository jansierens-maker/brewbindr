-- Photos: tasting notes (glass), labels (recipe or brew) and ingredients (package).
-- One private bucket 'photos', a folder per brewery: {brewery_id}/{kind}/{photo id}.webp plus
-- {photo id}_thumb.webp. A row in public.photos comes first; only then may its files be uploaded,
-- so the limit per brewery always holds. Deleting a row (or what it belongs to) queues its files
-- in public.photo_trash; the app removes them from storage and empties the queue.
-- Idempotent and compatible with the app in production (which does not use any of this).

-- Limit per brewery; only an app admin changes it
ALTER TABLE public.breweries ADD COLUMN IF NOT EXISTS photo_limit INT NOT NULL DEFAULT 200;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'breweries_photo_limit_check') THEN
    ALTER TABLE public.breweries ADD CONSTRAINT breweries_photo_limit_check CHECK (photo_limit BETWEEN 0 AND 5000);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.breweries_guard_photo_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.photo_limit IS DISTINCT FROM OLD.photo_limit AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    NEW.photo_limit := OLD.photo_limit;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS breweries_guard_photo_limit ON public.breweries;
CREATE TRIGGER breweries_guard_photo_limit BEFORE UPDATE ON public.breweries
  FOR EACH ROW EXECUTE FUNCTION public.breweries_guard_photo_limit();

CREATE TABLE IF NOT EXISTS public.photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brewery_id UUID NOT NULL REFERENCES public.breweries(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('tasting', 'label', 'ingredient')),
  target_type TEXT NOT NULL CHECK (target_type IN ('tasting_note', 'recipe', 'brew_log', 'fermentable', 'hop', 'culture', 'misc')),
  target_id TEXT NOT NULL CHECK (char_length(target_id) BETWEEN 1 AND 100),
  mime TEXT NOT NULL DEFAULT 'image/webp' CHECK (mime IN ('image/webp', 'image/jpeg')),
  bytes INT NOT NULL CHECK (bytes BETWEEN 1 AND 614400),
  thumb_bytes INT NOT NULL DEFAULT 0 CHECK (thumb_bytes BETWEEN 0 AND 204800),
  width INT CHECK (width BETWEEN 1 AND 4000),
  height INT CHECK (height BETWEEN 1 AND 4000),
  lot TEXT CHECK (char_length(lot) <= 60),
  best_before DATE,
  ai JSONB CHECK (ai IS NULL OR pg_column_size(ai) <= 4000),
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT photos_kind_target CHECK (
    (kind = 'tasting' AND target_type = 'tasting_note')
    OR (kind = 'label' AND target_type IN ('recipe', 'brew_log'))
    OR (kind = 'ingredient' AND target_type IN ('fermentable', 'hop', 'culture', 'misc')))
);
CREATE INDEX IF NOT EXISTS photos_brewery ON public.photos (brewery_id);
CREATE INDEX IF NOT EXISTS photos_target ON public.photos (target_type, target_id);
CREATE INDEX IF NOT EXISTS photos_created_by ON public.photos (created_by);

-- Storage path of a photo or its thumbnail
CREATE OR REPLACE FUNCTION public.photo_path(p_brewery UUID, p_kind TEXT, p_id UUID, p_mime TEXT, p_thumb BOOLEAN)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT p_brewery::text || '/' || p_kind || '/' || p_id::text
    || CASE WHEN p_thumb THEN '_thumb' ELSE '' END
    || CASE WHEN p_mime = 'image/jpeg' THEN '.jpg' ELSE '.webp' END;
$$;

-- Whether the photo's item exists in this brewery (ingredients: own or public)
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
    ELSE FALSE END;
$$;

-- Who may add, change and delete a photo (see docs: tasting notes follow the note's rights,
-- labels on a recipe the recipe rights, labels on a brew the brew rights, ingredients the stock rights)
CREATE OR REPLACE FUNCTION public.photo_can_write(p_brewery UUID, p_kind TEXT, p_type TEXT, p_id TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_admin() OR (
    p_brewery = public.get_user_brewery_id()
    AND public.photo_target_exists(p_brewery, p_type, p_id)
    AND CASE
      WHEN public.get_user_brewery_role() IN ('admin', 'brewmaster') THEN TRUE
      WHEN p_kind = 'tasting' THEN EXISTS (SELECT 1 FROM tasting_notes WHERE id = p_id AND user_id = auth.uid())
      WHEN p_kind = 'label' AND p_type = 'brew_log' THEN public.get_user_brewery_role() = 'brewer'
      ELSE FALSE END);
$$;

-- Who sees the photos of a brewery: every member, except tasters for ingredient photos
CREATE OR REPLACE FUNCTION public.photo_can_read(p_brewery UUID, p_kind TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_admin() OR (
    p_brewery = public.get_user_brewery_id()
    AND (p_kind <> 'ingredient' OR COALESCE(public.get_user_brewery_role(), '') <> 'taster'));
$$;

REVOKE EXECUTE ON FUNCTION public.photo_target_exists(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.photo_can_write(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.photo_can_read(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.photo_target_exists(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.photo_can_write(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.photo_can_read(UUID, TEXT) TO authenticated;

-- Limits on insert: per brewery (breweries.photo_limit) and per item (3 per tasting note,
-- 1 label, 2 per ingredient). The uploader is always the caller.
CREATE OR REPLACE FUNCTION public.photos_before_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  lim INT;
  per_item INT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('photos:' || NEW.brewery_id::text, 0));
  SELECT photo_limit INTO lim FROM breweries WHERE id = NEW.brewery_id;
  IF (SELECT count(*) FROM photos WHERE brewery_id = NEW.brewery_id) >= COALESCE(lim, 200) THEN
    RAISE EXCEPTION 'photo_limit_reached' USING ERRCODE = 'P0001';
  END IF;
  per_item := CASE NEW.kind WHEN 'tasting' THEN 3 WHEN 'label' THEN 1 ELSE 2 END;
  IF (SELECT count(*) FROM photos
      WHERE brewery_id = NEW.brewery_id AND target_type = NEW.target_type AND target_id = NEW.target_id) >= per_item THEN
    RAISE EXCEPTION 'photo_item_limit' USING ERRCODE = 'P0001';
  END IF;
  IF auth.uid() IS NOT NULL THEN NEW.created_by := auth.uid(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS photos_before_insert ON public.photos;
CREATE TRIGGER photos_before_insert BEFORE INSERT ON public.photos
  FOR EACH ROW EXECUTE FUNCTION public.photos_before_insert();

-- Only the AI estimate, lot and best-before date change; the rest is fixed once uploaded
CREATE OR REPLACE FUNCTION public.photos_before_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.id := OLD.id; NEW.brewery_id := OLD.brewery_id; NEW.kind := OLD.kind;
  NEW.target_type := OLD.target_type; NEW.target_id := OLD.target_id; NEW.mime := OLD.mime;
  NEW.bytes := OLD.bytes; NEW.thumb_bytes := OLD.thumb_bytes; NEW.width := OLD.width; NEW.height := OLD.height;
  NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS photos_before_update ON public.photos;
CREATE TRIGGER photos_before_update BEFORE UPDATE ON public.photos
  FOR EACH ROW EXECUTE FUNCTION public.photos_before_update();

ALTER TABLE public.photos ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.photos TO authenticated;
REVOKE ALL ON public.photos FROM anon;

DROP POLICY IF EXISTS "Read photos" ON public.photos;
CREATE POLICY "Read photos" ON public.photos FOR SELECT TO authenticated
  USING ((SELECT public.photo_can_read(brewery_id, kind)));
DROP POLICY IF EXISTS "Add photos" ON public.photos;
CREATE POLICY "Add photos" ON public.photos FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.photo_can_write(brewery_id, kind, target_type, target_id)));
DROP POLICY IF EXISTS "Change photos" ON public.photos;
CREATE POLICY "Change photos" ON public.photos FOR UPDATE TO authenticated
  USING ((SELECT public.photo_can_write(brewery_id, kind, target_type, target_id)))
  WITH CHECK ((SELECT public.photo_can_write(brewery_id, kind, target_type, target_id)));
DROP POLICY IF EXISTS "Delete photos" ON public.photos;
CREATE POLICY "Delete photos" ON public.photos FOR DELETE TO authenticated
  USING ((SELECT public.photo_can_write(brewery_id, kind, target_type, target_id)));

-- Files waiting to be removed from storage
CREATE TABLE IF NOT EXISTS public.photo_trash (
  path TEXT PRIMARY KEY,
  brewery_id UUID NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS photo_trash_brewery ON public.photo_trash (brewery_id);
ALTER TABLE public.photo_trash ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON public.photo_trash TO authenticated;
REVOKE ALL ON public.photo_trash FROM anon;
DROP POLICY IF EXISTS "Read photo_trash" ON public.photo_trash;
CREATE POLICY "Read photo_trash" ON public.photo_trash FOR SELECT TO authenticated
  USING (brewery_id = (SELECT public.get_user_brewery_id()) OR (SELECT public.is_admin()));
DROP POLICY IF EXISTS "Empty photo_trash" ON public.photo_trash;
CREATE POLICY "Empty photo_trash" ON public.photo_trash FOR DELETE TO authenticated
  USING (brewery_id = (SELECT public.get_user_brewery_id()) OR (SELECT public.is_admin()));

CREATE OR REPLACE FUNCTION public.photos_after_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO photo_trash (path, brewery_id) VALUES
    (public.photo_path(OLD.brewery_id, OLD.kind, OLD.id, OLD.mime, FALSE), OLD.brewery_id),
    (public.photo_path(OLD.brewery_id, OLD.kind, OLD.id, OLD.mime, TRUE), OLD.brewery_id)
  ON CONFLICT (path) DO NOTHING;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS photos_after_delete ON public.photos;
CREATE TRIGGER photos_after_delete AFTER DELETE ON public.photos
  FOR EACH ROW EXECUTE FUNCTION public.photos_after_delete();

-- When an item goes, its photos go too
CREATE OR REPLACE FUNCTION public.delete_item_photos() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM photos WHERE target_type = TG_ARGV[0] AND target_id = OLD.id;
  RETURN OLD;
END $$;
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('tasting_notes', 'tasting_note'), ('brew_logs', 'brew_log'), ('recipes', 'recipe'),
      ('fermentables', 'fermentable'), ('hops', 'hop'), ('cultures', 'culture'), ('miscs', 'misc')) AS v(tbl, typ) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS delete_photos ON public.%I', r.tbl);
    EXECUTE format('CREATE TRIGGER delete_photos AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.delete_item_photos(%L)', r.tbl, r.typ);
  END LOOP;
END $$;

-- The bucket: private, small WebP or JPEG files only
INSERT INTO storage.buckets (id, name, public) VALUES ('photos', 'photos', false) ON CONFLICT (id) DO NOTHING;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'storage' AND table_name = 'buckets' AND column_name = 'file_size_limit') THEN
    UPDATE storage.buckets SET public = false, file_size_limit = 614400, allowed_mime_types = ARRAY['image/webp', 'image/jpeg']
      WHERE id = 'photos';
  END IF;
END $$;

-- A file may be uploaded only for an existing photo row of the caller, at that row's path
CREATE OR REPLACE FUNCTION public.photo_upload_allowed(p_name TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM photos p
    WHERE p.id::text = substring(p_name FROM '/([0-9a-f-]{36})(_thumb)?\.(webp|jpg)$')
      AND p.created_by = auth.uid()
      AND p_name IN (public.photo_path(p.brewery_id, p.kind, p.id, p.mime, FALSE),
                     public.photo_path(p.brewery_id, p.kind, p.id, p.mime, TRUE)));
$$;
-- A file may be removed once its row is gone (it is then in the trash)
CREATE OR REPLACE FUNCTION public.photo_remove_allowed(p_name TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM photo_trash t
    WHERE t.path = p_name AND (t.brewery_id = public.get_user_brewery_id() OR public.is_admin()));
$$;
REVOKE EXECUTE ON FUNCTION public.photo_upload_allowed(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.photo_remove_allowed(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.photo_upload_allowed(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.photo_remove_allowed(TEXT) TO authenticated;

DROP POLICY IF EXISTS "Read brewery photos" ON storage.objects;
CREATE POLICY "Read brewery photos" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'photos'
    AND (SELECT public.photo_can_read(
      CASE WHEN (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' THEN ((storage.foldername(name))[1])::uuid END,
      (storage.foldername(name))[2])));
DROP POLICY IF EXISTS "Upload brewery photos" ON storage.objects;
CREATE POLICY "Upload brewery photos" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'photos' AND (SELECT public.photo_upload_allowed(name)));
DROP POLICY IF EXISTS "Remove trashed photos" ON storage.objects;
CREATE POLICY "Remove trashed photos" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'photos' AND (SELECT public.photo_remove_allowed(name)));

-- App admins: photo use of every brewery, and changing a brewery's limit
CREATE OR REPLACE FUNCTION public.admin_photo_usage()
RETURNS TABLE (brewery_id UUID, photo_count BIGINT, photo_bytes BIGINT, photo_limit INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only app admins' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT b.id, count(p.id), COALESCE(sum(p.bytes + p.thumb_bytes), 0)::BIGINT, b.photo_limit
    FROM breweries b LEFT JOIN photos p ON p.brewery_id = b.id
    GROUP BY b.id, b.photo_limit;
END $$;
CREATE OR REPLACE FUNCTION public.admin_set_photo_limit(p_brewery UUID, p_limit INT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only app admins' USING ERRCODE = '42501'; END IF;
  UPDATE breweries SET photo_limit = p_limit WHERE id = p_brewery;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_photo_usage() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_photo_limit(UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_photo_usage() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_photo_limit(UUID, INT) TO authenticated;
