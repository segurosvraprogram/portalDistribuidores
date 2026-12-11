// Prueba del portal con un Zoho simulado en memoria.
// Uso: npm test  (o: node test/fase2.test.js)
const path = require("path");
const P = process.argv[2] || path.join(__dirname, "..");
process.env.PORT = "3456";
process.env.SESSION_SECRET = "prueba";
process.env.CARGOS_PERMITIDOS = "100";
process.env.CARGOS_ADMIN = "999";

const zoho = require(path.join(P, "server/zoho.js"));
const db = {
  M_dulo_Colaboradores_Report: [
    { ID: "1", Email: "dist@x.com", Secret_code: "abc", Nombre: { first_name: "Dist", last_name: "Uno" }, Posici_n_y_o_Cargo: { ID: "100", display_value: "Distribuidor" }, Colaborador_Estado: true },
    { ID: "2", Email: "otro@x.com", Secret_code: "zzz", Nombre: "Otro", Posici_n_y_o_Cargo: { ID: "100" }, Colaborador_Estado: true },
  ],
  Tipos_de_seguros_Report: [
    { ID: "10", Tipo_de_seguro: "Seguro de Ley", Estado: true },
    { ID: "11", Tipo_de_seguro: "Ley + Extensión", Estado: true },
    { ID: "12", Tipo_de_seguro: "Seguro Full", Estado: true },
    { ID: "13", Tipo_de_seguro: "Viejo", Estado: false },
  ],
  Tipos_de_veh_culo_Report: [{ ID: "20", Tipo_de_ve: "Automóvil", Estado: true }, { ID: "21", Tipo_de_ve: "Motocicleta", Estado: true }],
  Tipo_de_uso_de_veh_culo_Report: [{ ID: "30", Uso: "Privado" }, { ID: "31", Uso: "Público" }],
  Aseguradoras_Report: [],
  A_ade_beneficios_Report: [{ ID: "40", Producto: "Grúa", Monto: "500", Estado: true }, { ID: "41", Producto: "Inactivo", Monto: "1", Estado: false }],
  Coberturas_x_tipo_de_veh_culo_Report: [
    { Tipo_de_veh_culo: { ID: "20" }, Tipo_de_seguro: { ID: "10" }, Cilindraje_desde: "", Cilindraje_hasta: "", Monto: "3000" },
    { Tipo_de_veh_culo: { ID: "20" }, Tipo_de_seguro: { ID: "11" }, Cilindraje_desde: "", Cilindraje_hasta: "", Monto: "8000" },
    { Tipo_de_veh_culo: { ID: "21" }, Tipo_de_seguro: { ID: "10" }, Cilindraje_desde: "0", Cilindraje_hasta: "150", Monto: "1000" },
    { Tipo_de_veh_culo: { ID: "21" }, Tipo_de_seguro: { ID: "10" }, Cilindraje_desde: "151", Cilindraje_hasta: "", Monto: "1800" },
  ],
  Contactos_Report: [
    { ID: "50", C_dula_de_identidad: "001-0000000-1", Nombre_completo: { first_name: "Ana", last_name: "Pérez" }, Tel_fono: "+1 8095551234", Correo_eletr_nico: "ana@x.com", Direcci_n_de_domicilio: { address_line_1: "Calle 1" }, Vendedor: { ID: "1" } },
    { ID: "51", C_dula_de_identidad: "00200000002", Nombre_completo: "Ajeno", Vendedor: { ID: "2" } },
  ],
  Panel_de_vendedor_autorizado_Report: [
    { ID: "60", De_cotizaci_n: "COT-1", Fecha_registrado: "01-12-2026", Estado: "Guardada", Cliente: { first_name: "Ana", last_name: "Pérez" }, Tipos_de_seguros: { ID: "12", display_value: "Seguro Full" }, Vendedor: { ID: "1" }, Valor_Asegurado: "900000" },
    { ID: "61", De_cotizaci_n: "COT-2", Estado: "Guardada", Tipos_de_seguros: { ID: "12", display_value: "Seguro Full" }, Vendedor: { ID: "2" } },
  ],
};
const FORM_A_REPORTE = { Contactos: "Contactos_Report", Panel_de_vendedor_autorizado: "Panel_de_vendedor_autorizado_Report" };
let sigId = 1000;
const escritos = [];

