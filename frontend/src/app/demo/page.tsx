"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import Brand from "@/components/Brand";
import BookingManager from "@/components/BookingManager";

type Service = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  priceCents: number;
};

type Barber = {
  id: string;
  name: string;
  serviceIds: string[];
};

type DateChoice = {
  value: string;
  title: string;
  subtitle: string;
};

type PublicShop = {
  name: string;
  city: string;
  neighborhood: string;
  publicAddress: string;
  publicPhone: string;
  bookingInstructions: string;
};

type CatalogResponse = {
  shop: {
    name: string;
    city: string | null;
    neighborhood: string | null;
    publicAddress: string;
    publicPhone: string;
    bookingInstructions: string;
  };
  bookingWindow?: { maximumAdvanceDays?: number };
  whatsappConsentEnabled?: boolean;
  services: Array<{
    id: string;
    name: string;
    description?: string | null;
    duration_minutes: number;
    price_cents: number;
  }>;
  barbers: Array<{ id: string; name: string; serviceIds?: string[] }>;
};

type BookingResponse = {
  booking: {
    id: string;
    serviceId: string;
    serviceName: string;
    barberId: string;
    barberName: string;
    startsAt: string;
    endsAt: string;
    status: "pending" | "confirmed" | "cancelled";
    whatsappConsent: boolean;
    managementToken: string;
  };
};

type CatalogStatus = "loading" | "connected" | "example" | "unavailable";

const exampleServices: Service[] = [
  { id: "example-cut", name: "Corte tradicional", description: "Corte na tesoura ou máquina, finalizado do seu jeito.", durationMinutes: 30, priceCents: 4500 },
  { id: "example-cut-beard", name: "Corte + barba", description: "Corte completo e acabamento de barba.", durationMinutes: 60, priceCents: 7500 },
  { id: "example-beard", name: "Barba", description: "Desenho, alinhamento e acabamento com toalha quente.", durationMinutes: 30, priceCents: 3500 },
];
const exampleBarbers: Barber[] = [
  { id: "example-lucas", name: "Lucas", serviceIds: exampleServices.map((service) => service.id) },
  { id: "example-andre", name: "André", serviceIds: exampleServices.map((service) => service.id) },
];
const exampleTimes = ["09:30", "10:00", "10:30", "11:00", "13:30", "14:00", "15:00", "16:30"];
const catalogApiUrl = process.env.NEXT_PUBLIC_CATALOG_API_URL;
const timeZone = "America/Sao_Paulo";

function formatPrice(priceCents: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(priceCents / 100);
}

function formatDuration(minutes: number) {
  if (minutes === 60) return "1 hora";
  if (minutes > 60 && minutes % 60 === 0) return `${minutes / 60} horas`;
  return `${minutes} min`;
}

function formatPublicPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    const subscriber = digits.length === 13
      ? `${digits.slice(4, 9)}-${digits.slice(9)}`
      : `${digits.slice(4, 8)}-${digits.slice(8)}`;
    return `+55 (${digits.slice(2, 4)}) ${subscriber}`;
  }
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return digits;
}

function getSaoPauloDate(value: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function makeSaoPauloDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 15));
}

function addCalendarDays(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  return getSaoPauloDate(new Date(Date.UTC(year, month - 1, day + days, 15)));
}

function getDateChoice(value: string): DateChoice {
  const today = getSaoPauloDate(new Date());
  const offset = Math.round((makeSaoPauloDate(value).getTime() - makeSaoPauloDate(today).getTime()) / 86_400_000);
  const date = makeSaoPauloDate(value);
  const title = offset === 0
    ? "Hoje"
    : offset === 1
      ? "Amanhã"
      : new Intl.DateTimeFormat("pt-BR", { timeZone, weekday: "short" })
          .format(date)
          .replace(/\.$/, "");
  const subtitle = new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    day: "2-digit",
    month: "short",
  }).format(date).replace(/\.$/, "");

  return { value, title, subtitle };
}

