"""Local test model and scripted predictions only, with no external requests."""
import json
import os
import subprocess
from unittest import skipUnless
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.test import Client, override_settings

from core.models import Comment, Membership, Project, Source
from experiments.models import ModelRun
from integrations.models import ProviderConnection
from integrations.secrets import encrypt
from studio.models import Annotation
from studio.services.collaboration import run_progress, run_branch
from studio.services.projects import ensure
from tests.model_fixture import local_model_fixture


@skipUnless(os.environ.get('ANNOTAFLOW_PLAYWRIGHT_MODULE'), 'Playwright is optional.')
@override_settings(DEBUG=True, ALLOWED_HOSTS=['localhost','127.0.0.1','testserver'],
                   SESSION_COOKIE_SECURE=False, CSRF_COOKIE_SECURE=False)
class ModelRoutingBrowserTests(StaticLiveServerTestCase):
    @patch('core.services.jobs.dispatch')
    def test_group_selection_and_threshold(self, dispatch):
        owner = User.objects.create_user(username='routing-manager')
        client = Client()
        client.force_login(owner)
        project = Project.objects.create(owner=owner, name='So sánh mô hình', is_demo=True)
        Membership.objects.create(project=project, user=owner, role='manager')
        source = Source.objects.create(project=project, name='Video kiểm thử')
        for i in range(4):
            Comment.objects.create(project=project, source=source, text=f'Bình luận mẫu {i}')
        prefs = ensure(project)
        prefs.active_connection = ProviderConnection.objects.create(project=project, name='LLM thử nghiệm',
            kind='openai_compatible', model='fixture', encrypted_key=encrypt('test'), base_url='https://api.example.com/v1')
        def classify(project, texts, model_id):
            score = .95 if texts[0].endswith('0') else .65
            return [{'label':'NON_TOXIC','config_snapshot':{'confidence':score,'confidence_kind':'bio_word'}}]
        failures = iter(['HTTP 429', 'HTTP 503'])
        def api_response(connection, text, labels, **options):
            if text.endswith('3') and (failure := next(failures, None)):
                raise ValueError(failure)
            return {'label':'TOXIC' if text.endswith('2') else 'NON_TOXIC'}
        def finish_queued(run, scope):
            progress = run_progress(run,scope)
            # Finish only one worker per poll so the browser sees a Local-only result.
            for job in (run.local_job,run.llm_job):
                if job and job.status=='queued':
                    run_branch(job,json.loads(job.payload))
                    job.status='complete'
                    job.save(update_fields=['status'])
                    break
            return progress
        with local_model_fixture() as (path, report), \
             patch('studio.services.collaboration.run_progress',side_effect=finish_queued), \
             patch('studio.services.collaboration.local_predict',side_effect=classify), \
             patch('studio.services.collaboration.api_predict',side_effect=api_response) as predict:
            prefs.active_model = ModelRun.objects.create(project=project,name='Local thử nghiệm',
                state='ready',artifact_path=str(path),report=json.dumps(report))
            prefs.save()
            env={**os.environ,'ANNOTAFLOW_ROUTING_SESSION':client.cookies['sessionid'].value}
            result=subprocess.run(['node',str(settings.ROOT_DIR/'scripts/browser_routing.mjs'),self.live_server_url],
                                  env=env,capture_output=True,encoding='utf-8',timeout=140)
            self.assertEqual(result.returncode,0,result.stdout+result.stderr)
        self.assertEqual(predict.call_count,8)
        self.assertEqual(Annotation.objects.count(),2)
        self.assertEqual(project.auto_label_runs.latest('id').options['inference_mode'],'parallel')
