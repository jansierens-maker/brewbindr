import React, { useEffect, useMemo } from 'react';
import { useTranslation } from '../App';
import { RELEASES } from '../data/releases';
import { releasesToShow } from '../services/whatsNew';
import ReleaseNotes from './ReleaseNotes';

interface Props {
  lastSeen: string | undefined;
  /** When the account was made (ISO); older releases are not news for this user */
  accountCreatedAt?: string;
  /** Called when the user closes the pop-up, or right away when there is nothing to show */
  onDone: () => void;
  onShowAll: () => void;
}

/** "What's new": shown once per release to signed-in users, all missed releases newest first */
const WhatsNewDialog: React.FC<Props> = ({ lastSeen, accountCreatedAt, onDone, onShowAll }) => {
  const { t, lang } = useTranslation();
  const releases = useMemo(() => releasesToShow(RELEASES, lastSeen, accountCreatedAt), [lastSeen, accountCreatedAt]);

  useEffect(() => {
    if (releases.length === 0) onDone();
  }, [releases.length, onDone]);

  if (releases.length === 0) return null;

  return (
    <div className="fixed inset-0 z-[350] bg-black/40 flex items-center justify-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) onDone(); }}
      onKeyDown={e => { if (e.key === 'Escape') onDone(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="whats_new_title"
        className="w-full max-w-md max-h-[85vh] flex flex-col bg-[var(--color-bg)] rounded-[var(--radius)] shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-6 pb-3">
          <div>
            <h3 id="whats_new_title" className="text-lg font-black text-[var(--color-text)]">
              <i className="fas fa-gift text-[var(--color-accent)] mr-2" aria-hidden="true"></i>{t('whats_new_title')}
            </h3>
            <p className="text-sm text-[var(--color-text-muted)] mt-1">{t('whats_new_intro')}</p>
          </div>
          <button type="button" onClick={onDone} aria-label={t('close_btn')} title={t('close_btn')}
            className="w-8 h-8 flex-shrink-0 rounded-full text-[var(--color-text-muted)] hover:bg-[var(--color-bg-hover)]">
            <i className="fas fa-xmark" aria-hidden="true"></i>
          </button>
        </div>
        <div className="px-6 overflow-y-auto">
          <ReleaseNotes releases={releases} lang={lang} idPrefix="whats_new" />
        </div>
        <div className="flex flex-wrap justify-end gap-2 p-6 pt-4">
          <button type="button" onClick={() => { onDone(); onShowAll(); }}
            className="px-4 py-2 text-xs font-black uppercase tracking-widest text-[var(--color-text-muted)]">{t('whats_new_show_all')}</button>
          <button type="button" onClick={onDone} autoFocus
            className="px-4 py-2 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-white text-xs font-black uppercase tracking-widest">{t('whats_new_ok')}</button>
        </div>
      </div>
    </div>
  );
};

export default WhatsNewDialog;
