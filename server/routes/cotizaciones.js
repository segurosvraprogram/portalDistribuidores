/* Cotizaciones (formulario Panel_de_vendedor_autorizado de Zoho).
   GET  /api/cotizaciones                       → las del distribuidor (todas si es admin)
   GET  /api/cotizaciones/:id                   → una (solo si es suya)
   POST /api/cotizaciones                       → crea una; la prima la calcula el SERVIDOR
   POST /api/cotizaciones/:id/enviar-a-cotizar  → Full: Guardada → En proceso de cotización
   POST /api/cotizaciones/:id/proceder-a-emitir → fotos + documentos → En revisión */
const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const cobros = require("../cobros");
const config = require("../config");
const zoho = require("../zoho");
const Reglas = require("../../public/reglas");
const { obtenerCatalogos } = require("../catalogos");
const { obtenerContactoDelUsuario } = require("./clientes");
const { hoyZoho, numeroCotizacion, nombreZoho, textoDe, fechaISO } = require("../util");

const router = express.Router();
const REPORTE = config.reportes.cotizaciones;
const FORM = config.formularios.cotizacion;
const { ESTADOS } = Reglas;

const F = {
  cliente: "Cliente",
  telefono: "Tel_fono",
  numero: "De_cotizaci_n",
  fecha: "Fecha_registrado",
  vendedor: config.campos.cotizacion.vendedor,
  correo: "Correo_eletr_nico",       // lookup a Contactos
  contacto: "Contacto",              // lookup a Contactos
  direccion: "Direcci_n_de_domicilio",
  tipoSeguro: "Tipos_de_seguros",
  tipoVehiculo: "Tipo_de_veh_culo",
  tipoUso: "Tipo_de_uso",
  beneficios: "Beneficios",
  prima: "Prima",
  valorAsegurado: "Valor_Asegurado",
  marca: "Marca",
  modelo: "Modelo",
  cilindraje: "Cilindraje",
  version: "Versi_n",
  anio: "A_o",
  estado: "Estado",
  motivoDeclinacion: "Motivo_de_declinaci_n",
  aseguradora: "Aseguradora",          // lookup; Full, al proceder a emitir
  registrado: "registrado",            // el workflow de Deluge que pasa al CRM lo toma en false
  fotos: ["Imagenes_de_inspecci_n", "Imagenes_de_inspecci_n_2"], // multi-archivo, 10 por campo
  documentos: "Documentos",            // multi-archivo
  linkPago: "Link_de_pago",            // el mismo campo que usa el widget
  enlacePago: "enlace_de_pago",        // checkbox: al marcarlo, el workflow de Zoho le envía el link al cliente
  // Texto multilínea NUEVO en Zoho: respuesta completa de la API de cobros
  // (al crear y en cada verificación), para saber si se pagó.
  respuestaPago: process.env.ZOHO_CAMPO_RESPUESTA_PAGO || "Respuesta_link_de_pago",
};
// Igual que el widget: el checkbox se marca aparte, 40 s después del link,
// para que el workflow no se dispare en la misma actualización.
const ENLACE_PAGO_DEMORA_MS = 40000;
const FOTOS_POR_CAMPO = 10;

// Link_de_pago puede venir como texto o, si es campo URL, como objeto { value / url }
function linkDeCampo(v) {
  if (!v) return "";
  if (typeof v === "string") return v;
  return v.value || v.url || "";
}

// Lo guardado en Respuesta_link_de_pago (JSON). Si no se puede leer, vacío.
function leerRespuestaPago(v) {
  try { return v ? JSON.parse(v) : null; } catch { return null; }
}

