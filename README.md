# Portal Distribuidores — Seguros VRA

Portal web para distribuidores alojado en **AWS EC2** y alimentado por **Zoho Creator** (app `vra-suite`).
Basado en *PanelVendedoresAutorizados*: mismos reportes, campos y estilos, pero fuera de Zoho.

```
Navegador ──HTTPS──► Nginx (EC2) ──► Node/Express :3000 ──► API Zoho Creator v2.1
                                         (sesión, permisos, caché de tarifas)
```

## Estructura

| Ruta | Qué es |
|---|---|
| `server/index.js` | Servidor Express: seguridad, rutas, archivos estáticos |
| `server/config.js` | Nombres de reportes, formularios y campos de Zoho |
| `server/zoho.js` | Cliente de Zoho: token OAuth, paginación y caché |
| `server/auth.js` | Login (correo + código), sesión en cookie, permisos |
| `server/routes/` | `catalogos`, `cotizaciones`, `clientes` |
| `public/` | Frontend (HTML/JS/CSS) |
| `deploy/` | Nginx, PM2, instalación (`setup-ec2.sh`) y actualización (`actualizar.sh`) de la EC2 |
| `.github/workflows/deploy.yml` | Despliegue automático a la EC2 en cada push a `main` |

## API

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/login` | `{correo, codigo}` → crea la sesión |
| POST | `/api/logout` | Cierra la sesión |
| GET | `/api/yo` | Usuario de la sesión |
| GET | `/api/catalogos` | Tipos de seguro y vehículo, usos, aseguradoras, beneficios y tarifas, ya normalizados (con caché) |
| POST | `/api/catalogos/refrescar` | (admin) Vacía la caché tras cambiar tarifas en Zoho |
| GET | `/api/cotizaciones` | Las del distribuidor (o todas si es admin) |
| GET | `/api/cotizaciones/:id` | Una (solo si es suya) |
| POST | `/api/cotizaciones` | Crea una cotización (ver abajo) |
| POST | `/api/cotizaciones/:id/enviar-a-cotizar` | Full: pasa de *Guardada* a *En proceso de cotización* |
| POST | `/api/cotizaciones/:id/proceder-a-emitir` | Fotos + documentos (multipart) → *En revisión* (ver abajo) |
| POST | `/api/cotizaciones/:id/link-pago` | Crea el link de pago (o devuelve el que ya tiene) |
| POST | `/api/cotizaciones/:id/link-pago/verificar` | Pregunta a la API de cobros si se pagó y guarda la respuesta |
| POST | `/api/cotizaciones/pagos/revisar` | Revisa todos los links pendientes del distribuidor; devuelve los que cambiaron |
| GET | `/api/clientes` | Clientes del distribuidor |
| POST | `/api/clientes/consultar-cedula` | Nombre oficial de la cédula en la JCE (30 consultas / 15 min por distribuidor) |
| POST | `/api/clientes` | Crea un cliente; si la cédula ya existe responde 409 |
| GET | `/api/salud` | Para monitoreo |

## Cotizador

Las reglas están en [`public/reglas.js`](public/reglas.js) y las usan el navegador y el servidor:

- **Prima:** sale de la tarifa por tipo de seguro, tipo de vehículo y rango de cilindraje, más los beneficios elegidos.
- **Ley + Extensión:** solo para uso privado.
- **Motos:** el cilindraje es obligatorio.
- **Full:** no lleva prima automática. Se guarda con el valor asegurado y se usa "Enviar a cotizar".

Al guardar, el **servidor recalcula la prima** e ignora cualquier monto que mande el navegador. También pone él mismo el `Vendedor`, el número `COT-AAMMDD-XXXX` y la fecha (hora de RD).

Un distribuidor solo puede ver y cotizar a sus propios clientes. Si intenta registrar una cédula que pertenece a otro vendedor, se rechaza sin mostrar los datos de ese cliente.

## Consulta de cédula (JCE)

- Con `DGII_API_KEY` en el `.env`, al crear un cliente el nombre se llena con "Consultar JCE" y no se puede escribir a mano.
- Al guardar, el **servidor vuelve a consultar** la cédula y guarda el nombre oficial, aunque el navegador mande otro.
- Si la JCE devuelve letras ilegibles (`MU?OZ`), se permite corregir **solo** esas letras.
- La API key nunca llega al navegador. Sin la key, el nombre se escribe a mano (útil en local).

## Proceder a emitir

| Seguro | Desde el estado | Qué pide |
|---|---|---|
| Ley | Guardada | Documentos del cliente |
| Ley + Extensión | Guardada | 14 fotos de inspección + documentos |
| Full | Cotizado | Aseguradora, monto cotizado, 14 fotos + documentos |
| Cualquiera | Declinada | Lo mismo, para reintentar |

- El cliente debe tener correo.
- Las fotos se reducen en el navegador a 1600 px (JPEG) antes de subirse.
- El servidor revisa el **contenido** de cada archivo (JPG, PNG, WEBP o PDF, máx. 10 MB), no solo la extensión.
- Sube primero **todos** los archivos a Zoho. Solo si todos suben, pasa la cotización a *En revisión*. Si alguno falla, el estado no cambia y se avisa cuál.
- Fotos 1–10 van a `Imagenes_de_inspecci_n` y 11–14 a `Imagenes_de_inspecci_n_2`; los documentos a `Documentos`.
- En Full también guarda `Aseguradora`, `Prima` (el monto cotizado) y `registrado = false`, para que el workflow de Deluge actualice el CRM.

## Link de pago

Usa la API de cobros de VRA (`COBROS_API_URL`). La llave (`COBROS_API_KEY`) vive solo en el `.env` del servidor.

- **Cuándo:** Ley y Ley + Extensión en *En revisión* (después de "Proceder a emitir"); Full en *Cotizado* o *En revisión*. Siempre con `Prima` > 0.
- **Qué envía:** `POST` con `concepto` ("Pago de … - cotización COT-…"), `monto` (la `Prima` de Zoho, nunca la del navegador), `itbis` (`COBROS_ITBIS_PORCENTAJE`, 0 por defecto), `cliente_nombre` y `referencia` (el número de cotización).
- **Qué guarda en Zoho:**
  - `Link_de_pago`: el link.
  - `Respuesta_link_de_pago` (texto multilínea, **hay que crearlo**): JSON con el id del link, estado, `pagado`, la respuesta completa de la API al crearlo y la de la última verificación.
  - `enlace_de_pago = true` 40 s después, igual que el widget: dispara el workflow que le envía el correo al cliente.
- **Consultar el pago:** `GET {COBROS_API_URL}/{id}`. El estado se clasifica en:
  - **pagado** ("Pago procesado"): `pagado/paid: true`, una fecha de pago o un estado como "pagado", "paid", "completado" o "aprobado". Una vez pagado, nunca vuelve atrás.
  - **vencido** / **anulado**: el estado dice vencido/expirado o anulado/cancelado. Se puede generar un link nuevo (el anterior queda guardado en `linkAnterior`).
  - **pendiente**: todo lo demás.
- **Revisión automática:** el portal llama a `POST /api/cotizaciones/pagos/revisar` al abrir, al volver a la pestaña y cada 2 minutos. El servidor consulta solo los links **pendientes** de ese distribuidor (cada uno como mucho cada 90 s, máximo 30 por vuelta, de 3 en 3) y solo escribe en Zoho si el estado cambió. Cuando un cliente paga, el distribuidor ve un aviso y la cotización pasa a "Pago procesado".
- En el inicio aparecen dos accesos: "pendientes de pago" y "con pago procesado", que abren la lista ya filtrada.
- Un link activo por cotización: si ya tiene uno pendiente o pagado, devuelve el mismo.

## Correr en local

1. Copia `.env.example` a `.env` y completa los datos.
2. Credenciales de Zoho (una sola vez):
   - https://api-console.zoho.com → **Add Client → Self Client**.
   - Pon `ZOHO_CLIENT_ID` y `ZOHO_CLIENT_SECRET` en `.env`.
   - En **Generate Code** usa los scopes `ZohoCreator.report.READ,ZohoCreator.report.UPDATE,ZohoCreator.report.CREATE,ZohoCreator.form.CREATE` (`report.CREATE` es para subir fotos y documentos).
   - `npm run zoho:token -- <codigo>` y copia el `ZOHO_REFRESH_TOKEN` que imprime.
   - `ZOHO_OWNER` es el dueño que sale en la URL `creator.zoho.com/<owner>/vra-suite`.
3. `npm install`
4. `npm run dev`, luego abre http://localhost:3000.

## Flujo de cambios: dev → main → EC2

```
Tu PC ──push──► dev ──Pull Request──► main ──GitHub Actions──► EC2 (producción)
                 │                     │
          se revisa solo        se revisa y se despliega
