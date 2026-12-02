"""Redis fixed-window rate limiter. Fails open (logged) if Redis is down so one outage can't take the site down,
except for `strict=True` limits (OTP/login) which fail closed."""
from __future__ import annotations

import logging

from app.core.config import settings
from app.core.errors import RateLimited
from app.core.redis import get_redis

logger = logging.getLogger("ratelimit")


async def hit(key: str, limit: int, window_seconds: int, strict: bool = False) -> None:
    if not settings.RATE_LIMIT_ENABLED:
        return
    redis = get_redis()
    rkey = f"rl:{key}"
    try:
        pipe = redis.pipeline()
        pipe.incr(rkey)
        pipe.expire(rkey, window_seconds, nx=True)
        count, _ = await pipe.execute()
    except Exception:  # noqa: BLE001
        logger.warning("rate limiter unavailable", extra={"extra_data": {"key": key}})
        if strict:
            raise RateLimited("سرویس موقتاً در دسترس نیست. کمی بعد تلاش کنید.")
        return
    if int(count) > limit:
        raise RateLimited("تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید.")
