import { describe, expect, it } from "vitest";
import {
  APPLICANT_STAGE_LABELS,
  MEETING_CRITERIA,
  awaitsResult,
  overlapsLesson,
  planStageChange,
  stageAfterScheduling,
  trialPending,
  type StageSubject,
  planQuickResult,
} from "./applicantRules";
import { createApplicantBody, listApplicantsQuery, meetingResultBody } from "../schemas/applicant.schema";
import { viewerOf } from "./ApplicantService";

const subject = (patch: Partial<StageSubject> = {}): StageSubject => ({
  stage: "INTERVIEW",
  closeReason: null,
  trialSkipReason: null,
  vacancy: { trialFormat: "LESSON" },
  meetings: [{ kind: "INTERVIEW", outcome: "ATTENDED" }],
  ...patch,
});

describe("пробный этап зависит от вакансии", () => {
  it("учителю нужен пробный урок до решения", () => {
    expect(() => planStageChange(subject(), { stage: "DECISION" })).toThrow(/пробный урок/);
    expect(() => planStageChange(subject(), { stage: "HIRED" })).toThrow(/пробный урок/);
  });

  it("администратору — пробный день", () => {
    expect(() => planStageChange(subject({ vacancy: { trialFormat: "DAY" } }), { stage: "DECISION" })).toThrow(/пробный день/);
  });

  it("медсестре и бухгалтеру он не нужен", () => {
    expect(planStageChange(subject({ vacancy: { trialFormat: "NONE" } }), { stage: "HIRED" }).stage).toBe("HIRED");
    expect(planStageChange(subject({ vacancy: null }), { stage: "DECISION" }).stage).toBe("DECISION");
  });

  it("назначенный, но не состоявшийся пробный урок не считается", () => {
    const planned = subject({ meetings: [{ kind: "TRIAL_LESSON", outcome: "PLANNED" }] });
    const missed = subject({ meetings: [{ kind: "TRIAL_LESSON", outcome: "NO_SHOW" }] });
    const done = subject({ meetings: [{ kind: "TRIAL_LESSON", outcome: "ATTENDED" }] });
    expect([trialPending(planned), trialPending(missed), trialPending(done)]).toEqual([true, true, false]);
  });

  it("можно пропустить, указав причину", () => {
    const plan = planStageChange(subject(), { stage: "DECISION", trialSkipReason: "Работал у нас летом" });
    expect(plan).toEqual({ stage: "DECISION", closeReason: null, trialSkipReason: "Работал у нас летом" });
  });
});

describe("исходы", () => {
  it("отказ требует причину, резерв — нет", () => {
    expect(() => planStageChange(subject(), { stage: "REJECTED" })).toThrow(/причину/);
    expect(() => planStageChange(subject(), { stage: "DECLINED", closeReason: null })).toThrow(/причину/);
    expect(planStageChange(subject(), { stage: "RESERVE" }).closeReason).toBeNull();
  });

  it("возврат в работу и смена исхода не тянут старую причину", () => {
    const rejected = subject({ stage: "REJECTED", closeReason: "Не хватает опыта" });
    expect(planStageChange(rejected, { stage: "CONTACTED" }).closeReason).toBeNull();
    expect(() => planStageChange(rejected, { stage: "DECLINED" })).toThrow(/причину/);
  });
});

describe("этап после назначения встречи", () => {
  it("двигает вперёд, но не назад", () => {
    expect(stageAfterScheduling("NEW", "INTERVIEW")).toBe("INTERVIEW");
    expect(stageAfterScheduling("INTERVIEW", "TRIAL_DAY")).toBe("TRIAL");
    expect(stageAfterScheduling("DECISION", "INTERVIEW")).toBe("DECISION");
    expect(stageAfterScheduling("HIRED", "INTERVIEW")).toBe("HIRED");
  });
  it("возвращает в работу из резерва и отказа", () => {
    expect(stageAfterScheduling("RESERVE", "INTERVIEW")).toBe("INTERVIEW");
    expect(stageAfterScheduling("REJECTED", "TRIAL_LESSON")).toBe("TRIAL");
  });
});

describe("время", () => {
  it("итог ждём после окончания встречи", () => {
    const meeting = { outcome: "PLANNED" as const, startsAt: new Date("2026-12-21T05:00:00Z"), durationMin: 40 };
    expect(awaitsResult(meeting, new Date("2026-12-21T05:39:00Z"))).toBe(false);
    expect(awaitsResult(meeting, new Date("2026-12-21T05:40:00Z"))).toBe(true);
    expect(awaitsResult({ ...meeting, outcome: "ATTENDED" }, new Date("2026-12-22T05:40:00Z"))).toBe(false);
  });
  it("встреча встык с уроком — не накладка", () => {
    const lesson = { startTime: "11:55", endTime: "12:35" };
    expect(overlapsLesson(12 * 60 + 35, 40, lesson)).toBe(false);
    expect(overlapsLesson(11 * 60 + 15, 40, lesson)).toBe(false);
    expect(overlapsLesson(11 * 60 + 20, 40, lesson)).toBe(true);
  });
});

