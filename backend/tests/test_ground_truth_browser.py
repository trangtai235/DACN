"""End-to-end review with three isolated browser sessions and saved fixtures only."""
import json
import os
import subprocess
from unittest import skipUnless

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.test import Client, override_settings

from core.models import Comment, Job, Membership, Prediction, Project, Source
from studio.models import AIExposure, AutoLabelRun, PredictionPair, ReferenceSet
from studio.services.adaptation import current_schema, text_hash
from studio.services.projects import ensure


@skipUnless(os.environ.get('ANNOTAFLOW_PLAYWRIGHT_MODULE'), 'Playwright is optional.')
@override_settings(DEBUG=True, ALLOWED_HOSTS=['localhost','127.0.0.1','testserver'],
                   SESSION_COOKIE_SECURE=False, CSRF_COOKIE_SECURE=False)
class GroundTruthBrowserTests(StaticLiveServerTestCase):
    def test_blind_review_and_export(self):
        self.review('blind')

    def test_exposed_manager_judges(self):
        self.review('exposed')

    def test_two_people_cannot_fill_three_roles(self):
        self.review('shortage')

    def test_two_unexposed_readers_still_need_a_judge(self):
        self.review('two-readers')

    def review(self, mode):
        owner, a, b = [User.objects.create_user(username=u) for u in ('Manager','Reader1','Reader2')]
        project = Project.objects.create(owner=owner, name='Dự án YouTube')
        ensure(project)
        sessions = []
        for u in (owner,a,b):
            Membership.objects.create(user=u,project=project,role='manager' if u==owner else 'annotator')
            c=Client()
            c.force_login(u)
            sessions.append([u.pk,c.cookies['sessionid'].value])
        source = Source.objects.create(project=project,name='Bình luận video')
        job=Job.objects.create(project=project,actor=owner,kind='paired_predict',status='complete')
        run=AutoLabelRun.objects.create(project=project,actor=owner,schema=current_schema(project),
                                        local_job=job,llm_job=job)
        for i in range(2):
            c=Comment.objects.create(project=project,source=source,text='Phản hồi '+str(i),context='Bình luận ban đầu')
            local=Prediction.objects.create(comment=c,provider='local',model_version='Local fixture',label='TOXIC')
            api=Prediction.objects.create(comment=c,provider='api',model_version='API fixture',label='NON_TOXIC')
            PredictionPair.objects.create(run=run,comment=c,text=c.text,context=c.context,text_hash=text_hash(c.text,c.context),
                local_prediction=local,api_prediction=api,branches={'local':{'state':'complete'},'api':{'state':'complete'}})
        if mode in ('exposed', 'shortage'):
            AIExposure.objects.create(comment=c,user=owner)
        shortage = mode in ('shortage', 'two-readers')
        if shortage:
            Membership.objects.filter(user=b,project=project).delete()
        fixture = {'sessions':sessions,'source':source.pk,'mode':mode}
        result=subprocess.run(['node',str(settings.ROOT_DIR/'scripts/browser_ground_truth.mjs'),self.live_server_url],
            env={**os.environ,'GT_FIXTURE':json.dumps(fixture)},capture_output=True,encoding='utf-8',timeout=110)
        self.assertEqual(result.returncode,0,result.stdout+result.stderr)
        dataset = ReferenceSet.objects.get()
        self.assertEqual(dataset.status,'draft' if shortage else 'locked')
        self.assertEqual(dataset.judge_prior_exposure, mode == 'exposed')
        self.assertEqual(Prediction.objects.count(),4)
