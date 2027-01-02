"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";

type BookingPolicy = {
  minimumNoticeMinutes: number;
  maximumAdvanceDays: number;
  cancellationCutoffMinutes: number;
  rescheduleCutoffMinutes: number;
  customerDataRetentionDays: number | null;
  requireManualConfirmation: boolean;
};

const defaults: BookingPolicy = {
  minimumNoticeMinutes: 30,
  maximumAdvanceDays: 60,
  cancellationCutoffMinutes: 0,
  rescheduleCutoffMinutes: 0,
  customerDataRetentionDays: null,
  requireManualConfirmation: false,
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
  if (!response.ok || !payload) {
    throw new Error(payload?.error ?? "Não foi possível carregar as regras de agendamento.");
  }
  return payload;
}

function rangeError(policy: BookingPolicy) {
  if (!Number.isInteger(policy.minimumNoticeMinutes) || policy.minimumNoticeMinutes < 30 || policy.minimumNoticeMinutes > 10080) {
    return "A antecedência mínima precisa ficar entre 30 minutos e 7 dias.";
  }
  if (!Number.isInteger(policy.maximumAdvanceDays) || policy.maximumAdvanceDays < 1 || policy.maximumAdvanceDays > 60) {
    return "O agendamento futuro precisa ficar entre 1 e 60 dias.";
  }
  for (const value of [policy.cancellationCutoffMinutes, policy.rescheduleCutoffMinutes]) {
    if (!Number.isInteger(value) || value < 0 || value > 10080) {
      return "Os prazos de cancelamento e remarcação precisam ficar entre 0 e 7 dias.";
    }
  }
  if (policy.customerDataRetentionDays !== null
    && (!Number.isInteger(policy.customerDataRetentionDays)
      || policy.customerDataRetentionDays < 1
      || policy.customerDataRetentionDays > 3650)) {
    return "A retenção precisa ficar entre 1 e 3650 dias ou permanecer desativada.";
  }
  return "";
}

