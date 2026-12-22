// src/schemas/task.schema.ts
// Валидация раздела «Поручения»
import { z } from "zod";
import { isDay } from "../services/taskRules";

const id = z.coerce.number().int().positive();
const idParams = z.object({ id: z.string().regex(/^\d+$/) });
const day = z.string().refine(isDay, "Укажите дату");
const title = z.string().trim().min(3, "Напишите, что нужно сделать").max(500);
const result = z.string().trim().max(1000).nullable().optional().transform((value) => (value === undefined ? undefined : value || null));
const required = (message: string) => z.string().trim().min(1, message).max(2000);
const ownerId = z.coerce.number("Выберите ответственного").int().positive("Выберите ответственного");

const newTask = z.object({
  title,
  result,
  ownerId,
  dueOn: day,
  isImportant: z.boolean().default(false),
  isPrivate: z.boolean().default(false),
});
export const createTasksBody = z.object({ items: z.array(newTask).min(1, "Список пуст").max(60, "Не больше 60 поручений за раз") });
export type NewTaskInput = z.infer<typeof newTask>;

export const updateTaskBody = z
  .object({ title, result, ownerId, isImportant: z.boolean(), isPrivate: z.boolean(), maintenanceRequestId: id.nullable() })
  .partial();
export type UpdateTaskInput = z.infer<typeof updateTaskBody>;

const templateFields = {
  title,
  result,
  ownerId,
  rhythm: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
  weekday: z.coerce.number().int().min(1).max(7).nullable().optional(),
  monthDay: z.coerce.number().int().min(1).max(31).nullable().optional(),
  leadDays: z.coerce.number().int().min(0).max(20),
  isImportant: z.boolean(),
  isPrivate: z.boolean(),
  isActive: z.boolean(),
};
export const templateBody = z
  .object({
    ...templateFields,
    leadDays: templateFields.leadDays.default(0),
    isImportant: templateFields.isImportant.default(false),
    isPrivate: templateFields.isPrivate.default(false),
    isActive: templateFields.isActive.default(true),
  })
  .refine((value) => value.rhythm !== "WEEKLY" || value.weekday, { message: "Выберите день недели", path: ["weekday"] })
  .refine((value) => value.rhythm !== "MONTHLY" || value.monthDay, { message: "Укажите число месяца", path: ["monthDay"] });
export type TemplateInput = z.infer<typeof templateBody>;

export const taskRequests = {
  id: z.object({ params: idParams }),
  list: z.object({ query: z.object({ closed: z.enum(["0", "1"]).optional() }) }),
  create: z.object({ body: createTasksBody }),
  update: z.object({ params: idParams, body: updateTaskBody }),
  move: z.object({ params: idParams, body: z.object({ dueOn: day, reason: required("Напишите, почему переносите") }) }),
  submit: z.object({ params: idParams, body: z.object({ text: required("Напишите, что сделано") }) }),
  reason: z.object({ params: idParams, body: z.object({ text: required("Напишите причину") }) }),
  comment: z.object({ params: idParams, body: z.object({ text: required("Пустой комментарий") }) }),
  createTemplate: z.object({ body: templateBody }),
  updateTemplate: z.object({ params: idParams, body: templateBody }),
};
