"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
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
  status: "pending" | "confirmed" | "cancelled";
};

const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");

function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

async function requestTeam<T>(user: User, path: string, signal?: AbortSignal, init?: RequestInit): Promise<T> {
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
    signal,
  });
  const payload = await response.json().catch(() => null) as ({ error?: string } & T) | null;
  if (!response.ok || !payload) {
    throw new Error(payload?.error ?? "Não foi possível conectar ao painel da equipe.");
  }
  return payload;
}

export default function TeamCustomersPanel({
  user,
  canExport = false,
  onDataDeleted,
}: {
  user: User;
  canExport?: boolean;
  onDataDeleted?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedPhone, setSelectedPhone] = useState("");
  const [appointments, setAppointments] = useState<CustomerAppointment[]>([]);
  const [customersBusy, setCustomersBusy] = useState(true);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [customersError, setCustomersError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");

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

  function downloadCustomerSummary() {
    if (!canExport || !selectedCustomer || historyBusy || historyError) return;
    const summary = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      customer: {
        name: selectedCustomer.name,
        phone: selectedCustomer.phone,
        appointmentCount: selectedCustomer.appointmentCount,
        lastBookingAt: selectedCustomer.lastBookingAt,
        nextBookingAt: selectedCustomer.nextBookingAt,
      },
      history: {
        includedCount: appointments.length,
        reportedCount: selectedCustomer.appointmentCount,
        isComplete: appointments.length >= selectedCustomer.appointmentCount,
        maximumIncluded: 100,
      },
      appointments: appointments.map((appointment) => ({
        bookingId: appointment.id,
        service: appointment.serviceName,
        barber: appointment.barberName,
        startsAt: appointment.startsAt,
        endsAt: appointment.endsAt,
        status: appointment.status,
      })),
    };
    const blob = new Blob([JSON.stringify(summary, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `digibarber-resumo-cliente-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function deleteCustomerData() {
    if (!canExport || !selectedCustomer || historyBusy || deleting) return;
    const enteredPhone = window.prompt(
      `Isso apaga permanentemente o nome, telefone e todos os horários deste cliente (${selectedCustomer.appointmentCount} agendamentos), além dos links de gestão. Mensagens já enviadas não podem ser removidas. Digite o telefone completo para confirmar:`,
    );
    if (enteredPhone === null) return;
    if (enteredPhone.replace(/\D/g, "") !== selectedCustomer.phone) {
      setActionError("O telefone digitado não corresponde ao cliente selecionado.");
      return;
    }

    setDeleting(true);
    setActionMessage("");
    setActionError("");
    try {
      const payload = await requestTeam<{ deletedBookings?: number }>(
        user,
        "/api/team/customers/delete",
        undefined,
        { method: "POST", body: JSON.stringify({ phone: selectedCustomer.phone }) },
      );
      const deletedBookings = Number(payload.deletedBookings ?? 0);
      setCustomers((current) => current.filter((customer) => customer.phone !== selectedCustomer.phone));
      setSelectedPhone("");
      setAppointments([]);
      setActionMessage(`Dados removidos; ${deletedBookings} ${deletedBookings === 1 ? "agendamento apagado" : "agendamentos apagados"}.`);
      onDataDeleted?.();
    } catch (deleteError) {
      setActionError(deleteError instanceof Error ? deleteError.message : "Não foi possível remover os dados do cliente.");
    } finally {
      setDeleting(false);
    }
  }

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
      {actionMessage && <p className="team-message team-message-success" role="status">{actionMessage}</p>}
      {actionError && <p className="team-message team-message-error" role="alert">{actionError}</p>}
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
                  {canExport && (
                    <div className="team-customer-actions">
                      <button
                        className="team-customer-export-button"
                        type="button"
                        onClick={downloadCustomerSummary}
                        disabled={historyBusy || Boolean(historyError)}
                      >
                        {historyBusy ? "Preparando dados…" : "Baixar resumo JSON"}
                      </button>
                      <button
                        className="team-customer-delete-button"
                        type="button"
                        onClick={() => void deleteCustomerData()}
                        disabled={customersBusy || historyBusy || deleting}
                      >
                        {deleting ? "Removendo…" : "Excluir dados"}
                      </button>
                    </div>
                  )}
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
              {!historyBusy && !historyError && appointments.length < selectedCustomer.appointmentCount && (
                <p className="team-customer-note">O resumo inclui os 100 horários mais recentes e informa quando o histórico está incompleto.</p>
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
                        {appointment.status === "pending" ? "Aguardando confirmação" : appointment.status === "confirmed" ? "Confirmado" : "Cancelado"}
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
