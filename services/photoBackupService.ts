import { Photo, PhotoColourEstimate, PhotoKind, PhotoTargetType } from '../types';
import { BACKUP_JSON, BreweryBackup, imageMime, PhotoBackupRow, photoFileName } from './backup';
import { PhotoError, PreparedPhoto, preparePhoto, photoService } from './photoService';
import { PHOTO_MAX_BYTES, THUMB_MAX_BYTES } from './photos';
import { makeZip, ZipEntry } from './zip';

export type Progress = (done: number, total: number) => void;

/** Runs fn over the items, a few at a time, in order of the results */
const inBatches = async <T, R>(items: T[], size: number, fn: (item: T) => Promise<R>, progress?: Progress): Promise<R[]> => {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
    progress?.(Math.min(items.length, i + size), items.length);
  }
  return out;
};

const toRow = (p: Photo): PhotoBackupRow => ({
  id: p.id, kind: p.kind, target_type: p.target_type, target_id: p.target_id, mime: p.mime,
  width: p.width ?? null, height: p.height ?? null, lot: p.lot ?? null, best_before: p.best_before ?? null,
  ai: (p.ai as unknown as Record<string, unknown>) ?? null, created_at: p.created_at,
});

/**
 * The brewery backup as a ZIP: backup.json (with the photo rows) and every photo with its
 * thumbnail under photos/. Photos whose file cannot be read are left out of the rows too.
 */
export const makeBackupZip = async (backup: BreweryBackup, progress?: Progress): Promise<{ zip: Blob; photos: number; missing: number }> => {
  const photos = await photoService.listKind(backup.brewery.id);
  const files = await inBatches(photos, 4, async p => {
    const [main, thumb] = await Promise.all([photoService.download(p, false), photoService.download(p, true)]);
    return { p, main, thumb };
  }, progress);
  const entries: ZipEntry[] = [];
  const rows: PhotoBackupRow[] = [];
  for (const { p, main, thumb } of files) {
    if (!main) continue;
    const row = toRow(p);
    rows.push(row);
    entries.push({ name: photoFileName(row), data: main });
    if (thumb) entries.push({ name: photoFileName(row, true), data: thumb });
  }
  const json = new Blob([JSON.stringify({ ...backup, tables: { ...backup.tables, photos: rows } }, null, 2)], { type: 'application/json' });
  const zip = await makeZip([{ name: BACKUP_JSON, data: json }, ...entries]);
  return { zip, photos: rows.length, missing: photos.length - rows.length };
};

const checkedImage = async (blob: Blob | undefined, mime: string, maxBytes: number): Promise<Blob | null> => {
  if (!blob || blob.size === 0 || blob.size > maxBytes) return null;
  const type = imageMime(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
  return type === mime ? new Blob([blob], { type }) : null;
};

/** The files of a photo, ready to upload: as they are when valid, otherwise made again from the photo */
const preparedFrom = async (source: PhotoBackupRow, files: Map<string, Blob>): Promise<PreparedPhoto | null> => {
  const main = await checkedImage(files.get(photoFileName(source)), source.mime, PHOTO_MAX_BYTES);
  const thumb = await checkedImage(files.get(photoFileName(source, true)), source.mime, THUMB_MAX_BYTES);
  const side = (n: number | null | undefined) => (Number.isInteger(n) && n! >= 1 && n! <= 4000 ? n! : null);
  const width = side(source.width), height = side(source.height);
  if (main && thumb && width && height) return { blob: main, thumb, mime: source.mime, width, height };
  const original = files.get(photoFileName(source));
  if (!original || !imageMime(new Uint8Array(await original.slice(0, 12).arrayBuffer()))) return null;
  try {
    return await preparePhoto(new File([original], photoFileName(source).split('/')[1], { type: source.mime }));
  } catch {
    return null;
  }
};

export interface PhotoRestoreResult { added: number; failed: number; limitReached: boolean }

/** Adds the planned photos to the brewery; the database checks rights and limits for each */
export const restorePhotos = async (
  breweryId: string,
  add: { row: PhotoBackupRow; source: PhotoBackupRow }[],
  files: Map<string, Blob>,
  progress?: Progress,
): Promise<PhotoRestoreResult> => {
  const result: PhotoRestoreResult = { added: 0, failed: 0, limitReached: false };
  // One at a time: the brewery limit is checked per photo
  for (let i = 0; i < add.length; i++) {
    const { row, source } = add[i];
    progress?.(i, add.length);
    if (result.limitReached) { result.failed++; continue; }
    const prepared = await preparedFrom(source, files);
    if (!prepared) { result.failed++; continue; }
    try {
      await photoService.add(breweryId, row.kind as PhotoKind, row.target_type as PhotoTargetType, row.target_id, prepared, {
        ai: (row.ai as unknown as PhotoColourEstimate | null) ?? null, lot: row.lot ?? null, best_before: row.best_before ?? null,
      }, row.id);
      result.added++;
    } catch (e) {
      result.failed++;
      if (e instanceof PhotoError && e.key === 'photo_limit_reached') result.limitReached = true;
    }
  }
  progress?.(add.length, add.length);
  return result;
};

/** Ids of the photos the brewery already has */
export const existingPhotoIds = async (breweryId: string): Promise<Set<string>> =>
  new Set((await photoService.listKind(breweryId)).map(p => p.id));

/** Saves a file */
export const downloadBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
