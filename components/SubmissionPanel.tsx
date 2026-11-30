import React, { useEffect, useState } from 'react';
import { useTranslation } from '../App';
import { useUser } from '../services/userContext';
import type { LibraryIngredient } from '../types';
import type { TranslationKey } from '../services/i18n';
import { ITEM_LANGS, displayName, displayText, textFieldsFor } from '../services/itemI18n';
import { TYPE_LABEL, type LibraryItemType } from '../services/libraryTypes';
import { itemFacts } from './libraryFacts';
import LibraryItemForm from './LibraryItemForm';
import TranslationsEditor from './TranslationsEditor';

interface Props {
  submission: LibraryIngredient;
  /** A public item of the same type that goes by the same name, if any */
  existing?: LibraryIngredient;
  onClose: () => void;
  /** Each resolves with an error message, or null when done */
  onApprove: (item: LibraryIngredient) => Promise<string | null>;
  onMerge: (submission: LibraryIngredient, into: LibraryIngredient, note: string) => Promise<string | null>;
  onReject: (submission: LibraryIngredient, note: string) => Promise<string | null>;
}

interface Row { label: string; mine: string; theirs?: string }

/**
 * A submission to the public library, for the app admin: its data next to the public item
 * with the same name, edited if needed, then approved, merged into that item or rejected
 * with a reason the brewery sees.
 */
