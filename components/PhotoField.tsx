import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Photo, PhotoColourEstimate, PhotoTargetType } from '../types';
import { useTranslation } from '../App';
import { PhotoError, PreparedPhoto, preparePhoto, photoService } from '../services/photoService';
import { ACCEPTED_IMAGE, diffPhotos, formatBytes, PhotoChangeSet } from '../services/photos';

/** A photo in a form: already stored (photo) or picked and resized but not uploaded yet (prepared) */
export interface PhotoDraft {
  key: string;
  photo?: Photo;
  prepared?: PreparedPhoto;
  /** Thumbnail or object URL to show */
  url?: string;
  ai?: PhotoColourEstimate | null;
  /** Size of the original file, to show what resizing saved */
  originalBytes?: number;
}

export type PhotoChanges = PhotoChangeSet<PreparedPhoto>;
export const photoChanges = (original: Photo[], drafts: PhotoDraft[]): PhotoChanges => diffPhotos(original, drafts);

/** Full-size photo over the page; Escape or a click closes it */
export const PhotoLightbox: React.FC<{ photo: Photo | null; src?: string; onClose: () => void }> = ({ photo, src, onClose }) => {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | undefined>(src);
  useEffect(() => {
    if (src || !photo) return;
    let live = true;
    photoService.urls([photo], false).then(u => { if (live) setUrl(u[photo.id]); });
    return () => { live = false; };
  }, [photo, src]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={t('photo_label')} className="fixed inset-0 z-[100] bg-black/85 flex items-center justify-center p-4" onClick={onClose}>
      <button type="button" onClick={onClose} aria-label={t('close_btn')} title={t('close_btn')} className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white hover:bg-white/25">
        <i className="fas fa-times" aria-hidden="true"></i>
      </button>
      {url ? <img src={url} alt={t('photo_label')} className="max-w-full max-h-full object-contain rounded-lg" onClick={e => e.stopPropagation()} />
        : <i className="fas fa-spinner fa-spin text-white text-2xl" aria-hidden="true"></i>}
    </div>
  );
};

interface PhotoFieldProps {
  id: string;
  label: string;
  drafts: PhotoDraft[];
  onChange: (drafts: PhotoDraft[]) => void;
  max: number;
  /** Shown below each photo (e.g. the colour estimate button) */
  renderExtra?: (draft: PhotoDraft) => React.ReactNode;
}

