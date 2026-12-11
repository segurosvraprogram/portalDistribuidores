/* Clientes (formulario Contactos de Zoho).
   GET  /api/clientes                    → clientes del distribuidor (todos si es admin)
   POST /api/clientes/consultar-cedula   → nombre oficial en JCE
   POST /api/clientes                    → crea uno; no permite duplicar la cédula.
                                           Con JCE configurado, el nombre que se guarda
                                           es el oficial (no el que mande el navegador). */
const express = require("express");
const rateLimit = require("express-rate-limit");
const config = require("../config");
const zoho = require("../zoho");
const jce = require("../jce");
const { hoyZoho, nombreZoho, textoDe, soloDigitos, fechaISO } = require("../util");

const router = express.Router();

// Cada consulta a JCE cuesta: límite por distribuidor
const limiteJCE = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => `jce:${req.usuario.id}`,
  message: { error: "Demasiadas consultas de cédula. Espera unos minutos." },
});
const REPORTE = config.reportes.contactos;
const FORM = config.formularios.contacto;
const F = {
  cedula: "C_dula_de_identidad",
  nombre: "Nombre_completo",
  telefono: "Tel_fono",
  correo: "Correo_eletr_nico",
  direccion: "Direcci_n_de_domicilio",
  fecha: "Fecha_de_registro",
  vendedor: config.campos.contacto.vendedor,
};

function mapear(r) {
  return {
    id: String(r.ID),
    cedula: r[F.cedula] || "",
    nombre: textoDe(r[F.nombre]),
    telefono: String(r[F.telefono] || "").replace(/^\+1\s*/, ""),
    correo: r[F.correo] || "",
    direccion: textoDe(r[F.direccion]),
    fecha: fechaISO(r[F.fecha]),
    vendedorId: String(r[F.vendedor]?.ID || r[F.vendedor] || ""),
  };
}

function cedulaFormateada(digitos) {
  return `${digitos.slice(0, 3)}-${digitos.slice(3, 10)}-${digitos.slice(10)}`;
}

// La cédula puede estar guardada con o sin guiones (el widget la guarda tal cual se escribió)
async function buscarPorCedula(digitos) {
  const criteria = `(${F.cedula} == ${zoho.textoCriterio(digitos)}) || (${F.cedula} == ${zoho.textoCriterio(cedulaFormateada(digitos))})`;
  const [r] = await zoho.getRecords(REPORTE, { criteria, maxRegistros: 1 });
  return r ? mapear(r) : null;
}

/* Un contacto pertenece al distribuidor si él lo registró (el admin ve todos) */
async function obtenerContactoDelUsuario(id, usuario) {
  const r = await zoho.getRecordById(REPORTE, zoho.idCriterio(id));
  if (!r) return null;
  const c = mapear(r);
  return usuario.esAdmin || c.vendedorId === usuario.id ? c : null;
}

router.get("/", async (req, res) => {
  const criteria = req.usuario.esAdmin ? undefined : `${F.vendedor} == ${zoho.idCriterio(req.usuario.id)}`;
  const lista = (await zoho.getRecords(REPORTE, { criteria })).map(mapear);
  lista.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  res.json(lista);
});

router.post("/consultar-cedula", limiteJCE, async (req, res) => {
  if (!jce.jceConfigurado()) return res.json({ disponible: false });
  const cedula = soloDigitos(req.body?.cedula);
  if (cedula.length !== 11) return res.status(400).json({ error: "La cédula debe tener 11 dígitos." });

  let r;
  try {
    r = await jce.consultarCedula(cedula);
  } catch (e) {
    console.error("JCE:", e.message);
    return res.status(502).json({ error: "No se pudo consultar la JCE. Intenta de nuevo en unos minutos." });
  }
  if (!r.encontrado) return res.status(404).json({ error: "No se encontró esa cédula en la JCE. Verifica el número." });
  res.json({ disponible: true, nombre: r.nombre, letrasPerdidas: r.letrasPerdidas });
});

/* Con JCE configurado, devuelve el nombre que se debe guardar o
   { error } si la cédula no existe o la corrección no es válida. */
async function nombreOficial(cedula, nombreEnviado) {
  if (!jce.jceConfigurado()) return { nombre: nombreEnviado };
  let r;
  try {
    r = await jce.consultarCedula(cedula);
  } catch (e) {
    console.error("JCE:", e.message);
    return { status: 502, error: "No se pudo consultar la JCE para verificar el nombre. Intenta de nuevo." };
  }
  if (!r.encontrado) return { errores: { cedula: "No se encontró esa cédula en la JCE." } };
  if (!r.letrasPerdidas) return { nombre: r.nombre };
  // La JCE devolvió letras ilegibles: se acepta la corrección solo de esas letras
  if (jce.correccionValida(r.nombre, nombreEnviado) && !jce.tieneLetrasPerdidas(nombreEnviado)) return { nombre: nombreEnviado };
  return { errores: { nombre: 'Corrige solo las letras marcadas con "?" del nombre.' } };
}

router.post("/", async (req, res) => {
  const b = req.body || {};
  const datos = {
    cedula: soloDigitos(b.cedula),
    nombre: String(b.nombre || "").trim().replace(/\s+/g, " "),
    telefono: soloDigitos(b.telefono),
    correo: String(b.correo || "").trim().toLowerCase(),
    direccion: String(b.direccion || "").trim(),
  };

  const errores = {};
  if (datos.cedula.length !== 11) errores.cedula = "La cédula debe tener 11 dígitos.";
  if (datos.nombre.length < 3) errores.nombre = "Ingresa el nombre completo.";
  if (datos.telefono.length !== 10) errores.telefono = "El teléfono debe tener 10 dígitos (ej. 8095551234).";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.correo)) errores.correo = "Ingresa un correo válido.";
  if (!datos.direccion) errores.direccion = "Ingresa la dirección.";
  if (Object.keys(errores).length) return res.status(400).json({ error: "Revisa los campos marcados.", errores });

  const existente = await buscarPorCedula(datos.cedula);
  if (existente) {
    if (req.usuario.esAdmin || existente.vendedorId === req.usuario.id) {
      return res.status(409).json({ error: "Ya tienes un cliente con esa cédula.", cliente: existente });
    }
    // No se revelan datos de clientes de otro vendedor/distribuidor
    return res.status(409).json({ error: "Esa cédula ya está registrada por otro vendedor. Contacta a Seguros VRA." });
  }

  const oficial = await nombreOficial(datos.cedula, datos.nombre);
  if (oficial.status) return res.status(oficial.status).json({ error: oficial.error });
  if (oficial.errores) return res.status(400).json({ error: "Revisa los campos marcados.", errores: oficial.errores });
  datos.nombre = oficial.nombre;

  const creado = await zoho.addRecord(FORM, {
    [F.cedula]: cedulaFormateada(datos.cedula),
    [F.nombre]: nombreZoho(datos.nombre),
    [F.telefono]: `+1 ${datos.telefono}`,
    [F.correo]: datos.correo,
    [F.direccion]: { address_line_1: datos.direccion },
    [F.fecha]: hoyZoho(),
    [F.vendedor]: req.usuario.id,
  });

  res.status(201).json({ ...datos, cedula: cedulaFormateada(datos.cedula), id: String(creado.ID), vendedorId: req.usuario.id });
});

module.exports = router;
module.exports.obtenerContactoDelUsuario = obtenerContactoDelUsuario;
