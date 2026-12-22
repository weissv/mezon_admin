// src/services/taskRules.ts
// Правила раздела «Поручения» без обращения к базе. Срок — это день по Ташкенту, строка «2026-12-23».
import type { TaskRhythm, TaskStatus } from "@prisma/client";
import { schoolDayKey } from "../utils/time";

export const OPEN_TASK_STATUSES: TaskStatus[] = ["NEW", "WORK", "CHECK"];
/** Исполнитель ещё должен что-то сделать */
export const ACTIVE_TASK_STATUSES: TaskStatus[] = ["NEW", "WORK"];

const DAY_MS = 86_400_000;

export const todayKey = (now = new Date()) => schoolDayKey(now).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
/** Колонка DATE приходит как полночь UTC */
export const dayOf = (date: Date) => date.toISOString().slice(0, 10);
export const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const shiftDay = (day: string, days: number) => dayOf(new Date(dateOf(day).getTime() + days * DAY_MS));
/** 1 = Пн … 7 = Вс */
export const weekdayOf = (day: string) => dateOf(day).getUTCDay() || 7;

/** Существующая дата, а не 31 февраля */
export const isDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = dateOf(value);
  return !Number.isNaN(date.getTime()) && dayOf(date) === value;
};

export const isLate = (task: { status: TaskStatus; dueOn: Date }, today = todayKey()) =>
  ACTIVE_TASK_STATUSES.includes(task.status) && dayOf(task.dueOn) < today;

const dayFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", weekday: "short", day: "numeric", month: "long" });
export const formatDay = (day: string | Date) => dayFormat.format(typeof day === "string" ? dateOf(day) : day);

export interface Rhythm {
  rhythm: TaskRhythm;
  weekday: number | null;
  monthDay: number | null;
}

export function matchesRhythm(rule: Rhythm, day: string): boolean {
  if (rule.rhythm === "DAILY") return true;
  if (rule.rhythm === "WEEKLY") return weekdayOf(day) === rule.weekday;
  const [year, month, date] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return date === Math.min(rule.monthDay ?? 1, last);
}

/** Сроки, поручения на которые пора поставить сегодня: от сегодняшнего дня на leadDays вперёд */
export function dueDays(rule: Rhythm & { leadDays: number }, today = todayKey()): string[] {
  return Array.from({ length: rule.leadDays + 1 }, (_, shift) => shiftDay(today, shift)).filter((day) => matchesRhythm(rule, day));
}

export function nextDueDay(rule: Rhythm, today = todayKey()): string {
  for (let shift = 0; shift <= 31; shift++) {
    const day = shiftDay(today, shift);
    if (matchesRhythm(rule, day)) return day;
  }
  return today;
}

export type TaskMark = "ok" | "late" | "missed";
/** Как прошло регулярное поручение; null — срок ещё не наступил. Считаем от первого срока, а не от перенесённого */
export function markOf(task: { status: TaskStatus; firstDueOn: Date; submittedOn: Date | null }, today = todayKey()): TaskMark | null {
  const due = dayOf(task.firstDueOn);
  if (task.status === "CANCELLED") return "missed";
  if (task.submittedOn && (task.status === "DONE" || task.status === "CHECK")) return dayOf(task.submittedOn) <= due ? "ok" : "late";
  return due < today ? "missed" : null;
}

/** О чём напомнить исполнителю сегодня. В субботу предупреждаем и о понедельнике: в воскресенье бот молчит */
export function reminderKind(task: { status: TaskStatus; dueOn: Date }, today = todayKey()): "soon" | "today" | "late" | null {
  if (!ACTIVE_TASK_STATUSES.includes(task.status) || weekdayOf(today) === 7) return null;
  const due = dayOf(task.dueOn);
  if (due === today) return "today";
  if (due > today) return due <= shiftDay(today, weekdayOf(today) === 6 ? 2 : 1) ? "soon" : null;
  // Первый рабочий день после срока. Дальше о просрочке говорят утренняя сводка и журнал
  return due >= shiftDay(today, weekdayOf(today) === 1 ? -2 : -1) ? "late" : null;
}
