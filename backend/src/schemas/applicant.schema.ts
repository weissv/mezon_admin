// src/schemas/applicant.schema.ts
// Валидация раздела «Соискатели»
import { z } from "zod";
import { normalizePhone } from "../utils/phone";
import { QUICK_RESULTS } from "../services/applicantRules";

export const APPLICANT_STAGES = [
  "NEW", "CONTACTED", "INTERVIEW", "TRIAL", "DECISION", "HIRED", "REJECTED", "DECLINED", "RESERVE",
] as const;
export const MEETING_KINDS = ["INTERVIEW", "TRIAL_LESSON", "TRIAL_DAY"] as const;
export const TRIAL_FORMATS = ["NONE", "LESSON", "DAY"] as const;

/** undefined — поле не передано, пустая строка — очистить */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? undefined : value || null));

const optionalPhone = z
  .string()
  .trim()
  .max(32)
  .nullable()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    // «+998 » без цифр номера — поле просто не заполнили
    if (!value || value.replace(/\D/g, "").replace(/^998/, "") === "") return null;
    const normalized = normalizePhone(value);
    if (!normalized) {
      ctx.addIssue({ code: "custom", message: "Некорректный номер телефона" });
      return z.NEVER;
    }
    return normalized;
  });

const id = z.coerce.number().int().positive();
const nullableId = id.nullable().optional();
const fullName = z.string().trim().min(2, "Укажите имя (минимум 2 символа)").max(150);
const source = z.string().trim().min(1).max(80);
const idParams = z.object({ id: z.string().regex(/^\d+$/) });

// ───────── Вакансии ─────────
const vacancyFields = {
  title: z.string().trim().min(2, "Укажите должность").max(120),
  category: z.enum(["TEACHING", "STAFF"]),
  trialFormat: z.enum(TRIAL_FORMATS),
  headcount: z.coerce.number().int().min(1).max(50),
  isPrivate: z.boolean(),
  isPublic: z.boolean(),
  publicText: optionalText(3000),
  salaryText: optionalText(120),
  scheduleText: optionalText(120),
  responsibleId: nullableId,
  notes: optionalText(2000),
};
export const createVacancyBody = z.object({
  ...vacancyFields,
  category: vacancyFields.category.default("TEACHING"),
  trialFormat: vacancyFields.trialFormat.default("NONE"),
  headcount: vacancyFields.headcount.default(1),
  isPrivate: vacancyFields.isPrivate.default(false),
  isPublic: vacancyFields.isPublic.default(false),
});
export const updateVacancyBody = z.object({ ...vacancyFields, status: z.enum(["OPEN", "CLOSED"]) }).partial();
export type CreateVacancyInput = z.infer<typeof createVacancyBody>;
export type UpdateVacancyInput = z.infer<typeof updateVacancyBody>;

// ───────── Встречи ─────────
const meetingFields = {
  kind: z.enum(MEETING_KINDS),
  startsAt: z.coerce.date(),
  durationMin: z.coerce.number().int().min(10).max(600),
  place: optionalText(120),
  topic: optionalText(300),
  confirmed: z.boolean(),
  interviewerIds: z.array(id).max(10),
  summary: optionalText(2000),
};
export const createMeetingBody = z.object({
  ...meetingFields,
  durationMin: meetingFields.durationMin.default(40),
  confirmed: meetingFields.confirmed.default(false),
  interviewerIds: meetingFields.interviewerIds.default([]),
});
export const updateMeetingBody = z.object(meetingFields).partial();
export type CreateMeetingInput = z.infer<typeof createMeetingBody>;
export type UpdateMeetingInput = z.infer<typeof updateMeetingBody>;

