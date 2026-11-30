import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../App';
import { useUser } from '../services/userContext';
import type { LibraryIngredient, LibraryReview } from '../types';
import type { TranslationKey } from '../services/i18n';
import { ITEM_LANGS, displayName } from '../services/itemI18n';
import { canManageLibrary } from '../services/permissions';
import { supabaseService } from '../services/supabaseService';
import { findPrivateIngredient, isUniqueViolation, nameKey, sharesName } from '../services/duplicates';
import { ebcToSrm, roundTo, srmToEbc } from '../services/calculations';
import {
  SECTION_TYPES, TYPE_LABEL, completeIn, groupField, groupValues, libraryItemMatches, mergeSubmission, sortLibraryItems, valueField,
  type LibraryFilters, type LibraryItemType, type LibrarySection, type LibrarySort,
} from '../services/libraryTypes';
import { exportLibraryToBeerXml } from '../services/beerXmlExportService';
import { libraryToJson, parseLibraryJson, planLibraryImport, type ImportPlan } from '../services/libraryTransfer';
import ListToolbar, { FilterChip, FilterRange, FilterSelect, rangeText } from './ListToolbar';
import LibraryItemPanel from './LibraryItemPanel';
import SubmissionPanel from './SubmissionPanel';
import { factLine, itemFacts } from './libraryFacts';

interface Props {
  section: LibrarySection;
  library: LibraryIngredient[];
  /** Replace the local list after a database write (nothing is saved again) */
  onReplace: (library: LibraryIngredient[]) => void;
  /** The item opened in the panel (part of the URL) */
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
  /** The data has loaded: an item of the URL that is not there is then gone */
  dataLoaded: boolean;
  /** Open with this search and type tab, e.g. from the global search */
  initialQuery?: string;
  initialType?: string;
  /** App admin: library items submitted for review (of every type) */
  submissions?: LibraryIngredient[];
  /** After a review: load the submissions again */
  onReviewed?: () => void;
  /** Open on the submissions (from the admin overview) */
  initialMode?: 'published' | 'submitted';
  /** App admin: translate these items with the translation tool under Admin */
  onTranslate?: (ids: string[]) => void;
}

type Mode = 'published' | 'submitted';

/**
 * The public library, the same for every kind of item (ingredients, mash profiles, styles,
 * installations, water profiles): a compact list with search, filters and sorting, and a
 * panel to read an item and, for the app admin, to edit, unpublish or delete it. What
 * differs per type comes from services/libraryTypes.
 */
