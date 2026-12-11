#!/usr/bin/env bash
# Arma /opt/portal-distribuidores/.env con los parámetros guardados en
# AWS Systems Manager › Parameter Store, bajo /portal-distribuidores/produccion/
#
#   /portal-distribuidores/produccion/SESSION_SECRET      (SecureString)
#   /portal-distribuidores/produccion/ZOHO_REFRESH_TOKEN  (SecureString)
#   /portal-distribuidores/produccion/ZOHO_OWNER          (String)
#   ...
# El nombre después de la última "/" es el nombre de la variable.
#
# Las llaves viven cifradas en AWS: no van en GitHub, ni en el chat, ni se
# escriben a mano en el servidor. Para cambiar una: edítala en Parameter Store
# y vuelve a desplegar (o corre este script y luego `pm2 reload portal-distribuidores --update-env`).
#
# Lo llama deploy/actualizar.sh en cada despliegue. La EC2 necesita un rol de
# IAM que pueda leer esa ruta (ver deploy/aws/ec2-leer-parametros.json).
set -euo pipefail
APP_DIR=/opt/portal-distribuidores
RUTA="${PD_PARAMETROS:-/portal-distribuidores/produccion}"

# Región de la propia EC2 (metadatos de la instancia, IMDSv2)
if [ -z "${AWS_REGION:-}" ]; then
  TOKEN=$(curl -fsS -m 3 -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60" || true)
  AWS_REGION=$(curl -fsS -m 3 -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/placement/region || echo us-east-2)
fi

PARAMS=$(aws ssm get-parameters-by-path --path "$RUTA" --recursive --with-decryption \
  --region "$AWS_REGION" --query 'Parameters[].[Name,Value]' --output json)

umask 077
cd "$APP_DIR"
PARAMS="$PARAMS" node -e '
const lista = JSON.parse(process.env.PARAMS || "[]");
if (!lista.length) {
  console.error("No hay parámetros en " + process.argv[1] + ". Créalos en AWS › Systems Manager › Parameter Store (ver README).");
  process.exit(1);
}
const lineas = ["# Generado por deploy/cargar-env.sh desde Parameter Store. No editar: se reescribe en cada despliegue."];
const vistos = new Set();
for (const [nombre, valor] of lista) {
  const k = nombre.split("/").pop();
  if (!/^[A-Z][A-Z0-9_]*$/.test(k)) { console.error("Nombre inválido, se ignora: " + k); continue; }
  vistos.add(k);
  if (!valor.includes("\x27") && !/[\r\n]/.test(valor)) lineas.push(k + "=\x27" + valor + "\x27");
  else if (!valor.includes("\"")) lineas.push(k + "=\"" + valor.replace(/\r?\n/g, "\\n") + "\"");
  else { console.error("El valor de " + k + " tiene comillas simples y dobles; no se puede escribir en .env"); process.exit(1); }
}
if (!vistos.has("NODE_ENV")) lineas.push("NODE_ENV=production");
require("fs").writeFileSync(".env.nuevo", lineas.join("\n") + "\n", { mode: 0o600 });
console.log("── .env armado con " + vistos.size + " variables de " + process.argv[1] + ": " + [...vistos].sort().join(", "));
' "$RUTA"
mv -f .env.nuevo .env
