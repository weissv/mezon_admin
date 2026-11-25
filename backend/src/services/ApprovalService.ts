// src/services/ApprovalService.ts
// Согласование заявок на ремонт/выдачу/покупку и закупок.
// Одна логика для ERP и Telegram-бота: те же правила доступа, те же уведомления.
import type { Role } from "@prisma/client";
import { prisma } from "../prisma";
import { AppError, AuthorizationError, NotFoundError, ValidationError } from "../utils/errors";
import { approveOrder, rejectOrder } from "./ProcurementService";
import { invalidateDashboardCache } from "./dashboard/DashboardWidgetService";
import {
  editEntityMessages,
  notify,
  notifyUser,
} from "../modules/telegram/notifier";
import {
  renderMaintenanceApproval,
  renderMaintenanceDecisionForRequester,
  renderMaintenanceForExecutor,
  renderProcurementApproval,
  type MaintenanceCardData,
  type ProcurementCardData,
} from "../modules/telegram/templates/approvals";
import { esc, fullName, lines } from "../modules/telegram/format";

export interface Approver {
  userId: number;
  role: Role | string;
  employeeId: number;
}

const APPROVER_ROLES: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY"];

const maintenanceCardInclude = {
  requester: { include: { user: { select: { id: true, role: true } } } },
  approvedBy: true,
  items: { select: { name: true, quantity: true, unit: true } },
} as const;

async function loadMaintenanceCard(id: number) {
  return prisma.maintenanceRequest.findUnique({ where: { id }, include: maintenanceCardInclude });
}

function asCard(request: NonNullable<Awaited<ReturnType<typeof loadMaintenanceCard>>>): MaintenanceCardData {
  return request as unknown as MaintenanceCardData;
}

/** Кто согласует заявку: заявки учителей — завуч, остальные — директор */
function maintenanceApproverRole(requesterRole?: Role | null): Role {
  return requesterRole === "TEACHER" ? "DEPUTY" : "DIRECTOR";
}

// ─────────────────────────────────────────────────────────────
// Заявки на ремонт / выдачу / покупку
// ─────────────────────────────────────────────────────────────

/** Отправить согласующему карточку с кнопками «Одобрить / Отклонить» */
export async function notifyMaintenanceNeedsApproval(
  id: number,
  options: { headline?: string; roles?: Role[] } = {}
) {
  const { headline, roles } = options;
  const request = await loadMaintenanceCard(id);
  if (!request || request.status !== "PENDING") return;
  await notify({
    category: "approvals",
    roles: roles ?? [maintenanceApproverRole(request.requester.user?.role)],
    excludeUserIds: request.requester.user ? [request.requester.user.id] : [],
    message: renderMaintenanceApproval(asCard(request), headline),
    entity: { type: "maintenance", id },
  });
}

export async function refreshMaintenanceMessages(id: number) {
  const request = await loadMaintenanceCard(id);
  if (!request) return;
  const message = renderMaintenanceApproval(asCard(request));
  await editEntityMessages({ type: "maintenance", id }, () => message);
}

async function loadForDecision(id: number, approver: Approver) {
  if (!APPROVER_ROLES.includes(approver.role as Role)) {
    throw new AuthorizationError("Согласовывать заявки могут директор и завуч");
  }
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id },
    include: { requester: { include: { user: { select: { role: true } } } } },
  });
  if (!request) throw new NotFoundError("Заявка");
  if (request.status !== "PENDING") {
    throw new AppError("Заявка уже рассмотрена", 409, "ALREADY_DECIDED");
  }
  return request;
}

export async function approveMaintenance(id: number, approver: Approver) {
  const request = await loadForDecision(id, approver);
  const requesterRole = request.requester.user?.role;

  // Завуч может одобрять только заявки учителей
  if (approver.role === "DEPUTY" && requesterRole !== "TEACHER") {
    throw new AuthorizationError("Вы можете одобрять только заявки учителей");
  }

  // Директор не одобряет обычные заявки учителей, кроме переведённых из неремонтопригодного ремонта в покупку
  if (approver.role === "DIRECTOR" && requesterRole === "TEACHER") {
    const parentRepair = await prisma.maintenanceRequest.findFirst({
      where: { replacementRequestId: id },
      select: { id: true },
    });
    if (!parentRepair && !request.isUnrepairable) {
      throw new AuthorizationError("Заявки учителей одобряет завуч");
    }
  }

  const updated = await prisma.maintenanceRequest.update({
    where: { id },
    data: { status: "APPROVED", approvedById: approver.employeeId, approvedAt: new Date(), rejectionReason: null },
    include: { requester: true, approvedBy: true },
  });

  invalidateDashboardCache("maintenance-queue");
  void afterMaintenanceDecision(id);
  return updated;
}

