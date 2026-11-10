/**
 * Print the Healthcare Pest Tools PDFs (public/downloads/tools/) from the built /tools/ pages, so a PDF can never say anything its page does not.
 *
 *   npm run build && node scripts/print_tool_pdfs.mjs && npm run build
 *
 * CHROME=/path/to/chrome (or chrome-headless-shell) overrides the browser.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'public', 'downloads', 'tools');
fs.mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TOOLS = JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'tools', 'kit.json'), 'utf8'));
const TOOL_SLUGS = TOOLS.parts;
const FILES = TOOLS.files;
const hasEs = (slug) => !!JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'tools', slug + '.json'), 'utf8')).es;
const fileFor = (slug, lang) => FILES[slug] + (lang === 'es' ? '_ES' : '_EN') + '.pdf';

const jobs = [
  ...TOOL_SLUGS.map((t) => [`/tools/${t}/`, fileFor(t, 'en')]),
  ...TOOL_SLUGS.filter(hasEs).map((t) => [`/es/tools/${t}/`, fileFor(t, 'es')])
];

const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.xml': 'application/xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(dist, p);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

let failed = 0;
for (const [route, file] of jobs) {
  const target = path.join(out, file);
  const stderr = await new Promise((resolve) => {
    const c = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--no-pdf-header-footer', '--host-resolver-rules=MAP fonts.googleapis.com 0.0.0.0, MAP fonts.gstatic.com 0.0.0.0', `--print-to-pdf=${target}`, `http://127.0.0.1:${port}${route}`]);
    let err = '';
    c.stderr.on('data', (d) => (err += d));
    const t = setTimeout(() => c.kill('SIGKILL'), 90000);
    c.on('close', () => { clearTimeout(t); resolve(err); });
  });
  const ok = fs.existsSync(target) && fs.statSync(target).size > 5000;
  if (!ok) { failed++; console.error('FAILED', route, stderr.slice(0, 300)); } else console.log('printed', file, fs.statSync(target).size);
}
server.close();
if (failed) process.exit(1);
