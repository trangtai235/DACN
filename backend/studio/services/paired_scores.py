"""Sentence scores on the intersection of two successful API runs."""
import random
from collections import defaultdict

from experiments.training import metrics


def _mean_f1(counts):
    # Each label occupies 3 cells: support, predicted, true positive.
    total = 0
    for i in range(0, len(counts), 3):
        denominator = counts[i] + counts[i + 1]
        if denominator:
            total += 2 * counts[i + 2] / denominator
    return total / (len(counts) // 3)


def _cluster_delta(rows, n_labels):
    # Same source draws for A and B. Keep the complete label inventory,
    # including classes absent from a draw (F1 = 0, as in experiments.metrics).
    width = n_labels * 3
    clusters = defaultdict(lambda: [0] * (width * 2))
    for source, truth, baseline, candidate in rows:
        counts = clusters[source]
        for offset, prediction in ((0, baseline), (width, candidate)):
            counts[offset + truth * 3] += 1
            counts[offset + prediction * 3 + 1] += 1
            counts[offset + truth * 3 + 2] += int(truth == prediction)
    if len(clusters) < 5 or len(rows) < 20:
        return None
    rng = random.Random(42)
    blocks = [clusters[k] for k in sorted(clusters)]
    deltas = []
    for _ in range(1000):
        sample = (rng.choice(blocks) for _ in blocks)
        sums = list(map(sum, zip(*sample)))
        deltas.append(_mean_f1(sums[width:]) - _mean_f1(sums[:width]))
    deltas.sort()
    return {'low': deltas[24], 'high': deltas[974], 'unit': 'video_or_source',
            'clusters': len(blocks), 'seed': 42, 'resamples': len(deltas)}


def paired_scores(rows, labels, bootstrap=False):
    """Rows contain (source group, truth index, A index, B index)."""
    if not rows:
        return None
    _, truth, baseline, candidate = zip(*rows)
    a = metrics(truth, baseline, labels)
    b = metrics(truth, candidate, labels)
    return {'n': len(rows), 'labels': labels, 'a': a, 'b': b,
            'delta_macro_f1': b['macro_f1'] - a['macro_f1'],
            'delta_accuracy': b['accuracy'] - a['accuracy'],
            'source_count': len({r[0] for r in rows}),
            'delta_macro_f1_95': _cluster_delta(rows, len(labels)) if bootstrap else None}
