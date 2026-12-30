"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Brand from "@/components/Brand";

type Service = { id: string; name: string; durationMinutes: number; priceCents: number };
type Barber = { id: string; name: string; serviceIds: string[] };
type ChatMessage = { id: number; role: "assistant" | "customer"; text: string };
type Step = "service" | "barber" | "date" | "time" | "summary";
type CatalogMode = "loading" | "connected" | "example";
type AiStatus = { configured: boolean; provider: string | null };

type CatalogResponse = {
  shop?: { name?: string | null; bookingInstructions?: string | null };
  bookingWindow?: { maximumAdvanceDays?: number };
  services?: Array<{ id: string; name: string; duration_minutes: number; price_cents: number }>;
  barbers?: Array<{ id: string; name: string; serviceIds?: string[] }>;
};

const apiUrl = process.env.NEXT_PUBLIC_CATALOG_API_URL?.replace(/\/$/, "") ?? "";
const sampleServices: Service[] = [
  { id: "example-cut", name: "Corte tradicional", durationMinutes: 30, priceCents: 4500 },
  { id: "example-cut-beard", name: "Corte + barba", durationMinutes: 60, priceCents: 7500 },
  { id: "example-beard", name: "Barba", durationMinutes: 30, priceCents: 3500 },
];
const sampleBarbers: Barber[] = [
  { id: "example-lucas", name: "Lucas", serviceIds: sampleServices.map((service) => service.id) },
  { id: "example-andre", name: "André", serviceIds: sampleServices.map((service) => service.id) },
];
const sampleTimes = ["09:30", "10:00", "10:30", "11:00", "13:30", "14:00", "15:00", "16:30"];
const timeZone = "America/Sao_Paulo";

function getLocalDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function addDays(value: string, count: number) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + count, 15)).toISOString().slice(0, 10);
}

function formatDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(Date.UTC(year, month - 1, day, 15)));
}

function formatPrice(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(value / 100);
}

