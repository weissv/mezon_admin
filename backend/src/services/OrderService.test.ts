// src/services/OrderService.test.ts
import { describe, it, expect, beforeEach, vi } from "vitest";
import { OrderService } from "./OrderService";
import { prisma } from "../prisma";
import * as DashboardWidgetService from "./dashboard/DashboardWidgetService";

const { mockPrisma } = vi.hoisted(() => {
  const m = {
    schoolOrder: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    document: {
      create: vi.fn(),
      update: vi.fn(),
    },
    documentTemplate: {
      findUnique: vi.fn(),
    },
    employee: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    employeeAttendance: {
      upsert: vi.fn(),
    },
    actionLog: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  m.$transaction.mockImplementation(async (arg: any) => {
    if (typeof arg === "function") return arg(m);
    return Promise.all(arg);
  });
  return { mockPrisma: m };
});

vi.mock("../prisma", () => ({ prisma: mockPrisma }));

describe("OrderService", () => {
  const actor = { userId: 10, employeeId: 2 };

  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (arg: any) => {
      if (typeof arg === "function") return arg(mockPrisma);
      return Promise.all(arg);
    });
    vi.spyOn(DashboardWidgetService, "invalidateDashboardCache").mockImplementation(() => {});
  });

  it("подбирает следующий номер приказа по типу и году", async () => {
    mockPrisma.schoolOrder.findMany.mockResolvedValue([
      { number: "П-001/2026", type: "HIRE" },
      { number: "П-002/2026", type: "HIRE" },
      { number: "О-001/2026", type: "GENERAL" },
    ]);

    const res = await OrderService.getNextNumber("HIRE", 2026);
    expect(res).toEqual({ number: "П-003/2026", prefix: "П", year: 2026 });
  });

  it("создаёт приказ со сканом в категории ORDER и привязывает documentId", async () => {
    mockPrisma.employee.findUnique.mockResolvedValue({ id: 5 });
    mockPrisma.document.create.mockResolvedValue({ id: 77 });
    mockPrisma.schoolOrder.create.mockResolvedValue({
      id: 15,
      number: "О-001/2026",
      type: "GENERAL",
      status: "DRAFT",
      orderDate: new Date("2026-11-26T00:00:00Z"),
      effectiveDate: null,
      endDate: null,
      employeeId: 5,
      documentId: 77,
      meta: null,
    });
    mockPrisma.schoolOrder.findUnique.mockResolvedValue({
      id: 15,
      number: "О-001/2026",
      title: "Об утверждении графика",
      documentId: 77,
      document: { id: 77, category: "ORDER" },
    });

    const created = await OrderService.create(
      {
        number: "О-001/2026",
        title: "Об утверждении графика",
        type: "GENERAL",
        status: "DRAFT",
        orderDate: new Date("2026-11-26T00:00:00Z"),
        employeeId: 5,
        fileUrl: "data:application/pdf;base64,AAA",
        fileName: "order.pdf",
        applyToEmployee: true,
        syncAttendance: true,
      },
      actor
    );

    expect(mockPrisma.document.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          category: "ORDER",
          employeeId: 5,
        }),
      })
    );
    expect(mockPrisma.schoolOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          documentId: 77,
          status: "DRAFT",
        }),
      })
    );
    expect(mockPrisma.actionLog.create).toHaveBeenCalled();
    expect(created.documentId).toBe(77);
  });

  it("при подписании приказа HIRE обновляет реквизиты приёма в карточке сотрудника", async () => {
    const draftOrder = {
      id: 20,
      number: "П-010/2026",
      type: "HIRE",
      status: "DRAFT",
      orderDate: new Date("2026-11-26T00:00:00Z"),
      effectiveDate: new Date("2026-12-01T00:00:00Z"),
      endDate: null,
      employeeId: 8,
      documentId: 99,
      signedBy: null,
      meta: null,
    };
    mockPrisma.schoolOrder.findUnique
      .mockResolvedValueOnce(draftOrder)
      .mockResolvedValueOnce({ ...draftOrder, status: "SIGNED" });
    mockPrisma.schoolOrder.update.mockResolvedValue({ ...draftOrder, status: "SIGNED" });
    mockPrisma.employee.findUnique.mockResolvedValue({ id: 8, position: "Учитель", rate: 1 });

    await OrderService.sign(20, { signedBy: "Директор", applyToEmployee: true, syncAttendance: true }, actor);

    expect(mockPrisma.employee.update).toHaveBeenCalledWith({
      where: { id: 8 },
      data: expect.objectContaining({
        hireOrderNumber: "П-010/2026",
        hireOrderDate: draftOrder.orderDate,
        hireOrderDocId: 99,
        hireDate: draftOrder.effectiveDate,
      }),
    });
  });

  it("при подписании приказа TRANSFER обновляет должность/ставку и сохраняет прежние в meta", async () => {
    const transferOrder = {
      id: 21,
      number: "ПР-001/2026",
      type: "TRANSFER",
      status: "DRAFT",
      orderDate: new Date("2026-11-26T00:00:00Z"),
      effectiveDate: new Date("2026-12-01T00:00:00Z"),
      endDate: null,
      employeeId: 8,
      documentId: null,
      signedBy: null,
      meta: { newPosition: "Завуч", newRate: 1.5 },
    };
    mockPrisma.schoolOrder.findUnique
      .mockResolvedValueOnce(transferOrder)
      .mockResolvedValueOnce({ ...transferOrder, status: "SIGNED" });
    mockPrisma.schoolOrder.update.mockResolvedValue({ ...transferOrder, status: "SIGNED" });
    mockPrisma.employee.findUnique.mockResolvedValue({ id: 8, position: "Учитель", rate: 1 });

    await OrderService.sign(21, { applyToEmployee: true, syncAttendance: true }, actor);

    expect(mockPrisma.schoolOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 21 },
        data: expect.objectContaining({
          meta: expect.objectContaining({
            prevPosition: "Учитель",
            prevRate: 1,
            newPosition: "Завуч",
            newRate: 1.5,
          }),
        }),
      })
    );
    expect(mockPrisma.employee.update).toHaveBeenCalledWith({
      where: { id: 8 },
      data: { position: "Завуч", rate: 1.5 },
    });
  });

  it("при подписании приказа VACATION синхронизирует дни в табеле посещаемости и сбрасывает кэш", async () => {
    const vacOrder = {
      id: 22,
      number: "ОТ-004/2026",
      type: "VACATION",
      status: "DRAFT",
      orderDate: new Date("2026-11-25T00:00:00Z"),
      effectiveDate: new Date("2026-11-26T00:00:00Z"),
      endDate: new Date("2026-11-28T00:00:00Z"),
      employeeId: 9,
      documentId: null,
      signedBy: null,
      meta: null,
    };
    mockPrisma.schoolOrder.findUnique
      .mockResolvedValueOnce(vacOrder)
      .mockResolvedValueOnce({ ...vacOrder, status: "SIGNED" });
    mockPrisma.schoolOrder.update.mockResolvedValue({ ...vacOrder, status: "SIGNED" });
    mockPrisma.employee.findUnique.mockResolvedValue({ id: 9, position: "Методист", rate: 1 });

    await OrderService.sign(22, { applyToEmployee: true, syncAttendance: true }, actor);

    expect(mockPrisma.employeeAttendance.upsert).toHaveBeenCalledTimes(3);
    expect(mockPrisma.employeeAttendance.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          employeeId: 9,
          status: "VACATION",
          notes: "Приказ №ОТ-004/2026",
        }),
      })
    );
    expect(DashboardWidgetService.invalidateDashboardCache).toHaveBeenCalledWith("attendance-today");
  });

  it("отменяет приказ и сохраняет причину в meta", async () => {
    const existing = {
      id: 30,
      number: "О-009/2026",
      type: "GENERAL",
      status: "SIGNED",
      meta: { note: "test" },
    };
    mockPrisma.schoolOrder.findUnique
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce({ ...existing, status: "CANCELLED" });

    await OrderService.cancel(30, "Ошибочный выпуск", actor);

    expect(mockPrisma.schoolOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 30 },
        data: expect.objectContaining({
          status: "CANCELLED",
          meta: expect.objectContaining({
            note: "test",
            cancelReason: "Ошибочный выпуск",
          }),
        }),
      })
    );
    expect(prisma.actionLog.create).toHaveBeenCalled();
  });
});
