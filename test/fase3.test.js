// Prueba de la Fase 3 (JCE + proceder a emitir) con Zoho y JCE simulados.
// Uso: npm test  (o: node test/fase3.test.js)   (MANTENER=1 deja el servidor corriendo)
const path = require("path");
const http = require("http");
const P = process.argv[2] || path.join(__dirname, "..");
process.env.PORT = "3456";
process.env.SESSION_SECRET = "prueba";
process.env.CARGOS_PERMITIDOS = "100";
process.env.CARGOS_ADMIN = "999";
process.env.DGII_API_KEY = "clave-de-prueba";
process.env.DGII_API_URL = "http://127.0.0.1:3457/cedula";

/* ─── JCE simulada ─── */
const RESPUESTAS_JCE = {
  "00300000003": Buffer.from(JSON.stringify({ exito: true, data: { nombre: "JUAN", apellido: "GÓMEZ" } }), "utf8"),
  // Latin-1 / Windows-1252 (no es UTF-8 válido)
  "00400000004": Buffer.from(JSON.stringify({ exito: true, data: { nombre: "ANA", apellido: "MUÑOZ" } }), "latin1"),
  "00500000005": Buffer.from(JSON.stringify({ exito: true, data: { nombre: "LUIS", apellido: "MU?OZ" } }), "utf8"),
  // Doble codificación
  "00600000006": Buffer.from(JSON.stringify({ exito: true, data: { nombre: "ROSA", apellido: "PEÃ‘A" } }), "utf8"),
};
let llamadasJCE = 0, claveRecibida = "";
http.createServer((req, res) => {
  let cuerpo = "";
  req.on("data", c => cuerpo += c);
  req.on("end", () => {
    llamadasJCE++;
    claveRecibida = req.headers["x-api-key"];
    const { cedula } = JSON.parse(cuerpo || "{}");
    const r = RESPUESTAS_JCE[cedula];
    if (!r) { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ exito: false })); }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(r);
  });
}).listen(3457);

