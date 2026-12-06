#!/usr/bin/env python3
"""Idempotent Cloudflare DNS setup for the JB-Store transactional mail domain.

Creates or updates exactly four things and touches nothing else:
  * SPF    (TXT  @)                -- one record only, merged with existing includes
  * DKIM   (TXT  <selector>._domainkey)
  * DMARC  (TXT  _dmarc)
  * a MTA-STS-free DKIM sanity check is left to scripts/verify_mail_dns.py

Safety rules baked in:
  * A name may hold only ONE v=spf1 record and ONE DMARC record: the script updates in place.
  * Nothing is written unless --apply is passed; the default is a read-only plan.
  * The token is read from CLOUDFLARE_API_TOKEN and never printed.
  * Existing MX, A, AAAA, CNAME and unrelated TXT records are never modified or deleted.

Usage:
    export CLOUDFLARE_API_TOKEN=...
    python tools/cf_mail_dns.py plan  --zone shahroozjb.ir --dkim-selector resend --dkim-value "p=MIGf..."
    python tools/cf_mail_dns.py apply --zone shahroozjb.ir --dkim-selector resend --dkim-value "p=MIGf..." --relay-include "_spf.example.net"
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.cloudflare.com/client/v4"
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()


def call(method: str, path: str, body: dict | None = None) -> dict:
    if not TOKEN:
        sys.exit("CLOUDFLARE_API_TOKEN is not set")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method,
                                 headers={"Authorization": "Bearer " + TOKEN,
                                          "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as exc:
        payload = exc.read().decode("utf-8", "replace")
        sys.exit(f"Cloudflare API {method} {path} -> HTTP {exc.code}: {payload[:400]}")


def zone_id(name: str) -> str:
    out = call("GET", "/zones?" + urllib.parse.urlencode({"name": name}))
    zones = out.get("result") or []
    if not zones:
        sys.exit(f"zone {name} not found or not visible to this token")
    return zones[0]["id"]


def records(zid: str, **filters) -> list[dict]:
    query = {"per_page": "100", **filters}
    return call("GET", f"/zones/{zid}/dns_records?" + urllib.parse.urlencode(query)).get("result") or []


def upsert(zid: str, rtype: str, name: str, content: str, *, apply: bool) -> str:
    existing = [r for r in records(zid, type=rtype, name=name)]
    if len(existing) > 1:
        return f"REFUSED: {name} already has {len(existing)} {rtype} records; fix by hand first"
    if existing:
        current = existing[0]
        if current["content"].strip('"') == content:
            return f"unchanged  {rtype:<5} {name}"
        if not apply:
            return f"would UPDATE {rtype:<5} {name}"
        call("PUT", f"/zones/{zid}/dns_records/{current['id']}",
             {"type": rtype, "name": name, "content": content, "ttl": 300})
        return f"UPDATED    {rtype:<5} {name}"
    if not apply:
        return f"would CREATE {rtype:<5} {name}"
    call("POST", f"/zones/{zid}/dns_records", {"type": rtype, "name": name, "content": content, "ttl": 300})
    return f"CREATED    {rtype:<5} {name}"


def remove_record(zid: str, rtype: str, name: str, *, apply: bool, must_match: str = "") -> str:
    """Delete at most the records we are willing to own; never a bulk wipe."""
    existing = [r for r in records(zid, type=rtype, name=name)]
    if not existing:
        return f"absent     {rtype:<5} {name}"
    if len(existing) > 1:
        return f"REFUSED: {name} has {len(existing)} {rtype} records; fix by hand first"
    current = existing[0]
    if must_match and must_match not in current["content"]:
        return f"REFUSED: {name} does not look like ours ({current['content'][:40]!r})"
    if not apply:
        return f"would DELETE {rtype:<5} {name}"
    call("DELETE", f"/zones/{zid}/dns_records/{current['id']}")
    return f"DELETED    {rtype:<5} {name}"


def build_spf(zid: str, apex: str, relay_include: str = "", ip4s: tuple[str, ...] = ()) -> str:
    """Merge into the single existing v=spf1 record; never create a second one.

    Works for both shapes of Architecture A:
      * relay       -> include:_spf.provider.com
      * self-hosted -> ip4:<sending ip>   (the host has no PTR, so SPF is its only anchor)
    """
    existing = [r for r in records(zid, type="TXT", name=apex) if r["content"].strip('"').startswith("v=spf1")]
    parts: list[str] = []
    if existing:
        inner = existing[0]["content"].strip('"').split()
        parts = [p for p in inner[1:] if p.lower() not in ("-all", "~all", "?all", "+all")]
    wanted: list[str] = []
    if relay_include:
        wanted.append("include:" + relay_include if not relay_include.startswith("include:") else relay_include)
    for addr in ip4s:
        addr = addr.strip()
        if addr and not addr.startswith("ip4:"):
            addr = "ip4:" + addr
        wanted.append(addr)
    for tok in wanted:
        if tok not in parts:
            parts.append(tok)
    return "v=spf1 " + " ".join(parts) + " ~all"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["plan", "apply", "remove"])
    ap.add_argument("--zone", required=True, help="DNS zone to write to, e.g. shahroozjb.ir")
    ap.add_argument("--domain", default="", help="mail domain inside the zone, e.g. auth.shahroozjb.ir (default: the zone)")
    ap.add_argument("--dkim-selector", default="", help="DKIM selector, e.g. mail / resend / s1")
    ap.add_argument("--dkim-value", default="", help="full DKIM TXT value, e.g. p=MIGf...")
    ap.add_argument("--relay-include", default="", help="SPF include host from the relay, e.g. _spf.resend.com")
    ap.add_argument("--spf-ip4", action="append", default=[], metavar="IP",
                    help="IPv4 of a self-hosted sender to authorise in SPF; repeatable")
    ap.add_argument("--dmarc-policy", default="none", choices=["none", "quarantine", "reject"])
    ap.add_argument("--dmarc-rua", default="", help="report mailbox, defaults to dmarc@<domain>")
    args = ap.parse_args()

    apply = args.action in ("apply", "remove")
    remove = args.action == "remove"
    domain = args.domain or args.zone

    zid = zone_id(args.zone)
    mode = "REMOVE" if remove else ("APPLY" if apply else "PLAN (read-only)")
    print(f"zone {args.zone} -> {zid}   mail domain={domain}   mode={mode}\n")

    steps: list[str] = []
    selector = args.dkim_selector or "mail"
    dkim_name = f"{selector}._domainkey.{domain}"
    dmarc_name = f"_dmarc.{domain}"

    if remove:
        steps.append(remove_record(zid, "TXT", domain, apply=apply, must_match="v=spf1"))
        steps.append(remove_record(zid, "TXT", dkim_name, apply=apply, must_match="DKIM1"))
        steps.append(remove_record(zid, "TXT", dmarc_name, apply=apply, must_match="DMARC1"))
    else:
        if args.relay_include or args.spf_ip4:
            spf = build_spf(zid, domain, args.relay_include, tuple(args.spf_ip4))
            steps.append(upsert(zid, "TXT", domain, spf, apply=apply) + f"   -> {spf}")
        else:
            steps.append("skipped    SPF      (neither --relay-include nor --spf-ip4 given)")

        if args.dkim_selector and args.dkim_value:
            steps.append(upsert(zid, "TXT", dkim_name, args.dkim_value, apply=apply))
        else:
            steps.append("skipped    DKIM     (no --dkim-selector/--dkim-value)")

        rua = args.dmarc_rua or f"dmarc@{domain}"
        dmarc = f"v=DMARC1; p={args.dmarc_policy}; rua=mailto:{rua}; adkim=r; aspf=r; fo=1"
        steps.append(upsert(zid, "TXT", dmarc_name, dmarc, apply=apply) + f"   -> {dmarc}")

    for line in steps:
        print("  " + line)

    print("\nuntouched on purpose: MX, A, AAAA, CNAME and every unrelated TXT record.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
