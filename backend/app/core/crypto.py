"""Symmetric encryption for sensitive at-rest fields (delivery codes, TOTP secrets) and token hashing."""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings


def _fernet() -> Fernet:
    key = settings.DATA_ENCRYPTION_KEY
    if not key:
        # derive a stable key from SECRET_KEY for non-production environments only
        if settings.is_production:
            raise RuntimeError("DATA_ENCRYPTION_KEY is required in production")
        key = base64.urlsafe_b64encode(hashlib.sha256((settings.SECRET_KEY or "dev").encode()).digest()).decode()
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt(plain: str) -> str:
    return _fernet().encrypt(plain.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise ValueError("cannot decrypt value") from exc


def hmac_hash(value: str) -> str:
    """Keyed hash for lookup of secrets (session tokens, gift card codes, OTP)."""
    key = (settings.SECRET_KEY or "dev-secret").encode()
    return hmac.new(key, value.encode(), hashlib.sha256).hexdigest()


def random_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def random_code(length: int = 16, alphabet: str = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789") -> str:
    return "".join(secrets.choice(alphabet) for _ in range(length))


def random_digits(length: int = 6) -> str:
    return "".join(secrets.choice("0123456789") for _ in range(length))


def constant_eq(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())
