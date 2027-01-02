"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import { useMemo, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";

type TeamSession = { email: string; role: "owner" | "manager" | "barber"; barberId: string | null };
type StaffMember = { id: string; name: string; isActive: boolean };
type BlockReason = "time_off" | "delay" | "meeting" | "maintenance" | "other" | "shop_closure";

const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");
const reasonOptions: Array<{ value: BlockReason; label: string }> = [
  { value: "time_off", label: "Folga" },
  { value: "delay", label: "Atraso" },
  { value: "meeting", label: "Reunião" },
  { value: "maintenance", label: "Manutenção" },
  { value: "other", label: "Outro motivo" },
  { value: "shop_closure", label: "Feriado / fechamento da barbearia" },
];

function shopCalendarDate(value: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function addCalendarDays(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 15));
  return date.toISOString().slice(0, 10);
}

function shopDayStart(value: string) {
  return new Date(`${value}T00:00:00-03:00`);
}

function localDateTimeValue(value: Date) {
  const part = (number: number) => String(number).padStart(2, "0");
  return `${value.getFullYear()}-${part(value.getMonth() + 1)}-${part(value.getDate())}T${part(value.getHours())}:${part(value.getMinutes())}`;
}

function initialPeriod() {
  const startsAt = new Date();
  startsAt.setSeconds(0, 0);
  startsAt.setMinutes(Math.ceil((startsAt.getMinutes() + 1) / 30) * 30);
  const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
  return { startsAt: localDateTimeValue(startsAt), endsAt: localDateTimeValue(endsAt) };
}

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