function mapear(r) {
  const pago = leerRespuestaPago(r[F.respuestaPago]);
  return {
    id: String(r.ID),
    numero: r[F.numero] || "",
    fecha: fechaISO(r[F.fecha]),
    estado: r[F.estado] || ESTADOS.GUARDADA,
    cliente: textoDe(r[F.cliente]),
    contactoId: Reglas.idDe(r[F.contacto]),
    tipoSeguro: textoDe(r[F.tipoSeguro]),
    tipoVehiculo: textoDe(r[F.tipoVehiculo]),
    uso: textoDe(r[F.tipoUso]),
    marca: r[F.marca] || "",
    modelo: r[F.modelo] || "",
    anio: r[F.anio] || "",
    version: r[F.version] || "",
    cilindraje: r[F.cilindraje] || "",
    prima: r[F.prima] === "" || r[F.prima] == null ? null : Number(r[F.prima]),
    valorAsegurado: r[F.valorAsegurado] === "" || r[F.valorAsegurado] == null ? null : Number(r[F.valorAsegurado]),
    motivoDeclinacion: r[F.motivoDeclinacion] || "",
    aseguradora: textoDe(r[F.aseguradora]),
    linkPago: linkDeCampo(r[F.linkPago]),
    pagoId: pago?.id || null,
    pagoEstado: pago?.estado || "",
    pagado: pago?.pagado === true,
    // "pagado" | "pendiente" | "vencido" | "anulado" ("" si no hay link)
    estadoPago: !linkDeCampo(r[F.linkPago]) ? "" : pago?.pagado === true ? "pagado" : (pago?.estadoPago || "pendiente"),
    pagoVerificadoEn: pago?.verificadoEn || null,
    vendedorId: Reglas.idDe(r[F.vendedor]),
  };
}

async function obtenerDelUsuario(id, usuario) {
  const r = await zoho.getRecordById(REPORTE, zoho.idCriterio(id));
  if (!r) return null;
  const c = mapear(r);
  return usuario.esAdmin || c.vendedorId === usuario.id ? c : null;
}

/* COT-AAMMDD-XXXX tiene solo 9,000 combinaciones por día: con varios
   distribuidores cotizando se repetiría. Se verifica en Zoho que no exista. */
async function numeroCotizacionLibre() {
  for (let intento = 0; intento < 5; intento++) {
    const numero = numeroCotizacion();
    const [existe] = await zoho.getRecords(REPORTE, { criteria: `${F.numero} == ${zoho.textoCriterio(numero)}`, maxRegistros: 1 });
    if (!existe) return numero;
  }
  throw new Error("No se pudo generar un número de cotización único.");
}

router.get("/", async (req, res) => {
  const criteria = req.usuario.esAdmin ? undefined : `${F.vendedor} == ${zoho.idCriterio(req.usuario.id)}`;
  const lista = (await zoho.getRecords(REPORTE, { criteria })).map(mapear);
  lista.sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")) || Number(b.id) - Number(a.id));
  res.json(lista);
});

router.get("/:id", async (req, res) => {
  const c = await obtenerDelUsuario(req.params.id, req.usuario);
  if (!c) return res.status(404).json({ error: "Cotización no encontrada." });
  res.json(c);
});

router.post("/", async (req, res) => {
  const b = req.body || {};
  const catalogos = await obtenerCatalogos();
  const { errores, tipoSeguro, tipoVehiculo, uso } = Reglas.validarCotizacion(catalogos, b);
  if (Object.keys(errores).length) return res.status(400).json({ error: "Revisa los campos marcados.", errores });

  const contacto = await obtenerContactoDelUsuario(b.contactoId, req.usuario);
  if (!contacto) return res.status(400).json({ error: "El cliente no existe o no es tuyo.", errores: { contacto: "Selecciona un cliente." } });

  const esFull = Reglas.esSeguroFull(tipoSeguro.nombre);
  // Solo se aceptan beneficios que existan y estén activos
  const beneficiosValidos = esFull ? [] : (Array.isArray(b.beneficios) ? b.beneficios : [])
    .map(String).filter(id => catalogos.beneficios.some(x => x.id === id));
  const calculo = esFull ? null : Reglas.calcularTotal(catalogos, {
    tipoSeguroId: tipoSeguro.id, tipoVehiculoId: tipoVehiculo.id, cilindraje: b.cilindraje, beneficios: beneficiosValidos,
  });

  const numero = await numeroCotizacionLibre();
  const data = {
    [F.cliente]: nombreZoho(contacto.nombre),
    [F.telefono]: contacto.telefono ? `+1 ${contacto.telefono}` : "",
    [F.numero]: numero,
    [F.fecha]: hoyZoho(),
    [F.vendedor]: req.usuario.id,              // siempre el de la sesión
    [F.contacto]: contacto.id,
    [F.correo]: contacto.id,
    [F.direccion]: { address_line_1: contacto.direccion || "" },
    [F.tipoSeguro]: tipoSeguro.id,
    [F.tipoVehiculo]: tipoVehiculo.id,
    [F.tipoUso]: uso.id,
    [F.marca]: String(b.marca).trim(),
    [F.modelo]: String(b.modelo).trim(),
    [F.anio]: String(Number(b.anio)),
    [F.version]: String(b.version || "").trim(),
    [F.cilindraje]: b.cilindraje ? String(Number(b.cilindraje)) : "",
    [F.prima]: calculo ? calculo.total : null,
    [F.valorAsegurado]: esFull ? Reglas.redondear(Number(b.valorAsegurado)) : null,
    [F.estado]: ESTADOS.GUARDADA,
  };
  if (beneficiosValidos.length) data[F.beneficios] = beneficiosValidos;

  const creado = await zoho.addRecord(FORM, data);

  res.status(201).json({
    id: String(creado.ID),
    numero,
    estado: ESTADOS.GUARDADA,
    cliente: contacto.nombre,
    tipoSeguro: tipoSeguro.nombre,
    tipoVehiculo: tipoVehiculo.nombre,
    uso: uso.nombre,
    marca: data[F.marca], modelo: data[F.modelo], anio: data[F.anio], version: data[F.version], cilindraje: data[F.cilindraje],
    prima: calculo?.prima ?? null,
    beneficios: calculo?.extras ?? [],
    total: calculo?.total ?? null,
    valorAsegurado: data[F.valorAsegurado],
    requiereInspeccion: Reglas.requiereInspeccion(tipoSeguro.nombre),
  });
});

