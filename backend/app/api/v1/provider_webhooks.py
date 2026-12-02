"""Public supplier webhook receiver (signature-verified; payload only triggers a status re-check)."""
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.ratelimit import hit
from app.services import provider_webhooks

router = APIRouter(prefix="/providers", tags=["providers"])
MAX_BODY = 64 * 1024


@router.post("/{code}/webhook", summary="وبهوک تأمین‌کننده (امضای HMAC-SHA256 در X-Signature)")
async def supplier_webhook(code: str, request: Request, db: AsyncSession = Depends(get_db)):
    await hit(f"provider-webhook:{code}:{request.client.host if request.client else '-'}", 600, 60)
    body = await request.body()
    if len(body) > MAX_BODY:
        return JSONResponse({"ok": False, "error": {"code": "too_large", "message": "payload too large"}}, status_code=413)
    if not await provider_webhooks.handle(db, code, body, request.headers.get("x-signature")):
        return JSONResponse({"ok": False, "error": {"code": "bad_signature", "message": "invalid signature"}}, status_code=401)
    await db.commit()
    return {"ok": True}
