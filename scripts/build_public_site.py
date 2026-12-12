"""Build the existing native product renderer; no local backend or models."""

import argparse
import hashlib
import json
import shutil
from pathlib import Path

if __package__:
    from .edition import prepare
else:
    from edition import prepare

ROOT = Path(__file__).resolve().parents[1]


def build(output):
    notes = json.loads((ROOT / 'config/edition_notes.json').read_text(encoding='utf-8'))
    catalog = prepare(ROOT / 'public_data', notes)
    out = Path(output)
    out.mkdir(parents=True, exist_ok=True)
    for name in (
        'index.html', 'product.css', 'editorial.css', 'final.css',
        'broadcast.css', 'app.js', 'editorial.js', 'broadcast.js', 'edition.css', 'edition.js',
        'press.css', 'press.js', 'clock25.svg',
    ):
        source = ROOT / 'v2/frontend/static' / name
        text = source.read_text(encoding='utf-8')
        if name == 'index.html':
            text = text.replace(
                '<script src="app.js"',
                '<script src="static-data.js" defer></script>\n    <script src="app.js"',
            )
        if name == 'app.js':
            start = text.index('const LOCAL_LOGO_TEAMS = new Set(')
            end = text.index('\n\nconst PLAYER_DISPLAY_NAMES', start)
            text = text[:start] + 'const LOCAL_LOGO_TEAMS = new Set();' + text[end:]
            text = text.replace(
                'verdict.append(refresh);',
                'if (!window.COURTVISION_PUBLIC) verdict.append(refresh);',
            )
        if name == 'final.css':
            text += '\n/* Public read-only release, no internal diagnostics. */\n.technical-details{display:none}\n'
        (out / name).write_text(text, encoding='utf-8')
    shutil.copy2(ROOT / 'web/static-data.js', out / 'static-data.js')
    shutil.copy2(ROOT / 'v2/frontend/static/release-point.png', out / 'release-point.png')
    index = out / 'index.html'
    html = index.read_text(encoding='utf-8')
    for asset in list(out.glob('*.js')) + list(out.glob('*.css')):
        digest = hashlib.sha256(asset.read_bytes()).hexdigest()[:12]
        for attribute in ('src', 'href'):
            html = html.replace(f'{attribute}="{asset.name}"', f'{attribute}="{asset.name}?v={digest}"')
    index.write_text(html, encoding='utf-8')
    shutil.copytree(ROOT / 'v2/frontend/static/fonts', out / 'fonts', dirs_exist_ok=True)
    public = out / 'public_data'
    (public / 'games').mkdir(parents=True, exist_ok=True)
    for row in catalog['games']:
        shutil.copy2(ROOT / 'public_data' / row['file'], public / row['file'])
    for name in ('record.schema.json', 'schedule.json'):
        shutil.copy2(ROOT / 'public_data' / name, public / name)
    (out / 'public_data/index.json').write_text(
        json.dumps(catalog, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (out / '.nojekyll').touch()
    print(json.dumps({
        'built': str(out),
        'games': len(json.loads(
            (out / 'public_data/index.json').read_text(encoding='utf-8')
        )['games']),
    }))


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--output', default=str(ROOT / '_site'))
    a = p.parse_args()
    build(a.output)
