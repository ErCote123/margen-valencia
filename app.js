"use strict";

const $ = (id) => document.getElementById(id);
const storageKey = "margen-valencia.ofertas.v1";
const csvFields = [
  "producto", "tienda", "zona", "ean", "ean_amazon", "asin", "url_tienda",
  "compra", "venta", "tarifas", "otros", "fecha_tienda", "fecha_amazon", "formato", "permiso",
];
const currency = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const percentage = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
let offers = [];
let demoMode = false;
let editingId = null;
let saveError = "";
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  if (!Array.isArray(saved)) throw new Error();
  offers = saved.map((row) => ({ ...normalize(row), id: row.id || crypto.randomUUID() }));
} catch {
  saveError = "No se pudieron leer las ofertas guardadas de este navegador.";
}

function today() {
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });
  return parts.format(new Date());
}

function gtin(value) {
  if (!/^(?:\d{8}|\d{12,14})$/.test(value)) return null;
  const sum = Array.from(value).reverse().reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0,
  );
  return sum % 10 === 0 && !/^0+$/.test(value) ? value.padStart(14, "0") : null;
}

function checked(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (["true", "1", "sí", "si", "on"].includes(text)) return true;
  if (["false", "0", "no", ""].includes(text)) return false;
  throw new Error("Las comprobaciones de formato y permiso deben ser sí o no.");
}

function normalize(raw) {
  const row = Object.fromEntries(csvFields.map((key) => [key, String(raw[key] ?? "").trim()]));
  for (const [field, length] of [["producto", 160], ["tienda", 100], ["zona", 100]]) {
    if (!row[field] || row[field].length > length) throw new Error("Revisa el producto, la tienda y el centro o código postal.");
  }
  row.asin = row.asin.toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(row.asin)) throw new Error("El ASIN debe tener 10 letras o números.");
  for (const field of ["ean", "ean_amazon"]) {
    if (row[field] && !gtin(row[field])) throw new Error("Revisa el código de barras y su dígito de control.");
  }
  if (row.url_tienda) {
    let url;
    try { url = new URL(row.url_tienda); } catch { throw new Error("Revisa el enlace de la tienda."); }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || row.url_tienda.length > 1000) {
      throw new Error("Usa un enlace HTTP o HTTPS de la tienda sin credenciales.");
    }
    row.url_tienda = url.href;
  }
  for (const field of ["compra", "venta", "tarifas", "otros"]) {
    const value = row[field];
    if (!/^\d{1,6}(?:[.,]\d{1,2})?$/.test(value)) throw new Error("Indica los cuatro importes con hasta dos decimales.");
    row[field] = Number(value.replace(",", "."));
    if (["compra", "venta"].includes(field) && row[field] <= 0) throw new Error("Los precios deben ser mayores que cero.");
  }
  for (const field of ["fecha_tienda", "fecha_amazon"]) {
    const value = row[field];
    const date = new Date(value + "T12:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.valueOf()) ||
        date.toISOString().slice(0, 10) !== value || value > today()) {
      throw new Error("Indica fechas válidas para ambos precios, sin fechas futuras.");
    }
  }
  row.formato = checked(row.formato);
  row.permiso = checked(row.permiso);
  return row;
}

function assess(offer, date, minimum, minRoi) {
  const [purchase, sale, fees, extra] = [offer.compra, offer.venta, offer.tarifas, offer.otros]
    .map((value) => Math.round(value * 100));
  const profit = (sale - purchase - fees - extra) / 100;
  const roi = profit * 10000 / (purchase + extra);
  const retailGtin = gtin(offer.ean);
  const amazonGtin = gtin(offer.ean_amazon);
  const issues = [];
  if (!retailGtin || !amazonGtin) issues.push("EAN pendiente");
  else if (retailGtin !== amazonGtin) issues.push("EAN distintos");
  if (!offer.formato) issues.push("Formato pendiente");
  if (!offer.permiso) issues.push("Permiso pendiente");
  if (offer.fecha_tienda !== date || offer.fecha_amazon !== date) issues.push("Actualizar precios");
  const eligible = !issues.length && profit > 0 && profit >= minimum && roi >= minRoi;
  return { ...offer, profit, roi, issues, eligible };
}

function sampleOffers() {
  const date = today();
  const common = { zona: "Valencia · Simulado", ean: "12345670", ean_amazon: "12345670",
    fecha_tienda: date, fecha_amazon: date, formato: true, permiso: true, url_tienda: "" };
  return [
    { ...common, id: "demo-1", producto: "Pack ficticio de cartuchos", tienda: "Tienda A", asin: "DEMO000001", compra: 11.90, venta: 25.90, tarifas: 5.76, otros: 1.20 },
    { ...common, id: "demo-2", producto: "Accesorio ficticio de cocina", tienda: "Tienda B", asin: "DEMO000002", compra: 15.50, venta: 21.99, tarifas: 5.95, otros: 2.45 },
    { ...common, id: "demo-3", producto: "Organizador ficticio", tienda: "Tienda A", asin: "DEMO000003", compra: 7.50, venta: 16.99, tarifas: 3.40, otros: 1.50, permiso: false, ean_amazon: "" },
  ];
}

