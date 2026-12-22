// src/modules/telegram/handlers/applicants.ts
// Соискатели в боте: напоминание за час, вопрос об итоге, кнопки, ответ-комментарий, /hr
import type { Context, Telegraf } from "telegraf";
import type { Prisma, Role } from "@prisma/client";
import { prisma } from "../../../prisma";
import { ApplicantService, APPLICANT_ROLES, meetingCardInclude, viewerOf, visibleTo, type MeetingCard, type Viewer } from "../../../services/ApplicantService";
import { applicantEvents } from "../../../services/applicantEvents";
import { MEETING_KIND_LABELS, QUICK_RESULTS, VERDICT_LABELS, MEETING_OUTCOME_LABELS, awaitsResult, type QuickResult } from "../../../services/applicantRules";
import { AppError } from "../../../utils/errors";
import { formatSchoolTime, schoolHour, startOfSchoolDay } from "../../../utils/time";
import { hasRole, type StaffUser } from "../auth";
import { chatIdOf, errorText, requireStaff } from "../context";
import { b, esc, lines } from "../format";
import { editEntityMessages, notify, resolveRecipients, sendToChat, type OutgoingMessage, type Recipient } from "../notifier";
import { meetingWhen, renderMeeting, renderMeetingForGuest, renderResponse } from "../templates/applicants";
import { registerReplyHandler } from "./replies";

const roles = APPLICANT_ROLES as unknown as Role[];
const FULL_ACCESS: Role[] = ["DEVELOPER", "DIRECTOR"];
const viewer = (staff: Pick<StaffUser, "id" | "role" | "employeeId">): Viewer => viewerOf(staff, "TELEGRAM");

/** Кому открыта карточка: закрытую вакансию завуч и администратор не видят */
const allowedRoles = (meeting: MeetingCard): Role[] => (meeting.applicant.vacancy?.isPrivate ? FULL_ACCESS : roles);

const responseSelect = {
  id: true, fullName: true, phone: true, stage: true, doNotInvite: true,
  vacancy: { select: { title: true, isPrivate: true } },
  activities: { where: { type: "COMMENT" }, select: { text: true }, orderBy: { id: "desc" }, take: 1 },
  _count: { select: { files: true } },
} satisfies Prisma.ApplicantSelect;
export type ResponseCard = Prisma.ApplicantGetPayload<{ select: typeof responseSelect }>;

const userIds = (people: Array<{ user: { id: number } | null } | null>) => people.flatMap((x) => (x?.user ? [x.user.id] : []));

/**
 * Кто проводит → ответственный → все, у кого есть доступ. Идём дальше, пока не найдётся тот,
 * кому открыт раздел: учитель, на чьём уроке пробный, итог внести не может.
 */
async function recipientsOf(meeting: MeetingCard): Promise<Recipient[]> {
  const allowed = allowedRoles(meeting);
  const found = new Map<string, Recipient>();
  const add = async (options: { userIds?: number[]; roles?: Role[] }) => {
    for (const x of await resolveRecipients({ category: "applicants", ...options })) found.set(x.chatId, x);
    return [...found.values()].some((x) => x.role && allowed.includes(x.role));
  };
  const steps = [{ userIds: userIds(meeting.interviewers) }, { userIds: userIds([meeting.applicant.responsible]) }, { roles: allowed }];
  for (const step of steps) if (await add(step)) break;
  return [...found.values()];
}

async function send(meeting: MeetingCard, recipients: Recipient[], headline: string, now?: Date) {
  const allowed = allowedRoles(meeting);
  await Promise.all(
    recipients.map(({ chatId, role }) =>
      role && allowed.includes(role)
        ? sendToChat(chatId, renderMeeting(meeting, { headline, now }), { type: "applicant-meeting", id: meeting.id })
        : sendToChat(chatId, renderMeetingForGuest(meeting, { headline, now }))
    )
  );
}

