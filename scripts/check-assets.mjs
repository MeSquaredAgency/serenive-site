// Checks that every file the site points at exists, so a renamed or deleted photo can't ship
// as a broken image. Run with `npm run check` (CI runs it on every pull request).
//
// It reads every page in public/, plus site.css, site.js and sitemap.xml, and checks:
//   1. every local src, srcset, href, url(), og:image and sitemap address resolves to a file
//      the way Cloudflare serves it (/visit → visit.html, / → index.html);
//   2. every entry in src/retired-assets.js points at a file that exists, and no retired
//      name is back in public/ (a reused name would be stuck behind year-long caches);
//   3. every photo in public/assets/photos/ is used somewhere (a warning, not a failure).
//
// No dependencies: plain Node 18+.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RETIRED_ASSETS } from '../src/retired-assets.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const SITE_HOSTS = new Set(['serenive.com.au', 'www.serenive.com.au']);

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const p = join(dir, name);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(pub);
const toUrl = (file) => '/' + relative(pub, file).split('\\').join('/');

// Does a site path resolve to a file, the way Workers static assets serve it?
function resolves(path) {
  if (path.startsWith('/api/')) return true; // answered by the Worker
  const clean = decodeURIComponent(path).replace(/\/+$/, '') || '/';
  if (clean === '/') return existsSync(join(pub, 'index.html'));
  const local = join(pub, clean);
  if (existsSync(local) && statSync(local).isFile()) return true;
  if (!posix.extname(clean)) {
    return existsSync(local + '.html') || existsSync(join(local, 'index.html'));
  }
  return false;
}

// Turn a reference found in `from` into a site path, or null if it isn't ours.
function sitePath(ref, from) {
  ref = ref.trim().replace(/&amp;/g, '&');
  if (!ref || ref.startsWith('#') || /^(mailto|tel|data|javascript):/i.test(ref)) return null;
  let url;
  try {
    url = new URL(ref, 'https://serenive.com.au' + toUrl(from));
  } catch {
    return null;
  }
  if (!SITE_HOSTS.has(url.hostname)) return null;
  return url.pathname;
}

const problems = [];
const used = new Set();

function check(ref, from) {
  const path = sitePath(ref, from);
  if (path === null) return;
  used.add(decodeURIComponent(path));
  if (!resolves(path)) problems.push(`${toUrl(from)} points at ${path}, which doesn't exist`);
}

for (const file of files) {
  const ext = posix.extname(file);
  if (!['.html', '.css', '.js', '.xml'].includes(ext) || file.includes('/vendor/')) continue;
  const text = readFileSync(file, 'utf8');

  if (ext === '.html') {
    for (const [, attr, value] of text.matchAll(/\s(src|href|poster|action|content)="([^"]*)"/g)) {
      if (attr === 'content' && !/^(https?:)?\//.test(value)) continue; // meta text, not a URL
      check(value, file);
    }
    for (const [, value] of text.matchAll(/\ssrcset="([^"]*)"/g)) {
      for (const candidate of value.split(',')) check(candidate.trim().split(/\s+/)[0], file);
    }
  }
  if (ext === '.html' || ext === '.css') {
    for (const [, , value] of text.matchAll(/url\((['"]?)([^'")]+)\1\)/g)) check(value, file);
  }
  if (ext === '.js') {
    for (const [, value] of text.matchAll(/['"`](\/(?:assets|fonts|css|js)\/[^'"`\s]+)['"`]/g)) check(value, file);
  }
  if (ext === '.xml') {
    for (const [, value] of text.matchAll(/<loc>([^<]+)<\/loc>/g)) check(value, file);
  }
}

for (const [oldPath, newPath] of Object.entries(RETIRED_ASSETS)) {
  if (!resolves(newPath)) problems.push(`retired-assets.js sends ${oldPath} to ${newPath}, which doesn't exist`);
  if (existsSync(join(pub, oldPath))) {
    problems.push(`${oldPath} is listed as retired but is back in public/. Give the new file a new name.`);
  }
}

const unused = files
  .map(toUrl)
  .filter((p) => p.startsWith('/assets/photos/') && p.endsWith('.webp') && !used.has(p));

if (unused.length) {
  console.warn(`Photos no page uses (fine to keep; delete only with a retired-assets.js entry):\n  ${unused.join('\n  ')}\n`);
}
if (problems.length) {
  console.error(`${problems.length} broken reference${problems.length > 1 ? 's' : ''}:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`All references resolve (${used.size} files and pages checked).`);