describe("проверка данных", () => {
  it("телефон необязателен, но неверный не проходит", () => {
    expect(createApplicantBody.parse({ fullName: "Проверкин Олег", phone: "+998 " }).phone).toBeNull();
    expect(createApplicantBody.parse({ fullName: "Проверкин Олег", phone: "90 111-22-33" }).phone).toBe("+998901112233");
    expect(createApplicantBody.safeParse({ fullName: "Проверкин Олег", phone: "12345" }).success).toBe(false);
  });
  it("состоявшаяся встреча требует вывода", () => {
    expect(meetingResultBody.safeParse({ outcome: "ATTENDED" }).success).toBe(false);
    expect(meetingResultBody.safeParse({ outcome: "NO_SHOW" }).success).toBe(true);
    expect(meetingResultBody.safeParse({ outcome: "NO_SHOW", newStartsAt: "2026-12-30T10:00:00Z" }).success).toBe(false);
  });
  it("разбирает список этапов", () => {
    expect(listApplicantsQuery.parse({ stage: "NEW,TRIAL" }).stage).toEqual(["NEW", "TRIAL"]);
    expect(listApplicantsQuery.safeParse({ stage: "NOPE" }).success).toBe(false);
  });
  it("закрытые вакансии видят только директор и разработчик", () => {
    const sees = (role: string) => viewerOf({ id: 1, role, employeeId: 1 }).seesPrivate;
    expect([sees("DIRECTOR"), sees("DEVELOPER"), sees("DEPUTY"), sees("ADMIN")]).toEqual([true, true, false, false]);
  });
  it("у каждого вида встречи есть критерии для обеих категорий", () => {
    for (const byKind of Object.values(MEETING_CRITERIA)) {
      expect(Object.values(byKind).every((list) => list.length === 4)).toBe(true);
    }
    expect(MEETING_CRITERIA.STAFF.TRIAL_DAY).not.toContain("Контакт с классом");
    expect(Object.keys(APPLICANT_STAGE_LABELS)).toHaveLength(9);
  });
});

describe("итог одним выбором в журнале", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  const meeting = (id: number, day: string, kind: "INTERVIEW" | "TRIAL_LESSON" = "INTERVIEW", outcome: "PLANNED" | "ATTENDED" = "PLANNED") => ({
    id, kind, outcome, startsAt: new Date(`2026-12-${day}T05:00:00Z`),
  });
  const person = (trialFormat: "NONE" | "LESSON", meetings: ReturnType<typeof meeting>[], stage: "INTERVIEW" | "REJECTED" | "TRIAL" = "INTERVIEW") => ({
    stage, closeReason: null, trialSkipReason: null, vacancy: { trialFormat }, meetings,
  });

  it("«подходит» ведёт на пробный, если он нужен, иначе к решению", () => {
    expect(planQuickResult(person("LESSON", [meeting(1, "10")]), 1, "FIT", now)).toEqual({ outcome: "ATTENDED", verdict: "FIT", change: { stage: "TRIAL" } });
    expect(planQuickResult(person("NONE", [meeting(1, "10")]), 1, "FIT", now).change).toEqual({ stage: "DECISION" });
    const trial = person("LESSON", [meeting(1, "10", "INTERVIEW", "ATTENDED"), meeting(2, "12", "TRIAL_LESSON")], "TRIAL");
    expect(planQuickResult(trial, 2, "FIT", now).change).toEqual({ stage: "DECISION" });
  });
  it("ошибочный отказ можно исправить", () => {
    const rejected = person("LESSON", [meeting(1, "10", "INTERVIEW", "ATTENDED")], "REJECTED");
    expect(planQuickResult(rejected, 1, "NO_SHOW", now)).toEqual({ outcome: "NO_SHOW", verdict: null, change: { stage: "INTERVIEW" } });
    expect(planQuickResult(rejected, 1, null, now)).toEqual({ outcome: "PLANNED", verdict: null, change: { stage: "INTERVIEW" } });
  });
  it("правка старой встречи не меняет этап", () => {
    const two = person("LESSON", [meeting(1, "10"), meeting(2, "12", "TRIAL_LESSON")], "TRIAL");
    expect(planQuickResult(two, 1, "NOT_FIT", now).change).toBeNull();
    expect(planQuickResult(two, 1, "DECLINED", now).change).toEqual({ stage: "DECLINED", closeReason: "Без объяснения" });
  });
  it("до начала встречи итог поставить нельзя, отменить можно", () => {
    const future = person("NONE", [meeting(1, "25")]);
    expect(() => planQuickResult(future, 1, "FIT", now)).toThrow("ещё не началась");
    expect(planQuickResult(future, 1, "CANCELLED", now).outcome).toBe("CANCELLED");
    expect(planQuickResult(future, 1, "DECLINED", now).outcome).toBe("CANCELLED");
  });
});
