#!/usr/bin/env bash
# Trae la última versión de GitHub y recarga el portal sin cortar el servicio.
# Lo corre GitHub Actions en cada push a main (ver .github/workflows/deploy.yml),
# o a mano en la EC2:  bash /opt/portal-distribuidores/deploy/actualizar.sh
set -euo pipefail
cd /opt/portal-distribuidores

git fetch --quiet origin main
git reset --hard origin/main      # la EC2 nunca se edita a mano: GitHub manda
npm ci --omit=dev
pm2 reload deploy/ecosystem.config.js --update-env
pm2 save

sleep 2
curl -fsS http://127.0.0.1:3000/api/salud && echo " ← portal OK"