let subscribed = false;
export function subscribeApplicantEvents() {
  if (subscribed) return;
  subscribed = true;
  applicantEvents.on("responded", async ({ applicantId, repeated }) => {
    const card = await prisma.applicant.findUnique({ where: { id: applicantId }, select: responseSelect });
    if (!card) return;
    await notify({
      category: "applicants",
      roles: card.vacancy?.isPrivate ? FULL_ACCESS : roles,
      message: renderResponse(card, { repeated }),
      entity: { type: "applicant", id: applicantId },
    });
  });
  applicantEvents.on("meetingChanged", async ({ meetingId }) => {
    const card = renderMeeting(await ApplicantService.meetingCard(meetingId));
    await editEntityMessages({ type: "applicant-meeting", id: meetingId }, () => card);
  });
  applicantEvents.on("interviewerNotice", async ({ kind, meeting, employeeIds }) => {
    const ids = userIds(meeting.interviewers.filter((x) => employeeIds.includes(x.id)));
    if (!ids.length) return;
    const recipients = await resolveRecipients({ category: "applicants", userIds: ids });
    if (kind === "cancelled") {
      const card = renderMeetingForGuest(meeting, { headline: "✖️ <b>Встреча отменилась</b>" });
      await Promise.all(recipients.map(({ chatId }) => sendToChat(chatId, card)));
    } else {
      await send(meeting, recipients, kind === "moved" ? "🕒 <b>Встречу перенесли</b>" : meeting.kind === "TRIAL_LESSON" ? "📌 <b>У вас пробный урок соискателя</b>" : "📌 <b>Вы проводите встречу</b>");
    }
  });
}

// ─────────────────────────────────────────────────────────────
// Фоновые напоминания
// ─────────────────────────────────────────────────────────────
/** За час до встречи */
export async function remindApplicantMeetings(now = new Date()) {
  const meetings = await prisma.applicantMeeting.findMany({
    where: { outcome: "PLANNED", reminderAt: null, startsAt: { gt: now, lte: new Date(now.getTime() + 60 * 60_000) } },
    include: meetingCardInclude,
    take: 20,
  });
  for (const meeting of meetings) {
    const minutes = Math.max(1, Math.round((meeting.startsAt.getTime() - now.getTime()) / 60_000));
    await send(meeting, await recipientsOf(meeting), `⏰ <b>${MEETING_KIND_LABELS[meeting.kind]} через ${minutes} мин</b>`, now);
    await prisma.applicantMeeting.update({ where: { id: meeting.id }, data: { reminderAt: now } });
  }
  return meetings.length;
}

/** Встреча закончилась — один раз спрашиваем об итоге. Старые встречи не поднимаем: их видно в журнале */
export async function askApplicantResults(now = new Date()) {
  const hour = schoolHour(now);
  if (hour < 8 || hour >= 21) return 0;
  const candidates = await prisma.applicantMeeting.findMany({
    where: { outcome: "PLANNED", resultAskedAt: null, startsAt: { gte: new Date(now.getTime() - 15 * 3600_000), lt: now } },
    include: meetingCardInclude,
    take: 30,
  });
  const ended = candidates.filter((meeting) => awaitsResult(meeting, now));
  for (const meeting of ended) {
    // Спрашиваем только тех, кто может ответить
    const allowed = allowedRoles(meeting);
    const recipients = (await recipientsOf(meeting)).filter((x) => x.role && allowed.includes(x.role));
    await send(meeting, recipients, "📝 <b>Как прошла встреча?</b>", now);
    await prisma.applicantMeeting.update({ where: { id: meeting.id }, data: { resultAskedAt: now } });
  }
  return ended.length;
}

// ─────────────────────────────────────────────────────────────
// «Мой день» и /hr
// ─────────────────────────────────────────────────────────────
const statusOf = (meeting: MeetingCard) =>
  meeting.outcome === "ATTENDED" && meeting.verdict
    ? VERDICT_LABELS[meeting.verdict].toLowerCase()
    : meeting.outcome !== "PLANNED"
      ? MEETING_OUTCOME_LABELS[meeting.outcome].toLowerCase()
      : meeting.confirmed ? null : "не подтвердил";

const line = (meeting: MeetingCard, when: string) =>
  [`${when} — ${esc(meeting.applicant.fullName)}`, meeting.kind !== "INTERVIEW" ? MEETING_KIND_LABELS[meeting.kind].toLowerCase() : null, meeting.applicant.vacancy ? esc(meeting.applicant.vacancy.title) : null, statusOf(meeting)]
    .filter(Boolean)
    .join(" · ");

