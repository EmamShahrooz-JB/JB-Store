"""Output shaping. Never leaks cost prices, provider raw keys or secrets to customers."""
from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from app.models import (
    Category, Coupon, Notification, Order, OrderItem, Payment, Product, Ticket, TicketMessage, User, Wallet,
    WalletTransaction,
)
from app.services.fulfillment import delivery_for
from app.services.orders import STATUS_FA
from app.services.pricing import Quote


def money(v) -> str | None:
    return None if v is None else str(Decimal(v).quantize(Decimal("1")))


def dt(v: datetime | None) -> str | None:
    return v.isoformat() if v else None


def category(c: Category) -> dict:
    return {"id": c.id, "name": c.name, "slug": c.slug, "description": c.description, "icon": c.icon,
            "parent_id": c.parent_id, "sort_order": c.sort_order}


def stock_state(p: Product) -> str:
    if p.stock is None:
        if p.provider_product is not None and not p.provider_product.in_stock:
            return "out_of_stock"
        return "in_stock"
    return "in_stock" if p.stock > 5 else ("low" if p.stock > 0 else "out_of_stock")


def product_card(p: Product, q: Quote) -> dict:
    return {
        "id": p.id, "slug": p.slug, "title": p.title, "short_description": p.short_description,
        "image_url": p.image_url, "category": category(p.category) if p.category else None,
        "brand": {"slug": p.brand.slug, "name": p.brand.name} if p.brand and p.brand.is_active and p.brand.deleted_at is None else None,
        "price": money(q.unit_price) if q.available else None, "compare_at_price": money(q.compare_at),
        "discount_percent": q.discount_percent, "available": q.available and stock_state(p) != "out_of_stock",
        "stock_state": stock_state(p), "is_featured": p.is_featured, "delivery_time": p.delivery_time,
        "has_variants": any(v.is_active for v in p.variants), "needs_input": bool(p.required_fields),
    }


def product_detail(p: Product, q: Quote, variant_quotes: list[tuple] | None = None) -> dict:
    d = product_card(p, q)
    d.update({
        "description": p.description, "specs": p.specs or [], "images": [{"url": i.url, "alt": i.alt} for i in p.images],
        "allow_quantity": p.allow_quantity, "max_per_order": p.max_per_order, "required_fields": p.required_fields or [],
        "stock": p.stock if (p.stock is not None and p.stock <= 10) else None,
        "variants": [{"id": v.id, "title": v.title, "price": money(vq.unit_price) if vq.available else None,
                      "compare_at_price": money(vq.compare_at), "available": vq.available and (v.stock is None or v.stock > 0)}
                     for v, vq in (variant_quotes or [])],
    })
    return d


def order_item(i: OrderItem, owner: bool = True) -> dict:
    return {"id": i.id, "title": i.title, "quantity": i.quantity, "unit_price": money(i.unit_price),
            "line_total": money(i.line_total), "status": i.status, "delivered_at": dt(i.delivered_at),
            "delivery": delivery_for(i) if owner and i.status == "delivered" else None,
            "customer_input": i.customer_input}


def order(o: Order, with_items: bool = True) -> dict:
    d = {"number": o.number, "status": o.status, "status_label": STATUS_FA.get(o.status, o.status), "channel": o.channel,
         "subtotal": money(o.subtotal), "discount_total": money(o.discount_total), "loyalty_discount": money(o.loyalty_discount),
         "loyalty_points_used": o.loyalty_points_used, "total": money(o.total), "coupon_code": o.coupon_code,
         "payment_method": o.payment_method, "created_at": dt(o.created_at), "paid_at": dt(o.paid_at),
         "completed_at": dt(o.completed_at), "expires_at": dt(o.expires_at) if o.status == "pending_payment" else None,
         "customer_note": o.customer_note}
    if with_items:
        d["items"] = [order_item(i) for i in o.items]
    return d


def payment(p: Payment, order_number: str | None = None) -> dict:
    return {"id": str(p.public_id), "purpose": p.purpose, "gateway": p.gateway, "amount": money(p.amount),
            "status": p.status, "ref_id": p.ref_id, "card_pan": p.card_pan, "created_at": dt(p.created_at),
            "verified_at": dt(p.verified_at), "failure_reason": p.failure_reason, "order_number": order_number}


def wallet(w: Wallet) -> dict:
    return {"balance": money(w.balance), "currency": w.currency, "is_frozen": w.is_frozen}


TX_LABELS = {"topup": "شارژ کیف پول", "purchase": "خرید", "refund": "بازپرداخت", "giftcard": "گیفت کارت",
             "adjustment": "اصلاح مدیریتی", "overpayment": "بازگشت پرداخت مازاد", "commission": "کمیسیون"}


def wallet_tx(t: WalletTransaction) -> dict:
    return {"id": str(t.public_id), "type": t.type, "type_label": TX_LABELS.get(t.type, t.type), "direction": t.direction,
            "amount": money(t.amount), "balance_after": money(t.balance_after), "description": t.description,
            "reference_type": t.reference_type, "reference_id": t.reference_id, "created_at": dt(t.created_at)}


def user(u: User, perms: set[str] | None = None) -> dict:
    return {"id": u.id, "phone": u.phone, "full_name": u.full_name, "email": u.email, "email_verified": bool(u.email_verified_at),
            "email_verified_at": dt(u.email_verified_at), "is_staff": u.is_staff,
            "totp_enabled": u.totp_enabled, "created_at": dt(u.created_at), "status": u.status,
            "roles": [r.code for r in u.roles], "permissions": sorted(perms or []),
            "identities": [{"platform": i.platform, "username": i.username, "phone_verified": bool(i.phone_verified_at)} for i in u.identities]}


def ticket(t: Ticket) -> dict:
    return {"number": t.number, "subject": t.subject, "category": t.category, "priority": t.priority, "status": t.status,
            "channel": t.channel, "rating": t.rating, "created_at": dt(t.created_at), "updated_at": dt(t.updated_at),
            "closed_at": dt(t.closed_at)}


def ticket_message(m: TicketMessage) -> dict:
    return {"id": m.id, "sender_type": m.sender_type, "body": m.body, "is_internal": m.is_internal,
            "attachment": {"name": m.attachment_name, "mime": m.attachment_mime, "size": m.attachment_size, "id": m.id} if m.attachment_path else None,
            "created_at": dt(m.created_at)}


def notification(n: Notification) -> dict:
    return {"id": n.id, "event": n.event, "title": n.title, "body": n.body, "link": n.link, "read": bool(n.read_at),
            "created_at": dt(n.created_at)}


def coupon(c: Coupon) -> dict:
    return {"id": c.id, "code": c.code, "type": c.type, "value": str(c.value), "max_discount": money(c.max_discount),
            "min_order_amount": money(c.min_order_amount), "starts_at": dt(c.starts_at), "ends_at": dt(c.ends_at),
            "usage_limit": c.usage_limit, "per_user_limit": c.per_user_limit, "used_count": c.used_count,
            "product_ids": c.product_ids, "category_ids": c.category_ids, "user_ids": c.user_ids, "is_active": c.is_active,
            "description": c.description, "is_public": c.is_public}
