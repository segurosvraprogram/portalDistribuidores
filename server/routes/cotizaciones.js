/* Cotizaciones (formulario Panel_de_vendedor_autorizado de Zoho).
   GET  /api/cotizaciones                       → las del distribuidor (todas si es admin)
   GET  /api/cotizaciones/:id                   → una (solo si es suya)
   POST /api/cotizaciones                       → crea una; la prima la calcula el SERVIDOR
   POST /api/cotizaciones/:id/enviar-a-cotizar  → Full: Guardada → En proceso de cotización
   POST /api/cotizaciones/:id/proceder-a-emitir → fotos + documentos → En revisión */
const express = require("express");
const multer = require("multer");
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
};
const FOTOS_POR_CAMPO = 10;

function mapear(r) {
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

module.exports = router;
