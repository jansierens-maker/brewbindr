import { supabase } from './supabaseClient';
import { LotReading, Photo, PhotoColourEstimate, PhotoKind, PhotoTargetType } from '../types';
import {
  fitWithin, MAX_ORIGINAL_BYTES, PhotoChangeSet, PhotoDetails, PHOTO_MAX_BYTES, PHOTO_MAX_SIDE, photoErrorKey, photoPath, THUMB_MAX_BYTES, THUMB_MAX_SIDE,
} from './photos';

const BUCKET = 'photos';
/** Signed URLs stay valid a day; the same URL is reused so the browser cache keeps working */
const URL_SECONDS = 24 * 60 * 60;

/** A photo resized in the browser, ready to upload */
export interface PreparedPhoto {
  blob: Blob;
  thumb: Blob;
  mime: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
}

export class PhotoError extends Error {
  constructor(public key: 'photo_limit_reached' | 'photo_item_limit' | 'photo_upload_failed' | 'photo_not_image' | 'photo_too_large') {
    super(key);
  }
}

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));

/**
 * Draws the image at most maxSide pixels on its long side and encodes it as WebP (JPEG where
 * the browser cannot make WebP), lowering the quality until it fits maxBytes. Re-encoding also
 * drops the EXIF data, GPS location included.
 */
const shrink = async (
  source: ImageBitmap, maxSide: number, maxBytes: number, quality: number, forceMime?: 'image/webp' | 'image/jpeg',
): Promise<{ blob: Blob; mime: 'image/webp' | 'image/jpeg'; width: number; height: number }> => {
  let side = maxSide;
  for (let attempt = 0; attempt < 6; attempt++) {
    const { width, height } = fitWithin(source.width, source.height, side);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new PhotoError('photo_not_image');
    ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background in JPEG
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    const q = Math.max(0.5, quality - attempt * 0.08);
    let blob = forceMime === 'image/jpeg' ? null : await encode(canvas, 'image/webp', q);
    if (!blob || blob.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', q);
    if (!blob) throw new PhotoError('photo_not_image');
    const mime = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    if (blob.size <= maxBytes) return { blob, mime, width, height };
    if (attempt >= 2) side = Math.round(side * 0.85);
  }
  throw new PhotoError('photo_too_large');
};

/** Resizes a picked or taken photo to the stored size and a thumbnail. */
export const preparePhoto = async (file: File): Promise<PreparedPhoto> => {
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) throw new PhotoError('photo_not_image');
  if (file.size > MAX_ORIGINAL_BYTES) throw new PhotoError('photo_too_large');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError('photo_not_image');
  }
  try {
    const main = await shrink(bitmap, PHOTO_MAX_SIDE, PHOTO_MAX_BYTES, 0.8);
    // The thumbnail uses the same format, so both files share one extension
    const thumb = await shrink(bitmap, THUMB_MAX_SIDE, THUMB_MAX_BYTES, 0.75, main.mime);
    return { blob: main.blob, thumb: thumb.blob, mime: main.mime, width: main.width, height: main.height };
  } finally {
    bitmap.close();
  }
};

const urlCache = new Map<string, { url: string; expires: number }>();

