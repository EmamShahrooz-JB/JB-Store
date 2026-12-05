"""Shared native Telegram/Bale interface; all commerce goes through the real store API."""
from __future__ import annotations

import base64
import html
import json
import re
import secrets
import time
from app.bots.api import BotError, StoreAPI
from app.bots import forms
from app.bots.security import admin_ids
from app.core.config import settings
from app.services import messenger


def plain(value):
    return html.unescape(re.sub(r"<[^>]+>", "", str(value or "")))


def money(value):
    try:
        return f"{int(value):,} تومان"
    except (ValueError, TypeError):
        return "ناموجود"


class Controller:
    def __init__(self, platform: str, update_id: int, external_id: str, chat_id: str, state: dict):
        self.platform, self.update_id, self.external_id, self.chat_id = platform, update_id, external_id, chat_id
        self.state = state
        self.api = StoreAPI(platform, update_id, state)
        self.outbox = []

    def say(self, text, rows=None, markup=None):
        keyboard = []
        if rows:
            callbacks = self.state.setdefault("callbacks", {})
            now = time.time()
            callbacks = {k: v for k, v in callbacks.items() if v["expires"] > now}
            self.state["callbacks"] = callbacks
            for row in rows:
                buttons = []
                for title, action in row:
                    if isinstance(action, dict) and "url" in action:
                        buttons.append({"text": str(title)[:80], "url": action["url"]})
                    else:
                        token = secrets.token_urlsafe(9)
                        callbacks[token] = {"action": action, "expires": now + 900}
                        buttons.append({"text": str(title)[:80], "callback_data": token})
                keyboard.append(buttons)
            # Limit persistent callback state without accepting unbound callbacks.
            self.state["callbacks"] = dict(list(callbacks.items())[-350:])
        self.outbox.append({"text": str(text), "reply_markup": markup or ({"inline_keyboard": keyboard} if keyboard else None)})

    def document(self, response):
        self.outbox.append({"binary": response["binary"], "name": response.get("name", "result.bin"), "mime": response.get("mime", "application/octet-stream")})

    def home(self):
        self.state.pop("flow", None)
        rows = [[("🛍 محصولات", ["products", {}]), ("دسته‌بندی‌ها", ["categories"])],
                [("🔎 جستجو", ["ask", "search", "نام محصول را بفرستید."])],
                [("🛒 سبد خرید", ["cart"]), ("📦 سفارش‌ها و تحویل", ["orders", 1])],
                [("💳 کیف پول", ["wallet"]), ("🎫 پشتیبانی", ["tickets", 1])],
                [("👤 حساب و اتصال", ["account"])]]
        if self.external_id in admin_ids(self.platform):
            rows.append([("⚙️ مدیریت", ["admin"])])
        self.say("به فروشگاه JB-Store خوش آمدید.\nحساب، موجودی و سفارش‌های ربات و سایت یکپارچه‌اند.\n/cancel لغو | /help راهنما", rows)

    async def ensure_session(self, sender):
        if self.state.get("token") and self.state.get("token_until", 0) > time.time():
            return
        result = await self.api.post("/bot/session", json_body={"external_id": self.external_id, "chat_id": self.chat_id,
                    "username": sender.get("username"), "display_name": " ".join(filter(None, [sender.get("first_name"), sender.get("last_name")]))[:128]})
        self.state["token"] = result["data"]["token"]
        self.state["token_until"] = time.time() + max(60, min(settings.BOT_SESSION_TTL_HOURS * 3600 - 60, 86400))

    async def handle(self, update):
        callback = update.get("callback_query")
        message = callback.get("message", {}) if callback else update.get("message", {})
        sender = callback.get("from", {}) if callback else message.get("from", {})
        await self.ensure_session(sender)
        if callback:
            entry = self.state.get("callbacks", {}).get(callback.get("data", ""))
            if not entry or entry["expires"] < time.time():
                raise BotError("این دکمه منقضی شده است؛ /start را بزنید.")
            # One-shot buttons: replaying a purchase/refund/broadcast confirmation cannot execute twice.
            self.state["callbacks"].pop(callback["data"], None)
            if entry["action"][0] != "form_confirm":
                self.state.pop("flow", None)
            await self.action(entry["action"])
            return
        text = message.get("text", "").strip()
        command = text.split(" ", 1)[0].split("@", 1)[0].lower()
        if command in ("/start", "/menu", "/cancel"):
            if command == "/start" and " " in text:
                parameter = text.split(" ", 1)[1]
                if parameter.startswith("link_"):
                    await self.link(parameter[5:])
                    return
            self.home()
        elif command == "/help":
            self.say("راهنما\n/store محصولات | /cart سبد | /orders سفارش و تحویل\n/wallet کیف پول | /tickets پشتیبانی | /account اتصال حساب\n/admin مدیریت با حساب کارمندی متصل و TOTP\n/link اتصال حساب با کد سایت\n/logout خروج از نشست ربات | /cancel لغو فرم\nهیچ رمز یا کد بانکی را در ربات وارد نکنید؛ پرداخت بانکی فقط در صفحهٔ درگاه انجام می‌شود.")
        elif command == "/link":
            if " " in text and text.split(" ", 1)[1].strip():
                await self.link(text.split(" ", 1)[1].strip())
            else:
                self.state["flow"] = {"kind": "link"}
                self.say("کد اتصال یکبارمصرف را از بخش امنیت حساب سایت بگیرید و اینجا بفرستید.\n/cancel لغو")
        elif command == "/logout":
            if self.state.get("token"):
                # Web's logout endpoint revokes the presented bearer session too.
                await self.api.post("/bot/logout", json_body={"external_id": self.external_id})
            self.state.clear()
            self.say("نشست ربات پاک شد. /start برای ورود دوباره؛ برای قطع کامل اتصال، از بخش امنیت حساب در سایت استفاده کنید.")
        elif command in ("/store", "/cart", "/orders", "/wallet", "/tickets", "/account", "/admin"):
            self.state.pop("flow", None)
            await self.action({"/store": ["products", {}], "/cart": ["cart"], "/orders": ["orders", 1], "/wallet": ["wallet"], "/tickets": ["tickets", 1], "/account": ["account"], "/admin": ["admin"]}[command])
        elif message.get("contact"):
            contact = message["contact"]
            if str(contact.get("user_id")) != self.external_id or message.get("forward_origin") or message.get("forward_date"):
                raise BotError("فقط شمارهٔ خودتان را با دکمهٔ ارسال شماره بفرستید؛ مخاطب دیگر یا پیام فورواردشده پذیرفته نیست.")
            await self.api.post("/bot/contact", json_body={"external_id": self.external_id, "phone": contact["phone_number"]})
            self.state.pop("token", None)
            await self.ensure_session(sender)
            self.say("شمارهٔ شما تأیید و حساب به‌روز شد.", markup={"remove_keyboard": True})
            await self.account()
        elif self.state.get("flow"):
            await self.input(text, message)
        else:
            self.say("از منو انتخاب کنید یا /start را بزنید. برای جستجو /store را انتخاب کنید.")

    async def action(self, action):
        name, *args = action
        if name == "home":
            self.home()
        elif name == "ask":
            self.state["flow"] = {"kind": args[0], **(args[2] if len(args) > 2 else {})}
            self.say(args[1] + "\n/cancel لغو")
        elif name == "categories":
            rows = (await self.api.get("/categories"))["data"]
            self.say("دسته‌بندی‌ها", [[(f"{c['name']} ({c.get('product_count', 0)})", ["products", {"category": c["slug"]}])] for c in rows] + [[("منوی اصلی", ["home"])]])
        elif name == "products":
            await self.products(args[0])
        elif name == "product":
            await self.product(args[0])
        elif name == "add":
            product = (await self.api.get("/products/" + args[0]))["data"]
            variant = next((v for v in product["variants"] if v["id"] == args[1]), None) if args[1] else None
            if not (variant or product).get("available"):
                raise BotError("این گزینه در حال حاضر موجود نیست.")
            self.state["flow"] = {"kind": "add", "product_id": product["id"], "variant_id": args[1], "quantity": 1, "customer_input": {},
                                  "fields": product["required_fields"], "index": -1 if product["allow_quantity"] else 0, "max": product["max_per_order"]}
            await self.add_prompt()
        elif name == "cart":
            await self.cart()
        elif name == "remove":
            await self.api.request("DELETE", f"/api/v1/cart/items/{int(args[0])}")
            await self.cart()
        elif name == "coupon_remove":
            await self.api.request("DELETE", "/api/v1/cart/coupon")
            await self.cart()
        elif name == "checkout_preview":
            cart = (await self.api.get("/cart"))["data"]
            points = int(self.state.get("points", 0))
            usable = int(cart.get("loyalty", {}).get("usable_points", 0))
            if points < 0 or points > usable:
                raise BotError("امتیاز قابل استفاده نیست. مقدار امتیاز را در سبد اصلاح کنید.")
            from decimal import Decimal
            from app.services.loyalty import max_redeemable
            from app.services.settings_service import get_setting
            from app.core.database import SessionLocal
            async with SessionLocal() as db:
                cfg = await get_setting(db, "loyalty")
            _, discount = max_redeemable(points, Decimal(cart["total"]), cfg) if points else (0, Decimal(0))
            expected = str(Decimal(cart["total"]) - discount)
            self.say(f"پیش‌نمایش سفارش\nجمع سبد: {money(cart['total'])}\nامتیاز مصرفی: {points}\nمبلغ نهایی: {money(expected)}\nثبت سفارش به‌معنی پرداخت نیست. آیا تأیید می‌کنید؟",
                     [[("تأیید ثبت سفارش", ["checkout", expected, points])], [("بازگشت", ["cart"])]])
        elif name == "checkout":
            result = await self.api.post("/orders", json_body={"expected_total": args[0], "use_points": args[1]})
            self.state.pop("points", None)
            await self.order(result["data"]["number"])
        elif name == "orders":
            await self.orders(args[0])
        elif name == "order":
            await self.order(args[0])
        elif name == "pay_preview":
            order = (await self.api.get("/orders/" + args[0]))["data"]
            self.say(f"پرداخت سفارش {order['number']}\nمبلغ: {money(order['total'])}\nروش: {'کیف پول' if args[1] == 'wallet' else 'درگاه بانکی'}", [[("تأیید پرداخت", ["pay", *args])], [("بازگشت", ["order", args[0]])]])
        elif name == "pay":
            result = (await self.api.post(f"/orders/{args[0]}/pay", json_body={"method": args[1]}))["data"]
            if result.get("redirect_url"):
                self.say("پرداخت فقط در صفحهٔ امن درگاه انجام می‌شود. پس از پرداخت، وضعیت سفارش را تازه کنید.", [[("ورود به درگاه", {"url": result["redirect_url"]})], [("بررسی سفارش", ["order", args[0]])]])
            else:
                await self.order(args[0])
        elif name == "cancel_preview":
            self.say("آیا سفارش لغو شود؟", [[("تأیید لغو", ["order_cancel", args[0]])], [("بازگشت", ["order", args[0]])]])
        elif name == "order_cancel":
            await self.api.post(f"/orders/{args[0]}/cancel")
            await self.order(args[0])
        elif name == "wallet":
            wallet = (await self.api.get("/wallet"))["data"]
            gateways = (await self.api.get("/payments/gateways"))["data"]
            rows = [[("تراکنش‌ها", ["transactions", 1])], [("ثبت گیفت کارت", ["ask", "giftcard", "کد گیفت کارت را بفرستید."])]]
            if any(g["enabled"] and g["code"] == "zarinpal" for g in gateways) and not wallet["is_frozen"]:
                rows.insert(0, [("شارژ از درگاه", ["ask", "topup", "مبلغ شارژ به تومان را بفرستید."])])
            self.say(f"کیف پول\nموجودی: {money(wallet['balance'])}\nوضعیت: {'مسدود' if wallet['is_frozen'] else 'فعال'}", rows + [[("منو", ["home"])]])
        elif name == "transactions":
            result = await self.api.get("/wallet/transactions", params={"page": args[0], "page_size": 8})
            self.say("تراکنش‌ها\n\n" + "\n\n".join(f"{t['type_label']} | {t['direction']}\n{money(t['amount'])}\n{t.get('description') or ''}\n{t['created_at']}" for t in result["data"]), self.pagination("transactions", args[0], result) + [[("کیف پول", ["wallet"])]])
        elif name == "topup_confirm":
            result = (await self.api.post("/wallet/topup", json_body={"amount": args[0]}))["data"]
            self.say("برای شارژ کیف پول وارد درگاه شوید.", [[("درگاه پرداخت", {"url": result["redirect_url"]})], [("کیف پول", ["wallet"])]])
        elif name == "gift_confirm":
            await self.api.post("/wallet/redeem-giftcard", json_body={"code": args[0]})
            await self.action(["wallet"])
        elif name == "account":
            await self.account()
        elif name == "sessions":
            sessions = (await self.api.get("/auth/sessions"))["data"]
            rows = []
            lines = ["نشست‌های فعال حساب"]
            for session in sessions:
                label = f"{session['kind']} | {session.get('platform') or 'وب'}"
                lines.append(f"\n{label}\nورود: {session['created_at']}\nآخرین فعالیت: {session.get('last_seen_at') or '—'}")
                if not session.get("current"):
                    rows.append([("بستن " + label, ["session_revoke_preview", session["id"]])])
            self.say("\n".join(lines), rows + [[("حساب", ["account"])]])
        elif name == "session_revoke_preview":
            self.say("نشست انتخاب‌شده بسته شود؟ این کار اتصال هویت پیام‌رسان یا حساب را حذف نمی‌کند.", [[("تأیید بستن نشست", ["session_revoke", args[0]])], [("بازگشت", ["sessions"])]])
        elif name == "session_revoke":
            await self.api.request("DELETE", f"/api/v1/auth/sessions/{int(args[0])}")
            await self.action(["sessions"])
        elif name == "contact_request":
            self.say("شمارهٔ خودتان را با دکمهٔ زیر ارسال کنید.", markup={"keyboard": [[{"text": "ارسال شمارهٔ خودم", "request_contact": True}]], "resize_keyboard": True, "one_time_keyboard": True})
        elif name == "tickets":
            result = await self.api.get("/tickets", params={"page": args[0], "page_size": 8})
            self.say("تیکت‌های پشتیبانی", [[(f"{t['number']} | {t['subject']} | {t['status']}", ["ticket", t["number"]])] for t in result["data"]] + self.pagination("tickets", args[0], result) + [[("تیکت جدید", ["ticket_create"])], [("منو", ["home"])]])
        elif name == "ticket":
            await self.ticket(args[0])
        elif name == "ticket_create":
            await self.customer_form("POST", "/api/v1/tickets", "ایجاد تیکت", [{"name": "subject", "required": True, "schema": {"type": "string", "maxLength": 200}}, {"name": "body", "required": True, "schema": {"type": "string", "maxLength": 5000}}, {"name": "category", "schema": {"type": "string", "default": "general"}}, {"name": "priority", "schema": {"type": "string", "default": "normal"}}, {"name": "order_number", "schema": {"type": "string"}}, {"name": "attachment", "schema": {"type": "string", "format": "binary"}}], "multipart/form-data")
        elif name == "ticket_reply":
            await self.customer_form("POST", f"/api/v1/tickets/{args[0]}/messages", "پاسخ تیکت", [{"name": "body", "required": True, "schema": {"type": "string", "maxLength": 5000}}, {"name": "attachment", "schema": {"type": "string", "format": "binary"}}], "multipart/form-data")
        elif name == "ticket_close":
            self.say("بستن تیکت تأیید شود؟", [[("بله", ["ticket_close_confirm", args[0]])], [("بازگشت", ["ticket", args[0]])]])
        elif name == "ticket_close_confirm":
            await self.api.post(f"/tickets/{args[0]}/close")
            await self.ticket(args[0])
        elif name == "ticket_rate":
            await self.customer_form("POST", f"/api/v1/tickets/{args[0]}/rate", "امتیاز تیکت", [{"name": "rating", "required": True, "schema": {"type": "integer", "minimum": 1, "maximum": 5}}, {"name": "comment", "schema": {"type": "string", "maxLength": 500}}])
        elif name == "attachment":
            self.document(await self.api.get(f"/tickets/{args[0]}/attachments/{int(args[1])}"))
        elif name == "admin":
            if self.external_id not in admin_ids(self.platform):
                raise BotError("دسترسی مدیریت مجاز نیست.")
            self.state["flow"] = {"kind": "admin_login"}
            self.say("برای ورود به مدیریت، کد جاری برنامهٔ احراز هویت (TOTP) حساب کارمندی متصل را بفرستید. نشست ۵ دقیقه اعتبار دارد.\n/cancel لغو")
        elif name in ("admin_groups", "admin_group", "admin_operation"):
            await self.admin_menu(name, args)
        elif name == "form_confirm":
            flow = self.state.get("flow", {})
            if flow.get("nonce") != (args[0] if args else None):
                raise BotError("این تأیید به فرم جاری مربوط نیست؛ از پیش‌نمایش جدید استفاده کنید.")
            if flow.get("kind") != "form" or flow["form"]["index"] < len(flow["form"]["fields"]):
                raise BotError("فرم معتبر یا کامل نیست.")
            if flow.get("admin") and flow["form"]["operation"]["method"] != "GET":
                flow["kind"] = "form_totp"
                self.say("برای تأیید همین عملیات، کد جدید برنامهٔ احراز هویت را بفرستید.\n/cancel لغو")
            else:
                await self.execute_form()
        else:
            raise BotError("عملیات شناخته‌شده نیست؛ /start را بزنید.")

    def pagination(self, name, page, result, extra=None):
        meta = result.get("meta") or {}
        total = int(meta.get("total", 0))
        size = int(meta.get("page_size", 8))
        row = []
        if page > 1:
            row.append(("قبلی", [name, page - 1] if extra is None else [name, {**extra, "page": page - 1}]))
        if page * size < total:
            row.append(("بعدی", [name, page + 1] if extra is None else [name, {**extra, "page": page + 1}]))
        return [row] if row else []

    async def products(self, params):
        result = await self.api.get("/products", params={**params, "page_size": 8})
        self.say("محصولات" + (" — موردی یافت نشد." if not result["data"] else ""), [[(f"{p['title']} | {money(p['price'])}", ["product", p["slug"]])] for p in result["data"]] + self.pagination("products", int(params.get("page", 1)), result, params) + [[("جستجو", ["ask", "search", "نام محصول را بفرستید."])], [("منو", ["home"])]])

    async def product(self, slug):
        p = (await self.api.get("/products/" + slug))["data"]
        rows = [[(f"{v['title']} | {money(v['price'])}", ["add", slug, v["id"]])] for v in p["variants"] if v["available"]]
        if not p["variants"] and p["available"]:
            rows.append([("افزودن به سبد", ["add", slug, None])])
        rows += [[("سبد خرید", ["cart"])], [("محصولات", ["products", {}])]]
        self.say(f"{p['title']}\n{money(p['price'])}\n\n{plain(p.get('description') or p.get('short_description'))}\nزمان تحویل: {p.get('delivery_time') or 'طبق شرایط محصول'}", rows)

    async def add_prompt(self):
        flow = self.state["flow"]
        if flow["index"] == -1:
            self.say(f"تعداد را وارد کنید (۱ تا {flow['max']}).\n/cancel لغو")
        elif flow["index"] < len(flow["fields"]):
            field = flow["fields"][flow["index"]]
            self.say(f"{field.get('label') or field.get('name') or field.get('key')}\n{field.get('placeholder') or ''}\n" + ("/skip اختیاری\n" if not field.get("required", True) else "") + "/cancel لغو")
        else:
            await self.api.post("/cart/items", json_body={k: flow[k] for k in ("product_id", "variant_id", "quantity", "customer_input")})
            self.state.pop("flow", None)
            await self.cart()

    async def cart(self):
        c = (await self.api.get("/cart"))["data"]
        rows = []
        lines = ["سبد خرید"]
        for item in c["items"]:
            lines += [f"\n{item['title']} × {item['quantity']}\n{money(item['line_total'])}" + (f"\n{item.get('reason') or 'ناموجود'}" if not item['available'] else "")]
            rows.append([("حذف " + item["title"][:30], ["remove", item["id"]]), ("تعداد", ["ask", "quantity", "تعداد جدید را بفرستید.", {"item_id": item["id"]}])])
        lines += [f"\nتخفیف: {money(c['discount'])}\nجمع: {money(c['total'])}", f"امتیاز قابل استفاده: {c.get('loyalty', {}).get('usable_points', 0)}"]
        if c.get("coupon_error"):
            lines.append(c["coupon_error"])
        if c["items"]:
            rows += [[("کد تخفیف", ["ask", "coupon", "کد تخفیف را بفرستید."]), ("حذف تخفیف", ["coupon_remove"])], [("استفاده از امتیاز", ["ask", "points", "تعداد امتیاز مصرفی را بفرستید؛ صفر یعنی بدون امتیاز."])]]
            if not c["has_unavailable"]:
                rows.append([("ادامه و پیش‌نمایش سفارش", ["checkout_preview"])])
        self.say("\n".join(lines), rows + [[("منو", ["home"])]])

    async def orders(self, page):
        result = await self.api.get("/orders", params={"page": page, "page_size": 8})
        self.say("سفارش‌های من", [[(f"{o['number']} | {o['status_label']} | {money(o['total'])}", ["order", o["number"]])] for o in result["data"]] + self.pagination("orders", page, result) + [[("پیگیری با شماره سفارش", ["ask", "order_number", "شمارهٔ سفارش خود را بفرستید."])], [("منو", ["home"])]])

    async def order(self, number):
        o = (await self.api.get("/orders/" + number))["data"]
        text = f"سفارش {o['number']}\nوضعیت: {o['status_label']}\nجمع: {money(o['total'])}\nثبت: {o['created_at']}"
        for item in o["items"]:
            text += f"\n\n{item['title']} × {item['quantity']}\n{item['status']}"
            if item.get("delivery"):
                text += "\nتحویل محرمانه:\n" + (json.dumps(item["delivery"], ensure_ascii=False, indent=2) if not isinstance(item["delivery"], str) else item["delivery"])
        for event in o.get("timeline", []):
            text += f"\n{event['at']} — {event.get('label') or event['status']}"
        rows = [[("تازه‌سازی", ["order", number])]]
        if o["status"] == "pending_payment":
            rows.append([("پرداخت با کیف پول", ["pay_preview", number, "wallet"])])
            gateways = (await self.api.get("/payments/gateways"))["data"]
            for gateway in gateways:
                if gateway["enabled"] and gateway["code"] == "zarinpal":
                    rows.append([("پرداخت بانکی", ["pay_preview", number, gateway["code"]])])
            rows.append([("لغو سفارش", ["cancel_preview", number])])
        self.say(text, rows + [[("همهٔ سفارش‌ها", ["orders", 1])]])
        deliveries = [{"title": i["title"], "delivery": i["delivery"]} for i in o["items"] if i.get("delivery")]
        if deliveries:
            # Preserve exact credential bytes independently of provider text/Markdown rendering.
            self.document({"binary": base64.b64encode(json.dumps(deliveries, ensure_ascii=False, indent=2).encode()).decode(), "name": f"{o['number']}-delivery.txt", "mime": "text/plain"})

    async def account(self):
        user = (await self.api.get("/users/me"))["data"]
        self.say(f"حساب کاربری\nنام: {user.get('full_name') or 'ثبت نشده'}\nشماره: {user.get('phone') or 'تأیید نشده'}\nشناسهٔ حساب فروشگاه: {user['id']}\nبرای یکپارچه‌سازی با حساب سایت، کد اتصال یکبارمصرف را از بخش حساب سایت بگیرید و اینجا وارد کنید.", [[("وارد کردن کد اتصال", ["ask", "link", "کد اتصال یکبارمصرف سایت را بفرستید."])], [("تأیید شمارهٔ خودم", ["contact_request"])], [("نشست‌های فعال حساب", ["sessions"])], [("منو", ["home"])]])

    async def link(self, code):
        await self.api.post("/bot/link", json_body={"external_id": self.external_id, "code": code})
        # Never retain a session belonging to the pre-merge account.
        for key in ("token", "token_until", "admin_token", "admin_until", "callbacks", "flow"):
            self.state.pop(key, None)
        self.say("اتصال حساب انجام شد. برای بارگذاری حساب متصل /start را بزنید.")

    async def ticket(self, number):
        t = (await self.api.get("/tickets/" + number))["data"]
        text = f"تیکت {t['number']} — {t['subject']}\nوضعیت: {t['status']}"
        rows = []
        for m in t.get("messages", []):
            # Defence in depth: never display internal staff notes even on an upstream regression.
            if m.get("is_internal"):
                continue
            text += f"\n\n{m['sender_type']} | {m['created_at']}\n{m['body']}"
            if m.get("attachment"):
                rows.append([("پیوست: " + m["attachment"]["name"], ["attachment", number, m["id"]])])
        if t["status"] != "closed":
            rows += [[("پاسخ", ["ticket_reply", number])], [("بستن تیکت", ["ticket_close", number])]]
        if t["status"] in ("answered", "closed"):
            rows.append([("امتیازدهی", ["ticket_rate", number])])
        rows.append([("تیکت‌ها", ["tickets", 1])])
        self.say(text, rows)

    async def customer_form(self, method, path, title, fields, media="application/json"):
        self.state["flow"] = {"kind": "form", "admin": False, "form": {"operation": {"method": method, "path": path, "title": title}, "fields": [{"required": False, "location": "body", **f} for f in fields], "values": {}, "index": 0, "media": media}}
        self.form_prompt()

    def form_prompt(self):
        flow = self.state["flow"]
        flow.setdefault("nonce", secrets.token_urlsafe(12))
        form = self.state["flow"]["form"]
        if form["index"] < len(form["fields"]):
            self.say(forms.prompt(form["fields"][form["index"]]))
        else:
            # Include full values (in private chat only) so an operator can review exactly what will run.
            self.say(f"پیش‌نمایش: {form['operation']['title']}\n{form['operation']['method']} {form['operation']['path']}\n" + json.dumps(form["values"], ensure_ascii=False, indent=2), [[("تأیید و اجرا", ["form_confirm", self.state["flow"]["nonce"]])], [("لغو", ["home"])]])

    async def admin_schema(self):
        if self.state.get("admin_until", 0) <= time.time():
            raise BotError("نشست مدیریت منقضی شده است؛ /admin را بزنید.")
        return (await self.api.post("/bot/admin/schema", json_body={"token": self.state["admin_token"]}))["data"]

    async def admin_menu(self, name, args):
        schema = await self.admin_schema()
        ops = forms.operations(schema)
        if name == "admin_groups":
            groups = sorted({op["group"] for op in ops})
            self.say("مدیریت کامل — همهٔ عملیات API پنل\nهر عملیات با مجوز جاری حساب بررسی می‌شود. تغییرات، پیش‌نمایش و کد دومرحله‌ای لازم دارند.", [[(forms.GROUPS.get(group, group), ["admin_group", group, 0])] for group in groups] + [[("منو", ["home"])]])
        elif name == "admin_group":
            group, page = args
            filtered = [op for op in ops if op["group"] == group]
            rows = [[(f"{op['method']} | {op['title']}", ["admin_operation", op["method"], op["path"]])] for op in filtered[page * 8:(page + 1) * 8]]
            if page:
                rows.append([("قبلی", ["admin_group", group, page - 1])])
            if (page + 1) * 8 < len(filtered):
                rows.append([("بعدی", ["admin_group", group, page + 1])])
            self.say(forms.GROUPS.get(group, group), rows + [[("بخش‌های مدیریت", ["admin_groups"])]])
        else:
            operation = next((o for o in ops if o["method"] == args[0] and o["path"] == args[1]), None)
            if not operation:
                raise BotError("این عملیات در API موجود نیست.")
            self.state["flow"] = {"kind": "form", "admin": True, "form": forms.make_form(operation, schema)}
            self.form_prompt()

    async def execute_form(self, code=None):
        flow = self.state.pop("flow")
        form = flow["form"]
        path, params, headers, body, uploads = forms.materialize(form)
        files = {}
        for name, info in uploads.items():
            content = await messenger.download(self.platform, info["file_id"])
            files[name] = (info.get("name", "upload.bin"), content, info.get("mime", "application/octet-stream"))
        args = {"params": params, "admin": flow.get("admin", False), "approval_code": code, "extra_headers": headers}
        if form["media"] in ("multipart/form-data", "application/x-www-form-urlencoded"):
            args.update(form={k: str(v).lower() if isinstance(v, bool) else json.dumps(v, ensure_ascii=False) if isinstance(v, (list, dict)) else str(v) for k, v in body.items()}, files=files or None)
        elif form["media"]:
            args["json_body"] = body
        result = await self.api.request(form["operation"]["method"], path, **args)
        self.state.pop("flow", None)
        if "binary" in result:
            self.document(result)
        else:
            self.say("نتیجهٔ واقعی سرور:\n" + json.dumps(result.get("data", result), ensure_ascii=False, indent=2))
            data = result.get("data")
            if isinstance(data, dict) and data.get("redirect_url"):
                self.say("ادامه در درگاه", [[("ورود به درگاه", {"url": data["redirect_url"]})]])
        self.say("عملیات پایان یافت.", [[("بخش‌های مدیریت", ["admin_groups"])] if flow.get("admin") else [("تیکت‌ها", ["tickets", 1])], [("منو", ["home"])]])

    async def input(self, text, message):
        flow = self.state["flow"]
        kind = flow["kind"]
        if kind == "search":
            if not text or len(text) > 100:
                raise BotError("عبارت جستجو باید بین ۱ تا ۱۰۰ نویسه باشد.")
            self.state.pop("flow", None)
            await self.products({"q": text})
        elif kind == "link":
            await self.link(text)
        elif kind == "order_number":
            await self.order(text.upper())
            self.state.pop("flow", None)
        elif kind in ("quantity", "points", "topup"):
            value = forms.parse_value(text, {"type": "integer", "minimum": 0 if kind == "points" else 1, "maximum": 100 if kind == "quantity" else 1_000_000_000})
            if kind == "quantity":
                await self.api.request("PATCH", f"/api/v1/cart/items/{flow['item_id']}", json_body={"quantity": value})
            elif kind == "points":
                self.state["points"] = value
            self.state.pop("flow", None)
            if kind == "topup":
                self.say("تأیید شارژ به مبلغ " + money(value), [[("ساخت لینک پرداخت", ["topup_confirm", value])], [("لغو", ["wallet"])]])
            else:
                await self.cart()
        elif kind == "coupon":
            await self.api.post("/cart/coupon", json_body={"code": text})
            self.state.pop("flow", None)
            await self.cart()
        elif kind == "giftcard":
            self.state.pop("flow", None)
            self.say("کد گیفت کارت برای همین حساب ثبت شود؟", [[("تأیید ثبت", ["gift_confirm", text])], [("لغو", ["wallet"])]])
        elif kind == "add":
            if flow["index"] == -1:
                flow["quantity"] = forms.parse_value(text, {"type": "integer", "minimum": 1, "maximum": flow["max"]})
            else:
                field = flow["fields"][flow["index"]]
                if text != "/skip" or field.get("required", True):
                    if not text or len(text) > 300:
                        raise BotError("مقدار باید بین ۱ تا ۳۰۰ نویسه باشد.")
                    from app.services.cart import _FIELD_PATTERNS
                    pattern = _FIELD_PATTERNS.get(field.get("type", "text"))
                    if pattern and not pattern.fullmatch(text):
                        raise BotError("قالب این فیلد معتبر نیست؛ مقدار را اصلاح کنید.")
                    flow["customer_input"][field.get("key") or field.get("name")] = text
            flow["index"] += 1
            await self.add_prompt()
        elif kind == "admin_login":
            result = await self.api.post("/bot/admin/login", json_body={"external_id": self.external_id, "code": text})
            self.state["admin_token"] = result["data"]["token"]
            self.state["admin_until"] = time.time() + result["data"]["expires_in"]
            self.state.pop("flow", None)
            await self.admin_menu("admin_groups", [])
        elif kind == "form_totp":
            try:
                await self.execute_form(text)
            except BotError:
                # A failed/uncertain mutation is never resubmitted just by entering another code.
                self.state.pop("flow", None)
                raise
        elif kind == "form":
            form = flow["form"]
            if form["index"] >= len(form["fields"]):
                raise BotError("فرم کامل است؛ دکمهٔ تأیید یا /cancel را بزنید.")
            field = form["fields"][form["index"]]
            if text in ("/skip", "/defaults"):
                if field["required"]:
                    raise BotError("این فیلد اجباری است.")
                if text == "/defaults":
                    while form["index"] < len(form["fields"]) and not form["fields"][form["index"]]["required"]:
                        form["index"] += 1
                else:
                    form["index"] += 1
            else:
                if field["schema"].get("format") == "binary":
                    doc = message.get("document") or (message.get("photo") or [{}])[-1]
                    if not doc.get("file_id") or doc.get("file_size", 0) > 10 * 1024 * 1024:
                        raise BotError("یک فایل حداکثر ۱۰ مگابایت بفرستید.")
                    value = {"file_id": doc["file_id"], "name": doc.get("file_name", "photo.jpg"), "mime": doc.get("mime_type", "image/jpeg")}
                else:
                    value = forms.parse_value(text, field["schema"])
                form["values"][field["location"] + ":" + field["name"]] = value
                form["index"] += 1
            self.form_prompt()
        else:
            raise BotError("این مرحله منقضی شده است؛ /start را بزنید.")
