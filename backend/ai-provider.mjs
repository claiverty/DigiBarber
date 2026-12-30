import { lookup } from "node:dns/promises";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

export const aiProviders = {
  openai: { label: "OpenAI", modelsUrl: "https://api.openai.com/v1/models", auth: "bearer" },
  anthropic: { label: "Anthropic (Claude)", modelsUrl: "https://api.anthropic.com/v1/models?limit=100", auth: "anthropic" },
  google: { label: "Google (Gemini)", modelsUrl: "https://generativelanguage.googleapis.com/v1beta/models", auth: "google" },
  openrouter: { label: "OpenRouter", modelsUrl: "https://openrouter.ai/api/v1/models", auth: "bearer" },
  deepseek: { label: "DeepSeek", modelsUrl: "https://api.deepseek.com/models", auth: "bearer" },
  xai: { label: "xAI (Grok)", modelsUrl: "https://api.x.ai/v1/models", auth: "bearer" },
  mistral: { label: "Mistral", modelsUrl: "https://api.mistral.ai/v1/models", auth: "bearer" },
  groq: { label: "Groq", modelsUrl: "https://api.groq.com/openai/v1/models", auth: "bearer" },
  compatible: { label: "Outro provedor compatível com OpenAI", auth: "bearer" },
};

function getEncryptionKey() {
  const value = process.env.AI_CREDENTIAL_ENCRYPTION_KEY?.trim() ?? "";
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    const error = new Error("ai_encryption_key_missing");
    error.code = "ai_encryption_key_missing";
    throw error;
  }
  return Buffer.from(value, "hex");
}

function aadFor(barbershopId) {
  return Buffer.from(`digibarber:ai-provider:${barbershopId}`, "utf8");
}

export function encryptProviderKey(barbershopId, apiKey) {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aadFor(barbershopId));
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptProviderKey(barbershopId, encrypted) {
  const key = getEncryptionKey();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encrypted.encryption_iv, "base64"));
  decipher.setAAD(aadFor(barbershopId));
  decipher.setAuthTag(Buffer.from(encrypted.encryption_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.encrypted_api_key, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function isPublicIpv4(address) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && c === 0)
    || (a === 192 && b === 0 && c === 2)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100)
    || (a === 203 && b === 0 && c === 113)
  );
}

function isPublicIp(address) {
  if (isIP(address) === 4) return isPublicIpv4(address);
  if (isIP(address) !== 6) return false;
  const normalized = address.toLowerCase().split("%")[0];
  if (normalized === "::" || normalized === "::1" || normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb") || normalized.startsWith("ff") || normalized.startsWith("2001:db8:")) return false;
  const mappedIpv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized);
  return !mappedIpv4 || isPublicIpv4(mappedIpv4[1]);
}

async function resolvePublicAddress(url) {
  const literalIp = isIP(url.hostname.replace(/^\[|\]$/g, ""));
  if (literalIp) {
    const address = url.hostname.replace(/^\[|\]$/g, "");
    if (!isPublicIp(address)) throw new Error("O endpoint não pode apontar para uma rede privada.");
    return { address, family: literalIp };
  }
  let addresses;
  try {
    addresses = await lookup(url.hostname, { all: true, verbatim: true });
  } catch {
    throw new Error("Não foi possível localizar o host do provedor.");
  }
  if (!addresses.length || addresses.some((entry) => !isPublicIp(entry.address))) {
    throw new Error("O endpoint precisa apontar somente para endereços públicos.");
  }
  return addresses.find((entry) => entry.family === 4) ?? addresses[0];
}

async function resolvePublicHttpsUrl(rawValue, { allowQuery = false } = {}) {
  let url;
  try {
    url = new URL(rawValue);
  } catch {
    throw new Error("Informe um endereço HTTPS válido para o provedor.");
  }
  if (
    url.protocol !== "https:"
    || url.username
    || url.password
    || (!allowQuery && url.search)
    || url.hash
    || url.port && url.port !== "443"
    || url.hostname === "localhost"
    || url.hostname.endsWith(".localhost")
    || url.hostname.endsWith(".local")
    || url.hostname.endsWith(".internal")
  ) {
    throw new Error("O endpoint precisa usar HTTPS e um host público.");
  }
  return { url, address: await resolvePublicAddress(url) };
}

