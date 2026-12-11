#!/usr/bin/env bash
# Pone en la EC2 una versión exacta de main, sin cortar el servicio, y si la
# versión nueva no responde vuelve sola a la anterior.
#
# Lo corre GitHub Actions por AWS Systems Manager en cada merge a main
# (ver .github/workflows/deploy.yml). A mano, como usuario ubuntu:
#   bash /opt/portal-distribuidores/deploy/actualizar.sh          # último main
#   bash /opt/portal-distribuidores/deploy/actualizar.sh <commit> # una versión
set -euo pipefail

# git reset cambia este mismo archivo: se ejecuta una copia para no leer
# a medias un script que se está reescribiendo.
if [ -z "${PD_COPIA:-}" ]; then
  COPIA=$(mktemp)
  cp "$0" "$COPIA"
  PD_COPIA=1 exec bash "$COPIA" "$@"
fi
trap 'rm -f "$0"' EXIT

APP_DIR=/opt/portal-distribuidores
cd "$APP_DIR"

git fetch --quiet origin main
ANTERIOR=$(git rev-parse HEAD)
DESTINO=$(git rev-parse "${1:-origin/main}^{commit}")

# Solo se despliega lo que ya está en main (pasó por PR y por las pruebas)
if ! git merge-base --is-ancestor "$DESTINO" origin/main; then
  echo "ERROR: $DESTINO no está en main; no se despliega."
  exit 1
fi

instalar() {
  git reset --hard --quiet "$1" || return 1
  mkdir -p logs
  npm ci --omit=dev --no-audit --no-fund || return 1
  bash deploy/cargar-env.sh || return 1
  pm2 startOrReload deploy/ecosystem.config.js --update-env || return 1
}

responde() {
  for _ in $(seq 1 20); do
    curl -fsS http://127.0.0.1:3000/api/salud >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

echo "── Versión actual: ${ANTERIOR:0:7}  →  nueva: ${DESTINO:0:7}"
if instalar "$DESTINO" && responde; then
  pm2 save >/dev/null
  echo "── OK: el portal responde con ${DESTINO:0:7}"
  exit 0
fi

echo "── ERROR: ${DESTINO:0:7} no arrancó. Volviendo a ${ANTERIOR:0:7}…"
pm2 logs portal-distribuidores --lines 40 --nostream || true
if instalar "$ANTERIOR" && responde; then
  pm2 save >/dev/null
  echo "── Se restauró ${ANTERIOR:0:7}. El portal sigue funcionando con la versión anterior."
else
  echo "── ATENCIÓN: tampoco respondió la versión anterior. Revisa: pm2 logs portal-distribuidores"
fi
exit 1
