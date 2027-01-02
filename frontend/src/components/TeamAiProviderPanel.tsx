"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";

type ProviderId = "openai" | "anthropic" | "google" | "openrouter" | "deepseek" | "xai" | "mistral" | "groq" | "compatible";
type AiSettings = {
  provider: ProviderId | null;
  model: string | null;
  baseUrl: string | null;
  hasApiKey: boolean;
  updatedAt: string | null;
};
type ConnectionResult = { connected: boolean; modelAvailable: boolean | null; message: string };

const providers: Array<{ id: ProviderId; name: string; hint: string }> = [
  { id: "openai", name: "OpenAI", hint: "GPT e outros modelos da OpenAI" },
  { id: "anthropic", name: "Anthropic · Claude", hint: "Modelos Claude" },
  { id: "google", name: "Google · Gemini", hint: "Modelos Gemini" },
  { id: "openrouter", name: "OpenRouter", hint: "Catálogo com modelos de vários provedores" },
  { id: "deepseek", name: "DeepSeek", hint: "Modelos DeepSeek" },
  { id: "xai", name: "xAI · Grok", hint: "Modelos Grok" },
  { id: "mistral", name: "Mistral", hint: "Modelos Mistral" },
  { id: "groq", name: "Groq", hint: "Modelos servidos pela Groq" },
  { id: "compatible", name: "Outro provedor compatível com OpenAI", hint: "Informe a URL pública da API" },
];

const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");

async function requestTeam<T>(user: User, path: string, init?: RequestInit): Promise<T> {
  if (!apiBase) throw new Error("A API da equipe não está configurada neste endereço.");
  const token = await user.getIdToken();
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      ...getActiveBarbershopHeaders(),
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    credentials: "omit",
    mode: "cors",
    redirect: "error",
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null) as ({ error?: string } & T) | null;
  if (!response.ok || !payload) throw new Error(payload?.error ?? "Não foi possível acessar a configuração de IA.");
  return payload;
}

