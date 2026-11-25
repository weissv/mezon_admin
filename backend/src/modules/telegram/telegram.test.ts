// src/modules/telegram/telegram.test.ts
import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { installLeadMocks } from "../../test/prismaLeadMocks";
import { esc } from "./format";
import { renderLeadCard, leadKeyboard } from "./templates/leads";
import { renderMaintenanceApproval } from "./templates/approvals";
import { readPrefs, isCategoryEnabled, categoriesForRole } from "./prefs";
import { requireStaff } from "./context";
import { isQuietHours, resolveRecipients } from "./notifier";
import { meetingDayMenu, meetingTimeMenu } from "./templates/leads";
import { parseSchoolKey, schoolDayOfWeek } from "../../utils/time";
import { approveMaintenance, rejectMaintenance } from "../../services/ApprovalService";

const lead: any = {
  id: 12,
  parentName: "<b>Хакер</b> & Co",
  phone: "+998901234567",
  childName: null,
  grade: 7,
  source: "Hero Screen",
  channel: "WEBSITE",
  status: "NEW",
  assigneeId: null,
  assignee: null,
  meetingAt: null,
  lostReason: null,
  quizScore: 7,
  quizMax: 10,
  quizTier: "partial",
  utmSource: "instagram",
  utmMedium: null,
  utmCampaign: null,
  createdAt: new Date("2026-11-26T09:00:00Z"),
};

describe("Шаблоны бота", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("экранирует HTML", () => {
    expect(esc(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });

  it("карточка заявки экранирует ввод родителя и показывает номер текстом", () => {
    const card = renderLeadCard(lead, { previousLeads: [{ id: 3, createdAt: new Date("2026-11-01T09:00:00Z") }] });
    expect(card.text).toContain("&lt;b&gt;Хакер&lt;/b&gt; &amp; Co");
    expect(card.text).not.toContain("<b>Хакер</b>");
    expect(card.text).toContain("+998 90 123-45-67");
    expect(card.text).not.toContain("tel:");
    expect(card.text).toContain("Обращался(ась) раньше: #3");
    expect(card.text).toContain("квиз 7/10 (частичное совпадение)");
  });

  it("показывает способ связи, повторы и просроченный шаг", () => {
    const card = renderLeadCard({
      ...lead,
      status: "CONTACTED",
      contactMethod: "whatsapp",
      repeatCount: 2,
      nextActionAt: new Date(Date.now() - 3600_000),
      nextActionNote: "Перезвонить <папе>",
    });
    expect(card.text).toContain("Удобнее: <b>WhatsApp</b>");
    expect(card.text).toContain("повторно: 2 раз");
    expect(card.text).toContain("🔴 Просрочено: Перезвонить &lt;папе&gt;");
    const data = card.keyboard!.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(["ld:mt:12", "ld:rm:12", "ld:menu:12"]));
  });

  it("меню встречи: дни без воскресенья, время с корректным callback", () => {
    const days = meetingDayMenu(lead).inline_keyboard.flat().map((b: any) => b.callback_data).filter((d: string) => d.startsWith("ld:md:"));
    expect(days).toHaveLength(9);
    for (const value of days) {
      const key = value.split(":")[3];
      const date = parseSchoolKey(key, "1200")!;
      expect(schoolDayOfWeek(date)).not.toBe(7);
    }
    const times = meetingTimeMenu(lead, "20261128").inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(times).toContain("ld:mtt:12:202611281000");
    for (const value of [...days, ...times]) expect(Buffer.byteLength(value)).toBeLessThanOrEqual(64);
  });

  it("время по Ташкенту: 28.11 10:00 = 05:00 UTC", () => {
    expect(parseSchoolKey("20261128", "1000")!.toISOString()).toBe("2026-11-28T05:00:00.000Z");
    expect(parseSchoolKey("20261340", "1000")).toBeNull();
  });

  it("ночью уведомления беззвучные", () => {
    expect(isQuietHours(new Date("2026-11-26T18:30:00Z"))).toBe(true); // 23:30 Ташкент
    expect(isQuietHours(new Date("2026-11-26T05:00:00Z"))).toBe(false); // 10:00 Ташкент
  });

  it("новая заявка без ответственного — кнопки «Беру», «Связались», «Спам»", () => {
    const data = leadKeyboard(lead).inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).toEqual(expect.arrayContaining(["ld:take:12", "ld:st:12:CONTACTED", "ld:st:12:SPAM", "ld:menu:12"]));
    for (const value of data) expect(Buffer.byteLength(value)).toBeLessThanOrEqual(64);
  });

  it("взятая заявка — без кнопки «Беру»", () => {
    const taken = { ...lead, assigneeId: 3, assignee: { id: 3, firstName: "Анна", lastName: "Петрова" } };
    const card = renderLeadCard(taken);
    expect(card.text).toContain("Петрова А.");
    const data = card.keyboard!.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(data).not.toContain("ld:take:12");
  });

  it("кнопка «Открыть в ERP» только для публичного адреса", () => {
    vi.stubEnv("ERP_PUBLIC_URL", "http://localhost:5173");
    expect(leadKeyboard(lead).inline_keyboard.flat().some((b: any) => b.url)).toBe(false);
    vi.stubEnv("ERP_PUBLIC_URL", "https://erp.mezon.uz/");
    const url = leadKeyboard(lead).inline_keyboard.flat().find((b: any) => b.url) as any;
    expect(url.url).toBe("https://erp.mezon.uz/leads?id=12");
  });

  it("решённая заявка на ремонт — без кнопок согласования", () => {
    const base: any = {
      id: 5,
      title: "Сломан <проектор>",
      type: "REPAIR",
      status: "PENDING",
      createdAt: new Date(),
      requester: { firstName: "Иван", lastName: "Иванов", user: { role: "TEACHER" } },
    };
    expect(renderMaintenanceApproval(base).keyboard!.inline_keyboard[0].map((b: any) => b.callback_data)).toEqual([
      "mt:ok:5",
      "mt:no:5",
    ]);
    expect(renderMaintenanceApproval(base).text).toContain("Сломан &lt;проектор&gt;");
    const decided = renderMaintenanceApproval({ ...base, status: "APPROVED", approvedBy: { firstName: "Олег", lastName: "Сидоров" } });
    expect(decided.keyboard!.inline_keyboard.flat().some((b: any) => b.callback_data)).toBe(false);
    expect(decided.text).toContain("Одобрено");
  });
});

