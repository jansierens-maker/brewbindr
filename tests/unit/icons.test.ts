import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const faCss = (file: string) =>
  readFileSync(join(root, 'node_modules', '@fortawesome', 'fontawesome-free', 'css', file), 'utf8');

const sources = [
  'App.tsx',
  'index.html',
  'public/manual.html',
  ...['components', 'services'].flatMap(dir =>
    readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
      .filter(file => /\.tsx?$/.test(file))
      .map(file => join(dir, file))),
];

// Catches icons that a Font Awesome update removes, and Pro icons: both show up as nothing at all
describe('Font Awesome icons', () => {
  it('every fa- class in the app and the manual exists in the installed version', () => {
    const known = new Set([...faCss('fontawesome.min.css').matchAll(/\.(fa-[a-z0-9-]+)/g)].map(m => m[1]));
    const missing = sources.flatMap(file =>
      [...readFileSync(join(root, file), 'utf8').matchAll(/\bfa-[a-z0-9-]*[a-z0-9]/g)]
        .filter(([name]) => !known.has(name))
        .map(([name]) => `${file}: ${name}`));
    expect(missing).toEqual([]);
  });

  it('the manual uses the font family name of the installed version', () => {
    const family = faCss('solid.min.css').match(/@font-face\{font-family:"([^"]+)"/)?.[1];
    const used = [...readFileSync(join(root, 'public/manual.html'), 'utf8').matchAll(/'(Font Awesome [^']+)'/g)].map(m => m[1]);
    expect(used.length).toBeGreaterThan(0);
    expect(new Set(used)).toEqual(new Set([family]));
  });
});