// ───────── Соискатели ─────────
export const createApplicantBody = z.object({
  fullName,
  phone: optionalPhone,
  phoneExtra: optionalPhone,
  vacancyId: nullableId,
  source: source.default("Другое"),
  responsibleId: nullableId,
  comment: optionalText(2000),
  /** Сразу со встречей — одной записью, как строка журнала */
  meeting: createMeetingBody.optional(),
  /** Своё дело из журнала, которое оказалось соискателем: удаляется вместе с созданием карточки */
  fromNoteId: id.optional(),
});
export type CreateApplicantInput = z.infer<typeof createApplicantBody>;

export const updateApplicantBody = z.object({
  fullName: fullName.optional(),
  phone: optionalPhone,
  phoneExtra: optionalPhone,
  vacancyId: nullableId,
  source: source.optional(),
  responsibleId: nullableId,
  stage: z.enum(APPLICANT_STAGES).optional(),
  closeReason: optionalText(300),
  trialSkipReason: optionalText(300),
  doNotInvite: z.boolean().optional(),
  doNotInviteReason: optionalText(300),
});
export type UpdateApplicantInput = z.infer<typeof updateApplicantBody>;

export const listApplicantsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  stage: z
    .string()
    .optional()
    .transform((value) => value?.split(",").filter(Boolean))
    .pipe(z.array(z.enum(APPLICANT_STAGES)).optional()),
  vacancyId: id.optional(),
  responsible: z.union([z.enum(["me", "none"]), id]).optional(),
  awaitingResult: z.enum(["1"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(300).default(50),
});
export type ListApplicantsQuery = z.infer<typeof listApplicantsQuery>;

// ───────── Итоги и календарь ─────────
export const meetingResultBody = z
  .object({
    outcome: z.enum(["ATTENDED", "NO_SHOW", "CANCELLED", "RESCHEDULED"]),
    verdict: z.enum(["FIT", "UNSURE", "NOT_FIT"]).nullable().optional(),
    scores: z.record(z.string().max(60), z.number().int().min(1).max(5)).nullable().optional(),
    summary: optionalText(2000),
    /** Для переноса: новое время встречи */
    newStartsAt: z.coerce.date().optional(),
    /** Что дальше с человеком — сохраняется вместе с итогом */
    nextStage: z.enum(APPLICANT_STAGES).optional(),
    closeReason: optionalText(300),
    trialSkipReason: optionalText(300),
  })
  .superRefine((value, ctx) => {
    if (value.outcome === "ATTENDED" && !value.verdict) {
      ctx.addIssue({ code: "custom", path: ["verdict"], message: "Отметьте, подходит ли человек" });
    }
    if (value.newStartsAt && value.outcome !== "RESCHEDULED") {
      ctx.addIssue({ code: "custom", path: ["newStartsAt"], message: "Новое время указывают только при переносе" });
    }
  });
export type MeetingResultInput = z.infer<typeof meetingResultBody>;

export const hireBody = z.object({
  lastName: z.string().trim().min(2, "Укажите фамилию").max(80),
  firstName: z.string().trim().min(2, "Укажите имя").max(80),
  middleName: optionalText(80),
  position: z.string().trim().min(2, "Укажите должность").max(150),
  rate: z.coerce.number().positive("Ставка должна быть больше нуля").max(3, "Ставка не больше 3"),
  hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Укажите дату выхода").refine((v) => !Number.isNaN(Date.parse(v)), "Некорректная дата"),
  createOrder: z.boolean().default(true),
  trialSkipReason: optionalText(300),
  /** Такой сотрудник уже есть: связать с ним, а не заводить второго */
  existingEmployeeId: id.optional(),
  /** Полный тёзка — всё равно завести нового */
  allowNamesake: z.boolean().default(false),
});
export type HireInput = z.infer<typeof hireBody>;

export const quickResultBody = z.object({ result: z.enum(QUICK_RESULTS).nullable() });

