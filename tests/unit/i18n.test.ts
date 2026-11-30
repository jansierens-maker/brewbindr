import { describe, expect, it } from 'vitest';
import { en, loadTranslations, translate } from '../../services/i18n';
import nl from '../../services/i18n.nl';
import fr from '../../services/i18n.fr';

describe('i18n', () => {
  it.each([['nl', nl], ['fr', fr]] as const)('%s has a text for every English key', (_lang, texts) => {
    const missing = Object.keys(en).filter(key => !(texts as Record<string, string | undefined>)[key]);
    expect(missing).toEqual([]);
  });

  it('loads Dutch and French on demand, English directly', async () => {
    expect(await loadTranslations('en')).toBe(en);
    expect(await loadTranslations('nl')).toBe(nl);
    expect(await loadTranslations('fr')).toBe(fr);
  });

  it('falls back to English, then to the key', () => {
    expect(translate(null, 'nav_recipes')).toBe(en.nav_recipes);
    expect(translate({}, 'nav_recipes')).toBe(en.nav_recipes);
    expect(translate(nl, 'nav_recipes')).toBe('Recepten');
  });
});
