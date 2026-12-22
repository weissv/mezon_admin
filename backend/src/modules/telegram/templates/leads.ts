// src/modules/telegram/templates/leads.ts
// Карточка заявки с сайта в Telegram и её клавиатуры
import type { InlineKeyboardButton, InlineKeyboardMarkup } from "telegraf/types";
import type { LeadChannel, LeadStatus } from "@prisma/client";
import {
  CONTACT_METHOD_LABELS,
  LEAD_STATUS_LABELS,
  OPEN_LEAD_STATUSES,
  leadSourceLabel,
  type LeadView,
} from "../../../services/LeadService";
import { LOST_REASON_PRESETS } from "../../../schemas/lead.schema";
import { formatPhone } from "../../../utils/phone";
import { formatSchoolDateTime, upcomingSchoolDays } from "../../../utils/time";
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

const NEW_LEAD_TITLES: Record<LeadChannel, string> = {
  WEBSITE: "Новая заявка с сайта",
  META: "Новая заявка из рекламы",
  MANUAL: "Новая заявка",
};

const CONTACT_ICONS: Record<string, string> = { call: "📞", telegram: "✈️", whatsapp: "💬" };

const QUIZ_TIER_LABELS: Record<string, string> = {
  close: "сильное совпадение",
  partial: "частичное совпадение",
  different: "другой формат",
};

/** Время встреч для выбора в боте (по Ташкенту) */
export const MEETING_TIMES = ["0900", "1000", "1100", "1200", "1400", "1500", "1600", "1700", "1800"];

/** Быстрые напоминания «перезвонить» */
export const REMIND_PRESETS: Record<string, string> = {
  h2: "Через 2 часа",
  tm: "Завтра в 10:00",
  d3: "Через 3 дня",
  w1: "Через неделю",
};

