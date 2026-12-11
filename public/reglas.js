/* ═══════════════════════════════════════════════
   REGLAS DEL COTIZADOR — un solo archivo para navegador y servidor
   - Navegador: muestra la prima en vivo mientras se llena el formulario.
   - Servidor: la RECALCULA al guardar e ignora cualquier monto que mande
     el navegador, así nadie puede cambiar el precio desde la consola.
   Reglas copiadas de PanelVendedoresAutorizados (panel.js).
═══════════════════════════════════════════════ */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Reglas = fabrica();
})(typeof self !== "undefined" ? self : this, function () {

  /* ─── Tipos de seguro / uso (por nombre, igual que el widget) ─── */
  const esSeguroFull      = n => /full/i.test(n || "");
  const esLeyExtension    = n => !!n && !esSeguroFull(n) && /extensi[oó]n/i.test(n);
  const esLeySola         = n => !!n && !esSeguroFull(n) && !/extensi[oó]n/i.test(n);
  const requiereInspeccion = n => esSeguroFull(n) || /extensi[oó]n/i.test(n || "");
  const esUsoPrivado      = n => /privad/i.test(n || "");
  const esMoto            = n => /moto/i.test(n || "");

  const ESTADOS = {
    GUARDADA: "Guardada",
    EN_PROCESO_COTIZACION: "En proceso de cotización",
    COTIZADO: "Cotizado",
    EN_REVISION: "En revisión",
    DECLINADA: "Declinada",
    EMITIDO: "Emitido",
  };

  /* ─── Fotos de inspección (Ley + Extensión y Full), en el mismo orden
     que el widget: las 10 primeras van al campo Imagenes_de_inspecci_n
     y el resto a Imagenes_de_inspecci_n_2 (Zoho acepta 10 por campo). ─── */
  const FOTOS_INSPECCION = [
    { key: "foto_frente",                label: "Frente",                              icon: "ti-car" },
    { key: "foto_frente_lateral_lh",     label: "Frente / lateral LH",                 icon: "ti-car-suv" },
    { key: "foto_frente_lateral_rh",     label: "Frente / lateral RH",                 icon: "ti-car-suv" },
    { key: "foto_trasero_placa",         label: "Trasero / placa",                     icon: "ti-license" },
    { key: "foto_trasero_lateral_lh",    label: "Trasero / lateral LH",                icon: "ti-car-suv" },
    { key: "foto_trasero_lateral_rh",    label: "Trasero / lateral RH",                icon: "ti-car-suv" },
    { key: "foto_trasero_baul_abierto",  label: "Trasero con el baúl abierto",         icon: "ti-briefcase" },
    { key: "foto_repuesto_accesorios",   label: "Goma de repuesto con sus accesorios", icon: "ti-circle-dot" },
    { key: "foto_asientos_traseros",     label: "Asientos traseros",                   icon: "ti-armchair" },
    { key: "foto_asientos_delanteros",   label: "Asientos delanteros",                 icon: "ti-armchair" },
    { key: "foto_tablero_completo",      label: "Tablero completo",                    icon: "ti-gauge" },
    { key: "foto_tablero_encendido",     label: "Tablero con el vehículo encendido",   icon: "ti-bolt" },
    { key: "foto_frente_bonete_abierto", label: "Frente con el bonete abierto",        icon: "ti-engine" },
    { key: "foto_chasis_cam",            label: "Chasis CAM",                          icon: "ti-barcode" },
  ];

  /* ¿Desde qué estado se puede "Proceder a emitir"?
     Ley / Ley + Extensión: Guardada. Full: Cotizado (después de que VRA
     cotiza con las aseguradoras). En todos: Declinada, para reintentar. */
  function puedeProcederAEmitir(tipoSeguro, estado) {
    if (estado === ESTADOS.DECLINADA) return true;
    return esSeguroFull(tipoSeguro) ? estado === ESTADOS.COTIZADO : estado === ESTADOS.GUARDADA;
  }

  /* ¿Se puede generar el link de pago?
     Ley / Ley + Extensión: después de "Proceder a emitir" (En revisión).
     Full: desde que VRA lo cotiza (Cotizado) o ya en revisión.
     Siempre con una prima mayor que 0. */
  function puedeGenerarLinkPago(tipoSeguro, estado, prima) {
    if (!(Number(prima) > 0)) return false;
    if (estado === ESTADOS.EN_REVISION) return true;
    return esSeguroFull(tipoSeguro) && estado === ESTADOS.COTIZADO;
  }

  function esActivo(v) {
    return v === true || v === "true" || v === "TRUE" || v === 1;
  }

  function idDe(campo) {
    if (campo == null || campo === "") return null;
    return String(typeof campo === "object" ? (campo.ID || campo.id || "") : campo) || null;
  }

  function numeroONull(v) {
    return v === "" || v == null || isNaN(Number(v)) ? null : Number(v);
  }

  function redondear(monto) {
    return monto == null || isNaN(monto) ? null : Math.round(Number(monto) * 100) / 100;
  }

  /* ─── Registros crudos de Zoho → catálogos limpios ─── */
  function normalizarCatalogos(crudo) {
    return {
      tiposSeguro: (crudo.tiposSeguro || [])
        .filter(r => esActivo(r.Estado))
        .map(r => ({ id: String(r.ID), nombre: r.Tipo_de_seguro || "" })),
      tiposVehiculo: (crudo.tiposVehiculo || [])
        .filter(r => esActivo(r.Estado))
        .map(r => ({ id: String(r.ID), nombre: r.Tipo_de_ve || "" })),
      usosVehiculo: (crudo.usoVehiculo || [])
        .map(r => ({ id: String(r.ID), nombre: r.Uso || "" })),
      aseguradoras: (crudo.aseguradoras || [])
        .filter(r => esActivo(r.Habilitado))
        .map(r => ({ id: String(r.ID), nombre: r.Nombre_Aseguradora || "" })),
      beneficios: (crudo.beneficios || [])
        .filter(r => esActivo(r.Estado))
        .map(r => ({ id: String(r.ID), nombre: r.Producto || "", monto: Number(r.Monto) || 0 })),
      precios: (crudo.precios || []).map(r => ({
        tipoVehiculoId: idDe(r.Tipo_de_veh_culo),
        tipoSeguroId: idDe(r.Tipo_de_seguro),
        cilindrajeDesde: numeroONull(r.Cilindraje_desde),
        cilindrajeHasta: numeroONull(r.Cilindraje_hasta),
        monto: Number(r.Monto) || 0,
      })),
    };
  }

  /* ─── Prima: tarifa por tipo de seguro + tipo de vehículo + rango de cc.
     Si hay varios rangos que aplican, gana el de "desde" más alto
     (el más específico), igual que el widget. ─── */
  function calcularPrima(precios, tipoSeguroId, tipoVehiculoId, cilindraje) {
    if (!tipoSeguroId || !tipoVehiculoId) return null;
    const cc = parseFloat(cilindraje) || 0;
    const candidatos = precios.filter(p =>
      p.tipoSeguroId === String(tipoSeguroId) &&
      p.tipoVehiculoId === String(tipoVehiculoId) &&
      cc >= (p.cilindrajeDesde ?? 0) &&
      cc <= (p.cilindrajeHasta ?? Infinity)
    );
    if (!candidatos.length) return null;
    candidatos.sort((a, b) => (b.cilindrajeDesde ?? 0) - (a.cilindrajeDesde ?? 0));
    return candidatos[0].monto;
  }

  /* Total = prima + beneficios elegidos. Solo aplica a Ley / Ley + Extensión
     (Full no tiene prima automática: se cotiza a mano con las aseguradoras). */
  function calcularTotal(catalogos, { tipoSeguroId, tipoVehiculoId, cilindraje, beneficios = [] }) {
    const prima = calcularPrima(catalogos.precios, tipoSeguroId, tipoVehiculoId, cilindraje);
    const elegidos = new Set((beneficios || []).map(String));
    const extras = catalogos.beneficios.filter(b => elegidos.has(b.id));
    const totalExtras = extras.reduce((s, b) => s + b.monto, 0);
    return {
      prima: redondear(prima),
      extras,
      total: prima == null ? null : redondear(prima + totalExtras),
    };
  }

  /* ─── Validación de una cotización nueva. Devuelve { campo: mensaje }. ─── */
  function validarCotizacion(catalogos, d) {
    const errores = {};
    const tipoSeguro = catalogos.tiposSeguro.find(t => t.id === String(d.tipoSeguroId || ""));
    const tipoVehiculo = catalogos.tiposVehiculo.find(t => t.id === String(d.tipoVehiculoId || ""));
    const uso = catalogos.usosVehiculo.find(u => u.id === String(d.usoId || ""));
    const anioMax = new Date().getFullYear() + 1;

    if (!d.contactoId) errores.contacto = "Selecciona un cliente.";
    if (!tipoSeguro) errores.tipo_seguro = "Selecciona un tipo de seguro.";
    if (!tipoVehiculo) errores.tipo_vehiculo = "Selecciona el tipo de vehículo.";
    if (!uso) errores.uso = "Selecciona el uso del vehículo.";
    if (!String(d.marca || "").trim()) errores.marca = "Ingresa la marca.";
    if (!String(d.modelo || "").trim()) errores.modelo = "Ingresa el modelo.";
    const anio = Number(d.anio);
    if (!Number.isInteger(anio) || anio < 1980 || anio > anioMax) errores.anio = `Ingresa un año entre 1980 y ${anioMax}.`;
    if (tipoVehiculo && esMoto(tipoVehiculo.nombre) && !(Number(d.cilindraje) > 0)) errores.cilindraje = "Ingresa el cilindraje del vehículo.";

    if (tipoSeguro && esLeyExtension(tipoSeguro.nombre) && uso && !esUsoPrivado(uso.nombre)) {
      errores.tipo_seguro = "Ley + Extensión solo aplica a uso privado.";
    }
    if (tipoSeguro && esSeguroFull(tipoSeguro.nombre) && !(Number(d.valorAsegurado) > 0)) {
      errores.valor_asegurado = "Ingresa el valor asegurado del vehículo.";
    }
    if (tipoSeguro && !esSeguroFull(tipoSeguro.nombre) && tipoVehiculo &&
        calcularPrima(catalogos.precios, tipoSeguro.id, tipoVehiculo.id, d.cilindraje) == null) {
      errores.tipo_seguro = "No hay tarifa configurada para este tipo de seguro y vehículo.";
    }
    return { errores, tipoSeguro, tipoVehiculo, uso };
  }

  return {
    ESTADOS, FOTOS_INSPECCION, puedeProcederAEmitir, puedeGenerarLinkPago, esSeguroFull, esLeyExtension, esLeySola, requiereInspeccion, esUsoPrivado, esMoto,
    esActivo, idDe, redondear, normalizarCatalogos, calcularPrima, calcularTotal, validarCotizacion,
  };
});
