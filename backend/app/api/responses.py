from __future__ import annotations

import math
from typing import Any

from pydantic import BaseModel


class Envelope(BaseModel):
    ok: bool = True
    data: Any = None
    meta: dict | None = None


def ok(data: Any = None, meta: dict | None = None) -> dict:
    out = {"ok": True, "data": data}
    if meta is not None:
        out["meta"] = meta
    return out


def page_meta(page: int, size: int, total: int) -> dict:
    return {"page": page, "page_size": size, "total": total, "pages": max(1, math.ceil(total / size)) if size else 1}
