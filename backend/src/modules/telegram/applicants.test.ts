import { beforeEach, describe, expect, it, vi } from "vitest";
import { installLeadMocks } from "../../test/prismaLeadMocks";
import { renderMeeting, renderMeetingForGuest, meetingKeyboard, meetingWhen } from "./templates/applicants";
import { askApplicantResults, remindApplicantMeetings } from "./handlers/applicants";
import { setTelegramApi } from "./notifier";

const now = new Date("2026-12-22T09:00:00Z"); // 14:00 по Ташкенту
const meeting = (patch: any = {}, applicant: any = {}): any => ({
  id: 7, applicantId: 3, kind: "INTERVIEW", startsAt: new Date("2026-12-22T09:40:00Z"), durationMin: 40, outcome: "PLANNED", verdict: null,
  confirmed: false, topic: null, place: null, summary: null, interviewers: [], ...patch,
  applicant: {
    id: 3, fullName: "<b>Проверкин</b> Олег", phone: "+998901112233", stage: "INTERVIEW", closeReason: null, trialSkipReason: null, responsible: null,
    vacancy: { id: 1, title: "Учитель истории", category: "TEACHING", trialFormat: "LESSON", status: "OPEN", isPrivate: false }, ...applicant,
  },
});
const past = (patch: any = {}, applicant: any = {}) => meeting({ startsAt: new Date("2026-12-22T08:00:00Z"), ...patch }, applicant);
const data = (m: any) => meetingKeyboard(m, now).inline_keyboard.flat().map((x: any) => x.callback_data).filter(Boolean);
const user = (id: number, role: string) => ({ id, role, telegramChatId: `c${id}`, telegramPrefs: null });

describe("соискатели в боте: карточка", () => {
  it("экранирует ввод и пишет время понятно", () => {
    const card = renderMeeting(meeting(), { now });
    expect(card.text).toContain("&lt;b&gt;Проверкин&lt;/b&gt;");
    expect(card.text).toContain("сегодня, 14:40");
    expect(card.text).toContain("Ещё не подтвердил");
    expect(meetingWhen(new Date("2026-12-23T04:20:00Z"), now)).toBe("завтра, 09:20");
  });
  it("до встречи — подтвердить или отменить, после — итоги, потом — исправить", () => {
    expect(data(meeting())).toEqual(["ap:ok:7", "ap:r:7:CANCELLED"]);
    expect(data(meeting({ confirmed: true }))).toEqual(["ap:r:7:CANCELLED"]);
    expect(data(past())).toEqual(["FIT", "UNSURE", "NOT_FIT", "NO_SHOW", "CANCELLED"].map((x) => `ap:r:7:${x}`));
    expect(data(past({ outcome: "ATTENDED", verdict: "FIT" }))).toEqual(["ap:undo:7"]);
    expect(data(past({ outcome: "RESCHEDULED" }))).toEqual([]);
  });
  it("собеседующему без доступа не показываем телефон, заметки и кнопки", () => {
    const card = renderMeetingForGuest(meeting({ summary: "Просит высокую ставку", topic: "7-А, история" }), { now });
    expect(card.text).toContain("7-А, история");
    expect(card.text).not.toMatch(/111|ставку/);
    expect(card.keyboard).toBeUndefined();
  });
});

describe("соискатели в боте: напоминания", () => {
  let p: any;
  let sent: Array<[string, string]>;
  beforeEach(() => {
    p = installLeadMocks();
    p.applicantMeeting = { findMany: vi.fn(), update: vi.fn() };
    p.telegramMessageRef.create.mockResolvedValue({});
    sent = [];
    setTelegramApi({ sendMessage: vi.fn(async (chat: string, text: string) => (sent.push([chat, text]), { message_id: sent.length })) } as any);
  });
  const people = (...all: any[]) =>
    p.user.findMany.mockImplementation(async ({ where }: any) =>
      all.filter((u) => where.OR.some((o: any) => (o.role ? o.role.in.includes(u.role) : o.id.in.includes(u.id))))
    );

  it("закрытую вакансию завуч и администратор не получают", async () => {
    p.applicantMeeting.findMany.mockResolvedValue([meeting({}, { vacancy: { title: "Завуч", trialFormat: "NONE", isPrivate: true } })]);
    people(user(1, "DIRECTOR"), user(2, "DEPUTY"), user(3, "ADMIN"));
    await remindApplicantMeetings(now);
    expect(sent.map(([chat]) => chat)).toEqual(["c1"]);
    expect(p.applicantMeeting.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { reminderAt: now } });
  });
  it("учителю на пробном пишем коротко, а итог ждём от тех, у кого есть доступ", async () => {
    const trial = { interviewers: [{ id: 50, firstName: "Инна", lastName: "Учебная", user: { id: 5 } }] };
    people(user(1, "DIRECTOR"), user(5, "TEACHER"));
    p.applicantMeeting.findMany.mockResolvedValue([meeting(trial)]);
    await remindApplicantMeetings(now);
    expect(sent.find(([chat]) => chat === "c5")![1]).not.toContain("111-22-33");
    expect(sent.find(([chat]) => chat === "c1")![1]).toContain("111-22-33");
    sent.length = 0;
    p.applicantMeeting.findMany.mockResolvedValue([past(trial)]);
    expect(await askApplicantResults(now)).toBe(1);
    expect(sent.map(([chat]) => chat)).toEqual(["c1"]);
  });
  it("если есть ответственный, остальных не беспокоим", async () => {
    people(user(1, "DIRECTOR"), user(2, "DEPUTY"));
    p.applicantMeeting.findMany.mockResolvedValue([past({}, { responsible: { id: 20, firstName: "Дина", lastName: "Завуч", user: { id: 2 } } })]);
    await askApplicantResults(now);
    expect(sent.map(([chat]) => chat)).toEqual(["c2"]);
  });
  it("не спрашивает, пока встреча идёт, и ночью", async () => {
    p.applicantMeeting.findMany.mockResolvedValue([past({ durationMin: 480 })]);
    expect(await askApplicantResults(now)).toBe(0);
    expect(await askApplicantResults(new Date("2026-12-22T18:00:00Z"))).toBe(0);
  });
});