function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9:/\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseRequestedDate(value: string, maximumAdvanceDays: number) {
  const normalized = normalizeText(value);
  const today = getLocalDate();
  if (/\bhoje\b/.test(normalized)) return today;
  if (/\bamanha\b/.test(normalized)) return addDays(today, 1);

  const weekdayEntries = [
    ["domingo", 0],
    ["segunda", 1],
    ["terca", 2],
    ["quarta", 3],
    ["quinta", 4],
    ["sexta", 5],
    ["sabado", 6],
  ] as const;
  const weekday = weekdayEntries.find(([name]) => normalized.includes(name));
  if (weekday) {
    const [year, month, day] = today.split("-").map(Number);
    const currentWeekday = new Date(Date.UTC(year, month - 1, day, 15)).getUTCDay();
    const daysUntil = (weekday[1] - currentWeekday + 7) % 7 || 7;
    const candidate = addDays(today, daysUntil);
    return candidate <= addDays(today, maximumAdvanceDays) ? candidate : null;
  }

  const isoDate = value.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  const brazilianDate = value.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  let candidate = "";
  if (isoDate) {
    candidate = isoDate[0];
  } else if (brazilianDate) {
    const month = Number(brazilianDate[2]);
    const day = Number(brazilianDate[1]);
    const yearText = brazilianDate[3];
    const currentYear = Number(today.slice(0, 4));
    let year = yearText ? Number(yearText) : currentYear;
    if (yearText?.length === 2) year += 2000;
    candidate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!yearText && candidate < today) candidate = `${year + 1}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  if (!candidate) return null;

  const [year, month, day] = candidate.split("-").map(Number);
  const valid = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === candidate;
  return valid && candidate >= today && candidate <= addDays(today, maximumAdvanceDays) ? candidate : null;
}

function parseRequestedTime(value: string, availableTimes: string[]) {
  const match = normalizeText(value).match(/\b(\d{1,2})(?:\s*[:h]\s*(\d{2}))?\b/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  if (hour > 23 || minute > 59) return null;
  const candidate = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  return availableTimes.find((time) => time === candidate) ?? null;
}

export default function ConversationDemoPage() {
  const [shopName, setShopName] = useState("Barbearia Exemplo");
  const [bookingInstructions, setBookingInstructions] = useState("");
  const [services, setServices] = useState(sampleServices);
  const [barbers, setBarbers] = useState(sampleBarbers);
  const [catalogMode, setCatalogMode] = useState<CatalogMode>("loading");
  const [aiStatus, setAiStatus] = useState<AiStatus>({ configured: false, provider: null });
  const [maximumAdvanceDays, setMaximumAdvanceDays] = useState(60);
  const [step, setStep] = useState<Step>("service");
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 0, role: "assistant", text: "Oi! Vamos encontrar um horário. Qual serviço você quer marcar?" },
  ]);
  const [serviceId, setServiceId] = useState("");
  const [barberId, setBarberId] = useState("");
  const [selectedDate, setSelectedDate] = useState(getLocalDate());
  const [times, setTimes] = useState<string[]>([]);
  const [selectedTime, setSelectedTime] = useState("");
  const [chatInput, setChatInput] = useState("");
  const messagesRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const container = messagesRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages]);

  useEffect(() => {
    let current = true;
    if (!apiUrl) {
      setCatalogMode("example");
      return () => { current = false; };
    }

    async function loadCatalog() {
      try {
        const response = await fetch(`${apiUrl}/api/demo/catalog`, {
          cache: "no-store",
          credentials: "omit",
          mode: "cors",
          redirect: "error",
        });
        if (!response.ok) throw new Error("Não foi possível carregar o catálogo.");
        const payload = await response.json() as CatalogResponse;
        if (!Array.isArray(payload.services) || !payload.services.length
          || !Array.isArray(payload.barbers) || !payload.barbers.length) {
          throw new Error("O catálogo está vazio.");
        }
        if (!current) return;
        setServices(payload.services.map((service) => ({
          id: service.id,
          name: service.name,
          durationMinutes: service.duration_minutes,
          priceCents: service.price_cents,
        })));
        setBarbers(payload.barbers.map((barber) => ({
          id: barber.id,
          name: barber.name,
          serviceIds: barber.serviceIds ?? [],
        })));
        setShopName(payload.shop?.name || "Barbearia Exemplo");
        setBookingInstructions(payload.shop?.bookingInstructions || "");
        const horizon = payload.bookingWindow?.maximumAdvanceDays;
        if (typeof horizon === "number" && Number.isInteger(horizon) && horizon >= 1 && horizon <= 365) {
          setMaximumAdvanceDays(horizon);
        }
        setCatalogMode("connected");
      } catch {
        if (current) setCatalogMode("example");
      }
    }

    void loadCatalog();
    return () => { current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    if (!apiUrl) return () => { current = false; };
    void fetch(`${apiUrl}/api/demo/ai/status`, {
      cache: "no-store",
      credentials: "omit",
      mode: "cors",
      redirect: "error",
    })
      .then(async (response) => {
        if (!response.ok) return;
        const payload = await response.json() as Partial<AiStatus>;
        if (current) {
          setAiStatus({
            configured: payload.configured === true,
            provider: typeof payload.provider === "string" ? payload.provider : null,
          });
        }
      })
      .catch(() => {
        if (current) setAiStatus({ configured: false, provider: null });
      });
    return () => { current = false; };
  }, []);

  const selectedService = services.find((service) => service.id === serviceId);
  const availableBarbers = selectedService
    ? barbers.filter((barber) => barber.serviceIds.includes(selectedService.id))
    : [];
  const selectedBarber = availableBarbers.find((barber) => barber.id === barberId);
  const maximumDate = addDays(getLocalDate(), maximumAdvanceDays);
  const canUseAi = aiStatus.configured && catalogMode === "connected";

  function addMessage(role: ChatMessage["role"], text: string) {
    setMessages((current) => [...current, { id: current.length, role, text }]);
  }

  function chooseService(service: Service) {
    setServiceId(service.id);
    setBarberId("");
    setStep("barber");
    setError("");
    addMessage("customer", service.name);
    addMessage("assistant", "Legal. Você tem preferência por algum profissional?");
  }

  function chooseBarber(barber: Barber) {
    setBarberId(barber.id);
    setStep("date");
    setError("");
    addMessage("customer", barber.name);
    addMessage("assistant", "Qual dia funciona melhor? Escolha uma data e eu consulto a agenda.");
  }

  async function searchTimes(date = selectedDate) {
    if (!selectedService || !selectedBarber || !date) return;
    setBusy(true);
    setError("");
    setTimes([]);
    setSelectedTime("");
    setSelectedDate(date);
    addMessage("customer", formatDate(date));

    try {
      let available: string[];
      if (catalogMode === "connected") {
        const query = new URLSearchParams({
          date,
          serviceId: selectedService.id,
          barberId: selectedBarber.id,
        });
        const response = await fetch(`${apiUrl}/api/demo/availability?${query}`, {
          cache: "no-store",
          credentials: "omit",
          mode: "cors",
          redirect: "error",
        });
        if (!response.ok) throw new Error("Não consegui consultar a agenda agora. Tente novamente.");
        const payload = await response.json() as { slots?: unknown };
        available = Array.isArray(payload.slots)
          ? payload.slots.filter((slot): slot is string => typeof slot === "string" && /^\d{2}:\d{2}$/.test(slot))
          : [];
      } else {
        available = sampleTimes;
      }

      setTimes(available);
      setStep("time");
      addMessage("assistant", available.length
        ? `Tenho estes horários livres para ${formatDate(date)}. Qual você prefere?`
        : "Não achei horários livres nessa data. Escolha outra e eu consulto de novo.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não consegui consultar a agenda.");
      addMessage("assistant", "Não consegui consultar a agenda agora. Você pode tentar outra vez.");
    } finally {
      setBusy(false);
    }
  }

  function chooseTime(value: string) {
    setSelectedTime(value);
    setStep("summary");
    addMessage("customer", value);
    addMessage("assistant", `Perfeito. ${selectedService?.name} com ${selectedBarber?.name}, ${formatDate(selectedDate)} às ${value}. Esta é uma prévia do atendimento.`);
  }

  async function replyToUnrecognizedInput(value: string, fallback: string) {
    addMessage("customer", value);
    if (!canUseAi || !apiUrl) {
      addMessage("assistant", fallback);
      return;
    }

    setBusy(true);
    const context = JSON.stringify({
      step,
      shopName,
      bookingInstructions,
      services: services.map((service) => ({ name: service.name, durationMinutes: service.durationMinutes, price: formatPrice(service.priceCents) })),
      matchingProfessionals: availableBarbers.map((barber) => barber.name),
      selectedService: selectedService?.name ?? null,
      selectedProfessional: selectedBarber?.name ?? null,
      requestedDate: selectedDate,
      availableTimes: times,
    });
    const history = [
      ...messages.slice(-6).map((message) => ({ role: message.role === "customer" ? "user" as const : "assistant" as const, content: message.text.slice(0, 600) })),
      { role: "user" as const, content: value },
    ];
    try {
      const response = await fetch(`${apiUrl}/api/demo/ai/respond`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ context, messages: history }),
        cache: "no-store",
        credentials: "omit",
        mode: "cors",
        redirect: "error",
      });
      const payload = await response.json().catch(() => null) as { configured?: boolean; reply?: string } | null;
      if (!response.ok || payload?.configured !== true || typeof payload.reply !== "string" || !payload.reply.trim()) {
        throw new Error("ai_unavailable");
      }
      addMessage("assistant", payload.reply.trim());
    } catch {
      addMessage("assistant", `Não consegui acessar a IA agora. ${fallback}`);
    } finally {
      setBusy(false);
    }
  }

  async function submitChatMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = chatInput.trim();
    if (!value || busy) return;
    setChatInput("");
    setError("");

    if (step === "service") {
      const normalized = normalizeText(value);
      const service = services.find((item) => normalized.includes(normalizeText(item.name)));
      if (service) {
        chooseService(service);
      } else {
        await replyToUnrecognizedInput(value, "Não encontrei esse serviço. Escolha uma opção ou escreva o nome como aparece no catálogo.");
      }
      return;
    }

    if (step === "barber") {
      const normalized = normalizeText(value);
      const barber = availableBarbers.find((item) => normalized.includes(normalizeText(item.name)));
      const anyBarber = /\b(qualquer|tanto faz|sem preferencia)\b/.test(normalized);
      const selection = barber ?? (anyBarber ? availableBarbers[0] : undefined);
      if (selection) {
        chooseBarber(selection);
      } else {
        await replyToUnrecognizedInput(value, "Não identifiquei o profissional. Escolha um nome da lista ou diga ‘qualquer’.");
      }
      return;
    }

    if (step === "date") {
      const date = parseRequestedDate(value, maximumAdvanceDays);
      if (date) {
        void searchTimes(date);
      } else {
        await replyToUnrecognizedInput(value, `Use ‘hoje’, ‘amanhã’, um dia da semana ou uma data até ${maximumAdvanceDays} dias à frente.`);
      }
      return;
    }

    if (step === "time") {
      const time = parseRequestedTime(value, times);
      if (time) {
        chooseTime(time);
      } else {
        await replyToUnrecognizedInput(value, "Esse horário não está na lista disponível. Escolha um dos horários mostrados.");
      }
    }
  }

  function restart() {
    setStep("service");
    setServiceId("");
    setBarberId("");
    setSelectedDate(getLocalDate());
    setTimes([]);
    setSelectedTime("");
    setChatInput("");
    setError("");
    setMessages([{ id: 0, role: "assistant", text: "Oi! Vamos encontrar um horário. Qual serviço você quer marcar?" }]);
  }

  return (
    <main className="conversation-demo">
      <header className="demo-header container">
        <Link href="/demo/" className="demo-back">← Voltar ao agendamento</Link>
        <Brand />
        <span className="demo-header-note">SIMULAÇÃO LOCAL</span>
      </header>
      <section className="conversation-layout container">
        <div className="conversation-copy">
          <span className="eyebrow">PRÉVIA CONVERSACIONAL · SEM WHATSAPP</span>
          <h1>Teste o fluxo antes de conectar um número.</h1>
          <p>Escreva ou escolha serviço, profissional, data e horário como numa conversa. A agenda pode ser consultada, mas esta simulação não cria reserva nem envia mensagem.</p>
          <div className="conversation-safety-note">
            <span aria-hidden="true">✳</span>
            <p>{canUseAi
              ? `Dúvidas não reconhecidas são enviadas à IA ${aiStatus.provider}. A simulação não grava reservas nem envia WhatsApp.`
              : "As frases são reconhecidas por regras locais. Nenhum modelo de IA externo está conectado e a simulação não grava reservas."}</p>
          </div>
          <Link className="conversation-back-link" href="/demo/">Abrir o agendamento normal ↗</Link>
        </div>
        <section className="conversation-card" aria-label="Simulador da conversa de agendamento">
          <header className="conversation-card-head">
            <span className="conversation-avatar" aria-hidden="true">✳</span>
            <span><strong>{shopName}</strong><small>{catalogMode === "connected" ? canUseAi ? `Catálogo conectado · IA ${aiStatus.provider}` : "Catálogo de desenvolvimento" : catalogMode === "loading" ? "Carregando catálogo…" : "Dados de exemplo"}</small></span>
            <span className="conversation-mode-pill">SEM WHATSAPP</span>
          </header>
          <div className="conversation-messages" ref={messagesRef} aria-live="polite" aria-relevant="additions text">
            {messages.map((message) => (
              <p className={`conversation-bubble is-${message.role}`} key={message.id}>{message.text}</p>
            ))}
          </div>
          <div className="conversation-actions" aria-label="Opções da conversa">
            {step === "service" && (
              <div className="conversation-choice-list">
                {services.map((service) => (
                  <button type="button" key={service.id} onClick={() => chooseService(service)} disabled={catalogMode === "loading"}>
                    <span>{service.name}<small>{service.durationMinutes} min</small></span><strong>{formatPrice(service.priceCents)}</strong>
                  </button>
                ))}
              </div>
            )}
            {step === "barber" && (
              <div className="conversation-choice-list">
                {availableBarbers.map((barber) => (
                  <button type="button" key={barber.id} onClick={() => chooseBarber(barber)}>
                    <span>{barber.name}<small>Profissional</small></span><span aria-hidden="true">→</span>
                  </button>
                ))}
                {!availableBarbers.length && <p className="conversation-inline-note">Não há profissional associado a esse serviço.</p>}
              </div>
            )}
            {step === "date" && (
              <form className="conversation-date-form" onSubmit={(event) => { event.preventDefault(); void searchTimes(); }}>
                <label htmlFor="conversation-date">Data desejada</label>
                <input id="conversation-date" type="date" min={getLocalDate()} max={maximumDate} value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} required />
                <button className="button button-dark" type="submit" disabled={busy || !selectedDate}>
                  {busy ? "Consultando…" : "Consultar horários"}
                </button>
              </form>
            )}
            {step === "time" && (
              <div className="conversation-time-list">
                {times.map((time) => <button type="button" key={time} onClick={() => chooseTime(time)}>{time}</button>)}
                {!times.length && <>
                  <p className="conversation-inline-note">Sem horários livres nesta data.</p>
                  <button type="button" className="conversation-secondary-action" onClick={() => setStep("date")}>Escolher outra data</button>
                </>}
              </div>
            )}
            {step === "summary" && (
              <div className="conversation-summary">
                <p><strong>{selectedService?.name}</strong> com {selectedBarber?.name}</p>
                <p>{formatDate(selectedDate)} às <strong>{selectedTime}</strong></p>
                <span>Nenhuma reserva foi criada.</span>
                <button type="button" className="conversation-secondary-action" onClick={restart}>Simular outra conversa ↺</button>
              </div>
            )}
            {step !== "summary" && (
              <form className="conversation-text-entry" onSubmit={(event) => void submitChatMessage(event)}>
                <input
                  value={chatInput}
                  onChange={(event) => setChatInput(event.target.value)}
                  placeholder={step === "service" ? "Digite o serviço…" : step === "barber" ? "Digite um nome ou ‘qualquer’…" : step === "date" ? "Digite ‘sexta’, ‘amanhã’ ou 15/01…" : "Digite um horário, como 10h30…"}
                  aria-label="Escreva sua resposta para a simulação"
                  maxLength={120}
                  autoComplete="off"
                  disabled={busy || catalogMode === "loading"}
                />
                <button type="submit" disabled={!chatInput.trim() || busy || catalogMode === "loading"}>
                  {busy ? "Consultando…" : "Enviar"}
                </button>
              </form>
            )}
            {error && <p className="conversation-error" role="alert">{error}</p>}
          </div>
        </section>
      </section>
      <footer className="demo-footer container">
        <span>Desenvolvimento local</span>
        <span>A simulação consulta disponibilidade e não grava reserva.</span>
        <Link href="/demo/">Agendamento completo ↗</Link>
      </footer>
    </main>
  );
}