const PublicLibrary: React.FC<Props> = ({ section, library, onReplace, selectedId, onSelect, dataLoaded, initialQuery = '', initialType, submissions = [], onReviewed, initialMode = 'published', onTranslate }) => {
  const { t, lang } = useTranslation();
  const { user, profile, breweryRole, isAdmin, preferences } = useUser();
  const canAdd = !!user && canManageLibrary({ breweryRole, isAdmin });
  const canSelect = canAdd || isAdmin;

  const types = SECTION_TYPES[section];
  const pending = useMemo(() => (isAdmin ? submissions.filter(i => types.includes(i.type as LibraryItemType)) : []), [isAdmin, submissions, types]);
  const selectedSubmission = selectedId ? pending.find(i => i.id === selectedId) : undefined;
  const selectedItem = selectedSubmission ?? (selectedId ? library.find(i => i.id === selectedId && i.status === 'approved' && types.includes(i.type as LibraryItemType)) : undefined);
  const [mode, setMode] = useState<Mode>(selectedSubmission || (initialMode === 'submitted' && isAdmin) ? 'submitted' : 'published');
  const [type, setType] = useState<LibraryItemType>(
    (selectedItem && types.includes(selectedItem.type as LibraryItemType) ? selectedItem.type : types.includes(initialType as LibraryItemType) ? initialType : types[0]) as LibraryItemType,
  );
  const [query, setQuery] = useState(initialQuery);
  const deferredQuery = useDeferredValue(query);
  const [filters, setFilters] = useState<LibraryFilters>({});
  const [sort, setSort] = useState<LibrarySort>('name');
  const [picked, setPicked] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  // A new public item (app admin), shown in the panel until it is saved
  const [draft, setDraft] = useState<LibraryIngredient | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [importPlan, setImportPlan] = useState<(ImportPlan & { skipped: number }) | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // An item of the URL that is not (or no longer) public: close the panel
  useEffect(() => {
    if (selectedId && dataLoaded && !selectedItem) onSelect(undefined);
  }, [selectedId, dataLoaded, selectedItem, onSelect]);
  // An item opened from elsewhere (back/forward, a link) shows its own tab
  useEffect(() => {
    if (selectedItem && selectedItem.type !== type && types.includes(selectedItem.type as LibraryItemType)) setType(selectedItem.type as LibraryItemType);
    if (selectedItem) setMode(selectedSubmission ? 'submitted' : 'published');
  }, [selectedItem?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened on the submissions: start on a type that has some
  useEffect(() => {
    if (initialMode === 'submitted' && !initialType && pending.length && !pending.some(i => i.type === type)) setType(pending[0].type as LibraryItemType);
  }, [pending.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = valueField(type);
  const group = groupField(type);
  const ebc = !!value?.color && preferences.colorScale === 'ebc';
  const valueUnit = value?.color ? preferences.colorScale.toUpperCase() : value?.unit ?? '';
  const toShown = (v?: number) => (v === undefined ? undefined : ebc ? roundTo(srmToEbc(v), 0) : v);
  const fromShown = (v?: number) => (v === undefined ? undefined : ebc ? ebcToSrm(v) : v);

  const ofType = useMemo(
    () => (mode === 'submitted' ? pending.filter(i => i.type === type) : library.filter(i => i.status === 'approved' && i.type === type)),
    [library, pending, type, mode],
  );
  const published = useMemo(() => library.filter(i => i.status === 'approved' && i.type === type), [library, type]);
  /** The public item a submission shares a name with */
  const duplicateOf = (sub: LibraryIngredient) => published.find(p => p.type === sub.type && sharesName(p, sub));
  const shown = useMemo(
    () => sortLibraryItems(ofType.filter(i => libraryItemMatches(i, deferredQuery, filters)), sort, lang),
    [ofType, deferredQuery, filters, sort, lang],
  );
  const groupOptions = useMemo(() => (group ? groupValues(ofType, group) : []), [ofType, group]);
  const groupLabel = (v: string) => (group?.optionLabel?.[v] ? t(group.optionLabel[v] as TranslationKey) : v);

  const switchType = (next: LibraryItemType) => {
    setType(next);
    setFilters(f => ({ untranslated: f.untranslated }));
    setSort('name');
    setPicked([]);
    setDraft(null);
    if (selectedId) onSelect(undefined);
  };
  const setF = (patch: Partial<LibraryFilters>) => setFilters(f => ({ ...f, ...patch }));
  const chips: FilterChip[] = [
    ...(value && (filters.min !== undefined || filters.max !== undefined)
      ? [{ key: 'range', label: `${t(value.label)} ${rangeText(toShown(filters.min), toShown(filters.max))} ${valueUnit}`.trim(), onRemove: () => setF({ min: undefined, max: undefined }) }] : []),
    ...(group && filters.group ? [{ key: 'group', label: groupLabel(filters.group), onRemove: () => setF({ group: undefined }) }] : []),
    ...(filters.untranslated ? [{ key: 'tr', label: t('lib_untranslated'), onRemove: () => setF({ untranslated: undefined }) }] : []),
  ];

  const show = (message: string) => { setNotice(message); window.setTimeout(() => setNotice(n => (n === message ? '' : n)), 6000); };

  // ---- Actions ----

  /** Copy public items into the brewery's own collection; items it already has are skipped. */
  const addToBrewery = async (items: LibraryIngredient[]) => {
    if (!user?.id) return;
    const fresh = items.filter(i => !findPrivateIngredient(library, i.name, i.type, profile?.brewery_id, user.id));
    const copies = fresh.map(({ is_default: _d, stock: _s, ...rest }) => ({
      ...rest, id: crypto.randomUUID(), user_id: user.id, brewery_id: profile?.brewery_id, status: 'private' as const,
    }));
    if (copies.length > 0) {
      const result = await supabaseService.batchSaveLibraryIngredients(copies, user.id, profile?.brewery_id);
      if (result?.error) { show(`${t('save_failed')}: ${result.error.message}`); return; }
      onReplace([...library, ...copies]);
    }
    const skipped = items.length - copies.length;
    if (items.length === 1) {
      const name = displayName(items[0], lang);
      show(copies.length ? t('item_added').replace('{name}', name) : t('already_in_collection').replace('{name}', name));
    } else {
      show([
        t('items_added').replace('{n}', String(copies.length)),
        skipped > 0 ? t('items_skipped_existing').replace('{n}', String(skipped)) : '',
      ].filter(Boolean).join(' '));
    }
    setPicked([]);
  };

  /** Back to the owner's private collection (app admin). */
  const unpublish = async (items: LibraryIngredient[]) => {
    if (!isAdmin || items.length === 0) return;
    if (!confirm(items.length === 1 ? t('confirm_unpublish_item') : t('lib_unpublish_confirm').replace('{n}', String(items.length)))) return;
    const done: string[] = [];
    for (const item of items) {
      const result = await supabaseService.updateItemStatus(item.id, item.type, 'private');
      if (result?.error) { show(`${t('admin_action_failed')}: ${result.error.message}`); break; }
      done.push(item.id);
    }
    if (done.length) {
      onReplace(library.map(i => (done.includes(i.id) ? { ...i, status: 'private' as const } : i)));
      if (selectedId && done.includes(selectedId)) onSelect(undefined);
      show(t('lib_unpublished').replace('{n}', String(done.length)));
    }
    setPicked([]);
  };

  const remove = async (item: LibraryIngredient) => {
    if (!isAdmin || !confirm(t('confirm_admin_delete_item'))) return;
    const result = await supabaseService.deleteLibraryIngredient(item.id, item.type);
    if (result?.error) { show(`${t('admin_action_failed')}: ${result.error.message}`); return; }
    onReplace(library.filter(i => i.id !== item.id));
    onSelect(undefined);
  };

  /** Save an edited public item; it keeps its owner. Resolves with an error message or null. */
  const save = async (item: LibraryIngredient): Promise<string | null> => {
    if (!isAdmin || !user?.id) return t('admin_action_failed');
    if (library.some(i => i.id !== item.id && i.type === item.type && i.status === 'approved' && nameKey(i.name) === nameKey(item.name))) return t('public_name_taken');
    const result = await supabaseService.saveLibraryIngredient(item, item.user_id || user.id, item.brewery_id ?? undefined);
    if (result?.error) return isUniqueViolation(result.error) ? t('public_name_taken') : `${t('save_failed')}: ${result.error.message}`;
    onReplace(library.some(i => i.id === item.id) ? library.map(i => (i.id === item.id ? item : i)) : [...library, item]);
    if (draft?.id === item.id) { setDraft(null); onSelect(item.id); }
    return null;
  };

  // ---- New items, export and import ----

  const startNew = () => {
    if (!isAdmin || !user?.id) return;
    if (selectedId) onSelect(undefined);
    setDraft({
      id: crypto.randomUUID(), type, name: '', status: 'approved', user_id: user.id,
      ...(type === 'mash_profile' ? { steps: [{ name: t('infusion'), type: 'infusion' as const, temperature: 67, duration: 60 }] } : {}),
      ...(type === 'water' ? { water_kind: 'base' as const } : {}),
    });
  };

  const download = (content: string, kind: 'json' | 'xml') => {
    const blob = new Blob([content], { type: kind === 'json' ? 'application/json' : 'text/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brewbindr-${type}-${new Date().toISOString().slice(0, 10)}.${kind}`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  };
  /** The selection, else what the list shows */
  const exportItems = () => (picked.length ? library.filter(i => picked.includes(i.id)) : shown);
  const exportAs = (kind: 'json' | 'xml') => {
    setExportOpen(false);
    const items = exportItems();
    // BeerXML is read best by other programs with the English names
    download(kind === 'json' ? libraryToJson(items) : exportLibraryToBeerXml(items, { lang: 'en' }), kind);
  };

  const readImport = async (file: File) => {
    const parsed = parseLibraryJson(await file.text());
    if (parsed.error) { show(t(parsed.error === 'too_many' ? 'lib_import_too_many' : 'lib_import_invalid')); return; }
    // Only the kinds of item of this screen
    const mine = parsed.items.filter(i => types.includes(i.type as LibraryItemType));
    setImportPlan({ ...planLibraryImport(mine, library), skipped: parsed.skipped + parsed.items.length - mine.length });
  };

  const applyImport = async () => {
    if (!importPlan || !isAdmin || !user?.id) return;
    setImporting(true);
    let next = library;
    let done = 0;
    for (const item of [...importPlan.update, ...importPlan.create]) {
      const result = await supabaseService.saveLibraryIngredient(item, item.user_id || user.id, item.brewery_id ?? undefined);
      if (result?.error) { show(`${t('save_failed')}: ${displayName(item, lang)}: ${result.error.message}`); break; }
      const saved = { ...item, user_id: item.user_id || user.id };
      next = next.some(i => i.id === item.id) ? next.map(i => (i.id === item.id ? saved : i)) : [...next, saved];
      done++;
    }
    onReplace(next);
    setImporting(false);
    setImportPlan(null);
    show(t('lib_import_done').replace('{n}', String(done)));
  };

  // ---- Reviewing submissions (app admin) ----

  const reviewed = (id: string, patch: Partial<LibraryIngredient>) => {
    // A submission of the admin's own brewery is also in the local list
    onReplace(library.map(i => (i.id === id ? { ...i, ...patch } : i)));
    onSelect(undefined);
    onReviewed?.();
  };
  const reviewOf = (outcome: LibraryReview['outcome'], note: string, into?: string): LibraryReview =>
    ({ outcome, at: new Date().toISOString(), ...(note ? { note } : {}), ...(into ? { into } : {}) });

  /** Publish a submission, with the admin's changes if any. */
  const approve = async (item: LibraryIngredient): Promise<string | null> => {
    if (!isAdmin) return t('admin_action_failed');
    if (library.some(i => i.id !== item.id && i.type === item.type && i.status === 'approved' && nameKey(i.name) === nameKey(item.name))) return t('public_name_taken');
    const original = pending.find(i => i.id === item.id);
    if (original && JSON.stringify(original) !== JSON.stringify(item)) {
      const { _table: _t, ...data } = item as LibraryIngredient & { _table?: string };
      const saved = await supabaseService.saveLibraryIngredient({ ...data, status: 'submitted' }, item.user_id, item.brewery_id ?? undefined);
      if (saved?.error) return isUniqueViolation(saved.error) ? t('public_name_taken') : `${t('save_failed')}: ${saved.error.message}`;
    }
    const result = await supabaseService.updateItemStatus(item.id, item.type, 'approved', undefined, { review: null });
    if (result?.error) return isUniqueViolation(result.error) ? t('public_name_taken') : `${t('admin_action_failed')}: ${result.error.message}`;
    const { _table: _t, review: _r, ...published } = item as LibraryIngredient & { _table?: string };
    onReplace([...library.filter(i => i.id !== item.id), { ...published, status: 'approved' }]);
    onSelect(undefined);
    onReviewed?.();
    show(t('lib_review_approved').replace('{name}', displayName(item, lang)));
    return null;
  };

  /** Add what a submission brings to the public item with the same name; the submission goes back to its brewery. */
  const merge = async (submission: LibraryIngredient, into: LibraryIngredient, note: string): Promise<string | null> => {
    if (!isAdmin || !user?.id) return t('admin_action_failed');
    const merged = mergeSubmission(into, submission);
    const saved = await supabaseService.saveLibraryIngredient(merged, merged.user_id || user.id, merged.brewery_id ?? undefined);
    if (saved?.error) return `${t('save_failed')}: ${saved.error.message}`;
    const review = reviewOf('merged', note, into.name);
    const result = await supabaseService.updateItemStatus(submission.id, submission.type, 'private', undefined, { review });
    onReplace(library.map(i => (i.id === merged.id ? merged : i.id === submission.id ? { ...i, status: 'private', review } : i)));
    if (result?.error) return `${t('admin_action_failed')}: ${result.error.message}`;
    onSelect(undefined);
    onReviewed?.();
    show(t('lib_review_merged').replace('{name}', displayName(into, lang)));
    return null;
  };

  /** Back to the brewery, with the reason. */
  const reject = async (submission: LibraryIngredient, note: string): Promise<string | null> => {
    if (!isAdmin) return t('admin_action_failed');
    const review = reviewOf('rejected', note);
    const result = await supabaseService.updateItemStatus(submission.id, submission.type, 'private', undefined, { review });
    if (result?.error) return `${t('admin_action_failed')}: ${result.error.message}`;
    reviewed(submission.id, { status: 'private', review });
    show(t('lib_review_rejected').replace('{name}', displayName(submission, lang)));
    return null;
  };

  // ---- Rendering ----

  const selecting = canSelect && mode === 'published';
  const allPicked = shown.length > 0 && shown.every(i => picked.includes(i.id));
  const pickedItems = library.filter(i => picked.includes(i.id));
  const typeLabel = (ty: LibraryItemType) => t(TYPE_LABEL[ty]);
  const barBtn = 'px-3 py-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[11px] font-black uppercase tracking-widest text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]';

  return (
    <div className="space-y-4">
      {types.length > 1 && (
        <div role="tablist" aria-label={t('ingredients_header')} className="flex flex-wrap gap-1">
          {types.map(ty => {
            const waiting = mode === 'submitted' ? pending.filter(i => i.type === ty).length : 0;
            return (
              <button key={ty} type="button" role="tab" aria-selected={type === ty} onClick={() => switchType(ty)}
                className={`px-4 py-2 rounded-[var(--radius-sm)] text-xs font-bold transition-all ${type === ty ? 'bg-[var(--color-accent)] text-white shadow' : 'bg-[var(--color-bg)] border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'}`}>
                {typeLabel(ty)}{waiting > 0 && <span className="ml-1.5 tabular-nums">({waiting})</span>}
              </button>
            );
          })}
        </div>
      )}

      {isAdmin && (
        <div role="group" aria-label={t('lib_review_mode')} className="inline-flex rounded-[var(--radius-sm)] border border-[var(--color-border)] overflow-hidden bg-[var(--color-bg)]">
          {(['published', 'submitted'] as Mode[]).map(m => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setPicked([]); if (selectedId) onSelect(undefined); if (m === 'submitted' && pending.length && !pending.some(i => i.type === type)) setType(pending[0].type as LibraryItemType); }}
              className={`px-3 py-2 text-xs font-bold border-r last:border-r-0 border-[var(--color-border)] ${mode === m ? 'bg-[var(--color-text)] text-white' : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-hover)]'}`}>
              {t(m === 'published' ? 'lib_mode_published' : 'lib_mode_submitted')} <span className="tabular-nums">{m === 'published' ? library.filter(i => i.status === 'approved' && types.includes(i.type as LibraryItemType)).length : pending.length}</span>
            </button>
          ))}
        </div>
      )}

      <ListToolbar
        search={{ id: `public_library_search_${section}`, label: t('search_library'), value: query, onChange: setQuery }}
        sort={value ? { id: `public_library_sort_${section}`, value: sort, onChange: v => setSort(v as LibrarySort), options: [
          { value: 'name', label: t('sort_ing_name') },
          { value: 'value_asc', label: t('sort_ing_value_asc').replace('{f}', t(value.label)) },
          { value: 'value_desc', label: t('sort_ing_value_desc').replace('{f}', t(value.label)) },
        ] } : undefined}
        chips={chips} onClearAll={() => setFilters({})}
      >
        {value && (
          <FilterRange id={`public_filter_range_${section}`} label={t(value.label)} unit={valueUnit || undefined} step={value.step ?? 0.1}
            min={toShown(filters.min)} max={toShown(filters.max)} onChange={(lo, hi) => setF({ min: fromShown(lo), max: fromShown(hi) })} />
        )}
        {group && groupOptions.length > 1 && (
          <FilterSelect id={`public_filter_group_${section}`} label={t(group.label)} anyLabel={t('filters_any')} value={filters.group ?? ''}
            options={groupOptions.map(v => ({ value: v, label: groupLabel(v) }))} onChange={v => setF({ group: v || undefined })} />
        )}
        {/* Translation state: only for who may translate (app admins) */}
        {isAdmin && (
          <FilterSelect id={`public_filter_tr_${section}`} label={t('tr_title')} anyLabel={t('filters_any')} value={filters.untranslated ? 'missing' : ''}
            options={[{ value: 'missing', label: t('lib_untranslated') }]} onChange={v => setF({ untranslated: v === 'missing' || undefined })} />
        )}
      </ListToolbar>

      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <p className="text-xs font-bold text-[var(--color-text-xmuted)]" aria-live="polite">
          {t('lib_items_count').replace('{n}', String(shown.length))}{shown.length !== ofType.length ? ` / ${ofType.length}` : ''}
        </p>
        {notice && <p role="status" className="text-xs font-bold text-[var(--color-accent-dark)]">{notice}</p>}
        {mode === 'published' && (
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <div className="relative">
              <button type="button" className={barBtn} aria-expanded={exportOpen} aria-haspopup="menu" onClick={() => setExportOpen(o => !o)}>
                <i className="fas fa-download mr-1.5" aria-hidden="true"></i>{t(picked.length ? 'lib_export_selection' : 'lib_export')}
              </button>
              {exportOpen && (
                <div role="menu" className="absolute right-0 top-10 w-48 p-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] shadow-[var(--shadow)] z-20">
                  <button type="button" role="menuitem" onClick={() => exportAs('json')} className="w-full text-left px-3 py-2 rounded text-xs font-bold text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]">{t('lib_export_json')}</button>
                  <button type="button" role="menuitem" onClick={() => exportAs('xml')} className="w-full text-left px-3 py-2 rounded text-xs font-bold text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]">{t('lib_export_beerxml')}</button>
                </div>
              )}
            </div>
            {isAdmin && (
              <>
                <label htmlFor={`public_import_${section}`} className={`${barBtn} cursor-pointer`}>
                  <i className="fas fa-upload mr-1.5" aria-hidden="true"></i>{t('lib_import')}
                </label>
                <input ref={fileRef} id={`public_import_${section}`} name="public_import" type="file" accept=".json,application/json" className="sr-only"
                  onChange={e => { const f = e.target.files?.[0]; if (f) readImport(f); e.target.value = ''; }} />
                <button type="button" onClick={startNew} className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--color-text)] text-white text-[11px] font-black uppercase tracking-widest hover:opacity-90">
                  <i className="fas fa-plus mr-1.5" aria-hidden="true"></i>{t('new_btn')}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {importPlan && (
        <div role="region" aria-label={t('lib_import')} className="flex flex-wrap items-center gap-3 p-3 rounded-[var(--radius-sm)] border border-[var(--color-accent)] bg-[var(--color-accent-light)] text-sm">
          <span className="font-bold text-[var(--color-text)]">
            {t('lib_import_plan').replace('{new}', String(importPlan.create.length)).replace('{changed}', String(importPlan.update.length)).replace('{same}', String(importPlan.unchanged))}
            {importPlan.skipped > 0 && <span className="font-normal text-[var(--color-text-muted)]"> {t('lib_import_skipped').replace('{n}', String(importPlan.skipped))}</span>}
          </span>
          <span className="flex-1" />
          <button type="button" className={barBtn} disabled={importing} onClick={() => setImportPlan(null)}>{t('cancel_btn')}</button>
          <button type="button" disabled={importing || importPlan.create.length + importPlan.update.length === 0} onClick={applyImport}
            className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-white text-[11px] font-black uppercase tracking-widest disabled:opacity-50">{t('lib_import_apply')}</button>
        </div>
      )}

      {selecting && picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-[var(--radius-sm)] border border-[var(--color-accent)] bg-[var(--color-accent-light)]">
          <span className="text-[11px] font-black uppercase tracking-widest text-[var(--color-text)] mr-1">{picked.length} {t('selected')}</span>
          {canAdd && <button type="button" className={barBtn} onClick={() => addToBrewery(pickedItems)}><i className="fas fa-plus mr-1.5" aria-hidden="true"></i>{t('lib_add_to_brewery')}</button>}
          {isAdmin && onTranslate && <button type="button" className={barBtn} onClick={() => onTranslate(picked)}><i className="fas fa-language mr-1.5" aria-hidden="true"></i>{t('lib_translate_selection')}</button>}
          {isAdmin && <button type="button" className={barBtn} onClick={() => unpublish(pickedItems)}><i className="fas fa-eye-slash mr-1.5" aria-hidden="true"></i>{t('admin_unpublish')}</button>}
          <button type="button" onClick={() => setPicked([])} aria-label={t('clear_selection')} title={t('clear_selection')}
            className="ml-auto w-8 h-8 rounded-full hover:bg-black/10 flex items-center justify-center text-[var(--color-text-muted)]"><i className="fas fa-times text-xs" aria-hidden="true"></i></button>
        </div>
      )}

      <div className={`grid gap-4 items-start ${selectedItem || draft ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]' : ''}`}>
        <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-bg)] shadow-[var(--shadow-sm)] overflow-hidden">
          {shown.length === 0 ? (
            <p className="py-16 text-center text-sm font-medium text-[var(--color-text-xmuted)]">{t('lib_no_items')}</p>
          ) : (
            <ul>
              {selecting && (
                <li className="flex items-center gap-3 px-4 py-2 bg-[var(--color-bg-subtle)] border-b border-[var(--color-border)]">
                  <input id={`public_pick_all_${section}`} name="pick_all" type="checkbox" className="w-4 h-4 accent-[var(--color-accent)]" checked={allPicked}
                    onChange={() => setPicked(allPicked ? picked.filter(id => !shown.some(i => i.id === id)) : [...new Set([...picked, ...shown.map(i => i.id)])])} />
                  <label htmlFor={`public_pick_all_${section}`} className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t('lib_select_all')}</label>
                </li>
              )}
              {shown.map(item => {
                const name = displayName(item, lang);
                const open = item.id === selectedId;
                const isPicked = picked.includes(item.id);
                return (
                  <li key={item.id} className={`flex items-center gap-3 px-4 border-b border-[var(--color-border)] last:border-b-0 ${open ? 'bg-[var(--color-accent-light)] shadow-[inset_3px_0_0_var(--color-accent)]' : isPicked ? 'bg-[var(--color-bg-subtle)]' : 'hover:bg-[var(--color-bg-subtle)]'}`}>
                    {selecting && (
                      <>
                        <label htmlFor={`public_pick_${item.id}`} className="sr-only">{t('lib_select_item').replace('{name}', name)}</label>
                        <input id={`public_pick_${item.id}`} name={`pick_${item.id}`} type="checkbox" className="w-4 h-4 shrink-0 accent-[var(--color-accent)]" checked={isPicked}
                          onChange={() => setPicked(p => (p.includes(item.id) ? p.filter(id => id !== item.id) : [...p, item.id]))} />
                      </>
                    )}
                    <button type="button" onClick={() => onSelect(open ? undefined : item.id)} aria-expanded={open}
                      className="flex-1 min-w-0 py-3 text-left grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 items-center">
                      <span className="min-w-0">
                        <span className="block text-sm font-black text-[var(--color-text)] truncate">{name}</span>
                        {name !== item.name && <span className="block text-[11px] text-[var(--color-text-xmuted)] truncate">{item.name}</span>}
                      </span>
                      <span className="hidden sm:block text-xs text-[var(--color-text-muted)] truncate tabular-nums">{factLine(itemFacts(item, t, lang, preferences), t)}</span>
                      {mode === 'submitted' ? (
                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full whitespace-nowrap ${duplicateOf(item) ? 'bg-red-50 text-red-600' : 'bg-[var(--color-accent-light)] text-[var(--color-accent-dark)]'}`}>
                          {duplicateOf(item) ? t('lib_review_like').replace('{name}', displayName(duplicateOf(item)!, lang)) : t('lib_review_new')}
                        </span>
                      ) : !isAdmin ? <span /> : (
                      <span className="flex gap-1 justify-end" aria-label={ITEM_LANGS.map(l => t(completeIn(item, l) ? 'lib_lang_complete' : 'lib_lang_missing').replace('{lang}', l.toUpperCase())).join(', ')}>
                        {item.name_kind === 'product' && <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-[var(--color-bg-hover)] text-[var(--color-text-muted)]" title={t('tr_product')}>{t('tr_product_short')}</span>}
                        {ITEM_LANGS.map(l => (
                          <span key={l} aria-hidden="true" className={`text-[9px] font-black px-1.5 py-0.5 rounded ${completeIn(item, l) ? 'bg-green-50 text-green-700' : 'bg-[var(--color-bg-subtle)] text-[var(--color-text-xmuted)] line-through'}`}>{l.toUpperCase()}</span>
                        ))}
                      </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {selectedSubmission && (
          <SubmissionPanel
            submission={selectedSubmission}
            existing={duplicateOf(selectedSubmission)}
            onClose={() => onSelect(undefined)}
            onApprove={approve}
            onMerge={merge}
            onReject={reject}
          />
        )}
        {draft && !selectedItem && (
          <LibraryItemPanel
            key={draft.id}
            item={draft}
            isNew
            canEdit={isAdmin}
            canAdd={false}
            onClose={() => setDraft(null)}
            onSave={save}
            onAdd={() => undefined}
            onUnpublish={() => undefined}
            onDelete={() => undefined}
          />
        )}
        {selectedItem && !selectedSubmission && (
          <LibraryItemPanel
            item={selectedItem}
            canEdit={isAdmin}
            canAdd={canAdd}
            onClose={() => onSelect(undefined)}
            onSave={save}
            onAdd={item => addToBrewery([item])}
            onUnpublish={item => unpublish([item])}
            onDelete={remove}
          />
        )}
      </div>
    </div>
  );
};

export default PublicLibrary;
