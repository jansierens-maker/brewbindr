import type { LibraryIngredient, UserPreferences } from '../types';
import type { TranslationKey } from '../services/i18n';
import { formatBrewNumber, srmToEbc } from '../services/calculations';
import { mashMinutes, stepTemp, stepTime } from '../services/libraryTypes';
import { waterKind } from '../services/waterProfiles';

export interface Fact { label: TranslationKey; value: string }

type T = (key: TranslationKey) => string;

const n = (v: number | undefined, lang: string, type: 'default' | 'og' | 'abv' = 'default') =>
  v === undefined || v === null || isNaN(v) ? undefined : formatBrewNumber(v, type, lang);

const range = (lo: string | undefined, hi: string | undefined) =>
  lo && hi ? (lo === hi ? lo : `${lo}–${hi}`) : lo ?? hi;

const colour = (srm: number | undefined, prefs: UserPreferences) =>
  srm === undefined ? undefined : Math.round(prefs.colorScale === 'ebc' ? srmToEbc(srm) : srm);

/**
 * What an item is about, as label and value: the numbers that tell items of a type apart.
 * The list shows them on one line, the detail panel as a table.
 */
export const itemFacts = (i: LibraryIngredient, t: T, lang: string, prefs: UserPreferences): Fact[] => {
  const scale = prefs.colorScale.toUpperCase();
  const facts: (Fact | undefined)[] = (() => {
    switch (i.type) {
      case 'fermentable': return [
        i.color !== undefined ? { label: 'color', value: `${colour(i.color, prefs)} ${scale}` } : undefined,
        i.yield !== undefined ? { label: 'potential_label', value: `${n(i.yield, lang)} %` } : undefined,
      ];
      case 'hop': return [
        i.alpha !== undefined ? { label: 'alpha_label', value: `${n(i.alpha, lang)} %` } : undefined,
        i.form ? { label: 'hop_form', value: t((`hop_form_${i.form}`) as TranslationKey) || i.form } : undefined,
      ];
      case 'culture': return [
        i.attenuation !== undefined ? { label: 'atten_short', value: `${Math.round(i.attenuation)} %` } : undefined,
        i.form ? { label: 'form_label', value: t((`yeast_${i.form}`) as TranslationKey) || i.form } : undefined,
      ];
      case 'misc': return [
        i.misc_type ? { label: 'misc_type', value: t((`misc_${i.misc_type}`) as TranslationKey) } : undefined,
        i.misc_use ? { label: 'misc_use', value: t((`use_${i.misc_use}`) as TranslationKey) } : undefined,
      ];
      case 'style': {
        const og = range(n(i.og_min, lang, 'og'), n(i.og_max, lang, 'og'));
        const fg = range(n(i.fg_min, lang, 'og'), n(i.fg_max, lang, 'og'));
        const ibu = range(n(i.ibu_min, lang), n(i.ibu_max, lang));
        const col = range(colour(i.color_min, prefs)?.toString(), colour(i.color_max, prefs)?.toString());
        const abv = range(n(i.abv_min, lang), n(i.abv_max, lang));
        return [
          i.category ? { label: 'style_category', value: i.category } : undefined,
          og ? { label: 'og_label', value: og } : undefined,
          fg ? { label: 'fg_label', value: fg } : undefined,
          ibu ? { label: 'lib_ibu', value: ibu } : undefined,
          col ? { label: 'color', value: `${col} ${scale}` } : undefined,
          abv ? { label: 'abv_label', value: `${abv} %` } : undefined,
          i.style_guide ? { label: 'style_guide', value: i.style_guide } : undefined,
        ];
      }
      case 'mash_profile': {
        const steps = i.steps ?? [];
        const temps = steps.map(stepTemp).filter((v): v is number => v !== undefined).map(v => `${n(v, lang)} °C`);
        return [
          { label: 'mash_steps', value: (steps.length === 1 ? t('lib_steps_one') : t('lib_steps').replace('{n}', String(steps.length))) + (temps.length ? ` · ${temps.join(' / ')}` : '') },
          steps.some(s => stepTime(s)) ? { label: 'lib_total_time', value: `${mashMinutes(i)} min` } : undefined,
        ];
      }
      case 'equipment': return [
        i.equipment_type ? { label: 'equipment_type_label', value: t(i.equipment_type as TranslationKey) } : undefined,
        i.batch_size !== undefined ? { label: 'batch_size', value: `${n(i.batch_size, lang)} L` } : undefined,
        i.efficiency !== undefined ? { label: 'efficiency', value: `${n(i.efficiency, lang)} %` } : undefined,
        i.boil_capacity !== undefined ? { label: 'boil_capacity_label', value: `${n(i.boil_capacity, lang)} L` } : undefined,
      ];
      case 'water': return [
        { label: 'water_kind_label', value: t(waterKind(i) === 'target' ? 'water_target' : 'water_source') },
        { label: 'lib_ion_ca', value: `${n(i.calcium ?? 0, lang)}` },
        { label: 'lib_ion_so4', value: `${n(i.sulfate ?? 0, lang)}` },
        { label: 'lib_ion_cl', value: `${n(i.chloride ?? 0, lang)}` },
        { label: 'lib_ion_hco3', value: `${n(i.bicarbonate ?? 0, lang)}` },
      ];
      default: return [];
    }
  })();
  return facts.filter((f): f is Fact => !!f);
};

/** One line for the list: the values, with a short label where the number alone says too little. */
export const factLine = (facts: Fact[], t: T) =>
  facts.map(f => (/^[\d.,\s–%-]+$/.test(f.value) ? `${t(f.label)} ${f.value}` : f.value)).join(' · ');
