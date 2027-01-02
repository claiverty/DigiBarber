"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";

type ShopProfile = {
  name: string;
  city: string;
  neighborhood: string;
  publicAddress: string;
  publicPhone: string;
  bookingInstructions: string;
};

const emptyProfile: ShopProfile = {
  name: "",
  city: "",
  neighborhood: "",
  publicAddress: "",
  publicPhone: "",
  bookingInstructions: "",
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
    throw new Error(payload?.error ?? "Não foi possível carregar o perfil da barbearia.");
  }
  return payload;
}

function fromApi(profile: Partial<ShopProfile> | undefined): ShopProfile {
  return {
    name: profile?.name ?? "",
    city: profile?.city ?? "",
    neighborhood: profile?.neighborhood ?? "",
    publicAddress: profile?.publicAddress ?? "",
    publicPhone: profile?.publicPhone ?? "",
    bookingInstructions: profile?.bookingInstructions ?? "",
  };
}

function validationMessage(profile: ShopProfile) {
  const phone = profile.publicPhone.replace(/\D/g, "");
  if (profile.name.trim().length < 2 || profile.name.trim().length > 80) return "O nome precisa ter entre 2 e 80 caracteres.";
  if (profile.city.length > 80 || profile.neighborhood.length > 80) return "Cidade e bairro podem ter até 80 caracteres.";
  if (profile.publicAddress.length > 180) return "O endereço pode ter até 180 caracteres.";
  if (profile.publicPhone.trim() && (phone.length < 10 || phone.length > 15)) return "Confira o telefone público da barbearia.";
  if (profile.bookingInstructions.length > 280) return "As instruções podem ter até 280 caracteres.";
  return "";
}

export default function TeamShopProfilePanel({ user }: { user: User }) {
  const [profile, setProfile] = useState(emptyProfile);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let mounted = true;
    setBusy(true);
    setError("");
    void requestTeam<{ profile?: ShopProfile }>(user, "/api/team/shop-profile")
      .then((payload) => {
        if (mounted && payload.profile) setProfile(fromApi(payload.profile));
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar o perfil.");
      })
      .finally(() => {
        if (mounted) setBusy(false);
      });
    return () => {
      mounted = false;
    };
  }, [user]);

  function updateField(field: keyof ShopProfile, value: string) {
    setProfile((current) => ({ ...current, [field]: value }));
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const message = validationMessage(profile);
    if (message) {
      setError(message);
      return;
    }

    setSaving(true);
    try {
      const payload = await requestTeam<{ profile: ShopProfile }>(user, "/api/team/shop-profile", {
        method: "POST",
        body: JSON.stringify(profile),
      });
      setProfile(fromApi(payload.profile));
      setNotice("Perfil público atualizado. A página de agendamento já usa os novos dados.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar o perfil.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="team-card team-shop-profile-card" aria-labelledby="team-shop-profile-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">PERFIL PÚBLICO</span>
          <h2 id="team-shop-profile-title">Dados da barbearia</h2>
        </div>
      </div>
      {error && <p className="team-message team-message-error" role="alert">{error}</p>}
      {notice && <p className="team-message team-message-success" role="status">{notice}</p>}
      <form className="team-shop-profile-form" onSubmit={(event) => void saveProfile(event)} aria-busy={busy || saving}>
        <label className="team-service-field team-shop-profile-wide">
          Nome da barbearia
          <input type="text" minLength={2} maxLength={80} required value={profile.name} onChange={(event) => updateField("name", event.target.value)} disabled={busy || saving} />
        </label>
        <div className="team-service-fields-row">
          <label className="team-service-field">
            Cidade
            <input type="text" maxLength={80} value={profile.city} onChange={(event) => updateField("city", event.target.value)} disabled={busy || saving} placeholder="Brasília" />
          </label>
          <label className="team-service-field">
            Bairro
            <input type="text" maxLength={80} value={profile.neighborhood} onChange={(event) => updateField("neighborhood", event.target.value)} disabled={busy || saving} placeholder="Asa Norte" />
          </label>
        </div>
        <label className="team-service-field team-shop-profile-wide">
          Endereço público
          <input type="text" maxLength={180} value={profile.publicAddress} onChange={(event) => updateField("publicAddress", event.target.value)} disabled={busy || saving} placeholder="Rua, número e complemento" />
        </label>
        <label className="team-service-field">
          Telefone público
          <input type="tel" inputMode="tel" autoComplete="tel" maxLength={24} value={profile.publicPhone} onChange={(event) => updateField("publicPhone", event.target.value)} disabled={busy || saving} placeholder="(61) 99999-9999" />
        </label>
        <label className="team-service-field team-shop-profile-wide">
          Instruções para chegar ou reservar
          <textarea maxLength={280} rows={3} value={profile.bookingInstructions} onChange={(event) => updateField("bookingInstructions", event.target.value)} disabled={busy || saving} placeholder="Ex.: entrada pela galeria, sala 12." />
        </label>
        <button className="button button-dark team-shop-profile-save" type="submit" disabled={busy || saving}>
          {busy ? "Carregando…" : saving ? "Salvando…" : "Salvar perfil público"}<span aria-hidden="true">↗</span>
        </button>
      </form>
      <p className="team-customer-note">Esses dados aparecem na página de agendamento. Não inclua informações privadas nas instruções.</p>
    </section>
  );
}
