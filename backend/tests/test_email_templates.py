"""Guard rails for the transactional mail templates.

These are pure functions, so the rules that the redesign promised — one action per
message, no navigation chrome, no external fetches, RTL-safe interpolation — are
asserted directly on the generated HTML/text instead of being eyeballed.
"""
from __future__ import annotations

import re

import pytest

from app.core.config import settings
from app.services import email_templates as tpl
from app.services.email_templates import notice, safe_link, verification

TOKEN = "K" * 43
LINK = "/verify-email#token=" + TOKEN


@pytest.fixture(autouse=True)
def site(monkeypatch):
    monkeypatch.setattr(settings, "SITE_URL", "https://shop.example.com")
    monkeypatch.setattr(settings, "APP_ENV", "production")
    return "https://shop.example.com"


def anchors(html: str) -> list[str]:
    return re.findall(r'<a [^>]*href="([^"]+)"', html)


# --------------------------------------------------------------------- links
@pytest.mark.parametrize("bad", [None, "", "verify-email", "//evil.example.com/x",
                                 "https://evil.example.com/x", "/x\r\nSet-Cookie: a=b",
                                 "/x\\y"])
def test_safe_link_refuses_anything_that_is_not_a_same_site_path(bad):
    assert safe_link(bad) is None


def test_safe_link_requires_https_in_production(site, monkeypatch):
    assert safe_link("/help") == "https://shop.example.com/help"
    monkeypatch.setattr(settings, "SITE_URL", "http://shop.example.com")
    assert safe_link("/help") is None


def test_safe_link_allows_http_outside_production(monkeypatch):
    monkeypatch.setattr(settings, "SITE_URL", "http://localhost:3000")
    monkeypatch.setattr(settings, "APP_ENV", "development")
    assert safe_link("/help") == "http://localhost:3000/help"


# -------------------------------------------------------------- verification
def test_verification_has_exactly_one_call_to_action(site):
    text, html = verification("482915", link=LINK, expires_minutes=30)
    cta = [a for a in anchors(html) if a.endswith(TOKEN)]
    assert cta == ["https://shop.example.com" + LINK]
    # The only other anchor is the quiet support line in the footer.
    assert anchors(html) == cta + ["https://shop.example.com/help"]
    assert html.count("تأیید ایمیل من") == 2  # VML roundrect + the real <a>, same button


def test_verification_has_no_navigation_or_remote_assets(site):
    _, html = verification("482915", link=LINK, expires_minutes=30)
    assert "<img" not in html and "<script" not in html and "@import" not in html
    assert "src=" not in html and "url(http" not in html
    # No remote fetch of any kind: the only non-https URL is the XHTML namespace.
    assert "http://" not in html.replace('xmlns="http://www.w3.org/1999/xhtml"', "")
    for word in ("داشبورد", "پنل کاربری", "بازگشت به فروشگاه", "پرفروش"):
        assert word not in html


def test_verification_keeps_the_code_ascii_and_cell_by_cell(site):
    text, html = verification("482915", expires_minutes=30)
    assert text.count("482915") == 1
    cells = re.findall(r'class="codecell"[^>]*>(\d)<', html)
    assert cells == list("482915")


def test_verification_interpolates_safely(site):
    _, html = verification("482915", link=LINK, expires_minutes=30,
                           email='<script>alert(1)</script>a@b.co')
    assert "<script>alert" not in html
    assert "&lt;script&gt;alert(1)&lt;/script&gt;a@b.co" in html
    # The address must not drag the Persian sentence into LTR rendering.
    assert 'unicode-bidi:isolate' in html and 'dir="ltr"' in html


def test_verification_text_version_matches_the_html(site):
    text, _ = verification("482915", link=LINK, expires_minutes=30)
    assert "https://shop.example.com" + LINK in text
    assert "۳۰ دقیقه" in text and "30 دقیقه" not in text
    assert "<" not in text  # plain text stays plain


def test_verification_without_a_usable_site_url_never_promises_a_button(monkeypatch):
    monkeypatch.setattr(settings, "SITE_URL", "http://shop.example.com")
    monkeypatch.setattr(settings, "APP_ENV", "production")
    text, html = verification("482915", link=LINK, expires_minutes=30)
    assert anchors(html) == []  # not even the footer link can be built
    assert "دکمه" not in text and "دکمهٔ زیر را بزنید" not in html
    assert "482915" in text and "482915" in html


# -------------------------------------------------------------------- notice
def test_notice_has_no_button(site):
    _, html = notice("سفارش شما ثبت شد", "سفارش ۱۰۲۳ ثبت شد.", link="/account/orders", event="order_paid")
    assert "linear-gradient(135deg" not in html.replace("170deg", "")  # no filled CTA
    assert "padding:17px 44px" not in html
    assert anchors(html) == ["https://shop.example.com/account/orders",
                             "https://shop.example.com/help"]


def test_notice_escapes_body_html(site):
    _, html = notice("عنوان", "سلام <b>دنیا</b>", link=None)
    assert "&lt;b&gt;دنیا&lt;/b&gt;" in html
    assert "دنیا</b>" not in html.split("<footer")[0].replace("&lt;", "")


def test_link_label_is_event_aware():
    assert tpl.link_label("order_status") == "مشاهدهٔ سفارش"
    assert tpl.link_label("unknown_event") == "ادامه در جی‌بی استور"