function append(parent, tag, content, className) {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function link(parent, text, url) {
  const node = append(parent, "a", text);
  node.href = url;
  node.target = "_blank";
  node.rel = "noopener noreferrer";
}

function render() {
  const rows = demoMode ? sampleOffers() : offers;
  const shop = $("shop").value;
  const shops = [...new Set(rows.map((row) => row.tienda))].sort((a, b) => a.localeCompare(b, "es"));
  $("shop").replaceChildren(new Option("Todas las tiendas", ""), ...shops.map((name) => new Option(name, name)));
  if (shops.includes(shop)) $("shop").value = shop;
  const query = $("search").value.trim().toLocaleLowerCase("es");
  const minimum = Number($("minimum").value);
  const minRoi = Number($("roi").value);
  const date = today();
  const evaluated = rows.map((row) => assess(row, date, minimum, minRoi))
    .filter((row) => (!$("shop").value || row.tienda === $("shop").value) &&
      [row.producto, row.tienda, row.zona, row.ean, row.ean_amazon, row.asin]
        .join(" ").toLocaleLowerCase("es").includes(query));
  const candidates = evaluated.filter((row) => row.eligible);
  const sort = $("sort").value;
  const shown = ($("qualified").checked ? candidates : evaluated).sort((a, b) => {
    if (sort === "roi") return b.roi - a.roi;
    if (sort === "date") {
      const observed = (row) => [row.fecha_tienda, row.fecha_amazon].sort()[0];
      return observed(b).localeCompare(observed(a)) || b.profit - a.profit;
    }
    return b.profit - a.profit;
  });
  $("total").textContent = rows.length;
  $("matches").textContent = candidates.length;
  $("best").textContent = candidates.length ? currency.format(Math.max(...candidates.map((row) => row.profit))) : "—";
  $("export").disabled = !offers.length || demoMode;
  $("feed-status").textContent = demoMode ? "Demostración · Productos y precios ficticios" : "Carga manual o CSV · Precios guardados en este navegador";
  $("demo").textContent = demoMode ? "Volver a mis ofertas" : "Probar con ejemplos";
  $("results").replaceChildren();
  if (!shown.length) {
    const empty = append($("results"), "div", "", "empty");
    append(empty, "strong", rows.length ? "No hay resultados con estos filtros" : "Aún no tienes ofertas guardadas");
    append(empty, "span", rows.length ? "Prueba a cambiar la búsqueda o los filtros." : "Añade una oferta, importa un CSV o prueba con los ejemplos.");
    return;
  }
  const wrap = append($("results"), "div", "", "table-wrap");
  wrap.tabIndex = 0;
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", "Comparaciones de precios");
  const table = append(wrap, "table", "");
  const header = table.createTHead().insertRow();
  for (const title of ["Producto", "Tienda", "Amazon.es", "Beneficio / ROI", "Comprobaciones", "Acciones"]) {
    append(header, "th", title).scope = "col";
  }
  const body = table.createTBody();
  for (const row of shown) {
    const tr = body.insertRow();
    const product = tr.insertCell();
    append(product, "strong", row.producto);
    append(product, "span", [row.ean && "EAN " + row.ean, "ASIN " + row.asin].filter(Boolean).join(" · "), "meta");
    const shopCell = tr.insertCell();
    if (row.url_tienda) link(shopCell, row.tienda, row.url_tienda);
    else append(shopCell, "span", row.tienda);
    append(shopCell, "strong", " " + currency.format(row.compra));
    append(shopCell, "span", row.zona + " · " + row.fecha_tienda, "meta");
    const amazon = tr.insertCell();
    if (demoMode) append(amazon, "strong", currency.format(row.venta));
    else link(amazon, currency.format(row.venta), "https://www.amazon.es/dp/" + row.asin);
    append(amazon, "span", row.fecha_amazon, "meta");
    const benefit = tr.insertCell();
    benefit.className = "money";
    append(benefit, "strong", currency.format(row.profit), row.profit > 0 ? "accent" : "loss");
    append(benefit, "span", percentage.format(row.roi) + " % ROI", "meta");
    const checks = tr.insertCell();
    append(checks, "span", row.eligible ? "Candidata" : row.issues.length ? "Revisar" : "Fuera de umbral", row.eligible ? "pill" : "pill pending");
    if (row.issues.length) append(checks, "span", row.issues.join(" · "), "meta");
    const action = tr.insertCell();
    if (!demoMode) {
      const edit = append(action, "button", "Editar");
      edit.setAttribute("aria-label", "Editar " + row.producto);
      edit.addEventListener("click", () => openOffer(row));
    } else append(action, "span", "Ejemplo", "meta");
  }
}

function persist(next, message) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    throw new Error("No se pudieron guardar los cambios. Revisa el almacenamiento del navegador.");
  }
  offers = next;
  demoMode = false;
  render();
  $("notice").textContent = message;
}

