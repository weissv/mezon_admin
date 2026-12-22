// src/services/ApplicantService.ts
// Бизнес-логика раздела «Соискатели»: вакансии, карточки, встречи, файлы.
// Все чтения и изменения проходят через Viewer: закрытые вакансии видят только директор и разработчик.
import { Prisma, type ActivityVia, type ApplicantStage } from "@prisma/client";
import { prisma } from "../prisma";
import { FULL_ACCESS_ROLES } from "../constants";
import { AuthorizationError, ConflictError, NotFoundError, ValidationError } from "../utils/errors";
import { normalizePhone } from "../utils/phone";
import {
  formatSchoolDateTime,
  formatSchoolTime,
  schoolDayKey,
  schoolDayOfWeek,
  startOfSchoolDay,
} from "../utils/time";
import { applicantEvents } from "./applicantEvents";
import { OrderService } from "./OrderService";
import { LEAD_ROLES, LeadService, employeeName } from "./LeadService";
import {
  APPLICANT_SOURCES,
  APPLICANT_STAGE_LABELS,
  DECLINE_REASONS,
  MEETING_CRITERIA,
  MEETING_KIND_LABELS,
  MEETING_OUTCOME_LABELS,
  OPEN_STAGES,
  REJECT_REASONS,
  VERDICT_LABELS,
  awaitsResult,
  overlapsLesson,
  planQuickResult,
  planStageChange,
  stageAfterScheduling,
  trialPending,
  type QuickResult,
} from "./applicantRules";
import { summarizeApplicants } from "./applicantAnalytics";
import type {
  AnalyticsQuery,
  AvailabilityQuery,
  CalendarQuery,
  CreateApplicantInput,
  CreateMeetingInput,
  CreateNoteInput,
  CreateVacancyInput,
  HireInput,
  ListApplicantsQuery,
  MeetingResultInput,
  UpdateApplicantInput,
  UpdateMeetingInput,
  UpdateNoteInput,
  UpdateVacancyInput,
} from "../schemas/applicant.schema";

/** Те же роли, что и у заявок: директор, завуч, администратор (и разработчик) */
export const APPLICANT_ROLES = LEAD_ROLES;

export interface Viewer {
  userId: number;
  employeeId: number | null;
  seesPrivate: boolean;
  /** Откуда действуют: из ERP или из бота */
  via: ActivityVia;
}

export const viewerOf = (user: { id: number; role: string; employeeId: number | null }, via: ActivityVia = "WEB"): Viewer => ({
  via,
  userId: user.id,
  employeeId: user.employeeId ?? null,
  seesPrivate: (FULL_ACCESS_ROLES as readonly string[]).includes(user.role),
});

const person = { select: { id: true, firstName: true, lastName: true } } as const;

const vacancyBrief = {
  select: { id: true, title: true, category: true, trialFormat: true, status: true, isPrivate: true },
} as const;

const meetingInclude = { interviewers: person } satisfies Prisma.ApplicantMeetingInclude;

const listInclude = {
  vacancy: vacancyBrief,
  responsible: person,
  meetings: {
    select: { id: true, kind: true, startsAt: true, durationMin: true, outcome: true, verdict: true, confirmed: true },
    orderBy: { startsAt: "asc" },
  },
} satisfies Prisma.ApplicantInclude;

const fileMeta = { select: { id: true, name: true, mimeType: true, size: true, createdAt: true } } as const;

const withUser = { select: { id: true, firstName: true, lastName: true, user: { select: { id: true } } } } as const;
export const meetingCardInclude = {
  interviewers: withUser,
  applicant: {
    select: { id: true, fullName: true, phone: true, stage: true, closeReason: true, trialSkipReason: true, vacancy: vacancyBrief, responsible: withUser },
  },
} satisfies Prisma.ApplicantMeetingInclude;
export type MeetingCard = Prisma.ApplicantMeetingGetPayload<{ include: typeof meetingCardInclude }>;

export const visibleTo = (viewer: Pick<Viewer, "seesPrivate">): Prisma.ApplicantWhereInput =>
  viewer.seesPrivate ? {} : { OR: [{ vacancyId: null }, { vacancy: { isPrivate: false } }] };

const MINUTE = 60_000;
export const MAX_APPLICANT_FILES = 10;

class ApplicantServiceClass {
  // ───────────────────────── Справочники ─────────────────────────
  async meta() {
    const [responsibles, employees] = await Promise.all([
      LeadService.listAssignees(),
      prisma.employee.findMany({
        where: { status: "ACTIVE", fireDate: null },
        select: { id: true, firstName: true, lastName: true, position: true },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      }),
    ]);
    return {
      sources: APPLICANT_SOURCES,
      criteria: MEETING_CRITERIA,
      rejectReasons: REJECT_REASONS,
      declineReasons: DECLINE_REASONS,
      responsibles,
      interviewers: employees.map((e) => ({
        id: e.id,
        name: [e.lastName.trim(), e.firstName.trim()].filter(Boolean).join(" "),
        position: e.position,
      })),
    };
  }

  // ───────────────────────── Вакансии ─────────────────────────
  async listVacancies(viewer: Viewer) {
    const vacancies = await prisma.vacancy.findMany({
      where: viewer.seesPrivate ? {} : { isPrivate: false },
      include: { responsible: person },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    });
    const groups = await prisma.applicant.groupBy({
      by: ["vacancyId", "stage"],
      where: { vacancyId: { in: vacancies.map((v) => v.id) } },
      _count: { _all: true },
    });
    return vacancies.map((vacancy) => {
      const own = groups.filter((g) => g.vacancyId === vacancy.id);
      const sum = (stages: ApplicantStage[]) =>
        own.filter((g) => stages.includes(g.stage)).reduce((total, g) => total + g._count._all, 0);
      return {
        ...vacancy,
        counts: {
          total: own.reduce((total, g) => total + g._count._all, 0),
          open: sum(OPEN_STAGES),
          hired: sum(["HIRED"]),
          reserve: sum(["RESERVE"]),
        },
      };
    });
  }

