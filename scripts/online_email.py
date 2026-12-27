"""Optional Gmail setup for the Windows online launcher only."""
from getpass import getpass
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import subprocess

SMTP = 'django.core.mail.backends.smtp.EmailBackend'


def account_file():
    return Path(os.environ['LOCALAPPDATA']) / 'AnnotaFlow' / 'gmail.json'


def protect(text, decrypt=False):
    # Windows PowerShell uses the current Windows user's DPAPI key. Secrets flow
    # over pipes only, never via a command line, project files or the clipboard.
    script = (
        "$ErrorActionPreference='Stop'; $value=[Console]::ReadLine(); "
        + ("$sec=ConvertTo-SecureString -String $value; "
           "[System.Net.NetworkCredential]::new('', $sec).Password"
           if decrypt else
           "ConvertTo-SecureString -String $value -AsPlainText -Force | ConvertFrom-SecureString")
    )
    ps = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    result = subprocess.run([str(ps), '-NoProfile', '-NonInteractive', '-Command', script],
                            input=text + '\n', text=True, encoding='ascii', timeout=15,
                            capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode or not result.stdout.strip():
        raise RuntimeError('Không đọc được cấu hình Gmail của tài khoản Windows này. Chạy lại CONFIG_EMAIL.bat.')
    return result.stdout.strip()


def load_mail():
    path = account_file()
    if path.exists():
        saved = json.loads(path.read_text(encoding='utf-8'))
        os.environ.update(EMAIL_BACKEND=SMTP, EMAIL_HOST='smtp.gmail.com', EMAIL_PORT='587',
                          EMAIL_USE_TLS='1', EMAIL_HOST_USER=saved['email'],
                          EMAIL_HOST_PASSWORD=protect(saved['password'], decrypt=True),
                          DEFAULT_FROM_EMAIL='AnnotaFlow <' + saved['email'] + '>')
    return os.getenv('EMAIL_BACKEND') == SMTP and bool(os.getenv('EMAIL_HOST'))


def configure():
    path = account_file()
    print('Cấu hình gửi lời mời từ Gmail trong phiên online. Không dùng mật khẩu đăng nhập.')
    print('Bật xác minh 2 bước cho tài khoản Google của người gửi.')
    print('Tạo mật khẩu ứng dụng tại https://myaccount.google.com/apppasswords')
    print('Máy sẽ kiểm tra đăng nhập với Gmail, không gửi thư thử.')
    email = input('Gmail người gửi (nhập XOA để gỡ cấu hình): ').strip().lower()
    if email == 'xoa':
        path.unlink(missing_ok=True)
        print('Đã gỡ cấu hình Gmail online trên máy này.')
        return
    if not re.fullmatch(r'[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}', email):
        raise ValueError('Email không hợp lệ.')
    password = getpass('Mật khẩu ứng dụng Google (nhập ẩn): ').replace(' ', '')
    if not re.fullmatch(r'[a-zA-Z0-9]{16}', password):
        raise ValueError('Mật khẩu ứng dụng Gmail cần 16 ký tự.')
    with smtplib.SMTP('smtp.gmail.com', 587, timeout=12) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(email, password)
    saved = {'email': email, 'password': protect(password)}
    path.parent.mkdir(exist_ok=True, parents=True)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(saved), encoding='utf-8')
    temp.replace(path)
    print('Đã kiểm tra Gmail. Mở lại START_ONLINE.bat để dùng cấu hình này.')
    print('Trong dự án, vào Thành viên và chọn Gửi lời mời. Các lời mời cũ sẽ không được tự gửi lại.')


if __name__ == '__main__':
    try:
        configure()
    except (KeyboardInterrupt, EOFError):
        print('Đã hủy.')
    except (ValueError, RuntimeError) as exc:
        print(exc)
    except smtplib.SMTPAuthenticationError:
        print('Gmail từ chối đăng nhập. Kiểm tra địa chỉ người gửi và mật khẩu ứng dụng 16 ký tự của tài khoản này.')
    except (OSError, smtplib.SMTPException, subprocess.SubprocessError):
        print('Không thể lưu cấu hình. Kiểm tra mạng, xác minh hai bước và mật khẩu ứng dụng Gmail.')