export default function TeamAiProviderPanel({ user }: { user: User }) {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [provider, setProvider] = useState<ProviderId | "">("");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [connection, setConnection] = useState<ConnectionResult | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    void requestTeam<AiSettings>(user, "/api/team/ai-provider")
      .then((loaded) => {
        if (!mounted) return;
        setSettings(loaded);
        setProvider(loaded.provider ?? "");
        setModel(loaded.model ?? "");
        setBaseUrl(loaded.baseUrl ?? "");
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar a configuração.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [user]);

  const savedKeyMatchesProvider = Boolean(settings?.hasApiKey && settings.provider === provider && !clearApiKey);

  function updateProvider(nextProvider: ProviderId | "") {
    setProvider(nextProvider);
    setApiKey("");
    setClearApiKey(false);
    setConnection(null);
    setError("");
    setNotice("");
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setConnection(null);
    if (!provider) {
      setError("Escolha um provedor de IA.");
      return;
    }
    if (!model.trim()) {
      setError("Informe o identificador exato do modelo.");
      return;
    }

    setSaving(true);
    try {
      const saved = await requestTeam<AiSettings>(user, "/api/team/ai-provider/save", {
        method: "POST",
        body: JSON.stringify({ provider, model, baseUrl, apiKey, clearApiKey }),
      });
      setSettings(saved);
      setProvider(saved.provider ?? "");
      setModel(saved.model ?? "");
      setBaseUrl(saved.baseUrl ?? "");
      setApiKey("");
      setClearApiKey(false);
      setNotice(saved.hasApiKey ? "Configuração salva. A chave fica guardada de forma cifrada no backend." : "Provedor e modelo salvos. Adicione uma chave para testar e usar a conexão.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar a configuração.");
    } finally {
      setSaving(false);
    }
  }

  async function testConnection() {
    setError("");
    setNotice("");
    setConnection(null);
    if (!provider) {
      setError("Escolha um provedor antes de testar.");
      return;
    }
    setTesting(true);
    try {
      const result = await requestTeam<ConnectionResult>(user, "/api/team/ai-provider/test", {
        method: "POST",
        body: JSON.stringify({ provider, model, baseUrl, apiKey }),
      });
      setConnection(result);
    } catch (testError) {
      setError(testError instanceof Error ? testError.message : "Não foi possível testar a conexão.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <section className="team-card team-ai-provider-card" aria-labelledby="team-ai-provider-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">CONFIGURAÇÃO DA BARBEARIA</span>
          <h2 id="team-ai-provider-title">Provedor de IA</h2>
        </div>
        <span className={`team-ai-provider-badge ${savedKeyMatchesProvider ? "is-configured" : ""}`}>
          {loading ? "Carregando" : savedKeyMatchesProvider ? "Chave configurada" : "Configuração própria"}
        </span>
      </div>

      <p className="team-ai-provider-intro">
        Escolha a empresa e o modelo usados pela sua barbearia. A chave é enviada somente ao backend e fica cifrada no banco.
      </p>

      <form className="team-ai-provider-form" onSubmit={(event) => void saveSettings(event)}>
        <label>
          Provedor
          <select value={provider} onChange={(event) => updateProvider(event.target.value as ProviderId | "")} disabled={loading} required>
            <option value="">Escolha o provedor</option>
            {providers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {provider && <small>{providers.find((item) => item.id === provider)?.hint}</small>}
        </label>

        {provider === "compatible" && (
          <label className="team-ai-provider-wide">
            URL base da API
            <input
              type="url"
              value={baseUrl}
              onChange={(event) => { setBaseUrl(event.target.value); setConnection(null); }}
              placeholder="https://api.exemplo.com/v1"
              autoComplete="url"
              maxLength={500}
              required
            />
            <small>Use um endpoint HTTPS público compatível com a rota /models da API OpenAI.</small>
          </label>
        )}

        <label>
          Modelo
          <input
            value={model}
            onChange={(event) => { setModel(event.target.value); setConnection(null); }}
            placeholder={provider === "google" ? "gemini-2.5-flash" : provider === "anthropic" ? "claude-sonnet-4-5" : "Informe o ID do modelo"}
            maxLength={200}
            autoComplete="off"
            required
          />
          <small>Digite o ID que aparece no painel do provedor. O modelo não é escolhido globalmente.</small>
        </label>

        <label className="team-ai-provider-wide">
          Chave de API
          <input
            type="password"
            value={apiKey}
            onChange={(event) => { setApiKey(event.target.value); setClearApiKey(false); setConnection(null); }}
            placeholder={savedKeyMatchesProvider ? "Chave já salva · deixe em branco para manter" : "Cole a chave de API da barbearia"}
            autoComplete="new-password"
            maxLength={2_000}
            spellCheck={false}
          />
          {savedKeyMatchesProvider && (
            <small className="team-ai-provider-key-actions">
              A chave salva nunca é exibida. <button type="button" onClick={() => { setClearApiKey(true); setConnection(null); }}>Remover chave salva</button>
            </small>
          )}
        </label>

        {error && <p className="team-message team-message-error team-ai-provider-wide" role="alert">{error}</p>}
        {notice && <p className="team-message team-message-success team-ai-provider-wide" role="status">{notice}</p>}
        {connection && (
          <p className={`team-ai-provider-result ${connection.connected ? "is-success" : "is-error"}`} role="status">
            {connection.message}
          </p>
        )}

        <div className="team-ai-provider-actions team-ai-provider-wide">
          <button className="button button-dark" type="submit" disabled={loading || saving || testing}>
            {saving ? "Salvando…" : "Salvar configuração"}
          </button>
          <button className="team-ai-provider-test" type="button" onClick={() => void testConnection()} disabled={loading || saving || testing}>
            {testing ? "Consultando o provedor…" : "Testar conexão"}
          </button>
        </div>
      </form>

      <p className="team-hint team-ai-provider-hint">
        O teste consulta apenas a lista de modelos. Com uma chave salva, o simulador usa este provedor para responder dúvidas que as regras locais não reconhecem; ele não grava reservas nem envia WhatsApp.
      </p>
    </section>
  );
}
