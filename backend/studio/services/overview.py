"""Small aggregate payload for the home page. Never send prediction or comment text."""
from django.db.models import Avg, Count, Exists, F, IntegerField, OuterRef, Q, Sum
from django.db.models.functions import Cast
from studio.models import Annotation, GoldAnnotation, PairDecision, PredictionPair


def overview(project, source, manage):
    comments = project.comments.all()
    if source:
        comments = comments.filter(source=source)
    submitted = Annotation.objects.filter(comment__in=comments, status='submitted')
    predictions = PredictionPair.objects.filter(run__project=project, comment__in=comments)
    result = {
        'total': comments.count(),
        'reviewed': submitted.values('comment_id').distinct().count(),
        'gold': GoldAnnotation.objects.filter(comment__in=comments).count(),
        'runs': [],
    }
    if manage:
        result['labels'] = list(submitted.values('label__name').annotate(n=Count('id')).order_by('-n'))
        ready = predictions.filter(Q(local_prediction__isnull=False) | Q(api_prediction__isnull=False))
        result['processed'] = ready.values('comment_id').distinct().count()

    # Limit the expensive metrics to recent runs. Repeated comments count once per run.
    recent = list(predictions.order_by('-run_id').values_list('run_id', flat=True).distinct()[:8])
    if not recent:
        return result
    confirmed = PairDecision.objects.filter(pair_id=OuterRef('pk'), status='confirmed')
    escalated = PairDecision.objects.filter(pair_id=OuterRef('pk'), status__in=['escalated', 'needs_context', 'undecidable'])
    both = Q(local_prediction__isnull=False, api_prediction__isnull=False)
    counts = predictions.filter(run_id__in=recent).annotate(
        confirmed=Exists(confirmed), disputed=Exists(escalated)
    ).values('run_id').annotate(
        total=Count('id'),
        reviewed=Count('id', filter=Q(disputed=False) & (Q(confirmed=True) | Q(comment__gold_annotation__isnull=False))),
        waiting=Count('id', filter=Q(disputed=True)),
        paired=Count('id', filter=both),
        different=Count('id', filter=both & ~Q(local_prediction__label=F('api_prediction__label'))),
        local_ms=Avg('local_prediction__latency_ms'),
        api_ms=Avg('api_prediction__latency_ms'),
        api_errors=Count('id', filter=Q(branches__api__state='error')),
        skipped=Count('id', filter=Q(branches__api__state='not_needed')),
        api_results=Count('api_prediction_id'),
        attempts=Sum(Cast('branches__api__attempts', IntegerField()), default=0),
    )
    by_run = {row['run_id']: row for row in counts}
    runs = project.auto_label_runs.filter(pk__in=recent).select_related('local_job', 'llm_job').only(
        'id', 'created_at', 'options', 'local_job__status', 'llm_job__status')
    for run in runs.order_by('-id'):
        row = by_run.get(run.pk)
        if not row:
            continue
        active = any(job and job.status in ('queued', 'running') for job in (run.local_job, run.llm_job))
        item = dict(id=run.pk, active=active, created=run.created_at.isoformat(),
                    total=row['total'], reviewed=row['reviewed'], waiting=row['waiting'],
                    source=run.options.get('source_id'), mode=run.options.get('inference_mode'))
        if manage:
            item.update(row)
        result['runs'].append(item)
    return result
