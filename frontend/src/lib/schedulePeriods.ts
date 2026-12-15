// src/lib/schedulePeriods.ts
// Правила общего ряда звонков (зеркало backend/src/services/schedulePeriods.ts).
// У начальной и средней школы обед в разное время, поэтому часть звонков действует
// только для части классов: 12:45 — для 5–11, 13:25 — для 1–4.

export interface PeriodLike {
  id?: number;
  number: number;
  startTime: string;
  endTime: string;
  minGrade?: number | null;
  maxGrade?: number | null;
}

export interface GroupLike {
  name: string;
  grade?: number | null;
}

/** Параллель класса: поле grade или число в начале названия ("5-А" → 5). */
export function gradeOfGroup(group: GroupLike | null | undefined): number | null {
  if (!group) return null;
  if (typeof group.grade === "number" && group.grade > 0) return group.grade;
  const match = (group.name || "").trim().match(/^(\d{1,2})(?!\d)/);
  return match ? parseInt(match[1], 10) : null;
}

export function periodAppliesToGrade(period: PeriodLike, grade: number | null): boolean {
  if (grade === null) return true;
  if (typeof period.minGrade === "number" && grade < period.minGrade) return false;
  if (typeof period.maxGrade === "number" && grade > period.maxGrade) return false;
  return true;
}

export function sortPeriods<T extends PeriodLike>(periods: T[]): T[] {
  return [...periods].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.number - b.number);
}

/** Звонки параллели по порядку; lessonNumber — номер урока у этого класса. */
export function periodsForGrade<T extends PeriodLike>(periods: T[], grade: number | null): Array<T & { lessonNumber: number }> {
  return sortPeriods(periods)
    .filter((p) => periodAppliesToGrade(p, grade))
    .map((p, idx) => ({ ...p, lessonNumber: idx + 1 }));
}

/** "только 1–4 кл." / "только 5–11 кл." / "" */
export function gradeRangeLabel(period: PeriodLike): string {
  const hasMin = typeof period.minGrade === "number";
  const hasMax = typeof period.maxGrade === "number";
  if (!hasMin && !hasMax) return "";
  if (hasMin && hasMax) return `только ${period.minGrade}–${period.maxGrade} кл.`;
  if (hasMin) return `только с ${period.minGrade} кл.`;
  return `только 1–${period.maxGrade} кл.`;
}

/**
 * Пояснение к уроку из заметки — то, что школа написала в ячейке сверх предмета и кабинета:
 * «Келажак соати - Дебаты» → «Дебаты», «Логика (Б.)» у «Развития речи» → «Логика (Б.)».
 */
export function lessonCaption(slot: { subject?: { name: string } | null; room?: { name: string } | null; notes?: string | null }): string {
  let text = (slot.notes || "").trim();
  if (!text) return "";
  const subject = slot.subject?.name?.trim() || "";
  const room = slot.room?.name?.trim() || "";
  const lower = (v: string) => v.toLowerCase().replace(/ё/g, "е");
  if (room && lower(text).endsWith(lower(room))) text = text.slice(0, text.length - room.length).trim();
  if (subject && lower(text).startsWith(lower(subject))) text = text.slice(subject.length);
  text = text.replace(/^[\s\-–—/:,]+/, "").trim();
  return lower(text) === lower(subject) ? "" : text;
}
