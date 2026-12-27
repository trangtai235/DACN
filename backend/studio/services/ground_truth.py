"""Independent, double-read evaluation sets, separate from ordinary HITL labels."""
import math
import random
from collections import Counter

from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone

from core.models import Comment, Membership, audit
from studio.models import (AIExposure, Annotation, AutoLabelRun, PairDecision,
                           ReferenceItem, ReferenceSet)
from .adaptation import current_schema, schema_labels, text_hash
from .projects import resolve_source
from .reference_archive import archived_pairs, STUDY

ROLES = ('reader_a', 'reader_b', 'judge')
VOTES = {'reader_a': 'vote_a', 'reader_b': 'vote_b', 'judge': 'decision'}


def assigned(user):
    return Q(reader_a=user) | Q(reader_b=user) | Q(judge=user)


def require_outside_ballot(project, user):
    if project.reference_sets.filter(assigned(user), status='active').exists():
        raise PermissionError('Đang chấm độc lập. Vào Nhãn tham chiếu để hoàn thành bộ đang mở.')


def role_for(dataset, user):
    return next((r for r in ROLES if getattr(dataset, r + '_id') == user.id), None)


def create(project, actor, payload, upload=None, previous=None):
    name = (previous.name if previous else str(payload.get('name') or '')).strip()
    if not 1 <= len(name) <= 160 or '\x00' in name:
        raise ValueError('Tên bộ đánh giá cần từ 1 đến 160 ký tự.')
    if previous:
        if previous.status != 'locked' or hasattr(previous, 'successor'):
            raise ValueError('Chỉ tạo phiên bản từ bản đã khóa mới nhất.')
        rows = previous.items.order_by('pk').values_list('original_id', 'text', 'context', 'archived')
        schema, origin = previous.schema, previous.origin.copy()
        origin.pop('judge_prior_exposure', None)
    elif payload.get('mode') == 'archive':
        run = get_object_or_404(AutoLabelRun, project=project, pk=payload.get('run'), schema__isnull=False)
        rows = archived_pairs(upload, run)
        schema = run.schema
        origin = {'kind': 'archive', 'run': run.pk, 'source': run.options.get('source_id'),
                  'name': f'Lượt #{run.pk} · 22 cặp A/B', 'fingerprint': STUDY}
    else:
        source = resolve_source(project, payload.get('source'))
        if not source:
            raise ValueError('Chọn một nguồn dữ liệu.')
        schema = current_schema(project)
        qs = project.comments.filter(source=source, unusable=False)
        n = int(payload.get('size') or 0)
        total = qs.count()
        if not total:
            raise ValueError('Nguồn này chưa có bình luận dùng được.')
        if n < 0 or n > total or (n or total) > 2000:
            raise ValueError(f'Chọn từ 1 đến {min(total, 2000)} bình luận hợp lệ trong nguồn.')
        seed = random.SystemRandom().randrange(2**32)
        if n:
            ids = random.Random(seed).sample(list(qs.order_by('pk').values_list('pk', flat=True)), n)
            qs = qs.filter(pk__in=ids)
        rows = [(i, t, c, {}) for i, t, c in qs.order_by('pk').values_list('pk', 'text', 'context')]
        origin = {'kind': 'source', 'name': source.name, 'source': source.pk,
                  'video': source.external_id if source.kind == 'youtube' else '', 'seed': seed,
                  'previous_predictions': qs.filter(predictions__isnull=False).exists()}
    keys = {r['key'] for r in schema_labels(schema)}
    if len(keys) < 2 or any(v['label'] not in keys for _, _, _, ab in rows for v in ab.values()):
        raise ValueError('Bộ nhãn không phù hợp với dữ liệu cần đánh giá.')
    dataset = ReferenceSet.objects.create(project=project, creator=actor, name=name, schema=schema, origin=origin,
                                          previous=previous, version=previous.version + 1 if previous else 1)
    ReferenceItem.objects.bulk_create([
        ReferenceItem(dataset=dataset, original_id=cid, source_id_snapshot=origin.get('source'),
                      text=t, context=c, text_hash=text_hash(t, c), archived=ab)
        for cid, t, c, ab in rows])
    audit(project, actor, 'reference_set_created', dataset=dataset.pk, count=len(rows), version=dataset.version)
    return dataset


