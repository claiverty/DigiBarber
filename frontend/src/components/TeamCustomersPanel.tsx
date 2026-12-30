"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";

type Customer = {
  phone: string;
  name: string;
  appointmentCount: number;
  lastBookingAt: string | null;
  nextBookingAt: string | null;
};
type CustomerAppointment = {
  id: string;
  serviceName: string;
  barberName: string;
  startsAt: string;
  endsAt: string;
  status: "confirmed" | "cancelled";
};

const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");

function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

async function requestTeam<T>(user: User, path: string, signal?: AbortSignal): Promise<T> {
  if (!apiBase) throw new Error("A API da equipe não está configurada neste endereço.");
  const token = await user.getIdToken();
  const response = await fetch(`${apiBase}${path}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    credentials: "omit",
    mode: "cors",
    redirect: "error",
    cache: "no-store",
    signal,
  });
  const payload = await response.json().catch(() => null) as ({ error?: string } & T) | null;
  if (!response.ok || !payload) {
    throw new Error(payload?.error ?? "Não foi possível conectar ao painel da equipe.");
  }
  return payload;
}

export default function TeamCustomersPanel({ user }: { user: User }) {
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedPhone, setSelectedPhone] = useState("");
  const [appointments, setAppointments] = useState<CustomerAppointment[]>([]);
  const [customersBusy, setCustomersBusy] = useState(true);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [customersError, setCustomersError] = useState("");
  const [historyError, setHistoryError] = useState("");

  useEffect(() => {
    let controller: AbortController | null = null;
    const timer = window.setTimeout(() => {
      controller = new AbortController();
      setCustomersBusy(true);
      setCustomersError("");
      const params = new URLSearchParams({ search });
      void requestTeam<{ customers?: Customer[] }>(
        user,
        `/api/team/customers?${params}`,
        controller.signal,
      )
        .then((payload) => {
          if (controller?.signal.aborted) return;
          const nextCustomers = Array.isArray(payload.customers) ? payload.customers : [];
          setCustomers(nextCustomers);
          setSelectedPhone((current) =>
            current && nextCustomers.some((customer) => customer.phone === current)
              ? current
              : nextCustomers[0]?.phone ?? "",
          );
        })
        .catch((error: unknown) => {
          if (!controller?.signal.aborted) {
            setCustomers([]);
            setSelectedPhone("");
            setCustomersError(error instanceof Error ? error.message : "Não foi possível carregar os clientes.");
          }
        })
        .finally(() => {
          if (!controller?.signal.aborted) setCustomersBusy(false);
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [search, user]);

  useEffect(() => {
    if (!selectedPhone) {
      setAppointments([]);
      setHistoryBusy(false);
      setHistoryError("");
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({ phone: selectedPhone });
    setHistoryBusy(true);
    setHistoryError("");
    void requestTeam<{ appointments?: CustomerAppointment[] }>(
      user,
      `/api/team/customers/history?${params}`,
      controller.signal,
    )
      .then((payload) => {
        if (!controller.signal.aborted) {
          setAppointments(Array.isArray(payload.appointments) ? payload.appointments : []);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setAppointments([]);
          setHistoryError(error instanceof Error ? error.message : "Não foi possível carregar o histórico.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryBusy(false);
      });

    return () => controller.abort();
  }, [selectedPhone, user]);

  const selectedCustomer = customers.find((customer) => customer.phone === selectedPhone) ?? null;

  return (
    <section className="team-card team-customers-card" aria-labelledby="team-customers-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">RELACIONAMENTO</span>
          <h2 id="team-customers-title">Clientes e histórico</h2>
        </div>
        <span className="team-count">{customersBusy ? "Buscando…" : `${customers.length} clientes`}</span>
      </div>
      <label className="team-customer-search">
        Buscar por nome ou telefone
        <input
          type="search"
          maxLength={80}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Digite um nome ou número"
        />
      </label>
      {customersError && <p className="team-message team-message-error" role="alert">{customersError}</p>}
      <div className="team-customers-layout">
        <div className="team-customer-list" aria-label="Clientes encontrados" aria-busy={customersBusy}>
          {customersBusy && <p className="team-empty">Carregando clientes…</p>}
          {!customersBusy && customers.length === 0 && !customersError && (
            <p className="team-empty">Nenhum cliente encontrado.</p>
          )}
          {!customersBusy && customers.map((customer) => (
            <button
              className={`team-customer-option ${customer.phone === selectedPhone ? "is-selected" : ""}`}
              type="button"
              key={customer.phone}
              aria-pressed={customer.phone === selectedPhone}
              onClick={() => setSelectedPhone(customer.phone)}
            >
              <strong>{customer.name}</strong>
              <span>{customer.phone}</span>
              <small>{customer.appointmentCount} {customer.appointmentCount === 1 ? "agendamento" : "agendamentos"}</small>
            </button>
          ))}
        </div>

        <div className="team-customer-history" aria-live="polite" aria-busy={historyBusy}>
          {!selectedCustomer ? (
            <div className="team-empty"><span aria-hidden="true">✳</span><p>Selecione um cliente para ver os horários.</p></div>
          ) : (
            <>
              <div className="team-customer-profile">
                <div>
                  <span className="eyebrow">CLIENTE</span>
                  <h3>{selectedCustomer.name}</h3>
                  <a href={`tel:${selectedCustomer.phone}`}>{selectedCustomer.phone}</a>
                </div>
                <div className="team-customer-summary">
                  {selectedCustomer.lastBookingAt && <span><small>Último agendamento</small>{formatBookingDate(selectedCustomer.lastBookingAt)}</span>}
                  {selectedCustomer.nextBookingAt && <span><small>Próximo horário</small>{formatBookingDate(selectedCustomer.nextBookingAt)}</span>}
                </div>
              </div>
              <h3 className="team-customer-history-heading">Histórico de horários</h3>
              {historyError && <p className="team-message team-message-error" role="alert">{historyError}</p>}
              {historyBusy && <p className="team-empty">Carregando histórico…</p>}
              {!historyBusy && appointments.length === 0 && !historyError && (
                <p className="team-empty">Este cliente ainda não tem horários registrados.</p>
              )}
              {!historyBusy && appointments.length > 0 && (
                <div className="team-customer-appointments">
                  {appointments.map((appointment) => (
                    <article className="team-customer-appointment" key={appointment.id}>
                      <div>
                        <strong>{appointment.serviceName} · {appointment.barberName}</strong>
                        <span>{formatBookingDate(appointment.startsAt)}</span>
                      </div>
                      <span className={`team-status ${appointment.status}`}>
                        {appointment.status === "confirmed" ? "Confirmado" : "Cancelado"}
                      </span>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <p className="team-customer-note">O histórico mostra apenas os agendamentos visíveis para o seu perfil.</p>
    </section>
  );
}
