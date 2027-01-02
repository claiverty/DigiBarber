"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";

type TeamSession = { email: string; role: "owner" | "manager" | "barber"; barberId: string | null; isDemo: boolean };
type CatalogService = { id: string; name: string; duration_minutes: number; price_cents: number };
type CatalogBarber = { id: string; name: string; serviceIds: string[] };
type CatalogPayload = { services: CatalogService[]; barbers: CatalogBarber[] };
type CreatedBooking = {
  id: string;
  serviceName: string;
  barberName: string;
  startsAt: string;
  managementToken: string;
};

const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");
const timeZone = "America/Sao_Paulo";

function todayInSaoPaulo() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function dateAfter(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 15));
  return date.toISOString().slice(0, 10);
}

function formatAppointmentDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    weekday: "long",
    day: "2-digit",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatPrice(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value / 100);
}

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
    throw new Error(payload?.error ?? "Não foi possível conectar ao painel da equipe.");
  }
  return payload;
}

function createManagementToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export default function TeamBookingForm({
  user,
  session,
  onClose,
  onCreated,
}: {
  user: User;
  session: TeamSession;
  onClose: () => void;
  onCreated: (date: string) => void;
}) {
  const [catalog, setCatalog] = useState<CatalogPayload>({ services: [], barbers: [] });
  const [catalogBusy, setCatalogBusy] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [barberId, setBarberId] = useState("");
  const [bookingDate, setBookingDate] = useState("");
  const [time, setTime] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [slots, setSlots] = useState<string[]>([]);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [createdBooking, setCreatedBooking] = useState<CreatedBooking | null>(null);
  const [copied, setCopied] = useState(false);
  const submissionRef = useRef<{ fingerprint: string; idempotencyKey: string; managementToken: string } | null>(null);

  const availableBarbers = useMemo(
    () => catalog.barbers.filter((barber) =>
      barber.serviceIds.includes(serviceId)
      && (session.role !== "barber" || barber.id === session.barberId)),
    [catalog.barbers, serviceId, session.barberId, session.role],
  );
  const selectedService = catalog.services.find((service) => service.id === serviceId);
  const minimumDate = todayInSaoPaulo();
  const maximumDate = dateAfter(minimumDate, 60);

  useEffect(() => {
    if (availableBarbers.some((barber) => barber.id === barberId)) return;
    setBarberId(availableBarbers[0]?.id ?? "");
  }, [availableBarbers, barberId]);

  useEffect(() => {
    let mounted = true;
    setCatalogBusy(true);
    setCatalogError("");
    setBookingDate(todayInSaoPaulo());
    void requestTeam<CatalogPayload>(user, "/api/demo/catalog")
      .then((payload) => {
        if (!mounted) return;
        setCatalog({
          services: Array.isArray(payload.services) ? payload.services : [],
          barbers: Array.isArray(payload.barbers) ? payload.barbers.map((barber) => ({
            ...barber,
            serviceIds: Array.isArray(barber.serviceIds) ? barber.serviceIds : [],
          })) : [],
        });
        setServiceId(payload.services?.[0]?.id ?? "");
        const barbers = Array.isArray(payload.barbers) ? payload.barbers : [];
        setBarberId((session.role === "barber"
          ? barbers.find((barber) => barber.id === session.barberId)?.id
          : barbers[0]?.id) ?? "");
      })
      .catch((loadError: unknown) => {
        if (mounted) setCatalogError(loadError instanceof Error ? loadError.message : "Não foi possível carregar os serviços.");
      })
      .finally(() => {
        if (mounted) setCatalogBusy(false);
      });
    return () => {
      mounted = false;
    };
  }, [session.barberId, session.role, user]);

  useEffect(() => {
    if (!serviceId || !barberId || !bookingDate) {
      setSlots([]);
      setTime("");
      return;
    }
    const controller = new AbortController();
    setAvailabilityBusy(true);
    setAvailabilityError("");
    setSlots([]);
    setTime("");
    const params = new URLSearchParams({ date: bookingDate, serviceId, barberId });
    void requestTeam<{ slots?: string[] }>(user, `/api/demo/availability?${params}`, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const available = Array.isArray(payload.slots) ? payload.slots.filter((slot) => /^\d{2}:\d{2}$/.test(slot)) : [];
        setSlots(available);
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) {
          setAvailabilityError(loadError instanceof Error ? loadError.message : "Não foi possível carregar os horários.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setAvailabilityBusy(false);
      });
    return () => controller.abort();
  }, [barberId, bookingDate, serviceId, user]);

  function updateBookingField(update: () => void) {
    submissionRef.current = null;
    setCreatedBooking(null);
    setCopied(false);
    setError("");
    update();
  }

  async function createBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!serviceId || !barberId || !bookingDate || !time) return;
    setSubmitting(true);
    setError("");
    setCreatedBooking(null);
    const phone = customerPhone.replace(/\D/g, "");
    const fingerprint = JSON.stringify([serviceId, barberId, bookingDate, time, customerName.trim(), phone, whatsappConsent]);
    let requestKeys = submissionRef.current;
    if (!requestKeys || requestKeys.fingerprint !== fingerprint) {
      requestKeys = {
        fingerprint,
        idempotencyKey: crypto.randomUUID(),
        managementToken: createManagementToken(),
      };
      submissionRef.current = requestKeys;
    }

    try {
      const payload = await requestTeam<{ booking: CreatedBooking }>(user, "/api/team/bookings/create", {
        method: "POST",
        body: JSON.stringify({
          serviceId,
          barberId,
          date: bookingDate,
          time,
          name: customerName,
          phone,
          whatsappConsent,
          idempotencyKey: requestKeys.idempotencyKey,
          managementToken: requestKeys.managementToken,
        }),
      });
      setCreatedBooking(payload.booking);
      onCreated(bookingDate);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Não foi possível criar o agendamento.");
    } finally {
      setSubmitting(false);
    }
  }

  async function copyManagementToken() {
    if (!createdBooking) return;
    try {
      await navigator.clipboard.writeText(createdBooking.managementToken);
      setCopied(true);
    } catch {
      setError("Não foi possível copiar. Selecione o código e copie manualmente.");
    }
  }

  return (
    <section className="team-card team-create-booking" aria-labelledby="team-create-booking-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">RESERVA MANUAL</span>
          <h2 id="team-create-booking-title">Novo agendamento</h2>
        </div>
        <button className="team-create-booking-close" type="button" onClick={onClose}>Fechar</button>
      </div>

      {catalogBusy && <p className="team-empty">Carregando serviços e equipe…</p>}
      {catalogError && <p className="team-message team-message-error" role="alert">{catalogError}</p>}
      {!catalogBusy && !catalogError && catalog.services.length === 0 && (
        <p className="team-empty">Nenhum serviço ativo está disponível.</p>
      )}
      {!catalogBusy && !catalogError && catalog.services.length > 0 && availableBarbers.length === 0 && (
        <p className="team-empty">Nenhum profissional ativo atende esse serviço{session.role === "barber" ? " com sua conta" : ""}.</p>
      )}

      {!catalogBusy && !catalogError && catalog.services.length > 0 && availableBarbers.length > 0 && !createdBooking && (
        <form className="team-create-booking-form" onSubmit={createBooking}>
          <label>
            Serviço
            <select value={serviceId} onChange={(event) => updateBookingField(() => setServiceId(event.target.value))} required>
              {catalog.services.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.duration_minutes} min · {formatPrice(service.price_cents)}</option>)}
            </select>
          </label>
          <label>
            Profissional
            <select value={barberId} onChange={(event) => updateBookingField(() => setBarberId(event.target.value))} required>
              {availableBarbers.map((barber) => <option key={barber.id} value={barber.id}>{barber.name}</option>)}
            </select>
          </label>
          <label>
            Data
            <input type="date" min={minimumDate} max={maximumDate} value={bookingDate} onChange={(event) => updateBookingField(() => setBookingDate(event.target.value))} required />
          </label>
          <label>
            Horário disponível
            <select value={time} onChange={(event) => updateBookingField(() => setTime(event.target.value))} disabled={availabilityBusy || slots.length === 0} required>
              <option value="">{availabilityBusy ? "Consultando…" : slots.length ? "Escolha um horário" : "Sem horários livres"}</option>
              {slots.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
            </select>
          </label>
          <label>
            Nome do cliente
            <input type="text" autoComplete="name" maxLength={80} value={customerName} onChange={(event) => updateBookingField(() => setCustomerName(event.target.value))} required />
          </label>
          <label>
            Telefone
            <input type="tel" autoComplete="tel" inputMode="tel" maxLength={20} value={customerPhone} onChange={(event) => updateBookingField(() => setCustomerPhone(event.target.value))} placeholder="(61) 99999-9999" required />
          </label>
          {session.isDemo && <label className="team-create-booking-consent">
            <input type="checkbox" checked={whatsappConsent} onChange={(event) => updateBookingField(() => setWhatsappConsent(event.target.checked))} />
            O cliente autorizou confirmações e lembretes da reserva pelo WhatsApp (opcional).
          </label>}
          {availabilityError && <p className="team-message team-message-error" role="alert">{availabilityError}</p>}
          {error && <p className="team-message team-message-error" role="alert">{error}</p>}
          <button className="button button-dark team-create-booking-submit" type="submit" disabled={submitting || catalogBusy || availabilityBusy || !time}>
            {submitting ? "Salvando horário…" : selectedService ? `Criar reserva · ${selectedService.name}` : "Criar reserva"}
            <span aria-hidden="true">↗</span>
          </button>
          <p className="team-create-booking-note">O backend confere a disponibilidade na hora de salvar e recusa conflitos.{session.isDemo ? " A escolha sobre mensagens pelo WhatsApp fica registrada; só quem autorizou entra na fila de envio." : " A integração de WhatsApp desta barbearia será configurada separadamente."}</p>
        </form>
      )}

      {createdBooking && (
        <div className="team-create-booking-success" role="status">
          <span className="team-status confirmed">Agendamento criado</span>
          <p>{formatAppointmentDate(createdBooking.startsAt)} · {createdBooking.serviceName} com {createdBooking.barberName}.</p>
          <label>
            Código privado para o cliente
            <input type="text" value={createdBooking.managementToken} readOnly onFocus={(event) => event.currentTarget.select()} />
          </label>
          <button className="team-notification-retry" type="button" onClick={() => void copyManagementToken()}>
            {copied ? "Código copiado" : "Copiar código"}
          </button>
          <p className="team-create-booking-note">Compartilhe o código com o cliente para ele consultar, remarcar ou cancelar a reserva.</p>
          <button className="team-create-booking-again" type="button" onClick={() => { setCreatedBooking(null); submissionRef.current = null; }}>
            Criar outro agendamento
          </button>
        </div>
      )}
    </section>
  );
}