const SubmissionPanel: React.FC<Props> = ({ submission, existing, onClose, onApprove, onMerge, onReject }) => {
  const { t, lang } = useTranslation();
  const { preferences } = useUser();
  const [form, setForm] = useState<LibraryIngredient | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setForm(null); setNote(''); setError(''); }, [submission.id]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !form) onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [form, onClose]);

  const item = form ?? submission;
  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    const message = await action();
    setBusy(false);
    setError(message ?? '');
  };

  // The comparison: names, the type's values and descriptions, side by side
  const names = (i: LibraryIngredient) => ITEM_LANGS.map(l => i.names?.[l]?.trim()).filter(Boolean).join(' · ');
  const facts = (i: LibraryIngredient) => new Map(itemFacts(i, t, lang, preferences).map(f => [f.label, f.value]));
  const mine = facts(item), theirs = existing ? facts(existing) : new Map<TranslationKey, string>();
  const rows: Row[] = [
    { label: t('name_label'), mine: item.name, theirs: existing?.name },
    { label: t('tr_title'), mine: item.name_kind === 'product' ? t('tr_product_short') : names(item), theirs: existing ? (existing.name_kind === 'product' ? t('tr_product_short') : names(existing)) : undefined },
    { label: t('lib_other_names'), mine: (item.aliases ?? []).join(', '), theirs: existing ? (existing.aliases ?? []).join(', ') : undefined },
    ...[...new Set([...mine.keys(), ...theirs.keys()])].map(k => ({ label: t(k), mine: mine.get(k) ?? '', theirs: existing ? theirs.get(k) ?? '' : undefined })),
    ...textFieldsFor(item.type).map(f => ({ label: t(`tr_field_${f}`), mine: displayText(item, f, lang) ?? '', theirs: existing ? displayText(existing, f, lang) ?? '' : undefined })),
  ].filter(r => r.mine || r.theirs);

  const btn = 'px-3 py-2 rounded-[var(--radius-sm)] text-xs font-bold border transition-all disabled:opacity-50';
  const cell = 'px-3 py-2 border-b border-[var(--color-border)] text-xs align-top break-words';

  return (
    <aside aria-labelledby="sub-panel-title"
      className="fixed inset-0 z-[250] lg:z-auto lg:static flex flex-col bg-[var(--color-bg)] lg:rounded-[var(--radius)] lg:border lg:border-[var(--color-border)] lg:shadow-[var(--shadow)] lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] animate-in fade-in duration-200">
      <div className="p-5 border-b border-[var(--color-border)] flex items-start justify-between gap-3 pt-[max(1.25rem,env(safe-area-inset-top))] lg:pt-5">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-accent-dark)]">{t('lib_submitted')} · {t(TYPE_LABEL[item.type as LibraryItemType] ?? 'public_library')}</p>
          <h3 id="sub-panel-title" className="text-2xl font-black text-[var(--color-text)] font-[var(--font-display)] leading-tight break-words">{displayName(item, lang) || '…'}</h3>
        </div>
        <button type="button" onClick={onClose} aria-label={t('close_btn')} title={t('close_btn')}
          className="w-9 h-9 shrink-0 rounded-full bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] flex items-center justify-center">
          <i className="fas fa-times" aria-hidden="true"></i>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {existing && !form && (
          <p className="text-xs p-3 rounded-[var(--radius-sm)] bg-[var(--color-accent-light)] text-[var(--color-text)]">
            {t('lib_review_duplicate').replaceAll('{name}', displayName(existing, lang))}
          </p>
        )}
        {form ? (
          <div className="space-y-4">
            <LibraryItemForm idPrefix={`sub-edit-${submission.id}`} form={form} onChange={patch => setForm(f => (f ? { ...f, ...patch } : f))} />
            <TranslationsEditor idPrefix={`sub-tr-${submission.id}`} item={form} onChange={patch => setForm(f => (f ? { ...f, ...patch } : f))} />
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--color-border)]">
            <table className="w-full table-fixed">
              <thead>
                <tr className="bg-[var(--color-bg-subtle)] text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">
                  <th scope="col" className={`${cell} text-left w-[28%]`}><span className="sr-only">{t('lib_review_field')}</span></th>
                  <th scope="col" className={`${cell} text-left`}>{t('lib_review_submission')}</th>
                  {existing && <th scope="col" className={`${cell} text-left`}>{t('lib_review_public')}</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const differs = !!existing && r.mine !== r.theirs;
                  return (
                    <tr key={r.label}>
                      <th scope="row" className={`${cell} text-left font-bold text-[var(--color-text-muted)]`}>{r.label}</th>
                      <td className={`${cell} font-bold text-[var(--color-text)] ${differs ? 'bg-[var(--color-accent-light)]' : ''}`}>{r.mine || '–'}</td>
                      {existing && <td className={`${cell} text-[var(--color-text)]`}>{r.theirs || '–'}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!form && (
          <div>
            <label htmlFor={`sub-note-${submission.id}`} className="block text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)] mb-1">{t('lib_review_note')}</label>
            <textarea id={`sub-note-${submission.id}`} name="review_note" maxLength={500} rows={2} value={note} onChange={e => setNote(e.target.value)}
              placeholder={t('lib_review_note_hint')}
              className="w-full p-2 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] text-sm text-[var(--color-text)]" />
          </div>
        )}
        {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}
      </div>

      <div className="p-4 border-t border-[var(--color-border)] flex flex-wrap items-center gap-2 pb-[max(1rem,env(safe-area-inset-bottom))] lg:pb-4">
        {form ? (
          <>
            <span className="flex-1" />
            <button type="button" disabled={busy} onClick={() => { setForm(null); setError(''); }} className={`${btn} border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-bg-hover)]`}>{t('cancel_btn')}</button>
            <button type="button" disabled={busy || !form.name?.trim()} onClick={() => run(() => onApprove({ ...form, name: form.name.trim() }))} className={`${btn} border-green-600 bg-green-600 text-white hover:bg-green-700`}>
              <i className="fas fa-check mr-1.5" aria-hidden="true"></i>{t('lib_review_save_approve')}
            </button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => run(() => onReject(submission, note.trim()))} className={`${btn} border-[var(--color-border)] text-red-600 hover:bg-red-50`}>{t('reject_btn')}</button>
            <span className="flex-1" />
            <button type="button" disabled={busy} onClick={() => setForm({ ...submission })} className={`${btn} border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]`}>
              <i className="fas fa-pen mr-1.5" aria-hidden="true"></i>{t('edit_btn')}
            </button>
            {existing && (
              <button type="button" disabled={busy} onClick={() => run(() => onMerge(submission, existing, note.trim()))} title={t('lib_review_merge_hint')}
                className={`${btn} border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-bg-hover)]`}>
                <i className="fas fa-code-merge mr-1.5" aria-hidden="true"></i>{t('lib_review_merge').replace('{name}', displayName(existing, lang))}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => run(() => onApprove(submission))} className={`${btn} border-green-600 bg-green-600 text-white hover:bg-green-700`}>
              <i className="fas fa-check mr-1.5" aria-hidden="true"></i>{existing ? t('lib_review_approve_new') : t('approve_btn')}
            </button>
          </>
        )}
      </div>
    </aside>
  );
};

export default SubmissionPanel;
