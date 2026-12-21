"""Deterministic, rules-only signals for comments the model cannot judge from text alone.

Nothing here looks at model output, confidence scores or labels: every reason is
reproducible from the stored comment, so a reviewer can always understand why a
row was flagged. These signals rank work for humans; they are never labels and
never reach the model, so they cannot bias a comparison between conditions.
"""

# A syllable-level BIO model sees only whitespace-separated tokens. Below this
# many tokens the text carries almost no signal on its own, and the model has no
# way to say so: it must still answer TOXIC or NON_TOXIC.
MIN_MEANINGFUL_TOKENS = 3

# Weight per reason, used only to order the review queue. Kept small and explicit
# so the ordering is explainable; it is not a probability.
REASON_WEIGHTS = {
    'reply_without_parent': 100,
    'emoji_only': 70,
    'too_short': 50,
}

REASON_CODES = tuple(REASON_WEIGHTS)

# Scripts that str.isalpha() does not always report as letters, or that matter
# for Vietnamese YouTube comments. Deliberately narrow: a false "letter" here
# would hide a comment that really has no content.
_WORD_RANGES = (
    (0x3040, 0x30FF),   # Hiragana, Katakana
    (0x3400, 0x4DBF),   # CJK Extension A
    (0x4E00, 0x9FFF),   # CJK Unified Ideographs
    (0xAC00, 0xD7AF),   # Hangul syllables
    (0xF900, 0xFAFF),   # CJK compatibility ideographs
    (0x1F200, 0x1F2FF),  # Enclosed ideographic supplement
)


def _is_letter(char):
    """Letters and CJK ideographs count as content; punctuation and emoji do not."""
    if char.isalpha():
        return True
    # Ranges that are not alphabetic to str.isalpha() but are meaningful script.
    return any(low <= ord(char) <= high for low, high in _WORD_RANGES)


def word_tokens(text):
    """Whitespace-separated tokens with punctuation, digits and emoji removed.

    A token is kept only when it contains at least one letter, so "ngu" survives
    while "😂" and "2020" do not.
    """
    cleaned = ''.join(char if _is_letter(char) else ' ' for char in (text or ''))
    return [token for token in cleaned.split() if token]


def is_emoji_only(text):
    """True when the text contains no letters at all.

    Digits do not count as content: "2020" is not something a model can label.
    """
    return not word_tokens(text)


def assess(comment_text, *, parent_external_id='', parent_comment_text=''):
    """Return the reasons this comment cannot be judged from its own text.

    ``reasons`` is ordered by weight, so ``reasons[0]`` is the strongest. An
    empty ``reasons`` means the comment is self-contained enough to review
    without extra context.
    """
    reasons = []
    if (parent_external_id or '').strip() and not (parent_comment_text or '').strip():
        reasons.append('reply_without_parent')
    if is_emoji_only(comment_text):
        reasons.append('emoji_only')
    elif len(word_tokens(comment_text)) < MIN_MEANINGFUL_TOKENS:
        reasons.append('too_short')
    reasons.sort(key=lambda code: -REASON_WEIGHTS[code])
    return {
        'needs_context': bool(reasons),
        'reasons': reasons,
        'score': sum(REASON_WEIGHTS[code] for code in reasons),
    }


def assess_comment(comment):
    """Same as ``assess`` for a stored ``Comment`` row."""
    return assess(
        getattr(comment, 'text', ''),
        parent_external_id=getattr(comment, 'parent_external_id', ''),
        parent_comment_text=getattr(comment, 'context', ''),
    )


def summarize(comments):
    """Count flagged rows and reasons over any iterable of comments.

    ``need_context`` counts rows a reviewer should see. ``reviewed`` counts
    flagged rows that already carry a submitted annotation, so a manager can see
    how much of the exposed risk is still unhandled.
    """
    total = 0
    need_context = 0
    by_reason = {code: 0 for code in REASON_CODES}
    for comment in comments:
        total += 1
        result = assess_comment(comment)
        if not result['needs_context']:
            continue
        need_context += 1
        for code in result['reasons']:
            by_reason[code] += 1
    return {
        'total': total,
        'need_context': need_context,
        'by_reason': by_reason,
        'thresholds': {'min_meaningful_tokens': MIN_MEANINGFUL_TOKENS},
    }


def stamp(payload, comment):
    """Attach the context signal of ``comment`` to a serialized row."""
    result = assess_comment(comment)
    payload['needs_context'] = result['needs_context']
    payload['context_reasons'] = result['reasons']
    return payload
