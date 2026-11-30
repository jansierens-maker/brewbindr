import React, { useMemo, useState } from 'react';
import { displayName } from '../services/itemI18n';
import TranslationsEditor from './TranslationsEditor';
import ReviewNote from './ReviewNote';
import { LibraryIngredient } from '../types';
import { useTranslation } from '../App';
import { useUser } from '../services/userContext';
import { supabaseService } from '../services/supabaseService';
import { ionsOf, residualAlkalinity, sulfateChlorideRatio } from '../services/waterChemistry';
import { WaterKind, waterKind } from '../services/waterProfiles';
import { formatBrewNumber, isPrivateItem } from '../services/calculations';
import { submitToPublicLibrary } from '../services/publicLibrary';

interface Props {
  library: LibraryIngredient[];
  onUpdate: (newLibrary: LibraryIngredient[]) => void;
  canEdit: boolean;
  /** May submit to the public library (brewery admin) */
  canSubmit?: boolean;
  /** 'public': the public library's water profiles (#169) */
  scope?: 'own' | 'public';
  canAddToCollection?: boolean;
  onAddToCollection?: (item: LibraryIngredient) => void;
}

const FIELDS = [
  { key: 'calcium', label: 'Ca' },
  { key: 'magnesium', label: 'Mg' },
  { key: 'sodium', label: 'Na' },
  { key: 'chloride', label: 'Cl' },
  { key: 'sulfate', label: 'SO₄' },
  { key: 'bicarbonate', label: 'HCO₃' },
] as const;

