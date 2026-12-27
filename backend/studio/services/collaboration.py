import json
import math
import re
from datetime import datetime
import time
import uuid
from copy import deepcopy
from pathlib import Path
from django.db import transaction
from django.utils import timezone
from core.models import Comment, Prediction, AuditEvent, audit
from core.services.jobs import enqueue
from core.services.providers import local_predict, model_for
from core.services.youtube_context import normalize_context_fields, build_comment_context
from core.services.transformer_models import artifact_digest
from integrations.models import ProviderConnection
from integrations import rate_limits
from integrations.registry import snapshot, predict as api_predict
from integrations.providers.base import parse_result
from studio.models import (AutoLabelRun, PredictionPair, PairDecision, Annotation, AnnotationEvent,
                           AIExposure, GoldAnnotation, ProjectLabel)
from studio.services.projects import mutation_guard, ensure, validate_spans, resolve_source
from .adaptation import current_schema, schema_labels, compatibility, text_hash, retrieve, PROMPT_VERSION, CONTEXT_PROMPT_VERSION


def human_label_exposures(project,user):
    """Reading another person's decision also disqualifies an independent review."""
    return {json.loads(detail)['comment'] for detail in AuditEvent.objects.filter(project=project,actor=user,
        action='human_supervision_view').values_list('detail',flat=True)}


def prediction_ready(pair, branch):
    return pair.branches.get(branch,{}).get('state')=='complete' and bool(getattr(pair,branch+'_prediction_id'))


def branch_statuses(pair):
    jobs={'local':pair.run.local_job,'api':pair.run.llm_job}
    active=any(job and job.status in ('queued','running') for job in jobs.values())
    result={}
    messages={'complete':'Đã có gợi ý.','queued':'Đang chờ xử lý.','running':'Mô hình đang chạy.',
              'interrupted':'Lượt xử lý đã dừng; chưa có gợi ý cho bình luận này.',
              'paused':'Nhánh này chưa được chọn chạy.','error':'Nhánh xử lý bị lỗi; chưa có gợi ý hợp lệ.',
              'missing':'Chưa cấu hình nhánh này.','incompatible':'Model chưa tương thích với bộ nhãn.'}
    for branch,job in jobs.items():
        raw=pair.branches.get(branch,{}).get('state','missing')
        if prediction_ready(pair,branch):state='complete'
        elif raw=='not_needed':
            state='not_needed'
            messages[state]='Local đạt ngưỡng. Không cần gọi LLM.'
        elif raw in ('incompatible','missing','error','paused'):state=raw
        elif raw in ('pending','running'):
            state={'queued':'queued','running':'running','failed':'interrupted','cancelled':'interrupted'}.get(job.status if job else '', 'interrupted' if not job else 'error')
        else:state='error'
        config=pair.run.model_config if branch=='local' else pair.run.connection_config
        result[branch]={'state':state,'job_state':job.status if job else None,'message':messages[state],
                        'can_resume':bool(config) and not active and state in ('interrupted','error','paused')}
        if state == 'error':
            result[branch]['reason'] = failure_reason(pair.branches.get(branch, {}).get('error'))
    return result


def failure_reason(error):
    # Never send provider text, prompts, endpoint URLs or credentials to the polling UI.
    message = str(error or '').lower()
    status = re.search(r'http\s+([45]\d\d)\b', message)
    if status:
        return status.group(1)
    if 'timeout' in message or 'kết nối' in message:
        return 'connection'
    if 'json' in message or 'nhãn' in message or 'hợp lệ' in message:
        return 'invalid'
    if 'cấu hình' in message or 'artifact' in message or 'khóa' in message:
        return 'configuration'
    return 'unknown'


def requires_both(run):
    # A Local-first run may deliberately skip API calls. A continuation
    # requested for one branch only must not wait for a paused branch.
    return bool(run.local_job_id and run.llm_job_id and run.options.get('inference_mode') != 'local_first')


