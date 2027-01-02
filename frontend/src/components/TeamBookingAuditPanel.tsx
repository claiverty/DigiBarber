"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";

type AuditEvent = {
  id: string;
  bookingId: string | null;
  action: "created" | "updated" | "cancelled" | "confirmed" | "customer_data_deleted";
  actorEmail: string;
  previousStartsAt: string | null;
  startsAt: string | null;
  occurredAt: string;
};

const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

async function requestTeam<T>(user: User, path: string, signal: AbortSignal): Promise<T> {
  if (!apiBase) throw new Error("A API da equipe não está configurada neste endereço.");
  const token = await user.getIdToken();
  const response = await fetch(`${apiBase}${path}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...getActiveBarbershopHeaders() },
    credentials: "omit",
    mode: "cors",
    redirect: "error",
    cache: "no-store",
    signal,
  });
  const payload = await response.json().catch(() => null) as ({ error?: string } & T) | null;
  if (!response.ok || !payload) {
    throw new Error(payload?.error ?? "Não foi possível carregar o histórico de alterações.");
  }
  return payload;
}

function describeEvent(event: AuditEvent) {
  if (event.action === "customer_data_deleted") {
    return "Dados de um cliente e seus agendamentos foram removidos.";
  }
  if (event.action === "created") {
    return `Reserva criada para ${event.startsAt ? formatTimestamp(event.startsAt) : "horário indisponível"}.`;
  }
  if (event.action === "cancelled") {
    return `Reserva cancelada${event.previousStartsAt ? ` · horário anterior ${formatTimestamp(event.previousStartsAt)}` : ""}.`;
  }
  if (event.action === "confirmed") {
    return `Pedido de horário confirmado${event.startsAt ? ` · ${formatTimestamp(event.startsAt)}` : ""}.`;
  }
  if (event.previousStartsAt && event.startsAt && event.previousStartsAt !== event.startsAt) {
    return `Horário alterado: ${formatTimestamp(event.previousStartsAt)} → ${formatTimestamp(event.startsAt)}.`;
  }
  return "Dados da reserva atualizados; horário mantido.";
}

export default function TeamBookingAuditPanel({
  user,
  refreshRevision,
}: {
  user: User;
  refreshRevision: number;
}) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError("");
    void requestTeam<{ events?: AuditEvent[] }>(user, "/api/team/booking-audit", controller.signal)
      .then((payload) => {
        if (!controller.signal.aborted) setEvents(Array.isArray(payload.events) ? payload.events : []);
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) {
          setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar o histórico.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [refreshRevision, user]);

  return (
    <section className="team-card team-booking-audit-card" aria-labelledby="team-booking-audit-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">CONTROLE DA AGENDA</span>
          <h2 id="team-booking-audit-title">Alterações recentes</h2>
        </div>
        <span className="team-count">{busy ? "Carregando…" : "Últimas 30"}</span>
      </div>
      <p className="team-booking-audit-note">Criações, edições e cancelamentos feitos pela equipe. O histórico não guarda nome nem telefone do cliente.</p>
      {error && <p className="team-message team-message-error" role="alert">{error}</p>}
      {busy && <p className="team-empty">Carregando alterações…</p>}
      {!busy && !error && events.length === 0 && <p className="team-empty">Nenhuma alteração registrada ainda.</p>}
      {!busy && events.length > 0 && (
        <ol className="team-booking-audit-list" aria-label="Alterações recentes na agenda">
          {events.map((event) => (
            <li className="team-booking-audit-event" key={event.id}>
              <span className={`team-booking-audit-mark is-${event.action}`} aria-hidden="true" />
              <div className="team-booking-audit-copy">
                <strong>{describeEvent(event)}</strong>
                <span>{event.actorEmail} · {formatTimestamp(event.occurredAt)}</span>
              </div>
              {event.bookingId && <small className="team-booking-audit-reference">{event.bookingId.slice(0, 8).toUpperCase()}</small>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
