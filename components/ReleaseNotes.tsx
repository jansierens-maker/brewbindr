import React from 'react';
import type { Release } from '../data/releases';
import type { Language } from '../services/i18n';
import { formatReleaseDate } from '../services/whatsNew';

interface Props {
  releases: Release[];
  lang: Language;
  /** Prefix for heading ids (the pop-up and the Help page can be on screen together) */
  idPrefix: string;
}

/** The items of one or more releases, newest first (pop-up and Help) */
const ReleaseNotes: React.FC<Props> = ({ releases, lang, idPrefix }) => (
  <div className="space-y-6">
    {releases.map(r => (
      <section key={r.id} aria-labelledby={`${idPrefix}_${r.id}`} className="space-y-3">
        <h4 id={`${idPrefix}_${r.id}`} className="text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)]">
          {formatReleaseDate(r.date, lang)}
        </h4>
        <ul className="space-y-3">
          {r.items.map(item => (
            <li key={item.icon + item.title.en} className="flex gap-3">
              <span aria-hidden="true" className="flex-shrink-0 w-9 h-9 rounded-full bg-[var(--color-accent-light)] text-[var(--color-accent)] flex items-center justify-center">
                <i className={`fas ${item.icon}`}></i>
              </span>
              <div>
                <p className="text-sm font-black text-[var(--color-text)]">{item.title[lang] || item.title.en}</p>
                <p className="text-sm text-[var(--color-text-muted)]">{item.body[lang] || item.body.en}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    ))}
  </div>
);

export default ReleaseNotes;