def run_progress(run, source):
    """Count comments, not calls. A finished job may contain only failed predictions."""
    jobs = {'local': run.local_job, 'api': run.llm_job}
    active = {k: j for k, j in jobs.items() if j and j.status in ('queued', 'running')}
    pairs = run.pairs.all()
    if source:
        pairs = pairs.filter(comment__source=source)
    dual = requires_both(run)
    ready = complete = pending = failed = wait = 0
    valid = {'local': 0, 'api': 0}
    processed = {'local': 0, 'api': 0, 'not_needed': 0}
    retry = {'local': 0, 'api': 0}
    reasons = {}
    now = timezone.now()
    # Skip comment text, context snapshots and model responses on every poll.
    for local_id, api_id, local, api, local_error, api_error, finished, delay in pairs.values_list(
            'local_prediction_id', 'api_prediction_id', 'branches__local__state', 'branches__api__state',
            'branches__local__error', 'branches__api__error', 'branches__api__finished_at', 'branches__api__retry_after'):
        usable = 0
        waiting = False
        if api == 'not_needed':
            processed['not_needed'] += 1
        for key, pred, status, error in (('local', local_id, local, local_error), ('api', api_id, api, api_error)):
            if status in ('complete','error'):
                processed[key] += 1
            if pred and status == 'complete':
                valid[key] += 1
                usable += 1
            elif jobs[key] and status in ('pending', 'running') and key in active:
                waiting = True
            elif jobs[key] and status in ('error', 'pending', 'running'):
                retry[key] += 1
                code = failure_reason(error) if status == 'error' else 'interrupted'
                reason = f'{key}:{code}'
                reasons[reason] = reasons.get(reason, 0) + 1
                if key == 'api' and code == '429' and finished:
                    elapsed = (now - datetime.fromisoformat(finished)).total_seconds()
                    wait = max(wait, math.ceil((delay if isinstance(delay, int) else 60) - elapsed))
        if waiting:
            pending += 1
        elif usable:
            ready += 1
            # "ready" includes partial suggestions available for manual review.
            # Count complete pairs by comment, never by the shorter progress bar.
            if not dual or usable == 2:
                complete += 1
        else:
            failed += 1
    if retry['api']:
        wait = max(wait, rate_limits.remaining(run.connection_config))
    total = ready + pending + failed
    cancelled = any(j and j.status == 'cancelled' for j in jobs.values())
    # Wait for both workers, then use a surviving suggestion on each comment.
    # An explicit stop still requires the reviewer to choose how to continue.
    can_open = bool(total and ready == total and not active and not cancelled)
    return {'id': run.pk, 'scope_source_id': source.pk if source else None,
            'elapsed': max(0, int((now - run.created_at).total_seconds())) if active else None,
            'total': total, 'ready': ready, 'pending': pending, 'failed': failed,
            'requires_both': dual, 'complete': complete, 'valid': valid,
            'can_auto_open': can_open,
            'active': bool(active), 'queued': bool(active) and all(j.status == 'queued' for j in active.values()),
            'stopping': any(j.cancel_requested for j in active.values()),
            'cancelled': cancelled,
            'processed': processed, 'retry': retry, 'reasons': reasons, 'retry_in': wait}


def pair_state(pair, statuses=None, schema=None):
    if pair.text_hash != text_hash(pair.comment.text, pair.comment.context) or pair.run.schema.sha256 != (schema or current_schema(pair.run.project)).sha256:
        return 'stale'
    statuses = statuses or branch_statuses(pair)
    states = [s['state'] for s in statuses.values()]
    if 'incompatible' in states: return 'incompatible'
    if 'running' in states:return 'pending'
    if 'queued' in states:return 'queued'
    if 'interrupted' in states:return 'interrupted'
    if statuses['api']['state']=='not_needed' and prediction_ready(pair,'local'):
        return 'local_confident'
    # An API-only retry marks its unselected local branch as paused.
    if (not pair.run.model_config and prediction_ready(pair, 'api') and
            pair.branches['local']['state'] in ('missing', 'paused')):
        return 'api_only'
    if any(s != 'complete' for s in states): return 'partial_error'
    if not pair.local_prediction_id or not pair.api_prediction_id: return 'partial_error'
    return 'agreement' if pair.local_prediction.label == pair.api_prediction.label else 'disagreement'


def pair_disagrees(pair):
    return bool(pair.local_prediction_id and pair.api_prediction_id and
        all(pair.branches.get(b,{}).get('state')=='complete' for b in ('local','api')) and
        pair.local_prediction.label!=pair.api_prediction.label)


def manual_review(decisions):
    """A later retry or reveal must not change how the label was originally saved."""
    for decision in decisions:
        if decision.status != 'confirmed' or not decision.history:
            continue
        event = decision.history[-1]
        if event.get('action') == 'confirm' and event.get('predictions') == []:
            return True
    return False


