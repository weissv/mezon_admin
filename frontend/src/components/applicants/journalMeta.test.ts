import { describe, expect, it } from "vitest";
import type { CalendarMeeting } from "../../types/applicant";
import { buildRows, groupByDay, matchesRow, nextKind, parseTime, resultChoices, rowStatus } from "./journalMeta";

const meeting = (patch: Partial<CalendarMeeting> = {}, applicant: Partial<CalendarMeeting["applicant"]> = {}): CalendarMeeting => ({
  id: 1, applicantId: 1, kind: "INTERVIEW", startsAt: "2026-12-10T05:00:00.000Z", durationMin: 40, outcome: "PLANNED", verdict: null,
  confirmed: false, place: null, topic: null, interviewers: [], scores: null, summary: null, resultAt: null, ...patch,
  applicant: {
    id: 1, fullName: "Проверкин Олег", phone: "+998901112233", phoneExtra: null, stage: "INTERVIEW", closeReason: null, doNotInvite: false, vacancyId: 1,
    vacancy: { id: 1, title: "Учитель истории", category: "TEACHING", trialFormat: "LESSON", status: "OPEN", isPrivate: false }, ...applicant,
  },
});
const note = { id: 5, title: "Экономика 8А", startsAt: "2026-12-10T04:00:00.000Z", durationMin: 40, confirmed: true, comment: null };
const ids = (m: CalendarMeeting, now: string) => resultChoices(m, +new Date(now)).flatMap((g) => g.items.map(([id]) => id));

describe("журнал", () => {
  it("понимает время, как его набирают", () => {
    expect(["920", "9:20", "9.20", "9 20", "0920", "9", "16"].map(parseTime)).toEqual(["09:20", "09:20", "09:20", "09:20", "09:20", "09:00", "16:00"]);
    expect(["", "25:00", "9:75", "утром"].map(parseTime)).toEqual([null, null, null, null]);
  });
  it("ставит свои дела и встречи в общий порядок по времени", () => {
    const rows = buildRows([meeting(), meeting({ id: 2, startsAt: "2026-12-14T05:00:00.000Z" })], [note]);
    expect(rows.map((r) => r.key)).toEqual(["n5", "m1", "m2"]);
    expect(rows.map((r) => r.type === "meeting" && r.isLast)).toEqual([false, false, true]);
    expect(groupByDay(rows, "2026-12-12").map((g) => [g.day, g.rows.length])).toEqual([["2026-12-10", 2], ["2026-12-12", 0], ["2026-12-14", 1]]);
  });
  it("показывает отказ только в последней строке человека", () => {
    const declined = { stage: "DECLINED" as const };
    const rows = buildRows([meeting({ outcome: "ATTENDED", verdict: "FIT" }, declined), meeting({ id: 2, startsAt: "2026-12-14T05:00:00.000Z", outcome: "NO_SHOW" }, declined)], []);
    expect(rows.map((r) => r.type === "meeting" && rowStatus(r).label)).toEqual(["Подходит", "Отказался сам"]);
  });
  it("до встречи нельзя поставить итог, после — можно убрать", () => {
    expect(ids(meeting(), "2026-12-01T00:00:00Z")).toEqual(["CANCELLED", "DECLINED", "MOVE"]);
    expect(ids(meeting(), "2026-12-20T00:00:00Z")).toEqual(["FIT", "UNSURE", "NOT_FIT", "HIRED", "NO_SHOW", "CANCELLED", "DECLINED", "MOVE"]);
    expect(ids(meeting({ outcome: "NO_SHOW" }), "2026-12-20T00:00:00Z")).toContain("CLEAR");
  });
  it("после «подходит» предлагает пробный этап вакансии", () => {
    expect(nextKind(meeting({ verdict: "FIT" }))).toBe("TRIAL_LESSON");
    expect(nextKind(meeting({ verdict: "FIT", kind: "TRIAL_LESSON" }))).toBe("INTERVIEW");
    expect(nextKind(meeting({ verdict: null }))).toBe("INTERVIEW");
  });
  it("ищет по имени, телефону и комментарию", () => {
    const [row] = buildRows([meeting({ summary: "Просит вечерние часы" })], []);
    expect(["олег", "111-22", "вечерние", "истории"].every((q) => matchesRow(row, q))).toBe(true);
    expect(matchesRow(row, "Анна")).toBe(false);
  });
});
