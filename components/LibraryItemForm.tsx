import React from 'react';
import { useTranslation } from '../App';
import type { TranslationKey } from '../services/i18n';
import type { LibraryIngredient, MashStep, Vessel } from '../types';
import { stepTemp, stepTime } from '../services/libraryTypes';

type Form = Partial<LibraryIngredient>;
type NumKey = { [K in keyof LibraryIngredient]-?: NonNullable<LibraryIngredient[K]> extends number ? K : never }[keyof LibraryIngredient];
type TextKey = 'category' | 'style_guide' | 'description' | 'notes' | 'profile' | 'examples' | 'use_for';

interface Option { value: string; label: TranslationKey }
type Field =
  | { kind: 'number'; key: NumKey; label: TranslationKey; unit?: string; step?: number; max?: number }
  | { kind: 'range'; min: NumKey; max: NumKey; label: TranslationKey; unit?: string; step?: number }
  | { kind: 'text'; key: TextKey; label: TranslationKey }
  | { kind: 'textarea'; key: TextKey; label: TranslationKey }
  | { kind: 'select'; key: 'form' | 'misc_type' | 'misc_use' | 'style_type' | 'equipment_type' | 'water_kind'; label: TranslationKey; options: Option[] }
  | { kind: 'steps' }
  | { kind: 'vessels' };

const HOP_FORMS: Option[] = [{ value: 'pellet', label: 'hop_form_pellet' }, { value: 'leaf', label: 'hop_form_leaf' }, { value: 'plug', label: 'hop_form_plug' }];
const YEAST_FORMS: Option[] = [{ value: 'dry', label: 'yeast_dry' }, { value: 'liquid', label: 'yeast_liquid' }];
const MISC_TYPES: Option[] = (['spice', 'fining', 'water_agent', 'herb', 'flavor', 'other'] as const).map(v => ({ value: v, label: `misc_${v}` as TranslationKey }));
const MISC_USES: Option[] = (['boil', 'mash', 'primary', 'secondary', 'bottling'] as const).map(v => ({ value: v, label: `use_${v}` as TranslationKey }));
const STYLE_TYPES: Option[] = (['ale', 'lager', 'wheat', 'mixed', 'mead', 'cider'] as const).map(v => ({ value: v, label: `lib_style_type_${v}` as TranslationKey }));
const EQUIPMENT_TYPES: Option[] = (['biab', 'all_in_one', 'two_vessel', 'three_vessel', 'rims', 'herms', 'custom'] as const).map(v => ({ value: v, label: v }));
const WATER_KINDS: Option[] = [{ value: 'base', label: 'water_source' }, { value: 'target', label: 'water_target' }];

