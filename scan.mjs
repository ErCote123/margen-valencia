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

const locationParams = { latitude: 39.470, longitude: -0.376, postal_code: postalCode };
const carrefourTerms = ["juguetes", "LEGO", ...queries];
const toyBrands = /juguet|lego|playmobil|puzle|puzzle|juego|muñec|peluche|manualidades|figura|radiocontrol|hot wheels/i;
const dateOnly = (time) => time.toISOString().slice(0, 10);
const price = (value) => value !== null && value !== "" && Number.isFinite(Number(value)) && Number(value) > 0;
const discount = (before, now) => price(before) && Number(before) > Number(now)
  ? Math.round((1 - Number(now) / Number(before)) * 100) : 0;
const validImage = (value) => typeof value === "string" && /^https:\/\//.test(value) ? value : null;
const byDeal = (a, b) => b.descuento - a.descuento || Number(b.precio) - Number(a.precio);
const limitError = new Error("Se alcanzó el límite de consultas de esta ejecución.");

function modelOf(brand, title) {
  const numbers = [...new Set(String(title ?? "").match(/\b\d{5}\b/g) ?? [])];
  return /^lego$/i.test(brand ?? "") && numbers.length === 1 &&
    !/\b(pack|bundle|surtido|compatible)\b/i.test(title) ? numbers[0] : null;
}

function sourceRow(name, zone, row) {
  return { tienda: name, zona: zone, producto: row.title, marca: row.brand, ean: row.ean ?? null,
    url_tienda: row.url, imagen: validImage(row.image), precio: Number(row.price),
    descuento: discount(row.was, row.price), id: row.id ?? row.url };
}

function requireZone(value) {
  if (value?.postal_code !== postalCode || value.store_defaulted) throw Error("El proveedor no confirmó la zona 46001.");
}

async function request(engine, action, params, key) {
  const response = await fetch(api + "/" + engine + "/v1/" + action, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(35_000),
    redirect: "error",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.ok || !body.data) {
    const error = new Error(engine + "/" + action + " devolvió HTTP " + response.status +
      (body?.error?.code ? " (" + body.error.code + ")" : ""));
    error.fatal = [401, 402, 403, 429].includes(response.status);
    error.notFound = response.status === 404 || body?.error?.code === "NOT_FOUND";
    throw error;
  }
  return { ...body.data, _meta: body.meta };
}

const rates = {
  "carrefour/search": 2, "carrefour/product/detail": 2, "elcorteingles/search": 2,
  "elcorteingles/product_detail": 2, "alcampo/search": 3, "alcampo/category": 3,
  "alcampo/categories": 2, "alcampo/product": 1, "amazon/gtin-to-asin": 2,
  "amazon/search": 2, "amazon/product/offers": 2,
};

async function toyFetch(path, transport) {
  const response = await transport("https://www.toyplanet.com" + path, { signal: AbortSignal.timeout(12000), redirect: "error" });
  if (!response.ok) throw Error("Toy Planet devolvió HTTP " + response.status);
  return response;
}

function toyProduct(html) {
  const scripts = html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const script of scripts) {
    let json;
    try { json = JSON.parse(script[1]); } catch { continue; }
    const entries = Array.isArray(json) ? json : json["@graph"] ?? [json];
    const product = entries.find((entry) => entry["@type"] === "Product");
    if (product) return product;
  }
  return null;
}

