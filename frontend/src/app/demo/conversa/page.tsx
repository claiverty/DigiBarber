"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Brand from "@/components/Brand";

type Service = { id: string; name: string; durationMinutes: number; priceCents: number };
type Barber = { id: string; name: string; serviceIds: string[] };
type ChatMessage = { id: number; role: "assistant" | "customer"; text: string };
type Step = "service" | "barber" | "date" | "time" | "summary";
type CatalogMode = "loading" | "connected" | "example";

type CatalogResponse = {
  shop?: { name?: string | null };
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

export default function ConversationDemoPage() {
  const [shopName, setShopName] = useState("Barbearia Exemplo");
  const [services, setServices] = useState(sampleServices);
  const [barbers, setBarbers] = useState(sampleBarbers);
  const [catalogMode, setCatalogMode] = useState<CatalogMode>("loading");
  const [step, setStep] = useState<Step>("service");
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 0, role: "assistant", text: "Oi! Vamos encontrar um horário. Qual serviço você quer marcar?" },
  ]);
  const [serviceId, setServiceId] = useState("");
  const [barberId, setBarberId] = useState("");
  const [selectedDate, setSelectedDate] = useState(getLocalDate());
  const [times, setTimes] = useState<string[]>([]);
  const [selectedTime, setSelectedTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
        setCatalogMode("connected");
      } catch {
        if (current) setCatalogMode("example");
      }
    }

    void loadCatalog();
    return () => { current = false; };
  }, []);

  const selectedService = services.find((service) => service.id === serviceId);
  const availableBarbers = selectedService
    ? barbers.filter((barber) => barber.serviceIds.includes(selectedService.id))
    : [];
  const selectedBarber = availableBarbers.find((barber) => barber.id === barberId);
  const maximumDate = addDays(getLocalDate(), 60);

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

  async function searchTimes() {
    if (!selectedService || !selectedBarber || !selectedDate) return;
    setBusy(true);
    setError("");
    setTimes([]);
    setSelectedTime("");
    addMessage("customer", formatDate(selectedDate));

    try {
      let available: string[];
      if (catalogMode === "connected") {
        const query = new URLSearchParams({
          date: selectedDate,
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
        ? `Tenho estes horários livres para ${formatDate(selectedDate)}. Qual você prefere?`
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

  function restart() {
    setStep("service");
    setServiceId("");
    setBarberId("");
    setSelectedDate(getLocalDate());
    setTimes([]);
    setSelectedTime("");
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
          <p>Escolha serviço, profissional e horário como numa conversa. A agenda pode ser consultada, mas esta simulação não cria reserva nem envia mensagem.</p>
          <div className="conversation-safety-note">
            <span aria-hidden="true">✳</span>
            <p>Este protótipo é guiado por opções. Ainda não usa modelo de IA nem grava dados de cliente.</p>
          </div>
          <Link className="conversation-back-link" href="/demo/">Abrir o agendamento normal ↗</Link>
        </div>
        <section className="conversation-card" aria-label="Simulador da conversa de agendamento">
          <header className="conversation-card-head">
            <span className="conversation-avatar" aria-hidden="true">✳</span>
            <span><strong>{shopName}</strong><small>{catalogMode === "connected" ? "Catálogo de desenvolvimento" : catalogMode === "loading" ? "Carregando catálogo…" : "Dados de exemplo"}</small></span>
            <span className="conversation-mode-pill">SEM ENVIO</span>
          </header>
          <div className="conversation-messages" aria-live="polite" aria-relevant="additions text">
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
