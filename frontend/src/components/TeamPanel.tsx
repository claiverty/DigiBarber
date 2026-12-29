"use client";

import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getFirebaseAuth, isFirebaseClientConfigured } from "@/lib/firebase-client";

type TeamRole = "owner" | "manager" | "barber";
type TeamSession = { email: string; role: TeamRole; barberId: string | null };
type Shift = { weekday: number; opensAt: string; closesAt: string };
type StaffMember = { id: string; name: string; isActive: boolean; shifts: Shift[] };
type Appointment = {
  id: string;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  barberId: string;
  barberName: string;
  startsAt: string;
  endsAt: string;
  status: "confirmed" | "cancelled";
};
type SchedulePayload = { appointments: Appointment[]; staff: StaffMember[] };

const apiBase = (process.env.NEXT_PUBLIC_TEAM_API_URL || process.env.NEXT_PUBLIC_CATALOG_API_URL || "").replace(/\/$/, "");
const teamAuthReady = process.env.NEXT_PUBLIC_TEAM_AUTH_READY === "true";
const weekdays = [
  { value: 1, label: "Segunda" },
  { value: 2, label: "Terça" },
  { value: 3, label: "Quarta" },
  { value: 4, label: "Quinta" },
  { value: 5, label: "Sexta" },
  { value: 6, label: "Sábado" },
  { value: 7, label: "Domingo" },
];

function todayInSaoPaulo() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatDateLabel(value: string) {
  if (!value) return "Escolha uma data";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "long",
  }).format(new Date(Date.UTC(year, month - 1, day, 15)));
}

