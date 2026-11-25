// src/utils/time.ts
// Работа со временем школы (Asia/Tashkent, UTC+5, без перехода на летнее время)

export const SCHOOL_TIMEZONE = "Asia/Tashkent";
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;

/** Начало текущих суток по Ташкенту (как UTC Date) */
export function startOfSchoolDay(date: Date = new Date(), addDays = 0): Date {
  const local = new Date(date.getTime() + TASHKENT_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  local.setUTCDate(local.getUTCDate() + addDays);
  return new Date(local.getTime() - TASHKENT_OFFSET_MS);
}

/** Час по Ташкенту (0–23) */
export function schoolHour(date: Date = new Date()): number {
  return new Date(date.getTime() + TASHKENT_OFFSET_MS).getUTCHours();
}

/** День недели по Ташкенту: 1 = Пн … 7 = Вс (как в ScheduleSlot.dayOfWeek) */
export function schoolDayOfWeek(date: Date = new Date()): number {
  const day = new Date(date.getTime() + TASHKENT_OFFSET_MS).getUTCDay();
  return day === 0 ? 7 : day;
}

const dateTimeFormatter = new Intl.DateTimeFormat("ru-RU", {
  timeZone: SCHOOL_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const timeFormatter = new Intl.DateTimeFormat("ru-RU", {
  timeZone: SCHOOL_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
});

const dateFormatter = new Intl.DateTimeFormat("ru-RU", {
  timeZone: SCHOOL_TIMEZONE,
  day: "numeric",
  month: "long",
  weekday: "long",
});

/** "26.11, 14:05" */
export function formatSchoolDateTime(date: Date): string {
  return dateTimeFormatter.format(date);
}

/** "14:05" */
export function formatSchoolTime(date: Date): string {
  return timeFormatter.format(date);
}

/** "четверг, 26 ноября" */
export function formatSchoolDate(date: Date): string {
  return dateFormatter.format(date);
}