const stores = [
  {
    nombre: "Carrefour",
    async discover(read, day) {
      const tasks = ["juguetes", carrefourTerms[day % carrefourTerms.length], "LEGO"];
      const pages = await Promise.all([...new Set(tasks)].map((query, i) => read("carrefour", "search", {
        country: "ES", postal_code: postalCode, query, page: i === 0 ? 1 : Math.floor(day / carrefourTerms.length) % 8 + 1, limit: 24,
      })));
      for (const page of pages) requireZone(page.store);
      return pages.flatMap((page) => page.results ?? []).filter((row) =>
        row.catalog === "nonFood" && row.in_stock === true && price(row.price) && carrefourUrl(row.url))
        .map((row) => ({ ...sourceRow("Carrefour", "Entrega · CP 46001", { ...row, was: row.was_price }), original: row }));
    },
    async detail(read, row) {
      const data = await read("carrefour", "product/detail", { country: "ES", postal_code: postalCode, product_id: row.url_tienda });
      requireZone(data.store);
      const offer = purchaseOffer(data.product, row.original);
      if (!offer) return [];
      return [{ ...row, precio: offer.price, envio: offer.shipping,
        descuento: data.product.seller?.is_carrefour ? discount(data.product.was_price, offer.price) : 0, ean: data.product.ean,
        imagen: row.imagen ?? validImage(data.product.images?.[0]) }];
    },
  },
  {
    nombre: "Alcampo",
    async discover(read, day) {
      const search = (query, onOffer = false) => read("alcampo", "search", {
        ...locationParams, query, limit: 48, on_offer: onOffer,
      });
      const terms = ["juguetes", ["LEGO", "Playmobil", "Hot Wheels", "Barbie", "juegos de mesa"][day % 5]];
      const pages = await Promise.all(terms.map((query, i) => search(query, i === 0)));
      if (pages[0].next_cursor) {
        pages.push(await read("alcampo", "search", { ...locationParams, query: "juguetes", on_offer: true,
          limit: 48, cursor: pages[0].next_cursor }).catch((error) => {
          if (error.fatal) throw error;
          return null;
        }));
      }
      return pages.filter(Boolean).flatMap((page) => {
        requireZone(page.location);
        return (page.products ?? []).filter((row) => row.available && !row.seller && !row.sponsored &&
          !row.price_is_estimate && price(row.price) && row.category_path?.some((part) => /juguet/i.test(part)));
      }).map((row) => sourceRow("Alcampo", "Entrega · CP 46001", { ...row,
        was: hasSingleDiscount(row) ? row.price : null, price: hasSingleDiscount(row) ? row.promo_price : row.price }));
    },
    async detail(read, row) {
      const item = await read("alcampo", "product", { ...locationParams, id: String(row.id) });
      requireZone(item.location);
      if (!item.available || item.seller || item.price_is_estimate || item.currency !== "EUR" ||
          !price(item.price) || item.alcohol || !item.category_path?.some((part) => /juguet/i.test(part))) return [];
      const sale = hasSingleDiscount(item) ? item.promo_price : item.price;
      return [{ ...row, precio: sale, ean: item.gtin,
        descuento: discount(item.price, sale), envio: null }];
    },
  },
  {
    nombre: "El Corte Inglés",
    async discover(read, day) {
      const pages = await Promise.all([1, 2 + day % 120, 122 + day % 290].map((page) =>
        read("elcorteingles", "search", { market: "es", category: "juguetes", page, sort: "discountPerDesc" })
          .catch((error) => { if (!error.notFound) throw error; return { products: [] }; })));
      return pages.flatMap((page) => page.products ?? []).filter((row) =>
        row.in_stock && row.is_marketplace === false && row.currency === "EUR" && !row.is_gift_card &&
        price(row.price) && row.path?.startsWith("/juguetes/")).map((row) =>
        sourceRow("El Corte Inglés", "Online · stock local sin verificar", { ...row, title: row.name,
          was: row.list_price, ean: row.gtin13 }));
    },
    async detail(read, row) {
      const { product } = await read("elcorteingles", "product_detail", {
        market: "es", url: row.url_tienda, include_reviews: false,
      });
      if (!product?.in_stock || product.is_marketplace || product.is_gift_card || product.is_digital ||
          product.currency !== "EUR") return [];
      const variants = (product.variants ?? []).filter((variant) => variant.availability === "in_stock" && price(variant.price));
      if (product.variant_count > 1 && !variants.length) return [];
      const visible = variants.length ? variants.slice(0, 3) : [product];
      return visible.map((variant) => ({ ...row, ean: variant.gtin13, precio: variant.price,
        descuento: discount(variant.list_price ?? product.list_price, variant.price),
        envio: null })).filter((offer) => price(offer.precio));
    },
  },
  {
    nombre: "Toy Planet",
    async discover(_read, day, transport) {
      const pages = await Promise.all([1, 2 + day % 45].map(async (page) =>
        (await toyFetch("/products.json?limit=100&page=" + page, transport)).json()));
      return pages.flatMap((page) => page.products ?? []).filter((row) =>
        toyBrands.test(row.product_type ?? "") && /^[a-z0-9-]+$/.test(row.handle)).flatMap((item) =>
        (item.variants ?? []).filter((variant) => variant.available && price(variant.price)).map((variant) =>
          sourceRow("Toy Planet", "Online · stock local sin verificar", { title: item.title,
            brand: item.vendor, price: variant.price, was: variant.compare_at_price,
            url: "https://www.toyplanet.com/products/" + item.handle + "?variant=" + variant.id,
            id: variant.id, image: item.images?.[0]?.src })));
    },
    async detail(_read, row, transport) {
      const uri = new URL(row.url_tienda);
      const html = await (await toyFetch(uri.pathname + uri.search, transport)).text();
      const p = toyProduct(html);
      const offers = Array.isArray(p?.offers) ? p.offers : [p?.offers];
      const offer = offers.find((entry) => entry?.priceCurrency === "EUR" &&
        /\/InStock$/.test(entry.availability ?? "") && price(entry.price));
      if (!p || !offer || Math.abs(Number(offer.price) - row.precio) > 0.01) return [];
      const delivery = (offer.shippingDetails ?? []).find((item) => item.shippingDestination?.addressCountry === "ES" &&
        item.shippingRate?.currency === "EUR");
      const shipping = delivery?.shippingRate?.value;
      return [{ ...row, ean: p.gtin13 ?? p.gtin14 ?? p.gtin ?? null, precio: Number(offer.price),
        envio: shipping != null && Number.isFinite(Number(shipping)) && Number(shipping) >= 0 ? Number(shipping) : null }];
    },
  },
];

