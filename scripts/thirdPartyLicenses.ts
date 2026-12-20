// Vite plugin: writes dist/third-party-licenses.txt with the license of every npm package that ends up
// in the web app (the JavaScript bundle and the files in public/vendor/). The minified bundle drops the
// license comments, while MIT, BSD and Apache ask that the copyright notice travels with the code.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import type { Plugin } from 'vite';

interface PackageInfo {
  name: string;
  version: string;
  license: string;
  homepage: string;
  text: string;
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.(md|txt))?$/i;
const NODE_MODULES = `${sep}node_modules${sep}`;

function readPackage(dir: string): PackageInfo | null {
  const file = join(dir, 'package.json');
  if (!existsSync(file)) return null;
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
    name?: string; version?: string; license?: unknown; homepage?: string; repository?: string | { url?: string };
  };
  // Nested package.json files (e.g. {"type":"module"} in dist/esm) have no name: keep looking up
  if (!pkg.name || !pkg.version) return null;
  const texts = readdirSync(dir)
    .filter(f => LICENSE_FILE.test(f))
    .sort()
    .map(f => readFileSync(join(dir, f), 'utf8').trim());
  const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '';
  return {
    name: pkg.name,
    version: pkg.version,
    license: typeof pkg.license === 'string' ? pkg.license : 'see license text',
    homepage: pkg.homepage || repository.replace(/^git\+/, '').replace(/\.git$/, ''),
    text: texts.join('\n\n') || `No license file in the package. License according to package.json: ${String(pkg.license)}.`,
  };
}

/** The package that a file in node_modules belongs to. */
export function packageOf(file: string): PackageInfo | null {
  let dir = dirname(file);
  while (dir.includes(NODE_MODULES)) {
    const info = readPackage(dir);
    if (info) return info;
    dir = dirname(dir);
  }
  return null;
}

export function formatLicenses(packages: PackageInfo[]): string {
  const header = [
    'BrewBindr - third-party software',
    '',
    'BrewBindr is licensed under the PolyForm Noncommercial License 1.0.0:',
    'https://github.com/jansierens-maker/brewbindr/blob/main/LICENSE.md',
    '',
    'The web app includes the open source software below. Each package keeps its own license.',
    '',
  ];
  const sorted = [...packages].sort((a, b) => a.name.localeCompare(b.name));
  const body = sorted.map(p => [
    `==== ${p.name} ${p.version} ${p.license.startsWith('(') ? p.license : `(${p.license})`} ====`,
    ...(p.homepage ? [p.homepage] : []),
    '',
    p.text,
    '',
  ].join('\n'));
  return [...header, ...body].join('\n');
}

/**
 * @param extraPackages packages that reach the app without the bundler, such as the fonts and icons
 *   that scripts/vendor-assets.mjs copies to public/vendor/
 */
export default function thirdPartyLicenses(extraPackages: string[] = []): Plugin {
  return {
    name: 'brewbindr-third-party-licenses',
    apply: 'build',
    generateBundle() {
      const found = new Map<string, PackageInfo>();
      const add = (info: PackageInfo | null) => {
        if (info) found.set(`${info.name}@${info.version}`, info);
      };
      for (const id of this.getModuleIds()) {
        if (id.startsWith('\0')) continue;
        const file = id.split('?')[0];
        if (file.includes(NODE_MODULES)) add(packageOf(file));
      }
      for (const name of extraPackages) add(readPackage(join(process.cwd(), 'node_modules', name)));
      this.emitFile({
        type: 'asset',
        fileName: 'third-party-licenses.txt',
        source: formatLicenses([...found.values()]),
      });
    },
  };
}
