import React, { useEffect, useState } from 'react';
import { useTranslation } from '../App';
import { photoService } from '../services/photoService';
import { formatBytes } from '../services/photos';
import { PhotoKind } from '../types';

const KINDS: { kind: PhotoKind; colour: string }[] = [
  { kind: 'tasting', colour: 'var(--color-accent)' },
  { kind: 'label', colour: 'var(--color-blue)' },
  { kind: 'ingredient', colour: 'var(--color-green)' },
];

/** How many photos the brewery has, against its limit (Settings → Brewery) */
const PhotoUsage: React.FC<{ breweryId: string }> = ({ breweryId }) => {
  const { t, lang } = useTranslation();
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof photoService.usage>>>(null);
  useEffect(() => {
    let live = true;
    photoService.usage(breweryId).then(u => { if (live) setUsage(u); });
    return () => { live = false; };
  }, [breweryId]);
  if (!usage) return null;
  const pct = (n: number) => `${usage.limit ? Math.min(100, (n / usage.limit) * 100) : 0}%`;
  return (
    <div className="space-y-2 pt-4 border-t border-stone-100" data-testid="photo-usage">
      <div className="flex flex-wrap justify-between items-baseline gap-2">
        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{t('photos_usage_title')}</p>
        <p className="text-sm font-bold text-stone-700">
          {t('photos_usage').replace('{n}', String(usage.count)).replace('{limit}', String(usage.limit)).replace('{size}', formatBytes(usage.bytes, lang))}
        </p>
      </div>
      <div className="h-3 rounded-full bg-stone-100 overflow-hidden flex" role="img"
        aria-label={t('photos_usage').replace('{n}', String(usage.count)).replace('{limit}', String(usage.limit)).replace('{size}', formatBytes(usage.bytes, lang))}>
        {KINDS.map(k => <span key={k.kind} className="h-full" style={{ width: pct(usage.byKind[k.kind]), background: k.colour }} />)}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
        {KINDS.map(k => (
          <li key={k.kind} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: k.colour }} aria-hidden="true" />
            {t(`photos_kind_${k.kind}` as 'photos_kind_tasting')} {usage.byKind[k.kind]}
          </li>
        ))}
      </ul>
      <p className="text-xs text-stone-500">{t('photos_usage_help')}</p>
    </div>
  );
};

export default PhotoUsage;