function getUpcomingDays(maxAdvanceDays = 60): DateChoice[] {
  const today = getSaoPauloDate(new Date());
  const [year, month, day] = today.split("-").map(Number);
  const choices: DateChoice[] = [];

  for (let offset = 0; offset <= maxAdvanceDays && choices.length < 3; offset += 1) {
    const date = new Date(Date.UTC(year, month - 1, day + offset, 15));
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
    if (weekday === "Sun" || weekday === "Mon") continue;

    choices.push(getDateChoice(getSaoPauloDate(date)));
  }

  return choices;
}

function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatCalendarDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(makeSaoPauloDate(value));
}

function createManagementToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export default function DemoPage({ shopSlug }: { shopSlug?: string }) {
  const isPublicShopPage = typeof shopSlug === "string" && shopSlug.length > 0;
  const publicApiRoot = isPublicShopPage
    ? `/api/barbershops/${encodeURIComponent(shopSlug)}`
    : "/api/demo";
  const [services, setServices] = useState(exampleServices);
  const [serviceId, setServiceId] = useState(exampleServices[0].id);
  const [barbers, setBarbers] = useState(exampleBarbers);
  const [barberId, setBarberId] = useState(exampleBarbers[0].id);
  const [shopProfile, setShopProfile] = useState<PublicShop>({
    name: "Barbearia Exemplo",
    city: "Brasília",
    neighborhood: "Asa Norte",
    publicAddress: "",
    publicPhone: "",
    bookingInstructions: "",
  });
  const [catalogStatus, setCatalogStatus] = useState<CatalogStatus>("loading");
  const [maximumAdvanceDays, setMaximumAdvanceDays] = useState(60);
  const [whatsappConsentEnabled, setWhatsappConsentEnabled] = useState(false);
  const [days, setDays] = useState<DateChoice[]>([]);
  const [selectedDate, setSelectedDate] = useState("");
  const [availableTimes, setAvailableTimes] = useState(exampleTimes);
  const [time, setTime] = useState<string | null>(null);
  const [availabilityStatus, setAvailabilityStatus] = useState<"loading" | "ready" | "example" | "unavailable">("loading");
  const [availabilityRevision, setAvailabilityRevision] = useState(0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [booking, setBooking] = useState<BookingResponse["booking"] | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [managementToken, setManagementToken] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState("");

  useEffect(() => {
    const upcomingDays = getUpcomingDays();
    setDays(upcomingDays);
    setSelectedDate(upcomingDays[0]?.value ?? getSaoPauloDate(new Date()));
  }, []);

  useEffect(() => {
    if (!catalogApiUrl) {
      setCatalogStatus(isPublicShopPage ? "unavailable" : "example");
      return;
    }
    const apiUrl = catalogApiUrl.replace(/\/$/, "");
    let isCurrent = true;

    async function loadCatalog() {
      try {
        const response = await fetch(`${apiUrl}${publicApiRoot}/catalog`, {
          cache: "no-store",
          credentials: "omit",
          mode: "cors",
          redirect: "error",
        });

        if (!response.ok) throw new Error("Catalog request failed.");

        const catalog = await response.json() as CatalogResponse;
        if (
          !catalog.shop
          || !Array.isArray(catalog.services)
          || !Array.isArray(catalog.barbers)
          || (!isPublicShopPage && (catalog.services.length === 0 || catalog.barbers.length === 0))
        ) {
          throw new Error("Catalog response is invalid.");
        }

        const catalogServices = catalog.services.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description ?? "",
          durationMinutes: item.duration_minutes,
          priceCents: item.price_cents,
        }));

        if (!isCurrent) return;

        const configuredHorizon = catalog.bookingWindow?.maximumAdvanceDays;
        const horizon = typeof configuredHorizon === "number"
          && Number.isInteger(configuredHorizon)
          && configuredHorizon >= 1
          && configuredHorizon <= 60
          ? configuredHorizon
          : 60;
        const nextDays = getUpcomingDays(horizon);
        const today = getSaoPauloDate(new Date());
        const lastDate = addCalendarDays(today, horizon);

        setServices(catalogServices);
        const catalogBarbers = catalog.barbers.map((item) => ({
          ...item,
          serviceIds: Array.isArray(item.serviceIds) ? item.serviceIds : [],
        }));
        setBarbers(catalogBarbers);
        setBarberId((current) =>
          catalogBarbers.some((item) => item.id === current)
            ? current
            : catalogBarbers[0]?.id ?? "",
        );
        setServiceId((current) =>
          catalogServices.some((item) => item.id === current)
            ? current
            : catalogServices[0]?.id ?? "",
        );
        setShopProfile({
          name: catalog.shop.name || "Barbearia Exemplo",
          city: catalog.shop.city ?? "",
          neighborhood: catalog.shop.neighborhood ?? "",
          publicAddress: catalog.shop.publicAddress ?? "",
          publicPhone: catalog.shop.publicPhone ?? "",
          bookingInstructions: catalog.shop.bookingInstructions ?? "",
        });
        setMaximumAdvanceDays(horizon);
        setWhatsappConsentEnabled(catalog.whatsappConsentEnabled === true);
        setDays(nextDays);
        setSelectedDate((current) => current >= today && current <= lastDate
          ? current
          : nextDays[0]?.value ?? today);
        setCatalogStatus("connected");
      } catch {
        if (isCurrent) setCatalogStatus("unavailable");
      }
    }

    void loadCatalog();
    return () => {
      isCurrent = false;
    };
  }, [isPublicShopPage, publicApiRoot]);

  useEffect(() => {
    if (isPublicShopPage && catalogStatus === "connected" && (!serviceId || !barberId)) {
      setAvailableTimes([]);
      setAvailabilityStatus("ready");
      return;
    }
    if (catalogStatus !== "connected" || !catalogApiUrl || !selectedDate) {
      setAvailableTimes(isPublicShopPage ? [] : exampleTimes);
      setAvailabilityStatus(isPublicShopPage ? "unavailable" : "example");
      return;
    }

    const apiUrl = catalogApiUrl.replace(/\/$/, "");
    const query = new URLSearchParams({ date: selectedDate, serviceId, barberId });
    const controller = new AbortController();
    setAvailabilityStatus("loading");
    setAvailableTimes([]);
    setTime(null);

    async function loadAvailability() {
      try {
        const response = await fetch(`${apiUrl}${publicApiRoot}/availability?${query}`, {
          cache: "no-store",
          credentials: "omit",
          mode: "cors",
          redirect: "error",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Availability request failed.");
        const payload = await response.json() as { slots: string[] };
        const slots = Array.isArray(payload.slots)
          ? payload.slots.filter((slot) => /^\d{2}:\d{2}$/.test(slot))
          : [];
        setAvailableTimes(slots);
        setTime((current) => current && slots.includes(current) ? current : null);
        setAvailabilityStatus("ready");
      } catch {
        if (!controller.signal.aborted) {
          setAvailableTimes([]);
          setTime(null);
          setAvailabilityStatus("unavailable");
        }
      }
    }

    void loadAvailability();
    return () => controller.abort();
  }, [availabilityRevision, barberId, catalogStatus, isPublicShopPage, publicApiRoot, selectedDate, serviceId]);

  const selectedService = services.find((item) => item.id === serviceId) ?? services[0];
  const availableBarbers = useMemo(
    () => barbers.filter((item) => item.serviceIds.includes(serviceId)),
    [barbers, serviceId],
  );
  const selectedBarber = availableBarbers.find((item) => item.id === barberId) ?? availableBarbers[0];
  const selectedDay = selectedDate ? days.find((item) => item.value === selectedDate) ?? getDateChoice(selectedDate) : undefined;
  const minimumBookingDate = getSaoPauloDate(new Date());
  const maximumBookingDate = addCalendarDays(minimumBookingDate, maximumAdvanceDays);
  const isConnectedDemo = catalogStatus === "connected";
  const shopNeedsSetup = isPublicShopPage && (
    catalogStatus === "loading"
    || catalogStatus === "unavailable"
    || (isConnectedDemo && (services.length === 0 || barbers.length === 0))
  );
  const selectedTimeIsAvailable = !isConnectedDemo
    || (availabilityStatus === "ready" && time && availableTimes.includes(time));
  const canConfirm = Boolean(
    time
    && selectedDay
    && selectedService
    && selectedBarber
    && !shopNeedsSetup
    && (!isPublicShopPage || isConnectedDemo)
    && catalogStatus !== "loading"
    && selectedTimeIsAvailable
    && !isSubmitting,
  );

  useEffect(() => {
    if (availableBarbers.some((item) => item.id === barberId)) return;
    setBarberId(availableBarbers[0]?.id ?? "");
    setTime(null);
  }, [availableBarbers, barberId]);

  function updateSelection(update: () => void) {
    update();
    setIdempotencyKey(null);
    setManagementToken(null);
    setSubmissionError("");
  }

  async function confirmDemo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!time || !selectedDay || !selectedService || !selectedBarber || !name.trim() || !phone.trim()) return;

    setSubmissionError("");
    if (!isConnectedDemo || !catalogApiUrl) {
      setBooking(null);
      setConfirmed(true);
      return;
    }

    setIsSubmitting(true);
    const requestKey = idempotencyKey ?? crypto.randomUUID();
    const requestManagementToken = managementToken ?? createManagementToken();
    setIdempotencyKey(requestKey);
    setManagementToken(requestManagementToken);

    try {
      const response = await fetch(`${catalogApiUrl.replace(/\/$/, "")}${publicApiRoot}/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        mode: "cors",
        redirect: "error",
        body: JSON.stringify({
          serviceId,
          barberId,
          date: selectedDate,
          time,
          name,
          phone,
          whatsappConsent,
          idempotencyKey: requestKey,
          managementToken: requestManagementToken,
        }),
      });

      const payload = await response.json().catch(() => null) as BookingResponse | { error?: string } | null;
      if (!response.ok || !payload || !("booking" in payload)) {
        if (response.status === 409) setAvailabilityRevision((current) => current + 1);
        throw new Error(payload && "error" in payload ? payload.error : "Não foi possível confirmar. Tente novamente.");
      }

      setBooking(payload.booking);
      setConfirmed(true);
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : "Não foi possível confirmar. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function resetDemo() {
    setConfirmed(false);
    setBooking(null);
    setTime(null);
    setName("");
    setPhone("");
    setWhatsappConsent(false);
    setIdempotencyKey(null);
    setManagementToken(null);
    setSubmissionError("");
    setAvailabilityRevision((current) => current + 1);
  }

  const statusLabel = catalogStatus === "connected"
    ? "CATÁLOGO SUPABASE"
    : catalogStatus === "loading"
      ? "CONECTANDO"
      : catalogStatus === "unavailable"
        ? "API INDISPONÍVEL"
        : "DADOS DE EXEMPLO";
  const shopLocation = [shopProfile.neighborhood, shopProfile.city].filter(Boolean).join(", ");
  const formattedShopPhone = formatPublicPhone(shopProfile.publicPhone);

  return (
    <main className="demo-page">
      <header className="demo-header container"><Link href="/" className="demo-back">← Voltar</Link><Brand />{!isPublicShopPage && <Link href="/demo/conversa/" className="demo-header-note">SIMULAR CONVERSA ↗</Link>}</header>
      <div className="demo-disclaimer container"><span>{isPublicShopPage ? "Agendamento online · seus dados ficam com esta barbearia" : isConnectedDemo ? "Reservas de teste no Supabase de desenvolvimento · WhatsApp desligado" : "Demonstração sem gravação · nenhuma reserva será salva"}</span><span className={`catalog-status catalog-status-${catalogStatus}`} aria-live="polite">{statusLabel}</span></div>
      <section className="booking-layout container">
        <div className="booking-copy"><span className="eyebrow">{shopProfile.name.toUpperCase()}{shopLocation ? ` · ${shopLocation.toUpperCase()}` : ""}</span><h1>Um bom corte<br />começa com<br /><em>um bom horário.</em></h1><p>{isPublicShopPage ? "Escolha o serviço e encontre um horário que encaixe no seu dia." : "Escolha o serviço e encontre um horário que encaixe no seu dia. Na versão completa, você também pode marcar pelo WhatsApp."}</p><div className="shop-details"><span>⌖ {shopProfile.publicAddress || shopLocation || "Endereço não informado"}</span>{shopProfile.publicPhone && <a href={`tel:${shopProfile.publicPhone}`}>☎ {formattedShopPhone}</a>}<span>◷ Horários por profissional</span></div>{shopProfile.bookingInstructions && <p className="shop-instructions">{shopProfile.bookingInstructions}</p>}</div>
        {shopNeedsSetup ? (
          <section className="booking-card booking-shop-empty" aria-live="polite">
            <span className="eyebrow">{catalogStatus === "unavailable" ? "AGENDA INDISPONÍVEL" : catalogStatus === "loading" ? "CARREGANDO" : "AGENDA EM PREPARAÇÃO"}</span>
            <h2>{catalogStatus === "unavailable" ? "Não conseguimos abrir a agenda." : catalogStatus === "loading" ? "Carregando os horários." : "Estamos organizando os horários."}</h2>
            <p>{catalogStatus === "unavailable" ? "Confira o link com a barbearia e tente novamente em instantes." : catalogStatus === "loading" ? "Aguarde enquanto buscamos os serviços e profissionais." : "Esta barbearia ainda está cadastrando serviços e profissionais. Volte em breve para marcar seu horário."}</p>
          </section>
        ) : (
        <form className="booking-card" onSubmit={confirmDemo}>
          {!confirmed ? <>
            <div className="booking-card-head"><div><span className="eyebrow">AGENDAMENTO ONLINE</span><h2>Escolha seu horário</h2></div><span className="step-count">01 <i>/</i> 04</span></div>
            <fieldset className="booking-field">
              <legend>1. Qual serviço?</legend>
              <div className="service-options">
                {services.map((item) => (
                  <button
                    className={`service-option ${serviceId === item.id ? "selected" : ""}`}
                    type="button"
                    aria-pressed={serviceId === item.id}
                    onClick={() => {
                      updateSelection(() => {
                        setServiceId(item.id);
                        if (!barbers.some((barber) => barber.id === barberId && barber.serviceIds.includes(item.id))) {
                          setBarberId(barbers.find((barber) => barber.serviceIds.includes(item.id))?.id ?? "");
                        }
                      });
                      setTime(null);
                    }}
                    key={item.id}
                  >
                    <span className="service-radio">{serviceId === item.id ? "●" : "○"}</span>
                    <span className="service-info">
                      <b>{item.name}</b>
                      <small>{formatDuration(item.durationMinutes)}</small>
                      {item.description && <span className="service-description">{item.description}</span>}
                    </span>
                    <strong>{formatPrice(item.priceCents)}</strong>
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="booking-field">
              <legend>2. Com quem?</legend>
              <div className="service-options">
                {availableBarbers.map((item) => (
                  <button
                    className={`service-option ${barberId === item.id ? "selected" : ""}`}
                    type="button"
                    aria-pressed={barberId === item.id}
                    onClick={() => { updateSelection(() => setBarberId(item.id)); setTime(null); }}
                    key={item.id}
                  >
                    <span className="service-radio">{barberId === item.id ? "●" : "○"}</span>
                    <span className="service-info"><b>{item.name}</b><small>Profissional</small></span>
                  </button>
                ))}
                {availableBarbers.length === 0 && <p>Não há profissional disponível para este serviço.</p>}
              </div>
            </fieldset>
            <fieldset className="booking-field">
              <legend>3. Quando é melhor?</legend>
              <div className="day-options">
                {days.map((item) => (
                  <button
                    type="button"
                    className={`day-option ${selectedDate === item.value ? "selected" : ""}`}
                    aria-pressed={selectedDate === item.value}
                    onClick={() => updateSelection(() => { setSelectedDate(item.value); setTime(null); })}
                    key={item.value}
                  >
                    <span>{item.title}</span><small>{item.subtitle}</small>
                  </button>
                ))}
              </div>
              <label className="booking-date-picker" htmlFor="booking-date">
                <span>Escolher outra data</span>
                <input
                  id="booking-date"
                  type="date"
                  min={minimumBookingDate}
                  max={maximumBookingDate}
                  value={selectedDate}
                  onChange={(event) => {
                    updateSelection(() => setSelectedDate(event.target.value));
                    setTime(null);
                  }}
                  aria-describedby="booking-date-limit"
                />
                <small id="booking-date-limit">Até {formatCalendarDate(maximumBookingDate)}</small>
              </label>
              <div className="time-options">
                {availableTimes.map((item) => (
                  <button
                    type="button"
                    className={`time-option ${time === item ? "selected" : ""}`}
                    aria-pressed={time === item}
                    onClick={() => updateSelection(() => setTime(item))}
                    key={item}
                  >
                    {item}
                  </button>
                ))}
              </div>
              {isConnectedDemo && availabilityStatus === "loading" && <p className="booking-inline-message" aria-live="polite">Buscando horários disponíveis…</p>}
              {isConnectedDemo && availabilityStatus === "unavailable" && <p className="booking-inline-message" role="status">Não foi possível consultar a agenda. Tente novamente.</p>}
              {isConnectedDemo && availabilityStatus === "ready" && availableTimes.length === 0 && <p className="booking-inline-message" role="status">Não há horários livres para esse profissional nesta data.</p>}
            </fieldset>
            <fieldset className="booking-field customer-fields">
              <legend>4. Seus dados</legend>
              <label>Seu nome<input value={name} onChange={(event) => { setName(event.target.value); setIdempotencyKey(null); setManagementToken(null); }} placeholder="Como podemos te chamar?" maxLength={80} autoComplete="name" required /></label>
              <label>WhatsApp<input value={phone} onChange={(event) => { setPhone(event.target.value); setIdempotencyKey(null); setManagementToken(null); }} placeholder="(61) 99999-9999" inputMode="tel" autoComplete="tel" maxLength={24} required /></label>
              {whatsappConsentEnabled && <label className="consent"><input type="checkbox" checked={whatsappConsent} onChange={(event) => { setWhatsappConsent(event.target.checked); setIdempotencyKey(null); setManagementToken(null); }} /><span>Quero receber confirmação e lembrete desta reserva pelo WhatsApp (opcional).</span></label>}
              <details className="booking-data-notice">
                <summary>Como seus dados são usados</summary>
                {isConnectedDemo ? <>
                  <p>{isPublicShopPage ? "Seu nome, telefone e dados do horário ficam no sistema de agendamento desta barbearia para manter a agenda e permitir que a equipe gerencie a reserva." : "Seu nome, telefone e dados do horário ficam no Supabase de desenvolvimento para manter a agenda e permitir que a equipe gerencie a reserva."}</p>
                  <p>Nenhuma mensagem é enviada pelo WhatsApp neste ambiente, mesmo com o aceite. O link privado permite consultar, remarcar ou cancelar a reserva; guarde-o só para você.</p>
                  <p>A equipe autorizada pode consultar os dados no painel, configurar uma limpeza automática ou apagar o histórico do cliente.</p>
                  {shopProfile.publicPhone && <p>Dúvidas ou pedido de remoção: <a href={`tel:${shopProfile.publicPhone}`}>fale com a barbearia</a>.</p>}
                </> : <p>Esta prévia usa dados de exemplo. O envio não grava suas informações nem envia mensagens.</p>}
              </details>
            </fieldset>
            {submissionError && <p className="booking-inline-message" role="alert">{submissionError}</p>}
            <button className="button button-dark booking-submit" disabled={!canConfirm} type="submit">{isSubmitting ? "Agendando…" : "Agendar horário"} <span aria-hidden="true">↗</span></button>
            <p className="booking-privacy">{isPublicShopPage ? "Seu contato será salvo para esta barbearia. O link privado permite gerenciar sua reserva." : isConnectedDemo ? "Seu contato será salvo no Supabase de desenvolvimento. O link de gerenciamento dá acesso a esta reserva; nenhuma mensagem será enviada." : "Esta demonstração usa dados de exemplo e não grava suas informações."}</p>
          </> : <div className="booking-success">
            <span className="success-check">✓</span>
              <span className="eyebrow">
              {booking?.status === "pending" ? "PEDIDO AGUARDANDO CONFIRMAÇÃO" : booking ? isPublicShopPage ? "RESERVA CONFIRMADA" : "RESERVA DE TESTE CONFIRMADA" : "PRÉVIA DE CONFIRMAÇÃO"}
            </span>
            <h2>{booking?.status === "pending" ? `Pedido recebido, ${name.split(" ")[0]}.` : `Fechou, ${name.split(" ")[0]}.`}</h2>
            {booking ? <>
              <p>
                <strong>{booking.serviceName}</strong> com <strong>{booking.barberName}</strong>{" "}
                {booking.status === "pending" ? "está aguardando confirmação para" : "ficou reservado para"}{" "}
                <strong>{formatBookingDate(booking.startsAt)}</strong>.
              </p>
              {booking.status === "pending" && <p className="booking-privacy">O horário fica reservado enquanto a equipe analisa o pedido. Você pode cancelar pelo link privado.</p>}
              {shopProfile.publicAddress && <div className="success-detail"><span>ENDEREÇO</span><b>{shopProfile.publicAddress}</b></div>}
              {shopProfile.bookingInstructions && <p className="booking-privacy">{shopProfile.bookingInstructions}</p>}
              <div className="success-detail"><span>REFERÊNCIA</span><b>{booking.id.slice(0, 8).toUpperCase()}</b></div>
              {whatsappConsentEnabled && <div className="success-detail"><span>WHATSAPP</span><b>{booking.whatsappConsent ? "Aceite registrado; envio depende da integração" : "Sem aceite; nenhum envio agendado"}</b></div>}
              <div className="success-detail"><span>GERENCIAR</span><a className="booking-manage-link" href={`${isPublicShopPage ? `/barbearia/?slug=${encodeURIComponent(shopSlug)}` : "/demo/"}#manage=${booking.managementToken}`}>Abrir link privado ↗</a></div>
              <p className="booking-privacy">Guarde este link. Quem tiver acesso pode consultar, remarcar ou cancelar a reserva.</p>
            </> : <>
              <p>Na versão conectada, sua reserva de <strong>{selectedService?.name}</strong> com <strong>{selectedBarber?.name}</strong> para <strong>{selectedDay?.title.toLowerCase()} às {time}</strong> seria confirmada por WhatsApp.</p>
              <div className="success-detail"><span>WHATSAPP</span><b>{phone}</b></div>
              <div className="success-detail"><span>LEMBRETE</span><b>1 hora antes do horário</b></div>
            </>}
            <button type="button" className="text-link" onClick={resetDemo}>{isPublicShopPage ? "Marcar outro horário ↺" : "Fazer outra demonstração ↺"}</button>
          </div>}
        </form>
        )}
      </section>
      {catalogApiUrl && <BookingManager apiUrl={catalogApiUrl} shopSlug={isPublicShopPage ? shopSlug : undefined} allowWhatsappConsent={whatsappConsentEnabled} />}
      <footer className="demo-footer container"><span>{isPublicShopPage ? shopProfile.name : "Prévia DigiBarber"}</span><span>{isPublicShopPage ? "Agendamentos online da barbearia." : isConnectedDemo ? "Horários e reservas de teste usam o Supabase · WhatsApp ainda não envia mensagens." : "Serviços de exemplo · nenhuma reserva foi gravada."}</span><Link href="/">Conhecer o DigiBarber ↗</Link></footer>
    </main>
  );
}
