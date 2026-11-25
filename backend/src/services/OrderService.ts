// src/services/OrderService.ts
// Сервис управления приказами по школе и кадрам (связь с Document, Employee и EmployeeAttendance)
import { EmployeeAttendanceStatus, OrderStatus, OrderType, Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { NotFoundError, ValidationError } from "../utils/errors";
import { estimateSizeFromUrl, inferMimeTypeFromUrl } from "../utils/documentHelpers";
import { invalidateDashboardCache } from "./dashboard/DashboardWidgetService";
import type { CreateOrderInput, ListOrdersQuery, SignOrderInput, UpdateOrderInput } from "../schemas/order.schema";

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  HIRE: "О приёме на работу",
  FIRE: "Об увольнении",
  TRANSFER: "О переводе / изменении ставки",
  VACATION: "Об отпуске",
  SICK_LEAVE: "Больничный / освобождение",
  BUSINESS_TRIP: "О командировке",
  BONUS: "О поощрении / премии",
  DISCIPLINARY: "О дисциплинарном взыскании",
  GENERAL: "Общий приказ",
  OTHER: "Прочий приказ",
};

export const ORDER_TYPE_PREFIXES: Record<OrderType, string> = {
  HIRE: "П",
  FIRE: "У",
  TRANSFER: "ПР",
  VACATION: "ОТ",
  SICK_LEAVE: "БЛ",
  BUSINESS_TRIP: "К",
  BONUS: "ПМ",
  DISCIPLINARY: "ВЗ",
  GENERAL: "О",
  OTHER: "Д",
};

export interface OrderActor {
  userId?: number | null;
  employeeId?: number | null;
}

const orderInclude = {
  employee: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      middleName: true,
      position: true,
      rate: true,
      hireDate: true,
      fireDate: true,
      status: true,
    },
  },
  document: {
    select: {
      id: true,
      name: true,
      fileUrl: true,
      category: true,
      fileSize: true,
      fileType: true,
      issueDate: true,
    },
  },
  template: {
    select: {
      id: true,
      name: true,
      content: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
    },
  },
} satisfies Prisma.SchoolOrderInclude;

export type OrderDetail = Prisma.SchoolOrderGetPayload<{ include: typeof orderInclude }>;

