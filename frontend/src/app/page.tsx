import Link from "next/link";
import Brand from "@/components/Brand";

const agenda = [
  { hour: "09:30", name: "Rafael M.", service: "Corte tradicional", barber: "com Lucas", state: "Confirmado" },
  { hour: "10:00", name: "Bruno S.", service: "Corte + barba", barber: "com André", state: "Confirmado" },
  { hour: "10:30", name: "Horário livre", service: "30 minutos disponíveis", barber: "", state: "Livre" },
];

function AgendaPreview() {
  return (
    <div className="agenda-window" role="img" aria-label="Prévia ilustrativa da agenda">
      <div className="window-topline"><span className="window-dots"><i /><i /><i /></span><span>agenda.digibarber.app</span><span className="live-tag"><b /> EXEMPLO</span></div>
      <div className="agenda-body">
        <div className="agenda-heading"><div><span className="eyebrow">QUARTA-FEIRA, 29 DEZ</span><h2>Bom dia, Lucas</h2></div><span className="avatar">LC</span></div>
        <div className="agenda-stats"><div><small>AGENDADOS</small><strong>08 <span>hoje</span></strong></div><div><small>PELO WHATSAPP</small><strong>05 <span className="stat-green">+2</span></strong></div></div>
        <div className="agenda-list">
          {agenda.map((item) => <div className={`agenda-item ${item.state === "Livre" ? "agenda-open" : ""}`} key={item.hour}>
            <time>{item.hour}</time><span className="agenda-line" /><div className="agenda-person"><strong>{item.name}</strong><small>{item.service}{item.barber ? ` ${item.barber}` : ""}</small></div><span className={`state-pill ${item.state === "Livre" ? "state-available" : ""}`}>{item.state}</span>
          </div>)}
        </div>
        <div className="assistant-note"><span className="sparkle">✳</span><p><strong>Exemplo de resposta do assistente.</strong><br />O próximo horário livre seria às 10:30.</p><span className="note-arrow">↗</span></div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <main>
      <header className="site-header container">
        <Brand />
        <nav className="main-nav" aria-label="Navegação principal"><a href="#como-funciona">Como funciona</a><a href="#recursos">Recursos</a></nav>
        <div className="home-header-actions">
          {process.env.NEXT_PUBLIC_TEAM_API_URL
            && process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
            && process.env.NEXT_PUBLIC_TEAM_AUTH_READY === "true" && (
            <Link className="button button-small team-header-link" href="/equipe/">Equipe</Link>
          )}
          <Link className="button button-dark button-small" href="/demo/">Ver demonstração <span aria-hidden="true">↗</span></Link>
        </div>
      </header>

      <section className="hero container">
        <div className="hero-copy">
          <div className="kicker"><span className="kicker-dot" /> A AGENDA DA SUA BARBEARIA, MAIS SIMPLES</div>
          <h1>Mais corte.<br /><em>Menos conversa</em><br />pra marcar.</h1>
          <p className="hero-description">Seus clientes escolhem um horário pelo site ou chamam no WhatsApp. A agenda fica em um só lugar — e a IA ajuda a cuidar do resto.</p>
          <div className="hero-actions"><Link className="button button-dark" href="/demo/">Experimentar a demonstração <span aria-hidden="true">↗</span></Link><a className="text-link" href="#como-funciona">Conhecer o DigiBarber <span aria-hidden="true">↓</span></a></div>
          <div className="hero-proof"><div className="proof-icon">✓</div><span>Feito para a rotina real de uma barbearia</span><span className="proof-divider" /><span>Site + WhatsApp</span></div>
        </div>
        <div className="hero-visual"><div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" /><div className="visual-caption"><span className="caption-dot" /> A AGENDA, EM TEMPO REAL</div><AgendaPreview /><div className="float-chip"><span className="float-icon">✳</span><span><b>Agendamento confirmado</b><small>WhatsApp · agora mesmo</small></span><span className="float-check">✓</span></div></div>
      </section>

      <section className="trust-strip"><div className="container trust-inner"><span>MENOS TEMPO NO CELULAR.</span><span className="trust-mark">✳</span><span>MAIS TEMPO NA CADEIRA.</span><span className="trust-spacer" /><span className="trust-small">DigiBarber organiza. Você manda bem no corte.</span></div></section>

      <section className="section-how container" id="como-funciona">
        <div className="section-intro"><span className="eyebrow">ROTINA ORGANIZADA, SEM COMPLICAÇÃO</span><h2>Seu atendimento flui.<br /><em>Sua agenda também.</em></h2><p>O cliente marca por onde preferir. Você acompanha cada horário sem alternar entre conversas, caderno e calendário.</p></div>
        <div className="feature-grid" id="recursos">
          <article className="feature-card"><span className="feature-number">01 / AGENDA</span><div className="feature-icon icon-calendar">▦</div><h3>Horário certo,<br />sem conflito.</h3><p>Serviços, duração e disponibilidade guiam os horários que aparecem para cada cliente.</p><span className="feature-arrow">↗</span></article>
          <article className="feature-card feature-highlight"><span className="feature-number">02 / WHATSAPP</span><div className="feature-icon icon-chat">◌</div><h3>Atendimento que<br />não deixa no vácuo.</h3><p>A IA consulta a agenda, responde dúvidas e ajuda o cliente a concluir a marcação.</p><span className="feature-arrow">↗</span></article>
          <article className="feature-card"><span className="feature-number">03 / LEMBRETES</span><div className="feature-icon icon-bell">◷</div><h3>Todo mundo<br />lembra do horário.</h3><p>Confirmação ao marcar e lembrete pelo WhatsApp uma hora antes.</p><span className="feature-arrow">↗</span></article>
        </div>
      </section>

      <section className="closing-cta"><div className="container cta-inner"><div><span className="eyebrow">UMA BARBEARIA BEM ORGANIZADA COMEÇA AQUI</span><h2>Pronto para conhecer<br />uma agenda mais leve?</h2></div><Link className="button button-cream" href="/demo/">Abrir demonstração <span aria-hidden="true">↗</span></Link></div></section>
      <footer className="site-footer container"><Brand /><span>© 2026 DigiBarber · Agenda inteligente para barbearias</span><a href="https://github.com/claiverty/DigiBarber/issues">Acompanhe o projeto ↗</a></footer>
      <div className="demo-ribbon">PRÉVIA DE INTERFACE · AGENDAMENTOS AINDA NÃO SÃO REAIS</div>
    </main>
  );
}