export async function rejectMaintenance(id: number, approver: Approver, reason?: string | null) {
  const request = await loadForDecision(id, approver);
  const requesterRole = request.requester.user?.role;

  if (approver.role === "DEPUTY" && requesterRole !== "TEACHER") {
    throw new AuthorizationError("Вы можете отклонять только заявки учителей");
  }
  if (approver.role === "DIRECTOR" && requesterRole === "TEACHER") {
    throw new AuthorizationError("Заявки учителей обрабатывает завуч");
  }

  const updated = await prisma.maintenanceRequest.update({
    where: { id },
    data: {
      status: "REJECTED",
      approvedById: approver.employeeId,
      approvedAt: new Date(),
      rejectionReason: reason?.trim() || null,
    },
    include: { requester: true, approvedBy: true },
  });

  invalidateDashboardCache("maintenance-queue");
  void afterMaintenanceDecision(id);
  return updated;
}

/** Обновить карточки у согласующих, уведомить заявителя и исполнителя */
async function afterMaintenanceDecision(id: number) {
  try {
    const request = await loadMaintenanceCard(id);
    if (!request) return;
    const card = asCard(request);

    await editEntityMessages({ type: "maintenance", id }, () => renderMaintenanceApproval(card));
    await notifyUser(request.requester.user?.id, "myRequests", renderMaintenanceDecisionForRequester(card));

    if (request.status === "APPROVED") {
      await notify({ category: "warehouse", roles: ["ZAVHOZ"], message: renderMaintenanceForExecutor(card) });
    }
  } catch (error) {
    console.error("[approvals] ошибка уведомлений по заявке", id, error);
  }
}

// ─────────────────────────────────────────────────────────────
// Закупки
// ─────────────────────────────────────────────────────────────
const procurementCardInclude = {
  supplier: { select: { name: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  approvedBy: { select: { firstName: true, lastName: true } },
} as const;

async function loadProcurementCard(id: number) {
  return prisma.purchaseOrder.findUnique({ where: { id }, include: procurementCardInclude });
}

export async function notifyProcurementNeedsApproval(id: number) {
  const order = await loadProcurementCard(id);
  if (!order || order.status !== "PENDING") return;
  await notify({
    category: "approvals",
    roles: ["DIRECTOR"],
    message: renderProcurementApproval(order as unknown as ProcurementCardData),
    entity: { type: "procurement", id },
  });
}

export async function refreshProcurementMessages(id: number) {
  const order = await loadProcurementCard(id);
  if (!order) return;
  const message = renderProcurementApproval(order as unknown as ProcurementCardData);
  await editEntityMessages({ type: "procurement", id }, () => message);
}

function assertProcurementApprover(approver: Approver) {
  if (!APPROVER_ROLES.includes(approver.role as Role)) {
    throw new AuthorizationError("Согласовывать закупки могут директор и завуч");
  }
}

/** ProcurementService бросает обычные Error — превращаем в понятную ошибку 400 */
async function wrapProcurement<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new ValidationError(error instanceof Error ? error.message : "Ошибка закупки");
  }
}

async function creatorUserId(employeeId: number) {
  const user = await prisma.user.findUnique({ where: { employeeId }, select: { id: true } });
  return user?.id ?? null;
}

export async function approveProcurement(id: number, approver: Approver) {
  assertProcurementApprover(approver);
  const order = await wrapProcurement(() => approveOrder(id, approver.employeeId));

  void (async () => {
    try {
      await refreshProcurementMessages(id);
      await notifyUser(await creatorUserId(order.createdBy.id), "myRequests", {
        text: lines(
          "✅ <b>Закупка одобрена</b>",
          "",
          `🔢 ${esc(order.orderNumber)} · ${esc(order.title)}`,
          order.approvedBy ? `👤 Одобрил(а): ${esc(fullName(order.approvedBy))}` : null,
          "",
          "Можно оформлять заказ у поставщика."
        ),
      });
    } catch (error) {
      console.error("[approvals] ошибка уведомлений по закупке", id, error);
    }
  })();

  return order;
}

export async function rejectProcurement(id: number, approver: Approver, reason: string) {
  assertProcurementApprover(approver);
  if (!reason?.trim()) throw new ValidationError("Укажите причину отклонения");
  const order = await wrapProcurement(() => rejectOrder(id, approver.employeeId, reason.trim()));

  void (async () => {
    try {
      await refreshProcurementMessages(id);
      await notifyUser(await creatorUserId(order.createdBy.id), "myRequests", {
        text: lines(
          "❌ <b>Закупка отклонена</b>",
          "",
          `🔢 ${esc(order.orderNumber)} · ${esc(order.title)}`,
          `❓ Причина: ${esc(reason)}`,
          "",
          "Вы можете отредактировать заказ и отправить его повторно."
        ),
      });
    } catch (error) {
      console.error("[approvals] ошибка уведомлений по закупке", id, error);
    }
  })();

  return order;
}
