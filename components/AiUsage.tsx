import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from '../App';
import {
  AI_ENDPOINTS, AI_ENDPOINT_COLOUR, AI_ENDPOINT_LABEL, aiUsageService, brusselsToday, endpointTotals, MyAiUsage, usageDays,
} from '../services/aiUsage';

const DAYS = 30;

/** The signed-in user's AI use: today against the daily limit, and the last 30 days per function (Settings → Account) */
const AiUsage: React.FC = () => {
  const { t } = useTranslation();
  const [usage, setUsage] = useState<MyAiUsage | null>(null);
  useEffect(() => {
    let live = true;
    aiUsageService.mine(DAYS).then(u => { if (live) setUsage(u); });
    return () => { live = false; };
  }, []);
  const days = useMemo(() => (usage ? usageDays(usage, brusselsToday(), DAYS) : []), [usage]);
  if (!usage) return null;

  const totals = endpointTotals(days);
  const failed = days.reduce((n, d) => n + d.failed, 0);
  const counted = days.reduce((n, d) => n + d.count, 0);
  const max = Math.max(1, ...days.map(d => Math.max(d.count, Object.values(d.byEndpoint).reduce((a, b) => a + (b ?? 0), 0))));
  const todayLabel = t('ai_usage_today').replace('{n}', String(usage.used_today)).replace('{limit}', String(usage.limit));
  const pct = Math.min(100, (usage.used_today / Math.max(1, usage.limit)) * 100);

  return (
    <div className="space-y-3 pt-4 border-t border-stone-100" data-testid="ai-usage">
      <div className="flex flex-wrap justify-between items-baseline gap-2">
        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{t('ai_usage_title')}</p>
        <p className="text-sm font-bold text-stone-700">{todayLabel}</p>
      </div>
      <div className="h-3 rounded-full bg-stone-100 overflow-hidden" role="img" aria-label={todayLabel}>
        <span className="block h-full" style={{ width: `${pct}%`, background: pct >= 100 ? '#dc2626' : 'var(--color-accent)' }} />
      </div>

      <p className="text-xs font-bold text-stone-500 pt-2">{t('ai_usage_period').replace('{n}', String(counted)).replace('{days}', String(DAYS))}</p>
      <div className="flex items-end gap-[2px] h-20" role="img"
        aria-label={t('ai_usage_period').replace('{n}', String(counted)).replace('{days}', String(DAYS))}>
        {days.map(d => {
          const split = Object.values(d.byEndpoint).reduce((a, b) => a + (b ?? 0), 0);
          const rest = Math.max(0, d.count - split);
          return (
            <div key={d.day} className="flex-1 h-full flex flex-col justify-end" title={`${d.day}: ${d.count}${d.failed ? ` (+${d.failed} ${t('ai_usage_failed_short')})` : ''}`}>
              {rest > 0 && <span className="block w-full bg-stone-300" style={{ height: `${(rest / max) * 100}%` }} />}
              {AI_ENDPOINTS.map(e => d.byEndpoint[e]
                ? <span key={e} className="block w-full" style={{ height: `${((d.byEndpoint[e] ?? 0) / max) * 100}%`, background: AI_ENDPOINT_COLOUR[e] }} />
                : null)}
              {d.count === 0 && split === 0 && <span className="block w-full h-px bg-stone-200" />}
            </div>
          );
        })}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
        {AI_ENDPOINTS.filter(e => totals[e]).map(e => (
          <li key={e} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: AI_ENDPOINT_COLOUR[e] }} aria-hidden="true" />
            {t(AI_ENDPOINT_LABEL[e] as 'ai_fn_generate_recipe')} {totals[e]}
          </li>
        ))}
        {failed > 0 && <li className="text-red-600 font-bold">{t('ai_usage_failed').replace('{n}', String(failed))}</li>}
      </ul>
      <p className="text-xs text-stone-500">{t('ai_usage_help')}</p>
    </div>
  );
};

export default AiUsage;
