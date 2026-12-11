/* ═══════════════════════════════════════════════
   PORTAL DISTRIBUIDORES — frontend
   Todo pasa por /api (el servidor habla con Zoho).
   No hay tokens en el navegador: la sesión va en cookie httpOnly.
   Reglas del cotizador en reglas.js (las mismas que usa el servidor).
   Sin onclick en el HTML: la política de seguridad (CSP) solo permite
   scripts de archivos, así que todo se conecta con addEventListener.
═══════════════════════════════════════════════ */
const { ESTADOS } = Reglas;

/* ─── API ─── */
class ErrorApi extends Error {
  constructor(mensaje, status, datos) { super(mensaje); this.status = status; this.datos = datos; }
}

async function api(ruta, { metodo = "GET", body } = {}) {
  const res = await fetch(`/api${ruta}`, {
    method: metodo,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && ruta !== "/login") mostrarLogin();
  if (!res.ok) throw new ErrorApi(json.error || `Error ${res.status}`, res.status, json);
  return json;
}

/* ─── Utilidades UI ─── */
const $ = id => document.getElementById(id);

function mostrarCargando(texto = "Cargando...") { $("loading-text").textContent = texto; $("loading-overlay").classList.add("show"); }
function ocultarCargando() { $("loading-overlay").classList.remove("show"); }

function alerta(el, texto, tipo) { el.textContent = texto; el.className = `alert show ${tipo}`; }
function limpiarAlerta(el) { el.className = "alert"; }

function escapar(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function saludoSegunHora() {
  const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Santo_Domingo" }));
  return h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
}

function iniciales(nombre) {
  return (nombre || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join("");
}

function formatoRD(monto) {
  if (monto == null || isNaN(monto)) return "—";
  return "RD$ " + Number(monto).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fechaCorta(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es-DO", { day: "2-digit", month: "short", year: "numeric" });
}

function formatoCedula(v) {
  const d = String(v || "").replace(/\D/g, "").slice(0, 11);
  return [d.slice(0, 3), d.slice(3, 10), d.slice(10)].filter(Boolean).join("-");
}

function formatoTelefono(v) {
  const d = String(v || "").replace(/\D/g, "").slice(0, 10);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6)].filter(Boolean).join("-");
}

function numeroDesdeTexto(v) {
  const n = parseFloat(String(v || "").replace(/,/g, ""));
  return isNaN(n) ? null : n;
}

/* Marca campos con error: errores = { campo: mensaje } (los que manda el servidor) */
function marcarErrores(contenedor, errores = {}) {
  contenedor.querySelectorAll(".field[data-field]").forEach(f => {
    const msg = errores[f.dataset.field];
    f.classList.toggle("invalid", !!msg);
    const small = f.querySelector(".err-msg");
    if (small) small.textContent = msg || "";
  });
}

/* Ventana de confirmación con el diseño del portal (en vez de confirm()).
   Devuelve una promesa: true si acepta, false si cancela. */
function confirmar(texto, { titulo = "¿Continuar?", aceptar = "Aceptar" } = {}) {
  return new Promise(resolver => {
    $("confirmar-titulo").textContent = titulo;
    $("confirmar-texto").textContent = texto;
    $("confirmar-si").textContent = aceptar;
    const overlay = $("modal-confirmar");
    const cerrar = valor => {
      overlay.classList.remove("active");
      $("confirmar-si").onclick = $("confirmar-no").onclick = overlay.onclick = null;
      resolver(valor);
    };
    $("confirmar-si").onclick = () => cerrar(true);
    $("confirmar-no").onclick = () => cerrar(false);
    overlay.onclick = ev => { if (ev.target === overlay) cerrar(false); };
    overlay.classList.add("active");
    $("confirmar-si").focus();
  });
}

function vacio(msg, icono = "ti-inbox") {
  return `<div class="empty-state"><i class="ti ${icono}"></i>${msg}</div>`;
}

const ESTADO_INFO = {
  [ESTADOS.GUARDADA]:              { clase: "guardada",              icono: "ti-file-check" },
  [ESTADOS.EN_PROCESO_COTIZACION]: { clase: "en_proceso_cotizacion", icono: "ti-hourglass" },
  [ESTADOS.COTIZADO]:              { clase: "cotizado",              icono: "ti-file-dollar" },
  [ESTADOS.EN_REVISION]:           { clase: "en_revision",           icono: "ti-clock-hour-4" },
  [ESTADOS.DECLINADA]:             { clase: "declinada",             icono: "ti-circle-x" },
  [ESTADOS.EMITIDO]:               { clase: "emitido",               icono: "ti-circle-check" },
};

function badgeSeguro(nombre) {
  const clase = Reglas.esSeguroFull(nombre) ? "full" : Reglas.esLeyExtension(nombre) ? "extension" : "ley";
  return `<span class="seguro-badge ${clase}">${escapar(nombre)}</span>`;
}

/* ─── Estado ─── */
let usuario = null;
let cotizaciones = [];
let clientes = [];
let catalogos = null;
let clienteActual = null;           // cliente elegido para la nueva cotización
let beneficiosElegidos = new Set();

/* ═══════════════════════════════════════════════
   SESIÓN
═══════════════════════════════════════════════ */
function mostrarLogin() {
  usuario = null;
  // Si la sesión venció con una ventana abierta, que no quede encima del login
  document.querySelectorAll(".overlay.active").forEach(o => o.classList.remove("active"));
  emitir = null;
  $("app-shell").style.display = "none";
  $("login-screen").style.display = "";   // el CSS decide (grilla de 2 columnas / 1 en celular)
}

async function entrar(u) {
  usuario = u;
  $("login-screen").style.display = "none";
  $("app-shell").style.display = "flex";
  document.querySelectorAll(".avatar").forEach(el => el.textContent = iniciales(u.nombre));
  const primerNombre = (u.nombre || "").split(/\s+/)[0] || u.nombre;
  $("dash-nombre").textContent = primerNombre;
  $("dash-saludo").textContent = saludoSegunHora();
  $("sidebar-nombre").textContent = u.nombre;
  $("sidebar-rol").textContent = u.esAdmin ? "Administrador" : "Distribuidor autorizado";
  $("menu-nombre").textContent = u.nombre;
  $("menu-correo").textContent = u.correo || "";
  const hoy = new Date().toLocaleDateString("es-DO", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/Santo_Domingo" });
  $("topbar-sub").textContent = hoy.charAt(0).toUpperCase() + hoy.slice(1);
  document.querySelectorAll(".admin-only").forEach(el => el.style.display = u.esAdmin ? "" : "none");
  switchView("dashboard");
  await cargarDatos();
}

async function login(ev) {
  ev.preventDefault();
  const el = $("login-alert");
  alerta(el, "Verificando...", "info");
  mostrarCargando("Verificando credenciales...");
  try {
    const { usuario } = await api("/login", { metodo: "POST", body: { correo: $("login-correo").value, codigo: $("login-codigo").value } });
    limpiarAlerta(el);
    $("login-codigo").value = "";
    await entrar(usuario);
  } catch (e) {
    alerta(el, e.message, "err");
  } finally {
    ocultarCargando();
  }
}

async function logout() {
  await api("/logout", { metodo: "POST" }).catch(() => {});
  $("dropdown-menu").classList.remove("show");
  // Que no queden datos del usuario anterior en pantalla (equipo compartido)
  clienteActual = null;
  cotizaciones = [];
  clientes = [];
  ["dash-recientes", "historial-lista", "clientes-lista", "nueva-clientes-lista"].forEach(id => $(id).innerHTML = "");
  ["alert-historial", "alert-nueva"].forEach(id => limpiarAlerta($(id)));
  mostrarLogin();
}

/* ═══════════════════════════════════════════════
   DATOS
═══════════════════════════════════════════════ */
async function cargarDatos() {
  mostrarCargando("Cargando tus datos...");
  try {
    [cotizaciones, clientes, catalogos] = await Promise.all([api("/cotizaciones"), api("/clientes"), api("/catalogos")]);
    llenarSelectsCotizador();
    renderSeguroOptions();
    renderDashboard();
    renderHistorial();
    renderClientes();
    revisarPagos();
  } catch (e) {
    console.error(e);
    alerta($("alert-nueva"), `No se pudieron cargar los datos: ${e.message}`, "err");
  } finally {
    ocultarCargando();
  }
}

/* ═══════════════════════════════════════════════
   INICIO
═══════════════════════════════════════════════ */
function itemCotizacion(c, { acciones = false } = {}) {
  const info = ESTADO_INFO[c.estado] || ESTADO_INFO[ESTADOS.GUARDADA];
  const monto = Reglas.esSeguroFull(c.tipoSeguro)
    ? (c.prima != null ? formatoRD(c.prima) : `Valor asegurado ${formatoRD(c.valorAsegurado)}`)
    : formatoRD(c.prima);
  const puedeEnviarACotizar = acciones && Reglas.esSeguroFull(c.tipoSeguro) && c.estado === ESTADOS.GUARDADA;
  const puedeEmitir = acciones && Reglas.puedeProcederAEmitir(c.tipoSeguro, c.estado);
  const linkMuerto = c.estadoPago === "vencido" || c.estadoPago === "anulado";
  const puedeLink = acciones && (!c.linkPago || linkMuerto) && catalogos?.cobrosDisponible && Reglas.puedeGenerarLinkPago(c.tipoSeguro, c.estado, c.prima);
  const id = escapar(c.id);
  const pago = PAGO_INFO[c.estadoPago];
  const bloquePago = !pago ? "" : `
    <div class="pago-linea ${pago.clase}">
      <span class="pago-estado"><i class="ti ${pago.icono}"></i> ${pago.texto}${c.pagoVerificadoEn && c.estadoPago === "pendiente" ? `<span class="pago-hora"> · revisado ${horaCorta(c.pagoVerificadoEn)}</span>` : ""}</span>
      ${acciones && c.estadoPago === "pendiente" ? `<span class="pago-acciones">
        <button class="btn-link" data-link-copiar="${id}"><i class="ti ti-copy"></i> Copiar link</button>
        <button class="btn-link" data-link-verificar="${id}"><i class="ti ti-refresh"></i> Verificar ahora</button>
      </span>` : ""}
    </div>`;

  return `<div class="hist-item" style="cursor:default;">
    <div class="hist-avatar ${Reglas.esSeguroFull(c.tipoSeguro) ? "full" : ""}" aria-hidden="true">${c.cliente ? escapar(iniciales(c.cliente)) : `<i class="ti ti-user"></i>`}</div>
    <div class="hist-main">
      <div class="hist-name">${escapar(c.cliente || "Sin nombre")}</div>
      <div class="hist-sub">${escapar([c.marca, c.modelo, c.anio].filter(Boolean).join(" "))}${c.tipoVehiculo ? " · " + escapar(c.tipoVehiculo) : ""}</div>
      <div class="hist-sub">${escapar(c.numero)} · ${monto}</div>
      <span class="estado-badge ${info.clase}"><i class="ti ${info.icono}"></i> ${escapar(c.estado)}</span>
      ${c.estado === ESTADOS.DECLINADA && c.motivoDeclinacion ? `<div class="hist-sub" style="color:var(--err);">Motivo: ${escapar(c.motivoDeclinacion)}</div>` : ""}
      ${bloquePago}
    </div>
    <div class="hist-meta">
      ${badgeSeguro(c.tipoSeguro)}
      <div class="hist-date">${fechaCorta(c.fecha)}</div>
      ${puedeEnviarACotizar ? `<button class="btn btn-secondary btn-accion-lista" data-enviar-a-cotizar="${escapar(c.id)}"><i class="ti ti-send"></i> Enviar a cotizar</button>` : ""}
      ${puedeLink ? `<button class="btn btn-primary btn-accion-lista" data-link-generar="${id}"><i class="ti ti-link"></i> ${linkMuerto ? "Generar nuevo link" : "Generar link de pago"}</button>` : ""}
      ${puedeEmitir ? `<button class="btn btn-primary btn-accion-lista" data-emitir="${escapar(c.id)}"><i class="ti ti-file-certificate"></i> ${c.estado === ESTADOS.DECLINADA ? "Reintentar emisión" : "Proceder a emitir"}</button>` : ""}
    </div>
  </div>`;
}

const listaParaEmitir = c => Reglas.puedeProcederAEmitir(c.tipoSeguro, c.estado);
const FILTRO_POR_EMITIR = "__por_emitir";
const FILTRO_PAGO_PENDIENTE = "__pago_pendiente";
const FILTRO_PAGADAS = "__pagadas";
const FILTROS_ESPECIALES = {
  [FILTRO_POR_EMITIR]: ["Listas para emitir", listaParaEmitir],
  [FILTRO_PAGO_PENDIENTE]: ["Pendientes de pago", c => c.estadoPago === "pendiente"],
  [FILTRO_PAGADAS]: ["Pago procesado", c => c.estadoPago === "pagado"],
};

const PAGO_INFO = {
  pagado:    { texto: "Pago procesado", icono: "ti-circle-check", clase: "pagado" },
  pendiente: { texto: "Link enviado · pendiente de pago", icono: "ti-clock-dollar", clase: "pendiente" },
  vencido:   { texto: "El link venció sin pagarse", icono: "ti-clock-x", clase: "muerto" },
  anulado:   { texto: "El link fue anulado", icono: "ti-ban", clase: "muerto" },
};

function horaCorta(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const hoy = new Date().toDateString() === d.toDateString();
  return d.toLocaleString("es-DO", hoy ? { hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function renderDashboard() {
  const hace7 = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const semana = cotizaciones.filter(c => (c.fecha || "") >= hace7).length;
  $("stat-total").textContent = cotizaciones.length;
  $("stat-semana").textContent = `${semana} esta semana`;
  $("stat-por-emitir").textContent = cotizaciones.filter(listaParaEmitir).length;
  $("stat-revision").textContent = cotizaciones.filter(c => c.estado === ESTADOS.EN_REVISION).length;
  $("stat-clientes").textContent = clientes.length;

  const pendientes = cotizaciones.filter(c => c.estadoPago === "pendiente").length;
  const pagadas = cotizaciones.filter(c => c.estadoPago === "pagado").length;
  $("avisos-pago").style.display = pendientes || pagadas ? "" : "none";
  $("aviso-pendientes").style.display = pendientes ? "" : "none";
  $("aviso-pagadas").style.display = pagadas ? "" : "none";
  $("aviso-pendientes-num").textContent = pendientes;
  $("aviso-pendientes-texto").textContent = pendientes === 1 ? "cotización pendiente de pago" : "cotizaciones pendientes de pago";
  $("aviso-pagadas-num").textContent = pagadas;
  $("aviso-pagadas-texto").textContent = pagadas === 1 ? "cotización con pago procesado" : "cotizaciones con pago procesado";

  // Resumen del día en el saludo: lo que el distribuidor tiene que atender
  const porEmitir = cotizaciones.filter(listaParaEmitir).length;
  const partes = [];
  if (porEmitir) partes.push(`${porEmitir} ${porEmitir === 1 ? "cotización lista" : "cotizaciones listas"} para emitir`);
  if (pendientes) partes.push(`${pendientes} ${pendientes === 1 ? "pago pendiente" : "pagos pendientes"}`);
  $("dash-resumen").textContent = partes.length
    ? `Tienes ${partes.join(" y ")}.`
    : cotizaciones.length ? "Todo al día. Cotiza, da seguimiento a tus clientes y acompáñalos hasta la emisión de su póliza."
    : "Empieza registrando a tu primer cliente y cotízale en menos de un minuto.";

  const recientes = cotizaciones.slice(0, 5);
  $("dash-recientes").innerHTML = recientes.length ? recientes.map(c => itemCotizacion(c)).join("") : vacio("Aún no hay cotizaciones.");
}

/* ═══════════════════════════════════════════════
   COTIZACIONES (historial)
═══════════════════════════════════════════════ */
// estadoForzado: para abrir la lista ya filtrada (desde las tarjetas del inicio)
function renderHistorial(estadoForzado) {
  const sel = $("hist-estado");
  const actual = typeof estadoForzado === "string" ? estadoForzado : sel.value;
  const especial = FILTROS_ESPECIALES[actual];
  const estados = [...new Set([...cotizaciones.map(c => c.estado), ...(actual && !especial ? [actual] : [])])];
  sel.innerHTML = `<option value="">Todos los estados</option>` +
    Object.entries(FILTROS_ESPECIALES).map(([v, [texto]]) => `<option value="${v}">${texto}</option>`).join("") +
    `<option disabled>──────────</option>` +
    estados.map(e => `<option>${escapar(e)}</option>`).join("");
  sel.value = especial || estados.includes(actual) ? actual : "";

  const filtro = FILTROS_ESPECIALES[sel.value]?.[1];
  const q = $("hist-buscar").value.trim().toLowerCase();
  const lista = cotizaciones.filter(c =>
    (!sel.value || (filtro ? filtro(c) : c.estado === sel.value)) &&
    (!q || [c.cliente, c.numero, c.marca, c.modelo].join(" ").toLowerCase().includes(q)));

  $("historial-lista").innerHTML = lista.length
    ? lista.map(c => itemCotizacion(c, { acciones: true })).join("")
    : vacio(cotizaciones.length ? "Ninguna cotización coincide con la búsqueda." : "Aún no hay cotizaciones.");
}

async function enviarACotizar(id) {
  const c = cotizaciones.find(x => x.id === id);
  if (!c) return;
  const ok = await confirmar(
    `VRA cotizará el vehículo de ${c.cliente || "este cliente"} (${[c.marca, c.modelo, c.anio].filter(Boolean).join(" ")}) con las aseguradoras. Cuando esté listo, la cotización pasará a "Cotizado" y podrás proceder a emitir.`,
    { titulo: "Enviar a cotizar", aceptar: "Enviar a cotizar" });
  if (!ok) return;
  mostrarCargando("Enviando a cotizar...");
  try {
    const actualizada = await api(`/cotizaciones/${encodeURIComponent(id)}/enviar-a-cotizar`, { metodo: "POST" });
    Object.assign(c, actualizada);
    renderHistorial();
    renderDashboard();
    if ($("cotizacion-guardada").style.display === "block") switchView("historial");
    alerta($("alert-historial"), `Listo: la cotización ${c.numero} se envió a cotizar con las aseguradoras.`, "ok");
  } catch (e) {
    switchView("historial");
    alerta($("alert-historial"), e.message, "err");
  } finally {
    ocultarCargando();
  }
}

/* ═══════════════════════════════════════════════
   LINK DE PAGO
   Lo crea el servidor con la API de cobros (el monto es la prima guardada
   en Zoho). Al guardarse, Zoho le envía el link al cliente por correo.
═══════════════════════════════════════════════ */
async function generarLinkPago(id) {
  const c = cotizaciones.find(x => x.id === id);
  if (!c) return;
  const ok = await confirmar(
    `Se generará un link de pago por ${formatoRD(c.prima)} para ${c.cliente || "el cliente"} (${c.numero}). Zoho se lo enviará por correo automáticamente.`,
    { titulo: "Generar link de pago", aceptar: "Generar link" });
  if (!ok) return;
  mostrarCargando("Generando el link de pago...");
  try {
    const r = await api(`/cotizaciones/${encodeURIComponent(id)}/link-pago`, { metodo: "POST" });
    Object.assign(c, r);
    renderHistorial();
    renderDashboard();
    switchView("historial");
    alerta($("alert-historial"), r.yaExistia
      ? `Esta cotización ya tenía un link de pago. Puedes copiarlo desde la lista.`
      : `Link de pago generado para ${c.numero}. El cliente lo recibirá por correo; también puedes copiarlo y enviárselo.`, "ok");
  } catch (e) {
    switchView("historial");
    // Si se creó pero no se guardó en Zoho, se muestra el link para no perderlo
    alerta($("alert-historial"), e.datos?.linkPago ? `${e.message} Link: ${e.datos.linkPago}` : e.message, "err");
  } finally {
    ocultarCargando();
  }
}

/* Revisión automática: el servidor consulta los links pendientes y
   devuelve los que cambiaron (pagado, vencido o anulado). */
let revisandoPagos = false;
async function revisarPagos() {
  if (revisandoPagos || document.visibilityState !== "visible") return;
  if (!catalogos?.cobrosDisponible || !cotizaciones.some(c => c.estadoPago === "pendiente")) return;
  revisandoPagos = true;
  try {
    const { cambios } = await api("/cotizaciones/pagos/revisar", { metodo: "POST" });
    if (!cambios?.length) return;
    cambios.forEach(nueva => {
      const c = cotizaciones.find(x => x.id === nueva.id);
      if (c) Object.assign(c, nueva);
    });
    renderDashboard();
    renderHistorial();
    const pagadas = cambios.filter(c => c.estadoPago === "pagado");
    if (pagadas.length) {
      aviso(pagadas.length === 1
        ? `¡Pago procesado! ${pagadas[0].cliente || "Tu cliente"} pagó la cotización ${pagadas[0].numero}.`
        : `¡${pagadas.length} pagos procesados! ${pagadas.map(c => c.numero).join(", ")}.`, "ok");
    }
    const muertas = cambios.filter(c => c.estadoPago !== "pagado");
    if (muertas.length) aviso(`${muertas.map(c => c.numero).join(", ")}: el link de pago ya no sirve. Genera uno nuevo desde Cotizaciones.`, "err");
  } catch (e) {
    // Silencioso: se reintenta en la próxima vuelta (la sesión vencida la maneja api())
    console.warn("Revisión de pagos:", e.message);
  } finally {
    revisandoPagos = false;
  }
}

/* Aviso flotante (abajo a la derecha; en celular, sobre el menú) */
function aviso(texto, tipo = "ok") {
  const el = document.createElement("div");
  el.className = `aviso-flotante ${tipo}`;
  el.setAttribute("role", "status");
  el.innerHTML = `<i class="ti ti-${tipo === "ok" ? "circle-check" : "alert-triangle"}"></i><span></span><button type="button" aria-label="Cerrar"><i class="ti ti-x"></i></button>`;
  el.querySelector("span").textContent = texto;
  el.querySelector("button").addEventListener("click", () => el.remove());
  let pila = $("avisos-flotantes");
  if (!pila) { pila = document.createElement("div"); pila.id = "avisos-flotantes"; document.body.appendChild(pila); }
  pila.appendChild(el);
  setTimeout(() => el.remove(), 12000);
}

async function copiarLinkPago(id) {
  const c = cotizaciones.find(x => x.id === id);
  if (!c?.linkPago) return;
  try {
    await navigator.clipboard.writeText(c.linkPago);
    alerta($("alert-historial"), `Link de ${c.numero} copiado. Pégalo en WhatsApp o en un correo para el cliente.`, "ok");
  } catch {
    alerta($("alert-historial"), `Copia este link: ${c.linkPago}`, "info");
  }
}

async function verificarPago(id) {
  const c = cotizaciones.find(x => x.id === id);
  if (!c) return;
  mostrarCargando("Consultando el pago...");
  try {
    const r = await api(`/cotizaciones/${encodeURIComponent(id)}/link-pago/verificar`, { metodo: "POST" });
    Object.assign(c, r);
    renderHistorial();
    renderDashboard();
    const textos = {
      pagado: [`¡Pago procesado! ${c.cliente || "El cliente"} ya pagó la cotización ${c.numero}.`, "ok"],
      vencido: [`El link de ${c.numero} venció sin pagarse. Puedes generar uno nuevo.`, "err"],
      anulado: [`El link de ${c.numero} fue anulado. Puedes generar uno nuevo.`, "err"],
    };
    const [texto, tipo] = textos[r.estadoPago] || [`La cotización ${c.numero} todavía está pendiente de pago.`, "info"];
    alerta($("alert-historial"), texto, tipo);
  } catch (e) {
    alerta($("alert-historial"), e.message, "err");
  } finally {
    ocultarCargando();
  }
}

/* ═══════════════════════════════════════════════
   PROCEDER A EMITIR
   Fotos de inspección (Ley + Extensión y Full) + documentos del cliente
   (+ aseguradora y monto en Full). Todo se manda en un solo envío; el
   servidor sube los archivos a Zoho y, si suben todos, pasa la
   cotización a "En revisión".
═══════════════════════════════════════════════ */
const MAX_MB_ARCHIVO = 10;
let emitir = null;   // { cotizacion, fotos: { key: { blob, url } }, docs: [{ id, blob, nombre, url, esPdf }], fotoKey }

function abrirEmitir(id) {
  const c = cotizaciones.find(x => x.id === id);
  if (!c) return;
  cerrarEmitir();
  emitir = { cotizacion: c, fotos: {}, docs: [], fotoKey: null };

  $("emitir-resumen").textContent = `${c.numero} · ${c.cliente} · ${[c.marca, c.modelo, c.anio].filter(Boolean).join(" ")} · ${c.tipoSeguro}`;

  const esFull = Reglas.esSeguroFull(c.tipoSeguro);
  $("emitir-full").style.display = esFull ? "" : "none";
  if (esFull) {
    $("em-aseguradora").innerHTML = '<option value="">Selecciona...</option>' +
      catalogos.aseguradoras.map(a => `<option value="${escapar(a.id)}">${escapar(a.nombre)}</option>`).join("");
    $("em-monto").value = "";
  }
  $("emitir-fotos").style.display = Reglas.requiereInspeccion(c.tipoSeguro) ? "" : "none";

  marcarErrores($("form-emitir"));
  limpiarAlerta($("alert-emitir"));
  renderFotosEmitir();
  renderDocsEmitir();
  $("modal-emitir").classList.add("active");
}

function cerrarEmitir() {
  if (emitir) {
    Object.values(emitir.fotos).forEach(f => URL.revokeObjectURL(f.url));
    emitir.docs.forEach(d => d.url && URL.revokeObjectURL(d.url));
  }
  emitir = null;
  $("modal-emitir").classList.remove("active");
}

function renderFotosEmitir(invalidas = []) {
  const fotos = Reglas.FOTOS_INSPECCION;
  const listas = fotos.filter(f => emitir.fotos[f.key]).length;
  $("em-foto-count").textContent = `${listas} / ${fotos.length}`;
  $("em-foto-fill").style.width = `${(listas / fotos.length) * 100}%`;

  $("em-photo-grid").innerHTML = fotos.map((f, i) => {
    const foto = emitir.fotos[f.key];
    return `<div class="photo-tile ${foto ? "filled" : ""} ${invalidas.includes(f.key) ? "invalid" : ""}" data-foto="${f.key}" role="button" tabindex="0" title="${escapar(f.label)}">
      ${foto
        ? `<img class="ph-preview" src="${foto.url}" alt="${escapar(f.label)}"/>
           <button type="button" class="ph-quitar" data-quitar-foto="${f.key}" aria-label="Quitar foto"><i class="ti ti-x"></i></button>
           <div class="ph-overlay" style="opacity:1;"><span>${escapar(f.label)}</span></div>`
        : `<span class="ph-num">${i + 1}</span>
           <div class="ph-icon-wrap"><i class="ti ${f.icon} ph-icon"></i></div>
           <div class="ph-label">${escapar(f.label)}</div>`}
    </div>`;
  }).join("");
}

function renderDocsEmitir() {
  $("em-docs-lista").innerHTML = emitir.docs.map(d => `
    <div class="documento-item">
      ${d.esPdf ? `<div class="documento-icon"><i class="ti ti-file-type-pdf"></i></div>` : `<img class="documento-thumb" src="${d.url}" alt=""/>`}
      <div class="documento-info">
        <div class="documento-nombre">${escapar(d.nombre)}</div>
        <div class="documento-tipo">${d.esPdf ? "PDF" : "Imagen"} · ${(d.blob.size / 1024 / 1024).toFixed(1)} MB</div>
      </div>
      <button type="button" class="documento-remove" data-quitar-doc="${d.id}" aria-label="Quitar documento"><i class="ti ti-trash"></i></button>
    </div>`).join("");
}

/* Las fotos del celular pesan 3–8 MB: se reducen a 1600 px en JPEG
   antes de subirlas (se ven igual de bien y suben mucho más rápido). */
async function comprimirImagen(archivo, maxLado = 1600, calidad = 0.82) {
  let imagen;
  try {
    imagen = await createImageBitmap(archivo, { imageOrientation: "from-image" });
  } catch {
    throw new Error("No se pudo leer la imagen. Usa una foto JPG o PNG.");
  }
  const escala = Math.min(1, maxLado / Math.max(imagen.width, imagen.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(imagen.width * escala);
  canvas.height = Math.round(imagen.height * escala);
  canvas.getContext("2d").drawImage(imagen, 0, 0, canvas.width, canvas.height);
  imagen.close?.();
  return new Promise((ok, falla) => canvas.toBlob(b => b ? ok(b) : falla(new Error("No se pudo procesar la imagen.")), "image/jpeg", calidad));
}

async function elegirFoto(archivo) {
  const key = emitir?.fotoKey;
  if (!archivo || !key) return;
  const tile = document.querySelector(`[data-foto="${key}"]`);
  tile?.classList.add("procesando");
  const actual = emitir;
  actual.procesando = (actual.procesando || 0) + 1;
  try {
    const blob = await comprimirImagen(archivo).finally(() => actual.procesando--);
    if (emitir !== actual) return;   // se cerró la ventana mientras se procesaba
    if (emitir.fotos[key]) URL.revokeObjectURL(emitir.fotos[key].url);
    emitir.fotos[key] = { blob, url: URL.createObjectURL(blob) };
    renderFotosEmitir();
  } catch (e) {
    tile?.classList.remove("procesando");
    alerta($("alert-emitir"), e.message, "err");
  }
}

async function agregarDocumentos(archivos) {
  const alertEl = $("alert-emitir");
  limpiarAlerta(alertEl);
  const actual = emitir;
  actual.procesando = (actual.procesando || 0) + 1;
  try { await agregarDocumentosUnoAUno(archivos, actual, alertEl); } finally { actual.procesando--; }
  if (emitir === actual) renderDocsEmitir();
}

async function agregarDocumentosUnoAUno(archivos, actual, alertEl) {
  for (const archivo of archivos) {
    const esPdf = archivo.type === "application/pdf" || /\.pdf$/i.test(archivo.name);
    try {
      if (!esPdf && !archivo.type.startsWith("image/")) throw new Error(`"${archivo.name}" no es una imagen ni un PDF.`);
      const blob = esPdf ? archivo : await comprimirImagen(archivo, 2000, 0.85);
      if (blob.size > MAX_MB_ARCHIVO * 1024 * 1024) throw new Error(`"${archivo.name}" pesa más de ${MAX_MB_ARCHIVO} MB.`);
      if (actual.docs.length >= 10) throw new Error("Máximo 10 documentos.");
      const nombre = esPdf ? archivo.name : archivo.name.replace(/\.[^.]*$/, "") + ".jpg";
      actual.docs.push({ id: crypto.randomUUID(), blob, nombre, esPdf, url: esPdf ? null : URL.createObjectURL(blob) });
    } catch (e) {
      alerta(alertEl, e.message, "err");
    }
  }
}

/* Envío con XMLHttpRequest (no fetch) para mostrar el avance de la subida */
function enviarFormulario(url, formData, alProgresar) {
  return new Promise((ok, falla) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true;
    xhr.upload.onprogress = ev => ev.lengthComputable && alProgresar(ev.loaded / ev.total);
    xhr.upload.onload = () => alProgresar(1);
    xhr.onload = () => {
      let json = {};
      try { json = JSON.parse(xhr.responseText); } catch { /* respuesta sin JSON */ }
      if (xhr.status === 401) mostrarLogin();
      xhr.status >= 200 && xhr.status < 300 ? ok(json) : falla(new ErrorApi(json.error || `Error ${xhr.status}`, xhr.status, json));
    };
    xhr.onerror = () => falla(new ErrorApi("Se perdió la conexión. Revisa tu internet e intenta de nuevo.", 0, {}));
    xhr.send(formData);
  });
}

async function enviarEmitir(ev) {
  ev.preventDefault();
  const c = emitir.cotizacion;
  const alertEl = $("alert-emitir");
  const form = $("form-emitir");
  const esFull = Reglas.esSeguroFull(c.tipoSeguro);
  const conFotos = Reglas.requiereInspeccion(c.tipoSeguro);
  if (emitir.procesando) {
    alerta(alertEl, "Espera un momento: todavía se están procesando fotos o documentos.", "info");
    return;
  }

  // Misma validación que el servidor, sin esperar a la red
  const errores = {};
  const fotosFaltantes = conFotos ? Reglas.FOTOS_INSPECCION.filter(f => !emitir.fotos[f.key]).map(f => f.key) : [];
  if (esFull) {
    if (!$("em-aseguradora").value) errores.aseguradora = "Selecciona la aseguradora.";
    if (!(numeroDesdeTexto($("em-monto").value) > 0)) errores.montoFull = "Ingresa el monto cotizado.";
  }
  marcarErrores(form, errores);
  renderFotosEmitir(fotosFaltantes);
  const faltanDocs = !emitir.docs.length;
  $("em-doc-zone").style.borderColor = faltanDocs ? "var(--err)" : "";
  if (Object.keys(errores).length || fotosFaltantes.length || faltanDocs) {
    const partes = [];
    if (Object.keys(errores).length) partes.push("la aseguradora y el monto");
    if (fotosFaltantes.length) partes.push(`${fotosFaltantes.length} foto(s) de inspección`);
    if (faltanDocs) partes.push("los documentos del cliente");
    alerta(alertEl, `Falta: ${partes.join(", ")}.`, "err");
    return;
  }

  const datos = new FormData();
  if (esFull) {
    datos.append("aseguradoraId", $("em-aseguradora").value);
    datos.append("montoFull", String(numeroDesdeTexto($("em-monto").value)));
  }
  if (conFotos) Reglas.FOTOS_INSPECCION.forEach(f => datos.append(f.key, emitir.fotos[f.key].blob, `${f.key}.jpg`));
  emitir.docs.forEach(d => datos.append("documentos", d.blob, d.nombre));

  const btn = $("btn-enviar-emitir");
  btn.disabled = true;
  alertEl.innerHTML = `Subiendo archivos... <div class="barra-subida"><div id="em-barra"></div></div>`;
  alertEl.className = "alert show info";
  try {
    const r = await enviarFormulario(`/api/cotizaciones/${encodeURIComponent(c.id)}/proceder-a-emitir`, datos, p => {
      const barra = $("em-barra");
      if (barra) barra.style.width = `${Math.round(p * 100)}%`;
      if (p >= 1) alertEl.firstChild.textContent = "Guardando en Zoho (puede tardar un minuto)... ";
    });
    Object.assign(c, { estado: r.estado, aseguradora: r.aseguradora });
    cerrarEmitir();
    renderHistorial();
    renderDashboard();
    switchView("historial");
    alerta($("alert-historial"), `Listo: la cotización ${c.numero} se envió a revisión. VRA revisará las fotos y documentos para emitir la póliza.`, "ok");
  } catch (e) {
    const errs = e.datos?.errores || {};
    marcarErrores(form, errs);
    const fotosMal = Reglas.FOTOS_INSPECCION.map(f => f.key).filter(k => errs[k]);
    if (fotosMal.length) renderFotosEmitir(fotosMal);
    alerta(alertEl, errs.documentos || e.message, "err");
  } finally {
    btn.disabled = false;
  }
}

/* ═══════════════════════════════════════════════
   CLIENTES
═══════════════════════════════════════════════ */
function filtrarClientes(texto) {
  const q = texto.trim().toLowerCase();
  const qDigitos = q.replace(/\D/g, "");
  return clientes.filter(c => !q
    || c.nombre.toLowerCase().includes(q)
    || (qDigitos && (c.cedula.replace(/\D/g, "").includes(qDigitos) || c.telefono.replace(/\D/g, "").includes(qDigitos))));
}

function filaCliente(c) {
  const n = cotizaciones.filter(x => x.contactoId === c.id).length;
  return `<div class="hist-item" style="cursor:default;">
    <div class="hist-avatar cliente" aria-hidden="true">${c.nombre ? escapar(iniciales(c.nombre)) : `<i class="ti ti-user"></i>`}</div>
    <div class="hist-main">
      <div class="hist-name">${escapar(c.nombre || "Sin nombre")}</div>
      <div class="hist-sub">${escapar([formatoCedula(c.cedula), formatoTelefono(c.telefono), c.correo].filter(Boolean).join(" · "))}</div>
      <div class="hist-sub">${n} cotizaci${n === 1 ? "ón" : "ones"}${c.correo ? "" : ` · <span style="color:var(--err);">sin correo</span>`}</div>
    </div>
    <div class="hist-meta">
      <button class="btn btn-primary btn-accion-lista" data-cotizar-cliente="${escapar(c.id)}"><i class="ti ti-file-plus"></i> Cotizar</button>
    </div>
  </div>`;
}

function renderClientes() {
  const lista = filtrarClientes($("clientes-buscar").value);
  $("clientes-lista").innerHTML = lista.length
    ? lista.map(filaCliente).join("")
    : vacio(clientes.length ? "Ningún cliente coincide con la búsqueda." : "Aún no hay clientes. Crea el primero con «Nuevo cliente».", "ti-users");
}

/* Selector de cliente dentro de "Nueva cotización" (los 6 más recientes o los que coinciden) */
function renderSelectorCliente() {
  const texto = $("nueva-buscar-cliente").value;
  const lista = texto.trim() ? filtrarClientes(texto) : [...clientes].sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")));
  $("nueva-clientes-lista").innerHTML = lista.length
    ? lista.slice(0, 6).map(filaCliente).join("") + (lista.length > 6 ? `<div class="hist-sub" style="text-align:center;margin-top:8px;">Y ${lista.length - 6} más: escribe para buscar.</div>` : "")
    : vacio(clientes.length ? "Ningún cliente coincide. Puedes registrarlo con «Nuevo cliente»." : "Aún no tienes clientes. Registra el primero con «Nuevo cliente».", "ti-users");
}

function abrirNuevoCliente() {
  $("form-cliente").reset();
  marcarErrores($("form-cliente"));
  limpiarAlerta($("alert-cliente"));
  const conJCE = !!catalogos?.jceDisponible;
  $("btn-consultar-cedula").style.display = conJCE ? "" : "none";
  bloquearNombre(conJCE);
  pista("");
  $("modal-cliente").classList.add("active");
  $("nc-cedula").focus();
}

/* ─── Consulta de cédula (JCE) ───
   Con la JCE activa, el nombre no se escribe: lo llena la consulta, para
   que en Zoho quede siempre el nombre oficial (el servidor lo vuelve a
   verificar al guardar). Única excepción: letras que la JCE devolvió
   ilegibles ("MU?OZ"), que se pueden corregir. */
function bloquearNombre(bloquear) {
  const input = $("nc-nombre");
  input.readOnly = bloquear;
  input.value = "";
  input.placeholder = bloquear ? "Se completa al consultar la cédula" : "";
}

function pista(texto, tipo = "") {
  const el = $("nc-cedula-hint");
  el.textContent = texto;
  el.className = `field-hint ${tipo}`;
}

async function consultarCedula() {
  const cedula = $("nc-cedula").value.replace(/\D/g, "");
  marcarErrores($("form-cliente"));
  if (cedula.length !== 11) {
    marcarErrores($("form-cliente"), { cedula: "La cédula debe tener 11 dígitos." });
    return;
  }
  const btn = $("btn-consultar-cedula");
  btn.disabled = true;
  btn.innerHTML = `<i class="ti ti-loader-2 spin"></i> Buscando...`;
  pista("");
  try {
    const r = await api("/clientes/consultar-cedula", { metodo: "POST", body: { cedula } });
    if (!r.disponible) { bloquearNombre(false); return; }
    $("nc-nombre").value = r.nombre;
    if (r.letrasPerdidas) {
      $("nc-nombre").readOnly = false;
      $("nc-nombre").focus();
      pista(`La JCE devolvió letras ilegibles (normalmente la Ñ). Corrige solo los "?" del nombre.`, "warn");
    } else {
      pista(`Encontrado en la JCE ✓`, "ok");
      $("nc-telefono").focus();
    }
  } catch (e) {
    bloquearNombre(true);
    marcarErrores($("form-cliente"), { cedula: e.message });
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="ti ti-id-badge-2"></i> Consultar JCE`;
  }
}

function cerrarNuevoCliente() {
  $("modal-cliente").classList.remove("active");
}

async function guardarNuevoCliente(ev) {
  ev.preventDefault();
  const form = $("form-cliente");
  const btn = $("btn-guardar-cliente");
  marcarErrores(form);
  if (catalogos?.jceDisponible && !$("nc-nombre").value.trim()) {
    marcarErrores(form, { cedula: "Toca «Consultar JCE» para buscar el nombre del cliente." });
    return;
  }
  btn.disabled = true;
  alerta($("alert-cliente"), "Guardando cliente...", "info");
  try {
    const nuevo = await api("/clientes", { metodo: "POST", body: {
      cedula: $("nc-cedula").value, nombre: $("nc-nombre").value, telefono: $("nc-telefono").value,
      correo: $("nc-correo").value, direccion: $("nc-direccion").value,
    } });
    clientes.push(nuevo);
    clientes.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    renderClientes();
    renderDashboard();
    cerrarNuevoCliente();
    cotizarParaCliente(nuevo.id);
  } catch (e) {
    marcarErrores(form, e.datos?.errores);
    // Ya era suyo: se ofrece cotizarle directamente
    if (e.status === 409 && e.datos?.cliente) {
      const existente = e.datos.cliente;
      if (!clientes.some(c => c.id === existente.id)) clientes.push(existente);
      cerrarNuevoCliente();
      cotizarParaCliente(existente.id);
      alerta($("alert-nueva"), `Ese cliente ya estaba registrado (${existente.nombre}). Puedes cotizarle aquí.`, "info");
    } else {
      alerta($("alert-cliente"), e.message, "err");
    }
  } finally {
    btn.disabled = false;
  }
}

/* ═══════════════════════════════════════════════
   NUEVA COTIZACIÓN
═══════════════════════════════════════════════ */
function cotizarParaCliente(id) {
  clienteActual = clientes.find(c => c.id === id) || null;
  limpiarFormulario();
  switchView("nueva");
}

function actualizarVistaNueva() {
  const hay = !!clienteActual;
  $("nueva-sin-cliente").style.display = hay ? "none" : "block";
  $("form-cotizacion").style.display = hay ? "block" : "none";
  if (hay) {
    $("cliente-sel-nombre").textContent = clienteActual.nombre;
    $("cliente-sel-cedula").textContent = formatoCedula(clienteActual.cedula) || "—";
  } else {
    renderSelectorCliente();
  }
}

function llenarSelectsCotizador() {
  const opciones = lista => '<option value="">Selecciona...</option>' +
    lista.map(x => `<option value="${escapar(x.id)}">${escapar(x.nombre)}</option>`).join("");
  $("f-tipo-vehiculo").innerHTML = opciones(catalogos.tiposVehiculo);
  $("f-uso").innerHTML = opciones(catalogos.usosVehiculo);
}

const tipoSeguroElegido = () => catalogos?.tiposSeguro.find(t => t.id === document.querySelector('input[name="tipo-seguro"]:checked')?.value) || null;
const tipoVehiculoElegido = () => catalogos?.tiposVehiculo.find(t => t.id === $("f-tipo-vehiculo").value) || null;
const usoElegido = () => catalogos?.usosVehiculo.find(u => u.id === $("f-uso").value) || null;

function renderSeguroOptions() {
  const cont = $("seguro-options");
  if (!catalogos?.tiposSeguro.length) {
    cont.innerHTML = `<div class="empty-inline">No hay tipos de seguro disponibles.</div>`;
    return;
  }
  const uso = usoElegido();
  const bloqueaExtension = uso && !Reglas.esUsoPrivado(uso.nombre);
  const previa = tipoSeguroElegido()?.id;

  cont.innerHTML = catalogos.tiposSeguro.map(ts => {
    const bloqueada = bloqueaExtension && Reglas.esLeyExtension(ts.nombre);
    const marcada = !bloqueada && ts.id === previa;
    const desc = bloqueada ? "No disponible para este uso del vehículo (solo uso privado)."
      : Reglas.esSeguroFull(ts.nombre) ? "Cobertura completa por valor asegurado. Se cotiza con las aseguradoras."
      : "Cobertura con prima calculada por vehículo.";
    return `<label class="seguro-card${bloqueada ? " disabled" : ""}${marcada ? " checked" : ""}">
      <input type="radio" name="tipo-seguro" value="${escapar(ts.id)}" ${bloqueada ? "disabled" : ""} ${marcada ? "checked" : ""}/>
      ${Reglas.requiereInspeccion(ts.nombre) ? '<span class="seguro-tag">Requiere inspección</span>' : ""}
      <div class="seguro-name">${escapar(ts.nombre)}</div>
      <div class="seguro-desc">${desc}</div>
    </label>`;
  }).join("");
  actualizarSecciones();
}

function actualizarSecciones() {
  document.querySelectorAll(".seguro-card").forEach(card => card.classList.toggle("checked", card.querySelector("input").checked));
  const ts = tipoSeguroElegido();
  const esFull = ts ? Reglas.esSeguroFull(ts.nombre) : false;
  $("prima-section").classList.toggle("active", !!ts && !esFull);
  $("full-section").classList.toggle("active", esFull);
  if (ts) $("err-tipo-seguro").style.display = "none";

  const esMoto = Reglas.esMoto(tipoVehiculoElegido()?.nombre);
  $("cilindraje-req").style.display = esMoto ? "inline" : "none";
  $("cilindraje-hint").textContent = esMoto ? "Determina la prima del seguro para motocicletas." : "Puede afectar la prima según el motor (opcional).";

  if (ts && !esFull) renderPrima();
}

function renderPrima() {
  const ts = tipoSeguroElegido();
  const tv = tipoVehiculoElegido();
  const cilindraje = $("f-cilindraje").value;
  const esMoto = Reglas.esMoto(tv?.nombre);

  const chips = [
    ["Tipo de vehículo", tv?.nombre || ""],
    ["Marca", $("f-marca").value.trim()],
    ["Modelo", $("f-modelo").value.trim()],
    ["Cilindraje", cilindraje ? `${cilindraje} cc` : ""],
  ];
  $("prima-recap").innerHTML = chips.map(([label, valor]) => {
    const opcional = !valor && label === "Cilindraje" && !esMoto;
    return `<div class="prima-chip ${valor || opcional ? "" : "empty"}"><label>${label}</label><span>${escapar(valor || (opcional ? "Opcional" : "Pendiente"))}</span></div>`;
  }).join("");

  $("beneficios-list").innerHTML = catalogos.beneficios.length
    ? catalogos.beneficios.map(b => {
        const sel = beneficiosElegidos.has(b.id);
        return `<label class="beneficio-item ${sel ? "checked" : ""}">
          <input type="checkbox" data-beneficio="${escapar(b.id)}" ${sel ? "checked" : ""}/>
          <div class="beneficio-info"><span class="beneficio-nombre">${escapar(b.nombre || "(sin nombre)")}</span></div>
          <span class="beneficio-estado ${sel ? "incluido" : "opcional"}">${sel ? "Incluido" : "Opcional"}</span>
          <span class="beneficio-monto">+ ${formatoRD(b.monto)}</span>
        </label>`;
      }).join("")
    : `<div class="empty-inline">No hay beneficios adicionales disponibles por el momento.</div>`;

  const { prima, extras, total } = Reglas.calcularTotal(catalogos, {
    tipoSeguroId: ts?.id, tipoVehiculoId: tv?.id, cilindraje, beneficios: [...beneficiosElegidos],
  });
  $("prima-monto").textContent = total != null ? `${formatoRD(total)} / año` : "—";
  $("prima-breakdown").innerHTML = prima != null
    ? `<div class="prima-line"><span>Prima del seguro</span><span>${formatoRD(prima)}</span></div>` +
      extras.map(b => `<div class="prima-line"><span>${escapar(b.nombre)}</span><span>+ ${formatoRD(b.monto)}</span></div>`).join("")
    : (ts && tv ? `<div class="prima-line"><span>No hay tarifa para esta combinación.</span></div>` : "");
}

function datosFormulario() {
  return {
    contactoId: clienteActual?.id,
    tipoSeguroId: tipoSeguroElegido()?.id,
    tipoVehiculoId: $("f-tipo-vehiculo").value,
    usoId: $("f-uso").value,
    marca: $("f-marca").value.trim(),
    modelo: $("f-modelo").value.trim(),
    anio: $("f-anio").value,
    version: $("f-version").value.trim(),
    cilindraje: $("f-cilindraje").value,
    valorAsegurado: numeroDesdeTexto($("f-valor-asegurado").value),
    beneficios: [...beneficiosElegidos],
  };
}

function mostrarErroresCotizacion(errores) {
  marcarErrores($("form-cotizacion"), errores);
  const err = $("err-tipo-seguro");
  err.textContent = errores.tipo_seguro || "";
  err.style.display = errores.tipo_seguro ? "block" : "none";
  document.querySelector("#form-cotizacion .field.invalid, #err-tipo-seguro[style*='block']")?.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function guardarCotizacion(ev) {
  ev.preventDefault();
  const datos = datosFormulario();
  const alertEl = $("alert-nueva");

  // Misma validación que el servidor, para avisar sin esperar a la red
  const { errores } = Reglas.validarCotizacion(catalogos, datos);
  mostrarErroresCotizacion(errores);
  if (Object.keys(errores).length) {
    alerta(alertEl, "Revisa los campos marcados en rojo antes de continuar.", "err");
    return;
  }

  const btn = $("btn-guardar");
  btn.disabled = true;
  mostrarCargando("Guardando cotización en Zoho...");
  try {
    const r = await api("/cotizaciones", { metodo: "POST", body: datos });
    limpiarAlerta(alertEl);
    cotizaciones.unshift({ ...r, fecha: new Date().toISOString().slice(0, 10), contactoId: datos.contactoId, prima: r.total ?? r.prima });
    renderDashboard();
    renderHistorial();
    renderClientes();
    mostrarCotizacionGuardada(r);
  } catch (e) {
    if (e.datos?.errores) mostrarErroresCotizacion(e.datos.errores);
    alerta(alertEl, e.message, "err");
  } finally {
    btn.disabled = false;
    ocultarCargando();
  }
}

function mostrarCotizacionGuardada(r) {
  const esFull = Reglas.esSeguroFull(r.tipoSeguro);
  $("form-cotizacion").style.display = "none";
  const card = $("cotizacion-guardada");
  card.style.display = "block";
  card.innerHTML = `
    <div class="card-title"><i class="ti ti-circle-check" style="color:var(--success);"></i> Cotización guardada · ${escapar(r.numero)}</div>
    <div class="card-subtitle">${escapar(r.cliente)} · ${escapar([r.marca, r.modelo, r.anio, r.version].filter(Boolean).join(" "))} · ${escapar(r.tipoVehiculo)} (${escapar(r.uso)})</div>
    <div class="prima-result">
      <div class="prima-result-label">${escapar(r.tipoSeguro)}</div>
      <div class="prima-result-amount">${esFull ? formatoRD(r.valorAsegurado) : formatoRD(r.total) + " / año"}</div>
      <div class="prima-breakdown">
        ${esFull
          ? `<div class="prima-line"><span>Valor asegurado. La prima la cotiza VRA con las aseguradoras.</span></div>`
          : `<div class="prima-line"><span>Prima del seguro</span><span>${formatoRD(r.prima)}</span></div>` +
            r.beneficios.map(b => `<div class="prima-line"><span>${escapar(b.nombre)}</span><span>+ ${formatoRD(b.monto)}</span></div>`).join("")}
      </div>
    </div>
    <div class="siguiente-paso">
      <i class="ti ti-${esFull ? "send" : "file-certificate"}"></i>
      <div>
        <strong>Siguiente paso</strong>
        <span>${esFull
          ? "Envíala a cotizar: VRA consulta a las aseguradoras y, cuando esté en «Cotizado», procedes a emitir."
          : r.requiereInspeccion
            ? "Proceder a emitir: sube las 14 fotos de inspección del vehículo y los documentos del cliente."
            : "Proceder a emitir: sube la matrícula, la licencia y la cédula del cliente."}</span>
      </div>
    </div>
    <div class="form-actions" style="margin-top:16px;">
      <button class="btn btn-secondary" id="btn-otra-cotizacion"><i class="ti ti-plus"></i> Otra cotización</button>
      ${esFull
        ? `<button class="btn btn-primary" data-enviar-a-cotizar="${escapar(r.id)}"><i class="ti ti-send"></i> Enviar a cotizar</button>`
        : `<button class="btn btn-primary" data-emitir="${escapar(r.id)}"><i class="ti ti-file-certificate"></i> Proceder a emitir</button>`}
    </div>`;
  $("btn-otra-cotizacion").addEventListener("click", () => { limpiarFormulario(); actualizarVistaNueva(); });
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function limpiarFormulario() {
  $("form-cotizacion").reset();
  beneficiosElegidos = new Set();
  marcarErrores($("form-cotizacion"));
  $("err-tipo-seguro").style.display = "none";
  $("cotizacion-guardada").style.display = "none";
  limpiarAlerta($("alert-nueva"));
  if (catalogos) renderSeguroOptions();
}

/* ═══════════════════════════════════════════════
   ADMIN
═══════════════════════════════════════════════ */
async function refrescarCache() {
  try {
    await api("/catalogos/refrescar", { metodo: "POST" });
    catalogos = await api("/catalogos");
    llenarSelectsCotizador();
    renderSeguroOptions();
    alerta($("admin-alert"), "Listo. Las tarifas y catálogos se volvieron a leer de Zoho.", "ok");
  } catch (e) {
    alerta($("admin-alert"), e.message, "err");
  }
}

/* ═══════════════════════════════════════════════
   NAVEGACIÓN Y EVENTOS
═══════════════════════════════════════════════ */
const TITULOS = { dashboard: "Inicio", nueva: "Nueva cotización", historial: "Cotizaciones", clientes: "Clientes", admin: "Administración" };

function switchView(vista) {
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.view === vista));
  $("dropdown-menu").classList.remove("show");
  document.querySelectorAll(".view-panel").forEach(p => p.classList.toggle("active", p.dataset.viewPanel === vista));
  $("topbar-title").textContent = TITULOS[vista] || "";
  if (vista === "nueva") actualizarVistaNueva();
  window.scrollTo({ top: 0 });
}

document.addEventListener("DOMContentLoaded", async () => {
  $("login-form").addEventListener("submit", login);
  $("btn-logout").addEventListener("click", logout);
  $("btn-logout-sidebar").addEventListener("click", logout);
  $("anio-actual").textContent = new Date().getFullYear();
  $("btn-ver-codigo").addEventListener("click", () => {
    const input = $("login-codigo");
    const ver = input.type === "password";
    input.type = ver ? "text" : "password";
    $("btn-ver-codigo").innerHTML = `<i class="ti ti-eye${ver ? "-off" : ""}"></i>`;
    $("btn-ver-codigo").setAttribute("aria-label", ver ? "Ocultar código" : "Mostrar código");
  });
  $("btn-refrescar-cache").addEventListener("click", refrescarCache);
  $("profile-btn").addEventListener("click", ev => { ev.stopPropagation(); $("dropdown-menu").classList.toggle("show"); });
  document.querySelectorAll(".nav-item").forEach(b => b.addEventListener("click", () => switchView(b.dataset.view)));

  // Botones generados dinámicamente (delegación)
  document.addEventListener("click", ev => {
    $("dropdown-menu").classList.remove("show");
    const ir = ev.target.closest("[data-ir]");
    if (ir) { ev.preventDefault(); switchView(ir.dataset.ir); return; }
    const irEstado = ev.target.closest("[data-ir-estado]");
    if (irEstado) {
      $("hist-buscar").value = "";
      const atajos = { "por-emitir": FILTRO_POR_EMITIR, "pago-pendiente": FILTRO_PAGO_PENDIENTE, "pagadas": FILTRO_PAGADAS };
      renderHistorial(atajos[irEstado.dataset.irEstado] || irEstado.dataset.irEstado);
      switchView("historial");
      return;
    }
    const cotizar = ev.target.closest("[data-cotizar-cliente]");
    if (cotizar) { cotizarParaCliente(cotizar.dataset.cotizarCliente); return; }
    const enviar = ev.target.closest("[data-enviar-a-cotizar]");
    if (enviar) { enviarACotizar(enviar.dataset.enviarACotizar); return; }
    const emitirBtn = ev.target.closest("[data-emitir]");
    if (emitirBtn) { limpiarAlerta($("alert-historial")); abrirEmitir(emitirBtn.dataset.emitir); return; }
    const link = ev.target.closest("[data-link-generar], [data-link-copiar], [data-link-verificar]");
    if (link) {
      const { linkGenerar, linkCopiar, linkVerificar } = link.dataset;
      if (linkGenerar) generarLinkPago(linkGenerar);
      else if (linkCopiar) copiarLinkPago(linkCopiar);
      else verificarPago(linkVerificar);
    }
  });

  // Proceder a emitir
  $("form-emitir").addEventListener("submit", enviarEmitir);
  $("btn-cerrar-emitir").addEventListener("click", cerrarEmitir);
  $("btn-cancelar-emitir").addEventListener("click", cerrarEmitir);
  $("em-photo-grid").addEventListener("click", ev => {
    const quitar = ev.target.closest("[data-quitar-foto]");
    if (quitar) {
      const key = quitar.dataset.quitarFoto;
      URL.revokeObjectURL(emitir.fotos[key].url);
      delete emitir.fotos[key];
      renderFotosEmitir();
      return;
    }
    const tile = ev.target.closest("[data-foto]");
    if (!tile) return;
    emitir.fotoKey = tile.dataset.foto;
    $("em-input-foto").value = "";
    $("em-input-foto").click();
  });
  $("em-photo-grid").addEventListener("keydown", ev => {
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.dataset.foto) { ev.preventDefault(); ev.target.click(); }
  });
  $("em-input-foto").addEventListener("change", ev => elegirFoto(ev.target.files[0]));
  $("em-doc-zone").addEventListener("click", ev => { if (ev.target.id !== "em-input-docs") $("em-input-docs").click(); });
  $("em-doc-zone").addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); $("em-input-docs").click(); } });
  $("em-input-docs").addEventListener("change", async ev => {
    await agregarDocumentos([...ev.target.files]);
    $("em-doc-zone").style.borderColor = "";
    ev.target.value = "";
  });
  $("em-docs-lista").addEventListener("click", ev => {
    const quitar = ev.target.closest("[data-quitar-doc]");
    if (!quitar) return;
    const i = emitir.docs.findIndex(d => d.id === quitar.dataset.quitarDoc);
    if (emitir.docs[i]?.url) URL.revokeObjectURL(emitir.docs[i].url);
    emitir.docs.splice(i, 1);
    renderDocsEmitir();
  });
  $("em-monto").addEventListener("blur", ev => {
    const n = numeroDesdeTexto(ev.target.value);
    ev.target.value = n == null ? "" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  });
  $("form-emitir").addEventListener("input", ev => ev.target.closest(".field")?.classList.remove("invalid"));
  $("form-emitir").addEventListener("change", ev => ev.target.closest(".field")?.classList.remove("invalid"));

  // Historial y clientes
  $("hist-buscar").addEventListener("input", () => renderHistorial());
  $("hist-estado").addEventListener("change", () => renderHistorial());

  // Revisión automática de pagos: al volver a la pestaña y cada 2 minutos
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") revisarPagos(); });
  setInterval(revisarPagos, 2 * 60 * 1000);
  $("clientes-buscar").addEventListener("input", renderClientes);

  // Nuevo cliente
  $("btn-nuevo-cliente").addEventListener("click", abrirNuevoCliente);
  $("btn-nuevo-cliente-2").addEventListener("click", abrirNuevoCliente);
  $("nueva-buscar-cliente").addEventListener("input", renderSelectorCliente);
  $("btn-cambiar-cliente").addEventListener("click", () => {
    clienteActual = null;
    $("nueva-buscar-cliente").value = "";
    limpiarFormulario();
    actualizarVistaNueva();
    $("nueva-buscar-cliente").focus();
  });
  $("btn-cerrar-cliente").addEventListener("click", cerrarNuevoCliente);
  $("modal-cliente").addEventListener("click", ev => { if (ev.target.id === "modal-cliente") cerrarNuevoCliente(); });
  $("form-cliente").addEventListener("submit", guardarNuevoCliente);
  $("nc-cedula").addEventListener("input", ev => {
    ev.target.value = formatoCedula(ev.target.value);
    // Cambió la cédula: el nombre consultado ya no vale
    if (catalogos?.jceDisponible && $("nc-nombre").value) { bloquearNombre(true); pista(""); }
  });
  $("nc-cedula").addEventListener("keydown", ev => {
    if (ev.key === "Enter" && catalogos?.jceDisponible) { ev.preventDefault(); consultarCedula(); }
  });
  $("btn-consultar-cedula").addEventListener("click", consultarCedula);
  $("nc-telefono").addEventListener("input", ev => { ev.target.value = formatoTelefono(ev.target.value); });

  // Cotizador
  const form = $("form-cotizacion");
  form.addEventListener("submit", guardarCotizacion);
  $("btn-limpiar").addEventListener("click", limpiarFormulario);
  $("f-uso").addEventListener("change", renderSeguroOptions);       // Ley + Extensión depende del uso
  $("f-tipo-vehiculo").addEventListener("change", actualizarSecciones);
  ["f-marca", "f-modelo", "f-cilindraje"].forEach(id => $(id).addEventListener("input", () => {
    if ($("prima-section").classList.contains("active")) renderPrima();
  }));
  $("seguro-options").addEventListener("change", actualizarSecciones);
  $("beneficios-list").addEventListener("change", ev => {
    const id = ev.target.dataset.beneficio;
    if (!id) return;
    ev.target.checked ? beneficiosElegidos.add(id) : beneficiosElegidos.delete(id);
    renderPrima();
  });
  $("f-valor-asegurado").addEventListener("blur", ev => {
    const n = numeroDesdeTexto(ev.target.value);
    ev.target.value = n == null ? "" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  });
  // Quitar el rojo de un campo en cuanto se corrige
  form.addEventListener("input", ev => ev.target.closest(".field")?.classList.remove("invalid"));
  form.addEventListener("change", ev => ev.target.closest(".field")?.classList.remove("invalid"));
  $("form-cliente").addEventListener("input", ev => ev.target.closest(".field")?.classList.remove("invalid"));

  // ¿Ya hay sesión? (cookie)
  try {
    const { usuario } = await api("/yo");
    await entrar(usuario);
  } catch {
    mostrarLogin();
  }
});
