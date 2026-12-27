"""Invite-only Windows profile. All users, addresses and mail in these tests are synthetic."""
import json
from email import message_from_bytes, policy
import os
import secrets
import subprocess
from smtplib import SMTPAuthenticationError
from unittest import skipUnless
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from core.models import Membership, Project
from studio.models import ProjectInvitation
from studio.online import COOKIE

HOST = secrets.token_urlsafe(32)
MAIL = 'student@example.test'
PROFILE = dict(
    ONLINE_MODE=True, ONLINE_HOST_KEY=HOST, DEBUG=False, REQUIRE_EMAIL_VERIFICATION=False,
    MIDDLEWARE=[*settings.MIDDLEWARE, 'studio.online.OnlineAccess'],
    EMAIL_BACKEND='django.core.mail.backends.filebased.EmailBackend', EMAIL_HOST='',
    SITE_URL='https://sample.trycloudflare.com',
)
SMTP = dict(EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend', EMAIL_HOST='smtp.example.test')


def project_fixture():
    cache.clear()
    owner = User.objects.create_user(username='owner', password='Test-Pass!47', email='host@example.test')
    project = Project.objects.create(name='Nhãn thử', owner=owner)
    Membership.objects.create(project=project, user=owner, role='manager')
    return project


@override_settings(**PROFILE)
class OnlineTests(TestCase):
    def setUp(self):
        self.project = project_fixture()
        self.client.post('/online/enter', {'kind': 'host', 'token': HOST})
        self.client.force_login(self.project.owner)
        self.guest = Client()

    def invite(self, **kwargs):
        payload = dict(project=self.project.pk, email=MAIL, **kwargs)
        result = self.client.post('/api/studio/invite', json.dumps(payload), content_type='application/json')
        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.json()['url'].startswith(settings.SITE_URL + '/#invite='))
        return result.json()

    def enter(self, invite, client=None):
        token = invite['url'].split('=')[1]
        return (client or self.guest).post('/online/enter', {'kind': 'invite', 'token': token})

    def test_gate_requires_valid_token_csrf_and_session(self):
        c = Client(enforce_csrf_checks=True)
        self.assertContains(c.get('/'), 'Tham gia dự án')
        self.assertEqual(c.get('/api/session').status_code, 403)
        self.assertEqual(c.get('/admin/').status_code, 404)
        self.assertEqual(c.post('/online/enter', {'kind': 'host', 'token': HOST}).status_code, 403)
        csrf = c.cookies['csrftoken'].value
        self.assertEqual(c.post('/online/enter', {'kind': 'host', 'token': 'x'*43, 'csrfmiddlewaretoken': csrf}).status_code, 403)
        response = c.post('/online/enter', {'kind': 'host', 'token': HOST, 'csrfmiddlewaretoken': csrf})
        self.assertTrue(response.cookies[COOKIE]['secure'])
        self.assertTrue(response.cookies[COOKIE]['httponly'])
        self.assertNotIn(HOST, response.cookies[COOKIE].value)
        self.assertIsNone(c.get('/api/session').json()['user'])
        self.assertEqual(c.get('/api/bootstrap').status_code, 401)
        with override_settings(ONLINE_HOST_KEY=secrets.token_urlsafe(32)):
            self.assertEqual(c.get('/api/session').status_code, 403)

    def test_no_smtp_does_not_report_a_file_as_delivered(self):
        with patch('studio.api.projects.send_mail') as send:
            result = self.invite(send_email=True)
            send.assert_not_called()
        self.assertFalse(result['email_sent'])
        self.assertEqual(result['delivery'], 'unavailable')

    @override_settings(**SMTP)
    def test_link_only_never_sends_mail(self):
        with patch('studio.api.projects.send_mail') as send:
            for result in (self.invite(send_email=False), self.invite()):
                self.assertFalse(result['email_sent'])
                self.assertEqual(result['delivery'], 'link')
            send.assert_not_called()

    @override_settings(**SMTP)
    def test_smtp_sends_one_link_and_returns_link_when_rejected(self):
        with patch('studio.api.projects.send_mail', return_value=1) as send:
            result = self.invite(send_email=True)
            self.assertTrue(result['email_sent'])
            send.assert_called_once()
            self.assertEqual(send.call_args.args[3], [MAIL])
            self.assertIn(result['url'], send.call_args.args[1])
            self.assertNotIn(HOST, send.call_args.args[1])
        with patch('studio.api.projects.send_mail', side_effect=SMTPAuthenticationError(535, b'private')):
            result = self.invite(send_email=True)
        self.assertEqual(result['delivery'], 'failed')
        self.assertNotIn('private', str(result))
        self.assertEqual(self.enter(result).status_code, 200)

    def test_revocation_expiry_and_wrong_account(self):
        result = self.invite()
        with override_settings(SITE_URL='https://another-session.trycloudflare.com'):
            self.assertEqual(self.enter(result, Client()).status_code, 403)
        self.assertEqual(self.enter(result).status_code, 200)
        self.assertEqual(self.guest.post('/api/login', {'username':'owner', 'password':'Test-Pass!47'}).status_code, 403)
        self.assertEqual(self.guest.post('/api/register', {'email':'someone@example.test'}).status_code, 403)
        record = ProjectInvitation.objects.get(pk=result['id'])
        record.revoked = True
        record.save()
        self.assertEqual(self.guest.get('/api/session').status_code, 403)
        self.assertEqual(self.enter(result, Client()).status_code, 403)
        record.revoked = False
        record.expires_at = timezone.now()
        record.save()
        self.assertEqual(self.enter(result, Client()).status_code, 403)

    def test_member_accepts_once_then_loses_access_when_removed(self):
        result = self.invite()
        self.assertEqual(self.enter(result).status_code, 200)
        register = dict(username='guest', first_name='Người mới', email=MAIL,
                        password='Test!4-Letter-47', password_confirm='Test!4-Letter-47')
        self.assertEqual(self.guest.post('/api/register', register).status_code, 201)
        guest = User.objects.get(username='guest')
        self.assertFalse(Membership.objects.filter(user=guest).exists())
        payload = {'token': result['url'].split('=')[1]}
        self.assertEqual(self.guest.post('/api/studio/accept-invite', payload).status_code, 200)
        self.assertEqual(self.enter(result, Client()).status_code, 403)
        self.assertEqual(self.guest.post('/api/studio/accept-invite', payload).status_code, 400)
        self.assertEqual(self.guest.get('/api/session').status_code, 200)
        Membership.objects.get(project=self.project,user=guest,role='annotator').delete()
        self.assertEqual(self.guest.get('/api/session').status_code, 403)


