// src/components/schedule/scheduleModel.ts
// Типы и правила раздела «Расписание»: уроки, подгруппы, совместные уроки, звонки.

import { gradeOfGroup, periodAppliesToGrade, sortPeriods, type PeriodLike } from "../../lib/schedulePeriods";

export interface Subject {
  id: number;
  name: string;
  shortName?: string | null;
  color?: string | null;
}

export interface Room {
  id: number;
  name: string;
  capacity?: number | null;
}

export interface Period extends PeriodLike {
  id: number;
  number: number;
  startTime: string;
  endTime: string;
  minGrade?: number | null;
  maxGrade?: number | null;
}

export interface Group {
  id: number;
  name: string;
  grade?: number | null;
}

export interface Teacher {
  id: number;
  firstName: string;
  lastName: string;
  middleName?: string | null;
  position?: string | null;
}

/** Урок: часть ячейки класса (весь класс — подгруппа 0, или подгруппа 1/2) */
export interface Lesson {
  id: number;
  dayOfWeek: number;
  timeSlotId: number;
  timeSlot: Period;
  groupId: number;
  groupName?: string;
  subjectId: number;
  subject: Subject;
  teacherId: number | null;
  teacherName?: string;
  roomId: number | null;
  room?: Room | null;
  notes?: string | null;
  subgroup: number;
  jointKey?: string | null;
}

export const DAY_NAMES: Record<number, string> = {
  1: "Понедельник",
  2: "Вторник",
  3: "Среда",
  4: "Четверг",
  5: "Пятница",
};

export const DAY_SHORT: Record<number, string> = { 1: "Пн", 2: "Вт", 3: "Ср", 4: "Чт", 5: "Пт" };

export const WEEKDAYS = [1, 2, 3, 4, 5];

/** Сегодняшний день недели 1..7 (Пн = 1) */
export function todayDayOfWeek(now = new Date()): number {
  const d = now.getDay();
  return d === 0 ? 7 : d;
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

export function minutesBetween(from: string, to: string): number {
  return toMinutes(to) - toMinutes(from);
}

/** Звонок, который идёт сейчас (если сегодня учебный день) */
export function currentPeriodId(periods: Period[], now = new Date()): number | null {
  const minutes = now.getHours() * 60 + now.getMinutes();
  const p = periods.find((x) => toMinutes(x.startTime) <= minutes && minutes < toMinutes(x.endTime));
  return p ? p.id : null;
}

/** Цвет предмета (или нейтральный) */
export function subjectColor(subject?: Subject | null): string {
  return subject?.color || "#6B7280";
}

/** Другие классы совместного урока: jointKey «1-А+1-Б» для 1-А → ["1-Б"] */
export function jointPartners(lesson: Pick<Lesson, "jointKey">, ownGroupName?: string): string[] {
  if (!lesson.jointKey) return [];
  return lesson.jointKey.split("+").filter((name) => name !== ownGroupName);
}

/**
 * Обед класса: перерыв на месте звонка, который для этой ступени не действует
 * (у 1–4 классов звонок 12:45 — это их обед 12:35–13:25).
 */
export function lunchWindow(periods: Period[], grade: number | null): { start: string; end: string } | null {
  const all = sortPeriods(periods);
  const idx = all.findIndex((p) => !periodAppliesToGrade(p, grade));
  if (idx === -1) return null;
  const prev = all.slice(0, idx).reverse().find((p) => periodAppliesToGrade(p, grade));
  const next = all.slice(idx + 1).find((p) => periodAppliesToGrade(p, grade));
  return { start: prev?.endTime ?? all[idx].startTime, end: next?.startTime ?? all[idx].endTime };
}

/** Урок-подгруппа: «1 гр.» */
export function groupTag(subgroup: number): string {
  return subgroup ? `${subgroup} гр.` : "";
}

/** Сравнение уроков ячейки для объединения соседних классов в «Дне школы» */
export function cellSignature(parts: Lesson[]): string {
  return parts
    .map((p) => `${p.subgroup}:${p.subjectId}:${p.roomId ?? ""}:${p.teacherId ?? ""}:${p.jointKey ?? ""}`)
    .join("|");
}

export { gradeOfGroup, periodAppliesToGrade, sortPeriods };