function hasSingleDiscount(row) {
  return price(row.promo_price) && row.promo_price < row.price &&
    (row.promotions ?? []).length > 0 &&
    row.promotions.every((offer) => (offer.required_quantity == null || offer.required_quantity === 1) &&
      !offer.multibuy && !/club|cup[oó]n|segunda|[23]\s*[x×]/i.test(offer.description ?? ""));
}

async function amazonMatch(read, row) {
  const model = modelOf(row.marca, row.producto);
  const sameModel = (match) => model &&
    modelOf("LEGO", match.title) === model && /^LEGO\b/i.test(match.title ?? "");
  const usable = (match) => !match.sponsored && /^[A-Z0-9]{10}$/.test(match.asin ?? "");
  if (gtin(row.ean)) {
    const data = await read("amazon", "gtin-to-asin", { marketplace: "es", gtin: row.ean, verify: true });
    const exact = (data.matches ?? []).filter((item) => usable(item) && item.verified === true);
    if (exact.length === 1) return [exact[0].asin, "GTIN verificado"];
    if (exact.length > 1) return null;
    const identified = (data.matches ?? []).filter((item) => usable(item) && item.verified !== false && sameModel(item));
    if (identified.length === 1) return [identified[0].asin, "Marca y modelo LEGO coincidentes"];
  }
  if (!model) return null;
  const found = await read("amazon", "search", { marketplace: "es", query: "LEGO " + model, max_results: 8 });
  const entries = (found.products ?? found.results ?? []).filter((item) => usable(item) && sameModel(item));
  const distinct = [...new Set(entries.map((item) => item.asin))];
  return distinct.length === 1 ? [distinct[0], "Marca y modelo LEGO coincidentes"] : null;
}

export async function scan(key, { progress = () => {}, transport = fetch, read = request,
  budget = 82, time = new Date() } = {}) {
  const day = Math.floor(time.getTime() / 86400000);
  let spend = 0;
  let failures = 0;
  let checked = 0;
  let capped = false;
  const claim = async (engine, action, params) => {
    const cost = rates[engine + "/" + action] ?? 2;
    if (spend + cost > budget) throw limitError;
    spend += cost;
    return read(engine, action, params, key);
  };
  progress("Leyendo catálogos y descuentos de las tiendas…");
  const groups = await Promise.all(stores.map(async (store) => {
    try {
      const rows = await store.discover(claim, day, transport);
      const unique = [...new Map(rows.map((row) => [row.id, row])).values()].sort(byDeal);
      return { store, rows: unique };
    } catch (error) {
      if (error.fatal) throw error;
      failures++;
      return { store, rows: [], error: true };
    }
  }));
  if (groups.every((group) => group.error)) throw Error("No se pudo consultar ningún catálogo.");
  const jobs = [];
  for (let cursor = 0; cursor < Math.max(...groups.map((group) => group.rows.length)); cursor++) {
    for (const group of groups) if (group.rows[cursor]) jobs.push([group.store, group.rows[cursor]]);
  }
  const matches = new Map();
  const prices = new Map();
  const rows = [];
  for (let i = 0; i < Math.min(jobs.length, 44) && !capped; i += 4) {
    await Promise.all(jobs.slice(i, Math.min(i + 4, 44)).map(async ([store, discovered]) => {
      try {
        const detailed = await store.detail(claim, discovered, transport);
        checked++;
        for (const row of detailed) {
          const identity = gtin(row.ean) ?? modelOf(row.marca, row.producto);
          if (!identity) continue;
          if (!matches.has(identity)) matches.set(identity, amazonMatch(claim, row));
          const match = await matches.get(identity);
          if (!match) continue;
          const [asin, description] = match;
          if (!prices.has(asin)) prices.set(asin, claim("amazon", "product/offers", { marketplace: "es", asin }).then(amazonPrice));
          const sale = await prices.get(asin);
          if (!price(sale)) continue;
          rows.push({ producto: row.producto, tienda: row.tienda, zona: row.zona, ean: row.ean,
            asin, url_tienda: row.url_tienda, imagen: row.imagen, compra: row.precio, envio_tienda: row.envio,
            venta: sale, descuento: row.descuento, match: description, fecha: dateOnly(time) });
        }
      } catch (error) {
        if (error.fatal) throw error;
        if (error === limitError) capped = true;
        else failures++;
      }
    }));
    progress("Revisadas " + checked + " fichas · " + rows.length + " comparaciones con Amazon.es.");
  }
  const unique = new Map();
  for (const row of rows) {
    const key = row.tienda + "/" + row.asin;
    const existing = unique.get(key);
    if (!existing || row.compra + (row.envio_tienda ?? 6) < existing.compra + (existing.envio_tienda ?? 6)) unique.set(key, row);
  }
  const coverage = groups.map(({ store, rows, error }) => ({ nombre: store.nombre, encontrados: rows.length, error: !!error }));
  if (!checked && failures) throw Error("El proveedor no devolvió fichas de producto utilizables.");
  return { version: 1, fecha: time.toISOString(), encontrados: jobs.length, revisados: checked,
    incidencias: failures, cobertura: coverage, limite: capped || jobs.length > 44,
    ofertas: [...unique.values()] };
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

