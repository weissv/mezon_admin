// src/modules/telegram/templates/approvals.ts
// Карточки согласования: заявки на ремонт/выдачу/покупку и закупки
import type { InlineKeyboardMarkup } from "telegraf/types";
import { formatSchoolDateTime } from "../../../utils/time";
import { erpLink } from "../config";
import { b, esc, fullName, i, lines, shortName } from "../format";
import type { OutgoingMessage } from "../notifier";
import { ROLE_LABELS } from "../auth";
import type { Role } from "@prisma/client";

type Person = { firstName: string; lastName: string };

export const MAINTENANCE_TYPE = {
  REPAIR: { icon: "🔧", label: "на ремонт", action: "Готова к выполнению" },
  ISSUE: { icon: "📦", label: "на выдачу ТМЦ", action: "Готова к выдаче со склада" },
  PURCHASE: { icon: "🛒", label: "на покупку", action: "Готова к закупке" },
} as const;

export type MaintenanceTypeKey = keyof typeof MAINTENANCE_TYPE;

export interface MaintenanceCardData {
  id: number;
  title: string;
  description?: string | null;
  type: MaintenanceTypeKey;
  status: string;
  createdAt: Date;
  rejectionReason?: string | null;
  approvedAt?: Date | null;
  requester: Person & { user?: { role: Role } | null };
  approvedBy?: Person | null;
  items?: Array<{ name: string; quantity: number; unit: string }>;
}

function itemsBlock(items?: MaintenanceCardData["items"]) {
  if (!items?.length) return null;
  const shown = items.slice(0, 8).map((item) => `  • ${esc(item.name)} — ${item.quantity} ${esc(item.unit)}`);
  if (items.length > 8) shown.push(`  … ещё ${items.length - 8}`);
  return lines("📋 <b>Позиции:</b>", ...shown);
}

export function maintenanceDecisionLine(request: MaintenanceCardData): string | null {
  if (request.status === "PENDING") return "⏳ <b>Ждёт решения</b>";
  const who = request.approvedBy ? shortName(request.approvedBy) : "";
  const when = request.approvedAt ? ` · ${formatSchoolDateTime(request.approvedAt)}` : "";
  if (request.status === "REJECTED") {
    return lines(
      `❌ <b>Отклонено</b>${who ? `: ${esc(who)}` : ""}${when}`,
      request.rejectionReason ? `Причина: ${i(request.rejectionReason)}` : null
    );
  }
  return `✅ <b>Одобрено</b>${who ? `: ${esc(who)}` : ""}${when}`;
}

/** Карточка для согласующего (с кнопками, пока заявка ждёт решения) */
export function renderMaintenanceApproval(request: MaintenanceCardData, headline?: string): OutgoingMessage {
  const type = MAINTENANCE_TYPE[request.type] ?? MAINTENANCE_TYPE.REPAIR;
  const role = request.requester.user?.role;

  const text = lines(
    `${type.icon} <b>${esc(headline ?? `Заявка ${type.label}`)}</b> · #${request.id}`,
    "",
    `👤 ${b(fullName(request.requester))}${role ? ` (${esc(ROLE_LABELS[role])})` : ""}`,
    `📝 ${esc(request.title)}`,
    request.description ? i(request.description.slice(0, 500)) : null,
    itemsBlock(request.items),
    `🕒 ${formatSchoolDateTime(request.createdAt)}`,
    "",
    maintenanceDecisionLine(request)
  );

  const keyboard: InlineKeyboardMarkup = { inline_keyboard: [] };
  if (request.status === "PENDING") {
    keyboard.inline_keyboard.push([
      { text: "✅ Одобрить", callback_data: `mt:ok:${request.id}` },
      { text: "❌ Отклонить", callback_data: `mt:no:${request.id}` },
    ]);
  }
  const url = erpLink("/maintenance");
  if (url) keyboard.inline_keyboard.push([{ text: "Открыть в ERP", url }]);
  return { text, keyboard };
}

export function renderMaintenanceForExecutor(request: MaintenanceCardData): OutgoingMessage {
  const type = MAINTENANCE_TYPE[request.type] ?? MAINTENANCE_TYPE.REPAIR;
  const url = erpLink("/maintenance");
  return {
    text: lines(
      `${type.icon} <b>Заявка ${type.label} одобрена</b> · #${request.id}`,
      "",
      `📝 ${esc(request.title)}`,
      `👤 От: ${esc(fullName(request.requester))}`,
      itemsBlock(request.items),
      "",
      `⚡ ${type.action}`
    ),
    keyboard: url ? { inline_keyboard: [[{ text: "Открыть в ERP", url }]] } : undefined,
  };
}

export function renderMaintenanceDecisionForRequester(request: MaintenanceCardData): OutgoingMessage {
  const approved = request.status !== "REJECTED";
  return {
    text: lines(
      approved ? "✅ <b>Ваша заявка одобрена</b>" : "❌ <b>Ваша заявка отклонена</b>",
      "",
      `🔢 #${request.id} · ${esc(request.title)}`,
      request.approvedBy ? `👤 ${esc(fullName(request.approvedBy))}` : null,
      !approved && request.rejectionReason ? `❓ Причина: ${esc(request.rejectionReason)}` : null,
      approved ? "\nЗаявка передана на исполнение." : "\nВы можете исправить заявку и отправить её снова."
    ),
  };
}

// ─────────────────────────────────────────────────────────────
// Закупки
// ─────────────────────────────────────────────────────────────
export interface ProcurementCardData {
  id: number;
  orderNumber: string;
  title: string;
  type: string;
  status: string;
  totalAmount: unknown;
  rejectionReason?: string | null;
  createdBy: Person;
  approvedBy?: Person | null;
  approvedAt?: Date | null;
  supplier?: { name: string } | null;
}

function money(value: unknown): string {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toLocaleString("ru-RU")} сум` : esc(value);
}

export function renderProcurementApproval(order: ProcurementCardData): OutgoingMessage {
  const who = order.approvedBy ? shortName(order.approvedBy) : "";
  const when = order.approvedAt ? ` · ${formatSchoolDateTime(order.approvedAt)}` : "";
  const decision =
    order.status === "PENDING"
      ? "⏳ <b>Ждёт решения</b>"
      : order.status === "REJECTED"
        ? lines(`❌ <b>Отклонено</b>${who ? `: ${esc(who)}` : ""}${when}`, order.rejectionReason ? `Причина: ${i(order.rejectionReason)}` : null)
        : order.status === "CANCELLED"
          ? "🚫 Отменена"
          : `✅ <b>Одобрено</b>${who ? `: ${esc(who)}` : ""}${when}`;

  const keyboard: InlineKeyboardMarkup = { inline_keyboard: [] };
  if (order.status === "PENDING") {
    keyboard.inline_keyboard.push([
      { text: "✅ Одобрить", callback_data: `po:ok:${order.id}` },
      { text: "❌ Отклонить", callback_data: `po:no:${order.id}` },
    ]);
  }
  const url = erpLink("/procurement");
  if (url) keyboard.inline_keyboard.push([{ text: "Открыть в ERP", url }]);

  return {
    text: lines(
      `📦 <b>Закупка на одобрение</b> · ${esc(order.orderNumber)}`,
      order.type === "OPERATIONAL" ? "🔴 Оперативная" : "📋 Плановая",
      "",
      `📝 ${esc(order.title)}`,
      `💰 ${money(order.totalAmount)}`,
      order.supplier ? `🏪 ${esc(order.supplier.name)}` : null,
      `👤 Создал: ${esc(fullName(order.createdBy))}`,
      "",
      decision
    ),
    keyboard,
  };
}
