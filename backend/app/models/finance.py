from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, CreatedMixin, ForeignMoney, IdMixin, Money, Rate, TimestampMixin


class Payment(IdMixin, TimestampMixin, Base):
    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount_positive"),
        UniqueConstraint("gateway", "authority", name="uq_payment_gateway_authority"),
        Index("ix_payments_status_created", "status", "created_at"),
    )
    public_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), unique=True, default=uuid.uuid4)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    purpose: Mapped[str] = mapped_column(String(16))  # order|wallet_topup
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), index=True)
    gateway: Mapped[str] = mapped_column(String(16))  # zarinpal|wallet
    amount: Mapped[Decimal] = mapped_column(Money)  # Toman, taken from the order — never from the client
    status: Mapped[str] = mapped_column(String(16), default="initiated")  # initiated|pending|succeeded|failed|expired
    authority: Mapped[str | None] = mapped_column(String(64))
    ref_id: Mapped[str | None] = mapped_column(String(64))
    card_pan: Mapped[str | None] = mapped_column(String(32))
    channel: Mapped[str] = mapped_column(String(16), default="web")
    failure_reason: Mapped[str | None] = mapped_column(Text)
    gateway_response: Mapped[dict | None] = mapped_column(JSONB)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PaymentEvent(IdMixin, CreatedMixin, Base):
    __tablename__ = "payment_events"
    payment_id: Mapped[int] = mapped_column(ForeignKey("payments.id", ondelete="RESTRICT"), index=True)
    type: Mapped[str] = mapped_column(String(32))
    data: Mapped[dict | None] = mapped_column(JSONB)


class Wallet(IdMixin, TimestampMixin, Base):
    __tablename__ = "wallets"
    __table_args__ = (CheckConstraint("balance >= 0", name="balance_non_negative"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), unique=True)
    balance: Mapped[Decimal] = mapped_column(Money, default=0, server_default="0")
    currency: Mapped[str] = mapped_column(String(8), default="IRT", server_default="IRT")
    is_frozen: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")


class WalletTransaction(IdMixin, CreatedMixin, Base):
    """Append-only (enforced by DB trigger)."""
    __tablename__ = "wallet_transactions"
    __table_args__ = (
        CheckConstraint("amount > 0", name="wtx_amount_positive"),
        CheckConstraint("direction IN ('credit','debit')", name="wtx_direction"),
        Index("ix_wallet_tx_wallet_created", "wallet_id", "created_at"),
    )
    public_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), unique=True, default=uuid.uuid4)
    wallet_id: Mapped[int] = mapped_column(ForeignKey("wallets.id", ondelete="RESTRICT"))
    type: Mapped[str] = mapped_column(String(24))  # topup|purchase|refund|giftcard|adjustment|overpayment|commission
    direction: Mapped[str] = mapped_column(String(8))
    amount: Mapped[Decimal] = mapped_column(Money)
    balance_after: Mapped[Decimal] = mapped_column(Money)
    reference_type: Mapped[str | None] = mapped_column(String(24))
    reference_id: Mapped[str | None] = mapped_column(String(64))
    description: Mapped[str] = mapped_column(String(300))
    idempotency_key: Mapped[str] = mapped_column(String(120), unique=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class LedgerEntry(IdMixin, CreatedMixin, Base):
    """Double-entry journal. Each `txn_group` balances (sum debit == sum credit). Append-only."""
    __tablename__ = "ledger_entries"
    __table_args__ = (
        CheckConstraint("debit >= 0 AND credit >= 0 AND (debit = 0) <> (credit = 0)", name="one_sided"),
        Index("ix_ledger_account", "account"),
        Index("ix_ledger_group", "txn_group"),
    )
    txn_group: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    account: Mapped[str] = mapped_column(String(64))
    debit: Mapped[Decimal] = mapped_column(Money, default=0)
    credit: Mapped[Decimal] = mapped_column(Money, default=0)
    wallet_transaction_id: Mapped[int | None] = mapped_column(ForeignKey("wallet_transactions.id", ondelete="RESTRICT"))
    payment_id: Mapped[int | None] = mapped_column(ForeignKey("payments.id", ondelete="RESTRICT"))
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"))
    memo: Mapped[str | None] = mapped_column(String(300))


class Refund(IdMixin, TimestampMixin, Base):
    __tablename__ = "refunds"
    __table_args__ = (CheckConstraint("amount > 0", name="refund_amount_positive"),)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), index=True)
    amount: Mapped[Decimal] = mapped_column(Money)
    method: Mapped[str] = mapped_column(String(16), default="wallet")  # wallet|manual_bank
    status: Mapped[str] = mapped_column(String(16), default="pending")  # pending|completed|rejected
    reason: Mapped[str] = mapped_column(Text)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    idempotency_key: Mapped[str] = mapped_column(String(120), unique=True)


