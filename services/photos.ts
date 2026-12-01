import { Photo, PhotoColourEstimate, PhotoKind } from '../types';

/** Long side of a stored photo, and of its thumbnail (pixels) */
export const PHOTO_MAX_SIDE = 1600;
export const THUMB_MAX_SIDE = 400;
/** The bucket accepts files up to 600 kB (see the migration); stay under it */
export const PHOTO_MAX_BYTES = 600 * 1024;
export const THUMB_MAX_BYTES = 200 * 1024;
/** Photos per item (the database enforces the same numbers) */
export const PHOTOS_PER_ITEM: Record<PhotoKind, number> = { tasting: 3, label: 1, ingredient: 2 };
/** Files given to the photo picker; anything else is refused before resizing */
export const ACCEPTED_IMAGE = 'image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif';
/** Larger originals are refused: they would only make the phone slow */
export const MAX_ORIGINAL_BYTES = 40 * 1024 * 1024;

/** Size that fits within maxSide on its long side, never enlarged */
export const fitWithin = (width: number, height: number, maxSide: number): { width: number; height: number } => {
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

/** Storage path of a photo or its thumbnail; same as public.photo_path in the database */
export const photoPath = (p: Pick<Photo, 'brewery_id' | 'kind' | 'id' | 'mime'>, thumb = false): string =>
  `${p.brewery_id}/${p.kind}/${p.id}${thumb ? '_thumb' : ''}${p.mime === 'image/jpeg' ? '.jpg' : '.webp'}`;

/** Translation key for an error from the database or storage */
export const photoErrorKey = (message: string | undefined): 'photo_limit_reached' | 'photo_item_limit' | 'photo_upload_failed' => {
  if (message?.includes('photo_limit_reached')) return 'photo_limit_reached';
  if (message?.includes('photo_item_limit')) return 'photo_item_limit';
  return 'photo_upload_failed';
};

/** "11,8 MB" / "640 kB" */
export const formatBytes = (bytes: number, lang: string): string => {
  const locale = lang === 'en' ? 'en-US' : lang === 'fr' ? 'fr-FR' : 'nl-NL';
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString(locale)} kB`;
};

/** One line for the tasting note, in the reader's language, from Gemini's estimate */
export const estimateSummary = (
  e: PhotoColourEstimate,
  colour: string,
  t: (key: string) => string,
): string => {
  const parts = [`${t('colour_estimated')}: ${colour}`, t(`clarity_${e.clarity}`)];
  if (e.head_colour !== 'none' && e.head_texture !== 'none') {
    parts.push(`${t('head_label')}: ${t(`head_texture_${e.head_texture}`)}, ${t(`head_colour_${e.head_colour}`)}`);
  } else {
    parts.push(t('head_none'));
  }
  return parts.join(' · ');
};

/** What can be saved with a photo besides the file: Gemini's estimate, a package's lot and best-before date */
export interface PhotoDetails {
  ai?: PhotoColourEstimate | null;
  lot?: string | null;
  best_before?: string | null;
}

/** What a form changes in an item's photos when it is saved */
export interface PhotoChangeSet<P> {
  add: ({ prepared: P } & PhotoDetails)[];
  remove: string[];
  /** Stored photos whose details changed (only the changed fields) */
  update: ({ id: string } & PhotoDetails)[];
}

/** Empty text is no lot / no date */
const clean = (value: string | null | undefined): string | null => (value?.trim() ? value.trim() : null);

/** Compares the stored photos with the form's working copy */
export const diffPhotos = <P>(
  original: Photo[],
  drafts: ({ photo?: Photo; prepared?: P } & PhotoDetails)[],
): PhotoChangeSet<P> => {
  const kept = new Set(drafts.filter(d => d.photo).map(d => d.photo!.id));
  const update: PhotoChangeSet<P>['update'] = [];
  for (const d of drafts) {
    if (!d.photo) continue;
    const change: { id: string } & PhotoDetails = { id: d.photo.id };
    if ('ai' in d && JSON.stringify(d.ai ?? null) !== JSON.stringify(d.photo.ai ?? null)) change.ai = d.ai ?? null;
    if ('lot' in d && clean(d.lot) !== clean(d.photo.lot)) change.lot = clean(d.lot);
    if ('best_before' in d && clean(d.best_before) !== clean(d.photo.best_before)) change.best_before = clean(d.best_before);
    if (Object.keys(change).length > 1) update.push(change);
  }
  return {
    add: drafts.filter(d => d.prepared && !d.photo).map(d => ({
      prepared: d.prepared as P,
      ...('ai' in d ? { ai: d.ai ?? null } : {}),
      ...(clean(d.lot) ? { lot: clean(d.lot) } : {}),
      ...(clean(d.best_before) ? { best_before: clean(d.best_before) } : {}),
    })),
    remove: original.filter(p => !kept.has(p.id)).map(p => p.id),
    update,
  };
};

/** Today as YYYY-MM-DD in local time */
export const todayIso = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** Whole days from today until a YYYY-MM-DD date (negative when it has passed) */
export const daysUntil = (date: string, today: string): number =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

export type ExpiryState = 'expired' | 'soon';

/** The earliest best-before date per ingredient (from its packaging photos), and whether to warn */
export interface IngredientExpiry {
  bestBefore: string;
  days: number;
  state: ExpiryState | null;
}

/**
 * Per ingredient id: the package that expires first. Warns ('soon') from warnDays before that
 * date, and 'expired' from the day after it.
 */
export const ingredientExpiry = (photos: Pick<Photo, 'target_id' | 'best_before'>[], today: string, warnDays: number): Map<string, IngredientExpiry> => {
  const out = new Map<string, IngredientExpiry>();
  for (const p of photos) {
    if (!p.best_before) continue;
    const date = p.best_before.slice(0, 10);
    const known = out.get(p.target_id);
    if (known && known.bestBefore <= date) continue;
    const days = daysUntil(date, today);
    out.set(p.target_id, { bestBefore: date, days, state: days < 0 ? 'expired' : days <= warnDays ? 'soon' : null });
  }
  return out;
};
