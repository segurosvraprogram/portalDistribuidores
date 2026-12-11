/* ═══════════════════════════════════════════════
   PORTAL DISTRIBUIDORES — servidor
   Express 5 (los errores de funciones async llegan solos al manejador).
   En EC2 corre detrás de Nginx (HTTPS) y PM2.
═══════════════════════════════════════════════ */
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const multer = require("multer");

const config = require("./config");
const zoho = require("./zoho");
const auth = require("./auth");

const app = express();
app.set("trust proxy", 1); // Nginx delante: IP real y HTTPS correctos

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      "default-src": ["'self'"],
      "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdn.jsdelivr.net"],
      "font-src": ["'self'", "https://fonts.gstatic.com", "https://cdn.jsdelivr.net"],
      "img-src": ["'self'", "data:", "blob:"],
      "script-src": ["'self'"],
      "connect-src": ["'self'"],
    },
  },
}));
app.use(morgan(config.produccion ? "combined" : "dev"));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

/* ─── Salud (para el balanceador / monitoreo) ─── */
app.get("/api/salud", (req, res) => {
  res.json({ ok: true, zohoConfigurado: zoho.zohoConfigurado() });
});

/* Sin credenciales de Zoho no hay nada que servir desde la API */
app.use("/api", (req, res, next) => {
  if (!zoho.zohoConfigurado()) {
    return res.status(503).json({ error: "Zoho no está configurado en el servidor (.env)." });
  }
  next();
});

/* ─── Sesión ─── */
const limiteLogin = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: "Demasiados intentos. Espera unos minutos." } });

app.post("/api/login", limiteLogin, auth.login);
app.post("/api/logout", auth.logout);
app.get("/api/yo", auth.requiereSesion, (req, res) => res.json({ usuario: req.usuario }));

/* ─── Datos (todo requiere sesión) ─── */
app.use("/api/catalogos", auth.requiereSesion, require("./routes/catalogos"));
app.use("/api/cotizaciones", auth.requiereSesion, require("./routes/cotizaciones"));
app.use("/api/clientes", auth.requiereSesion, require("./routes/clientes"));

app.use("/api", (req, res) => res.status(404).json({ error: "Ruta no encontrada." }));

/* ─── Frontend ─── */
app.use(express.static(path.join(__dirname, "..", "public")));

/* ─── Errores ─── */
app.use((err, req, res, next) => {
  // Archivos subidos que no cumplen los límites
  if (err instanceof multer.MulterError) {
    const mensajes = {
      LIMIT_FILE_SIZE: "Un archivo pesa más de 10 MB.",
      LIMIT_FILE_COUNT: "Son demasiados archivos.",
      LIMIT_UNEXPECTED_FILE: "Se envió un archivo que no corresponde (o más de uno en la misma foto).",
    };
    return res.status(400).json({ error: mensajes[err.code] || "Archivos inválidos." });
  }
  // Datos inválidos del usuario (o JSON mal formado): 400 con el mensaje
  if (err.status === 400 || err.type === "entity.parse.failed") {
    return res.status(400).json({ error: err instanceof zoho.DatoInvalido ? err.message : "Petición inválida." });
  }
  // Otros errores del que hace la petición (p. ej. 413: demasiado grande)
  if (err.status >= 401 && err.status < 500) {
    return res.status(err.status).json({ error: err.status === 413 ? "La petición es demasiado grande." : "Petición inválida." });
  }
  console.error(err.message, err.detalle ? JSON.stringify(err.detalle) : "");
  const status = err instanceof zoho.ZohoError ? 502 : 500;
  res.status(status).json({
    error: status === 502 ? "Error comunicándose con Zoho." : "Error interno.",
    ...(config.produccion ? {} : { detalle: err.detalle || err.message }),
  });
});

// En producción solo escucha en la propia máquina: el público entra por Nginx
// (80/443), nunca directo al puerto 3000.
app.listen(config.port, config.produccion ? "127.0.0.1" : undefined, () => {
  console.log(`Portal Distribuidores en http://localhost:${config.port}`);
  if (!zoho.zohoConfigurado()) console.warn("⚠ Faltan credenciales de Zoho en .env — la API responderá 503.");
});
