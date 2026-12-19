import logging
from contextlib import contextmanager

from django.conf import settings

logger = logging.getLogger(__name__)

try:
    import redis as redis_module
except ImportError:
    redis_module = None


def _get_client():
    if redis_module is None:
        return None
    try:
        return redis_module.Redis.from_url(settings.CELERY_BROKER_URL)
    except Exception as e:
        logger.warning(f"Redis unavailable for locking: {e}")
        return None


@contextmanager
def matching_lock(lock_key, timeout=300):
    """Redis-based lock for matching operations.

    Yields True if lock was acquired, False otherwise.
    Lock auto-releases after *timeout* seconds or on context exit.

    Usage:
        with matching_lock(f"demand:{demand_id}") as acquired:
            if acquired:
                # do work
    """
    client = _get_client()
    if client is None:
        logger.warning("No Redis client — lock disabled, proceeding without lock")
        yield True
        return

    full_key = f"lock:matching:{lock_key}"
    acquired = False
    try:
        acquired = client.setnx(full_key, "1") == True
        if acquired:
            client.expire(full_key, timeout)
        yield acquired
    except Exception as e:
        logger.error(f"Lock error for {full_key}: {e}")
        yield True
    finally:
        if acquired:
            try:
                client.delete(full_key)
            except Exception as e:
                logger.error(f"Lock release error for {full_key}: {e}")
