#!/usr/bin/env bash
# Provision the JB-Store-Mail sending Runtime (Ubuntu/Debian, root).
#
# Idempotent: running it twice changes nothing the second time. It installs and
# configures Postfix + OpenDKIM, creates the DKIM key once (never overwrites an
# existing one), and installs a boot script that brings the stack back after a
# restart. The HTTPS ingress is configured separately by the Runtime platform.
#
# Usage: copy this script to JB-Store-Mail and run it as root.
#
# Environment:
#   MAIL_DOMAIN   exact sending domain                    (default auth.shahroozjb.ir)
#   MAIL_SELECTOR DKIM selector                           (default mail)
#   MAIL_HELO     HELO/EHLO hostname                      (default mail.<domain>)
#   SMTP_IP       public IPv4 the host sends from         (informational, SPF)

set -euo pipefail

MAIL_DOMAIN="${MAIL_DOMAIN:-auth.shahroozjb.ir}"
MAIL_SELECTOR="${MAIL_SELECTOR:-mail}"
MAIL_HELO="${MAIL_HELO:-mail.${MAIL_DOMAIN}}"
SHIM_LISTEN="${SHIM_LISTEN:-0.0.0.0}"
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

# -------------------------------------------- Runtime container quirks
# 1) The sandbox image may ship without the `postdrop` system user; without it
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
PidFile           /run/opendkim/opendkim.pid
LogResults        yes
EOF

# ----------------------------------------------------------------- postfix
log "postfix"
postconf -e "myhostname = ${MAIL_HELO}"
postconf -e "mydomain = ${MAIL_DOMAIN}"
postconf -e "myorigin = ${MAIL_DOMAIN}"
postconf -e "mydestination = localhost, localhost.localdomain"
# Port 25 must be reachable by recipient MX servers for direct-to-MX delivery.
postconf -e "inet_interfaces = all"
postconf -e "inet_protocols = ipv4"
# The hosting network may block direct-to-MX egress on port 25; a later
# provider-specific relay is an explicit deployment choice, never Gmail.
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
# Bring the JB-Store-Mail stack up through systemd; safe to run repeatedly.
set -u
mkdir -p /run/opendkim && chown opendkim:opendkim /run/opendkim

cat >/etc/systemd/system/opendkim-mail.service <<'UNIT'
[Unit]
Description=JB-Store OpenDKIM milter
After=network.target

[Service]
Type=simple
User=opendkim
Group=opendkim
RuntimeDirectory=opendkim
RuntimeDirectoryMode=0750
ExecStart=/usr/sbin/opendkim -x /etc/opendkim.conf -f -P /run/opendkim/opendkim.pid
Restart=always
RestartSec=2
UMask=0077
StandardOutput=append:/var/log/opendkim.log
StandardError=append:/var/log/opendkim.log

[Install]
WantedBy=multi-user.target
UNIT

cat >/etc/systemd/system/jb-store-mail-shim.service <<UNIT
[Unit]
Description=JB-Store Mail HTTP shim
After=network-online.target postfix.service opendkim-mail.service
Wants=network-online.target

[Service]
Type=simple
User=root
Group=root
WorkingDirectory=/usr/local/bin
Environment=SHIM_LISTEN=__JB_SHIM_LISTEN__
Environment=SHIM_PORT=8025
Environment=SHIM_FROM_ADDR=no-reply@auth.shahroozjb.ir
Environment=SHIM_SENDER_DOMAIN=auth.shahroozjb.ir
Environment=SHIM_TOKEN_FILE=/etc/jb-mail-http.token
Environment=SHIM_SENDMAIL=/usr/sbin/sendmail
ExecStartPre=/usr/bin/test -s /etc/jb-mail-http.token
ExecStart=/usr/bin/python3 /usr/local/bin/mail_http_shim.py
Restart=always
RestartSec=2
UMask=0077
StandardOutput=append:/var/log/mail-shim.log
StandardError=append:/var/log/mail-shim.log

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl disable --now opendkim.service >/dev/null 2>&1 || true
systemctl enable --now postfix.service >/dev/null 2>&1 || /usr/sbin/postfix start
systemctl enable --now opendkim-mail.service
systemctl enable --now jb-store-mail-shim.service
systemctl reload postfix >/dev/null 2>&1 || true
EOS
# Bake the selected bind address into the generated boot helper without
# expanding the rest of its shell variables during provisioning.
sed -i "s|__JB_SHIM_LISTEN__|${SHIM_LISTEN}|g" "$BOOT"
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
