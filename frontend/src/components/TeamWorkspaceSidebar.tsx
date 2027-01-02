"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import Brand from "@/components/Brand";
import { LogoutIcon, ProfileMenu } from "@/components/ui/profile-menu-clean";

export type TeamPanelSection =
  | "agenda"
  | "clientes"
  | "horarios"
  | "equipe"
  | "servicos"
  | "barbearia"
  | "reservas"
  | "whatsapp"
  | "ia"
  | "atividade";

type TeamRole = "owner" | "manager" | "barber";
type TeamNavigationItem = { id: TeamPanelSection; label: string; icon: string };
type TeamNavigationGroup = { label: string; items: TeamNavigationItem[] };

export const teamPanelCopy: Record<TeamPanelSection, { group: string; label: string }> = {
  agenda: { group: "OPERAÇÃO", label: "Agenda" },
  clientes: { group: "OPERAÇÃO", label: "Clientes" },
  horarios: { group: "MINHA ROTINA", label: "Meu expediente" },
  equipe: { group: "GESTÃO", label: "Equipe" },
  servicos: { group: "GESTÃO", label: "Serviços" },
  barbearia: { group: "GESTÃO", label: "Barbearia" },
  reservas: { group: "CONFIGURAÇÃO", label: "Reservas" },
  whatsapp: { group: "INTEGRAÇÕES", label: "WhatsApp" },
  ia: { group: "INTEGRAÇÕES", label: "Provedor de IA" },
  atividade: { group: "ACOMPANHAMENTO", label: "Atividade" },
};

export function getTeamNavigationGroups(role: TeamRole, isDemoShop = true): TeamNavigationGroup[] {
  const groups: TeamNavigationGroup[] = [
    {
      label: role === "barber" ? "Minha rotina" : "Operação",
      items: [
        { id: "agenda", label: "Agenda", icon: "agenda" },
        { id: "clientes", label: "Clientes", icon: "clientes" },
        ...(role === "barber" ? [{ id: "horarios" as const, label: "Meu expediente", icon: "horarios" }] : []),
      ],
    },
  ];

  if (role !== "barber") {
    groups.push({
      label: "Gestão",
      items: [
        { id: "equipe", label: "Equipe", icon: "equipe" },
        { id: "servicos", label: "Serviços", icon: "servicos" },
        { id: "barbearia", label: "Barbearia", icon: "barbearia" },
      ],
    });
    groups.push({
      label: "Configuração",
      items: [
        { id: "reservas", label: "Reservas", icon: "reservas" },
        ...(role === "owner" && isDemoShop ? [{ id: "whatsapp" as const, label: "WhatsApp", icon: "whatsapp" }] : []),
        ...(role === "owner" ? [{ id: "ia" as const, label: "Provedor de IA", icon: "ia" }] : []),
      ],
    });
    groups.push({
      label: "Acompanhamento",
      items: [{ id: "atividade", label: "Atividade", icon: "atividade" }],
    });
  }

  return groups;
}

