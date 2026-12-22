// Подписи и даты раздела «Поручения». Срок — день «2026-12-23» без времени, «сегодня» — по Ташкенту
import type { Task, TaskEvent, TaskMark, TaskStatus, TaskTemplate } from "../../types/task";
import type { DueKey } from "./parseTaskList";

export const todayKey = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
export const shiftDay = (day: string, days: number) => new Date(utc(day).getTime() + days * 86_400_000).toISOString().slice(0, 10);
/** 1 = Пн … 7 = Вс */
export const weekday = (day: string) => utc(day).getUTCDay() || 7;
export const formatDay = (day: string) => utc(day).toLocaleDateString("ru-RU", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
export const sunday = (today: string) => shiftDay(today, 7 - weekday(today));

/** Срок из заголовка списка. Конец четверти ERP не знает — дату выбирает автор */
export function dueFromHeading(key: DueKey | null, today = todayKey()): string {
  if (key === "today") return today;
  if (key === "tomorrow") return shiftDay(today, 1);
  // Неделя кончается в пятницу; в выходные «до конца недели» — до воскресенья
  if (key === "week") return weekday(today) <= 5 ? shiftDay(today, 5 - weekday(today)) : sunday(today);
  if (key === "month") {
    const [year, month] = today.split("-").map(Number);
    return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  }
  return "";
}

export const STATUS_META: Record<TaskStatus, { label: string; tone: string }> = {
  NEW: { label: "Не подтверждено", tone: "plan" },
  WORK: { label: "В работе", tone: "" },
  CHECK: { label: "Ждёт приёмки", tone: "maybe" },
  DONE: { label: "Закрыто", tone: "good" },
  CANCELLED: { label: "Снято", tone: "" },
};

export const EVENT_LABELS: Record<TaskEvent["type"], string> = {
  CREATED: "Поставлено",
  TAKEN: "Взято в работу",
  MOVED: "Срок перенесён",
  SUBMITTED: "Сдано",
  RETURNED: "Возвращено",
  DONE: "Принято",
  CANCELLED: "Снято",
  REASSIGNED: "Новый ответственный",
  EDITED: "Изменено",
  COMMENT: "Комментарий",
  REMINDED: "Напоминание в Telegram",
};

export const MARK_LABELS: Record<TaskMark, string> = { ok: "в срок", late: "позже срока", missed: "не сдано" };

export const WEEKDAYS = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
const EVERY = ["Каждый понедельник", "Каждый вторник", "Каждую среду", "Каждый четверг", "Каждую пятницу", "Каждую субботу", "Каждое воскресенье"];
export function rhythmText(rule: Pick<TaskTemplate, "rhythm" | "weekday" | "monthDay" | "leadDays">): string {
  const base = rule.rhythm === "DAILY" ? "Каждый день" : rule.rhythm === "WEEKLY" ? EVERY[(rule.weekday ?? 1) - 1] : `Каждый месяц, ${rule.monthDay}-го числа`;
  return rule.leadDays ? `${base}, ставится за ${rule.leadDays} дн.` : base;
}

export interface TaskGroup {
  id: string;
  title: string;
  rows: Task[];
}
export function groupTasks(tasks: Task[], today = todayKey()): TaskGroup[] {
  const end = sunday(today);
  return [
    { id: "late", title: "Просрочено", rows: tasks.filter((t) => t.isLate) },
    { id: "today", title: "Сегодня", rows: tasks.filter((t) => !t.isLate && t.dueOn <= today) },
    { id: "week", title: "До конца недели", rows: tasks.filter((t) => t.dueOn > today && t.dueOn <= end) },
    { id: "later", title: "Позже", rows: tasks.filter((t) => t.dueOn > today && t.dueOn > end) },
  ].filter((group) => group.rows.length);
}
