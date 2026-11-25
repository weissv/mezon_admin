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

/** Дата/время по Ташкенту → Date. month 1–12 */
export function fromSchoolLocal(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - TASHKENT_OFFSET_MS);
}

/** Ключ дня по Ташкенту: "20261128" */
export function schoolDayKey(date: Date = new Date()): string {
  const local = new Date(date.getTime() + TASHKENT_OFFSET_MS);
  return `${local.getUTCFullYear()}${String(local.getUTCMonth() + 1).padStart(2, "0")}${String(local.getUTCDate()).padStart(2, "0")}`;
}

/** "20261128" + "1030" → Date (по Ташкенту); null, если формат неверный */
export function parseSchoolKey(dayKey: string, timeKey = "0000"): Date | null {
  const d = /^(\d{4})(\d{2})(\d{2})$/.exec(dayKey);
  const t = /^(\d{2})(\d{2})$/.exec(timeKey);
  if (!d || !t) return null;
  const [year, month, day, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  return fromSchoolLocal(year, month, day, hour, minute);
}

const WEEKDAY_SHORT = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

/** Ближайшие учебные дни (без воскресенья): [{ key: "20261128", label: "Пт 28.11" }] */
export function upcomingSchoolDays(count: number, from: Date = new Date()): Array<{ key: string; label: string }> {
  const result: Array<{ key: string; label: string }> = [];
  for (let offset = 0; result.length < count && offset < count * 2; offset++) {
    const day = new Date(startOfSchoolDay(from, offset).getTime() + TASHKENT_OFFSET_MS);
    if (day.getUTCDay() === 0) continue;
    const label = offset === 0 ? "Сегодня" : offset === 1 ? "Завтра" : `${WEEKDAY_SHORT[day.getUTCDay()]} ${String(day.getUTCDate()).padStart(2, "0")}.${String(day.getUTCMonth() + 1).padStart(2, "0")}`;
    result.push({ key: schoolDayKey(startOfSchoolDay(from, offset)), label });
  }
  return result;
}
