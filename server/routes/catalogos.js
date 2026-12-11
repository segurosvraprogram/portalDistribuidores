/* Catálogos y tarifas (solo lectura, con caché).
   GET  /api/catalogos            → tipos de seguro/vehículo, usos, aseguradoras, beneficios y tarifas
   POST /api/catalogos/refrescar  → (admin) vacía la caché tras cambiar precios en Zoho */
const express = require("express");
const zoho = require("../zoho");
const { obtenerCatalogos } = require("../catalogos");
const { requiereAdmin } = require("../auth");
const { jceConfigurado } = require("../jce");
const { cobrosConfigurado } = require("../cobros");

const router = express.Router();

router.get("/", async (req, res) => {
  // jceDisponible: si el nombre del cliente se busca en la JCE o se escribe a mano
  res.json({ ...await obtenerCatalogos(), jceDisponible: jceConfigurado(), cobrosDisponible: cobrosConfigurado() });
});

router.post("/refrescar", requiereAdmin, (req, res) => {
  zoho.limpiarCache();
  res.json({ ok: true });
});

module.exports = router;
