"""Project-scoped management, blind ballots and read-only results."""
from django.db import transaction
from django.db.models import Count
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_GET, require_POST

from core.api.common import api, data, in_blind, manager, project_for
from studio.models import ReferenceSet
from studio.services import ground_truth as gt
from studio.services.adaptation import schema_labels
from studio.services.projects import mutation_guard
from studio.services.reference_report import available_runs, report, workbook


def summary(d, user):
    return {'id': d.pk, 'name': d.name, 'status': d.status, 'version': d.version,
            'source': d.origin['name'], 'archive': d.origin['kind'] == 'archive',
            'retrospective': bool(d.origin.get('previous_predictions') or d.origin['kind'] == 'archive'),
            'role': gt.role_for(d, user)}


@api
@require_GET
def overview(request):
    project = project_for(request, request.GET['project'])
    manage = manager(project, request.user)
    sets = project.reference_sets.all()
    if not manage:
        sets = sets.filter(gt.assigned(request.user)).exclude(status='cancelled')
    items = [{**summary(d, request.user), 'total': d.n}
             for d in sets.annotate(n=Count('items')).order_by('-id')]
    return JsonResponse({'sets': items, 'manage': manage})


@api
@require_POST
@transaction.atomic
def create(request):
    payload = data(request)
    project = project_for(request, payload['project'], True)
    mutation_guard(project, request.user, True)
    dataset = gt.create(project, request.user, payload, request.FILES.get('archive'))
    return JsonResponse({'id': dataset.pk})


@api
@require_GET
def detail(request, pk):
    project = project_for(request, request.GET['project'])
    d = get_object_or_404(project.reference_sets.select_related('schema'), pk=pk)
    manage = manager(project, request.user)
    role = gt.role_for(d, request.user)
    if not manage and (not role or d.status == 'cancelled'):
        raise PermissionError('Bạn chưa được phân công.')
    rows = list(d.items.only('pk','original_id','vote_a','vote_b','decision','spot_check','final_label').order_by('pk'))
    p = gt.progress(rows)
    result = {**summary(d, request.user), 'total': len(rows), 'labels': schema_labels(d.schema),
              'guidelines': d.schema.snapshot['guidelines'], 'previous': d.previous_id}
    if manage:
        result['roles'] = {role: getattr(d, role+'_id') for role in gt.ROLES}
        if d.status == 'draft':
            members = list(project.memberships.select_related('user'))
            options = gt.eligibility(d, members)
            result['seen'] = options.pop('seen')
            result['eligibility'] = options
    if manage or role == 'judge':
        result['judge_prior_exposure'] = d.judge_prior_exposure
    done = p['reader_a'] == p['reader_b'] == len(rows)
    # A reader cannot infer another person's vote from per-item status.
    result['progress'] = {k: p[k] for k in ('reader_a','reader_b')}
    if done and (manage or role == 'judge'):
        result['progress'].update(p)
        if manage:
            result['agreement'] = gt.agreement(rows)
    item = gt.next_item(d, rows, role)
    if item:
        item.refresh_from_db(fields=['text','context'])
        result['item'] = {'id': item.pk, 'code': item.original_id, 'text': item.text, 'context': item.context}
    if d.status == 'locked' and manage:
        result['can_measure'] = not in_blind(project, request.user)
        result['next_version'] = getattr(getattr(d, 'successor', None), 'pk', None)
        if result['can_measure'] and not result['archive']:
            result['runs'] = [{'id': r.pk, 'local': bool(r.local_job_id), 'api': bool(r.llm_job_id),
                               'fields': r.options.get('context_fields', []) if r.options.get('use_context') else []}
                              for r in available_runs(d).defer('items', 'connection_config', 'model_config')]
    return JsonResponse(result)


@api
@require_POST
@transaction.atomic
def change(request, pk):
    payload = data(request)
    action = payload.get('action')
    manage = action != 'vote'
    project = project_for(request, payload['project'], manage)
    mutation_guard(project, request.user, manage)
    d = get_object_or_404(ReferenceSet.objects.select_for_update(), project=project, pk=pk)
    if action == 'assign':
        gt.assign(d, request.user, payload)
    elif action == 'vote':
        gt.vote(d, request.user, payload)
    elif action in ('lock', 'cancel'):
        gt.finish(d, request.user, cancel=action == 'cancel')
    elif action == 'version':
        d = gt.create(project, request.user, payload, previous=d)
    else:
        raise ValueError('Thao tác không hợp lệ.')
    return JsonResponse({'id': d.pk, 'status': d.status})


@api
@require_GET
def results(request, pk):
    project = project_for(request, request.GET['project'], True)
    d = get_object_or_404(project.reference_sets.select_related('schema'), pk=pk)
    if in_blind(project, request.user):
        raise PermissionError('Hoàn thành phiên chấm độc lập trước khi xem kết quả.')
    run_ids = [int(k) for k in request.GET.get('runs','').split(',') if k]
    result = report(d, run_ids)
    if request.GET.get('format') == 'xlsx':
        return HttpResponse(workbook(result),
                            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                            headers={'Content-Disposition': f'attachment; filename="GroundTruth-{pk}-v{d.version}.xlsx"'})
    return JsonResponse(result)
