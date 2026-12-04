"""Schema-driven native messenger forms for the complete existing admin API.
Nested structures accept validated JSON, not executable expressions. Files are
received as provider file IDs and downloaded only for the selected operation.
"""
from __future__ import annotations
import json
import re
from urllib.parse import quote
from app.bots.api import BotError

METHODS = {"get", "post", "put", "patch", "delete"}
GROUPS = {"dashboard": "داشبورد", "products": "محصولات", "categories": "دسته‌بندی‌ها", "brands": "برندها", "orders": "سفارش‌ها", "users": "کاربران", "roles": "نقش‌ها و مجوزها", "settings": "تنظیمات", "tickets": "تیکت‌ها", "finance": "امور مالی", "marketing": "بازاریابی", "coupons": "تخفیف‌ها", "payments": "پرداخت‌ها", "wallets": "کیف پول", "giftcards": "گیفت‌کارت‌ها", "reports": "گزارش‌ها", "broadcasts": "ارسال همگانی", "pages": "صفحات", "files": "فایل‌ها"}


def resolve(schema: dict, root: dict) -> dict:
    if "$ref" in schema:
        ref = schema["$ref"]
        if not ref.startswith("#/components/schemas/"):
            raise BotError("ارجاع قرارداد پشتیبانی نمی‌شود.")
        return resolve(root["components"]["schemas"][ref.rsplit("/", 1)[1]], root)
    if "anyOf" in schema:
        return {**next((resolve(s, root) for s in schema["anyOf"] if s.get("type") != "null"), {}), **{k: v for k, v in schema.items() if k != "anyOf"}}
    return schema


def operations(root):
    result = []
    for path, methods in root["paths"].items():
        for method, op in methods.items():
            if method in METHODS:
                group = path.removeprefix("/api/v1/admin/").split("/")[0]
                result.append({"path": path, "method": method.upper(), "group": group,
                               "title": op.get("summary") or op.get("operationId", path), "spec": op})
    return sorted(result, key=lambda o: (o["group"], o["path"], o["method"]))


def make_form(operation, root):
    fields = []
    for p in operation["spec"].get("parameters", []):
        # Do not ask users for Authorization or other internal headers.
        if p["in"] not in ("path", "query", "header") or p["name"].lower().startswith(("authorization", "x-bot", "cookie")):
            continue
        fields.append({"name": p["name"], "location": p["in"], "required": p.get("required", False), "schema": resolve(p.get("schema", {}), root)})
    content = operation["spec"].get("requestBody", {}).get("content", {})
    media = next((m for m in ("application/json", "multipart/form-data", "application/x-www-form-urlencoded") if m in content), None)
    if media:
        schema = resolve(content[media].get("schema", {}), root)
        if schema.get("type") == "object" and schema.get("properties"):
            for name, prop in schema["properties"].items():
                fields.append({"name": name, "location": "body", "required": name in schema.get("required", []), "schema": resolve(prop, root)})
        else:
            fields.append({"name": "body", "location": "raw_body", "required": operation["spec"]["requestBody"].get("required", True), "schema": schema})
    return {"operation": {k: v for k, v in operation.items() if k != "spec"}, "fields": fields, "index": 0, "values": {}, "media": media}


def parse_value(text: str, schema: dict):
    kind = schema.get("type", "string")
    digits = text.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789"))
    try:
        if kind == "integer":
            value = int(digits)
        elif kind == "number":
            from decimal import Decimal, InvalidOperation
            try:
                number = Decimal(digits)
                if not number.is_finite():
                    raise ValueError
            except InvalidOperation:
                raise ValueError from None
            value = digits  # Preserve monetary precision through Pydantic.
        elif kind == "boolean":
            if text.lower() not in ("true", "false", "1", "0", "بله", "خیر"):
                raise ValueError
            value = text.lower() in ("true", "1", "بله")
        elif kind in ("array", "object"):
            value = json.loads(text)
            if not isinstance(value, list if kind == "array" else dict):
                raise ValueError
        else:
            value = text
    except (ValueError, TypeError):
        raise BotError(f"مقدار معتبر از نوع {kind} بفرستید.") from None
    if "enum" in schema and value not in schema["enum"]:
        raise BotError("یکی از این مقادیر را انتخاب کنید: " + ", ".join(map(str, schema["enum"])))
    if isinstance(value, str):
        if len(value) < schema.get("minLength", 0) or len(value) > schema.get("maxLength", 30000):
            raise BotError("طول مقدار معتبر نیست.")
        if schema.get("pattern") and not re.search(schema["pattern"], value):
            raise BotError("قالب مقدار معتبر نیست: " + schema["pattern"])
    if kind in ("integer", "number"):
        from decimal import Decimal
        n = Decimal(str(value))
        if n < Decimal(str(schema.get("minimum", "-Infinity"))) or n > Decimal(str(schema.get("maximum", "Infinity"))):
            raise BotError("مقدار خارج از محدودهٔ مجاز است.")
    return value


def prompt(field):
    s = field["schema"]
    lines = [f"فیلد: {field['name']}", "اجباری" if field["required"] else "اختیاری؛ /skip برای رد کردن"]
    if s.get("description"):
        lines.append(s["description"])
    lines.append("نوع: " + s.get("type", "string"))
    if "default" in s:
        lines.append("پیش‌فرض: " + json.dumps(s["default"], ensure_ascii=False))
    if "enum" in s:
        lines.append("انتخاب‌ها: " + " / ".join(map(str, s["enum"])))
    if s.get("format") == "binary":
        lines.append("فایل را به‌صورت فایل/عکس در همین گفتگو ارسال کنید.")
    elif s.get("type") in ("object", "array"):
        lines.append("مقدار را به‌صورت JSON بفرستید. ساختار:\n" + json.dumps(s, ensure_ascii=False)[:2600])
    lines.append("/cancel لغو | /defaults رد کردن بقیهٔ موارد اختیاری")
    return "\n".join(lines)


def materialize(form):
    path = form["operation"]["path"]
    params, headers, body, uploads = {}, {}, {}, {}
    raw_body = None
    for f in form["fields"]:
        key = f["location"] + ":" + f["name"]
        if key not in form["values"]:
            continue
        value = form["values"][key]
        if f["location"] == "path":
            path = path.replace("{" + f["name"] + "}", quote(str(value), safe=""))
        elif f["location"] == "query":
            params[f["name"]] = str(value).lower() if isinstance(value, bool) else value
        elif f["location"] == "header":
            headers[f["name"]] = str(value)
        elif f["location"] == "raw_body":
            raw_body = value
        elif f["schema"].get("format") == "binary":
            uploads[f["name"]] = value
        else:
            body[f["name"]] = value
    if "{" in path:
        raise BotError("پارامتر مسیر کامل نیست.")
    return path, params, headers, raw_body if raw_body is not None else body, uploads