/** The fields of each type, in the order of the form. Descriptions per language are in the translations tab. */
export const FORM_FIELDS: Record<string, Field[]> = {
  fermentable: [
    { kind: 'number', key: 'color', label: 'color', unit: 'SRM', step: 0.5, max: 1000 },
    { kind: 'number', key: 'yield', label: 'potential_label', unit: '%', step: 0.1, max: 100 },
    { kind: 'textarea', key: 'notes', label: 'notes' },
  ],
  hop: [
    { kind: 'number', key: 'alpha', label: 'alpha_label', unit: '%', step: 0.1, max: 30 },
    { kind: 'select', key: 'form', label: 'hop_form', options: HOP_FORMS },
    { kind: 'textarea', key: 'notes', label: 'notes' },
  ],
  culture: [
    { kind: 'number', key: 'attenuation', label: 'atten_short', unit: '%', step: 1, max: 100 },
    { kind: 'select', key: 'form', label: 'form_label', options: YEAST_FORMS },
    { kind: 'textarea', key: 'notes', label: 'notes' },
  ],
  misc: [
    { kind: 'select', key: 'misc_type', label: 'misc_type', options: MISC_TYPES },
    { kind: 'select', key: 'misc_use', label: 'misc_use', options: MISC_USES },
    { kind: 'textarea', key: 'use_for', label: 'tr_field_use_for' },
    { kind: 'textarea', key: 'notes', label: 'notes' },
  ],
  style: [
    { kind: 'text', key: 'category', label: 'style_category' },
    { kind: 'text', key: 'style_guide', label: 'style_guide' },
    { kind: 'select', key: 'style_type', label: 'lib_style_type', options: STYLE_TYPES },
    { kind: 'range', min: 'og_min', max: 'og_max', label: 'og_label', step: 0.001 },
    { kind: 'range', min: 'fg_min', max: 'fg_max', label: 'fg_label', step: 0.001 },
    { kind: 'range', min: 'ibu_min', max: 'ibu_max', label: 'lib_ibu', step: 1 },
    { kind: 'range', min: 'color_min', max: 'color_max', label: 'color', unit: 'SRM', step: 0.5 },
    { kind: 'range', min: 'abv_min', max: 'abv_max', label: 'abv_label', unit: '%', step: 0.1 },
    { kind: 'textarea', key: 'profile', label: 'tr_field_profile' },
    { kind: 'textarea', key: 'examples', label: 'tr_field_examples' },
    { kind: 'textarea', key: 'notes', label: 'notes' },
  ],
  mash_profile: [
    { kind: 'textarea', key: 'description', label: 'description_label' },
    { kind: 'steps' },
    { kind: 'textarea', key: 'notes', label: 'notes' },
  ],
  equipment: [
    { kind: 'select', key: 'equipment_type', label: 'equipment_type_label', options: EQUIPMENT_TYPES },
    { kind: 'textarea', key: 'description', label: 'description_label' },
    { kind: 'number', key: 'batch_size', label: 'batch_size', unit: 'L', step: 0.5, max: 2000 },
    { kind: 'number', key: 'efficiency', label: 'efficiency', unit: '%', step: 1, max: 100 },
    { kind: 'number', key: 'boil_time', label: 'boil_time', unit: 'min', step: 5, max: 600 },
    { kind: 'number', key: 'evap_rate', label: 'evap_rate_label', unit: 'L/h', step: 0.1, max: 100 },
    { kind: 'number', key: 'trub_chiller_loss', label: 'trub_loss_label', unit: 'L', step: 0.1, max: 500 },
    { kind: 'number', key: 'fermenter_loss', label: 'fermenter_loss_label', unit: 'L', step: 0.1, max: 500 },
    { kind: 'number', key: 'lauter_deadspace', label: 'lauter_deadspace_label', unit: 'L', step: 0.1, max: 500 },
    { kind: 'number', key: 'top_up_water', label: 'top_up_water_label', unit: 'L', step: 0.1, max: 500 },
    { kind: 'number', key: 'mash_capacity', label: 'mash_capacity_label', unit: 'L', step: 0.1, max: 2000 },
    { kind: 'number', key: 'boil_capacity', label: 'boil_capacity_label', unit: 'L', step: 0.1, max: 2000 },
    { kind: 'number', key: 'max_grain_kg', label: 'max_grain_label', unit: 'kg', step: 0.5, max: 1000 },
    { kind: 'number', key: 'grain_displacement', label: 'grain_displacement_label', unit: 'L/kg', step: 0.01, max: 10 },
    { kind: 'number', key: 'grain_absorption', label: 'grain_absorption_label', unit: 'L/kg', step: 0.01, max: 10 },
    { kind: 'number', key: 'tun_specific_heat', label: 'tun_heat_label', step: 0.01, max: 10 },
    { kind: 'vessels' },
    { kind: 'textarea', key: 'notes', label: 'notes' },
  ],
  water: [
    { kind: 'select', key: 'water_kind', label: 'water_kind_label', options: WATER_KINDS },
    { kind: 'number', key: 'calcium', label: 'lib_ion_ca', unit: 'mg/L', step: 0.1, max: 2000 },
    { kind: 'number', key: 'magnesium', label: 'lib_ion_mg', unit: 'mg/L', step: 0.1, max: 2000 },
    { kind: 'number', key: 'sodium', label: 'lib_ion_na', unit: 'mg/L', step: 0.1, max: 2000 },
    { kind: 'number', key: 'chloride', label: 'lib_ion_cl', unit: 'mg/L', step: 0.1, max: 2000 },
    { kind: 'number', key: 'sulfate', label: 'lib_ion_so4', unit: 'mg/L', step: 0.1, max: 2000 },
    { kind: 'number', key: 'bicarbonate', label: 'lib_ion_hco3', unit: 'mg/L', step: 0.1, max: 2000 },
    { kind: 'textarea', key: 'notes', label: 'notes' },
  ],
};

const inputClass = 'w-full p-2 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-sm)] text-sm font-bold text-[var(--color-text)] focus:ring-2 focus:ring-[var(--color-accent)] outline-none';
const labelClass = 'block text-[10px] font-black uppercase tracking-widest text-[var(--color-text-xmuted)] mb-1';
const smallBtn = 'text-[var(--color-text-xmuted)] hover:text-[var(--color-text)] w-7 h-7 rounded flex items-center justify-center';

const num = (v: string) => { const n = parseFloat(v.replace(',', '.')); return isNaN(n) ? undefined : n; };

interface Props {
  idPrefix: string;
  form: Form;
  onChange: (patch: Form) => void;
}

