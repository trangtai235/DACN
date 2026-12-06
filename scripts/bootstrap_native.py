"""Fast native Windows startup without Docker, WSL, or activation scripts."""
from pathlib import Path
import hashlib
import os
import socket
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent


def run(args, cwd=ROOT, env=None):
    subprocess.run([str(v) for v in args], cwd=cwd, env=env, check=True)


def port_in_use(host='127.0.0.1', port=8000):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        try:
            probe.bind((host, int(port)))
            return False
        except OSError:
            return True


def _print_help():
    print('AnnotaFlow Studio - khoi dong native tren Windows')
    print('  RUN_NATIVE_WINDOWS.bat               Khoi dong nhanh (su dung cache migrate/seed/dist)')
    print('  RUN_NATIVE_WINDOWS.bat --configure   Cau hinh lai PostgreSQL & .env.local')
    print('  RUN_NATIVE_WINDOWS.bat --full        Ep build lai frontend, migrate va seed du lieu')
    print('  RUN_NATIVE_WINDOWS.bat --help        Hien huong dan nay')


def main(argv=None):
    args = set(sys.argv[1:] if argv is None else argv)
    if '--help' in args or '-h' in args:
        _print_help()
        return

    if sys.version_info[:2] != (3, 12):
        raise SystemExit('Can Python 3.12 de dung dung moi truong da kiem tra.')

    force_full = '--full' in args or '--rebuild' in args
    reconfigure = '--configure' in args

    if port_in_use('127.0.0.1', 8000):
        raise SystemExit('Cong 8000 dang duoc dung. Dong server cu truoc khi khoi dong lan nua.')

    requirements = ROOT / 'requirements/windows.txt'
    stamp = Path(sys.prefix) / '.annotaflow-dependencies'
    digest = hashlib.sha256(requirements.read_bytes() + (ROOT / 'requirements/base.txt').read_bytes()).hexdigest()
    if not stamp.exists() or stamp.read_text(encoding='utf-8') != digest:
        print('[1/3] Cai thu vien Python (chi chay lan dau hoac khi doi requirements)...', flush=True)
        run([sys.executable, '-m', 'pip', 'install', '--only-binary=:all:', '-r', requirements])
        stamp.write_text(digest, encoding='utf-8')

    sys.path.insert(0, str(ROOT / 'scripts'))
    from build_frontend import build as build_frontend
    from local_postgres import ensure_local_postgres, wait_for_postgres
    from native_setup import TARGET as ENV_LOCAL, configure
    from native_web import find_browser, run_web_window
    from server_lifecycle import bind_server_lifetime

    browser = find_browser()

    if reconfigure and ENV_LOCAL.exists():
        backup = ENV_LOCAL.with_suffix('.local.backup')
        backup.write_bytes(ENV_LOCAL.read_bytes())
        ENV_LOCAL.unlink()

    print('[1/3] Kiem tra cau hinh va PostgreSQL 15-18...', flush=True)
    if ENV_LOCAL.exists():
        values = configure(quiet=True)
        pg_version = ensure_local_postgres(values)
        if pg_version is None:
            wait_for_postgres(values)
    else:
        ensure_local_postgres()
        values = configure()
        wait_for_postgres(values)

    print('[2/3] Kiem tra giao dien va chuan bi backend...', flush=True)
    build_frontend(force=force_full, quiet=True)

    env = {
        **os.environ,
        **{k: str(v) for k, v in values.items() if v is not None},
        'ANNOTAFLOW_ENV_FILE': str(ENV_LOCAL),
        'JOB_RUNNER': 'threads',
    }
    bind_server_lifetime()

    print('[3/3] Khoi dong AnnotaFlow va mo cua so ung dung...', flush=True)
    server_cmd = [sys.executable, 'manage.py', 'run_native', '--addrport', '127.0.0.1:8000']
    if force_full:
        server_cmd.append('--force-prepare')
    run_web_window(server_cmd, ROOT / 'backend', env, browser_path=browser)


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError:
        raise SystemExit('Buoc khoi dong chua thanh cong. Xem thong bao ben tren; cau hinh va du lieu duoc giu lai.')
    except KeyboardInterrupt:
        print('\nDa dung server local.')
    except RuntimeError as error:
        raise SystemExit(str(error))