/** Water profiles of the brewery (e.g. the tap water), with their minerals in mg/L. */
const WaterProfilesManager: React.FC<Props> = ({ library, onUpdate, canEdit, canSubmit, scope = 'own', canAddToCollection, onAddToCollection }) => {
  const { t, lang } = useTranslation();
  const { user, profile } = useUser();
  const [form, setForm] = useState<Partial<LibraryIngredient> | null>(null);
  const waters = useMemo(
    () => library.filter(i => i.type === 'water' && (scope === 'public'
      ? i.status === 'approved'
      : isPrivateItem(i) && (i.brewery_id === profile?.brewery_id || i.user_id === user?.id))).sort((a, b) => displayName(a, lang).localeCompare(displayName(b, lang))),
    [library, profile?.brewery_id, user?.id, scope],
  );

  const startNew = () => setForm({
    id: crypto.randomUUID(), type: 'water', name: t('water_profile_new'),
    user_id: user?.id, brewery_id: profile?.brewery_id,
  });

  const save = async () => {
    if (!form?.name?.trim()) return;
    const item = { ...form, name: form.name.trim(), type: 'water' } as LibraryIngredient;
    onUpdate(waters.some(w => w.id === item.id) ? library.map(i => i.id === item.id ? item : i) : [...library, item]);
    if (user?.id) {
      // A public profile keeps its owner (the app admin edits it, #169)
      const result = await supabaseService.saveLibraryIngredient(item, item.user_id || user.id, item.brewery_id || profile?.brewery_id);
      if (result?.error) alert(`${t('save_failed')}: ${result.error.message}`);
    }
    setForm(null);
  };

  const submitPublic = async (item: LibraryIngredient) => {
    if (!user?.id) return;
    const copy = await submitToPublicLibrary(item, library, { userId: user.id, breweryId: profile?.brewery_id, t });
    if (copy) onUpdate([...library, copy]);
  };

  /** Make this profile the brewery default (★), or remove the default again. */
  const toggleDefault = async (item: LibraryIngredient) => {
    const makeDefault = !item.is_default;
    const changed = waters
      .filter(w => (w.id === item.id ? !!w.is_default !== makeDefault : !!w.is_default && makeDefault))
      .map(w => ({ ...w, is_default: w.id === item.id ? makeDefault : false }));
    if (changed.length === 0) return;
    const before = library;
    onUpdate(library.map(i => changed.find(c => c.id === i.id) ?? i));
    if (user?.id) {
      for (const c of changed) {
        const result = await supabaseService.saveLibraryIngredient(c, c.user_id || user.id, c.brewery_id || profile?.brewery_id);
        if (result?.error) {
          alert(`${t('save_failed')}: ${result.error.message}`);
          onUpdate(before);
          return;
        }
      }
    }
  };

  const remove = async (item: LibraryIngredient) => {
    if (!confirm(t('confirm_delete'))) return;
    const before = library;
    onUpdate(library.filter(i => i.id !== item.id));
    const result = await supabaseService.deleteLibraryIngredient(item.id, 'water');
    if (result?.error) {
      alert(`${t('delete_failed')}: ${result.error.message}`);
      onUpdate(before);
    }
  };

  const summary = (w: Partial<LibraryIngredient>) => {
    const ions = ionsOf(w);
    const ratio = sulfateChlorideRatio(ions);
    return `RA ${formatBrewNumber(Math.round(residualAlkalinity(ions)), 'default', lang)} · SO₄/Cl ${ratio === undefined ? '-' : ratio === Infinity ? '∞' : formatBrewNumber(ratio, 'default', lang)}`;
  };

  if (form) {
    return (
      <div className="bg-[var(--color-bg)] p-6 md:p-8 rounded-[var(--radius)] border border-[var(--color-border)] shadow-[var(--shadow-sm)] space-y-6">
        <div>
          <label htmlFor="water_name" className="text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest">{t('name_label')}</label>
          <input id="water_name" name="water_name" maxLength={100} className="w-full mt-1 p-3 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] font-bold"
            value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} />
        </div>
        <fieldset>
          <legend className="text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest">{t('water_kind_label')}</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            {(['base', 'target'] as WaterKind[]).map(k => (
              <label key={k} htmlFor={`water_kind_${k}`} className="flex items-start gap-2 text-sm font-bold text-[var(--color-text)] cursor-pointer">
                <input id={`water_kind_${k}`} name="water_kind" type="radio" value={k} className="mt-1"
                  checked={waterKind(form) === k}
                  onChange={() => setForm({ ...form, water_kind: k, ...(k === 'target' ? { is_default: false } : {}) })} />
                <span>{t(k === 'base' ? 'water_source' : 'water_target')}<span className="block text-[10px] font-normal text-[var(--color-text-muted)]">{t(k === 'base' ? 'water_kind_base_hint' : 'water_kind_target_hint')}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-3 md:grid-cols-6 gap-4">
          {FIELDS.map(f => (
            <div key={f.key}>
              <label htmlFor={`water_${f.key}`} className="text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest">{f.label} (mg/L)</label>
              <input id={`water_${f.key}`} name={f.key} type="number" inputMode="decimal" min={0} max={2000} step={0.1}
                className="w-full mt-1 p-3 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] font-bold"
                value={form[f.key] ?? ''} onChange={e => setForm({ ...form, [f.key]: e.target.value === '' ? undefined : parseFloat(e.target.value) })} />
            </div>
          ))}
        </div>
        <p className="text-xs text-[var(--color-text-muted)]">{summary(form)}</p>
        <p className="text-[10px] text-[var(--color-text-xmuted)]">{t('water_profile_hint')}</p>
        <div>
          <label htmlFor="water_notes" className="text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest">{t('notes')}</label>
          <textarea id="water_notes" name="water_notes" maxLength={1000} className="w-full mt-1 p-3 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] text-sm"
            value={form.notes || ''} onChange={e => setForm({ ...form, notes: e.target.value })} />
        </div>
        <TranslationsEditor idPrefix="water-tr" item={{ ...form, type: 'water' }} onChange={patch => setForm(f => (f ? { ...f, ...patch } : f))} />
        <div className="flex gap-3">
          <button onClick={save} disabled={!canEdit} className="flex-[2] py-4 bg-[var(--color-accent)] text-white rounded-[var(--radius-sm)] font-black text-sm uppercase tracking-widest disabled:opacity-50">{t('save_btn')}</button>
          <button onClick={() => setForm(null)} className="flex-1 py-4 bg-[var(--color-bg-subtle)] text-[var(--color-text-xmuted)] rounded-[var(--radius-sm)] font-black text-xs uppercase tracking-widest">{t('cancel_btn')}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center px-2">
        <h3 className="text-2xl font-black text-[var(--color-text)] font-[var(--font-display)]">{t('tab_water_profiles')}</h3>
        {canEdit && scope === 'own' && (
          <button onClick={startNew} className="bg-[var(--color-text)] text-white px-6 py-2.5 rounded-[var(--radius-sm)] font-bold text-xs shadow-lg hover:opacity-90 transition-all flex items-center gap-2">
            <i className="fas fa-plus" aria-hidden="true"></i> {t('add_water_profile')}
          </button>
        )}
      </div>
      {waters.length === 0 && <p className="px-2 text-sm text-[var(--color-text-muted)]">{t('water_profiles_empty')}</p>}
      {(['base', 'target'] as WaterKind[]).map(kind => {
        const list = waters.filter(w => waterKind(w) === kind);
        if (list.length === 0) return null;
        return (
          <section key={kind} className="space-y-3" aria-labelledby={`water-group-${kind}`}>
            <h4 id={`water-group-${kind}`} className="px-2 text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest">{t(kind === 'base' ? 'water_group_base' : 'water_group_target')}</h4>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {list.map(w => (
          <div key={w.id} className="bg-[var(--color-bg)] p-5 rounded-[var(--radius)] border border-[var(--color-border)] shadow-[var(--shadow-sm)]">
            <div className="flex justify-between items-start gap-3">
              <h4 className="font-black text-[var(--color-text)]">
                {displayName(w, lang)}
                {w.is_default && <span className="ml-2 align-middle text-[10px] font-black text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full uppercase tracking-widest">{t('default_equipment_badge')}</span>}
                <ReviewNote item={w} />
              </h4>
              <div className="flex gap-3">
                {canAddToCollection && onAddToCollection && (
                  <button type="button" onClick={() => onAddToCollection(w)} aria-label={`${t('add_to_collection')}: ${w.name}`} title={t('add_to_collection')} className="text-[var(--color-text-xmuted)] hover:text-[var(--color-accent)]"><i className="fas fa-plus-circle text-xs" aria-hidden="true"></i></button>
                )}
              {canEdit && (
                <>
                  {scope === 'own' && waterKind(w) === 'base' && <button
                    type="button"
                    onClick={() => toggleDefault(w)}
                    aria-pressed={!!w.is_default}
                    aria-label={`${w.is_default ? t('unset_default_water') : t('set_default_water')}: ${w.name}`}
                    title={w.is_default ? t('unset_default_water') : t('set_default_water')}
                    className={w.is_default ? 'text-amber-500 hover:text-amber-700' : 'text-[var(--color-text-xmuted)] hover:text-amber-500'}
                  ><i className={`${w.is_default ? 'fas' : 'far'} fa-star text-xs`} aria-hidden="true"></i></button>}
                  {canSubmit && scope === 'own' && (
                    <button type="button" onClick={() => submitPublic(w)} aria-label={`${t('submit_to_public')}: ${w.name}`} title={t('submit_to_public')} className="text-[var(--color-text-xmuted)] hover:text-[var(--color-accent)]"><i className="fas fa-cloud-upload-alt text-xs" aria-hidden="true"></i></button>
                  )}
                  <button onClick={() => setForm(w)} aria-label={`${t('edit_btn')} ${w.name}`} title={t('edit_btn')} className="text-[var(--color-text-xmuted)] hover:text-[var(--color-accent)]"><i className="fas fa-edit text-xs" aria-hidden="true"></i></button>
                  <button onClick={() => remove(w)} aria-label={`${t('delete_btn')} ${w.name}`} title={t('delete_btn')} className="text-[var(--color-text-xmuted)] hover:text-red-500"><i className="fas fa-trash-alt text-xs" aria-hidden="true"></i></button>
                </>
              )}
              </div>
            </div>
            <p className="text-xs font-bold text-[var(--color-text-muted)] mt-2">
              {FIELDS.map(f => `${f.label} ${formatBrewNumber(w[f.key] || 0, 'default', lang)}`).join(' · ')}
            </p>
            <p className="text-[10px] text-[var(--color-text-xmuted)] mt-1">{summary(w)}</p>
          </div>
        ))}
      </div>
          </section>
        );
      })}
      {scope === 'own' && <p className="px-2 text-[10px] text-[var(--color-text-xmuted)]">{t('water_presets_note')}</p>}
    </div>
  );
};

export default WaterProfilesManager;