/** The edit form of a public library item: the name and the fields of its type. */
const LibraryItemForm: React.FC<Props> = ({ idPrefix, form, onChange }) => {
  const { t } = useTranslation();
  const fields = FORM_FIELDS[form.type ?? ''] ?? [];
  const id = (k: string) => `${idPrefix}-${k}`;
  const label = (key: TranslationKey, unit?: string) => `${t(key)}${unit ? ` (${unit})` : ''}`;

  const steps = (form.steps ?? []) as MashStep[];
  const setSteps = (next: MashStep[]) => onChange({ steps: next });
  const vessels = (form.vessels ?? []) as Vessel[];
  const setVessels = (next: Vessel[]) => onChange({ vessels: next });

  const renderField = (f: Field, idx: number) => {
    switch (f.kind) {
      case 'number':
        return (
          <div key={f.key}>
            <label htmlFor={id(f.key)} className={labelClass}>{label(f.label, f.unit)}</label>
            <input id={id(f.key)} name={f.key} type="number" inputMode="decimal" min={0} max={f.max} step={f.step ?? 0.1} className={inputClass}
              value={(form[f.key] as number | undefined) ?? ''} onChange={e => onChange({ [f.key]: num(e.target.value) })} />
          </div>
        );
      case 'range':
        return (
          <fieldset key={f.min} className="col-span-2 sm:col-span-1">
            <legend className={labelClass}>{label(f.label, f.unit)}</legend>
            <div className="flex items-center gap-2">
              <label htmlFor={id(f.min)} className="sr-only">{`${t(f.label)} ${t('filters_from')}`}</label>
              <input id={id(f.min)} name={f.min} type="number" inputMode="decimal" min={0} step={f.step} placeholder={t('filters_from')} className={inputClass}
                value={(form[f.min] as number | undefined) ?? ''} onChange={e => onChange({ [f.min]: num(e.target.value) })} />
              <span className="text-[var(--color-text-xmuted)]" aria-hidden="true">–</span>
              <label htmlFor={id(f.max)} className="sr-only">{`${t(f.label)} ${t('filters_to')}`}</label>
              <input id={id(f.max)} name={f.max} type="number" inputMode="decimal" min={0} step={f.step} placeholder={t('filters_to')} className={inputClass}
                value={(form[f.max] as number | undefined) ?? ''} onChange={e => onChange({ [f.max]: num(e.target.value) })} />
            </div>
          </fieldset>
        );
      case 'text':
        return (
          <div key={f.key}>
            <label htmlFor={id(f.key)} className={labelClass}>{t(f.label)}</label>
            <input id={id(f.key)} name={f.key} maxLength={100} className={inputClass} value={form[f.key] ?? ''} onChange={e => onChange({ [f.key]: e.target.value })} />
          </div>
        );
      case 'textarea':
        return (
          <div key={f.key} className="col-span-2">
            <label htmlFor={id(f.key)} className={labelClass}>{t(f.label)}</label>
            <textarea id={id(f.key)} name={f.key} maxLength={2000} rows={3} className={`${inputClass} font-medium`} value={form[f.key] ?? ''} onChange={e => onChange({ [f.key]: e.target.value })} />
          </div>
        );
      case 'select':
        return (
          <div key={f.key}>
            <label htmlFor={id(f.key)} className={labelClass}>{t(f.label)}</label>
            <select id={id(f.key)} name={f.key} className={inputClass}
              value={(f.key === 'water_kind' ? form.water_kind ?? 'base' : form[f.key]) ?? ''}
              onChange={e => onChange({ [f.key]: e.target.value || undefined })}>
              {f.key !== 'water_kind' && <option value="">-</option>}
              {f.options.map(o => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
            </select>
          </div>
        );
      case 'steps':
        return (
          <fieldset key={`steps-${idx}`} className="col-span-2 space-y-2">
            <legend className={labelClass}>{t('mash_steps')}</legend>
            {steps.map((s, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 p-2 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)]">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="col-span-2">
                    <label htmlFor={id(`step-name-${i}`)} className="sr-only">{t('step_name')}</label>
                    <input id={id(`step-name-${i}`)} name={`step_name_${i}`} maxLength={100} placeholder={t('step_name')} className={inputClass}
                      value={s.name ?? ''} onChange={e => setSteps(steps.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  </div>
                  <div>
                    <label htmlFor={id(`step-temp-${i}`)} className="sr-only">{t('step_temp')}</label>
                    <input id={id(`step-temp-${i}`)} name={`step_temp_${i}`} type="number" inputMode="decimal" min={0} max={100} step={0.5} placeholder={t('step_temp')} title={t('step_temp')} className={inputClass}
                      value={stepTemp(s) ?? ''} onChange={e => setSteps(steps.map((x, j) => j === i ? { ...x, temperature: num(e.target.value), step_temp: num(e.target.value) } : x))} />
                  </div>
                  <div>
                    <label htmlFor={id(`step-time-${i}`)} className="sr-only">{t('step_time')}</label>
                    <input id={id(`step-time-${i}`)} name={`step_time_${i}`} type="number" inputMode="numeric" min={0} max={600} step={1} placeholder={t('step_time')} title={t('step_time')} className={inputClass}
                      value={stepTime(s) ?? ''} onChange={e => setSteps(steps.map((x, j) => j === i ? { ...x, duration: num(e.target.value), step_time: num(e.target.value) } : x))} />
                  </div>
                  <div className="col-span-2 sm:col-span-4">
                    <label htmlFor={id(`step-type-${i}`)} className="sr-only">{t('mash_type')}</label>
                    <select id={id(`step-type-${i}`)} name={`step_type_${i}`} className={inputClass} value={s.type ?? 'infusion'}
                      onChange={e => setSteps(steps.map((x, j) => j === i ? { ...x, type: e.target.value as MashStep['type'] } : x))}>
                      <option value="infusion">{t('infusion')}</option>
                      <option value="temperature">{t('temperature')}</option>
                      <option value="decoction">{t('decoction')}</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-col">
                  <button type="button" className={smallBtn} disabled={i === 0} aria-label={t('lib_move_up')} title={t('lib_move_up')}
                    onClick={() => { const n = [...steps]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setSteps(n); }}><i className="fas fa-chevron-up text-[10px]" aria-hidden="true"></i></button>
                  <button type="button" className={smallBtn} disabled={i === steps.length - 1} aria-label={t('lib_move_down')} title={t('lib_move_down')}
                    onClick={() => { const n = [...steps]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setSteps(n); }}><i className="fas fa-chevron-down text-[10px]" aria-hidden="true"></i></button>
                  <button type="button" className={`${smallBtn} hover:text-red-600`} aria-label={t('lib_remove_step')} title={t('lib_remove_step')}
                    onClick={() => setSteps(steps.filter((_, j) => j !== i))}><i className="fas fa-trash-alt text-[10px]" aria-hidden="true"></i></button>
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setSteps([...steps, { name: t('infusion'), type: 'infusion', temperature: 67, duration: 60 } as MashStep])}
              className="text-[var(--color-accent-dark)] font-black text-[10px] uppercase tracking-wider hover:underline">+ {t('add_mash_step')}</button>
          </fieldset>
        );
      case 'vessels':
        return (
          <fieldset key={`vessels-${idx}`} className="col-span-2 space-y-2">
            <legend className={labelClass}>{t('vessels_label')}</legend>
            {vessels.map((v, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-center">
                <label htmlFor={id(`vessel-name-${i}`)} className="sr-only">{t('lib_vessel_name')}</label>
                <input id={id(`vessel-name-${i}`)} name={`vessel_name_${i}`} maxLength={100} placeholder={t('lib_vessel_name')} className={inputClass}
                  value={v.name ?? ''} onChange={e => setVessels(vessels.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                <label htmlFor={id(`vessel-volume-${i}`)} className="sr-only">{t('lib_vessel_volume')}</label>
                <input id={id(`vessel-volume-${i}`)} name={`vessel_volume_${i}`} type="number" inputMode="decimal" min={0} max={2000} step={0.5} placeholder="L" title={t('lib_vessel_volume')} className={inputClass}
                  value={v.volume ?? ''} onChange={e => setVessels(vessels.map((x, j) => j === i ? { ...x, volume: num(e.target.value) ?? 0 } : x))} />
                <label htmlFor={id(`vessel-heating-${i}`)} className="sr-only">{t('heating_label')}</label>
                <select id={id(`vessel-heating-${i}`)} name={`vessel_heating_${i}`} className={inputClass} value={v.heating ?? 'none'}
                  onChange={e => setVessels(vessels.map((x, j) => j === i ? { ...x, heating: e.target.value as Vessel['heating'] } : x))}>
                  <option value="electric">{t('electric')}</option>
                  <option value="gas">{t('gas')}</option>
                  <option value="none">{t('none')}</option>
                </select>
                <button type="button" className={`${smallBtn} hover:text-red-600`} aria-label={t('lib_remove_vessel')} title={t('lib_remove_vessel')}
                  onClick={() => setVessels(vessels.filter((_, j) => j !== i))}><i className="fas fa-times text-xs" aria-hidden="true"></i></button>
              </div>
            ))}
            <button type="button" onClick={() => setVessels([...vessels, { name: t('lib_vessel_name'), role: 'mash', volume: 30, heating: 'none', pump: false } as Vessel])}
              className="text-[var(--color-accent-dark)] font-black text-[10px] uppercase tracking-wider hover:underline">+ {t('add_vessel')}</button>
          </fieldset>
        );
    }
  };

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="col-span-2">
        <label htmlFor={id('name')} className={labelClass}>{t('name_label')}</label>
        <input id={id('name')} name="name" maxLength={100} required className={inputClass} value={form.name ?? ''} onChange={e => onChange({ name: e.target.value })} />
      </div>
      {fields.map(renderField)}
    </div>
  );
};

export default LibraryItemForm;
