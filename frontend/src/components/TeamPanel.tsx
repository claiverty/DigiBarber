"use client";

import { getActiveBarbershopHeaders } from "@/lib/team-api";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import Brand from "@/components/Brand";
import { getFirebaseAuth, isFirebaseClientConfigured } from "@/lib/firebase-client";
import TeamBookingForm from "@/components/TeamBookingForm";
import TeamBookingEditForm from "@/components/TeamBookingEditForm";
import TeamBlockForm from "@/components/TeamBlockForm";
import TeamCustomersPanel from "@/components/TeamCustomersPanel";
import TeamBookingPolicyPanel from "@/components/TeamBookingPolicyPanel";
import TeamBookingAuditPanel from "@/components/TeamBookingAuditPanel";
import TeamShopProfilePanel from "@/components/TeamShopProfilePanel";
import TeamServicesPanel from "@/components/TeamServicesPanel";
import TeamStaffManagementPanel from "@/components/TeamStaffManagementPanel";
import TeamAiProviderPanel from "@/components/TeamAiProviderPanel";
import TeamWorkspaceSidebar, { getTeamNavigationGroups, teamPanelCopy, type TeamPanelSection } from "@/components/TeamWorkspaceSidebar";

type TeamRole = "owner" | "manager" | "barber";
type TeamShop = { slug: string; name: string; role: TeamRole; barberId: string | null; isDemo: boolean };
type TeamSession = { email: string; role: TeamRole; barberId: string | null; shopSlug: string; isDemo: boolean };
type Shift = { weekday: number; opensAt: string; closesAt: string };
type StaffMember = { id: string; name: string; isActive: boolean; shifts: Shift[] };
type WhatsAppNotificationState = {
  queueStatus: "pending" | "processing" | "sent" | "cancelled" | "failed";
  deliveryStatus: "accepted" | "server_ack" | "delivered" | "read" | "failed" | null;
};
type Appointment = {
  id: string;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  barberId: string;
  barberName: string;
  startsAt: string;
  endsAt: string;
  status: "pending" | "confirmed" | "cancelled";
  whatsappConsent: boolean;
  whatsappNotifications: {
    confirmation?: WhatsAppNotificationState;
    reminder?: WhatsAppNotificationState;
  };
};
type ScheduleBlock = {
  id: string;
  barberId: string | null;
  barberName: string;
  startsAt: string;
  endsAt: string;
  reason: "time_off" | "delay" | "meeting" | "maintenance" | "other" | "shop_closure";
  note: string;
};
type SchedulePayload = { appointments: Appointment[]; staff: StaffMember[]; blocks: ScheduleBlock[] };
type NotificationFailure = {
  id: string;
  type: "confirmation" | "reminder";
  customerName: string;
  serviceName: string;
  barberName: string;
  startsAt: string;
  attempts: number;
  failureCode: string;
  updatedAt: string;
};
type NotificationOverview = { enabled: boolean; failures: NotificationFailure[] };
type NotificationPreview = { type: "confirmation" | "reminder"; message: string; simulated: true };
type EvolutionStatus = {
  provider: "Evolution API";
  configured: boolean;
  state: "not_configured" | "not_created" | "disconnected" | "awaiting_qr" | "connected" | "license_required" | "invalid_key" | "unavailable";
  detail: string;
  qr: string | null;
};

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
const blockReasonLabels: Record<ScheduleBlock["reason"], string> = {
  time_off: "Folga",
  delay: "Atraso",
  meeting: "Reunião",
  maintenance: "Manutenção",
  other: "Outro motivo",
  shop_closure: "Feriado / fechamento",
};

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

function formatBlockTime(block: ScheduleBlock) {
  return block.reason === "shop_closure"
    ? "Dia inteiro"
    : `${formatTime(block.startsAt)}–${formatTime(block.endsAt)}`;
}

function formatTimestampDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "long",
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

function getWeekDates(value: string) {
  if (!value) return [];
  const [year, month, day] = value.split("-").map(Number);
  const monday = new Date(Date.UTC(year, month - 1, day, 12));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
}

function formatWeekDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(new Date(Date.UTC(year, month - 1, day, 15)));
}

function formatNotificationDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function notificationFailureLabel(code: string) {
  if (code === "delivery_unknown") return "Entrega sem confirmação; confira antes de reenviar.";
  if (code === "invalid_recipient") return "Telefone fora do formato aceito.";
  if (code === "invalid_key") return "Chave da Evolution recusada.";
  if (code === "license_required") return "Ativação da Evolution pendente.";
  if (code === "rate_limited") return "Limite temporário da Evolution.";
  if (code === "not_configured") return "Evolution sem configuração completa.";
  return "A Evolution recusou a mensagem.";
}

function deliveryStatusLabel(notification: WhatsAppNotificationState) {
  if (notification.queueStatus === "cancelled") return "cancelada";
  if (notification.queueStatus === "failed" || notification.deliveryStatus === "failed") return "falhou";
  if (notification.queueStatus === "pending") return "na fila";
  if (notification.queueStatus === "processing") return "enviando";
  if (notification.deliveryStatus === "read") return "lida";
  if (notification.deliveryStatus === "delivered") return "entregue";
  if (notification.deliveryStatus === "server_ack") return "recebida pelo servidor";
  return "aceita pela Evolution";
}

