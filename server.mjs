import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { scan } from "./scan.mjs";

const origin = "https://ercote123.github.io";
const port = Number(process.env.PORT ?? 10000);
const secret = /^[a-f0-9]{64}$/i.test(process.env.ACCESS_SHA256 ?? "") ? Buffer.from(process.env.ACCESS_SHA256, "hex") : null;
const provider = process.env.REEF_API_KEY;
const cooldown = 30 * 60 * 1000;
let job = { estado: "sin_busqueda" };
let lastStart = 0;

function authorized(request) {
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.authorization ?? "");
  return !!(secret && match && timingSafeEqual(secret, createHash("sha256").update(match[1].toLowerCase()).digest()));
}

function json(response, code, payload) {
  response.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(payload));
}

const server = createServer((request, response) => {
  if (request.url === "/healthz" && request.method === "GET") return json(response, 200, { ok: true, configurado: !!(secret && provider) });
  if (request.url !== "/scan") return json(response, 404, { error: "Ruta desconocida." });
  if (request.headers.origin && request.headers.origin !== origin) return json(response, 403, { error: "Origen no autorizado." });
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Access-Control-Allow-Headers", "Authorization");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Vary", "Origin");
  if (request.method === "OPTIONS") { response.writeHead(204); return response.end(); }
  if (!secret || !provider) return json(response, 503, { error: "El escáner aún está pendiente de configuración." });
  if (!authorized(request)) return json(response, 401, { error: "Abre el enlace privado de Margen Valencia." });
  if (request.method === "GET") return json(response, 200, job);
  if (request.method !== "POST") return json(response, 405, { error: "Método no permitido." });
  if (job.estado === "buscando") return json(response, 202, job);
  if (Date.now() - lastStart < cooldown) {
    if (job.estado === "listo") return json(response, 200, { ...job, reutilizado: true });
    return json(response, 429, { error: "La última búsqueda falló hace poco. El servicio volverá a admitir búsquedas en unos minutos." });
  }
  lastStart = Date.now();
  job = { estado: "buscando", progreso: "Consultando catálogos de juguetes…" };
  json(response, 202, job);
  scan(provider, { progress: (progreso) => { job = { estado: "buscando", progreso }; } })
    .then((feed) => { job = { estado: "listo", feed }; })
    .catch((error) => {
      console.error("Escaneo:", error.message);
      job = { estado: "error", error: /HTTP 402/.test(error.message)
        ? "Se han agotado los créditos de ReefAPI."
        : "Las fuentes de precios no pudieron completar esta búsqueda." };
    });
});

server.listen(port, "0.0.0.0");
