import { describe, expect, it } from "vitest";
import type { WeekLesson } from "../../types/applicant";
import { lessonDuration, lessonOptions, matchesSubject, splitName, subjectStems } from "./lessonMeta";

const lesson = (patch: Partial<WeekLesson>): WeekLesson => ({ dayOfWeek: 3, startTime: "09:20", endTime: "10:00", subject: "История Узбекистана", classes: ["7-А"], room: "5", teacher: { id: 1, name: "Учебная И." }, ...patch });
const now = new Date("2026-12-23T10:00:00"); // среда

describe("урок для пробного", () => {
  it("узнаёт предмет по названию вакансии", () => {
    const match = (title: string, subject: string) => matchesSubject(subject, subjectStems(title));
    expect(match("Учитель истории", "Всемирная история")).toBe(true);
    expect(match("Учитель английского языка", "Английский язык")).toBe(true);
    expect(match("Учитель английского языка", "Русский язык")).toBe(false);
    expect(match("Учитель русского языка и литературы", "Литература")).toBe(true);
    expect(match("Учитель физики", "Физическая культура")).toBe(false);
    expect(match("Учитель химии", "Химия")).toBe(true);
    expect(subjectStems("Учитель начальных классов")).toEqual([]);
  });
  it("без даты показывает только свой предмет и только будущие уроки", () => {
    const list = lessonOptions([lesson({}), lesson({ startTime: "11:00", endTime: "11:40" }), lesson({ subject: "Химия", startTime: "12:00" })], "Учитель истории", "", now);
    expect(list.map((x) => `${x.day} ${x.lesson.startTime}`)).toEqual(["2026-12-23 11:00", "2026-12-30 09:20", "2026-12-30 11:00"]);
  });
  it("на выбранный день показывает все уроки", () => {
    const list = lessonOptions([lesson({}), lesson({ subject: "Химия", startTime: "12:00" }), lesson({ dayOfWeek: 1 })], "Учитель истории", "2026-12-30", now);
    expect(list.map((x) => [x.lesson.subject, x.matched])).toEqual([["История Узбекистана", true], ["Химия", false]]);
  });
  it("считает длительность и разбирает имя", () => {
    expect(lessonDuration(lesson({}))).toBe(40);
    expect(splitName("Образцова Марина Игоревна")).toEqual({ lastName: "Образцова", firstName: "Марина", middleName: "Игоревна" });
    expect(splitName("Shablonov Timur Rustam o'g'li").middleName).toBe("Rustam o'g'li");
    expect(splitName("Ким").firstName).toBe("");
  });
});