function whatsappDeliverySummary(appointment: Appointment) {
  if (appointment.status === "pending") return "Notificações após confirmação da equipe";
  const parts = [
    appointment.whatsappNotifications.confirmation
      ? `Confirmação ${deliveryStatusLabel(appointment.whatsappNotifications.confirmation)}`
      : null,
    appointment.whatsappNotifications.reminder
      ? `Lembrete ${deliveryStatusLabel(appointment.whatsappNotifications.reminder)}`
      : null,
  ].filter((part): part is string => part !== null);
  return parts.join(" · ") || "Sem notificações registradas";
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

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function makeBarbershopSlug(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

export default function TeamPanel() {
  const configured = isFirebaseClientConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<TeamSession | null>(null);
  const [shops, setShops] = useState<TeamShop[]>([]);
  const [selectedShopSlug, setSelectedShopSlug] = useState("");
  const [creatingShop, setCreatingShop] = useState(false);
  const [newShopName, setNewShopName] = useState("");
  const [newShopCity, setNewShopCity] = useState("");
  const [newShopSlug, setNewShopSlug] = useState("");
  const [shopCreateBusy, setShopCreateBusy] = useState(false);
  const [activeSection, setActiveSection] = useState<TeamPanelSection>("agenda");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [scheduleDate, setScheduleDate] = useState("");
  const [agendaView, setAgendaView] = useState<"day" | "week">("day");
  const [showBookingForm, setShowBookingForm] = useState(false);
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [schedule, setSchedule] = useState<SchedulePayload>({ appointments: [], staff: [], blocks: [] });
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const [auditRevision, setAuditRevision] = useState(0);
  const [weekSchedules, setWeekSchedules] = useState<Record<string, SchedulePayload>>({});
  const [weekBusy, setWeekBusy] = useState(false);
  const [weekError, setWeekError] = useState("");
  const [weekRefresh, setWeekRefresh] = useState(0);
  const [staffFilter, setStaffFilter] = useState("all");
  const [editorStaffId, setEditorStaffId] = useState("");
  const [editorShifts, setEditorShifts] = useState<Shift[]>([]);
  const [savingHours, setSavingHours] = useState(false);
  const [notice, setNotice] = useState("");
  const [evolutionStatus, setEvolutionStatus] = useState<EvolutionStatus | null>(null);
  const [evolutionBusy, setEvolutionBusy] = useState(false);
  const [evolutionError, setEvolutionError] = useState("");
  const [notificationOverview, setNotificationOverview] = useState<NotificationOverview | null>(null);
  const [notificationError, setNotificationError] = useState("");
  const [notificationPreview, setNotificationPreview] = useState<NotificationPreview | null>(null);
  const [previewingNotificationType, setPreviewingNotificationType] = useState<NotificationPreview["type"] | null>(null);
  const [retryingNotificationId, setRetryingNotificationId] = useState<string | null>(null);

  useEffect(() => {
    setScheduleDate(todayInSaoPaulo());
    if (!configured) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    let authRevision = 0;
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      const currentRevision = ++authRevision;
      if (!mounted) return;
      setUser(nextUser);
      setSession(null);
      setShops([]);
      setSelectedShopSlug("");
      setAuthError("");
      setSchedule({ appointments: [], staff: [], blocks: [] });
      setAuthReady(!nextUser);
      setCreatingShop(false);
      if (!nextUser) return;

      try {
        const membership = await requestTeam<{ shops: TeamShop[] }>(nextUser, "/api/team/shops");
        if (!mounted || currentRevision !== authRevision) return;
        const availableShops = Array.isArray(membership.shops) ? membership.shops : [];
        setShops(availableShops);
        if (availableShops.length === 0) {
          setCreatingShop(true);
          setAuthReady(true);
          return;
        }
        const savedSlug = window.localStorage.getItem("digibarber:active-shop");
        const nextSlug = availableShops.find((shop) => shop.slug === savedSlug)?.slug ?? availableShops[0].slug;
        window.localStorage.setItem("digibarber:active-shop", nextSlug);
        setSelectedShopSlug(nextSlug);
        const nextSession = await requestTeam<TeamSession>(nextUser, "/api/team/session");
        if (mounted && currentRevision === authRevision) setSession(nextSession);
      } catch (error) {
        if (mounted && currentRevision === authRevision) setAuthError(getErrorMessage(error, "Não foi possível validar seu acesso."));
      } finally {
        if (mounted && currentRevision === authRevision) setAuthReady(true);
      }
    });

    return () => {
      mounted = false;
      authRevision += 1;
      unsubscribe();
    };
  }, [configured]);

  useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem("digibarber:team-menu") === "collapsed");
    } catch {
      setSidebarCollapsed(false);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    const syncSectionFromHash = () => {
      const requested = window.location.hash.slice(1) as TeamPanelSection;
      const allowed = getTeamNavigationGroups(session.role, session.isDemo).flatMap((group) => group.items.map((item) => item.id));
      setActiveSection(allowed.includes(requested) ? requested : "agenda");
    };
    syncSectionFromHash();
    window.addEventListener("hashchange", syncSectionFromHash);
    window.addEventListener("popstate", syncSectionFromHash);
    return () => {
      window.removeEventListener("hashchange", syncSectionFromHash);
      window.removeEventListener("popstate", syncSectionFromHash);
    };
  }, [session]);

  function navigateToSection(section: TeamPanelSection) {
    setActiveSection(section);
    if (typeof window !== "undefined") {
      const nextUrl = new URL(window.location.href);
      nextUrl.hash = section === "agenda" ? "" : section;
      if (nextUrl.hash !== window.location.hash) window.history.pushState(null, "", nextUrl);
    }
    setShowBookingForm(false);
    setShowBlockForm(false);
    setEditingAppointment(null);
    setNotice("");
  }

  function toggleSidebar() {
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem("digibarber:team-menu", next ? "collapsed" : "expanded");
      } catch {
        // A sidebar preference is optional when storage is unavailable.
      }
      return next;
    });
  }

  const loadSchedule = useCallback(async (
    currentUser: User,
    date: string,
    options: { quiet?: boolean } = {},
  ) => {
    if (!date) return;
    if (!options.quiet) setScheduleBusy(true);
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
      if (!options.quiet) setScheduleBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!user || !session || !scheduleDate) return;
    void loadSchedule(user, scheduleDate);
  }, [loadSchedule, scheduleDate, session, user]);

  useEffect(() => {
    if (!user || !session || !scheduleDate) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (agendaView === "week") {
        setWeekRefresh((current) => current + 1);
        return;
      }
      void loadSchedule(user, scheduleDate, { quiet: true });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [agendaView, loadSchedule, scheduleDate, session, user]);

  const weekDates = useMemo(() => getWeekDates(scheduleDate), [scheduleDate]);

  useEffect(() => {
    if (agendaView !== "week" || !user || !session || weekDates.length !== 7) return;
    let mounted = true;
    setWeekBusy(true);
    setWeekError("");
    setWeekSchedules({});
    void Promise.all(weekDates.map(async (date) => {
      const payload = await requestTeam<SchedulePayload>(
        user,
        `/api/team/schedule?date=${encodeURIComponent(date)}`,
      );
      return [date, payload] as const;
    }))
      .then((entries) => {
        if (mounted) setWeekSchedules(Object.fromEntries(entries));
      })
      .catch((error: unknown) => {
        if (mounted) setWeekError(getErrorMessage(error, "Não foi possível carregar a agenda da semana."));
      })
      .finally(() => {
        if (mounted) setWeekBusy(false);
      });
    return () => {
      mounted = false;
    };
  }, [agendaView, scheduleDate, session, user, weekDates, weekRefresh]);

  useEffect(() => {
    if (!user || session?.role !== "owner") {
      setEvolutionStatus(null);
      setEvolutionError("");
      return;
    }

    let mounted = true;
    const refreshEvolutionStatus = async () => {
      try {
        const status = await requestTeam<EvolutionStatus>(user, "/api/team/whatsapp");
        if (mounted) {
          setEvolutionStatus(status);
          setEvolutionError("");
        }
      } catch (error) {
        if (mounted) setEvolutionError(getErrorMessage(error, "Não foi possível consultar a Evolution API."));
      }
    };

    void refreshEvolutionStatus();
    const timer = window.setInterval(() => void refreshEvolutionStatus(), 15_000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [session?.role, user]);

  useEffect(() => {
    if (!user || session?.role !== "owner") {
      setNotificationOverview(null);
      setNotificationError("");
      return;
    }

    let mounted = true;
    const refreshNotifications = async () => {
      try {
        const overview = await requestTeam<NotificationOverview>(user, "/api/team/notifications");
        if (mounted) {
          setNotificationOverview(overview);
          setNotificationError("");
        }
      } catch (error) {
        if (mounted) setNotificationError(getErrorMessage(error, "Não foi possível consultar os envios do WhatsApp."));
      }
    };

    void refreshNotifications();
    const timer = window.setInterval(() => void refreshNotifications(), 30_000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [session?.role, user]);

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
  const visibleBlocks = useMemo(
    () => schedule.blocks.filter((block) => staffFilter === "all" || block.barberId === null || block.barberId === staffFilter),
    [schedule.blocks, staffFilter],
  );

  function openAppointmentEditor(appointment: Appointment) {
    setShowBookingForm(false);
    setShowBlockForm(false);
    setNotice("");
    setEditingAppointment(appointment);
  }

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

  function startCreatingShop() {
    setSession(null);
    setCreatingShop(true);
    setAuthError("");
    setNewShopName("");
    setNewShopCity("");
    setNewShopSlug("");
  }

  async function switchBarbershop(slug: string) {
    if (slug === "__new__") {
      startCreatingShop();
      return;
    }
    if (!user || !shops.some((shop) => shop.slug === slug)) return;

    window.localStorage.setItem("digibarber:active-shop", slug);
    setSelectedShopSlug(slug);
    setCreatingShop(false);
    setSession(null);
    setAuthError("");
    setSchedule({ appointments: [], staff: [], blocks: [] });
    setActiveSection("agenda");
    try {
      const nextSession = await requestTeam<TeamSession>(user, "/api/team/session");
      setSession(nextSession);
    } catch (error) {
      setAuthError(getErrorMessage(error, "Não foi possível abrir essa barbearia."));
    }
  }

  async function createBarbershop(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const slug = makeBarbershopSlug(newShopSlug);
    setShopCreateBusy(true);
    setAuthError("");
    try {
      const result = await requestTeam<{ shop: TeamShop }>(user, "/api/team/shops", {
        method: "POST",
        body: JSON.stringify({ name: newShopName.trim(), city: newShopCity.trim(), slug }),
      });
      const membership = await requestTeam<{ shops: TeamShop[] }>(user, "/api/team/shops");
      const availableShops = Array.isArray(membership.shops) ? membership.shops : [];
      setShops(availableShops);
      window.localStorage.setItem("digibarber:active-shop", result.shop.slug);
      setSelectedShopSlug(result.shop.slug);
      const nextSession = await requestTeam<TeamSession>(user, "/api/team/session");
      setSession(nextSession);
      setCreatingShop(false);
      setSchedule({ appointments: [], staff: [], blocks: [] });
      setNotice("Barbearia criada. Agora cadastre os serviços e profissionais da equipe.");
    } catch (error) {
      setAuthError(getErrorMessage(error, "Não foi possível criar a barbearia."));
    } finally {
      setShopCreateBusy(false);
    }
  }

  async function cancelAppointment(appointment: Appointment) {
    if (!user || !window.confirm(`Cancelar o horário de ${appointment.customerName}?`)) return;
    setNotice("");
    try {
      await requestTeam(user, "/api/team/bookings/cancel", {
        method: "POST",
        body: JSON.stringify({ bookingId: appointment.id }),
      });
      setAuditRevision((current) => current + 1);
      setNotice("Reserva cancelada; o horário voltou a ficar disponível.");
      if (agendaView === "week") setWeekRefresh((current) => current + 1);
      else await loadSchedule(user, scheduleDate);
    } catch (error) {
      const message = getErrorMessage(error, "Não foi possível cancelar a reserva.");
      if (agendaView === "week") setWeekError(message);
      else setScheduleError(message);
    }
  }

  async function confirmAppointment(appointment: Appointment) {
    if (!user || !window.confirm(`Confirmar o pedido de horário de ${appointment.customerName}?`)) return;
    setNotice("");
    try {
      await requestTeam(user, "/api/team/bookings/confirm", {
        method: "POST",
        body: JSON.stringify({ bookingId: appointment.id }),
      });
      setAuditRevision((current) => current + 1);
      setNotice("Pedido confirmado; o horário segue reservado.");
      if (agendaView === "week") setWeekRefresh((current) => current + 1);
      else await loadSchedule(user, scheduleDate);
    } catch (error) {
      const message = getErrorMessage(error, "Não foi possível confirmar o pedido.");
      if (agendaView === "week") setWeekError(message);
      else setScheduleError(message);
    }
  }

  async function deleteScheduleBlock(block: ScheduleBlock) {
    if (!user || !session) return;
    if (!window.confirm(`Remover o bloqueio de ${formatTimestampDate(block.startsAt)}?`)) return;
    try {
      await requestTeam(user, "/api/team/blocks/delete", {
        method: "POST",
        body: JSON.stringify({ blockId: block.id }),
      });
      setNotice("Bloqueio removido; os horários voltaram à disponibilidade.");
      if (agendaView === "week") setWeekRefresh((current) => current + 1);
      else await loadSchedule(user, scheduleDate);
    } catch (error) {
      const message = getErrorMessage(error, "Não foi possível remover o bloqueio.");
      if (agendaView === "week") setWeekError(message);
      else setScheduleError(message);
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

  async function connectEvolution() {
    if (!user) return;
    setEvolutionBusy(true);
    setEvolutionError("");
    try {
      const status = await requestTeam<EvolutionStatus>(user, "/api/team/whatsapp/connect", { method: "POST" });
      setEvolutionStatus(status);
    } catch (error) {
      setEvolutionError(getErrorMessage(error, "Não foi possível preparar o QR do WhatsApp."));
    } finally {
      setEvolutionBusy(false);
    }
  }

  async function retryNotification(notificationId: string) {
    if (!user || !notificationOverview?.enabled) return;
    setRetryingNotificationId(notificationId);
    setNotificationError("");
    try {
      await requestTeam(user, "/api/team/notifications/retry", {
        method: "POST",
        body: JSON.stringify({ notificationId }),
      });
      const overview = await requestTeam<NotificationOverview>(user, "/api/team/notifications");
      setNotificationOverview(overview);
    } catch (error) {
      setNotificationError(getErrorMessage(error, "Não foi possível repetir o envio."));
    } finally {
      setRetryingNotificationId(null);
    }
  }

  async function previewNotification(type: NotificationPreview["type"]) {
    if (!user) return;
    setPreviewingNotificationType(type);
    setNotificationError("");
    try {
      const preview = await requestTeam<NotificationPreview>(
        user,
        `/api/team/notifications/preview?type=${encodeURIComponent(type)}`,
      );
      setNotificationPreview(preview);
    } catch (error) {
      setNotificationError(getErrorMessage(error, "Não foi possível montar a prévia da mensagem."));
    } finally {
      setPreviewingNotificationType(null);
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
  const evolutionStateLabel = evolutionStatus?.state === "connected"
    ? "Conectado"
    : evolutionStatus?.state === "license_required"
      ? "Ativação pendente"
      : evolutionStatus?.state === "unavailable"
        ? "API indisponível"
        : evolutionStatus?.state === "invalid_key"
          ? "Chave inválida"
          : evolutionStatus?.state === "not_configured"
            ? "Não configurado"
            : evolutionStatus?.state === "awaiting_qr"
              ? "Aguardando QR"
              : "Desconectado";

  return (
    <div className={`team-content ${user && session ? "team-content-authenticated" : "container"}`}>
      {!(user && session) && (
        <header className="site-header team-public-header">
          <Brand />
          <Link className="demo-back" href="/">Voltar ao site</Link>
        </header>
      )}
      {!(user && session) && (
        <div className="team-intro">
          <div>
            <span className="eyebrow">PAINEL DA BARBEARIA</span>
            <h1>Gestão da barbearia.</h1>
            <p>Agenda, clientes e configurações da operação em um só lugar.</p>
          </div>
          {user && (
            <button className="button team-signout" type="button" onClick={() => void signOutFromTeam()}>
              Sair
            </button>
          )}
        </div>
      )}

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

      {user && creatingShop && (
        <section className="team-card team-shop-onboarding">
          <span className="eyebrow">NOVA BARBEARIA</span>
          <h2>{shops.length === 0 ? "Comece pela sua barbearia." : "Adicione outra barbearia."}</h2>
          <p>Cada barbearia terá agenda, equipe, clientes e configurações separados. Depois de criar, você já entra no painel para cadastrar os serviços e profissionais.</p>
          <form className="team-shop-create-form" onSubmit={createBarbershop}>
            <label>
              Nome da barbearia
              <input
                value={newShopName}
                onChange={(event) => {
                  const value = event.target.value;
                  setNewShopName(value);
                  setNewShopSlug(makeBarbershopSlug(value));
                }}
                maxLength={80}
                autoComplete="organization"
                required
              />
            </label>
            <label>
              Cidade <span>(opcional)</span>
              <input value={newShopCity} onChange={(event) => setNewShopCity(event.target.value)} maxLength={80} autoComplete="address-level2" />
            </label>
            <label>
              Endereço público para agendamentos
              <div className="team-shop-slug-input"><span>/barbearia/?slug=</span><input value={newShopSlug} onChange={(event) => setNewShopSlug(makeBarbershopSlug(event.target.value))} minLength={3} maxLength={48} pattern="[a-z0-9]+(-[a-z0-9]+)*" required /></div>
            </label>
            <div className="team-shop-create-actions">
              {shops.length > 0 && <button className="button button-light" type="button" onClick={() => { setCreatingShop(false); void switchBarbershop(selectedShopSlug); }}>Voltar ao painel</button>}
              <button className="button button-dark" type="submit" disabled={shopCreateBusy || !apiBase}>
                {shopCreateBusy ? "Criando…" : "Criar barbearia"}<span aria-hidden="true">↗</span>
              </button>
            </div>
          </form>
          <p className="team-shop-public-link">O endereço ficará assim: <strong>/barbearia/?slug={newShopSlug || "sua-barbearia"}</strong></p>
          {authError && <p className="team-message team-message-error" role="alert">{authError}</p>}
        </section>
      )}

      {user && !session && !creatingShop && authError && (
        <section className="team-card team-auth-card">
          <span className="team-icon team-icon-error" aria-hidden="true">!</span>
          <h2>Acesso ainda não liberado.</h2>
          <p>{authError}</p>
          <p className="team-hint">A sessão Google está ativa, mas apenas e-mails cadastrados para esta equipe podem abrir a agenda.</p>
          <button className="button button-dark" type="button" onClick={() => void signOutFromTeam()}>Sair da conta</button>
        </section>
      )}

      {user && session && (
        <div className={`team-workspace ${sidebarCollapsed ? "is-nav-collapsed" : ""}`}>
          <TeamWorkspaceSidebar
            activeSection={activeSection}
            role={session.role}
            shops={shops}
            selectedShopSlug={selectedShopSlug}
            isDemoShop={session.isDemo}
            name={user.displayName?.trim() || session.email.split("@")[0] || session.email}
            email={session.email}
            collapsed={sidebarCollapsed}
            onToggleCollapsed={toggleSidebar}
            onNavigate={navigateToSection}
            onShopChange={(slug) => void switchBarbershop(slug)}
            onSignOut={() => void signOutFromTeam()}
          />

          <section className="team-workspace-main" aria-labelledby="team-workspace-title">
            <header className="team-workspace-heading">
              <div>
                <span className="eyebrow">{teamPanelCopy[activeSection].group}</span>
                <h1 id="team-workspace-title">{teamPanelCopy[activeSection].label}</h1>
              </div>
            </header>

            <div className="team-workspace-panel">
          {notice && <p className="team-message team-message-success" role="status">{notice}</p>}
          {activeSection === "agenda" && (
            <>
          <section className="team-toolbar" aria-label="Controles da agenda">
            <div className="team-filters">
              <div className="team-view-switch" role="group" aria-label="Período da agenda">
                <button type="button" aria-pressed={agendaView === "day"} onClick={() => setAgendaView("day")}>Dia</button>
                <button type="button" aria-pressed={agendaView === "week"} onClick={() => setAgendaView("week")}>Semana</button>
              </div>
              <label>
                Data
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
            <button className="button button-dark team-new-booking" type="button" onClick={() => { setEditingAppointment(null); setShowBlockForm(false); setShowBookingForm((current) => !current); }}>
              {showBookingForm ? "Fechar formulário" : "+ Novo agendamento"}
            </button>
            <button className="team-new-block" type="button" onClick={() => { setEditingAppointment(null); setShowBookingForm(false); setShowBlockForm((current) => !current); }}>
              {showBlockForm ? "Fechar bloqueio" : "Bloquear período"}
            </button>
          </section>

          {showBookingForm && (
            <TeamBookingForm
              user={user}
              session={session}
              onClose={() => setShowBookingForm(false)}
              onCreated={(date) => {
                setAuditRevision((current) => current + 1);
                setNotice("Reserva criada e adicionada à agenda.");
                if (date !== scheduleDate) setScheduleDate(date);
                else if (agendaView === "week") setWeekRefresh((current) => current + 1);
                else void loadSchedule(user, date);
              }}
            />
          )}
          {showBlockForm && (
            <TeamBlockForm
              user={user}
              session={session}
              staff={schedule.staff}
              onClose={() => setShowBlockForm(false)}
              onCreated={(date, isShopClosure) => {
                setNotice(isShopClosure ? "Fechamento da barbearia adicionado à agenda." : "Bloqueio adicionado à agenda.");
                if (date !== scheduleDate) setScheduleDate(date);
                else if (agendaView === "week") setWeekRefresh((current) => current + 1);
                else void loadSchedule(user, date);
              }}
            />
          )}
          {editingAppointment && user && (
            <TeamBookingEditForm
              key={editingAppointment.id}
              user={user}
              appointment={editingAppointment}
              onClose={() => setEditingAppointment(null)}
              onUpdated={(date) => {
                setAuditRevision((current) => current + 1);
                setEditingAppointment(null);
                setNotice("Reserva atualizada na agenda.");
                const dateChanged = date !== scheduleDate;
                if (dateChanged) setScheduleDate(date);
                if (agendaView === "week") setWeekRefresh((current) => current + 1);
                else if (!dateChanged) void loadSchedule(user, date);
              }}
            />
          )}

          {agendaView === "day" && scheduleError && <p className="team-message team-message-error" role="alert">{scheduleError}</p>}
          {agendaView === "week" && weekError && <p className="team-message team-message-error" role="alert">{weekError}</p>}
            </>
          )}

          {activeSection === "whatsapp" && session.role === "owner" && (
            <section className="team-card team-whatsapp-card" aria-labelledby="team-whatsapp-title">
              <div className="team-section-heading">
                <div>
                  <span className="eyebrow">INTEGRAÇÃO DE MENSAGENS</span>
                  <h2 id="team-whatsapp-title">WhatsApp pela Evolution API</h2>
                </div>
                <span className={`team-status ${evolutionStatus?.state === "connected" ? "confirmed" : "cancelled"}`}>
                  {evolutionStateLabel}
                </span>
              </div>
              <p className="team-whatsapp-detail" role="status">
                {evolutionStatus?.detail ?? "Consultando o estado da integração…"}
              </p>
              {evolutionError && <p className="team-message team-message-error" role="alert">{evolutionError}</p>}
              {evolutionStatus?.state === "license_required" && (
                <p className="team-whatsapp-activation">
                  A ativação inicial é feita localmente no <a href="http://127.0.0.1:8080/manager/login" target="_blank" rel="noreferrer">Manager da Evolution</a>.
                </p>
              )}
              {evolutionStatus?.qr && (
                <div className="team-whatsapp-qr">
                  <img src={evolutionStatus.qr} alt="QR temporário para conectar o WhatsApp do DigiBarber" />
                  <p>No celular, abra WhatsApp → Dispositivos conectados → Conectar dispositivo. O QR expira em cerca de um minuto.</p>
                </div>
              )}
              <button
                className="button button-dark team-whatsapp-connect"
                type="button"
                onClick={() => void connectEvolution()}
                disabled={evolutionBusy || evolutionStatus?.state === "connected" || !evolutionStatus?.configured || evolutionStatus?.state === "license_required" || evolutionStatus?.state === "invalid_key" || evolutionStatus?.state === "unavailable"}
              >
                {evolutionBusy ? "Preparando QR…" : evolutionStatus?.qr ? "Atualizar QR" : evolutionStatus?.state === "connected" ? "WhatsApp conectado" : "Gerar QR de conexão"}
              </button>
              <p className="team-hint">O DigiBarber usa a Evolution API. Esta tela só gerencia a conexão; ela não envia mensagens de teste.</p>
              <div className="team-notification-queue" aria-live="polite">
                <p className="team-whatsapp-detail">
                  {notificationOverview?.enabled
                    ? "Confirmações e lembretes automáticos estão liberados para a fila."
                    : "Confirmações e lembretes automáticos estão pausados."}
                </p>
                <div className="team-notification-preview">
                  <p>Veja o texto com dados fictícios. A prévia não envia mensagens.</p>
                  <div className="team-notification-preview-actions">
                    <button
                      type="button"
                      onClick={() => void previewNotification("confirmation")}
                      disabled={previewingNotificationType !== null}
                    >
                      {previewingNotificationType === "confirmation" ? "Montando…" : "Prévia da confirmação"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void previewNotification("reminder")}
                      disabled={previewingNotificationType !== null}
                    >
                      {previewingNotificationType === "reminder" ? "Montando…" : "Prévia do lembrete"}
                    </button>
                  </div>
                  {notificationPreview && (
                    <blockquote className="team-notification-preview-message" aria-live="polite">
                      <small>Simulação · não enviada</small>
                      <p>{notificationPreview.message}</p>
                    </blockquote>
                  )}
                </div>
                {notificationError && <p className="team-message team-message-error" role="alert">{notificationError}</p>}
                {notificationOverview?.failures.map((failure) => (
                  <article className="team-notification-failure" key={failure.id}>
                    <div>
                      <strong>{failure.type === "confirmation" ? "Confirmação" : "Lembrete"} · {failure.customerName}</strong>
                      <p>{failure.serviceName} com {failure.barberName} · {formatNotificationDate(failure.startsAt)}</p>
                      <small>{notificationFailureLabel(failure.failureCode)} · {failure.attempts} tentativa(s)</small>
                    </div>
                    <button
                      className="team-notification-retry"
                      type="button"
                      onClick={() => void retryNotification(failure.id)}
                      disabled={!notificationOverview.enabled || retryingNotificationId === failure.id}
                    >
                      {retryingNotificationId === failure.id ? "Enfileirando…" : "Reenviar"}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}

          {activeSection === "ia" && session.role === "owner" && user && <TeamAiProviderPanel user={user} />}

          {activeSection === "equipe" && user && (session.role === "owner" || session.role === "manager") && (
            <TeamStaffManagementPanel
              user={user}
              onSaved={() => {
                void loadSchedule(user, scheduleDate);
                if (agendaView === "week") setWeekRefresh((current) => current + 1);
              }}
            />
          )}

          {(activeSection === "agenda" || activeSection === "equipe" || activeSection === "horarios") && (
          <div className={`team-dashboard-grid ${activeSection !== "agenda" || agendaView === "week" ? "is-week-view" : ""} ${activeSection === "agenda" ? "is-agenda-view" : ""}`}>
            {activeSection === "agenda" && (agendaView === "week" ? (
              <section className="team-card team-week-card" aria-labelledby="team-agenda-title">
                <div className="team-section-heading">
                  <div>
                    <span className="eyebrow">{weekDates[0] ? formatWeekDate(weekDates[0]) : ""} – {weekDates[6] ? formatWeekDate(weekDates[6]) : ""}</span>
                    <h2 id="team-agenda-title">Agenda da semana</h2>
                  </div>
                  <span className="team-count">
                    {weekDates.reduce((total, date) => total + (weekSchedules[date]?.appointments.filter((item) => item.status === "confirmed" && (staffFilter === "all" || item.barberId === staffFilter)).length ?? 0), 0)} horários
                  </span>
                </div>
                {weekBusy && <p className="team-empty">Atualizando a semana…</p>}
                {!weekBusy && (
                  <div className="team-week-grid">
                    {weekDates.map((date) => {
                      const appointments = (weekSchedules[date]?.appointments ?? [])
                        .filter((appointment) => staffFilter === "all" || appointment.barberId === staffFilter)
                        .sort((left, right) => left.startsAt.localeCompare(right.startsAt));
                      const blocks = (weekSchedules[date]?.blocks ?? [])
                        .filter((block) => staffFilter === "all" || block.barberId === null || block.barberId === staffFilter)
                        .sort((left, right) => left.startsAt.localeCompare(right.startsAt));
                      return (
                        <section className={`team-week-day ${date === scheduleDate ? "is-selected" : ""}`} key={date} aria-label={formatDateLabel(date)}>
                          <button className="team-week-day-heading" type="button" onClick={() => { setScheduleDate(date); setAgendaView("day"); }}>
                            <span>{formatWeekDate(date)}</span>
                            <small>{appointments.filter((item) => item.status === "confirmed").length} marcados · {appointments.filter((item) => item.status === "pending").length} aguardando</small>
                          </button>
                          {appointments.length === 0 && blocks.length === 0 ? (
                            <p className="team-week-empty">Livre</p>
                          ) : appointments.length > 0 ? (
                            <div className="team-week-appointments">
                              {appointments.map((appointment) => (
                                <article className={`team-week-appointment ${appointment.status === "cancelled" ? "is-cancelled" : ""}`} key={appointment.id}>
                                  <time>{formatTime(appointment.startsAt)}</time>
                                  <strong>{appointment.customerName}</strong>
                                  <span>{appointment.serviceName}</span>
                                  {staffFilter === "all" && <small>{appointment.barberName}</small>}
                                  <a href={`tel:${appointment.customerPhone}`}>{appointment.customerPhone}</a>
                                  {appointment.status !== "cancelled" && (
                                    <small className={`team-whatsapp-consent ${appointment.whatsappConsent ? "is-allowed" : "is-denied"}`}>
                                      WhatsApp {appointment.whatsappConsent ? "autorizado" : "sem aceite"}
                                    </small>
                                  )}
                                  {appointment.status !== "cancelled" && appointment.whatsappConsent && (
                                    <small className="team-whatsapp-delivery">{whatsappDeliverySummary(appointment)}</small>
                                  )}
                                  {appointment.status === "pending" && (
                                    <div className="team-week-appointment-actions">
                                      {session.role !== "barber" && <button type="button" onClick={() => void confirmAppointment(appointment)} aria-label={`Confirmar pedido de ${appointment.customerName}`}>Confirmar</button>}
                                      <button type="button" onClick={() => void cancelAppointment(appointment)} aria-label={`Cancelar pedido de ${appointment.customerName}`}>Cancelar</button>
                                    </div>
                                  )}
                                  {appointment.status === "confirmed" && (
                                    <div className="team-week-appointment-actions">
                                      <button type="button" onClick={() => openAppointmentEditor(appointment)} aria-label={`Editar horário de ${appointment.customerName}`}>
                                        Editar
                                      </button>
                                      <button type="button" onClick={() => void cancelAppointment(appointment)} aria-label={`Cancelar horário de ${appointment.customerName}`}>
                                        Cancelar
                                      </button>
                                    </div>
                                  )}
                                </article>
                              ))}
                            </div>
                          ) : null}
                          {blocks.map((block) => (
                            <article className="team-week-block" key={block.id}>
                              <strong>Bloqueado · {blockReasonLabels[block.reason]}</strong>
                              <span>{formatBlockTime(block)}</span>
                              {staffFilter === "all" && <small>{block.barberName}</small>}
                              {block.note && <small>{block.note}</small>}
                              {(session.role !== "barber" || block.barberId === session.barberId) && (
                                <button type="button" onClick={() => void deleteScheduleBlock(block)} aria-label="Remover bloqueio">
                                  Remover
                                </button>
                              )}
                            </article>
                          ))}
                        </section>
                      );
                    })}
                  </div>
                )}
              </section>
            ) : (
              <section className="team-card team-agenda-card" aria-labelledby="team-agenda-title">
                <div className="team-section-heading">
                  <div>
                    <span className="eyebrow">{formatDateLabel(scheduleDate)}</span>
                    <h2 id="team-agenda-title">Agenda do dia</h2>
                  </div>
                  <span className="team-count">{visibleAppointments.filter((item) => item.status === "confirmed").length} horários · {visibleAppointments.filter((item) => item.status === "pending").length} aguardando</span>
                </div>

                {scheduleBusy && <p className="team-empty">Atualizando a agenda…</p>}
                {!scheduleBusy && visibleAppointments.length === 0 && visibleBlocks.length === 0 && (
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
                            <span className={`team-status ${appointment.status}`}>
                              {appointment.status === "confirmed" ? "Confirmado" : appointment.status === "pending" ? "Aguardando confirmação" : "Cancelado"}
                            </span>
                          </div>
                          <p>{appointment.serviceName} <span>·</span> {appointment.barberName}</p>
                          <a href={`tel:${appointment.customerPhone}`} className="team-phone">{appointment.customerPhone}</a>
                          {appointment.status !== "cancelled" && (
                            <small className={`team-whatsapp-consent ${appointment.whatsappConsent ? "is-allowed" : "is-denied"}`}>
                              WhatsApp {appointment.whatsappConsent ? "autorizado" : "sem aceite"}
                            </small>
                          )}
                          {appointment.status !== "cancelled" && appointment.whatsappConsent && (
                            <small className="team-whatsapp-delivery">{whatsappDeliverySummary(appointment)}</small>
                          )}
                        </div>
                        {appointment.status === "pending" && (
                          <div className="team-appointment-actions">
                            {session.role !== "barber" && <button className="team-cancel-button" type="button" onClick={() => void confirmAppointment(appointment)}>Confirmar</button>}
                            <button className="team-cancel-button" type="button" onClick={() => void cancelAppointment(appointment)}>Cancelar</button>
                          </div>
                        )}
                        {appointment.status === "confirmed" && (
                          <div className="team-appointment-actions">
                            <button className="team-cancel-button" type="button" onClick={() => openAppointmentEditor(appointment)} aria-label={`Editar horário de ${appointment.customerName}`}>
                              Editar
                            </button>
                            <button className="team-cancel-button" type="button" onClick={() => void cancelAppointment(appointment)} aria-label={`Cancelar horário de ${appointment.customerName}`}>
                              Cancelar
                            </button>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
                {!scheduleBusy && visibleBlocks.length > 0 && (
                  <div className="team-block-list" aria-label="Períodos bloqueados">
                    {visibleBlocks.map((block) => (
                      <article className="team-block-row" key={block.id}>
                        <div>
                          <strong>{blockReasonLabels[block.reason]} · {block.barberName}</strong>
                          <span>{formatBlockTime(block)}</span>
                          {block.note && <small>{block.note}</small>}
                        </div>
                        {(session.role !== "barber" || block.barberId === session.barberId) && (
                          <button className="team-cancel-button" type="button" onClick={() => void deleteScheduleBlock(block)} aria-label="Remover bloqueio">
                            Remover
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            ))}

            {(activeSection === "equipe" || activeSection === "horarios") && <section className="team-card team-hours-card" aria-labelledby="team-hours-title">
              <div className="team-section-heading">
                <div>
                  <span className="eyebrow">EXPEDIENTE SEMANAL</span>
                  <h2 id="team-hours-title">{canEditAllSchedules ? "Horários da equipe" : "Meu expediente"}</h2>
                </div>
                <span className="team-count">{canEditAllSchedules ? `${schedule.staff.length} profissionais` : "Seu horário"}</span>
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
            </section>}
          </div>
          )}
          {activeSection === "clientes" && user && (
            <TeamCustomersPanel
              user={user}
              canExport={session.role === "owner" || session.role === "manager"}
              onDataDeleted={() => {
                setAuditRevision((current) => current + 1);
                if (agendaView === "week") setWeekRefresh((current) => current + 1);
                else void loadSchedule(user, scheduleDate);
              }}
            />
          )}
          {activeSection === "barbearia" && user && (session.role === "owner" || session.role === "manager") && (
            <TeamShopProfilePanel user={user} />
          )}
          {activeSection === "servicos" && user && (session.role === "owner" || session.role === "manager") && <TeamServicesPanel user={user} />}
          {activeSection === "reservas" && user && (session.role === "owner" || session.role === "manager") && (
            <TeamBookingPolicyPanel user={user} />
          )}
          {activeSection === "atividade" && user && (session.role === "owner" || session.role === "manager") && (
            <TeamBookingAuditPanel user={user} refreshRevision={auditRevision} />
          )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
