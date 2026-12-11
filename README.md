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
| `deploy/` | Nginx, PM2, instalación (`setup-ec2.sh`), despliegue con vuelta atrás (`actualizar.sh`) y `.env` desde Parameter Store (`cargar-env.sh`) |
| `deploy/aws/` | Políticas de IAM y script para guardar las llaves de Zoho en AWS |
| `test/` | Pruebas (`npm test`) con Zoho y cobros simulados |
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
Tu PC ──push──► dev ──Pull Request──► main ──GitHub Actions──► AWS Systems Manager ──► EC2
                 │                     │
          se revisa solo        se revisa y se despliega (con vuelta atrás automática)
```

| Rama | Para qué | ¿Se despliega? |
|---|---|---|
| `dev` | Trabajo diario. Todos los commits van aquí. | No, solo se revisa. |
| `main` | Lo que está en producción. Solo recibe cambios por Pull Request desde `dev`. | Sí, a la EC2. |

### Qué se revisa antes de desplegar

En cada push y en cada Pull Request corren estas revisiones. Si una falla, no se puede hacer merge ni se despliega:

| Check | Qué hace |
|---|---|
| `verificar` | Instala dependencias, revisa sintaxis de los `.js` y `.sh`, corre `npm test` (portal completo contra un Zoho y una API de cobros simulados), bloquea dependencias con vulnerabilidades altas y comprueba que el servidor arranca en modo producción. |
| `secretos` | Busca llaves, tokens y archivos `.pem` en todo el historial (gitleaks). |
| `codeql` | Análisis de seguridad del código (inyecciones, XSS…). Resultados en *Security › Code scanning*. |

Además, **Dependabot** abre PRs a `dev` cuando hay actualizaciones de seguridad de las dependencias.

Al desplegar, el servidor instala la versión exacta del commit, arma el `.env` desde AWS y comprueba que responde. **Si la versión nueva no arranca, vuelve sola a la anterior** y el job queda en rojo con los logs.

### Día a día

1. Trabaja en la rama `dev` y corre `npm test` antes de subir.
2. Haz commit y push a `dev`. Se revisa sin desplegar nada.
3. Para publicar: abre un **Pull Request de `dev` a `main`**, espera los checks en verde y haz **Merge**. Se despliega solo.
4. Si un cambio urgente se hizo directo en `main` (no debería), tráelo a `dev` con `git switch dev && git merge main`.

### Reglas en GitHub (hazlo una vez)

**Settings › Rules › Rulesets › New branch ruleset**, nombre `proteger-main`, *Enforcement: Active*, *Target branches: Include default branch* (`main`):

- ✅ **Restrict deletions** y ✅ **Block force pushes.**
- ✅ **Require a pull request before merging.** Si son dos o más personas, pon *Required approvals: 1*. Si trabajas solo, déjalo en 0: igual obliga a pasar por PR.
- ✅ **Require status checks to pass:** agrega `verificar`, `secretos` y `codeql` (aparecen después de que corran una vez). Marca *Require branches to be up to date*.

Repite el ruleset para `dev` solo con *Block force pushes* y *Restrict deletions*.

**Settings › Code security:** activa **Secret scanning** y **Push protection** (GitHub rechaza el push si trae una llave) y **Dependabot alerts**.

**Settings › Environments › produccion:**
- *Deployment branches and tags:* **Selected branches** → `main`. Así nada fuera de `main` puede pedir el permiso de AWS.
- *Required reviewers* (opcional): cada despliegue espera tu aprobación.
- *Environment variables:* `AWS_ROLE_ARN`, `EC2_INSTANCE_ID` y `AWS_REGION` (paso 6 de la instalación).

### Otras notas

- En la EC2 no se edita nada a mano: siempre queda igual a `main`.
- El `.env` **no** se sube a GitHub ni se escribe a mano en el servidor: en producción se arma en cada despliegue desde **AWS Parameter Store**.

## Primera instalación en AWS

Se hace **una sola vez**. Después, cada merge a `main` se despliega solo.

**Cómo queda:** sin llaves SSH en ningún lado y sin puerto 22 abierto. Tú entras al servidor con *Session Manager* desde la consola de AWS; GitHub despliega con un permiso temporal (OIDC) que solo puede mandarle el comando de actualizar a esta instancia; las llaves viven cifradas en Parameter Store.

En los archivos de `deploy/aws/` reemplaza `CUENTA_AWS` por tu número de cuenta (arriba a la derecha en la consola) e `ID_INSTANCIA` por el ID de la EC2 (`i-…`). Todo va en la región **us-east-2 (Ohio)**.

### 1. Instancia y red

- **EC2 › Launch instance:** Ubuntu Server 24.04 LTS, `t3.small` (o `t3.micro` para empezar), disco 20 GB gp3. *Key pair:* **Proceed without a key pair**.
- **Security group, reglas de entrada:** solo **80** y **443** desde `0.0.0.0/0`. Ni el 22 ni el 3000. Reglas de salida: todo el tráfico (lo necesita para Zoho, la JCE, la API de cobros, GitHub y AWS).
- **IP elástica:** *Allocate* › *Associate* con la instancia.
- **DNS:** registro **A** `distribuidores` → la IP elástica.

### 2. Rol de la EC2 (Session Manager + leer las llaves)

1. **IAM › Policies › Create policy › JSON:** pega `deploy/aws/ec2-leer-parametros.json`. Nombre: `portal-distribuidores-leer-parametros`.
2. **IAM › Roles › Create role:** *AWS service › EC2*. Permisos: `AmazonSSMManagedInstanceCore` y `portal-distribuidores-leer-parametros`. Nombre: `portal-distribuidores-ec2`.
3. **EC2 › la instancia › Actions › Security › Modify IAM role:** `portal-distribuidores-ec2`.

En unos minutos **Connect › Session Manager** muestra *Conectado* (si no, reinicia la instancia). No actives *DHMC*: aplica a todas las instancias de la cuenta.

### 3. Llaves en Parameter Store

En **AWS CloudShell** (ícono `>_` arriba en la consola, región Ohio), para las de Zoho y `SESSION_SECRET`:

```bash
curl -fsSLO https://raw.githubusercontent.com/segurosvraprogram/portalDistribuidores/main/deploy/aws/guardar-zoho.sh
bash guardar-zoho.sh
```

Pide Client ID, Client Secret y un código nuevo de Zoho (scopes en *Correr en local*), sin mostrarlos en pantalla. Crea `SESSION_SECRET` al azar si no existe.

El resto, en **Systems Manager › Parameter Store › Create parameter**, todos con ruta `/portal-distribuidores/produccion/`:

| Nombre | Tipo |
|---|---|
| `DGII_API_KEY` | SecureString |
| `COBROS_API_KEY` | SecureString |
| `ZOHO_OWNER` | String |
| `CARGOS_PERMITIDOS` | String |
| `CARGOS_ADMIN` | String |
| Cualquier otra de `.env.example` que cambie su valor por defecto (`COBROS_API_HEADER`, `ZOHO_DC`…) | String |

`NODE_ENV=production` se agrega solo. Para cambiar una llave después: edítala ahí y vuelve a desplegar (*Actions › Run workflow*).

### 4. Instalar

**EC2 › la instancia › Connect › Session Manager › Connect.** Ya dentro:

```bash
sudo su - ubuntu
curl -fsSLO https://raw.githubusercontent.com/segurosvraprogram/portalDistribuidores/main/deploy/setup-ec2.sh
bash setup-ec2.sh distribuidores.segurosvra.do https://github.com/segurosvraprogram/portalDistribuidores.git
```

Instala Nginx, Node 22, PM2 y AWS CLI, clona el repo, arma el `.env` desde Parameter Store y arranca el portal. Termina con `{"ok":true,"zohoConfigurado":true} ← el portal responde`.

Si se detiene en "No se pudo armar el .env", falta el rol del paso 2 o las llaves del paso 3; corrígelo y vuelve a correr el mismo comando.

### 5. HTTPS

Cuando el dominio ya apunte a la IP:

```bash
sudo certbot --nginx -d distribuidores.segurosvra.do --redirect
```

El certificado se renueva solo.

### 6. Conectar GitHub con AWS (despliegue automático)

1. **IAM › Identity providers › Add provider:** *OpenID Connect*, URL `https://token.actions.githubusercontent.com`, Audience `sts.amazonaws.com`. (Se crea una vez por cuenta; si ya existe, úsalo.)
2. **IAM › Policies › Create policy › JSON:** `deploy/aws/github-desplegar.json` (con tu cuenta y el ID de la instancia). Nombre: `portal-distribuidores-github-desplegar`.
3. **IAM › Roles › Create role › Custom trust policy:** pega `deploy/aws/github-confianza.json`. Permiso: `portal-distribuidores-github-desplegar`. Nombre: `portal-distribuidores-github-deploy`. Copia su **ARN**.
4. **GitHub › Settings › Environments › produccion › Environment variables:**
   - `AWS_ROLE_ARN` = el ARN del rol.
   - `EC2_INSTANCE_ID` = `i-…`.
   - `AWS_REGION` = `us-east-2`.
