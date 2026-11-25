// src/modules/telegram/templates/leads.ts
// Карточка заявки с сайта в Telegram
import type { InlineKeyboardButton, InlineKeyboardMarkup } from "telegraf/types";
import type { LeadStatus } from "@prisma/client";
import { LEAD_STATUS_LABELS, OPEN_LEAD_STATUSES, leadSourceLabel, type LeadView } from "../../../services/LeadService";
import { formatPhone } from "../../../utils/phone";
import { formatSchoolDateTime } from "../../../utils/time";
import { erpLink } from "../config";
import { b, esc, i, lines, shortName } from "../format";
import type { OutgoingMessage } from "../notifier";

export const LEAD_STATUS_ICONS: Record<LeadStatus, string> = {
  NEW: "🆕",
  CONTACTED: "📞",
  MEETING_SCHEDULED: "📅",
  MEETING_DONE: "🤝",
  ENROLLED: "🎉",
  LOST: "❌",
  SPAM: "🚫",
};

const QUIZ_TIER_LABELS: Record<string, string> = {
  close: "сильное совпадение",
  partial: "частичное совпадение",
  different: "другой формат",
};

export interface LeadCardContext {
  previousLeads?: Array<{ id: number; createdAt: Date }>;
}

export function leadErpUrl(leadId: number) {
  return erpLink(`/leads?id=${leadId}`);
}

function statusLine(lead: LeadView): string {
  const who = lead.assignee ? shortName(lead.assignee) : null;
  switch (lead.status) {
    case "NEW":
      return who ? `✋ Взял(а): ${b(who)}` : "⏳ <b>Ждёт ответственного</b>";
    case "CONTACTED":
      return `📞 Связались${who ? ` · ${b(who)}` : ""}`;
    case "MEETING_SCHEDULED":
      return `📅 Встреча ${lead.meetingAt ? b(formatSchoolDateTime(lead.meetingAt)) : ""}${who ? ` · ${esc(who)}` : ""}`;
    case "MEETING_DONE":
      return `🤝 Встреча прошла${who ? ` · ${esc(who)}` : ""}`;
    case "ENROLLED":
      return `🎉 <b>Поступил</b>${who ? ` · ${esc(who)}` : ""}`;
    case "LOST":
      return `❌ Отказ${lead.lostReason ? `: ${i(lead.lostReason)}` : ""}`;
    case "SPAM":
      return "🚫 Отмечена как спам";
  }
}

export function renderLeadCard(lead: LeadView, context: LeadCardContext = {}): OutgoingMessage {
  const isNew = lead.status === "NEW";
  const title = isNew
    ? `🔔 <b>${lead.channel === "WEBSITE" ? "Новая заявка с сайта" : "Новая заявка"}</b> · #${lead.id}`
    : `${LEAD_STATUS_ICONS[lead.status]} <b>Заявка #${lead.id}</b> · ${esc(LEAD_STATUS_LABELS[lead.status])}`;

  const quiz =
    lead.quizScore !== null && lead.quizMax
      ? `квиз ${lead.quizScore}/${lead.quizMax}${lead.quizTier ? ` (${esc(QUIZ_TIER_LABELS[lead.quizTier] ?? lead.quizTier)})` : ""}`
      : null;
  const utm = [lead.utmSource, lead.utmMedium, lead.utmCampaign].filter(Boolean).join(" / ");
  const previous = context.previousLeads?.filter((item) => item.id !== lead.id) ?? [];

  const text = lines(
    title,
    "",
    `👤 ${b(lead.parentName)}${lead.childName ? ` · ребёнок: ${esc(lead.childName)}` : ""}`,
    // Номер обычным текстом: Telegram сам делает его кликабельным (tel:-ссылки не поддерживаются)
    `📞 ${esc(formatPhone(lead.phone))}`,
    lead.grade ? `🎓 ${lead.grade} класс` : null,
    `📍 ${esc(leadSourceLabel(lead.source))}${quiz ? ` · ${quiz}` : ""}`,
    utm ? `🏷 ${esc(utm)}` : null,
    `🕒 ${formatSchoolDateTime(lead.createdAt)}`,
    previous.length
      ? `⚠️ Повторное обращение: ${previous
          .slice(0, 3)
          .map((item) => `#${item.id} от ${formatSchoolDateTime(item.createdAt)}`)
          .join(", ")}`
      : null,
    "",
    statusLine(lead)
  );

  return { text, keyboard: leadKeyboard(lead) };
}

export function leadKeyboard(lead: LeadView): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = [];
  const open = OPEN_LEAD_STATUSES.includes(lead.status);

  if (lead.status === "NEW") {
    rows.push([
      ...(!lead.assigneeId ? [{ text: "✋ Беру", callback_data: `ld:take:${lead.id}` }] : []),
      { text: "📞 Связались", callback_data: `ld:st:${lead.id}:CONTACTED` },
    ]);
    rows.push([
      { text: "🚫 Спам", callback_data: `ld:st:${lead.id}:SPAM` },
      { text: "Статус ▾", callback_data: `ld:menu:${lead.id}` },
    ]);
  } else {
    rows.push([{ text: open ? "Статус ▾" : "Изменить статус", callback_data: `ld:menu:${lead.id}` }]);
  }

  const url = leadErpUrl(lead.id);
  if (url) rows.push([{ text: "Открыть в ERP", url }]);
  return { inline_keyboard: rows };
}

/** Меню смены статуса */
export function leadStatusMenu(lead: LeadView): InlineKeyboardMarkup {
  const options: LeadStatus[] = ["CONTACTED", "MEETING_DONE", "ENROLLED", "LOST", "SPAM", "NEW"];
  const buttons = options
    .filter((status) => status !== lead.status)
    .map((status) => ({
      text: `${LEAD_STATUS_ICONS[status]} ${LEAD_STATUS_LABELS[status]}`,
      callback_data: `ld:st:${lead.id}:${status}`,
    }));

  const rows: InlineKeyboardButton[][] = [];
  for (let index = 0; index < buttons.length; index += 2) rows.push(buttons.slice(index, index + 2));

  const meetingUrl = leadErpUrl(lead.id);
  if (meetingUrl) rows.push([{ text: "📅 Назначить встречу (в ERP)", url: meetingUrl }]);
  if (!lead.assigneeId) rows.push([{ text: "✋ Беру", callback_data: `ld:take:${lead.id}` }]);
  rows.push([{ text: "← Назад", callback_data: `ld:back:${lead.id}` }]);
  return { inline_keyboard: rows };
}

/** Короткая строка для списков (/leads, /my, дайджест) */
export function leadListLine(lead: LeadView): string {
  const parts = [
    `${LEAD_STATUS_ICONS[lead.status]} <b>#${lead.id}</b> ${esc(lead.parentName)}`,
    esc(formatPhone(lead.phone)),
    lead.grade ? `${lead.grade} кл.` : null,
    lead.status === "MEETING_SCHEDULED" && lead.meetingAt ? `встреча ${formatSchoolDateTime(lead.meetingAt)}` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}