export interface LeadCardContext {
  previousLeads?: Array<{ id: number; createdAt: Date }>;
  /** Заголовок над карточкой (напоминание, назначение и т.п.) */
  headline?: string;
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

function nextActionLine(lead: LeadView): string | null {
  if (!lead.nextActionAt || !OPEN_LEAD_STATUSES.includes(lead.status)) return null;
  const overdue = lead.nextActionAt.getTime() < Date.now();
  return `${overdue ? "🔴" : "⏰"} ${overdue ? "Просрочено: " : ""}${esc(lead.nextActionNote || "связаться")} — ${formatSchoolDateTime(lead.nextActionAt)}`;
}

export function renderLeadCard(lead: LeadView, context: LeadCardContext = {}): OutgoingMessage {
  const isNew = lead.status === "NEW";
  const title = isNew
    ? `🔔 <b>${NEW_LEAD_TITLES[lead.channel]}</b> · #${lead.id}`
    : `${LEAD_STATUS_ICONS[lead.status]} <b>Заявка #${lead.id}</b> · ${esc(LEAD_STATUS_LABELS[lead.status])}`;

  const quiz =
    lead.quizScore !== null && lead.quizMax
      ? `квиз ${lead.quizScore}/${lead.quizMax}${lead.quizTier ? ` (${esc(QUIZ_TIER_LABELS[lead.quizTier] ?? lead.quizTier)})` : ""}`
      : null;
  const utm = [lead.utmSource, lead.utmMedium, lead.utmCampaign].filter(Boolean).join(" / ");
  const previous = context.previousLeads?.filter((item) => item.id !== lead.id) ?? [];
  const contact = lead.contactMethod
    ? `${CONTACT_ICONS[lead.contactMethod] ?? "📞"} Удобнее: ${b(CONTACT_METHOD_LABELS[lead.contactMethod] ?? lead.contactMethod)}`
    : null;

  const text = lines(
    context.headline ? `${context.headline}\n` : null,
    title,
    "",
    `👤 ${b(lead.parentName)}${lead.childName ? ` · ребёнок: ${esc(lead.childName)}` : ""}`,
    // Номер обычным текстом: Telegram сам делает его кликабельным (tel:-ссылки не поддерживаются)
    `📞 ${esc(formatPhone(lead.phone))}`,
    contact,
    lead.grade ? `🎓 ${lead.grade} класс` : null,
    lead.formAnswers ? `📝 ${esc(lead.formAnswers)}` : null,
    `📍 ${esc(leadSourceLabel(lead.source))}${quiz ? ` · ${quiz}` : ""}`,
    utm ? `🏷 ${esc(utm)}` : null,
    `🕒 ${formatSchoolDateTime(lead.createdAt)}`,
    lead.repeatCount > 0
      ? `🔁 Оставлял(а) заявку повторно: ${lead.repeatCount} раз${lead.lastRepeatAt ? `, последний — ${formatSchoolDateTime(lead.lastRepeatAt)}` : ""}`
      : null,
    previous.length
      ? `⚠️ Обращался(ась) раньше: ${previous
          .slice(0, 3)
          .map((item) => `#${item.id} от ${formatSchoolDateTime(item.createdAt)}`)
          .join(", ")}`
      : null,
    "",
    statusLine(lead),
    nextActionLine(lead)
  );

  return { text, keyboard: leadKeyboard(lead) };
}

const row = (...buttons: InlineKeyboardButton[]) => buttons;

export function leadKeyboard(lead: LeadView): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = [];
  const open = OPEN_LEAD_STATUSES.includes(lead.status);

  if (lead.status === "NEW") {
    rows.push(
      row(
        ...(!lead.assigneeId ? [{ text: "✋ Беру", callback_data: `ld:take:${lead.id}` }] : []),
        { text: "📞 Связались", callback_data: `ld:st:${lead.id}:CONTACTED` }
      )
    );
  }
  if (open) {
    rows.push(
      row(
        { text: "📅 Встреча", callback_data: `ld:mt:${lead.id}` },
        { text: "⏰ Напомнить", callback_data: `ld:rm:${lead.id}` }
      )
    );
  }
  rows.push(
    row(
      ...(lead.status === "NEW" ? [{ text: "🚫 Спам", callback_data: `ld:st:${lead.id}:SPAM` }] : []),
      { text: open ? "Статус ▾" : "Изменить статус", callback_data: `ld:menu:${lead.id}` }
    )
  );

  const url = leadErpUrl(lead.id);
  if (url) rows.push([{ text: "Открыть в ERP", url }]);
  return { inline_keyboard: rows };
}

const back = (leadId: number) => ({ text: "← Назад", callback_data: `ld:back:${leadId}` });

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += size) rows.push(items.slice(index, index + size));
  return rows;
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
  const rows = chunk(buttons, 2);
  if (!lead.assigneeId) rows.push([{ text: "✋ Беру", callback_data: `ld:take:${lead.id}` }]);
  rows.push([back(lead.id)]);
  return { inline_keyboard: rows };
}

/** Встреча: выбор дня */
export function meetingDayMenu(lead: LeadView): InlineKeyboardMarkup {
  const days = upcomingSchoolDays(9).map((day) => ({ text: day.label, callback_data: `ld:md:${lead.id}:${day.key}` }));
  const rows = chunk(days, 3);
  if (lead.meetingAt) rows.push([{ text: "✖️ Отменить встречу", callback_data: `ld:mx:${lead.id}` }]);
  rows.push([back(lead.id)]);
  return { inline_keyboard: rows };
}

/** Встреча: выбор времени */
export function meetingTimeMenu(lead: LeadView, dayKey: string): InlineKeyboardMarkup {
  const times = MEETING_TIMES.map((time) => ({
    text: `${time.slice(0, 2)}:${time.slice(2)}`,
    callback_data: `ld:mtt:${lead.id}:${dayKey}${time}`,
  }));
  const rows = chunk(times, 3);
  rows.push([{ text: "← Другой день", callback_data: `ld:mt:${lead.id}` }]);
  return { inline_keyboard: rows };
}

/** Напомнить: быстрые сроки */
export function remindMenu(lead: LeadView): InlineKeyboardMarkup {
  const rows = chunk(
    Object.entries(REMIND_PRESETS).map(([code, label]) => ({ text: label, callback_data: `ld:rs:${lead.id}:${code}` })),
    2
  );
  if (lead.nextActionAt) rows.push([{ text: "✖️ Снять напоминание", callback_data: `ld:rs:${lead.id}:off` }]);
  rows.push([back(lead.id)]);
  return { inline_keyboard: rows };
}

/** Отказ: частые причины + своя */
export function lostReasonMenu(lead: LeadView): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = LOST_REASON_PRESETS.map((reason, index) => [
    { text: reason as string, callback_data: `ld:lr:${lead.id}:${index}` },
  ]);
  rows.push([{ text: "✍️ Другая причина…", callback_data: `ld:lr:${lead.id}:other` }]);
  rows.push([back(lead.id)]);
  return { inline_keyboard: rows };
}

/** Короткая строка для списков (/leads, /my, /find, дайджест) */
export function leadListLine(lead: LeadView): string {
  const overdue = lead.nextActionAt && lead.nextActionAt.getTime() < Date.now() && OPEN_LEAD_STATUSES.includes(lead.status);
  const parts = [
    `${LEAD_STATUS_ICONS[lead.status]} <b>#${lead.id}</b> ${esc(lead.parentName)}`,
    esc(formatPhone(lead.phone)),
    lead.grade ? `${lead.grade} кл.` : null,
    lead.status === "MEETING_SCHEDULED" && lead.meetingAt ? `встреча ${formatSchoolDateTime(lead.meetingAt)}` : null,
    overdue ? "🔴 просрочено" : null,
  ];
  return parts.filter(Boolean).join(" · ");
}
