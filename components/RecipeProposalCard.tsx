import React from 'react';
import type { LibraryIngredient, Recipe } from '../types';
import { useTranslation } from '../App';
import { useUser } from '../services/userContext';
import { calculateRecipeStats, formatBrewNumber, formatGravity, formatStockAmount } from '../services/calculations';
import { localName } from '../services/itemI18n';
import { hasChanges, type AppliedProposal, type ChangeRow, type Verdict } from '../services/recipeChanges';

type Stats = ReturnType<typeof calculateRecipeStats>;

export interface OpenProposal {
  /** The recipe the proposal was asked for */
  base: Recipe;
  applied: AppliedProposal;
  verdict: Verdict;
  explanation: string;
  before: Stats;
  after: Stats;
}

interface RecipeProposalCardProps {
  proposal: OpenProposal;
  /** The recipe changed after asking: the proposal no longer fits */
  outdated: boolean;
  library: LibraryIngredient[];
  onAccept: () => void;
  onDiscard: () => void;
}

const VERDICT: Record<Verdict, { icon: string; look: string }> = {
  good: { icon: 'fa-check', look: 'bg-green-50 text-green-800' },
  possible: { icon: 'fa-scale-balanced', look: 'bg-amber-100 text-amber-900' },
  not_advised: { icon: 'fa-triangle-exclamation', look: 'bg-red-50 text-red-800' },
};
const KIND = { fermentable: 'fl_kind_malt', hop: 'fl_kind_hop', culture: 'fl_kind_yeast', misc: 'ai_adapt_extra' } as const;
const UNIT: Record<string, string> = { kilograms: 'kg', pounds: 'lb', grams: 'g', ounces: 'oz', ml: 'ml' };

