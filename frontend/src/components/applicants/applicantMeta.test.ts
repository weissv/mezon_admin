import { describe, expect, it } from "vitest";
import type { MeetingBrief, TrialFormat, VacancyBrief } from "../../types/applicant";
import { layoutLanes } from "./ApplicantCalendar";
import { funnelFor, nextStep, stageLabel } from "./applicantMeta";

const vacancy = (trialFormat: TrialFormat): VacancyBrief => ({ id: 1, title: "Должность", category: "STAFF", trialFormat, status: "OPEN", isPrivate: false });
const HOUR = 3_600_000;
const meeting = (patch: Partial<MeetingBrief> = {}, shift = -24 * HOUR): MeetingBrief => ({
  id: 1, kind: "INTERVIEW", startsAt: new Date(Date.now() + shift).toISOString(), durationMin: 40, outcome: "PLANNED", verdict: null, confirmed: false, ...patch,
});
const subject = (patch: object) => ({ stage: "INTERVIEW" as const, closeReason: null, meetings: [], vacancy: vacancy("NONE"), trialPending: false, ...patch });

describe("подсказка «что дальше»", () => {
  it("сначала просит внести итог прошедшей встречи", () => {
    expect(nextStep(subject({ meetings: [meeting()] }))?.title).toBe("Внесите итог встречи");
  });
  it("показывает ближайшую встречу", () => {
    expect(nextStep(subject({ meetings: [meeting({ kind: "TRIAL_DAY" }, 48 * HOUR)] }))?.title).toBe("Пробный день");
  });
  it("после собеседования без пробного этапа предлагает решать, а не звать снова", () => {
    expect(nextStep(subject({ meetings: [meeting({ outcome: "ATTENDED" })] }))?.title).toBe("Решить, что дальше");
  });
  it("предлагает именно тот пробный этап, который задан в вакансии", () => {
    const meetings = [meeting({ outcome: "ATTENDED" })];
    expect(nextStep(subject({ meetings, trialPending: true, vacancy: vacancy("DAY") }))?.title).toBe("Назначить пробный день");
    expect(nextStep(subject({ meetings, trialPending: true, vacancy: vacancy("LESSON") }))?.title).toBe("Назначить пробный урок");
  });
  it("после неявки спрашивает, звать ли снова, а у закрытой карточки показывает причину", () => {
    expect(nextStep(subject({ meetings: [meeting({ outcome: "NO_SHOW" })] }))?.title).toBe("Не пришёл: звать ли снова?");
    expect(nextStep(subject({ stage: "REJECTED", closeReason: "Не хватает опыта" }))?.title).toBe("Не хватает опыта");
  });
});

describe("этапы и календарь", () => {
  it("не показывает пробный этап, если вакансии он не нужен", () => {
    expect(funnelFor({ stage: "NEW", vacancy: vacancy("NONE") })).not.toContain("TRIAL");
    expect(funnelFor({ stage: "NEW", vacancy: vacancy("DAY") })).toContain("TRIAL");
    expect(stageLabel("TRIAL", vacancy("DAY"))).toBe("Пробный день");
  });
  it("ставит пересекающиеся встречи рядом, а последовательные — на всю ширину", () => {
    const at = (h: number, m: number) => ({ startsAt: new Date(2026, 0, 5, h, m).toISOString(), durationMin: 40 });
    const lanes = layoutLanes([at(10, 0), at(10, 20), at(11, 0), at(13, 0)]);
    expect(lanes.map((x) => [x.lane, x.lanes])).toEqual([[0, 2], [1, 2], [0, 1], [0, 1]]);
  });
});
