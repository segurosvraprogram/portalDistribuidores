/* ═══════════════════════════════════════════════
   CONFIGURACIÓN CENTRAL
   Nombres de reportes/formularios y campos de Zoho Creator
   (app "vra-suite"), tomados de PanelVendedoresAutorizados.
   A diferencia del widget, aquí NO hacen falta los private_link:
   el servidor usa la API REST con OAuth.
═══════════════════════════════════════════════ */
require("dotenv").config();

function lista(valor) {
  return (valor || "").split(",").map(s => s.trim()).filter(Boolean);
}

function requerida(nombre) {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre} (ver .env.example)`);
  return v;
}

const config = {
  port: Number(process.env.PORT) || 3000,
  produccion: process.env.NODE_ENV === "production",
  sessionSecret: requerida("SESSION_SECRET"),
  sessionHoras: Number(process.env.SESSION_HORAS) || 12,
  cacheCatalogosMs: (Number(process.env.CACHE_CATALOGOS_MIN) || 10) * 60 * 1000,

  zoho: {
    clientId: process.env.ZOHO_CLIENT_ID,
    clientSecret: process.env.ZOHO_CLIENT_SECRET,
    refreshToken: process.env.ZOHO_REFRESH_TOKEN,
    owner: process.env.ZOHO_OWNER,
    app: process.env.ZOHO_APP_NAME || "vra-suite",
    dc: process.env.ZOHO_DC || "com",
  },

  // Consulta de cédula (JCE). Sin DGII_API_KEY el nombre se escribe a mano.
  jce: {
    apiKey: process.env.DGII_API_KEY || "",
    url: process.env.DGII_API_URL || "https://api-dgii.dominicantechnology.com/api/v1/private/cedula",
  },

  // Links de pago (API de cobros de Seguros VRA)
  cobros: {
    url: process.env.COBROS_API_URL || "https://api.segurosvra.do/v1/comerciales/cobros/links",
    apiKey: process.env.COBROS_API_KEY || "",
    // Cómo se manda la llave. Por defecto "Authorization: Bearer <llave>".
    // Si la API usa otro header (p. ej. X-API-Key), cámbialo y deja el prefijo vacío.
    apiHeader: process.env.COBROS_API_HEADER || "Authorization",
    apiPrefijo: process.env.COBROS_API_PREFIJO ?? ((process.env.COBROS_API_HEADER || "Authorization").toLowerCase() === "authorization" ? "Bearer " : ""),
    // Porcentaje de ITBIS que se informa aparte (0 = la prima ya lo incluye)
    itbisPorcentaje: Number(process.env.COBROS_ITBIS_PORCENTAJE) || 0,
  },

  acceso: {
    cargosPermitidos: new Set(lista(process.env.CARGOS_PERMITIDOS)),
    cargosAdmin: new Set(lista(process.env.CARGOS_ADMIN)),
    // Cargos sin ID conocido que también son admin (en minúsculas), igual que el widget
    nombresCargosAdmin: new Set(["gerente administrativo(a)", "gerente administrativo", "gerente administrativa"]),
  },

  reportes: {
    colaboradores: "M_dulo_Colaboradores_Report",
    cotizaciones: "Panel_de_vendedor_autorizado_Report",
    contactos: "Contactos_Report",
    tiposVehiculo: "Tipos_de_veh_culo_Report",
    tiposSeguro: "Tipos_de_seguros_Report",
    precios: "Coberturas_x_tipo_de_veh_culo_Report",
    aseguradoras: "Aseguradoras_Report",
    usoVehiculo: "Tipo_de_uso_de_veh_culo_Report",
    beneficios: "A_ade_beneficios_Report",
    polizasProvisionales: "P_lizas_provisionales_Report",
  },

  formularios: {
    cotizacion: "Panel_de_vendedor_autorizado",
    contacto: "Contactos",
    polizaProvisional: "P_lizas_provisionales",
  },

  campos: {
    colaborador: { correo: "Email", codigo: "Secret_code", cargo: "Posici_n_y_o_Cargo", estado: "Colaborador_Estado" },
    cotizacion: { vendedor: "Vendedor", fecha: "Fecha_registrado", tipoSeguro: "Tipos_de_seguros", contacto: "Contacto" },
    contacto: { vendedor: "Vendedor", cedula: "C_dula_de_identidad" },
  },
};

// En producción no se arranca con la clave de ejemplo ni con una clave corta:
// con ella cualquiera podría fabricar una sesión válida.
if (config.produccion && (config.sessionSecret === "cambia-esto" || config.sessionSecret.length < 32)) {
  throw new Error("SESSION_SECRET es la de ejemplo o es muy corta. Genera una con: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"");
}

module.exports = config;
