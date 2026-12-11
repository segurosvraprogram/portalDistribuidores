/* ═══════════════════════════════════════════════
   PORTAL DISTRIBUIDORES — frontend
   Todo pasa por /api (el servidor habla con Zoho).
   No hay tokens en el navegador: la sesión va en cookie httpOnly.
═══════════════════════════════════════════════ */

/* ─── API ─── */
async function api(ruta, { metodo = "GET", body } = {}) {
  const res = await fetch(`/api${ruta}`, {
    method: metodo,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && ruta !== "/login") { mostrarLogin(); throw new Error(json.error || "Sesión requerida"); }
  if (!res.ok) throw new Error(json.error || `Error ${res.status}`);
  return json;
}

/* ─── Utilidades UI ─── */
const $ = id => document.getElementById(id);

function mostrarCargando(texto = "Cargando...") { $("loading-text").textContent = texto; $("loading-overlay").classList.add("show"); }
function ocultarCargando() { $("loading-overlay").classList.remove("show"); }

function alerta(el, texto, tipo) { el.textContent = texto; el.className = `alert show ${tipo}`; }

function escapar(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function texto(v) {
  if (v == null) return "";
  if (typeof v === "object") return v.display_value || v.zc_display_value || [v.first_name, v.last_name].filter(Boolean).join(" ");
  return String(v);
}

function iniciales(nombre) {
  return (nombre || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join("");
}

// Zoho devuelve fechas como "11-Dec-2026" o "11-Dec-2026 10:30:00"
function parseFechaZoho(s) {
  const d = new Date(String(s || "").replace(/-/g, " "));
  return isNaN(d) ? null : d;
}

/* ─── Estado ─── */
let usuario = null;
let cotizaciones = [];
let clientes = [];

/* ─── Sesión ─── */
function mostrarLogin() {
  usuario = null;
  $("app-shell").style.display = "none";
  $("login-screen").style.display = "flex";
}

async function entrar(u) {
  usuario = u;
  $("login-screen").style.display = "none";
  $("app-shell").style.display = "flex";
  document.querySelectorAll(".avatar").forEach(el => el.textContent = iniciales(u.nombre));
  $("dash-nombre").textContent = u.nombre;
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
    el.className = "alert";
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
  mostrarLogin();
}

/* ─── Datos ─── */
async function cargarDatos() {
  mostrarCargando("Cargando tus datos...");
  try {
    [cotizaciones, clientes] = await Promise.all([api("/cotizaciones"), api("/clientes")]);
    renderDashboard();
    renderHistorial();
    renderClientes();
  } catch (e) {
    console.error(e);
  } finally {
    ocultarCargando();
  }
}

function itemCotizacion(c) {
  return `<div class="hist-item">
    <div class="hist-main">
      <div class="hist-name">${escapar(texto(c.Cliente) || "Sin nombre")}</div>
      <div class="hist-sub">${escapar([texto(c.Marca), texto(c.Modelo), texto(c.A_o)].filter(Boolean).join(" "))}</div>
    </div>
    <div class="hist-meta">
      <span class="seguro-badge">${escapar(texto(c.Tipos_de_seguros))}</span>
      <div class="hist-date">${escapar(texto(c.Fecha_registrado))}</div>
    </div>
  </div>`;
}

const vacio = msg => `<div class="empty-state"><i class="ti ti-inbox"></i>${msg}</div>`;

function ordenadas() {
  return [...cotizaciones].sort((a, b) => (parseFechaZoho(b.Fecha_registrado) || 0) - (parseFechaZoho(a.Fecha_registrado) || 0));
}

function renderDashboard() {
  const hace7 = Date.now() - 7 * 864e5;
  $("stat-total").textContent = cotizaciones.length;
  $("stat-semana").textContent = cotizaciones.filter(c => (parseFechaZoho(c.Fecha_registrado) || 0) >= hace7).length;
  $("stat-clientes").textContent = clientes.length;
  const recientes = ordenadas().slice(0, 5);
  $("dash-recientes").innerHTML = recientes.length ? recientes.map(itemCotizacion).join("") : vacio("Aún no hay cotizaciones.");
}

function renderHistorial() {
  $("historial-lista").innerHTML = cotizaciones.length ? ordenadas().map(itemCotizacion).join("") : vacio("Aún no hay cotizaciones.");
}

function renderClientes() {
  $("clientes-lista").innerHTML = clientes.length
    ? clientes.map(c => `<div class="hist-item">
        <div class="hist-main">
          <div class="hist-name">${escapar(texto(c.Nombre_completo) || "Sin nombre")}</div>
          <div class="hist-sub">${escapar([texto(c.C_dula_de_identidad), texto(c.Tel_fono), texto(c.Correo_eletr_nico)].filter(Boolean).join(" · "))}</div>
        </div>
      </div>`).join("")
    : vacio("Aún no hay clientes.");
}

async function cargarResumenCatalogos() {
  try {
    const cat = await api("/catalogos");
    $("nueva-resumen-catalogos").textContent =
      `${cat.tiposVehiculo.length} tipos de vehículo, ${cat.tiposSeguro.length} tipos de seguro, ${cat.precios.length} tarifas.`;
  } catch (e) {
    $("nueva-resumen-catalogos").textContent = e.message;
  }
}

async function refrescarCache() {
  try {
    await api("/catalogos/refrescar", { metodo: "POST" });
    alerta($("admin-alert"), "Listo. La próxima consulta trae las tarifas nuevas de Zoho.", "ok");
  } catch (e) {
    alerta($("admin-alert"), e.message, "err");
  }
}

/* ─── Navegación ─── */
const TITULOS = { dashboard: "Inicio", nueva: "Nueva cotización", historial: "Cotizaciones", clientes: "Clientes", admin: "Administración" };

function switchView(vista) {
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.view === vista));
  document.querySelectorAll(".view-panel").forEach(p => p.classList.toggle("active", p.dataset.viewPanel === vista));
  $("topbar-title").textContent = TITULOS[vista] || "";
  if (vista === "nueva") cargarResumenCatalogos();
}

/* ─── Arranque ─── */
document.addEventListener("DOMContentLoaded", async () => {
  $("login-form").addEventListener("submit", login);
  $("btn-logout").addEventListener("click", logout);
  $("btn-refrescar-cache").addEventListener("click", refrescarCache);
  $("profile-btn").addEventListener("click", ev => { ev.stopPropagation(); $("dropdown-menu").classList.toggle("show"); });
  document.addEventListener("click", () => $("dropdown-menu").classList.remove("show"));
  document.querySelectorAll(".nav-item").forEach(b => b.addEventListener("click", () => switchView(b.dataset.view)));

  // ¿Ya hay sesión? (cookie)
  try {
    const { usuario } = await api("/yo");
    await entrar(usuario);
  } catch {
    mostrarLogin();
  }
});
