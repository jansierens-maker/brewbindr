import React, { useEffect, useState } from 'react';
import { useTranslation } from '../App';
import { AI_ENDPOINTS, AI_ENDPOINT_LABEL, aiUsageService, AiProblem, AiUserUsage } from '../services/aiUsage';

const DAYS = 30;
const PROBLEM_DAYS = 14;

/** App admin (Beheer): AI use per user over 30 days, and what went wrong over 14 days */
const AdminAiUsage: React.FC = () => {
  const { t, lang } = useTranslation();
  const [users, setUsers] = useState<AiUserUsage[] | null>(null);
  const [problems, setProblems] = useState<AiProblem[] | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [u, p] = await Promise.all([aiUsageService.perUser(DAYS), aiUsageService.problems(PROBLEM_DAYS)]);
    setUsers(u);
    setProblems(p);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const who = (r: { display_name: string | null; email: string | null }) => r.display_name || r.email || t('unknown_user');
  const fn = (e: string) => t((AI_ENDPOINT_LABEL[e as keyof typeof AI_ENDPOINT_LABEL] ?? 'ai_fn_generate_recipe') as 'ai_fn_generate_recipe');
  const when = (iso: string) => new Date(iso).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const secs = (ms: number | null) => (ms === null ? '' : `${(ms / 1000).toFixed(1)} s`);

  return (
    <div className="bg-white p-8 rounded-3xl border border-stone-200 shadow-sm space-y-8" data-testid="admin-ai-usage">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-100 p-3 rounded-2xl text-indigo-600">
            <i className="fas fa-robot text-2xl" aria-hidden="true"></i>
          </div>
          <h3 className="text-2xl font-black text-stone-900">{t('ai_admin_title')}</h3>
        </div>
        <button type="button" onClick={load} disabled={loading} title={t('ai_admin_refresh')} aria-label={t('ai_admin_refresh')}
          className="px-3 py-2 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-50">
          <i className={`fas fa-rotate ${loading ? 'fa-spin' : ''}`} aria-hidden="true"></i>
        </button>
      </div>

      {!loading && users === null && <p className="text-sm text-stone-500">{t('ai_admin_unavailable')}</p>}

      {users && (
        <section className="space-y-3">
          <h4 className="font-black text-stone-900">{t('ai_admin_per_user').replace('{days}', String(DAYS))}</h4>
          {users.length === 0 ? <p className="text-sm text-stone-400 italic">{t('ai_admin_none')}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-black text-stone-400 uppercase tracking-widest">
                    <th className="py-2 pr-3">{t('ai_admin_user')}</th>
                    <th className="py-2 pr-3 text-right">{t('ai_admin_today')}</th>
                    <th className="py-2 pr-3 text-right">{t('ai_admin_calls')}</th>
                    <th className="py-2 pr-3 text-right">{t('ai_admin_failed')}</th>
                    <th className="py-2">{t('ai_admin_by_function')}</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u.user_id} className="border-t border-stone-100 align-top">
                      <td className="py-2 pr-3 font-bold text-stone-900 break-all">{who(u)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{u.today}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{u.calls}</td>
                      <td className={`py-2 pr-3 text-right tabular-nums ${u.failed ? 'text-red-600 font-bold' : ''}`}>{u.failed}</td>
                      <td className="py-2 text-xs text-stone-500">
                        {AI_ENDPOINTS.filter(e => u.by_endpoint?.[e]).map(e => `${fn(e)} ${u.by_endpoint[e]}`).join(' · ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {problems && (
        <section className="space-y-3">
          <h4 className="font-black text-stone-900">{t('ai_admin_problems').replace('{days}', String(PROBLEM_DAYS))}</h4>
          {problems.length === 0 ? <p className="text-sm text-stone-400 italic">{t('ai_admin_no_problems')}</p> : (
            <ul className="space-y-2">
              {problems.map(p => (
                <li key={p.id} className="p-3 rounded-xl border border-stone-100 bg-stone-50 text-sm space-y-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${p.status === 'ok' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>
                      {t(`ai_status_${p.status}` as 'ai_status_failed')}
                    </span>
                    <span className="font-bold text-stone-900">{fn(p.endpoint)}</span>
                    <span className="text-stone-500">{when(p.created_at)}</span>
                    <span className="text-stone-500 break-all">{who(p)}</span>
                  </div>
                  <p className="text-xs text-stone-500">
                    {[p.error_kind && t(`ai_kind_${p.error_kind}` as 'ai_kind_timeout'), p.model, secs(p.duration_ms),
                      p.attempts ? t('ai_admin_attempts').replace('{n}', String(p.attempts)) : '']
                      .filter(Boolean).join(' · ')}
                  </p>
                  {p.error_message && <p className="text-xs font-mono text-stone-600 break-words">{p.error_message}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p className="text-xs text-stone-500">{t('ai_admin_help')}</p>
    </div>
  );
};

export default AdminAiUsage;
