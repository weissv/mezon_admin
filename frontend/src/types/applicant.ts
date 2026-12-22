// src/types/applicant.ts
// Соискатели: вакансии, карточки, встречи

export type ApplicantStage =
  | "NEW" | "CONTACTED" | "INTERVIEW" | "TRIAL" | "DECISION"
  | "HIRED" | "REJECTED" | "DECLINED" | "RESERVE";
export type VacancyCategory = "TEACHING" | "STAFF";
export type TrialFormat = "NONE" | "LESSON" | "DAY";
export type MeetingKind = "INTERVIEW" | "TRIAL_LESSON" | "TRIAL_DAY";
export type MeetingOutcome = "PLANNED" | "ATTENDED" | "NO_SHOW" | "CANCELLED" | "RESCHEDULED";
export type Verdict = "FIT" | "UNSURE" | "NOT_FIT";

export interface Person {
  id: number;
  firstName: string;
  lastName: string;
}

export interface VacancyBrief {
  id: number;
  title: string;
  category: VacancyCategory;
  trialFormat: TrialFormat;
  status: "OPEN" | "CLOSED";
  isPrivate: boolean;
}

export interface Vacancy extends VacancyBrief {
  headcount: number;
  /** Показывать на странице «Работа у нас» */
  isPublic: boolean;
  publicText: string | null;
  salaryText: string | null;
  scheduleText: string | null;
  responsibleId: number | null;
  responsible: Person | null;
  notes: string | null;
  closedAt: string | null;
  createdAt: string;
  counts: { total: number; open: number; hired: number; reserve: number };
}

export interface MeetingBrief {
  id: number;
  kind: MeetingKind;
  startsAt: string;
  durationMin: number;
  outcome: MeetingOutcome;
  verdict: Verdict | null;
  confirmed: boolean;
}

export interface Meeting extends MeetingBrief {
  applicantId: number;
  place: string | null;
  topic: string | null;
  interviewers: Person[];
  scores: Record<string, number> | null;
  summary: string | null;
  resultAt: string | null;
}