function NavigationIcon({ name }: { name: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  let shape: ReactNode;

  switch (name) {
    case "agenda":
      shape = <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17M8 13h3M8 16.5h3M14 13h3" /></>;
      break;
    case "clientes":
      shape = <><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19.5c.5-3.4 2.2-5.1 5.5-5.1s5 1.7 5.5 5.1M16 5.2a3.1 3.1 0 0 1 0 5.9M17.1 14.4c2.1.6 3.2 2.2 3.4 5.1" /></>;
      break;
    case "horarios":
      shape = <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.2 2" /></>;
      break;
    case "equipe":
      shape = <><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.5-3.3 2.3-5 5.5-5s5 1.7 5.5 5M16 5.5a3 3 0 0 1 0 5.8M17.2 14.3c2.2.6 3.3 2.2 3.5 4.7" /></>;
      break;
    case "servicos":
      shape = <><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><path d="m8 7.5 12 10.8M8 16.5 13 12m2.3-2.1L20 5" /></>;
      break;
    case "barbearia":
      shape = <><path d="M4 20V5.5L12 3l8 2.5V20M8 20v-5h8v5M8.5 8h.1M15.5 8h.1M8.5 11h.1M15.5 11h.1" /></>;
      break;
    case "reservas":
      shape = <><path d="M4 7h16M7 12h10M10 17h4" /><circle cx="6" cy="7" r="1.4" /><circle cx="17" cy="12" r="1.4" /><circle cx="9" cy="17" r="1.4" /></>;
      break;
    case "whatsapp":
      shape = <><path d="M20.2 11.7a8.2 8.2 0 0 1-12.1 7.2l-4.3 1.2 1.2-4.1a8.3 8.3 0 1 1 15.2-4.3Z" /><path d="M8.5 8.2c.4-.4.9-.3 1.1.1l.8 1.5c.2.3.1.6-.2.9l-.5.5c.5 1 1.3 1.8 2.4 2.3l.5-.5c.3-.3.6-.4.9-.2l1.5.7c.4.2.5.7.2 1.1-.4.6-1.1 1-1.8.9-2.6-.4-5.5-3.2-5.9-5.9-.1-.6.3-1.2 1-1.4Z" /></>;
      break;
    case "ia":
      shape = <><path d="m12 3 1.4 5.6L19 10l-5.6 1.4L12 17l-1.4-5.6L5 10l5.6-1.4L12 3ZM19 16l.6 2.4L22 19l-2.4.6L19 22l-.6-2.4L16 19l2.4-.6L19 16ZM5 2l.5 2L7.5 4.5l-2 .5L5 7l-.5-2-2-.5 2-.5L5 2Z" /></>;
      break;
    default:
      shape = <><path d="M4 18.5V12M10 18.5V7M16 18.5V4M22 18.5H2" /></>;
  }

  return <svg aria-hidden="true" viewBox="0 0 24 24" className="team-nav-icon" {...common}>{shape}</svg>;
}

export default function TeamWorkspaceSidebar({
  activeSection,
  role,
  shops,
  selectedShopSlug,
  isDemoShop,
  name,
  email,
  collapsed,
  onToggleCollapsed,
  onNavigate,
  onShopChange,
  onSignOut,
}: {
  activeSection: TeamPanelSection;
  role: TeamRole;
  shops: Array<{ slug: string; name: string }>;
  selectedShopSlug: string;
  isDemoShop: boolean;
  name: string;
  email: string;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (section: TeamPanelSection) => void;
  onShopChange: (slug: string) => void;
  onSignOut: () => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const groups = getTeamNavigationGroups(role, isDemoShop);
  const activeItem = groups.flatMap((group) => group.items).find((item) => item.id === activeSection);
  const roleLabel = role === "owner" ? "Proprietário" : role === "manager" ? "Gerência" : "Profissional";
  const compact = collapsed && !mobileOpen;

  function navigate(section: TeamPanelSection) {
    onNavigate(section);
    setMobileOpen(false);
  }

  return (
    <div className="team-sidebar-shell">
      <button
        className="team-sidebar-mobile-trigger"
        type="button"
        aria-expanded={mobileOpen}
        aria-controls="team-sidebar-navigation"
        onClick={() => setMobileOpen((open) => !open)}
      >
        <svg className="team-sidebar-trigger-mark" aria-hidden="true" viewBox="0 0 20 20" fill="none">
          <path d="M3 5.5h14M3 10h14M3 14.5h14" />
        </svg>
        <span>Menu do painel</span>
        <span className="team-sidebar-trigger-current">{activeItem?.label ?? "Agenda"}</span>
      </button>

      {mobileOpen && (
        <button
          className="team-sidebar-backdrop"
          type="button"
          aria-label="Fechar menu do painel"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="team-sidebar-navigation"
        className={`team-sidebar ${collapsed && !mobileOpen ? "is-collapsed" : ""} ${mobileOpen ? "is-mobile-open" : ""}`}
        aria-label="Navegação do painel"
      >
        <div className="team-sidebar-brand">
          <Brand />
          <button
            className="team-sidebar-collapse"
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
          >
            <span aria-hidden="true">{collapsed ? "›" : "‹"}</span>
          </button>
          <button
            className="team-sidebar-mobile-close"
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Fechar menu do painel"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div className="team-sidebar-shop-switcher">
          <label htmlFor="team-active-shop">
            <span>BARBEARIA</span>
            <select
              id="team-active-shop"
              value={selectedShopSlug}
              onChange={(event) => onShopChange(event.target.value)}
              aria-label="Selecionar barbearia"
            >
              {shops.map((shop) => <option value={shop.slug} key={shop.slug}>{shop.name}</option>)}
              <option value="__new__">+ Nova barbearia</option>
            </select>
          </label>
          <Link className="team-sidebar-public-link" href={`/barbearia/?slug=${encodeURIComponent(selectedShopSlug)}`} target="_blank" rel="noreferrer">
            Link de agendamento <span aria-hidden="true">↗</span>
          </Link>
        </div>

        <nav className="team-sidebar-navigation" aria-label="Seções">
          {groups.map((group) => (
            <section className="team-sidebar-group" key={group.label}>
              <h2>{group.label}</h2>
              <ul>
                {group.items.map((item) => (
                  <li key={item.id}>
                    <button
                      className={`team-sidebar-item ${activeSection === item.id ? "is-active" : ""}`}
                      type="button"
                      onClick={() => navigate(item.id)}
                      aria-current={activeSection === item.id ? "page" : undefined}
                      aria-label={item.label}
                      title={collapsed && !mobileOpen ? item.label : undefined}
                    >
                      <NavigationIcon name={item.icon} />
                      <span>{item.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>

        <div className={`team-sidebar-account ${compact ? "is-compact" : ""}`}>
          {compact ? (
            <>
              <span className="team-sidebar-avatar" role="img" aria-label={`${name}, ${roleLabel}`}>{name.slice(0, 1).toUpperCase()}</span>
              <button className="team-sidebar-signout" type="button" onClick={onSignOut} aria-label="Sair do painel" title="Sair do painel">
                <LogoutIcon />
              </button>
            </>
          ) : (
            <ProfileMenu
              name={name}
              email={email}
              avatar={<span className="team-sidebar-profile-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
              items={[{ id: "sign-out", label: "Sair do painel", icon: <LogoutIcon />, onSelect: onSignOut }]}
            />
          )}
        </div>
      </aside>
    </div>
  );
}
