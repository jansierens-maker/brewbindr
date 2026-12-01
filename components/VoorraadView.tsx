import React, { useState, useMemo, useEffect } from 'react';
import { isListed, receive, stockGroups, StockStatus } from '../services/stockPlanning';
import Combobox from './Combobox';
import ShoppingListDialog from './ShoppingListDialog';
import { matchesQuery, ingredientSearchText } from '../services/search';
import { displayName } from '../services/itemI18n';
import { useTranslation } from '../App';
import { LibraryIngredient, Photo, Recipe, StockLot } from '../types';
import { TranslationKey } from '../services/i18n';
import { applyPhotoChanges, photoService } from '../services/photoService';
import { breweryService } from '../services/breweryService';
import { todayIso } from '../services/photos';
import { diffLots, draftQuantity, looseAmount, lotDraft, LotWarning, lotWarnings, LOTS_PER_INGREDIENT, stockTotal } from '../services/stockLots';
import { stockLotService } from '../services/stockLotService';
import { formatDate } from '../services/tasting';
import { photoChanges } from './PhotoField';
import StockLotsEditor, { LotEditDraft, newLotDraft } from './StockLotsEditor';
import { GlassIndicator, MiniGlassBar } from './GlassIndicator';
import StockBox from './StockBox';
import { formatStockAmount, formatBrewNumber } from '../services/calculations';

interface VoorraadViewProps {
  ingredients: LibraryIngredient[];
  onUpdate: (ingredient: LibraryIngredient) => void;
  /** Brewers and tasters see the stock but cannot change it */
  readOnly?: boolean;
  /** The brewery's recipes, for the shopping list */
  recipes?: Recipe[];
  /** Batches (lot, date, photos) and the expiry warning need a signed-in brewery member */
  breweryId?: string;
  photosEnabled?: boolean;
  /** Opens the edit form of this ingredient right away (chosen from the library) */
  focusId?: string;
}

type ViewMode = 'grid' | 'list';
type SortOption = 'type' | 'name' | 'stock_low' | 'stock_high';

