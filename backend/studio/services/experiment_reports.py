"""Paired ID export. References are read only after inference, never by retrieval/policies."""
import random
from collections import Counter
from itertools import combinations
from experiments.models import ReferenceLabel
from experiments.training import metrics
from studio.models import PredictionPair
from .adaptation import checksum, schema_labels
from .paired_scores import paired_scores


PARENT_COMMENT_GROUPS = ('sent', 'requested_missing', 'not_requested', 'unknown')


def api_condition(batch):
    if batch.options.get('use_context'):
        return 'api-fewshot-context' if batch.options.get('few_shot') else 'api-context'
    return 'api-fewshot-retrieval' if batch.options.get('few_shot') else 'api-label-descriptions'


def context_config(batch):
    return {key: batch.options.get(key) for key in ('use_context', 'context_fields', 'few_shot', 'prompt_version')}


def saved_context_snapshot(pair, project_id):
    config = pair.api_prediction.config_snapshot or {}
    snapshot = config.get('context_snapshot')
    if isinstance(snapshot, dict):
        return snapshot

    # A resume may have rebuilt the branch snapshot while reusing an older prediction.
    # Follow copied results back to the pair that made the prediction.
    branch = pair.branches['api']
    while branch.get('source_pair_id') and config.get('run_id') != pair.run_id:
        original = PredictionPair.objects.filter(
            pk=branch['source_pair_id'], pk__lt=pair.pk, run__project_id=project_id,
            comment_id=pair.comment_id, text_hash=pair.text_hash,
        ).only('run_id', 'api_prediction_id', 'comment_id', 'text_hash', 'branches').first()
        if original is None:
            return None
        if original.api_prediction_id != pair.api_prediction_id:
            break
        pair = original
        branch = pair.branches['api']
    snapshot = branch.get('context_snapshot')
    return snapshot if isinstance(snapshot, dict) else None


def candidate_parent_comment_group(config, pair, project_id):
    enabled, fields = config['use_context'], config['context_fields']
    if enabled is False or (isinstance(fields, list) and 'parent_comment' not in fields):
        return 'not_requested'
    if enabled is not True or not isinstance(fields, list):
        return 'unknown'
    snapshot = saved_context_snapshot(pair, project_id)
    if snapshot is None:
        return 'unknown'
    return 'sent' if snapshot.get('parent_comment') else 'requested_missing'


def api_outcome(baseline, candidate, ref, keys):
    if ref not in keys:
        return 'unreferenced'
    if baseline == candidate:
        return 'unchanged'
    if candidate == ref:
        return 'fixed'
    return 'harmed' if baseline == ref else 'still_wrong'


def summarize_outcomes(outcomes):
    common_valid_n = sum(outcomes.values())
    scored_n = common_valid_n - outcomes['unreferenced']
    return {'common_valid_n': common_valid_n, 'scored_n': scored_n,
            'fixed': outcomes['fixed'] if scored_n else None,
            'harmed': outcomes['harmed'] if scored_n else None,
            'net_gain': outcomes['fixed'] - outcomes['harmed'] if scored_n else None}


def pairwise_api_comparison(batches, maps, refs, keys, bootstrap=False):
    available = [(batch, {key: p for key, p in pairs.items()
                  if p.branches.get('api', {}).get('state') == 'complete' and p.api_prediction_id})
                 for batch, pairs in zip(batches, maps)]
    result = []
    for (a, left), (b, right) in combinations([(batch, pairs) for batch, pairs in available if pairs], 2):
        config_a, config_b = context_config(a), context_config(b)
        groups = {name: Counter() for name in PARENT_COMMENT_GROUPS}
        tokens_a = tokens_b = changed_count = 0
        samples, scored = [], []
        versions_a, versions_b = set(), set()
        for key in sorted(left.keys() & right.keys()):
            pred_a, pred_b = left[key].api_prediction, right[key].api_prediction
            tokens_a += pred_a.input_tokens
            tokens_b += pred_b.input_tokens
            ref = refs.get(key[0])
            versions_a.add(pred_a.model_version)
            versions_b.add(pred_b.model_version)
            if ref in keys:
                scored.append((source_cluster(left[key]), keys.index(ref), keys.index(pred_a.label), keys.index(pred_b.label)))
            outcome = api_outcome(pred_a.label, pred_b.label, ref, keys)
            group = candidate_parent_comment_group(config_b, right[key], b.project_id)
            groups[group][outcome] += 1
            if pred_a.label != pred_b.label:
                changed_count += 1
                if len(samples) < 20:
                    samples.append({'comment_id': key[0], 'text': left[key].text[:200],
                                    'baseline_label': pred_a.label, 'candidate_label': pred_b.label,
                                    'reference_label': ref if outcome != 'unreferenced' else None, 'outcome': outcome})
        totals = sum(groups.values(), Counter())
        result.append({'run_id_a': a.pk, 'run_id_b': b.pk, 'condition_a': api_condition(a), 'condition_b': api_condition(b),
                       'context_config_a': config_a, 'context_config_b': config_b,
                       **summarize_outcomes(totals), 'changed_count': changed_count,
                       'input_tokens_a': tokens_a, 'input_tokens_b': tokens_b,
                       'input_token_delta_pct': (tokens_b - tokens_a) / tokens_a * 100 if tokens_a else None,
                       'sample_changes': samples,
                       'api_paired_scores': paired_scores(scored, keys, bootstrap),
                       'same_api_config': (a.connection_config == b.connection_config
                                           if a.connection_config and b.connection_config else None),
                       'model_versions_a': sorted(versions_a), 'model_versions_b': sorted(versions_b),
                       'candidate_parent_comment': {name: summarize_outcomes(outcomes) for name, outcomes in groups.items()}})
    return result