def prior_exposure(dataset, users):
    from .collaboration import human_label_exposures
    ids = dataset.items.values_list('original_id', flat=True)
    project = dataset.project
    seen = set(AIExposure.objects.filter(comment__project=project, comment_id__in=ids,
                                          user_id__in=users).values_list('user_id', flat=True))
    seen.update(PairDecision.objects.filter(pair__run__project=project, pair__comment_id__in=ids,
                                             user_id__in=users).values_list('user_id', flat=True))
    seen.update(Annotation.objects.filter(comment__project=project, comment_id__in=ids,
                                           user_id__in=users).values_list('user_id', flat=True))
    seen.update(Comment.objects.filter(project=project, pk__in=ids,
                                        first_actor_id__in=users).values_list('first_actor_id', flat=True))
    for uid in users:
        if human_label_exposures(project, uid).intersection(ids):
            seen.add(uid)
    return seen


def eligibility(dataset, members):
    """Return distinct candidate pools for the same rules used at assignment."""
    from core.api.common import in_blind
    seen = prior_exposure(dataset, [m.user_id for m in members])
    result = {'seen': sorted(seen), 'readers': [], 'judges': [], 'busy': [], 'inactive': []}
    for member in members:
        uid = member.user_id
        if not member.user.is_active:
            result['inactive'].append(uid)
        elif in_blind(dataset.project, member.user):
            result['busy'].append(uid)
        elif uid not in seen:
            result['readers'].append(uid)
            result['judges'].append(uid)
        elif member.role == 'manager' or uid == dataset.project.owner_id:
            result['judges'].append(uid)
    return result


def assign(dataset, actor, payload):
    if dataset.status != 'draft':
        raise ValueError('Bộ này đã được phân công.')
    users = [int(payload.get(r) or 0) for r in ROLES]
    members = list(Membership.objects.select_related('user').filter(project=dataset.project, user_id__in=users))
    if len(set(users)) != 3 or len(members) != 3 or any(not m.user.is_active for m in members):
        raise ValueError('Cần ba thành viên khác nhau đang hoạt động trong cùng dự án.')
    choices = eligibility(dataset, members)
    if choices['busy']:
        raise ValueError('Một thành viên đang chấm độc lập ở phiên khác. Hoàn tất phiên đó trước.')
    if any(uid not in choices['readers'] for uid in users[:2]):
        raise ValueError('Cả hai người chấm phải chưa xem gợi ý AI hoặc nhãn cũ của các câu trong bộ này.')
    if users[2] not in choices['judges']:
        raise ValueError('Chỉ quản lý dự án được phân xử khi đã xem gợi ý AI hoặc nhãn cũ.')
    # Freeze the exception at assignment. Later activity cannot grant it retroactively.
    dataset.origin = {**dataset.origin, 'judge_prior_exposure': users[2] in choices['seen']}
    for role, uid in zip(ROLES, users):
        setattr(dataset, role + '_id', uid)
    dataset.status = 'active'
    dataset.save()
    audit(dataset.project, actor, 'reference_assigned', dataset=dataset.pk, users=users,
          judge_prior_exposure=dataset.judge_prior_exposure)


def agreement(rows):
    pairs = [(r.vote_a['label'], r.vote_b['label']) for r in rows if r.vote_a and r.vote_b]
    n = len(pairs)
    same = sum(a == b for a, b in pairs)
    left, right = Counter(a for a, _ in pairs), Counter(b for _, b in pairs)
    expected = sum(left[k] * right[k] for k in left)
    return {'n': n, 'same': same, 'different': n - same, 'agreement': same / n if n else None,
            'kappa': (same * n - expected) / (n*n - expected) if n*n != expected else None}