/* ─── Zoho simulado ─── */
const zoho = require(path.join(P, "server/zoho.js"));
const db = {
  M_dulo_Colaboradores_Report: [
    { ID: "1", Email: "dist@x.com", Secret_code: "abc", Nombre: { first_name: "Dist", last_name: "Uno" }, Posici_n_y_o_Cargo: { ID: "100", display_value: "Distribuidor" }, Colaborador_Estado: true },
  ],
  Tipos_de_seguros_Report: [
    { ID: "10", Tipo_de_seguro: "Seguro de Ley", Estado: true },
    { ID: "11", Tipo_de_seguro: "Ley + Extensión", Estado: true },
    { ID: "12", Tipo_de_seguro: "Seguro Full", Estado: true },
  ],
  Tipos_de_veh_culo_Report: [{ ID: "20", Tipo_de_ve: "Automóvil", Estado: true }],
  Tipo_de_uso_de_veh_culo_Report: [{ ID: "30", Uso: "Privado" }],
  Aseguradoras_Report: [{ ID: "70", Nombre_Aseguradora: "Seguros Uno", Habilitado: true }, { ID: "71", Nombre_Aseguradora: "Apagada", Habilitado: false }],
  A_ade_beneficios_Report: [],
  Coberturas_x_tipo_de_veh_culo_Report: [{ Tipo_de_veh_culo: { ID: "20" }, Tipo_de_seguro: { ID: "10" }, Monto: "3000" }],
  Contactos_Report: [
    { ID: "50", C_dula_de_identidad: "001-0000000-1", Nombre_completo: "Ana Pérez", Tel_fono: "+1 8095551234", Correo_eletr_nico: "ana@x.com", Vendedor: { ID: "1" } },
    { ID: "52", C_dula_de_identidad: "008-0000000-8", Nombre_completo: "Sin Correo", Tel_fono: "+1 8095551234", Correo_eletr_nico: "", Vendedor: { ID: "1" } },
  ],
  Panel_de_vendedor_autorizado_Report: [
    { ID: "61", De_cotizaci_n: "COT-AJENA", Estado: "Guardada", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "2" }, Contacto: { ID: "50" } },
    { ID: "62", De_cotizaci_n: "COT-LEYEXT", Estado: "Guardada", Cliente: "Ana Pérez", Marca: "Toyota", Modelo: "Corolla", A_o: "2022", Tipos_de_seguros: { display_value: "Ley + Extensión" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" } },
    { ID: "63", De_cotizaci_n: "COT-LEY", Estado: "Guardada", Cliente: "Ana Pérez", Marca: "Honda", Modelo: "Civic", A_o: "2020", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" }, Prima: "3000" },
    { ID: "64", De_cotizaci_n: "COT-FULL-OK", Estado: "Cotizado", Cliente: "Ana Pérez", Marca: "Kia", Modelo: "Sportage", A_o: "2024", Tipos_de_seguros: { display_value: "Seguro Full" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" }, Valor_Asegurado: "1500000" },
    { ID: "65", De_cotizaci_n: "COT-FULL-GUARD", Estado: "Guardada", Tipos_de_seguros: { display_value: "Seguro Full" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" } },
    { ID: "66", De_cotizaci_n: "COT-SINCORREO", Estado: "Guardada", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "1" }, Contacto: { ID: "52" } },
    { ID: "67", De_cotizaci_n: "COT-FALLA", Estado: "Guardada", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" } },
    { ID: "69", De_cotizaci_n: "COT-DOBLE", Estado: "Guardada", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" } },
    { ID: "68", De_cotizaci_n: "COT-DECLINADA", Estado: "Declinada", Motivo_de_declinaci_n: "Foto borrosa", Tipos_de_seguros: { display_value: "Seguro de Ley" }, Vendedor: { ID: "1" }, Contacto: { ID: "50" } },
  ],
};
const FORM_A_REPORTE = { Contactos: "Contactos_Report", Panel_de_vendedor_autorizado: "Panel_de_vendedor_autorizado_Report" };
let sigId = 1000;
const escritos = [];
const subidas = [];

function cumple(r, criteria) {
  if (!criteria) return true;
  return criteria.split(/\s*\|\|\s*/).some(o => o.split(/\s*&&\s*/).every(cond => {
    const m = cond.replace(/[()]/g, "").match(/^\s*(\w+)\s*==\s*(.+?)\s*$/);
    const v = m[2].replace(/^"|"$/g, "").replace(/\\"/g, '"');
    const campo = r[m[1]];
    return String(campo && typeof campo === "object" ? campo.ID : campo) === v;
  }));
}

Object.assign(zoho, {
  zohoConfigurado: () => true,
  getRecords: async (rep, { criteria } = {}) => (db[rep] || []).filter(r => cumple(r, criteria)),
  getRecordsCache: async rep => db[rep] || [],
  getRecordById: async (rep, id) => (db[rep] || []).find(r => r.ID === String(id)) || null,
  addRecord: async (form, data) => {
    const ID = String(sigId++);
    const reg = { ID, ...data, Vendedor: { ID: data.Vendedor } };
    // Como Zoho real: los lookups vuelven con { ID, display_value }
    if (data.Tipos_de_seguros) reg.Tipos_de_seguros = { ID: data.Tipos_de_seguros, display_value: db.Tipos_de_seguros_Report.find(t => t.ID === data.Tipos_de_seguros)?.Tipo_de_seguro };
    if (data.Contacto) reg.Contacto = { ID: data.Contacto };
    db[FORM_A_REPORTE[form]].push(reg);
    escritos.push({ form, data });
    return { ID };
  },
  updateRecord: async (rep, id, data) => { Object.assign(db[rep].find(r => r.ID === id), data); escritos.push({ rep, id, data }); return {}; },
  uploadFile: async (rep, id, campo, a) => {
    await new Promise(r => setTimeout(r, 30));
    if (/falla/.test(a.nombre)) throw new zoho.ZohoError("Error simulado", { code: 2945 });
    subidas.push({ rep, id, campo, nombre: a.nombre, mime: a.mime, bytes: a.buffer.length });
    return {};
  },
});

require(path.join(P, "server/index.js"));

/* ─── Cliente HTTP ─── */
const BASE = "http://localhost:3456/api";
let cookie = "";
async function llamar(metodo, ruta, body) {
  const esForm = body instanceof FormData;
  const res = await fetch(BASE + ruta, {
    method: metodo,
    headers: { ...(esForm || !body ? {} : { "Content-Type": "application/json" }), cookie },
    body: esForm ? body : body ? JSON.stringify(body) : undefined,
  });
  const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}
let fallos = 0;
function ok(cond, nombre, extra) { console.log(`${cond ? "✔" : "✘"} ${nombre}`); if (!cond) { fallos++; if (extra !== undefined) console.log("   ", JSON.stringify(extra)?.slice(0, 600)); } }

const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(2000, 1)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(3000, 2)]);
const TXT = Buffer.from("no soy una imagen");
const FOTOS = require(path.join(P, "public/reglas.js")).FOTOS_INSPECCION;

function formulario({ fotos = FOTOS.map(f => f.key), fotoMala, docs = [["matricula.pdf", PDF]], extra = {} } = {}) {
  const fd = new FormData();
  Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
  fotos.forEach(k => fd.append(k, new Blob([k === fotoMala ? TXT : JPG], { type: "image/jpeg" }), `${k}.jpg`));
  docs.forEach(([n, b]) => fd.append("documentos", new Blob([b]), n));
  return fd;
}
const estadoDe = id => db.Panel_de_vendedor_autorizado_Report.find(r => r.ID === id).Estado;

if (!process.env.MANTENER) (async () => {
  await new Promise(r => setTimeout(r, 400));
  let r;
  r = await llamar("POST", "/login", { correo: "dist@x.com", codigo: "abc" }); ok(r.status === 200, "login", r);

  console.log("\n— Consulta de cédula (JCE) —");
  r = await llamar("GET", "/catalogos"); ok(r.json.jceDisponible === true && r.json.aseguradoras.length === 1, "catálogos dicen que la JCE está activa (y solo aseguradoras habilitadas)", r.json);
  r = await llamar("POST", "/clientes/consultar-cedula", { cedula: "003-0000000-3" });
  ok(r.status === 200 && r.json.nombre === "JUAN GÓMEZ" && !r.json.letrasPerdidas, "cédula UTF-8 → JUAN GÓMEZ", r.json);
  ok(claveRecibida === "clave-de-prueba", "la API key la manda el servidor (no el navegador)");
  r = await llamar("POST", "/clientes/consultar-cedula", { cedula: "00400000004" }); ok(r.json?.nombre === "ANA MUÑOZ", "respuesta en Latin-1 → MUÑOZ bien escrito", r.json);
  r = await llamar("POST", "/clientes/consultar-cedula", { cedula: "00600000006" }); ok(r.json?.nombre === "ROSA PEÑA", "doble codificación (PEÃ‘A) → PEÑA", r.json);
  r = await llamar("POST", "/clientes/consultar-cedula", { cedula: "00500000005" }); ok(r.json?.letrasPerdidas === true, "letras perdidas (MU?OZ) se marcan para corregir", r.json);
  r = await llamar("POST", "/clientes/consultar-cedula", { cedula: "00900000009" }); ok(r.status === 404, "cédula inexistente → 404", r.json);
  r = await llamar("POST", "/clientes/consultar-cedula", { cedula: "123" }); ok(r.status === 400, "cédula corta → 400 sin llamar a la JCE", r.json);

  const cli = { telefono: "8095550000", correo: "c@x.com", direccion: "Calle" };
  r = await llamar("POST", "/clientes", { ...cli, cedula: "00300000003", nombre: "Nombre Inventado" });
  ok(r.status === 201 && r.json.nombre === "JUAN GÓMEZ", "al guardar se usa el nombre oficial, no el que manda el navegador", r.json);
  ok(escritos.at(-1).data.Nombre_completo.first_name === "JUAN", "Zoho recibe el nombre oficial", escritos.at(-1).data);
  r = await llamar("POST", "/clientes", { ...cli, cedula: "00500000005", nombre: "LUIS PEREZ" });
  ok(r.status === 400 && r.json.errores?.nombre, "corrección que cambia otras letras → rechazada", r.json);
  r = await llamar("POST", "/clientes", { ...cli, cedula: "00500000005", nombre: "LUIS MU?OZ" });
  ok(r.status === 400 && r.json.errores?.nombre, "sin corregir el ? → rechazado", r.json);
  r = await llamar("POST", "/clientes", { ...cli, cedula: "00500000005", nombre: "LUIS MUÑOZ" });
  ok(r.status === 201 && r.json.nombre === "LUIS MUÑOZ", "corrección válida de la Ñ → aceptada", r.json);
  r = await llamar("POST", "/clientes", { ...cli, cedula: "00900000009", nombre: "Quien Sea" });
  ok(r.status === 400 && r.json.errores?.cedula, "cédula que no existe en JCE → no se crea", r.json);

  console.log("\n— Proceder a emitir —");
  r = await llamar("GET", "/cotizaciones"); ok(r.json.length === 8, "lista solo las propias", r.json?.length);

  const [d1, d2] = await Promise.all([
    llamar("POST", "/cotizaciones/69/proceder-a-emitir", formulario({ fotos: [] })),
    llamar("POST", "/cotizaciones/69/proceder-a-emitir", formulario({ fotos: [] })),
  ]);
  ok([d1.status, d2.status].sort().join() === "200,409" && subidas.filter(s => s.id === "69").length === 1, "doble clic: un envío pasa y el otro se rechaza (sin duplicar archivos)", [d1, d2]);

  r = await llamar("POST", "/cotizaciones/62/proceder-a-emitir", formulario({ fotos: [], docs: [] }));
  ok(r.status === 400 && Object.keys(r.json.errores).length === 15, "Ley+Ext sin nada → 14 fotos + documentos faltantes", r.json);
  r = await llamar("POST", "/cotizaciones/62/proceder-a-emitir", formulario({ fotoMala: "foto_frente" }));
  ok(r.status === 400 && r.json.errores?.foto_frente && Object.keys(r.json.errores).length === 1, "un texto disfrazado de .jpg → rechazado por su contenido", r.json);
  r = await llamar("POST", "/cotizaciones/62/proceder-a-emitir", formulario({ docs: [["virus.pdf", TXT]] }));
  ok(r.status === 400 && r.json.errores?.documentos, "documento que no es imagen ni PDF → rechazado", r.json);
  ok(!subidas.some(s => s.id === "62") && estadoDe("62") === "Guardada", "con errores no se sube nada ni cambia el estado");

  r = await llamar("POST", "/cotizaciones/62/proceder-a-emitir", formulario({ docs: [["matrícula 2024.pdf", PDF], ["cédula.jpg", JPG]] }));
  ok(r.status === 200 && r.json.estado === "En revisión" && r.json.archivosSubidos === 16, "Ley+Ext completa → En revisión (16 archivos)", r.json);
  const s62 = subidas.filter(s => s.id === "62");
  ok(s62.filter(s => s.campo === "Imagenes_de_inspecci_n").length === 10 && s62.filter(s => s.campo === "Imagenes_de_inspecci_n_2").length === 4,
     "fotos repartidas: 10 en el primer campo, 4 en el segundo", s62.map(s => s.campo));
  ok(s62.filter(s => s.campo === "Documentos").map(s => s.nombre).join() === "matricula_2024.pdf,cedula.jpg", "documentos con nombre limpio y tipo real", s62.filter(s => s.campo === "Documentos"));
  ok(estadoDe("62") === "En revisión" && escritos.at(-1).data.Estado === "En revisión" && !("registrado" in escritos.at(-1).data), "Zoho: estado En revisión (sin tocar registrado en Ley)", escritos.at(-1));
  r = await llamar("POST", "/cotizaciones/62/proceder-a-emitir", formulario());
  ok(r.status === 400, "no se puede enviar dos veces", r.json);

  r = await llamar("POST", "/cotizaciones/63/proceder-a-emitir", formulario({ fotos: [] }));
  ok(r.status === 200 && subidas.filter(s => s.id === "63").length === 1, "Seguro de Ley: solo documentos, sin fotos", r.json);

  r = await llamar("POST", "/cotizaciones/64/proceder-a-emitir", formulario({ extra: { aseguradoraId: "71", montoFull: "0" } }));
  ok(r.status === 400 && r.json.errores?.aseguradora && r.json.errores?.montoFull, "Full con aseguradora deshabilitada y monto 0 → rechazado", r.json);
  r = await llamar("POST", "/cotizaciones/64/proceder-a-emitir", formulario({ extra: { aseguradoraId: "70", montoFull: "45,250.555" } }));
  const e64 = escritos.at(-1).data;
  ok(r.status === 200 && e64.Aseguradora === "70" && e64.Prima === 45250.56 && e64.registrado === false && e64.Estado === "En revisión",
     "Full Cotizado → En revisión con aseguradora, prima y registrado=false", { r: r.json, e64 });
  r = await llamar("POST", "/cotizaciones/65/proceder-a-emitir", formulario());
  ok(r.status === 400 && /Cotizado/.test(r.json.error), "Full todavía no cotizado → no se puede emitir", r.json);

  r = await llamar("POST", "/cotizaciones/66/proceder-a-emitir", formulario({ fotos: [] }));
  ok(r.status === 400 && /correo/.test(r.json.error), "cliente sin correo → no se puede emitir", r.json);
  r = await llamar("POST", "/cotizaciones/61/proceder-a-emitir", formulario());
  ok(r.status === 404, "cotización de otro distribuidor → 404", r.json);
  r = await llamar("POST", "/cotizaciones/68/proceder-a-emitir", formulario({ fotos: [] }));
  ok(r.status === 200, "Declinada → se puede reintentar", r.json);

  r = await llamar("POST", "/cotizaciones/67/proceder-a-emitir", formulario({ fotos: [], docs: [["bien.pdf", PDF], ["falla.pdf", PDF]] }));
  ok(r.status === 502 && r.json.fallidos?.join() === "falla.pdf" && estadoDe("67") === "Guardada", "si falla una subida → 502, dice cuál, y NO cambia el estado", r.json);

  r = await llamar("POST", "/cotizaciones/67/proceder-a-emitir", formulario({ fotos: [], docs: [["grande.pdf", Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)])]] }));
  ok(r.status === 400 && /10 MB/.test(r.json.error), "archivo de más de 10 MB → 400", r.json);
  const fdRaro = formulario({ fotos: [] }); fdRaro.append("campo_inventado", new Blob([JPG]), "x.jpg");
  r = await llamar("POST", "/cotizaciones/67/proceder-a-emitir", fdRaro);
  ok(r.status === 400, "archivo en un campo que no existe → 400", r.json);

  console.log(`\n(llamadas a la JCE simulada: ${llamadasJCE})`);
  console.log(fallos ? `\n${fallos} FALLO(S)` : "\nTodo OK");
  process.exit(fallos ? 1 : 0);
})();