describe("Настройки уведомлений", () => {
  it("по умолчанию включено всё, явно выключенное — выключено", () => {
    const prefs = readPrefs({ leads: false });
    expect(prefs.leads).toBe(false);
    expect(prefs.digest).toBe(true);
  });

  it("категория недоступна чужой роли, даже если включена", () => {
    expect(isCategoryEnabled("TEACHER", null, "leads")).toBe(false);
    expect(isCategoryEnabled("ADMIN", null, "leads")).toBe(true);
    expect(categoriesForRole("TEACHER")).not.toContain("approvals");
  });
});

describe("Доступ к действиям бота", () => {
  let p: ReturnType<typeof installLeadMocks>;
  const ctx = (fromId?: number) =>
    ({
      from: fromId ? { id: fromId } : undefined,
      callbackQuery: { id: "1" },
      answerCbQuery: vi.fn().mockResolvedValue(true),
      reply: vi.fn().mockResolvedValue(true),
    }) as any;

  beforeEach(() => {
    p = installLeadMocks();
  });

  it("непривязанный Telegram не может нажимать кнопки", async () => {
    p.user.findFirst.mockResolvedValue(null);
    const c = ctx(555);
    expect(await requireStaff(c, ["ADMIN"])).toBeNull();
    expect(c.answerCbQuery).toHaveBeenCalledWith(expect.stringContaining("не привязан"), { show_alert: true });
  });

  it("ищет только активных пользователей", async () => {
    p.user.findFirst.mockResolvedValue(null);
    await requireStaff(ctx(555));
    expect(p.user.findFirst.mock.calls[0][0].where).toEqual({ telegramChatId: "555", deletedAt: null });
  });

  it("учитель не может работать с заявками с сайта", async () => {
    p.user.findFirst.mockResolvedValue({ id: 1, role: "TEACHER", employeeId: 1, employee: {}, telegramBlockedAt: null });
    const c = ctx(555);
    expect(await requireStaff(c, ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN"])).toBeNull();
    expect(c.answerCbQuery).toHaveBeenCalledWith(expect.stringContaining("нет доступа"), { show_alert: true });
  });

  it("директор проходит любую проверку роли", async () => {
    p.user.findFirst.mockResolvedValue({ id: 1, role: "DIRECTOR", employeeId: 1, employee: {}, telegramBlockedAt: null });
    expect(await requireStaff(ctx(555), ["ADMIN"])).not.toBeNull();
  });

  it("получатели: только с нужной категорией, без исключённых, с доп. чатами без дублей", async () => {
    p.user.findMany.mockResolvedValue([
      { id: 1, role: "ADMIN", telegramChatId: "100", telegramPrefs: null },
      { id: 2, role: "ADMIN", telegramChatId: "200", telegramPrefs: { leads: false } },
      { id: 3, role: "DEPUTY", telegramChatId: "300", telegramPrefs: null },
    ]);
    const recipients = await resolveRecipients({
      category: "leads",
      roles: ["ADMIN", "DEPUTY"],
      excludeUserIds: [3],
      extraChatIds: ["100", "-1001"],
    });
    expect(recipients.map((r) => r.chatId)).toEqual(["100", "-1001"]);
    expect(p.user.findMany.mock.calls[0][0].where.telegramBlockedAt).toBeNull();
  });
});

describe("Правила согласования заявок (общие для ERP и бота)", () => {
  let p: ReturnType<typeof installLeadMocks>;
  const teacherRequest = { id: 9, status: "PENDING", isUnrepairable: false, requester: { user: { role: "TEACHER" } } };
  const staffRequest = { ...teacherRequest, requester: { user: { role: "ZAVHOZ" } } };

  beforeEach(() => {
    p = installLeadMocks();
    p.maintenanceRequest.update.mockResolvedValue({ id: 9 });
    p.maintenanceRequest.findFirst.mockResolvedValue(null);
  });

  it("завуч не одобряет заявки не-учителей", async () => {
    p.maintenanceRequest.findUnique.mockResolvedValue(staffRequest);
    await expect(approveMaintenance(9, { userId: 1, role: "DEPUTY", employeeId: 1 })).rejects.toThrow(/только заявки учителей/);
  });

  it("директор не одобряет обычные заявки учителей", async () => {
    p.maintenanceRequest.findUnique.mockResolvedValue(teacherRequest);
    await expect(approveMaintenance(9, { userId: 1, role: "DIRECTOR", employeeId: 1 })).rejects.toThrow(/одобряет завуч/);
  });

  it("повторное решение по уже рассмотренной заявке запрещено (двойное нажатие)", async () => {
    p.maintenanceRequest.findUnique.mockResolvedValue({ ...teacherRequest, status: "APPROVED" });
    await expect(approveMaintenance(9, { userId: 1, role: "DEPUTY", employeeId: 1 })).rejects.toThrow(/уже рассмотрена/);
    expect(p.maintenanceRequest.update).not.toHaveBeenCalled();
  });

  it("учитель не может согласовывать", async () => {
    await expect(rejectMaintenance(9, { userId: 1, role: "TEACHER", employeeId: 1 }, "нет")).rejects.toThrow(/директор и завуч/);
  });

  it("завуч одобряет заявку учителя", async () => {
    p.maintenanceRequest.findUnique.mockResolvedValue(teacherRequest);
    await approveMaintenance(9, { userId: 1, role: "DEPUTY", employeeId: 4 });
    expect(p.maintenanceRequest.update.mock.calls[0][0].data).toMatchObject({ status: "APPROVED", approvedById: 4 });
  });
});
