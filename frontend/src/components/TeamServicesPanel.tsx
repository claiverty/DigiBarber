"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";

type Service = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  priceCents: number;
  sortOrder: number;
  isActive: boolean;
};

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
  if (!response.ok || !payload) throw new Error(payload?.error ?? "Não foi possível conectar ao painel da equipe.");
  return payload;
}

function moneyFromCents(value: number) {
  return (value / 100).toFixed(2);
}

function displayMoney(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value / 100);
}

export default function TeamServicesPanel({ user }: { user: User }) {
  const [services, setServices] = useState<Service[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [duration, setDuration] = useState("30");
  const [price, setPrice] = useState("0.00");
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let mounted = true;
    setBusy(true);
    setError("");
    void requestTeam<{ services?: Service[] }>(user, "/api/team/services")
      .then((payload) => {
        if (!mounted) return;
        const nextServices = Array.isArray(payload.services) ? payload.services : [];
        setServices(nextServices);
        const first = nextServices[0];
        if (first) {
          setSelectedId(first.id);
          setName(first.name);
          setDescription(first.description ?? "");
          setDuration(String(first.durationMinutes));
          setPrice(moneyFromCents(first.priceCents));
          setIsActive(first.isActive);
        } else {
          setSelectedId("");
        }
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar os serviços.");
      })
      .finally(() => {
        if (mounted) setBusy(false);
      });
    return () => {
      mounted = false;
    };
  }, [user]);

  function startNewService() {
    setSelectedId("");
    setName("");
    setDescription("");
    setDuration("30");
    setPrice("0.00");
    setIsActive(true);
    setError("");
    setNotice("");
  }

  function selectService(service: Service) {
    setSelectedId(service.id);
    setName(service.name);
    setDescription(service.description ?? "");
    setDuration(String(service.durationMinutes));
    setPrice(moneyFromCents(service.priceCents));
    setIsActive(service.isActive);
    setError("");
    setNotice("");
  }

  async function saveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const parsedDuration = Number(duration);
    const parsedPrice = Number(price.replace(",", "."));
    if (!Number.isInteger(parsedDuration) || parsedDuration < 5 || parsedDuration > 480) {
      setError("A duração precisa ficar entre 5 e 480 minutos.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 999999.99) {
      setError("Informe um preço entre R$ 0,00 e R$ 999.999,99.");
      return;
    }

    setSaving(true);
    try {
      const payload = await requestTeam<{ service: Service }>(user, "/api/team/services/save", {
        method: "POST",
        body: JSON.stringify({
          id: selectedId || null,
          name,
          description,
          durationMinutes: parsedDuration,
          priceCents: Math.round(parsedPrice * 100),
          isActive,
        }),
      });
      setServices((current) => {
        const next = current.some((service) => service.id === payload.service.id)
          ? current.map((service) => service.id === payload.service.id ? payload.service : service)
          : [...current, payload.service];
        return next.sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, "pt-BR"));
      });
      setSelectedId(payload.service.id);
      setName(payload.service.name);
      setDescription(payload.service.description ?? "");
      setDuration(String(payload.service.durationMinutes));
      setPrice(moneyFromCents(payload.service.priceCents));
      setIsActive(payload.service.isActive);
      setNotice(payload.service.isActive ? "Serviço salvo no catálogo." : "Serviço desativado e ocultado do agendamento.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar o serviço.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="team-card team-services-card" aria-labelledby="team-services-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">CATÁLOGO DA BARBEARIA</span>
          <h2 id="team-services-title">Serviços</h2>
        </div>
        <button className="team-service-new" type="button" onClick={startNewService}>+ Novo serviço</button>
      </div>
      {error && <p className="team-message team-message-error" role="alert">{error}</p>}
      {notice && <p className="team-message team-message-success" role="status">{notice}</p>}
      <div className="team-services-layout" aria-busy={busy || saving}>
        <div className="team-services-list" aria-label="Serviços cadastrados">
          {busy && <p className="team-empty">Carregando serviços…</p>}
          {!busy && services.length === 0 && <p className="team-empty">Nenhum serviço cadastrado. Crie o primeiro para atualizar o catálogo.</p>}
          {!busy && services.map((service) => (
            <button
              className={`team-service-option ${service.id === selectedId ? "is-selected" : ""}`}
              type="button"
              key={service.id}
              onClick={() => selectService(service)}
              aria-pressed={service.id === selectedId}
            >
              <span className="team-service-option-copy">
                <strong>{service.name}</strong>
                <small>{service.durationMinutes} min · {displayMoney(service.priceCents)}</small>
                {service.description && <span className="team-service-description-preview">{service.description}</span>}
              </span>
              <span className={`team-status ${service.isActive ? "confirmed" : "cancelled"}`}>
                {service.isActive ? "Ativo" : "Inativo"}
              </span>
            </button>
          ))}
        </div>

        <form className="team-service-form" onSubmit={(event) => void saveService(event)}>
          <div className="team-service-form-heading">
            <div>
              <span className="eyebrow">{selectedId ? "EDITAR SERVIÇO" : "NOVO SERVIÇO"}</span>
              <h3>{selectedId ? name || "Serviço" : "Adicionar ao catálogo"}</h3>
            </div>
          </div>
          <label className="team-service-field">
            Nome do serviço
            <input type="text" maxLength={80} minLength={2} required value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Corte tradicional" />
          </label>
          <label className="team-service-field">
            Descrição para clientes
            <textarea maxLength={280} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="O que está incluído neste serviço?" />
          </label>
          <div className="team-service-fields-row">
            <label className="team-service-field">
              Duração (minutos)
              <input type="number" min={5} max={480} step={5} required value={duration} onChange={(event) => setDuration(event.target.value)} />
            </label>
            <label className="team-service-field">
              Preço (R$)
              <input type="number" min={0} max={999999.99} step={0.01} required value={price} onChange={(event) => setPrice(event.target.value)} />
            </label>
          </div>
          <label className="team-service-active-toggle">
            <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
            <span>
              <strong>Disponível para agendamento</strong>
              <small>Desativar oculta o serviço do catálogo sem apagar reservas existentes.</small>
            </span>
          </label>
          <button className="button button-dark team-service-save" type="submit" disabled={busy || saving}>
            {saving ? "Salvando…" : selectedId ? "Salvar alterações" : "Criar serviço"}<span aria-hidden="true">↗</span>
          </button>
        </form>
      </div>
      <p className="team-customer-note">Proprietário e gerência podem editar o catálogo. Serviços inativos continuam no histórico e nas reservas já feitas.</p>
    </section>
  );
}