router.post("/:id/enviar-a-cotizar", async (req, res) => {
  const c = await obtenerDelUsuario(req.params.id, req.usuario);
  if (!c) return res.status(404).json({ error: "Cotización no encontrada." });
  if (!Reglas.esSeguroFull(c.tipoSeguro)) return res.status(400).json({ error: "Solo el seguro Full se envía a cotizar." });
  if (c.estado !== ESTADOS.GUARDADA) return res.status(400).json({ error: `La cotización está en "${c.estado}".` });

  await zoho.updateRecord(REPORTE, c.id, { [F.estado]: ESTADOS.EN_PROCESO_COTIZACION });
  res.json({ ...c, estado: ESTADOS.EN_PROCESO_COTIZACION });
});

/* ─── Proceder a emitir ───────────────────────────────────────
   Recibe (multipart/form-data):
     foto_frente, foto_frente_lateral_lh, ... → una imagen cada una (si requiere inspección)
     documentos   → 1 a 10 archivos (matrícula, licencia, cédula)
     aseguradoraId, montoFull → solo Full
   Primero sube TODOS los archivos; solo si todos suben, cambia el estado
   a "En revisión". Así VRA nunca recibe en revisión una cotización a la
   que le faltan fotos. */
const MAX_MB = 10;
const subida = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",   // sin esto, "matrícula.pdf" llega como "matrÃ­cula.pdf"
  limits: { fileSize: MAX_MB * 1024 * 1024, files: Reglas.FOTOS_INSPECCION.length + 10, fields: 10 },
}).fields([
  ...Reglas.FOTOS_INSPECCION.map(f => ({ name: f.key, maxCount: 1 })),
  { name: "documentos", maxCount: 10 },
]);

// El tipo se decide por los primeros bytes, no por lo que diga el navegador
function tipoReal(buffer) {
  const b = buffer.subarray(0, 12);
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return { mime: "image/jpeg", ext: "jpg" };
  if (b.subarray(0, 4).toString("hex") === "89504e47") return { mime: "image/png", ext: "png" };
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (b.subarray(0, 4).toString() === "%PDF") return { mime: "application/pdf", ext: "pdf" };
  return null;
}