```

| Rama | Para qué | ¿Se despliega? |
|---|---|---|
| `dev` | Trabajo diario. Todos los commits van aquí. | No, solo se revisa. |
| `main` | Lo que está en producción. Solo recibe cambios por Pull Request desde `dev`. | Sí, a la EC2. |

### Día a día

1. Trabaja en la rama `dev` (es la que está activa en tu PC).
2. Haz commit y push a `dev`. GitHub Actions revisa que el código cargue, sin desplegar nada.
3. Cuando quieras publicar:
   - Abre un **Pull Request de `dev` a `main`** en GitHub. La plantilla trae una lista de revisión.
   - Espera a que la revisión salga en verde y haz **Merge**.
   - Al hacer merge, Actions despliega `main` a la EC2.
4. Si un cambio urgente se hizo directo en `main` (no debería), tráelo a `dev` con `git switch dev && git merge main`.

### Reglas en GitHub (hazlo una vez)

En el repo › **Settings › Branches › Add branch ruleset** (o *Add rule*), para `main`:

- ✅ **Require a pull request before merging:** nadie puede hacer push directo a `main`.
- ✅ **Require status checks to pass:** elige el check `verificar`, así no se puede hacer merge si la revisión falla.
- ✅ **Block force pushes.**

Opcional: en **Settings › Environments › produccion** puedes agregar *Required reviewers*. Así cada despliegue a la EC2 espera la aprobación de alguien.

### Otras notas

- En la EC2 no se edita nada a mano: siempre queda igual a `main`.
- El `.env` **no** se sube a GitHub. Vive solo en tu PC (local) y en la EC2 (producción).

## Primera instalación en AWS EC2

Se hace **una sola vez**. Después, cada merge a `main` se despliega solo.

### 1. Crear la instancia (consola de AWS › EC2 › Launch instance)

- **Nombre:** `portal-distribuidores`.
- **Imagen:** Ubuntu Server 24.04 LTS.
- **Tipo:** `t3.small` (2 GB de RAM). `t3.micro` también funciona para empezar; el script crea memoria de intercambio.
- **Key pair:** crea uno nuevo (`portal-distribuidores`, tipo ED25519, formato `.pem`) y guarda el archivo en un lugar seguro. Es tu llave para entrar al servidor; no se sube a ningún lado.
- **Security group** (reglas de entrada):

| Puerto | Origen | Para qué |
|---|---|---|
| 22 (SSH) | `0.0.0.0/0` | Tu acceso y el despliegue automático (solo con llave, ver nota abajo) |
| 80 (HTTP) | `0.0.0.0/0` | Certificado HTTPS y redirección |
| 443 (HTTPS) | `0.0.0.0/0` | El portal |

  El 3000 **no** se abre: en producción el portal solo escucha dentro del servidor y el público entra por Nginx.
- **Disco:** 20 GB gp3.

### 2. IP fija y dominio

1. EC2 › **Elastic IPs** › *Allocate* › *Associate* con la instancia. Esa IP ya no cambia aunque reinicies.
2. En el DNS de tu dominio crea un registro **A**: `distribuidores` → la IP elástica (queda `distribuidores.segurosvra.do`, o el nombre que elijas).

### 3. Entrar al servidor

Desde PowerShell, en la carpeta donde guardaste la llave:

```powershell
ssh -i .\portal-distribuidores.pem ubuntu@IP_ELASTICA
```

### 4. Instalar

En la EC2:

```bash
curl -fsSLO https://raw.githubusercontent.com/segurosvraprogram/portalDistribuidores/main/deploy/setup-ec2.sh
bash setup-ec2.sh distribuidores.segurosvra.do https://github.com/segurosvraprogram/portalDistribuidores.git
```

La primera vez se detiene porque falta el `.env`. Créalo:

```bash
cd /opt/portal-distribuidores
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # copia el resultado
nano .env
```

En el `.env` pon como mínimo:
- `NODE_ENV=production`
- `SESSION_SECRET=` el valor que generaste (el portal no arranca en producción con la de ejemplo).
- Las credenciales de Zoho (`ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_OWNER`).
- `DGII_API_KEY` y `COBROS_API_KEY`.
- `CARGOS_PERMITIDOS` con el ID del cargo "Distribuidor".

Guarda (Ctrl+O, Enter, Ctrl+X) y corre el script otra vez:

```bash
bash ~/setup-ec2.sh distribuidores.segurosvra.do https://github.com/segurosvraprogram/portalDistribuidores.git
```

Termina con `{"ok":true,"zohoConfigurado":true} ← el portal responde`. Si dice `"zohoConfigurado":false`, revisa las credenciales de Zoho en el `.env`.

### 5. HTTPS

Cuando el dominio ya apunte a la IP (compruébalo con `ping distribuidores.segurosvra.do`):

```bash
sudo certbot --nginx -d distribuidores.segurosvra.do --redirect
```

El certificado se renueva solo. Abre `https://distribuidores.segurosvra.do` y entra con un distribuidor de prueba.

