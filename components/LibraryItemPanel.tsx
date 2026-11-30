import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../App';
import { useUser } from '../services/userContext';
import type { LibraryIngredient } from '../types';
import type { Language } from '../services/i18n';
import { ITEM_LANGS, displayName, displayText, textFieldsFor } from '../services/itemI18n';
import { TYPE_LABEL, completeIn, type LibraryItemType } from '../services/libraryTypes';
import { stepTemp, stepTime } from '../services/libraryTypes';
import { itemFacts } from './libraryFacts';
import LibraryItemForm from './LibraryItemForm';
import TranslationsEditor from './TranslationsEditor';

const LANG_LABEL: Record<Language, string> = { nl: 'Nederlands', fr: 'Français', en: 'English' };

interface Props {
  item: LibraryIngredient;
  /** App admin: edit, unpublish and delete */
  canEdit: boolean;
  /** May copy the item into the brewery's own collection */
  canAdd: boolean;
  onClose: () => void;
  /** Resolves with an error message, or null when saved */
  onSave: (item: LibraryIngredient) => Promise<string | null>;
  onAdd: (item: LibraryIngredient) => void;
  onUnpublish?: (item: LibraryIngredient) => void;
  onDelete?: (item: LibraryIngredient) => void;
  /** A new item, not saved yet: opens in edit mode, and Cancel closes it */
  isNew?: boolean;
  /** May see and edit the translations; by default whoever may edit */
  canTranslate?: boolean;
  /** The actions under ⋯; by default (public library) unpublish and delete */
  menu?: PanelAction[];
  /** Status labels under the name (e.g. default, submitted) */
  badges?: React.ReactNode;
  /** More to read below the details (e.g. the stock) */
  extra?: React.ReactNode;
  /** Buttons at the start of the footer, next to "add to brewery" */
  actions?: React.ReactNode;
}

export interface PanelAction { label: string; icon: string; onClick: () => void; danger?: boolean }

/**
 * One library item (public or the brewery's own), the same for every type: its details and translations to
 * read, and for the app admin the same two tabs to edit. A side panel next to the list;
 * full screen on a phone.
 */
