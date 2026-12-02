from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import hmac_hash, random_code
from app.core.errors import Conflict, ValidationFailed
from app.core.money import toman
from app.core.ratelimit import hit
from app.models import GiftCard, GiftCardRedemption
from app.services import ledger, wallet
from app.services.common import normalize_digits, utcnow


def _norm(code: str) -> str:
    return normalize_digits(code).replace("-", "").replace(" ", "").upper()


async def create(db: AsyncSession, amount, *, expires_at=None, max_redemptions: int = 1, note: str | None = None,
                 created_by: int | None = None) -> tuple[GiftCard, str]:
    amount = toman(amount)
    if amount <= 0:
        raise ValidationFailed("مبلغ گیفت کارت نامعتبر است.")
    raw = random_code(16)  # ~80 bits of entropy from a CSPRNG
    card = GiftCard(code_hash=hmac_hash("gc:" + raw), code_hint=raw[-4:], amount=amount, expires_at=expires_at,
                    max_redemptions=max(1, max_redemptions), note=note, created_by=created_by)
    db.add(card)
    await db.flush()
    pretty = "-".join(raw[i:i + 4] for i in range(0, 16, 4))
    return card, pretty  # plaintext code is shown once and never stored


async def redeem(db: AsyncSession, user_id: int, code: str) -> GiftCardRedemption:
    await hit(f"giftcard:{user_id}", 5, 900, strict=True)
    card = (await db.execute(select(GiftCard).where(GiftCard.code_hash == hmac_hash("gc:" + _norm(code)))
                             .with_for_update().execution_options(populate_existing=True))).scalar_one_or_none()
    if not card or not card.is_active:
        raise ValidationFailed("کد گیفت کارت معتبر نیست.", code="giftcard_invalid")
    if card.expires_at and card.expires_at < utcnow():
        raise ValidationFailed("این گیفت کارت منقضی شده است.", code="giftcard_expired")
    if card.redemptions_count >= card.max_redemptions:
        raise ValidationFailed("این گیفت کارت قبلاً استفاده شده است.", code="giftcard_used")
    already = (await db.execute(select(GiftCardRedemption.id).where(GiftCardRedemption.gift_card_id == card.id,
                                                                    GiftCardRedemption.user_id == user_id))).scalar_one_or_none()
    if already:
        raise Conflict("شما قبلاً از این گیفت کارت استفاده کرده‌اید.", code="giftcard_used")
    card.redemptions_count += 1
    tx = await wallet.credit(db, user_id, card.amount, tx_type="giftcard", description=f"شارژ با گیفت کارت ****{card.code_hint}",
                             idem_key=f"giftcard:{card.id}:{user_id}", counter_account=ledger.GIFTCARDS,
                             reference_type="giftcard", reference_id=card.id)
    red = GiftCardRedemption(gift_card_id=card.id, user_id=user_id, amount=card.amount, wallet_transaction_id=tx.id)
    db.add(red)
    await db.flush()
    return red
