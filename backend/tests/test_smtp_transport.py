"""SMTP transport (provider-neutral) is mocked; DB/Redis/API are real isolated test instances.
Not a live-send claim: a real relay/MTA round-trip is verified out of band by tools/verify_smtp_transport.py."""
import asyncio
import json
import smtplib
import ssl
import uuid
from email import policy
from email.parser import BytesParser

import pytest
from pydantic import SecretStr
from sqlalchemy import select

from app.core.config import settings
from app.core.crypto import decrypt
from app.core.database import SessionLocal
from app.models import EmailDeliveryReceipt, EmailVerification, Notification, User
from app.services import email_delivery as delivery, email_verification as ev, notifications
from app.services.email_templates import render
from tests.conftest import make_user


@pytest.fixture
def smtp(monkeypatch):
    sender = 'sender+' + uuid.uuid4().hex + '@example.com'
    for key, value in dict(MAIL_TRANSPORT='smtp', MAIL_SENDER_DOMAIN='example.com',
                           SMTP_HOST='mail.example.com', SMTP_PORT=587, SMTP_SECURE=False,
                           SMTP_STARTTLS=True, SMTP_USER=sender, SMTP_FROM='JB Store <' + sender + '>',
                           SMTP_FROM_DOMAINS='example.com',
                           SMTP_PASS=SecretStr('test-only-password'), SITE_URL='https://shop.example.com').items():
        monkeypatch.setattr(settings, key, value)

    class SMTP:
        fail = None
        tls = True
        calls = []
        wire = None
        def __init__(self, host, port, timeout):
            self.calls.append(('connect', host, port))
            self.check('connect')
        def check(self, phase):
            if self.fail and self.fail[0] == phase:
                raise self.fail[1]
        def ehlo(self):
            self.calls.append(('ehlo',))
        def has_extn(self, name):
            return self.tls
        def starttls(self, context):
            assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname
            self.calls.append(('tls',))
            self.check('tls')
        def login(self, user, password):
            self.calls.append(('login', user))
            self.check('login')
        def mail(self, sender):
            return 250, b'ok'
        def rcpt(self, recipient):
            self.check('rcpt')
            return 250, b'ok'
        def data(self, wire):
            type(self).wire = wire
            self.calls.append(('data',))
            self.check('data')
            return 250, b'accepted'
        def quit(self):
            self.check('quit')
        def close(self):
            pass
    monkeypatch.setattr(delivery.smtplib, 'SMTP', SMTP)
    return SMTP


async def test_tls_before_login_and_multipart_utf8(smtp):
    assert await delivery.check_connection() == 'smtp_authenticated'
    text, html = render('خوش آمدید', '<unsafe> متن', link='/account')
    await delivery.send('recipient@example.com', 'خوش آمدید', text, html)
    phases = [c[0] for c in smtp.calls]
    assert phases.index('tls') < phases.index('login')
    message = BytesParser(policy=policy.default).parsebytes(smtp.wire)
    assert message.get_body(preferencelist=('plain',)) is not None
    assert '&lt;unsafe&gt;' in message.get_body(preferencelist=('html',)).get_content()
    assert message['Subject'] == 'خوش آمدید'
    assert 'test-only-password' not in smtp.wire.decode()


async def test_no_starttls_no_credentials(smtp):
    smtp.tls = False
    with pytest.raises(delivery.EmailDeliveryError, match='smtp_starttls_unavailable'):
        await delivery.check_connection()
    assert 'login' not in [c[0] for c in smtp.calls]


@pytest.mark.parametrize('phase,error,code,retry,uncertain', [
    ('connect', TimeoutError('private'), 'smtp_connection', True, False),
    ('login', smtplib.SMTPAuthenticationError(535, b'secret account'), 'smtp_authentication', False, False),
    ('login', smtplib.SMTPAuthenticationError(454, b'temporary private'), 'smtp_authentication', True, False),
    ('data', smtplib.SMTPDataError(550, b'private'), 'smtp_rejected', False, False),
    ('data', smtplib.SMTPDataError(452, b'private'), 'smtp_temporary', True, False),
    ('data', smtplib.SMTPDataError(550, b'daily sending limit private'), 'smtp_quota', True, False),
    ('data', smtplib.SMTPServerDisconnected('private'), 'smtp_delivery_uncertain', False, True),
    ('tls', ssl.SSLCertVerificationError('private'), 'smtp_certificate', False, False),
])
async def test_safe_errors(smtp, phase, error, code, retry, uncertain):
    smtp.fail = (phase, error)
    with pytest.raises(delivery.EmailDeliveryError) as caught:
        await delivery.send('recipient@example.com', 'subject', 'body')
    exc = caught.value
    assert (exc.code, exc.retryable, exc.uncertain) == (code, retry, uncertain)
    assert 'private' not in str(exc) and 'secret account' not in str(exc)


