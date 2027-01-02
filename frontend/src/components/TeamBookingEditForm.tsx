"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";

type Appointment = {
  id: string;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  barberName: string;
  startsAt: string;
};

type BookingUpdate = { id: string; startsAt: string; endsAt: string };
const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");
const timeZone = "America/Sao_Paulo";

function getDateParts(value: string) {
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (items: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) =>
    items.find((item) => item.type === type)?.value ?? "";
  return {
    date: `${part(date, "year")}-${part(date, "month")}-${part(date, "day")}`,
    time: `${part(time, "hour")}:${part(time, "minute")}`,
  };
}

function todayInSaoPaulo() {
  return getDateParts(new Date().toISOString()).date;
}

function dateAfter(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 15));
  return date.toISOString().slice(0, 10);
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

export default function TeamBookingEditForm({
  user,
  appointment,
  onClose,
  onUpdated,
}: {
  user: User;
  appointment: Appointment;
  onClose: () => void;
  onUpdated: (date: string) => void;
}) {
  const initial = useMemo(() => getDateParts(appointment.startsAt), [appointment.startsAt]);
  const [bookingDate, setBookingDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [customerName, setCustomerName] = useState(appointment.customerName);
  const [customerPhone, setCustomerPhone] = useState(appointment.customerPhone);
  const [slots, setSlots] = useState<string[]>([]);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const minimumDate = todayInSaoPaulo();
  const maximumDate = dateAfter(minimumDate, 60);

  useEffect(() => {
    if (!bookingDate) {
      setSlots([]);
      setAvailabilityBusy(false);
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({ bookingId: appointment.id, date: bookingDate });
    setAvailabilityBusy(true);
    setAvailabilityError("");

    void requestTeam<{ slots?: string[] }>(
      user,
      `/api/team/bookings/availability?${params}`,
      { signal: controller.signal },
    )
      .then((payload) => {
        if (controller.signal.aborted) return;
        const available = Array.isArray(payload.slots)
          ? payload.slots.map((slot) => slot.slice(0, 5)).filter((slot) => /^\d{2}:\d{2}$/.test(slot))
          : [];
        setSlots(available);
        setTime((current) => available.includes(current) ? current : "");
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) {
          setSlots([]);
          setAvailabilityError(loadError instanceof Error ? loadError.message : "Não foi possível carregar os horários.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setAvailabilityBusy(false);
      });

    return () => controller.abort();
  }, [appointment.id, bookingDate, user]);

  async function updateBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!bookingDate || !time) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await requestTeam<{ booking: BookingUpdate }>(user, "/api/team/bookings/update", {
        method: "POST",
        body: JSON.stringify({
          bookingId: appointment.id,
          date: bookingDate,
          time,
          name: customerName,
          phone: customerPhone,
        }),
      });
      onUpdated(getDateParts(result.booking.startsAt).date);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Não foi possível atualizar a reserva.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="team-card team-create-booking" aria-labelledby="team-edit-booking-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">RESERVA DA EQUIPE</span>
          <h2 id="team-edit-booking-title">Editar agendamento</h2>
        </div>
        <button className="team-create-booking-close" type="button" onClick={onClose}>Fechar</button>
      </div>
      <p className="team-booking-edit-summary">
        {appointment.serviceName} · {appointment.barberName}
      </p>
      <form className="team-create-booking-form" onSubmit={updateBooking}>
        <label>
          Nome do cliente
          <input
            type="text"
            autoComplete="name"
            maxLength={80}
            value={customerName}
            onChange={(event) => { setCustomerName(event.target.value); setError(""); }}
            required
          />
        </label>
        <label>
          Telefone
          <input
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            maxLength={20}
            value={customerPhone}
            onChange={(event) => { setCustomerPhone(event.target.value); setError(""); }}
            required
          />
        </label>
        <label>
          Data
          <input
            type="date"
            min={minimumDate}
            max={maximumDate}
            value={bookingDate}
            onChange={(event) => { setBookingDate(event.target.value); setTime(""); setError(""); }}
            required
          />
        </label>
        <label>
          Horário disponível
          <select
            value={time}
            onChange={(event) => { setTime(event.target.value); setError(""); }}
            disabled={availabilityBusy || slots.length === 0}
            required
          >
            <option value="">{availabilityBusy ? "Consultando…" : slots.length ? "Escolha um horário" : "Sem horários livres"}</option>
            {slots.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
          </select>
        </label>
        {availabilityError && <p className="team-message team-message-error" role="alert">{availabilityError}</p>}
        {error && <p className="team-message team-message-error" role="alert">{error}</p>}
        <button
          className="button button-dark team-create-booking-submit"
          type="submit"
          disabled={submitting || availabilityBusy || !time}
        >
          {submitting ? "Salvando alterações…" : "Salvar alterações"}<span aria-hidden="true">↗</span>
        </button>
        <p className="team-create-booking-note">
          O banco valida o expediente, os horários ocupados e os bloqueios antes de salvar.
        </p>
      </form>
    </section>
  );
}
