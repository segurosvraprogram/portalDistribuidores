/* Catálogos y tarifas desde Zoho (con caché), ya normalizados con las
   mismas reglas que usa el navegador (public/reglas.js). */
const config = require("./config");
const zoho = require("./zoho");
const Reglas = require("../public/reglas");

const R = config.reportes;
const REPORTES = {
  tiposSeguro: R.tiposSeguro,
  tiposVehiculo: R.tiposVehiculo,
  usoVehiculo: R.usoVehiculo,
  aseguradoras: R.aseguradoras,
  beneficios: R.beneficios,
  precios: R.precios,
};

async function obtenerCatalogos() {
  const nombres = Object.keys(REPORTES);
  const datos = await Promise.all(nombres.map(n => zoho.getRecordsCache(REPORTES[n])));
  return Reglas.normalizarCatalogos(Object.fromEntries(nombres.map((n, i) => [n, datos[i]])));
}

module.exports = { obtenerCatalogos };