export const photoService = {
  /** The photos of these items, oldest first */
  async list(targetType: PhotoTargetType, targetIds: string[]): Promise<Photo[]> {
    const client = supabase;
    if (!client || targetIds.length === 0) return [];
    const { data, error } = await client.from('photos').select('*')
      .eq('target_type', targetType).in('target_id', targetIds).order('created_at');
    if (error) {
      console.error('Photos could not be read:', error.message);
      return [];
    }
    return (data || []) as Photo[];
  },

  /** Signed URLs for these photos (thumbnails or full size), keyed by photo id */
  async urls(photos: Photo[], thumb: boolean): Promise<Record<string, string>> {
    const client = supabase;
    const out: Record<string, string> = {};
    if (!client) return out;
    const now = Date.now();
    const missing: string[] = [];
    for (const p of photos) {
      const path = photoPath(p, thumb);
      const hit = urlCache.get(path);
      if (hit && hit.expires > now + 60_000) out[p.id] = hit.url;
      else missing.push(path);
    }
    if (missing.length) {
      const { data, error } = await client.storage.from(BUCKET).createSignedUrls(missing, URL_SECONDS);
      if (error) console.error('Photo links could not be made:', error.message);
      for (const row of data || []) {
        if (!row.signedUrl || !row.path) continue;
        urlCache.set(row.path, { url: row.signedUrl, expires: now + URL_SECONDS * 1000 });
      }
      for (const p of photos) {
        const hit = urlCache.get(photoPath(p, thumb));
        if (hit) out[p.id] = hit.url;
      }
    }
    return out;
  },

  /** Adds a photo: first the row (the database checks rights and limits), then the files. */
  async add(
    breweryId: string, kind: PhotoKind, targetType: PhotoTargetType, targetId: string,
    prepared: PreparedPhoto, details: PhotoDetails = {}, id: string = crypto.randomUUID(),
  ): Promise<Photo> {
    const client = supabase;
    if (!client) throw new PhotoError('photo_upload_failed');
    const row = {
      id,
      brewery_id: breweryId,
      kind,
      target_type: targetType,
      target_id: targetId,
      mime: prepared.mime,
      bytes: prepared.blob.size,
      thumb_bytes: prepared.thumb.size,
      width: prepared.width,
      height: prepared.height,
      ai: details.ai ?? null,
      lot: details.lot ?? null,
      best_before: details.best_before ?? null,
    };
    const { data, error } = await client.from('photos').insert(row).select().single();
    if (error || !data) {
      console.error('Photo could not be added:', error?.message);
      throw new PhotoError(photoErrorKey(error?.message));
    }
    const photo = data as Photo;
    const bucket = client.storage.from(BUCKET);
    const options = { contentType: prepared.mime, cacheControl: '31536000', upsert: false };
    const main = await bucket.upload(photoPath(photo), prepared.blob, options);
    const thumb = main.error ? main : await bucket.upload(photoPath(photo, true), prepared.thumb, options);
    if (main.error || thumb.error) {
      console.error('Photo could not be uploaded:', (main.error || thumb.error)?.message);
      await this.remove(photo.id);
      throw new PhotoError('photo_upload_failed');
    }
    return photo;
  },

  /** Saves the estimate, lot or best-before date of a stored photo */
  async setDetails(id: string, details: PhotoDetails) {
    const client = supabase;
    if (!client) return;
    const { error } = await client.from('photos').update(details).eq('id', id);
    if (error) {
      console.error('Photo details could not be saved:', error.message);
      throw new PhotoError('photo_upload_failed');
    }
  },

  /** The photos of a brewery, of one kind (e.g. every packaging photo for the stock) or all, oldest first */
  async listKind(breweryId: string, kind?: PhotoKind): Promise<Photo[]> {
    const client = supabase;
    if (!client) return [];
    let query = client.from('photos').select('*').eq('brewery_id', breweryId);
    if (kind) query = query.eq('kind', kind);
    const { data, error } = await query.order('created_at');
    if (error) {
      console.error('Photos could not be read:', error.message);
      return [];
    }
    return (data || []) as Photo[];
  },

  /** The file of a photo (or its thumbnail), for the backup; null when it cannot be read */
  async download(photo: Photo, thumb: boolean): Promise<Blob | null> {
    const client = supabase;
    if (!client) return null;
    const { data, error } = await client.storage.from(BUCKET).download(photoPath(photo, thumb));
    if (error) {
      console.error('Photo could not be downloaded:', error.message);
      return null;
    }
    return data;
  },

  /** Deletes a photo; its files go via the trash */
  async remove(id: string) {
    const client = supabase;
    if (!client) return;
    const { error } = await client.from('photos').delete().eq('id', id);
    if (error) {
      console.error('Photo could not be deleted:', error.message);
      throw new PhotoError('photo_upload_failed');
    }
    await this.emptyTrash();
  },

  /**
   * Removes the files of deleted photos from storage (the database queues them in photo_trash
   * when a photo, or the note, brew or recipe it belongs to, is deleted). Safe to call often.
   */
  async emptyTrash() {
    const client = supabase;
    if (!client) return;
    try {
      const { data, error } = await client.from('photo_trash').select('path').limit(200);
      if (error || !data?.length) return;
      const paths = data.map(r => r.path as string);
      const removed = await client.storage.from(BUCKET).remove(paths);
      if (removed.error) {
        console.error('Photo files could not be removed:', removed.error.message);
        return;
      }
      await client.from('photo_trash').delete().in('path', paths);
    } catch (e) {
      console.error('Photo trash could not be emptied:', (e as Error).message);
    }
  },

  /** Number of photos and bytes used by a brewery, and its limit */
  async usage(breweryId: string): Promise<{ count: number; bytes: number; limit: number; byKind: Record<PhotoKind, number> } | null> {
    const client = supabase;
    if (!client) return null;
    const [photos, brewery] = await Promise.all([
      client.from('photos').select('kind, bytes, thumb_bytes').eq('brewery_id', breweryId),
      client.from('breweries').select('photo_limit').eq('id', breweryId).maybeSingle(),
    ]);
    if (photos.error) return null;
    const byKind: Record<PhotoKind, number> = { tasting: 0, label: 0, ingredient: 0 };
    let bytes = 0;
    for (const p of photos.data || []) {
      byKind[p.kind as PhotoKind] = (byKind[p.kind as PhotoKind] || 0) + 1;
      bytes += (p.bytes || 0) + (p.thumb_bytes || 0);
    }
    return { count: photos.data?.length || 0, bytes, limit: (brewery.data as { photo_limit?: number } | null)?.photo_limit ?? 200, byKind };
  },

  /** The photo as base64, for the colour estimate */
  async toBase64(blob: Blob): Promise<string> {
    const buffer = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < buffer.length; i += 0x8000) binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
    return btoa(binary);
  },

  /** Asks Gemini for colour, clarity and head; throws with code AI_DAILY_LIMIT or NO_BEER */
  async estimateColour(blob: Blob, targetEbc?: number, style?: string): Promise<PhotoColourEstimate> {
    const client = supabase;
    const { data } = (await client?.auth.getSession()) ?? { data: { session: null } };
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (data?.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`;
    const response = await fetch('/api/estimate-colour', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        image: await this.toBase64(blob),
        mime: blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp',
        ...(targetEbc !== undefined && Number.isFinite(targetEbc) ? { target_ebc: Math.round(targetEbc) } : {}),
        ...(style ? { style: style.slice(0, 80) } : {}),
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body.error || 'Colour estimate failed'), { code: body.code });
    return body as PhotoColourEstimate;
  },

  /** Asks Gemini for the lot number and date on a package; throws with code AI_DAILY_LIMIT or NO_LOT */
  async readLot(blob: Blob, ingredient?: string): Promise<LotReading> {
    const client = supabase;
    const { data } = (await client?.auth.getSession()) ?? { data: { session: null } };
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (data?.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`;
    const response = await fetch('/api/read-lot', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        image: await this.toBase64(blob),
        mime: blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp',
        ...(ingredient ? { ingredient: ingredient.slice(0, 100) } : {}),
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body.error || 'Reading the lot failed'), { code: body.code });
    return body as LotReading;
  },
};