async function requestTeam<T>(user: User, path: string, init?: RequestInit): Promise<T> {
  if (!apiBase) throw new Error("A API da equipe não está configurada neste endereço.");
  const token = await user.getIdToken();
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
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

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default function TeamPanel() {
  const configured = isFirebaseClientConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<TeamSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [scheduleDate, setScheduleDate] = useState("");
  const [schedule, setSchedule] = useState<SchedulePayload>({ appointments: [], staff: [] });
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const [staffFilter, setStaffFilter] = useState("all");
  const [editorStaffId, setEditorStaffId] = useState("");
  const [editorShifts, setEditorShifts] = useState<Shift[]>([]);
  const [savingHours, setSavingHours] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setScheduleDate(todayInSaoPaulo());
    if (!configured) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!mounted) return;
      setUser(nextUser);
      setSession(null);
      setAuthError("");
      setSchedule({ appointments: [], staff: [] });
      setAuthReady(true);
      if (!nextUser) return;

      try {
        const nextSession = await requestTeam<TeamSession>(nextUser, "/api/team/session");
        if (mounted) setSession(nextSession);
      } catch (error) {
        if (mounted) setAuthError(getErrorMessage(error, "Não foi possível validar seu acesso."));
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [configured]);

  const loadSchedule = useCallback(async (currentUser: User, date: string) => {
    if (!date) return;
    setScheduleBusy(true);
    setScheduleError("");
    try {
      const payload = await requestTeam<SchedulePayload>(
        currentUser,
        `/api/team/schedule?date=${encodeURIComponent(date)}`,
      );
      setSchedule(payload);
      setEditorStaffId((current) =>
        current && payload.staff.some((staff) => staff.id === current)
          ? current
          : payload.staff[0]?.id ?? "",
      );
    } catch (error) {
      setScheduleError(getErrorMessage(error, "Não foi possível carregar a agenda."));
    } finally {
      setScheduleBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!user || !session || !scheduleDate) return;
    void loadSchedule(user, scheduleDate);
  }, [loadSchedule, scheduleDate, session, user]);

  const selectedEditorStaff = useMemo(
    () => schedule.staff.find((staff) => staff.id === editorStaffId) ?? null,
    [editorStaffId, schedule.staff],
  );

  useEffect(() => {
    setEditorShifts(selectedEditorStaff?.shifts.map((shift) => ({ ...shift })) ?? []);
  }, [selectedEditorStaff]);

  const visibleAppointments = useMemo(
    () => schedule.appointments.filter((appointment) => staffFilter === "all" || appointment.barberId === staffFilter),
    [schedule.appointments, staffFilter],
  );

  async function signIn() {
    setAuthBusy(true);
    setAuthError("");
    try {
      await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
    } catch (error) {
      setAuthError(getErrorMessage(error, "Não foi possível entrar com o Google."));
    } finally {
      setAuthBusy(false);
    }
  }

  async function signOutFromTeam() {
    await signOut(getFirebaseAuth());
    setSession(null);
    setAuthError("");
  }

  async function cancelAppointment(appointment: Appointment) {
    if (!user || !window.confirm(`Cancelar o horário de ${appointment.customerName}?`)) return;
    setNotice("");
    try {
      await requestTeam(user, "/api/team/bookings/cancel", {
        method: "POST",
        body: JSON.stringify({ bookingId: appointment.id }),
      });
      setNotice("Reserva cancelada; o horário voltou a ficar disponível.");
      await loadSchedule(user, scheduleDate);
    } catch (error) {
      setScheduleError(getErrorMessage(error, "Não foi possível cancelar a reserva."));
    }
  }

  async function saveWorkingHours() {
    if (!user || !selectedEditorStaff) return;
    setSavingHours(true);
    setNotice("");
    setScheduleError("");
    try {
      await requestTeam(user, "/api/team/schedules/replace", {
        method: "POST",
        body: JSON.stringify({ barberId: selectedEditorStaff.id, shifts: editorShifts }),
      });
      setNotice(`Expediente de ${selectedEditorStaff.name} atualizado.`);
      await loadSchedule(user, scheduleDate);
    } catch (error) {
      setScheduleError(getErrorMessage(error, "Não foi possível salvar o expediente."));
    } finally {
      setSavingHours(false);
    }
  }

  function updateShift(weekday: number, index: number, patch: Partial<Shift>) {
    setEditorShifts((current) => {
      const dayShifts = current.filter((shift) => shift.weekday === weekday);
      const target = dayShifts[index];
      if (!target) return current;
      const targetIndex = current.indexOf(target);
      return current.map((shift, shiftIndex) => shiftIndex === targetIndex ? { ...shift, ...patch } : shift);
    });
  }

  function addShift(weekday: number) {
    setEditorShifts((current) => [...current, { weekday, opensAt: "09:00", closesAt: "12:00" }]);
  }

  function removeShift(weekday: number, index: number) {
    setEditorShifts((current) => {
      const target = current.filter((shift) => shift.weekday === weekday)[index];
      return target ? current.filter((shift) => shift !== target) : current;
    });
  }

  const canEditAllSchedules = session?.role === "owner" || session?.role === "manager";
  const roleLabel = session?.role === "owner" ? "Proprietário" : session?.role === "manager" ? "Gerência" : "Profissional";

  return (
    <div className="team-content container">
      <div className="team-intro">
        <div>
          <span className="eyebrow">PAINEL DA BARBEARIA</span>
          <h1>Agenda da equipe.</h1>
          <p>Horários, profissionais e reservas do dia em um só lugar.</p>
        </div>
        {user && (
          <button className="button team-signout" type="button" onClick={() => void signOutFromTeam()}>
            Sair
          </button>
        )}
      </div>

      {!configured && (
        <section className="team-card team-auth-card">
          <span className="team-icon" aria-hidden="true">✳</span>
          <h2>O login da equipe está quase pronto.</h2>
          <p>Falta concluir o provedor Google no Firebase e inserir a configuração pública do app no ambiente local.</p>
        </section>
      )}

      {configured && !authReady && (
        <section className="team-card team-auth-card"><p>Verificando acesso…</p></section>
      )}

      {configured && authReady && !user && (
        <section className="team-card team-auth-card">
          <span className="team-icon" aria-hidden="true">✳</span>
          <h2>{teamAuthReady ? "Entre para abrir a agenda." : "O acesso da equipe está sendo preparado."}</h2>
          <p>{teamAuthReady
            ? "O painel é restrito à equipe. O acesso é validado no servidor depois da autenticação do Google."
            : "A agenda só será liberada depois de concluir o provedor Google e aplicar as permissões privadas no Supabase."}</p>
          {teamAuthReady && (
            <button className="button button-dark" type="button" onClick={() => void signIn()} disabled={authBusy || !apiBase}>
              {authBusy ? "Abrindo o Google…" : "Entrar com Google"}<span aria-hidden="true">↗</span>
            </button>
          )}
          {!apiBase && <p className="team-hint">A API do painel não está configurada neste endereço.</p>}
          {authError && <p className="team-message team-message-error" role="alert">{authError}</p>}
        </section>
      )}

      {user && !session && authError && (
        <section className="team-card team-auth-card">
          <span className="team-icon team-icon-error" aria-hidden="true">!</span>
          <h2>Acesso ainda não liberado.</h2>
          <p>{authError}</p>
          <p className="team-hint">A sessão Google está ativa, mas apenas e-mails cadastrados para esta equipe podem abrir a agenda.</p>
          <button className="button button-dark" type="button" onClick={() => void signOutFromTeam()}>Sair da conta</button>
        </section>
      )}

      {user && session && (
        <>
          <section className="team-toolbar" aria-label="Filtros da agenda">
            <div className="team-identity">
              <span className="team-identity-avatar" aria-hidden="true">{session.email.slice(0, 1).toUpperCase()}</span>
              <div><strong>{session.email}</strong><span>{roleLabel}</span></div>
            </div>
            <div className="team-filters">
              <label>
                Dia
                <input type="date" value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} />
              </label>
              <label>
                Profissional
                <select value={staffFilter} onChange={(event) => setStaffFilter(event.target.value)}>
                  <option value="all">Toda a equipe</option>
                  {schedule.staff.map((staff) => <option value={staff.id} key={staff.id}>{staff.name}</option>)}
                </select>
              </label>
            </div>
          </section>

          {scheduleError && <p className="team-message team-message-error" role="alert">{scheduleError}</p>}
          {notice && <p className="team-message team-message-success" role="status">{notice}</p>}

          <div className="team-dashboard-grid">
            <section className="team-card team-agenda-card" aria-labelledby="team-agenda-title">
              <div className="team-section-heading">
                <div>
                  <span className="eyebrow">{formatDateLabel(scheduleDate)}</span>
                  <h2 id="team-agenda-title">Agenda do dia</h2>
                </div>
                <span className="team-count">{visibleAppointments.filter((item) => item.status === "confirmed").length} horários</span>
              </div>

              {scheduleBusy && <p className="team-empty">Atualizando a agenda…</p>}
              {!scheduleBusy && visibleAppointments.length === 0 && (
                <div className="team-empty"><span aria-hidden="true">✳</span><p>Nenhum horário marcado para este dia.</p></div>
              )}
              {!scheduleBusy && visibleAppointments.length > 0 && (
                <div className="team-appointments">
                  {visibleAppointments.map((appointment) => (
                    <article className={`team-appointment ${appointment.status === "cancelled" ? "is-cancelled" : ""}`} key={appointment.id}>
                      <time className="team-appointment-time">{formatTime(appointment.startsAt)}</time>
                      <div className="team-appointment-main">
                        <div className="team-appointment-title">
                          <h3>{appointment.customerName}</h3>
                          <span className={`team-status ${appointment.status}`}>{appointment.status === "confirmed" ? "Confirmado" : "Cancelado"}</span>
                        </div>
                        <p>{appointment.serviceName} <span>·</span> {appointment.barberName}</p>
                        <a href={`tel:${appointment.customerPhone}`} className="team-phone">{appointment.customerPhone}</a>
                      </div>
                      {appointment.status === "confirmed" && (
                        <button className="team-cancel-button" type="button" onClick={() => void cancelAppointment(appointment)} aria-label={`Cancelar horário de ${appointment.customerName}`}>
                          Cancelar
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="team-card team-hours-card" aria-labelledby="team-hours-title">
              <div className="team-section-heading">
                <div>
                  <span className="eyebrow">EXPEDIENTE SEMANAL</span>
                  <h2 id="team-hours-title">Horários da equipe</h2>
                </div>
                <span className="team-count">{schedule.staff.length} profissionais</span>
              </div>

              {schedule.staff.length === 0 ? (
                <p className="team-empty">Nenhum profissional disponível.</p>
              ) : (
                <>
                  {canEditAllSchedules && (
                    <label className="team-staff-select">
                      Profissional
                      <select value={editorStaffId} onChange={(event) => setEditorStaffId(event.target.value)}>
                        {schedule.staff.map((staff) => <option key={staff.id} value={staff.id}>{staff.name}</option>)}
                      </select>
                    </label>
                  )}
                  <div className="team-hours-list">
                    {weekdays.map((weekday) => {
                      const dayShifts = editorShifts
                        .map((shift, index) => ({ shift, index }))
                        .filter(({ shift }) => shift.weekday === weekday.value);
                      return (
                        <div className="team-hours-day" key={weekday.value}>
                          <strong>{weekday.label}</strong>
                          <div className="team-hours-day-shifts">
                            {dayShifts.length === 0 && <span className="team-day-off">Folga</span>}
                            {dayShifts.map(({ shift, index }) => (
                              <div className="team-shift-row" key={`${weekday.value}-${index}`}>
                                <input aria-label={`${weekday.label}, início do período ${index + 1}`} type="time" value={shift.opensAt} onChange={(event) => updateShift(weekday.value, index, { opensAt: event.target.value })} />
                                <span>até</span>
                                <input aria-label={`${weekday.label}, fim do período ${index + 1}`} type="time" value={shift.closesAt} onChange={(event) => updateShift(weekday.value, index, { closesAt: event.target.value })} />
                                <button className="team-remove-shift" type="button" onClick={() => removeShift(weekday.value, index)} aria-label={`Remover período de ${weekday.label}`}>×</button>
                              </div>
                            ))}
                            <button className="team-add-shift" type="button" onClick={() => addShift(weekday.value)}>+ Período</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <button className="button button-dark team-save-hours" type="button" onClick={() => void saveWorkingHours()} disabled={savingHours || !selectedEditorStaff}>
                    {savingHours ? "Salvando…" : "Salvar expediente"}<span aria-hidden="true">↗</span>
                  </button>
                  <p className="team-hint">A equipe pode editar o próprio expediente; gerência e proprietário podem editar todos.</p>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
