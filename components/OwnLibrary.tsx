import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useTranslation } from '../App';
import { useUser } from '../services/userContext';
import type { LibraryIngredient, Recipe } from '../types';
import type { TranslationKey } from '../services/i18n';
import { displayName } from '../services/itemI18n';
import { canManageLibrary, canPublish } from '../services/permissions';
import { supabaseService } from '../services/supabaseService';
import { privateLibraryNames, nameKey, sharesName, uniqueName, isUniqueViolation } from '../services/duplicates';
import { ebcToSrm, formatStockAmount, isPrivateItem, roundTo, srmToEbc } from '../services/calculations';
import { ingredientMatches, usedInRecipes, type IngredientFilters } from '../services/filters';
import { submitToPublicLibrary } from '../services/publicLibrary';
import { waterKind } from '../services/waterProfiles';
import {
  SECTION_TYPES, TYPE_LABEL, groupField, groupValues, libraryItemMatches, sortLibraryItems, valueField,
  type LibraryFilters, type LibraryItemType, type LibrarySection, type LibrarySort,
} from '../services/libraryTypes';
import ListToolbar, { FilterChip, FilterRange, FilterSelect, rangeText } from './ListToolbar';
import LibraryItemPanel, { type PanelAction } from './LibraryItemPanel';
import LibraryExportMenu from './LibraryExportMenu';
import ReviewNote from './ReviewNote';
import { factLine, itemFacts } from './libraryFacts';

/** The own library: every section of the public one except installations, which keep their tiles. */
export type OwnSection = Exclude<LibrarySection, 'equipment'>;

interface Props {
  section: OwnSection;
  library: LibraryIngredient[];
  /** Replace the local list after a database write (nothing is saved again) */
  onReplace: (library: LibraryIngredient[]) => void;
  /** The brewery's recipes, for the filter on items used or not used */
  recipes: Recipe[];
  /** The item opened in the panel (part of the URL) */
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
  /** The data has loaded: an item of the URL that is not there is then gone */
  dataLoaded: boolean;
  initialQuery?: string;
  initialType?: string;
  /** Opens the stock screen on this ingredient (amounts, desired stock and orders are managed there) */
  onOpenStock?: (item: LibraryIngredient) => void;
}

const STOCK_TYPES = ['fermentable', 'hop', 'culture', 'misc'];

/**
 * The brewery's own library, on the same pattern as the public library (#232): a compact
 * list with search, filters and sorting, and the same side panel to read and edit an item.
 * Extra for the brewery: stock, used or not in recipes, the default water profile, and
 * submitting to the public library.
 */
