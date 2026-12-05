#!/usr/bin/env python3
"""Vendor a small, pinned subset of Google's official Material Symbols Rounded.
Run with Python 3.11+. No icon font, CDN dependency, SVG scripts or runtime fetch.
"""
from __future__ import annotations
import concurrent.futures
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen
from urllib.parse import quote
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
REVISION = "10ecc14790612ca8fd164e3f4ffe9c16fc50d5b7"
REPOSITORY = "https://github.com/google/material-design-icons"
RAW = f"https://raw.githubusercontent.com/google/material-design-icons/{REVISION}"
ALIASES = {
    "search": "search", "cart": "shopping_cart", "user": "person", "wallet": "account_balance_wallet",
    "box": "inventory_2", "ticket": "confirmation_number", "bell": "notifications", "star": "star",
    "gift": "redeem", "share": "share", "shield": "verified_user", "logout": "logout", "menu": "menu",
    "x": "close", "plus": "add", "minus": "remove", "trash": "delete", "check": "check",
    "chevron": "chevron_left", "chevronDown": "expand_more", "calendar": "calendar_month", "bolt": "bolt",
    "clock": "schedule", "lock": "lock", "home": "home", "grid": "grid_view", "copy": "content_copy",
    "paperclip": "attach_file", "send": "send", "link": "link", "telegram": "send", "bale": "forum",
    "chat": "chat", "info": "info", "alert": "warning", "sparkle": "auto_awesome", "truck": "local_shipping",
    "chart": "monitoring", "users": "group", "cog": "settings", "file": "description", "list": "format_list_bulleted",
    "coin": "paid", "layers": "category", "tag": "sell", "server": "dns", "download": "download",
    "refresh": "refresh", "edit": "edit", "eye": "visibility", "external": "open_in_new", "percent": "percent",
    "key": "key", "filter": "filter_list", "heart": "favorite", "compare": "compare_arrows", "history": "history",
    "fire": "local_fire_department", "map": "map", "question": "help", "thumb": "thumb_up", "badge": "workspace_premium",
    "sun": "light_mode", "moon": "dark_mode", "monitor": "desktop_windows",
    # Explicit semantics for navigation, status, account and category glyphs.
    "globe": "public", "arrowLeft": "arrow_back", "arrowRight": "arrow_forward", "image": "image",
    "dashboard": "dashboard", "orders": "receipt_long", "products": "inventory_2", "category": "category",
    "payments": "payments", "refund": "currency_exchange", "finance": "account_balance", "audit": "policy",
    "campaign": "campaign", "blog": "article", "brands": "branding_watermark", "inventory": "inventory",
    "support": "support_agent", "login": "login", "security": "security", "cookie": "cookie", "about": "info",
    "balance": "balance", "lowStock": "production_quantity_limits", "outOfStock": "remove_shopping_cart",
    "gaming": "sports_esports", "music": "headphones", "video": "subscriptions", "cloud": "cloud",
    "education": "school", "software": "apps", "mobile": "smartphone", "network": "hub", "trophy": "emoji_events",
}
FILLED = {"star", "favorite"}
VENDOR = ROOT / "frontend/vendor/material-symbols"


def get(path):
    with urlopen(RAW + "/" + path, timeout=45) as r:
        return r.read()


def fetch(item):
    name, filled = item
    filename = name + ("_fill1" if filled else "") + "_24px.svg"
    path = f"symbols/web/{name}/materialsymbolsrounded/{filename}"
    content = get(path)
    svg = ET.fromstring(content)
    allowed = {"{http://www.w3.org/2000/svg}svg", "{http://www.w3.org/2000/svg}path"}
    if any(el.tag not in allowed or any(k.lower().startswith("on") for k in el.attrib) for el in svg.iter()):
        raise ValueError(f"Unexpected SVG structure: {name}")
    paths = [p.attrib["d"] for p in svg if "d" in p.attrib]
    if not paths or len(content) > 40000:
        raise ValueError(f"Invalid symbol: {name}")
    return filename, path, content, {"viewBox": svg.attrib.get("viewBox", f"0 0 {svg.attrib['width']} {svg.attrib['height']}"), "paths": paths}


def main():
    VENDOR.mkdir(parents=True, exist_ok=True)
    (VENDOR / "svg").mkdir(exist_ok=True)
    items = [(name, False) for name in sorted(set(ALIASES.values()))] + [(name, True) for name in sorted(FILLED)]
    normal, filled, manifest = {}, {}, []
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        for filename, source, content, shape in pool.map(fetch, items):
            (VENDOR / "svg" / filename).write_bytes(content)
            key = filename.removesuffix("_24px.svg").removesuffix("_fill1")
            (filled if "_fill1_" in filename else normal)[key] = shape
            manifest.append({"file": filename, "source": source, "sha256": hashlib.sha256(content).hexdigest()})
    license_text = get("LICENSE")
    (VENDOR / "LICENSE").write_bytes(license_text)
    (VENDOR / "NOTICE").write_text(f"Material Symbols Rounded by Google\nSource: {REPOSITORY}\nPinned revision: {REVISION}\nLicense: Apache-2.0; see LICENSE.\nSVG outlines are unmodified; application rendering uses currentColor.\nTelegram/Bale labels use generic send/forum symbols, not proprietary brand logos.\n")
    public_license = ROOT / "frontend/public/licenses/material-symbols"
    public_license.mkdir(parents=True, exist_ok=True)
    (public_license / "LICENSE.txt").write_bytes(license_text)
    (public_license / "NOTICE.txt").write_bytes((VENDOR / "NOTICE").read_bytes())
    (VENDOR / "manifest.json").write_text(json.dumps({"repository": REPOSITORY, "revision": REVISION, "style": "Material Symbols Rounded, 24px, default weight 400", "aliases": ALIASES, "files": manifest}, ensure_ascii=False, indent=2) + "\n")
    output = "// Generated by tools/sync_material_symbols.py. Do not hand-edit Google paths.\n// Google Material Symbols Rounded — Apache-2.0; see frontend/vendor/material-symbols.\n"
    for name, value in (("MATERIAL_SYMBOLS", normal), ("MATERIAL_FILLED", filled), ("ICON_ALIASES", ALIASES)):
        output += f"export const {name} = " + json.dumps(value, ensure_ascii=False, indent=2) + " as const;\n"
    (ROOT / "frontend/src/lib/material-symbols.generated.ts").write_text(output)
    arrow = normal["expand_more"]
    arrow_svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + arrow["viewBox"] + '" fill="#6b6796">' + ''.join('<path d="' + d + '"/>' for d in arrow["paths"]) + '</svg>'
    css = '/* Generated official Material expand_more; Apache-2.0. */\n:root { --jb-select-chevron: url("data:image/svg+xml,' + quote(arrow_svg, safe="") + '"); }\n'
    (ROOT / "frontend/src/lib/material-symbols.generated.css").write_text(css)
    print(f"Vendored {len(items)} official SVGs; {len(ALIASES)} compatible semantic names. Revision {REVISION}.")


if __name__ == "__main__":
    main()
