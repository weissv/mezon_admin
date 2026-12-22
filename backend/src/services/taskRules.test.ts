import { describe, expect, it } from "vitest";
import { dateOf, dueDays, isDay, isLate, markOf, matchesRhythm, nextDueDay, reminderKind, todayKey, weekdayOf } from "./taskRules";

const task = (dueOn: string, status: any = "WORK") => ({ status, dueOn: dateOf(dueOn) });
const monthly = (monthDay: number) => ({ rhythm: "MONTHLY" as const, weekday: null, monthDay });

describe("поручения: сроки", () => {
  it("день считается по Ташкенту, а не по UTC", () => {
    expect(todayKey(new Date("2026-12-23T18:59:00Z"))).toBe("2026-12-23");
    expect(todayKey(new Date("2026-12-23T19:01:00Z"))).toBe("2026-12-24");
  });
  it("просрочено со следующего дня и только пока не сдано", () => {
    expect(isLate(task("2026-12-23"), "2026-12-23")).toBe(false);
    expect(isLate(task("2026-12-22"), "2026-12-23")).toBe(true);
    expect(isLate(task("2026-12-22", "CHECK"), "2026-12-23")).toBe(false);
  });
  it("не принимает несуществующую дату", () => {
    expect(isDay("2026-02-31")).toBe(false);
    expect(isDay("2028-02-29")).toBe(true);
  });
});

describe("поручения: расписание", () => {
  it("31-е число в коротком месяце — последний день", () => {
    expect(matchesRhythm(monthly(31), "2027-02-28")).toBe(true);
    expect(matchesRhythm(monthly(31), "2027-01-30")).toBe(false);
  });
  it("ставит заранее и через границу года", () => {
    expect(dueDays({ ...monthly(2), leadDays: 5 }, "2026-12-28")).toEqual(["2027-01-02"]);
    expect(dueDays({ ...monthly(2), leadDays: 4 }, "2026-12-28")).toEqual([]);
  });
  it("находит следующий срок", () => {
    expect(weekdayOf("2026-12-29")).toBe(2);
    expect(nextDueDay({ rhythm: "WEEKLY", weekday: 2, monthDay: null }, "2026-12-23")).toBe("2026-12-29");
    expect(nextDueDay(monthly(22), "2026-12-23")).toBe("2027-01-22");
  });
  it("перенос не превращает опоздание в «вовремя»", () => {
    const done = (submittedOn: string) => ({ status: "DONE" as const, firstDueOn: dateOf("2026-12-10"), submittedOn: dateOf(submittedOn) });
    expect(markOf(done("2026-12-10"), "2026-12-23")).toBe("ok");
    expect(markOf(done("2026-12-12"), "2026-12-23")).toBe("late");
    expect(markOf({ status: "WORK", firstDueOn: dateOf("2026-12-10"), submittedOn: null }, "2026-12-23")).toBe("missed");
    expect(markOf({ status: "WORK", firstDueOn: dateOf("2026-12-23"), submittedOn: null }, "2026-12-23")).toBeNull();
  });
});

describe("поручения: напоминания", () => {
  it("накануне, в день срока и на следующий день", () => {
    const kinds = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"].map((due) => reminderKind(task(due), "2026-12-23"));
    expect(kinds).toEqual([null, "late", "today", "soon", null]);
  });
  it("в субботу предупреждает о понедельнике, в понедельник — о субботнем сроке, в воскресенье молчит", () => {
    expect(reminderKind(task("2026-12-28"), "2026-12-26")).toBe("soon");
    expect(reminderKind(task("2026-12-26"), "2026-12-28")).toBe("late");
    expect(reminderKind(task("2026-12-27"), "2026-12-27")).toBeNull();
  });
  it("сданное не беспокоит", () => expect(reminderKind(task("2026-12-23", "CHECK"), "2026-12-23")).toBeNull());
});