function toUtcDateOnly(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function daysBetweenInclusive(start: Date, end: Date): Date[] {
  const from = toUtcDateOnly(start);
  const to = toUtcDateOnly(end);
  if (to.getTime() < from.getTime()) return [];
  const days: Date[] = [];
  const cursor = new Date(from);
  while (cursor.getTime() <= to.getTime() && days.length <= 91) {
    days.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

async function logOrderAudit(
  tx: Prisma.TransactionClient,
  userId: number | null | undefined,
  action: string,
  details: Record<string, unknown>
) {
  if (!userId) return;
  try {
    await tx.actionLog.create({
      data: {
        userId,
        action,
        details: details as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    console.warn("Order ActionLog error:", error);
  }
}

class OrderServiceClass {
  async getNextNumber(type: OrderType = "GENERAL", year?: number): Promise<{ number: string; prefix: string; year: number }> {
    const targetYear = year ?? new Date().getUTCFullYear();
    const prefix = ORDER_TYPE_PREFIXES[type] ?? "О";
    const startOfYear = new Date(Date.UTC(targetYear, 0, 1));
    const endOfYear = new Date(Date.UTC(targetYear + 1, 0, 1));

    const existing = await prisma.schoolOrder.findMany({
      where: {
        orderDate: { gte: startOfYear, lt: endOfYear },
      },
      select: { number: true, type: true },
    });

    const pattern = new RegExp(`^${prefix}-(\\d+)\\/${targetYear}$`, "i");
    let maxSeq = 0;
    let sameTypeCount = 0;
    const usedNumbers = new Set<string>();

    for (const row of existing) {
      usedNumbers.add(row.number.trim().toUpperCase());
      if (row.type === type) sameTypeCount += 1;
      const match = pattern.exec(row.number.trim());
      if (match) {
        const seq = Number(match[1]);
        if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
      }
    }

    let nextSeq = Math.max(maxSeq, sameTypeCount) + 1;
    let candidate = `${prefix}-${String(nextSeq).padStart(3, "0")}/${targetYear}`;
    while (usedNumbers.has(candidate.toUpperCase())) {
      nextSeq += 1;
      candidate = `${prefix}-${String(nextSeq).padStart(3, "0")}/${targetYear}`;
    }

    return { number: candidate, prefix, year: targetYear };
  }

  async list(query: ListOrdersQuery) {
    const where: Prisma.SchoolOrderWhereInput = {};
    if (query.type) where.type = query.type;
    if (query.status) where.status = query.status;
    if (query.employeeId) where.employeeId = query.employeeId;
    if (query.from || query.to) {
      where.orderDate = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { number: { contains: q, mode: "insensitive" } },
        { title: { contains: q, mode: "insensitive" } },
        { content: { contains: q, mode: "insensitive" } },
        { basis: { contains: q, mode: "insensitive" } },
        { employee: { lastName: { contains: q, mode: "insensitive" } } },
        { employee: { firstName: { contains: q, mode: "insensitive" } } },
      ];
    }

    const [items, total, byStatus, byType] = await Promise.all([
      prisma.schoolOrder.findMany({
        where,
        include: orderInclude,
        orderBy: [{ orderDate: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.schoolOrder.count({ where }),
      prisma.schoolOrder.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.schoolOrder.groupBy({
        by: ["type"],
        _count: { _all: true },
      }),
    ]);

    const statusCounts: Record<OrderStatus, number> = { DRAFT: 0, SIGNED: 0, CANCELLED: 0 };
    for (const row of byStatus) statusCounts[row.status] = row._count._all;

    const typeCounts: Partial<Record<OrderType, number>> = {};
    for (const row of byType) typeCounts[row.type] = row._count._all;

    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      stats: {
        total: statusCounts.DRAFT + statusCounts.SIGNED + statusCounts.CANCELLED,
        draft: statusCounts.DRAFT,
        signed: statusCounts.SIGNED,
        cancelled: statusCounts.CANCELLED,
        byType: typeCounts,
      },
    };
  }

  async getById(id: number): Promise<OrderDetail> {
    const order = await prisma.schoolOrder.findUnique({
      where: { id },
      include: orderInclude,
    });
    if (!order) throw new NotFoundError("Приказ");
    return order;
  }

  async listByEmployee(employeeId: number) {
    return prisma.schoolOrder.findMany({
      where: { employeeId },
      include: orderInclude,
      orderBy: [{ orderDate: "desc" }, { id: "desc" }],
    });
  }

  async create(input: CreateOrderInput, actor: OrderActor): Promise<OrderDetail> {
    if (input.employeeId) {
      const emp = await prisma.employee.findUnique({ where: { id: input.employeeId }, select: { id: true } });
      if (!emp) throw new NotFoundError("Сотрудник");
    }
    if (input.templateId) {
      const tpl = await prisma.documentTemplate.findUnique({ where: { id: input.templateId }, select: { id: true } });
      if (!tpl) throw new NotFoundError("Шаблон документа");
    }

    const orderNumber =
      input.number?.trim() ||
      (await this.getNextNumber(input.type, input.orderDate.getUTCFullYear())).number;

    const isSigned = input.status === "SIGNED";
    let attendanceTouched = false;

    const createdId = await prisma.$transaction(async (tx) => {
      let documentId: number | null = null;
      if (input.fileUrl) {
        const doc = await tx.document.create({
          data: {
            name: input.fileName?.trim() || `Приказ №${orderNumber} — ${input.title}`,
            fileUrl: input.fileUrl,
            category: "ORDER",
            description: `${ORDER_TYPE_LABELS[input.type]} · Приказ №${orderNumber}`,
            fileSize: input.fileSize ?? estimateSizeFromUrl(input.fileUrl),
            fileType: input.fileType ?? inferMimeTypeFromUrl(input.fileUrl),
            issueDate: input.orderDate,
            templateId: input.templateId ?? null,
            employeeId: input.employeeId ?? null,
          },
        });
        documentId = doc.id;
      }

      const order = await tx.schoolOrder.create({
        data: {
          number: orderNumber,
          title: input.title,
          type: input.type,
          status: input.status,
          orderDate: input.orderDate,
          effectiveDate: input.effectiveDate ?? null,
          endDate: input.endDate ?? null,
          content: input.content ?? null,
          basis: input.basis ?? null,
          signedBy: input.signedBy ?? null,
          signedAt: isSigned ? input.signedAt ?? new Date() : null,
          employeeId: input.employeeId ?? null,
          documentId,
          templateId: input.templateId ?? null,
          createdById: actor.employeeId ?? null,
          meta: input.meta ? (input.meta as Prisma.InputJsonValue) : Prisma.JsonNull,
        },
      });

      if (isSigned) {
        attendanceTouched = await this.applySignedEffects(
          tx,
          order,
          {
            applyToEmployee: input.applyToEmployee !== false,
            syncAttendance: input.syncAttendance !== false,
          },
          actor
        );
      }

      await logOrderAudit(tx, actor.userId, isSigned ? "ORDER_CREATED_AND_SIGNED" : "ORDER_CREATED", {
        orderId: order.id,
        number: order.number,
        type: order.type,
        status: order.status,
        employeeId: order.employeeId,
      });

      return order.id;
    });

    if (attendanceTouched) {
      invalidateDashboardCache("attendance-today");
    }

    return this.getById(createdId);
  }

  async update(id: number, input: UpdateOrderInput, actor: OrderActor): Promise<OrderDetail> {
    const existing = await prisma.schoolOrder.findUnique({
      where: { id },
      include: { document: true },
    });
    if (!existing) throw new NotFoundError("Приказ");

    if (input.employeeId !== undefined && input.employeeId !== null) {
      const emp = await prisma.employee.findUnique({ where: { id: input.employeeId }, select: { id: true } });
      if (!emp) throw new NotFoundError("Сотрудник");
    }
    if (input.templateId !== undefined && input.templateId !== null) {
      const tpl = await prisma.documentTemplate.findUnique({ where: { id: input.templateId }, select: { id: true } });
      if (!tpl) throw new NotFoundError("Шаблон документа");
    }

    const nextNumber = input.number?.trim() ?? existing.number;
    const nextTitle = input.title?.trim() ?? existing.title;
    const nextType = input.type ?? existing.type;
    const nextOrderDate = input.orderDate ?? existing.orderDate;
    const nextEmployeeId = input.employeeId !== undefined ? input.employeeId : existing.employeeId;
    const nextTemplateId = input.templateId !== undefined ? input.templateId : existing.templateId;
    const nextStatus = input.status ?? existing.status;
    const becomingSigned = existing.status !== "SIGNED" && nextStatus === "SIGNED";

    let attendanceTouched = false;

    await prisma.$transaction(async (tx) => {
      let documentId = existing.documentId;

      if (input.removeScan) {
        documentId = null;
      } else if (input.fileUrl) {
        const docName = input.fileName?.trim() || `Приказ №${nextNumber} — ${nextTitle}`;
        if (existing.documentId) {
          await tx.document.update({
            where: { id: existing.documentId },
            data: {
              name: docName,
              fileUrl: input.fileUrl,
              category: "ORDER",
              description: `${ORDER_TYPE_LABELS[nextType]} · Приказ №${nextNumber}`,
              fileSize: input.fileSize ?? estimateSizeFromUrl(input.fileUrl),
              fileType: input.fileType ?? inferMimeTypeFromUrl(input.fileUrl),
              issueDate: nextOrderDate,
              templateId: nextTemplateId ?? null,
              employeeId: nextEmployeeId ?? null,
            },
          });
        } else {
          const doc = await tx.document.create({
            data: {
              name: docName,
              fileUrl: input.fileUrl,
              category: "ORDER",
              description: `${ORDER_TYPE_LABELS[nextType]} · Приказ №${nextNumber}`,
              fileSize: input.fileSize ?? estimateSizeFromUrl(input.fileUrl),
              fileType: input.fileType ?? inferMimeTypeFromUrl(input.fileUrl),
              issueDate: nextOrderDate,
              templateId: nextTemplateId ?? null,
              employeeId: nextEmployeeId ?? null,
            },
          });
          documentId = doc.id;
        }
      } else if (existing.documentId && (input.employeeId !== undefined || input.orderDate !== undefined || input.templateId !== undefined)) {
        await tx.document.update({
          where: { id: existing.documentId },
          data: {
            employeeId: nextEmployeeId ?? null,
            issueDate: nextOrderDate,
            templateId: nextTemplateId ?? null,
          },
        });
      }

      const data: Prisma.SchoolOrderUncheckedUpdateInput = {
        ...(input.number !== undefined ? { number: nextNumber } : {}),
        ...(input.title !== undefined ? { title: nextTitle } : {}),
        ...(input.type !== undefined ? { type: nextType } : {}),
        ...(input.status !== undefined ? { status: nextStatus } : {}),
        ...(input.orderDate !== undefined ? { orderDate: nextOrderDate } : {}),
        ...(input.effectiveDate !== undefined ? { effectiveDate: input.effectiveDate } : {}),
        ...(input.endDate !== undefined ? { endDate: input.endDate } : {}),
        ...(input.content !== undefined ? { content: input.content } : {}),
        ...(input.basis !== undefined ? { basis: input.basis } : {}),
        ...(input.signedBy !== undefined ? { signedBy: input.signedBy } : {}),
        ...(input.employeeId !== undefined ? { employeeId: input.employeeId } : {}),
        ...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
        ...(input.meta !== undefined
          ? { meta: input.meta ? (input.meta as Prisma.InputJsonValue) : Prisma.JsonNull }
          : {}),
        documentId,
      };

      if (becomingSigned) {
        data.signedAt = input.signedAt ?? existing.signedAt ?? new Date();
      } else if (input.signedAt !== undefined) {
        data.signedAt = input.signedAt;
      }

      const updated = await tx.schoolOrder.update({
        where: { id },
        data,
      });

      if (becomingSigned || (updated.status === "SIGNED" && (input.applyToEmployee || input.syncAttendance || input.fileUrl))) {
        attendanceTouched = await this.applySignedEffects(
          tx,
          updated,
          {
            applyToEmployee: input.applyToEmployee ?? becomingSigned,
            syncAttendance: input.syncAttendance ?? becomingSigned,
          },
          actor
        );
      }

      await logOrderAudit(tx, actor.userId, becomingSigned ? "ORDER_SIGNED" : "ORDER_UPDATED", {
        orderId: updated.id,
        number: updated.number,
        type: updated.type,
        status: updated.status,
      });
    });

    if (attendanceTouched) {
      invalidateDashboardCache("attendance-today");
    }

    return this.getById(id);
  }

  async sign(id: number, opts: SignOrderInput, actor: OrderActor): Promise<OrderDetail> {
    const existing = await prisma.schoolOrder.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Приказ");
    if (existing.status === "CANCELLED") {
      throw new ValidationError("Нельзя подписать отменённый приказ");
    }
    if (existing.status === "SIGNED") {
      throw new ValidationError("Приказ уже подписан");
    }

    let attendanceTouched = false;

    await prisma.$transaction(async (tx) => {
      const signed = await tx.schoolOrder.update({
        where: { id },
        data: {
          status: "SIGNED",
          signedBy: opts.signedBy !== undefined ? opts.signedBy : existing.signedBy,
          signedAt: opts.signedAt ?? new Date(),
        },
      });

      attendanceTouched = await this.applySignedEffects(
        tx,
        signed,
        {
          applyToEmployee: opts.applyToEmployee !== false,
          syncAttendance: opts.syncAttendance !== false,
        },
        actor
      );

      await logOrderAudit(tx, actor.userId, "ORDER_SIGNED", {
        orderId: signed.id,
        number: signed.number,
        type: signed.type,
        employeeId: signed.employeeId,
      });
    });

    if (attendanceTouched) {
      invalidateDashboardCache("attendance-today");
    }

    return this.getById(id);
  }

  async cancel(id: number, reason: string | null | undefined, actor: OrderActor): Promise<OrderDetail> {
    const existing = await prisma.schoolOrder.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Приказ");
    if (existing.status === "CANCELLED") {
      throw new ValidationError("Приказ уже отменён");
    }

    const prevMeta =
      existing.meta && typeof existing.meta === "object" && !Array.isArray(existing.meta)
        ? (existing.meta as Record<string, unknown>)
        : {};

    await prisma.$transaction(async (tx) => {
      await tx.schoolOrder.update({
        where: { id },
        data: {
          status: "CANCELLED",
          meta: {
            ...prevMeta,
            ...(reason?.trim() ? { cancelReason: reason.trim() } : {}),
            cancelledAt: new Date().toISOString(),
          } as Prisma.InputJsonValue,
        },
      });

      await logOrderAudit(tx, actor.userId, "ORDER_CANCELLED", {
        orderId: id,
        number: existing.number,
        reason: reason?.trim() || null,
      });
    });

    return this.getById(id);
  }

  async remove(id: number, actor: OrderActor): Promise<void> {
    const existing = await prisma.schoolOrder.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("Приказ");

    await prisma.$transaction(async (tx) => {
      await tx.schoolOrder.delete({ where: { id } });
      await logOrderAudit(tx, actor.userId, "ORDER_DELETED", {
        orderId: id,
        number: existing.number,
        title: existing.title,
        type: existing.type,
      });
    });
  }

  /**
   * Синхронизация подписанного приказа с карточкой сотрудника и табелем посещаемости.
   * Возвращает true, если изменялись записи EmployeeAttendance.
   */
  private async applySignedEffects(
    tx: Prisma.TransactionClient,
    order: {
      id: number;
      number: string;
      type: OrderType;
      orderDate: Date;
      effectiveDate: Date | null;
      endDate: Date | null;
      employeeId: number | null;
      documentId: number | null;
      meta: Prisma.JsonValue | null;
    },
    options: { applyToEmployee: boolean; syncAttendance: boolean },
    actor: OrderActor
  ): Promise<boolean> {
    if (!order.employeeId) return false;

    const employee = await tx.employee.findUnique({ where: { id: order.employeeId } });
    if (!employee) return false;

    let attendanceTouched = false;

    if (order.type === "HIRE") {
      await tx.employee.update({
        where: { id: employee.id },
        data: {
          hireOrderNumber: order.number,
          hireOrderDate: order.orderDate,
          ...(order.documentId ? { hireOrderDocId: order.documentId } : {}),
          ...(options.applyToEmployee && order.effectiveDate ? { hireDate: order.effectiveDate } : {}),
        },
      });
    } else if (order.type === "FIRE") {
      await tx.employee.update({
        where: { id: employee.id },
        data: {
          fireOrderNumber: order.number,
          fireOrderDate: order.orderDate,
          ...(order.documentId ? { fireOrderDocId: order.documentId } : {}),
          ...(options.applyToEmployee ? { fireDate: order.effectiveDate ?? order.orderDate } : {}),
        },
      });
    } else if (order.type === "TRANSFER" && options.applyToEmployee) {
      const meta =
        order.meta && typeof order.meta === "object" && !Array.isArray(order.meta)
          ? (order.meta as Record<string, unknown>)
          : {};
      const newPosition = typeof meta.newPosition === "string" && meta.newPosition.trim() ? meta.newPosition.trim() : null;
      const newRate = typeof meta.newRate === "number" && meta.newRate > 0 ? meta.newRate : null;

      if (newPosition || newRate) {
        const nextMeta = {
          ...meta,
          prevPosition: meta.prevPosition ?? employee.position,
          prevRate: meta.prevRate ?? employee.rate,
        };
        await tx.schoolOrder.update({
          where: { id: order.id },
          data: { meta: nextMeta as Prisma.InputJsonValue },
        });
        await tx.employee.update({
          where: { id: employee.id },
          data: {
            ...(newPosition ? { position: newPosition } : {}),
            ...(newRate ? { rate: newRate } : {}),
          },
        });
      }
    } else if ((order.type === "VACATION" || order.type === "SICK_LEAVE") && options.syncAttendance) {
      if (order.effectiveDate && order.endDate) {
        const days = daysBetweenInclusive(order.effectiveDate, order.endDate);
        if (days.length > 0 && days.length <= 90) {
          const attendanceStatus: EmployeeAttendanceStatus =
            order.type === "VACATION" ? "VACATION" : "SICK_LEAVE";
          const note = `Приказ №${order.number}`;
          for (const day of days) {
            await tx.employeeAttendance.upsert({
              where: { employeeId_date: { employeeId: employee.id, date: day } },
              update: {
                status: attendanceStatus,
                notes: note,
                markedById: actor.employeeId ?? null,
              },
              create: {
                employeeId: employee.id,
                date: day,
                status: attendanceStatus,
                notes: note,
                markedById: actor.employeeId ?? null,
              },
            });
          }
          attendanceTouched = true;
        }
      }
    }

    return attendanceTouched;
  }
}

export const OrderService = new OrderServiceClass();
