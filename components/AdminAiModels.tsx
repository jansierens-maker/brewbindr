import React, { useEffect, useState } from 'react';
import { useTranslation } from '../App';
import { AI_FUNCTIONS, AI_MODELS, DEFAULT_MODELS, findModel, type AiFunction, type ModelChoice } from '../api/_lib/aiModels';
import { aiModelService, monthCost, sameChoice, type ModelSettings, type ModelTest, type ModelUsage } from '../services/aiModelService';
import { AI_ENDPOINT_LABEL, brusselsToday, dayBefore } from '../services/aiUsage';

const field = 'w-full p-2 rounded-xl border border-stone-200 bg-white text-sm font-bold text-stone-900';
const labelClass = 'block text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1';

/** App admin (Beheer): the AI model and fallback per function, a test call, and the estimated cost */
const AdminAiModels: React.FC = () => {
  const { t, lang } = useTranslation();
  const [stored, setStored] = useState<ModelSettings | null>(null);
  const [draft, setDraft] = useState<ModelSettings | null>(null);
  const [usage, setUsage] = useState<ModelUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<'ai_models_saved' | 'ai_models_save_failed' | null>(null);
  const [tests, setTests] = useState<Partial<Record<AiFunction, ModelTest | 'busy'>>>({});

  useEffect(() => {
    Promise.all([aiModelService.load(), aiModelService.usage()]).then(([settings, used]) => {
      setStored(settings);
      setDraft(settings);
      setUsage(used);
      setLoading(false);
    });
  }, []);

  const change = (fn: AiFunction, choice: ModelChoice) => {
    setMessage(null);
    setTests(prev => ({ ...prev, [fn]: undefined }));
    setDraft(prev => prev && { ...prev, [fn]: choice });
  };
  const changed = stored && draft ? AI_FUNCTIONS.filter(fn => !sameChoice(stored[fn], draft[fn])) : [];

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    const ok = await aiModelService.save(draft, changed);
    if (ok) setStored(draft);
    setMessage(ok ? 'ai_models_saved' : 'ai_models_save_failed');
    setSaving(false);
  };

  const test = async (fn: AiFunction, model: string) => {
    setTests(prev => ({ ...prev, [fn]: 'busy' }));
    const result = await aiModelService.test(fn, model);
    setTests(prev => ({ ...prev, [fn]: result }));
  };

  const number = (n: number, digits: number) => n.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const today = brusselsToday();
  const thisMonth = monthCost(usage, today.slice(0, 7));
  const lastMonth = monthCost(usage, dayBefore(`${today.slice(0, 7)}-01`, 1).slice(0, 7));

  return (
    <div className="bg-white p-8 rounded-3xl border border-stone-200 shadow-sm space-y-6" data-testid="admin-ai-models">
      <div className="flex items-center gap-3">
        <div className="bg-indigo-100 p-3 rounded-2xl text-indigo-600">
          <i className="fas fa-sliders text-2xl" aria-hidden="true"></i>
        </div>
        <h3 className="text-2xl font-black text-stone-900">{t('ai_models_title')}</h3>
      </div>
      <p className="text-sm text-stone-500">{t('ai_models_desc')}</p>

      {!loading && !draft && <p className="text-sm text-stone-500">{t('ai_models_unavailable')}</p>}

      {draft && (
        <>
          <ul className="space-y-3">
            {AI_FUNCTIONS.map(fn => {
              const choice = draft[fn];
              const model = findModel(choice.model);
              const result = tests[fn];
              const cost = thisMonth.perFunction[fn];
              return (
                <li key={fn} className="p-4 rounded-2xl border border-stone-100 bg-stone-50 space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <h4 className="font-black text-stone-900">{t(AI_ENDPOINT_LABEL[fn] as 'ai_fn_read_lot')}</h4>
                    {model && (
                      <span className="text-xs text-stone-500 tabular-nums">
                        {t('ai_models_price').replace('{in}', number(model.inputPrice, 2)).replace('{out}', number(model.outputPrice, 2))}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 sm:items-end">
                    <div>
                      <label htmlFor={`aim_model_${fn}`} className={labelClass}>{t('ai_models_model')}</label>
                      <select id={`aim_model_${fn}`} name={`aim_model_${fn}`} className={field} value={choice.model}
                        onChange={e => change(fn, { model: e.target.value, ...(choice.fallback && choice.fallback !== e.target.value ? { fallback: choice.fallback } : {}) })}>
                        {AI_MODELS.map(m => (
                          <option key={m.id} value={m.id}>{m.name}{m.id === DEFAULT_MODELS[fn].model ? ` (${t('ai_models_default')})` : ''}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`aim_fallback_${fn}`} className={labelClass}>{t('ai_models_fallback')}</label>
                      <select id={`aim_fallback_${fn}`} name={`aim_fallback_${fn}`} className={field} value={choice.fallback ?? ''}
                        onChange={e => change(fn, { model: choice.model, ...(e.target.value ? { fallback: e.target.value } : {}) })}>
                        <option value="">{t('ai_models_no_fallback')}</option>
                        {AI_MODELS.filter(m => m.id !== choice.model).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                    </div>
                    <button type="button" onClick={() => test(fn, choice.model)} disabled={result === 'busy'}
                      aria-label={`${t('ai_models_test')}: ${t(AI_ENDPOINT_LABEL[fn] as 'ai_fn_read_lot')}`}
                      className="px-4 py-2 rounded-xl border border-stone-200 bg-white font-bold text-sm text-stone-700 hover:bg-stone-100 disabled:opacity-50">
                      {result === 'busy' && <i className="fas fa-spinner fa-spin mr-2" aria-hidden="true"></i>}{t('ai_models_test')}
                    </button>
                  </div>
                  <div role="status" className="text-xs">
                    {result && result !== 'busy' && (result.ok
                      ? <p className="font-bold text-green-700">{t('ai_models_test_ok').replace('{s}', number((result.durationMs ?? 0) / 1000, 1))}</p>
                      : result.timedOut
                        ? <p className="font-bold text-amber-700">{t('ai_models_test_timeout').replace('{s}', number((result.durationMs ?? 0) / 1000, 0))}</p>
                        : <p className="font-bold text-red-600 break-words">{t('ai_models_test_failed')}{result.error ? `: ${result.error}` : ''}</p>)}
                  </div>
                  {cost !== undefined && <p className="text-xs text-stone-500 tabular-nums">{t('ai_models_cost_month').replace('{usd}', number(cost, 2))}</p>}
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={save} disabled={!changed.length || saving}
              className="px-6 py-3 bg-stone-900 text-white rounded-xl font-bold text-sm hover:opacity-90 disabled:opacity-40">
              {t('ai_models_save')}
            </button>
            <span role="status" className={`text-sm font-bold ${message === 'ai_models_save_failed' ? 'text-red-600' : 'text-green-700'}`}>
              {message && t(message)}
            </span>
          </div>

          <div className="space-y-1 text-sm text-stone-700">
            <h4 className="font-black text-stone-900">{t('ai_models_cost_title')}</h4>
            <p className="tabular-nums">{t('ai_models_cost_this').replace('{usd}', number(thisMonth.total, 2)).replace('{n}', String(thisMonth.calls))}</p>
            <p className="tabular-nums">{t('ai_models_cost_last').replace('{usd}', number(lastMonth.total, 2)).replace('{n}', String(lastMonth.calls))}</p>
          </div>
        </>
      )}
      <p className="text-xs text-stone-500">{t('ai_models_help')}</p>
    </div>
  );
};

export default AdminAiModels;