function openOffer(row) {
  const form = $("offer-form");
  form.reset();
  editingId = row?.id ?? null;
  $("offer-title").textContent = row ? "Editar oferta" : "Añadir oferta";
  $("remove").hidden = !row;
  $("offer-error").textContent = "";
  const values = row ?? { fecha_tienda: today(), fecha_amazon: today() };
  for (const field of csvFields) {
    const input = form.elements.namedItem(field);
    if (input.type === "checkbox") input.checked = Boolean(values[field]);
    else input.value = values[field] ?? "";
    if (input.type === "date") input.max = today();
  }
  $("offer-dialog").showModal();
}

function parseCsv(text) {
  const lines = [];
  let line = [];
  let field = "";
  let quoted = false;
  let quoteClosed = false;
  const input = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = input.split("\n", 1)[0].includes(";") ? ";" : ",";
  for (const char of input + "\n") {
    if (quoted) {
      if (char === '"') { quoted = false; quoteClosed = true; }
      else field += char;
    } else if (char === '"') {
      if (quoteClosed) field += '"';
      else if (field) throw new Error("Hay comillas fuera de su campo.");
      quoted = true;
      quoteClosed = false;
    } else if (char === delimiter || char === "\n") {
      line.push(field);
      field = "";
      quoteClosed = false;
      if (char === "\n") {
        if (line.some((value) => value.trim())) lines.push(line);
        line = [];
      }
    } else {
      if (quoteClosed) throw new Error("Hay texto después del cierre de comillas.");
      field += char;
    }
  }
  if (quoted) throw new Error("El CSV contiene un campo con comillas sin cerrar.");
  const [first, ...data] = lines;
  if (!first || !data.length) throw new Error("El CSV no contiene ofertas.");
  const header = first.map((fieldName) => fieldName.trim().toLowerCase());
  if (new Set(header).size !== header.length || csvFields.some((key) => !header.includes(key))) {
    throw new Error("Faltan columnas de la plantilla o hay encabezados repetidos.");
  }
  return data.map((record, index) => {
    try {
      if (record.length !== header.length) throw new Error("El número de columnas no coincide con la cabecera.");
      return normalize(Object.fromEntries(header.map((key, position) => [key, record[position]])));
    } catch (error) {
      throw new Error("Registro " + (index + 1) + " del CSV. " + error.message);
    }
  });
}

function downloadCsv(filename, rows) {
  const cell = (value) => {
    const text = typeof value === "number" ? String(value).replace(".", ",") : String(value ?? "");
    // Keep imported text from being evaluated as a formula in a spreadsheet.
    const safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = [csvFields.join(";"), ...rows.map((row) => csvFields.map((key) => cell(row[key])).join(";"))].join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("add").addEventListener("click", () => openOffer());
$("offer-form").addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    const record = normalize(Object.fromEntries(new FormData(event.currentTarget)));
    const next = editingId
      ? offers.map((offer) => offer.id === editingId ? { ...record, id: editingId } : offer)
      : [...offers, { ...record, id: crypto.randomUUID() }];
    persist(next, "Oferta guardada.");
    $("offer-dialog").close();
  } catch (error) {
    $("offer-error").textContent = error.message;
  }
});
$("remove").addEventListener("click", () => {
  if (!window.confirm("¿Eliminar esta oferta de este navegador?")) return;
  try {
    persist(offers.filter((offer) => offer.id !== editingId), "Oferta eliminada.");
    $("offer-dialog").close();
  } catch (error) {
    $("offer-error").textContent = error.message;
  }
});
$("import").addEventListener("click", () => {
  $("import-form").reset();
  $("import-error").textContent = "";
  $("import-dialog").showModal();
});
$("import-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("[type=submit]");
  button.disabled = true;
  try {
    const file = $("csv").files[0];
    if (!file || file.size > 2_000_000) throw new Error("Selecciona un CSV de hasta 2 MB.");
    const imported = parseCsv(await file.text());
    const next = [...offers];
    const known = new Set(offers.map((offer) => JSON.stringify(normalize(offer))));
    for (const row of imported) {
      const key = JSON.stringify(row);
      if (known.has(key)) continue;
      known.add(key);
      next.push({ ...row, id: crypto.randomUUID() });
    }
    persist(next, "Ofertas nuevas importadas: " + (next.length - offers.length) + ".");
    $("import-dialog").close();
  } catch (error) {
    $("import-error").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
$("template").addEventListener("click", () => downloadCsv("plantilla-margen-valencia.csv", []));
$("export").addEventListener("click", () => downloadCsv("ofertas-valencia-" + today() + ".csv", offers));
$("demo").addEventListener("click", () => {
  demoMode = !demoMode;
  $("notice").textContent = "";
  render();
});
for (const node of document.querySelectorAll(".dismiss")) {
  node.addEventListener("click", () => node.closest("dialog").close());
}
for (const id of ["search", "shop", "minimum", "roi", "sort", "qualified"]) {
  $(id).addEventListener("input", render);
}
window.addEventListener("focus", render);
render();
$("notice").textContent = saveError;