async def test_quit_failure_after_acceptance_not_retried(smtp):
    smtp.fail = ('quit', smtplib.SMTPServerDisconnected('gone'))
    assert await delivery.send('recipient@example.com', 'subject', 'body')


async def test_receipt_prevents_retry_after_business_rollback_and_concurrency(smtp):
    key = 'test:' + uuid.uuid4().hex
    async def send():
        try:
            return await delivery.send('recipient@example.com', 'subject', 'body', delivery_key=key)
        except delivery.EmailDeliveryError as exc:
            assert exc.uncertain
    results = await asyncio.gather(send(), send())
    assert any(results)
    again = await delivery.send('recipient@example.com', 'subject', 'body', delivery_key=key)
    assert again in results
    assert len([c for c in smtp.calls if c[0] == 'data']) == 1
    with pytest.raises(delivery.EmailDeliveryError, match='key_conflict'):
        await delivery.send('other@example.com', 'subject', 'body', delivery_key=key)


async def test_uncertainty_blocks_automatic_resend(smtp):
    key = 'test:' + uuid.uuid4().hex
    smtp.fail = ('data', TimeoutError('possibly accepted'))
    for _ in range(2):
        with pytest.raises(delivery.EmailDeliveryError) as error:
            await delivery.send('recipient@example.com', 'subject', 'body', delivery_key=key)
        assert error.value.uncertain
    assert len([c for c in smtp.calls if c[0] == 'data']) == 1


async def test_persisted_backoff(smtp):
    key = 'test:' + uuid.uuid4().hex
    smtp.fail = ('data', smtplib.SMTPDataError(451, b'temporary'))
    with pytest.raises(delivery.EmailDeliveryError):
        await delivery.send('recipient@example.com', 'subject', 'body', delivery_key=key)
    with pytest.raises(delivery.EmailDeliveryError, match='smtp_backoff'):
        await delivery.send('recipient@example.com', 'subject', 'body', delivery_key=key)
    assert len([c for c in smtp.calls if c[0] == 'data']) == 1


async def proof_for(user):
    async with SessionLocal() as db:
        await ev.set_email(db, user.id, uuid.uuid4().hex + '@example.com')
        await ev.request_verification(db, user.id, '127.0.0.1')
        await db.commit()
        row = (await db.execute(select(EmailVerification).where(EmailVerification.user_id == user.id))).scalar_one()
        return row, json.loads(decrypt(row.delivery_token_enc))


async def test_email_otp_roundtrip_single_use_and_welcome(client, smtp):
    user, headers = await make_user()
    row, material = await proof_for(user)
    assert len(material['code']) == 6 and material['code'].isdigit()
    assert material['code'] != row.code_hash and material['code'] not in row.delivery_token_enc
    # Authenticated API (including real CSRF), not a new authentication bypass.
    result = await client.post('/api/v1/auth/email/confirm-code', headers=headers, json={'code': material['code']})
    assert result.status_code == 200
    assert 'set-cookie' not in result.headers
    assert (await client.post('/api/v1/auth/email/confirm-code', headers=headers, json={'code': material['code']})).status_code == 422
    assert (await client.post('/api/v1/auth/email/confirm', json={'token': material['token']})).status_code == 422
    async with SessionLocal() as db:
        welcome = (await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.event == 'welcome'))).scalars().all()
        assert len(welcome) == 1 and welcome[0].channel == 'email'


async def test_otp_failed_attempts_persist_and_lock_link(client, smtp):
    user, headers = await make_user()
    row, material = await proof_for(user)
    wrong = '000000' if material['code'] != '000000' else '999999'
    for _ in range(5):
        assert (await client.post('/api/v1/auth/email/confirm-code', headers=headers, json={'code': wrong})).status_code == 422
    assert (await client.post('/api/v1/auth/email/confirm-code', headers=headers, json={'code': material['code']})).status_code == 422
    assert (await client.post('/api/v1/auth/email/confirm', json={'token': material['token']})).status_code == 422
    async with SessionLocal() as db:
        proof = await db.get(EmailVerification, row.id)
        assert proof.code_attempts == 5 and proof.status == 'locked' and proof.delivery_token_enc is None


