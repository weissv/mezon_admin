// src/schemas/attendance.schema.ts
import { z } from "zod";

export const markAttendanceSchema = z.object({
  body: z.object({
    date: z.string().datetime(),
    childId: z.number().int().positive(),
    clubId: z.number().int().positive().optional().nullable(),
    isPresent: z.boolean(),
  }),
});

export const EMPLOYEE_ATTENDANCE_STATUSES = [
  "PRESENT",
  "LATE",
  "SICK_LEAVE",
  "VACATION",
  "ABSENT",
] as const;

export type EmployeeAttendanceStatusValue = (typeof EMPLOYEE_ATTENDANCE_STATUSES)[number];

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Неверный формат даты (ожидается ГГГГ-ММ-ДД)");

const optionalTimeSchema = z.preprocess(
  (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
  z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Неверный формат времени (ЧЧ:ММ)")
    .nullable()
    .optional()
);

const optionalHoursSchema = z.preprocess(
  (v) => (v === "" || v === undefined ? undefined : v === null ? null : v),
  z.coerce.number().min(0, "Минимум 0 часов").max(24, "Максимум 24 часа").nullable().optional()
);

const optionalNotesSchema = z.preprocess(
  (v) => (v === undefined ? undefined : v === null ? null : String(v).trim() || null),
  z.string().max(300).nullable().optional()
);

export const dailyEmployeeAttendanceQuerySchema = z.object({
  query: z.object({
    date: dateOnlySchema.optional(),
    search: z.string().trim().max(120).optional(),
    position: z.string().trim().max(120).optional(),
    status: z.enum([...EMPLOYEE_ATTENDANCE_STATUSES, "UNMARKED"]).optional(),
  }),
});

export type DailyEmployeeAttendanceQuery = z.infer<typeof dailyEmployeeAttendanceQuerySchema>["query"];

export const markEmployeeAttendanceSchema = z.object({
  body: z.object({
    employeeId: z.coerce.number().int().positive(),
    date: dateOnlySchema,
    status: z.enum(EMPLOYEE_ATTENDANCE_STATUSES),
    hoursWorked: optionalHoursSchema,
    checkInTime: optionalTimeSchema,
    checkOutTime: optionalTimeSchema,
    notes: optionalNotesSchema,
  }),
});

export type MarkEmployeeAttendanceInput = z.infer<typeof markEmployeeAttendanceSchema>["body"];

export const bulkEmployeeAttendanceSchema = z.object({
  body: z
    .object({
      date: dateOnlySchema,
      records: z
        .array(
          z.object({
            employeeId: z.coerce.number().int().positive(),
            status: z.enum(EMPLOYEE_ATTENDANCE_STATUSES),
            hoursWorked: optionalHoursSchema,
            checkInTime: optionalTimeSchema,
            checkOutTime: optionalTimeSchema,
            notes: optionalNotesSchema,
          })
        )
        .optional(),
      markUnmarkedAs: z.enum(EMPLOYEE_ATTENDANCE_STATUSES).optional(),
      defaultHours: z.coerce.number().min(0).max(24).optional(),
    })
    .refine((b) => Boolean((b.records && b.records.length > 0) || b.markUnmarkedAs), {
      message: "Укажите записи для отметки или статус для неотмеченных сотрудников",
    }),
});

export type BulkEmployeeAttendanceInput = z.infer<typeof bulkEmployeeAttendanceSchema>["body"];

export const employeeAttendanceReportQuerySchema = z.object({
  query: z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/, "Формат месяца: ГГГГ-ММ").optional(),
    from: dateOnlySchema.optional(),
    to: dateOnlySchema.optional(),
    employeeId: z.coerce.number().int().positive().optional(),
    search: z.string().trim().max(120).optional(),
  }),
});

export type EmployeeAttendanceReportQuery = z.infer<typeof employeeAttendanceReportQuerySchema>["query"];

export const deleteEmployeeAttendanceParamsSchema = z.object({
  params: z.object({
    employeeId: z.coerce.number().int().positive(),
    date: dateOnlySchema,
  }),
});
