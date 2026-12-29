import { createServer } from "node:http";
import { createHash } from "node:crypto";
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
const requestWindows = new Map();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const managementTokenPattern = /^[0-9a-f]{64}$/;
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

function isRateLimited(address, namespace, limit) {
  const now = Date.now();
  const key = `${namespace}:${address}`;
  const current = requestWindows.get(key);

  if (!current || now - current.startedAt >= rateWindowMs) {
    requestWindows.set(key, { startedAt: now, count: 1 });
    return false;
  }

  current.count += 1;
  return current.count > limit;
}

function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isClockTime(value) {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function hashManagementToken(token) {
  return createHash("sha256").update(token, "utf8").digest();
}

function getBookingPayload(row) {
  return {
    id: row.booking_id,
    serviceId: row.service_id,
    serviceName: row.service_name,
    barberId: row.barber_id,
    barberName: row.barber_name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status,
  };
}

async function readJson(request) {
  if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
    const error = new Error("unsupported_content_type");
    error.status = 415;
    throw error;
  }

  const contentLength = Number(request.headers["content-length"] ?? 0);
  if (contentLength > 4_096) {
    const error = new Error("payload_too_large");
    error.status = 413;
    throw error;
  }

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > 4_096) {
      const error = new Error("payload_too_large");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("invalid_json");
    error.status = 400;
    throw error;
  }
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
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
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

  const address = request.socket.remoteAddress ?? "unknown";

  if (request.method === "GET" && requestUrl.pathname === "/api/demo/catalog") {
    if (isRateLimited(address, "catalog", 60)) {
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
        `select id, name, duration_minutes, price_cents
         from public.services
         where barbershop_id = $1 and is_active = true
         order by sort_order`,
        [shop.id],
      );
      const barberResult = await pool.query(
        `select id, name
         from public.barbers
         where barbershop_id = $1 and is_active = true
         order by sort_order, name`,
        [shop.id],
      );

      sendJson(response, 200, {
        shop: {
          city: shop.city,
          neighborhood: shop.neighborhood,
        },
        services: serviceResult.rows,
        barbers: barberResult.rows,
      });
    } catch {
      sendJson(response, 503, { error: "Não foi possível carregar o catálogo." });
    }
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/demo/availability") {
    if (isRateLimited(address, "availability", 60)) {
      sendJson(response, 429, { error: "Muitas solicitações. Tente novamente em instantes." });
      return;
    }

    const bookingDate = requestUrl.searchParams.get("date");
    const serviceId = requestUrl.searchParams.get("serviceId");
    const barberId = requestUrl.searchParams.get("barberId");
    if (
      !isCalendarDate(bookingDate)
      || !uuidPattern.test(serviceId ?? "")
      || !uuidPattern.test(barberId ?? "")
    ) {
      sendJson(response, 400, { error: "Data, serviço ou profissional inválido." });
      return;
    }

    try {
      const result = await pool.query(
        "select slot from public.get_demo_availability($1::date, $2::uuid, $3::uuid)",
        [bookingDate, serviceId, barberId],
      );
      sendJson(response, 200, { slots: result.rows.map((row) => row.slot.slice(0, 5)) });
    } catch {
      sendJson(response, 503, { error: "Não foi possível consultar os horários." });
    }
    return;
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/demo/bookings") {
    if (isRateLimited(address, "bookings", 5)) {
      sendJson(response, 429, { error: "Muitas tentativas. Aguarde um minuto e tente novamente." });
      return;
    }

    try {
      const body = await readJson(request);
      const bookingDate = body?.date;
      const serviceId = body?.serviceId;
      const barberId = body?.barberId;
      const startTime = body?.time;
      const customerName = typeof body?.name === "string" ? body.name.trim() : "";
      const customerPhone = typeof body?.phone === "string" ? body.phone.replace(/\D/g, "") : "";
      const idempotencyKey = body?.idempotencyKey;
      const managementToken = body?.managementToken;

      if (
        !uuidPattern.test(serviceId ?? "")
        || !uuidPattern.test(barberId ?? "")
        || !isCalendarDate(bookingDate)
        || !isClockTime(startTime)
        || customerName.length < 2
        || customerName.length > 80
        || /[\u0000-\u001f\u007f]/.test(customerName)
        || customerPhone.length < 10
        || customerPhone.length > 13
        || body?.whatsappConsent !== true
        || !uuidPattern.test(idempotencyKey ?? "")
        || !managementTokenPattern.test(managementToken ?? "")
      ) {
        sendJson(response, 400, { error: "Confira os dados e o consentimento para continuar." });
        return;
      }

      const result = await pool.query(
        `select booking_id, service_id, service_name, barber_id, barber_name, starts_at, ends_at
         from public.create_demo_booking(
           $1::uuid, $2::uuid, $3::date, $4::time, $5::text, $6::text,
           $7::boolean, $8::uuid, $9::bytea
         )`,
        [
          serviceId,
          barberId,
          bookingDate,
          startTime,
          customerName,
          customerPhone,
          true,
          idempotencyKey,
          hashManagementToken(managementToken),
        ],
      );
      const booking = result.rows[0];
      if (!booking) {
        sendJson(response, 503, { error: "Não foi possível confirmar o horário." });
        return;
      }

      sendJson(response, 201, {
        booking: {
          id: booking.booking_id,
          serviceId: booking.service_id,
          serviceName: booking.service_name,
          barberId: booking.barber_id,
          barberName: booking.barber_name,
          startsAt: booking.starts_at,
          endsAt: booking.ends_at,
          managementToken,
        },
      });
    } catch (error) {
      if (error.status) {
        sendJson(response, error.status, { error: "Confira os dados enviados." });
        return;
      }
      if (error.code === "22023") {
        sendJson(response, 400, { error: "Confira serviço, profissional, horário e dados informados." });
        return;
      }
      if (error.code === "P0001" && error.message === "slot_unavailable") {
        sendJson(response, 409, { error: "Esse horário acabou de ficar indisponível. Escolha outro." });
        return;
      }
      sendJson(response, 503, { error: "Não foi possível confirmar o horário." });
    }
    return;
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/demo/bookings/lookup") {
    if (isRateLimited(address, "booking-lookup", 20)) {
      sendJson(response, 429, { error: "Muitas tentativas. Aguarde um minuto e tente novamente." });
      return;
    }

    try {
      const body = await readJson(request);
      const managementToken = body?.managementToken;
      if (!managementTokenPattern.test(managementToken ?? "")) {
        sendJson(response, 400, { error: "Informe um link de reserva válido." });
        return;
      }

      const result = await pool.query(
        `select booking_id, service_id, service_name, barber_id, barber_name,
                starts_at, ends_at, status
         from public.get_demo_booking($1::bytea)`,
        [hashManagementToken(managementToken)],
      );
      const booking = result.rows[0];
      if (!booking) {
        sendJson(response, 404, { error: "Não encontramos uma reserva com esse link." });
        return;
      }

      sendJson(response, 200, { booking: getBookingPayload(booking) });
    } catch (error) {
      if (error.status) {
        sendJson(response, error.status, { error: "Confira o link enviado." });
        return;
      }
      sendJson(response, 503, { error: "Não foi possível consultar a reserva." });
    }
    return;
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/demo/bookings/cancel") {
    if (isRateLimited(address, "booking-cancel", 8)) {
      sendJson(response, 429, { error: "Muitas tentativas. Aguarde um minuto e tente novamente." });
      return;
    }

    try {
      const body = await readJson(request);
      const managementToken = body?.managementToken;
      if (!managementTokenPattern.test(managementToken ?? "")) {
        sendJson(response, 400, { error: "Informe um link de reserva válido." });
        return;
      }

      const result = await pool.query(
        `select booking_id, service_id, service_name, barber_id, barber_name,
                starts_at, ends_at, status
         from public.cancel_demo_booking($1::bytea)`,
        [hashManagementToken(managementToken)],
      );
      const booking = result.rows[0];
      if (!booking) {
        sendJson(response, 409, { error: "Esta reserva não pode mais ser cancelada." });
        return;
      }

      sendJson(response, 200, { booking: getBookingPayload(booking) });
    } catch (error) {
      if (error.status) {
        sendJson(response, error.status, { error: "Confira o link enviado." });
        return;
      }
      if (error.code === "P0001" && error.message === "booking_unavailable") {
        sendJson(response, 409, { error: "Esta reserva não pode mais ser cancelada." });
        return;
      }
      sendJson(response, 503, { error: "Não foi possível cancelar a reserva." });
    }
    return;
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/demo/bookings/reschedule") {
    if (isRateLimited(address, "booking-reschedule", 12)) {
      sendJson(response, 429, { error: "Muitas tentativas. Aguarde um minuto e tente novamente." });
      return;
    }

    try {
      const body = await readJson(request);
      const managementToken = body?.managementToken;
      const bookingDate = body?.date;
      const startTime = body?.time;
      if (
        !managementTokenPattern.test(managementToken ?? "")
        || !isCalendarDate(bookingDate)
        || !isClockTime(startTime)
      ) {
        sendJson(response, 400, { error: "Escolha uma data e um horário válidos." });
        return;
      }

      const result = await pool.query(
        `select booking_id, service_id, service_name, barber_id, barber_name,
                starts_at, ends_at, status
         from public.reschedule_demo_booking($1::bytea, $2::date, $3::time)`,
        [hashManagementToken(managementToken), bookingDate, startTime],
      );
      const booking = result.rows[0];
      if (!booking) {
        sendJson(response, 409, { error: "Esta reserva não pode mais ser remarcada." });
        return;
      }

      sendJson(response, 200, { booking: getBookingPayload(booking) });
    } catch (error) {
      if (error.status) {
        sendJson(response, error.status, { error: "Confira os dados enviados." });
        return;
      }
      if (error.code === "22023") {
        sendJson(response, 400, { error: "Escolha uma data e um horário disponíveis." });
        return;
      }
      if (error.code === "P0001" && error.message === "booking_unavailable") {
        sendJson(response, 409, { error: "Esta reserva não pode mais ser remarcada." });
        return;
      }
      if (error.code === "P0001" && error.message === "slot_unavailable") {
        sendJson(response, 409, { error: "Esse horário acabou de ficar indisponível. Escolha outro." });
        return;
      }
      sendJson(response, 503, { error: "Não foi possível remarcar a reserva." });
    }
    return;
  }

  sendJson(response, 404, { error: "Rota não encontrada." });
});

server.listen(port, host, () => {
  console.log(`DigiBarber local API listening on ${host}:${port}`);
});

let isShuttingDown = false;

async function shutdown() {
  if (isShuttingDown) return;
  isShuttingDown = true;
  server.close();
  await pool.end();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
