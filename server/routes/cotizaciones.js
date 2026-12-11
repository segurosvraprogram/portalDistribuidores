/* Cotizaciones (formulario Panel_de_vendedor_autorizado de Zoho).
   GET  /api/cotizaciones                       → las del distribuidor (todas si es admin)
   GET  /api/cotizaciones/:id                   → una (solo si es suya)
   POST /api/cotizaciones                       → crea una; la prima la calcula el SERVIDOR
   POST /api/cotizaciones/:id/enviar-a-cotizar  → Full: Guardada → En proceso de cotización */
const express = require("express");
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
};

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
    vendedorId: Reglas.idDe(r[F.vendedor]),
  };
}

async function obtenerDelUsuario(id, usuario) {
  const r = await zoho.getRecordById(REPORTE, zoho.idCriterio(id));
  if (!r) return null;
  const c = mapear(r);
  return usuario.esAdmin || c.vendedorId === usuario.id ? c : null;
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

  const numero = numeroCotizacion();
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

module.exports = router;