const LibraryItemPanel: React.FC<Props> = ({ item, canEdit, canAdd, onClose, onSave, onAdd, onUnpublish, onDelete, isNew, canTranslate = canEdit, menu, badges, extra, actions }) => {
  const { t, lang } = useTranslation();
  const { preferences } = useUser();
  const [tab, setTab] = useState<'details' | 'translations'>('details');
  const [form, setForm] = useState<LibraryIngredient | null>(isNew ? { ...item } : null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Another item: back to reading it
  useEffect(() => { setForm(isNew ? { ...item } : null); setError(''); setMenuOpen(false); headingRef.current?.focus(); }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !form) onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [form, onClose]);

  const editing = !!form;
  const shown = form ?? item;
  const facts = itemFacts(item, t, lang, preferences);
  const texts = textFieldsFor(item.type).map(f => ({ f, text: displayText(item, f, lang) })).filter(x => x.text);

  const save = async () => {
    if (!form || !form.name?.trim()) { setError(t('lib_name_required')); return; }
    setSaving(true);
    const message = await onSave({ ...form, name: form.name.trim() });
    setSaving(false);
    if (message) setError(message);
    else { setForm(null); setError(''); }
  };

  const tabBtn = (id: 'details' | 'translations', label: string) => (
    <button type="button" role="tab" id={`lib-panel-tab-${id}`} aria-selected={tab === id} aria-controls={`lib-panel-${id}`} onClick={() => setTab(id)}
      className={`py-2.5 text-xs font-black uppercase tracking-widest border-b-2 ${tab === id ? 'border-[var(--color-accent)] text-[var(--color-text)]' : 'border-transparent text-[var(--color-text-xmuted)] hover:text-[var(--color-text)]'}`}>
      {label}
    </button>
  );
  const btn = 'px-3 py-2 rounded-[var(--radius-sm)] text-xs font-bold border transition-all';
  const menuItems: PanelAction[] = menu ?? [
    ...(onUnpublish ? [{ label: t('admin_unpublish'), icon: 'fa-eye-slash', onClick: () => onUnpublish(item) }] : []),
    ...(onDelete ? [{ label: t('lib_delete_permanently'), icon: 'fa-trash-alt', onClick: () => onDelete(item), danger: true }] : []),
  ];

  return (
    <aside aria-labelledby="lib-panel-title"
      className="fixed inset-0 z-[250] lg:z-auto lg:static flex flex-col bg-[var(--color-bg)] lg:rounded-[var(--radius)] lg:border lg:border-[var(--color-border)] lg:shadow-[var(--shadow)] lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] animate-in fade-in duration-200">
      <div className="p-5 border-b border-[var(--color-border)] flex items-start justify-between gap-3 pt-[max(1.25rem,env(safe-area-inset-top))] lg:pt-5">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t(TYPE_LABEL[item.type as LibraryItemType] ?? 'public_library')}</p>
          <h3 id="lib-panel-title" ref={headingRef} tabIndex={-1} className="text-2xl font-black text-[var(--color-text)] font-[var(--font-display)] leading-tight break-words outline-none">{displayName(shown, lang) || '…'}</h3>
          {displayName(item, lang) !== item.name && <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{item.name}</p>}
          {badges && <div className="flex flex-wrap items-center gap-1.5 mt-1.5">{badges}</div>}
        </div>
        <button type="button" onClick={onClose} aria-label={t('close_btn')} title={t('close_btn')}
          className="w-9 h-9 shrink-0 rounded-full bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] flex items-center justify-center">
          <i className="fas fa-times" aria-hidden="true"></i>
        </button>
      </div>

      {/* Translations: only for who may translate */}
      {canTranslate && (
        <div role="tablist" aria-label={displayName(item, lang)} className="flex gap-5 px-5 border-b border-[var(--color-border)]">
          {tabBtn('details', t('lib_tab_details'))}
          {tabBtn('translations', t('tr_title'))}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-5">
        {(tab === 'details' || !canTranslate) && (
          <div id="lib-panel-details" role="tabpanel" aria-labelledby="lib-panel-tab-details" className="space-y-5">
            {editing ? (
              <LibraryItemForm idPrefix={`lib-edit-${item.id}`} form={form!} onChange={patch => setForm(f => (f ? { ...f, ...patch } : f))} />
            ) : (
              <>
                {facts.length > 0 && (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                    {facts.map(f => (
                      <div key={f.label}>
                        <dt className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">{t(f.label)}</dt>
                        <dd className="text-sm font-bold text-[var(--color-text)]">{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {item.type === 'mash_profile' && (item.steps?.length ?? 0) > 0 && (
                  <ol className="space-y-1">
                    {item.steps!.map((s, i) => (
                      <li key={i} className="flex justify-between gap-3 p-2 rounded-[var(--radius-sm)] bg-[var(--color-bg-subtle)] text-xs">
                        <span className="font-bold text-[var(--color-text)]">{i + 1}. {s.name}</span>
                        <span className="font-black text-[var(--color-accent-dark)] whitespace-nowrap">{stepTemp(s) ?? '-'} °C · {stepTime(s) ?? '-'} min</span>
                      </li>
                    ))}
                  </ol>
                )}
                {item.type === 'equipment' && (item.vessels?.length ?? 0) > 0 && (
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)] mb-1">{t('vessels_label')}</p>
                    <ul className="flex flex-wrap gap-1">
                      {item.vessels!.map((v, i) => <li key={i} className="px-2 py-0.5 rounded border border-[var(--color-border)] text-xs font-bold text-[var(--color-text-muted)]">{v.name} ({v.volume} L)</li>)}
                    </ul>
                  </div>
                )}
                {texts.map(({ f, text }) => (
                  <div key={f}>
                    <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)] mb-1">{t(`tr_field_${f}`)}</p>
                    <p className="text-sm text-[var(--color-text)] whitespace-pre-line">{text}</p>
                  </div>
                ))}
                {extra}
              </>
            )}
          </div>
        )}
        {tab === 'translations' && canTranslate && (
          <div id="lib-panel-translations" role="tabpanel" aria-labelledby="lib-panel-tab-translations" className="space-y-4">
            {editing ? (
              <TranslationsEditor idPrefix={`lib-tr-${item.id}`} item={form!} open onChange={patch => setForm(f => (f ? { ...f, ...patch } : f))} />
            ) : (
              <>
                {item.name_kind === 'product' && <p className="text-xs text-[var(--color-text-muted)]"><span className="font-black">{t('tr_product_short')}</span>: {t('tr_product_hint')}</p>}
                <dl className="space-y-2">
                  {ITEM_LANGS.map(l => (
                    <div key={l} className="flex items-baseline justify-between gap-3 text-sm">
                      <dt className="font-bold text-[var(--color-text-muted)]">{LANG_LABEL[l]}</dt>
                      <dd className="text-right">
                        <span className="font-bold text-[var(--color-text)]">{item.name_kind === 'product' ? item.name : item.names?.[l]?.trim() || <span className="italic font-normal text-[var(--color-text-xmuted)]">{t('lib_lang_missing_short')}</span>}</span>
                        <span className={`ml-2 text-[10px] font-black ${completeIn(item, l) ? 'text-green-600' : 'text-[var(--color-text-xmuted)]'}`}>{completeIn(item, l) ? '✓' : '…'}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
                {(item.aliases?.length ?? 0) > 0 && (
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)] mb-1">{t('lib_other_names')}</p>
                    <ul className="flex flex-wrap gap-1">{item.aliases!.map(a => <li key={a} className="px-2 py-0.5 rounded-full bg-[var(--color-bg-subtle)] text-xs font-bold">{a}</li>)}</ul>
                  </div>
                )}
              </>
            )}
          </div>
        )}
        {error && <p role="alert" className="mt-4 text-sm font-bold text-red-600">{error}</p>}
      </div>

      <div className="p-4 border-t border-[var(--color-border)] flex flex-wrap items-center gap-2 pb-[max(1rem,env(safe-area-inset-bottom))] lg:pb-4">
        {editing ? (
          <>
            <span className="flex-1" />
            <button type="button" onClick={() => { if (isNew) onClose(); else { setForm(null); setError(''); } }} className={`${btn} border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-bg-hover)]`}>{t('cancel_btn')}</button>
            <button type="button" onClick={save} disabled={saving} className={`${btn} border-[var(--color-accent)] bg-[var(--color-accent)] text-white hover:opacity-90 disabled:opacity-50`}>{t('save_btn')}</button>
          </>
        ) : (
          <>
            {canAdd && <button type="button" onClick={() => onAdd(item)} className={`${btn} border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]`}><i className="fas fa-plus mr-1.5" aria-hidden="true"></i>{t('lib_add_to_brewery')}</button>}
            {actions}
            <span className="flex-1" />
            {canEdit && (
              <>
                {menuItems.length > 0 && <div className="relative">
                  <button type="button" onClick={() => setMenuOpen(o => !o)} aria-expanded={menuOpen} aria-haspopup="menu" aria-label={t('lib_more_actions')} title={t('lib_more_actions')}
                    className={`${btn} border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-bg-hover)]`}><i className="fas fa-ellipsis" aria-hidden="true"></i></button>
                  {menuOpen && (
                    <div role="menu" className="absolute right-0 bottom-11 w-56 p-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] shadow-[var(--shadow)] z-10">
                      {menuItems.map(a => (
                        <button key={a.label} type="button" role="menuitem" onClick={() => { setMenuOpen(false); a.onClick(); }}
                          className={`w-full text-left px-3 py-2 rounded text-xs font-bold ${a.danger ? 'text-red-600 hover:bg-red-50' : 'text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]'}`}>
                          <i className={`fas ${a.icon} mr-2`} aria-hidden="true"></i>{a.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>}
                <button type="button" onClick={() => { setForm({ ...item }); setError(''); }} className={`${btn} border-[var(--color-text)] bg-[var(--color-text)] text-white hover:opacity-90`}>
                  <i className="fas fa-pen mr-1.5" aria-hidden="true"></i>{t('edit_btn')}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
};

export default LibraryItemPanel;
