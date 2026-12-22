// src/services/LeadService.ts
// Бизнес-логика заявок (сайт, реклама Meta, вручную). Единственная точка изменения заявок —
// её вызывают и HTTP-роуты ERP, и Telegram-бот.
import { Prisma, LeadChannel, LeadStatus, ActivityVia, Role } from "@prisma/client";
import { prisma } from "../prisma";
import { NotFoundError, ValidationError } from "../utils/errors";
import { formatPhone, normalizePhone } from "../utils/phone";
import { startOfSchoolDay, formatSchoolDateTime, schoolDayOfWeek } from "../utils/time";
import { leadEvents } from "./leadEvents";
import type {
  CreateLeadInput,
  ListLeadsQuery,
  PublicLeadInput,
  UpdateLeadInput,
} from "../schemas/lead.schema";

/** Роли, работающие с заявками (DEVELOPER/DIRECTOR — полный доступ везде) */
export const LEAD_ROLES: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN"];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "Новая",
  CONTACTED: "Связались",
  MEETING_SCHEDULED: "Встреча назначена",
  MEETING_DONE: "Встреча прошла",
  ENROLLED: "Поступил",
  LOST: "Отказ",
  SPAM: "Спам",
};

export const LEAD_CHANNEL_LABELS: Record<LeadChannel, string> = {
  WEBSITE: "Сайт",
  MANUAL: "Вручную",
  META: "Реклама Meta",
};

/** Человеческие названия форм лендинга (data-form-source) */
export const LEAD_SOURCE_LABELS: Record<string, string> = {
  "Hero Screen": "Первый экран сайта",
  "Final Conversion Hub": "Форма внизу сайта",
};

export const leadSourceLabel = (source: string) => LEAD_SOURCE_LABELS[source] ?? source;

/** Этапы воронки по порядку (для «дошли до этапа») */
export const FUNNEL_STAGES = ["NEW", "CONTACTED", "MEETING_SCHEDULED", "MEETING_DONE", "ENROLLED"] as const;

/** Статусы, которые считаются «в работе» (незакрытые) */
export const OPEN_LEAD_STATUSES: LeadStatus[] = ["NEW", "CONTACTED", "MEETING_SCHEDULED", "MEETING_DONE"];

/** Кто совершает действие над заявкой */
export interface LeadActor {
  employeeId: number | null;
  userId?: number | null;
  via: ActivityVia;
  name?: string;
}

/** Подпись ответа о классе в formAnswers: по нему отличаем заявки на разных детей */
export const CLASS_ANSWER_LABEL = "Класс";

/** Дополнения к заявке, которых нет в публичной форме сайта */
export interface IntakeExtras {
  channel?: Extract<LeadChannel, "WEBSITE" | "META">;
  /** Когда родитель отправил форму (иначе — сейчас) */
  submittedAt?: Date;
  formAnswers?: string | null;
  /** Не рассылать уведомления (загрузка давних заявок) */
  quiet?: boolean;
}

export const SYSTEM_ACTOR: LeadActor = { employeeId: null, via: "SYSTEM" };

/** Повторная заявка с того же номера в течение этого срока дописывается в открытую */
export const REPEAT_MERGE_DAYS = 30;

export const CONTACT_METHOD_LABELS: Record<string, string> = {
  call: "Звонок",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
};