def needs_judge(row):
    return bool(row.vote_a and row.vote_b and not row.decision and
                (row.spot_check or row.vote_a['label'] != row.vote_b['label']))


def progress(rows):
    return {'total': len(rows), 'reader_a': sum(bool(r.vote_a) for r in rows),
            'reader_b': sum(bool(r.vote_b) for r in rows), 'judge': sum(bool(r.decision) for r in rows),
            'checks': sum(r.spot_check for r in rows), 'remaining': sum(needs_judge(r) for r in rows),
            'resolved': sum(bool(r.final_label) for r in rows)}


def next_item(dataset, rows, role):
    if dataset.status != 'active' or not role:
        return None
    if role == 'judge':
        if not all(r.vote_a and r.vote_b for r in rows):
            return None
        candidates = [r for r in rows if needs_judge(r)]
    else:
        candidates = [r for r in rows if not getattr(r, VOTES[role])]
    return candidates[0] if candidates else None


def vote(dataset, user, payload):
    role = role_for(dataset, user)
    if not role or dataset.status != 'active':
        raise PermissionError('Bạn chưa được phân công hoặc bộ đã đóng.')
    if role == 'judge' and dataset.judge_prior_exposure:
        from core.api.common import manager
        if not manager(dataset.project, user):
            raise PermissionError('Cần quyền quản lý dự án để phân xử khi đã xem gợi ý hoặc nhãn cũ.')
        if payload.get('acknowledge_prior_exposure') is not True:
            raise ValueError('Hãy xác nhận đã xem gợi ý hoặc nhãn cũ trước khi phân xử.')
    elif payload.get('independent') is not True or prior_exposure(dataset, [user.id]):
        raise ValueError('Chỉ chấm khi chưa xem kết quả AI và nhãn cũ.')
    rows = list(dataset.items.only('pk','vote_a','vote_b','decision','spot_check','final_label').order_by('pk'))
    row = next_item(dataset, rows, role)
    if not row or row.pk != int(payload.get('item') or 0):
        raise ValueError('Phiếu đã thay đổi hoặc đã nộp. Hãy tải lại.')
    label, note = payload.get('label'), str(payload.get('note') or '').strip()
    if label not in {r['key'] for r in schema_labels(dataset.schema)}:
        raise ValueError('Nhãn không thuộc bộ hướng dẫn đã chốt.')
    if (role == 'judge' and not note) or len(note) > 2000 or '\x00' in note:
        raise ValueError('Cần lý do khi phân xử hoặc kiểm tra. Tối đa 2.000 ký tự.')
    field = VOTES[role]
    setattr(row, field, {'label': label, 'note': note, 'user': user.pk, 'at': timezone.now().isoformat()})
    if role == 'judge' or (row.vote_a and row.vote_b and row.vote_a['label'] == row.vote_b['label']):
        row.final_label = label
    row.save(update_fields=[field, 'final_label'])
    # Draw only after both independent ballots are complete. Initial votes never change.
    if role != 'judge' and all(r.vote_a and r.vote_b for r in rows):
        same = [r.pk for r in rows if r.final_label]
        sample = random.SystemRandom().sample(same, math.ceil(len(same) / 10))
        dataset.items.filter(pk__in=sample).update(spot_check=True, final_label='')
    audit(dataset.project, user, 'reference_vote', dataset=dataset.pk, item=row.pk, role=role)


def finish(dataset, user, cancel=False):
    if dataset.status not in ('active', 'draft'):
        raise ValueError('Bộ đã đóng.')
    if cancel:
        dataset.status = 'cancelled'
    else:
        if dataset.status != 'active' or not dataset.items.exists() or dataset.items.filter(final_label='').exists():
            raise ValueError('Chưa chấm đủ, phân xử hoặc kiểm tra xong.')
        dataset.status = 'locked'
        dataset.locked_by = user
        dataset.locked_at = timezone.now()
    dataset.save()
    audit(dataset.project, user, 'reference_' + dataset.status, dataset=dataset.pk)
