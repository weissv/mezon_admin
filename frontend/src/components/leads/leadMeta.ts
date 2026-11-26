// src/components/leads/leadMeta.ts
// Подписи, цвета и форматирование для заявок
import type { BadgeVariant } from "../ui/Badge";
import type { LeadStatus } from "../../types/lead";

export const LEAD_STATUS_ORDER: LeadStatus[] = [
  "NEW",
  "CONTACTED",
  "MEETING_SCHEDULED",
  "MEETING_DONE",
  "ENROLLED",
  "LOST",
  "SPAM",
];

export const LEAD_STATUS_META: Record<
  LeadStatus,
  {
    label: string;
    /** Подпись фильтра (множественное число) */
    chip: string;
    /** Короткая подпись шага воронки в карточке */
    step: string;
    badge: BadgeVariant;
    dot: "accent" | "warning" | "success" | "danger" | "neutral";
    hint: string;
  }
> = {
  NEW: { label: "Новая", chip: "Новые", step: "Новая", badge: "default", dot: "accent", hint: "Ещё никто не связался" },
  CONTACTED: { label: "Связались", chip: "Связались", step: "Связались", badge: "warning", dot: "warning", hint: "Был первый контакт" },
  MEETING_SCHEDULED: { label: "Встреча назначена", chip: "Встреча", step: "Встреча", badge: "purple", dot: "warning", hint: "Ждём семью на встречу" },
  MEETING_DONE: { label: "Встреча прошла", chip: "После встречи", step: "После встречи", badge: "purple", dot: "warning", hint: "Решение за семьёй" },
  ENROLLED: { label: "Поступил", chip: "Поступили", step: "Поступил", badge: "success", dot: "success", hint: "Ребёнок зачислен" },
  LOST: { label: "Отказ", chip: "Отказ", step: "Отказ", badge: "danger", dot: "danger", hint: "Семья выбрала другое" },
  SPAM: { label: "Спам", chip: "Спам", step: "Спам", badge: "neutral", dot: "neutral", hint: "Не настоящая заявка" },
};

/** Шаги воронки по порядку (без исходов «отказ» и «спам») */
export const FUNNEL_STEPS: LeadStatus[] = ["NEW", "CONTACTED", "MEETING_SCHEDULED", "MEETING_DONE", "ENROLLED"];

export const CLOSED_STATUSES: LeadStatus[] = ["ENROLLED", "LOST", "SPAM"];

/** Заявка с сайта, которую ещё никто не взял: ей нужен ответ */
export const needsResponse = (lead: { status: LeadStatus; assigneeId: number | null }) =>
  lead.status === "NEW" && !lead.assigneeId;

/** Без ответа дольше этого — тревожный цвет */
export const RESPONSE_SLA_MINUTES = 15;

export const OPEN_STATUSES: LeadStatus[] = ["NEW", "CONTACTED", "MEETING_SCHEDULED", "MEETING_DONE"];

export const QUIZ_TIER_LABELS: Record<string, string> = {
  close: "Сильное совпадение ценностей",
  partial: "Частичное совпадение",
  different: "Возможно, другой формат",
};

export const LEAD_SOURCE_LABELS: Record<string, string> = {
  "Hero Screen": "Первый экран сайта",
  "Final Conversion Hub": "Форма внизу сайта",
};

export const CONTACT_METHOD_LABELS: Record<string, string> = {
  call: "Звонок",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
};

/** Быстрые сроки следующего шага (часы от «сейчас» или «N дней в 10:00») */
export const NEXT_ACTION_PRESETS: Array<{ label: string; at: () => Date }> = [
  { label: "Через 2 часа", at: () => new Date(Date.now() + 2 * 3600_000) },
  { label: "Завтра", at: () => dayAt(1, 10) },
  { label: "Через 3 дня", at: () => dayAt(3, 10) },
  { label: "Через неделю", at: () => dayAt(7, 10) },
];

function dayAt(days: number, hour: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date;
}

export const isOverdue = (value: string | null) => Boolean(value && new Date(value).getTime() < Date.now());

/** Сколько минут заявка ждёт без ответа */
export const waitingMinutes = (createdAt: string) => Math.round((Date.now() - new Date(createdAt).getTime()) / 60000);

/** Русское множественное число: plural(5, ["день", "дня", "дней"]) → «дней» */
export function plural(count: number, forms: [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

export function formatWaiting(minutes: number): string {
  if (minutes < 60) return `${Math.max(0, minutes)} мин`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч`;
  const days = Math.floor(hours / 24);
  return `${days} ${plural(days, ["день", "дня", "дней"])}`;
}

/** Инициалы для аватара: «Каримова Дилноза» → «КД» */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? "").slice(0, 2);
  return letters.toUpperCase();
}

export const MANUAL_SOURCES = ["Звонок", "Визит в школу", "Instagram", "Telegram", "Рекомендация", "Другое"];

export const sourceLabel = (source: string) => LEAD_SOURCE_LABELS[source] ?? source;

export function formatPhone(phone: string): string {
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  return m ? `+998 ${m[1]} ${m[2]}-${m[3]}-${m[4]}` : phone;
}

export const phoneDigits = (phone: string) => phone.replace(/\D/g, "");

export const personName = (person?: { firstName: string; lastName: string } | null) =>
  person ? [person.lastName, person.firstName].filter(Boolean).join(" ") : "";

export const shortPersonName = (person?: { firstName: string; lastName: string } | null) =>
  person ? `${person.lastName}${person.firstName ? ` ${person.firstName[0]}.` : ""}` : "";

const dateTime = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dateOnly = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });

export const formatDateTime = (value: string | Date) => dateTime.format(new Date(value));

/** «5 мин назад», «вчера», «12 нояб.» */
export function formatRelative(value: string | Date): string {
  const date = new Date(value);
  const diffMin = Math.round((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return "только что";
  if (diffMin < 60) return `${diffMin} мин назад`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours} ч назад`;
  if (diffHours < 48) return "вчера";
  return dateOnly.format(date);
}

/** Значение для <input type="datetime-local"> в локальном времени браузера */
export function toLocalInputValue(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} ч ${minutes % 60} мин` : `${hours} ч`;
  const days = Math.round(hours / 24);
  return `${days} ${plural(days, ["день", "дня", "дней"])}`;
}
