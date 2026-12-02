"""Bootstrap / manage staff roles from the server shell (the only way to create the FIRST owner).

Usage (inside backend/ with env loaded, or `docker compose exec api python -m scripts.create_owner ...`):
    python -m scripts.create_owner 09121234567            # grant "owner"
    python -m scripts.create_owner 09121234567 --role admin
    python -m scripts.create_owner 09121234567 --revoke   # remove all staff roles
    python -m scripts.create_owner 09121234567 --reset-mfa  # lost authenticator: clear TOTP (roles unchanged)

The person then signs in on the admin path with their mobile OTP and is forced to enrol TOTP (ADMIN_REQUIRE_MFA).
All changes are written to the admin audit log with admin_id = NULL (system).
"""
from __future__ import annotations

import argparse
import asyncio
import sys

from sqlalchemy import delete, select

from app.core.database import SessionLocal
from app.core.permissions import ROLES
from app.models import Role, UserRole
from app.services import auth as auth_service, loyalty, wallet
from app.services.audit import audit


async def main(phone_raw: str, role: str, revoke: bool, reset_mfa: bool = False) -> int:
    try:
        phone = auth_service.normalize_phone(phone_raw)
    except Exception:  # noqa: BLE001 — service raises ValidationFailed with a Persian message
        print("شماره موبایل نامعتبر است.", file=sys.stderr)
        return 2
    async with SessionLocal() as db:
        if reset_mfa:
            from app.models import User
            user = (await db.execute(select(User).where(User.phone == phone))).scalar_one_or_none()
            if not user:
                print("کاربری با این شماره وجود ندارد.", file=sys.stderr)
                return 4
            user.totp_secret_enc, user.totp_enabled = None, False
            await auth_service.revoke_all(db, user.id)
            await audit(db, None, "user.mfa_reset.cli", "user", user.id, None, None, "cli", "scripts.create_owner")
            await db.commit()
            print(f"OK user_id={user.id} totp reset; sign in again to re-enrol")
            return 0
        user, created = await auth_service.get_or_create_user_by_phone(db, phone, None)
        await wallet.ensure_wallet(db, user.id)
        await loyalty.get_account(db, user.id)
        before = sorted(r.code for r in user.roles)
        await db.execute(delete(UserRole).where(UserRole.user_id == user.id))
        if revoke:
            user.is_staff = False
            after: list[str] = []
        else:
            r = (await db.execute(select(Role).where(Role.code == role))).scalar_one_or_none()
            if not r:
                print(f"نقش {role} یافت نشد (مهاجرت‌های پایگاه داده اجرا شده‌اند؟)", file=sys.stderr)
                return 3
            db.add(UserRole(user_id=user.id, role_id=r.id))
            user.is_staff = True
            after = [role]
        await auth_service.revoke_all(db, user.id)  # privileges change -> force re-login
        await audit(db, None, "user.roles.cli", "user", user.id, {"roles": before}, {"roles": after}, "cli", "scripts.create_owner")
        await db.commit()
        print(f"OK user_id={user.id} created={created} roles={after}")
    return 0


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="JB-Store staff bootstrap")
    p.add_argument("phone")
    p.add_argument("--role", default="owner", choices=sorted(ROLES))
    g = p.add_mutually_exclusive_group()
    g.add_argument("--revoke", action="store_true")
    g.add_argument("--reset-mfa", action="store_true")
    a = p.parse_args()
    sys.exit(asyncio.run(main(a.phone, a.role, a.revoke, a.reset_mfa)))
