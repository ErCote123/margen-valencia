import { createCipheriv, randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const postalCode = "46001";
const queries = ["Playmobil", "Hot Wheels", "Barbie", "juegos de mesa", "puzles",
  "Nerf", "Fisher Price", "Sylvanian Families", "Pinypon", "Schleich", "Nintendo juguetes"];
const api = "https://api.reefapi.com";

export function gtin(value) {
  const code = String(value ?? "");
  if (!/^(?:\d{8}|\d{12,14})$/.test(code) || /^0+$/.test(code)) return null;
  const sum = Array.from(code).reverse().reduce((total, digit, position) =>
    total + Number(digit) * (position % 2 ? 3 : 1), 0);
  return sum % 10 === 0 ? code.padStart(14, "0") : null;
}

function euros(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function carrefourUrl(value) {
  return typeof value === "string" && /^https:\/\/www\.carrefour\.es\/[a-z0-9%/_\-.]+\/p$/i.test(value);
}

export function purchaseOffer(product, hit) {
  if (!product || product.country !== "ES" || product.currency !== "EUR" ||
      product.catalog !== "nonFood" || product.in_stock === false || hit.in_stock !== true ||
      !gtin(hit.ean) || gtin(product.ean) !== gtin(hit.ean) ||
      !product.breadcrumb?.some((part) => part.name === "Juguetes") || !carrefourUrl(product.url)) return null;
  const offers = [
    { seller: product.seller, price: product.price, shipping_cost: product.shipping_cost, units_in_stock: product.units_in_stock },
    ...(product.offers ?? []),
  ];
  return offers.filter((offer) => offer.seller?.is_carrefour === true &&
    euros(offer.price) && offer.price > 0 && euros(offer.shipping_cost) && offer.units_in_stock !== 0)
    .map((offer) => ({ price: offer.price, shipping: offer.shipping_cost }))
    .sort((a, b) => a.price + a.shipping - b.price - b.shipping)[0] ?? null;
}

export function amazonPrice(data) {
  const rows = [data?.pinned, ...(data?.offers ?? [])];
  const prices = rows.filter((row) => row?.currency_code === "EUR" &&
    /^(nuevo|new)$/i.test(row.condition?.trim() ?? "") &&
    euros(row.price) && row.price > 0 && euros(row.total_price) && row.total_price >= row.price)
    .map((row) => row.total_price);
  return prices.length ? Math.min(...prices) : null;
}

function exactMatch(product, match) {
  if (match.verified === true) return "GTIN verificado";
  if (match.verified === false || product.brand?.toUpperCase() !== "LEGO") return null;
  const fields = (product.characteristics ?? []).flatMap((section) => section.values ?? []);
  const model = fields.find((field) => field.name === "Modelo / Descripción")?.value;
  const title = match.title ?? "";
  const bundle = /\b(?:pack|lote|bundle|surtido|compatible)\b/i;
  if (/^\d{5}$/.test(model ?? "") && /^LEGO\b/i.test(title) &&
      new RegExp("\\b" + model + "\\b").test(title) && !bundle.test(title) && !bundle.test(product.title)) {
    return "Marca y modelo LEGO coincidentes";
  }
  return null;
}

async function request(engine, action, params, key) {
  const response = await fetch(api + "/" + engine + "/v1/" + action, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(45_000),
    redirect: "error",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.ok || !body.data) {
    const error = new Error(engine + "/" + action + " devolvió HTTP " + response.status);
    error.fatal = [401, 402, 403, 429].includes(response.status);
    throw error;
  }
  return body.data;
}

export async function scan(key, read = request, time = new Date()) {
  const day = Math.floor(time.getTime() / 86_400_000);
  const usedQueries = ["LEGO", queries[day * 2 % queries.length], queries[(day * 2 + 1) % queries.length]];
  const page = Math.floor(day * 2 / queries.length) % 3 + 1;
  const groups = await Promise.all(usedQueries.map(async (query) => {
    const data = await read("carrefour", "search", { country: "ES", postal_code: postalCode,
      query, page: query === "LEGO" ? day % 3 + 1 : page, limit: 24 }, key);
    if (data.store?.postal_code !== postalCode || !data.store?.store_id || !Array.isArray(data.results)) {
      throw new Error("Carrefour no confirmó la zona solicitada.");
    }
    return data.results.filter((row) => row.catalog === "nonFood" && row.in_stock === true &&
      gtin(row.ean) && carrefourUrl(row.url) && euros(row.price) && row.price > 0)
      .sort((a, b) => (b.was_price > b.price) - (a.was_price > a.price));
  }));
  const discovered = new Map();
  for (let i = 0; i < Math.max(...groups.map((group) => group.length)); i++) {
    for (const group of groups) {
      const row = group[i];
      if (row && !discovered.has(gtin(row.ean))) discovered.set(gtin(row.ean), row);
    }
  }
  const rows = [];
  let scanned = 0;
  let failures = 0;
  let checks = 0;
  for (const item of [...discovered.values()].slice(0, 10)) {
    try {
      const found = await read("amazon", "gtin-to-asin", { marketplace: "es", gtin: item.ean, verify: true }, key);
      scanned++;
      const organic = (found.matches ?? []).filter((match) => !match.sponsored &&
        /^[A-Z0-9]{10}$/.test(match.asin));
      const verified = organic.filter((match) => match.verified === true);
      const possible = verified.length ? verified : organic;
      if (possible.length !== 1 || gtin(found.gtin) !== gtin(item.ean) ||
          (!verified.length && item.brand?.toUpperCase() !== "LEGO")) continue;
      const [match] = possible;
      const { asin } = match;
      const carrefour = await read("carrefour", "product/detail",
        { country: "ES", postal_code: postalCode, product_id: item.url }, key);
      if (carrefour.store?.postal_code !== postalCode || !carrefour.store?.store_id) continue;
      const purchase = purchaseOffer(carrefour.product, item);
      const evidence = purchase && exactMatch(carrefour.product, match);
      if (!evidence) continue;
      const offers = await read("amazon", "product/offers", { marketplace: "es", asin }, key);
      const sale = amazonPrice(offers);
      if (sale === null) continue;
      rows.push({ producto: carrefour.product.title, tienda: "Carrefour", zona: postalCode,
        ean: item.ean, asin, url_tienda: carrefour.product.url, compra: purchase.price,
        envio_tienda: purchase.shipping, venta: sale, match: evidence });
      if (++checks >= 6) break;
    } catch (error) {
      if (error.fatal) throw error;
      failures++;
    }
  }
  if (failures && !rows.length) throw new Error("El escaneo falló antes de obtener comparaciones válidas.");
  return { version: 1, fecha: time.toISOString(), consultas: usedQueries, encontrados: discovered.size,
    revisados: scanned, incidencias: failures, ofertas: rows };
}

export function encryptFeed(feed, access) {
  if (!/^[\da-f]{64}$/i.test(access ?? "")) throw new Error("El secreto FEED_ACCESS debe tener 64 caracteres hexadecimales.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(access, "hex"), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(feed)), cipher.final(), cipher.getAuthTag()]);
  return { version: 1, iv: iv.toString("base64"), data: encrypted.toString("base64") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { REEF_API_KEY, FEED_ACCESS } = process.env;
  if (!REEF_API_KEY || !/^[\da-f]{64}$/i.test(FEED_ACCESS ?? "")) throw new Error("Faltan secretos válidos del escáner.");
  const feed = await scan(REEF_API_KEY);
  await writeFile(process.argv[2] ?? "ofertas.json", JSON.stringify(encryptFeed(feed, FEED_ACCESS)));
  console.log("Productos encontrados:", feed.encontrados, "· Revisados:", feed.revisados,
    "· Comparaciones:", feed.ofertas.length, "· Incidencias:", feed.incidencias);
}
