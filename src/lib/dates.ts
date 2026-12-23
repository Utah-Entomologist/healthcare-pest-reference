/**
 * Content modification dates for the sitemap.
 *
 * The date a page's content last changed is the date of the last git commit
 * that touched its source file. That is a real modification date, not the
 * build time. When the site's own git history is unavailable (a tarball
 * build, or the Netlify source upload, which has a one-commit history of its
 * own; see hasRealHistory) the fallback is the committed snapshot of
 * those same commit dates (src/data/lastmod.json), then the latest date
 * recorded in the page's own frontmatter, and when there is none the page
 * carries no lastmod at all.
 */
import { execSync } from 'node:child_process';
import snapshot from '../data/lastmod.json';

const SNAPSHOT = snapshot as Record<string, string>;

/**
 * The same answer from the committed snapshot (scripts/snapshot-lastmod.mjs):
 * the latest date among the files at or under any of `paths`.
 */
export function snapshotLastModified(paths: string[]): string | undefined {
  const hits = Object.entries(SNAPSHOT)
    .filter(([file]) => paths.some((p) => file === p || file.startsWith(`${p}/`)))
    .map(([, date]) => date);
  return hits.sort().pop();
}

const cache = new Map<string, string | undefined>();

let realHistory: boolean | undefined;
/**
 * Is the git history here the site's own? Netlify wraps a source upload in a
 * fresh one-commit repository, so `git log` succeeds there and would date
 * every page with the deploy. (Seen live on 2026-11-11: all 102 URLs carried
 * the deploy date.) History counts as real only off Netlify and
 * Cloudflare, in a full clone, with more than one commit; otherwise the committed snapshot is used.
 */
export function hasRealHistory(): boolean {
  if (realHistory !== undefined) return realHistory;
  realHistory = false;
  if (!process.env.NETLIFY && !process.env.CF_PAGES) {
    try {
      const git = (args: string) => execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      realHistory = Number(git('rev-list --count HEAD')) > 1 && git('rev-parse --is-shallow-repository') === 'false';
    } catch {
      realHistory = false;
    }
  }
  return realHistory;
}

/** ISO date (YYYY-MM-DD) of the last commit touching any of `paths`, or undefined. */
export function gitLastModified(paths: string[]): string | undefined {
  if (!hasRealHistory()) return undefined;
  const key = paths.join('|');
  if (cache.has(key)) return cache.get(key);
  let result: string | undefined;
  try {
    const scope = paths.length ? ` -- ${paths.map((p) => JSON.stringify(p)).join(' ')}` : '';
    const out = execSync(`git log -1 --format=%cs${scope}`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) result = out;
  } catch {
    result = undefined;
  }
  cache.set(key, result);
  return result;
}

/** ISO date of the repository's last commit (or the snapshot's newest date), as a last resort for static pages. Never the build time. */
export function repoLastCommitDate(): string | undefined {
  return gitLastModified([]) ?? Object.values(SNAPSHOT).sort().pop();
}

/** Latest of the given dates as YYYY-MM-DD, or undefined when none are set. */
export function latestDate(...dates: (Date | undefined)[]): string | undefined {
  const iso = dates.filter((d): d is Date => Boolean(d)).map((d) => d.toISOString().slice(0, 10));
  return iso.sort().pop();
}

/**
 * lastmod for a page: git commit date of its source files, else the committed
 * snapshot of those dates, else the latest frontmatter date, else undefined.
 */
export function lastModified(sourcePaths: string[], ...frontmatterDates: (Date | undefined)[]): string | undefined {
  return gitLastModified(sourcePaths) ?? snapshotLastModified(sourcePaths) ?? latestDate(...frontmatterDates);
}
