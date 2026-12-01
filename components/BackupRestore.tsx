import React, { useState } from 'react';
import { useTranslation } from '../App';
import { BACKUP_JSON, BreweryBackup, RestorePlan, isBreweryBackup, planBreweryRestore, planPhotoRestore, validPhotoRows } from '../services/backup';
import { backupService, downloadJson } from '../services/backupService';
import { formatDate } from '../services/tasting';

interface Props {
  /** 'brewery': the brewery admin's own brewery; 'full': everything (app admin) */
  mode: 'brewery' | 'full';
  brewery?: { id: string; name: string };
}

type Counts = Record<string, { added: number; updated: number; skipped?: number }>;
interface Pending {
  counts: Counts; from: string; date: string; otherBrewery: boolean; skippedPublic: number;
  /** Photos of the backup the brewery already has */
  photosPresent?: number;
  /** Returns a message to show after the restore, if any */
  run: () => Promise<string | void>;
}

const CATEGORY_KEYS: Record<string, string> = {
  breweries: 'backup_cat_breweries', profiles: 'backup_cat_profiles', recipes: 'backup_cat_recipes', brew_logs: 'backup_cat_brews',
  tasting_notes: 'backup_cat_tasting', fermentables: 'backup_cat_fermentables', hops: 'backup_cat_hops', cultures: 'backup_cat_cultures',
  miscs: 'backup_cat_miscs', styles: 'backup_cat_styles', mash_profiles: 'backup_cat_mash', equipment: 'backup_cat_equipment',
  waters: 'backup_cat_waters', stock: 'backup_cat_stock', stock_lots: 'backup_cat_lots', photos: 'backup_cat_photos',
};

/** The photo part of the backup is loaded only when it is used */
const loadPhotoBackup = () => import('../services/photoBackupService');
const loadZip = () => import('../services/zip');

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'brewery';
const today = () => new Date().toISOString().slice(0, 10);

