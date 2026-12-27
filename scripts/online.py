"""Run the existing native project behind a temporary, invite-only HTTPS address."""
import hashlib
import importlib.util
import os
from pathlib import Path
import queue
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
ENV = ROOT / '.env.local'
VERSION = '2026.12.2'
DIGEST = '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
DOWNLOAD = f'https://github.com/cloudflare/cloudflared/releases/download/{VERSION}/cloudflared-windows-amd64.exe'
ADDRESS = re.compile(r'https://[a-z0-9-]+\.trycloudflare\.com(?=\s|$)')


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def tools():
    if not importlib.util.find_spec('waitress'):
        subprocess.run([sys.executable, '-m', 'pip', 'install', '--disable-pip-version-check',
                        '--no-input', 'waitress==3.0.2'], check=True)
    binary = ROOT / '.venv' / 'cloudflared' / f'cloudflared-{VERSION}.exe'
    if not binary.exists():
        print('Đang tải cloudflared từ bản phát hành chính thức…')
        binary.parent.mkdir(parents=True, exist_ok=True)
        temp = binary.with_suffix('.part')
        with urllib.request.urlopen(DOWNLOAD, timeout=90) as response, temp.open('wb') as out:
            while chunk := response.read(1024 * 512):
                out.write(chunk)
        if digest(temp) != DIGEST:
            raise RuntimeError('Sai SHA-256 khi tải cloudflared. Đã dừng.')
        temp.replace(binary)
    if digest(binary) != DIGEST:
        raise RuntimeError('Tệp cloudflared không khớp SHA-256 bản phát hành. Đã dừng.')
    return binary


def prepare():
    if not ENV.exists():
        raise RuntimeError('Cần khởi tạo dự án bằng RUN_NATIVE_WINDOWS.bat trước.')
    from dotenv import load_dotenv
    from build_frontend import build
    from local_postgres import ensure_local_postgres, wait_for_postgres
    from online_email import load_mail
    load_dotenv(ENV, override=True)
    if os.getenv('DB_HOST') not in ('127.0.0.1', 'localhost'):
        raise RuntimeError('Chế độ này cần PostgreSQL trên máy hiện tại.')
    if not os.getenv('DJANGO_SECRET_KEY'):
        raise RuntimeError('Cấu hình Django chưa hoàn chỉnh. Chạy RUN_NATIVE_WINDOWS.bat trước.')
    if not ensure_local_postgres():
        wait_for_postgres()
    build(quiet=True)
    os.environ.update(ANNOTAFLOW_ENV_FILE=str(ENV), DJANGO_SETTINGS_MODULE='config.settings_online')
    sys.path.insert(0, str(ROOT / 'backend'))
    if load_mail():
        print('Đã cấu hình gửi thư mời qua SMTP.')
    else:
        print('Chưa cấu hình SMTP. Bạn vẫn có thể sao chép liên kết hoặc mở ứng dụng email.')


def application(url):
    os.environ['ANNOTAFLOW_ONLINE_URL'] = url
    from django.core.wsgi import get_wsgi_application
    app = get_wsgi_application()
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor
    executor = MigrationExecutor(connection)
    if executor.migration_plan(executor.loader.graph.leaf_nodes()):
        raise RuntimeError('Cơ sở dữ liệu cần cập nhật. Chạy RUN_NATIVE_WINDOWS.bat trước.')
    connection.close()
    return app


class Listener:
    """Hold the actual loopback port before starting the tunnel. Default closed."""
    app = None

    def __call__(self, environ, start_response):
        app = self.app
        if app is None:
            start_response('503 Service Unavailable', [('Cache-Control', 'no-store')])
            return [b'']
        return app(environ, start_response)


def serve(listener):
    from waitress import create_server
    server = create_server(listener, host='127.0.0.1', port=0, threads=6,
                           trusted_proxy='127.0.0.1', trusted_proxy_headers={'x-forwarded-proto'},
                           max_request_body_size=21 * 1024 * 1024, expose_tracebacks=False)
    threading.Thread(target=server.run, daemon=True).start()
    return server


