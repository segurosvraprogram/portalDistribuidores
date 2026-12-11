/* ═══════════════════════════════════════════════
   CONSULTA DE CÉDULA (JCE)
   Usa la API de dominicantechnology.com, igual que el widget, pero
   desde el servidor: la API key vive en el .env (DGII_API_KEY) y
   nunca llega al navegador.

   Se usa el endpoint privado (POST /private/cedula), porque el
   público tiene un límite de 5 consultas diarias por IP.

   La API a veces devuelve la Ñ y los acentos mal codificados. Las
   funciones de abajo los reparan (mismo criterio que el widget).
═══════════════════════════════════════════════ */
const config = require("./config");

function jceConfigurado() {
  return Boolean(config.jce.apiKey);
}

/* UTF-8 si los bytes son UTF-8 válido; si no, Windows-1252 (Latin-1). */
function decodificarTexto(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

// Caracteres que Windows-1252 pone en 0x80–0x9F, para volver al byte original.
const CP1252_A_BYTE = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8A, "‹": 0x8B, "Œ": 0x8C, "Ž": 0x8E,
  "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9A, "›": 0x9B, "œ": 0x9C, "ž": 0x9E, "Ÿ": 0x9F };

const ENTIDADES_HTML = { ntilde: "ñ", Ntilde: "Ñ", aacute: "á", Aacute: "Á", eacute: "é", Eacute: "É", iacute: "í", Iacute: "Í",
  oacute: "ó", Oacute: "Ó", uacute: "ú", Uacute: "Ú", uuml: "ü", Uuml: "Ü", amp: "&", apos: "'", quot: '"', nbsp: " " };

function decodificarEntidadesHtml(texto) {
  return texto
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, nombre) => ENTIDADES_HTML[nombre] ?? m);
}

/* "MUÃ‘OZ" → "MUÑOZ" (doble codificación), "PE&#209;A" → "PEÑA",
   "¥" → "Ñ" (código de página DOS). */
function repararNombre(texto) {
  let t = String(texto || "").trim();
  if (/[ÃÂ]/.test(t)) {
    const bytes = [];
    let convertible = true;
    for (const ch of t) {
      const code = ch.charCodeAt(0);
      if (CP1252_A_BYTE[ch] != null) bytes.push(CP1252_A_BYTE[ch]);
      else if (code <= 0xFF) bytes.push(code);
      else { convertible = false; break; }
    }
    if (convertible) {
      try { t = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes)); } catch { /* no era doble codificación */ }
    }
  }
  return decodificarEntidadesHtml(t).replace(/¥/g, "Ñ").replace(/¤/g, "ñ").replace(/\s+/g, " ");
}

// "?" o "�" pegado a una letra = letra que la API perdió (casi siempre la Ñ)
function tieneLetrasPerdidas(nombre) {
  return /�|\p{L}\?|\?\p{L}/u.test(nombre || "");
}

/* El distribuidor solo puede corregir las letras perdidas ("?"/"�"):
   el resto del nombre tiene que quedar igual al oficial. */
function correccionValida(oficial, corregido) {
  if (corregido.length !== oficial.length) return false;
  for (let i = 0; i < oficial.length; i++) {
    const o = oficial[i], c = corregido[i];
    if (o === "?" || o === "�") { if (!/\p{L}/u.test(c)) return false; }
    else if (o !== c) return false;
  }
  return true;
}

/* Devuelve { encontrado, nombre, letrasPerdidas }.
   Lanza un error si la API no responde (para no confundirlo con
   "cédula no encontrada"). */
async function consultarCedula(cedula) {
  const res = await fetch(config.jce.url, {
    method: "POST",
    headers: { "X-API-Key": config.jce.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ cedula }),
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 404) return { encontrado: false };
  if (!res.ok) throw new Error(`La API de JCE respondió ${res.status}`);

  const json = JSON.parse(decodificarTexto(await res.arrayBuffer()));
  if (!json?.exito || !json?.data) return { encontrado: false };

  const nombre = `${repararNombre(json.data.nombre)} ${repararNombre(json.data.apellido)}`.trim();
  if (!nombre) return { encontrado: false };
  return { encontrado: true, nombre, letrasPerdidas: tieneLetrasPerdidas(nombre) };
}

module.exports = { jceConfigurado, consultarCedula, correccionValida, repararNombre, tieneLetrasPerdidas };