def review_impact(batch, pairs, refs, keys):
    """One confirmed, exposed decision per comment, ordered by decision id.

    The prediction must have been seen at save time. A later reveal cannot
    retroactively turn an independent decision into assisted labelling.
    """
    outcomes = Counter()
    kept, seen, examples, rows = 0, [], [], []
    for pair in pairs.values():
        if not pair.api_prediction_id or pair.branches.get('api', {}).get('state') != 'complete':
            continue
        for d in sorted(pair.decisions.all(), key=lambda d: d.pk):
            event = d.history[-1] if d.history else {}
            if (d.status != 'confirmed' or d.label not in keys or d.schema_id != batch.schema_id
                    or event.get('action') != 'confirm' or event.get('revision') != d.revision
                    or pair.api_prediction_id not in event.get('predictions', [])):
                continue
            predicted = pair.api_prediction.label
            ref = refs.get(pair.comment_id)
            result = api_outcome(predicted, d.label, ref, keys)
            outcomes[result] += 1
            kept += int(predicted == d.label)
            seen.append({'comment_id': pair.comment_id, 'prediction_id': pair.api_prediction_id,
                         'decision_id': d.pk, 'revision': d.revision, 'api_label': predicted,
                         'review_label': d.label, 'outcome': result})
            if ref in keys:
                rows.append((source_cluster(pair), keys.index(ref), keys.index(predicted), keys.index(d.label)))
            if predicted != d.label and len(examples) < 10:
                examples.append({**seen[-1], 'text': pair.text[:200]})
            break
    return {'run_id': batch.pk, 'reviewed_n': len(seen), 'kept': kept, 'changed': len(seen)-kept,
            **summarize_outcomes(outcomes), 'before_after': paired_scores(rows, keys),
            'sample_changes': examples, 'audit': seen,
            'selection': 'Lowest decision ID per comment among currently confirmed reviews that saw the API prediction before saving.'}


def source_cluster(pair):
    source = pair.comment.source
    if source.kind == 'youtube' and source.external_id:
        return 'video:' + source.external_id
    return 'source:' + str(source.pk)


