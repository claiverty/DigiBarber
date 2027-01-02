"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";

type Service = {
  id: string;
  name: string;
  durationMinutes: number;
  isActive: boolean;
};
type Staff = {
  id: string;
  name: string;
  isActive: boolean;
  loginEmail: string | null;
  panelAccessActive: boolean;
  serviceIds: string[];
};

const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");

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

export default function TeamStaffManagementPanel({
  user,
  onSaved,
}: {
  user: User;
  onSaved: () => void;
}) {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [name, setName] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let mounted = true;
    setBusy(true);
    setError("");
    void Promise.all([
      requestTeam<{ staff?: Staff[] }>(user, "/api/team/staff-management"),
      requestTeam<{ services?: Array<Service & { priceCents: number; sortOrder: number }> }>(user, "/api/team/services"),
    ])
      .then(([staffPayload, servicePayload]) => {
        if (!mounted) return;
        const nextStaff = Array.isArray(staffPayload.staff) ? staffPayload.staff : [];
        const nextServices = Array.isArray(servicePayload.services) ? servicePayload.services : [];
        setStaff(nextStaff);
        setServices(nextServices);
        const first = nextStaff[0];
        if (first) {
          setSelectedId(first.id);
          setName(first.name);
          setLoginEmail(first.loginEmail ?? "");
          setIsActive(first.isActive);
          setSelectedServices(first.serviceIds);
        } else {
          setSelectedId("");
          setName("");
          setLoginEmail("");
          setIsActive(true);
          setSelectedServices(nextServices.filter((service) => service.isActive).map((service) => service.id));
        }
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar a equipe.");
      })
      .finally(() => {
        if (mounted) setBusy(false);
      });
    return () => {
      mounted = false;
    };
  }, [user]);

  function startNewStaff() {
    setSelectedId("");
    setName("");
    setLoginEmail("");
    setIsActive(true);
    setSelectedServices(services.filter((service) => service.isActive).map((service) => service.id));
    setError("");
    setNotice("");
  }

  function selectMember(member: Staff) {
    setSelectedId(member.id);
    setName(member.name);
    setLoginEmail(member.loginEmail ?? "");
    setIsActive(member.isActive);
    setSelectedServices(member.serviceIds);
    setError("");
    setNotice("");
  }

  function toggleService(serviceId: string) {
    setSelectedServices((current) => current.includes(serviceId)
      ? current.filter((id) => id !== serviceId)
      : [...current, serviceId]);
  }

  async function saveStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (isActive && selectedServices.length === 0) {
      setError("Selecione pelo menos um serviço para um profissional ativo.");
      return;
    }
    setSaving(true);
    try {
      const payload = await requestTeam<{ staff: Staff }>(user, "/api/team/staff/save", {
        method: "POST",
        body: JSON.stringify({
          id: selectedId || null,
          name,
          loginEmail,
          isActive,
          serviceIds: selectedServices,
        }),
      });
      const saved = payload.staff;
      setStaff((current) => {
        const exists = current.some((member) => member.id === saved.id);
        const next = exists
          ? current.map((member) => member.id === saved.id ? saved : member)
          : [...current, saved];
        return next.sort((first, second) => first.name.localeCompare(second.name, "pt-BR"));
      });
      selectMember(saved);
      setNotice(saved.isActive
        ? "Profissional salvo. A agenda e os serviços já foram atualizados."
        : "Profissional desativado. As reservas existentes foram mantidas.");
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar o profissional.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="team-card team-staff-management-card" aria-labelledby="team-staff-management-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">PESSOAS E SERVIÇOS</span>
          <h2 id="team-staff-management-title">Equipe</h2>
        </div>
        <button className="team-service-new" type="button" onClick={startNewStaff}>+ Novo profissional</button>
      </div>
      {error && <p className="team-message team-message-error" role="alert">{error}</p>}
      {notice && <p className="team-message team-message-success" role="status">{notice}</p>}
      <div className="team-services-layout" aria-busy={busy || saving}>
        <div className="team-services-list" aria-label="Profissionais cadastrados">
          {busy && <p className="team-empty">Carregando equipe…</p>}
          {!busy && staff.length === 0 && <p className="team-empty">Nenhum profissional cadastrado.</p>}
          {!busy && staff.map((member) => (
            <button
              className={`team-service-option ${member.id === selectedId ? "is-selected" : ""}`}
              type="button"
              key={member.id}
              onClick={() => selectMember(member)}
              aria-pressed={member.id === selectedId}
            >
              <span className="team-service-option-copy">
                <strong>{member.name}</strong>
                <small>{member.loginEmail || "Sem acesso ao painel"}</small>
              </span>
              <span className={`team-status ${member.isActive ? "confirmed" : "cancelled"}`}>
                {member.isActive ? "Ativo" : "Inativo"}
              </span>
            </button>
          ))}
        </div>

        <form className="team-service-form team-staff-form" onSubmit={(event) => void saveStaff(event)}>
          <div className="team-service-form-heading">
            <div>
              <span className="eyebrow">{selectedId ? "EDITAR PROFISSIONAL" : "NOVO PROFISSIONAL"}</span>
              <h3>{selectedId ? name || "Profissional" : "Adicionar à equipe"}</h3>
            </div>
          </div>
          <label className="team-service-field">
            Nome
            <input type="text" maxLength={80} minLength={2} required value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome do profissional" />
          </label>
          <label className="team-service-field">
            E-mail da conta Google verificada
            <input type="email" maxLength={254} autoComplete="email" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} placeholder="nome@exemplo.com" />
          </label>
          <p className="team-staff-access-note">Sem convite por e-mail: a pessoa entra no painel quando usar uma conta Google verificada com este endereço. Deixe vazio para não dar acesso.</p>

          <fieldset className="team-staff-services">
            <legend>Serviços que pode atender</legend>
            {services.length === 0 && <p className="team-empty">Cadastre um serviço antes de ativar profissionais.</p>}
            {services.map((service) => (
              <label className={`team-staff-service-choice ${service.isActive ? "" : "is-disabled"}`} key={service.id}>
                <input
                  type="checkbox"
                  checked={service.isActive && selectedServices.includes(service.id)}
                  disabled={!service.isActive}
                  onChange={() => toggleService(service.id)}
                />
                <span><strong>{service.name}</strong><small>{service.durationMinutes} min{service.isActive ? "" : " · Inativo"}</small></span>
              </label>
            ))}
          </fieldset>

          <label className="team-service-active-toggle">
            <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
            <span>
              <strong>Profissional ativo</strong>
              <small>Desativar oculta novos horários e suspende o acesso ao painel sem apagar reservas.</small>
            </span>
          </label>
          <button className="button button-dark team-service-save" type="submit" disabled={busy || saving}>
            {saving ? "Salvando…" : selectedId ? "Salvar alterações" : "Adicionar profissional"}<span aria-hidden="true">↗</span>
          </button>
        </form>
      </div>
      <p className="team-customer-note">A equipe ativa aparece nos agendamentos de acordo com os serviços marcados. Os horários de trabalho são configurados no painel acima.</p>
    </section>
  );
}
