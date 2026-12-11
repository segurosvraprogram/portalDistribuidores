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
  clienteActual = null;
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

  return `<div class="hist-item" style="cursor:default;">
    <div class="hist-main">
      <div class="hist-name">${escapar(c.cliente || "Sin nombre")}</div>
      <div class="hist-sub">${escapar([c.marca, c.modelo, c.anio].filter(Boolean).join(" "))}${c.tipoVehiculo ? " · " + escapar(c.tipoVehiculo) : ""}</div>
      <div class="hist-sub">${escapar(c.numero)} · ${monto}</div>
      <span class="estado-badge ${info.clase}"><i class="ti ${info.icono}"></i> ${escapar(c.estado)}</span>
      ${c.estado === ESTADOS.DECLINADA && c.motivoDeclinacion ? `<div class="hist-sub" style="color:var(--err);">Motivo: ${escapar(c.motivoDeclinacion)}</div>` : ""}
    </div>
    <div class="hist-meta">
      ${badgeSeguro(c.tipoSeguro)}
      <div class="hist-date">${fechaCorta(c.fecha)}</div>
      ${puedeEnviarACotizar ? `<button class="btn btn-secondary" style="margin-top:8px;padding:6px 12px;font-size:.72rem;" data-enviar-a-cotizar="${escapar(c.id)}"><i class="ti ti-send"></i> Enviar a cotizar</button>` : ""}
    </div>
  </div>`;
}

function renderDashboard() {
  const hace7 = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  $("stat-total").textContent = cotizaciones.length;
  $("stat-semana").textContent = cotizaciones.filter(c => (c.fecha || "") >= hace7).length;
  $("stat-clientes").textContent = clientes.length;
  const recientes = cotizaciones.slice(0, 5);
  $("dash-recientes").innerHTML = recientes.length ? recientes.map(c => itemCotizacion(c)).join("") : vacio("Aún no hay cotizaciones.");
}

/* ═══════════════════════════════════════════════
   COTIZACIONES (historial)
═══════════════════════════════════════════════ */
function renderHistorial() {
  const sel = $("hist-estado");
  const actual = sel.value;
  const estados = [...new Set(cotizaciones.map(c => c.estado))];
  sel.innerHTML = `<option value="">Todos los estados</option>` + estados.map(e => `<option>${escapar(e)}</option>`).join("");
  sel.value = estados.includes(actual) ? actual : "";

  const q = $("hist-buscar").value.trim().toLowerCase();
  const lista = cotizaciones.filter(c =>
    (!sel.value || c.estado === sel.value) &&
    (!q || [c.cliente, c.numero, c.marca, c.modelo].join(" ").toLowerCase().includes(q)));

  $("historial-lista").innerHTML = lista.length
    ? lista.map(c => itemCotizacion(c, { acciones: true })).join("")
    : vacio(cotizaciones.length ? "Ninguna cotización coincide con la búsqueda." : "Aún no hay cotizaciones.");
}

async function enviarACotizar(id) {
  const c = cotizaciones.find(x => x.id === id);
  if (!c || !confirm(`¿Enviar la cotización de ${c.cliente} (${c.marca} ${c.modelo}) para que sea cotizada con las aseguradoras?`)) return;
  mostrarCargando("Enviando a cotizar...");
  try {
    const actualizada = await api(`/cotizaciones/${encodeURIComponent(id)}/enviar-a-cotizar`, { metodo: "POST" });
    Object.assign(c, actualizada);
    renderHistorial();
    renderDashboard();
  } catch (e) {
    alert(e.message);
  } finally {
    ocultarCargando();
  }
}

/* ═══════════════════════════════════════════════
   CLIENTES
═══════════════════════════════════════════════ */
function renderClientes() {
  const q = $("clientes-buscar").value.trim().toLowerCase();
  const qDigitos = q.replace(/\D/g, "");
  const lista = clientes.filter(c => !q
    || c.nombre.toLowerCase().includes(q)
    || (qDigitos && (c.cedula.replace(/\D/g, "").includes(qDigitos) || c.telefono.replace(/\D/g, "").includes(qDigitos))));

  $("clientes-lista").innerHTML = lista.length
    ? lista.map(c => {
        const n = cotizaciones.filter(x => x.contactoId === c.id).length;
        return `<div class="hist-item" style="cursor:default;">
          <div class="hist-main">
            <div class="hist-name">${escapar(c.nombre || "Sin nombre")}</div>
            <div class="hist-sub">${escapar([c.cedula, formatoTelefono(c.telefono), c.correo].filter(Boolean).join(" · "))}</div>
            <div class="hist-sub">${n} cotizaci${n === 1 ? "ón" : "ones"}</div>
          </div>
          <div class="hist-meta">
            <button class="btn btn-primary" style="padding:8px 14px;font-size:.78rem;" data-cotizar-cliente="${escapar(c.id)}"><i class="ti ti-file-plus"></i> Cotizar</button>
          </div>
        </div>`;
      }).join("")
    : vacio(clientes.length ? "Ningún cliente coincide con la búsqueda." : "Aún no hay clientes. Crea el primero con «Nuevo cliente».", "ti-users");
}

function abrirNuevoCliente() {
  $("form-cliente").reset();
  marcarErrores($("form-cliente"));
  limpiarAlerta($("alert-cliente"));
  $("modal-cliente").classList.add("active");
  $("nc-cedula").focus();
}

function cerrarNuevoCliente() {
  $("modal-cliente").classList.remove("active");
}

async function guardarNuevoCliente(ev) {
  ev.preventDefault();
  const form = $("form-cliente");
  const btn = $("btn-guardar-cliente");
  marcarErrores(form);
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
    $("cliente-sel-cedula").textContent = clienteActual.cedula || "—";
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
    ${r.requiereInspeccion ? `<p class="card-subtitle" style="margin-top:14px;"><i class="ti ti-camera"></i> Este seguro requiere inspección del vehículo antes de emitir.</p>` : ""}
    <div class="form-actions" style="margin-top:16px;">
      <button class="btn btn-secondary" data-ir="historial"><i class="ti ti-list-details"></i> Ver cotizaciones</button>
      <button class="btn btn-primary" id="btn-otra-cotizacion"><i class="ti ti-plus"></i> Otra cotización para este cliente</button>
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
    const cotizar = ev.target.closest("[data-cotizar-cliente]");
    if (cotizar) { cotizarParaCliente(cotizar.dataset.cotizarCliente); return; }
    const enviar = ev.target.closest("[data-enviar-a-cotizar]");
    if (enviar) enviarACotizar(enviar.dataset.enviarACotizar);
  });

  // Historial y clientes
  $("hist-buscar").addEventListener("input", renderHistorial);
  $("hist-estado").addEventListener("change", renderHistorial);
  $("clientes-buscar").addEventListener("input", renderClientes);

  // Nuevo cliente
  $("btn-nuevo-cliente").addEventListener("click", abrirNuevoCliente);
  $("btn-cerrar-cliente").addEventListener("click", cerrarNuevoCliente);
  $("modal-cliente").addEventListener("click", ev => { if (ev.target.id === "modal-cliente") cerrarNuevoCliente(); });
  $("form-cliente").addEventListener("submit", guardarNuevoCliente);
  $("nc-cedula").addEventListener("input", ev => { ev.target.value = formatoCedula(ev.target.value); });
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
