"""No Node/npm dependency: publish editable ES modules and static public assets."""
from pathlib import Path
import shutil
import hashlib
import re
import sys

ROOT = Path(__file__).resolve().parent.parent


def _source_version():
    digest = hashlib.sha256()
    digest.update(Path(__file__).read_bytes())
    for source in sorted((ROOT / 'frontend').rglob('*')):
        if source.is_file():
            digest.update(str(source.relative_to(ROOT / 'frontend')).encode())
            digest.update(source.read_bytes())
    return digest.hexdigest()[:12]


def build(force=False, quiet=False):
    out = ROOT / 'dist'
    assets = out / 'assets'
    assets.mkdir(parents=True, exist_ok=True)
    version = _source_version()
    index = out / 'index.html'

    if (not force and index.is_file()
            and (assets / 'styles' / 'bundle.css').is_file()
            and (assets / 'app.js').is_file()):
        current = index.read_text(encoding='utf-8')
        if (f'/assets/styles/bundle.css?v={version}' in current
                and f'/assets/app.js?v={version}' in current):
            if not quiet:
                print('Frontend up to date (dist/).')
            return False

    # Remove generated assets only; source lives under frontend/.
    for item in assets.iterdir():
        if item.is_dir():
            shutil.rmtree(item)
        else:
            item.unlink()
    shutil.copyfile(ROOT / 'frontend/index.html', index)
    shutil.copytree(ROOT / 'frontend/src', assets, dirs_exist_ok=True)
    shutil.copytree(ROOT / 'frontend/public', assets, dirs_exist_ok=True)
    # Version every module import, not just app.js: browsers cache ES modules separately.
    for module in assets.rglob('*.js'):
        text = module.read_text(encoding='utf-8-sig')
        text = re.sub(r"(['\"])(\.{1,2}/[^'\"?]+\.js)\1", lambda m: f'{m[1]}{m[2]}?v={version}{m[1]}', text)
        module.write_text(text, encoding='utf-8')
    text = index.read_text(encoding='utf-8')
    stylesheets = re.findall(r'<link rel="stylesheet" href="/assets/styles/([^"?]+\.css)">', text)
    if stylesheets:
        bundle_parts = []
        for name in stylesheets:
            css_file = assets / 'styles' / name
            if css_file.is_file():
                bundle_parts.append(f'/* === {name} === */\n' + css_file.read_text(encoding='utf-8-sig').strip())
        (assets / 'styles' / 'bundle.css').write_text('\n'.join(bundle_parts) + '\n', encoding='utf-8')
        replaced = [False]

        def swap_link(match):
            if not replaced[0]:
                replaced[0] = True
                return '<link rel="stylesheet" href="/assets/styles/bundle.css">'
            return ''

        text = re.sub(r'<link rel="stylesheet" href="/assets/styles/[^"?]+\.css">', swap_link, text)
    text = re.sub(r'(/assets/[^"?]+\.(?:js|css))', lambda m: f'{m[1]}?v={version}', text)
    index.write_text(text, encoding='utf-8')
    if not quiet:
        print('Built frontend/ -> dist/ (bundled CSS, no npm required).')
    return True


if __name__ == '__main__':
    build(force='--if-changed' not in sys.argv)