const noteFields = {
  title: z.string().trim().min(2, "Напишите, что это за дело").max(200),
  startsAt: z.coerce.date(),
  durationMin: z.coerce.number().int().min(10).max(600),
  confirmed: z.boolean(),
  comment: optionalText(2000),
};
export const createNoteBody = z.object({
  ...noteFields,
  durationMin: noteFields.durationMin.default(40),
  confirmed: noteFields.confirmed.default(false),
});
export const updateNoteBody = z.object(noteFields).partial();
export type CreateNoteInput = z.infer<typeof createNoteBody>;
export type UpdateNoteInput = z.infer<typeof updateNoteBody>;

const MAX_RANGE_DAYS = 800;
export const calendarQuery = z
  .object({ from: z.coerce.date(), to: z.coerce.date(), employeeId: id.optional() })
  .refine((q) => q.to > q.from && q.to.getTime() - q.from.getTime() <= MAX_RANGE_DAYS * 86_400_000, {
    message: "Слишком большой период",
    path: ["to"],
  });
export type CalendarQuery = z.infer<typeof calendarQuery>;

export const availabilityQuery = z.object({
  startsAt: z.coerce.date(),
  durationMin: z.coerce.number().int().min(10).max(600).default(40),
  interviewerIds: z
    .string()
    .regex(/^\d+(,\d+)*$/)
    .transform((value) => value.split(",").map(Number).slice(0, 10)),
  excludeMeetingId: id.optional(),
});
export type AvailabilityQuery = z.infer<typeof availabilityQuery>;

export const analyticsQuery = z.object({
  days: z.coerce.number().int().min(1).max(3650).optional(),
  vacancyId: id.optional(),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuery>;

// ───────── Отклик с сайта ─────────
const utmText = z.string().trim().max(200).optional().catch(undefined);
export const siteResponseBody = z
  .object({
    externalId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Некорректный идентификатор отклика"),
    fullName,
    phone: optionalPhone.refine((value): value is string => Boolean(value), "Укажите номер телефона"),
    vacancyId: id.nullable().optional(),
    position: optionalText(120),
    message: optionalText(2000),
    /** Содержимое в base64: 5 МБ файла — это около 6,7 млн знаков */
    file: z.object({ name: z.string().min(1).max(255), data: z.string().min(1).max(7_000_000, "Файл должен быть не больше 5 МБ") }).nullable().optional(),
    referrer: z.string().trim().max(500).nullable().optional().catch(null),
    utm: z.object({ source: utmText, medium: utmText, campaign: utmText, content: utmText, term: utmText }).nullable().optional().catch(null),
    consent: z.literal(true, "Нужно согласие на обработку персональных данных"),
  })
  .refine((value) => value.vacancyId || value.position, { message: "Укажите, кем хотите работать", path: ["position"] });
export type SiteResponseInput = z.infer<typeof siteResponseBody>;

export const applicantRequests = {
  analytics: z.object({ query: analyticsQuery }),
  id: z.object({ params: idParams }),
  list: z.object({ query: listApplicantsQuery }),
  lookup: z.object({ query: z.object({ phone: z.string().trim().max(32), excludeId: id.optional() }) }),
  calendar: z.object({ query: calendarQuery }),
  availability: z.object({ query: availabilityQuery }),
  create: z.object({ body: createApplicantBody }),
  update: z.object({ params: idParams, body: updateApplicantBody }),
  comment: z.object({ params: idParams, body: z.object({ text: z.string().trim().min(1, "Пустой комментарий").max(2000) }) }),
  createMeeting: z.object({ params: idParams, body: createMeetingBody }),
  updateMeeting: z.object({ params: idParams, body: updateMeetingBody }),
  meetingResult: z.object({ params: idParams, body: meetingResultBody }),
  quickResult: z.object({ params: idParams, body: quickResultBody }),
  hire: z.object({ params: idParams, body: hireBody }),
  createNote: z.object({ body: createNoteBody }),
  updateNote: z.object({ params: idParams, body: updateNoteBody }),
  createVacancy: z.object({ body: createVacancyBody }),
  updateVacancy: z.object({ params: idParams, body: updateVacancyBody }),
};