const leadInclude = {
  assignee: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.LeadInclude;

export type LeadView = Prisma.LeadGetPayload<{ include: typeof leadInclude }>;

const activityInclude = {
  author: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.LeadActivityInclude;

export function employeeName(employee?: { firstName: string; lastName: string } | null): string {
  if (!employee) return "";
  return [employee.firstName, employee.lastName].filter(Boolean).join(" ");
}

class LeadServiceClass {
  // ─────────────────────────────────────────────────────────────
  // Приём заявки с сайта или из рекламы (идемпотентно по externalId)
  // ─────────────────────────────────────────────────────────────
  async intake(
    input: PublicLeadInput,
    extras: IntakeExtras = {}
  ): Promise<{ lead: LeadView; duplicate: boolean; merged: boolean }> {
    const existing = await prisma.lead.findUnique({ where: { externalId: input.externalId }, include: leadInclude });
    if (existing) return { lead: existing, duplicate: true, merged: false };

    // Повтор отправки, которая уже была слита в другую заявку
    const mergedBefore = await prisma.leadActivity.findFirst({
      where: { type: "REPEAT", payload: { path: ["externalId"], equals: input.externalId } },
      select: { leadId: true },
    });
    if (mergedBefore) return { lead: await this.getView(mergedBefore.leadId), duplicate: true, merged: true };

    // Родитель оставил заявку ещё раз, пока прошлая в работе — не плодим дубли,
    // а дописываем повтор в открытую заявку (если это тот же ребёнок/класс)
    // Нераспознанный номер ничего не говорит о человеке — по нему не объединяем
    const phoneKnown = normalizePhone(input.phone) !== null;
    const openSame = phoneKnown
      ? await this.findOpenForRepeat(input.phone, { grade: input.grade ?? null, formAnswers: extras.formAnswers ?? null })
      : null;
    if (openSame) {
      const lead = await this.mergeRepeat(openSame, input, extras);
      return { lead, duplicate: false, merged: true };
    }

    const previousLeads = phoneKnown ? await this.findByPhone(input.phone) : [];
    const channel = extras.channel ?? "WEBSITE";

    let lead: LeadView;
    try {
      lead = await prisma.lead.create({
        data: {
          externalId: input.externalId,
          parentName: input.parentName,
          phone: input.phone,
          childName: input.childName ?? null,
          grade: input.grade ?? null,
          source: input.source,
          channel,
          contactMethod: input.contactMethod ?? null,
          quizScore: input.quiz?.score ?? null,
          quizMax: input.quiz?.max ?? null,
          quizTier: input.quiz?.tier ?? null,
          pageUrl: input.pageUrl ?? null,
          referrer: input.referrer ?? null,
          utmSource: input.utm?.source ?? null,
          utmMedium: input.utm?.medium ?? null,
          utmCampaign: input.utm?.campaign ?? null,
          utmContent: input.utm?.content ?? null,
          utmTerm: input.utm?.term ?? null,
          userAgent: input.userAgent ?? null,
          ip: input.ip ?? null,
          consentAt: input.consent ? extras.submittedAt ?? new Date() : null,
          formAnswers: extras.formAnswers ?? null,
          ...(extras.submittedAt ? { createdAt: extras.submittedAt } : {}),
          activities: {
            create: { type: "CREATED", via: "SYSTEM", text: channel === "META" ? "Заявка из рекламы Meta" : "Заявка с сайта" },
          },
        },
        include: leadInclude,
      });
    } catch (error) {
      // Параллельный повтор той же отправки — отдаём уже созданную заявку
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const raced = await prisma.lead.findUnique({ where: { externalId: input.externalId }, include: leadInclude });
        if (raced) return { lead: raced, duplicate: true, merged: false };
      }
      throw error;
    }

    if (!extras.quiet) leadEvents.emit("created", { lead, previousLeads });
    return { lead, duplicate: false, merged: false };
  }

  private async findOpenForRepeat(phone: string, child: GradeInfo) {
    const since = new Date(Date.now() - REPEAT_MERGE_DAYS * 24 * 3600 * 1000);
    const candidates = await prisma.lead.findMany({
      where: { phone, status: { in: OPEN_LEAD_STATUSES }, createdAt: { gte: since } },
      include: leadInclude,
      orderBy: { createdAt: "desc" },
      take: 5,
    });
    // Другой класс — скорее всего, другой ребёнок: это отдельная заявка
    return candidates.find((lead) => sameGrade(lead, child)) ?? null;
  }

  private async mergeRepeat(lead: LeadView, input: PublicLeadInput, extras: IntakeExtras): Promise<LeadView> {
    const submittedAt = extras.submittedAt ?? new Date();
    const lastRepeatAt = lead.lastRepeatAt && lead.lastRepeatAt > submittedAt ? lead.lastRepeatAt : submittedAt;
    const fill: Prisma.LeadUncheckedUpdateInput = {};
    if (lead.grade === null && input.grade) fill.grade = input.grade;
    if (!lead.contactMethod && input.contactMethod) fill.contactMethod = input.contactMethod;
    if (lead.quizScore === null && input.quiz) {
      fill.quizScore = input.quiz.score;
      fill.quizMax = input.quiz.max;
      fill.quizTier = input.quiz.tier ?? null;
    }
    if (!lead.formAnswers && extras.formAnswers) fill.formAnswers = extras.formAnswers;
    if (!lead.utmSource && input.utm?.source) {
      fill.utmSource = input.utm.source ?? null;
      fill.utmMedium = input.utm.medium ?? null;
      fill.utmCampaign = input.utm.campaign ?? null;
      fill.utmContent = input.utm.content ?? null;
    }
    const text = [
      extras.channel === "META" ? "Повторная заявка из рекламы Meta" : `Повторная заявка с сайта (${leadSourceLabel(input.source)})`,
      input.parentName !== lead.parentName ? `имя: ${input.parentName}` : null,
      extras.formAnswers,
    ];

    const [updated] = await prisma.$transaction([
      prisma.lead.update({
        where: { id: lead.id },
        data: { ...fill, repeatCount: { increment: 1 }, lastRepeatAt },
        include: leadInclude,
      }),
      prisma.leadActivity.create({
        data: {
          leadId: lead.id,
          type: "REPEAT",
          via: "SYSTEM",
          text: text.filter(Boolean).join(" · "),
          payload: {
            externalId: input.externalId,
            source: input.source,
            parentName: input.parentName,
            grade: input.grade ?? null,
            contactMethod: input.contactMethod ?? null,
          },
        },
      }),
    ]);

    if (!extras.quiet) leadEvents.emit("repeated", { lead: updated, source: input.source });
    return updated;
  }

  // ─────────────────────────────────────────────────────────────
  // Ручное создание (звонок, визит)
  // ─────────────────────────────────────────────────────────────
  async createManual(input: CreateLeadInput, actor: LeadActor): Promise<LeadView> {
    if (input.assigneeId) await this.assertAssignable(input.assigneeId);
    const previousLeads = await this.findByPhone(input.phone);
    const now = new Date();

    const lead = await prisma.lead.create({
      data: {
        externalId: `manual-${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`,
        parentName: input.parentName,
        phone: input.phone,
        childName: input.childName ?? null,
        grade: input.grade ?? null,
        source: input.source,
        channel: "MANUAL",
        contactMethod: input.contactMethod ?? null,
        assigneeId: input.assigneeId ?? actor.employeeId ?? null,
        firstResponseAt: now,
        activities: {
          create: [
            { type: "CREATED", via: actor.via, authorId: actor.employeeId, text: `Внесена вручную: ${input.source}` },
            ...(input.comment
              ? [{ type: "COMMENT" as const, via: actor.via, authorId: actor.employeeId, text: input.comment }]
              : []),
          ],
        },
      },
      include: leadInclude,
    });

    leadEvents.emit("created", { lead, previousLeads });
    return lead;
  }

  // ─────────────────────────────────────────────────────────────
  // Чтение
  // ─────────────────────────────────────────────────────────────
  async list(query: ListLeadsQuery, currentEmployeeId?: number) {
    const where = this.buildWhere(query, currentEmployeeId);
    const [items, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        include: leadInclude,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.lead.count({ where }),
    ]);

    // Сколько заявок с тем же номером — помечаем повторные обращения
    const phones = Array.from(new Set(items.map((item) => item.phone)));
    const phoneCounts = phones.length
      ? await prisma.lead.groupBy({ by: ["phone"], where: { phone: { in: phones } }, _count: { _all: true } })
      : [];
    const countByPhone = new Map(phoneCounts.map((row) => [row.phone, row._count._all]));

    return {
      items: items.map((item) => ({ ...item, samePhoneCount: (countByPhone.get(item.phone) ?? 1) - 1 })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async get(id: number) {
    const lead = await prisma.lead.findUnique({
      where: { id },
      include: {
        ...leadInclude,
        activities: { include: activityInclude, orderBy: { createdAt: "desc" } },
      },
    });
    if (!lead) throw new NotFoundError("Заявка");

    const related = await prisma.lead.findMany({
      where: { phone: lead.phone, id: { not: lead.id } },
      select: { id: true, createdAt: true, status: true, source: true, parentName: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    });

    return { ...lead, related };
  }

  async getView(id: number): Promise<LeadView> {
    const lead = await prisma.lead.findUnique({ where: { id }, include: leadInclude });
    if (!lead) throw new NotFoundError("Заявка");
    return lead;
  }

  /** Сотрудники, которым можно назначить заявку */
  async listAssignees() {
    const users = await prisma.user.findMany({
      where: { role: { in: LEAD_ROLES }, deletedAt: null },
      select: { role: true, employee: { select: { id: true, firstName: true, lastName: true, position: true } } },
    });
    return users
      .filter((user) => user.employee)
      .map((user) => ({
        id: user.employee.id,
        name: employeeName(user.employee),
        position: user.employee.position,
        role: user.role,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  async stats() {
    const now = new Date();
    const todayStart = startOfSchoolDay(now);
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [byStatus, newToday, unassignedNew, meetingsToday, last30, responded, overdue] = await Promise.all([
      prisma.lead.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.lead.count({ where: { createdAt: { gte: todayStart } } }),
      prisma.lead.count({ where: { status: "NEW", assigneeId: null } }),
      prisma.lead.count({
        where: { meetingAt: { gte: todayStart, lt: startOfSchoolDay(now, 1) }, status: { in: OPEN_LEAD_STATUSES } },
      }),
      prisma.lead.groupBy({
        by: ["status"],
        where: { createdAt: { gte: monthAgo } },
        _count: { _all: true },
      }),
      prisma.lead.findMany({
        where: { createdAt: { gte: monthAgo }, firstResponseAt: { not: null }, channel: { not: "MANUAL" } },
        select: { createdAt: true, firstResponseAt: true },
      }),
      prisma.lead.count({ where: { status: { in: OPEN_LEAD_STATUSES }, nextActionAt: { lt: now } } }),
    ]);

    const counts = Object.fromEntries(
      (Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((status) => [
        status,
        byStatus.find((row) => row.status === status)?._count._all ?? 0,
      ])
    ) as Record<LeadStatus, number>;

    const monthTotal = last30.reduce((sum, row) => sum + (row.status === "SPAM" ? 0 : row._count._all), 0);
    const monthEnrolled = last30.find((row) => row.status === "ENROLLED")?._count._all ?? 0;

    const responseMinutes = responded
      .map((row) => (row.firstResponseAt!.getTime() - row.createdAt.getTime()) / 60000)
      .filter((minutes) => minutes >= 0)
      .sort((a, b) => a - b);
    const medianResponseMinutes = responseMinutes.length
      ? Math.round(responseMinutes[Math.floor(responseMinutes.length / 2)])
      : null;

    return {
      counts,
      total: Object.values(counts).reduce((a, b) => a + b, 0),
      open: OPEN_LEAD_STATUSES.reduce((sum, status) => sum + counts[status], 0),
      newToday,
      unassignedNew,
      meetingsToday,
      overdue,
      last30Days: {
        total: monthTotal,
        enrolled: monthEnrolled,
        conversionPercent: monthTotal ? Math.round((monthEnrolled / monthTotal) * 1000) / 10 : 0,
        medianResponseMinutes,
      },
    };
  }

  /**
   * Аналитика за период: воронка (до какого этапа дошли), источники и реклама,
   * динамика по неделям, причины отказов, скорость первого ответа.
   */
  async analytics(days: number) {
    const now = new Date();
    const since = new Date(now.getTime() - days * 24 * 3600 * 1000);
    const leads = await prisma.lead.findMany({
      where: { createdAt: { gte: since } },
      select: {
        id: true,
        status: true,
        source: true,
        channel: true,
        utmSource: true,
        utmCampaign: true,
        lostReason: true,
        createdAt: true,
        firstResponseAt: true,
        repeatCount: true,
        activities: { where: { type: "STATUS_CHANGED" }, select: { payload: true } },
      },
    });

    const real = leads.filter((lead) => lead.status !== "SPAM");
    const stageOf = (status: string) => FUNNEL_STAGES.indexOf(status as (typeof FUNNEL_STAGES)[number]);

    // Максимальный этап, которого достигла заявка (по истории статусов)
    const reached = real.map((lead) => {
      let best = Math.max(0, stageOf(lead.status));
      for (const activity of lead.activities) {
        const to = (activity.payload as { to?: string } | null)?.to;
        if (to) best = Math.max(best, stageOf(to));
      }
      return best;
    });
    const funnel = FUNNEL_STAGES.map((status, index) => ({
      status,
      label: LEAD_STATUS_LABELS[status],
      count: reached.filter((stage) => stage >= index).length,
    }));

    const group = (key: (lead: (typeof real)[number]) => string) => {
      const map = new Map<string, { key: string; total: number; enrolled: number; lost: number; open: number }>();
      for (const lead of real) {
        const k = key(lead);
        const row = map.get(k) ?? { key: k, total: 0, enrolled: 0, lost: 0, open: 0 };
        row.total += 1;
        if (lead.status === "ENROLLED") row.enrolled += 1;
        else if (lead.status === "LOST") row.lost += 1;
        else row.open += 1;
        map.set(k, row);
      }
      return Array.from(map.values())
        .map((row) => ({ ...row, conversionPercent: row.total ? Math.round((row.enrolled / row.total) * 1000) / 10 : 0 }))
        .sort((a, b) => b.total - a.total);
    };

    const bySource = group((lead) => (lead.channel === "MANUAL" ? `Вручную: ${lead.source}` : leadSourceLabel(lead.source)));
    const byCampaign = group((lead) =>
      lead.utmSource ? [lead.utmSource, lead.utmCampaign].filter(Boolean).join(" / ") : "Без рекламной метки"
    );

    // По неделям (понедельник по Ташкенту)
    const weekStart = (date: Date) => {
      const day = startOfSchoolDay(date);
      const dow = schoolDayOfWeek(date);
      return new Date(day.getTime() - (dow - 1) * 24 * 3600 * 1000);
    };
    const weeks = new Map<string, { weekStart: string; total: number; enrolled: number; spam: number }>();
    for (let cursor = weekStart(since); cursor <= now; cursor = new Date(cursor.getTime() + 7 * 24 * 3600 * 1000)) {
      weeks.set(cursor.toISOString(), { weekStart: cursor.toISOString(), total: 0, enrolled: 0, spam: 0 });
    }
    for (const lead of leads) {
      const row = weeks.get(weekStart(lead.createdAt).toISOString());
      if (!row) continue;
      if (lead.status === "SPAM") row.spam += 1;
      else row.total += 1;
      if (lead.status === "ENROLLED") row.enrolled += 1;
    }

    const lostReasons = new Map<string, number>();
    for (const lead of real) {
      if (lead.status === "LOST") {
        const reason = lead.lostReason?.trim() || "Без причины";
        lostReasons.set(reason, (lostReasons.get(reason) ?? 0) + 1);
      }
    }

    const responseMinutes = real
      .filter((lead) => lead.channel !== "MANUAL" && lead.firstResponseAt)
      .map((lead) => (lead.firstResponseAt!.getTime() - lead.createdAt.getTime()) / 60000)
      .filter((minutes) => minutes >= 0)
      .sort((a, b) => a - b);
    const percentile = (p: number) =>
      responseMinutes.length ? Math.round(responseMinutes[Math.min(responseMinutes.length - 1, Math.floor(responseMinutes.length * p))]) : null;

    return {
      days,
      total: real.length,
      spam: leads.length - real.length,
      enrolled: real.filter((lead) => lead.status === "ENROLLED").length,
      repeats: real.reduce((sum, lead) => sum + lead.repeatCount, 0),
      conversionPercent: real.length
        ? Math.round((real.filter((lead) => lead.status === "ENROLLED").length / real.length) * 1000) / 10
        : 0,
      funnel,
      bySource,
      byCampaign,
      weekly: Array.from(weeks.values()),
      lostReasons: Array.from(lostReasons.entries())
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count),
      response: {
        measured: responseMinutes.length,
        medianMinutes: percentile(0.5),
        p90Minutes: percentile(0.9),
        within15MinPercent: responseMinutes.length
          ? Math.round((responseMinutes.filter((minutes) => minutes <= 15).length / responseMinutes.length) * 100)
          : null,
      },
    };
  }

  /** Новые неразобранные заявки — для бейджа в меню */
  async countNew() {
    return prisma.lead.count({ where: { status: "NEW" } });
  }

  // ─────────────────────────────────────────────────────────────
  // Изменение
  // ─────────────────────────────────────────────────────────────
  async update(id: number, patch: UpdateLeadInput, actor: LeadActor): Promise<LeadView> {
    const current = await prisma.lead.findUnique({ where: { id }, include: leadInclude });
    if (!current) throw new NotFoundError("Заявка");

    const data: Prisma.LeadUncheckedUpdateInput = {};
    const activities: Prisma.LeadActivityCreateManyInput[] = [];
    const changes: string[] = [];
    const base = { leadId: id, authorId: actor.employeeId, via: actor.via };

    // Встреча
    let meetingAt = current.meetingAt;
    if (patch.meetingAt !== undefined && !sameTime(patch.meetingAt, current.meetingAt)) {
      meetingAt = patch.meetingAt;
      data.meetingAt = patch.meetingAt;
      data.meetingReminderAt = null;
      changes.push("meetingAt");
      activities.push({
        ...base,
        type: "MEETING_SET",
        text: patch.meetingAt ? `Встреча: ${formatSchoolDateTime(patch.meetingAt)}` : "Встреча отменена",
        payload: { meetingAt: patch.meetingAt?.toISOString() ?? null },
      });
    }

    // Статус (назначение встречи автоматически переводит «Новая/Связались» → «Встреча назначена»)
    let nextStatus: LeadStatus | undefined = patch.status;
    if (!nextStatus && patch.meetingAt && (current.status === "NEW" || current.status === "CONTACTED")) {
      nextStatus = "MEETING_SCHEDULED";
    }

    const lostReason = patch.lostReason !== undefined ? patch.lostReason : current.lostReason;
    if (nextStatus && nextStatus !== current.status) {
      if (nextStatus === "LOST" && !lostReason) {
        throw new ValidationError("Укажите причину отказа");
      }
      if (nextStatus === "MEETING_SCHEDULED" && !meetingAt) {
        throw new ValidationError("Укажите дату и время встречи");
      }
      data.status = nextStatus;
      changes.push("status");
      activities.push({
        ...base,
        type: "STATUS_CHANGED",
        text: `${LEAD_STATUS_LABELS[current.status]} → ${LEAD_STATUS_LABELS[nextStatus]}`,
        payload: { from: current.status, to: nextStatus },
      });
    }

    if (patch.lostReason !== undefined && patch.lostReason !== current.lostReason) {
      data.lostReason = patch.lostReason;
      if (!changes.includes("status")) changes.push("lostReason");
    }

    // Ответственный (если заявку берут в работу без ответственного — назначаем того, кто действует)
    let assigneeId = patch.assigneeId;
    if (
      assigneeId === undefined &&
      current.assigneeId === null &&
      actor.employeeId &&
      nextStatus &&
      nextStatus !== "SPAM" &&
      current.status === "NEW"
    ) {
      assigneeId = actor.employeeId;
    }
    if (assigneeId !== undefined && assigneeId !== current.assigneeId) {
      let assigneeName = "";
      if (assigneeId !== null) assigneeName = employeeName(await this.assertAssignable(assigneeId));
      data.assigneeId = assigneeId;
      changes.push("assignee");
      activities.push({
        ...base,
        type: "ASSIGNED",
        text: assigneeId === null ? "Ответственный снят" : `Ответственный: ${assigneeName}`,
        payload: { from: current.assigneeId, to: assigneeId },
      });
    }

    // Следующий шаг (закрытая заявка следующего шага не имеет)
    const closing = data.status !== undefined && !OPEN_LEAD_STATUSES.includes(data.status as LeadStatus);
    if (closing && (current.nextActionAt || current.nextActionNote)) {
      data.nextActionAt = null;
      data.nextActionNote = null;
    } else if (!closing) {
      const nextAt = patch.nextActionAt !== undefined ? patch.nextActionAt : current.nextActionAt;
      const nextNote = patch.nextActionNote !== undefined ? patch.nextActionNote : current.nextActionNote;
      if (!sameTime(nextAt, current.nextActionAt) || nextNote !== current.nextActionNote) {
        data.nextActionAt = nextAt;
        data.nextActionNote = nextNote;
        data.nextActionRemindedAt = null;
        changes.push("nextAction");
        activities.push({
          ...base,
          type: "NEXT_ACTION",
          text: nextAt
            ? `Следующий шаг: ${nextNote || "связаться"} — ${formatSchoolDateTime(nextAt)}`
            : "Следующий шаг снят",
          payload: { nextActionAt: nextAt?.toISOString() ?? null, note: nextNote ?? null },
        });
      }
    }

    // Прочие поля
    const edited: string[] = [];
    for (const field of ["parentName", "phone", "childName", "grade", "source", "contactMethod"] as const) {
      const value = patch[field];
      if (value !== undefined && value !== current[field]) {
        (data as Record<string, unknown>)[field] = value;
        edited.push(field);
      }
    }
    if (edited.length) {
      changes.push(...edited);
      activities.push({ ...base, type: "EDITED", text: "Данные заявки изменены", payload: { fields: edited } });
    }

    if (!changes.length) return current;

    if (!current.firstResponseAt && actor.employeeId) data.firstResponseAt = new Date();

    const [lead] = await prisma.$transaction([
      prisma.lead.update({ where: { id }, data, include: leadInclude }),
      prisma.leadActivity.createMany({ data: activities }),
    ]);

    leadEvents.emit("updated", { lead, changes, actor });
    return lead;
  }

  async addComment(id: number, text: string, actor: LeadActor) {
    const current = await prisma.lead.findUnique({ where: { id }, include: leadInclude });
    if (!current) throw new NotFoundError("Заявка");

    const [activity] = await prisma.$transaction([
      prisma.leadActivity.create({
        data: { leadId: id, type: "COMMENT", authorId: actor.employeeId, via: actor.via, text },
        include: activityInclude,
      }),
      prisma.lead.update({
        where: { id },
        data: {
          updatedAt: new Date(),
          ...(!current.firstResponseAt && actor.employeeId ? { firstResponseAt: new Date() } : {}),
        },
      }),
    ]);

    leadEvents.emit("commented", { lead: current, text, actor });
    return activity;
  }

  async remove(id: number) {
    const lead = await prisma.lead.findUnique({ where: { id }, select: { id: true, parentName: true, phone: true } });
    if (!lead) throw new NotFoundError("Заявка");
    await prisma.lead.delete({ where: { id } });
    leadEvents.emit("deleted", { leadId: id });
    return lead;
  }

  // ─────────────────────────────────────────────────────────────
  // Экспорт
  // ─────────────────────────────────────────────────────────────
  async exportCsv(query: ListLeadsQuery, currentEmployeeId?: number): Promise<string> {
    const items = await prisma.lead.findMany({
      where: this.buildWhere(query, currentEmployeeId),
      include: leadInclude,
      orderBy: { createdAt: "desc" },
      take: 10000,
    });

    const header = [
      "ID", "Дата", "Родитель", "Телефон", "Ребёнок", "Класс", "Статус", "Ответственный",
      "Встреча", "Причина отказа", "Источник", "Канал", "Квиз", "UTM source", "UTM medium", "UTM campaign", "Ответы формы",
    ];
    const rows = items.map((lead) => [
      lead.id,
      formatSchoolDateTime(lead.createdAt),
      lead.parentName,
      formatPhone(lead.phone),
      lead.childName ?? "",
      lead.grade ?? "",
      LEAD_STATUS_LABELS[lead.status],
      employeeName(lead.assignee),
      lead.meetingAt ? formatSchoolDateTime(lead.meetingAt) : "",
      lead.lostReason ?? "",
      leadSourceLabel(lead.source),
      LEAD_CHANNEL_LABELS[lead.channel],
      lead.quizScore !== null && lead.quizMax ? `${lead.quizScore}/${lead.quizMax}` : "",
      lead.utmSource ?? "",
      lead.utmMedium ?? "",
      lead.utmCampaign ?? "",
      lead.formAnswers ?? "",
    ]);

    // BOM + «;» — чтобы Excel с русской локалью открыл файл корректно
    return "﻿" + [header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n");
  }

  // ─────────────────────────────────────────────────────────────
  // Вспомогательное
  // ─────────────────────────────────────────────────────────────
  private findByPhone(phone: string) {
    return prisma.lead.findMany({
      where: { phone },
      select: { id: true, createdAt: true, status: true },
      orderBy: { createdAt: "desc" },
      take: 5,
    });
  }

  private async assertAssignable(employeeId: number) {
    const user = await prisma.user.findFirst({
      where: { employeeId, deletedAt: null, role: { in: LEAD_ROLES } },
      select: { employee: { select: { id: true, firstName: true, lastName: true } } },
    });
    if (!user?.employee) throw new ValidationError("Этому сотруднику нельзя назначить заявку");
    return user.employee;
  }

  private buildWhere(query: ListLeadsQuery, currentEmployeeId?: number): Prisma.LeadWhereInput {
    const where: Prisma.LeadWhereInput = {};
    if (query.status?.length) where.status = { in: query.status };
    if (query.grade) where.grade = query.grade;
    if (query.source) where.source = query.source;
    if (query.assignee === "me") where.assigneeId = currentEmployeeId ?? -1;
    else if (query.assignee === "none") where.assigneeId = null;
    else if (typeof query.assignee === "number") where.assigneeId = query.assignee;
    if (query.overdue) {
      where.nextActionAt = { lt: new Date() };
      where.status = { in: OPEN_LEAD_STATUSES };
    }
    if (query.from || query.to) {
      where.createdAt = { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) };
    }
    if (query.q) {
      const digits = query.q.replace(/\D/g, "");
      where.OR = [
        { parentName: { contains: query.q, mode: "insensitive" } },
        { childName: { contains: query.q, mode: "insensitive" } },
        ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
        ...(/^\d+$/.test(query.q) ? [{ id: Number(query.q) }] : []),
      ];
    }
    return where;
  }
}

type GradeInfo = Pick<LeadView, "grade" | "formAnswers">;

/** Класс заявки: точный или диапазон из ответа формы («1–4 класс» → [1, 4]) */
function gradeRange({ grade, formAnswers }: GradeInfo): [number, number] | null {
  if (grade) return [grade, grade];
  const answer = formAnswers?.split(" · ").find((part) => part.startsWith(`${CLASS_ANSWER_LABEL}: `));
  const numbers = (answer?.match(/\d+/g) ?? []).map(Number);
  return numbers.length ? [Math.min(...numbers), Math.max(...numbers)] : null;
}

/** Классы не противоречат друг другу (или один из них неизвестен) */
function sameGrade(a: GradeInfo, b: GradeInfo): boolean {
  const left = gradeRange(a);
  const right = gradeRange(b);
  return !left || !right || (left[0] <= right[1] && right[0] <= left[1]);
}

function sameTime(a: Date | null | undefined, b: Date | null | undefined) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.getTime() === b.getTime();
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  // Защита от CSV-инъекций формул в Excel
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const LeadService = new LeadServiceClass();
