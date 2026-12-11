/* Cotizaciones guardadas en Zoho (formulario Panel_de_vendedor_autorizado).
   Cada distribuidor solo ve y modifica las suyas; el admin ve todas.
   El campo "Vendedor" lo pone SIEMPRE el servidor con el usuario de la sesión. */
const express = require("express");
const config = require("../config");
const zoho = require("../zoho");

const router = express.Router();
const REPORTE = config.reportes.cotizaciones;
const FORM = config.formularios.cotizacion;
const CAMPO_VENDEDOR = config.campos.cotizacion.vendedor;

function criterioDelUsuario(usuario) {
  return usuario.esAdmin ? undefined : `${CAMPO_VENDEDOR} == ${zoho.idCriterio(usuario.id)}`;
}

function esDelUsuario(registro, usuario) {
  if (usuario.esAdmin) return true;
  const v = registro?.[CAMPO_VENDEDOR];
  const id = typeof v === "object" && v ? v.ID : v;
  return String(id) === usuario.id;
}

router.get("/", async (req, res) => {
  res.json(await zoho.getRecords(REPORTE, { criteria: criterioDelUsuario(req.usuario) }));
});

router.get("/:id", async (req, res) => {
  const registro = await zoho.getRecordById(REPORTE, zoho.idCriterio(req.params.id));
  if (!registro || !esDelUsuario(registro, req.usuario)) return res.status(404).json({ error: "No encontrada." });
  res.json(registro);
});

router.post("/", async (req, res) => {
  const data = { ...(req.body || {}), [CAMPO_VENDEDOR]: req.usuario.id };
  const creado = await zoho.addRecord(FORM, data);
  res.status(201).json(creado);
});

router.patch("/:id", async (req, res) => {
  const id = zoho.idCriterio(req.params.id);
  const actual = await zoho.getRecordById(REPORTE, id);
  if (!actual || !esDelUsuario(actual, req.usuario)) return res.status(404).json({ error: "No encontrada." });

  const { [CAMPO_VENDEDOR]: _ignorado, ID, ...data } = req.body || {};
  res.json(await zoho.updateRecord(REPORTE, id, data));
});

module.exports = router;
