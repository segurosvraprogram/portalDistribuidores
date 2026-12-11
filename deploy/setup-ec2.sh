#!/usr/bin/env bash
# Prepara una EC2 Ubuntu 24.04 nueva y clona el portal desde GitHub. Ejecutar UNA vez:
#   bash setup-ec2.sh DOMINIO git@github.com:<org>/portal-distribuidores.git
#
# Repo privado: antes crea una "deploy key" (solo lectura) en la EC2:
#   ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -N ""
#   cat ~/.ssh/id_ed25519.pub   → GitHub › repo › Settings › Deploy keys › Add
set -euo pipefail
DOMINIO="${1:?Uso: bash setup-ec2.sh DOMINIO URL_REPO}"
REPO="${2:?Uso: bash setup-ec2.sh DOMINIO URL_REPO}"
APP_DIR=/opt/portal-distribuidores

sudo apt-get update
sudo apt-get install -y nginx git curl
sudo snap install --classic certbot && sudo ln -sf /snap/bin/certbot /usr/bin/certbot

# Node.js 22 LTS + PM2
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pm2

# Código desde GitHub
ssh-keyscan github.com >> ~/.ssh/known_hosts 2>/dev/null
sudo mkdir -p "$APP_DIR" && sudo chown "$USER" "$APP_DIR"
[ -d "$APP_DIR/.git" ] || git clone "$REPO" "$APP_DIR"
cd "$APP_DIR"
mkdir -p logs
npm ci --omit=dev

if [ ! -f .env ]; then
  echo "Falta $APP_DIR/.env — créalo con:  cp .env.example .env && nano .env"
  echo "y vuelve a correr este script."
  exit 1
fi
chmod 600 .env

# Nginx
sed "s/DOMINIO/$DOMINIO/g" deploy/nginx.conf | sudo tee /etc/nginx/sites-available/portal-distribuidores >/dev/null
sudo ln -sf /etc/nginx/sites-available/portal-distribuidores /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# App
pm2 start deploy/ecosystem.config.js
pm2 save
sudo env PATH="$PATH" pm2 startup systemd -u "$USER" --hp "$HOME"

echo "Listo. Cuando el DNS de $DOMINIO apunte a esta EC2, corre:"
echo "  sudo certbot --nginx -d $DOMINIO"
