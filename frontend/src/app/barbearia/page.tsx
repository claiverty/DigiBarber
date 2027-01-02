"use client";

import { useEffect, useState } from "react";
import DemoPage from "@/app/demo/page";

export default function PublicBarbershopPage() {
  const [shopSlug, setShopSlug] = useState("");
  const [hasSlug, setHasSlug] = useState(false);

  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("slug")?.trim() ?? "";
    setShopSlug(slug);
    setHasSlug(true);
  }, []);

  if (!hasSlug) {
    return <main className="team-content container"><section className="team-card team-auth-card"><p>Carregando a barbearia…</p></section></main>;
  }

  if (!shopSlug) {
    return (
      <main className="team-content container">
        <section className="team-card team-auth-card">
          <span className="team-icon team-icon-error" aria-hidden="true">!</span>
          <h2>Este endereço está incompleto.</h2>
          <p>Peça à barbearia o link correto para abrir os agendamentos.</p>
        </section>
      </main>
    );
  }

  return <DemoPage shopSlug={shopSlug} />;
}