@transaction.atomic
def start_run(project, actor, payload):
    mutation_guard(project, actor, True)
    source=resolve_source(project,payload.get('source_id'))
    key = str(payload.get('request_key') or uuid.uuid4())
    if len(key) > 80: raise ValueError('request_key tối đa 80 ký tự.')
    previous = AutoLabelRun.objects.filter(project=project, request_key=key).first()
    if previous:
        if source and previous.pairs.exclude(comment__source=source).exists():raise ValueError('Mã yêu cầu đã được dùng cho video/nguồn khác.')
        return previous
    schema = current_schema(project)
    if len(schema_labels(schema)) < 2: raise ValueError('Cần ít nhất hai nhãn câu đang bật.')
    mode = payload.get('inference_mode')
    if mode is not None and mode not in ('parallel','local_first','llm_only','local_only','manual'):
        raise ValueError('Chế độ tạo gợi ý không hợp lệ.')
    model_id = None if mode in ('llm_only','manual') else payload.get('model_id', ensure(project).active_model_id)
    model = model_for(project, model_id) if model_id else None
    connection_id = None if mode in ('local_only','manual') else payload.get('connection_id', ensure(project).active_connection_id)
    connection = ProviderConnection.objects.filter(project=project, pk=connection_id, enabled=True).first() if connection_id else None
    if connection_id and not connection: raise ValueError('API không thuộc dự án hoặc đang tắt.')
    if connection:
        rate_limits.check_available(snapshot(connection))
    compatible = compatibility(model, schema)
    if mode in ('parallel','local_first','llm_only') and not connection:
        raise ValueError('Chọn kết nối LLM đang bật cho chế độ này.')
    if (mode in ('parallel','local_first','local_only') or (model and payload.get('require_compatible_model') is True)) and compatible['state'] != 'compatible':
        raise ValueError('Mô hình cục bộ không khớp bộ nhãn hoặc hướng dẫn hiện tại. Chọn mô hình khác hoặc chỉ dùng LLM.')
    routing = {}
    if mode:
        routing['inference_mode'] = mode
    if mode == 'local_first':
        threshold = payload.get('confidence_threshold', 0.8)
        if type(threshold) not in (int,float) or not 0.5 <= threshold <= 1:
            raise ValueError('Ngưỡng Local phải từ 50% đến 100%.')
        routing['confidence_threshold'] = threshold
    config = {}
    if compatible['state'] == 'compatible':
        config = {'id': model.pk, 'name': model.name, 'algorithm': model.algorithm, 'artifact_path': model.artifact_path,
                  'artifact_sha256': artifact_digest(model.artifact_path)}
    use_context = bool(payload.get('use_context', False))
    context_fields = normalize_context_fields(payload.get('context_fields')) if use_context else []
    prompt_version = CONTEXT_PROMPT_VERSION if use_context else PROMPT_VERSION
    qs = project.comments.filter(unusable=False).select_related('source').order_by('id')
    if source: qs = qs.filter(source=source)
    if payload.get('comment_ids'): qs = qs.filter(pk__in=payload['comment_ids'])
    if payload.get('unreviewed_only') is True:
        qs = without_reviews(qs)
    limit = payload.get('limit', 2000)
    if type(limit) is not int or not 1 <= limit <= 2000:
        raise ValueError('Số bình luận phải từ 1 đến 2.000.')
    comments = list(qs[:limit])
    if not comments: raise ValueError('Không có bình luận trong phạm vi đã chọn (tối đa 2.000/lượt).')
    run = AutoLabelRun.objects.create(project=project, actor=actor, schema=schema, request_key=key,
        labels=schema_labels(schema), items=[{'id': c.id, 'text': c.text, 'context': c.context} for c in comments],
        model_config=config, connection_config=snapshot(connection) if connection else {},
        options={**routing, 'llm_first': bool(connection and not model and (mode=='llm_only' or payload.get('llm_first') is True)),
                 'few_shot': bool(payload.get('few_shot', True)), 'use_context': use_context,
                 'context_fields': context_fields, 'prompt_version': prompt_version,
                 'compatibility': compatible, 'demo': project.is_demo,'source_id':source.pk if source else None})
    for c in comments:
        examples = retrieve(project, schema, c) if connection and run.options['few_shot'] else []
        yt_ctx = build_comment_context(c, context_fields) if connection and use_context else {}
        PredictionPair.objects.create(run=run, comment=c, text=c.text, context=c.context, text_hash=text_hash(c.text, c.context),
            branches={'local': {'state': 'pending' if config else ('missing' if not model else 'incompatible'), 'message': compatible['reason']},
                      'api': {'state': 'pending' if connection else 'missing', 'examples': examples, 'context_snapshot': yt_ctx}})
    schedule_predictions(run, actor, bool(config), bool(connection))
    audit(project, actor, 'pair_run_created', run=run.pk, schema=schema.pk, request_key=key)
    return run