class Coupon(IdMixin, TimestampMixin, Base):
    __tablename__ = "coupons"
    __table_args__ = (
        CheckConstraint("value > 0", name="coupon_value_positive"),
        CheckConstraint("type IN ('percent','fixed')", name="coupon_type"),
        CheckConstraint("type <> 'percent' OR value <= 100", name="coupon_percent_max"),
        CheckConstraint("usage_limit IS NULL OR used_count <= usage_limit", name="coupon_usage_cap"),
    )
    code: Mapped[str] = mapped_column(String(40), unique=True)
    type: Mapped[str] = mapped_column(String(8))
    value: Mapped[Decimal] = mapped_column(ForeignMoney)
    max_discount: Mapped[Decimal | None] = mapped_column(Money)
    min_order_amount: Mapped[Decimal | None] = mapped_column(Money)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    usage_limit: Mapped[int | None] = mapped_column(Integer)
    per_user_limit: Mapped[int | None] = mapped_column(Integer, default=1)
    used_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    product_ids: Mapped[list | None] = mapped_column(JSONB)
    category_ids: Mapped[list | None] = mapped_column(JSONB)
    user_ids: Mapped[list | None] = mapped_column(JSONB)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    description: Mapped[str | None] = mapped_column(String(200))
    is_public: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")  # listed on /coupons


class CouponUsage(IdMixin, CreatedMixin, Base):
    __tablename__ = "coupon_usages"
    coupon_id: Mapped[int] = mapped_column(ForeignKey("coupons.id", ondelete="RESTRICT"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), unique=True)
    discount_amount: Mapped[Decimal] = mapped_column(Money)
    status: Mapped[str] = mapped_column(String(16), default="reserved")  # reserved|consumed|released


class LoyaltyAccount(IdMixin, TimestampMixin, Base):
    __tablename__ = "loyalty_accounts"
    __table_args__ = (CheckConstraint("points >= 0", name="points_non_negative"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), unique=True)
    points: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    lifetime_points: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    tier: Mapped[str] = mapped_column(String(16), default="normal", server_default="normal")


class LoyaltyTransaction(IdMixin, CreatedMixin, Base):
    __tablename__ = "loyalty_transactions"
    account_id: Mapped[int] = mapped_column(ForeignKey("loyalty_accounts.id", ondelete="RESTRICT"), index=True)
    points: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(32))  # purchase|redeem|redeem_reversal|campaign|admin
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"))
    description: Mapped[str | None] = mapped_column(String(200))
    idempotency_key: Mapped[str] = mapped_column(String(120), unique=True)


class GiftCard(IdMixin, TimestampMixin, Base):
    __tablename__ = "gift_cards"
    __table_args__ = (CheckConstraint("amount > 0", name="gc_amount_positive"),)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True)  # only the HMAC is stored
    code_hint: Mapped[str] = mapped_column(String(8))
    amount: Mapped[Decimal] = mapped_column(Money)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    max_redemptions: Mapped[int] = mapped_column(Integer, default=1)
    redemptions_count: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    note: Mapped[str | None] = mapped_column(String(200))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class GiftCardRedemption(IdMixin, CreatedMixin, Base):
    __tablename__ = "gift_card_redemptions"
    __table_args__ = (UniqueConstraint("gift_card_id", "user_id", name="uq_gc_user_once"),)
    gift_card_id: Mapped[int] = mapped_column(ForeignKey("gift_cards.id", ondelete="RESTRICT"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    amount: Mapped[Decimal] = mapped_column(Money)
    wallet_transaction_id: Mapped[int | None] = mapped_column(ForeignKey("wallet_transactions.id", ondelete="RESTRICT"))


class Affiliate(IdMixin, TimestampMixin, Base):
    __tablename__ = "affiliates"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), unique=True)
    code: Mapped[str] = mapped_column(String(24), unique=True)
    commission_percent: Mapped[Decimal] = mapped_column(ForeignMoney, default=Decimal("5"))
    status: Mapped[str] = mapped_column(String(16), default="active")
    clicks: Mapped[int] = mapped_column(BigInteger, default=0)


class AffiliateClick(IdMixin, CreatedMixin, Base):
    __tablename__ = "affiliate_clicks"
    affiliate_id: Mapped[int] = mapped_column(ForeignKey("affiliates.id", ondelete="CASCADE"), index=True)
    ip_hash: Mapped[str] = mapped_column(String(64))
    landing: Mapped[str | None] = mapped_column(String(300))


class AffiliateCommission(IdMixin, TimestampMixin, Base):
    __tablename__ = "affiliate_commissions"
    affiliate_id: Mapped[int] = mapped_column(ForeignKey("affiliates.id", ondelete="RESTRICT"), index=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), unique=True)  # one per order
    amount: Mapped[Decimal] = mapped_column(Money)
    status: Mapped[str] = mapped_column(String(16), default="approved")  # approved|paid|reversed
    payout_id: Mapped[int | None] = mapped_column(ForeignKey("affiliate_payouts.id", ondelete="SET NULL"))


class AffiliatePayout(IdMixin, TimestampMixin, Base):
    __tablename__ = "affiliate_payouts"
    __table_args__ = (CheckConstraint("amount > 0", name="payout_amount_positive"),)
    affiliate_id: Mapped[int] = mapped_column(ForeignKey("affiliates.id", ondelete="RESTRICT"), index=True)
    amount: Mapped[Decimal] = mapped_column(Money)
    iban: Mapped[str] = mapped_column(String(34))
    status: Mapped[str] = mapped_column(String(16), default="requested")  # requested|paid|rejected
    processed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(String(300))


class ExchangeRate(IdMixin, CreatedMixin, Base):
    __tablename__ = "exchange_rates"
    __table_args__ = (CheckConstraint("rate_toman > 0", name="rate_positive"), Index("ix_rates_currency_created", "currency", "created_at"))
    currency: Mapped[str] = mapped_column(String(8))
    rate_toman: Mapped[Decimal] = mapped_column(Rate)
    source: Mapped[str] = mapped_column(String(16))  # manual|irmarket
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
