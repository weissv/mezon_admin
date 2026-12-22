// src/lib/tasks-api.ts
// Запросы раздела «Поручения»
import { api } from "./api";
import type { NewTask, Task, TaskDetail, TaskMeta, TaskPatch, TaskTemplate, TaskTemplatePayload } from "../types/task";

const BASE = "/api/tasks";
export { applicantError as taskError } from "./applicants-api";

/** Мгновенно обновляет счётчик в меню */
export const TASKS_CHANGED_EVENT = "mezon:tasks-changed";
export const notifyTasksChanged = () => window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));

export const tasksApi = {
  meta: () => api.get<TaskMeta>(`${BASE}/meta`),
  attention: () => api.get<{ count: number }>(`${BASE}/attention`),
  list: (closed = false) => api.get<Task[]>(`${BASE}${closed ? "?closed=1" : ""}`),
  get: (id: number) => api.get<TaskDetail>(`${BASE}/${id}`),
  create: (items: NewTask[]) => api.post<{ ids: number[] }>(BASE, { items }),
  update: (id: number, patch: TaskPatch) => api.patch<TaskDetail>(`${BASE}/${id}`, patch),
  take: (id: number) => api.post<TaskDetail>(`${BASE}/${id}/take`, {}),
  approve: (id: number) => api.post<TaskDetail>(`${BASE}/${id}/approve`, {}),
  remind: (id: number) => api.post<{ id: number }>(`${BASE}/${id}/remind`, {}),
  move: (id: number, dueOn: string, reason: string) => api.post<TaskDetail>(`${BASE}/${id}/move`, { dueOn, reason }),
  submit: (id: number, text: string) => api.post<TaskDetail>(`${BASE}/${id}/submit`, { text }),
  giveBack: (id: number, text: string) => api.post<TaskDetail>(`${BASE}/${id}/return`, { text }),
  cancel: (id: number, text: string) => api.post<TaskDetail>(`${BASE}/${id}/cancel`, { text }),
  comment: (id: number, text: string) => api.post<TaskDetail>(`${BASE}/${id}/comments`, { text }),
  templates: () => api.get<TaskTemplate[]>(`${BASE}/templates`),
  saveTemplate: (id: number | null, body: TaskTemplatePayload) =>
    id === null ? api.post<{ id: number }>(`${BASE}/templates`, body) : api.put<{ id: number }>(`${BASE}/templates/${id}`, body),
};
