// Build the website in dist/ for deployment to GitHub Pages.
//   node scripts/build-site.js          -> production build
//   node scripts/build-site.js --demo   -> demo build with fictional sample data
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoData } from './demo-data.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
const demo = process.argv.includes('--demo');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'site'), out, { recursive: true });
mkdirSync(join(out, 'shared'), { recursive: true });
cpSync(join(root, 'shared', 'categories.js'), join(out, 'shared', 'categories.js'));

// Content Security Policy (CSP): allow only the site, API worker, bot protection service, and map tiles.
const config = readFileSync(join(out, 'config.js'), 'utf8');
const apiUrl = (config.match(/apiUrl:\s*'([^']*)'/) || [])[1] || '';
let apiOrigin = '';
if (apiUrl) apiOrigin = new URL(apiUrl).origin;
if (/(sk-ant-|ghp_|github_pat_|xkeysib-)/.test(config)) {
  throw new Error('A config.js titkos kulcsnak látszó szöveget tartalmaz! Titkos kulcs csak a Workerbe kerülhet.');
}
const csp = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
  `connect-src 'self' ${apiOrigin} https://challenges.cloudflare.com`.replace(/\s+/g, ' ').trim(),
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
  "style-src 'self' 'unsafe-inline'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');
for (const f of ['index.html', 'admin.html']) {
  const p = join(out, f);
  writeFileSync(p, readFileSync(p, 'utf8').replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${csp}">`));
}

if (demo) {
  const { events, recurring } = demoData();
  writeFileSync(join(out, 'data', 'events.json'), JSON.stringify(events));
  writeFileSync(join(out, 'data', 'recurring.json'), JSON.stringify(recurring));
  writeFileSync(join(out, 'config.js'), "window.APP_CONFIG = { apiUrl: '', turnstileSiteKey: '', operator: 'Bemutató', contactEmail: 'pelda@pelda.hu' };\n");
  const idx = join(out, 'index.html');
  writeFileSync(idx, readFileSync(idx, 'utf8').replace('<title>Kalocsai programok</title>',
    '<title>Kalocsai programok</title>\n  <meta name="claude:search" content="Bemutató verzió egy városi programajánló webalkalmazásból, kitalált példaadatokkal. Programok listája időszak, típus és korosztály szerinti szűréssel, rendszeres foglalkozások intézményenként vagy heti órarendben, program beküldése fotóval, linkkel vagy szöveggel, és heti e-mail értesítő. Mobilra tervezett, piros-krém színvilágú felület alsó menüsorral.">'));
}

// Prevent GitHub Pages from processing the site with Jekyll.
writeFileSync(join(out, '.nojekyll'), '');
console.log(`Kész: dist/ ${demo ? '(bemutató)' : '(éles)'}`);
