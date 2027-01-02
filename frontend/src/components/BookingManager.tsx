"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type ManagedBooking = {
  id: string;
  serviceId: string;
  serviceName: string;
  barberId: string;
  barberName: string;
  startsAt: string;
  endsAt: string;
  status: "pending" | "confirmed" | "cancelled";
  whatsappConsent?: boolean;
};

type BookingPayload = {
  booking?: ManagedBooking;
  error?: string;
};

const timeZone = "America/Sao_Paulo";
const managementTokenPattern = /^[0-9a-f]{64}$/;

function extractManagementToken(value: string) {
  const candidate = value.trim();
  if (managementTokenPattern.test(candidate)) return candidate;

  try {
    const url = new URL(candidate);
    const token = new URLSearchParams(url.hash.replace(/^#/, "")).get("manage") ?? "";
    return managementTokenPattern.test(token) ? token : "";
  } catch {
    return "";
  }
}

function getSaoPauloDate(value: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function getSaoPauloDateAfter(days: number) {
  const [year, month, day] = getSaoPauloDate(new Date()).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 15));
  return getSaoPauloDate(date);
}

function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date(value));
}

async function postBookingAction(
  apiBase: string,
  path: string,
  body: Record<string, unknown>,
) {
  const response = await fetch(`${apiBase}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    mode: "cors",
    redirect: "error",
    cache: "no-store",
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null) as BookingPayload | null;

  if (!response.ok || !payload?.booking) {
    throw new Error(payload?.error ?? "Não foi possível acessar a reserva.");
  }

  return payload.booking;
}

export default function BookingManager({ apiUrl, shopSlug, allowWhatsappConsent = false }: { apiUrl?: string; shopSlug?: string; allowWhatsappConsent?: boolean }) {
  const apiBase = apiUrl?.replace(/\/$/, "");
  const shopApiRoot = shopSlug
    ? `/api/barbershops/${encodeURIComponent(shopSlug)}`
    : "/api/demo";
  const [accessInput, setAccessInput] = useState("");
  const [booking, setBooking] = useState<ManagedBooking | null>(null);
  const [lookupPending, setLookupPending] = useState(false);
  const [actionPending, setActionPending] = useState<"cancel" | "reschedule" | "whatsapp-consent" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");
  const [availableTimes, setAvailableTimes] = useState<string[]>([]);
  const [availabilityPending, setAvailabilityPending] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const lookupBooking = useCallback(async (value: string) => {
    const managementToken = extractManagementToken(value);
    if (!apiBase) {
      setError("O gerenciamento está disponível na demonstração local conectada.");
      return;
    }
    if (!managementToken) {
      setError("Cole o link recebido na confirmação ou o código de acesso completo.");
      setBooking(null);
      return;
    }

    setLookupPending(true);
    setError("");
    setNotice("");
    setAvailabilityError("");
    setConfirmingCancel(false);
    try {
      const result = await postBookingAction(apiBase, `${shopApiRoot}/bookings/lookup`, {
        managementToken,
      });
      setAccessInput(managementToken);
      setBooking(result);
      setRescheduleDate(getSaoPauloDate(new Date(result.startsAt)));
      setRescheduleTime("");
    } catch (requestError) {
      setBooking(null);
      setError(requestError instanceof Error ? requestError.message : "Não foi possível consultar a reserva.");
    } finally {
      setLookupPending(false);
    }
  }, [apiBase, shopApiRoot]);

  useEffect(() => {
    const tokenFromLink = extractManagementToken(window.location.href);
    if (!tokenFromLink) return;
    setAccessInput(tokenFromLink);
    void lookupBooking(tokenFromLink);
  }, [lookupBooking]);

  useEffect(() => {
    if (!apiBase || !booking || booking.status !== "confirmed" || !rescheduleDate) {
      setAvailableTimes([]);
      setAvailabilityPending(false);
      setAvailabilityError("");
      return;
    }

    const controller = new AbortController();
    const query = new URLSearchParams({
      date: rescheduleDate,
      serviceId: booking.serviceId,
      barberId: booking.barberId,
    });
    setAvailabilityPending(true);
    setAvailabilityError("");

    async function loadAvailability() {
      try {
        const response = await fetch(`${apiBase}${shopApiRoot}/availability?${query}`, {
          cache: "no-store",
          credentials: "omit",
          mode: "cors",
          redirect: "error",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("availability_unavailable");
        const payload = await response.json() as { slots?: string[] };
        const slots = Array.isArray(payload.slots)
          ? payload.slots.filter((slot) => /^\d{2}:\d{2}$/.test(slot))
          : [];
        setAvailableTimes(slots);
        setRescheduleTime((current) => slots.includes(current) ? current : "");
      } catch {
        if (!controller.signal.aborted) {
          setAvailableTimes([]);
          setAvailabilityError("Não foi possível carregar os horários para essa data.");
        }
      } finally {
        if (!controller.signal.aborted) setAvailabilityPending(false);
      }
    }

    void loadAvailability();
    return () => controller.abort();
  }, [apiBase, booking?.barberId, booking?.serviceId, booking?.startsAt, booking?.status, rescheduleDate, shopApiRoot]);

  async function submitLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await lookupBooking(accessInput);
  }

  async function cancelBooking() {
    const managementToken = extractManagementToken(accessInput);
    if (!apiBase || !managementToken) return;
    setActionPending("cancel");
    setError("");
    setNotice("");
    try {
      const result = await postBookingAction(apiBase, `${shopApiRoot}/bookings/cancel`, {
        managementToken,
      });
      setBooking(result);
      setNotice("Reserva cancelada. O horário voltou para a agenda.");
      setConfirmingCancel(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não foi possível cancelar a reserva.");
    } finally {
      setActionPending(null);
    }
  }

  async function rescheduleBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const managementToken = extractManagementToken(accessInput);
    if (!apiBase || !managementToken || !rescheduleDate || !rescheduleTime) return;
    setActionPending("reschedule");
    setError("");
    setNotice("");
    try {
      const result = await postBookingAction(apiBase, `${shopApiRoot}/bookings/reschedule`, {
        managementToken,
        date: rescheduleDate,
        time: rescheduleTime,
      });
      setBooking(result);
      setRescheduleDate(getSaoPauloDate(new Date(result.startsAt)));
      setRescheduleTime("");
      setNotice("Reserva remarcada para o novo horário.");
      setConfirmingCancel(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não foi possível remarcar a reserva.");
    } finally {
      setActionPending(null);
    }
  }

  async function updateWhatsappConsent(whatsappConsent: boolean) {
    const managementToken = extractManagementToken(accessInput);
    if (!apiBase || !managementToken) return;
    setActionPending("whatsapp-consent");
    setError("");
    setNotice("");
    try {
      const result = await postBookingAction(apiBase, `${shopApiRoot}/bookings/whatsapp-consent`, {
        managementToken,
        whatsappConsent,
      });
      setBooking(result);
      setNotice(whatsappConsent
        ? result.status === "pending"
          ? "Autorização registrada. As mensagens só poderão entrar na fila depois que a equipe confirmar o pedido."
          : "Autorização registrada para as notificações futuras desta reserva."
        : "Autorização retirada. Notificações ainda não enviadas serão canceladas; uma mensagem já enviada não pode ser recolhida.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não foi possível atualizar o aceite de WhatsApp.");
    } finally {
      setActionPending(null);
    }
  }

  const canReschedule = Boolean(
    booking
    && booking.status === "confirmed"
    && new Date(booking.startsAt).getTime() > Date.now(),
  );
  const canCancel = Boolean(
    booking
    && (booking.status === "pending" || booking.status === "confirmed")
    && new Date(booking.startsAt).getTime() > Date.now(),
  );

  return (
    <section className="booking-management container" aria-labelledby="booking-management-title">
      <div className="booking-management-copy">
        <span className="eyebrow">JÁ TEM HORÁRIO MARCADO?</span>
        <h2 id="booking-management-title">Consulte ou altere sua reserva.</h2>
        <p>Abra o link privado que apareceu após a confirmação. Quem tiver esse link pode consultar e alterar o horário.</p>
      </div>

      <div className="booking-manager-card">
        <form className="booking-manager-lookup" onSubmit={submitLookup}>
          <label>
            Link ou código privado
            <input
              type="password"
              value={accessInput}
              onChange={(event) => {
                setAccessInput(event.target.value);
                setBooking(null);
                setError("");
                setNotice("");
              }}
              placeholder="Cole o link ou código de acesso"
              autoComplete="off"
              spellCheck={false}
              required
            />
          </label>
          <button className="button button-dark" type="submit" disabled={lookupPending || !apiBase}>
            {lookupPending ? "Consultando…" : "Consultar reserva"} <span aria-hidden="true">↗</span>
          </button>
        </form>
        {!apiBase && <p className="booking-manager-hint">O autoatendimento está disponível na demonstração local conectada.</p>}
        {error && <p className="booking-inline-message" role="alert">{error}</p>}
        {notice && <p className="booking-manager-notice" role="status">{notice}</p>}

        {booking && (
          <div className="booking-manager-result">
            <div className="booking-manager-summary">
              <div>
                <span className="eyebrow">REFERÊNCIA {booking.id.slice(0, 8).toUpperCase()}</span>
                <h3>{booking.serviceName}</h3>
                <p>Com {booking.barberName}</p>
                <p>{formatBookingDate(booking.startsAt)}</p>
              </div>
              <span className={`booking-manager-status ${booking.status}`}>
                {booking.status === "pending" ? "Aguardando confirmação" : booking.status === "confirmed" ? "Confirmada" : "Cancelada"}
              </span>
            </div>

            {booking.status === "pending" && <p className="booking-manager-hint">A equipe ainda precisa confirmar este pedido. O horário fica reservado enquanto isso.</p>}
            {allowWhatsappConsent && canCancel && typeof booking.whatsappConsent === "boolean" && (
              <label className="booking-manager-consent">
                <input
                  type="checkbox"
                  checked={booking.whatsappConsent}
                  disabled={actionPending !== null}
                  onChange={(event) => void updateWhatsappConsent(event.target.checked)}
                />
                <span>
                  <strong>Receber confirmação e lembrete pelo WhatsApp</strong>
                  <small>
                    {actionPending === "whatsapp-consent"
                      ? "Salvando autorização…"
                      : "Você pode alterar esse aceite enquanto o horário ainda não começou."}
                  </small>
                </span>
              </label>
            )}
            {canCancel ? (
              <div className="booking-manager-actions">
                {canReschedule && <form onSubmit={rescheduleBooking}>
                  <fieldset className="booking-field">
                    <legend>Escolha outro horário</legend>
                    <div className="booking-manager-date-row">
                      <label>
                        Nova data
                        <input
                          type="date"
                          value={rescheduleDate}
                          min={getSaoPauloDate(new Date())}
                          max={getSaoPauloDateAfter(60)}
                          onChange={(event) => {
                            setRescheduleDate(event.target.value);
                            setRescheduleTime("");
                            setNotice("");
                          }}
                          required
                        />
                      </label>
                      <label>
                        Horário disponível
                        <select
                          value={rescheduleTime}
                          onChange={(event) => setRescheduleTime(event.target.value)}
                          disabled={availabilityPending || availableTimes.length === 0}
                          required
                        >
                          <option value="">
                            {availabilityPending ? "Buscando horários…" : "Selecione"}
                          </option>
                          {availableTimes.map((slot) => <option value={slot} key={slot}>{slot}</option>)}
                        </select>
                      </label>
                    </div>
                    {availabilityError && <p className="booking-inline-message" role="status">{availabilityError}</p>}
                    {!availabilityPending && !availabilityError && availableTimes.length === 0 && (
                      <p className="booking-manager-hint">Não há horários livres nessa data.</p>
                    )}
                  </fieldset>
                  <button
                    className="button button-dark booking-manager-submit"
                    type="submit"
                    disabled={actionPending !== null || availabilityPending || !rescheduleTime}
                  >
                    {actionPending === "reschedule" ? "Remarcando…" : "Remarcar horário"}
                  </button>
                </form>}

                <div className="booking-manager-cancel">
                  {!confirmingCancel ? (
                    <button
                      className="booking-manager-cancel-link"
                      type="button"
                      disabled={actionPending !== null}
                      onClick={() => setConfirmingCancel(true)}
                    >
                      Cancelar reserva
                    </button>
                  ) : (
                    <div className="booking-manager-confirm-cancel">
                      <p>Quer mesmo cancelar este horário?</p>
                      <button type="button" onClick={() => void cancelBooking()} disabled={actionPending !== null}>
                        {actionPending === "cancel" ? "Cancelando…" : "Confirmar cancelamento"}
                      </button>
                      <button type="button" onClick={() => setConfirmingCancel(false)} disabled={actionPending !== null}>
                        Manter reserva
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="booking-manager-hint">
                {booking.status === "cancelled"
                  ? "Esta reserva já foi cancelada."
                  : "O horário já começou. Não é possível alterar esta reserva."}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
