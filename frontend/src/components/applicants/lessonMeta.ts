// src/components/applicants/lessonMeta.ts
// Подбор урока для пробного: предмет узнаём по названию вакансии, даты считаем от недельного расписания
import type { WeekLesson } from "../../types/applicant";
import { dayKey } from "./journalMeta";

export interface LessonOption {
  key: string;
  day: string;
  label: string;
  matched: boolean;
  lesson: WeekLesson;
}

const STOP = /^(учител|препода|тренер|язык|начальн|класс|школ|для|по$|и$)/;

/** «Учитель русского языка и литературы» → ["русск", "литер"] */
export function subjectStems(title: string): string[] {
  return (title.toLowerCase().match(/[а-яёa-z]+/g) ?? []).filter((word) => word.length > 2 && !STOP.test(word)).map((word) => word.slice(0, word.length > 5 ? 5 : Math.max(3, word.length - 1)));
}

export function matchesSubject(subject: string, stems: string[]): boolean {
  const words = subject.toLowerCase().match(/[а-яёa-z]+/g) ?? [];
  return stems.some((stem) => words.some((word) => word.startsWith(stem)));
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const lessonDuration = (lesson: WeekLesson) => Math.max(10, minutes(lesson.endTime) - minutes(lesson.startTime));
export const lessonTopic = (lesson: WeekLesson) => `${lesson.classes.join(", ")} · ${lesson.subject}`;

/** Уроки на выбранный день, а без даты — по предмету вакансии на две недели вперёд. Начавшиеся не показываем */
export function lessonOptions(lessons: WeekLesson[], vacancyTitle: string | undefined, day: string, now = new Date()): LessonOption[] {
  const stems = subjectStems(vacancyTitle ?? "");
  const days = day ? [day] : Array.from({ length: 14 }, (_, i) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)));
  return days.flatMap((date) => {
    const weekday = new Date(`${date}T00:00:00`).getDay() || 7;
    return lessons
      .filter((lesson) => lesson.dayOfWeek === weekday && new Date(`${date}T${lesson.startTime}:00`) > now)
      .map((lesson) => ({
        key: [date, lesson.startTime, lesson.subject, lesson.classes.join("+"), lesson.room ?? ""].join("|"),
        day: date,
        label: [lesson.startTime, lesson.classes.join(", "), lesson.subject, lesson.teacher?.name, lesson.room].filter(Boolean).join(" · "),
        matched: matchesSubject(lesson.subject, stems),
        lesson,
      }))
      .filter((option) => day || option.matched)
      .sort((a, b) => a.lesson.startTime.localeCompare(b.lesson.startTime));
  });
}

/** «Фамилия Имя Отчество» → поля формы; порядок можно поправить */
export function splitName(fullName: string): { lastName: string; firstName: string; middleName: string } {
  const [lastName = "", firstName = "", ...rest] = fullName.trim().split(/\s+/);
  return { lastName, firstName, middleName: rest.join(" ") };
}