export async function applicantsSection(user: Pick<StaffUser, "id" | "role" | "employeeId">, now: Date) {
  const access = hasRole(user, roles);
  const day = { gte: startOfSchoolDay(now), lt: startOfSchoolDay(now, 1) };
  const mine = { interviewers: { some: { id: user.employeeId } } };
  const [meetings, awaiting, incoming] = await Promise.all([
    prisma.applicantMeeting.findMany({
      where: { startsAt: day, outcome: { not: "RESCHEDULED" }, ...(access ? { applicant: visibleTo(viewer(user)) } : mine) },
      include: meetingCardInclude,
      orderBy: { startsAt: "asc" },
      take: 12,
    }),
    access ? ApplicantService.awaitingCount(viewer(user)) : Promise.resolve(0),
    access ? ApplicantService.newCount(viewer(user)) : Promise.resolve(0),
  ]);
  const rows = [
    ...(incoming ? [`🆕 Новые, ещё не связались: ${b(incoming)}`] : []),
    ...meetings.map((meeting) => line(meeting, formatSchoolTime(meeting.startsAt))),
    ...(awaiting ? [`📝 Без итога: ${b(awaiting)} — /hr`] : []),
  ];
  return rows.length ? { title: "👥 Соискатели", rows } : null;
}

export async function buildApplicantsList(user: Pick<StaffUser, "id" | "role" | "employeeId">, now = new Date()): Promise<OutgoingMessage> {
  const visible = { applicant: visibleTo(viewer(user)) };
  const [ahead, past] = await Promise.all([
    prisma.applicantMeeting.findMany({
      where: { ...visible, outcome: "PLANNED", startsAt: { gt: now, lt: startOfSchoolDay(now, 8) } },
      include: meetingCardInclude,
      orderBy: { startsAt: "asc" },
      take: 10,
    }),
    prisma.applicantMeeting.findMany({
      where: { ...visible, outcome: "PLANNED", startsAt: { lte: now } },
      include: meetingCardInclude,
      orderBy: { startsAt: "desc" },
      take: 10,
    }),
  ]);
  const awaiting = past.filter((meeting) => awaitsResult(meeting, now));
  const button = (icon: string) => (meeting: MeetingCard) => [{ text: `${icon} ${meeting.applicant.fullName}`.slice(0, 40), callback_data: `ap:card:${meeting.id}` }];
  return {
    text: lines(
      b("Ближайшие встречи"),
      ...(ahead.length ? ahead.map((meeting) => line(meeting, meetingWhen(meeting.startsAt, now))) : ["На неделю вперёд встреч нет"]),
      awaiting.length ? "" : null,
      awaiting.length ? b("Ждут итога") : null,
      ...awaiting.map((meeting) => line(meeting, meetingWhen(meeting.startsAt, now)))
    ),
    keyboard: { inline_keyboard: [...awaiting.map(button("📝")), ...ahead.map(button("👤"))] },
  };
}

