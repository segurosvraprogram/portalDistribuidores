/* Catálogos y tarifas (solo lectura, con caché).
   GET /api/catalogos            → todo junto (para cargar el cotizador de una vez)
   GET /api/catalogos/:nombre    → uno solo
   POST /api/catalogos/refrescar → (admin) vacía la caché tras cambiar precios en Zoho */
const express = require("express");
const config = require("../config");
const zoho = require("../zoho");
const { requiereAdmin } = require("../auth");

const router = express.Router();
const R = config.reportes;

const CATALOGOS = {
  tiposVehiculo: R.tiposVehiculo,
  tiposSeguro: R.tiposSeguro,
  precios: R.precios,
  aseguradoras: R.aseguradoras,
  usoVehiculo: R.usoVehiculo,
  beneficios: R.beneficios,
};

router.get("/", async (req, res) => {
  const nombres = Object.keys(CATALOGOS);
  const datos = await Promise.all(nombres.map(n => zoho.getRecordsCache(CATALOGOS[n])));
  res.json(Object.fromEntries(nombres.map((n, i) => [n, datos[i]])));
});

router.get("/:nombre", async (req, res) => {
  const reporte = CATALOGOS[req.params.nombre];
  if (!reporte) return res.status(404).json({ error: "Catálogo desconocido." });
  res.json(await zoho.getRecordsCache(reporte));
});

router.post("/refrescar", requiereAdmin, (req, res) => {
  zoho.limpiarCache();
  res.json({ ok: true });
});

module.exports = router;
