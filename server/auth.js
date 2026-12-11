/* ═══════════════════════════════════════════════
   LOGIN Y SESIÓN
   Misma regla que el widget (correo + Secret_code en Colaboradores,
   cargo permitido y estado activo), pero validado en el servidor.
   La sesión es un JWT en cookie httpOnly: el navegador no puede leerla
   ni cambiar el ID del distribuidor para ver datos de otro.
═══════════════════════════════════════════════ */
const jwt = require("jsonwebtoken");
const config = require("./config");
const zoho = require("./zoho");

const COOKIE = "pd_sesion";
const C = config.campos.colaborador;

function nombreColaborador(c) {
  const n = c.Nombre;
  if (!n) return "Distribuidor";
  if (typeof n === "string") return n.trim();
  if (n.zc_display_value) return n.zc_display_value.trim();
  if (n.display_value) return n.display_value.trim();
  return [n.first_name, n.last_name].filter(Boolean).join(" ").trim() || "Distribuidor";
}

function esActivo(v) {
  return v === true || v === "true" || v === "TRUE" || v === 1;
}

async function login(req, res) {
  const correo = String(req.body?.correo || "").trim().toLowerCase();
  const codigo = String(req.body?.codigo || "").trim();

  if (!correo || !codigo) return res.status(400).json({ error: "Ingresa tu correo y tu código." });
  if (!/^[^\s@"]+@[^\s@"]+\.[^\s@"]+$/.test(correo) || codigo.length > 64) {
    return res.status(400).json({ error: "Correo o código con formato inválido." });
  }

  const criteria = `(${C.correo} == ${zoho.textoCriterio(correo)}) && (${C.codigo} == ${zoho.textoCriterio(codigo)})`;
  const [colaborador] = await zoho.getRecords(config.reportes.colaboradores, { criteria, maxRegistros: 1 });

  if (!colaborador) return res.status(401).json({ error: "Correo o código incorrectos." });

  const cargo = colaborador[C.cargo] || {};
  const cargoId = String(cargo.ID || "");
  const cargoNombre = String(cargo.display_value || cargo.zc_display_value || "").trim().toLowerCase();
  const esAdmin = config.acceso.cargosAdmin.has(cargoId) || config.acceso.nombresCargosAdmin.has(cargoNombre);

  if (!esAdmin && !config.acceso.cargosPermitidos.has(cargoId)) {
    return res.status(403).json({ error: "Este usuario no tiene permiso de acceso a este portal." });
  }
  if (!esActivo(colaborador[C.estado])) {
    return res.status(403).json({ error: "Tu usuario está inactivo. Contacta al administrador." });
  }

  const usuario = {
    id: String(colaborador.ID),
    nombre: nombreColaborador(colaborador),
    correo,
    telefono: colaborador.Phone_Number || "",
    esAdmin,
  };

  const token = jwt.sign(usuario, config.sessionSecret, { expiresIn: `${config.sessionHoras}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: config.produccion,     // en EC2 va detrás de HTTPS
    sameSite: "lax",
    maxAge: config.sessionHoras * 3600 * 1000,
  });
  res.json({ usuario });
}

function logout(req, res) {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
}

/* Middleware: exige sesión válida y deja el usuario en req.usuario */
function requiereSesion(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: "Sesión requerida." });
  try {
    const { iat, exp, ...usuario } = jwt.verify(token, config.sessionSecret);
    req.usuario = usuario;
    next();
  } catch {
    res.clearCookie(COOKIE);
    res.status(401).json({ error: "Sesión vencida. Ingresa de nuevo." });
  }
}

function requiereAdmin(req, res, next) {
  if (!req.usuario?.esAdmin) return res.status(403).json({ error: "Solo administradores." });
  next();
}

module.exports = { login, logout, requiereSesion, requiereAdmin };