def without_reviews(qs):
    submitted = Annotation.objects.filter(status='submitted').values('comment_id')
    return qs.exclude(pk__in=submitted).exclude(pk__in=GoldAnnotation.objects.values('comment_id'))


def schedule_predictions(run, actor, local, api):
    def schedule(branch):
        return enqueue(run.project, actor, 'paired_predict', {'run_id': run.id, 'branch': branch})
    if local and api and run.options.get('inference_mode') == 'local_first':
        # A single worker owns both phases and the same cancellation flag.
        run.local_job = run.llm_job = schedule('local_first')
    else:
        if local: run.local_job = schedule('local')
        if api: run.llm_job = schedule('api')
    run.save(update_fields=['local_job','llm_job'])


def needs_prediction(pair, branch):
    return not prediction_ready(pair, branch) and pair.branches[branch]['state'] != 'not_needed'


@transaction.atomic
def resume_run(run_id, actor, payload):
    old=AutoLabelRun.objects.select_for_update(of=('self',)).select_related('project','schema','local_job','llm_job').get(pk=run_id)
    mutation_guard(old.project,actor,True)
    source=resolve_source(old.project,payload.get('source_id'))
    if not source:raise ValueError('Chọn một video/nguồn để tiếp tục tạo gợi ý.')
    branches=payload.get('branches',[])
    if not isinstance(branches,list) or not branches or any(b not in ('local','api') for b in branches):raise ValueError('Chọn ít nhất một nhánh Local/API hợp lệ.')
    branches=list(dict.fromkeys(branches))
    key=str(payload.get('request_key') or uuid.uuid4())
    if len(key)>80:raise ValueError('Mã yêu cầu quá dài.')
    previous=AutoLabelRun.objects.filter(project=old.project,request_key=key).first()
    if previous:
        if previous.options.get('resume_of')!=old.pk or previous.options.get('source_id')!=source.pk:raise ValueError('Mã yêu cầu đã dùng cho phạm vi khác.')
        return previous
    if any(job and job.status in ('queued','running') for job in (old.local_job,old.llm_job)):raise ValueError('Lượt đang chờ/chạy; hãy đợi kết quả hoặc dừng trước khi tiếp tục.')
    if 'api' in branches:
        rate_limits.check_available(old.connection_config)
    if current_schema(old.project).sha256!=old.schema.sha256:raise ValueError('Bộ nhãn đã đổi. Tạo lượt mới thay vì chạy lại gợi ý cũ.')
    for branch in branches:
        if not (old.model_config if branch=='local' else old.connection_config):raise ValueError('Nhánh '+branch+' chưa có cấu hình. Chọn model/API và tạo lượt mới.')
    originals=[pair for pair in old.pairs.filter(comment__source=source,comment__unusable=False).select_related('comment__source')
               if any(needs_prediction(pair,b) for b in branches)]
    if 'expected_count' in payload and payload['expected_count'] != len(originals):
        raise ValueError('Số bình luận cần thử lại đã thay đổi. Hãy tải lại lượt và kiểm tra trước khi xác nhận.')
    if not originals:raise ValueError('Các nhánh đã chọn đã có đủ gợi ý cho video này.')
    if (old.options.get('inference_mode')=='local_first' and branches==['api'] and
            any(p.branches['local']['state'] in ('pending','running','paused') for p in originals)):
        raise ValueError('Chọn cả Local và LLM để kiểm tra điểm Local trước khi gọi API.')
    if any(p.text_hash!=text_hash(p.comment.text,p.comment.context) for p in originals):raise ValueError('Bình luận đã đổi. Tạo lượt mới cho dữ liệu hiện tại.')
    run=AutoLabelRun.objects.create(project=old.project,actor=actor,schema=old.schema,request_key=key,
        labels=deepcopy(old.labels),items=[{'id':p.comment_id,'text':p.text,'context':p.context} for p in originals],
        model_config=deepcopy(old.model_config),connection_config=deepcopy(old.connection_config),
        options={**old.options,'resume_of':old.pk,'source_id':source.pk,'selected_branches':branches})
    for original in originals:
        states={}
        for branch in ('local','api'):
            state=deepcopy(original.branches.get(branch,{}))
            if branch=='api' and old.options.get('use_context') and 'context_snapshot' not in state:
                state['context_snapshot']=build_comment_context(original.comment,old.options.get('context_fields'))
            state['source_pair_id']=original.pk
            if prediction_ready(original,branch):state['state']='complete'
            else:
                state.update(state='pending' if branch in branches else 'paused',error='')
                for field in ('started_at','finished_at'):state.pop(field,None)
                if branch=='api' and branch in branches:
                    state['examples']=retrieve(old.project,old.schema,original.comment) if run.options.get('few_shot') else []
            states[branch]=state
        PredictionPair.objects.create(run=run,comment=original.comment,text=original.text,context=original.context,text_hash=original.text_hash,
            local_prediction_id=original.local_prediction_id if prediction_ready(original,'local') else None,
            api_prediction_id=original.api_prediction_id if prediction_ready(original,'api') else None,branches=states)
    todo={b for b in branches if any(needs_prediction(p,b) for p in originals)}
    schedule_predictions(run, actor, 'local' in todo, 'api' in todo)
    audit(old.project,actor,'pair_run_resumed',run=run.pk,source_run=old.pk,source=source.pk,branches=branches)
    return run