### 6. Despliegue automático desde GitHub

Se usa una llave **solo para GitHub Actions**, distinta de la tuya, para poder revocarla sin perder tu acceso.

En la EC2:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_actions -N "" -C "github-actions"
cat ~/.ssh/github_actions.pub >> ~/.ssh/authorized_keys
cat ~/.ssh/github_actions      # copia TODO, incluidas las líneas BEGIN y END
rm ~/.ssh/github_actions       # la privada ya no hace falta en el servidor
```

En GitHub › repo › **Settings › Secrets and variables › Actions › New repository secret**:
- `EC2_HOST`: la IP elástica.
- `EC2_USER`: `ubuntu`.
- `EC2_SSH_KEY`: la llave privada que copiaste.

Prueba: GitHub › **Actions › Revisar y desplegar › Run workflow** sobre `main`. Debe terminar en verde con "portal OK".

Mientras estos secrets no existan, el despliegue se salta con un aviso en vez de fallar.

### Nota sobre el puerto 22

Los servidores de GitHub Actions no tienen IP fija, así que el despliegue automático necesita el 22 abierto. Es seguro porque Ubuntu en EC2 solo acepta llaves, nunca contraseñas. Si prefieres cerrarlo, hay dos alternativas:
- Desplegar con **AWS Systems Manager** (SSM `send-command`).
- Correr a mano en la EC2: `bash /opt/portal-distribuidores/deploy/actualizar.sh`.

### Día a día en el servidor

- Ver errores: `pm2 logs portal-distribuidores` (se rotan solos, máximo 10 MB × 7).
- Reiniciar: `pm2 reload portal-distribuidores`.
- Cambiar una llave: edita `/opt/portal-distribuidores/.env` y luego `pm2 reload portal-distribuidores --update-env`.

## Seguridad

- El refresh token de Zoho y `SESSION_SECRET` viven solo en el `.env` del servidor. Nunca van en el frontend ni en git.
- Para más adelante: mover esos secretos a **AWS SSM Parameter Store**.
- Los valores que escribe el usuario se escapan antes de armar el `criteria` de Zoho.
- El login tiene un límite de 10 intentos cada 15 minutos por IP.
- La API key de la JCE (`DGII_API_KEY`) vive solo en el `.env`.

## Fases

- [x] **1. Esqueleto:** servidor, cliente de Zoho, login, sesión, lectura de cotizaciones, clientes y tarifas.
- [x] **2. Cotizador:**
  - Clientes: alta y búsqueda.
  - Nueva cotización con prima en vivo y beneficios.
  - Guardado en Zoho con la prima recalculada en el servidor.
  - Historial con filtros y "Enviar a cotizar" para Full.
- [ ] **3. Emisión:**
  - [x] Consulta de cédula en la JCE.
  - [x] "Proceder a emitir" con fotos de inspección y documentos.
  - Revisión automática de fotos con IA (marca de fecha, vehículo visible, daños), desde el servidor.
  - Descargar la cotización Full y los documentos de emisión que sube VRA.
  - PDF de la cotización y marbete.
  - [x] Link de pago con la API de cobros de VRA, y verificación del pago.
- [ ] **4. Producción:** despliegue en EC2 con dominio y HTTPS.
- [ ] **5. Extras:** panel admin, sub-vendedores por distribuidor y comisiones.

## Pendiente por definir

- Cargo "Distribuidor" en Colaboradores: crearlo en Zoho y poner su ID en `CARGOS_PERMITIDOS`.
- Si las cotizaciones de distribuidores van al mismo formulario `Panel_de_vendedor_autorizado` o a uno nuevo.