// Evaluador mínimo de los criteria que usa el portal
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
    const reg = { ID, ...data };
    for (const k of Object.keys(reg)) if (typeof reg[k] === "string" && /^\d+$/.test(reg[k]) && ["Vendedor", "Contacto"].includes(k)) reg[k] = { ID: reg[k] };
    db[FORM_A_REPORTE[form]].push(reg);
    escritos.push({ form, data });
    return { ID };
  },
  updateRecord: async (rep, id, data) => { Object.assign(db[rep].find(r => r.ID === id), data); escritos.push({ rep, id, data }); return {}; },
});

require(path.join(P, "server/index.js"));

const BASE = "http://localhost:3456/api";
let cookie = "";
async function llamar(metodo, ruta, body) {
  const res = await fetch(BASE + ruta, { method: metodo, headers: { "Content-Type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}
let fallos = 0;
function ok(cond, nombre, extra) { console.log(`${cond ? "✔" : "✘"} ${nombre}`); if (!cond) { fallos++; if (extra !== undefined) console.log("   ", JSON.stringify(extra)); } }

if (!process.env.MANTENER) (async () => {
  await new Promise(r => setTimeout(r, 300));
  let r;
  r = await llamar("GET", "/cotizaciones"); ok(r.status === 401, "sin sesión → 401");
  r = await llamar("POST", "/login", { correo: "dist@x.com", codigo: "mal" }); ok(r.status === 401, "código incorrecto → 401");
  r = await llamar("POST", "/login", { correo: 'dist@x.com" || Email == "otro@x.com', codigo: "x" }); ok(r.status === 400, "inyección en correo rechazada", r);
  r = await llamar("POST", "/login", { correo: "DIST@x.com", codigo: "abc" }); ok(r.status === 200 && r.json.usuario.id === "1", "login OK", r);

  r = await llamar("GET", "/catalogos");
  ok(r.json.tiposSeguro.length === 3 && r.json.beneficios.length === 1, "catálogos normalizados (solo activos)", r.json);

  r = await llamar("GET", "/clientes"); ok(r.json.length === 1 && r.json[0].nombre === "Ana Pérez" && r.json[0].telefono === "8095551234", "solo clientes propios", r.json);
  r = await llamar("GET", "/cotizaciones"); ok(r.json.length === 1 && r.json[0].fecha === "2026-12-01", "solo cotizaciones propias + fecha ISO", r.json);

  r = await llamar("POST", "/clientes", { cedula: "123", nombre: "", telefono: "1", correo: "x", direccion: "" });
  ok(r.status === 400 && Object.keys(r.json.errores).length === 5, "cliente inválido → 5 errores", r.json);
  r = await llamar("POST", "/clientes", { cedula: "00100000001", nombre: "Ana", telefono: "8095551234", correo: "a@x.com", direccion: "c" });
  ok(r.status === 409 && r.json.cliente?.id === "50", "cédula propia duplicada → devuelve el existente", r.json);
  r = await llamar("POST", "/clientes", { cedula: "002-0000000-2", nombre: "Ana", telefono: "8095551234", correo: "a@x.com", direccion: "c" });
  ok(r.status === 409 && !r.json.cliente, "cédula de otro vendedor → 409 sin datos", r.json);
  r = await llamar("POST", "/clientes", { cedula: "003-0000000-3", nombre: "  Juan   Gómez ", telefono: "829-555-0000", correo: "J@X.COM", direccion: "Av 2" });
  ok(r.status === 201 && r.json.cedula === "003-0000000-3", "crear cliente", r.json);
  const nuevoCliente = r.json.id;
  const escritoCliente = escritos.at(-1).data;
  ok(escritoCliente.Vendedor === "1" && escritoCliente.Tel_fono === "+1 8295550000" && escritoCliente.Nombre_completo.last_name === "Gómez" && /^\d{2}-\d{2}-\d{4}$/.test(escritoCliente.Fecha_de_registro), "cliente escrito a Zoho con formato correcto", escritoCliente);

  const base = { contactoId: nuevoCliente, tipoVehiculoId: "20", usoId: "30", marca: "Toyota", modelo: "Corolla", anio: "2022" };
  r = await llamar("POST", "/cotizaciones", { ...base, tipoSeguroId: "10", beneficios: ["40", "41", "999"], Prima: 1, prima: 1, Vendedor: "2" });
  ok(r.status === 201 && r.json.prima === 3000 && r.json.total === 3500, "Ley: prima calculada en el servidor (3000 + grúa 500)", r.json);
  let esc = escritos.at(-1).data;
  ok(esc.Prima === 3500 && esc.Vendedor === "1" && esc.Contacto === nuevoCliente && JSON.stringify(esc.Beneficios) === '["40"]' && esc.Estado === "Guardada" && /^COT-\d{6}-\d{4}$/.test(esc.De_cotizaci_n),
     "Zoho recibe prima recalculada, vendedor de la sesión, solo beneficios válidos", esc);

  r = await llamar("POST", "/cotizaciones", { ...base, tipoSeguroId: "11", usoId: "31" });
  ok(r.status === 400 && /privado/.test(r.json.errores.tipo_seguro), "Ley + Extensión con uso público → rechazado", r.json);
  r = await llamar("POST", "/cotizaciones", { ...base, tipoSeguroId: "10", tipoVehiculoId: "21" });
  ok(r.status === 400 && r.json.errores.cilindraje, "moto sin cilindraje → rechazado", r.json);
  r = await llamar("POST", "/cotizaciones", { ...base, tipoSeguroId: "10", tipoVehiculoId: "21", cilindraje: "200" });
  ok(r.status === 201 && r.json.total === 1800, "moto 200cc → tarifa del rango 151+", r.json);
  r = await llamar("POST", "/cotizaciones", { ...base, tipoSeguroId: "12" });
  ok(r.status === 400 && r.json.errores.valor_asegurado, "Full sin valor asegurado → rechazado", r.json);
  r = await llamar("POST", "/cotizaciones", { ...base, tipoSeguroId: "12", valorAsegurado: 850000.555, beneficios: ["40"] });
  ok(r.status === 201 && r.json.total === null && r.json.valorAsegurado === 850000.56, "Full: sin prima, valor asegurado redondeado", r.json);
  esc = escritos.at(-1).data;
  ok(esc.Prima === null && !esc.Beneficios, "Full no manda prima ni beneficios", esc);
  r = await llamar("POST", "/cotizaciones", { ...base, contactoId: "51", tipoSeguroId: "10" });
  ok(r.status === 400, "cotizar a cliente de otro vendedor → rechazado", r.json);
  r = await llamar("POST", "/cotizaciones", { ...base, tipoSeguroId: "10", anio: "1970" });
  ok(r.status === 400 && r.json.errores.anio, "año fuera de rango → rechazado", r.json);

  r = await llamar("POST", "/cotizaciones/61/enviar-a-cotizar"); ok(r.status === 404, "enviar a cotizar cotización ajena → 404");
  r = await llamar("POST", "/cotizaciones/60/enviar-a-cotizar"); ok(r.status === 200 && r.json.estado === "En proceso de cotización", "Full Guardada → En proceso de cotización", r.json);
  r = await llamar("POST", "/cotizaciones/60/enviar-a-cotizar"); ok(r.status === 400, "no se puede enviar dos veces");
  r = await llamar("GET", "/cotizaciones/abc"); ok(r.status === 400, "ID no numérico → 400 sin llegar a Zoho", r);

  r = await llamar("POST", "/catalogos/refrescar"); ok(r.status === 403, "refrescar caché solo admin");
  r = await llamar("POST", "/logout"); cookie = "";
  r = await llamar("GET", "/yo"); ok(r.status === 401, "logout cierra la sesión");

  console.log(fallos ? `\n${fallos} FALLO(S)` : "\nTodo OK");
  process.exit(fallos ? 1 : 0);
})();
