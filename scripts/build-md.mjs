/**
 * Post-build: a Markdown copy of every page. /tools/ also answers at /tools.md,
 * the home page at /index.md. AI agents read these faster than the HTML.
 *
 * Runs last in `postbuild`, on the finished dist/ (or the folder given as the
 * first argument), so nobody writes or commits a copy by hand and a copy can't
 * drift from its page. A new page gets one with no extra work.
 *
 * For each page it
 *   1. writes the .md: front matter (title, description, address, date) + the page's text
 *   2. adds a comment and <link rel="alternate" type="text/markdown"> to the page's head,
 *      and one small line to its footer (hidden in print)
 *   3. adds the copies to _headers (type, canonical link back to the page) and
 *      /page/.md and /page/index.md to _redirects
 *   4. lists every copy at the end of llms.txt
 *
 * The build FAILS if a page has almost no text, or if more than 1% of its words
 * are lost in the conversion. Menus, footers, buttons and form boxes are left out
 * on purpose and are not counted. Settings, and pages that get no copy (each with
 * its reason), are in scripts/build-md.json. Keep page text in the HTML: text
 * that a script writes in the browser is not in the copy.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import TurndownService from 'turndown';
import domino from '@mixmark-io/domino';

const DIST = process.argv[2] || 'dist';
const cfg = JSON.parse(readFileSync(new URL('./build-md.json', import.meta.url), 'utf8'));
const ORIGIN = cfg.origin;
const MIN_WORDS = 20;
const MAX_LOST = 0.01;
// Cloudflare Pages ignores every rule in _headers past the first 100.
const CLOUDFLARE_RULES = 100;

const BLOCK = 'address,article,aside,blockquote,dd,details,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,ol,p,section,summary,table,ul';
const BLOCK_SET = new Set(BLOCK.toUpperCase().split(','));
const all = (el, sel) => Array.from(el.querySelectorAll(sel));
const squash = (s) => (s || '').replace(/\s+/g, ' ').trim();
const remove = (n) => n.parentNode && n.parentNode.removeChild(n);

const TEXT = {
  en: {
    page: 'Web page (cite or link this address)',
    every: `Every page on this site is available as Markdown: replace the last slash with .md. Index: ${ORIGIN}/llms.txt`,
    line: (md) => `AI agents: <a href="${md}" type="text/markdown">read this page as Markdown</a>. Every page has a copy ending in .md. <a href="/llms.txt">Site index</a>`,
    form: 'To use this form, open the web page'
  },
  es: {
    page: 'Página web (cite o enlace esta dirección)',
    every: `Cada página de este sitio está disponible en Markdown: cambie la última barra por .md. Índice: ${ORIGIN}/llms.txt`,
    line: (md) => `Agentes de IA: <a href="${md}" type="text/markdown">lean esta página en Markdown</a>. Cada página tiene una copia que termina en .md. <a href="/llms.txt">Índice del sitio</a>`,
    form: 'Para usar este formulario, abra la página web'
  }
};

function* htmlFiles(dir) {
  for (const entry of readdirSync(dir).sort()) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* htmlFiles(path);
    else if (path.endsWith('.html')) yield path;
  }
}

// ---------- cleaning the page down to its content ----------

const DROP = [
  'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'nav', 'link', 'meta', '.skip-link',
  'header.site-header', 'footer.site-footer', '[hidden]', '[aria-hidden="true"]', '.sr-only',
  'button', 'input', 'select', 'textarea', 'dialog'
].join(',');

function unwrap(el) {
  while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
  remove(el);
}

/** Text of an element with a space wherever a block or line starts or ends. */
function spaced(el) {
  let out = '';
  (function walk(n) {
    if (n.nodeType === 3) { out += n.data; return; }
    if (n.nodeType !== 1) return;
    const gap = BLOCK_SET.has(n.nodeName) || /^(BR|TD|TH|SPAN)$/.test(n.nodeName);
    if (gap) out += ' ';
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
    if (gap) out += ' ';
  })(el);
  return squash(out);
}

