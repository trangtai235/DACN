"""Real Django UI, synthetic model responses, no provider calls."""
import os
import subprocess
from unittest import skipUnless
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.test import Client, override_settings

from core.models import Comment, Membership, Project, Source
from experiments.models import ReferenceLabel
from integrations.models import ProviderConnection
from integrations.secrets import encrypt
from studio.models import Annotation, GoldAnnotation
from studio.services.collaboration import run_branch, start_run
from studio.services.projects import ensure


@skipUnless(os.environ.get('ANNOTAFLOW_PLAYWRIGHT_MODULE'), 'Playwright is optional.')
@override_settings(DEBUG=True, ALLOWED_HOSTS=['localhost', '127.0.0.1', 'testserver'],
                   SESSION_COOKIE_SECURE=False, CSRF_COOKIE_SECURE=False)
class ContextStudyBrowserTests(StaticLiveServerTestCase):
    @patch('core.services.jobs.dispatch')
    def test_wait_for_predictions_retry_and_background(self, dispatch):
        from studio.services.collaboration import run_progress
        owner = User.objects.create_user(username='progress-owner')
        client = Client()
        client.force_login(owner)
        project = Project.objects.create(owner=owner, name='Kiểm thử tiến độ', is_demo=True)
        Membership.objects.create(project=project, user=owner, role='manager')
        prefs = ensure(project)
        provider = ProviderConnection.objects.create(project=project, name='Offline fixture', kind='openai_compatible',
            model='fixture', encrypted_key=encrypt('fixture-only'), base_url='https://api.example.com/v1')
        prefs.active_connection = provider
        prefs.save()
        source = Source.objects.create(project=project, name='Video kiểm thử')
        for i in range(3):
            Comment.objects.create(project=project, source=source, text=f'Kiểm thử {i}')
        start_run(project, owner, {'connection_id':provider.pk, 'model_id':None, 'llm_first':True})
        ok = {'label':'NON_TOXIC'}
        from integrations.providers.base import RateLimitError
        from types import SimpleNamespace
        rate = RateLimitError(SimpleNamespace(headers={'Retry-After': '7'}))
        responses = [rate] * 3 + [ValueError('HTTP 503'), ok, ok, ok, ok, ok, ok]

        # Let the browser see a queued snapshot, then finish the real worker with synthetic results.
        def progress_then_work(run, scope):
            progress = run_progress(run, scope)
            if run.llm_job.status == 'queued':
                run_branch(run.llm_job, {'run_id':run.pk, 'branch':'api'})
                run.llm_job.status = 'complete'
                run.llm_job.save(update_fields=['status'])
            return progress

        env = {**os.environ, 'ANNOTAFLOW_STUDY_SESSION': client.cookies['sessionid'].value}
        with patch('studio.services.collaboration.run_progress',side_effect=progress_then_work), \
             patch('studio.services.collaboration.api_predict',side_effect=responses) as predict:
            result = subprocess.run(['node', str(settings.ROOT_DIR/'scripts/browser_run_progress.mjs'),
                                     self.live_server_url], env=env, capture_output=True, encoding='utf-8', timeout=100)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(predict.call_count, 10)
        self.assertEqual(Annotation.objects.count(), 2)

    @patch('core.services.jobs.dispatch')
    def test_llm_first_human_edits_and_report(self, dispatch):
        owner = User.objects.create_user(username='review-manager')
        client = Client()
        client.force_login(owner)
        project = Project.objects.create(owner=owner, name='Kiểm thử · Dữ liệu minh họa', is_demo=True)
        Membership.objects.create(project=project, user=owner, role='manager')
        prefs = ensure(project)
        provider = ProviderConnection.objects.create(project=project, name='Mock LLM', kind='openai_compatible',
            model='fixture', encrypted_key=encrypt('fixture-only'), base_url='https://api.example.com/v1')
        prefs.active_connection = provider
        prefs.save()
        source = Source.objects.create(project=project, name='Video mẫu', kind='youtube', external_id='test',
                                       metadata={'title': 'Tiêu đề thử nghiệm'})
        for i in range(2):
            c = Comment.objects.create(project=project, source=source, text=f'Phản hồi {i}', context='Mẫu cha')
            ReferenceLabel.objects.create(comment=c, label='NON_TOXIC', provenance='Test', created_by=owner)
        for with_context in (False, True):
            run = start_run(project, owner, {'model_id': None, 'connection_id': provider.pk,
                'use_context': with_context, 'context_fields': ['parent_comment', 'video_description'],
                'llm_first': True, 'few_shot': False})
            responses = [{'label': 'NON_TOXIC' if with_context else 'TOXIC'}, {'label': 'TOXIC'}]
            with patch('studio.services.collaboration.api_predict', side_effect=responses):
                run_branch(run.llm_job, {'run_id': run.pk, 'branch': 'api'})
            run.llm_job.status = 'complete'
            run.llm_job.save(update_fields=['status'])
        self.assertFalse(Annotation.objects.exists())
        fresh = Source.objects.create(project=project, name='Chưa gán', kind='text')
        item = Comment.objects.create(project=project, source=fresh, text='Bình luận mới')
        env = {**os.environ, 'ANNOTAFLOW_STUDY_SESSION': client.cookies['sessionid'].value,
               'ANNOTAFLOW_STUDY_SOURCE': str(source.pk), 'ANNOTAFLOW_FRESH_SOURCE': str(fresh.pk),
               'ANNOTAFLOW_FRESH_COMMENT': str(item.pk)}
        result = subprocess.run(['node', str(settings.ROOT_DIR/'scripts/browser_context_study.mjs'),
                                 self.live_server_url], env=env, capture_output=True, encoding='utf-8', timeout=90)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(ReferenceLabel.objects.get(comment=item).label, 'NON_TOXIC')
        self.assertEqual(Annotation.objects.filter(label__key='NON_TOXIC', assisted=True).count(), 2)
        self.assertFalse(GoldAnnotation.objects.exists())
        latest = project.auto_label_runs.latest('pk')
        self.assertFalse(latest.options['few_shot'])
        self.assertTrue(latest.options['llm_first'])
        self.assertEqual(latest.options['source_id'], source.pk)
        self.assertEqual(latest.pairs.count(), 2)
        self.assertEqual(latest.options['context_fields'], ['video_title', 'video_description'])
        self.assertFalse(latest.model_config)