def tunnel(binary, port):
    # Do not pass Django, database or mail credentials to cloudflared.
    env = {k: v for k, v in os.environ.items() if k.upper() in {
        'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'PATH', 'LOCALAPPDATA', 'USERPROFILE', 'APPDATA'}}
    return subprocess.Popen(
        [str(binary), 'tunnel', '--no-autoupdate', '--metrics', '127.0.0.1:0',
         '--url', f'http://127.0.0.1:{port}'],
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding='utf-8', errors='replace', env=env, creationflags=subprocess.CREATE_NO_WINDOW)


def address(process):
    events = queue.Queue()
    ready = threading.Event()

    def drain():
        for line in process.stdout:
            if not ready.is_set():
                if match := ADDRESS.search(line):
                    events.put(match.group())
                if 'Registered tunnel connection' in line:
                    events.put('connected')
        events.put(None)

    threading.Thread(target=drain, daemon=True).start()
    url = None
    connected = False
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        try:
            event = events.get(timeout=1)
        except queue.Empty:
            continue
        if event is None:
            break
        if event == 'connected':
            connected = True
        else:
            url = event
        if url and connected:
            ready.set()
            return url
    raise RuntimeError('Không tạo được đường hầm. Kiểm tra mạng và tệp config.yaml của cloudflared.')


def verify(url):
    """Probe the public entry page and confirm that the API is closed, without credentials."""
    deadline = time.monotonic() + 55
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url + '/', timeout=5) as response:
                if response.geturl() != url + '/' or b'/online/enter' not in response.read(16000):
                    raise RuntimeError('Trang bảo vệ không khớp. Đã dừng chia sẻ.')
            try:
                with urllib.request.urlopen(url + '/api/session', timeout=5):
                    raise RuntimeError('API chưa được bảo vệ. Đã dừng chia sẻ.')
            except urllib.error.HTTPError as exc:
                if exc.code == 403 and 'application/json' in exc.headers.get('Content-Type', ''):
                    return
                raise
        except OSError:
            time.sleep(2)
    raise RuntimeError('Chưa truy cập được địa chỉ HTTPS. Kiểm tra mạng hoặc DNS rồi mở lại START_ONLINE.bat.')


def main():
    print('Đang kiểm tra môi trường online và PostgreSQL…')
    binary = tools()
    prepare()
    if '--check' in sys.argv:
        application('https://check-only.trycloudflare.com')
        from django.core.management import call_command
        call_command('check', deploy=True)
        return
    from server_lifecycle import bind_server_lifetime
    bind_server_lifetime()
    listener = Listener()
    server = serve(listener)
    process = None
    try:
        print('Đang tạo đường dẫn HTTPS tạm và kiểm tra quyền truy cập…')
        process = tunnel(binary, server.effective_port)
        url = address(process)
        listener.app = application(url)
        verify(url)
        if '--smoke' in sys.argv:
            print('HTTPS OK. Trang lời mời hoạt động, API từ chối truy cập ẩn danh (403).')
            return
        from django.conf import settings
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

        class OwnerLink(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path != '/' or self.headers.get('Host') != local:
                    self.send_error(404)
                    return
                self.send_response(302)
                self.send_header('Location', url + '/#host=' + settings.ONLINE_HOST_KEY)
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Referrer-Policy', 'no-referrer')
                self.end_headers()

            def log_message(self, *args):
                pass

        with ThreadingHTTPServer(('127.0.0.1', 0), OwnerLink) as owner:
            local = f'127.0.0.1:{owner.server_port}'
            threading.Thread(target=owner.serve_forever, daemon=True).start()
            print(f'\nĐã kết nối {url}')
            print(f'Mở trên máy chủ: http://{local}/')
            print('Đăng nhập → chọn dự án → Quản lý → Thành viên → Mời qua liên kết / email.')
            print('Giữ cửa sổ này mở. Nhấn Ctrl+C để kết thúc phiên online.')
            os.startfile(f'http://{local}/')
            while process.poll() is None:
                time.sleep(1)
            raise RuntimeError('Cloudflare đã ngắt kết nối. Mở lại START_ONLINE.bat để tạo phiên mới.')
    finally:
        listener.app = None
        if process and process.poll() is None:
            process.terminate()
            process.wait(timeout=10)
        server.close()
        server.task_dispatcher.shutdown()
        print('Đã đóng phiên online.')


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
    except RuntimeError as exc:
        sys.exit(str(exc))
    except (OSError, subprocess.SubprocessError):
        sys.exit('Không thể khởi động online. Kiểm tra kết nối mạng và môi trường Windows.')
