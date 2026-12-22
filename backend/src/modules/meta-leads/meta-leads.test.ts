import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { installLeadMocks } from "../../test/prismaLeadMocks";
import { LeadService } from "../../services/LeadService";
import { leadEvents } from "../../services/leadEvents";
import { renderLeadCard } from "../telegram/templates/leads";
import * as notifier from "../telegram/notifier";
import { fetchFormLeads, resetMetaClient } from "./client";
import { mapMetaLead, type MetaLead } from "./mapper";
import { ALERT_AFTER_FAILURES, resetMetaPoller, runMetaLeadsOnce, syncMetaLeads } from "./poller";

const NOW = new Date("2026-12-22T14:00:00Z");
const MINUTE = 60_000;

const lead = (over: Partial<MetaLead> = {}): MetaLead => ({
  id: "1234567890",
  created_time: "2026-12-22T12:30:00+0000",
  ad_name: "1-4_дай_я_сам_ГОТОВО",
  campaign_name: "Набор_Форма_дек2026",
  platform: "ig",
  field_data: [
    { name: "в_какой_класс_рассматриваете_поступление?", values: ["1–4_класс"] },
    { name: "когда_планируете_переход?", values: ["с_18_января"] },
    { name: "full_name", values: ["Нигора Каримова"] },
    { name: "phone_number", values: ["+998901234567"] },
  ],
  ...over,
});

const metaError = (code: number, message: string) =>
  Object.assign(new Error("x"), {
    isAxiosError: true,
    config: { headers: { Authorization: "Bearer secret-token" } },
    response: { data: { error: { message, code } } },
  });

describe("mapMetaLead", () => {
  it("переносит имя, телефон, ответы, рекламу и время отправки", () => {
    const { input, extras } = mapMetaLead(lead());
    expect(input).toMatchObject({
      externalId: "meta-1234567890",
      parentName: "Нигора Каримова",
      phone: "+998901234567",
      grade: null,
      source: "Реклама Meta",
      utm: { source: "meta", medium: "instagram", campaign: "Набор_Форма_дек2026", content: "1-4_дай_я_сам_ГОТОВО" },
    });
    expect(extras).toMatchObject({
      channel: "META",
      formAnswers: "Класс: 1–4 класс · Переход: с 18 января",
      submittedAt: new Date("2026-12-22T12:30:00Z"),
    });
  });

  it("не теряет заявку с кривым номером, без имени и с нулевым символом", () => {
    const { input, extras } = mapMetaLead(
      lead({ field_data: [{ name: "phone_number", values: ["123"] }, { name: "город", values: ["Таш\u0000кент"] }] })
    );
    expect(input.phone).toBe("123");
    expect(input.parentName).toBe("Имя не указано");
    expect(extras.formAnswers).toBe("⚠️ Проверьте номер телефона · Город: Ташкент");
    expect(mapMetaLead(lead({ field_data: undefined })).input.phone).toBe("нет номера");
  });
});

