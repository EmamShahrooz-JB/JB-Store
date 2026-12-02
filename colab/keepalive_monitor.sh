#!/usr/bin/env bash
# Watches the raw-code domain. Never stops anything; only restarts the local file server if it died (same port → same URL).
U=$(cat /home/user/JB-Store/colab/current_tunnel_url.txt)
B="$U/jb-store/JB-Store/refs/heads/main"
END=$(( $(date +%s) + ${1:-1740} ))
while [ "$(date +%s)" -lt "$END" ]; do
  if ! curl -s -o /dev/null -m 5 http://127.0.0.1:8765/files.txt; then
    nohup python3 /content/jb_raw_server.py /content/jb-store-src 8765 jb-store JB-Store main >>/home/user/JB-Store/colab/raw_server_restarts.log 2>&1 &
    echo "$(date '+%H:%M:%S') ⚠ local server was down → restarted"
    sleep 2
  fi
  pub=$(curl -s --retry 3 --retry-all-errors --retry-delay 2 -m 20 -o /dev/null -w "%{http_code}" "$B/.env.example")
  cf=$(pgrep -f '[c]loudflared tunnel' >/dev/null && echo up || echo DOWN)
  echo "$(date '+%H:%M:%S')  public=$pub  tunnel=$cf"
  sleep 60
done