def comparison(batches, bootstrap=False, *, source=None):
    if not batches: raise ValueError('Chọn ít nhất một lượt dự đoán.')
    if len({b.schema.sha256 for b in batches}) != 1: raise ValueError('Chỉ so các lượt cùng schema bất biến.')
    maps = []
    for batch in batches:
        pairs = batch.pairs.select_related('comment__source', 'local_prediction', 'api_prediction')
        if source:
            pairs = pairs.filter(comment__source=source)
        by_key = {(p.comment_id, p.text_hash): p for p in pairs.prefetch_related('decisions')}
        if source and not by_key:
            raise ValueError('Lượt dự đoán không có bình luận thuộc video/nguồn đã chọn.')
        maps.append(by_key)
    common = sorted(set.intersection(*(set(m) for m in maps)))
    keys = [l['key'] for l in schema_labels(batches[0].schema)]
    references = ReferenceLabel.objects.filter(comment__project=batches[0].project)
    if source:
        references = references.filter(comment__source=source)
    refs = dict(references.values_list('comment_id', 'label'))
    conditions = []; audit_rows = []
    for batch, pairs in zip(batches, maps):
        for branch, field in [('local', 'local_prediction'), ('api', 'api_prediction')]:
            all_valid = [p for p in pairs.values() if p.branches[branch]['state'] == 'complete' and getattr(p, field + '_id')]
            subset = [pairs[k] for k in common if refs.get(k[0]) in keys and pairs[k].branches[branch]['state'] == 'complete' and getattr(pairs[k], field + '_id')]
            predictions = [getattr(p, field) for p in subset]
            row = {'run_id': batch.pk, 'branch': branch,
                'inference_mode': batch.options.get('inference_mode'),
                'confidence_threshold': batch.options.get('confidence_threshold'),
                'not_needed': sum(p.branches[branch]['state']=='not_needed' for p in pairs.values()),
                'condition': 'local-only' if branch == 'local' else api_condition(batch),
                'use_context': bool(batch.options.get('use_context', False)),
                'context_fields': batch.options.get('context_fields', []), 'prompt_version': batch.options.get('prompt_version', ''),
                'population': len(pairs), 'valid': len(all_valid), 'coverage': len(all_valid)/max(1, len(pairs)),
                'errors': [{'comment_id': p.comment_id, 'state': p.branches[branch]['state'], 'error': p.branches[branch].get('error', '')} for p in pairs.values() if p.branches[branch]['state'] not in ('complete','not_needed')],
                'reference_n_on_common_ids': len(subset), 'scored_ids': [p.comment_id for p in subset],
                'metrics': metrics([keys.index(refs[p.comment_id]) for p in subset], [keys.index(v.label) for v in predictions], keys) if subset else None,
                'latency_ms': sum(getattr(p, field).latency_ms for p in all_valid),
                'avg_latency_ms': sum(getattr(p, field).latency_ms for p in all_valid) / len(all_valid) if all_valid else 0,
                'input_tokens': sum(getattr(p, field).input_tokens for p in all_valid),
                'output_tokens': sum(getattr(p, field).output_tokens for p in all_valid),
                'tokens': sum(getattr(p, field).input_tokens + getattr(p, field).output_tokens for p in all_valid),
                'estimated_cost_usd': sum(getattr(p, field).estimated_cost_usd for p in all_valid)}
            if bootstrap:
                groups = {}
                for p in subset:
                    source = p.comment.source
                    key = 'video:' + source.external_id if source.kind == 'youtube' and source.external_id else 'source:' + str(source.pk)
                    groups.setdefault(key, []).append(p)
                if len(groups) >= 5 and len(subset) >= 20:
                    rng = random.Random(42); values = []; group_ids = sorted(groups)
                    for _ in range(200):
                        sample = [p for _ in group_ids for p in groups[rng.choice(group_ids)]]
                        values.append(metrics([keys.index(refs[p.comment_id]) for p in sample], [keys.index(getattr(p, field).label) for p in sample], keys)['macro_f1'])
                    values.sort(); row['cluster_bootstrap_macro_f1_95'] = [values[4], values[194]]
                    row['bootstrap_protocol'] = {'seed': 42, 'resamples': 200, 'clusters': len(groups), 'unit': 'source/video'}
                else: row['bootstrap_unavailable'] = 'Need at least 5 source clusters and 20 reference observations; no statistical guarantee is inferred.'
            conditions.append(row)
        for key in common:
            p = pairs[key]
            d = min((d for d in p.decisions.all() if d.status == 'confirmed'), key=lambda d: d.pk, default=None)
            audit_rows.append({'run_id': batch.pk, 'comment_id': p.comment_id, 'text_hash': p.text_hash,
                'schema_sha256': batch.schema.sha256, 'local_prediction_id': p.local_prediction_id,
                'api_prediction_id': p.api_prediction_id, 'decision_id': d.pk if d else None,
                'decision_revision': d.revision if d else None, 'decision_label': d.label if d else None})
            if d:
                audit_rows[-1]['first_decision_active_seconds']=d.clock.get('active',0)
                audit_rows[-1]['first_decision_idle_seconds']=d.clock.get('idle',0)
    # Strict paired metrics: identical successful IDs in every available condition.
    comparable = [c for c in conditions if c['valid']]
    strict_ids = sorted(set.intersection(*(set(c['scored_ids']) for c in comparable))) if comparable else []
    for condition in conditions:
        pair_map = maps[[b.pk for b in batches].index(condition['run_id'])]
        field = 'local_prediction' if condition['branch'] == 'local' else 'api_prediction'
        selected = [pair_map[k] for k in common if k[0] in strict_ids and pair_map[k].branches[condition['branch']]['state'] == 'complete']
        condition['strict_paired_n'] = len(selected)
        condition['strict_paired_metrics'] = metrics([keys.index(refs[p.comment_id]) for p in selected], [keys.index(getattr(p, field).label) for p in selected], keys) if selected else None
    value = {'schema_sha256': batches[0].schema.sha256, 'schema': batches[0].schema.snapshot,
             'demo': any(b.options.get('demo') for b in batches), 'common_id_text_count': len(common), 'strict_paired_ids': strict_ids,
             'conditions': conditions, 'input_audit': audit_rows,
             'review_impact': [review_impact(b, pairs, refs, keys) for b, pairs in zip(batches, maps)],
             'pairwise_api_comparison': pairwise_api_comparison(batches, maps, refs, keys, bootstrap=bootstrap and len(batches) == 2),
             'scope_source_id': source.pk if source else None,
             'limitations': 'Scores require independent reference labels. Review impact covers confirmed reviews exposed to the same API prediction. Repeated seeds are not independent human observations.'}
    value['sha256'] = checksum(value)
    return value
