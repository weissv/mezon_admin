// src/lib/leads-api.ts
// Запросы раздела «Заявки с сайта»
import { api } from "./api";
import type {
  CreateLeadPayload,
  Lead,
  LeadActivity,
  LeadAnalytics,
  LeadAssignee,
  LeadMeta,
  LeadDetail,
  LeadFilters,
  LeadStats,
  UpdateLeadPayload,
} from "../types/lead";

function toQuery(filters: LeadFilters, page?: number, pageSize?: number) {
  const params: Record<string, string | number> = {};
  if (filters.status?.length) params.status = filters.status.join(",");
  if (filters.q?.trim()) params.q = filters.q.trim();
  if (filters.grade) params.grade = filters.grade;
  if (filters.assignee !== undefined) params.assignee = filters.assignee;
  if (filters.from) params.from = filters.from;
  if (filters.to) params.to = filters.to;
  if (filters.overdue) params.overdue = "1";
  if (page) params.page = page;
  if (pageSize) params.pageSize = pageSize;
  return params;
}

export const leadsApi = {
  list(filters: LeadFilters, page = 1, pageSize = 50) {
    return api.get<{ items: Lead[]; total: number; page: number; pageSize: number }>(
      "/api/leads",
      toQuery(filters, page, pageSize)
    );
  },
  stats() {
    return api.get<LeadStats>("/api/leads/stats");
  },
  analytics(days: number) {
    return api.get<LeadAnalytics>("/api/leads/analytics", { days });
  },
  meta() {
    return api.get<LeadMeta>("/api/leads/meta");
  },
  newCount() {
    return api.get<{ count: number }>("/api/leads/new-count");
  },
  assignees() {
    return api.get<LeadAssignee[]>("/api/leads/assignees");
  },
  get(id: number) {
    return api.get<LeadDetail>(`/api/leads/${id}`);
  },
  create(payload: CreateLeadPayload) {
    return api.post<Lead>("/api/leads", payload);
  },
  update(id: number, payload: UpdateLeadPayload) {
    return api.patch<Lead>(`/api/leads/${id}`, payload);
  },
  comment(id: number, text: string) {
    return api.post<LeadActivity>(`/api/leads/${id}/comments`, { text });
  },
  remove(id: number) {
    return api.delete(`/api/leads/${id}`);
  },
  async exportCsv(filters: LeadFilters) {
    const query = new URLSearchParams(
      Object.entries(toQuery(filters)).map(([key, value]) => [key, String(value)])
    ).toString();
    const blob = await api.download(`/api/leads/export.csv${query ? `?${query}` : ""}`);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `zayavki-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

/** Событие для мгновенного обновления бейджа в меню после изменений на странице */
export const LEADS_CHANGED_EVENT = "mezon:leads-changed";
export const notifyLeadsChanged = () => window.dispatchEvent(new Event(LEADS_CHANGED_EVENT));