function nombreSeguro(nombre, ext) {
  const base = String(nombre || "documento").replace(/\.[^.]*$/, "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "_").slice(0, 60) || "documento";
  return `${base}.${ext}`;
}

// Ejecuta las tareas de a "n" a la vez (Zoho limita las llamadas simultáneas)
async function enLotes(tareas, n) {
  const resultados = [];
  for (let i = 0; i < tareas.length; i += n) {
    resultados.push(...await Promise.allSettled(tareas.slice(i, i + n).map(t => t())));
  }
  return resultados;
}

// Cotizaciones que se están enviando ahora mismo: evita que un doble clic
// (o dos pestañas) suba los mismos archivos dos veces.
const enviando = new Set();

// Antes de recibir los archivos: que la cotización exista, sea suya y esté en un estado válido
async function verificarParaEmitir(req, res, next) {
  const c = await obtenerDelUsuario(req.params.id, req.usuario);
  if (!c) return res.status(404).json({ error: "Cotización no encontrada." });
  if (enviando.has(c.id)) return res.status(409).json({ error: "Esta cotización ya se está enviando. Espera a que termine." });
  if (!Reglas.puedeProcederAEmitir(c.tipoSeguro, c.estado)) {
    return res.status(400).json({ error: Reglas.esSeguroFull(c.tipoSeguro) && c.estado !== ESTADOS.COTIZADO
      ? "El seguro Full se emite cuando VRA lo haya cotizado (estado \"Cotizado\")."
      : `La cotización está en "${c.estado}".` });
  }
  req.cotizacion = c;
  enviando.add(c.id);
  res.on("close", () => enviando.delete(c.id));   // se libera al terminar (bien, mal o si se corta)
  next();
}

router.post("/:id/proceder-a-emitir", verificarParaEmitir, subida, async (req, res) => {
  const c = req.cotizacion;

  const contacto = c.contactoId ? await obtenerContactoDelUsuario(c.contactoId, req.usuario) : null;
  if (!contacto?.correo) {
    return res.status(400).json({ error: "El cliente no tiene correo electrónico registrado. Es obligatorio para emitir." });
  }

  const archivos = req.files || {};
  const errores = {};
  const esFull = Reglas.esSeguroFull(c.tipoSeguro);

  // Fotos de inspección
  const fotos = [];
  if (Reglas.requiereInspeccion(c.tipoSeguro)) {
    Reglas.FOTOS_INSPECCION.forEach((f, i) => {
      const archivo = archivos[f.key]?.[0];
      const tipo = archivo && tipoReal(archivo.buffer);
      if (!archivo) errores[f.key] = "Falta esta foto.";
      else if (!tipo || tipo.mime === "application/pdf") errores[f.key] = "Debe ser una imagen JPG, PNG o WEBP.";
      else fotos.push({ campo: F.fotos[Math.floor(i / FOTOS_POR_CAMPO)], buffer: archivo.buffer, nombre: `${f.key}.${tipo.ext}`, mime: tipo.mime });
    });
  }

  // Documentos del cliente
  const documentos = [];
  const docs = archivos.documentos || [];
  if (!docs.length) errores.documentos = "Sube la matrícula, la licencia y la cédula del cliente.";
  docs.forEach(d => {
    const tipo = tipoReal(d.buffer);
    if (!tipo) errores.documentos = `"${d.originalname}" no es una imagen ni un PDF.`;
    else documentos.push({ campo: F.documentos, buffer: d.buffer, nombre: nombreSeguro(d.originalname, tipo.ext), mime: tipo.mime });
  });

  // Full: con cuál aseguradora se emite y por cuánto
  const datosExtra = {};
  if (esFull) {
    const { aseguradoras } = await obtenerCatalogos();
    const aseguradora = aseguradoras.find(a => a.id === String(req.body.aseguradoraId || ""));
    const monto = Number(String(req.body.montoFull || "").replace(/[^\d.]/g, ""));
    if (!aseguradora) errores.aseguradora = "Selecciona con cuál aseguradora se emite.";
    if (!(monto > 0)) errores.montoFull = "Ingresa el monto cotizado por la aseguradora.";
    else if (monto > 10_000_000) errores.montoFull = "Revisa el monto.";
    if (aseguradora && monto > 0) {
      datosExtra[F.aseguradora] = aseguradora.id;
      datosExtra[F.prima] = Reglas.redondear(monto);
      // El workflow de Deluge vuelve a pasar el registro al CRM con los datos finales
      datosExtra[F.registrado] = false;
    }
  }

  if (Object.keys(errores).length) return res.status(400).json({ error: "Faltan datos para emitir.", errores });

  // 1) Archivos
  const todos = [...fotos, ...documentos];
  const resultados = await enLotes(todos.map(a => () => zoho.uploadFile(REPORTE, c.id, a.campo, a)), 3);
  const fallidos = todos.filter((a, i) => resultados[i].status === "rejected").map(a => a.nombre);
  resultados.filter(r => r.status === "rejected").forEach(r => console.error(r.reason?.message, JSON.stringify(r.reason?.detalle || "")));
  if (fallidos.length) {
    return res.status(502).json({
      error: `No se pudieron subir ${fallidos.length} de ${todos.length} archivos. La cotización no cambió de estado; intenta de nuevo.`,
      fallidos,
    });
  }

  // 2) Estado
  await zoho.updateRecord(REPORTE, c.id, { [F.estado]: ESTADOS.EN_REVISION, ...datosExtra });
  res.json({ ...c, estado: ESTADOS.EN_REVISION, archivosSubidos: todos.length });
});

/* ─── Link de pago ────────────────────────────────────────────
   POST /:id/link-pago            → crea el link (o devuelve el que ya tiene)
   POST /:id/link-pago/verificar  → pregunta a la API si se pagó
   El monto sale de la Prima guardada en Zoho, nunca del navegador.
   La respuesta de la API se guarda completa en Respuesta_link_de_pago. */
const limiteLinks = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => `link:${req.usuario.id}`,
  message: { error: "Demasiados links seguidos. Espera unos minutos." },
});
const creandoLink = new Set();