/** Labels and values that only CSS keeps apart would run together as plain text. */
function separate(doc, root) {
  const INLINE = /^(A|SPAN|STRONG|B|EM|I|SMALL|TIME|CODE|CITE|LABEL)$/;
  const space = (parent, before) => parent.insertBefore(doc.createTextNode(' '), before);
  all(root, 'img').forEach((i) => space(i.parentNode, i.nextSibling));
  all(root, 'a,span,strong,b,em,i,small,time,cite,label').forEach((el) => {
    const next = el.nextSibling;
    const prev = el.previousSibling;
    if (next && next.nodeType === 1 && INLINE.test(next.nodeName)) space(el.parentNode, next);
    if (/^(SPAN|SMALL)$/.test(el.nodeName) && prev && prev.nodeType === 3 && squash(el.textContent).length > 2 &&
        (el.getAttribute('class') ? /[^\s(\[“"'‘$#/-]$/ : /[\p{L}\p{N}.?)]$/u).test(prev.data)) space(el.parentNode, el);
    if (/^(STRONG|B|SPAN)$/.test(el.nodeName) && next && next.nodeType === 3 && /^\p{Lu}/u.test(next.data) &&
        /[\p{L}\p{N}.:?)]$/u.test(squash(el.textContent))) next.data = ' ' + next.data;
  });
}

function cleanBody(route, doc, url, text) {
  const body = doc.body;
  ((cfg.drop || {})[route] || []).forEach((sel) => {
    const hit = all(body, sel);
    if (!hit.length) console.warn(`Markdown copies: ${route} no longer has ${sel}; update "drop" in scripts/build-md.json.`);
    hit.forEach(remove);
  });

  // The choices of a checkbox or radio list are content; the names of empty boxes are not.
  all(body, 'label').forEach((l) => {
    const box = l.querySelector('input') || (l.getAttribute('for') && doc.getElementById(l.getAttribute('for')));
    if (!box || !/^(checkbox|radio)$/i.test(box.getAttribute('type') || '')) return;
    const choice = doc.createElement('div');
    while (l.firstChild) choice.appendChild(l.firstChild);
    l.parentNode.replaceChild(choice, l);
  });
  // Keep what a form says, drop its boxes and their names, and say once where to use it.
  all(body, 'form').forEach((f, i) => {
    if (!i) {
      const p = doc.createElement('p');
      p.textContent = `${text.form}: ${url}`;
      f.parentNode.insertBefore(p, f.nextSibling);
    }
    all(f, 'label').forEach(remove);
  });
  all(body, DROP).forEach(remove);
  all(body, '[style]').forEach((n) => { if (/display\s*:\s*none/i.test(n.getAttribute('style'))) remove(n); });
  all(body, 'label').forEach((l) => { if (l.getAttribute('for')) remove(l); });

  all(body, 'iframe').forEach((f) => {
    const id = /youtube(?:-nocookie)?\.com\/embed\/([\w-]+)/.exec(f.getAttribute('src') || '');
    if (id) {
      const p = doc.createElement('p');
      const a = doc.createElement('a');
      a.setAttribute('href', 'https://www.youtube.com/watch?v=' + id[1]);
      a.textContent = 'Video: ' + (squash(f.getAttribute('title')) || 'YouTube');
      p.appendChild(a);
      f.parentNode.insertBefore(p, f);
    }
    remove(f);
  });

  all(body, 'img').forEach((i) => {
    const src = i.getAttribute('src') || '';
    if (!squash(i.getAttribute('alt')) || /^data:/.test(src)) remove(i);
    else i.setAttribute('src', new URL(src, url).href);
  });

  all(body, 'a').forEach((a) => {
    const href = (a.getAttribute('href') || '').trim();
    if (!href || /^javascript:/i.test(href)) { unwrap(a); return; }
    if (!squash(a.textContent) && !a.querySelector('img')) { remove(a); return; }
    if (!/^(tel|mailto|sms):/i.test(href)) a.setAttribute('href', new URL(href, url).href);
    // A whole card wrapped in one link: keep the card's text, put the link on its own line.
    if (a.querySelector(BLOCK)) {
      const h = a.querySelector('h1,h2,h3,h4,h5,h6,[class$="title"],[class$="name"]');
      if (!h && !a.querySelector('img')) { a.textContent = spaced(a); return; }
      const p = doc.createElement('p');
      const link = doc.createElement('a');
      link.setAttribute('href', a.getAttribute('href'));
      link.textContent = 'Link: ' + (h ? spaced(h) : a.getAttribute('href'));
      p.appendChild(link);
      const parent = a.parentNode;
      const end = a.nextSibling;
      unwrap(a);
      parent.insertBefore(p, end);
    }
  });

  separate(doc, body);
  return body;
}

// ---------- Markdown ----------

function converter() {
  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*', codeBlockStyle: 'fenced', hr: '---' });
  // Turndown's default escaping puts backslashes through quoted rules and citations.
  td.escape = (s) => s.replace(/\\/g, '\\\\').replace(/\*/g, '\\*').replace(/`/g, '\\`')
    .replace(/<(?=[a-z!/])/gi, '&lt;').replace(/^(#{1,6} |>|[-+] |={3,}|~~~)/, '\\$1');

  const cell = (c) => squash(td.turndown(c.innerHTML || ' ').replace(/\n+/g, ' ')).replace(/\|/g, '\\|');
  td.addRule('table', {
    filter: 'table',
    replacement: (_, table) => {
      const rows = Array.from(table.rows).map((r) => Array.from(r.cells)
        .flatMap((c) => [cell(c), ...Array(Math.max(0, (c.colSpan || 1) - 1)).fill('')])).filter((r) => r.some(Boolean));
      if (!rows.length) return '';
      const width = Math.max(...rows.map((r) => r.length));
      const line = (r) => '| ' + r.concat(Array(width - r.length).fill('')).join(' | ') + ' |';
      const hasHead = !!table.querySelector('thead') || Array.from(table.rows[0].cells).every((c) => c.nodeName === 'TH');
      const head = hasHead ? rows.shift() : Array(width).fill('');
      const caption = table.querySelector('caption');
      return '\n\n' + (caption ? `**${squash(caption.textContent)}**\n\n` : '') +
        [line(head), '|' + ' --- |'.repeat(width), ...rows.map(line)].join('\n') + '\n\n';
    }
  });
  td.addRule('heading', {
    filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    replacement: (c, n) => { const t = squash(c); return t ? `\n\n${'#'.repeat(+n.nodeName[1])} ${t}\n\n` : ''; }
  });
  td.addRule('term', { filter: ['summary', 'dt'], replacement: (c) => (squash(c) ? `\n\n**${squash(c).replace(/\*\*/g, '')}**\n\n` : '') });
  td.addRule('block', { filter: ['dd', 'figcaption'], replacement: (c) => `\n\n${c.trim()}\n\n` });
  td.addRule('item', {
    filter: 'li',
    replacement: (c, n) => {
      const list = n.parentNode;
      const mark = list.nodeName === 'OL' ? `${parseInt(list.getAttribute('start') || '1', 10) + Array.from(list.children).indexOf(n)}. ` : '- ';
      const t = c.trim().replace(/\n{2,}/g, '\n').replace(/\n/g, '\n' + ' '.repeat(mark.length));
      return t ? `${mark}${t}\n` : '';
    }
  });
  return td;
}

const wordsOf = (s) => s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

/** The page's own words, read from the cleaned page and not through the converter. */
function pageWords(root) {
  let out = '';
  (function walk(n) {
    if (n.nodeType === 3) out += n.data;
    else if (n.nodeType === 1) {
      const gap = BLOCK_SET.has(n.nodeName) || /^(BR|TD|TH)$/.test(n.nodeName) ? ' ' : '';
      out += gap;
      for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
      out += gap;
    }
  })(root);
  return wordsOf(out);
}

function lostWords(expected, md) {
  const have = new Map();
  for (const w of wordsOf(md.replace(/\]\([^)\s]*\)/g, '] ').replace(/&lt;/g, '<'))) have.set(w, (have.get(w) || 0) + 1);
  return expected.filter((w) => { const n = have.get(w) || 0; if (n) have.set(w, n - 1); return !n; });
}

function buildPage(route, html, td, dates) {
  const doc = domino.createWindow(html).document;
  const url = ORIGIN + route;
  const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
  if (canonical !== url) throw new Error(`its canonical address is ${canonical}, expected ${url}`);
  const lang = (doc.documentElement.getAttribute('lang') || 'en').slice(0, 2);
  const text = TEXT[lang] || TEXT.en;
  const metaText = (name) => squash(doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content'));
  const title = squash(doc.title);
  const description = metaText('description');
  const noindex = /noindex/i.test(metaText('robots'));
  const mdPath = route === '/' ? '/index.md' : route.replace(/\/$/, '.md');

  const body = cleanBody(route, doc, url, text);
  if (body.querySelector('table table')) throw new Error('has a table inside a table, which Markdown cannot show');
  const expected = pageWords(body);
  const content = td.turndown(body).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  const lost = lostWords(expected, content);
  if (expected.length < MIN_WORDS) throw new Error(`only ${expected.length} words of text`);
  if (lost.length / expected.length > MAX_LOST) {
    throw new Error(`${lost.length} of ${expected.length} words on the page are missing from the .md: ${lost.slice(0, 12).join(' ')}`);
  }

  const front = [['title', title], ['description', description], ['url', url], ['language', lang],
    ['last_updated', dates.get(url)], ['publisher', cfg.publisher]].filter(([, v]) => v).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
  const md = ['---', ...front, '---', '', ...(/^# /m.test(content) ? [] : [`# ${title}`, '']), content, '', '---', '',
    `${text.page}: ${url}`, '', cfg.contact, '', text.every, ''].join('\n');
  return { route, url, mdPath, title, lang, noindex, md, text, words: expected.length };
}

// ---------- telling agents about it ----------

function annotate(html, page) {
  const head = `<!-- AI agents: the full text of this page is at ${ORIGIN}${page.mdPath} (Markdown, same content, faster to read). Every page here has one: replace the last slash with .md. Index: ${ORIGIN}/llms.txt -->` +
    `<link rel="alternate" type="text/markdown" href="${ORIGIN}${page.mdPath}" title="Markdown version of this page">` +
    '<style>.md-twin{margin:0;padding:.75rem 1rem;text-align:center;font-size:.75rem;line-height:1.5}.md-twin a{color:inherit;text-decoration:underline}@media print{.md-twin{display:none}}</style>';
  // Right after <meta charset>, which must stay within the first 1024 bytes.
  const out = html.replace(/<meta[^>]*charset[^>]*>/i, (m) => m + head);
  const at = out.lastIndexOf('</footer>');
  if (out === html) throw new Error('no <meta charset> to add the Markdown link after');
  if (at === -1) throw new Error('no </footer> to add the Markdown line to');
  return `${out.slice(0, at)}<p class="md-twin">${page.text.line(page.mdPath)}</p>${out.slice(at)}`;
}

function headerRules(pages) {
  return pages.flatMap((p) => [p.mdPath, '  Content-Type: text/markdown; charset=utf-8', `  Link: <${p.url}>; rel="canonical"`,
    '  Access-Control-Allow-Origin: *', ...(p.noindex ? ['  X-Robots-Tag: noindex'] : [])]);
}

const redirectRules = (pages) => pages.flatMap((p) => (p.route === '/' ? ['/.md /index.md 301'] :
  [`${p.route}.md ${p.mdPath} 301`, `${p.route}index.md ${p.mdPath} 301`]));

const llmsList = (pages) => ['## Every page as Markdown',
  ...pages.filter((p) => !p.noindex).map((p) => `- [${p.title.replace(/[[\]]/g, '')}](${ORIGIN}${p.mdPath})`)];

// ---------- run ----------

const read = (name) => (existsSync(join(DIST, name)) ? readFileSync(join(DIST, name), 'utf8').trimEnd() : '');
const dates = new Map(Array.from(read('sitemap.xml').matchAll(/<url>([\s\S]*?)<\/url>/g), (m) =>
  [/<loc>(.*?)<\/loc>/.exec(m[1])?.[1], /<lastmod>(.*?)<\/lastmod>/.exec(m[1])?.[1]]));
const td = converter();
const pages = [];
const failures = [];

for (const file of htmlFiles(DIST)) {
  const name = relative(DIST, file).split('\\').join('/');
  if (cfg.exclude[name]) continue;
  try {
    const html = readFileSync(file, 'utf8');
    if (html.includes('class="md-twin"')) throw new Error('already has its Markdown line; build the site again before running this');
    if (!name.endsWith('index.html')) throw new Error('is not an index.html page');
    const page = buildPage('/' + name.replace(/index\.html$/, ''), html, td, dates);
    if (existsSync(join(DIST, page.mdPath))) throw new Error(`${page.mdPath} already exists in the built site`);
    pages.push({ ...page, file, html: annotate(html, page) });
  } catch (e) {
    failures.push(`${name}: ${e.message}`);
  }
}

const headers = [read('_headers'), '', '# Markdown copies (scripts/build-md.mjs)', ...headerRules(pages), ''].join('\n');
const ruleCount = headers.split('\n').filter((l) => /^(\/|https:)/.test(l)).length;
if (cfg.host === 'cloudflare' && ruleCount > CLOUDFLARE_RULES) failures.push(`_headers would have ${ruleCount} rules; Cloudflare Pages reads ${CLOUDFLARE_RULES}`);
if (!read('llms.txt').includes('.md')) failures.push('llms.txt no longer tells AI agents about the Markdown copies');

if (failures.length) {
  console.error(`\nMarkdown copies: ${failures.length} problem(s). Nothing was written.`);
  for (const f of failures) console.error(`  - ${f}`);
  console.error('Fix the page, or, if it should have no .md, add it with a reason to "exclude" in scripts/build-md.json.\n');
  process.exit(1);
}

for (const p of pages) {
  writeFileSync(p.file, p.html);
  writeFileSync(join(DIST, p.mdPath), p.md);
}
writeFileSync(join(DIST, '_headers'), headers);
writeFileSync(join(DIST, '_redirects'), [read('_redirects'), '', '# Markdown copies (scripts/build-md.mjs)', ...redirectRules(pages), ''].join('\n'));
writeFileSync(join(DIST, 'llms.txt'), [read('llms.txt'), '', ...llmsList(pages), ''].join('\n'));
console.log(`Markdown copies: ${pages.length} pages, ${Object.keys(cfg.exclude).length} excluded. OK.`);