def artifact_signature(path):
    return tuple((p.name,p.stat().st_size,p.stat().st_mtime_ns) for p in sorted(Path(path).iterdir()) if p.is_file())


def run_branch(job, payload):
    run = AutoLabelRun.objects.get(pk=payload['run_id'], project=job.project)
    branch = payload['branch']
    if branch == 'local_first' and run.options.get('inference_mode') == 'local_first':
        local = run_predictions(job, run, 'local', 0, 50)
        api = run_predictions(job, run, 'api', 50, 50)
        return {'run_id':run.pk, 'branch':branch, 'errors':local['errors']+api['errors'],
                'api_skipped':run.pairs.filter(branches__api__state='not_needed').count()}
    if branch not in ('local', 'api'): raise ValueError('Nhánh không hợp lệ.')
    return run_predictions(job, run, branch, 0, 100)


def run_predictions(job, run, branch, start, span):
    from core.jobs.runner import tick, Cancelled
    local_error=None; signature=None
    if branch=='local':
        try:
            if artifact_digest(run.model_config['artifact_path'])!=run.model_config['artifact_sha256']:raise ValueError('Artifact đã đổi; tạo lượt mới.')
            signature=artifact_signature(run.model_config['artifact_path'])
        except (OSError,ValueError):local_error='Không có artifact hoặc artifact đã đổi; tạo lượt mới/cài đúng trọng số.'
    ids = list(run.pairs.filter(**{f'branches__{branch}__state__in':['pending','error']})
               .order_by('id').values_list('id', flat=True))
    for index, pair_id in enumerate(ids):
        # Leave untouched rows pending for a user-initiated retry. Never charge
        # another request or mark unsent items as provider errors during a 429.
        if branch == 'api' and rate_limits.remaining(run.connection_config):
            break
        tick(job, start + index / len(ids) * span, 'Đang chạy nhánh ' + branch)
        with transaction.atomic():
            pair = PredictionPair.objects.select_for_update().select_related('comment').get(pk=pair_id)
            state = pair.branches[branch]
            if state['state'] not in ('pending', 'error'): continue
            state.update(state='running', started_at=timezone.now().isoformat(), attempts=state.get('attempts', 0) + 1)
            pair.save(update_fields=['branches'])
        started = time.perf_counter()
        try:
            if branch == 'local':
                if local_error:raise ValueError(local_error)
                if artifact_signature(run.model_config['artifact_path'])!=signature:raise ValueError('Artifact thay đổi trong khi chạy; tạo lượt mới.')
                if current_schema(run.project).sha256 != run.schema.sha256:
                    raise ValueError('Schema đã đổi; tạo lượt mới.')
                value = local_predict(run.project, [pair.text], run.model_config['id'])[0]
                config = dict(run.model_config)
                details = value.get('config_snapshot') or {}
                score = details.get('confidence')
                if type(score) in (float,int) and 0 <= score <= 1:
                    config.update(confidence=score, confidence_kind=details.get('confidence_kind'))
            else:
                connection = ProviderConnection.objects.get(pk=run.connection_config['id'], project=run.project)
                if snapshot(connection) != run.connection_config: raise ValueError('Cấu hình API đã đổi; tạo lượt mới.')
                use_context = bool(run.options.get('use_context', False))
                context_fields = run.options.get('context_fields', [])
                prompt_version = run.options.get('prompt_version', CONTEXT_PROMPT_VERSION if use_context else PROMPT_VERSION)
                prompt_context = {'guidelines': run.schema.snapshot['guidelines'], 'examples': state.get('examples', []),
                                  'prompt_version': prompt_version, 'use_context': use_context}
                if use_context:
                    prompt_context['youtube_context'] = state.get('context_snapshot', {})
                else:
                    prompt_context['context'] = ''
                prompt_context['context_fields'] = context_fields
                value = api_predict(connection, pair.text, run.labels, sentence_only=True, prompt_context=prompt_context)
                config = {**run.connection_config, **prompt_context,
                          'youtube_context': prompt_context.get('youtube_context', {}),
                          'context_snapshot': state.get('context_snapshot', {}) if use_context else {}}
            parsed = parse_result(value, pair.text, run.labels, sentence_only=branch == 'api')
            # Keep local Unicode offsets; sentence comparison does not compare spans.
            with transaction.atomic():
                pair = PredictionPair.objects.select_for_update().get(pk=pair.pk)
                mutation_guard(run.project, job.actor, True)
                field = 'local_prediction' if branch == 'local' else 'api_prediction'
                if not getattr(pair, field + '_id'):
                    pred = Prediction.objects.create(comment=pair.comment, provider=branch,
                        model_version=value.get('model_version', config.get('name', config.get('model', branch))),
                        config_snapshot={**config, 'schema_id': run.schema_id, 'schema_sha256': run.schema.sha256,
                                         'text_hash': pair.text_hash, 'run_id': run.id, 'level': 'sentence_single'},
                        **parsed, latency_ms=(time.perf_counter()-started)*1000,
                        input_tokens=value.get('input_tokens', 0), output_tokens=value.get('output_tokens', 0),
                        estimated_cost_usd=value.get('estimated_cost_usd', 0))
                    setattr(pair, field, pred)
                pair.branches[branch].update(state='complete', finished_at=timezone.now().isoformat(), error='')
                if (branch=='local' and run.options.get('inference_mode')=='local_first'
                        and config.get('confidence',-1) >= run.options['confidence_threshold']
                        and pair.branches['api']['state'] in ('pending','paused')
                        and not pair.branches['api'].get('attempts')):
                    pair.branches['api']['state']='not_needed'
                pair.save()
        except Cancelled:
            raise
        except Exception as exc:
            with transaction.atomic():
                pair = PredictionPair.objects.select_for_update().get(pk=pair.pk)
                pair.branches[branch].update(state='error', error=str(exc)[:300] if isinstance(exc, ValueError) else 'Dịch vụ lỗi/timeout; chưa có nhãn.',
                                             finished_at=timezone.now().isoformat(), retry_after=getattr(exc, 'retry_after', None))
                pair.save(update_fields=['branches'])
    return {'run_id': run.id, 'branch': branch, 'errors': sum(p.branches[branch]['state'] == 'error' for p in run.pairs.all())}


