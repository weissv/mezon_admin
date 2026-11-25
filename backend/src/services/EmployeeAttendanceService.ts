// src/services/EmployeeAttendanceService.ts
// Мониторинг и учёт посещаемости сотрудников: журнал дня, массовая отметка, месячный табель и экспорт
import { EmployeeAttendanceStatus, OrderType, Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { NotFoundError, ValidationError } from "../utils/errors";
import { schoolDayKey } from "../utils/time";
import { invalidateDashboardCache } from "./dashboard/DashboardWidgetService";
import type {
  BulkEmployeeAttendanceInput,
  DailyEmployeeAttendanceQuery,
  EmployeeAttendanceReportQuery,
  MarkEmployeeAttendanceInput,
} from "../schemas/attendance.schema";

export const EMPLOYEE_ATTENDANCE_LABELS: Record<EmployeeAttendanceStatus, string> = {
  PRESENT: "На месте",
  LATE: "Опоздал",
  SICK_LEAVE: "Больничный",
  VACATION: "Отпуск",
  ABSENT: "Отсутствует",
};

export const EMPLOYEE_ATTENDANCE_CODES: Record<EmployeeAttendanceStatus, string> = {
  PRESENT: "Я",
  LATE: "Оп",
  SICK_LEAVE: "Б",
  VACATION: "От",
  ABSENT: "Н",
};

export function todaySchoolDateStr(now: Date = new Date()): string {
  const key = schoolDayKey(now);
  return `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
}

export function parseDateOnly(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) throw new ValidationError("Неверный формат даты");
  const [, y, m, d] = match;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new ValidationError("Некорректная календарная дата");
  }
  return date;
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isoDayOfWeek(date: Date): number {
  const dow = date.getUTCDay();
  return dow === 0 ? 7 : dow;
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function orderDateEndBoundary(dateStr: string): Date {
  return new Date(`${dateStr}T23:59:59.999Z`);
}

function defaultMonthStr(now: Date = new Date()): string {
  return todaySchoolDateStr(now).slice(0, 7);
}

function monthRange(monthStr: string): { fromStr: string; toStr: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthStr);
  if (!match) throw new ValidationError("Неверный формат месяца (ожидается ГГГГ-ММ)");
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) throw new ValidationError("Некорректный номер месяца");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    fromStr: `${match[1]}-${match[2]}-01`,
    toStr: `${match[1]}-${match[2]}-${String(lastDay).padStart(2, "0")}`,
  };
}

class EmployeeAttendanceServiceClass {
  async getDaily(query: DailyEmployeeAttendanceQuery) {
    const dateStr = query.date || todaySchoolDateStr();
    const targetDate = parseDateOnly(dateStr);
    const endOfTargetDay = orderDateEndBoundary(dateStr);

    const [employees, attendances, activeOrders] = await Promise.all([
      prisma.employee.findMany({
        where: { status: "ACTIVE", fireDate: null },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          middleName: true,
          position: true,
          rate: true,
          user: { select: { id: true, role: true } },
        },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      }),
      prisma.employeeAttendance.findMany({
        where: { date: targetDate },
        include: {
          markedBy: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      prisma.schoolOrder.findMany({
        where: {
          status: "SIGNED",
          employeeId: { not: null },
          type: { in: ["VACATION", "SICK_LEAVE", "BUSINESS_TRIP"] },
          effectiveDate: { lte: endOfTargetDay },
          OR: [
            { endDate: { gte: targetDate } },
            { endDate: null, effectiveDate: { gte: targetDate } },
          ],
        },
        select: {
          id: true,
          number: true,
          title: true,
          type: true,
          effectiveDate: true,
          endDate: true,
          employeeId: true,
        },
        orderBy: { orderDate: "desc" },
      }),
    ]);

    const attendanceByEmployee = new Map(attendances.map((a) => [a.employeeId, a]));
    const orderByEmployee = new Map<number, (typeof activeOrders)[number]>();
    for (const order of activeOrders) {
      if (order.employeeId && !orderByEmployee.has(order.employeeId)) {
        orderByEmployee.set(order.employeeId, order);
      }
    }

    const summary = {
      total: employees.length,
      marked: 0,
      unmarked: 0,
      present: 0,
      late: 0,
      sickLeave: 0,
      vacation: 0,
      absent: 0,
      attendancePercent: 0,
    };

    const allRows = employees.map((emp) => {
      const att = attendanceByEmployee.get(emp.id) ?? null;
      const activeOrder = orderByEmployee.get(emp.id) ?? null;

      if (att) {
        summary.marked += 1;
        if (att.status === "PRESENT") summary.present += 1;
        else if (att.status === "LATE") summary.late += 1;
        else if (att.status === "SICK_LEAVE") summary.sickLeave += 1;
        else if (att.status === "VACATION") summary.vacation += 1;
        else if (att.status === "ABSENT") summary.absent += 1;
      } else {
        summary.unmarked += 1;
      }

      return {
        employee: emp,
        attendance: att
          ? {
              id: att.id,
              employeeId: att.employeeId,
              date: formatDateOnly(att.date),
              status: att.status,
              hoursWorked: att.hoursWorked,
              checkInTime: att.checkInTime,
              checkOutTime: att.checkOutTime,
              notes: att.notes,
              markedBy: att.markedBy,
              updatedAt: att.updatedAt,
            }
          : null,
        activeOrder: activeOrder
          ? {
              id: activeOrder.id,
              number: activeOrder.number,
              type: activeOrder.type as OrderType,
              title: activeOrder.title,
              effectiveDate: activeOrder.effectiveDate,
              endDate: activeOrder.endDate,
            }
          : null,
      };
    });

    summary.attendancePercent =
      summary.total > 0
        ? Math.round(((summary.present + summary.late) / summary.total) * 1000) / 10
        : 0;

    let filtered = allRows;
    if (query.search?.trim()) {
      const q = query.search.trim().toLowerCase();
      filtered = filtered.filter((row) => {
        const full = `${row.employee.lastName} ${row.employee.firstName} ${row.employee.middleName ?? ""}`.toLowerCase();
        return full.includes(q) || row.employee.position.toLowerCase().includes(q);
      });
    }
    if (query.position?.trim()) {
      const pos = query.position.trim().toLowerCase();
      filtered = filtered.filter((row) => row.employee.position.toLowerCase().includes(pos));
    }
    if (query.status) {
      if (query.status === "UNMARKED") {
        filtered = filtered.filter((row) => !row.attendance);
      } else {
        filtered = filtered.filter((row) => row.attendance?.status === query.status);
      }
    }

    return {
      date: dateStr,
      summary,
      employees: filtered,
    };
  }

  async mark(input: MarkEmployeeAttendanceInput, markerEmployeeId?: number | null) {
    const employee = await prisma.employee.findUnique({
      where: { id: input.employeeId },
      select: { id: true, firstName: true, lastName: true, position: true },
    });
    if (!employee) throw new NotFoundError("Сотрудник");

    const targetDate = parseDateOnly(input.date);

    const record = await prisma.employeeAttendance.upsert({
      where: {
        employeeId_date: {
          employeeId: input.employeeId,
          date: targetDate,
        },
      },
      update: {
        status: input.status,
        ...(input.hoursWorked !== undefined ? { hoursWorked: input.hoursWorked } : {}),
        ...(input.checkInTime !== undefined ? { checkInTime: input.checkInTime } : {}),
        ...(input.checkOutTime !== undefined ? { checkOutTime: input.checkOutTime } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        markedById: markerEmployeeId ?? null,
      },
      create: {
        employeeId: input.employeeId,
        date: targetDate,
        status: input.status,
        hoursWorked: input.hoursWorked ?? null,
        checkInTime: input.checkInTime ?? null,
        checkOutTime: input.checkOutTime ?? null,
        notes: input.notes ?? null,
        markedById: markerEmployeeId ?? null,
      },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, position: true } },
        markedBy: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    invalidateDashboardCache("attendance-today");

    return {
      ...record,
      date: formatDateOnly(record.date),
    };
  }

  async bulkMark(input: BulkEmployeeAttendanceInput, markerEmployeeId?: number | null) {
    const targetDate = parseDateOnly(input.date);
    let updatedCount = 0;

    if (input.markUnmarkedAs) {
      const [activeEmployees, existing] = await Promise.all([
        prisma.employee.findMany({
          where: { status: "ACTIVE", fireDate: null },
          select: { id: true, rate: true },
        }),
        prisma.employeeAttendance.findMany({
          where: { date: targetDate },
          select: { employeeId: true },
        }),
      ]);

      const markedIds = new Set(existing.map((e) => e.employeeId));
      const unmarked = activeEmployees.filter((e) => !markedIds.has(e.id));

      if (unmarked.length > 0) {
        const defaultHours = input.defaultHours;
        await prisma.$transaction(
          unmarked.map((emp) => {
            const computedHours =
              input.markUnmarkedAs === "PRESENT" && defaultHours !== undefined
                ? Math.round(defaultHours * (emp.rate || 1) * 2) / 2
                : null;
            return prisma.employeeAttendance.create({
              data: {
                employeeId: emp.id,
                date: targetDate,
                status: input.markUnmarkedAs!,
                hoursWorked: computedHours,
                markedById: markerEmployeeId ?? null,
              },
            });
          })
        );
        updatedCount += unmarked.length;
      }
    }

    if (input.records && input.records.length > 0) {
      await prisma.$transaction(
        input.records.map((rec) =>
          prisma.employeeAttendance.upsert({
            where: {
              employeeId_date: {
                employeeId: rec.employeeId,
                date: targetDate,
              },
            },
            update: {
              status: rec.status,
              ...(rec.hoursWorked !== undefined ? { hoursWorked: rec.hoursWorked } : {}),
              ...(rec.checkInTime !== undefined ? { checkInTime: rec.checkInTime } : {}),
              ...(rec.checkOutTime !== undefined ? { checkOutTime: rec.checkOutTime } : {}),
              ...(rec.notes !== undefined ? { notes: rec.notes } : {}),
              markedById: markerEmployeeId ?? null,
            },
            create: {
              employeeId: rec.employeeId,
              date: targetDate,
              status: rec.status,
              hoursWorked: rec.hoursWorked ?? null,
              checkInTime: rec.checkInTime ?? null,
              checkOutTime: rec.checkOutTime ?? null,
              notes: rec.notes ?? null,
              markedById: markerEmployeeId ?? null,
            },
          })
        )
      );
      updatedCount += input.records.length;
    }

    invalidateDashboardCache("attendance-today");

    return { date: input.date, updatedCount };
  }

  async remove(employeeId: number, dateStr: string) {
    const targetDate = parseDateOnly(dateStr);
    const result = await prisma.employeeAttendance.deleteMany({
      where: { employeeId, date: targetDate },
    });
    if (result.count > 0) {
      invalidateDashboardCache("attendance-today");
    }
    return { deleted: result.count > 0 };
  }

  async getReport(query: EmployeeAttendanceReportQuery) {
    let fromStr: string;
    let toStr: string;

    if (query.from && query.to) {
      fromStr = query.from;
      toStr = query.to;
    } else if (query.month) {
      ({ fromStr, toStr } = monthRange(query.month));
    } else {
      ({ fromStr, toStr } = monthRange(defaultMonthStr()));
    }

    const fromDate = parseDateOnly(fromStr);
    const toDate = parseDateOnly(toStr);
    if (toDate.getTime() < fromDate.getTime()) {
      throw new ValidationError("Дата окончания не может быть раньше даты начала");
    }
    const spanDays = Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000) + 1;
    if (spanDays > 93) {
      throw new ValidationError("Максимальный период отчёта — 93 дня");
    }

    const days: Array<{ date: string; dayNumber: number; dayOfWeek: number; isWeekend: boolean }> = [];
    const cursor = new Date(fromDate);
    while (cursor.getTime() <= toDate.getTime()) {
      const dow = isoDayOfWeek(cursor);
      days.push({
        date: formatDateOnly(cursor),
        dayNumber: cursor.getUTCDate(),
        dayOfWeek: dow,
        isWeekend: dow === 7,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const records = await prisma.employeeAttendance.findMany({
      where: {
        date: { gte: fromDate, lte: toDate },
        ...(query.employeeId ? { employeeId: query.employeeId } : {}),
      },
      orderBy: [{ date: "asc" }],
    });

    const recordedEmpIds = Array.from(new Set(records.map((r) => r.employeeId)));
    const empWhere: Prisma.EmployeeWhereInput = query.employeeId
      ? { id: query.employeeId }
      : {
          OR: [
            { status: "ACTIVE", fireDate: null },
            ...(recordedEmpIds.length > 0 ? [{ id: { in: recordedEmpIds } }] : []),
          ],
        };

    let employees = await prisma.employee.findMany({
      where: empWhere,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        middleName: true,
        position: true,
        rate: true,
        status: true,
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    });

    if (query.search?.trim()) {
      const q = query.search.trim().toLowerCase();
      employees = employees.filter((e) => {
        const full = `${e.lastName} ${e.firstName} ${e.middleName ?? ""}`.toLowerCase();
        return full.includes(q) || e.position.toLowerCase().includes(q);
      });
    }

    const byEmployeeAndDate = new Map<string, (typeof records)[number]>();
    for (const rec of records) {
      byEmployeeAndDate.set(`${rec.employeeId}:${formatDateOnly(rec.date)}`, rec);
    }

    const overview = {
      employeeCount: employees.length,
      markedRecords: 0,
      present: 0,
      late: 0,
      sickLeave: 0,
      vacation: 0,
      absent: 0,
      totalHours: 0,
      attendancePercent: 0,
    };

    const dailyMap = new Map<
      string,
      {
        date: string;
        dayNumber: number;
        isWeekend: boolean;
        present: number;
        late: number;
        sickLeave: number;
        vacation: number;
        absent: number;
        totalMarked: number;
      }
    >();
    for (const d of days) {
      dailyMap.set(d.date, {
        date: d.date,
        dayNumber: d.dayNumber,
        isWeekend: d.isWeekend,
        present: 0,
        late: 0,
        sickLeave: 0,
        vacation: 0,
        absent: 0,
        totalMarked: 0,
      });
    }

    const rows = employees.map((emp) => {
      const byDate: Record<
        string,
        {
          status: EmployeeAttendanceStatus;
          hoursWorked: number | null;
          checkInTime: string | null;
          checkOutTime: string | null;
          notes: string | null;
        }
      > = {};
      const stats = {
        present: 0,
        late: 0,
        sickLeave: 0,
        vacation: 0,
        absent: 0,
        markedDays: 0,
        totalHours: 0,
        attendancePercent: 0,
      };

      for (const d of days) {
        const rec = byEmployeeAndDate.get(`${emp.id}:${d.date}`);
        if (!rec) continue;

        byDate[d.date] = {
          status: rec.status,
          hoursWorked: rec.hoursWorked,
          checkInTime: rec.checkInTime,
          checkOutTime: rec.checkOutTime,
          notes: rec.notes,
        };

        stats.markedDays += 1;
        overview.markedRecords += 1;
        const hrs = rec.hoursWorked ?? 0;
        stats.totalHours += hrs;
        overview.totalHours += hrs;

        const dailyBucket = dailyMap.get(d.date)!;
        dailyBucket.totalMarked += 1;

        if (rec.status === "PRESENT") {
          stats.present += 1;
          overview.present += 1;
          dailyBucket.present += 1;
        } else if (rec.status === "LATE") {
          stats.late += 1;
          overview.late += 1;
          dailyBucket.late += 1;
        } else if (rec.status === "SICK_LEAVE") {
          stats.sickLeave += 1;
          overview.sickLeave += 1;
          dailyBucket.sickLeave += 1;
        } else if (rec.status === "VACATION") {
          stats.vacation += 1;
          overview.vacation += 1;
          dailyBucket.vacation += 1;
        } else if (rec.status === "ABSENT") {
          stats.absent += 1;
          overview.absent += 1;
          dailyBucket.absent += 1;
        }
      }

      stats.totalHours = Math.round(stats.totalHours * 10) / 10;
      stats.attendancePercent =
        stats.markedDays > 0
          ? Math.round(((stats.present + stats.late) / stats.markedDays) * 1000) / 10
          : 0;

      return {
        employee: emp,
        stats,
        byDate,
      };
    });

    overview.totalHours = Math.round(overview.totalHours * 10) / 10;
    overview.attendancePercent =
      overview.markedRecords > 0
        ? Math.round(((overview.present + overview.late) / overview.markedRecords) * 1000) / 10
        : 0;

    const attentionList = rows
      .filter((r) => r.stats.absent > 0 || r.stats.late >= 2)
      .map((r) => ({
        employee: r.employee,
        absent: r.stats.absent,
        late: r.stats.late,
        sickLeave: r.stats.sickLeave,
        vacation: r.stats.vacation,
        attendancePercent: r.stats.attendancePercent,
      }))
      .sort((a, b) => b.absent - a.absent || b.late - a.late);

    return {
      period: {
        from: fromStr,
        to: toStr,
        month: fromStr.slice(0, 7),
        workdaysCount: days.filter((d) => !d.isWeekend).length,
        days,
      },
      overview,
      dailyTrend: Array.from(dailyMap.values()),
      rows,
      attentionList,
    };
  }

  async exportCsv(query: EmployeeAttendanceReportQuery): Promise<{ filename: string; csv: string }> {
    const report = await this.getReport(query);
    const dayHeaders = report.period.days.map((d) => `${String(d.dayNumber).padStart(2, "0")}.${d.date.slice(5, 7)}`);
    const header = [
      "Сотрудник",
      "Должность",
      "Ставка",
      ...dayHeaders,
      "Явка (дн)",
      "Опоздания (дн)",
      "Больничный (дн)",
      "Отпуск (дн)",
      "Прогулы (дн)",
      "Часы",
      "% явки",
    ];

    const dataRows = report.rows.map((row) => {
      const fullName = [row.employee.lastName, row.employee.firstName, row.employee.middleName]
        .filter(Boolean)
        .join(" ");
      const dayCells = report.period.days.map((d) => {
        const entry = row.byDate[d.date];
        if (!entry) return "";
        const code = EMPLOYEE_ATTENDANCE_CODES[entry.status] ?? entry.status;
        return entry.hoursWorked !== null && entry.hoursWorked !== undefined
          ? `${code} (${entry.hoursWorked})`
          : code;
      });
      return [
        fullName,
        row.employee.position,
        row.employee.rate,
        ...dayCells,
        row.stats.present,
        row.stats.late,
        row.stats.sickLeave,
        row.stats.vacation,
        row.stats.absent,
        row.stats.totalHours,
        `${row.stats.attendancePercent}%`,
      ];
    });

    const csv = "\uFEFF" + [header, ...dataRows].map((r) => r.map(csvCell).join(";")).join("\r\n");
    return {
      filename: `employee-attendance-${report.period.from}_${report.period.to}.csv`,
      csv,
    };
  }
}

export const EmployeeAttendanceService = new EmployeeAttendanceServiceClass();
