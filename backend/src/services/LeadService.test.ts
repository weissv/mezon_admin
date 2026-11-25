// src/services/LeadService.test.ts
import { describe, it, expect, beforeEach, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { installLeadMocks } from "../test/prismaLeadMocks";
import { LeadService } from "./LeadService";
import { leadEvents } from "./leadEvents";
import { publicLeadBodySchema, updateLeadBodySchema } from "../schemas/lead.schema";
import { ValidationError } from "../utils/errors";

const baseLead = {
  id: 7,
  externalId: "ext-123456",
  parentName: "Нигора",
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
  firstResponseAt: null,
  createdAt: new Date("2026-11-26T09:00:00Z"),
  updatedAt: new Date("2026-11-26T09:00:00Z"),
};

const webActor = { employeeId: 3, userId: 30, via: "WEB" as const };

describe("LeadService", () => {
  let p: ReturnType<typeof installLeadMocks>;
  const emitted: string[] = [];

  beforeEach(() => {
    p = installLeadMocks();
    emitted.length = 0;
    vi.spyOn(leadEvents, "emit").mockImplementation((event: string) => {
      emitted.push(event);
    });
    p.lead.findMany.mockResolvedValue([]);
  });

  describe("intake", () => {
    const input = publicLeadBodySchema.parse({
      externalId: "ext-123456",
      parentName: "  Нигора ",
      phone: "+998 (90) 123-45-67",
      grade: "7",
      source: "Hero Screen",
      quiz: { score: 7, max: 10, tier: "partial" },
      utm: { source: "instagram" },
      consent: true,
    });

    it("создаёт заявку с нормализованным телефоном и событием created", async () => {
      p.lead.findUnique.mockResolvedValue(null);
      p.lead.create.mockResolvedValue(baseLead);

      const result = await LeadService.intake(input);

      expect(result.duplicate).toBe(false);
      const data = p.lead.create.mock.calls[0][0].data;
      expect(data.phone).toBe("+998901234567");
      expect(data.parentName).toBe("Нигора");
      expect(data.grade).toBe(7);
      expect(data.quizScore).toBe(7);
      expect(data.utmSource).toBe("instagram");
      expect(data.consentAt).toBeInstanceOf(Date);
      expect(emitted).toEqual(["created"]);
    });

    it("повторная отправка с тем же externalId не создаёт дубль и не шлёт уведомление", async () => {
      p.lead.findUnique.mockResolvedValue(baseLead);

      const result = await LeadService.intake(input);

      expect(result).toEqual({ lead: baseLead, duplicate: true, merged: false });
      expect(p.lead.create).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
    });

    it("повторная заявка с того же номера, пока прошлая открыта, дописывается в неё", async () => {
      p.lead.findUnique.mockResolvedValue(null);
      p.leadActivity.findFirst.mockResolvedValue(null);
      p.lead.findMany.mockResolvedValueOnce([{ ...baseLead, status: "CONTACTED", assigneeId: 3, grade: 7, repeatCount: 0 }]);
      p.lead.update.mockResolvedValue({ ...baseLead, repeatCount: 1 });
      p.leadActivity.create.mockResolvedValue({});

      const result = await LeadService.intake({ ...input, externalId: "ext-repeat-1" });

      expect(result.merged).toBe(true);
      expect(p.lead.create).not.toHaveBeenCalled();
      expect(p.lead.update.mock.calls[0][0].data.repeatCount).toEqual({ increment: 1 });
      expect(p.leadActivity.create.mock.calls[0][0].data).toMatchObject({ type: "REPEAT", payload: { externalId: "ext-repeat-1" } });
      expect(emitted).toEqual(["repeated"]);
    });

    it("другой класс — отдельная заявка (скорее всего, другой ребёнок)", async () => {
      p.lead.findUnique.mockResolvedValue(null);
      p.leadActivity.findFirst.mockResolvedValue(null);
      p.lead.findMany.mockResolvedValueOnce([{ ...baseLead, status: "CONTACTED", grade: 3 }]).mockResolvedValue([]);
      p.lead.create.mockResolvedValue(baseLead);

      const result = await LeadService.intake(input);
      expect(result.merged).toBe(false);
      expect(p.lead.create).toHaveBeenCalled();
      expect(emitted).toEqual(["created"]);
    });

    it("повтор отправки, уже слитой в другую заявку, не дублирует повтор", async () => {
      p.lead.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(baseLead);
      p.leadActivity.findFirst.mockResolvedValue({ leadId: 7 });

      const result = await LeadService.intake(input);
      expect(result).toMatchObject({ duplicate: true, merged: true });
      expect(p.lead.update).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
    });

    it("гонка параллельных повторов (P2002) возвращает уже созданную заявку", async () => {
      p.lead.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(baseLead);
      p.lead.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "6" })
      );

      const result = await LeadService.intake(input);
      expect(result.duplicate).toBe(true);
      expect(emitted).toEqual([]);
    });
  });

  describe("update", () => {
    beforeEach(() => {
      p.lead.update.mockImplementation(async ({ data }: any) => ({ ...baseLead, ...data }));
      p.leadActivity.createMany.mockResolvedValue({ count: 1 });
    });

    it("отказ без причины запрещён", async () => {
      p.lead.findUnique.mockResolvedValue(baseLead);
      await expect(LeadService.update(7, { status: "LOST" }, webActor)).rejects.toBeInstanceOf(ValidationError);
      expect(p.lead.update).not.toHaveBeenCalled();
    });

    it("«Встреча назначена» без даты запрещена", async () => {
      p.lead.findUnique.mockResolvedValue(baseLead);
      await expect(LeadService.update(7, { status: "MEETING_SCHEDULED" }, webActor)).rejects.toThrow(/встречи/);
    });

    it("взятие новой заявки в работу назначает действующего сотрудника и фиксирует первый ответ", async () => {
      p.lead.findUnique.mockResolvedValue(baseLead);
      p.user.findFirst.mockResolvedValue({ employee: { id: 3, firstName: "Анна", lastName: "Петрова" } });

      await LeadService.update(7, { status: "CONTACTED" }, webActor);

      const data = p.lead.update.mock.calls[0][0].data;
      expect(data.status).toBe("CONTACTED");
      expect(data.assigneeId).toBe(3);
      expect(data.firstResponseAt).toBeInstanceOf(Date);
      const types = p.leadActivity.createMany.mock.calls[0][0].data.map((a: any) => a.type);
      expect(types).toEqual(["STATUS_CHANGED", "ASSIGNED"]);
      expect(emitted).toEqual(["updated"]);
    });

    it("назначение встречи переводит новую заявку в «Встреча назначена»", async () => {
      p.lead.findUnique.mockResolvedValue({ ...baseLead, assigneeId: 3 });
      const meetingAt = new Date("2026-11-28T05:00:00Z");

      await LeadService.update(7, { meetingAt }, webActor);

      const data = p.lead.update.mock.calls[0][0].data;
      expect(data.status).toBe("MEETING_SCHEDULED");
      expect(data.meetingAt).toEqual(meetingAt);
      expect(data.meetingReminderAt).toBeNull();
    });

    it("PATCH только статуса не затирает необязательные поля", async () => {
      const patch = updateLeadBodySchema.parse({ status: "CONTACTED" });
      expect(patch).toEqual({ status: "CONTACTED" });
      expect("childName" in patch).toBe(false);
      expect("lostReason" in patch).toBe(false);
    });

    it("следующий шаг пишется в историю и сбрасывает отметку напоминания", async () => {
      p.lead.findUnique.mockResolvedValue({ ...baseLead, status: "CONTACTED", assigneeId: 3, nextActionAt: null, nextActionNote: null });
      const at = new Date("2026-11-28T05:00:00Z");
      await LeadService.update(7, { nextActionAt: at, nextActionNote: "Перезвонить" }, webActor);
      const data = p.lead.update.mock.calls[0][0].data;
      expect(data).toMatchObject({ nextActionAt: at, nextActionNote: "Перезвонить", nextActionRemindedAt: null });
      expect(p.leadActivity.createMany.mock.calls[0][0].data[0].type).toBe("NEXT_ACTION");
    });

    it("закрытие заявки снимает следующий шаг", async () => {
      p.lead.findUnique.mockResolvedValue({
        ...baseLead,
        status: "CONTACTED",
        assigneeId: 3,
        nextActionAt: new Date(),
        nextActionNote: "Перезвонить",
      });
      await LeadService.update(7, { status: "ENROLLED" }, webActor);
      const data = p.lead.update.mock.calls[0][0].data;
      expect(data).toMatchObject({ status: "ENROLLED", nextActionAt: null, nextActionNote: null });
    });

    it("без изменений ничего не пишет", async () => {
      p.lead.findUnique.mockResolvedValue({ ...baseLead, status: "CONTACTED", assigneeId: 3 });
      await LeadService.update(7, { status: "CONTACTED" }, webActor);
      expect(p.lead.update).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
    });

    it("нельзя назначить сотрудника без доступа к заявкам", async () => {
      p.lead.findUnique.mockResolvedValue(baseLead);
      p.user.findFirst.mockResolvedValue(null);
      await expect(LeadService.update(7, { assigneeId: 99 }, webActor)).rejects.toThrow(/нельзя назначить/);
    });
  });

  describe("exportCsv", () => {
    it("экранирует формулы и разделители", async () => {
      p.lead.findMany.mockResolvedValue([
        { ...baseLead, parentName: '=HYPERLINK("x");1', quizScore: null, quizMax: null },
      ]);
      const csv = await LeadService.exportCsv({ page: 1, pageSize: 50 } as any);
      expect(csv.startsWith("﻿")).toBe(true);
      expect(csv).toContain(`"'=HYPERLINK(""x"");1"`);
    });
  });
});
