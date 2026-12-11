/* Utilidades de formato para leer y escribir en Zoho. */

// La EC2 corre en UTC: la fecha "de hoy" se calcula en hora de República
// Dominicana, si no una cotización de las 9 p. m. quedaría con fecha de mañana.
const ZONA = "America/Santo_Domingo";

// Formato dd-mm-aaaa, el mismo que usa el widget al escribir en Zoho
function hoyZoho() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, day: "2-digit", month: "2-digit", year: "numeric" })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.day}-${p.month}-${p.year}`;
}

function hoyCompacto() {
  const [dd, mm, yyyy] = hoyZoho().split("-");
  return `${yyyy.slice(-2)}${mm}${dd}`;
}

// Número de cotización (Zoho no lo genera): COT-AAMMDD-XXXX, igual que el widget
function numeroCotizacion() {
  return `COT-${hoyCompacto()}-${Math.floor(1000 + Math.random() * 9000)}`;
}

const MESES = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// Zoho devuelve fechas como "11-12-2026" o "11-Dec-2026" (según la app) → "2026-12-11"
function fechaISO(valor) {
  const m = String(valor || "").match(/^(\d{1,2})-([A-Za-z]{3}|\d{1,2})-(\d{4})/);
  if (!m) return null;
  const mes = /\d/.test(m[2]) ? Number(m[2]) : MESES[m[2].toLowerCase()];
  if (!mes) return null;
  return `${m[3]}-${String(mes).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

// Campo "Name" de Zoho: { first_name, last_name }
function nombreZoho(nombre) {
  const [primero, ...resto] = String(nombre || "").trim().split(/\s+/);
  return { first_name: primero || "", last_name: resto.join(" ") || primero || "" };
}

function textoDe(campo) {
  if (campo == null) return "";
  if (typeof campo !== "object") return String(campo);
  return campo.display_value || campo.zc_display_value
    || [campo.first_name, campo.last_name].filter(Boolean).join(" ")
    || campo.address_line_1 || "";
}

function soloDigitos(v) {
  return String(v || "").replace(/\D/g, "");
}

module.exports = { hoyZoho, numeroCotizacion, fechaISO, nombreZoho, textoDe, soloDigitos };
