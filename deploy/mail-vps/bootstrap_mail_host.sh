#!/usr/bin/env bash
# Bootstrap JB-Store-Mail on a real VPS with direct SMTP egress.
#
# This is intentionally separate from the Runta-only runtime. Runta exposes
# HTTP(S) ingress but does not provide the raw TCP/25 network required by a
# direct-to-MX MTA. This script keeps Postfix/OpenDKIM/HTTP shim on the one
# JB-Store-Mail host and adds HTTPS termination for the Backend.
#
# Required environment (the token is read from a file and never printed):
#   MAIL_HTTP_TOKEN_FILE  path to the shared token file, mode 600
#   MAIL_HTTP_HOSTNAME    public HTTPS/MX hostname, e.g. mail.auth.shahroozjb.ir
#   TLS_EMAIL             certificate renewal contact; not a secret
# Optional:
#   MAIL_DOMAIN           default auth.shahroozjb.ir
#   MAIL_SELECTOR         default mail
#   MAIL_HELO             default mail.<MAIL_DOMAIN>
#   PUBLIC_IPV4           observed public IPv4; otherwise fetched from api.ipify.org
#
# Run as root from the repository checkout after DNS A/MX and PTR are ready:
#   sudo env MAIL_HTTP_TOKEN_FILE=/root/jb-mail-http.token \
#     MAIL_HTTP_HOSTNAME=mail.auth.shahroozjb.ir \
#     TLS_EMAIL=admin@example.com \
#     bash deploy/mail-vps/bootstrap_mail_host.sh

set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "must run as root" >&2; exit 1; }

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MAIL_DOMAIN="${MAIL_DOMAIN:-auth.shahroozjb.ir}"
MAIL_SELECTOR="${MAIL_SELECTOR:-mail}"
MAIL_HELO="${MAIL_HELO:-mail.${MAIL_DOMAIN}}"
MAIL_HTTP_TOKEN_FILE="${MAIL_HTTP_TOKEN_FILE:-}"
MAIL_HTTP_HOSTNAME="${MAIL_HTTP_HOSTNAME:-}"
TLS_EMAIL="${TLS_EMAIL:-}"
PUBLIC_IPV4="${PUBLIC_IPV4:-}"

[[ -n "$MAIL_HTTP_TOKEN_FILE" && -s "$MAIL_HTTP_TOKEN_FILE" ]] || {
  echo "MAIL_HTTP_TOKEN_FILE must point to a non-empty secure token file" >&2
  exit 1
}
[[ -n "$MAIL_HTTP_HOSTNAME" ]] || { echo "MAIL_HTTP_HOSTNAME is required" >&2; exit 1; }
[[ -n "$TLS_EMAIL" ]] || { echo "TLS_EMAIL is required" >&2; exit 1; }
[[ "$MAIL_HTTP_HOSTNAME" != *$'\n'* && "$MAIL_HTTP_HOSTNAME" != *$'\r'* ]] || {
  echo "MAIL_HTTP_HOSTNAME contains a newline" >&2
  exit 1
}
python3 - "$MAIL_HTTP_HOSTNAME" <<'PY'
import re
import sys
host = sys.argv[1].rstrip(".")
if len(host) > 253 or not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+", host):
    raise SystemExit("MAIL_HTTP_HOSTNAME must be a hostname")
PY

if [[ -z "$PUBLIC_IPV4" ]]; then
  PUBLIC_IPV4="$(curl --fail --silent --show-error --max-time 15 https://api.ipify.org)"
fi
python3 - "$PUBLIC_IPV4" <<'PY'
import ipaddress
import sys
try:
    ipaddress.IPv4Address(sys.argv[1])
except Exception:
    raise SystemExit("PUBLIC_IPV4 must be a valid IPv4 address")
PY

install -m 0700 "$ROOT_DIR/tools/mail_http_shim.py" /usr/local/bin/mail_http_shim.py
install -o root -g root -m 0600 "$MAIL_HTTP_TOKEN_FILE" /etc/jb-mail-http.token

export MAIL_DOMAIN MAIL_SELECTOR MAIL_HELO
export SHIM_LISTEN=127.0.0.1
export SMTP_IP="$PUBLIC_IPV4"
bash "$ROOT_DIR/tools/provision_mail_host.sh"

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq nginx certbot python3-certbot-nginx

cat >/etc/nginx/sites-available/jb-store-mail <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name ${MAIL_HTTP_HOSTNAME};

    client_max_body_size 512k;
    location / {
        proxy_pass http://127.0.0.1:8025;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX
ln -sfn /etc/nginx/sites-available/jb-store-mail /etc/nginx/sites-enabled/jb-store-mail
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx

# DNS A for MAIL_HTTP_HOSTNAME and inbound TCP/80 must already point here.
certbot --nginx --non-interactive --agree-tos --no-eff-email \
  --email "$TLS_EMAIL" --domain "$MAIL_HTTP_HOSTNAME" --redirect

systemctl restart jb-store-mail-shim.service
systemctl is-active --quiet postfix.service
systemctl is-active --quiet opendkim-mail.service
systemctl is-active --quiet jb-store-mail-shim.service
systemctl is-active --quiet nginx.service
curl --fail --silent --show-error --max-time 20 \
  -A 'jb-store-mail/1' "https://${MAIL_HTTP_HOSTNAME}/healthz" >/dev/null

printf '%s\n' "JB-Store-Mail VPS bootstrap complete"
printf '%s\n' "public_ipv4=${PUBLIC_IPV4}"
printf '%s\n' "https_endpoint=https://${MAIL_HTTP_HOSTNAME}/send"
printf '%s\n' "mta_services=active"
printf '%s\n' "token_value=not_printed"