@skipUnless(os.getenv('ANNOTAFLOW_PLAYWRIGHT_MODULE'), 'Set ANNOTAFLOW_PLAYWRIGHT_MODULE to run Chromium.')
@override_settings(**PROFILE)
class OnlineBrowserTest(StaticLiveServerTestCase):
    def test_invite_from_members_in_two_browsers(self):
        self.check_invitation(False)

    def test_automatic_email_in_two_browsers(self):
        self.check_invitation(True)

    def check_invitation(self, smtp):
        project = project_fixture()
        with override_settings(SITE_URL=self.live_server_url, **(SMTP if smtp else {})), \
                patch('smtplib.SMTP') as transport:
            result = subprocess.run(
                ['node', str(settings.ROOT_DIR/'scripts/browser_online.mjs'), self.live_server_url],
                env={**os.environ, 'ONLINE_TEST_KEY': HOST, 'TEST_SMTP': str(int(smtp))}, capture_output=True, text=True,
                timeout=80, encoding='utf-8')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        if smtp:
            sent = transport.return_value.sendmail
            sent.assert_called_once()
            _, recipients, raw = sent.call_args.args
            self.assertEqual(recipients, [MAIL])
            letter = message_from_bytes(raw, policy=policy.default)
            self.assertIn(project.name, letter['Subject'])
            self.assertIn(self.live_server_url + '/#invite=', letter.get_content())
            self.assertNotIn(HOST, letter.get_content())
        else:
            transport.assert_not_called()
        self.assertTrue(Membership.objects.filter(project=project, user__email=MAIL, role='annotator').exists())
