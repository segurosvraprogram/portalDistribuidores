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
| GET | `/api/catalogos` | Tipos de vehículo, de seguro, tarifas, aseguradoras, uso y beneficios (con caché) |
| POST | `/api/catalogos/refrescar` | (admin) Vacía la caché tras cambiar tarifas en Zoho |
| GET/POST | `/api/cotizaciones` | Las del distribuidor (o todas si es admin) / crear |
| GET/PATCH | `/api/cotizaciones/:id` | Ver / actualizar una (solo si es suya) |
| GET/POST | `/api/clientes` | Clientes del distribuidor (`?cedula=` para buscar) / crear |
| GET | `/api/salud` | Para monitoreo |

El campo `Vendedor` de cotizaciones y clientes lo asigna **el servidor** con el usuario de la sesión.

## Correr en local

1. Copia `.env.example` a `.env` y completa los datos.
2. Credenciales de Zoho (una sola vez):
   - https://api-console.zoho.com → **Add Client → Self Client**.
   - Pon `ZOHO_CLIENT_ID` y `ZOHO_CLIENT_SECRET` en `.env`.
   - En **Generate Code** usa los scopes `ZohoCreator.report.READ,ZohoCreator.report.UPDATE,ZohoCreator.form.CREATE`.
   - `npm run zoho:token -- <codigo>` y copia el `ZOHO_REFRESH_TOKEN` que imprime.
   - `ZOHO_OWNER` es el dueño que sale en la URL `creator.zoho.com/<owner>/vra-suite`.
3. `npm install`
4. `npm run dev`, luego abre http://localhost:3000.

## Flujo de trabajo: GitHub → EC2

```
Tu PC ──git push──► GitHub (main) ──GitHub Actions──► EC2: git pull + npm ci + pm2 reload
```

- Trabajas en local, haces commit y push a `main`.
- `.github/workflows/deploy.yml` revisa que el código cargue y luego corre `deploy/actualizar.sh` en la EC2 por SSH.
- En la EC2 no se edita nada a mano: siempre queda igual a `main`.
- El `.env` **no** se sube a GitHub. Vive solo en tu PC (local) y en la EC2 (producción).

## Primera instalación en AWS EC2

1. **Crear la instancia:** Ubuntu 24.04, `t3.small`, con una IP elástica asignada.
2. **Security group:**
   - 80 y 443 abiertos a todo el mundo.
   - 22 para SSH (ver la nota de abajo).
   - El puerto 3000 cerrado.
3. **DNS:** registro A de `distribuidores.<dominio>` apuntando a la IP elástica.
4. **Deploy key (repo privado):** en la EC2 genera una llave con `ssh-keygen -t ed25519 -N ""`. Agrega la pública en GitHub › repo › Settings › Deploy keys, solo lectura.
5. **Instalar:**
   - Corre `bash setup-ec2.sh distribuidores.<dominio> git@github.com:<org>/portal-distribuidores.git`.
   - La primera vez se detiene para que crees `/opt/portal-distribuidores/.env`. Créalo y córrelo otra vez.
6. **HTTPS:** `sudo certbot --nginx -d distribuidores.<dominio>` (se renueva solo).
7. **Secrets de GitHub Actions:** en el repo › Settings › Secrets › Actions, crea:
   - `EC2_HOST`: la IP elástica o el dominio.
   - `EC2_USER`: `ubuntu`.
   - `EC2_SSH_KEY`: la llave privada con la que entras a la EC2.

**Nota sobre el puerto 22:** los servidores de GitHub Actions no tienen IP fija, así que el despliegue automático necesita el 22 abierto. Úsalo solo con llave SSH, nunca con contraseña. Si prefieres mantener el 22 cerrado, hay dos alternativas:
- Desplegar con **AWS Systems Manager** (SSM `send-command`).
- Correr a mano en la EC2: `bash /opt/portal-distribuidores/deploy/actualizar.sh`.

Logs: `pm2 logs portal-distribuidores`

## Seguridad

- El refresh token de Zoho y `SESSION_SECRET` viven solo en el `.env` del servidor. Nunca van en el frontend ni en git.
- Para más adelante: mover esos secretos a **AWS SSM Parameter Store**.
- Los valores que escribe el usuario se escapan antes de armar el `criteria` de Zoho.
- El login tiene un límite de 10 intentos cada 15 minutos por IP.

## Fases

- [x] **1. Esqueleto:** servidor, cliente de Zoho, login, sesión, lectura de cotizaciones, clientes y tarifas.
- [ ] **2. Cotizador:** migrar "Nueva cotización" desde `PanelVendedoresAutorizados/app/panel.js`, cambiando `ZOHO.CREATOR.PUBLISH.*` por `api(...)`.
- [ ] **3. Archivos y pagos:** fotos de inspección, PDF/DOCX y pagos con Azul (integrar `azul-api` como módulo).
- [ ] **4. Producción:** despliegue en EC2 con dominio y HTTPS.
- [ ] **5. Extras:** panel admin, sub-vendedores por distribuidor y comisiones.

## Pendiente por definir

- Cargo "Distribuidor" en Colaboradores: crearlo en Zoho y poner su ID en `CARGOS_PERMITIDOS`.
- Si las cotizaciones de distribuidores van al mismo formulario `Panel_de_vendedor_autorizado` o a uno nuevo.
