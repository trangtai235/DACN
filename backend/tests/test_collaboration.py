"""M1–M3 integration tests. Synthetic outcomes are fixtures, never study results."""
import json
from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from django.contrib.auth.models import User
from django.test import TestCase, override_settings
from django.utils import timezone
from core.models import Project, Membership, Source, Comment, Prediction, Job
from experiments.models import ModelRun, ReferenceLabel
from integrations.models import ProviderConnection
from studio.models import (AutoLabelRun, ProjectLabel, Annotation, GoldAnnotation, AIExposure, PairDecision,
                           FeedbackApproval, DataPartition, FeedbackDataset)
from studio.services.projects import ensure
from studio.services.adaptation import (current_schema, compatibility, retrieve, text_hash, freeze_dataset,
                                        eligible_feedback)
from studio.services.collaboration import start_run, run_branch, pair_state, decision
from reviewing.models import ReviewTask, ReviewRun
from reviewing import paired


class CollaborationTests(TestCase):
    def setUp(self):
        self.users = [User.objects.create_user(username='paired-' + str(i)) for i in range(3)]
        self.owner, self.reviewer, self.judge = self.users
        self.project = Project.objects.create(name='M1–M3 fixtures', owner=self.owner, is_demo=True)
        for user in self.users: Membership.objects.create(project=self.project, user=user, role='manager' if user != self.reviewer else 'annotator')
        ensure(self.project)
        self.source = Source.objects.create(project=self.project, name='Video fixture')
        self.comment = Comment.objects.create(project=self.project, source=self.source, text='thank you friend')
        self.model = ModelRun.objects.create(project=self.project, name='Mock local', artifact_path='unused', report=json.dumps({'label_keys': ['NON_TOXIC', 'TOXIC']}))
        self.connection = ProviderConnection.objects.create(project=self.project, name='Mock remote', model='fixture', kind='openai_compatible', base_url='https://api.openai.com/v1')
        self.client.force_login(self.owner)

    def post(self, path, **payload):
        return self.client.post('/api/' + path, json.dumps(payload), content_type='application/json')

    def batch(self, **extra):
        with patch('studio.services.collaboration.artifact_digest', return_value='fixed-digest'):
            return start_run(self.project, self.owner, {'model_id': self.model.pk, 'connection_id': self.connection.pk, **extra})

    def execute(self, batch, order=('local', 'api'), local='NON_TOXIC', api='TOXIC'):
        with patch('studio.services.collaboration.artifact_digest', return_value='fixed-digest'), \
             patch('studio.services.collaboration.artifact_signature', return_value=()), \
             patch('studio.services.collaboration.local_predict', return_value=[{'label': local, 'spans': [], 'model_version': 'fixture'}]), \
             patch('studio.services.collaboration.api_predict', return_value={'label': api, 'spans': []}):
            for branch in order:
                run_branch(batch.local_job if branch == 'local' else batch.llm_job, {'run_id': batch.pk, 'branch': branch})
        return batch.pairs.get(comment=self.comment)

    def confirm(self, pair, user=None, label='NON_TOXIC'):
        user = user or self.owner
        if pair_state(pair) == 'disagreement':
            d = decision(pair.id, user, {'action': 'preliminary', 'label': label})
            return decision(pair.id, user, {'action': 'confirm', 'label': label, 'revision': d.revision})
        return decision(pair.id, user, {'action': 'confirm', 'label': label})

    def approve_feedback(self, comment, schema, label):
        batch = self.batch(comment_ids=[comment.pk], model_id=None, connection_id=None)
        d = decision(batch.pairs.get().pk, self.owner, {'action': 'confirm', 'label': label})
        return FeedbackApproval.objects.create(comment=comment, schema=schema, decision=d, decision_revision=d.revision,label=label, text=comment.text,
            text_hash=text_hash(comment.text, comment.context), source_id_snapshot=comment.source_id, approved_by=self.owner)

    def test_reference_set_holds_out_entire_source_from_feedback(self):
        schema = current_schema(self.project)
        self.approve_feedback(self.comment,schema,'NON_TOXIC')
        self.assertEqual(len(eligible_feedback(self.project,schema)),1)
        result = self.post('studio/ground-truth/create',project=self.project.pk,name='Holdout',source=self.source.pk)
        self.assertEqual(result.status_code,200)
        self.assertEqual(eligible_feedback(self.project,schema),[])
        self.assertEqual(retrieve(self.project,schema,self.comment),[])
        self.post(f"studio/ground-truth/{result.json()['id']}/change",project=self.project.pk,action='cancel')
        self.assertEqual(len(eligible_feedback(self.project,schema)),1)

    def test_bulk_accept_conflicts_are_explicit_scoped_and_assisted(self):
        from studio.services.experiment_reports import review_impact
        second = Source.objects.create(project=self.project, name='Other video')
        Comment.objects.create(project=self.project, source=second, text='Another comment')
        run = self.batch()
        pair = self.execute(run)
        path = f'studio/collaboration/runs/{run.pk}'
        rows = self.client.get('/api/'+path).json()['rows']
        selection = [{'id': row['id'], 'kind': row['bulk_kind']} for row in rows]
        self.assertEqual([i['kind'] for i in selection], ['disagreement', 'disagreement'])
        endpoint = path+'/accept-suggestions'
        self.assertEqual(self.post(endpoint, source_id=self.source.id, selection=selection, conflict='api').status_code, 400)
        self.assertEqual(self.post(endpoint, source_id=None, selection=selection).json()['accepted'], [])
        self.assertFalse(Annotation.objects.exists())
        for item, branch, label in zip(selection, ['local','api'], ['NON_TOXIC','TOXIC']):
            result = self.post(endpoint, source_id=None, selection=[item], conflict=branch, label='invalid').json()
            self.assertEqual(result['accepted'], [item['id']])
            d = PairDecision.objects.get(pair_id=item['id'])
            self.assertEqual((d.status, d.label, d.annotation.label.key), ('confirmed', label, label))
            self.assertTrue(d.annotation.assisted)
            self.assertEqual(d.history[-1]['action'], 'bulk_accept')
            self.assertEqual(d.history[-1]['branch'], branch)
            self.assertFalse(d.viewed_predictions)
        self.assertEqual(AIExposure.objects.count(), 2)
        self.assertFalse(GoldAnnotation.objects.exists())
        self.assertFalse(FeedbackApproval.objects.exists())
        self.assertEqual(self.post(endpoint, source_id=None, selection=selection, conflict='api').json()['skipped'], 2)
        self.assertEqual(review_impact(run, {pair.pk:pair}, {}, ['NON_TOXIC','TOXIC'])['reviewed_n'], 0)
        # Reopening a disagreement in the assisted workspace explicitly reveals both predictions.
        self.assertEqual(self.post(f'studio/collaboration/pairs/{pair.id}/expose', assisted_view=True).status_code, 200)
        decision(pair.id, self.owner, {'label':'TOXIC', 'revision':1, 'annotation_revision':1})
        self.assertEqual(Annotation.objects.get(comment=self.comment).revision, 2)

    def test_bulk_accept_handles_open_draft_single_suggestion_and_stale_items(self):
        from studio.models import AnnotationEvent
        for i in range(6):
            Comment.objects.create(project=self.project, source=self.source, text=f'Extra {i}')
        run = self.batch()
        self.execute(run, api='NON_TOXIC')
        first, single, earlier, stale, gold, other, missing = run.pairs.order_by('pk')
        self.post(f'studio/collaboration/pairs/{first.pk}/expose', assisted_view=True)
        single.branches['api']['state'] = 'error'
        single.api_prediction = None
        single.save()
        missing.api_prediction = missing.local_prediction = None
        missing.save()
        path = f'studio/collaboration/runs/{run.pk}'
        rows = self.client.get('/api/'+path).json()['rows']
        self.assertEqual(rows[1]['bulk_kind'], 'local')
        self.assertIsNone(rows[-1]['bulk_kind'])
        selection = [{'id': r['id'], 'kind': r['bulk_kind']} for r in rows if r['bulk_kind']]
        # Changes made in another tab after preview must win.
        Annotation.objects.create(user=self.owner, comment=earlier.comment, note='keep', status='skipped')
        Comment.objects.filter(pk=stale.comment_id).update(context='changed')
        GoldAnnotation.objects.create(comment=gold.comment, adjudicator=self.judge, note='keep')
        self.confirm(other, user=self.reviewer)
        result = self.post(path+'/accept-suggestions', source_id=self.source.id, selection=selection)
        self.assertEqual(result.json(), {'accepted':[first.pk, single.pk], 'skipped':4})
        self.assertEqual(Annotation.objects.get(comment=earlier.comment).note, 'keep')
        self.assertEqual(AnnotationEvent.objects.filter(action='bulk_accept').count(), 2)
        self.assertEqual(first.decisions.get().revision, 1)
        self.assertEqual(first.decisions.get().viewed_predictions, [first.local_prediction_id, first.api_prediction_id])
        self.assertIsNone(self.client.get('/api/'+path).json()['rows'][0]['matches_suggestion'])
        self.assertFalse(Annotation.objects.filter(comment__in=[stale.comment, gold.comment, missing.comment]).exists())

    def test_bulk_accept_includes_api_only_suggestions_across_queue_pages(self):
        from studio.models import PredictionPair
        run = self.batch(model_id=None, connection_id=None)
        comments = [Comment.objects.create(project=self.project, source=self.source, text=f'API only {i}')
                    for i in range(55)]
        predictions = Prediction.objects.bulk_create([
            Prediction(comment=c, provider='api', model_version='fixture', label='TOXIC') for c in comments])
        PredictionPair.objects.bulk_create([
            PredictionPair(run=run, comment=c, text=c.text, text_hash=text_hash(c.text), api_prediction=prediction,
                           branches={'local':{'state':'missing'}, 'api':{'state':'complete'}})
            for c, prediction in zip(comments, predictions)])
        path = f'studio/collaboration/runs/{run.pk}'
        rows = self.client.get('/api/'+path).json()['rows']
        selection = [{'id': r['id'], 'kind': r['bulk_kind']} for r in rows if r['bulk_kind']]
        self.assertEqual(len(selection), 55)
        self.assertTrue(all(item['kind']=='api' for item in selection))
        result = self.post(path+'/accept-suggestions', source_id=None, selection=selection)
        self.assertEqual(len(result.json()['accepted']), 55)
        self.assertEqual(Annotation.objects.filter(assisted=True, label__key='TOXIC').count(), 55)
        self.assertFalse(Annotation.objects.filter(comment=self.comment).exists())

    def test_bulk_preview_rechecks_previous_label_and_requires_explicit_reuse(self):
        label = ProjectLabel.objects.get(project=self.project, key='NON_TOXIC')
        own = Annotation.objects.create(comment=self.comment, user=self.owner, label=label, revision=3,
                                        note='keep', spans=[{'start':0,'end':5,'label':'NON_TOXIC'}])
        run = self.batch()
        pair = self.execute(run)
        path = f'studio/collaboration/runs/{run.pk}'
        url = '/api/'+path+'?bulk_preview=1'
        self.client.force_login(self.reviewer)
        other = self.client.get(url).json()['bulk_preview'][0]
        self.assertIsNone(other['bulk_kind'])
        self.assertNotIn('previous', other)
        self.client.force_login(self.owner)
        row = self.client.get(url).json()['bulk_preview'][0]
        self.assertEqual(row['previous'], {'id':own.pk,'revision':3,'matches':['local']})
        item = {'id':pair.pk, 'kind':row['bulk_kind'], 'previous_id':own.pk, 'previous_revision':3}
        def accept():
            return self.post(path+'/accept-suggestions', selection=[item], source_id=None, conflict='api').json()
        self.assertEqual(accept()['accepted'], [])
        item['reuse'] = True
        own.revision += 1
        own.save()
        self.assertEqual(accept()['accepted'], [])
        item['previous_revision'] = own.revision
        self.assertEqual(accept()['accepted'], [pair.id])
        d = pair.decisions.get()
        self.assertEqual((d.label, d.note, d.annotation_id), ('NON_TOXIC', 'keep', own.pk))
        self.assertEqual((d.history[-1]['action'], d.history[-1]['annotation_revision']), ('bulk_reuse', 4))
        self.assertEqual(d.annotation.spans, own.spans)
        self.assertEqual(accept()['accepted'], [])

    def test_bulk_accept_respects_permissions_and_rechecks_schema(self):
        run = self.batch()
        pair = self.execute(run)
        endpoint = f'studio/collaboration/runs/{run.pk}/accept-suggestions'
        def submit(**overrides):
            return self.post(endpoint, **{'source_id':None, 'selection':[{'id':pair.id,'kind':'disagreement'}],
                                          'conflict':'api', **overrides})
        self.assertEqual(submit(conflict='invalid').status_code, 400)
        self.assertEqual(submit(selection=[]).status_code, 400)
        self.assertEqual(submit(selection=[{'id':pair.id,'kind':'agreement'}]).json()['accepted'], [])
        prefs = ensure(self.project)
        prefs.locked = True
        prefs.save()
        self.assertEqual(submit().status_code, 403)
        prefs.locked = False
        prefs.save()
        self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}')
        self.assertEqual(submit().status_code, 403)
        self.client.force_login(User.objects.create_user(username='outsider'))
        self.assertEqual(submit().status_code, 404)
        self.client.force_login(self.reviewer)
        prefs.guidelines = 'changed'
        prefs.save()
        self.assertEqual(submit().json()['accepted'], [])
        self.assertFalse(Annotation.objects.exists())

    def test_import_preview_never_creates_a_source_or_schedules_import(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        with patch('studio.api.sources.enqueue') as schedule:
            csv = SimpleUploadedFile('input.csv', b'text,label\n"line 1\nline 2",TOXIC\nnew,\nnew,\noops,unknown\n')
            result = self.client.post('/api/studio/import-csv', {
                'project':self.project.pk, 'file':csv, 'preview':'1'}).json()
            self.assertEqual((result['count'], result['duplicates'], result['rejected']), (2, 1, 1))
            schedule.assert_not_called()
        result = self.post('import',project=self.project.pk, text='hello\nhello', preview=True).json()
        self.assertEqual((result['count'],result['duplicates']), (1,1))
        self.assertEqual(self.project.sources.count(),1)
        self.assertEqual(self.project.comments.count(),1)

    def test_overview_planning_and_preview_respect_source_and_permissions(self):
        from studio.models import ExportArtifact
        from studio.services.exports import records
        def get(path, **params):
            return self.client.get('/api/studio/'+path, {'project':self.project.pk, **params})
        s = Source.objects.create(project=self.project, name='Other')
        Comment.objects.create(project=self.project, source=s, text='excluded')
        source = self.source.id
        planned = get('collaboration', plan=1, source=source).json()
        self.assertEqual(planned['count'], 1)
        self.assertEqual(planned['text'], self.comment.text)
        with self.assertRaises(ValueError):
            self.batch(limit=2001)
        run = self.batch(limit=1, source_id=source)
        self.assertEqual(run.pairs.count(), 1)
        pair = self.execute(run)
        self.confirm(pair)
        summary = get('collaboration', summary=1, source=source).json()
        self.assertEqual(summary['reviewed'], 1)
        self.assertEqual(summary['runs'][0]['different'], 1)
        self.assertEqual(summary['runs'][0]['paired'], 1)
        self.assertEqual(summary['runs'][0]['reviewed'], 1)
        self.assertEqual(get('collaboration',plan=1,unreviewed=1,source=source).json()['count'], 0)
        self.assertFalse(get('collaboration',summary=1,source=s.pk).json()['runs'])
        self.assertEqual(self.batch(unreviewed_only=True).pairs.get().comment.source_id, s.pk)
        for scope in ('human','gold','all','labelled'):
            preview = get('exports',preview=1,source=source,scope=scope).json()
            actual = records(self.project, scope, source)
            self.assertEqual(preview['count'],len(actual))
            self.assertEqual([r['label'] for r in preview['examples']], [r['label'] for r in actual])
            self.assertEqual(preview['total'],1)
        self.assertFalse(ExportArtifact.objects.filter(project=self.project).exists())
        self.client.force_login(self.reviewer)
        self.assertNotIn('different',get('collaboration',summary=1).json()['runs'][0])
        self.assertEqual(get('exports',preview=1).status_code,403)
        self.assertEqual(get('collaboration',plan=1).status_code,403)

    def test_comment_workspace_metadata_and_unicode_tokens(self):
        self.comment.text='😀 cảm ơn'; self.comment.author='@nguoi-dung'; self.comment.external_id='comment-1'; self.comment.save()
        self.source.kind='youtube'; self.source.external_id='video-1'; self.source.save()
        pair=self.execute(self.batch(), local='NON_TOXIC', api='NON_TOXIC')
        value=self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}').json()
        self.assertEqual(value['comment_id'], self.comment.pk)
        self.assertEqual(value['source'], self.source.name)
        self.assertEqual(value['source_kind'], 'youtube')
        self.assertEqual(value['video_id'], 'video-1')
        self.assertEqual(value['author'], '@nguoi-dung')
        self.assertEqual(value['tokens'], [{'text':'😀','start':0,'end':1},{'text':'cảm','start':2,'end':5},{'text':'ơn','start':6,'end':8}])
        self.assertFalse(value['revealed']); self.assertIsNone(value['local'])
        self.assertEqual(self.post(f'studio/collaboration/pairs/{pair.pk}/expose').status_code,200)
        exposed=self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}').json()
        self.assertEqual(exposed['local']['label'], exposed['api']['label'])
        self.assertTrue(AIExposure.objects.filter(comment=self.comment,user=self.owner).exists())
        self.assertFalse(Annotation.objects.filter(comment=self.comment).exists())
        self.assertFalse(GoldAnnotation.objects.filter(comment=self.comment).exists())
        self.assertEqual(Prediction.objects.count(),2)

    def test_save_with_nullable_legacy_run_schema_returns_json(self):
        # The schema FK stays nullable for legacy runs. PostgreSQL rejects a
        # blanket FOR UPDATE across that outer join even on a versioned run.
        legacy=AutoLabelRun.objects.create(project=self.project,actor=self.owner,schema=None)
        pair=self.batch(model_id=None,connection_id=None).pairs.get()
        detail=self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}').json()
        self.assertEqual(detail['workspace_version'],1)
        response=self.post(f'studio/collaboration/pairs/{pair.pk}/decision',action='confirm',
            label='NON_TOXIC',revision=detail['mine']['revision'],annotation_revision=detail['annotation_revision'],spans=[])
        self.assertEqual(response.status_code,200)
        self.assertEqual(response['Content-Type'],'application/json')
        self.assertEqual(response.json()['decision']['status'],'confirmed')
        self.assertEqual(Annotation.objects.get(comment=self.comment,user=self.owner).label.key,'NON_TOXIC')
        saved=self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}').json()
        self.assertEqual(saved['comment_id'],self.comment.pk)
        self.assertEqual(saved['annotation_revision'],1)
        legacy.refresh_from_db();self.assertIsNone(legacy.schema_id)
        self.assertFalse(GoldAnnotation.objects.exists())

    def test_workspace_saves_human_spans_and_preserves_omitted_spans(self):
        pair=self.execute(self.batch(), local='NON_TOXIC', api='NON_TOXIC')
        spans=[{'start':0,'end':5,'label':'TOXIC'}]
        d=decision(pair.pk,self.owner,{'label':'TOXIC','spans':spans,'note':'Human correction'})
        self.assertEqual(d.annotation.spans,spans)
        value=self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}').json()
        self.assertEqual(value['my_spans'],spans)
        d=decision(pair.pk,self.owner,{'label':'NON_TOXIC','revision':d.revision,'annotation_revision':d.annotation.revision})
        self.assertEqual(d.annotation.spans,spans)
        d=decision(pair.pk,self.owner,{'label':'TOXIC','spans':[],'revision':d.revision,'annotation_revision':d.annotation.revision})
        self.assertEqual(d.annotation.spans,[])
        self.assertEqual(Prediction.objects.count(),2)

    def test_workspace_rejects_invalid_or_disabled_spans_without_saving(self):
        pair=self.execute(self.batch(), local='NON_TOXIC', api='NON_TOXIC')
        for span in [{'start':-1,'end':5,'label':'TOXIC'},{'start':0,'end':999,'label':'TOXIC'},{'start':0,'end':5,'label':'OTHER_PROJECT'}]:
            with self.assertRaises(ValueError):decision(pair.pk,self.owner,{'label':'TOXIC','spans':[span]})
        label=ProjectLabel.objects.get(project=self.project,key='TOXIC');label.enabled=False;label.save()
        with self.assertRaises(ValueError):decision(pair.pk,self.owner,{'label':'NON_TOXIC','spans':[{'start':0,'end':5,'label':'TOXIC'}]})
        self.assertFalse(Annotation.objects.filter(comment=self.comment).exists())

    def test_manual_review_survives_retry_and_later_reveal(self):
        batch = self.batch(model_id=None)
        pair = batch.pairs.get()
        pair.branches['api'].update(state='error', error='HTTP 429 private fixture')
        pair.save()
        Job.objects.filter(pk=batch.llm_job_id).update(status='complete')
        path = f'studio/collaboration/runs/{batch.pk}'
        detail = f'studio/collaboration/pairs/{pair.pk}'
        def row():
            return self.client.get('/api/'+path).json()['rows'][0]
        response = self.client.get('/api/'+detail)
        self.assertEqual(response.json()['prediction_status']['api']['reason'], '429')
        self.assertNotIn('private fixture', response.content.decode())
        self.assertFalse(row()['manual_review'])
        self.confirm(pair, label='TOXIC')
        self.assertTrue(row()['manual_review'])
        with patch('core.services.jobs.dispatch'):
            self.assertEqual(self.post(path+'/retry', branch='api', expected_count=2).status_code, 400)
            self.assertEqual(self.post(path+'/retry', branch='api', expected_count=1).status_code, 200)
        batch.refresh_from_db()
        self.execute(batch, order=('api',), api='NON_TOXIC')
        Job.objects.filter(pk=batch.llm_job_id).update(status='complete')
        self.assertEqual(self.post(detail+'/expose', assisted_view=True).status_code, 200)
        saved = row()
        self.assertTrue(saved['manual_review'])
        self.assertTrue(saved['has_suggestion'])
        self.assertEqual(saved['mine']['label'], 'TOXIC')
        self.assertIsNone(saved['matches_suggestion'])
        self.assertEqual(Annotation.objects.get(comment=self.comment).revision, 1)
        self.assertEqual(self.post(path+'/retry', branch='api', expected_count=0).status_code, 400)

    def test_branch_order_retry_and_request_idempotency(self):
        for order in (('local', 'api'), ('api', 'local')):
            batch = self.batch(request_key='-'.join(order))
            pair = self.execute(batch, order)
            ids = (pair.local_prediction_id, pair.api_prediction_id)
            self.execute(batch, order); pair.refresh_from_db()
            self.assertEqual(ids, (pair.local_prediction_id, pair.api_prediction_id))
            self.assertEqual(pair_state(pair), 'disagreement')
            self.assertEqual(self.batch(request_key='-'.join(order)).pk, batch.pk)
        self.assertEqual(Prediction.objects.count(), 4)
        self.comment.refresh_from_db(); self.assertIsNone(self.comment.ai_label)

    def test_local_first_routes_uncertain_unscored_and_failed_only(self):
        from studio.services.experiment_reports import comparison
        from studio.services.collaboration import resume_run
        for text in ('uncertain','no score','local failed'):
            Comment.objects.create(project=self.project,source=self.source,text=text)
        run = self.batch(inference_mode='local_first',confidence_threshold=.85)
        self.assertEqual(run.local_job_id, run.llm_job_id)
        self.assertEqual(json.loads(run.local_job.payload)['branch'],'local_first')
        def local(project,texts,model):
            if texts[0]=='local failed': raise ValueError('fixture error')
            score={'uncertain':.84, 'no score':None}.get(texts[0],.85)
            return [{'label':'NON_TOXIC','config_snapshot':{'confidence':score,'confidence_kind':'bio_word'}}]
        with patch('studio.services.collaboration.artifact_digest',return_value='fixed-digest'), \
             patch('studio.services.collaboration.artifact_signature',return_value=()), \
             patch('studio.services.collaboration.local_predict',side_effect=local), \
             patch('studio.services.collaboration.api_predict',return_value={'label':'TOXIC'}) as api:
            result=run_branch(run.local_job,json.loads(run.local_job.payload))
            self.assertEqual(result['api_skipped'],1)
            self.assertEqual([c.args[1] for c in api.call_args_list], ['uncertain','no score','local failed'])
            run_branch(run.local_job,{'run_id':run.id,'branch':'api'})
            self.assertEqual(api.call_count,3)
        Job.objects.filter(pk=run.local_job_id).update(status='complete')
        pair=run.pairs.get(comment=self.comment)
        self.assertEqual(pair_state(pair),'local_confident')
        self.assertIsNone(pair.api_prediction_id)
        self.assertEqual(pair.local_prediction.config_snapshot['confidence'],.85)
        status=self.client.get(f'/api/studio/collaboration/runs/{run.id}/progress').json()
        self.assertEqual((status['ready'],status['retry']['api']),(4,0))
        self.assertFalse(status['requires_both'])
        self.assertEqual(status['complete'], 4)
        self.assertEqual(status['processed'],{'local':4,'api':3,'not_needed':1})
        report=comparison([run])['conditions'][1]
        self.assertEqual((report['valid'],report['not_needed'],report['errors']),(3,1,[]))
        with self.assertRaises(ValueError):
            resume_run(run.pk,self.owner,{'source_id':self.source.pk,'branches':['api']})
        self.assertFalse(PairDecision.objects.exists())
        self.assertFalse(Annotation.objects.exists())

    def test_inference_mode_contract(self):
        for threshold in (None, True, .49, 1.1, '0.8'):
            with self.assertRaises(ValueError):
                self.batch(inference_mode='local_first',confidence_threshold=threshold)
        for invalid in ({'inference_mode':'parallel','model_id':None},
                        {'inference_mode':'local_first','connection_id':None},
                        {'inference_mode':'invalid'}):
            with self.assertRaises(ValueError): self.batch(**invalid)
        run=self.batch(inference_mode='parallel')
        self.assertNotEqual(run.local_job_id,run.llm_job_id)
        self.assertIsNone(self.batch(inference_mode='llm_only').local_job_id)
        self.assertIsNone(self.batch(inference_mode='local_only').llm_job_id)

    def test_api_failure_invalid_output_not_false_agreement(self):
        batch = self.batch(); self.execute(batch, order=('local',))
        with patch('studio.services.collaboration.api_predict', return_value={'label': 'INVALID'}):
            run_branch(batch.llm_job, {'run_id': batch.pk, 'branch': 'api'})
        pair = batch.pairs.get(); self.assertEqual(pair_state(pair), 'partial_error')
        self.assertIsNone(pair.api_prediction_id)
        self.assertEqual(pair.branches['api']['state'], 'error')
        self.assertEqual(Prediction.objects.count(), 1)

    def test_provider_limit_preserves_local_and_only_retries_missing_items(self):
        from integrations.providers.base import RateLimitError
        from integrations.secrets import encrypt
        from studio.services.collaboration import run_progress
        from integrations import rate_limits
        from types import SimpleNamespace
        for text in ('Reply two', 'Reply three'):
            Comment.objects.create(project=self.project, source=self.source, text=text)
        self.connection.encrypted_key = encrypt('fixture-only')
        self.connection.save()
        run = self.batch()
        self.execute(run, order=('local',))
        Job.objects.filter(pk=run.local_job_id).update(status='complete')
        rate = RateLimitError(SimpleNamespace(headers={'Retry-After': '12'}))
        ok = {'label':'NON_TOXIC'}
        url = f'studio/collaboration/runs/{run.pk}/retry'
        with patch('integrations.rate_limits.time') as clock, \
             patch('integrations.providers.openai_compatible.OpenAICompatibleAdapter.predict',
                   side_effect=[ok,rate,ok,ok]) as remote, \
             patch('integrations.rate_limits.acquire', side_effect=lambda cfg:rate_limits.check_available(cfg)), \
             patch('core.services.jobs.dispatch'):
            clock.time.return_value = 1000
            run_branch(run.llm_job, {'run_id':run.pk, 'branch':'api'})
            Job.objects.filter(pk=run.llm_job_id).update(status='complete')
            run.refresh_from_db()
            self.assertEqual(remote.call_count, 2)
            self.assertEqual(run.pairs.filter(local_prediction__isnull=False).count(), 3)
            self.assertEqual(run.pairs.filter(branches__api__state='pending').count(), 1)
            progress = run_progress(run, None)
            self.assertEqual(progress['retry']['api'], 2)
            self.assertEqual((progress['ready'], progress['complete']), (3, 1))
            self.assertTrue(progress['can_auto_open'])
            saved = run.pairs.get(api_prediction__isnull=False).api_prediction_id
            denied = self.post(url,branch='api')
            self.assertEqual(denied.status_code,429)
            self.assertEqual(denied['Retry-After'],'12')
            self.assertEqual(rate_limits.remaining({'id':self.connection.pk+1}),0)
            clock.time.return_value = 1013
            self.assertEqual(self.post(url,branch='api').status_code,200)
            run.refresh_from_db()
            run_branch(run.llm_job, {'run_id':run.pk,'branch':'api'})
            self.assertEqual(remote.call_count,4)
            self.assertEqual(run.pairs.filter(api_prediction__isnull=False).count(),3)
            self.assertTrue(run.pairs.filter(api_prediction_id=saved).exists())
            self.assertFalse(PairDecision.objects.exists())

    def test_progress_counts_comments_and_keeps_provider_errors_private(self):
        from integrations.providers.base import RateLimitError
        from types import SimpleNamespace
        other = Source.objects.create(project=self.project, name='Another video')
        Comment.objects.create(project=self.project, source=other, text='More')
        batch = self.batch(model_id=None, llm_first=True)
        url = f'/api/studio/collaboration/runs/{batch.id}/progress'
        queued = self.client.get(url).json()
        self.assertTrue(queued['queued'])
        self.assertEqual((queued['pending'], queued['ready'], queued['failed']), (2, 0, 0))
        rate = RateLimitError(SimpleNamespace(headers={'Retry-After':'120'}))
        rate.args = ('HTTP 429 do-not-disclose',)
        with patch('studio.services.collaboration.api_predict', side_effect=[rate, {'label':'TOXIC'}]):
            run_branch(batch.llm_job, {'run_id':batch.pk,'branch':'api'})
        Job.objects.filter(pk=batch.llm_job_id).update(status='complete')
        result = self.client.get(url).json()
        self.assertFalse(result['active'])
        self.assertEqual((result['pending'],result['ready'],result['failed']), (0,1,1))
        self.assertEqual(result['reasons'], {'api:429':1})
        self.assertTrue(0 < result['retry_in'] <= 120)
        self.assertNotIn('do-not-disclose', str(result))
        self.assertNotIn('TOXIC', str(result))
        scoped = self.client.get(url, {'source':self.source.pk}).json()
        self.assertEqual((scoped['total'],scoped['ready'],scoped['failed']), (1,0,1))
        self.assertEqual(scoped['retry'], {'local':0, 'api':1})
        self.assertFalse(PairDecision.objects.exists())
        self.assertFalse(AIExposure.objects.exists())
        outsider = User.objects.create_user(username='progress-other-project')
        self.client.force_login(outsider)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_progress_dual_model_waits_for_both_and_handles_cancellation(self):
        batch = self.batch()
        url = f'/api/studio/collaboration/runs/{batch.id}/progress'
        self.execute(batch, order=('local',))
        Job.objects.filter(pk=batch.local_job_id).update(status='complete')
        self.assertEqual(self.client.get(url).json()['pending'], 1)
        Job.objects.filter(pk=batch.llm_job_id).update(status='cancelled')
        progress = self.client.get(url).json()
        self.assertTrue(progress['cancelled'])
        self.assertFalse(progress['active'])
        self.assertEqual(progress['ready'], 1)
        self.assertEqual(progress['complete'], 0)
        self.assertFalse(progress['can_auto_open'])
        self.assertEqual(progress['retry'], {'local':0,'api':1})

    def test_parallel_progress_waits_for_jobs_and_matching_predictions(self):
        Comment.objects.create(project=self.project, source=self.source, text='Another sample')
        batch = self.batch(inference_mode='parallel')
        url = f'/api/studio/collaboration/runs/{batch.pk}/progress'
        first = self.execute(batch, order=('api',))
        Job.objects.filter(pk=batch.llm_job_id).update(status='complete')
        progress = self.client.get(url).json()
        self.assertTrue(progress['requires_both'])
        self.assertEqual(progress['valid'], {'local': 0, 'api': 2})
        self.assertEqual((progress['complete'], progress['pending']), (0, 2))
        self.assertFalse(progress['can_auto_open'])
        self.execute(batch, order=('local',))
        finishing = self.client.get(url).json()
        self.assertEqual(finishing['complete'], 2)
        self.assertFalse(finishing['can_auto_open'])
        Job.objects.filter(pk=batch.local_job_id).update(status='complete')
        self.assertTrue(self.client.get(url).json()['can_auto_open'])

        # Each branch has one result, but for different comments.
        first.refresh_from_db()
        second = batch.pairs.exclude(pk=first.pk).get()
        for pair, key in ((first, 'local'), (second, 'api')):
            pair.branches[key] = {'state': 'error', 'error': 'HTTP 503'}
            setattr(pair, key + '_prediction', None)
            pair.save()
        partial = self.client.get(url).json()
        self.assertEqual(partial['valid'], {'local': 1, 'api': 1})
        self.assertEqual((partial['ready'], partial['complete'], partial['pending']), (2, 0, 0))
        self.assertTrue(partial['can_auto_open'])
        self.assertEqual(partial['retry'], {'local': 1, 'api': 1})
        first.branches['api'] = {'state': 'error', 'error': 'HTTP 503'}
        first.api_prediction = None
        first.save()
        missing = self.client.get(url).json()
        self.assertEqual((missing['ready'], missing['failed']), (1, 1))
        self.assertFalse(missing['can_auto_open'])

    def test_stale_text_context_and_schema_history(self):
        batch = self.batch(); pair = self.execute(batch)
        old = batch.schema.snapshot
        self.comment.context = 'changed context'; self.comment.save(); pair.comment.refresh_from_db()
        self.assertEqual(pair_state(pair), 'stale')
        with self.assertRaisesMessage(ValueError, 'đã đổi'): self.confirm(pair)
        self.comment.context = ''; self.comment.save(); pair.comment.refresh_from_db()
        response = self.post('studio/labels', project=self.project.pk, key='TOXIC', name='Tên mới', description='Nghĩa mới')
        self.assertEqual(response.status_code, 200)
        batch.schema.refresh_from_db(); self.assertEqual(batch.schema.snapshot, old)
        self.assertEqual(pair_state(pair), 'stale')
        self.assertEqual(compatibility(self.model, current_schema(self.project))['state'], 'needs_evaluation')
        with self.assertRaisesMessage(ValueError, 'bất biến'): batch.schema.save()

    def test_blind_exposure_decision_revision_and_no_auto_gold(self):
        batch = self.batch(); pair = self.execute(batch)
        detail = self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}').json()
        self.assertIsNone(detail['local']); self.assertIsNone(detail['api'])
        self.assertEqual(self.post(f'studio/collaboration/pairs/{pair.pk}/expose').status_code, 400)
        self.assertEqual(self.client.get(f'/api/studio/auto-label/runs/{batch.pk}').status_code, 403)
        self.assertEqual(self.client.get('/api/studio/quality', {'project': self.project.pk}).status_code, 403)
        self.assertEqual(self.client.get('/api/human-metrics', {'project': self.project.pk}).status_code, 403)
        self.assertEqual(self.client.get('/api/studio/jobs', {'project': self.project.pk}).status_code, 403)
        self.assertEqual(self.client.get('/api/bootstrap', {'project': self.project.pk}).json()['models'], [])
        self.assertEqual(self.post('predict-one', project=self.project.pk, text=self.comment.text).status_code, 403)
        result = self.post(f'studio/collaboration/pairs/{pair.pk}/decision', action='preliminary', label='TOXIC', revision=0)
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(self.post(f'studio/collaboration/pairs/{pair.pk}/expose').status_code, 200)
        shown = self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}').json()
        self.assertEqual(shown['mine']['viewed_predictions'], [pair.local_prediction_id, pair.api_prediction_id])
        response = self.post(f'studio/collaboration/pairs/{pair.pk}/decision', action='confirm', label='NON_TOXIC', revision=1)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(Annotation.objects.get().assisted)
        self.assertFalse(GoldAnnotation.objects.exists()); self.assertFalse(self.comment.first_frozen_at)
        self.assertEqual(self.post(f'studio/collaboration/pairs/{pair.pk}/decision', action='confirm', label='TOXIC', revision=1).status_code, 400)

    def test_annotation_conflict_across_runs_does_not_overwrite_newer_work(self):
        older = self.batch(model_id=None, connection_id=None).pairs.get()
        newer = self.batch(model_id=None, connection_id=None).pairs.get()
        path = f'studio/collaboration/pairs/{older.pk}'
        initial = self.client.get('/api/' + path).json()
        self.assertIsNone(initial['my_annotation'])
        decision(newer.pk, self.owner, {'label': 'NON_TOXIC', 'note': 'from another run'})
        for action in ('confirm', 'skip'):
            response = self.post(path + '/decision', action=action, label='TOXIC',
                                 revision=initial['mine']['revision'], annotation_revision=initial['annotation_revision'])
            self.assertEqual(response.status_code, 400)
        latest = self.client.get('/api/' + path).json()
        self.assertEqual(latest['mine']['revision'], 0)
        self.assertEqual(latest['annotation_revision'], 1)
        self.assertEqual(latest['my_annotation']['label'], 'NON_TOXIC')
        self.assertEqual(latest['my_annotation']['note'], 'from another run')
        self.client.force_login(self.reviewer)
        self.assertIsNone(self.client.get('/api/' + path).json()['my_annotation'])
        self.client.force_login(self.owner)
        response = self.post(path + '/decision', label='TOXIC', revision=0, annotation_revision=1, note='reviewed')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(Annotation.objects.get().revision, 2)
        self.assertEqual(newer.decisions.get().label, 'NON_TOXIC')

    def test_agreement_can_be_both_wrong_and_human_corrects(self):
        batch = self.batch(); pair = self.execute(batch, local='TOXIC', api='TOXIC')
        self.assertEqual(pair_state(pair), 'agreement'); self.assertFalse(Annotation.objects.exists())
        d = self.confirm(pair, label='NON_TOXIC')
        self.assertEqual(d.annotation.label.key, 'NON_TOXIC')
        self.assertFalse(GoldAnnotation.objects.exists())

    def test_first_decision_clock_is_saved_separately_from_review_budget(self):
        batch=self.batch();pair=self.execute(batch,local='TOXIC',api='TOXIC')
        response=self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}')
        self.assertEqual(response.status_code,200)
        d=PairDecision.objects.get(pair=pair,user=self.owner)
        d.clock['last_at']=(timezone.now()-timedelta(seconds=4)).isoformat();d.save(update_fields=['clock'])
        result=self.post(f'studio/collaboration/pairs/{pair.pk}/clock',action='pause')
        self.assertEqual(result.status_code,200);self.assertGreaterEqual(result.json()['clock']['active'],4)
        d=decision(pair.pk,self.owner,{'action':'confirm','label':'NON_TOXIC'})
        self.assertGreaterEqual(d.annotation.seconds,4)
        self.assertEqual(d.clock['state'],'paused')

    def test_cross_project_and_binary_model_incompatible(self):
        ProjectLabel.objects.create(project=self.project, key='SPAM', name='Quảng cáo')
        with self.assertRaisesMessage(ValueError, 'không khớp bộ nhãn'):
            self.batch(require_compatible_model=True)
        self.assertFalse(self.project.auto_label_runs.exists())
        batch = self.batch(); pair = batch.pairs.get()
        self.assertEqual(pair_state(pair), 'incompatible'); self.assertIsNone(batch.local_job)
        self.assertIsNotNone(batch.llm_job)
        outsider = User.objects.create_user(username='outsider'); self.client.force_login(outsider)
        self.assertEqual(self.client.get(f'/api/studio/collaboration/pairs/{pair.id}').status_code, 404)
        self.assertEqual(self.post('studio/collaboration/start', project=self.project.pk).status_code, 404)

    def test_human_only_and_uncertainty_are_not_content_classes(self):
        batch = self.batch(model_id=None, connection_id=None); pair = batch.pairs.get()
        d = decision(pair.id, self.owner, {'action': 'needs_context'})
        self.assertEqual(d.label, ''); self.assertIsNone(d.annotation.label)
        self.assertEqual(d.annotation.status, 'skipped')
        self.assertEqual(self.post(f'studio/collaboration/decisions/{d.id}/approve').status_code, 400)

    def test_retrieval_excludes_self_duplicate_heldout_unapproved_and_cross_project(self):
        schema = current_schema(self.project)
        approved = self.approve_feedback(self.comment, schema, 'NON_TOXIC')
        held_source=Source.objects.create(project=self.project,name='held-out source')
        held = Comment.objects.create(project=self.project, source=held_source, text='thank you held out')
        self.approve_feedback(held, schema, 'TOXIC'); DataPartition.objects.create(comment=held, role='test')
        target = Comment.objects.create(project=self.project, source=self.source, text='thank you target')
        first = retrieve(self.project, schema, target)
        self.assertEqual([r['approval_id'] for r in first], [approved.id])
        self.assertEqual(first, retrieve(self.project, schema, target))
        duplicate = Comment.objects.create(project=self.project, source=self.source, text='THANK YOU FRIEND', digest='different-test-id')
        self.assertEqual(retrieve(self.project, schema, duplicate), [])
        self.assertEqual(retrieve(self.project, schema, self.comment), [])
        ReferenceLabel.objects.create(comment=self.comment, label='NON_TOXIC', created_by=self.owner, provenance='fixture')
        self.assertEqual(eligible_feedback(self.project, schema), [])

    def test_retrieval_records_examples_and_prompt_mode(self):
        schema = current_schema(self.project); approval = self.approve_feedback(self.comment, schema, 'NON_TOXIC')
        target = Comment.objects.create(project=self.project, source=self.source, text='thank you new friend')
        batch = self.batch(comment_ids=[target.pk])
        with patch('studio.services.collaboration.api_predict', return_value={'label': 'NON_TOXIC'}) as call:
            run_branch(batch.llm_job, {'run_id': batch.pk, 'branch': 'api'})
        context = call.call_args.kwargs['prompt_context']
        self.assertEqual(context['examples'][0]['approval_id'], approval.pk)
        self.assertEqual(batch.pairs.get().api_prediction.config_snapshot['prompt_version'], 'project-sentence-fewshot-v1')
        description_only = self.batch(comment_ids=[target.pk], few_shot=False)
        self.assertEqual(description_only.pairs.get().branches['api']['examples'], [])

    def test_source_grouped_multiclass_train_activation_and_rollback(self):
        ProjectLabel.objects.create(project=self.project, key='SPAM', name='Quảng cáo', description='Bán hàng')
        schema = current_schema(self.project)
        for source_index in range(6):
            source = Source.objects.create(project=self.project, name='video-' + str(source_index))
            for key, text in [('NON_TOXIC', 'cảm ơn video bổ ích'), ('TOXIC', 'đồ ngu câm đi'), ('SPAM', 'mua hàng giảm giá ngay')]:
                for repeat in range(2):
                    c = Comment.objects.create(project=self.project, source=source, text=f'{text} nguồn {source_index} mẫu {repeat}')
                    self.approve_feedback(c, schema, key)
        # Original example was not approved, so it does not enter training.
        dataset = freeze_dataset(self.project, schema, 7)
        sources = {k: {r['source'] for r in rows} for k, rows in dataset.snapshot['splits'].items()}
        self.assertFalse(sources['train'] & sources['test']); self.assertFalse(sources['validation'] & sources['test'])
        from core.jobs.feedback_train import run as train_job
        with TemporaryDirectory() as folder, override_settings(PRIVATE_DATA=Path(folder)):
            job = Job.objects.create(project=self.project, actor=self.owner, kind='feedback_train')
            result = train_job(job, {'dataset_id': dataset.pk, 'algorithm': 'complement_nb'})
            model = ModelRun.objects.get(pk=result['model_id']); report = json.loads(model.report)
            self.assertEqual(report['schema_sha256'], schema.sha256)
            self.assertEqual(report['feedback_dataset_sha256'], dataset.sha256)
            self.assertIn('validation', report)
            self.assertIsNone(ensure(self.project).active_model_id)
            activated = self.post('studio/collaboration/activate', project=self.project.pk, model_id=model.pk, note='Validation checked fixture')
            self.assertEqual(activated.status_code, 200, activated.content)
            from core.services.providers import local_predict
            predictions=local_predict(self.project,['cảm ơn video bổ ích','đồ ngu câm đi','mua hàng giảm giá ngay'],model.pk)
            self.assertEqual([row['label'] for row in predictions],['NON_TOXIC','TOXIC','SPAM'])
            old = ModelRun.objects.create(project=self.project, name='rollback fixture', artifact_path=model.artifact_path, report=model.report)
            self.assertEqual(self.post('studio/collaboration/activate', project=self.project.pk, model_id=old.pk, note='Rollback fixture').status_code, 200)
            self.assertEqual(ensure(self.project).active_model_id, old.pk)

    def test_budget_clock_pause_resume_exhaustion_and_blind_guard(self):
        batch = self.batch(); pair = self.execute(batch); self.confirm(pair)
        run = paired.create(batch, 'fixed_explore', 1, 42, self.owner)
        task = paired.claim(run.pk, self.reviewer)
        self.client.force_login(self.reviewer)
        self.assertEqual(self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}').status_code, 403)
        self.assertEqual(self.client.get(f'/api/studio/budget/runs/{run.pk}/report').status_code, 403)
        task.clock['last_at'] = (timezone.now()-timedelta(seconds=5)).isoformat(); task.save()
        paired.clock_tick(task, 'pause'); task.save()
        active = task.clock['active']; task.clock['last_at'] = (timezone.now()-timedelta(seconds=100)).isoformat()
        paired.clock_tick(task, 'resume'); task.save()
        self.assertAlmostEqual(task.clock['active'], active, delta=.1); self.assertGreaterEqual(task.clock['idle'], 100)
        paired.submit(task.pk, self.reviewer, 'NON_TOXIC', '')
        run.refresh_from_db(); self.assertEqual(run.state, 'exhausted')
        self.assertGreater(run.used_seconds, run.budget_seconds)
        with self.assertRaisesMessage(ValueError, 'hết ngân sách'): paired.claim(run.pk, self.reviewer)

    def test_policy_seed_explores_agreements_and_replay_requires_full_observation(self):
        rows = [{'id': i, 'group': 'agreement' if i % 2 else 'disagreement'} for i in range(1, 21)]
        observed = {g: {'n': 0, 'score': .1} for g in ('agreement', 'disagreement')}
        self.assertEqual(paired.select(rows, 'random', 42, 0, observed), paired.select(rows, 'random', 42, 0, observed))
        self.assertEqual(paired.select(rows, 'fixed_explore', 42, 4, observed)[0]['group'], 'agreement')
        batch = self.batch(); pair = self.execute(batch); self.confirm(pair)
        run = paired.create(batch, 'random', 60, 42, self.owner)
        with self.assertRaisesMessage(ValueError, 'đầy đủ'): paired.replay(run, 'random', 42, 60)
        task = paired.claim(run.pk, self.reviewer); paired.submit(task.pk, self.reviewer, 'NON_TOXIC', '')
        self.assertEqual(paired.replay(run, 'random', 42, 60), paired.replay(run, 'random', 42, 60))

    def test_net_fixes_counts_harm_and_entire_population(self):
        batch = self.batch(); pair = self.execute(batch); self.confirm(pair, label='NON_TOXIC')
        ReferenceLabel.objects.create(comment=self.comment, label='NON_TOXIC', created_by=self.judge, provenance='test fixture only')
        run = paired.create(batch, 'random', 60, 42, self.owner)
        task = paired.claim(run.pk, self.reviewer); paired.submit(task.pk, self.reviewer, 'TOXIC', 'fixture harm')
        with self.assertRaises(PermissionError): paired.open_adjudication(task.pk, self.owner)
        paired.adjudicate(task.pk, self.judge, 'TOXIC', 'fixture intentional wrong final')
        report = paired.report(run)
        self.assertEqual(report['net_fixes'], -1); self.assertEqual(report['harmed'], 1)
        self.assertEqual(report['metrics']['final']['n'], 1)
        self.assertTrue(report['demo'])

    def test_legacy_grouping_and_prediction_history_are_preserved(self):
        from reviewing.services import group_for
        self.assertEqual(group_for('TOXIC', 'NON_TOXIC'), 'D')
        legacy = ReviewRun.objects.create(project=self.project)
        self.assertEqual(legacy.grouping_strategy, 'legacy_ai_human')
        self.assertEqual(legacy.input_snapshot, {})

    def test_seed_demo_is_explicit_mock_no_network_and_real_sklearn_artifact(self):
        from django.core.management import call_command
        from io import StringIO
        with TemporaryDirectory() as folder, override_settings(PRIVATE_DATA=Path(folder)), patch('httpx.Client.send', side_effect=AssertionError('Demo must not access network')):
            output = StringIO()
            call_command('seed_collaboration_demo', owner=self.owner.username, reviewer=self.reviewer.username,
                         judge=self.judge.username, stdout=output)
            from studio.models import AutoLabelRun
            batch = AutoLabelRun.objects.filter(options__mock_predictions=True).get()
            self.assertTrue(batch.options['demo'])
            self.assertEqual({pair_state(p) for p in batch.pairs.all()}, {'agreement', 'disagreement', 'partial_error'})
            self.assertFalse(ProviderConnection.objects.get(pk=batch.connection_config['id']).enabled)
            model=ModelRun.objects.get(pk=batch.model_config['id'])
            self.assertTrue((Path(model.artifact_path)/'classifier.joblib').exists())

    def test_paired_report_same_ids_errors_no_fake_metrics(self):
        from studio.services.experiment_reports import comparison
        baseline = self.batch(few_shot=False); self.execute(baseline)
        adapted = self.batch(few_shot=True); self.execute(adapted, order=('local',))
        result=comparison([baseline,adapted],True)
        self.assertEqual(result['common_id_text_count'],1)
        self.assertTrue(result['demo'])
        self.assertTrue(all(c['metrics'] is None for c in result['conditions']))
        self.assertEqual(result['conditions'][-1]['coverage'],0)
        self.assertEqual(result['conditions'][-1]['condition'],'api-fewshot-retrieval')

    def test_pause_run_cannot_claim_but_inflight_can_finish(self):
        batch=self.batch(); pair=self.execute(batch); self.confirm(pair)
        run=paired.create(batch,'random',60,42,self.owner)
        task=paired.claim(run.pk,self.reviewer)
        response=self.post(f'studio/budget/runs/{run.pk}/control',action='pause')
        self.assertEqual(response.status_code,200)
        self.assertEqual(ReviewTask.objects.get(pk=task.pk).clock['state'],'paused')
        paired.submit(task.pk,self.reviewer,'NON_TOXIC','')
        run.refresh_from_db(); self.assertEqual(run.state,'paused')
        with self.assertRaises(ValueError):paired.claim(run.pk,self.judge)

    def test_explicit_project_deletion_with_paired_history_keeps_accounts(self):
        batch=self.batch();pair=self.execute(batch);d=self.confirm(pair)
        FeedbackApproval.objects.create(comment=self.comment,schema=d.schema,decision=d,decision_revision=d.revision,
            label=d.label,text=pair.text,text_hash=pair.text_hash,source_id_snapshot=self.source.pk,approved_by=self.owner)
        FeedbackDataset.objects.create(project=self.project,schema=d.schema,sha256='fixture',snapshot={'splits':{}})
        Job.objects.filter(project=self.project).update(status='complete')
        response=self.post('studio/project-settings',project=self.project.pk,action='delete',confirm=self.project.name)
        self.assertEqual(response.status_code,200,response.content)
        self.assertFalse(Project.objects.filter(pk=self.project.pk).exists())
        self.assertEqual(User.objects.count(),3)

    def test_human_queue_supervision_and_manager_approval_of_another_user(self):
        batch=self.batch();pair=self.execute(batch,api='NON_TOXIC')
        response=self.client.get(f'/api/studio/collaboration/runs/{batch.pk}').json()
        self.assertEqual(response['rows'][0]['review_state'],'awaiting_review')
        d=self.confirm(pair,user=self.reviewer,label='NON_TOXIC')
        before=PairDecision.objects.count()
        response=self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}?supervision=1')
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(response.json()['decisions'][0]['label'],'NON_TOXIC')
        self.assertEqual(PairDecision.objects.count(),before)
        self.assertEqual(self.post(f'studio/collaboration/decisions/{d.pk}/approve').status_code,200)
        row=self.client.get(f'/api/studio/collaboration/runs/{batch.pk}').json()['rows'][0]
        self.assertEqual(row['review_state'],'reviewed');self.assertTrue(row['feedback_approved'])
        self.assertNotIn('local',row);self.assertFalse(GoldAnnotation.objects.exists())
        self.client.force_login(self.reviewer)
        self.assertEqual(self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}?supervision=1').status_code,403)
        decision(pair.pk,self.reviewer,{'action':'confirm','label':'NON_TOXIC','revision':d.revision,'annotation_revision':d.annotation.revision})
        row=self.client.get(f'/api/studio/collaboration/runs/{batch.pk}').json()['rows'][0]
        self.assertFalse(row['feedback_approved'])

    def test_supervision_does_not_bypass_blind_decision(self):
        batch=self.batch();pair=self.execute(batch)
        self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}')
        response=self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}?supervision=1')
        self.assertEqual(response.status_code,403)

    def test_legacy_automatic_list_does_not_mix_in_human_review_runs(self):
        from studio.models import AutoLabelRun
        batch=self.batch()
        old=AutoLabelRun.objects.create(project=self.project,actor=self.owner,labels=[],items=[])
        response=self.client.get('/api/studio/auto-label/runs',{'project':self.project.pk})
        self.assertEqual(response.status_code,200)
        self.assertEqual([r['id'] for r in response.json()['runs']],[old.pk])
        self.assertNotIn(batch.pk,[r['id'] for r in response.json()['runs']])

    def test_supervisor_who_saw_human_labels_cannot_claim_independent_review(self):
        batch=self.batch();pair=self.execute(batch,api='NON_TOXIC');self.confirm(pair)
        run=paired.create(batch,'random',60,42,self.owner)
        self.client.force_login(self.judge)
        self.assertEqual(self.client.get(f'/api/studio/collaboration/pairs/{pair.pk}?supervision=1').status_code,200)
        with self.assertRaisesMessage(ValueError,'Không còn mẫu'):paired.claim(run.pk,self.judge)
