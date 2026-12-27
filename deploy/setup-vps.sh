#!/usr/bin/env bash
# SP CONNECT - Ubuntu 22.04 / 24.04 VPS / Oracle Cloud Always Free Setup Script
# Usage:
#   sudo bash deploy/setup-vps.sh your-domain-or-ip.sslip.io
#
# This installs:
#   - Node.js 22 LTS (NodeSource)
#   - Caddy (automatic free Let's Encrypt HTTPS)
#   - UFW firewall (SSH, HTTP 80, HTTPS 443 only; port 4000 stays internal)
#   - Dedicated non-root `spconnect` service user
#   - systemd unit to keep SP CONNECT running 24/7 with zero cold starts

set -euo pipefail

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  echo "Usage: sudo bash deploy/setup-vps.sh <your-domain-or-vps-ip.sslip.io>"
  exit 1
fi

APP_DIR="/opt/sp-connect"

echo "[1/6] Installing base packages..."
apt-get update -y
apt-get install -y curl git ca-certificates gnupg ufw debian-keyring debian-archive-keyring apt-transport-https

echo "[2/6] Installing Node.js 22 LTS..."
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "[3/6] Installing Caddy (automatic HTTPS)..."
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

echo "[4/6] Creating dedicated app user and directory..."
if ! id spconnect >/dev/null 2>&1; then
  useradd --system --create-home --shell /bin/bash spconnect
fi
mkdir -p "$APP_DIR"
# If run from a cloned repo outside /opt/sp-connect, copy files into /opt/sp-connect
CURRENT_DIR="$(pwd)"
if [ "$CURRENT_DIR" != "$APP_DIR" ]; then
  cp -a "$CURRENT_DIR"/. "$APP_DIR"/
fi
chown -R spconnect:spconnect "$APP_DIR"

echo "[5/6] Configuring Caddy and firewall (SSH + 80 + 443 only)..."
sed "s/api.your-domain.com/${DOMAIN}/g" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile
cp "$APP_DIR/deploy/sp-connect.service" /etc/systemd/system/sp-connect.service

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "[6/6] Next manual steps:"
echo "  1. Create $APP_DIR/.env (copy from .env.example) with strong secrets:"
echo "       NODE_ENV=production"
echo "       REQUIRE_HTTPS=true"
echo "       TRUST_PROXY=1"
echo "       APP_URL=https://${DOMAIN}"
echo "       PUBLIC_API_URL=https://${DOMAIN}"
echo "       ALLOWED_ORIGINS=https://${DOMAIN},https://deocallweb.netlify.app"
echo "       (plus LIVEKIT_URL, LIVEKIT_HTTP_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD, SESSION_SECRET, CAPTCHA_HMAC_SECRET)"
echo "  2. Install dependencies & build:"
echo "       sudo -u spconnect bash -c 'cd $APP_DIR && npm ci && npm run build && npm run db:migrate && npm run db:seed-admin'"
echo "  3. Start services:"
echo "       sudo systemctl daemon-reload"
echo "       sudo systemctl enable --now sp-connect"
echo "       sudo systemctl reload caddy"
echo "  4. Verify: curl https://${DOMAIN}/api/health"
echo ""
echo "Note: On Oracle Cloud, also open TCP 80 and 443 in VCN -> Security Lists (Ingress Rules)."
