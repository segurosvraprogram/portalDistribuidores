/* ═══════════════════════════════════════════════
   CLIENTE ZOHO CREATOR (API REST v2.1)
   - Renueva el access token con el refresh token (vive solo en el servidor).
   - getRecords pagina automáticamente con record_cursor.
   - Caché en memoria para catálogos/tarifas (getRecordsCache).
═══════════════════════════════════════════════ */
const config = require("./config");

const { clientId, clientSecret, refreshToken, owner, app, dc } = config.zoho;
const ACCOUNTS_URL = `https://accounts.zoho.${dc}/oauth/v2/token`;
const API_BASE = `https://www.zohoapis.${dc}/creator/v2.1/data/${owner}/${app}`;

const CODIGO_OK = 3000;
const CODIGO_SIN_REGISTROS = 3100;

function zohoConfigurado() {
  return Boolean(clientId && clientSecret && refreshToken && owner);
}

/* ─── Token ─── */
let token = null;          // { valor, expiraEn }
let renovando = null;      // evita pedir varios tokens a la vez

async function obtenerToken() {
  if (token && Date.now() < token.expiraEn) return token.valor;
  if (renovando) return renovando;

  renovando = (async () => {
    const params = new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
    });
    const res = await fetch(`${ACCOUNTS_URL}?${params}`, { method: "POST" });
    const json = await res.json();
    if (!json.access_token) {
      throw new Error(`Zoho no devolvió access_token: ${json.error || res.status}`);
    }
    // Se renueva 5 min antes de que venza
    token = { valor: json.access_token, expiraEn: Date.now() + ((json.expires_in || 3600) - 300) * 1000 };
    return token.valor;
  })();

  try { return await renovando; } finally { renovando = null; }
}

class ZohoError extends Error {
  constructor(mensaje, detalle) { super(mensaje); this.detalle = detalle; }
}

// Error del que hace la petición (dato inválido), no de Zoho → 400
class DatoInvalido extends Error {
  constructor(mensaje) { super(mensaje); this.status = 400; }
}

async function llamar(metodo, ruta, { query, body, headers = {} } = {}, reintento = false) {
  const url = new URL(API_BASE + ruta);
  if (query) Object.entries(query).forEach(([k, v]) => v != null && url.searchParams.set(k, v));

  const res = await fetch(url, {
    method: metodo,
    headers: {
      Authorization: `Zoho-oauthtoken ${await obtenerToken()}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  // Token revocado o vencido antes de tiempo: se renueva una vez
  if (res.status === 401 && !reintento) {
    token = null;
    return llamar(metodo, ruta, { query, body, headers }, true);
  }

  const json = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, json };
}

/* ─── Lectura ─── */
async function getRecords(reporte, { criteria, maxRegistros = 5000 } = {}) {
  const registros = [];
  let cursor = null;

  do {
    const { json, headers } = await llamar("GET", `/report/${reporte}`, {
      query: { criteria, max_records: 1000 },
      headers: cursor ? { record_cursor: cursor } : {},
    });

    if (json.code === CODIGO_SIN_REGISTROS) break;
    if (json.code !== CODIGO_OK) throw new ZohoError(`Error leyendo ${reporte}`, json);

    registros.push(...(json.data || []));
    cursor = headers.get("record_cursor");
  } while (cursor && registros.length < maxRegistros);

  return registros;
}

async function getRecordById(reporte, id) {
  const { json } = await llamar("GET", `/report/${reporte}/${encodeURIComponent(id)}`);
  if (json.code === CODIGO_SIN_REGISTROS) return null;
  if (json.code !== CODIGO_OK) throw new ZohoError(`Error leyendo ${reporte}/${id}`, json);
  return json.data;
}

/* ─── Escritura ─── */
async function addRecord(formulario, data) {
  const { json } = await llamar("POST", `/form/${formulario}`, { body: { data } });
  if (json.code !== CODIGO_OK) throw new ZohoError(`Error creando en ${formulario}`, json);
  return json.data; // { ID: "..." }
}

async function updateRecord(reporte, id, data) {
  const { json } = await llamar("PATCH", `/report/${reporte}/${encodeURIComponent(id)}`, { body: { data } });
  if (json.code !== CODIGO_OK) throw new ZohoError(`Error actualizando ${reporte}/${id}`, json);
  return json.data;
}

/* Sube un archivo a un campo de archivo/imagen de un registro.
   POST /report/{reporte}/{id}/{campo}/upload (multipart, campo "file").
   En los campos multi-archivo, Zoho AGREGA el archivo: no reemplaza.
   ⚠ Sin verificar contra el Zoho real (el widget usaba el SDK
   PUBLISH.uploadFile, que hace lo mismo por dentro). */
async function uploadFile(reporte, id, campo, { buffer, nombre, mime }, reintento = false) {
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mime }), nombre);

  const res = await fetch(`${API_BASE}/report/${reporte}/${encodeURIComponent(id)}/${campo}/upload`, {
    method: "POST",
    headers: { Authorization: `Zoho-oauthtoken ${await obtenerToken()}` },
    body: form,
  });
  if (res.status === 401 && !reintento) {
    token = null;
    return uploadFile(reporte, id, campo, { buffer, nombre, mime }, true);
  }
  const json = await res.json().catch(() => ({}));
  if (json.code !== CODIGO_OK) throw new ZohoError(`Error subiendo ${nombre} a ${campo}`, json);
  return json.data;
}

/* ─── Caché para catálogos y tarifas ─── */
const cache = new Map(); // clave → { datos, expiraEn }

async function getRecordsCache(reporte, opciones = {}) {
  const clave = `${reporte}|${opciones.criteria || ""}`;
  const guardado = cache.get(clave);
  if (guardado && Date.now() < guardado.expiraEn) return guardado.datos;

  const datos = await getRecords(reporte, opciones);
  cache.set(clave, { datos, expiraEn: Date.now() + config.cacheCatalogosMs });
  return datos;
}

function limpiarCache(reporte) {
  for (const clave of cache.keys()) {
    if (!reporte || clave.startsWith(`${reporte}|`)) cache.delete(clave);
  }
}

/* ─── Utilidades para criterios ─── */
// Zoho no tiene parámetros preparados: todo valor de usuario que vaya dentro
// de un criteria debe pasar por aquí para no romper (o inyectar) la consulta.
function textoCriterio(valor) {
  return `"${String(valor).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function idCriterio(valor) {
  const s = String(valor);
  if (!/^\d+$/.test(s)) throw new DatoInvalido("ID inválido.");
  return s;
}

module.exports = {
  zohoConfigurado,
  getRecords,
  getRecordById,
  getRecordsCache,
  addRecord,
  updateRecord,
  uploadFile,
  limpiarCache,
  textoCriterio,
  idCriterio,
  ZohoError,
  DatoInvalido,
};
