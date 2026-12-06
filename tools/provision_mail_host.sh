#!/usr/bin/env bash
# Provision the JB-Store-Mail sending host (Debian 13 sandbox, root).
#
# Idempotent: running it twice changes nothing the second time. It installs and
# configures Postfix + OpenDKIM, creates the DKIM key once (never overwrites an
# existing one), works around the container quirks of the Altare sandbox, and
# installs a boot script that brings the stack back after a restart.
#
# Usage:  scp tools/provision_mail_host.sh root@host:/tmp/ && ssh root@host 'bash /tmp/provision_mail_host.sh'
#
# Environment:
#   MAIL_DOMAIN   apex domain that sends mail           (default shahroozjb.ir)
#   MAIL_SELECTOR DKIM selector                          (default mail)
#   MAIL_HELO     HELO/EHLO hostname                     (default mail.<domain>)
#   SMTP_IP       public IPv4 the host sends from        (informational, printed for SPF)

set -euo pipefail

MAIL_DOMAIN="${MAIL_DOMAIN:-shahroozjb.ir}"
MAIL_SELECTOR="${MAIL_SELECTOR:-mail}"
MAIL_HELO="${MAIL_HELO:-mail.${MAIL_DOMAIN}}"
KEYDIR=/etc/dkimkeys
BOOT=/usr/local/bin/jb-store-mail-up.sh

log() { printf '\n== %s\n' "$*"; }

[[ $EUID -eq 0 ]] || { echo "must run as root" >&2; exit 1; }

# ---------------------------------------------------------------- packages
log "packages"
export DEBIAN_FRONTEND=noninteractive
echo "postfix postfix/main_mailer_type string Internet Site" | debconf-set-selections
echo "postfix postfix/mailname string ${MAIL_DOMAIN}"        | debconf-set-selections
apt-get update -qq
apt-get install -y -qq postfix opendkim opendkim-tools openssl ca-certificates

# ------------------------------------------------- Altare container quirks
# 1) The sandbox image ships without the `postdrop` system user; without it
#    postdrop and the pickup daemon fail with "public/pickup: No such file".
# 2) The container has no CAP_SYS_CHROOT, so every chrooted Postfix daemon
#    dies with "fatal: chroot(...): Operation not permitted".
# 3) There is no rsyslog, so maillog_file is used to get a log at all.
log "container quirks"
getent passwd postdrop >/dev/null || \
  useradd -r -g postdrop -d /var/spool/postfix -s /usr/sbin/nologin postdrop

postconf -F '*/*/chroot = n' >/dev/null
postconf -e "maillog_file = /var/log/mail.log"
postconf -e "compatibility_level = 3.6"
postfix set-permissions >/dev/null 2>&1 || true

# ------------------------------------------------------------------- DKIM
log "dkim key"
mkdir -p "$KEYDIR"
chmod 750 "$KEYDIR"
if [[ ! -f "$KEYDIR/$MAIL_SELECTOR.private" ]]; then
  ( cd "$KEYDIR" && opendkim-genkey -b 2048 -d "$MAIL_DOMAIN" -s "$MAIL_SELECTOR" -v )
fi
chown opendkim:opendkim "$KEYDIR/$MAIL_SELECTOR".* 2>/dev/null || true
chmod 600 "$KEYDIR/$MAIL_SELECTOR.private"

cat > /etc/opendkim.conf <<EOF
Syslog            yes
UMask             002
Domain            ${MAIL_DOMAIN}
Selector          ${MAIL_SELECTOR}
KeyFile           ${KEYDIR}/${MAIL_SELECTOR}.private
Socket            inet:8891@localhost
Canonicalization  relaxed/relaxed
SignatureAlgorithm rsa-sha256
Mode              sv
OversignHeaders   From
PidFile           /run/opendkim.pid
LogResults        yes
EOF

# ----------------------------------------------------------------- postfix
log "postfix"
postconf -e "myhostname = ${MAIL_HELO}"
postconf -e "mydomain = ${MAIL_DOMAIN}"
postconf -e "myorigin = ${MAIL_DOMAIN}"
postconf -e "mydestination = localhost, localhost.localdomain"
postconf -e "inet_interfaces = loopback-only"
postconf -e "smtpd_milters = inet:localhost:8891"
postconf -e "non_smtpd_milters = inet:localhost:8891"
postconf -e "milter_default_action = tempfail"
postconf -e "milter_protocol = 6"
postconf -e "smtp_tls_security_level = may"
postconf -e "smtp_tls_loglevel = 1"
postconf -e "smtputf8_enable = no"
# never an open relay: this host only accepts mail from the loopback interface
postconf -e "smtpd_relay_restrictions = permit_mynetworks, reject_unauth_destination"
postconf -e "smtpd_recipient_restrictions = permit_mynetworks, reject_unauth_destination"

