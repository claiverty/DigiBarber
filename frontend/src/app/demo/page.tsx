"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Brand from "@/components/Brand";

type Service = {
  name: string;
  durationMinutes: number;
  priceCents: number;
};

type CatalogResponse = {
  shop: {
    city: string | null;
    neighborhood: string | null;
  };
  services: Array<{
    name: string;
    duration_minutes: number;
    price_cents: number;
  }>;
};

const exampleServices: Service[] = [
  { name: "Corte tradicional", durationMinutes: 30, priceCents: 4500 },
  { name: "Corte + barba", durationMinutes: 60, priceCents: 7500 },
  { name: "Barba", durationMinutes: 30, priceCents: 3500 },
];
const catalogApiUrl = process.env.NEXT_PUBLIC_CATALOG_API_URL;
const times = ["09:30", "10:00", "10:30", "11:00", "13:30", "14:00", "15:00", "16:30"];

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

export default function DemoPage() {
  const [services, setServices] = useState(exampleServices);
  const [service, setService] = useState(exampleServices[0].name);
  const [shopLocation, setShopLocation] = useState("Asa Norte, Brasília");
  const [catalogStatus, setCatalogStatus] = useState<"loading" | "connected" | "example" | "unavailable">("loading");
  const [day, setDay] = useState("Hoje");
  const [time, setTime] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (!catalogApiUrl) {
      setCatalogStatus("example");
      return;
    }
    const apiUrl = catalogApiUrl;

    let isCurrent = true;

    async function loadCatalog() {
      try {
        const baseUrl = apiUrl.replace(/\/$/, "");
        const response = await fetch(`${baseUrl}/api/demo/catalog`, {
          cache: "no-store",
          credentials: "omit",
          mode: "cors",
          redirect: "error",
        });

        if (!response.ok) throw new Error("Catalog request failed.");

        const catalog = await response.json() as CatalogResponse;
        if (!catalog.shop || !Array.isArray(catalog.services) || catalog.services.length === 0) {
          throw new Error("Catalog response is invalid.");
        }

        const catalogServices = catalog.services.map((item) => ({
          name: item.name,
          durationMinutes: item.duration_minutes,
          priceCents: item.price_cents,
        }));

        if (!isCurrent) return;

        setServices(catalogServices);
        setService((current) =>
          catalogServices.some((item) => item.name === current)
            ? current
            : catalogServices[0].name,
        );
        setShopLocation([catalog.shop.neighborhood, catalog.shop.city].filter(Boolean).join(", "));
        setCatalogStatus("connected");
      } catch {
        if (isCurrent) setCatalogStatus("unavailable");
      }
    }

    void loadCatalog();

    return () => {
      isCurrent = false;
    };
  }, []);

  function confirmDemo(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (time && name.trim() && phone.trim()) setConfirmed(true);
  }

  return (
    <main className="demo-page">
      <header className="demo-header container"><Link href="/" className="demo-back">← Voltar</Link><Brand /><span className="demo-header-note">DEMONSTRAÇÃO</span></header>
      <div className="demo-disclaimer container"><span>Prévia interativa · nenhuma reserva real será criada</span><span className={`catalog-status catalog-status-${catalogStatus}`} aria-live="polite">{catalogStatus === "connected" ? "CATÁLOGO SUPABASE" : catalogStatus === "loading" ? "CONECTANDO" : catalogStatus === "unavailable" ? "CATÁLOGO INDISPONÍVEL" : "DADOS DE EXEMPLO"}</span></div>
      <section className="booking-layout container">
        <div className="booking-copy"><span className="eyebrow">BARBEARIA EXEMPLO · BRASÍLIA</span><h1>Um bom corte<br />começa com<br /><em>um bom horário.</em></h1><p>Escolha o serviço e encontre um horário que encaixe no seu dia. Na versão completa, você também pode marcar pelo WhatsApp.</p><div className="shop-details"><span>⌖ {shopLocation || "Brasília"}</span><span>◷ Ter–Sáb · 09h às 19h</span></div></div>
        <form className="booking-card" onSubmit={confirmDemo}>
          {!confirmed ? <>
            <div className="booking-card-head"><div><span className="eyebrow">AGENDAMENTO ONLINE</span><h2>Escolha seu horário</h2></div><span className="step-count">01 <i>/</i> 03</span></div>
            <fieldset className="booking-field"><legend>1. Qual serviço?</legend><div className="service-options">{services.map((item) => <button className={`service-option ${service === item.name ? "selected" : ""}`} type="button" aria-pressed={service === item.name} onClick={() => setService(item.name)} key={item.name}><span className="service-radio">{service === item.name ? "●" : "○"}</span><span className="service-info"><b>{item.name}</b><small>{formatDuration(item.durationMinutes)}</small></span><strong>{formatPrice(item.priceCents)}</strong></button>)}</div></fieldset>
            <fieldset className="booking-field"><legend>2. Quando é melhor?</legend><div className="day-options">{["Hoje", "Amanhã", "Sexta, 2"].map((item) => <button type="button" className={`day-option ${day === item ? "selected" : ""}`} aria-pressed={day === item} onClick={() => { setDay(item); setTime(null); }} key={item}><span>{item}</span><small>{item === "Hoje" ? "29 dez" : item === "Amanhã" ? "30 dez" : "02 jan"}</small></button>)}</div><div className="time-options">{times.map((item) => <button type="button" className={`time-option ${time === item ? "selected" : ""}`} aria-pressed={time === item} onClick={() => setTime(item)} key={item}>{item}</button>)}</div></fieldset>
            <fieldset className="booking-field customer-fields"><legend>3. Seus dados</legend><label>Seu nome<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Como podemos te chamar?" required /></label><label>WhatsApp<input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="(61) 99999-9999" inputMode="tel" required /></label><label className="consent"><input type="checkbox" required /><span>Quero receber a confirmação e o lembrete do horário pelo WhatsApp.</span></label></fieldset>
            <button className="button button-dark booking-submit" disabled={!time}>Confirmar horário <span aria-hidden="true">↗</span></button>
            <p className="booking-privacy">Ao continuar, você concorda com o uso dos seus dados para este agendamento.</p>
          </> : <div className="booking-success"><span className="success-check">✓</span><span className="eyebrow">PRÉVIA DE CONFIRMAÇÃO</span><h2>Fechou, {name.split(" ")[0]}.</h2><p>Na versão conectada, sua reserva de <strong>{service}</strong> para <strong>{day.toLowerCase()} às {time}</strong> seria confirmada por WhatsApp.</p><div className="success-detail"><span>WHATSAPP</span><b>{phone}</b></div><div className="success-detail"><span>LEMBRETE</span><b>1 hora antes do horário</b></div><button type="button" className="text-link" onClick={() => { setConfirmed(false); setTime(null); }}>Fazer outra demonstração ↺</button></div>}
        </form>
      </section>
      <footer className="demo-footer container"><span>Prévia DigiBarber</span><span>{catalogStatus === "connected" ? "Serviços do Supabase · nenhuma reserva foi gravada." : "Serviços de exemplo · nenhuma reserva foi gravada."}</span><Link href="/">Conhecer o DigiBarber ↗</Link></footer>
    </main>
  );
}
