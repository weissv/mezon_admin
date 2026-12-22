// src/lib/applicants-api.ts
// Запросы раздела «Соискатели»
import { api, ApiRequestError } from "./api";
import type {
  AgendaNote,
  AgendaNotePayload,
  Applicant,
  ApplicantAnalytics,
  ApplicantDetail,
  ApplicantFile,
  ApplicantFilters,
  ApplicantMeta,
  ApplicantPayload,
  ApplicantStats,
  BusyInterviewer,
  CalendarData,
  HirePayload,
  IncomingApplicant,
  HireResult,
  Meeting,
  MeetingPayload,
  MeetingResultPayload,
  QuickResult,
  RelatedApplicant,
  Vacancy,
  VacancyPayload,
  WeekLesson,
} from "../types/applicant";

const BASE = "/api/applicants";

export const applicantsApi = {
  list(filters: ApplicantFilters, page = 1, pageSize = 50) {
    return api.get<{ items: Applicant[]; total: number }>(BASE, {
      q: filters.q?.trim(),
      stage: filters.stage?.join(","),
      vacancyId: filters.vacancyId,
      responsible: filters.responsible,
      awaitingResult: filters.awaitingResult ? "1" : undefined,
      page,
      pageSize,
    });
  },
  stats: () => api.get<ApplicantStats>(`${BASE}/stats`),
  meta: () => api.get<ApplicantMeta>(`${BASE}/meta`),
  awaitingCount: () => api.get<{ count: number }>(`${BASE}/awaiting-count`),
  calendar: (from: Date, to: Date, employeeId?: number) =>
    api.get<CalendarData>(`${BASE}/calendar`, { from: from.toISOString(), to: to.toISOString(), employeeId }),
  availability: (startsAt: string, durationMin: number, interviewerIds: number[], excludeMeetingId?: number) =>
    api.get<BusyInterviewer[]>(`${BASE}/availability`, { startsAt, durationMin, interviewerIds: interviewerIds.join(","), excludeMeetingId }),
  incoming: () => api.get<IncomingApplicant[]>(`${BASE}/incoming`),
  analytics: (days?: number, vacancyId?: number) => api.get<ApplicantAnalytics>(`${BASE}/analytics`, { days, vacancyId }),
  lessons: () => api.get<WeekLesson[]>(`${BASE}/lessons`),
  hire: (id: number, payload: HirePayload) => api.post<HireResult>(`${BASE}/${id}/hire`, payload),
  lookup: (phone: string, excludeId?: number) => api.get<RelatedApplicant[]>(`${BASE}/lookup`, { phone, excludeId }),

  get: (id: number) => api.get<ApplicantDetail>(`${BASE}/${id}`),
  create: (payload: ApplicantPayload) => api.post<Applicant>(BASE, payload),
  update: (id: number, payload: ApplicantPayload) => api.patch<ApplicantDetail>(`${BASE}/${id}`, payload),
  remove: (id: number) => api.delete(`${BASE}/${id}`),
  comment: (id: number, text: string) => api.post(`${BASE}/${id}/comments`, { text }),

  createMeeting: (applicantId: number, payload: MeetingPayload) => api.post<Meeting>(`${BASE}/${applicantId}/meetings`, payload),
  updateMeeting: (id: number, payload: Partial<MeetingPayload>) => api.patch<Meeting>(`${BASE}/meetings/${id}`, payload),
  setResult: (id: number, payload: MeetingResultPayload) => api.post<ApplicantDetail>(`${BASE}/meetings/${id}/result`, payload),
  quickResult: (id: number, result: QuickResult | null) => api.put(`${BASE}/meetings/${id}/quick-result`, { result }),
  removeMeeting: (id: number) => api.delete(`${BASE}/meetings/${id}`),

  createNote: (payload: AgendaNotePayload) => api.post<AgendaNote>(`${BASE}/notes`, payload),
  updateNote: (id: number, payload: AgendaNotePayload) => api.patch<AgendaNote>(`${BASE}/notes/${id}`, payload),
  removeNote: (id: number) => api.delete(`${BASE}/notes/${id}`),

  uploadFile(applicantId: number, file: File) {
    const body = new FormData();
    body.append("file", file);
    return api.post<ApplicantFile>(`${BASE}/${applicantId}/files`, body);
  },
  removeFile: (id: number) => api.delete(`${BASE}/files/${id}`),
  async downloadFile(file: ApplicantFile) {
    const url = URL.createObjectURL(await api.download(`${BASE}/files/${file.id}`));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  vacancies: () => api.get<Vacancy[]>(`${BASE}/vacancies`),
  createVacancy: (payload: VacancyPayload) => api.post<Vacancy>(`${BASE}/vacancies`, payload),
  updateVacancy: (id: number, payload: VacancyPayload) => api.patch<Vacancy>(`${BASE}/vacancies/${id}`, payload),
  removeVacancy: (id: number) => api.delete(`${BASE}/vacancies/${id}`),
};

/** Понятный текст ошибки: для ошибок проверки — сообщение конкретного поля */
export function applicantError(error: unknown): string {
  if (error instanceof ApiRequestError && Array.isArray(error.details)) {
    const first = error.details[0] as { message?: string } | undefined;
    if (first?.message) return first.message;
  }
  return (error as Error)?.message || "Попробуйте ещё раз";
}

/** Мгновенно обновляет бейдж «ждут итога» в меню */
export const APPLICANTS_CHANGED_EVENT = "mezon:applicants-changed";
export const notifyApplicantsChanged = () => window.dispatchEvent(new Event(APPLICANTS_CHANGED_EVENT));