async def test_header_injection_rejected(smtp):
    for recipient, subject in [('a@example.com\r\nBcc: evil@example.com', 'subject'), ('a@example.com', 'subject\r\nBcc: evil@example.com')]:
        with pytest.raises(delivery.EmailDeliveryError):
            await delivery.send(recipient, subject, 'body')
    assert not smtp.calls


def test_link_safety_and_escaped_html():
    text, html = render('<script>', '<img src=x>', link='https://evil.example')
    assert '&lt;script&gt;' in html and '<img' not in html and 'evil.example' not in text
    assert 'dir="rtl"' in html and 'role="presentation"' in html


async def test_quotas_even_when_general_limits_disabled(smtp, monkeypatch):
    monkeypatch.setattr(settings, 'RATE_LIMIT_ENABLED', False)
    monkeypatch.setattr(settings, 'SMTP_HOURLY_LIMIT', 1)
    await delivery.send('recipient@example.com', 'first', 'body')
    with pytest.raises(delivery.EmailDeliveryError, match='smtp_local_quota'):
        await delivery.send('recipient@example.com', 'second', 'body')
    assert len([c for c in smtp.calls if c[0] == 'data']) == 1


async def test_quota_blocks_other_messages_on_same_account(smtp):
    smtp.fail = ('data', smtplib.SMTPDataError(550, b'daily sending limit'))
    with pytest.raises(delivery.EmailDeliveryError, match='smtp_quota'):
        await delivery.send('recipient@example.com', 'first', 'body')
    smtp.fail = None
    with pytest.raises(delivery.EmailDeliveryError, match='smtp_local_quota'):
        await delivery.send('recipient@example.com', 'second', 'body')
    assert len([c for c in smtp.calls if c[0] == 'data']) == 1


async def test_purchase_invoice_and_admin_notice_reuse_existing_queue(client, smtp):
    from tests.conftest import make_product, idem, run_jobs
    from app.services.common import utcnow
    buyer, headers = await make_user(balance=500000)
    admin, _ = await make_user(roles=('orders_manager',))
    async with SessionLocal() as db:
        for uid in (buyer.id, admin.id):
            user = await db.get(User, uid)
            user.email = uuid.uuid4().hex + '@example.com'
            user.email_verified_at = utcnow()
        await db.commit()
    product = await make_product(title='Safe product', fixed_price=100000, stock=5)
    assert (await client.post('/api/v1/cart/items', headers=headers, json={'product_id': product.id, 'quantity': 2})).status_code == 200
    checkout = await client.post('/api/v1/orders', headers={**headers, **idem()}, json={'customer_note': 'PRIVATE_CUSTOMER_NOTE'})
    number = checkout.json()['data']['number']
    assert (await client.post(f'/api/v1/orders/{number}/pay', headers=headers, json={'method': 'wallet'})).status_code == 200
    await run_jobs()
    async with SessionLocal() as db:
        rows = (await db.execute(select(Notification).where(Notification.user_id == buyer.id, Notification.channel == 'email'))).scalars().all()
        events = {n.event: n for n in rows}
        assert {'payment_success', 'purchase_invoice', 'order_processing'} <= events.keys()
        invoice = events['purchase_invoice']
        assert number in invoice.body and 'Safe product' in invoice.body and 'PRIVATE_CUSTOMER_NOTE' not in invoice.body
        staff = (await db.execute(select(Notification).where(Notification.user_id == admin.id, Notification.channel == 'email', Notification.event == 'admin_manual_order'))).scalars().all()
        assert len(staff) == 1


async def test_new_login_shared_session_hook(smtp):
    from app.services import auth
    from app.services.common import utcnow
    user, _ = await make_user()
    async with SessionLocal() as db:
        user = await db.get(User, user.id)
        user.email, user.email_verified_at = 'verified@example.com', utcnow()
        for kind in ('web', 'bot'):
            await auth.create_session(db, user, kind=kind)
        await db.commit()
        rows = (await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.channel == 'email', Notification.event == 'new_login'))).scalars().all()
        assert len(rows) == 2


# ------------------------------------------------------------------ provider-neutral configuration
# These are pure configuration checks (no DB/Redis), so they also run in environments
# where only the SMTP layer is exercised.