const OwnLibrary: React.FC<Props> = ({ section, library, onReplace, recipes, selectedId, onSelect, dataLoaded, initialQuery = '', initialType, onOpenStock }) => {
  const { t, lang } = useTranslation();
  const { user, profile, breweryRole, isAdmin, preferences } = useUser();
  const canEdit = !!user && canManageLibrary({ breweryRole, isAdmin });
  // Submitting to the public library: brewery admin only
  const canSubmit = !!user && canPublish({ breweryRole, isAdmin });
  const breweryId = profile?.brewery_id;

  const types = SECTION_TYPES[section];
  const isOwn = (i: LibraryIngredient) => isPrivateItem(i) && (breweryId ? i.brewery_id === breweryId : i.user_id === user?.id);
  const own = useMemo(() => library.filter(i => types.includes(i.type as LibraryItemType) && isOwn(i)), [library, types, breweryId, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedItem = selectedId ? own.find(i => i.id === selectedId) : undefined;
  const [type, setType] = useState<LibraryItemType>(
    (selectedItem ? selectedItem.type : types.includes(initialType as LibraryItemType) ? initialType : types[0]) as LibraryItemType,
  );
  const [query, setQuery] = useState(initialQuery);
  const deferredQuery = useDeferredValue(query);
  const [filters, setFilters] = useState<LibraryFilters & Pick<IngredientFilters, 'stock' | 'usage'>>({});
  const [sort, setSort] = useState<LibrarySort>('name');
  const [picked, setPicked] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  // A new item, shown in the panel until it is saved
  const [draft, setDraft] = useState<LibraryIngredient | null>(null);

  useEffect(() => {
    if (selectedId && dataLoaded && !selectedItem) onSelect(undefined);
  }, [selectedId, dataLoaded, selectedItem, onSelect]);
  useEffect(() => {
    if (selectedItem && selectedItem.type !== type) setType(selectedItem.type as LibraryItemType);
  }, [selectedItem?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = valueField(type);
  const group = groupField(type);
  const ebc = !!value?.color && preferences.colorScale === 'ebc';
  const valueUnit = value?.color ? preferences.colorScale.toUpperCase() : value?.unit ?? '';
  const toShown = (v?: number) => (v === undefined ? undefined : ebc ? roundTo(srmToEbc(v), 0) : v);
  const fromShown = (v?: number) => (v === undefined ? undefined : ebc ? ebcToSrm(v) : v);
  const showStock = preferences.enableStockManagement && STOCK_TYPES.includes(type);
  const used = useMemo(() => usedInRecipes(recipes), [recipes]);

  const ofType = useMemo(() => own.filter(i => i.type === type), [own, type]);
  const shown = useMemo(
    () => sortLibraryItems(ofType.filter(i => libraryItemMatches(i, deferredQuery, filters)
      && ingredientMatches(i, { stock: showStock ? filters.stock : undefined, usage: filters.usage }, used)), sort, lang),
    [ofType, deferredQuery, filters, sort, lang, used, showStock],
  );
  const groupOptions = useMemo(() => (group ? groupValues(ofType, group) : []), [ofType, group]);
  const groupLabel = (v: string) => (group?.optionLabel?.[v] ? t(group.optionLabel[v] as TranslationKey) : v);
  /** The brewery's submission of this item that waits for review, if any */
  const pendingOf = (item: LibraryIngredient) =>
    library.find(i => i.status === 'submitted' && i.type === item.type && (breweryId ? i.brewery_id === breweryId : i.user_id === user?.id) && sharesName(i, item));

  const switchType = (next: LibraryItemType) => {
    setType(next);
    setFilters(f => ({ usage: f.usage }));
    setSort('name');
    setPicked([]);
    setDraft(null);
    if (selectedId) onSelect(undefined);
  };
  const setF = (patch: Partial<typeof filters>) => setFilters(f => ({ ...f, ...patch }));
  const chips: FilterChip[] = [
    ...(value && (filters.min !== undefined || filters.max !== undefined)
      ? [{ key: 'range', label: `${t(value.label)} ${rangeText(toShown(filters.min), toShown(filters.max))} ${valueUnit}`.trim(), onRemove: () => setF({ min: undefined, max: undefined }) }] : []),
    ...(group && filters.group ? [{ key: 'group', label: groupLabel(filters.group), onRemove: () => setF({ group: undefined }) }] : []),
    ...(showStock && filters.stock ? [{ key: 'stock', label: t(filters.stock === 'in' ? 'filters_in_stock' : 'filters_out_of_stock'), onRemove: () => setF({ stock: undefined }) }] : []),
    ...(filters.usage ? [{ key: 'usage', label: t(filters.usage === 'used' ? 'filters_used' : 'filters_unused'), onRemove: () => setF({ usage: undefined }) }] : []),
    ...(filters.untranslated ? [{ key: 'tr', label: t('lib_untranslated'), onRemove: () => setF({ untranslated: undefined }) }] : []),
  ];

  const show = (message: string) => { setNotice(message); window.setTimeout(() => setNotice(n => (n === message ? '' : n)), 6000); };

  // ---- Actions ----

  const write = (item: LibraryIngredient) =>
    supabaseService.saveLibraryIngredient(item, item.user_id || user!.id, item.brewery_id || breweryId || undefined);

  /** Save an item; names are unique per type within the brewery. Resolves with an error message or null. */
  const save = async (input: LibraryIngredient): Promise<string | null> => {
    if (!canEdit || !user?.id) return t('save_failed');
    if (privateLibraryNames(library, input.type, breweryId, user.id, input.id).some(n => nameKey(n) === nameKey(input.name))) {
      return t('ingredient_name_taken').replace('{name}', input.name);
    }
    // Only base water can be the default water profile
    const item = input.type === 'water' && waterKind(input) === 'target' ? { ...input, is_default: false } : input;
    const result = await write(item);
    if (result?.error) return isUniqueViolation(result.error) ? t('ingredient_name_taken').replace('{name}', item.name) : `${t('save_failed')}: ${result.error.message}`;
    onReplace(library.some(i => i.id === item.id) ? library.map(i => (i.id === item.id ? item : i)) : [...library, item]);
    if (draft?.id === item.id) { setDraft(null); onSelect(item.id); }
    return null;
  };

  const startNew = () => {
    if (!canEdit || !user?.id) return;
    if (selectedId) onSelect(undefined);
    const defaults: Partial<LibraryIngredient> = {
      fermentable: { color: 2, yield: 75 },
      hop: { alpha: 5, form: 'pellet' },
      culture: { attenuation: 75, form: 'dry' },
      misc: { misc_type: 'spice', misc_use: 'boil' },
      mash_profile: { steps: [{ name: t('infusion'), type: 'infusion', temperature: 67, duration: 60 }] },
      water: { water_kind: 'base' },
    }[type as string] as Partial<LibraryIngredient> ?? {};
    const base = type === 'water' ? t('water_profile_new') : `${t('new_btn')} ${t(TYPE_LABEL[type]).toLowerCase()}`;
    setDraft({
      id: crypto.randomUUID(), type, status: 'private', user_id: user.id, brewery_id: breweryId ?? undefined,
      name: uniqueName(base, privateLibraryNames(library, type, breweryId, user.id)),
      ...defaults,
    } as LibraryIngredient);
  };

  const remove = async (items: LibraryIngredient[]) => {
    if (!canEdit || items.length === 0) return;
    if (!confirm(items.length === 1 ? `${t('confirm_delete')}\n"${displayName(items[0], lang)}"` : t('lib_delete_confirm').replace('{n}', String(items.length)))) return;
    const done: string[] = [];
    for (const item of items) {
      const result = await supabaseService.deleteLibraryIngredient(item.id, item.type);
      if (result?.error) { show(`${t('delete_failed')}: ${result.error.message}`); break; }
      done.push(item.id);
    }
    onReplace(library.filter(i => !done.includes(i.id)));
    if (selectedId && done.includes(selectedId)) onSelect(undefined);
    setPicked([]);
  };

  /** A copy goes to the public library for review; the item itself stays the brewery's. */
  const submit = async (items: LibraryIngredient[]) => {
    if (!canSubmit || !user?.id) return;
    let next = library;
    for (const item of items) {
      const copy = await submitToPublicLibrary(item, next, { userId: user.id, breweryId, t });
      if (copy) next = [...next, copy];
    }
    onReplace(next);
    setPicked([]);
  };

  /** The default water profile of the brewery (★): one at most. */
  const toggleDefault = async (item: LibraryIngredient) => {
    const makeDefault = !item.is_default;
    const changed = ofType
      .filter(w => (w.id === item.id ? !!w.is_default !== makeDefault : !!w.is_default && makeDefault))
      .map(w => ({ ...w, is_default: w.id === item.id ? makeDefault : false }));
    for (const c of changed) {
      const result = await write(c);
      if (result?.error) { show(`${t('save_failed')}: ${result.error.message}`); return; }
    }
    onReplace(library.map(i => changed.find(c => c.id === i.id) ?? i));
  };

  // ---- Rendering ----

  const stockText = (i: LibraryIngredient) => {
    const st = i.stock;
    if (!st) return '';
    const target = st.stock_target ? ` / ${formatStockAmount(st.stock_target, st.unit, lang)}` : '';
    return `${formatStockAmount(st.amount, st.unit, lang)}${target} ${st.unit === 'zakje' ? t(st.amount === 1 ? 'unit_sachet' : 'unit_sachets') : st.unit ?? ''}`.trim();
  };
  const badge = 'text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded whitespace-nowrap';
  const badgesOf = (i: LibraryIngredient) => (
    <>
      {i.is_default && <span className={`${badge} bg-amber-100 text-amber-700`}>{t('default_equipment_badge')}</span>}
      {pendingOf(i) && <span className={`${badge} bg-[var(--color-accent-light)] text-[var(--color-accent-dark)]`}>{t('pending_review')}</span>}
      {i.review && !pendingOf(i) && <span className={`${badge} bg-[var(--color-bg-hover)] text-[var(--color-text-muted)]`}>{t(i.review.outcome === 'merged' ? 'lib_review_badge_merged' : 'lib_review_badge_rejected')}</span>}
    </>
  );

  const menuFor = (item: LibraryIngredient): PanelAction[] => [
    ...(item.type === 'water' && waterKind(item) === 'base'
      ? [{ label: t(item.is_default ? 'unset_default_water' : 'set_default_water'), icon: 'fa-star', onClick: () => toggleDefault(item) }] : []),
    ...(canSubmit && !pendingOf(item) ? [{ label: t('submit_to_public'), icon: 'fa-cloud-upload-alt', onClick: () => submit([item]) }] : []),
    { label: t('delete_btn'), icon: 'fa-trash-alt', onClick: () => remove([item]), danger: true },
  ];

  const stockExtra = (i: LibraryIngredient) => (preferences.enableStockManagement && STOCK_TYPES.includes(i.type) ? (
    <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--color-bg-subtle)] flex items-center justify-between gap-3">
      <div>
        <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t('stock_label')}</p>
        <p className={`text-sm font-bold ${(i.stock?.amount ?? 0) > 0 ? 'text-[var(--color-text)]' : 'text-[var(--color-text-xmuted)]'}`}>{stockText(i) || t('lib_no_stock')}</p>
      </div>
      {onOpenStock && <button type="button" onClick={() => onOpenStock(i)} className="text-xs font-bold text-[var(--color-accent-dark)] underline">{t('lib_open_stock')}</button>}
    </div>
  ) : null);

  const selecting = canEdit;
  const allPicked = shown.length > 0 && shown.every(i => picked.includes(i.id));
  const pickedItems = own.filter(i => picked.includes(i.id));
  const barBtn = 'px-3 py-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[11px] font-black uppercase tracking-widest text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]';

  return (
    <div className="space-y-4">
      {types.length > 1 && (
        <div role="tablist" aria-label={t('ingredients_header')} className="flex flex-wrap gap-1">
          {types.map(ty => (
            <button key={ty} type="button" role="tab" aria-selected={type === ty} onClick={() => switchType(ty)}
              className={`px-4 py-2 rounded-[var(--radius-sm)] text-xs font-bold transition-all ${type === ty ? 'bg-[var(--color-accent)] text-white shadow' : 'bg-[var(--color-bg)] border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'}`}>
              {t(TYPE_LABEL[ty])}
            </button>
          ))}
        </div>
      )}

      <ListToolbar
        search={{ id: `own_library_search_${section}`, label: t('search_library'), value: query, onChange: setQuery }}
        sort={value ? { id: `own_library_sort_${section}`, value: sort, onChange: v => setSort(v as LibrarySort), options: [
          { value: 'name', label: t('sort_ing_name') },
          { value: 'value_asc', label: t('sort_ing_value_asc').replace('{f}', t(value.label)) },
          { value: 'value_desc', label: t('sort_ing_value_desc').replace('{f}', t(value.label)) },
        ] } : undefined}
        chips={chips} onClearAll={() => setFilters({})}
      >
        {value && (
          <FilterRange id={`own_filter_range_${section}`} label={t(value.label)} unit={valueUnit || undefined} step={value.step ?? 0.1}
            min={toShown(filters.min)} max={toShown(filters.max)} onChange={(lo, hi) => setF({ min: fromShown(lo), max: fromShown(hi) })} />
        )}
        {group && groupOptions.length > 1 && (
          <FilterSelect id={`own_filter_group_${section}`} label={t(group.label)} anyLabel={t('filters_any')} value={filters.group ?? ''}
            options={groupOptions.map(v => ({ value: v, label: groupLabel(v) }))} onChange={v => setF({ group: v || undefined })} />
        )}
        {showStock && (
          <FilterSelect id={`own_filter_stock_${section}`} label={t('filters_stock')} anyLabel={t('filters_any')} value={filters.stock ?? ''}
            options={[{ value: 'in', label: t('filters_in_stock') }, { value: 'out', label: t('filters_out_of_stock') }]}
            onChange={v => setF({ stock: (v || undefined) as IngredientFilters['stock'] })} />
        )}
        {type !== 'water' && (
          <FilterSelect id={`own_filter_usage_${section}`} label={t('filters_usage')} anyLabel={t('filters_any')} value={filters.usage ?? ''}
            options={[{ value: 'used', label: t('filters_used') }, { value: 'unused', label: t('filters_unused') }]}
            onChange={v => setF({ usage: (v || undefined) as IngredientFilters['usage'] })} />
        )}
        {/* Translation state: only for who may translate (here: who may edit the brewery's items) */}
        {canEdit && (
          <FilterSelect id={`own_filter_tr_${section}`} label={t('tr_title')} anyLabel={t('filters_any')} value={filters.untranslated ? 'missing' : ''}
            options={[{ value: 'missing', label: t('lib_untranslated') }]} onChange={v => setF({ untranslated: v === 'missing' || undefined })} />
        )}
      </ListToolbar>

      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <p className="text-xs font-bold text-[var(--color-text-xmuted)]" aria-live="polite">
          {t('lib_items_count').replace('{n}', String(shown.length))}{shown.length !== ofType.length ? ` / ${ofType.length}` : ''}
        </p>
        {notice && <p role="status" className="text-xs font-bold text-[var(--color-accent-dark)]">{notice}</p>}
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <LibraryExportMenu items={() => (picked.length ? pickedItems : shown)} selection={picked.length > 0} fileStem={type} className={barBtn} />
          {canEdit && (
            <button type="button" onClick={startNew} className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--color-text)] text-white text-[11px] font-black uppercase tracking-widest hover:opacity-90">
              <i className="fas fa-plus mr-1.5" aria-hidden="true"></i>{t('new_btn')}
            </button>
          )}
        </div>
      </div>

      {selecting && picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-[var(--radius-sm)] border border-[var(--color-accent)] bg-[var(--color-accent-light)]">
          <span className="text-[11px] font-black uppercase tracking-widest text-[var(--color-text)] mr-1">{picked.length} {t('selected')}</span>
          {canSubmit && <button type="button" className={barBtn} onClick={() => submit(pickedItems)}><i className="fas fa-cloud-upload-alt mr-1.5" aria-hidden="true"></i>{t('submit_to_public')}</button>}
          <button type="button" className={`${barBtn} text-red-600`} onClick={() => remove(pickedItems)}><i className="fas fa-trash-alt mr-1.5" aria-hidden="true"></i>{t('delete_btn')}</button>
          <button type="button" onClick={() => setPicked([])} aria-label={t('clear_selection')} title={t('clear_selection')}
            className="ml-auto w-8 h-8 rounded-full hover:bg-black/10 flex items-center justify-center text-[var(--color-text-muted)]"><i className="fas fa-times text-xs" aria-hidden="true"></i></button>
        </div>
      )}

      <div className={`grid gap-4 items-start ${selectedItem || draft ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]' : ''}`}>
        <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-bg)] shadow-[var(--shadow-sm)] overflow-hidden">
          {shown.length === 0 ? (
            <p className="py-16 text-center text-sm font-medium text-[var(--color-text-xmuted)]">{ofType.length === 0 ? t('lib_own_empty') : t('lib_no_items')}</p>
          ) : (
            <ul>
              {selecting && (
                <li className="flex items-center gap-3 px-4 py-2 bg-[var(--color-bg-subtle)] border-b border-[var(--color-border)]">
                  <input id={`own_pick_all_${section}`} name="pick_all" type="checkbox" className="w-4 h-4 accent-[var(--color-accent)]" checked={allPicked}
                    onChange={() => setPicked(allPicked ? picked.filter(id => !shown.some(i => i.id === id)) : [...new Set([...picked, ...shown.map(i => i.id)])])} />
                  <label htmlFor={`own_pick_all_${section}`} className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t('lib_select_all')}</label>
                </li>
              )}
              {shown.map(item => {
                const name = displayName(item, lang);
                const open = item.id === selectedId;
                const isPicked = picked.includes(item.id);
                const stock = showStock ? stockText(item) : '';
                return (
                  <li key={item.id} className={`flex items-center gap-3 px-4 border-b border-[var(--color-border)] last:border-b-0 ${open ? 'bg-[var(--color-accent-light)] shadow-[inset_3px_0_0_var(--color-accent)]' : isPicked ? 'bg-[var(--color-bg-subtle)]' : 'hover:bg-[var(--color-bg-subtle)]'}`}>
                    {selecting && (
                      <>
                        <label htmlFor={`own_pick_${item.id}`} className="sr-only">{t('lib_select_item').replace('{name}', name)}</label>
                        <input id={`own_pick_${item.id}`} name={`pick_${item.id}`} type="checkbox" className="w-4 h-4 shrink-0 accent-[var(--color-accent)]" checked={isPicked}
                          onChange={() => setPicked(p => (p.includes(item.id) ? p.filter(id => id !== item.id) : [...p, item.id]))} />
                      </>
                    )}
                    <button type="button" onClick={() => onSelect(open ? undefined : item.id)} aria-expanded={open}
                      className="flex-1 min-w-0 py-3 text-left grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 items-center">
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-black text-[var(--color-text)] truncate">{name}</span>
                          {badgesOf(item)}
                        </span>
                        {name !== item.name && <span className="block text-[11px] text-[var(--color-text-xmuted)] truncate">{item.name}</span>}
                      </span>
                      <span className="hidden sm:block text-xs text-[var(--color-text-muted)] truncate tabular-nums">{factLine(itemFacts(item, t, lang, preferences), t)}</span>
                      <span className="flex gap-1 justify-end items-center">
                        {showStock && (
                          <span className={`text-xs font-bold tabular-nums whitespace-nowrap ${(item.stock?.amount ?? 0) > 0 ? 'text-[var(--color-text)]' : 'text-[var(--color-text-xmuted)]'}`} title={t('stock_label')}>
                            {stock || '–'}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {draft && !selectedItem && (
          <LibraryItemPanel
            key={draft.id}
            item={draft}
            isNew
            canEdit={canEdit}
            canAdd={false}
            onClose={() => setDraft(null)}
            onSave={save}
            onAdd={() => undefined}
            menu={[]}
          />
        )}
        {selectedItem && (
          <LibraryItemPanel
            item={selectedItem}
            canEdit={canEdit}
            canAdd={false}
            onClose={() => onSelect(undefined)}
            onSave={save}
            onAdd={() => undefined}
            menu={menuFor(selectedItem)}
            badges={badgesOf(selectedItem)}
            extra={<>{!pendingOf(selectedItem) && <ReviewNote item={selectedItem} />}{stockExtra(selectedItem)}</>}
          />
        )}
      </div>
    </div>
  );
};

export default OwnLibrary;
