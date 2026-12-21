"""No Node/npm dependency: publish editable ES modules and static public assets."""
from pathlib import Path
import shutil
import hashlib
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
STYLESHEET = re.compile(r'<link rel="stylesheet" href="/assets/styles/([^"?]+\.css)">')


def _source_version():
    digest = hashlib.sha256()
    digest.update(Path(__file__).read_bytes().replace(b'\r\n', b'\n'))
    for source in sorted((ROOT / 'frontend').rglob('*')):
        if source.is_file():
            digest.update(source.relative_to(ROOT / 'frontend').as_posix().encode())
            data = source.read_bytes()
            if source.suffix in {'.js', '.css', '.html', '.svg', '.json', '.txt'}:
                data = data.replace(b'\r\n', b'\n')
            digest.update(data)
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

    # Resolve the ordered links before replacing a working build.
    src = ROOT / 'frontend' / 'src'
    html = (ROOT / 'frontend' / 'index.html').read_text(encoding='utf-8')
    stylesheets = STYLESHEET.findall(html)
    if not stylesheets:
        raise ValueError('No stylesheets linked in frontend/index.html')
    bundle_parts = []
    for name in stylesheets:
        css = (src / 'styles' / name).read_text(encoding='utf-8-sig')
        bundle_parts.append(f'/* === {name} === */\n' + css.strip())

    def bundled_files(directory, _names):
        return stylesheets if Path(directory) == src / 'styles' else []

    # Remove generated assets only; source lives under frontend/.
    for item in assets.iterdir():
        if item.is_dir():
            shutil.rmtree(item)
        else:
            item.unlink()
    shutil.copytree(src, assets, dirs_exist_ok=True, ignore=bundled_files)
    shutil.copytree(ROOT / 'frontend/public', assets, dirs_exist_ok=True)
    (assets / 'styles' / 'bundle.css').write_text('\n'.join(bundle_parts) + '\n', encoding='utf-8')
    # Version every module import, not just app.js: browsers cache ES modules separately.
    for module in assets.rglob('*.js'):
        text = module.read_text(encoding='utf-8-sig')
        text = re.sub(r"(['\"])(\.{1,2}/[^'\"?]+\.js)\1", lambda m: f'{m[1]}{m[2]}?v={version}{m[1]}', text)
        module.write_text(text, encoding='utf-8')
    first = STYLESHEET.search(html)
    html = (html[:first.start()] + '<link rel="stylesheet" href="/assets/styles/bundle.css">'
            + STYLESHEET.sub('', html[first.end():]))
    html = re.sub(r'(/assets/[^"?]+\.(?:js|css))', lambda m: f'{m[1]}?v={version}', html)
    index.write_text(html, encoding='utf-8')
    if not quiet:
        print('Built frontend/ -> dist/ (bundled CSS, no npm required).')
    return True


if __name__ == '__main__':
    build(force='--if-changed' not in sys.argv)