/**
 * Saves what a form changed in an item's photos: removes, then estimate updates, then uploads.
 * Returns the translation key of the first error, or null when everything was saved.
 */
export const applyPhotoChanges = async (
  changes: PhotoChangeSet<PreparedPhoto>,
  breweryId: string, kind: PhotoKind, targetType: PhotoTargetType, targetId: string,
): Promise<string | null> => {
  let failed: string | null = null;
  const note = (e: unknown) => { failed ||= e instanceof PhotoError ? e.key : 'photo_upload_failed'; };
  for (const id of changes.remove) await photoService.remove(id).catch(note);
  for (const { id, ...details } of changes.update) await photoService.setDetails(id, details).catch(note);
  for (const { prepared, ...details } of changes.add) {
    await photoService.add(breweryId, kind, targetType, targetId, prepared, details).catch(note);
  }
  return failed;
};

/**
 * URL of the label to print: the brew's own label, else the recipe's. Waits until the
 * picture is loaded, so it is on the page when the print dialog opens. Undefined when none.
 */
export const printableLabel = async (recipeId?: string, brewId?: string): Promise<string | undefined> => {
  try {
    const own = brewId ? await photoService.list('brew_log', [brewId]) : [];
    const label = own[0] ?? (recipeId ? (await photoService.list('recipe', [recipeId]))[0] : undefined);
    if (!label) return undefined;
    const url = (await photoService.urls([label], false))[label.id];
    if (!url) return undefined;
    const img = new Image();
    img.src = url;
    await Promise.race([img.decode(), new Promise(resolve => setTimeout(resolve, 4000))]);
    return url;
  } catch {
    return undefined;
  }
};