  async createVacancy(input: CreateVacancyInput, viewer: Viewer) {
    if (input.isPrivate && !viewer.seesPrivate) throw new AuthorizationError("Закрытую вакансию может создать только директор");
    if (input.responsibleId) await this.assertResponsible(input.responsibleId);
    return prisma.vacancy.create({
      data: { ...input, isPublic: input.isPublic && !input.isPrivate, responsibleId: input.responsibleId ?? viewer.employeeId },
      include: { responsible: person },
    });
  }

  async updateVacancy(id: number, input: UpdateVacancyInput, viewer: Viewer) {
    const current = await this.visibleVacancy(id, viewer);
    if (input.isPrivate !== undefined && input.isPrivate !== current.isPrivate && !viewer.seesPrivate) {
      throw new AuthorizationError("Закрывать и открывать вакансию для других может только директор");
    }
    if (input.responsibleId) await this.assertResponsible(input.responsibleId);
    return prisma.vacancy.update({
      where: { id },
      data: {
        ...input,
        // Закрытая вакансия никогда не попадает на сайт
        ...((input.isPrivate ?? current.isPrivate) ? { isPublic: false } : {}),
        ...(input.status && input.status !== current.status
          ? { closedAt: input.status === "CLOSED" ? new Date() : null }
          : {}),
      },
      include: { responsible: person },
    });
  }

  async removeVacancy(id: number, viewer: Viewer) {
    await this.visibleVacancy(id, viewer);
    const count = await prisma.applicant.count({ where: { vacancyId: id } });
    if (count) throw new ConflictError("По вакансии уже есть соискатели. Её можно закрыть, но не удалить");
    await prisma.vacancy.delete({ where: { id } });
  }

