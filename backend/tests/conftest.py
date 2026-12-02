"""Test harness: real PostgreSQL + Redis. External HTTP services (Zarinpal, IRMarket) are replaced with
httpx.MockTransport fakes that follow their documented contracts — test-only, never used in production."""
from __future__ import annotations

import itertools
import json
import os
import tempfile
import uuid
from decimal import Decimal

os.environ.update({
    "APP_ENV": "test",
    "DATABASE_URL": os.environ.get("TEST_DATABASE_URL", "postgresql+asyncpg://jbstore:devpass@localhost:5432/jbstore_test"),
    "REDIS_URL": os.environ.get("TEST_REDIS_URL", "redis://localhost:6379/15"),
    "SECRET_KEY": "test-secret-key-test-secret-key-0123456789",
    "JWT_SECRET_KEY": "test-jwt-key-test-jwt-key-0123456789abcd",
    "BOT_INTERNAL_TOKEN": "test-bot-token-test-bot-token-0123456789",
    "UPLOAD_DIR": tempfile.mkdtemp(prefix="jbtest-"),
    "SITE_URL": "http://shop.test",
    "COOKIE_SECURE": "false",
    "RATE_LIMIT_ENABLED": "false",
    "ADMIN_REQUIRE_MFA": "true",
    "DB_POOL_SIZE": "20",
})

