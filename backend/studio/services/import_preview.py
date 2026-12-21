"""Read-only diagnostics for pasted lines and mapped imports."""
from hashlib import sha256
from studio.services.projects import labels_for


def summarize(project, rows):
    labels = {item['key'] for item in labels_for(project)}
    if labels == {'TOXIC', 'NON_TOXIC'}:
        labels.update(('0', '1'))
    seen = set()
    sample = []
    total = rejected = 0
    for total, (text, label) in enumerate(rows, 1):
        if total > 100000:
            raise ValueError('Tối đa 100.000 dòng.')
        if not text or len(text) > 20000 or (label and label not in labels):
            rejected += 1
            continue
        digest = sha256(text.encode()).hexdigest()
        if len(sample) < 5 and digest not in seen:
            sample.append({'text': text[:240], 'label': label})
        seen.add(digest)
    hashes = list(seen)
    existing = sum(project.comments.filter(digest__in=hashes[i:i + 500]).values('digest').distinct().count()
                   for i in range(0, len(hashes), 500))
    valid = len(hashes) - existing
    return {'count': valid, 'duplicates': total - valid - rejected,
            'rejected': rejected, 'total': total, 'examples': sample}
