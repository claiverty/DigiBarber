const apiUrl = process.env.EVOLUTION_URL?.trim().replace(/\/+$/, "") ?? "";
const apiKey = process.env.EVOLUTION_API_KEY?.trim() ?? "";
const instanceName = process.env.EVOLUTION_INSTANCE?.trim() ?? "";
const webhookUrl = process.env.EVOLUTION_WEBHOOK_URL?.trim() ?? "";
const webhookSecret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim() ?? "";
const qrCache = { value: null, expiresAt: 0 };

class EvolutionError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function isConfigured() {
  return Boolean(apiUrl && apiKey && instanceName);
}

function urlFor(path) {
  return `${apiUrl}${path}`;
}

function toQrDataUrl(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").replace(/\s/g, "");
  return /^[a-z0-9+/]+={0,2}$/i.test(normalized) && normalized.length > 100
    ? `data:image/png;base64,${normalized}`
    : null;
}

function readQr(payload) {
  return toQrDataUrl(
    payload?.base64
    ?? payload?.qrcode?.base64
    ?? payload?.instance?.qrcode?.base64
    ?? null,
  );
}

async function request(path, { method = "GET", body, timeoutMs = 8_000 } = {}) {
  if (!isConfigured()) throw new EvolutionError("not_configured", "Evolution API ainda não está configurada.");

  let response;
  try {
    response = await fetch(urlFor(path), {
      method,
      headers: {
        Accept: "application/json",
        apikey: apiKey,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new EvolutionError("unavailable", "A Evolution API não respondeu.");
  }

  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = null;
  }

  const apiCode = typeof payload?.code === "string" ? payload.code : "";
  const apiMessage = JSON.stringify(payload ?? "").toLowerCase();
  if (!response.ok) {
    if (response.status === 503 && apiCode === "LICENSE_REQUIRED") {
      throw new EvolutionError("license_required", "A Evolution API precisa ser ativada pelo Manager local.");
    }
    if (response.status === 429) {
      throw new EvolutionError("rate_limited", "A Evolution API pediu para tentar novamente mais tarde.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new EvolutionError("invalid_key", "A chave local da Evolution API não foi aceita.");
    }
    if (response.status === 404 && (apiMessage.includes("instance") || apiMessage.includes("instância"))) {
      throw new EvolutionError("instance_not_found", "A instância local ainda não existe.");
    }
    if (response.status === 409) {
      throw new EvolutionError("instance_exists", "A instância do DigiBarber já existe.");
    }
    throw new EvolutionError("api_error", "A Evolution API recusou a solicitação.");
  }

  return payload ?? {};
}

async function configureNotificationWebhook() {
  if (!webhookUrl || !webhookSecret) return;
  const body = {
    webhook: {
      enabled: true,
      url: webhookUrl,
      headers: { "x-digibarber-webhook-secret": webhookSecret },
      events: ["MESSAGES_UPDATE"],
      byEvents: false,
      base64: false,
    },
  };
  const instancePath = encodeURIComponent(instanceName);

  try {
    await request(`/webhook/set/${instancePath}`, { method: "POST", body });
  } catch (error) {
    if (error.code !== "api_error") throw error;
    await request(`/event/webhook/set/${instancePath}`, { method: "POST", body });
  }
}

function publicStatus(state, detail, qr = null) {
  return {
    provider: "Evolution API",
    configured: isConfigured(),
    state,
    detail,
    qr,
  };
}

function cachedQr() {
  if (!qrCache.value || qrCache.expiresAt <= Date.now()) {
    qrCache.value = null;
    qrCache.expiresAt = 0;
    return null;
  }
  return qrCache.value;
}

function saveQr(value) {
  const qr = toQrDataUrl(value);
  if (qr) {
    qrCache.value = qr;
    qrCache.expiresAt = Date.now() + 60_000;
  }
  return qr;
}

export async function getEvolutionStatus() {
  if (!isConfigured()) {
    return publicStatus(
      "not_configured",
      "Defina EVOLUTION_URL, EVOLUTION_API_KEY e EVOLUTION_INSTANCE no .env local.",
    );
  }

  try {
    const payload = await request(`/instance/connectionState/${encodeURIComponent(instanceName)}`);
    const rawState = payload?.instance?.state;
    if (rawState === "open") {
      qrCache.value = null;
      qrCache.expiresAt = 0;
      return publicStatus("connected", "WhatsApp conectado.");
    }

    const qr = cachedQr();
    if (rawState === "connecting" || qr) {
      return publicStatus("awaiting_qr", "Escaneie o QR com o WhatsApp do aparelho.", qr);
    }
    return publicStatus("disconnected", "Gere um QR para conectar o WhatsApp.");
  } catch (error) {
    if (error.code === "instance_not_found") {
      return publicStatus("not_created", "Gere um QR para criar e conectar a instância do DigiBarber.");
    }
    if (error.code === "license_required") return publicStatus("license_required", error.message);
    if (error.code === "invalid_key") return publicStatus("invalid_key", error.message);
    if (error.code === "unavailable") return publicStatus("unavailable", error.message);
    return publicStatus("unavailable", "Não foi possível consultar a conexão da Evolution API.");
  }
}

export async function connectEvolution() {
  const current = await getEvolutionStatus();
  if (!current.configured) throw new EvolutionError("not_configured", current.detail);
  if (current.state === "license_required") throw new EvolutionError("license_required", current.detail);
  if (current.state === "invalid_key") throw new EvolutionError("invalid_key", current.detail);
  if (current.state === "unavailable") throw new EvolutionError("unavailable", current.detail);
  if (current.state === "connected") {
    await configureNotificationWebhook();
    return current;
  }

  if (current.state === "not_created") {
    try {
      const created = await request("/instance/create", {
        method: "POST",
        body: {
          instanceName,
          integration: "WHATSAPP-BAILEYS",
          qrcode: true,
          groupsIgnore: true,
          readMessages: false,
          readStatus: false,
          syncFullHistory: false,
        },
      });
      const qr = readQr(created);
      if (qr) {
        qrCache.value = qr;
        qrCache.expiresAt = Date.now() + 60_000;
      }
    } catch (error) {
      if (error.code !== "instance_exists") throw error;
    }
  }

  await configureNotificationWebhook();

  let connected = null;
  try {
    connected = await request(`/instance/connect/${encodeURIComponent(instanceName)}`);
  } catch (error) {
    if (error.code !== "api_error") throw error;
  }

  const qr = readQr(connected);
  if (qr) {
    qrCache.value = qr;
    qrCache.expiresAt = Date.now() + 60_000;
  }

  const status = await getEvolutionStatus();
  if (status.state === "connected") return status;
  const availableQr = status.qr ?? qr;
  if (availableQr) return publicStatus("awaiting_qr", "Escaneie o QR com o WhatsApp do aparelho. Ele expira em cerca de um minuto.", availableQr);
  return publicStatus("awaiting_qr", "A Evolution ainda está preparando o QR. Clique em Atualizar QR em alguns segundos.");
}

export async function sendWhatsAppText(number, message) {
  if (!/^\d{12,13}$/.test(number ?? "") || typeof message !== "string" || !message.trim() || message.length > 1000) {
    throw new EvolutionError("invalid_message", "A mensagem ou o telefone não está em um formato válido.");
  }

  return request(`/message/sendText/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: { number, text: message.trim() },
    timeoutMs: 12_000,
  });
}
