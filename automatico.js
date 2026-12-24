"use strict";

const $ = (id) => document.getElementById(id);
const snapshots = "https://raw.githubusercontent.com/ErCote123/margen-valencia/resultados/ofertas.json";
const currentSnapshot = "https://api.github.com/repos/ErCote123/margen-valencia/contents/ofertas.json?ref=resultados";
const currency = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const percent = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const presets = { high: [8, 20, 25], medium: [3, 10, 0], low: [0.01, 0, 0] };
const ids = ["auto-min", "auto-margin", "auto-roi", "auto-fee", "auto-extra", "auto-shipping"];
let access;
let feed;
let selected = "medium";
let showAll = false;
let api;
const result = $("auto-results");
const status = $("auto-status");
const scanStatus = $("run-status");
const button = $("run-scan");

function add(parent, tag, content = "", className) {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* missing or malformed URL */ }
  return null;
}

function external(parent, text, value) {
  const url = safeUrl(value);
  if (!url) return add(parent, "span", text);
  const a = add(parent, "a", text);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function render() {
  const [minimum, minMargin, minRoi, fee, extra, reserve] = ids.map((id) => $(id).valueAsNumber);
  $("preset-description").textContent = selected
    ? "Desde " + currency.format(minimum) + " de beneficio, " + minMargin + " % de margen y " + minRoi + " % de ROI."
    : "Filtros personalizados.";
  if (!feed) return;
  result.replaceChildren();
  if (ids.some((id) => !$(id).validity.valid || !Number.isFinite($(id).valueAsNumber))) {
    add(result, "div", "Revisa los importes y porcentajes en los filtros avanzados.", "empty");
    return;
  }
  const cent = (value) => Math.round(value * 100);
  const rows = feed.ofertas.map((offer) => {
    const buy = cent(offer.compra) + cent(offer.envio_tienda ?? reserve);
    const sale = cent(offer.venta);
    const cost = buy + cent(extra);
    const commission = Math.max(30, Math.round(sale * fee / 100));
    const net = sale - cost - commission;
    return { ...offer, buy: buy / 100, profit: net / 100, margin: net / sale * 100, roi: net / cost * 100 };
  }).filter((row) => (!$("auto-store").value || row.tienda === $("auto-store").value) &&
    (!$("auto-discount").checked || row.descuento > 0) &&
    (showAll || (row.profit >= minimum && row.margin >= minMargin && row.roi >= minRoi)))
    .sort((a, b) => b.profit - a.profit);
  if (!rows.length) {
    add(result, "div", feed.ofertas.length
      ? "Ninguna comparación cumple estos filtros. Puedes ver todas para consultar también las pérdidas."
      : "Este escaneo no encontró precios comparables.", "empty");
    return;
  }
  const wrapper = add(result, "div", "", "table-wrap");
  wrapper.tabIndex = 0;
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", "Comparaciones de juguetes");
  const table = add(wrapper, "table");
  const heading = table.createTHead().insertRow();
  for (const column of ["Juguete", "Compra con envío", "Amazon.es desde", "Beneficio", "Margen / ROI"]) {
    add(heading, "th", column).scope = "col";
  }
  const body = table.createTBody();
  for (const offer of rows) {
    const row = body.insertRow();
    const cell = add(row.insertCell(), "div", "", "product-cell");
    const picture = safeUrl(offer.imagen);
    if (picture) {
      const img = add(cell, "img", "", "thumbnail");
      img.alt = "";
      img.src = picture;
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => img.remove(), { once: true });
    }
    const label = add(cell, "div");
    add(label, "strong", offer.producto);
    add(label, "span", [offer.ean && "EAN " + offer.ean, offer.match].filter(Boolean).join(" · "), "meta");
    const shop = row.insertCell();
    external(shop, currency.format(offer.buy), offer.url_tienda);
    add(shop, "span", offer.tienda + " · " + offer.zona, "meta");
    if (offer.descuento > 0) add(shop, "span", "−" + percent.format(offer.descuento) + " % en tienda", "meta discount");
    if (offer.envio_tienda == null) add(shop, "span", "Envío estimado", "meta");
    external(row.insertCell(), currency.format(offer.venta), "https://www.amazon.es/dp/" + offer.asin);
    add(row.insertCell(), "strong", currency.format(offer.profit), offer.profit > 0 ? "accent" : "loss");
    row.insertCell().textContent = percent.format(offer.margin) + " % / " + percent.format(offer.roi) + " %";
  }
}

function setPreset(name) {
  selected = name;
  showAll = false;
  $("show-reviewed").setAttribute("aria-pressed", "false");
  $("show-reviewed").textContent = "Ver todas las comparaciones";
  for (const item of document.querySelectorAll("[data-preset]")) {
    item.setAttribute("aria-pressed", String(item.dataset.preset === name));
  }
  if (name) presets[name].forEach((value, i) => { $(ids[i]).value = value; });
  render();
}