/** Backup and restore: download as JSON, restore by merging after a confirmation. */
const BackupRestore: React.FC<Props> = ({ mode, brewery }) => {
  const { t, lang } = useTranslation();
  const tr = (k: string) => t(k as any);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [withPhotos, setWithPhotos] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const onProgress = (done: number, total: number) => setProgress({ done, total });
  const inputId = `backup-restore-${mode}`;

  const download = async () => {
    setBusy(true);
    try {
      if (mode === 'brewery' && brewery && withPhotos) {
        const backup = await backupService.breweryBackup(brewery);
        const { makeBackupZip, downloadBlob } = await loadPhotoBackup();
        const { zip, missing } = await makeBackupZip(backup, onProgress);
        downloadBlob(zip, `brewbindr-${slug(brewery.name)}-${today()}.zip`);
        if (missing) alert(tr('backup_photos_missing').replace('{n}', String(missing)));
      } else if (mode === 'brewery' && brewery) downloadJson(await backupService.breweryBackup(brewery), `brewbindr-${slug(brewery.name)}-${today()}.json`);
      else downloadJson(await backupService.fullBackup(), `brewbindr-full-${today()}.json`);
    } catch (err: any) {
      alert(`${tr('backup_failed')}: ${err?.message || ''}`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const chooseFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      let json: any;
      // A backup with photos is a ZIP with backup.json and the photo files
      let files: Map<string, Blob> | null = null;
      const zip = await loadZip();
      if (await zip.looksLikeZip(file)) {
        if (mode === 'full') { alert(tr('backup_is_brewery')); return; }
        try { files = await zip.readZip(file); } catch (e) { alert(`${tr('backup_invalid')} (${(e as Error).message})`); return; }
      }
      try { json = JSON.parse(await (files ? files.get(BACKUP_JSON)?.text() ?? '' : file.text())); } catch { alert(tr('backup_invalid')); return; }

      if (mode === 'brewery') {
        if (!isBreweryBackup(json)) { alert(tr(json?.format === 'brewbindr-full-backup' ? 'backup_is_full' : 'backup_not_brewery')); return; }
        const backup = json as BreweryBackup;
        const plan: RestorePlan = await planBreweryRestore(backup, brewery!.id, await backupService.existingRows(brewery!.id), await backupService.existingLotIds(brewery!.id));
        const counts = { ...plan.counts } as Counts;
        const photoRows = files ? validPhotoRows(backup.tables.photos) : [];
        let photos: Awaited<ReturnType<typeof planPhotoRestore>> | null = null;
        if (photoRows.length && files) {
          const { existingPhotoIds } = await loadPhotoBackup();
          photos = await planPhotoRestore(photoRows, plan, brewery!.id, await existingPhotoIds(brewery!.id));
          if (photos.add.length) counts.photos = { added: photos.add.length, updated: 0 };
        }
        setPending({
          counts, from: backup.brewery.name, date: backup.exported_at,
          otherBrewery: !plan.sameBrewery, skippedPublic: plan.skippedPublic, photosPresent: photos?.present,
          run: async () => {
            await backupService.restoreBrewery(plan);
            if (!photos?.add.length || !files) return;
            const { restorePhotos } = await loadPhotoBackup();
            const result = await restorePhotos(brewery!.id, photos.add, files, onProgress);
            if (result.failed) {
              return tr('backup_photos_failed').replace('{n}', String(result.failed)) + (result.limitReached ? ` ${tr('backup_photos_limit')}` : '');
            }
          },
        });
      } else {
        if (json?.format !== 'brewbindr-full-backup') { alert(tr(isBreweryBackup(json) ? 'backup_is_brewery' : 'backup_not_full')); return; }
        const counts = await backupService.fullRestore(json, true);
        setPending({
          counts, from: 'BrewBindr', date: json.exported_at, otherBrewery: false, skippedPublic: 0,
          run: async () => { await backupService.fullRestore(json, false); },
        });
      }
    } catch (err: any) {
      alert(`${tr('backup_failed')}: ${err?.message || ''}`);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const note = await pending.run();
      alert(note ? `${tr('backup_restored')}\n${note}` : tr('backup_restored'));
      // Load everything again from the database
      window.location.reload();
    } catch (err: any) {
      alert(`${tr('backup_failed')}: ${err?.message || ''}`);
      setBusy(false);
    }
  };

  const rows = pending ? Object.entries(pending.counts).filter(([, c]) => c && (c.added || c.updated || c.skipped)) : [];

  return (
    <div className="bg-white p-8 rounded-3xl border border-stone-200 shadow-sm space-y-6">
      <div className="flex items-center gap-3">
        <div className="bg-stone-100 p-3 rounded-2xl text-stone-600"><i className="fas fa-database text-2xl" aria-hidden="true"></i></div>
        <div>
          <h3 className="text-2xl font-black text-stone-900">{tr(mode === 'brewery' ? 'backup_brewery_title' : 'backup_full_title')}</h3>
          <p className="text-xs text-stone-500">{tr(mode === 'brewery' ? 'backup_brewery_desc' : 'backup_full_desc')}</p>
        </div>
      </div>
      {mode === 'brewery' && (
        <div className="space-y-1">
          <label htmlFor={`${inputId}-photos`} className="flex items-center gap-2 text-sm font-bold text-stone-700 cursor-pointer">
            <input id={`${inputId}-photos`} name="backup_with_photos" type="checkbox" checked={withPhotos} onChange={e => setWithPhotos(e.target.checked)} disabled={busy} />
            {tr('backup_with_photos')}
          </label>
          <p className="text-xs text-stone-500">{tr('backup_photos_hint')}</p>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button type="button" onClick={download} disabled={busy}
          className="py-4 bg-stone-900 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-black disabled:opacity-50">
          <i className={`fas ${busy && progress ? 'fa-spinner fa-spin' : 'fa-download'} mr-2`} aria-hidden="true"></i>{tr('backup_download')}
        </button>
        <label htmlFor={inputId} className={`py-4 text-center bg-stone-100 text-stone-800 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-stone-200 cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
          <i className="fas fa-upload mr-2" aria-hidden="true"></i>{tr('backup_restore')}
        </label>
        <input id={inputId} name={`backup_restore_${mode}`} type="file"
          accept={mode === 'brewery' ? '.json,.zip,application/json,application/zip' : '.json,application/json'} className="hidden" onChange={chooseFile} disabled={busy} />
      </div>
      {progress && (
        <p role="status" className="text-sm font-bold text-stone-600" data-testid="backup-progress">
          <i className="fas fa-spinner fa-spin mr-2" aria-hidden="true"></i>
          {tr('backup_photos_progress').replace('{n}', String(progress.done)).replace('{total}', String(progress.total))}
        </p>
      )}

      {pending && (
        <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[300] flex items-center justify-center p-6">
          <div role="dialog" aria-modal="true" aria-labelledby={`${inputId}-title`} className="bg-white rounded-3xl p-8 max-w-lg w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 id={`${inputId}-title`} className="text-2xl font-black text-stone-900">{tr('backup_confirm_title')}</h3>
            <p className="text-sm text-stone-600">
              {tr('backup_confirm_from').replace('{name}', pending.from).replace('{date}', pending.date ? formatDate(pending.date.slice(0, 10), lang) : '-')}
            </p>
            {pending.otherBrewery && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">{tr('backup_other_brewery')}</p>}
            {rows.length === 0 ? <p className="text-sm text-stone-500">{tr('backup_nothing')}</p> : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-black uppercase tracking-widest text-stone-400">
                    <th className="py-1"></th><th className="py-1 text-right">{tr('backup_added')}</th><th className="py-1 text-right">{tr('backup_updated')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([k, c]) => (
                    <tr key={k} className="border-t border-stone-100">
                      <td className="py-1.5 font-bold text-stone-800">{tr(CATEGORY_KEYS[k] ?? k)}</td>
                      <td className="py-1.5 text-right">{c.added}</td>
                      <td className="py-1.5 text-right">{c.updated}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {(pending.photosPresent ?? 0) > 0 && <p className="text-xs text-stone-500">{tr('backup_photos_present').replace('{n}', String(pending.photosPresent))}</p>}
            {pending.skippedPublic > 0 && <p className="text-xs text-stone-500">{tr('backup_skipped_public').replace('{n}', String(pending.skippedPublic))}</p>}
            {mode === 'full' && (pending.counts.profiles?.skipped ?? 0) > 0 && <p className="text-xs text-stone-500">{tr('backup_missing_accounts').replace('{n}', String(pending.counts.profiles!.skipped))}</p>}
            <p className="text-sm font-bold text-stone-700">{tr('backup_merge_note')}</p>
            <div className="flex gap-3">
              <button type="button" onClick={confirm} disabled={busy} className="flex-[2] py-3 bg-amber-600 text-white rounded-xl font-black text-sm uppercase tracking-widest disabled:opacity-50">
                {busy ? (progress ? tr('backup_photos_progress').replace('{n}', String(progress.done)).replace('{total}', String(progress.total)) : '…') : tr('backup_confirm_btn')}
              </button>
              <button type="button" onClick={() => setPending(null)} disabled={busy} className="flex-1 py-3 bg-stone-100 text-stone-600 rounded-xl font-black text-xs uppercase tracking-widest">{tr('cancel_btn')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BackupRestore;
