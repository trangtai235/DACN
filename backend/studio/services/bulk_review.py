"""Accept saved sentence suggestions without simulating individual human reviews."""
from django.db import transaction
from django.utils import timezone

from core.models import Comment, audit
from reviewing.paired import clock_tick
from studio.models import AIExposure, Annotation, AnnotationEvent, GoldAnnotation, PairDecision, ProjectLabel
from .adaptation import current_schema
from .collaboration import pair_state, prediction_ready
from .projects import mutation_guard


def suggestion_kind(pair, state, decisions, blocked, keys):
    # Shared by the queue preview and the locked write. Never send label values in the queue.
    if blocked or pair.comment.unusable or pair.comment.first_label or state in ('stale', 'pending', 'queued', 'incompatible'):
        return None
    if any(d.status != 'draft' or d.revision or d.note or d.preliminary_label for d in decisions):
        return None
    ready = [branch for branch in ('local', 'api') if prediction_ready(pair, branch)]
    for branch in ready:
        pred = getattr(pair, branch + '_prediction')
        if pred.comment_id != pair.comment_id or pred.label not in keys:
            return None
    if len(ready) == 2:
        return state if state in ('agreement', 'disagreement') else None
    return ready[0] if ready else None


def prior_label(annotations, user):
    """Only the reviewer's own submitted label can be carried into another run."""
    if len(annotations) == 1:
        own = annotations[0]
        if own.user_id == user.pk and own.status == 'submitted' and own.label_id:
            return own
    return None


def preview_row(pair, user, state, decisions, gold, keys):
    annotations = list(pair.comment.annotations.all())
    own = prior_label(annotations, user)
    blocked = gold or bool(annotations and (not own or own.label.key not in keys))
    kind = suggestion_kind(pair, state, decisions, blocked, keys)
    row = {'id': pair.pk, 'comment_id': pair.comment_id, 'source_id': pair.comment.source_id, 'bulk_kind': kind}
    if kind and own:
        row['previous'] = {'id': own.pk, 'revision': own.revision, 'matches': [
            b for b in ('local', 'api') if prediction_ready(pair, b) and
            getattr(pair, b + '_prediction').label == own.label.key]}
    return row


@transaction.atomic
def accept_suggestions(run, user, source, selection, conflict):
    if conflict not in ('skip', 'local', 'api'):
        raise ValueError('Chọn cách xử lý khi hai mô hình bất đồng.')
    if not isinstance(selection, list) or not 1 <= len(selection) <= 2000:
        raise ValueError('Cần chọn từ 1 đến 2.000 gợi ý trong một lượt.')
    expected = {}
    for item in selection:
        if (not isinstance(item, dict) or type(item.get('id')) is not int or item['id'] in expected
                or item.get('kind') not in ('local', 'api', 'agreement', 'disagreement')):
            raise ValueError('Danh sách gợi ý không hợp lệ.')
        expected[item['id']] = item

    # Lock pairs before project settings in the same order as a single decision.
    qs = run.pairs.filter(pk__in=expected, comment__project=run.project)
    if source:
        qs = qs.filter(comment__source=source)
    pairs = list(qs.select_for_update(of=('self',)).select_related('local_prediction', 'api_prediction')
                 .order_by('pk'))
    if len(pairs) != len(expected):
        raise ValueError('Có bình luận ngoài lượt hoặc nguồn đang chọn.')
    mutation_guard(run.project, user)
    schema = current_schema(run.project)
    labels = {label.key: label for label in ProjectLabel.objects.filter(project=run.project, enabled=True)}
    comments = {c.pk: c for c in Comment.objects.select_for_update().filter(
        pk__in=[p.comment_id for p in pairs], project=run.project).order_by('pk')}
    # Annotations are shared across runs. Never modify one in a bulk operation.
    annotations = {}
    for a in Annotation.objects.filter(comment_id__in=comments).select_related('label'):
        annotations.setdefault(a.comment_id, []).append(a)
    blocked = set(GoldAnnotation.objects.filter(comment_id__in=comments).values_list('comment_id', flat=True))
    decisions = {}
    for d in PairDecision.objects.select_for_update().filter(pair_id__in=expected).order_by('pk'):
        decisions.setdefault(d.pair_id, []).append(d)

    accepted = []
    for pair in pairs:
        pair.run = run
        pair.comment = comments[pair.comment_id]
        existing = decisions.get(pair.pk, [])
        kind = suggestion_kind(pair, pair_state(pair, schema=schema), existing, pair.comment_id in blocked, labels)
        item = expected[pair.pk]
        if kind != item['kind'] or (kind == 'disagreement' and conflict == 'skip'):
            continue
        branch = conflict if kind == 'disagreement' else 'local' if kind == 'agreement' else kind
        prediction = getattr(pair, branch + '_prediction')
        prior = annotations.get(pair.comment_id, [])
        own = prior_label(prior, user)
        if prior and (not own or own.label.key not in labels):
            continue
        if ((item.get('previous_id'), item.get('previous_revision')) !=
                ((own.pk, own.revision) if own else (None, None))):
            continue
        reuse = bool(own and own.label.key != prediction.label)
        if reuse != (item.get('reuse') is True):
            continue
        d = next((d for d in existing if d.user_id == user.pk), None) or PairDecision(pair=pair, user=user)
        d.schema, d.label, d.status, d.revision = schema, own.label.key if own else prediction.label, 'confirmed', 1
        if own:
            d.annotation, d.note = own, own.note
        if d.clock:
            clock_tick(d, 'finish', 'first_decision')
        # A bulk click is assisted, but does not mean the reviewer opened every prediction.
        d.history = [{'action': 'bulk_reuse' if reuse else 'bulk_accept', 'revision': 1,
                      'label': d.label, 'at': timezone.now().isoformat(),
                      'kind': kind, 'branch': branch, 'prediction_id': prediction.pk,
                      'predictions': d.viewed_predictions, 'schema_id': schema.pk, 'schema_snapshot': schema.snapshot,
                      'annotation_revision': own.revision if own else 1}]
        accepted.append(d)

    if not accepted:
        return []
    fresh = [d for d in accepted if not d.annotation_id]
    created = Annotation.objects.bulk_create([
        Annotation(comment_id=d.pair.comment_id, user=user, label=labels[d.label], assisted=True,
                   seconds=d.clock.get('active', 0)) for d in fresh])
    for d, annotation in zip(fresh, created):
        d.annotation = annotation
    for d in accepted:
        d.updated_at = timezone.now()
    PairDecision.objects.bulk_update([d for d in accepted if d.pk],
        ['schema', 'label', 'status', 'revision', 'clock', 'annotation', 'note', 'history', 'updated_at'])
    PairDecision.objects.bulk_create([d for d in accepted if not d.pk])
    AIExposure.objects.bulk_create([AIExposure(comment_id=d.pair.comment_id, user=user) for d in accepted],
                                   ignore_conflicts=True)
    AnnotationEvent.objects.bulk_create([
        AnnotationEvent(comment_id=d.pair.comment_id, user=user, action='bulk_accept',
                        before={'label': None, 'revision': 0, 'spans': []},
                        after={'pair_id': d.pair_id, 'label': d.label, 'revision': 1, 'spans': [],
                               'schema_id': schema.pk, 'prediction_id': d.history[-1]['prediction_id']})
        for d in fresh])
    ids = [d.pair_id for d in accepted]
    audit(run.project, user, 'bulk_accept', run=run.pk, source_id=source.pk if source else None,
          conflict=conflict, pairs=ids, reused=[d.pair_id for d in accepted if d.history[-1]['action']=='bulk_reuse'])
    return ids