// Zoho limita el largo de un texto multilínea: se recorta la respuesta si es enorme
function respuestaParaZoho(datos) {
  const texto = JSON.stringify(datos);
  return texto.length <= 30000 ? texto : JSON.stringify({ ...datos, respuestaCreacion: "(recortada)", respuestaVerificacion: "(recortada)" });
}

function marcarEnlaceConDemora(id) {
  setTimeout(() => {
    zoho.updateRecord(REPORTE, id, { [F.enlacePago]: true })
      .catch(e => console.error(`No se pudo marcar ${F.enlacePago} en ${id}:`, e.message));
  }, ENLACE_PAGO_DEMORA_MS).unref();
}

// Ya no sirve: se puede generar uno nuevo
const LINK_MUERTO = new Set(["vencido", "anulado"]);

router.post("/:id/link-pago", limiteLinks, async (req, res) => {
  if (!cobros.cobrosConfigurado()) return res.status(503).json({ error: "Los links de pago no están configurados en el servidor (COBROS_API_KEY)." });
  const r = await zoho.getRecordById(REPORTE, zoho.idCriterio(req.params.id));
  const c = r && mapear(r);
  if (!c || !(req.usuario.esAdmin || c.vendedorId === req.usuario.id)) return res.status(404).json({ error: "Cotización no encontrada." });
  if (c.linkPago && !LINK_MUERTO.has(c.estadoPago)) return res.json({ ...c, yaExistia: true });
  if (!Reglas.puedeGenerarLinkPago(c.tipoSeguro, c.estado, c.prima)) {
    return res.status(400).json({ error: Reglas.esSeguroFull(c.tipoSeguro)
      ? "El link de pago del Full se genera cuando VRA lo haya cotizado y tenga prima."
      : "Primero completa \"Proceder a emitir\" (documentos e inspección)." });
  }
  if (creandoLink.has(c.id)) return res.status(409).json({ error: "Ya se está generando el link. Espera un momento." });
  creandoLink.add(c.id);
  res.on("close", () => creandoLink.delete(c.id));

  const monto = Reglas.redondear(c.prima);
  const itbis = Reglas.redondear(monto * config.cobros.itbisPorcentaje / 100);
  let link;
  try {
    link = await cobros.crearLink({
      concepto: `Pago de ${c.tipoSeguro || "seguro"} - cotización ${c.numero}`.slice(0, 150),
      monto,
      itbis,
      clienteNombre: c.cliente || "Cliente",
      referencia: c.numero || c.id,
    });
  } catch (e) {
    console.error("API de cobros:", e.message, JSON.stringify(e.respuesta || ""));
    return res.status(502).json({ error: `No se pudo generar el link de pago: ${e.message}` });
  }

  const anterior = leerRespuestaPago(r[F.respuestaPago]);
  const guardado = {
    id: link.id, url: link.url, estado: link.estado, estadoPago: link.estadoPago, pagado: link.pagado,
    monto, itbis, creadoEn: new Date().toISOString(), respuestaCreacion: link.respuesta,
    // Si reemplaza un link vencido/anulado, se guarda el anterior para el historial
    ...(anterior?.id ? { linkAnterior: { id: anterior.id, url: anterior.url, estadoPago: anterior.estadoPago } } : {}),
  };
  try {
    await zoho.updateRecord(REPORTE, c.id, { [F.linkPago]: link.url, [F.respuestaPago]: respuestaParaZoho(guardado) });
  } catch (e) {
    // El link ya existe en la API: se devuelve igual para no perderlo
    console.error(`Link creado pero NO guardado en Zoho (${c.id}): ${link.url}`, JSON.stringify(guardado));
    return res.status(502).json({ error: "Se creó el link, pero no se pudo guardar en Zoho. Cópialo y avisa a VRA.", linkPago: link.url });
  }
  marcarEnlaceConDemora(c.id);
  ultimaConsulta.set(c.id, Date.now()); // recién creado: no hace falta consultarlo enseguida
  res.status(201).json(mapear({ ...r, [F.linkPago]: link.url, [F.respuestaPago]: JSON.stringify(guardado) }));
});