function display(next) {
  if (next.version !== 1 || !Array.isArray(next.ofertas)) throw Error("Respuesta de escaneo no válida.");
  if (feed && new Date(next.fecha) < new Date(feed.fecha)) return;
  feed = next;
  const shops = [...new Set(next.ofertas.map((row) => row.tienda))].sort();
  const previous = $("auto-store").value;
  $("auto-store").replaceChildren(new Option("Todas las tiendas", ""), ...shops.map((name) => new Option(name, name)));
  if (shops.includes(previous)) $("auto-store").value = previous;
  const observed = new Date(feed.fecha);
  const date = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" }).format(observed);
  const old = Date.now() - observed.getTime() > 84 * 3600000;
  status.textContent = (old ? "Precios antiguos · " : "") + "Escaneo del " + date + " · " +
    (feed.encontrados ?? feed.revisados) + " referencias encontradas · " + feed.revisados + " revisadas · " +
    feed.ofertas.length + " comparaciones" + (feed.incidencias ? " · " + feed.incidencias + " consultas incompletas" : "");
  if (Array.isArray(feed.cobertura)) {
    $("coverage").textContent = feed.cobertura.map((shop) =>
      shop.nombre + (shop.error ? " · consulta pendiente" : " · " + shop.encontrados + " referencias")).join(" / ");
  }
  render();
}

const decode = (value) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const validKey = (value) => /^[\da-f]{64}$/i.test(value ?? "");
async function loadScheduled() {
  const options = { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(10000) };
  let encrypted;
  try {
    const response = await fetch(currentSnapshot, options);
    if (!response.ok) throw Error();
    const file = await response.json();
    if (file.encoding !== "base64") throw Error();
    encrypted = JSON.parse(new TextDecoder().decode(decode(file.content)));
  } catch {
    const response = await fetch(snapshots, { ...options, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw Error();
    encrypted = await response.json();
  }
  const key = await crypto.subtle.importKey("raw",
    Uint8Array.from(access.match(/../g), (pair) => parseInt(pair, 16)), "AES-GCM", false, ["decrypt"]);
  const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(encrypted.iv) }, key, decode(encrypted.data));
  display(JSON.parse(new TextDecoder().decode(bytes)));
}

async function broker(method) {
  const response = await fetch(api + "/scan", {
    method, headers: { Authorization: "Bearer " + access }, cache: "no-store", signal: AbortSignal.timeout(85000),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? "El servicio de escaneo no respondió.");
  return data;
}

async function startScan() {
  if (!validKey(access)) {
    scanStatus.textContent = "Abre primero el enlace privado de Margen Valencia.";
    return;
  }
  if (!api) {
    scanStatus.textContent = "El arranque directo está pendiente. Puedes iniciar el escaneo desde GitHub.";
    $("github-run").hidden = false;
    return;
  }
  button.disabled = true;
  $("github-run").hidden = true;
  scanStatus.textContent = "Conectando con el escáner…";
  try {
    let run = await broker("POST");
    for (let i = 0; run.estado === "buscando" && i < 120; i++) {
      scanStatus.textContent = run.progreso || "Escaneando catálogos y consultando Amazon.es…";
      await new Promise((resolve) => setTimeout(resolve, 3000));
      run = await broker("GET");
    }
    if (run.estado !== "listo") throw Error(run.error || "La búsqueda sigue en curso. Puedes volver a consultar el estado.");
    display(run.feed);
    scanStatus.textContent = run.reutilizado ? "Se muestran los resultados de la búsqueda reciente." : "Búsqueda terminada.";
    $("automatico").scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    scanStatus.textContent = error.message || "No se pudo completar la búsqueda.";
    $("github-run").hidden = false;
  } finally {
    button.disabled = false;
  }
}

for (const item of document.querySelectorAll("[data-preset]")) item.onclick = () => setPreset(item.dataset.preset);
for (const id of ids) $(id).addEventListener("input", () => ids.indexOf(id) < 3 ? setPreset(null) : render());
$("auto-store").onchange = render;
$("auto-discount").onchange = render;
$("show-reviewed").onclick = () => {
  showAll = !showAll;
  $("show-reviewed").setAttribute("aria-pressed", String(showAll));
  $("show-reviewed").textContent = showAll ? "Volver al filtro de rentabilidad" : "Ver todas las comparaciones";
  render();
};
button.onclick = startScan;
setPreset("medium");
(async () => {
  const fragment = new URLSearchParams(location.hash.slice(1)).get("acceso");
  try {
    if (validKey(fragment)) sessionStorage.setItem("margen-valencia.acceso", fragment);
    access = validKey(fragment) ? fragment : sessionStorage.getItem("margen-valencia.acceso");
  } catch { access = fragment; }
  if (validKey(fragment)) history.replaceState(null, "", "#automatico");
  fetch("./servicio.json", { cache: "no-store" }).then((response) => response.ok && response.json())
    .then((config) => { api = safeUrl(config?.url)?.replace(/\/$/, ""); }).catch(() => {});
  if (!validKey(access)) {
    status.textContent = "Abre el enlace privado del escáner para ver los resultados.";
    return;
  }
  await loadScheduled().catch(() => { status.textContent = "No se pudo cargar el último escaneo."; });
})();