@pytest.fixture
def neutral(monkeypatch):
    for key, value in dict(MAIL_TRANSPORT='smtp', MAIL_SENDER_DOMAIN='shop.example.com',
                           SMTP_HOST='mail.example.com', SMTP_PORT=587, SMTP_SECURE=False, SMTP_STARTTLS=True,
                           SMTP_USER='relay-user@relay.example.net', SMTP_PASS=SecretStr('test-only-password'),
                           SMTP_FROM='JB Store <noreply@shop.example.com>', SMTP_FROM_DOMAINS='', SMTP_HELO_HOSTNAME='',
                           SITE_URL='https://shop.example.com').items():
        monkeypatch.setattr(settings, key, value)


def test_custom_from_domain_requires_allow_list(neutral):
    # From on a different domain than the relay account is refused unless named explicitly.
    assert 'SMTP_FROM domain must be one of SMTP_FROM_DOMAINS' in delivery.config_problems()


def test_custom_from_domain_allowed(neutral, monkeypatch):
    monkeypatch.setattr(settings, 'SMTP_FROM_DOMAINS', 'shop.example.com')
    assert delivery.config_problems() == []
    assert delivery.sender_address() == 'shop.example.com'


def test_other_domains_stay_blocked(neutral, monkeypatch):
    monkeypatch.setattr(settings, 'SMTP_FROM_DOMAINS', 'shop.example.com')
    monkeypatch.setattr(settings, 'SMTP_FROM', 'JB Store <noreply@evil.example.org>')
    assert delivery.config_problems()


def test_gmail_smtp_is_not_an_allowed_backend(neutral, monkeypatch):
    monkeypatch.setattr(settings, 'SMTP_HOST', 'smtp.gmail.com')
    monkeypatch.setattr(settings, 'SMTP_FROM_DOMAINS', 'shop.example.com')
    assert 'Gmail SMTP is not allowed; use the JB-Store-Mail Runtime' in delivery.config_problems()


@pytest.mark.parametrize('port,secure,starttls,ok', [
    (465, True, False, True),
    (465, False, True, False),      # implicit-TLS port without implicit TLS
    (587, True, True, False),       # STARTTLS port with implicit TLS
    (587, False, False, False),     # plaintext
    (2525, False, True, True),
    (25, False, True, False),       # direct-to-MX outbound is deliberately unavailable
    (1025, False, True, False),
])
def test_port_and_tls_policy(neutral, monkeypatch, port, secure, starttls, ok):
    monkeypatch.setattr(settings, 'SMTP_FROM_DOMAINS', 'shop.example.com')
    monkeypatch.setattr(settings, 'SMTP_PORT', port)
    monkeypatch.setattr(settings, 'SMTP_SECURE', secure)
    monkeypatch.setattr(settings, 'SMTP_STARTTLS', starttls)
    assert (delivery.config_problems() == []) is ok


def test_helo_hostname_validated(neutral, monkeypatch):
    monkeypatch.setattr(settings, 'SMTP_FROM_DOMAINS', 'shop.example.com')
    monkeypatch.setattr(settings, 'SMTP_HELO_HOSTNAME', 'mail.shop.example.com')
    assert delivery.config_problems() == []
    monkeypatch.setattr(settings, 'SMTP_HELO_HOSTNAME', 'not a hostname')
    assert delivery.config_problems() == ['SMTP_HELO_HOSTNAME is not a valid hostname']


async def test_implicit_tls_uses_smtp_ssl(neutral, monkeypatch):
    monkeypatch.setattr(settings, 'SMTP_FROM_DOMAINS', 'shop.example.com')
    monkeypatch.setattr(settings, 'SMTP_PORT', 465)
    monkeypatch.setattr(settings, 'SMTP_SECURE', True)
    calls = []

    class SSL:
        def __init__(self, host, port, timeout, context):
            calls.append(('ssl', host, port))
            assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname

        def ehlo(self):
            calls.append(('ehlo',))

        def has_extn(self, name):
            return True

        def login(self, user, password):
            calls.append(('login', user))

        def mail(self, sender):
            return 250, b'ok'

        def rcpt(self, recipient):
            return 250, b'ok'

        def data(self, wire):
            calls.append(('data',))
            return 250, b'accepted'

        def quit(self):
            pass

        def close(self):
            pass

    monkeypatch.setattr(delivery.smtplib, 'SMTP_SSL', SSL)
    assert await delivery.check_connection() == 'smtp_authenticated'
    assert ('ssl', 'mail.example.com', 465) in calls and ('login', 'relay-user@relay.example.net') in calls