export async function validatePublicHttpsUrl(rawValue) {
  return (await resolvePublicHttpsUrl(rawValue)).url;
}

function requestModelList(url, address, headers) {
  return new Promise((resolve, reject) => {
    const request = httpsRequest(url, {
      method: "GET",
      headers,
      maxHeaderSize: 8_192,
      lookup: (_hostname, options, callback) => {
        if (options?.all) callback(null, [address]);
        else callback(null, address.address, address.family);
      },
      ...(isIP(url.hostname.replace(/^\[|\]$/g, "")) ? {} : { servername: url.hostname }),
    }, (response) => {
      const declaredLength = Number(response.headers["content-length"] ?? 0);
      if (declaredLength > 1_000_000) {
        response.destroy();
        reject(new Error("A resposta de modelos do provedor excedeu o limite permitido."));
        return;
      }
      let totalBytes = 0;
      const chunks = [];
      response.on("data", (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes > 1_000_000) {
          response.destroy();
          reject(new Error("A resposta de modelos do provedor excedeu o limite permitido."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("aborted", () => reject(new Error("A resposta do provedor foi interrompida.")));
      response.on("error", () => reject(new Error("A resposta do provedor não pôde ser lida.")));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    request.setTimeout(12_000, () => {
      const error = new Error("provider_timeout");
      error.code = "ETIMEDOUT";
      request.destroy(error);
    });
    request.on("error", (error) => reject(error));
    request.end();
  });
}

function extractModels(payload) {
  if (Array.isArray(payload?.data)) {
    return payload.data
      .map((model) => typeof model?.id === "string" ? model.id : "")
      .filter(Boolean);
  }
  if (Array.isArray(payload?.models)) {
    return payload.models
      .map((model) => typeof model?.name === "string" ? model.name.replace(/^models\//, "") : typeof model?.id === "string" ? model.id : "")
      .filter(Boolean);
  }
  return [];
}

export async function testProviderConnection({ provider, model, baseUrl, apiKey }) {
  const definition = aiProviders[provider];
  if (!definition) throw new Error("Escolha um provedor válido.");
  if (typeof apiKey !== "string" || apiKey.trim().length < 8 || apiKey.length > 2_000) {
    throw new Error("Informe uma chave de API válida para testar a conexão.");
  }

  let modelsUrl = definition.modelsUrl;
  if (provider === "compatible") {
    const base = await validatePublicHttpsUrl(baseUrl);
    base.pathname = `${base.pathname.replace(/\/+$/, "")}/models`;
    base.search = "";
    base.hash = "";
    modelsUrl = base.toString();
  }
  const { url, address } = await resolvePublicHttpsUrl(modelsUrl, { allowQuery: provider === "anthropic" });
  const headers = { Accept: "application/json" };
  if (definition.auth === "anthropic") {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else if (definition.auth === "google") {
    headers["x-goog-api-key"] = apiKey;
  } else {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  let response;
  try {
    response = await requestModelList(url, address, headers);
  } catch (error) {
    if (error?.code === "ETIMEDOUT") {
      throw new Error("O provedor demorou para responder. Tente novamente.");
    }
    if (error?.message === "A resposta de modelos do provedor excedeu o limite permitido.") throw error;
    throw new Error("Não foi possível conectar ao provedor. Confira o endpoint e tente novamente.");
  }

  if (response.status < 200 || response.status >= 300) {
    if (response.status === 401 || response.status === 403) throw new Error("O provedor recusou a chave. Confira a chave e as permissões.");
    if (response.status === 429) throw new Error("O provedor limitou as consultas. Aguarde um pouco e tente novamente.");
    throw new Error(`O provedor respondeu com erro HTTP ${response.status}.`);
  }

  let payload;
  try {
    payload = JSON.parse(response.body);
  } catch {
    throw new Error("O provedor não retornou uma lista de modelos válida.");
  }
  const models = extractModels(payload);
  const normalizedModel = String(model ?? "").trim().replace(/^models\//, "");
  const modelAvailable = models.length ? models.includes(normalizedModel) : null;
  return {
    connected: true,
    modelAvailable,
    message: modelAvailable === false
      ? "Chave aceita. O identificador do modelo não apareceu na lista do provedor; confira o nome antes de usar."
      : modelAvailable === true
        ? "Conexão e modelo confirmados."
        : "Chave aceita. O provedor não publica a lista de modelos neste endpoint.",
  };
}