export interface Applicant {
  id: number;
  fullName: string;
  phone: string | null;
  phoneExtra: string | null;
  vacancyId: number | null;
  vacancy: VacancyBrief | null;
  source: string;
  stage: ApplicantStage;
  responsibleId: number | null;
  responsible: Person | null;
  closeReason: string | null;
  trialSkipReason: string | null;
  doNotInvite: boolean;
  doNotInviteReason: string | null;
  /** Сотрудник, которым человек стал после приёма */
  employeeId: number | null;
  meetings: MeetingBrief[];
  trialPending: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicantFile {
  id: number;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface ApplicantActivity {
  id: number;
  type: "CREATED" | "STAGE_CHANGED" | "COMMENT" | "MEETING_SET" | "MEETING_RESULT" | "EDITED" | "FILE" | "FLAG";
  text: string | null;
  author: Person | null;
  via: "WEB" | "TELEGRAM" | "SYSTEM";
  createdAt: string;
}

export interface RelatedApplicant {
  id: number;
  fullName: string;
  stage: ApplicantStage;
  closeReason: string | null;
  createdAt: string;
  doNotInvite: boolean;
  doNotInviteReason: string | null;
  vacancy: { title: string } | null;
}

export interface ApplicantDetail extends Omit<Applicant, "meetings"> {
  meetings: Meeting[];
  employee: Person | null;
  files: ApplicantFile[];
  activities: ApplicantActivity[];
  related: RelatedApplicant[];
}

export interface ApplicantMeta {
  sources: string[];
  criteria: Record<VacancyCategory, Record<MeetingKind, string[]>>;
  rejectReasons: Record<VacancyCategory, string[]>;
  declineReasons: string[];
  responsibles: Array<{ id: number; name: string; position: string }>;
  interviewers: Array<{ id: number; name: string; position: string }>;
}

export interface ApplicantStats {
  counts: Record<ApplicantStage, number>;
  total: number;
  open: number;
  meetingsToday: number;
  awaitingResult: number;
  openVacancies: number;
  last30Days: { meetings: number; missed: number };
}

export interface ApplicantFilters {
  q?: string;
  stage?: ApplicantStage[];
  vacancyId?: number;
  responsible?: "me" | "none" | number;
  awaitingResult?: boolean;
}

export interface CalendarMeeting extends Meeting {
  applicant: Pick<Applicant, "id" | "fullName" | "phone" | "phoneExtra" | "stage" | "closeReason" | "doNotInvite" | "employeeId" | "vacancyId" | "vacancy">;
}

/** Своё дело в журнале: урок, делегация. Занимает время, к соискателям не относится */
export interface AgendaNote {
  id: number;
  title: string;
  startsAt: string;
  durationMin: number;
  confirmed: boolean;
  comment: string | null;
}
export type AgendaNotePayload = Partial<Pick<AgendaNote, "title" | "startsAt" | "durationMin" | "confirmed" | "comment">>;

/** Человек без встречи: отклик с сайта или внесён вручную */
export interface IncomingApplicant extends Pick<Applicant, "id" | "fullName" | "phone" | "phoneExtra" | "stage" | "closeReason" | "doNotInvite" | "employeeId" | "vacancyId" | "vacancy" | "source" | "createdAt"> {
  note: string | null;
  files: ApplicantFile[];
  previous: { id: number; fullName: string; stage: ApplicantStage; closeReason: string | null; doNotInvite: boolean } | null;
}

interface AnalyticsGroup {
  label: string;
  total: number;
  open: number;
  came: number;
  hired: number;
}
export interface ApplicantAnalytics {
  total: number;
  funnel: { invited: number; came: number; tried: number; hired: number };
  meetings: {
    held: number; noShow: number; cancelled: number; moved: number; noResult: number;
    confirmed: { held: number; noShow: number };
    unconfirmed: { held: number; noShow: number };
  };
  sources: AnalyticsGroup[];
  vacancies: AnalyticsGroup[];
  rejectReasons: Array<{ label: string; count: number }>;
  declineReasons: Array<{ label: string; count: number }>;
}

/** Урок недельного расписания: на нём можно провести пробный */
export interface WeekLesson {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  subject: string;
  classes: string[];
  room: string | null;
  teacher: { id: number; name: string } | null;
}

export interface HirePayload {
  lastName: string;
  firstName: string;
  middleName: string | null;
  position: string;
  rate: number;
  hireDate: string;
  createOrder: boolean;
  trialSkipReason?: string;
  existingEmployeeId?: number;
  allowNamesake?: boolean;
}

export interface HireResult {
  applicant: ApplicantDetail;
  order: { id: number; number: string } | null;
  filledVacancy: { id: number; title: string } | null;
}

/** Итог одним выбором в журнале */
export type QuickResult = "FIT" | "UNSURE" | "NOT_FIT" | "NO_SHOW" | "CANCELLED" | "DECLINED" | "HIRED";

export interface CalendarData {
  meetings: CalendarMeeting[];
  notes: AgendaNote[];
  busy: Array<{ startsAt: string; durationMin: number }>;
  lessons: Array<{ employeeId: number; dayOfWeek: number; startTime: string; endTime: string; title: string }>;
}

export interface BusyInterviewer {
  employeeId: number;
  name: string;
  messages: string[];
}

export interface ApplicantPayload {
  fullName?: string;
  phone?: string | null;
  phoneExtra?: string | null;
  vacancyId?: number | null;
  source?: string;
  responsibleId?: number | null;
  comment?: string | null;
  stage?: ApplicantStage;
  closeReason?: string | null;
  trialSkipReason?: string | null;
  doNotInvite?: boolean;
  doNotInviteReason?: string | null;
  /** Сразу со встречей — строка журнала */
  meeting?: MeetingPayload;
  fromNoteId?: number;
}

export interface MeetingPayload {
  kind: MeetingKind;
  startsAt: string;
  durationMin: number;
  place?: string | null;
  topic?: string | null;
  confirmed?: boolean;
  interviewerIds: number[];
  summary?: string | null;
}

export interface MeetingResultPayload {
  outcome: Exclude<MeetingOutcome, "PLANNED">;
  verdict?: Verdict | null;
  scores?: Record<string, number> | null;
  summary?: string | null;
  newStartsAt?: string;
  nextStage?: ApplicantStage;
  closeReason?: string | null;
  trialSkipReason?: string | null;
}

export type VacancyPayload = Partial<
  Pick<Vacancy, "title" | "category" | "trialFormat" | "headcount" | "isPublic" | "publicText" | "salaryText" | "scheduleText" | "status" | "isPrivate" | "responsibleId" | "notes">
>;
