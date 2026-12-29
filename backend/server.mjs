import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { Pool } from "pg";

const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3004);
const allowedOrigins = new Set(
  (process.env.FRONTEND_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3002,http://127.0.0.1:3002")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);
const demoSlug = "barbearia-exemplo";
const rateWindowMs = 60_000;
const rateLimit = 60;
const requestWindows = new Map();
const supabaseRootCertificate = readFileSync(
  new URL("./certs/prod-ca-2021.crt", import.meta.url),
  "utf8",
);

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required by the local API.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    ca: supabaseRootCertificate,
    rejectUnauthorized: true,
  },
  max: 4,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 10_000,
  statement_timeout: 3_000,
  query_timeout: 4_000,
});

pool.on("error", () => {
  console.error("The database pool reported an idle connection error.");
});

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Cache-Control", "no-store");
}

function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

function isRateLimited(address) {
  const now = Date.now();
  const current = requestWindows.get(address);

  if (!current || now - current.startedAt >= rateWindowMs) {
    requestWindows.set(address, { startedAt: now, count: 1 });
    return false;
  }

  current.count += 1;
  return current.count > rateLimit;
}

const server = createServer(async (request, response) => {
  setSecurityHeaders(response);

  const origin = request.headers.origin;
  if (origin) {
    if (!allowedOrigins.has(origin)) {
      sendJson(response, 403, { error: "Origem não permitida." });
      return;
    }
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Accept, Content-Type");
  }

  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }

  const requestUrl = new URL(request.url ?? "/", "http://localhost");

  if (request.method === "GET" && requestUrl.pathname === "/health") {
    try {
      await pool.query("select 1");
      sendJson(response, 200, { status: "ok" });
    } catch {
      sendJson(response, 503, { status: "unavailable" });
    }
    return;
  }

  if (request.method !== "GET" || requestUrl.pathname !== "/api/demo/catalog") {
    sendJson(response, 404, { error: "Rota não encontrada." });
    return;
  }

  const address = request.socket.remoteAddress ?? "unknown";
  if (isRateLimited(address)) {
    sendJson(response, 429, { error: "Muitas solicitações. Tente novamente em instantes." });
    return;
  }

  try {
    const shopResult = await pool.query(
      `select id, city, neighborhood
       from public.barbershops
       where slug = $1 and is_active = true
       limit 1`,
      [demoSlug],
    );
    const shop = shopResult.rows[0];

    if (!shop) {
      sendJson(response, 404, { error: "Catálogo não disponível." });
      return;
    }

    const serviceResult = await pool.query(
      `select name, duration_minutes, price_cents
       from public.services
       where barbershop_id = $1 and is_active = true
       order by sort_order`,
      [shop.id],
    );

    sendJson(response, 200, {
      shop: {
        city: shop.city,
        neighborhood: shop.neighborhood,
      },
      services: serviceResult.rows,
    });
  } catch {
    sendJson(response, 503, { error: "Não foi possível carregar o catálogo." });
  }
});

server.listen(port, host, () => {
  console.log(`DigiBarber local API listening on ${host}:${port}`);
});

async function shutdown() {
  server.close();
  await pool.end();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