  // ───────────────────────── Список и сводка ─────────────────────────
  async list(query: ListApplicantsQuery, viewer: Viewer) {
    const and: Prisma.ApplicantWhereInput[] = [visibleTo(viewer)];
    if (query.stage?.length) and.push({ stage: { in: query.stage } });
    if (query.vacancyId) and.push({ vacancyId: query.vacancyId });
    if (query.responsible === "me") and.push({ responsibleId: viewer.employeeId ?? -1 });
    else if (query.responsible === "none") and.push({ responsibleId: null });
    else if (query.responsible) and.push({ responsibleId: query.responsible });
    if (query.awaitingResult) and.push({ id: { in: await this.awaitingApplicantIds(viewer) } });
    if (query.q) {
      const digits = query.q.replace(/\D/g, "");
      and.push({
        OR: [
          { fullName: { contains: query.q, mode: "insensitive" } },
          ...(digits.length >= 3 ? [{ phone: { contains: digits } }, { phoneExtra: { contains: digits } }] : []),
        ],
      });
    }
    const where = { AND: and };
    const [items, total] = await Promise.all([
      prisma.applicant.findMany({
        where,
        include: listInclude,
        orderBy: { updatedAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.applicant.count({ where }),
    ]);
    return {
      items: items.map((item) => ({ ...item, trialPending: trialPending(item) })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async stats(viewer: Viewer) {
    const now = new Date();
    const applicant = visibleTo(viewer);
    const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
    const [byStage, today, awaiting, recent, openVacancies] = await Promise.all([
      prisma.applicant.groupBy({ by: ["stage"], where: applicant, _count: { _all: true } }),
      prisma.applicantMeeting.count({
        where: {
          applicant,
          startsAt: { gte: startOfSchoolDay(now), lt: startOfSchoolDay(now, 1) },
          outcome: { in: ["PLANNED", "ATTENDED", "NO_SHOW"] },
        },
      }),
      this.awaitingApplicantIds(viewer),
      prisma.applicantMeeting.groupBy({
        by: ["outcome"],
        where: { applicant, startsAt: { gte: monthAgo, lt: now }, outcome: { in: ["ATTENDED", "NO_SHOW", "CANCELLED"] } },
        _count: { _all: true },
      }),
      prisma.vacancy.count({ where: { status: "OPEN", ...(viewer.seesPrivate ? {} : { isPrivate: false }) } }),
    ]);
    const counts = Object.fromEntries(
      Object.keys(APPLICANT_STAGE_LABELS).map((stage) => [stage, byStage.find((r) => r.stage === stage)?._count._all ?? 0])
    ) as Record<ApplicantStage, number>;
    const outcome = (key: string) => recent.find((r) => r.outcome === key)?._count._all ?? 0;
    return {
      counts,
      total: Object.values(counts).reduce((a, b) => a + b, 0),
      open: OPEN_STAGES.reduce((sum, stage) => sum + counts[stage], 0),
      meetingsToday: today,
      awaitingResult: awaiting.length,
      openVacancies,
      last30Days: {
        meetings: outcome("ATTENDED") + outcome("NO_SHOW") + outcome("CANCELLED"),
        missed: outcome("NO_SHOW") + outcome("CANCELLED"),
      },
    };
  }

  async awaitingCount(viewer: Viewer) {
    return (await this.awaitingApplicantIds(viewer)).length;
  }

  /** Счётчик в меню: встречи без итога и новые люди, с которыми ещё не связались */
  async attention(viewer: Viewer) {
    const [awaiting, incoming] = await Promise.all([this.awaitingCount(viewer), this.newCount(viewer)]);
    return { count: awaiting + incoming, awaiting, incoming };
  }

  newCount(viewer: Viewer) {
    return prisma.applicant.count({ where: { ...visibleTo(viewer), stage: "NEW", meetings: { none: {} } } });
  }

  /** Люди без встреч: отклики с сайта и те, кого внесли, но ещё не позвали. В журнале их иначе не видно */
  async incoming(viewer: Viewer) {
    const people = await prisma.applicant.findMany({
      where: { AND: [visibleTo(viewer), { stage: { in: ["NEW", "CONTACTED"] }, meetings: { none: {} } }] },
      select: {
        id: true, fullName: true, phone: true, phoneExtra: true, stage: true, closeReason: true, doNotInvite: true, employeeId: true,
        vacancyId: true, vacancy: vacancyBrief, source: true, createdAt: true,
        activities: { where: { type: "COMMENT" }, select: { text: true }, orderBy: { id: "desc" }, take: 3 },
        files: { ...fileMeta, orderBy: { id: "desc" } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const phones = people.flatMap((x) => (x.phone ? [x.phone] : []));
    const past = phones.length
      ? await prisma.applicant.findMany({
          where: { AND: [visibleTo(viewer), { phone: { in: phones }, id: { notIn: people.map((x) => x.id) } }] },
          select: { id: true, fullName: true, phone: true, stage: true, closeReason: true, doNotInvite: true },
          orderBy: { createdAt: "desc" },
        })
      : [];
    return people.map(({ activities, ...x }) => ({
      ...x,
      note: activities.map((a) => a.text).reverse().filter(Boolean).join("\n") || null,
      previous: past.find((p) => p.phone === x.phone) ?? null,
    }));
  }

  async analytics(query: AnalyticsQuery, viewer: Viewer) {
    const applicants = await prisma.applicant.findMany({
      where: { AND: [visibleTo(viewer), query.vacancyId ? { vacancyId: query.vacancyId } : {}] },
      select: {
        createdAt: true, stage: true, source: true, closeReason: true,
        vacancy: { select: { id: true, title: true } },
        meetings: { select: { kind: true, outcome: true, startsAt: true, confirmed: true } },
      },
    });
    const now = new Date();
    return summarizeApplicants(applicants, query.days ? startOfSchoolDay(now, 1 - query.days) : null, now);
  }

  /** Соискатели, у которых встреча прошла, а итог не внесён */
  private async awaitingApplicantIds(viewer: Viewer): Promise<number[]> {
    const now = new Date();
    const meetings = await prisma.applicantMeeting.findMany({
      where: { applicant: visibleTo(viewer), outcome: "PLANNED", startsAt: { lt: now } },
      select: { applicantId: true, outcome: true, startsAt: true, durationMin: true },
    });
    return [...new Set(meetings.filter((m) => awaitsResult(m, now)).map((m) => m.applicantId))];
  }

  // ───────────────────────── Карточка ─────────────────────────
  async get(id: number, viewer: Viewer) {
    const applicant = await prisma.applicant.findFirst({
      where: { AND: [{ id }, visibleTo(viewer)] },
      include: {
        vacancy: vacancyBrief,
        responsible: person,
        meetings: { include: meetingInclude, orderBy: { startsAt: "desc" } },
        employee: person,
        files: { ...fileMeta, orderBy: { createdAt: "desc" } },
        activities: { include: { author: person }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      },
    });
    if (!applicant) throw new NotFoundError("Соискатель");
    const phones = [applicant.phone, applicant.phoneExtra].filter((p): p is string => Boolean(p));
    return {
      ...applicant,
      trialPending: trialPending(applicant),
      related: await this.byPhones(phones, viewer, id),
    };
  }

  /** Прошлые обращения с этим номером: показываем ещё до сохранения новой карточки */
  async lookup(rawPhone: string, viewer: Viewer, excludeId?: number) {
    const phone = normalizePhone(rawPhone);
    return phone ? this.byPhones([phone], viewer, excludeId) : [];
  }

  private async byPhones(phones: string[], viewer: Viewer, excludeId?: number) {
    if (!phones.length) return [];
    return prisma.applicant.findMany({
      where: {
        AND: [
          visibleTo(viewer),
          { OR: [{ phone: { in: phones } }, { phoneExtra: { in: phones } }] },
          ...(excludeId ? [{ id: { not: excludeId } }] : []),
        ],
      },
      select: {
        id: true, fullName: true, stage: true, closeReason: true, createdAt: true,
        doNotInvite: true, doNotInviteReason: true, vacancy: { select: { title: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
  }

  async create(input: CreateApplicantInput, viewer: Viewer) {
    if (input.vacancyId) await this.visibleVacancy(input.vacancyId, viewer);
    if (input.responsibleId) await this.assertResponsible(input.responsibleId);
    const base = { authorId: viewer.employeeId, via: viewer.via };
    const { meeting } = input;
    const { interviewerIds = [], ...meetingFields } = meeting ?? {};
    if (meeting) await this.assertEmployees(meeting.interviewerIds);
    const stage = meeting ? stageAfterScheduling("NEW", meeting.kind) : "NEW";
    const created = await prisma.$transaction(async (tx) => {
      if (input.fromNoteId) {
        const { count } = await tx.applicantAgendaNote.deleteMany({ where: { id: input.fromNoteId } });
        if (!count) throw new ConflictError("Эту строку уже изменили. Обновите журнал");
      }
      return tx.applicant.create({
        data: {
          fullName: input.fullName,
          phone: input.phone ?? null,
          phoneExtra: input.phoneExtra ?? null,
          vacancyId: input.vacancyId ?? null,
          source: input.source,
          stage,
          responsibleId: input.responsibleId ?? null,
          ...(meeting
            ? {
                meetings: {
                  create: {
                    ...(meetingFields as Omit<CreateMeetingInput, "interviewerIds">),
                    interviewers: { connect: interviewerIds.map((id) => ({ id })) },
                  },
                },
              }
            : {}),
          activities: {
            create: [
              { ...base, type: "CREATED", text: `Карточка создана · ${input.source}` },
              ...(input.comment ? [{ ...base, type: "COMMENT" as const, text: input.comment }] : []),
              ...(meeting
                ? [{ ...base, type: "MEETING_SET" as const, text: `${MEETING_KIND_LABELS[meeting.kind]}: ${formatSchoolDateTime(meeting.startsAt)}` }]
                : []),
            ],
          },
        },
        include: listInclude,
      });
    });
    if (interviewerIds.length) await this.announce("assigned", created.meetings[0].id, interviewerIds, viewer);
    return created;
  }

  async update(id: number, patch: Partial<UpdateApplicantInput>, viewer: Viewer) {
    const current = await this.visibleApplicant(id, viewer);
    const data: Prisma.ApplicantUncheckedUpdateInput = {};
    const activities: Prisma.ApplicantActivityCreateManyInput[] = [];
    const base = { applicantId: id, authorId: viewer.employeeId, via: viewer.via };

    let vacancy = current.vacancy;
    if (patch.vacancyId !== undefined && patch.vacancyId !== current.vacancyId) {
      vacancy = patch.vacancyId ? await this.visibleVacancy(patch.vacancyId, viewer) : null;
      data.vacancyId = patch.vacancyId;
      activities.push({ ...base, type: "EDITED", text: `Вакансия: ${current.vacancy?.title ?? "не указана"} → ${vacancy?.title ?? "не указана"}` });
      // Причина «без пробного» относилась к прежней вакансии
      if (current.trialSkipReason && patch.trialSkipReason === undefined) data.trialSkipReason = null;
    }

    if (patch.responsibleId !== undefined && patch.responsibleId !== current.responsibleId) {
      const name = patch.responsibleId ? await this.assertResponsible(patch.responsibleId) : null;
      data.responsibleId = patch.responsibleId;
      activities.push({ ...base, type: "EDITED", text: name ? `Ответственный: ${name}` : "Ответственный снят" });
    }

    if (patch.stage !== undefined || patch.closeReason !== undefined || patch.trialSkipReason !== undefined) {
      const subject = { ...current, vacancy, trialSkipReason: (data.trialSkipReason as string | null | undefined) === null ? null : current.trialSkipReason };
      this.applyStage(subject, { stage: patch.stage ?? current.stage, closeReason: patch.closeReason, trialSkipReason: patch.trialSkipReason }, data, activities, base);
    }

    if (patch.doNotInvite !== undefined && patch.doNotInvite !== current.doNotInvite) {
      if (patch.doNotInvite && !patch.doNotInviteReason) {
        throw new ValidationError("Укажите, почему больше не приглашать", { doNotInviteReason: ["Укажите причину"] });
      }
      data.doNotInvite = patch.doNotInvite;
      data.doNotInviteReason = patch.doNotInvite ? patch.doNotInviteReason : null;
      activities.push({
        ...base,
        type: "FLAG",
        text: patch.doNotInvite ? `Отметка «не приглашать»: ${patch.doNotInviteReason}` : "Отметка «не приглашать» снята",
      });
    }

    const edited: string[] = [];
    for (const field of ["fullName", "phone", "phoneExtra", "source"] as const) {
      const value = patch[field];
      if (value !== undefined && value !== current[field]) {
        (data as Record<string, unknown>)[field] = value;
        edited.push(field);
      }
    }
    if (edited.length) activities.push({ ...base, type: "EDITED", text: "Данные изменены", payload: { fields: edited } });

    if (Object.keys(data).length) {
      await prisma.$transaction([
        prisma.applicant.update({ where: { id }, data }),
        prisma.applicantActivity.createMany({ data: activities }),
      ]);
    }
    return this.get(id, viewer);
  }

  async addComment(id: number, text: string, viewer: Viewer) {
    await this.visibleApplicant(id, viewer);
    const [activity] = await prisma.$transaction([
      prisma.applicantActivity.create({
        data: { applicantId: id, type: "COMMENT", authorId: viewer.employeeId, text },
        include: { author: person },
      }),
      prisma.applicant.update({ where: { id }, data: { updatedAt: new Date() } }),
    ]);
    return activity;
  }

  async remove(id: number, viewer: Viewer) {
    await this.visibleApplicant(id, viewer);
    await prisma.applicant.delete({ where: { id } });
  }

  // ───────────────────────── Встречи ─────────────────────────
  async createMeeting(applicantId: number, input: CreateMeetingInput, viewer: Viewer) {
    const applicant = await this.visibleApplicant(applicantId, viewer);
    if (applicant.doNotInvite) {
      throw new ConflictError("У соискателя стоит отметка «не приглашать». Сначала снимите её в карточке");
    }
    await this.assertEmployees(input.interviewerIds);
    const { interviewerIds, ...fields } = input;
    const stage = stageAfterScheduling(applicant.stage, input.kind);
    const base = { authorId: viewer.employeeId, via: viewer.via };

    const [meeting] = await prisma.$transaction([
      prisma.applicantMeeting.create({
        data: { ...fields, applicantId, interviewers: { connect: interviewerIds.map((id) => ({ id })) } },
        include: meetingInclude,
      }),
      prisma.applicant.update({
        where: { id: applicantId },
        data: {
          updatedAt: new Date(),
          ...(stage !== applicant.stage ? { stage, closeReason: null } : {}),
          activities: {
            create: [
              { ...base, type: "MEETING_SET", text: `${MEETING_KIND_LABELS[input.kind]}: ${formatSchoolDateTime(input.startsAt)}` },
              ...(stage !== applicant.stage ? [{ ...base, ...stageActivity(applicant.stage, stage) }] : []),
            ],
          },
        },
      }),
    ]);
    await this.announce("assigned", meeting.id, interviewerIds, viewer);
    return meeting;
  }

  async updateMeeting(id: number, input: UpdateMeetingInput, viewer: Viewer) {
    const current = await this.visibleMeeting(id, viewer);
    const { interviewerIds, ...fields } = input;
    if (interviewerIds) await this.assertEmployees(interviewerIds);
    const moved = input.startsAt && input.startsAt.getTime() !== current.startsAt.getTime();
    // Опечатку во времени можно поправить и после итога, а другой день — это уже новая встреча
    const otherDay = moved && startOfSchoolDay(input.startsAt!).getTime() !== startOfSchoolDay(current.startsAt).getTime();
    if (current.outcome !== "PLANNED" && (otherDay || (input.kind && input.kind !== current.kind))) {
      throw new ConflictError("По встрече уже есть итог. Для нового времени назначьте новую встречу");
    }
    const [meeting] = await prisma.$transaction([
      prisma.applicantMeeting.update({
        where: { id },
        // Новое время — новое напоминание
        data: { ...fields, ...(moved ? { reminderAt: null, resultAskedAt: null } : {}), ...(interviewerIds ? { interviewers: { set: interviewerIds.map((x) => ({ id: x })) } } : {}) },
        include: meetingInclude,
      }),
      prisma.applicant.update({
        where: { id: current.applicantId },
        data: {
          updatedAt: new Date(),
          ...(moved
            ? {
                activities: {
                  create: {
                    type: "MEETING_SET",
                    authorId: viewer.employeeId,
                    text: `${MEETING_KIND_LABELS[input.kind ?? current.kind]}: время изменено, ${formatSchoolDateTime(input.startsAt!)}`,
                  },
                },
              }
            : {}),
        },
      }),
    ]);
    applicantEvents.emit("meetingChanged", { meetingId: id });
    const known = new Set(current.interviewers.map((x) => x.id));
    await this.announce("assigned", id, (interviewerIds ?? []).filter((x) => !known.has(x)), viewer);
    if (moved) await this.announce("moved", id, meeting.interviewers.map((x) => x.id).filter((x) => known.has(x)), viewer);
    return meeting;
  }

  /** Итог встречи и следующий шаг сохраняются вместе: либо всё, либо ничего */
  async setResult(id: number, input: MeetingResultInput, viewer: Viewer) {
    const meeting = await this.visibleMeeting(id, viewer);
    const applicant = await this.visibleApplicant(meeting.applicantId, viewer);
    const now = new Date();
    const happened = input.outcome === "ATTENDED" || input.outcome === "NO_SHOW";
    if (happened && meeting.startsAt > now) {
      throw new ValidationError("Встреча ещё не началась: итог можно внести после её начала");
    }
    if (input.newStartsAt && meeting.outcome === "RESCHEDULED") {
      throw new ConflictError("Эту встречу уже перенесли");
    }

    const attended = input.outcome === "ATTENDED";
    const base = { applicantId: applicant.id, authorId: viewer.employeeId, via: viewer.via };
    const details = [
      attended && input.verdict ? VERDICT_LABELS[input.verdict].toLowerCase() : null,
      input.newStartsAt ? `новое время ${formatSchoolDateTime(input.newStartsAt)}` : null,
    ].filter(Boolean);
    const activities: Prisma.ApplicantActivityCreateManyInput[] = [
      {
        ...base,
        type: "MEETING_RESULT",
        text: `${MEETING_KIND_LABELS[meeting.kind]} ${formatSchoolDateTime(meeting.startsAt)}: ${MEETING_OUTCOME_LABELS[input.outcome].toLowerCase()}${details.length ? ` · ${details.join(" · ")}` : ""}`,
      },
    ];

    const data: Prisma.ApplicantUncheckedUpdateInput = { updatedAt: now };
    if (input.nextStage || input.trialSkipReason !== undefined) {
      // Для правила о пробном этапе встреча уже считается с новым итогом
      const meetings = applicant.meetings.map((m) => (m.id === id ? { ...m, outcome: input.outcome } : m));
      this.applyStage(
        { ...applicant, meetings },
        { stage: input.nextStage ?? applicant.stage, closeReason: input.closeReason, trialSkipReason: input.trialSkipReason },
        data,
        activities,
        base
      );
    }

    let movedTo: number | null = null;
    await prisma.$transaction(async (tx) => {
      await tx.applicantMeeting.update({
        where: { id },
        data: {
          outcome: input.outcome,
          verdict: attended ? input.verdict : null,
          scores: attended && input.scores && Object.keys(input.scores).length ? input.scores : Prisma.DbNull,
          ...(input.summary !== undefined ? { summary: input.summary } : {}),
          resultAt: now,
        },
      });
      if (input.newStartsAt) {
        const next = await tx.applicantMeeting.create({
          data: {
            applicantId: meeting.applicantId,
            kind: meeting.kind,
            startsAt: input.newStartsAt,
            durationMin: meeting.durationMin,
            place: meeting.place,
            topic: meeting.topic,
            interviewers: { connect: meeting.interviewers.map((x) => ({ id: x.id })) },
          },
        });
        movedTo = next.id;
      }
      await tx.applicant.update({ where: { id: applicant.id }, data });
      await tx.applicantActivity.createMany({ data: activities });
    });
    applicantEvents.emit("meetingChanged", { meetingId: id });
    const team = meeting.interviewers.map((x) => x.id);
    if (movedTo) await this.announce("moved", movedTo, team, viewer);
    else if (!happened) await this.announce("cancelled", id, team, viewer);
    return this.get(applicant.id, viewer);
  }

  /** Итог одним выбором в журнале: этап человека подстраивается сам */
  async setQuickResult(id: number, result: QuickResult | null, viewer: Viewer) {
    const meeting = await this.visibleMeeting(id, viewer);
    if (meeting.outcome === "RESCHEDULED") throw new ConflictError("Встречу перенесли. Итог ставьте в новой строке");
    const applicant = await this.visibleApplicant(meeting.applicantId, viewer);
    const now = new Date();
    const plan = planQuickResult(applicant, id, result, now);
    const base = { applicantId: applicant.id, authorId: viewer.employeeId, via: viewer.via };
    const label = result === null ? "итог убран" : [MEETING_OUTCOME_LABELS[plan.outcome], plan.verdict && VERDICT_LABELS[plan.verdict]].filter(Boolean).join(" · ").toLowerCase();
    const activities: Prisma.ApplicantActivityCreateManyInput[] = [
      { ...base, type: "MEETING_RESULT", text: `${MEETING_KIND_LABELS[meeting.kind]} ${formatSchoolDateTime(meeting.startsAt)}: ${label}` },
    ];
    const data: Prisma.ApplicantUncheckedUpdateInput = { updatedAt: now };
    if (plan.change) {
      const meetings = applicant.meetings.map((m) => (m.id === id ? { ...m, outcome: plan.outcome } : m));
      this.applyStage({ ...applicant, meetings }, plan.change, data, activities, base);
    }
    await prisma.$transaction([
      prisma.applicantMeeting.update({
        where: { id },
        data: {
          outcome: plan.outcome,
          verdict: plan.verdict,
          resultAt: result === null ? null : now,
          ...(plan.outcome === "ATTENDED" ? {} : { scores: Prisma.DbNull }),
        },
      }),
      prisma.applicant.update({ where: { id: applicant.id }, data }),
      prisma.applicantActivity.createMany({ data: activities }),
    ]);
    applicantEvents.emit("meetingChanged", { meetingId: id });
    if (plan.outcome === "CANCELLED") await this.announce("cancelled", id, meeting.interviewers.map((x) => x.id), viewer);
  }

  /** Сообщаем собеседующим о будущей встрече, если решил не сам собеседующий. Сбой уведомления не мешает работе */
  private async announce(kind: "assigned" | "moved" | "cancelled", meetingId: number, employeeIds: number[], viewer: Viewer) {
    const others = employeeIds.filter((id) => id !== viewer.employeeId);
    if (!others.length) return;
    const meeting = await this.meetingCard(meetingId).catch(() => null);
    if (meeting && meeting.startsAt > new Date()) applicantEvents.emit("interviewerNotice", { kind, meeting, employeeIds: others });
  }

  /** Встреча со всем, что нужно боту */
  async meetingCard(id: number, viewer?: Viewer) {
    const meeting = await prisma.applicantMeeting.findFirst({ where: { id, ...(viewer ? { applicant: visibleTo(viewer) } : {}) }, include: meetingCardInclude });
    if (!meeting) throw new ValidationError("Встреча не найдена");
    return meeting;
  }

  async addMeetingNote(id: number, text: string, viewer: Viewer) {
    const meeting = await this.visibleMeeting(id, viewer);
    const summary = [meeting.summary, text.trim()].filter(Boolean).join("\n").slice(0, 2000);
    await this.updateMeeting(id, { summary }, viewer);
  }

  // ───────────────────────── Приём на работу ─────────────────────────
  /** Сотрудник, этап «Принят» и черновик приказа — одной записью: либо всё, либо ничего */
  async hire(id: number, input: HireInput, viewer: Viewer) {
    const applicant = await this.visibleApplicant(id, viewer);
    if (applicant.employeeId) throw new ConflictError("Сотрудник по этой карточке уже заведён");

    if (input.existingEmployeeId) {
      if (!(await prisma.employee.count({ where: { id: input.existingEmployeeId } }))) throw new NotFoundError("Сотрудник");
    } else if (!input.allowNamesake) {
      const namesake = await prisma.employee.findFirst({
        where: {
          lastName: { equals: input.lastName, mode: "insensitive" },
          firstName: { equals: input.firstName, mode: "insensitive" },
        },
        select: { id: true, position: true, fireDate: true, status: true },
      });
      if (namesake) {
        const gone = namesake.fireDate || namesake.status !== "ACTIVE";
        throw new ConflictError(`Такой сотрудник уже есть: ${namesake.position}${gone ? " (не работает)" : ""}`, { employeeId: namesake.id });
      }
    }

    const base = { applicantId: id, authorId: viewer.employeeId, via: viewer.via };
    const activities: Prisma.ApplicantActivityCreateManyInput[] = [];
    const data: Prisma.ApplicantUncheckedUpdateInput = {};
    this.applyStage(applicant, { stage: "HIRED", trialSkipReason: input.trialSkipReason }, data, activities, base);

    const hireDate = new Date(`${input.hireDate}T00:00:00.000Z`);
    const today = new Date(schoolDate(new Date()));
    const number = input.createOrder ? (await OrderService.getNextNumber("HIRE", today.getUTCFullYear())).number : null;

    const orderId = await prisma.$transaction(async (tx) => {
      const names = { lastName: input.lastName, firstName: input.firstName, middleName: input.middleName ?? null };
      const employee = input.existingEmployeeId
        ? await tx.employee.findUniqueOrThrow({ where: { id: input.existingEmployeeId } })
        : await tx.employee.create({ data: { ...names, position: input.position, rate: input.rate, hireDate } });
      // Условие employeeId: null защищает от двойного нажатия
      const { count } = await tx.applicant.updateMany({ where: { id, employeeId: null }, data: { ...data, employeeId: employee.id } });
      if (!count) throw new ConflictError("Сотрудник по этой карточке уже заведён");

      const order = number
        ? await tx.schoolOrder.create({
            data: {
              number,
              title: `Приказ о приёме на работу: ${input.lastName} ${input.firstName}`,
              type: "HIRE",
              status: "DRAFT",
              orderDate: today,
              effectiveDate: hireDate,
              content: hireOrderText(input),
              basis: "Личное заявление",
              employeeId: employee.id,
              createdById: viewer.employeeId,
            },
          })
        : null;
      if (order) {
        await tx.actionLog.create({
          data: { userId: viewer.userId, action: "ORDER_CREATED", details: { orderId: order.id, number: order.number, type: "HIRE", status: "DRAFT", employeeId: employee.id } },
        });
      }
      await tx.applicantActivity.createMany({
        data: [
          ...activities,
          {
            ...base,
            type: "EDITED",
            text: `${input.existingEmployeeId ? "Связан с сотрудником" : "Заведён сотрудник"}: ${input.position}${order ? ` · черновик приказа № ${order.number}` : ""}`,
          },
        ],
      });
      return order?.id ?? null;
    });

    const vacancy = applicant.vacancyId
      ? await prisma.vacancy.findUnique({ where: { id: applicant.vacancyId }, select: { id: true, title: true, headcount: true, status: true } })
      : null;
    const hired = vacancy ? await prisma.applicant.count({ where: { vacancyId: vacancy.id, stage: "HIRED" } }) : 0;
    return {
      applicant: await this.get(id, viewer),
      order: orderId ? { id: orderId, number } : null,
      /** Мест больше нет — интерфейс предложит закрыть вакансию */
      filledVacancy: vacancy && vacancy.status === "OPEN" && hired >= vacancy.headcount ? { id: vacancy.id, title: vacancy.title } : null,
    };
  }

  // ───────────────────────── Свои дела в журнале ─────────────────────────
  createNote(input: CreateNoteInput, viewer: Viewer) {
    return prisma.applicantAgendaNote.create({ data: { ...input, authorId: viewer.employeeId } });
  }

  async updateNote(id: number, input: UpdateNoteInput) {
    await this.assertNote(id);
    return prisma.applicantAgendaNote.update({ where: { id }, data: input });
  }

  async removeNote(id: number) {
    await this.assertNote(id);
    await prisma.applicantAgendaNote.delete({ where: { id } });
  }

  private async assertNote(id: number) {
    if (!(await prisma.applicantAgendaNote.count({ where: { id } }))) throw new NotFoundError("Запись");
  }

  async removeMeeting(id: number, viewer: Viewer) {
    const meeting = await this.visibleMeeting(id, viewer);
    if (meeting.outcome === "PLANNED") await this.announce("cancelled", id, meeting.interviewers.map((x) => x.id), viewer);
    await prisma.$transaction([
      prisma.applicantMeeting.delete({ where: { id } }),
      prisma.applicantActivity.create({
        data: {
          applicantId: meeting.applicantId,
          type: "MEETING_SET",
          authorId: viewer.employeeId,
          text: `${MEETING_KIND_LABELS[meeting.kind]} ${formatSchoolDateTime(meeting.startsAt)} удалена`,
        },
      }),
    ]);
  }

  async calendar(query: CalendarQuery, viewer: Viewer) {
    const range = { startsAt: { gte: query.from, lt: query.to } };
    const own = query.employeeId ? { interviewers: { some: { id: query.employeeId } } } : {};
    const [meetings, notes] = await Promise.all([
      prisma.applicantMeeting.findMany({
        where: { ...range, ...own, applicant: visibleTo(viewer) },
        include: {
          ...meetingInclude,
          applicant: {
            select: {
              id: true, fullName: true, phone: true, phoneExtra: true, stage: true, closeReason: true,
              doNotInvite: true, employeeId: true, vacancyId: true, vacancy: vacancyBrief,
            },
          },
        },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      }),
      prisma.applicantAgendaNote.findMany({ where: range, orderBy: [{ startsAt: "asc" }, { id: "asc" }] }),
    ]);
    if (!query.employeeId) return { meetings, notes, busy: [], lessons: [] };

    const seen = new Set(meetings.map((m) => m.id));
    const [all, lessons] = await Promise.all([
      prisma.applicantMeeting.findMany({
        where: { ...range, ...own, outcome: { in: ["PLANNED", "ATTENDED"] } },
        select: { id: true, startsAt: true, durationMin: true },
      }),
      this.lessonsOf([query.employeeId]),
    ]);
    return {
      meetings,
      notes,
      // Встречи по закрытым вакансиям: видно, что время занято, но не с кем
      busy: all.filter((m) => !seen.has(m.id)).map(({ startsAt, durationMin }) => ({ startsAt, durationMin })),
      lessons,
    };
  }

  /** Кто из собеседующих занят в это время: уроками или другой встречей */
  async availability(query: AvailabilityQuery) {
    const end = new Date(query.startsAt.getTime() + query.durationMin * MINUTE);
    const [employees, meetings, lessons] = await Promise.all([
      prisma.employee.findMany({ where: { id: { in: query.interviewerIds } }, ...person }),
      prisma.applicantMeeting.findMany({
        where: {
          outcome: "PLANNED",
          startsAt: { gte: new Date(query.startsAt.getTime() - 600 * MINUTE), lt: end },
          interviewers: { some: { id: { in: query.interviewerIds } } },
          ...(query.excludeMeetingId ? { id: { not: query.excludeMeetingId } } : {}),
        },
        include: meetingInclude,
      }),
      this.lessonsOf(query.interviewerIds),
    ]);
    const day = schoolDayOfWeek(query.startsAt);
    const [h, m] = formatSchoolTime(query.startsAt).split(":").map(Number);

    return employees.flatMap((employee) => {
      const messages = [
        ...lessons
          .filter((l) => l.employeeId === employee.id && l.dayOfWeek === day && overlapsLesson(h * 60 + m, query.durationMin, l))
          .map((l) => `урок ${l.startTime}–${l.endTime}: ${l.title}`),
        ...meetings
          .filter((x) => x.interviewers.some((i) => i.id === employee.id) && x.startsAt.getTime() + x.durationMin * MINUTE > query.startsAt.getTime())
          .map((x) => `другая встреча в ${formatSchoolTime(x.startsAt)}`),
      ];
      return messages.length ? [{ employeeId: employee.id, name: employeeName(employee), messages }] : [];
    });
  }

  /** Уроки сотрудников по недельному расписанию */
  private async lessonsOf(employeeIds: number[]) {
    const lessons = await this.loadLessons({ teacherId: { in: employeeIds } });
    return lessons.map(({ dayOfWeek, startTime, endTime, subject, classes, teacher }) => ({
      employeeId: teacher!.id, dayOfWeek, startTime, endTime, title: `${subject} ${classes.join(", ")}`.trim(),
    }));
  }

  /** Вся учебная неделя: из неё выбирают урок для пробного */
  weekLessons() {
    return this.loadLessons({});
  }

  /** Совместный урок нескольких классов — одна запись, подгруппы — разные */
  private async loadLessons(where: Prisma.ScheduleSlotWhereInput) {
    const slots = await prisma.scheduleSlot.findMany({
      where: { ...where, isActive: true },
      include: { timeSlot: true, subject: { select: { name: true } }, room: { select: { name: true } } },
      orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { startTime: "asc" } }, { groupId: "asc" }, { subgroup: "asc" }],
    });
    const [groups, teachers] = await Promise.all([
      prisma.group.findMany({ where: { id: { in: [...new Set(slots.map((s) => s.groupId))] } }, select: { id: true, name: true } }),
      prisma.employee.findMany({ where: { id: { in: [...new Set(slots.flatMap((s) => (s.teacherId ? [s.teacherId] : [])))] } }, ...person }),
    ]);
    const groupName = new Map(groups.map((g) => [g.id, g.name]));
    const teacherOf = new Map(teachers.map((t) => [t.id, { id: t.id, name: employeeName(t) }]));
    const merged = new Map<string, {
      dayOfWeek: number; startTime: string; endTime: string; subject: string; classes: string[];
      room: string | null; teacher: { id: number; name: string } | null;
    }>();
    for (const slot of slots) {
      const name = `${groupName.get(slot.groupId) ?? ""}${slot.subgroup ? ` (${slot.subgroup} гр.)` : ""}`;
      // Без учителя совместность видна только по jointKey, иначе это разные уроки
      const who = slot.teacherId ?? slot.jointKey ?? `g${slot.groupId}`;
      const key = [who, slot.dayOfWeek, slot.timeSlotId, slot.subject.name, slot.room?.name ?? ""].join("|");
      const entry = merged.get(key);
      if (entry) {
        if (!entry.classes.includes(name)) entry.classes.push(name);
      } else {
        merged.set(key, {
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.timeSlot.startTime,
          endTime: slot.timeSlot.endTime,
          subject: slot.subject.name,
          classes: [name],
          room: slot.room?.name ?? null,
          teacher: slot.teacherId ? teacherOf.get(slot.teacherId) ?? null : null,
        });
      }
    }
    return [...merged.values()];
  }

  // ───────────────────────── Файлы ─────────────────────────
  async addFile(applicantId: number, file: { name: string; mimeType: string; data: Buffer }, viewer: Viewer) {
    await this.visibleApplicant(applicantId, viewer);
    if ((await prisma.applicantFile.count({ where: { applicantId } })) >= MAX_APPLICANT_FILES) {
      throw new ValidationError(`Можно приложить до ${MAX_APPLICANT_FILES} файлов`);
    }
    const [saved] = await prisma.$transaction([
      prisma.applicantFile.create({
        data: {
          applicantId,
          name: file.name,
          mimeType: file.mimeType,
          size: file.data.length,
          data: new Uint8Array(file.data),
          uploadedById: viewer.employeeId,
        },
        ...fileMeta,
      }),
      prisma.applicantActivity.create({
        data: { applicantId, type: "FILE", authorId: viewer.employeeId, text: `Файл: ${file.name}` },
      }),
    ]);
    return saved;
  }

  async getFile(id: number, viewer: Viewer) {
    const file = await prisma.applicantFile.findFirst({ where: { id, applicant: visibleTo(viewer) } });
    if (!file) throw new NotFoundError("Файл");
    return file;
  }

  async removeFile(id: number, viewer: Viewer) {
    const file = await prisma.applicantFile.findFirst({
      where: { id, applicant: visibleTo(viewer) },
      select: { id: true, name: true, applicantId: true },
    });
    if (!file) throw new NotFoundError("Файл");
    await prisma.$transaction([
      prisma.applicantFile.delete({ where: { id } }),
      prisma.applicantActivity.create({
        data: { applicantId: file.applicantId, type: "FILE", authorId: viewer.employeeId, text: `Файл удалён: ${file.name}` },
      }),
    ]);
  }

  // ───────────────────────── Проверки ─────────────────────────
  private applyStage(
    subject: Parameters<typeof planStageChange>[0] & { employeeId: number | null },
    change: Parameters<typeof planStageChange>[1],
    data: Prisma.ApplicantUncheckedUpdateInput,
    activities: Prisma.ApplicantActivityCreateManyInput[],
    base: { applicantId: number; authorId: number | null; via: ActivityVia }
  ) {
    const plan = planStageChange(subject, change);
    if (subject.employeeId && plan.stage !== "HIRED") {
      throw new ConflictError("Человек уже заведён в «Сотрудниках». Если он не вышел на работу, сначала удалите его там");
    }
    Object.assign(data, plan);
    if (plan.stage !== subject.stage) {
      const activity = stageActivity(subject.stage, plan.stage);
      activities.push({ ...base, ...activity, text: `${activity.text}${plan.closeReason ? ` · ${plan.closeReason}` : ""}` });
    }
    if (plan.trialSkipReason && plan.trialSkipReason !== subject.trialSkipReason) {
      activities.push({ ...base, type: "FLAG", text: `Без пробного этапа: ${plan.trialSkipReason}` });
    }
  }

  private async visibleApplicant(id: number, viewer: Viewer) {
    const applicant = await prisma.applicant.findFirst({
      where: { AND: [{ id }, visibleTo(viewer)] },
      include: listInclude,
    });
    if (!applicant) throw new NotFoundError("Соискатель");
    return applicant;
  }

  private async visibleVacancy(id: number, viewer: Viewer) {
    const vacancy = await prisma.vacancy.findFirst({
      where: { id, ...(viewer.seesPrivate ? {} : { isPrivate: false }) },
    });
    if (!vacancy) throw new ValidationError("Вакансия не найдена");
    return vacancy;
  }

  private async visibleMeeting(id: number, viewer: Viewer) {
    const meeting = await prisma.applicantMeeting.findFirst({
      where: { id, applicant: visibleTo(viewer) },
      include: meetingInclude,
    });
    if (!meeting) throw new ValidationError("Встреча не найдена");
    return meeting;
  }

  private async assertResponsible(employeeId: number): Promise<string> {
    const found = (await LeadService.listAssignees()).find((a) => a.id === employeeId);
    if (!found) throw new ValidationError("Этого сотрудника нельзя назначить ответственным: у него нет доступа к разделу");
    return found.name;
  }

  private async assertEmployees(ids: number[]) {
    if (!ids.length) return;
    const count = await prisma.employee.count({ where: { id: { in: ids } } });
    if (count !== new Set(ids).size) throw new ValidationError("Собеседующий не найден среди сотрудников");
  }
}

/** Дата по Ташкенту: «2026-12-22» */
const schoolDate = (date: Date) => schoolDayKey(date).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");

function hireOrderText(input: HireInput) {
  const name = [input.lastName, input.firstName, input.middleName].filter(Boolean).join(" ");
  const [year, month, day] = input.hireDate.split("-");
  // Без склонения фамилии: автоматически оно ошибается
  return [
    `Принять на работу: ${name}.`,
    `Должность: ${input.position}.`,
    `Ставка: ${String(input.rate).replace(".", ",")}.`,
    `Дата выхода на работу: ${day}.${month}.${year}.`,
  ].join("\n");
}

const stageActivity = (from: ApplicantStage, to: ApplicantStage) => ({
  type: "STAGE_CHANGED" as const,
  text: `${APPLICANT_STAGE_LABELS[from]} → ${APPLICANT_STAGE_LABELS[to]}`,
  payload: { from, to },
});

export const ApplicantService = new ApplicantServiceClass();
