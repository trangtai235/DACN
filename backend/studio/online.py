"""An invitation opens the sign-in screen. Only Django membership grants project access."""
import hashlib
import secrets

from django.conf import settings
from django.core import signing
from django.core.cache import cache
from django.http import HttpResponse, JsonResponse
from django.shortcuts import render
from django.utils import timezone
from django.utils.cache import add_never_cache_headers
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST

from core.models import Membership
from studio.models import ProjectInvitation

COOKIE = '__Host-annotaflow-entry'
INVALID = 'Liên kết không còn hiệu lực. Hãy xin người quản lý gửi lời mời mới.'


def denied(message=INVALID, status=403):
    return JsonResponse({'error': message}, status=status)


def too_many(request, limit):
    # Only the loopback tunnel reaches this listener. Bound counters to this process.
    ip = request.headers.get('CF-Connecting-IP', request.META.get('REMOTE_ADDR', ''))
    key = 'online:' + hashlib.sha256((ip + request.path).encode()).hexdigest()
    if cache.add(key, 1, timeout=60):
        return False
    try:
        return cache.incr(key) > limit
    except ValueError:  # entry expired between add and incr
        return False


@csrf_protect
@require_POST
def enter(request):
    if too_many(request, 25):
        return denied('Thử lại sau một phút.', 429)
    token = request.POST.get('token', '')
    if not token.isascii() or not 32 <= len(token) <= 128:
        return denied()
    if request.POST.get('kind') == 'host' and secrets.compare_digest(token, settings.ONLINE_HOST_KEY):
        grant = 'host'
    else:
        invitation = ProjectInvitation.objects.filter(
            token_hash=ProjectInvitation.digest(token), revoked=False,
            expires_at__gt=timezone.now(), accepted_at__isnull=True,
        ).only('pk', 'email').first()
        if not invitation:
            return denied()
        grant = invitation.pk
        if request.user.is_authenticated and request.user.email.lower() != invitation.email.lower():
            request.session.flush()
    response = JsonResponse({'ok': True})
    # New salt per launch. Never put the invitation or host key into the cookie.
    response.set_signed_cookie(COOKIE, str(grant), salt=settings.ONLINE_HOST_KEY,
                               secure=True, httponly=True, samesite='Lax')
    return response


class OnlineAccess:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.handle(request)
        add_never_cache_headers(response)
        response['X-Robots-Tag'] = 'noindex, nofollow'
        return response

    def handle(self, request):
        path = request.path_info
        if path == '/admin' or path.startswith('/admin/'):
            return HttpResponse(status=404)
        if path == '/online/enter':
            return enter(request)
        grant = request.get_signed_cookie(COOKIE, default='', salt=settings.ONLINE_HOST_KEY,
                                          max_age=7 * 86400)
        if grant.isdecimal():
            invite = ProjectInvitation.objects.filter(pk=grant, revoked=False, expires_at__gt=timezone.now()).first()
            if invite and invite.accepted_at and not Membership.objects.filter(
                    project_id=invite.project_id, user_id=invite.accepted_by_id).exists():
                invite = None
            if invite and request.user.is_authenticated and (
                    invite.email.lower() != request.user.email.lower() or
                    (invite.accepted_at and invite.accepted_by_id != request.user.pk)):
                if path != '/api/logout':
                    return denied('Đăng xuất rồi mở lại lời mời bằng đúng tài khoản.')
            if invite:
                request.online_invite = invite
            else:
                grant = ''
        if grant != 'host' and not hasattr(request, 'online_invite'):
            if path == '/' and request.method == 'GET':
                return render(request, 'studio/online_entry.html')
            return denied()
        if request.method == 'POST':
            if path in ('/api/login', '/api/register', '/api/studio/password/request',
                        '/api/studio/verify/send') and too_many(request, 10):
                return denied('Bạn đã thử nhiều lần. Vui lòng chờ một phút.', 429)
            if path in ('/api/studio/password/request', '/api/studio/verify/send') and not (
                    settings.EMAIL_BACKEND == 'django.core.mail.backends.smtp.EmailBackend' and settings.EMAIL_HOST):
                return denied('Máy chủ chưa cấu hình email. Liên hệ người quản lý dự án.', 503)
        return self.get_response(request)