@transaction.atomic
def decision(pair_id, user, payload, adjudicating=False):
    # AutoLabelRun.schema is nullable for legacy runs. PostgreSQL cannot lock the
    # nullable side of its outer join; lock the pair only, then prefs/comment below.
    pair = PredictionPair.objects.select_for_update(of=('self',)).select_related('run__project', 'run__schema', 'comment').get(pk=pair_id)
    source=resolve_source(pair.run.project,payload.get('source_id'))
    if source and pair.comment.source_id!=source.pk:raise ValueError('Bình luận không thuộc video/nguồn đã chọn.')
    mutation_guard(pair.run.project, user)
    # Lock the shared annotation row through its comment just like the original workspace.
    Comment.objects.select_for_update().get(pk=pair.comment_id)
    if pair.text_hash!=text_hash(pair.comment.text,pair.comment.context) and payload.get('action','confirm') not in ('skip','escalate','needs_context','undecidable'):
        raise ValueError('Văn bản/ngữ cảnh đã đổi. Tạo lượt mới trước khi quyết định.')
    d, _ = PairDecision.objects.select_for_update().get_or_create(pair=pair, user=user, defaults={'schema': pair.run.schema, 'status': 'draft'})
    if d.revision != int(payload.get('revision', 0)): raise ValueError('Quyết định đã đổi ở phiên khác; tải lại.')
    action = payload.get('action', 'confirm'); label = payload.get('label', '')
    from reviewing.paired import clock_tick
    schema=current_schema(pair.run.project)
    keys = {x['key'] for x in schema_labels(schema)}
    if action in ('preliminary', 'confirm') and label not in keys: raise ValueError('Chọn đúng một nhãn trong schema.')
    if d.schema_id!=schema.pk:
        for event in d.history:
            event.setdefault('schema_id',d.schema_id);event.setdefault('schema_snapshot',d.schema.snapshot)
    d.schema=schema
    if (action == 'confirm' and pair.run.options.get('llm_first') and not adjudicating
            and branch_statuses(pair)['api']['state'] in ('queued', 'running')):
        raise ValueError('Đang chờ nhãn sơ bộ của LLM. Hãy kiểm tra gợi ý trước khi xác nhận.')
    if action == 'preliminary':
        if d.exposed_at: raise ValueError('Đã xem gợi ý; không ghi lại thành lượt độc lập.')
        d.preliminary_label = label; d.status = 'preliminary'
        clock_tick(d,'heartbeat','first_decision')
    elif action in ('confirm', 'skip', 'escalate', 'needs_context', 'undecidable'):
        if pair_disagrees(pair) and action == 'confirm' and not d.preliminary_label and not d.exposed_at and not adjudicating:
            raise ValueError('Cần chọn nhãn độc lập trước khi xem/giữ quyết định bất đồng.')
        own = Annotation.objects.filter(comment=pair.comment, user=user).select_related('label').first()
        if (own.revision if own else 0) != int(payload.get('annotation_revision', 0)):
            raise ValueError('Nhãn đã đổi ở phiên khác; tải lại.')
        before = {'label': own.label.key if own and own.label else None, 'revision': own.revision if own else 0,
                  'spans': own.spans if own else []}
        # Human spans are independent of model spans. Older clients that omit them preserve existing work.
        spans = own.spans if own else []
        if action == 'confirm' and 'spans' in payload:
            spans = validate_spans(pair.text, payload['spans'], pair.run.project)
        d.status = {'confirm': 'confirmed', 'skip': 'skipped', 'escalate': 'escalated'}.get(action, action)
        d.label = label if action == 'confirm' else ''
        clock_tick(d,'finish','first_decision')
        own, _ = Annotation.objects.update_or_create(comment=pair.comment, user=user, defaults={
            'label': ProjectLabel.objects.get(project=pair.run.project, key=label,enabled=True) if action == 'confirm' else None,
            'status': 'submitted' if action == 'confirm' else 'skipped', 'note': str(payload.get('note', ''))[:4000],
            'spans': spans,
            'seconds':d.clock.get('active',0),
            'assisted': bool(d.exposed_at or (own and own.assisted) or AIExposure.objects.filter(comment=pair.comment, user=user).exists()
                             or pair.comment_id in human_label_exposures(pair.run.project,user)),
            'revision': before['revision'] + 1})
        d.annotation = own
        AnnotationEvent.objects.create(comment=pair.comment, user=user, action='pair_decision', before=before,
            after={'label': d.label, 'spans': own.spans, 'revision': own.revision, 'pair_id': pair.pk, 'schema_id': d.schema_id, 'predictions': d.viewed_predictions})
    else: raise ValueError('Thao tác quyết định không hợp lệ.')
    d.note = str(payload.get('note', ''))[:4000]; d.revision += 1
    d.history.append({'revision': d.revision, 'action': action, 'label': label, 'at': timezone.now().isoformat(), 'predictions': d.viewed_predictions,
                      'schema_id':schema.pk,'schema_snapshot':schema.snapshot,
                      'annotation_revision': d.annotation.revision if d.annotation_id else None})
    d.save(); audit(pair.run.project, user, 'pair_decision', pair=pair.pk, decision=d.pk, revision=d.revision, action_type=action)
    return d