export default function TeamBookingPolicyPanel({ user }: { user: User }) {
  const [policy, setPolicy] = useState(defaults);
  const [savedRetentionDays, setSavedRetentionDays] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let mounted = true;
    setBusy(true);
    setError("");
    void requestTeam<{ policy?: BookingPolicy }>(user, "/api/team/booking-policy")
      .then((payload) => {
        if (!mounted || !payload.policy) return;
        const nextPolicy = {
          ...defaults,
          ...payload.policy,
          customerDataRetentionDays: payload.policy.customerDataRetentionDays ?? null,
        };
        setPolicy(nextPolicy);
        setSavedRetentionDays(nextPolicy.customerDataRetentionDays);
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar as regras.");
      })
      .finally(() => {
        if (mounted) setBusy(false);
      });
    return () => {
      mounted = false;
    };
  }, [user]);

  function updateField(field: keyof BookingPolicy, value: string) {
    setPolicy((current) => ({ ...current, [field]: value === "" ? 0 : Number(value) }));
  }

  async function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const validationError = rangeError(policy);
    if (validationError) {
      setError(validationError);
      return;
    }
    const retentionMayDeleteNow = policy.customerDataRetentionDays !== null
      && (savedRetentionDays === null || policy.customerDataRetentionDays < savedRetentionDays);
    if (retentionMayDeleteNow && !window.confirm(
      `A próxima limpeza pode apagar agendamentos encerrados há mais de ${policy.customerDataRetentionDays} dias, inclusive nome, telefone e links de gestão. Ativar esse prazo agora?`,
    )) return;

    setSaving(true);
    try {
      const payload = await requestTeam<{ policy: BookingPolicy }>(user, "/api/team/booking-policy", {
        method: "POST",
        body: JSON.stringify(policy),
      });
      setPolicy(payload.policy);
      setSavedRetentionDays(payload.policy.customerDataRetentionDays ?? null);
      setNotice(`${payload.policy.requireManualConfirmation
        ? "Novos pedidos aguardam confirmação da equipe."
        : "Novos pedidos são confirmados automaticamente."} ${payload.policy.customerDataRetentionDays === null
        ? "Retenção automática desativada."
        : `Retenção de ${payload.policy.customerDataRetentionDays} dias ativa.`}`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar as regras.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="team-card team-booking-policy-card" aria-labelledby="team-booking-policy-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">REGRAS DA AGENDA</span>
          <h2 id="team-booking-policy-title">Prazos de agendamento</h2>
        </div>
      </div>
      {error && <p className="team-message team-message-error" role="alert">{error}</p>}
      {notice && <p className="team-message team-message-success" role="status">{notice}</p>}
      <form className="team-booking-policy-form" onSubmit={(event) => void savePolicy(event)} aria-busy={busy || saving}>
        <label className="team-service-field">
          Antecedência mínima
          <span className="team-policy-input-wrap">
            <input
              type="number"
              min={30}
              max={10080}
              step={15}
              required
              value={policy.minimumNoticeMinutes}
              onChange={(event) => updateField("minimumNoticeMinutes", event.target.value)}
              disabled={busy || saving}
            />
            <small>minutos</small>
          </span>
        </label>
        <label className="team-service-field">
          Agendar até
          <span className="team-policy-input-wrap">
            <input
              type="number"
              min={1}
              max={60}
              step={1}
              required
              value={policy.maximumAdvanceDays}
              onChange={(event) => updateField("maximumAdvanceDays", event.target.value)}
              disabled={busy || saving}
            />
            <small>dias no futuro</small>
          </span>
        </label>
        <label className="team-service-field">
          Prazo para cancelar
          <span className="team-policy-input-wrap">
            <input
              type="number"
              min={0}
              max={10080}
              step={15}
              required
              value={policy.cancellationCutoffMinutes}
              onChange={(event) => updateField("cancellationCutoffMinutes", event.target.value)}
              disabled={busy || saving}
            />
            <small>minutos antes do horário</small>
          </span>
        </label>
        <label className="team-service-field">
          Prazo para remarcar
          <span className="team-policy-input-wrap">
            <input
              type="number"
              min={0}
              max={10080}
              step={15}
              required
              value={policy.rescheduleCutoffMinutes}
              onChange={(event) => updateField("rescheduleCutoffMinutes", event.target.value)}
              disabled={busy || saving}
            />
            <small>minutos antes do horário</small>
          </span>
        </label>
        <label className="team-service-field team-policy-retention-field">
          Apagar dados após
          <span className="team-policy-input-wrap">
            <input
              type="number"
              min={1}
              max={3650}
              step={1}
              value={policy.customerDataRetentionDays ?? ""}
              onChange={(event) => setPolicy((current) => ({
                ...current,
                customerDataRetentionDays: event.target.value === "" ? null : Number(event.target.value),
              }))}
              disabled={busy || saving}
              placeholder="Desativada"
            />
            <small>dias após o fim do horário</small>
          </span>
        </label>
        <label className="team-policy-manual-field">
          <input
            type="checkbox"
            checked={policy.requireManualConfirmation}
            onChange={(event) => setPolicy((current) => ({
              ...current,
              requireManualConfirmation: event.target.checked,
            }))}
            disabled={busy || saving}
          />
          <span>
            <strong>Confirmar novos pedidos manualmente</strong>
            <small>O pedido ocupa o horário até a equipe confirmar ou cancelar.</small>
          </span>
        </label>
        <button className="button button-dark team-booking-policy-save" type="submit" disabled={busy || saving}>
          {busy ? "Carregando…" : saving ? "Salvando…" : "Salvar regras"}<span aria-hidden="true">↗</span>
        </button>
      </form>
      <p className="team-customer-note">Os prazos se aplicam aos novos horários e ao link privado do cliente. Use 0 para permitir cancelamento ou remarcação até o horário começar. Com confirmação manual, novos pedidos ficam aguardando na agenda e só geram a confirmação após a aprovação. A retenção fica desativada quando o campo está vazio; se ativada, a API apaga reservas encerradas e seus dados a cada hora.</p>
    </section>
  );
}