describe("загрузка", () => {
  let p: ReturnType<typeof installLeadMocks>;
  let notify: ReturnType<typeof vi.spyOn>;
  const texts = () => notify.mock.calls.map(([options]: any) => options.message.text as string);

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    p = installLeadMocks();
    p.metaLeadImport = { findMany: vi.fn().mockResolvedValue([]), upsert: vi.fn().mockResolvedValue({}) };
    vi.stubEnv("META_LEADS_ACCESS_TOKEN", "secret-token");
    vi.stubEnv("META_LEAD_FORM_IDS", "555, мусор");
    vi.stubEnv("META_LEADS_POLL_SECONDS", "60");
    notify = vi.spyOn(notifier, "notify").mockResolvedValue(1);
    for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    resetMetaClient();
    resetMetaPoller();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.stubEnv("META_LEADS_ACCESS_TOKEN", "");
    vi.stubEnv("META_LEAD_FORM_IDS", "");
  });

  const respond = (...leads: MetaLead[]) => vi.spyOn(axios, "get").mockResolvedValue({ data: { data: leads } });
  const intakeOk = () =>
    vi.spyOn(LeadService, "intake").mockResolvedValue({ lead: { id: 9 }, duplicate: false, merged: false } as any);

  it("создаёт только новые заявки, старшие первыми", async () => {
    respond(lead({ id: "33333333", created_time: "2026-12-22T13:00:00+0000" }), lead({ id: "22222222" }), lead({ id: "11111111" }));
    p.metaLeadImport.findMany.mockResolvedValue([{ metaLeadId: "11111111" }]);
    const intake = intakeOk();

    expect(await syncMetaLeads()).toMatchObject({ imported: 2, stale: 0, errors: [], outage: false });
    expect(intake.mock.calls.map(([input]) => input.externalId)).toEqual(["meta-22222222", "meta-33333333"]);
    expect(p.metaLeadImport.upsert).toHaveBeenCalledTimes(2);
  });

  it("сбой одной заявки не тормозит опрос, а её данные не попадают в ошибку", async () => {
    respond(lead({ id: "11111111" }), lead({ id: "22222222" }));
    vi.spyOn(LeadService, "intake").mockImplementation(async (input) => {
      if (input.externalId === "meta-11111111") throw new Error(`Invalid create: ${input.parentName} ${input.phone}`);
      return { lead: { id: 9 }, duplicate: false, merged: false } as any;
    });

    for (let run = 0; run < ALERT_AFTER_FAILURES + 2; run += 1) expect(await runMetaLeadsOnce()).toBe(MINUTE);
    expect(p.metaLeadImport.upsert.mock.calls.every(([args]: any) => args.where.metaLeadId === "22222222")).toBe(true);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain("Часть заявок");
    expect(texts()[0]).toContain("лид 11111111");
    expect(texts()[0]).not.toContain("Нигора");
    expect(texts()[0]).not.toContain("901234567");
  });

  it("когда Meta недоступна — опрос реже, одно предупреждение и сообщение о восстановлении", async () => {
    const get = vi.spyOn(axios, "get").mockRejectedValue(metaError(2, "Service unavailable"));
    const delays: number[] = [];
    for (let run = 0; run < 6; run += 1) delays.push(await runMetaLeadsOnce());
    expect(delays.map((ms) => ms / MINUTE)).toEqual([2, 4, 8, 15, 15, 15]);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain("не загружаются");

    get.mockResolvedValue({ data: { data: [] } });
    expect(await runMetaLeadsOnce()).toBe(MINUTE);
    expect(texts()[1]).toContain("снова загружаются");
  });

  it("об отклонённом токене предупреждает сразу и повторяет, пока сообщение не доставлено", async () => {
    vi.spyOn(axios, "get").mockRejectedValue(metaError(190, "Session has expired"));
    notify.mockResolvedValueOnce(0);
    for (let run = 0; run < 3; run += 1) await runMetaLeadsOnce();
    expect(texts()).toHaveLength(2);
    expect(texts()[0]).toContain("Session has expired");
  });

  it("о заявках старше суток — одно общее сообщение вместо карточек", async () => {
    respond(lead({ id: "1", created_time: "2026-12-10T10:00:00+0000" }), lead({ id: "2", created_time: "2026-12-11T10:00:00+0000" }), lead({ id: "3" }));
    const intake = intakeOk();
    await runMetaLeadsOnce();
    expect(intake.mock.calls.map(([, extras]) => extras?.quiet)).toEqual([true, true, false]);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain("прежние заявки: 2");
  });

  it("проходит все страницы и не кладёт токен в адрес", async () => {
    const get = vi
      .spyOn(axios, "get")
      .mockResolvedValueOnce({ data: { data: [lead({ id: "1" })], paging: { next: "x", cursors: { after: "abc" } } } })
      .mockResolvedValueOnce({ data: { data: [lead({ id: "2" })], paging: { cursors: { after: "def" } } } });

    expect((await fetchFormLeads("555")).map((item) => item.id)).toEqual(["1", "2"]);
    expect((get.mock.calls[1][1] as any).params.after).toBe("abc");
    expect(JSON.stringify([get.mock.calls[0][0], (get.mock.calls[0][1] as any).params])).not.toContain("secret-token");
  });

  it("без прав на рекламные поля читает заявки без них и не повторяет лишний запрос; токен не попадает в ошибку", async () => {
    const denied = metaError(200, "(#200) Missing permissions");
    const get = vi.spyOn(axios, "get").mockRejectedValueOnce(denied).mockResolvedValue({ data: { data: [lead()] } });
    expect(await fetchFormLeads("555")).toHaveLength(1);
    expect(await fetchFormLeads("555")).toHaveLength(1);
    expect(get).toHaveBeenCalledTimes(3);
    expect((get.mock.calls[2][1] as any).params.fields).not.toContain("ad_name");

    get.mockRejectedValue(denied);
    const error = await fetchFormLeads("555").catch((e) => e);
    expect(error.message).toBe("(#200) Missing permissions");
    expect(JSON.stringify(error)).not.toContain("secret-token");
  });

  describe("вместе с LeadService", () => {
    const open = (over: object = {}) => ({
      id: 7, parentName: "Нигора Каримова", phone: "+998901234567", grade: null, formAnswers: null, contactMethod: null,
      quizScore: null, utmSource: null, status: "CONTACTED", lastRepeatAt: null, ...over,
    });
    let emit: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      emit = vi.spyOn(leadEvents, "emit").mockImplementation(() => undefined);
      p.lead.findUnique.mockResolvedValue(null);
      p.leadActivity.findFirst.mockResolvedValue(null);
      p.leadActivity.create.mockResolvedValue({});
      p.lead.findMany.mockResolvedValue([]);
      p.lead.update.mockImplementation(async ({ data }: any) => ({ ...open(), ...data }));
      p.lead.create.mockImplementation(async ({ data }: any) => ({
        ...data, id: 41, status: "NEW", assignee: null, assigneeId: null, repeatCount: 0, nextActionAt: null,
      }));
    });

    const intake = (over: Partial<MetaLead> = {}) => {
      const { input, extras } = mapMetaLead(lead(over));
      return LeadService.intake(input, extras);
    };

    it("сохраняет канал, ответы и время, карточка в Telegram их показывает", async () => {
      const { lead: saved } = await intake();
      expect(saved).toMatchObject({ channel: "META", createdAt: new Date("2026-12-22T12:30:00Z"), consentAt: new Date("2026-12-22T12:30:00Z") });
      const card = renderLeadCard(saved);
      expect(card.text).toContain("Новая заявка из рекламы");
      expect(card.text).toContain("Класс: 1–4 класс");
      expect(emit).toHaveBeenCalledWith("created", expect.anything());
    });

    it.each([
      ["тот же диапазон", { formAnswers: "Класс: 1–4 класс · Переход: сейчас" }, true],
      ["другой диапазон", { formAnswers: "Класс: 5–9 класс" }, false],
      ["точный класс внутри диапазона", { grade: 3 }, true],
      ["точный класс вне диапазона", { grade: 7 }, false],
      ["класс неизвестен", {}, true],
    ])("повтор с того же номера, %s", async (_name, existing, merged) => {
      p.lead.findMany.mockResolvedValueOnce([open(existing)]);
      expect((await intake()).merged).toBe(merged);
    });

    it("повтор пишет в историю ответы и настоящее время обращения", async () => {
      p.lead.findMany.mockResolvedValueOnce([open()]);
      await intake();
      expect(p.lead.update.mock.calls[0][0].data.lastRepeatAt).toEqual(new Date("2026-12-22T12:30:00Z"));
      expect(p.leadActivity.create.mock.calls[0][0].data.text).toBe(
        "Повторная заявка из рекламы Meta · Класс: 1–4 класс · Переход: с 18 января"
      );
    });

    it("одинаковый нераспознанный номер не объединяет заявки", async () => {
      p.lead.findMany.mockResolvedValue([open({ phone: "123" })]);
      const result = await intake({ field_data: [{ name: "phone_number", values: ["123"] }] });
      expect(result.merged).toBe(false);
      expect(p.lead.create).toHaveBeenCalled();
    });

    it("тихая загрузка не рассылает карточки", async () => {
      const { input, extras } = mapMetaLead(lead());
      await LeadService.intake(input, { ...extras, quiet: true });
      expect(emit).not.toHaveBeenCalled();
    });
  });
});
