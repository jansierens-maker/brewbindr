import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Photo } from '../types';
import { useTranslation } from '../App';
import { PhotoError, preparePhoto, photoService } from '../services/photoService';
import { ACCEPTED_IMAGE } from '../services/photos';
import { PhotoLightbox } from './PhotoField';

interface LabelCardProps {
  breweryId: string;
  /** The recipe or the brew the label belongs to */
  targetType: 'recipe' | 'brew_log';
  targetId: string;
  /** For a brew: the recipe, whose label is shown when the brew has none of its own */
  recipeId?: string;
  canEdit: boolean;
  /** Called after the label was added, replaced or removed */
  onChanged?: () => void;
}

const loadLabel = async (type: 'recipe' | 'brew_log', id: string): Promise<{ photo: Photo; url?: string } | null> => {
  const [photo] = await photoService.list(type, [id]);
  if (!photo) return null;
  const urls = await photoService.urls([photo], false);
  return { photo, url: urls[photo.id] };
};

/** The label of a recipe or a brew: one picture, saved at once (no form to save) */
const LabelCard: React.FC<LabelCardProps> = ({ breweryId, targetType, targetId, recipeId, canEdit, onChanged }) => {
  const { t } = useTranslation();
  const [own, setOwn] = useState<{ photo: Photo; url?: string } | null>(null);
  const [inherited, setInherited] = useState<{ photo: Photo; url?: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Photo | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const [mine, fromRecipe] = await Promise.all([
      loadLabel(targetType, targetId),
      targetType === 'brew_log' && recipeId ? loadLabel('recipe', recipeId) : Promise.resolve(null),
    ]);
    setOwn(mine);
    setInherited(fromRecipe);
    setLoaded(true);
  }, [targetType, targetId, recipeId]);
  useEffect(() => { reload(); }, [reload]);

  const upload = async (file: File) => {
    setError('');
    setBusy(true);
    try {
      const prepared = await preparePhoto(file);
      // One label per item: the old one goes first
      if (own) await photoService.remove(own.photo.id);
      await photoService.add(breweryId, 'label', targetType, targetId, prepared);
      await reload();
      onChanged?.();
    } catch (e) {
      setError(t(e instanceof PhotoError ? e.key : 'photo_upload_failed'));
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) upload(file);
  };

  const remove = async () => {
    if (!own || !confirm(t('label_remove_confirm'))) return;
    setBusy(true);
    try {
      await photoService.remove(own.photo.id);
      await reload();
      onChanged?.();
    } catch (e) {
      setError(t(e instanceof PhotoError ? e.key : 'photo_upload_failed'));
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return null;
  const shown = own ?? inherited;
  if (!shown && !canEdit) return null;
  const id = `label-${targetType}`;

  return (
    <section aria-labelledby={`${id}-title`} className="bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-3" data-testid="label-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`${id}-title`} className="text-[10px] font-black text-stone-500 uppercase tracking-widest">{t('label_title')}</h3>
        {targetType === 'brew_log' && shown && (
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${own ? 'bg-blue-50 text-blue-700' : 'bg-green-50 text-green-700'}`}>
            {own ? t('label_own_brew') : t('label_from_recipe')}
          </span>
        )}
      </div>
      {shown ? (
        <button type="button" onClick={() => setOpen(shown.photo)} className="block w-full max-w-xs rounded-lg overflow-hidden border border-stone-200 bg-stone-50"
          aria-label={t('photo_open')} title={t('photo_open')}>
          {shown.url ? <img src={shown.url} alt={t('label_title')} className="w-full h-auto max-h-80 object-contain" /> : <span className="block h-40" />}
        </button>
      ) : (
        <p className="text-sm text-stone-500">{targetType === 'recipe' ? t('label_none_recipe') : t('label_none_brew')}</p>
      )}
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <input ref={cameraRef} id={`${id}-camera`} name={`${id}_camera`} type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPick} tabIndex={-1} aria-hidden="true" />
          <input ref={galleryRef} id={`${id}-gallery`} name={`${id}_gallery`} type="file" accept={ACCEPTED_IMAGE} className="sr-only" onChange={onPick} tabIndex={-1} aria-hidden="true" />
          <button type="button" disabled={busy} onClick={() => cameraRef.current?.click()} className="px-4 py-2 rounded-xl border border-stone-300 bg-white text-stone-800 font-bold text-sm flex items-center gap-2 hover:bg-stone-50 disabled:opacity-50">
            <i className={`fas ${busy ? 'fa-spinner fa-spin' : 'fa-camera'}`} aria-hidden="true"></i>{busy ? t('photo_saving') : t('photo_take')}
          </button>
          <button type="button" disabled={busy} onClick={() => galleryRef.current?.click()} className="px-4 py-2 rounded-xl border border-stone-300 bg-white text-stone-800 font-bold text-sm flex items-center gap-2 hover:bg-stone-50 disabled:opacity-50">
            <i className="fas fa-images" aria-hidden="true"></i>{own ? t('label_replace') : t('photo_choose')}
          </button>
          {own && (
            <button type="button" disabled={busy} onClick={remove} className="px-4 py-2 rounded-xl text-red-600 font-bold text-sm hover:bg-red-50 disabled:opacity-50">
              <i className="fas fa-trash mr-1.5" aria-hidden="true"></i>{targetType === 'brew_log' && inherited ? t('label_use_recipe') : t('photo_remove')}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-xs font-bold text-red-600">{error}</p>}
      {open && <PhotoLightbox photo={open} onClose={() => setOpen(null)} />}
    </section>
  );
};

export default LabelCard;
