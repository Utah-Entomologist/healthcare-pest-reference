#!/usr/bin/env python3
"""After scripts/print_tool_pdfs.mjs: fail unless every Healthcare Pest Tools PDF is exactly one US-letter page,
then merge each language into public/downloads/tools/Healthcare_Pest_Tools_<EN|ES>.pdf."""
import glob, json, os, re, subprocess, sys
from pypdf import PdfWriter
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'downloads', 'tools')
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
kit = json.load(open(os.path.join(root, 'src', 'data', 'tools', 'kit.json'), encoding='utf-8'))
def has_es(slug):
    return 'es' in json.load(open(os.path.join(root, 'src', 'data', 'tools', slug + '.json'), encoding='utf-8'))
bad = 0
for lang in ('EN', 'ES'):
    w = PdfWriter()
    parts = [p for p in kit['parts'] if lang == 'EN' or has_es(p)]
    if not parts:
        continue
    for slug in parts:
        name = kit['files'][slug]
        f = os.path.join(d, f'{name}_{lang}.pdf')
        info = subprocess.run(['pdfinfo', f], capture_output=True, text=True).stdout
        n = int(re.search(r'Pages:\s+(\d+)', info).group(1))
        sz = re.search(r'Page size:\s+([\d.]+) x ([\d.]+)', info)
        ok = n == 1 and abs(float(sz.group(1)) - 612) < 2 and abs(float(sz.group(2)) - 792) < 2
        print('OK  ' if ok else 'FAIL', os.path.basename(f), 'pages=', n)
        bad += 0 if ok else 1
        w.append(f)
    w.write(os.path.join(d, f'Healthcare_Pest_Tools_{lang}.pdf'))
print('RESULT', 'FAIL' if bad else 'PASS', bad)
sys.exit(1 if bad else 0)
