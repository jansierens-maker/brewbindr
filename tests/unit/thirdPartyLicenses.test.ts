import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatLicenses, packageOf } from '../../scripts/thirdPartyLicenses';

const root = join(__dirname, '..', '..');

describe('third-party licenses', () => {
  it('finds the package of a file deep in node_modules, with its license text', () => {
    const info = packageOf(join(root, 'node_modules', 'react', 'cjs', 'react.production.js'));
    expect(info?.name).toBe('react');
    expect(info?.license).toBe('MIT');
    expect(info?.text).toMatch(/Permission is hereby granted/);
  });

  it('skips nested package.json files without a name', () => {
    // @supabase/supabase-js ships {"type":"module"}-style files in its dist folders
    const info = packageOf(join(root, 'node_modules', '@supabase', 'supabase-js', 'dist', 'index.mjs'));
    expect(info?.name).toBe('@supabase/supabase-js');
  });

  it('lists the packages sorted, under the BrewBindr license', () => {
    const text = formatLicenses([
      { name: 'zeta', version: '1.0.0', license: 'MIT', homepage: '', text: 'Z' },
      { name: 'alpha', version: '2.0.0', license: '(MIT OR CC0-1.0)', homepage: 'https://a.example', text: 'A' },
    ]);
    expect(text).toMatch(/PolyForm Noncommercial License 1\.0\.0/);
    expect(text.indexOf('==== alpha 2.0.0 (MIT OR CC0-1.0) ====')).toBeLessThan(text.indexOf('==== zeta 1.0.0 (MIT) ===='));
  });
});

describe('fonts and icons from our own domain', () => {
  it.each(['index.html', 'public/manual.html'])('%s loads nothing from Google Fonts or a CDN', file => {
    const html = readFileSync(join(root, file), 'utf8');
    expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|cdnjs|jsdelivr|unpkg/);
    expect(html).toContain('/vendor/vendor.css');
    expect(html).toContain('name="tdm-reservation"');
  });

  it('the CSP no longer allows the old font and icon CDNs', () => {
    const csp = readFileSync(join(root, 'vercel.json'), 'utf8');
    expect(csp).not.toMatch(/fonts\.googleapis|fonts\.gstatic|cdnjs/);
  });
});