# -------------------------------------------------------------- boot hook
log "boot script"
cat > "$BOOT" <<'EOS'
#!/bin/bash
# Bring the JB-Store-Mail stack up. Idempotent; safe to run any number of times.
set -u
mkdir -p /run/opendkim && chown opendkim:opendkim /run/opendkim
# restart the milter unconditionally: a running one keeps whatever Domain and
# Selector it read at start-up, which silently yields unsigned mail after a
# reconfiguration. Reject on milter failure instead of sending unsigned mail.
# pkill is absent from this image, so stop by pid file and by /proc scan, then
# wait for the socket to be released; opendkim cannot bind twice.
if [ -f /run/opendkim.pid ]; then
  kill "$(cat /run/opendkim.pid)" 2>/dev/null || true
fi
for _p in /proc/[0-9]*; do
  if [ "$(tr -d "\n" < "$_p/comm" 2>/dev/null)" = "opendkim" ]; then
    kill "${_p#/proc/}" 2>/dev/null || true
  fi
done
for _i in $(seq 1 20); do
  ( exec 3<>/dev/tcp/127.0.0.1/8891 ) 2>/dev/null || break
  sleep 0.3
done
/usr/sbin/opendkim -x /etc/opendkim.conf
if ! /usr/sbin/postfix status >/dev/null 2>&1; then
  /usr/sbin/postfix start
else
  /usr/sbin/postfix reload >/dev/null 2>&1
fi

# --- HTTP shim (loopback) + Altare quick tunnel ------------------------------
# The shop app has no route into this host, so it POSTs the rendered message to
# the shim over HTTPS; the shim calls sendmail, keeping Postfix and OpenDKIM in
# the delivery path. The quick tunnel keeps the same https address next time it
# runs on the same port, so MAIL_HTTP_URL survives a restart without changing.
_pid_of() {
  for _d in /proc/[0-9]*; do
    _c=$(cat "$_d/cmdline" 2>/dev/null | tr '\0' ' ') || continue
    case "$_c" in *"$1"*) printf '%s' "${_d#/proc/}"; return 0 ;; esac
  done
  return 1
}
if [ -f /usr/local/bin/mail_http_shim.py ] && [ -s /etc/jb-mail-http.token ]; then
  chmod 600 /etc/jb-mail-http.token
  if ! _pid_of mail_http_shim.py >/dev/null; then
    nohup python3 /usr/local/bin/mail_http_shim.py >>/var/log/mail-shim.log 2>&1 &
  fi
  for _i in $(seq 1 20); do
    ( exec 3<>/dev/tcp/127.0.0.1/8025 ) 2>/dev/null && break
    sleep 0.3
  done
  if [ -x /usr/local/bin/altr ] && [ -s /root/.altare-token ] && ! _pid_of "altr tunnel 8025" >/dev/null; then
    chmod 600 /root/.altare-token
    ALTARE_TOKEN=$(tr -d '\n' < /root/.altare-token) \
      nohup /usr/local/bin/altr tunnel 8025 >>/tmp/tunnel.log 2>&1 &
  fi
fi
EOS
chmod 755 "$BOOT"
"$BOOT" >/dev/null 2>&1
sleep 2

# --------------------------------------------------------------- report
log "state"
/usr/sbin/postfix status 2>&1 | tail -1
( exec 3<>/dev/tcp/127.0.0.1/8891 ) 2>/dev/null && echo "opendkim milter: up" || echo "opendkim milter: DOWN"

P=$(perl -0777 -pe 's/[\s"]//g' "$KEYDIR/$MAIL_SELECTOR.txt" | perl -ne 'print $1 if /p=([A-Za-z0-9+\/=]+)/')
echo "$P" > /root/dkim.p.txt
chmod 600 /root/dkim.p.txt

cat <<EOF

--------------------------------------------------------------------
DNS records to publish for ${MAIL_DOMAIN}
--------------------------------------------------------------------
TXT  ${MAIL_SELECTOR}._domainkey.${MAIL_DOMAIN}
     v=DKIM1; h=sha256; k=rsa; p=${P:0:24}...   (full value: /root/dkim.p.txt)

TXT  ${MAIL_DOMAIN}
     v=spf1 ip4:${SMTP_IP:-<sending-ip>} ~all

TXT  _dmarc.${MAIL_DOMAIN}
     v=DMARC1; p=none; rua=mailto:dmarc@${MAIL_DOMAIN}; adkim=r; aspf=r; fo=1
--------------------------------------------------------------------
Publish them with:  python3 tools/cf_mail_dns.py apply --zone ${MAIL_DOMAIN} \\
  --spf-ip4 ${SMTP_IP:-<sending-ip>} \\
  --dkim-selector ${MAIL_SELECTOR} --dkim-value "v=DKIM1; h=sha256; k=rsa; p=\$(cat /root/dkim.p.txt)"
EOF
