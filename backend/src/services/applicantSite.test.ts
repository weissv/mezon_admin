import { describe, expect, it } from "vitest";
import { siteResponseBody } from "../schemas/applicant.schema";
import { summarizeApplicants, type AnalyticsApplicant } from "./applicantAnalytics";
import { checkSiteFile, MAX_SITE_FILE_BYTES } from "./applicantFiles";

const body = (patch: object = {}) => ({ externalId: "job-12345678", fullName: "Проверкин Олег", phone: "90 111-22-33", vacancyId: 3, consent: true, ...patch });

describe("отклик с сайта: данные", () => {
  it("нужны телефон, должность и согласие", () => {
    expect(siteResponseBody.parse(body()).phone).toBe("+998901112233");
    for (const bad of [{ phone: "" }, { phone: null }, { phone: "123" }, { consent: false }, { consent: undefined }, { vacancyId: null }, { externalId: "x" }, { fullName: " " }]) {
      expect(siteResponseBody.safeParse(body(bad)).success, JSON.stringify(bad)).toBe(false);
    }
    expect(siteResponseBody.safeParse(body({ vacancyId: null, position: "Методист" })).success).toBe(true);
  });
  it("метки рекламы не мешают принять отклик", () => {
    expect(siteResponseBody.parse(body({ utm: "мусор", referrer: "x".repeat(900) }))).toMatchObject({ utm: null, referrer: null });
  });
});

describe("отклик с сайта: файл", () => {
  const pdf = Buffer.from("%PDF-1.7 test");
  it("тип берём по содержимому, а не со слов браузера", () => {
    expect(checkSiteFile("Резюме.PDF", pdf)).toMatchObject({ name: "Резюме.pdf", mimeType: "application/pdf" });
    expect(() => checkSiteFile("Резюме.docx", pdf)).toThrow("другой формат");
    expect(() => checkSiteFile("page.html", Buffer.from("<script>"))).toThrow("PDF, Word");
    expect(() => checkSiteFile("a.pdf", Buffer.alloc(MAX_SITE_FILE_BYTES + 1, "%PDF"))).toThrow("5 МБ");
  });
  it("имя файла без путей и невидимых знаков", () => {
    expect(checkSiteFile("..\\..\\etc/Резю\u202eме.pdf", pdf).name).toBe("Резюме.pdf");
    expect(checkSiteFile(".pdf.pdf", pdf).name).toBe(".pdf.pdf");
  });
});

describe("сводка по подбору", () => {
  const now = new Date("2026-12-22T09:00:00Z");
  const m = (day: string, outcome: any, confirmed = true, kind: any = "INTERVIEW") => ({ kind, outcome, confirmed, startsAt: new Date(`2026-12-${day}T05:00:00Z`) });
  const a = (patch: Partial<AnalyticsApplicant>): AnalyticsApplicant => ({ createdAt: new Date("2026-12-22T05:00:00Z"), stage: "INTERVIEW", source: "Сайт", closeReason: null, vacancy: { id: 1, title: "Учитель истории" }, meetings: [], ...patch });
  const people = [
    a({ stage: "HIRED", meetings: [m("01", "ATTENDED"), m("03", "ATTENDED", true, "TRIAL_LESSON")] }),
    a({ source: "OLX", stage: "REJECTED", closeReason: "Не хватает опыта", meetings: [m("10", "ATTENDED")] }),
    a({ source: "OLX", stage: "DECLINED", closeReason: "Далеко ехать", meetings: [m("11", "NO_SHOW", false)] }),
    a({ stage: "NEW" }),
    a({ meetings: [m("28", "PLANNED")] }),
  ];
  it("считает воронку, срывы и источники", () => {
    const s = summarizeApplicants(people, null, now);
    expect([s.total, s.funnel]).toEqual([5, { invited: 4, came: 2, tried: 1, hired: 1 }]);
    expect(s.meetings).toMatchObject({ held: 3, noShow: 1, noResult: 0, confirmed: { held: 3, noShow: 0 }, unconfirmed: { held: 0, noShow: 1 } });
    expect(s.sources).toEqual([{ label: "Сайт", total: 3, open: 2, came: 1, hired: 1 }, { label: "OLX", total: 2, open: 0, came: 1, hired: 0 }]);
    expect(s.rejectReasons).toEqual([{ label: "Не хватает опыта", count: 1 }]);
  });
  it("относит человека к периоду по первой встрече, а не по дате карточки", () => {
    const s = summarizeApplicants(people, new Date("2026-12-09T00:00:00Z"), now);
    expect(s.total).toBe(4);
    expect(s.funnel.hired).toBe(0);
    expect(s.meetings.held).toBe(1);
  });
});
