"""Safe file uploads: size limit, magic-byte type detection (not trusting client MIME), random names, no path input."""
from __future__ import annotations

import os
import uuid

from fastapi import UploadFile

from app.core.config import settings
from app.core.errors import ValidationFailed

SIGNATURES = {
    b"\x89PNG\r\n\x1a\n": ("image/png", ".png"),
    b"\xff\xd8\xff": ("image/jpeg", ".jpg"),
    b"GIF87a": ("image/gif", ".gif"),
    b"GIF89a": ("image/gif", ".gif"),
    b"%PDF-": ("application/pdf", ".pdf"),
}


def _detect(head: bytes) -> tuple[str, str] | None:
    for sig, info in SIGNATURES.items():
        if head.startswith(sig):
            return info
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp", ".webp"
    return None


async def save_upload(file: UploadFile, subdir: str, images_only: bool = False, db=None) -> dict:
    limit = settings.MAX_UPLOAD_MB * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise ValidationFailed(f"حجم فایل نباید بیشتر از {settings.MAX_UPLOAD_MB} مگابایت باشد.", code="file_too_large")
    if not data:
        raise ValidationFailed("فایل خالی است.")
    info = _detect(data[:16])
    if not info or (images_only and not info[0].startswith("image/")):
        raise ValidationFailed("نوع فایل مجاز نیست (فقط تصویر PNG/JPG/WEBP/GIF" + ("" if images_only else " یا PDF") + ").", code="file_type")
    mime, ext = info
    folder = os.path.join(settings.UPLOAD_DIR, subdir)
    os.makedirs(folder, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    with open(os.path.join(folder, name), "wb") as fh:
        fh.write(data)
    original = os.path.basename(file.filename or name)[:200]
    if db is not None:
        # durability: /uploads is wiped on redeploy, stored_files is not
        from app.services.file_store import mirror
        await mirror(db, subdir, name, mime, len(data), data)
    return {"path": f"{subdir}/{name}", "mime": mime, "size": len(data), "name": original}
