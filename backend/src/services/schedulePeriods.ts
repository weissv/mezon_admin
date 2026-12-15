// src/services/schedulePeriods.ts
// Правила общего ряда звонков школы.
//
// У школы один ряд звонков, но обед у начальной и средней школы в разное время:
// 1–4 классы обедают 12:35–13:25 и учатся с 13:25, а 5–11 классы учатся 12:45–13:25
// и обедают 13:25–14:05. Поэтому часть звонков действует только для части классов
// (поля TimeSlot.minGrade / TimeSlot.maxGrade, null — без ограничения).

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

/** Действует ли звонок для класса этой параллели. Класс без параллели видит все звонки. */
export function periodAppliesToGrade(period: PeriodLike, grade: number | null): boolean {
  if (grade === null) return true;
  if (typeof period.minGrade === "number" && grade < period.minGrade) return false;
  if (typeof period.maxGrade === "number" && grade > period.maxGrade) return false;
  return true;
}

/** Звонки, которые действуют для параллели, по порядку в дне. */
export function periodsForGrade<T extends PeriodLike>(periods: T[], grade: number | null): T[] {
  return periods
    .filter((p) => periodAppliesToGrade(p, grade))
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.number - b.number);
}

/**
 * Номер урока у конкретного класса: порядковый номер среди звонков его параллели.
 * Для 5–11 звонок 12:45 — это 6-й урок, а 14:10 — 7-й, хотя в общем ряду это 6-й и 8-й звонки.
 */
export function lessonNumberForGrade(periods: PeriodLike[], grade: number | null, periodNumber: number): number | null {
  const list = periodsForGrade(periods, grade);
  const index = list.findIndex((p) => p.number === periodNumber);
  return index === -1 ? null : index + 1;
}

/** Подпись диапазона классов звонка: "только 1–4 кл." / "только 5–11 кл." / "". */
export function gradeRangeLabel(period: PeriodLike): string {
  const hasMin = typeof period.minGrade === "number";
  const hasMax = typeof period.maxGrade === "number";
  if (!hasMin && !hasMax) return "";
  if (hasMin && hasMax) return `только ${period.minGrade}–${period.maxGrade} кл.`;
  if (hasMin) return `только с ${period.minGrade} кл.`;
  return `только 1–${period.maxGrade} кл.`;
}

export interface LessonLike {
  groupGrade: number | null;
  subjectId: number;
  roomId?: number | null;
}

/**
 * Совместный урок: два класса одной ступени (1–4 или 5–11) в одно время на одном предмете
 * в одном кабинете — так в школьном файле выглядят объединённые ячейки
 * («Английский язык 7/3» у 1-А и 1-Б, «Айкидо» у 8-А и 9-А). Это не конфликт учителя или кабинета.
 */
export function isJointLesson(a: LessonLike, b: LessonLike): boolean {
  if (a.subjectId !== b.subjectId) return false;
  if ((a.roomId ?? null) !== (b.roomId ?? null)) return false;
  if (a.groupGrade === null || b.groupGrade === null) return false;
  return (a.groupGrade <= 4) === (b.groupGrade <= 4);
}

export interface IncomingLesson {
  startTime: string;
  endTime: string;
  groupName: string;
}

export interface PlannedPeriod {
  startTime: string;
  endTime: string;
  minGrade: number | null;
  maxGrade: number | null;
}

/**
 * Строит ряд звонков из уроков файла: один звонок на каждое время начала.
 *
 * Диапазон классов звонка выводится, только если в файле есть все параллели школы
 * (иначе по файлу одной начальной школы нельзя понять, что 08:30 действует и для 5–9).
 * Звонок получает ограничение, если в нём учатся не все параллели файла:
 * в 12:45 учатся только 5–9 → minGrade = 5; в 13:25 только 1–4 → maxGrade = 4.
 */
export function planPeriodsFromLessons(
  lessons: IncomingLesson[],
  schoolGrades: number[]
): { periods: PlannedPeriod[]; coversAllGrades: boolean } {
  const fileGrades = new Set<number>();
  const byStart = new Map<string, { ends: Map<string, number>; grades: Set<number> }>();

  for (const lesson of lessons) {
    const grade = gradeOfGroup({ name: lesson.groupName });
    let entry = byStart.get(lesson.startTime);
    if (!entry) {
      entry = { ends: new Map(), grades: new Set() };
      byStart.set(lesson.startTime, entry);
    }
    entry.ends.set(lesson.endTime, (entry.ends.get(lesson.endTime) || 0) + 1);
    if (grade !== null) {
      entry.grades.add(grade);
      fileGrades.add(grade);
    }
  }

  const coversAllGrades = schoolGrades.every((g) => fileGrades.has(g));
  const allGrades = [...fileGrades].sort((a, b) => a - b);
  const lowest = allGrades[0];
  const highest = allGrades[allGrades.length - 1];

  const periods: PlannedPeriod[] = [...byStart.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([startTime, entry]) => {
      // Самое частое время окончания для этого начала
      const endTime = [...entry.ends.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const grades = [...entry.grades].sort((a, b) => a - b);
      let minGrade: number | null = null;
      let maxGrade: number | null = null;
      if (coversAllGrades && grades.length > 0) {
        if (grades[0] > lowest) minGrade = grades[0];
        if (grades[grades.length - 1] < highest) maxGrade = grades[grades.length - 1];
      }
      return { startTime, endTime, minGrade, maxGrade };
    });

  return { periods, coversAllGrades };
}
