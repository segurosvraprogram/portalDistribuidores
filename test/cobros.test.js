// Prueba de links de pago con Zoho y la API de cobros simulados.
// Uso: npm test  (o: node test/cobros.test.js)   (MANTENER=1 deja el servidor en 3456)
const path = require("path");
const http = require("http");
const P = process.argv[2] || path.join(__dirname, "..");

process.env.PORT = "3456";
process.env.SESSION_SECRET = "prueba";
process.env.CARGOS_PERMITIDOS = "100";
process.env.COBROS_API_URL = "http://127.0.0.1:3458/v1/comerciales/cobros/links";
process.env.COBROS_API_KEY = "llave-de-prueba";

/* ─── API de cobros simulada ─── */
const recibidos = [];
const estados = new Map(); let fallarCrear = false, sigLink = 1;
const pagados = { add: id => estados.set(id, "pagado") };
http.createServer((req, res) => {
  let body = "";
  req.on("data", d => body += d);
  req.on("end", () => {
    const enviar = (st, j) => { res.writeHead(st, { "Content-Type": "application/json" }); res.end(JSON.stringify(j)); };
    if (req.url === "/__simular") { const { id, estado } = JSON.parse(body); estados.set(id, estado); return enviar(200, { ok: true }); }
    if (req.headers.authorization !== "Bearer llave-de-prueba") return enviar(401, { message: "No autorizado" });
    recibidos.push({ metodo: req.method, url: req.url, body: body ? JSON.parse(body) : null });
    if (req.method === "POST" && req.url === "/v1/comerciales/cobros/links") {
      if (fallarCrear) return enviar(422, { message: "monto inválido" });
      const id = `lnk_${sigLink++}`;
      return enviar(201, { ok: true, data: { id, url: `https://pagos.test/${id}`, estado: "pendiente" } });
    }
    const m = req.url.match(/^\/v1\/comerciales\/cobros\/links\/(.+)$/);
    if (req.method === "GET" && m) return enviar(200, { ok: true, data: { id: m[1], estado: estados.get(m[1]) || "pendiente" } });
    enviar(404, { message: "no existe" });
  });
}).listen(3458);

