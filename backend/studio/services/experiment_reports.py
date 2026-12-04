"""Paired ID export. References are read only after inference, never by retrieval/policies."""
import random
from itertools import combinations
from experiments.models import ReferenceLabel
from experiments.training import metrics
from .adaptation import checksum, schema_labels


def api_condition(batch):
    if batch.options.get('use_context'):
        return 'api-fewshot-context' if batch.options.get('few_shot') else 'api-context'
    return 'api-fewshot-retrieval' if batch.options.get('few_shot') else 'api-label-descriptions'


def pairwise_api_comparison(batches, maps, refs, keys):
    available = [(batch, {key: p for key, p in pairs.items()
                  if p.branches.get('api', {}).get('state') == 'complete' and p.api_prediction_id})
                 for batch, pairs in zip(batches, maps)]
    result = []
    for (a, left), (b, right) in combinations([(batch, pairs) for batch, pairs in available if pairs], 2):
        pair_ids = sorted(left.keys() & right.keys())
        scored = [key for key in pair_ids if refs.get(key[0]) in keys]
        changed = [key for key in pair_ids if left[key].api_prediction.label != right[key].api_prediction.label]
        fixed = sum(left[k].api_prediction.label != refs[k[0]] and right[k].api_prediction.label == refs[k[0]] for k in scored)
        harmed = sum(left[k].api_prediction.label == refs[k[0]] and right[k].api_prediction.label != refs[k[0]] for k in scored)
        tokens_a = sum(left[k].api_prediction.input_tokens for k in pair_ids)
        tokens_b = sum(right[k].api_prediction.input_tokens for k in pair_ids)
        samples = []
        for key in changed[:20]:
            baseline, candidate, ref = left[key].api_prediction.label, right[key].api_prediction.label, refs.get(key[0])
            outcome = 'unreferenced' if ref not in keys else 'fixed' if candidate == ref else 'harmed' if baseline == ref else 'still_wrong'
            samples.append({'comment_id': key[0], 'text': left[key].text[:200],
                            'baseline_label': baseline, 'candidate_label': candidate,
                            'reference_label': ref if ref in keys else None, 'outcome': outcome})
        result.append({'run_id_a': a.pk, 'run_id_b': b.pk, 'condition_a': api_condition(a), 'condition_b': api_condition(b),
                       'common_valid_n': len(pair_ids), 'changed_count': len(changed), 'scored_n': len(scored),
                       'input_tokens_a': tokens_a, 'input_tokens_b': tokens_b,
                       'input_token_delta_pct': (tokens_b - tokens_a) / tokens_a * 100 if tokens_a else None,
                       'fixed': fixed if scored else None, 'harmed': harmed if scored else None,
                       'net_gain': fixed - harmed if scored else None, 'sample_changes': samples})
    return result


def comparison(batches, bootstrap=False):
    if not batches: raise ValueError('Chọn ít nhất một lượt dự đoán.')
    if len({b.schema.sha256 for b in batches}) != 1: raise ValueError('Chỉ so các lượt cùng schema bất biến.')
    maps = [{(p.comment_id, p.text_hash): p for p in b.pairs.select_related('comment', 'local_prediction', 'api_prediction')} for b in batches]
    common = sorted(set.intersection(*(set(m) for m in maps)))
    keys = [l['key'] for l in schema_labels(batches[0].schema)]
    refs = dict(ReferenceLabel.objects.filter(comment__project=batches[0].project).values_list('comment_id', 'label'))
    conditions = []; audit_rows = []
    for batch, pairs in zip(batches, maps):
        for branch, field in [('local', 'local_prediction'), ('api', 'api_prediction')]:
            all_valid = [p for p in pairs.values() if p.branches[branch]['state'] == 'complete' and getattr(p, field + '_id')]
            subset = [pairs[k] for k in common if refs.get(k[0]) in keys and pairs[k].branches[branch]['state'] == 'complete' and getattr(pairs[k], field + '_id')]
            predictions = [getattr(p, field) for p in subset]
            row = {'run_id': batch.pk, 'branch': branch,
                'condition': 'local-only' if branch == 'local' else api_condition(batch),
                'use_context': bool(batch.options.get('use_context', False)),
                'context_fields': batch.options.get('context_fields', []), 'prompt_version': batch.options.get('prompt_version', ''),
                'population': len(pairs), 'valid': len(all_valid), 'coverage': len(all_valid)/max(1, len(pairs)),
                'errors': [{'comment_id': p.comment_id, 'state': p.branches[branch]['state'], 'error': p.branches[branch].get('error', '')} for p in pairs.values() if p.branches[branch]['state'] != 'complete'],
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
            d = p.decisions.filter(status='confirmed').order_by('id').first()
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
             'pairwise_api_comparison': pairwise_api_comparison(batches, maps, refs, keys),
             'limitations': 'Observed coverage and operational cost only. Human collaboration outcome is a human decision, never automatic model agreement. Use budget reports for final labels/net fixes. Repeated seeds are not independent human observations.'}
    value['sha256'] = checksum(value)
    return value