/* Consulta la API y guarda la respuesta en Zoho. Devuelve la cotización
   actualizada. Un pago confirmado nunca vuelve atrás.
   soloSiCambia: en la revisión automática no se escribe en Zoho si el
   estado sigue igual (así no se llena Zoho de actualizaciones). */
const ultimaConsulta = new Map(); // id → ms de la última consulta automática

async function consultarYGuardar(r, { soloSiCambia = false } = {}) {
  const c = mapear(r);
  const consulta = await cobros.consultarLink(c.pagoId);
  ultimaConsulta.set(c.id, Date.now());
  const anterior = leerRespuestaPago(r[F.respuestaPago]) || {};
  const estadoPago = anterior.pagado ? "pagado" : consulta.estadoPago;
  const guardado = {
    ...anterior,
    estado: consulta.estado || anterior.estado,
    estadoPago,
    pagado: estadoPago === "pagado",
    verificadoEn: new Date().toISOString(),
    respuestaVerificacion: consulta.respuesta,
    ...(estadoPago === "pagado" && !anterior.pagadoDetectadoEn ? { pagadoDetectadoEn: new Date().toISOString() } : {}),
  };
  if (!soloSiCambia || estadoPago !== c.estadoPago) {
    await zoho.updateRecord(REPORTE, c.id, { [F.respuestaPago]: respuestaParaZoho(guardado) });
  }
  return mapear({ ...r, [F.respuestaPago]: JSON.stringify(guardado) });
}

router.post("/:id/link-pago/verificar", limiteLinks, async (req, res) => {
  if (!cobros.cobrosConfigurado()) return res.status(503).json({ error: "Los links de pago no están configurados en el servidor (COBROS_API_KEY)." });
  const r = await zoho.getRecordById(REPORTE, zoho.idCriterio(req.params.id));
  const c = r && mapear(r);
  if (!c || !(req.usuario.esAdmin || c.vendedorId === req.usuario.id)) return res.status(404).json({ error: "Cotización no encontrada." });
  if (!c.linkPago) return res.status(400).json({ error: "Esta cotización no tiene link de pago." });
  if (!c.pagoId) return res.status(400).json({ error: "No se guardó el identificador del link, así que no se puede consultar. Contacta a VRA." });
  try {
    res.json(await consultarYGuardar(r));
  } catch (e) {
    console.error("API de cobros (consulta):", e.message, JSON.stringify(e.respuesta || ""));
    res.status(502).json({ error: `No se pudo consultar el pago: ${e.message}` });
  }
});

/* Revisión automática: el portal la llama al abrir y cada pocos minutos.
   Consulta solo los links PENDIENTES del distribuidor, cada uno como mucho
   una vez cada CONSULTA_MIN_MS, de 3 en 3. Devuelve los que cambiaron. */
const CONSULTA_MIN_MS = 90 * 1000;
const MAX_POR_REVISION = 30;
const revisandoUsuario = new Set();

router.post("/pagos/revisar", async (req, res) => {
  if (!cobros.cobrosConfigurado()) return res.json({ cambios: [], revisadas: 0 });
  if (revisandoUsuario.has(req.usuario.id)) return res.json({ cambios: [], revisadas: 0 });
  revisandoUsuario.add(req.usuario.id);
  try {
    const criteria = req.usuario.esAdmin ? undefined : `${F.vendedor} == ${zoho.idCriterio(req.usuario.id)}`;
    const ahora = Date.now();
    const pendientes = (await zoho.getRecords(REPORTE, { criteria }))
      .filter(r => {
        const c = mapear(r);
        return c.linkPago && c.pagoId && c.estadoPago === "pendiente" && ahora - (ultimaConsulta.get(c.id) || 0) >= CONSULTA_MIN_MS;
      })
      .slice(0, MAX_POR_REVISION);

    const resultados = await enLotes(pendientes.map(r => () => consultarYGuardar(r, { soloSiCambia: true })), 3);
    const cambios = resultados
      .filter(x => x.status === "fulfilled" && x.value.estadoPago !== "pendiente")
      .map(x => x.value);
    resultados.filter(x => x.status === "rejected").forEach(x => console.error("Revisión de pagos:", x.reason?.message));
    res.json({ cambios, revisadas: pendientes.length });
  } finally {
    revisandoUsuario.delete(req.usuario.id);
  }
});

module.exports = router;