// ─────────────────────────────────────────────────────────────
// Кнопки и команды
// ─────────────────────────────────────────────────────────────
export function registerApplicantHandlers(bot: Telegraf) {
  const act = (pattern: RegExp, run: (id: number, staff: StaffUser, ctx: Context & { match: RegExpExecArray }) => Promise<string>) =>
    bot.action(pattern, async (ctx) => {
      const staff = await requireStaff(ctx, roles);
      if (!staff) return;
      try {
        await ctx.answerCbQuery(await run(Number(ctx.match[1]), staff, ctx as never));
      } catch (error) {
        await ctx.answerCbQuery(errorText(error).slice(0, 190), { show_alert: true }).catch(() => undefined);
        // Встречу могли перенести или закрыть в ERP: показываем в этом сообщении, как есть сейчас
        if (error instanceof AppError) {
          const fresh = await ApplicantService.meetingCard(Number(ctx.match[1]), viewer(staff)).catch(() => null);
          const card = fresh ? renderMeeting(fresh) : { text: "🗑 Этой встречи больше нет", keyboard: { inline_keyboard: [] } };
          await ctx.editMessageText(card.text, { parse_mode: "HTML", reply_markup: card.keyboard }).catch(() => undefined);
        }
      }
    });

  act(/^ap:r:(\d+):([A-Z_]+)$/, async (id, staff, ctx) => {
    const result = ctx.match[2] as QuickResult;
    if (!QUICK_RESULTS.includes(result) || result === "HIRED") return "Это делается в ERP";
    // Второе нажатие в старом сообщении не должно затирать чужой итог
    const meeting = await ApplicantService.meetingCard(id, viewer(staff));
    if (meeting.outcome !== "PLANNED") {
      const card = renderMeeting(meeting);
      await ctx.editMessageText(card.text, { parse_mode: "HTML", reply_markup: card.keyboard }).catch(() => undefined);
      return "Итог уже внесён";
    }
    await ApplicantService.setQuickResult(id, result, viewer(staff));
    return "Записано. Ответьте на сообщение, чтобы добавить комментарий";
  });
  act(/^ap:undo:(\d+)$/, async (id, staff) => {
    await ApplicantService.setQuickResult(id, null, viewer(staff));
    return "Итог убран, выберите заново";
  });
  bot.action(/^ap:ct:(\d+)$/, async (ctx) => {
    const staff = await requireStaff(ctx, roles);
    if (!staff) return;
    const id = Number(ctx.match[1]);
    try {
      const { stage } = await ApplicantService.get(id, viewer(staff));
      if (stage === "NEW") await ApplicantService.update(id, { stage: "CONTACTED" }, viewer(staff));
      const card = await prisma.applicant.findUnique({ where: { id }, select: responseSelect });
      if (card) {
        const message = renderResponse(card);
        await editEntityMessages({ type: "applicant", id }, () => message);
      }
      await ctx.answerCbQuery(stage === "NEW" ? "Отмечено. Назначьте встречу в журнале" : "С этим человеком уже связались");
    } catch (error) {
      await ctx.answerCbQuery(errorText(error).slice(0, 190), { show_alert: true }).catch(() => undefined);
    }
  });
  act(/^ap:ok:(\d+)$/, async (id, staff) => {
    await ApplicantService.updateMeeting(id, { confirmed: true }, viewer(staff));
    return "Отмечено: придёт";
  });
  act(/^ap:card:(\d+)$/, async (id, staff, ctx) => {
    const chatId = chatIdOf(ctx);
    // В общей группе карточку с телефоном не показываем
    if (ctx.chat?.type !== "private") return "Откройте в личном чате с ботом";
    if (chatId) await sendToChat(chatId, renderMeeting(await ApplicantService.meetingCard(id, viewer(staff))), { type: "applicant-meeting", id });
    return "";
  });

  const list = async (ctx: Context) => {
    const staff = await requireStaff(ctx, roles);
    if (!staff) return;
    if (ctx.chat?.type !== "private") return void (await ctx.reply("Список соискателей доступен в личном чате с ботом."));
    const message = await buildApplicantsList(staff);
    await ctx.reply(message.text, { parse_mode: "HTML", reply_markup: message.keyboard });
  };
  bot.command("hr", list);
  bot.hears("👥 Соискатели", list);

  registerReplyHandler("applicant", async (ctx, ref, text) => {
    const staff = await requireStaff(ctx, roles);
    if (!staff) return;
    try {
      await ApplicantService.addComment(ref.entityId, text, viewer(staff));
      await ctx.reply("💬 Комментарий добавлен в карточку", { reply_parameters: { message_id: ctx.message.message_id } });
    } catch (error) {
      await ctx.reply(errorText(error));
    }
  });
  registerReplyHandler("applicant-meeting", async (ctx, ref, text) => {
    const staff = await requireStaff(ctx, roles);
    if (!staff) return;
    try {
      await ApplicantService.addMeetingNote(ref.entityId, text, viewer(staff));
      await ctx.reply("💬 Комментарий добавлен в журнал", { reply_parameters: { message_id: ctx.message.message_id } });
    } catch (error) {
      await ctx.reply(errorText(error));
    }
  });
}
