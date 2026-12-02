"""Test harness: real PostgreSQL + Redis. External HTTP services (Zarinpal, IRMarket) are replaced with
httpx.MockTransport fakes that follow their documented contracts — test-only, never used in production."""
from __future__ import annotations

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


class FakeIRMarket:
    def __init__(self):
        self.mode = "complete"  # complete|pending|reject|down
        self.orders: dict[str, dict] = {}
        self.place_calls = 0
        self.seen_keys: list[str] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.seen_keys.append(request.headers.get("X-Api-Key", ""))
        if self.mode == "down":
            raise httpx.ConnectError("unreachable")
        path = request.url.path
        if path.endswith("/wallet"):
            return httpx.Response(200, json={"data": {"balance": "125.50", "currency": "USD"}})
        if path.endswith("/rates"):
            return httpx.Response(200, json={"data": {"USD": "60000"}})
        if path.endswith("/products") and request.method == "GET":
            if request.url.params.get("page") not in (None, "1"):
                return httpx.Response(200, json={"data": []})
            return httpx.Response(200, json={"data": [{"id": "p-100", "name": "Gift Card 10$", "price": "10.5", "currency": "USD", "stock": 50},
                                                      {"id": "p-200", "name": "VPN 1 Month", "price": "3", "currency": "USD", "in_stock": False}]})
        if path.endswith("/orders") and request.method == "GET":
            ref = request.url.params.get("reference")
            o = next((o for o in self.orders.values() if o["reference"] == ref), None)
            return httpx.Response(200, json={"data": [o] if o else []})
        if path.endswith("/orders") and request.method == "POST":
            self.place_calls += 1
            body = json.loads(request.content)
            if self.mode == "reject":
                return httpx.Response(422, json={"success": False, "message": "out of stock"})
            oid = f"IRM-{len(self.orders) + 1}"
            status = "completed" if self.mode == "complete" else "processing"
            o = {"id": oid, "reference": body["reference"], "status": status, "codes": ["CODE-XYZ-123"] if status == "completed" else None}
            self.orders[oid] = o
            return httpx.Response(200, json={"data": o})
        if "/orders/" in path:
            oid = path.rsplit("/", 1)[-1]
            o = self.orders.get(oid)
            if not o:
                return httpx.Response(404, json={"message": "not found"})
            if self.mode == "complete":
                o["status"], o["codes"] = "completed", ["LATE-CODE-1"]
            return httpx.Response(200, json={"data": o})
        return httpx.Response(404)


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
    cfg = settings.model_copy(update={"IRMARKET_API_BASE_URL": "https://irmarket.test/api", "IRMARKET_API_KEY": "secret-key",
                                      "IRMARKET_API_KEY_HEADER": "X-Api-Key", "IRMARKET_API_KEY_SCHEME": ""})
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
