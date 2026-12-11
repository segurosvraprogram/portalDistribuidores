#!/usr/bin/env bash
# Prepara una EC2 Ubuntu 24.04 nueva y clona el portal desde GitHub.
#   bash setup-ec2.sh DOMINIO URL_REPO
# Ejemplo:
#   bash setup-ec2.sh distribuidores.segurosvra.do https://github.com/segurosvraprogram/portalDistribuidores.git
#
# Se puede correr varias veces sin problema: la primera se detiene para que
# crees el .env; la segunda termina la instalación.
#
# Repo privado: usa la URL git@github.com:... y antes crea una "deploy key"
# (solo lectura) en la EC2:
#   ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -N ""
#   cat ~/.ssh/id_ed25519.pub   → GitHub › repo › Settings › Deploy keys › Add
set -euo pipefail
DOMINIO="${1:?Uso: bash setup-ec2.sh DOMINIO URL_REPO}"
REPO="${2:?Uso: bash setup-ec2.sh DOMINIO URL_REPO}"
APP_DIR=/opt/portal-distribuidores

echo "── Paquetes del sistema"
sudo apt-get update -y
sudo apt-get install -y nginx git curl
command -v certbot >/dev/null || { sudo snap install --classic certbot && sudo ln -sf /snap/bin/certbot /usr/bin/certbot; }

# Memoria de intercambio de 1 GB: en instancias pequeñas `npm ci` se puede quedar sin RAM
if ! swapon --show | grep -q .; then
  echo "── Creando swap de 1 GB"
  sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "── Node.js 22 LTS + PM2"
if ! node -v 2>/dev/null | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
command -v pm2 >/dev/null || sudo npm install -g pm2

echo "── Código desde GitHub"
mkdir -p ~/.ssh && ssh-keyscan github.com >> ~/.ssh/known_hosts 2>/dev/null
sudo mkdir -p "$APP_DIR" && sudo chown "$USER" "$APP_DIR"
[ -d "$APP_DIR/.git" ] || git clone "$REPO" "$APP_DIR"
cd "$APP_DIR"
git checkout -q main
mkdir -p logs
npm ci --omit=dev

if [ ! -f .env ]; then
  echo
  echo "Falta $APP_DIR/.env. Créalo así y vuelve a correr este script:"
  echo "  cp .env.example .env && nano .env"
  echo "Pon NODE_ENV=production y una SESSION_SECRET nueva:"
  echo "  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
  exit 1
fi
chmod 600 .env

echo "── Nginx"
sed "s/DOMINIO/$DOMINIO/g" deploy/nginx.conf | sudo tee /etc/nginx/sites-available/portal-distribuidores >/dev/null
sudo ln -sf /etc/nginx/sites-available/portal-distribuidores /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

echo "── Portal (PM2)"
pm2 startOrReload deploy/ecosystem.config.js --update-env
pm2 save
sudo env PATH="$PATH" pm2 startup systemd -u "$USER" --hp "$HOME" >/dev/null
# Que los logs no llenen el disco: rota a los 10 MB y guarda 7
pm2 describe pm2-logrotate >/dev/null 2>&1 || pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M >/dev/null
pm2 set pm2-logrotate:retain 7 >/dev/null

sleep 2
curl -fsS http://127.0.0.1:3000/api/salud && echo " ← el portal responde"

echo
echo "Listo. Cuando el DNS de $DOMINIO apunte a esta EC2, activa HTTPS con:"
echo "  sudo certbot --nginx -d $DOMINIO --redirect"
