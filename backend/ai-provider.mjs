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
  let normalized = address.toLowerCase().split("%")[0];
  const dottedTail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(normalized);
  if (dottedTail) {
    const octets = dottedTail[2].split(".").map(Number);
    if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return false;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${dottedTail[1]}${high}:${low}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return false;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return false;
  const groups = [...left, ...Array(missing).fill("0"), ...right].map((part) => Number.parseInt(part, 16));
  if (groups.length !== 8 || groups.some((group) => !Number.isInteger(group) || group < 0 || group > 0xffff)) return false;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const ipv4 = [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".");
    return isPublicIpv4(ipv4);
  }

  const first = groups[0];
  const second = groups[1];
  if (first < 0x2000 || first > 0x3fff) return false;
  if (first === 0x2001 && [0x0002, 0x0010, 0x0020, 0x0db8].includes(second)) return false;
  if (first === 0x2002) return false;
  return true;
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
  if (!Object.hasOwn(aiProviders, provider)) throw new Error("Escolha um provedor válido.");
  const definition = aiProviders[provider];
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

function requestProviderResponse(url, address, headers, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const request = httpsRequest(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
        ...headers,
      },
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
        reject(new Error("A resposta do provedor excedeu o limite permitido."));
        return;
      }
      let totalBytes = 0;
      const chunks = [];
      response.on("data", (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes > 1_000_000) {
          response.destroy();
          reject(new Error("A resposta do provedor excedeu o limite permitido."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("aborted", () => reject(new Error("A resposta do provedor foi interrompida.")));
      response.on("error", () => reject(new Error("A resposta do provedor não pôde ser lida.")));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    request.setTimeout(18_000, () => {
      const error = new Error("provider_timeout");
      error.code = "ETIMEDOUT";
      request.destroy(error);
    });
    request.on("error", (error) => reject(error));
    request.end(body);
  });
}

function extractAssistantReply(provider, payload) {
  if (provider === "anthropic") {
    return Array.isArray(payload?.content)
      ? payload.content.map((part) => typeof part?.text === "string" ? part.text : "").join("\n").trim()
      : "";
  }
  if (provider === "google") {
    const parts = payload?.candidates?.[0]?.content?.parts;
    return Array.isArray(parts)
      ? parts.map((part) => typeof part?.text === "string" ? part.text : "").join("\n").trim()
      : "";
  }
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  return Array.isArray(content)
    ? content.map((part) => typeof part?.text === "string" ? part.text : "").join("\n").trim()
    : "";
}

export async function createProviderReply({ provider, model, baseUrl, apiKey, systemPrompt, messages }) {
  if (!Object.hasOwn(aiProviders, provider)) throw new Error("Escolha um provedor de IA válido.");
  if (typeof apiKey !== "string" || apiKey.trim().length < 8 || apiKey.length > 2_000) {
    throw new Error("A chave do provedor não está configurada corretamente.");
  }
  if (typeof model !== "string" || !model.trim() || model.length > 200) {
    throw new Error("O modelo de IA não está configurado corretamente.");
  }
  if (typeof systemPrompt !== "string" || systemPrompt.length > 8_000 || !Array.isArray(messages) || messages.length < 1 || messages.length > 12) {
    throw new Error("A conversa excedeu o formato permitido.");
  }
  const normalizedMessages = messages.map((message) => {
    if (!message || !["user", "assistant"].includes(message.role) || typeof message.content !== "string" || !message.content.trim() || message.content.length > 600) {
      throw new Error("Uma mensagem da conversa está inválida.");
    }
    return { role: message.role, content: message.content.trim() };
  });

  let endpoint;
  let payload;
  let headers = {};
  if (provider === "anthropic") {
    endpoint = new URL("https://api.anthropic.com/v1/messages");
    headers = { "x-api-key": apiKey, "anthropic-version": "2023-06-01" };
    payload = { model: model.trim(), max_tokens: 400, system: systemPrompt, messages: normalizedMessages };
  } else if (provider === "google") {
    const googleModel = model.trim().replace(/^models\//, "");
    if (!/^[A-Za-z0-9._:-]{1,200}$/.test(googleModel)) throw new Error("O identificador do modelo Google contém caracteres inválidos.");
    endpoint = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(googleModel)}:generateContent`);
    headers = { "x-goog-api-key": apiKey };
    payload = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: normalizedMessages.map((message) => ({ role: message.role === "assistant" ? "model" : "user", parts: [{ text: message.content }] })),
      generationConfig: { maxOutputTokens: 400, temperature: 0.35 },
    };
  } else {
    const fixedEndpoints = {
      openai: "https://api.openai.com/v1/chat/completions",
      openrouter: "https://openrouter.ai/api/v1/chat/completions",
      deepseek: "https://api.deepseek.com/chat/completions",
      xai: "https://api.x.ai/v1/chat/completions",
      mistral: "https://api.mistral.ai/v1/chat/completions",
      groq: "https://api.groq.com/openai/v1/chat/completions",
    };
    if (provider === "compatible") {
      const base = await validatePublicHttpsUrl(baseUrl);
      base.pathname = `${base.pathname.replace(/\/+$/, "")}/chat/completions`;
      base.search = "";
      base.hash = "";
      endpoint = base;
    } else {
      endpoint = new URL(fixedEndpoints[provider]);
    }
    headers = { Authorization: `Bearer ${apiKey}` };
    payload = {
      model: model.trim(),
      messages: [{ role: "system", content: systemPrompt }, ...normalizedMessages],
      max_tokens: 400,
      temperature: 0.35,
    };
  }

  const resolved = await resolvePublicHttpsUrl(endpoint.toString());
  let response;
  try {
    response = await requestProviderResponse(resolved.url, resolved.address, headers, payload);
  } catch (error) {
    if (error?.code === "ETIMEDOUT") throw new Error("O provedor de IA demorou para responder.");
    if (error?.message === "A resposta do provedor excedeu o limite permitido.") throw error;
    throw new Error("Não foi possível conectar ao provedor de IA.");
  }
  if (response.status === 401 || response.status === 403) throw new Error("O provedor recusou a chave configurada.");
  if (response.status === 429) throw new Error("O provedor limitou as solicitações por enquanto.");
  if (response.status < 200 || response.status >= 300) throw new Error(`O provedor respondeu com erro HTTP ${response.status}.`);

  let responsePayload;
  try {
    responsePayload = JSON.parse(response.body);
  } catch {
    throw new Error("O provedor não retornou uma resposta válida.");
  }
  const reply = extractAssistantReply(provider, responsePayload);
  if (!reply) throw new Error("O provedor retornou uma resposta vazia.");
  return reply.slice(0, 2_000);
}
