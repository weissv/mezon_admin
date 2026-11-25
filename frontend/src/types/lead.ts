// src/types/lead.ts
// Заявки с сайта (приём учеников)

export type LeadStatus =
  | "NEW"
  | "CONTACTED"
  | "MEETING_SCHEDULED"
  | "MEETING_DONE"
  | "ENROLLED"
  | "LOST"
  | "SPAM";

export type LeadChannel = "WEBSITE" | "MANUAL";

export interface LeadPerson {
  id: number;
  firstName: string;
  lastName: string;
}

export interface Lead {
  id: number;
  externalId: string;
  parentName: string;
  phone: string;
  childName: string | null;
  grade: number | null;
  source: string;
  channel: LeadChannel;
  quizScore: number | null;
  quizMax: number | null;
  quizTier: string | null;
  pageUrl: string | null;
  referrer: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  consentAt: string | null;
  status: LeadStatus;
  assigneeId: number | null;
  assignee: LeadPerson | null;
  meetingAt: string | null;
  lostReason: string | null;
  firstResponseAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Сколько ещё заявок с этим номером (только в списке) */
  samePhoneCount?: number;
}

export type LeadActivityType = "CREATED" | "STATUS_CHANGED" | "ASSIGNED" | "COMMENT" | "MEETING_SET" | "EDITED";

export interface LeadActivity {
  id: number;
  leadId: number;
  type: LeadActivityType;
  via: "WEB" | "TELEGRAM" | "SYSTEM";
  text: string | null;
  payload: Record<string, unknown> | null;
  author: LeadPerson | null;
  createdAt: string;
}

export interface LeadDetail extends Lead {
  activities: LeadActivity[];
  related: Array<{ id: number; createdAt: string; status: LeadStatus; source: string; parentName: string }>;
}

export interface LeadStats {
  counts: Record<LeadStatus, number>;
  total: number;
  open: number;
  newToday: number;
  unassignedNew: number;
  meetingsToday: number;
  last30Days: {
    total: number;
    enrolled: number;
    conversionPercent: number;
    medianResponseMinutes: number | null;
  };
}

export interface LeadAssignee {
  id: number;
  name: string;
  position: string;
  role: string;
}

export interface LeadFilters {
  status?: LeadStatus[];
  q?: string;
  grade?: number;
  assignee?: "me" | "none" | number;
  from?: string;
  to?: string;
}

export interface UpdateLeadPayload {
  status?: LeadStatus;
  assigneeId?: number | null;
  meetingAt?: string | null;
  lostReason?: string | null;
  parentName?: string;
  phone?: string;
  childName?: string | null;
  grade?: number | null;
  source?: string;
}

export interface CreateLeadPayload {
  parentName: string;
  phone: string;
  childName?: string | null;
  grade?: number | null;
  source: string;
  comment?: string | null;
  assigneeId?: number | null;
}
