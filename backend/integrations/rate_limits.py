"""Pace remote LLM calls per saved connection without replaying paid requests."""
import math
import time

from django.conf import settings
from django.core.cache import caches

from .providers.base import RateLimitError


def _cache():
    return caches['llm_limits' if 'llm_limits' in settings.CACHES else 'default']


def _key(config):
    # A reconfigured connection must not inherit an old provider's cooldown.
    return f"llm:{config['id']}:{config.get('configured_at', '')}"


def remaining(config):
    if not config or 'id' not in config:
        return 0
    until = _cache().get(_key(config) + ':until', 0)
    return max(0, math.ceil(until - time.time()))


def check_available(config):
    delay = remaining(config)
    if delay:
        raise RateLimitError(None, retry_after=delay)


def acquire(config):
    # add() is atomic across threads (native) or Redis clients (Compose).
    interval = settings.LLM_REQUEST_INTERVAL
    slot = _key(config) + ':slot'
    deadline = time.monotonic() + max(5, 3 * interval)
    while True:
        check_available(config)
        if _cache().add(slot, 1, timeout=interval):
            return
        if time.monotonic() >= deadline:
            raise RateLimitError(None, retry_after=interval)
        time.sleep(0.2)


def pause(config, error):
    delay = 60 if error.retry_after is None else max(1, error.retry_after)
    delay = max(delay, remaining(config))
    _cache().set(_key(config) + ':until', time.time() + delay, timeout=delay)
    error.retry_after = delay