5. Si quedaron los secrets viejos `EC2_HOST`, `EC2_USER` o `EC2_SSH_KEY`, bórralos: ya no se usan.

Prueba: **Actions › Revisar y desplegar › Run workflow** sobre `main`. Debe terminar en verde con "OK: el portal responde".

El rol solo lo puede usar el entorno `produccion` de este repo, y solo sirve para mandar el comando de actualizar a esta instancia. Mientras las variables no existan, el despliegue se salta con un aviso en vez de fallar.

### Día a día en el servidor

Entra con **Connect › Session Manager** y luego `sudo su - ubuntu`.

- Ver errores: `pm2 logs portal-distribuidores` (se rotan solos, máximo 10 MB × 7).
- Reiniciar: `pm2 reload portal-distribuidores`.
- Volver a una versión anterior a mano: `bash /opt/portal-distribuidores/deploy/actualizar.sh <commit>`.

## Seguridad

- Las llaves (refresh token de Zoho, `SESSION_SECRET`, `DGII_API_KEY`, `COBROS_API_KEY`) viven cifradas en AWS Parameter Store y en el `.env` del servidor (permisos 600). Nunca van en el frontend ni en git.
- Sin puerto 22 ni llaves SSH: el acceso es por Session Manager (queda registrado en AWS) y el despliegue por un rol temporal limitado a esta instancia.
- Los valores que escribe el usuario se escapan antes de armar el `criteria` de Zoho.
- El login tiene un límite de 10 intentos cada 15 minutos por IP.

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