import httpx  # noqa: E402
import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.database import SessionLocal, engine  # noqa: E402
from app.core.redis import get_redis  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Category, ExchangeRate, Product, Role, User, UserRole  # noqa: E402
from app.payments import registry as pay_registry  # noqa: E402
from app.payments.zarinpal import ZarinpalGateway  # noqa: E402
from app.providers import registry as prov_registry  # noqa: E402
from app.providers.irmarket import IRMarketProvider  # noqa: E402
from app.services import auth as auth_service  # noqa: E402
from app.services import wallet as wallet_service  # noqa: E402
from app.services import ledger  # noqa: E402

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _migrate():
    import asyncio
    async def reset():
        async with engine.begin() as conn:
            await conn.execute(text("DROP SCHEMA public CASCADE"))
            await conn.execute(text("CREATE SCHEMA public"))
    asyncio.get_event_loop_policy()
    cfg = Config(os.path.join(BACKEND, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(BACKEND, "migrations"))
    return reset, cfg


@pytest.fixture(scope="session", autouse=True)
async def database():
    reset, cfg = _migrate()
    await reset()
    await engine.dispose()
    import asyncio
    await asyncio.to_thread(command.upgrade, cfg, "head")
    await get_redis().flushdb()
    yield
    await engine.dispose()


# ------------------------------------------------------------------ fake external services
class FakeZarinpal:
    def __init__(self):
        self.payments: dict[str, dict] = {}
        self.verify_calls = 0
        self.down = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("down")
        body = json.loads(request.content)
        if request.url.path.endswith("/request.json"):
            auth = "A" + uuid.uuid4().hex[:35]
            self.payments[auth] = {"amount": body["amount"], "paid": True, "verified": False}
            return httpx.Response(200, json={"data": {"code": 100, "message": "Success", "authority": auth}, "errors": []})
        if request.url.path.endswith("/verify.json"):
            self.verify_calls += 1
            p = self.payments.get(body["authority"])
            if not p:
                return httpx.Response(200, json={"data": [], "errors": {"code": -54, "message": "invalid authority"}})
            if p["amount"] != body["amount"]:
                return httpx.Response(200, json={"data": [], "errors": {"code": -50, "message": "amount mismatch"}})
            if not p["paid"]:
                return httpx.Response(200, json={"data": [], "errors": {"code": -51, "message": "failed"}})
            code = 101 if p["verified"] else 100
            p["verified"] = True
            return httpx.Response(200, json={"data": {"code": code, "ref_id": 987654, "card_pan": "502229******5995"}, "errors": []})
        return httpx.Response(404)


_IRM_IDS = itertools.count(int(uuid.uuid4().int % 10**6) * 1000)


class FakeIRMarket:
    """Follows the irMarket Buyer API contract (https://api.irmarket.store/buyer/openapi.json)."""

    def __init__(self):
        self.mode = "complete"  # complete|pending|reject|down|no_balance|charge_then_timeout
        self.orders: dict[int, dict] = {}
        self.by_key: dict[str, int] = {}
        self.place_calls = 0
        self.charges = 0
        self.bodies: list[dict] = []
        self.seen_keys: list[str] = []
        self.webhook_url: str | None = None

    @staticmethod
    def _product(pid, name, price, stock=None, in_stock=True, unit="unit", **kw):
        return {"id": pid, "name": name, "name_fa": kw.get("name_fa"), "price_usd": price, "retail_usd": price * 1.2,
                "discount_percent": 10.0, "savings_usd": 0.5, "effective_discount_percent": 10.0, "stock": stock,
                "in_stock": in_stock, "requires_email": kw.get("requires_email", False), "requires_password": False,
                "pricing_unit": unit, "min_qty": 1, "max_qty": 10, "requires_link": False, "requires_comments": False,
                "category": kw.get("category", "Gift Cards"), "category_fa": "گیفت کارت"}

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.seen_keys.append(request.headers.get("X-API-Key", ""))
        if request.headers.get("X-API-Key") != "anb_test_key":
            return httpx.Response(401, json={"detail": "invalid api key"})
        if self.mode == "down":
            raise httpx.ConnectError("unreachable")
        path, method = request.url.path, request.method
        if path == "/api/buyer/balance":
            return httpx.Response(200, json={"success": True, "balance_usd": 125.5})
        if path == "/api/buyer/me":
            return httpx.Response(200, json={"success": True, "key": "anb_test", "name": "JB", "discount_percent": 12.5,
                                             "special_rate_products": 3, "balance_usd": 125.5, "webhook_url": self.webhook_url,
                                             "lanes": ["accounts", "games"], "daily_cap_usd": None, "spent_today_usd": 4.2})
        if path == "/api/buyer/products":
            return httpx.Response(200, json={"success": True, "products": [
                self._product(100, "Gift Card 10$", 10.5, stock=50, name_fa="گیفت کارت ۱۰ دلاری"),
                self._product(200, "ChatGPT Plus", 3.0, in_stock=False, requires_email=True, category="AI Chatbots"),
                self._product(1949, "Telegram Members", 0.18, unit="per_1000", category="Social Boost")]})
        if path.startswith("/api/buyer/products/"):
            return httpx.Response(200, json={"success": True, "product": self._product(100, "Gift Card 10$", 10.5, stock=50)})
        if path == "/api/buyer/webhook":
            if method == "DELETE":
                removed, self.webhook_url = self.webhook_url is not None, None
                return httpx.Response(200, json={"success": True, "removed": removed})
            self.webhook_url = json.loads(request.content)["url"]
            return httpx.Response(200, json={"success": True, "url": self.webhook_url, "secret": "whsec_test_secret"})
        if path == "/api/buyer/purchase" and method == "POST":
            self.place_calls += 1
            body = json.loads(request.content)
            self.bodies.append(body)
            key = body.get("idempotency_key")
            if key in self.by_key:  # same key → original order, no second charge
                return httpx.Response(200, json=self.orders[self.by_key[key]])
            if self.mode == "reject":
                return httpx.Response(409, json={"detail": "out of stock"})
            if self.mode == "no_balance":
                return httpx.Response(402, json={"detail": "insufficient balance"})
            oid = next(_IRM_IDS)  # globally unique, like real irMarket order ids
            delivered = self.mode in ("complete", "charge_then_timeout")
            o = {"success": True, "order_id": oid, "status": "delivered" if delivered else "processing",
                 "quantity": body.get("quantity", 1), "total_usd": 10.5, "refunded": False,
                 "accounts": ["CODE-XYZ-123"] if delivered else [], "created_at": "2026-12-02T10:00:00+00:00"}
            self.orders[oid] = o
            self.charges += 1
            if key:
                self.by_key[key] = oid
            if self.mode == "charge_then_timeout":  # charged, but our side never sees the answer
                self.mode = "complete"
                raise httpx.ReadTimeout("timed out")
            return httpx.Response(200, json=o)
        if path.startswith("/api/buyer/orders/"):
            o = self.orders.get(int(path.rsplit("/", 1)[-1]))
            if not o:
                return httpx.Response(404, json={"detail": "order not found"})
            if self.mode == "complete" and o["status"] == "processing":
                o["status"], o["accounts"] = "delivered", ["LATE-CODE-1"]
            return httpx.Response(200, json=o)
        return httpx.Response(404, json={"detail": "Not Found"})


@pytest.fixture
def zarinpal():
    fake = FakeZarinpal()
    cfg = settings.model_copy(update={"ZARINPAL_MERCHANT_ID": "00000000-0000-0000-0000-000000000000", "ZARINPAL_SANDBOX": True})
    pay_registry.reset([ZarinpalGateway(cfg, transport=httpx.MockTransport(fake.handler))])
    yield fake
    pay_registry.reset()


@pytest.fixture
def irmarket():
    fake = FakeIRMarket()
    # only the key is overridden: base URL, header and endpoint paths are the real production defaults
    cfg = settings.model_copy(update={"IRMARKET_API_KEY": "anb_test_key"})
    prov_registry.reset([IRMarketProvider(cfg, transport=httpx.MockTransport(fake.handler))])
    yield fake
    prov_registry.reset()


# ------------------------------------------------------------------ helpers
@pytest.fixture
async def client():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        yield c


def rand_phone() -> str:
    return "0912" + str(uuid.uuid4().int)[:7]


async def make_user(roles: tuple[str, ...] = (), mfa: bool = True, balance: int = 0) -> tuple[User, dict]:
    async with SessionLocal() as db:
        user = User(phone=rand_phone(), status="active", is_staff=bool(roles))
        db.add(user)
        await db.flush()
        for code in roles:
            role = (await db.execute(text("SELECT id FROM roles WHERE code=:c"), {"c": code})).scalar_one()
            db.add(UserRole(user_id=user.id, role_id=role))
        token = await auth_service.create_session(db, user)
        if roles and mfa:
            await db.execute(text("UPDATE users SET totp_enabled=true WHERE id=:i"), {"i": user.id})
            await db.execute(text("UPDATE user_sessions SET mfa_passed=true WHERE user_id=:i"), {"i": user.id})
        if balance:
            await wallet_service.credit(db, user.id, balance, tx_type="adjustment", description="test funding",
                                        idem_key=f"fund:{uuid.uuid4()}", counter_account=ledger.ADJUSTMENTS)
        await db.commit()
        await db.refresh(user)
        return user, {"Authorization": f"Bearer {token}"}


async def make_product(**kw) -> Product:
    async with SessionLocal() as db:
        cat = Category(name="گیفت کارت", slug=f"cat-{uuid.uuid4().hex[:8]}")
        db.add(cat)
        await db.flush()
        defaults = dict(title="محصول تست", slug=f"p-{uuid.uuid4().hex[:10]}", category_id=cat.id, fixed_price=Decimal("100000"),
                        status="active", is_visible=True, fulfillment_type="manual")
        defaults.update(kw)
        p = Product(**defaults)
        db.add(p)
        await db.commit()
        await db.refresh(p)
        return p


async def set_rate(currency: str, rate: str) -> None:
    async with SessionLocal() as db:
        db.add(ExchangeRate(currency=currency, rate_toman=Decimal(rate), source="manual"))
        await db.commit()


async def run_jobs(limit: int = 20) -> int:
    from app.workers.worker import run_job
    n = 0
    while n < limit and await run_job():
        n += 1
    return n


async def wallet_balance(user_id: int) -> Decimal:
    async with SessionLocal() as db:
        w = await wallet_service.get_wallet(db, user_id)
        bal = w.balance
        led = await ledger.account_balance(db, ledger.wallet_account(user_id))
        await db.commit()
        assert bal == led, f"wallet cache {bal} != ledger {led}"
        return bal


async def trial_balance() -> Decimal:
    async with SessionLocal() as db:
        return await ledger.trial_balance(db)


def idem() -> dict:
    return {"Idempotency-Key": uuid.uuid4().hex}