/* ─── Zoho simulado ─── */
const zoho = require(path.join(P, "server/zoho.js"));
const db = {
  M_dulo_Colaboradores_Report: [
    { ID: "1", Email: "dist@x.com", Secret_code: "abc", Nombre: { first_name: "Dist", last_name: "Uno" }, Posici_n_y_o_Cargo: { ID: "100", display_value: "Distribuidor" }, Colaborador_Estado: true },
  ],
  Tipos_de_seguros_Report: [
    { ID: "10", Tipo_de_seguro: "Seguro de Ley", Estado: true },
    { ID: "12", Tipo_de_seguro: "Seguro Full", Estado: true },
  ],
  Tipos_de_veh_culo_Report: [{ ID: "20", Tipo_de_ve: "Automóvil", Estado: true }],
  Tipo_de_uso_de_veh_culo_Report: [{ ID: "30", Uso: "Privado" }],
  Aseguradoras_Report: [{ ID: "70", Nombre_Aseguradora: "Seguros Uno", Habilitado: true }],
  A_ade_beneficios_Report: [],
  Coberturas_x_tipo_de_veh_culo_Report: [],
  Contactos_Report: [
    { ID: "50", C_dula_de_identidad: "001-0000000-1", Nombre_completo: "Ana Pérez", Tel_fono: "+1 8095551234", Correo_eletr_nico: "ana@x.com", Vendedor: { ID: "1" } },
  ],
  Panel_de_vendedor_autorizado_Report: [
    { ID: "81", De_cotizaci_n: "COT-LEY-REV", Estado: "En revisión", Cliente: "Ana Pérez", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" }, Prima: "1541.03" },
    { ID: "82", De_cotizaci_n: "COT-LEY-GUARD", Estado: "Guardada", Cliente: "Ana Pérez", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" }, Prima: "3000" },
    { ID: "83", De_cotizaci_n: "COT-FULL-COT", Estado: "Cotizado", Cliente: "Ana Pérez", Tipos_de_seguros: { display_value: "Seguro Full" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" }, Prima: "45000" },
    { ID: "84", De_cotizaci_n: "COT-FULL-SINPRIMA", Estado: "Cotizado", Cliente: "Ana Pérez", Tipos_de_seguros: { display_value: "Seguro Full" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" } },
    { ID: "85", De_cotizaci_n: "COT-AJENA", Estado: "En revisión", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "2" }, Prima: "3000" },
    { ID: "86", De_cotizaci_n: "COT-FALLA-API", Estado: "En revisión", Cliente: "Ana Pérez", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" }, Prima: "2000" },
  ],
};
let falloZoho = false;
const escritos = [];
function cumple(r, criteria) {
  if (!criteria) return true;
  return criteria.split(/\s*\|\|\s*/).some(o => o.split(/\s*&&\s*/).every(cond => {
    const m = cond.replace(/[()]/g, "").match(/^\s*(\w+)\s*==\s*(.+?)\s*$/);
    const v = m[2].replace(/^"|"$/g, "");
    const campo = r[m[1]];
    return String(campo && typeof campo === "object" ? campo.ID : campo) === v;
  }));
}
Object.assign(zoho, {
  zohoConfigurado: () => true,
  getRecords: async (rep, { criteria } = {}) => (db[rep] || []).filter(r => cumple(r, criteria)),
  getRecordsCache: async rep => db[rep] || [],
  getRecordById: async (rep, id) => (db[rep] || []).find(r => r.ID === String(id)) || null,
  updateRecord: async (rep, id, data) => {
    if (falloZoho) throw new zoho.ZohoError("Zoho caído", { code: 500 });
    Object.assign(db[rep].find(r => r.ID === id), data); escritos.push({ id, data }); return {};
  },
});
require(path.join(P, "server/index.js"));

const BASE = "http://localhost:3456/api";
let cookie = "";
async function llamar(metodo, ruta, body) {
  const res = await fetch(BASE + ruta, { method: metodo, headers: { ...(body ? { "Content-Type": "application/json" } : {}), cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}
let fallos = 0;
function ok(cond, nombre, extra) { console.log(`${cond ? "✔" : "✘"} ${nombre}`); if (!cond) { fallos++; if (extra !== undefined) console.log("   ", JSON.stringify(extra)?.slice(0, 700)); } }
const reg = id => db.Panel_de_vendedor_autorizado_Report.find(r => r.ID === id);

if (!process.env.MANTENER) (async () => {
  await new Promise(r => setTimeout(r, 400));
  let r = await llamar("POST", "/login", { correo: "dist@x.com", codigo: "abc" }); ok(r.status === 200, "login", r);
  r = await llamar("GET", "/catalogos"); ok(r.json.cobrosDisponible === true, "catálogos dicen que los links están activos");

  r = await llamar("POST", "/cotizaciones/81/link-pago");
  const enviado = recibidos.find(x => x.metodo === "POST");
  ok(r.status === 201 && r.json.linkPago === "https://pagos.test/lnk_1" && r.json.pagoId === "lnk_1" && r.json.pagado === false, "Ley en revisión → crea el link", r);
  ok(enviado?.body.monto === 1541.03 && enviado.body.itbis === 0 && enviado.body.cliente_nombre === "Ana Pérez" && enviado.body.referencia === "COT-LEY-REV" && /COT-LEY-REV/.test(enviado.body.concepto), "body enviado: concepto, monto (de Zoho), itbis, cliente_nombre, referencia", enviado);
  const guardada = JSON.parse(reg("81").Respuesta_link_de_pago || "null");
  ok(reg("81").Link_de_pago === "https://pagos.test/lnk_1" && guardada?.id === "lnk_1" && guardada.respuestaCreacion?.data?.url, "se guarda en Zoho el link y la respuesta COMPLETA de la API", reg("81"));

  const antes = recibidos.length;
  r = await llamar("POST", "/cotizaciones/81/link-pago");
  ok(r.status === 200 && r.json.yaExistia && recibidos.length === antes, "segundo intento → devuelve el mismo link sin crear otro", r);

  r = await llamar("POST", "/cotizaciones/81/link-pago/verificar");
  ok(r.status === 200 && r.json.pagado === false && r.json.pagoEstado === "pendiente", "verificar sin pagar → pendiente", r);
  pagados.add("lnk_1");
  r = await llamar("POST", "/cotizaciones/81/link-pago/verificar");
  const tras = JSON.parse(reg("81").Respuesta_link_de_pago);
  ok(r.json.pagado === true && tras.pagado === true && tras.respuestaVerificacion?.data?.estado === "pagado" && tras.respuestaCreacion && tras.verificadoEn, "verificar pagado → pagado:true y se guarda la respuesta de la verificación (sin perder la de creación)", tras);
  r = await llamar("GET", "/cotizaciones");
  ok(r.json.find(c => c.id === "81")?.pagado === true, "la lista muestra la cotización como pagada");

  r = await llamar("POST", "/cotizaciones/82/link-pago"); ok(r.status === 400, "Ley todavía Guardada (sin proceder a emitir) → 400", r.json);
  r = await llamar("POST", "/cotizaciones/83/link-pago"); ok(r.status === 201 && recibidos.at(-1).body.monto === 45000, "Full Cotizado con prima → crea el link", r.json);
  r = await llamar("POST", "/cotizaciones/84/link-pago"); ok(r.status === 400, "Full sin prima → 400", r.json);
  r = await llamar("POST", "/cotizaciones/85/link-pago"); ok(r.status === 404, "cotización de otro distribuidor → 404", r.json);
  r = await llamar("POST", "/cotizaciones/85/link-pago/verificar"); ok(r.status === 404, "verificar la de otro → 404", r.json);
  r = await llamar("POST", "/cotizaciones/82/link-pago/verificar"); ok(r.status === 400, "verificar sin link → 400", r.json);

  fallarCrear = true;
  r = await llamar("POST", "/cotizaciones/86/link-pago");
  ok(r.status === 502 && /monto inválido/.test(r.json.error) && !reg("86").Link_de_pago, "la API rechaza → 502 con su mensaje y nada guardado", r.json);
  fallarCrear = false; falloZoho = true;
  r = await llamar("POST", "/cotizaciones/86/link-pago");
  ok(r.status === 502 && /^https:\/\/pagos\.test\//.test(r.json.linkPago), "link creado pero Zoho falla → se devuelve el link para no perderlo", r.json);
  falloZoho = false;

  const creadosAntes = recibidos.filter(x => x.metodo === "POST").length;
  const [a, b] = await Promise.all([llamar("POST", "/cotizaciones/86/link-pago"), llamar("POST", "/cotizaciones/86/link-pago")]);
  ok(recibidos.filter(x => x.metodo === "POST").length === creadosAntes + 1 && [a.status, b.status].includes(201) && a.json.linkPago === (b.json.linkPago || a.json.linkPago),
    "doble clic al generar → se crea UN solo link", [a.status, b.status]);

  console.log("\n— Revisión automática —");
  // 83 (Full) y 86 tienen links pendientes; 81 ya está pagada
  const link83 = reg("83").Link_de_pago.split("/").pop(), link86 = reg("86").Link_de_pago.split("/").pop();
  const antesRev = recibidos.length;
  r = await llamar("POST", "/cotizaciones/pagos/revisar");
  ok(r.status === 200 && r.json.revisadas === 0 && recibidos.length === antesRev, "recién verificadas (menos de 90 s) → no se vuelven a consultar", r.json);
  // Simula que pasó el tiempo
  const rutaCot = require.resolve(path.join(P, "server/routes/cotizaciones.js"));
  const ahoraReal = Date.now; Date.now = () => ahoraReal() + 5 * 60 * 1000;
  estados.set(link83, "PAGADO"); estados.set(link86, "vencido");
  const escritosAntes = escritos.length;
  r = await llamar("POST", "/cotizaciones/pagos/revisar");
  const cambio83 = r.json.cambios?.find(c => c.id === "83"), cambio86 = r.json.cambios?.find(c => c.id === "86");
  ok(r.json.revisadas === 2 && cambio83?.estadoPago === "pagado" && cambio86?.estadoPago === "vencido", "revisión automática detecta pagado y vencido (y no consulta la que ya estaba pagada)", r.json);
  ok(escritos.length === escritosAntes + 2 && JSON.parse(reg("83").Respuesta_link_de_pago).respuestaVerificacion.data.estado === "PAGADO", "guarda en Zoho la respuesta de los que cambiaron", reg("83").Respuesta_link_de_pago);
  Date.now = () => ahoraReal() + 10 * 60 * 1000;
  r = await llamar("POST", "/cotizaciones/pagos/revisar");
  ok(r.json.revisadas === 0, "las pagadas y vencidas ya no se consultan más", r.json);
  Date.now = ahoraReal;

  estados.set(link83, "pendiente");
  r = await llamar("POST", "/cotizaciones/83/link-pago/verificar");
  ok(r.json.estadoPago === "pagado", "un pago procesado nunca vuelve a pendiente", r.json);

  const antesNuevo = recibidos.filter(x => x.metodo === "POST").length;
  r = await llamar("POST", "/cotizaciones/86/link-pago");
  const resp86 = JSON.parse(reg("86").Respuesta_link_de_pago);
  ok(r.status === 201 && r.json.estadoPago === "pendiente" && recibidos.filter(x => x.metodo === "POST").length === antesNuevo + 1 && resp86.linkAnterior?.id === link86, "link vencido → se puede generar uno nuevo (y se guarda el anterior)", r.json);

  r = await llamar("GET", "/cotizaciones");
  const e = Object.fromEntries(r.json.map(c => [c.numero, c.estadoPago]));
  ok(e["COT-LEY-REV"] === "pagado" && e["COT-FULL-COT"] === "pagado" && e["COT-FALLA-API"] === "pendiente" && e["COT-LEY-GUARD"] === "", "la lista trae el estado del pago de cada una", e);

  console.log(fallos ? `\n${fallos} FALLO(S)` : "\nTodo OK");
  process.exit(fallos ? 1 : 0);
})();
