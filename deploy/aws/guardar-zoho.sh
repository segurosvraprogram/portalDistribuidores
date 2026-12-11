#!/usr/bin/env bash
# Canjea el código de Zoho por el refresh token y guarda las 3 llaves de Zoho
# cifradas en Parameter Store. También crea SESSION_SECRET si no existe.
#
# Córrelo en AWS CloudShell (ícono >_ arriba en la consola de AWS, región Ohio):
#   curl -fsSLO https://raw.githubusercontent.com/segurosvraprogram/portalDistribuidores/main/deploy/aws/guardar-zoho.sh
#   bash guardar-zoho.sh
#
# Lo que escribes no se ve en pantalla ni queda en el historial, y el token no
# pasa por tu computadora ni por ningún chat.
set -euo pipefail
RUTA=/portal-distribuidores/produccion
REGION="${AWS_REGION:-us-east-2}"
DC="${ZOHO_DC:-com}"

guardar() {  # nombre valor tipo
  aws ssm put-parameter --region "$REGION" --name "$RUTA/$1" --value "$2" --type "$3" --overwrite >/dev/null
  echo "  ✓ $RUTA/$1"
}

if ! aws ssm get-parameter --region "$REGION" --name "$RUTA/SESSION_SECRET" >/dev/null 2>&1; then
  guardar SESSION_SECRET "$(openssl rand -hex 48)" SecureString
fi

echo "Genera un código NUEVO en api-console.zoho.com (Self Client › Generate Code) y pégalo antes de 10 minutos."
read -r -p "Client ID: " CID
read -r -s -p "Client Secret: " CS; echo
read -r -s -p "Código de Zoho: " CODE; echo

RESP=$(curl -sS -X POST "https://accounts.zoho.$DC/oauth/v2/token" \
  -d grant_type=authorization_code \
  --data-urlencode "client_id=$CID" --data-urlencode "client_secret=$CS" --data-urlencode "code=$CODE")
TOKEN=$(printf '%s' "$RESP" | jq -r '.refresh_token // empty')
if [ -z "$TOKEN" ]; then
  echo "Zoho no devolvió refresh token: $(printf '%s' "$RESP" | jq -r '.error // "respuesta inesperada"')"
  echo "Si dice invalid_code: el código venció o ya se usó. Genera otro y vuelve a correr el script."
  exit 1
fi

guardar ZOHO_CLIENT_ID "$CID" String
guardar ZOHO_CLIENT_SECRET "$CS" SecureString
guardar ZOHO_REFRESH_TOKEN "$TOKEN" SecureString
unset CID CS CODE RESP TOKEN
echo "Listo. Se aplican en el próximo despliegue (o en la EC2: bash deploy/cargar-env.sh && pm2 reload portal-distribuidores --update-env)."
