// src/modules/telegram/templates/applicants.ts
// Встреча с соискателем в Telegram: карточка и кнопки
import type { InlineKeyboardButton, InlineKeyboardMarkup } from "telegraf/types";
import type { MeetingCard } from "../../../services/ApplicantService";
import { MEETING_KIND_LABELS, MEETING_OUTCOME_LABELS, VERDICT_LABELS, type QuickResult } from "../../../services/applicantRules";
import type { ResponseCard } from "../handlers/applicants";
import { formatPhone } from "../../../utils/phone";
import { formatSchoolTime, startOfSchoolDay } from "../../../utils/time";
import { erpLink } from "../config";
import { b, esc, i, lines, shortName } from "../format";
import type { OutgoingMessage } from "../notifier";

const dayFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", weekday: "short", day: "numeric", month: "long" });

/** «сегодня, 14:00», «завтра, 09:20», «пт, 25 декабря, 11:00» */
export function meetingWhen(startsAt: Date, now = new Date()): string {
  const days = Math.round((startOfSchoolDay(startsAt).getTime() - startOfSchoolDay(now).getTime()) / 86_400_000);
  const day = days === 0 ? "сегодня" : days === 1 ? "завтра" : days === -1 ? "вчера" : dayFormat.format(startsAt);
  return `${day}, ${formatSchoolTime(startsAt)}`;
}

/** Итоги, которые ставятся кнопкой. Приём на работу оформляют в ERP: там нужны должность и дата */
export const BOT_RESULTS: Array<[QuickResult, string]> = [
  ["FIT", "✅ Подходит"],
  ["UNSURE", "🤔 Под вопросом"],
  ["NOT_FIT", "❌ Не подходит"],
  ["NO_SHOW", "🚫 Не пришёл"],
  ["CANCELLED", "✖️ Отменилась"],
];

const started = (meeting: Pick<MeetingCard, "startsAt">, now: Date) => meeting.startsAt.getTime() <= now.getTime();

function statusLine(meeting: MeetingCard, now: Date): string {
  if (meeting.outcome === "PLANNED") {
    if (started(meeting, now)) return "📝 <b>Итог не внесён</b>";
    return meeting.confirmed ? "✅ Подтвердил, что придёт" : "⚠️ <b>Ещё не подтвердил</b>";
  }
  const label = meeting.outcome === "ATTENDED" && meeting.verdict ? VERDICT_LABELS[meeting.verdict] : MEETING_OUTCOME_LABELS[meeting.outcome];
  return `Итог: ${b(label)}`;
}

/** Нужен ли после «подходит» пробный этап — подсказываем следующий шаг */
function nextLine(meeting: MeetingCard): string | null {
  if (meeting.verdict !== "FIT" || meeting.applicant.stage !== "TRIAL") return null;
  return `➡️ Дальше ${meeting.applicant.vacancy?.trialFormat === "DAY" ? "пробный день" : "пробный урок"}: назначьте его в журнале`;
}

export function renderMeeting(meeting: MeetingCard, options: { headline?: string; now?: Date } = {}): OutgoingMessage {
  const now = options.now ?? new Date();
  const { applicant } = meeting;
  const text = lines(
    options.headline ? `${options.headline}\n` : null,
    `👥 <b>${MEETING_KIND_LABELS[meeting.kind]}</b> · ${esc(meetingWhen(meeting.startsAt, now))}`,
    "",
    `👤 ${b(applicant.fullName)}`,
    applicant.vacancy ? `💼 ${esc(applicant.vacancy.title)}` : null,
    applicant.phone ? `📞 ${esc(formatPhone(applicant.phone))}` : null,
    meeting.topic ? `📚 ${esc(meeting.topic)}` : null,
    meeting.place ? `📍 ${esc(meeting.place)}` : null,
    meeting.interviewers.length ? `🗣 Проводит: ${esc(meeting.interviewers.map(shortName).join(", "))}` : null,
    meeting.summary ? `💬 ${i(meeting.summary)}` : null,
    "",
    statusLine(meeting, now),
    nextLine(meeting)
  );
  return { text, keyboard: meetingKeyboard(meeting, now) };
}

/** Отклик со страницы «Работа у нас» */
export function renderResponse(card: ResponseCard, options: { repeated?: boolean } = {}): OutgoingMessage {
  const isNew = card.stage === "NEW";
  const note = card.activities[0]?.text;
  const text = lines(
    `🆕 <b>${options.repeated ? "Повторный отклик с сайта" : "Отклик с сайта"}</b>`,
    "",
    `👤 ${b(card.fullName)}`,
    card.vacancy ? `💼 ${esc(card.vacancy.title)}` : null,
    card.phone ? `📞 ${esc(formatPhone(card.phone))}` : null,
    note ? `💬 ${i(note.length > 700 ? `${note.slice(0, 700)}…` : note)}` : null,
    card._count.files ? "📎 Есть резюме, откройте карточку в ERP" : null,
    card.doNotInvite ? "⛔️ <b>Стоит отметка «не приглашать»</b>" : null,
    "",
    isNew ? "⏳ <b>Ещё не связались</b>" : "📞 Уже в работе"
  );
  const url = erpLink(`/applicants?id=${card.id}`);
  return {
    text,
    keyboard: { inline_keyboard: [...(isNew ? [[{ text: "📞 Связались", callback_data: `ap:ct:${card.id}` }]] : []), ...(url ? [[{ text: "Открыть в ERP", url }]] : [])] },
  };
}

/** Для собеседующего без доступа к разделу (например, учителя, на чьём уроке пробный): без телефона и заметок */
export function renderMeetingForGuest(meeting: MeetingCard, options: { headline?: string; now?: Date } = {}): OutgoingMessage {
  return {
    text: lines(
      options.headline ? `${options.headline}\n` : null,
      `👥 <b>${MEETING_KIND_LABELS[meeting.kind]}</b> · ${esc(meetingWhen(meeting.startsAt, options.now))}`,
      "",
      `👤 ${b(meeting.applicant.fullName)}`,
      meeting.topic ? `📚 ${esc(meeting.topic)}` : null,
      meeting.place ? `📍 ${esc(meeting.place)}` : null
    ),
  };
}

export function meetingKeyboard(meeting: MeetingCard, now = new Date()): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = [];
  const button = ([result, text]: [QuickResult, string]) => ({ text, callback_data: `ap:r:${meeting.id}:${result}` });
  if (meeting.outcome === "PLANNED") {
    if (started(meeting, now)) {
      rows.push(BOT_RESULTS.slice(0, 2).map(button), BOT_RESULTS.slice(2, 4).map(button), BOT_RESULTS.slice(4).map(button));
    } else {
      rows.push([
        ...(meeting.confirmed ? [] : [{ text: "✅ Подтвердил", callback_data: `ap:ok:${meeting.id}` }]),
        button(["CANCELLED", "✖️ Отменилась"]),
      ]);
    }
  } else if (meeting.outcome !== "RESCHEDULED") {
    rows.push([{ text: "↩️ Исправить итог", callback_data: `ap:undo:${meeting.id}` }]);
  }
  const url = erpLink(`/applicants?id=${meeting.applicant.id}`);
  if (url) rows.push([{ text: "Открыть в ERP", url }]);
  return { inline_keyboard: rows };
}
