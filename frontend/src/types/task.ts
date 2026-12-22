// Раздел «Поручения»
export type TaskStatus = "NEW" | "WORK" | "CHECK" | "DONE" | "CANCELLED";
export type TaskMark = "ok" | "late" | "missed";
export interface TaskPersonRef { id: number; name: string }
export interface TaskPerson extends TaskPersonRef { position: string; hasTelegram: boolean; aliases: string[] }
export interface TaskMeta { people: TaskPerson[]; me: number }
export interface Task {
  id: number;
  title: string;
  result: string | null;
  status: TaskStatus;
  owner: TaskPersonRef | null;
  author: TaskPersonRef | null;
  dueOn: string;
  firstDueOn: string;
  moves: number;
  isLate: boolean;
  isImportant: boolean;
  isPrivate: boolean;
  isRegular: boolean;
  maintenanceRequest: { id: number; title: string; status: string } | null;
  closedAt: string | null;
  can: Record<"take" | "submit" | "move" | "approve" | "return" | "remind" | "edit" | "cancel", boolean>;
}
export interface TaskEvent {
  id: number;
  type: "CREATED" | "TAKEN" | "MOVED" | "SUBMITTED" | "RETURNED" | "DONE" | "CANCELLED" | "REASSIGNED" | "EDITED" | "COMMENT" | "REMINDED";
  text: string | null;
  via: "WEB" | "TELEGRAM" | "SYSTEM";
  createdAt: string;
  author: string | null;
}
export interface TaskDetail extends Task { events: TaskEvent[] }
export interface NewTask { title: string; result: string | null; ownerId: number; dueOn: string; isImportant: boolean; isPrivate: boolean }
export type TaskPatch = Partial<{ title: string; result: string | null; ownerId: number; isImportant: boolean; isPrivate: boolean; maintenanceRequestId: number | null }>;
export interface TaskTemplatePayload {
  title: string;
  result: string | null;
  ownerId: number;
  rhythm: "DAILY" | "WEEKLY" | "MONTHLY";
  weekday: number | null;
  monthDay: number | null;
  leadDays: number;
  isImportant: boolean;
  isPrivate: boolean;
  isActive: boolean;
}
export interface TaskTemplate extends Omit<TaskTemplatePayload, "ownerId"> {
  id: number;
  owner: TaskPersonRef | null;
  nextOn: string | null;
  history: TaskMark[];
  canEdit: boolean;
}
