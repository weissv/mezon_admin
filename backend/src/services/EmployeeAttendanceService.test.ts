// src/services/EmployeeAttendanceService.test.ts
import { describe, it, expect, beforeEach, vi } from "vitest";
import { EmployeeAttendanceService } from "./EmployeeAttendanceService";
import * as DashboardWidgetService from "./dashboard/DashboardWidgetService";

const { mockPrisma } = vi.hoisted(() => {
  const m = {
    employee: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    employeeAttendance: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
    schoolOrder: {
      findMany: vi.fn(),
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

describe("EmployeeAttendanceService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (arg: any) => {
      if (typeof arg === "function") return arg(mockPrisma);
      return Promise.all(arg);
    });
    vi.spyOn(DashboardWidgetService, "invalidateDashboardCache").mockImplementation(() => {});
  });

  it("собирает дневную сводку с активными приказами и процентом явки (PRESENT + LATE)", async () => {
    mockPrisma.employee.findMany.mockResolvedValue([
      { id: 1, firstName: "Анна", lastName: "Иванова", middleName: null, position: "Учитель", rate: 1, user: null },
      { id: 2, firstName: "Борис", lastName: "Петров", middleName: null, position: "Охрана", rate: 1, user: null },
      { id: 3, firstName: "Вера", lastName: "Сидорова", middleName: null, position: "Завуч", rate: 1, user: null },
    ]);
    mockPrisma.employeeAttendance.findMany.mockResolvedValue([
      {
        id: 10,
        employeeId: 1,
        date: new Date("2026-11-26T00:00:00Z"),
        status: "LATE",
        hoursWorked: 7.5,
        checkInTime: "09:15",
        checkOutTime: null,
        notes: "Пробки",
        markedBy: null,
        updatedAt: new Date(),
      },
      {
        id: 11,
        employeeId: 2,
        date: new Date("2026-11-26T00:00:00Z"),
        status: "VACATION",
        hoursWorked: null,
        checkInTime: null,
        checkOutTime: null,
        notes: "Приказ №ОТ-001/2026",
        markedBy: null,
        updatedAt: new Date(),
      },
    ]);
    mockPrisma.schoolOrder.findMany.mockResolvedValue([
      {
        id: 5,
        number: "ОТ-001/2026",
        title: "Отпуск Петрова",
        type: "VACATION",
        effectiveDate: new Date("2026-11-25T00:00:00Z"),
        endDate: new Date("2026-11-28T00:00:00Z"),
        employeeId: 2,
      },
    ]);

    const res = await EmployeeAttendanceService.getDaily({ date: "2026-11-26" });
    expect(res.summary).toEqual({
      total: 3,
      marked: 2,
      unmarked: 1,
      present: 0,
      late: 1,
      sickLeave: 0,
      vacation: 1,
      absent: 0,
      attendancePercent: 33.3,
    });
    expect(res.employees[1].activeOrder?.number).toBe("ОТ-001/2026");
    expect(res.employees[2].attendance).toBeNull();
  });

  it("upsert отметки сотрудника сбрасывает кэш attendance-today", async () => {
    mockPrisma.employee.findUnique.mockResolvedValue({ id: 1, firstName: "Анна", lastName: "Иванова", position: "Учитель" });
    mockPrisma.employeeAttendance.upsert.mockResolvedValue({
      id: 12,
      employeeId: 1,
      date: new Date("2026-11-26T00:00:00Z"),
      status: "PRESENT",
      hoursWorked: 8,
      checkInTime: "08:30",
      checkOutTime: null,
      notes: null,
    });

    const saved = await EmployeeAttendanceService.mark(
      { employeeId: 1, date: "2026-11-26", status: "PRESENT", hoursWorked: 8, checkInTime: "08:30" },
      99
    );

    expect(saved.date).toBe("2026-11-26");
    expect(mockPrisma.employeeAttendance.upsert).toHaveBeenCalled();
    expect(DashboardWidgetService.invalidateDashboardCache).toHaveBeenCalledWith("attendance-today");
  });

  it("массово отмечает только неотмеченных сотрудников с учётом ставки", async () => {
    mockPrisma.employee.findMany.mockResolvedValue([
      { id: 1, rate: 1 },
      { id: 2, rate: 0.5 },
    ]);
    mockPrisma.employeeAttendance.findMany.mockResolvedValue([{ employeeId: 1 }]);
    mockPrisma.employeeAttendance.create.mockResolvedValue({ id: 50 });

    const res = await EmployeeAttendanceService.bulkMark(
      { date: "2026-11-26", markUnmarkedAs: "PRESENT", defaultHours: 8 },
      3
    );

    expect(res.updatedCount).toBe(1);
    expect(mockPrisma.employeeAttendance.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        employeeId: 2,
        status: "PRESENT",
        hoursWorked: 4,
        markedById: 3,
      }),
    });
  });

  it("формирует отчёт за месяц, список внимания и CSV-табель", async () => {
    mockPrisma.employeeAttendance.findMany.mockResolvedValue([
      {
        id: 1,
        employeeId: 1,
        date: new Date("2026-11-02T00:00:00Z"),
        status: "ABSENT",
        hoursWorked: 0,
        checkInTime: null,
        checkOutTime: null,
        notes: null,
      },
      {
        id: 2,
        employeeId: 1,
        date: new Date("2026-11-03T00:00:00Z"),
        status: "LATE",
        hoursWorked: 7.5,
        checkInTime: "09:10",
        checkOutTime: null,
        notes: "=cmd",
      },
    ]);
    mockPrisma.employee.findMany.mockResolvedValue([
      { id: 1, firstName: "Анна", lastName: "=Иванова", middleName: null, position: "Учитель", rate: 1, status: "ACTIVE" },
    ]);

    const report = await EmployeeAttendanceService.getReport({ month: "2026-11" });
    expect(report.period.days).toHaveLength(30);
    expect(report.overview.absent).toBe(1);
    expect(report.overview.late).toBe(1);
    expect(report.attentionList).toHaveLength(1);

    const exported = await EmployeeAttendanceService.exportCsv({ month: "2026-11" });
    expect(exported.csv.startsWith("\uFEFF")).toBe(true);
    expect(exported.csv).toContain("'=Иванова Анна");
    expect(exported.csv).toContain("Оп (7.5)");
  });
});
