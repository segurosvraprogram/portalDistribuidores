/* ═══════════════════════════════════════════════
   LINKS DE PAGO (API de cobros de Seguros VRA)
   POST {COBROS_API_URL}         → crea el link
   GET  {COBROS_API_URL}/{id}    → consulta si se pagó
   La llave vive solo en el .env (COBROS_API_KEY): el navegador nunca
   llama a esta API, siempre pasa por el servidor del portal.

   ⚠ La forma exacta de la respuesta todavía no está confirmada: por eso
   se guarda la respuesta COMPLETA en Zoho y el link, el ID y el estado
   se buscan en los nombres de campo más comunes (ver más abajo).
═══════════════════════════════════════════════ */
const config = require("./config");

class ErrorCobros extends Error {
  constructor(mensaje, status, respuesta) { super(mensaje); this.status = status; this.respuesta = respuesta; }
}

function cobrosConfigurado() {
  return Boolean(config.cobros.url && config.cobros.apiKey);
}

function cabeceras() {
  const { apiHeader, apiPrefijo, apiKey } = config.cobros;
  return { [apiHeader]: `${apiPrefijo}${apiKey}`, Accept: "application/json" };
}

async function llamar(metodo, url, body) {
  const res = await fetch(url, {
    method: metodo,
    headers: { ...cabeceras(), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const texto = await res.text();
  let json;
  try { json = texto ? JSON.parse(texto) : {}; } catch { json = { _texto: texto.slice(0, 2000) }; }
  if (!res.ok) {
    const msg = json?.message || json?.mensaje || json?.error || `La API de cobros respondió ${res.status}`;
    throw new ErrorCobros(typeof msg === "string" ? msg : `La API de cobros respondió ${res.status}`, res.status, json);
  }
  return json;
}

/* Busca un valor en la respuesta, también dentro de "data" / "link" / "resultado" */
function buscar(json, nombres) {
  const lugares = [json, json?.data, json?.link, json?.resultado, json?.result, json?.data?.link];
  for (const obj of lugares) {
    if (!obj || typeof obj !== "object") continue;
    for (const n of nombres) {
      if (obj[n] != null && obj[n] !== "") return obj[n];
    }
  }
  return null;
}

const urlDe = json => {
  const v = buscar(json, ["url", "link", "enlace", "link_pago", "url_pago", "payment_url", "checkout_url", "short_url"]);
  return typeof v === "string" && /^https?:\/\//i.test(v) ? v : null;
};
const idDe = json => {
  const v = buscar(json, ["id", "link_id", "uuid", "codigo", "code", "token"]);
  return v == null || typeof v === "object" ? null : String(v);
};
const estadoDe = json => {
  const v = buscar(json, ["estado", "status", "estatus", "state"]);
  return v == null ? "" : String(v);
};

/* ¿La respuesta dice que ya se pagó? */
function estaPagado(json) {
  const pagado = buscar(json, ["pagado", "paid", "is_paid"]);
  if (pagado === true || pagado === "true" || pagado === 1) return true;
  if (buscar(json, ["fecha_pago", "pagado_en", "paid_at"])) return true;
  return /pagad|paid|complet|aprobad|approved|success/i.test(estadoDe(json));
}

/* Estado del pago para el portal:
   "pagado"    → el cliente ya pagó (procesado)
   "vencido"   → el link expiró sin pagarse (se puede generar otro)
   "anulado"   → el link se canceló (se puede generar otro)
   "pendiente" → todo lo demás (incluye un intento de pago fallido) */
function clasificar(json) {
  if (estaPagado(json)) return "pagado";
  const e = estadoDe(json);
  if (/venc|expir/i.test(e)) return "vencido";
  if (/anul|cancel|elimin|deshabil|inactiv|revoc/i.test(e)) return "anulado";
  return "pendiente";
}

async function crearLink({ concepto, monto, itbis, clienteNombre, referencia }) {
  const json = await llamar("POST", config.cobros.url, {
    concepto,
    monto,
    itbis,
    cliente_nombre: clienteNombre,
    referencia,
  });
  const url = urlDe(json);
  if (!url) throw new ErrorCobros("La API de cobros no devolvió el link de pago.", 502, json);
  return { url, id: idDe(json), estado: estadoDe(json), estadoPago: clasificar(json), pagado: estaPagado(json), respuesta: json };
}

async function consultarLink(id) {
  const json = await llamar("GET", `${config.cobros.url.replace(/\/$/, "")}/${encodeURIComponent(id)}`);
  return { estado: estadoDe(json), estadoPago: clasificar(json), pagado: estaPagado(json), respuesta: json };
}

module.exports = { cobrosConfigurado, crearLink, consultarLink, estaPagado, clasificar, ErrorCobros };