export const VoorraadView: React.FC<VoorraadViewProps> = ({ ingredients, onUpdate, readOnly = false, recipes = [], breweryId, photosEnabled = false, focusId }) => {
  const { t, lang } = useTranslation();
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTypes, setActiveTypes] = useState<string[]>(['fermentable', 'hop', 'culture', 'misc']);
  const [sortOption, setSortOption] = useState<SortOption>('type');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [editingIngredient, setEditingIngredient] = useState<LibraryIngredient | null>(null);

  // Batches: lot number, date (THT or TGT), quantity and up to 2 packaging photos each
  const [lots, setLots] = useState<StockLot[]>([]);
  const [lotPhotos, setLotPhotos] = useState<Photo[]>([]);
  const [lotsVersion, setLotsVersion] = useState(0);
  const [warnDays, setWarnDays] = useState(30);
  const [lotDrafts, setLotDrafts] = useState<LotEditDraft[]>([]);
  const [photoError, setPhotoError] = useState('');
  const [saving, setSaving] = useState(false);
  const [lotsLoaded, setLotsLoaded] = useState(false);
  /** The amount field: the whole stock, or with batches the part that is in no batch */
  const [amountInput, setAmountInput] = useState('');
  const [receiveAsLot, setReceiveAsLot] = useState(false);
  /** A delivery was turned into a new batch; it is stored with Save */
  const [receivedIntoLot, setReceivedIntoLot] = useState(false);
  useEffect(() => {
    if (!photosEnabled || !breweryId) return;
    let live = true;
    Promise.all([stockLotService.list(breweryId), photoService.listKind(breweryId, 'ingredient')]).then(([l, p]) => {
      if (!live) return;
      setLots(l);
      setLotPhotos(p.filter(x => x.target_type === 'stock_lot'));
      setLotsLoaded(true);
    });
    return () => { live = false; };
  }, [photosEnabled, breweryId, lotsVersion]);
  useEffect(() => {
    if (!photosEnabled || !breweryId) return;
    let live = true;
    breweryService.getBrewery(breweryId).then(b => {
      if (live && typeof b?.expiry_warning_days === 'number') setWarnDays(b.expiry_warning_days);
    });
    return () => { live = false; };
  }, [photosEnabled, breweryId]);
  const warnings = useMemo(() => lotWarnings(lots, todayIso(), warnDays), [lots, warnDays]);
  /** The batch that expires first; only for what is still in stock */
  const expiryOf = (ing: LibraryIngredient): LotWarning | undefined =>
    (ing.stock?.amount ?? 0) > 0 ? warnings.get(ing.id) : undefined;
  const lotsOf = (ing: LibraryIngredient) => lots.filter(l => l.ingredient_id === ing.id && l.ingredient_type === ing.type);
  const photosOfLot = (id: string) => lotPhotos.filter(p => p.target_id === id);

  const startEdit = (ing: LibraryIngredient) => {
    if (readOnly) return;
    setEditingIngredient(ing);
    setEditUnit(ing.stock?.unit || getUnitOptions(ing.type)[0]);
    const stored = lotsOf(ing);
    setAmountInput(String(stored.length ? looseAmount(ing.stock?.amount, stored.map(l => l.quantity)) : ing.stock?.amount || 0));
    setReceiveAsLot(false);
    setReceivedIntoLot(false);
    setLotDrafts(stored.map(l => ({ ...lotDraft(l), photos: photosOfLot(l.id).map(p => ({ key: p.id, photo: p })) })));
    const photos = stored.flatMap(l => photosOfLot(l.id));
    if (photos.length) {
      photoService.urls(photos, true).then(urls => setLotDrafts(ds => ds.map(d => ({
        ...d, photos: d.photos.map(x => (x.photo && urls[x.photo.id] ? { ...x, url: urls[x.photo.id] } : x)),
      }))));
    }
  };
  const closeEdit = () => { setEditingIngredient(null); setLotDrafts([]); };

  // Chosen from the library: open that ingredient once. Wait for the batches, otherwise
  // the form would start without them and saving would remove them.
  const [focusDone, setFocusDone] = useState(false);
  useEffect(() => {
    if (!focusId || focusDone) return;
    const ing = ingredients.find(i => i.id === focusId);
    if (!ing) return;
    if (readOnly) {
      setFocusDone(true);
      setSearchTerm(displayName(ing, lang));
      setShowAll(true);
      return;
    }
    if (photosEnabled && breweryId && !lotsLoaded) return;
    setFocusDone(true);
    startEdit(ing);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, focusDone, ingredients, readOnly, lotsLoaded, photosEnabled, breweryId]);

  /** Saves the batches and their photos changed in the form; false when something failed */
  const saveLots = async (ing: LibraryIngredient): Promise<boolean> => {
    if (!photosEnabled || !breweryId) return true;
    const ingredient = { ingredient_type: ing.type as StockLot['ingredient_type'], ingredient_id: ing.id };
    const changes = diffLots(lotsOf(ing), lotDrafts, ingredient);
    let failed: string | null = null;
    try {
      if (changes.insert.length || changes.update.length || changes.remove.length) await stockLotService.save(changes, breweryId);
      for (const d of lotDrafts) {
        const pc = photoChanges(photosOfLot(d.id), d.photos);
        if (!pc.add.length && !pc.remove.length && !pc.update.length) continue;
        failed ||= await applyPhotoChanges(pc, breweryId, 'ingredient', 'stock_lot', d.id);
      }
    } catch (e) {
      failed = (e as Error).message.includes('stock_lot_limit') ? 'stock_lot_limit' : 'stock_lots_failed';
    }
    setLotsVersion(v => v + 1);
    if (failed) setPhotoError(t(failed as TranslationKey));
    return !failed;
  };

  /** "2 zakjes · THT 20 dec 2026" in the colour of the warning */
  const expiryLine = (w: LotWarning, unit: string | undefined, className = '') => {
    const date = formatDate(w.lot.date ?? '', lang);
    const kind = t(w.lot.date_kind === 'use_by' ? 'lot_short_use_by' : 'lot_short_best_before');
    const text = w.state === 'use_by_expired' ? t('lot_ub_passed').replace('{date}', date)
      : w.state === 'expired' ? t('lot_bb_passed').replace('{date}', date)
      : `${kind} ${date}`;
    const qty = w.lot.quantity !== null && w.lot.quantity !== undefined
      ? `${formatStockAmount(w.lot.quantity, unit ?? '', lang)} ${unitText(w.lot.quantity, unit)} · ` : '';
    const colour = w.state === 'use_by_expired' ? 'text-red-700' : w.state ? 'text-amber-700' : 'text-[var(--color-text-xmuted)]';
    const icon = w.state === 'use_by_expired' ? 'fa-ban' : w.state === 'expired' ? 'fa-circle-exclamation' : 'fa-hourglass-half';
    return (
      <span className={`text-[10px] font-bold ${colour} ${className}`} data-testid="stock-expiry">
        {w.state ? <i className={`fas ${icon} mr-1`} aria-hidden="true"></i> : null}{qty}{text}
      </span>
    );
  };
  // The unit chosen in the edit form: sachets ask for the grams per sachet
  const [editUnit, setEditUnit] = useState('');
  /** "3 zakjes" / "1 zakje", other units as they are */
  const unitText = (amount: number | undefined, unit: string | undefined) =>
    unit === 'zakje' ? t(amount === 1 ? 'unit_sachet' : 'unit_sachets') : (unit ?? '');
  const amountText = (ing: LibraryIngredient) => {
    const st = ing.stock;
    if (!st) return '0 -';
    const target = st.stock_target ? ` / ${formatStockAmount(st.stock_target, st.unit, lang)}` : '';
    const pack = st.unit === 'zakje' && ing.pack_size ? ` · ${formatBrewNumber(ing.pack_size, 'default', lang)} g/${t('unit_sachet')}` : '';
    return `${formatStockAmount(st.amount, st.unit, lang)}${target} ${unitText(st.stock_target ?? st.amount, st.unit)}${pack}`;
  };

  // Only the brewery's own items hold stock; shown when there is some, a desired stock or an order
  const [showAll, setShowAll] = useState(false);
  const [shopping, setShopping] = useState(false);
  const ownStockable = useMemo(
    () => ingredients.filter(ing => ['fermentable', 'hop', 'culture', 'misc'].includes(ing.type) && (!ing.status || ing.status === 'private')),
    [ingredients]);
  const stockableIngredients = useMemo(() => (showAll ? ownStockable : ownStockable.filter(isListed)), [ownStockable, showAll]);
  const addable = useMemo(() => ownStockable.filter(i => !isListed(i)), [ownStockable]);

  const filteredIngredients = useMemo(() => {
    let result = stockableIngredients.filter(ing => {
      const matchesSearch = matchesQuery(ingredientSearchText(ing), searchTerm);
      const matchesType = activeTypes.includes(ing.type);
      return matchesSearch && matchesType;
    });

    result.sort((a, b) => {
      if (sortOption === 'type') {
        const typeOrder: Record<string, number> = { fermentable: 1, hop: 2, culture: 3, misc: 4 };
        const diff = (typeOrder[a.type] || 99) - (typeOrder[b.type] || 99);
        if (diff !== 0) return diff;
        return displayName(a, lang).localeCompare(displayName(b, lang));
      } else if (sortOption === 'name') {
        return displayName(a, lang).localeCompare(displayName(b, lang));
      } else if (sortOption === 'stock_low' || sortOption === 'stock_high') {
        const getPct = (ing: LibraryIngredient) => {
          if (!ing.stock?.stock_target) return -1;
          return (ing.stock.amount / ing.stock.stock_target) * 100;
        };
        const pctA = getPct(a);
        const pctB = getPct(b);
        return sortOption === 'stock_low' ? pctA - pctB : pctB - pctA;
      }
      return 0;
    });

    return result;
  }, [stockableIngredients, searchTerm, activeTypes, sortOption]);

  const toggleType = (type: string) => {
    if (type === 'all') {
      if (activeTypes.length === 4) setActiveTypes([]);
      else setActiveTypes(['fermentable', 'hop', 'culture', 'misc']);
      return;
    }
    setActiveTypes(prev =>
      prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]
    );
  };

  const getTypeStyle = (type: string, active: boolean) => {
    if (!active) return 'bg-white border-stone-300 text-stone-500';
    switch (type) {
      case 'fermentable': return 'bg-[#FEF3C7] border-[#F59E0B] text-[#92400E]';
      case 'hop': return 'bg-[#ECFDF5] border-[#10B981] text-[#065F46]';
      case 'culture': return 'bg-[#EFF6FF] border-[#3B82F6] text-[#1E40AF]';
      case 'misc': return 'bg-[#F5F3FF] border-[#7C3AED] text-[#4C1D95]';
      default: return 'bg-stone-100 border-stone-300 text-stone-700';
    }
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'fermentable': return '🌾';
      case 'hop': return '🌿';
      case 'culture': return '🧫';
      case 'misc': return '⚗️';
      default: return '📦';
    }
  };

  const getUnitOptions = (type: string) => {
    switch (type) {
      case 'fermentable': return ['kg', 'g'];
      case 'hop': return ['g'];
      case 'culture': return ['zakje', 'stuk', 'g'];
      case 'misc': return ['kg', 'g', 'liter', 'ml', 'stuk'];
      default: return ['kg', 'g', 'liter', 'ml', 'stuk'];
    }
  };

  const lotsEnabled = photosEnabled && !!breweryId;
  const withLots = lotsEnabled && lotDrafts.length > 0;
  const editUnitValue = editingIngredient ? editUnit || getUnitOptions(editingIngredient.type)[0] : '';
  const editUnitLabel = editUnitValue === 'zakje' ? t('unit_sachets') : editUnitValue;
  const lotsHeld = lotDrafts.map(d => draftQuantity(d.quantity));
  const formTotal = stockTotal(parseFloat(amountInput.replace(',', '.')) || 0, lotsHeld);

  const handleSaveStock = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingIngredient || saving) return;
    const formData = new FormData(e.currentTarget);
    const typed = parseFloat(((formData.get('amount') as string) || '').replace(',', '.')) || 0;
    // With batches, the total is what is in no batch plus what the batches hold
    const amount = withLots ? stockTotal(typed, lotsHeld) : typed;
    const unit = formData.get('unit') as string;
    const target = parseFloat(formData.get('target') as string) || undefined;
    const ordered = parseFloat(formData.get('ordered') as string) || undefined;
    const orderedAt = (formData.get('ordered_at') as string) || undefined;
    const packSize = parseFloat(formData.get('pack_size') as string);

    onUpdate({
      ...editingIngredient,
      ...(unit === 'zakje' && packSize > 0 ? { pack_size: packSize } : {}),
      stock: {
        amount,
        unit,
        stock_target: target,
        ...(ordered && ordered > 0 ? { ordered, ordered_at: orderedAt ?? new Date().toISOString().slice(0, 10) } : {}),
      }
    });
    setPhotoError('');
    setSaving(true);
    await saveLots(editingIngredient);
    setSaving(false);
    closeEdit();
  };

  return (
    <div className="space-y-6">
      {readOnly && (
        <p className="p-3 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] text-xs font-bold text-[var(--color-text-muted)]">
          <i className="fas fa-lock mr-2" aria-hidden="true"></i>{t('stock_read_only')}
        </p>
      )}
      {photoError && (
        <p role="alert" className="p-3 rounded-[var(--radius-sm)] bg-red-50 border border-red-200 text-xs font-bold text-red-700">{photoError}</p>
      )}
      {/* Filter Bar */}
      <div className="bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius)] p-4 shadow-[var(--shadow-sm)] flex flex-col md:flex-row items-center gap-4">
        {/* Type Toggles */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => toggleType('all')}
            className={`px-3 py-1.5 rounded-[var(--radius-sm)] border text-xs font-bold transition-all cursor-pointer ${
              activeTypes.length === 4
                ? 'bg-[var(--color-text)] border-[var(--color-text)] text-white'
                : 'bg-[var(--color-bg)] border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)]'
            }`}
          >
            {t('filter_all')}
          </button>

          {[
            { id: 'fermentable', key: 'fermentables_label' },
            { id: 'hop', key: 'hops_label' },
            { id: 'culture', key: 'cultures_label' },
            { id: 'misc', key: 'misc_label' }
          ].map(type => (
            <button
              key={type.id}
              onClick={() => toggleType(type.id)}
              className={`px-3 py-1.5 rounded-[var(--radius-sm)] border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${getTypeStyle(type.id, activeTypes.includes(type.id))}`}
            >
              <span>{getTypeIcon(type.id)}</span>
              <span className="hidden sm:inline">{t(type.key as any)}</span>
              <span className="sm:hidden">{t(type.key as any).substring(0, 4)}.</span>
            </button>
          ))}
        </div>

        <div className="hidden md:block w-px h-8 bg-[var(--color-border)]"></div>

        {/* Search */}
        <div className="flex-1 w-full bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-3 py-2 flex items-center gap-2 group focus-within:border-[var(--color-accent)] transition-colors">
          <i className="fas fa-search text-[var(--color-text-xmuted)] text-xs"></i>
          <input
            type="text"
            placeholder={t('search_placeholder')}
            className="bg-transparent border-none outline-none text-sm w-full text-[var(--color-text)]"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="hidden md:block w-px h-8 bg-[var(--color-border)]"></div>

        {/* Sort */}
        <div className="flex items-center gap-2 w-full md:w-auto">
          <span className="text-xs font-bold text-[var(--color-text-xmuted)] whitespace-nowrap">↕ {t('sort_label')}:</span>
          <select
            className="bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-2 py-1.5 text-xs font-bold outline-none flex-1 md:flex-initial text-[var(--color-text)]"
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value as SortOption)}
          >
            <option value="type">{t('misc_type')}</option>
            <option value="name">{t('sort_name_az')}</option>
            <option value="stock_low">{t('sort_stock_low')}</option>
            <option value="stock_high">{t('sort_stock_high')}</option>
          </select>
        </div>

        <div className="hidden md:block w-px h-8 bg-[var(--color-border)]"></div>

        {/* View Toggle */}
        <div className="bg-[var(--color-bg-subtle)] p-1 rounded-[var(--radius-sm)] flex gap-1 border border-[var(--color-border)]">
          <button
            onClick={() => setViewMode('grid')}
            className={`w-8 h-8 flex items-center justify-center rounded-[var(--radius-sm)] transition-all ${viewMode === 'grid' ? 'bg-[var(--color-bg)] shadow-sm text-[var(--color-text)]' : 'text-[var(--color-text-xmuted)]'}`}
          >
            <i className="fas fa-th-large"></i>
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={`w-8 h-8 flex items-center justify-center rounded-[var(--radius-sm)] transition-all ${viewMode === 'list' ? 'bg-[var(--color-bg)] shadow-sm text-[var(--color-text)]' : 'text-[var(--color-text-xmuted)]'}`}
          >
            <i className="fas fa-list"></i>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="text-xs font-bold text-[var(--color-text-xmuted)] mr-auto">
          <strong className="text-[var(--color-text)]">{filteredIngredients.length}</strong> {t('ingredients_header')}
        </div>
        {!readOnly && addable.length > 0 && (
          <div className="w-full sm:w-72">
            <Combobox id="stock_add" name="stock_add" label={t('stock_add')} value="" placeholder={`+ ${t('stock_add')}`}
              options={addable.map(i => ({ value: i.id, label: displayName(i, lang), group: t(({ fermentable: 'fermentables_label', hop: 'hops_label', culture: 'cultures_label', misc: 'misc_label' } as Record<string, string>)[i.type] as any) }))}
              onChange={id => { const i = addable.find(x => x.id === id); if (i) startEdit(i); }} />
          </div>
        )}
        <label htmlFor="stock_show_all" className="flex items-center gap-2 text-xs font-bold text-[var(--color-text-muted)] cursor-pointer">
          <input id="stock_show_all" name="stock_show_all" type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
          {t('stock_show_all')}
        </label>
        <button type="button" onClick={() => setShopping(true)}
          className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--color-text)] text-white text-xs font-black uppercase tracking-widest">
          <i className="fas fa-cart-shopping mr-1.5" aria-hidden="true"></i>{t('shopping_list')}
        </button>
      </div>

      {/* Main Content: to reorder, ordered, in stock */}
      {[EXPIRY_SECTION, ...SECTIONS].map(sec => {
        const list = filteredIngredients.filter(i => (sec.status === 'expiring' ? !!expiryOf(i)?.state : stockGroups(i).includes(sec.status)));
        if (!list.length) return null;
        return (
          <section key={sec.status} aria-labelledby={`stock-sec-${sec.status}`} className="space-y-3">
            <h3 id={`stock-sec-${sec.status}`} className={`text-xs font-black uppercase tracking-widest ${sec.className}`}>
              <i className={`fas ${sec.icon} mr-2`} aria-hidden="true"></i>{t(sec.label as any)} <span className="tabular-nums">({list.length})</span>
            </h3>
          {viewMode === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-4">
              {list.map(ing => {
                const pct = ing.stock?.stock_target ? (ing.stock.amount / ing.stock.stock_target) * 100 : 0;
                const showPct = !!ing.stock?.stock_target;
                return (
                  <button
                    key={ing.id}
                    onClick={() => startEdit(ing)}
                    className="relative bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius)] p-4 flex flex-col items-center gap-2 hover:shadow-[var(--shadow)] hover:-translate-y-0.5 transition-all group text-left cursor-pointer"
                  >
                    {ing.stock?.ordered ? (
                      <i className="fas fa-truck absolute top-3 right-3 text-xs text-sky-700" aria-hidden="true" title={t('stock_sec_ordered')}></i>
                    ) : null}
                    <div className={`w-1.5 h-1.5 rounded-full self-start mb-1 ${
                      ing.type === 'fermentable' ? 'bg-[#F59E0B]' :
                      ing.type === 'hop' ? 'bg-[#10B981]' :
                      ing.type === 'culture' ? 'bg-[#3B82F6]' : 'bg-[#7C3AED]'
                    }`}></div>
                    {/* Glass: how full compared with the desired stock; box: there is some, no desired stock */}
                    {showPct ? (
                      <GlassIndicator pct={pct} size={48} showPct />
                    ) : (
                      <StockBox type={ing.type} size={48} empty={!(ing.stock?.amount && ing.stock.amount > 0)} />
                    )}
                    <div className="text-center mt-1">
                      <div className="text-xs font-black text-[var(--color-text)] line-clamp-2 leading-tight min-h-[2em]">{displayName(ing, lang)}</div>
                      <div className="text-[10px] font-bold text-[var(--color-text-xmuted)] mt-1">
                        {amountText(ing)}
                      </div>
                      {expiryOf(ing) ? expiryLine(expiryOf(ing)!, ing.stock?.unit, 'block mt-0.5') : null}
                      {ing.stock?.ordered ? (
                        <div className="text-[10px] font-bold text-sky-700 mt-0.5">{t('stock_ordered_short').replace('{n}', `${formatStockAmount(ing.stock.ordered, ing.stock.unit, lang)} ${unitText(ing.stock.ordered, ing.stock.unit)}`)}</div>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius)] overflow-hidden shadow-[var(--shadow-sm)]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--color-bg-subtle)] border-b border-[var(--color-border)]">
                    <th className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t('name_label')}</th>
                    <th className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t('misc_type')}</th>
                    <th className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t('nav_stock')}</th>
                    <th className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t('stock_amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map(ing => {
                    const pct = ing.stock?.stock_target ? (ing.stock.amount / ing.stock.stock_target) * 100 : 0;
                    return (
                      <tr
                        key={ing.id}
                        onClick={() => startEdit(ing)}
                        className="border-b border-[var(--color-border)] hover:bg-[var(--color-bg-subtle)] transition-colors cursor-pointer"
                      >
                        <td className="px-4 py-3">
                          <div className="text-sm font-bold text-[var(--color-text)]">{displayName(ing, lang)}</div>
                          {expiryOf(ing) ? expiryLine(expiryOf(ing)!, ing.stock?.unit, 'block') : null}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{ing.type}</div>
                        </td>
                        <td className="px-4 py-3 min-w-[150px]">
                          {ing.stock?.stock_target ? <MiniGlassBar pct={pct} /> : <StockBox type={ing.type} size={22} empty={!(ing.stock?.amount && ing.stock.amount > 0)} />}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm font-bold text-[var(--color-text)]">
                            {amountText(ing)}
                            {ing.stock?.ordered ? <span className="block text-[10px] font-bold text-sky-700">{t('stock_ordered_short').replace('{n}', `${formatStockAmount(ing.stock.ordered, ing.stock.unit, lang)} ${unitText(ing.stock.ordered, ing.stock.unit)}`)}</span> : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          </section>
        );
      })}
      {filteredIngredients.length === 0 && (
        <p className="p-6 text-center text-sm text-[var(--color-text-muted)] bg-[var(--color-bg)] border border-dashed border-[var(--color-border)] rounded-[var(--radius)]">{t('stock_empty_hint')}</p>
      )}

      {/* Edit Modal */}
      {editingIngredient && (
        <div className="fixed inset-0 z-[200] bg-stone-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--color-bg)] rounded-[var(--radius)] p-6 w-full max-w-md max-h-[92vh] overflow-y-auto shadow-[var(--shadow)] animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-lg font-black text-[var(--color-text)]">{t('edit_stock_title')}</h3>
              <button type="button" onClick={closeEdit} aria-label={t('close_btn')} title={t('close_btn')} className="text-[var(--color-text-xmuted)] hover:text-[var(--color-text)]">
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handleSaveStock} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest mb-1.5">{t('name_label')}</label>
                <div className="text-sm font-bold text-[var(--color-text)] bg-[var(--color-bg-subtle)] p-3 rounded-[var(--radius-sm)] border border-[var(--color-border)]">
                  {displayName(editingIngredient, lang)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="amount" className="block text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest mb-1.5">{t(withLots ? 'stock_loose' : 'stock_amount')}</label>
                  <input
                    id="amount"
                    name="amount"
                    type="number"
                    step="any"
                    min="0"
                    maxLength={10}
                    value={amountInput}
                    onChange={e => setAmountInput(e.target.value)}
                    autoFocus
                    className="w-full bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-4 py-3 text-sm font-bold outline-none focus:border-[var(--color-accent)] transition-colors text-[var(--color-text)]"
                  />
                </div>
                <div>
                  <label htmlFor="unit" className="block text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest mb-1.5">{t('unit_label')}</label>
                  <select
                    id="unit"
                    name="unit"
                    value={editUnit || getUnitOptions(editingIngredient.type)[0]}
                    onChange={e => setEditUnit(e.target.value)}
                    className="w-full bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-4 py-3 text-sm font-bold outline-none focus:border-[var(--color-accent)] transition-colors text-[var(--color-text)]"
                  >
                    {getUnitOptions(editingIngredient.type).map(u => (
                      <option key={u} value={u}>{u === 'zakje' ? t('unit_sachets') : u}</option>
                    ))}
                  </select>
                </div>
              </div>

              {withLots && (
                <p className="-mt-2 text-xs font-bold text-[var(--color-text-muted)]" data-testid="stock-total">
                  {t('stock_total_with_lots')
                    .replace('{total}', `${formatStockAmount(formTotal, editUnitValue, lang)} ${unitText(formTotal, editUnitValue)}`)
                    .replace('{lots}', `${formatStockAmount(stockTotal(0, lotsHeld), editUnitValue, lang)} ${unitText(stockTotal(0, lotsHeld), editUnitValue)}`)}
                </p>
              )}

              {(editUnit || getUnitOptions(editingIngredient.type)[0]) === 'zakje' && (
                <div>
                  <label htmlFor="pack_size" className="block text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest mb-1.5">{t('stock_pack_size')}</label>
                  <div className="flex items-center gap-2">
                    <input id="pack_size" name="pack_size" type="number" step="any" min="0" maxLength={8} placeholder="11.5"
                      defaultValue={editingIngredient.pack_size}
                      className="flex-1 min-w-0 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-4 py-3 text-sm font-bold outline-none focus:border-[var(--color-accent)] text-[var(--color-text)]" />
                    <span className="text-xs font-bold text-[var(--color-text-xmuted)]">g</span>
                  </div>
                  <p className="text-[10px] text-[var(--color-text-xmuted)] mt-1">{t('stock_pack_size_hint')}</p>
                </div>
              )}

              <div>
                <label htmlFor="target" className="block text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest mb-1.5">{t('stock_target_label')}</label>
                <input
                  id="target"
                  name="target"
                  type="number"
                  step="any"
                  placeholder={t('optional' as any)}
                  defaultValue={editingIngredient.stock?.stock_target}
                  className="w-full bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-4 py-3 text-sm font-bold outline-none focus:border-[var(--color-accent)] transition-colors text-[var(--color-text)]"
                />
              </div>

              <fieldset className="grid grid-cols-2 gap-4 pt-2 border-t border-[var(--color-border)]">
                <legend className="sr-only">{t('stock_order')}</legend>
                <div>
                  <label htmlFor="ordered" className="block text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest mb-1.5 mt-3">{t('stock_ordered')}</label>
                  <input id="ordered" name="ordered" type="number" step="any" min="0" placeholder={t('optional' as any)} maxLength={10}
                    defaultValue={editingIngredient.stock?.ordered}
                    className="w-full bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-4 py-3 text-sm font-bold outline-none focus:border-[var(--color-accent)] text-[var(--color-text)]" />
                </div>
                <div>
                  <label htmlFor="ordered_at" className="block text-[10px] font-black text-[var(--color-text-xmuted)] uppercase tracking-widest mb-1.5 mt-3">{t('stock_ordered_at')}</label>
                  <input id="ordered_at" name="ordered_at" type="date" maxLength={10}
                    defaultValue={editingIngredient.stock?.ordered_at ?? new Date().toISOString().slice(0, 10)}
                    className="w-full bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-3 py-3 text-sm font-bold outline-none focus:border-[var(--color-accent)] text-[var(--color-text)]" />
                </div>
                <p className="col-span-2 text-[10px] text-[var(--color-text-xmuted)] -mt-2">{t('stock_ordered_hint')}</p>
              </fieldset>

              {receivedIntoLot && (
                <p className="p-3 rounded-[var(--radius-sm)] bg-sky-50 border border-sky-200 text-[11px] font-bold text-sky-800" role="status">{t('stock_received_as_lot')}</p>
              )}
              {editingIngredient.stock?.ordered && !receivedIntoLot ? (
                <div className="p-3 rounded-[var(--radius-sm)] bg-sky-50 border border-sky-200 space-y-2">
                  <label htmlFor="received" className="block text-[10px] font-black text-sky-800 uppercase tracking-widest">{t('stock_received')}</label>
                  <div className="flex gap-2">
                    <input id="received" name="received" type="number" step="any" min="0" maxLength={10} defaultValue={editingIngredient.stock.ordered}
                      className="flex-1 min-w-0 bg-white border border-sky-200 rounded-[var(--radius-sm)] px-3 py-2 text-sm font-bold text-[var(--color-text)]" />
                    <button type="button"
                      onClick={e => {
                        const field = (e.currentTarget.form?.elements.namedItem('received') as HTMLInputElement | null);
                        const qty = parseFloat(field?.value ?? '');
                        if (!(qty > 0) || !editingIngredient || saving) return;
                        const ing = editingIngredient;
                        if (receiveAsLot && lotsEnabled && lotDrafts.length < LOTS_PER_INGREDIENT) {
                          // A new batch with the delivered quantity; what is left stays on order. Stored with Save.
                          const ordered = e.currentTarget.form?.elements.namedItem('ordered') as HTMLInputElement | null;
                          const left = Math.round(((ing.stock?.ordered ?? 0) - qty) * 1000) / 1000;
                          if (ordered) ordered.value = left > 0 ? String(left) : '';
                          setLotDrafts(ds => [...ds, { ...newLotDraft(), quantity: String(qty) }]);
                          setReceivedIntoLot(true);
                          return;
                        }
                        onUpdate(receive(ing, qty));
                        setPhotoError('');
                        setSaving(true);
                        saveLots(ing).finally(() => { setSaving(false); closeEdit(); });
                      }}
                      className="px-3 py-2 rounded-[var(--radius-sm)] bg-sky-700 text-white text-xs font-black uppercase tracking-widest">
                      {t('stock_receive')}
                    </button>
                  </div>
                  {lotsEnabled && lotDrafts.length < LOTS_PER_INGREDIENT && (
                    <label htmlFor="receive_as_lot" className="flex items-center gap-2 text-xs font-bold text-sky-900">
                      <input id="receive_as_lot" name="receive_as_lot" type="checkbox" checked={receiveAsLot} onChange={e => setReceiveAsLot(e.target.checked)} />
                      {t('stock_receive_as_lot')}
                    </label>
                  )}
                  <p className="text-[10px] text-sky-800">{t(receiveAsLot && lotsEnabled ? 'stock_receive_as_lot_hint' : 'stock_received_hint')}</p>
                </div>
              ) : null}

              {lotsEnabled && (
                <StockLotsEditor drafts={lotDrafts} onChange={setLotDrafts} warnDays={warnDays} ingredientName={editingIngredient.name}
                  unitLabel={editUnitLabel} />
              )}

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={closeEdit}
                  className="flex-1 py-3 bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)] rounded-[var(--radius-sm)] font-black text-xs uppercase tracking-widest hover:bg-[var(--color-bg-hover)] transition-all"
                >
                  {t('cancel_btn')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 py-3 bg-[var(--color-text)] text-white rounded-[var(--radius-sm)] font-black text-xs uppercase tracking-widest hover:opacity-90 transition-all shadow-lg disabled:opacity-60"
                >
                  {saving ? <><i className="fas fa-spinner fa-spin mr-1.5" aria-hidden="true"></i>{t('photo_saving')}</> : t('save_btn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {shopping && (
        <ShoppingListDialog ingredients={ownStockable} recipes={recipes} readOnly={readOnly} onClose={() => setShopping(false)}
          onMarkOrdered={items => items.forEach(onUpdate)} />
      )}
    </div>
  );
};

/** Packages past or near their best-before date (from the packaging photos), above the other groups */
const EXPIRY_SECTION: { status: 'expiring'; label: string; icon: string; className: string } =
  { status: 'expiring', label: 'stock_sec_expiring', icon: 'fa-hourglass-half', className: 'text-red-700' };

const SECTIONS: { status: StockStatus | 'expiring'; label: string; icon: string; className: string }[] = [
  { status: 'reorder', label: 'stock_sec_reorder', icon: 'fa-triangle-exclamation', className: 'text-amber-700' },
  { status: 'ordered', label: 'stock_sec_ordered', icon: 'fa-truck', className: 'text-sky-700' },
  { status: 'in_stock', label: 'stock_sec_in_stock', icon: 'fa-box', className: 'text-[var(--color-text-muted)]' },
  // Only with "Show all ingredients": nothing in stock, no desired stock, nothing ordered
  { status: 'none', label: 'stock_sec_none', icon: 'fa-box-open', className: 'text-[var(--color-text-xmuted)]' },
];
