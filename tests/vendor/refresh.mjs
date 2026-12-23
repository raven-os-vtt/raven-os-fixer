/** Copies Interface Core's real scripts here, so the Fixer's tests run against them without a second download: node tests/vendor/refresh.mjs <path to raven-os-interface-core> */
import { readdirSync, copyFileSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const from = process.argv[2], to = join(dirname(fileURLToPath(import.meta.url)), 'interface-core');
rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true });
for (const f of readdirSync(join(from, 'scripts')).filter((x) => x.endsWith('.js') && x !== 'main.js')) copyFileSync(join(from, 'scripts', f), join(to, f));
for (const f of ['foundry.mjs', 'clock.mjs', 'core.mjs']) copyFileSync(join(from, 'tests', 'sim', f), join(to, '..', '..', 'sim', f)); // the simulated Foundry is the same in both
writeFileSync(join(to, 'VERSION.txt'), `raven-os-interface-core ${JSON.parse(readFileSync(join(from, 'module.json'), 'utf8')).version}, scripts/ (without main.js). Refreshed with tests/vendor/refresh.mjs.\n`);
