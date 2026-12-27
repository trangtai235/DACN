"""Isolated Windows demo profile. The native profile and database keys stay intact."""
import re
import secrets

from .settings import *

SITE_URL = os.environ['ANNOTAFLOW_ONLINE_URL']
if not re.fullmatch(r'https://[a-z0-9-]+\.trycloudflare\.com', SITE_URL):
    raise ImproperlyConfigured('Địa chỉ Cloudflare không hợp lệ.')

ONLINE_MODE = True
ONLINE_HOST_KEY = secrets.token_urlsafe(32)
DEBUG = False
JOB_RUNNER = 'threads'
ALLOWED_HOSTS = [SITE_URL.removeprefix('https://')]
CSRF_TRUSTED_ORIGINS = [SITE_URL]
SESSION_COOKIE_NAME = '__Host-annotaflow'
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
SECURE_SSL_REDIRECT = True
SECURE_HSTS_SECONDS = 3600
SECURE_REFERRER_POLICY = 'no-referrer'
EMAIL_TIMEOUT = 12
# Serve the versioned dist files, never stale copies from collectstatic.
STATIC_ROOT = None
WHITENOISE_USE_FINDERS = True
MIDDLEWARE = MIDDLEWARE.copy()
MIDDLEWARE.insert(MIDDLEWARE.index('django.contrib.auth.middleware.AuthenticationMiddleware') + 1,
                  'studio.online.OnlineAccess')

if REQUIRE_EMAIL_VERIFICATION and EMAIL_BACKEND != 'django.core.mail.backends.smtp.EmailBackend':
    raise ImproperlyConfigured('Cần cấu hình SMTP để xác minh email. Chạy CONFIG_EMAIL.bat.')