/** Take or pick photos; they are resized here and uploaded when the form is saved */
export const PhotoField: React.FC<PhotoFieldProps> = ({ id, label, drafts, onChange, max, renderExtra }) => {
  const { t, lang } = useTranslation();
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<PhotoDraft | null>(null);
  const [dragging, setDragging] = useState(false);
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;

  // Object URLs of picked photos are released when the form closes
  useEffect(() => () => {
    draftsRef.current.forEach(d => { if (d.prepared && d.url?.startsWith('blob:')) URL.revokeObjectURL(d.url); });
  }, []);

  const addFiles = async (files: File[]) => {
    setError('');
    const room = max - draftsRef.current.length;
    if (room <= 0) { setError(t('photo_item_limit')); return; }
    setBusy(true);
    const added: PhotoDraft[] = [];
    for (const file of files.slice(0, room)) {
      try {
        const prepared = await preparePhoto(file);
        added.push({ key: crypto.randomUUID(), prepared, url: URL.createObjectURL(prepared.thumb), originalBytes: file.size });
      } catch (e) {
        setError(t(e instanceof PhotoError ? e.key : 'photo_not_image'));
      }
    }
    setBusy(false);
    if (added.length) onChange([...draftsRef.current, ...added]);
    if (files.length > room) setError(t('photo_item_limit'));
  };

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) addFiles(files);
  };

  const remove = (draft: PhotoDraft) => {
    if (draft.prepared && draft.url?.startsWith('blob:')) URL.revokeObjectURL(draft.url);
    onChange(drafts.filter(d => d.key !== draft.key));
  };

  const openSrc = useMemo(() => (open?.prepared ? URL.createObjectURL(open.prepared.blob) : undefined), [open]);
  useEffect(() => () => { if (openSrc) URL.revokeObjectURL(openSrc); }, [openSrc]);

  const full = drafts.length >= max;

  return (
    <div
      className={`space-y-2 rounded-xl ${dragging ? 'ring-2 ring-[var(--color-accent)]' : ''}`}
      onDragOver={e => { if (!full) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files || [])); }}
    >
      <p id={`${id}-label`} className="text-[10px] font-black text-stone-500 uppercase tracking-widest">{label}</p>
      {drafts.length > 0 && (
        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3" aria-labelledby={`${id}-label`}>
          {drafts.map((d, i) => (
            <li key={d.key} className="space-y-2">
              <div className="relative aspect-[4/3] rounded-lg overflow-hidden border border-stone-200 bg-stone-100">
                <button type="button" onClick={() => setOpen(d)} className="block w-full h-full" aria-label={`${t('photo_open')} ${i + 1}`} title={t('photo_open')}>
                  {d.url ? <img src={d.url} alt="" className="w-full h-full object-cover" /> : <i className="fas fa-image text-stone-300" aria-hidden="true"></i>}
                </button>
                <button type="button" onClick={() => remove(d)} aria-label={t('photo_remove')} title={t('photo_remove')}
                  className="absolute top-1.5 right-1.5 w-8 h-8 rounded-full bg-stone-900/75 text-white hover:bg-stone-900">
                  <i className="fas fa-times text-xs" aria-hidden="true"></i>
                </button>
                {d.prepared && d.originalBytes ? (
                  <span className="absolute left-1.5 bottom-1.5 px-1.5 py-0.5 rounded bg-stone-900/75 text-white text-[10px] font-bold">
                    {formatBytes(d.originalBytes, lang)} → {formatBytes(d.prepared.blob.size, lang)}
                  </span>
                ) : null}
              </div>
              {renderExtra?.(d)}
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <div className="flex flex-wrap gap-2">
          <input ref={cameraRef} id={`${id}-camera`} name={`${id}_camera`} type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPick} tabIndex={-1} aria-hidden="true" />
          <input ref={galleryRef} id={`${id}-gallery`} name={`${id}_gallery`} type="file" accept={ACCEPTED_IMAGE} multiple className="sr-only" onChange={onPick} tabIndex={-1} aria-hidden="true" />
          <button type="button" disabled={busy} onClick={() => cameraRef.current?.click()} className="px-4 py-2.5 rounded-xl border border-stone-300 bg-white text-stone-800 font-bold text-sm flex items-center gap-2 hover:bg-stone-50 disabled:opacity-50">
            <i className={`fas ${busy ? 'fa-spinner fa-spin' : 'fa-camera'}`} aria-hidden="true"></i>{busy ? t('photo_resizing') : t('photo_take')}
          </button>
          <button type="button" disabled={busy} onClick={() => galleryRef.current?.click()} className="px-4 py-2.5 rounded-xl border border-stone-300 bg-white text-stone-800 font-bold text-sm flex items-center gap-2 hover:bg-stone-50 disabled:opacity-50">
            <i className="fas fa-images" aria-hidden="true"></i>{t('photo_choose')}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-xs font-bold text-red-600">{error}</p>}
      {open && <PhotoLightbox photo={open.photo ?? null} src={openSrc} onClose={() => setOpen(null)} />}
    </div>
  );
};

/** Thumbnails of the photos of many items at once, for lists; keyed by item id */
export const useItemPhotos = (targetType: PhotoTargetType, ids: string[], enabled: boolean, version = 0) => {
  const key = useMemo(() => [...ids].sort().join(','), [ids]);
  const [state, setState] = useState<{ photos: Record<string, Photo[]>; urls: Record<string, string> }>({ photos: {}, urls: {} });
  useEffect(() => {
    if (!enabled || !key) return;
    let live = true;
    (async () => {
      const list = await photoService.list(targetType, key.split(','));
      const urls = await photoService.urls(list, true);
      if (!live) return;
      const photos: Record<string, Photo[]> = {};
      list.forEach(p => { (photos[p.target_id] ||= []).push(p); });
      setState({ photos, urls });
    })();
    return () => { live = false; };
  }, [targetType, key, enabled, version]);
  return state;
};

/** A row of small thumbnails that open full size */
export const PhotoStrip: React.FC<{ photos: Photo[]; urls: Record<string, string> }> = ({ photos, urls }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState<Photo | null>(null);
  if (!photos.length) return null;
  return (
    <>
      <ul className="flex flex-wrap gap-2" aria-label={t('photos_label')}>
        {photos.map((p, i) => (
          <li key={p.id}>
            <button type="button" onClick={() => setOpen(p)} aria-label={`${t('photo_open')} ${i + 1}`} title={t('photo_open')}
              className="block w-20 h-16 rounded-lg overflow-hidden border border-[var(--color-border)] bg-[var(--color-bg-subtle)]">
              {urls[p.id] ? <img src={urls[p.id]} alt="" loading="lazy" className="w-full h-full object-cover" /> : null}
            </button>
          </li>
        ))}
      </ul>
      {open && <PhotoLightbox photo={open} onClose={() => setOpen(null)} />}
    </>
  );
};
