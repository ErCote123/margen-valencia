"use strict";

(() => {
  const filters = ["auto-min", "auto-margin", "auto-roi", "auto-fee", "auto-extra"];
  const output = $("auto-results");
  const status = $("auto-status");
  let feed;
  const decode = (value) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  const toCents = (amount) => Math.round(amount * 100);

  function renderAutomatic() {
    if (!feed) return;
    const [minimum, minMargin, minRoi, fee, extra] = filters.map((id) => $(id).valueAsNumber);
    output.replaceChildren();
    if (filters.some((id) => !$(id).validity.valid || !Number.isFinite($(id).valueAsNumber))) {
      append(output, "div", "Revisa los importes y porcentajes de los filtros.", "empty");
      return;
    }
    const rows = feed.ofertas.map((offer) => {
      const actualCost = toCents(offer.compra) + toCents(offer.envio_tienda);
      const sale = toCents(offer.venta);
      const invested = actualCost + toCents(extra);
      const feeCost = Math.max(30, Math.round(sale * fee / 100));
      const net = sale - invested - feeCost;
      return { ...offer, buy: actualCost / 100, profit: net / 100, margin: net / sale * 100, roi: net / invested * 100 };
    }).filter((offer) => offer.profit >= minimum && offer.margin >= minMargin && offer.roi >= minRoi)
      .sort((a, b) => b.profit - a.profit);
    if (!rows.length) {
      append(output, "div", feed.ofertas.length
        ? "Ninguna de las comparaciones del último escaneo cumple tus filtros."
        : "El último escaneo no encontró coincidencias con precios comparables.", "empty");
      return;
    }
    const container = append(output, "div", "", "table-wrap");
    container.tabIndex = 0;
    container.setAttribute("role", "region");
    container.setAttribute("aria-label", "Juguetes encontrados");
    const table = append(container, "table", "");
    const heading = table.createTHead().insertRow();
    for (const column of ["Juguete", "Compra con envío", "Amazon.es desde", "Beneficio estimado", "Margen / ROI"]) {
      append(heading, "th", column).scope = "col";
    }
    const body = table.createTBody();
    for (const offer of rows) {
      const row = body.insertRow();
      const product = row.insertCell();
      append(product, "strong", offer.producto);
      append(product, "span", "EAN de tienda " + offer.ean + " · " + offer.match, "meta");
      const retail = row.insertCell();
      link(retail, currency.format(offer.buy), offer.url_tienda);
      append(retail, "span", offer.tienda + " · " + offer.zona, "meta");
      link(row.insertCell(), currency.format(offer.venta), "https://www.amazon.es/dp/" + offer.asin);
      append(row.insertCell(), "strong", currency.format(offer.profit), offer.profit > 0 ? "accent" : "loss");
      row.insertCell().textContent = percentage.format(offer.margin) + " % / " + percentage.format(offer.roi) + " %";
    }
  }

  async function loadAutomatic() {
    const fragment = new URLSearchParams(location.hash.slice(1)).get("acceso");
    const validKey = (value) => /^[\da-f]{64}$/i.test(value ?? "");
    let access = fragment;
    if (validKey(fragment)) {
      try { sessionStorage.setItem("margen-valencia.acceso", fragment); } catch { /* use the current visit */ }
      history.replaceState(null, "", "#automatico");
    } else {
      try { access = sessionStorage.getItem("margen-valencia.acceso"); } catch { /* no saved access */ }
    }
    if (!validKey(access)) {
      status.textContent = "Abre el enlace privado del escáner para ver sus resultados.";
      return;
    }
    const response = await fetch(
      "https://raw.githubusercontent.com/ErCote123/margen-valencia/resultados/ofertas.json",
      { cache: "no-store", credentials: "omit" },
    );
    if (response.status === 404) {
      status.textContent = "El primer escaneo aún no ha publicado resultados.";
      return;
    }
    if (!response.ok) throw new Error();
    const encrypted = await response.json();
    if (encrypted.version !== 1) throw new Error();
    const key = await crypto.subtle.importKey("raw",
      Uint8Array.from(access.match(/../g), (pair) => parseInt(pair, 16)), "AES-GCM", false, ["decrypt"]);
    const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(encrypted.iv) }, key, decode(encrypted.data));
    feed = JSON.parse(new TextDecoder().decode(bytes));
    if (feed.version !== 1 || !Array.isArray(feed.ofertas)) throw new Error();
    const date = new Date(feed.fecha);
    const observed = new Intl.DateTimeFormat("es-ES",
      { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" }).format(date);
    const old = Date.now() - date.getTime() > 84 * 60 * 60 * 1000;
    status.textContent = (old ? "Precios antiguos · " : "") + "Escaneo del " + observed +
      " · " + feed.revisados + " referencias revisadas · " + feed.ofertas.length + " comparaciones" +
      (feed.incidencias ? " · " + feed.incidencias + " consultas incompletas" : "");
    renderAutomatic();
  }

  for (const id of filters) $(id).addEventListener("input", renderAutomatic);
  loadAutomatic().catch(() => {
    status.textContent = "No se pudieron abrir los resultados. Comprueba el enlace privado y vuelve a cargar.";
  });
})();
