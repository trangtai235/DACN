"""Optional real-browser smoke test against Django, using explicit synthetic fixtures."""
import json
import os
import subprocess
import time
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import skipUnless
from unittest.mock import patch
from django.conf import settings
from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import Client, override_settings
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from core.models import Project,Source,Comment
from integrations.models import ProviderConnection
from studio.models import Annotation, PredictionPair, ProjectLabel
from studio.services.adaptation import text_hash
from studio.services.projects import ensure


@skipUnless(os.environ.get('ANNOTAFLOW_PLAYWRIGHT_MODULE'), 'Set ANNOTAFLOW_PLAYWRIGHT_MODULE to an installed Playwright package path.')
@override_settings(DEBUG=True, ALLOWED_HOSTS=['localhost','127.0.0.1','testserver'], SESSION_COOKIE_SECURE=False, CSRF_COOKIE_SECURE=False)
class CollaborationBrowserTests(StaticLiveServerTestCase):
    def test_bulk_review_in_browser(self):
        self.run_bulk_review('bulk')

    def test_bulk_review_of_previously_labelled_source(self):
        self.run_bulk_review('repeat')

    def test_model_status_and_manual_review_in_queue(self):
        self.run_bulk_review('status')

    def run_bulk_review(self, mode):
        with TemporaryDirectory() as folder, override_settings(PRIVATE_DATA=Path(folder)), patch('core.services.jobs.dispatch'):
            users = ['bulk-owner', 'bulk-reviewer', 'bulk-judge']
            owner, _, _ = [User.objects.create_user(username=name) for name in users]
            self.client.force_login(owner)
            call_command('seed_collaboration_demo', owner=users[0], reviewer=users[1], judge=users[2], stdout=StringIO())
            if mode == 'status':
                run = Project.objects.get(owner=owner).auto_label_runs.latest('pk')
                first, second, third, fourth = run.pairs.order_by('pk')
                first.comment.text = 'Bình luận dài ' + 'nội dung thử nghiệm ' * 15 + 'đoạn cuối'
                first.comment.save()
                first.text = first.comment.text
                first.text_hash = text_hash(first.text, first.context)
                first.local_prediction = None
                first.branches['local'] = {'state':'missing'}
                first.save()
                second.local_prediction = second.api_prediction = None
                second.branches = {'local':{'state':'missing'}, 'api':{'state':'error','error':'HTTP 429'}}
                second.save()
                third.api_prediction = None
                third.branches['api'] = {'state':'missing'}
                third.save()
            if mode == 'repeat':
                project = Project.objects.get(owner=owner)
                pairs = project.auto_label_runs.latest('pk').pairs.order_by('pk')
                labels = {l.key: l for l in ProjectLabel.objects.filter(project=project)}
                for pair in pairs:
                    key = 'TOXIC' if '[hai model cùng sai]' in pair.text else 'NON_TOXIC'
                    Annotation.objects.create(comment=pair.comment, user=owner, label=labels[key],
                                              note='previous note', revision=3)
                previous = list(Annotation.objects.order_by('id').values())
            sessions = {'owner': self.client.cookies['sessionid'].value}
            result = subprocess.run(['node', str(settings.ROOT_DIR/'scripts/browser_collaboration.mjs'),
                                     self.live_server_url, mode], timeout=90, capture_output=True, text=True,
                                    encoding='utf-8', env={**os.environ, 'ANNOTAFLOW_BROWSER_SESSIONS': json.dumps(sessions)})
            self.assertEqual(result.returncode, 0, result.stdout+'\n'+result.stderr)
            self.assertIn('MODEL_STATUS_OK' if mode == 'status' else 'BULK_REVIEW_OK', result.stdout)
            if mode == 'repeat':
                self.assertEqual(list(Annotation.objects.order_by('id').values()), previous)
                self.assertEqual([p.decisions.get().history[-1]['action'] for p in pairs],
                                 ['bulk_accept', 'bulk_accept', 'bulk_reuse', 'bulk_accept'])

    def test_paired_decisions_and_budget_in_browser(self):
        def mock_translation(*args):
            time.sleep(.5)
            return 'Bản dịch thử nghiệm 😀 <script>không thực thi</script>'
        with TemporaryDirectory() as folder, override_settings(PRIVATE_DATA=Path(folder)), patch('core.services.jobs.dispatch'),patch('studio.api.translations.translate',side_effect=mock_translation) as translation:
            sessions={}
            for role in ('owner','reviewer','judge'):
                user=User.objects.create_user(username='browser-'+role)
                client=Client();client.force_login(user);sessions[role]=client.cookies['sessionid'].value
            call_command('seed_collaboration_demo',owner='browser-owner',reviewer='browser-reviewer',judge='browser-judge',stdout=StringIO())
            project=Project.objects.get(owner__username='browser-owner')
            disagreement = project.comments.select_related('source').get(text__contains='[bất đồng]')
            disagreement.context = 'Câu cha giả lập để người duyệt đọc'
            disagreement.save(update_fields=['context'])
            video = disagreement.source
            video.kind = 'youtube'
            video.metadata = {**video.metadata, 'title': 'Tiêu đề video thử nghiệm'}
            video.save(update_fields=['kind', 'metadata'])
            PredictionPair.objects.filter(comment=disagreement).update(
                context=disagreement.context, text_hash=text_hash(disagreement.text, disagreement.context),
            )
            provider=ProviderConnection.objects.create(project=project,name='Mock translation',kind='openai_compatible',base_url='https://api.openai.com/v1',model='fixture')
            prefs=ensure(project);prefs.active_connection=provider;prefs.save()
            source=Source.objects.create(project=project,name='Manual human fixture')
            Comment.objects.create(project=project,source=source,text='Mẫu gán thủ công trong kiểm thử Human-in-the-loop')
            env={**os.environ,'ANNOTAFLOW_BROWSER_SESSIONS':json.dumps(sessions)}
            result=subprocess.run(['node',str(settings.ROOT_DIR/'scripts/browser_collaboration.mjs'),self.live_server_url],
                                  env=env,capture_output=True,text=True,encoding='utf-8',timeout=120)
            self.assertEqual(result.returncode,0,result.stdout+'\n'+result.stderr)
            self.assertIn('BROWSER_SMOKE_OK',result.stdout)
            self.assertEqual(translation.call_count,1)