export default function TeamBlockForm({
  user,
  session,
  staff,
  onClose,
  onCreated,
}: {
  user: User;
  session: TeamSession;
  staff: StaffMember[];
  onClose: () => void;
  onCreated: (date: string, isShopClosure: boolean) => void;
}) {
  const initial = useMemo(initialPeriod, []);
  const [barberId, setBarberId] = useState(session.role === "barber" ? session.barberId ?? "" : "");
  const [startsAt, setStartsAt] = useState(initial.startsAt);
  const [endsAt, setEndsAt] = useState(initial.endsAt);
  const [reason, setReason] = useState<BlockReason>("meeting");
  const [closureStartDate, setClosureStartDate] = useState(() => addCalendarDays(shopCalendarDate(new Date()), 1));
  const [closureEndDate, setClosureEndDate] = useState(() => addCalendarDays(shopCalendarDate(new Date()), 1));
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(false);

  const availableStaff = staff.filter((member) => member.isActive);
  const isShopClosure = reason === "shop_closure";
  const today = shopCalendarDate(new Date());
  const minimumClosureDate = addCalendarDays(today, 1);
  const maximumClosureDate = addCalendarDays(today, 60);
  const maximumClosureEndDate = closureStartDate ? addCalendarDays(closureStartDate, 13) : maximumClosureDate;

  async function createBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let blockStartsAt: Date;
    let blockEndsAt: Date;
    if (isShopClosure) {
      if (!closureStartDate || !closureEndDate || closureEndDate < closureStartDate) {
        setError("Escolha a data inicial e final do fechamento.");
        return;
      }
      blockStartsAt = shopDayStart(closureStartDate);
      blockEndsAt = shopDayStart(addCalendarDays(closureEndDate, 1));
      if (blockEndsAt.getTime() - blockStartsAt.getTime() > 14 * 24 * 60 * 60 * 1000) {
        setError("O fechamento pode durar até 14 dias consecutivos.");
        return;
      }
    } else {
      if (!startsAt || !endsAt || new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
        setError("O fim do bloqueio precisa ser depois do início.");
        return;
      }
      blockStartsAt = new Date(startsAt);
      blockEndsAt = new Date(endsAt);
    }
    setSubmitting(true);
    setError("");
    try {
      await requestTeam(user, "/api/team/blocks/create", {
        method: "POST",
        body: JSON.stringify({
          barberId: isShopClosure ? null : barberId || null,
          startsAt: blockStartsAt.toISOString(),
          endsAt: blockEndsAt.toISOString(),
          reason,
          note: note.trim(),
        }),
      });
      setCreated(true);
      onCreated(isShopClosure ? closureStartDate : startsAt.slice(0, 10), isShopClosure);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Não foi possível salvar o bloqueio.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="team-card team-create-booking team-create-block" aria-labelledby="team-create-block-title">
      <div className="team-section-heading">
        <div>
          <span className="eyebrow">INDISPONIBILIDADE</span>
          <h2 id="team-create-block-title">Bloquear um período</h2>
        </div>
        <button className="team-create-booking-close" type="button" onClick={onClose}>Fechar</button>
      </div>

      {created ? (
        <div className="team-create-booking-success" role="status">
          <span className="team-status confirmed">{isShopClosure ? "Fechamento criado" : "Período bloqueado"}</span>
          <p>{isShopClosure ? "A barbearia inteira saiu da disponibilidade nas datas selecionadas." : "O horário já saiu da disponibilidade de reservas."}</p>
          <button className="team-create-booking-again" type="button" onClick={() => setCreated(false)}>Bloquear outro período</button>
        </div>
      ) : (
        <form className="team-create-booking-form" onSubmit={createBlock}>
          <label>
            {isShopClosure ? "Escopo" : "Profissional"}
            <select value={isShopClosure ? "" : barberId} onChange={(event) => { setBarberId(event.target.value); setError(""); }} required={session.role === "barber"} disabled={isShopClosure}>
              {session.role !== "barber" && <option value="">Todos os profissionais</option>}
              {availableStaff.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
            </select>
          </label>
          {isShopClosure ? (
            <>
              <label>
                Primeiro dia
                <input type="date" min={minimumClosureDate} max={maximumClosureDate} value={closureStartDate} onChange={(event) => {
                  const nextDate = event.target.value;
                  setClosureStartDate(nextDate);
                  if (closureEndDate < nextDate) setClosureEndDate(nextDate);
                  setError("");
                }} required />
              </label>
              <label>
                Último dia
                <input type="date" min={closureStartDate || minimumClosureDate} max={maximumClosureEndDate} value={closureEndDate} onChange={(event) => { setClosureEndDate(event.target.value); setError(""); }} required />
              </label>
            </>
          ) : (
            <>
              <label>
                Início
                <input type="datetime-local" value={startsAt} onChange={(event) => { setStartsAt(event.target.value); setError(""); }} required />
              </label>
              <label>
                Fim
                <input type="datetime-local" value={endsAt} onChange={(event) => { setEndsAt(event.target.value); setError(""); }} required />
              </label>
            </>
          )}
          <label>
            Motivo
            <select value={reason} onChange={(event) => {
              const nextReason = event.target.value as BlockReason;
              setReason(nextReason);
              if (nextReason === "shop_closure") setBarberId("");
              setError("");
            }}>
              {reasonOptions.filter((option) => session.role !== "barber" || option.value !== "shop_closure").map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          {isShopClosure && <p className="team-create-booking-note">O fechamento se aplica à equipe inteira, por até 14 dias. Reservas confirmadas no período precisam ser tratadas antes.</p>}
          <label>
            Observação
            <input type="text" maxLength={160} value={note} onChange={(event) => { setNote(event.target.value); setError(""); }} placeholder="Opcional" />
          </label>
          {error && <p className="team-message team-message-error" role="alert">{error}</p>}
          <button className="button button-dark team-create-booking-submit" type="submit" disabled={submitting}>
            {submitting ? "Salvando bloqueio…" : "Salvar bloqueio"}<span aria-hidden="true">↗</span>
          </button>
          <p className="team-create-booking-note">{isShopClosure
            ? "O banco impede o fechamento quando há reservas confirmadas ou outro bloqueio nas datas escolhidas."
            : "Bloqueios não podem cruzar reservas confirmadas ou outro bloqueio. A API também remove o período dos horários disponíveis."}</p>
        </form>
      )}
    </section>
  );
}
