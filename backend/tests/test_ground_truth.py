import io
import json
from unittest.mock import patch
from zipfile import ZipFile
from hashlib import sha256

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from openpyxl import load_workbook

from core.models import Comment, Job, Membership, Prediction, Project, Source
from experiments.models import ReferenceLabel
from studio.models import AIExposure, Annotation, AutoLabelRun, PredictionPair, ReferenceSet
from studio.services.adaptation import current_schema, checksum, text_hash
from studio.services.projects import ensure


class ReferenceTests(TestCase):
    def setUp(self):
        self.owner, self.a, self.b, self.other = [User.objects.create_user(username=u)
                                                  for u in ('manager','A','B','other')]
        self.project = Project.objects.create(name='Ground Truth', owner=self.owner)
        ensure(self.project)
        for u in (self.owner,self.a,self.b):
            Membership.objects.create(project=self.project, user=u, role='manager' if u==self.owner else 'annotator')
        self.source = Source.objects.create(name='Video', project=self.project)
        self.comments = [Comment.objects.create(source=self.source, project=self.project, text='=test'+str(i),
                                                 context='parent') for i in range(4)]
        self.root = '/api/studio/ground-truth'
        self.query = '?project='+str(self.project.pk)
        self.client.force_login(self.owner)
        resp = self.post('/create', name='Test',source=self.source.pk)
        self.assertEqual(resp.status_code,200,resp.content)
        self.d = ReferenceSet.objects.get(pk=resp.json()['id'])
        self.path = '/'+str(self.d.pk)
        self.roles = dict(reader_a=self.a.pk,reader_b=self.b.pk,judge=self.owner.pk)

    def post(self, path, **payload):
        return self.client.post(self.root+path,json.dumps({'project':self.project.pk,**payload}),
                                content_type='application/json')

    def get(self, end=''):
        return self.client.get(self.root+self.path+end+self.query)

    def change(self, action, **values):
        return self.post(self.path+'/change',action=action,**values)

    def assign(self):
        resp = self.change('assign',**self.roles)
        self.assertEqual(resp.status_code,200,resp.content)

    def ballot(self,user,labels,exposed=False):
        self.client.force_login(user)
        for label in labels:
            d = self.get().json()
            self.assertNotIn('predictions',d)
            self.assertNotIn('vote_a',d)
            self.assertNotIn('archived',d['item'])
            self.assertEqual(set(d['item']),{'id','code','text','context'})
            result = self.change('vote',label=label,item=d['item']['id'],note='Lý do',
                                 independent=not exposed,acknowledge_prior_exposure=exposed)
            self.assertEqual(result.status_code,200,result.content)
        self.assertNotIn('item',self.get().json())

    def complete(self):
        self.assign()
        self.ballot(self.a,['TOXIC','TOXIC','NON_TOXIC','NON_TOXIC'])
        self.ballot(self.b,['TOXIC','NON_TOXIC','TOXIC','NON_TOXIC'])
        self.client.force_login(self.owner)
        detail = self.get().json()
        self.assertEqual(detail['agreement']['agreement'],0.5)
        self.assertEqual(detail['agreement']['kappa'],0)
        self.assertEqual(detail['progress']['checks'],1)
        self.assertEqual(self.change('lock').status_code,400)
        self.assertEqual(self.change('vote',item=detail['item']['id'],label='TOXIC',independent=True).status_code,400)
        self.ballot(self.owner,['NON_TOXIC']*3)
        self.assertEqual(self.change('lock').status_code,200)
        self.d.refresh_from_db()

    def test_roles_visibility_and_single_submission(self):
        self.assertEqual(self.change('assign',**{**self.roles,'judge':self.a.pk}).status_code,400)
        self.assertEqual(self.get('/results').status_code,403)
        self.assign()
        self.assertEqual(self.get('/results').status_code,403)
        self.client.force_login(self.other)
        self.assertEqual(self.get().status_code,404)
        self.client.force_login(self.a)
        self.assertTrue(self.client.get('/api/studio/collaboration'+self.query).json()['blind'])
        item = self.get().json()['item']['id']
        self.assertEqual(self.change('vote',item=item,label='TOXIC').status_code,400)
        self.assertEqual(self.change('vote',item=item,label='invalid',independent=True).status_code,400)
        self.assertEqual(self.change('vote',item=item,label='TOXIC',independent=True).status_code,200)
        self.assertEqual(self.change('vote',item=item,label='NON_TOXIC',independent=True).status_code,400)
        self.assertEqual(self.change('lock').status_code,403)
        self.client.force_login(self.owner)
        self.assertEqual(self.change('cancel').status_code,200)
        self.assertEqual(self.change('lock').status_code,400)

    def test_prior_exposure_and_sample_scope(self):
        AIExposure.objects.create(comment=self.comments[0],user=self.a)
        self.assertIn(self.a.pk,self.get().json()['seen'])
        self.assertEqual(self.change('assign',**self.roles).status_code,400)
        self.assertEqual(self.post('/create',name='Large',source=self.source.pk,size=5).status_code,400)
        sample = self.post('/create',name='Small',source=self.source.pk,size=2).json()
        self.assertEqual(ReferenceSet.objects.get(pk=sample['id']).items.count(),2)

    def test_prior_manager_as_judge_is_disclosed_and_not_a_reader(self):
        AIExposure.objects.create(comment=self.comments[0],user=self.owner)
        options = self.get().json()['eligibility']
        self.assertCountEqual(options['readers'], [self.a.id, self.b.id])
        self.assertCountEqual(options['judges'], [self.owner.id, self.a.id, self.b.id])
        invalid = dict(self.roles, reader_a=self.owner.id, judge=self.a.id)
        self.assertEqual(self.change('assign', **invalid).status_code, 400)
        self.assign()
        self.assertNotIn('item', self.get().json())
        self.ballot(self.a, ['TOXIC','TOXIC','NON_TOXIC','NON_TOXIC'])
        self.client.force_login(self.owner)
        self.assertNotIn('item', self.get().json())
        self.ballot(self.b, ['TOXIC','NON_TOXIC','TOXIC','NON_TOXIC'])
        self.client.force_login(self.owner)
        detail = self.get().json()
        self.assertTrue(detail['judge_prior_exposure'])
        self.assertEqual(detail['agreement']['same'], 2)
        self.assertEqual(detail['progress']['remaining'], 3)
        vote = {'item':detail['item']['id'], 'label':'NON_TOXIC'}
        self.assertEqual(self.change('vote', **vote, note='Lý do', independent=True).status_code, 400)
        self.assertEqual(self.change('vote', **vote, acknowledge_prior_exposure=True).status_code, 400)
        self.ballot(self.owner, ['NON_TOXIC']*3, exposed=True)
        self.assertEqual(self.change('lock').status_code, 200)
        # Disclosure is retained even if the original exposure record is no longer available.
        AIExposure.objects.filter(user=self.owner).delete()
        run = self.run_with_predictions('A')
        url = self.root+self.path+'/results'+self.query+f'&runs={run.pk}'
        report = self.client.get(url).json()
        self.assertTrue(report['judge_prior_exposure'])
        self.assertEqual(report['agreement']['agreement'], 0.5)
        book = load_workbook(io.BytesIO(self.client.get(url+'&format=xlsx').content))
        info = dict(list(book['Tổng quan'].values)[1:])
        self.assertIs(info['Người phân xử từng xem gợi ý AI hoặc nhãn cũ'], True)
        self.assertIn('thiên lệch', info['Lưu ý khi diễn giải'])
        new = self.change('version').json()
        self.assertFalse(ReferenceSet.objects.get(pk=new['id']).judge_prior_exposure)
        self.d.refresh_from_db()
        self.assertTrue(self.d.judge_prior_exposure)

    def test_judge_exception_requires_current_manager_access(self):
        AIExposure.objects.create(comment=self.comments[0],user=self.a)
        roles = dict(self.roles, judge=self.a.id, reader_a=self.owner.id)
        self.assertNotIn(self.a.id, self.get().json()['eligibility']['judges'])
        self.assertEqual(self.change('assign', **roles, judge_prior_exposure=True).status_code, 400)
        member = Membership.objects.filter(project=self.project,user=self.a)
        member.update(role='manager')
        self.assertEqual(self.change('assign', **roles).status_code, 200)
        self.ballot(self.owner, ['TOXIC']*4)
        self.ballot(self.b, ['NON_TOXIC']*4)
        self.client.force_login(self.a)
        item = self.get().json()['item']['id']
        member.update(role='annotator')
        vote = dict(item=item,label='TOXIC',note='Lý do',acknowledge_prior_exposure=True)
        self.assertEqual(self.change('vote', **vote).status_code, 403)

    def test_exposure_after_assignment_cannot_be_waived(self):
        self.assign()
        self.assertFalse(self.get().json()['judge_prior_exposure'])
        self.ballot(self.a, ['TOXIC']*4)
        self.ballot(self.b, ['NON_TOXIC']*4)
        self.client.force_login(self.owner)
        AIExposure.objects.create(comment=self.comments[0],user=self.owner)
        vote = dict(item=self.get().json()['item']['id'],label='TOXIC',note='Lý do')
        self.assertEqual(self.change('vote', **vote, independent=True, acknowledge_prior_exposure=True).status_code, 400)

    def test_inactive_or_busy_members_are_excluded(self):
        self.b.is_active = False
        self.b.save()
        choices = self.get().json()['eligibility']
        self.assertEqual(choices['inactive'], [self.b.id])
        self.assertNotIn(self.b.id, choices['judges'])
        self.assertEqual(self.change('assign', **self.roles).status_code, 400)
        self.b.is_active = True
        self.b.save()
        other = self.post('/create',name='Other',source=self.source.pk).json()['id']
        ReferenceSet.objects.filter(pk=other).update(status='active',reader_a=self.a)
        self.assertEqual(self.get().json()['eligibility']['busy'], [self.a.id])
        self.assertEqual(self.change('assign', **self.roles).status_code, 400)

    def test_assigned_reader_cannot_open_ai_or_accept_in_bulk(self):
        run = self.run_with_predictions('A')
        self.assign()
        self.client.force_login(self.a)
        base = '/api/studio/collaboration/'
        pair = base+'pairs/'+str(run.pairs.first().pk)
        self.assertEqual(self.client.get(pair).status_code,403)
        self.assertEqual(self.client.post(pair+'/expose',{}).status_code,403)
        self.assertEqual(self.client.post(base+f'runs/{run.pk}/accept-suggestions',{}).status_code,403)
        self.assertFalse(Annotation.objects.exists())

    def test_cross_project_source_and_archive_are_rejected(self):
        other=Project.objects.create(name='Other',owner=self.other)
        src=Source.objects.create(project=other,name='Another project')
        self.assertEqual(self.post('/create',name='Cross project',source=src.id).status_code,404)
        run=AutoLabelRun.objects.create(actor=self.other,project=other,schema=current_schema(other))
        self.assertEqual(self.post('/create',name='Cross project',mode='archive',run=run.pk).status_code,404)

    def run_with_predictions(self,arm):
        opts = {'use_context':True,'few_shot':False,'prompt_version':'v1',
                'context_fields':['video_title']+(['parent_comment'] if arm=='B' else [])}
        job = Job.objects.create(project=self.project, actor=self.owner, kind='paired_predict',status='complete')
        run = AutoLabelRun.objects.create(project=self.project, actor=self.owner, schema=self.d.schema,
                                          options=opts, llm_job=job,local_job=job if arm=='A' else None)
        for i,c in enumerate(self.comments):
            context = {'video_title':'Video'}
            if arm=='B':
                context['parent_comment'] = c.context
            api = Prediction.objects.create(comment=c,provider='api',model_version='test',input_tokens=4,
                    label='TOXIC' if (i==1 and arm=='A') or (i==2 and arm=='B') else 'NON_TOXIC',
                    config_snapshot={'context_snapshot':context})
            local = Prediction.objects.create(comment=c,provider='local',model_version='test-local',
                                               label='TOXIC') if arm=='A' and i<3 else None
            PredictionPair.objects.create(run=run,comment=c,api_prediction=api,local_prediction=local,
                    text=c.text,context=c.context,text_hash=text_hash(c.text,c.context),
                    branches={'api':{'state':'complete'},'local':{'state':'complete' if local else 'error'}})
        return run

    def test_locked_comparison_matrix_and_excel(self):
        self.complete()
        self.assertEqual(self.change('vote').status_code,403)
        self.assertEqual(self.change('cancel').status_code,400)
        a,b = self.run_with_predictions('A'),self.run_with_predictions('B')
        url = self.root+self.path+'/results'+self.query+f'&runs={a.pk},{b.pk}'
        r = self.client.get(url).json()
        self.assertFalse(r['judge_prior_exposure'])
        self.assertEqual((r['common'],r['n'],r['ab']['n']),(3,4,4))
        self.assertEqual(r['scores']['Local']['missing'],1)
        self.assertEqual(sum(map(sum,r['scores']['A']['metrics']['confusion_matrix'])),3)
        self.assertTrue(r['ab']['parent_only'])
        self.assertEqual((r['ab']['fixed'],r['ab']['harmed']),(1,1))
        self.assertEqual(r['ab']['A']['input'],16)
        self.assertEqual(r['agreement']['different'],2)
        book = load_workbook(io.BytesIO(self.client.get(url+'&format=xlsx').content))
        self.assertEqual(len(book.sheetnames),7)
        self.assertNotEqual(book['Chi tiết']['C2'].data_type,'f')
        b.pairs.filter(comment=self.comments[0]).update(text='changed')
        self.assertEqual(self.client.get(url).json()['common'],2)
        self.assertFalse(Annotation.objects.exists())
        self.assertFalse(ReferenceLabel.objects.exists())
        self.assertEqual(self.change('version').status_code,200)
        self.assertEqual(self.change('version').status_code,400)
        self.assertEqual(self.d.successor.items.filter(final_label='').count(),4)
        self.assertEqual(self.d.items.filter(final_label='').count(),0)
        self.client.force_login(self.a)
        self.assertEqual(self.client.get(url).status_code,403)

    def test_archive_without_live_comments(self):
        triples = [[i,'Reply '+str(i),'Parent'] for i in range(101,123)]
        run = AutoLabelRun.objects.create(project=self.project,actor=self.owner,schema=self.d.schema,
               items=[dict(id=i,text=t,context=c) for i,t,c in triples])
        raw = '\n'.join(json.dumps(dict(id=i,arm=arm,label='TOXIC' if i==101 and arm=='A' else 'NON_TOXIC',
                   input_tokens=2,output_tokens=1,model='mock',prompt_sha256='fixture'))
                   for i,_,_ in triples for arm in ('A','B')).encode()
        archive = io.BytesIO()
        with ZipFile(archive,'w') as z:
            z.writestr('Ngu_canh_LLM/doi_chieu_ab.jsonl',raw)
        def upload():
            return self.client.post(self.root+'/create',dict(project=self.project.pk,name='Archive',
                     mode='archive',run=run.pk,archive=SimpleUploadedFile('archive.zip',archive.getvalue())))
        self.assertEqual(upload().status_code,400)
        with patch('studio.services.reference_archive.STUDY',sha256(raw).hexdigest()), \
             patch('studio.services.reference_archive.SAMPLES',checksum(triples)):
            self.path='/'+str(upload().json()['id'])
            run.items[0]['text']='changed'
            run.save()
            self.assertEqual(upload().status_code,400)
        self.assign()
        for user in (self.a,self.b):
            self.ballot(user,['NON_TOXIC']*22)
        self.ballot(self.owner,['NON_TOXIC']*3)
        self.assertEqual(self.change('lock').status_code,200)
        result=self.get('/results').json()
        self.assertEqual(result['common'],22)
        self.assertEqual(result['ab']['fixed'],1)
        self.assertIsNone(result['agreement']['kappa'])
        self.assertEqual(result['scores']['B']['metrics']['accuracy'],1)
        self.assertFalse(Prediction.objects.exists())