/** What the AI proposes: its verdict, the values before and after, and every change with its reason. */
const RecipeProposalCard: React.FC<RecipeProposalCardProps> = ({ proposal, outdated, library, onAccept, onDiscard }) => {
  const { t, lang } = useTranslation();
  const { preferences } = useUser();
  const { applied, before, after } = proposal;
  const changes = hasChanges(applied);
  const verdict = VERDICT[proposal.verdict] ?? VERDICT.possible;
  const gravity = (v: number) => formatGravity(v, lang, preferences.gravityUnit === 'plato' ? 'plato' : 'sg');
  const temp = (c: number) => preferences.units === 'imperial' ? `${Math.round(c * 9 / 5 + 32)} °F` : `${formatBrewNumber(c, 'temp', lang)} °C`;

  const stats: [string, string, string][] = [
    [t('est_abv'), `${formatBrewNumber(before.abv, 'abv', lang)}%`, `${formatBrewNumber(after.abv, 'abv', lang)}%`],
    [t('est_ibu'), String(before.ibu), String(after.ibu)],
    [`${t('color')} (${preferences.colorScale.toUpperCase()})`, formatBrewNumber(before.color, 'color', lang, preferences), formatBrewNumber(after.color, 'color', lang, preferences)],
    [t('est_og'), gravity(before.og), gravity(after.og)],
  ];

  /** "Boil, 10 min" */
  const moment = (kind: ChangeRow['kind'], i: ChangeRow['before']): string => {
    const { use, time } = (i ?? {}) as { use?: string; time?: { unit?: string; value: number } };
    if (!use || (kind !== 'hop' && kind !== 'misc')) return '';
    const days = kind === 'hop' ? use === 'dry_hop' : time?.unit === 'days';
    const where = t(`${kind === 'hop' ? 'hop' : 'misc'}_use_${use.toLowerCase()}` as Parameters<typeof t>[0]);
    return time ? `${where}, ${time.value} ${days ? t('days_short') : 'min'}` : where;
  };
  const amount = (row: ChangeRow, i: NonNullable<ChangeRow['before']>): string => {
    const a = i.amount as { unit?: string; value: number } | undefined;
    const text = a?.value ? ` ${formatStockAmount(a.value, a.unit, lang)} ${UNIT[a.unit ?? ''] ?? t('misc_items')}` : '';
    return `${localName(i, library, lang, row.kind)}${text}`;
  };

  const line = (key: string, title: string, from: string | undefined, to: string | undefined, reason?: string) => (
    <li key={key} className="p-4 bg-stone-50 rounded-2xl border border-stone-200">
      <p className="text-xs font-bold text-stone-600">{title}</p>
      <p className="my-1.5 flex flex-wrap items-center gap-2 text-base">
        {from ? <del className="px-2.5 py-1 rounded-lg bg-red-50 text-red-800"><span className="sr-only">{t('ai_adapt_before')}: </span>{from}</del>
          : <span className="text-sm font-bold text-green-800">{t('ai_adapt_new')}</span>}
        <i className="fas fa-arrow-right text-xs text-stone-500" aria-hidden="true"></i>
        {to ? <ins className="px-2.5 py-1 rounded-lg bg-green-50 text-green-900 font-bold no-underline"><span className="sr-only">{t('ai_adapt_after')}: </span>{to}</ins>
          : <span className="text-sm font-bold text-red-800">{t('ai_adapt_removed')}</span>}
      </p>
      {reason && <p className="text-sm text-stone-600 whitespace-pre-line">{reason}</p>}
    </li>
  );
  const rows = applied.rows.map((row, i) => {
    const was = moment(row.kind, row.before);
    const is = moment(row.kind, row.after);
    const moved = !!row.before && !!row.after && was !== is;
    const text = (ing: ChangeRow['before'], when: string) => ing && `${amount(row, ing)}${moved ? ` (${when})` : ''}`;
    return line(`i${i}`, [t(KIND[row.kind]), moved ? '' : was || is].filter(Boolean).join(': '), text(row.before, was), text(row.after, is), row.reason);
  });
  if (applied.boilTime) rows.push(line('boil', t('boil_time'), `${applied.boilTime.from} min`, `${applied.boilTime.to} min`));
  if (applied.mashTemp) rows.push(line('mash', t('ai_adapt_mash'), temp(applied.mashTemp.from), temp(applied.mashTemp.to)));

  return (
    <section aria-labelledby="ai_proposal_title" className="bg-white p-5 md:p-8 rounded-3xl border-2 border-amber-500 shadow-sm space-y-5">
      <div role="status" className="flex flex-wrap items-center gap-3">
        <h3 id="ai_proposal_title" className="text-xl font-black text-stone-900">{t('ai_adapt_proposal')}</h3>
        <span className={`px-3 py-1 rounded-full text-sm font-bold ${verdict.look}`}>
          <i className={`fas ${verdict.icon} mr-1.5`} aria-hidden="true"></i>{t(`ai_adapt_${proposal.verdict in VERDICT ? proposal.verdict : 'possible'}` as const)}
        </span>
      </div>
      <p className="text-base text-stone-800 whitespace-pre-line">{proposal.explanation}</p>

      {changes ? <>
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {stats.map(([label, from, to]) => (
            <div key={label} className="bg-stone-900 text-white rounded-2xl px-4 py-3">
              <dt className="text-xs font-bold text-stone-300">{label}</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-x-2 font-black">
                <span className="text-stone-400"><span className="sr-only">{t('ai_adapt_before')} </span>{from}</span>
                <i className="fas fa-arrow-right text-[10px]" aria-hidden="true"></i>
                <span className="text-lg"><span className="sr-only">{t('ai_adapt_after')} </span>{to}</span>
              </dd>
            </div>
          ))}
        </dl>
        <div>
          <h4 className="mb-3 text-sm font-black text-stone-900">{t('ai_adapt_changes').replace('{n}', String(rows.length + (applied.notesChanged ? 1 : 0)))}</h4>
          <ul className="space-y-2.5">
            {rows}
            {applied.notesChanged && (
              <li className="p-4 bg-stone-50 rounded-2xl border border-stone-200">
                <p className="text-xs font-bold text-stone-600">{t('ai_adapt_notes')}</p>
                <p className="mt-1.5 text-sm text-stone-800 whitespace-pre-line">{applied.recipe.notes}</p>
              </li>
            )}
          </ul>
        </div>
      </> : <p className="text-sm font-bold text-stone-600">{t('ai_adapt_none')}</p>}

      {outdated && changes && <p role="status" className="text-sm font-bold text-amber-900"><i className="fas fa-triangle-exclamation mr-2" aria-hidden="true"></i>{t('ai_adapt_outdated')}</p>}
      <div className="flex flex-wrap gap-3">
        {changes && (
          <button type="button" onClick={onAccept} disabled={outdated} className="flex-1 md:flex-none whitespace-nowrap px-4 md:px-6 py-3.5 rounded-2xl bg-stone-900 text-white font-black hover:bg-black disabled:opacity-50 disabled:cursor-not-allowed">
            <i className="fas fa-check mr-2" aria-hidden="true"></i>{t('ai_adapt_accept')}
          </button>
        )}
        <button type="button" onClick={onDiscard} className="flex-1 md:flex-none whitespace-nowrap px-4 md:px-6 py-3.5 rounded-2xl bg-white border border-stone-300 text-stone-900 font-bold hover:bg-stone-50">
          <i className="fas fa-xmark mr-2" aria-hidden="true"></i>{t(changes ? 'tra_discard' : 'ai_adapt_close')}
        </button>
      </div>
      {changes && <p className="text-sm text-stone-600">{t('ai_adapt_after_hint')}</p>}
    </section>
  );
};

export default RecipeProposalCard;
