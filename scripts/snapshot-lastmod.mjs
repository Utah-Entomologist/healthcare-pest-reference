#!/usr/bin/env node
/**
 * Writes src/data/lastmod.json: the date of the last git commit touching each
 * file under src/. A build with no git history (the Netlify source upload)
 * reads it so the sitemap still carries each page's real modification date.
 * A file with uncommitted changes is dated today. It runs before every local
 * build (npm prebuild), so the commit that carries a change carries its date.
 */
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const SELF = 'src/data/lastmod.json';
const sh = (cmd) => execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });

// Only the site's own history can date its files. On Netlify or Cloudflare, or anywhere git
// is missing, shallow or holds a single commit, keep the committed snapshot as it is.
// A shallow clone dates every older file with its one oldest commit.
let real = false;
try { real = Number(sh('git rev-list --count HEAD').trim()) > 1 && sh('git rev-parse --is-shallow-repository').trim() === 'false'; } catch { real = false; }
if (process.env.NETLIFY || process.env.CF_PAGES || !real) {
  console.log('lastmod snapshot: no history of the site here, keeping the committed snapshot');
  process.exit(0);
}

const tracked = new Set(sh('git ls-files -- src').split('\n').filter(Boolean));
const dates = {};
let current = '';
for (const line of sh('git log --relative --format=@%cs --name-only -- src').split('\n')) {
  if (line.startsWith('@')) current = line.slice(1);
  else if (line && tracked.has(line) && !(line in dates)) dates[line] = current;
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date());
for (const line of sh('git status --porcelain --untracked-files=all -- src').split('\n').filter(Boolean)) {
  const file = line.slice(3).split(' -> ').pop().replace(/^"|"$/g, '');
  const rel = file.replace(/^.*?(?=src\/)/, '');
  if (line.slice(0, 2).includes('D')) delete dates[rel];
  else dates[rel] = today;
}
delete dates[SELF];

const sorted = Object.fromEntries(Object.keys(dates).sort().map((k) => [k, dates[k]]));
writeFileSync(SELF, JSON.stringify(sorted, null, 1) + '\n');
console.log(`lastmod snapshot: ${Object.keys(sorted).length} files, newest ${Object.values(sorted).sort().pop()}`);
