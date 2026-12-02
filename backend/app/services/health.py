from __future__ import annotations

import asyncio
import shutil
import time

from sqlalchemy import func, select, text

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.redis import get_redis
from app.models import Job


async def _db() -> dict:
    t = time.perf_counter()
    async with SessionLocal() as s:
        await s.execute(text("SELECT 1"))
        queued = (await s.execute(select(func.count()).select_from(Job).where(Job.status == "queued"))).scalar_one()
        failed = (await s.execute(select(func.count()).select_from(Job).where(Job.status == "failed"))).scalar_one()
    return {"status": "ok", "latency_ms": round((time.perf_counter() - t) * 1000, 1), "queue": {"queued": queued, "failed": failed}}


async def _redis() -> dict:
    t = time.perf_counter()
    await get_redis().ping()
    return {"status": "ok", "latency_ms": round((time.perf_counter() - t) * 1000, 1)}


async def _heartbeat(name: str) -> dict:
    ts = await get_redis().get(f"heartbeat:{name}")
    if not ts:
        return {"status": "down" if name == "worker" or _configured(name) else "disabled"}
    age = time.time() - float(ts)
    return {"status": "ok" if age < 120 else "stale", "last_seen_s": round(age)}


def _configured(name: str) -> bool:
    return {"telegram_bot": bool(settings.TG_BOT_TOKEN), "bale_bot": bool(settings.BALE_BOT_TOKEN)}.get(name, True)


async def check(detailed: bool = False) -> dict:
    out: dict = {"app": settings.APP_NAME, "env": settings.APP_ENV}
    checks = {}
    for name, fn in (("database", _db), ("redis", _redis)):
        try:
            checks[name] = await asyncio.wait_for(fn(), 3)
        except Exception as exc:  # noqa: BLE001
            checks[name] = {"status": "down", "error": exc.__class__.__name__}
    for name in ("worker", "telegram_bot", "bale_bot"):
        try:
            checks[name] = await _heartbeat(name)
        except Exception:  # noqa: BLE001
            checks[name] = {"status": "unknown"}
    checks["features"] = {
        "zarinpal": settings.zarinpal_enabled, "irmarket": settings.irmarket_enabled, "sms": settings.sms_enabled,
        "ai": settings.ai_enabled, "email": settings.email_enabled,
        "telegram": bool(settings.TG_BOT_TOKEN), "bale": bool(settings.BALE_BOT_TOKEN),
    }
    if detailed:
        try:
            import os
            load1, _, _ = os.getloadavg()
            du = shutil.disk_usage("/")
            mem = {}
            with open("/proc/meminfo") as fh:
                for line in fh:
                    k, v = line.split(":", 1)
                    mem[k] = int(v.strip().split()[0])
            checks["system"] = {
                "cpu_load_1m": load1, "cpu_count": os.cpu_count(),
                "disk_used_percent": round(du.used * 100 / du.total, 1), "disk_free_gb": round(du.free / 1e9, 1),
                "mem_used_percent": round((1 - mem.get("MemAvailable", 0) / max(mem.get("MemTotal", 1), 1)) * 100, 1),
            }
        except Exception:  # noqa: BLE001
            checks["system"] = {"status": "unknown"}
    core_ok = checks["database"]["status"] == "ok" and checks["redis"]["status"] == "ok"
    out["status"] = "ok" if core_ok else "degraded"
    out["services"] = checks
    return out
