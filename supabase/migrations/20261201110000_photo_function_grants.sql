-- Review #244 (points 1 and 2): close two small holes in the photo functions.
-- 1. The four SECURITY DEFINER trigger functions still had the default EXECUTE for PUBLIC, anon and
--    authenticated. Triggers do not need it (EXECUTE is only checked when a trigger is created).
-- 2. photo_target_exists() does not check the caller's brewery, so a signed-in user could ask whether an
--    item exists in another brewery. Only photo_can_write() calls it, and that runs as the owner
--    (SECURITY DEFINER), so nobody else needs to call it.
-- Idempotent and compatible with the app in production: the app never calls these functions directly.
REVOKE EXECUTE ON FUNCTION public.breweries_guard_photo_limit() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.photos_before_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.photos_after_delete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_item_photos() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.photo_target_exists(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
