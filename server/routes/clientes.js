/* Clientes (formulario Contactos). Mismo esquema de permisos que cotizaciones. */
const express = require("express");
const config = require("../config");
const zoho = require("../zoho");

const router = express.Router();
const REPORTE = config.reportes.contactos;
const FORM = config.formularios.contacto;
const { vendedor: CAMPO_VENDEDOR, cedula: CAMPO_CEDULA } = config.campos.contacto;

router.get("/", async (req, res) => {
  const filtros = [];
  if (!req.usuario.esAdmin) filtros.push(`${CAMPO_VENDEDOR} == ${zoho.idCriterio(req.usuario.id)}`);
  if (req.query.cedula) filtros.push(`${CAMPO_CEDULA} == ${zoho.textoCriterio(String(req.query.cedula).replace(/\D/g, ""))}`);
  res.json(await zoho.getRecords(REPORTE, { criteria: filtros.map(f => `(${f})`).join(" && ") || undefined }));
});

router.post("/", async (req, res) => {
  const data = { ...(req.body || {}), [CAMPO_VENDEDOR]: req.usuario.id };
  res.status(201).json(await zoho.addRecord(FORM, data));
});

module.exports = router;
