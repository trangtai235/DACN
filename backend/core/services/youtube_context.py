"""Small, deterministic YouTube context snapshots; no I/O or model labels."""
import re
import unicodedata


VALID_CONTEXT_FIELDS = ('video_title', 'video_description', 'parent_comment')


def normalize_context_fields(fields=None):
    if fields is None:
        return list(VALID_CONTEXT_FIELDS)
    if not isinstance(fields, list) or any(not isinstance(f, str) or f not in VALID_CONTEXT_FIELDS for f in fields):
        raise ValueError('context_fields phải là danh sách video_title, video_description, parent_comment.')
    return list(dict.fromkeys(fields))


def clean_text_snippet(raw, max_chars):
    text = ' '.join(unicodedata.normalize('NFC', raw or '').split())
    if max_chars <= 0:
        return ''
    if len(text) <= max_chars:
        return text
    head = text[:max_chars - 1]
    if text[max_chars - 1:max_chars] and not text[max_chars - 1].isspace() and ' ' in head:
        head = head.rsplit(' ', 1)[0]
    return head.rstrip() + '…'


def clean_video_description(raw, max_chars=450):
    text = unicodedata.normalize('NFC', raw or '')
    text = re.sub(r'https?://\S+|www\.\S+', '', text, flags=re.I)
    text = re.sub(r'\b[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}\b', '', text)
    lines = []
    for line in text.splitlines():
        line = ' '.join(line.split())
        if not line or re.fullmatch(r'(?:#[^\s#]+\s*)+', line):
            continue
        if re.fullmatch(r'(?:Facebook|TikTok|Instagram|Donate|Liên hệ)\s*:?\s*', line, re.I):
            continue
        if re.match(r'^\d{1,2}:\d{2}(?::\d{2})?\b', line) and len(line) < 60:
            continue
        lines.append(line)
    return clean_text_snippet(' '.join(lines), max_chars)


def video_metadata(item, current=None):
    """Merge a videos API item without dropping locally stored metadata."""
    snippet = item.get('snippet', {})
    raw = (snippet.get('description') or '')[:2000]
    return {**(current or {}), 'title': snippet.get('title', ''),
            'channel': snippet.get('channelTitle', ''), 'description': raw,
            'description_clean': clean_video_description(raw), 'statistics': item.get('statistics', {})}


def build_comment_context(comment, fields=None, source_metadata=None):
    selected = normalize_context_fields(fields)
    source = getattr(comment, 'source', None)
    meta = source_metadata if source_metadata is not None else (getattr(source, 'metadata', None) or {})
    ctx = {}
    if 'video_title' in selected:
        title = meta.get('title') or (getattr(source, 'name', '') if getattr(source, 'kind', '') == 'youtube' else '')
        ctx['video_title'] = clean_text_snippet(title, 150)
    if 'video_description' in selected:
        ctx['video_description'] = clean_video_description(meta.get('description_clean') or meta.get('description', ''))
    if 'parent_comment' in selected:
        ctx['parent_comment'] = clean_text_snippet(getattr(comment, 'context', ''), 300)
    ctx = {key: value for key, value in ctx.items() if value}
    if (ctx.get('video_title') or ctx.get('video_description')) and meta.get('channel'):
        ctx['channel'] = clean_text_snippet(meta['channel'], 80)
    return ctx
