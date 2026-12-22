// src/components/applicants/ApplicantDrawer.tsx
// Карточка соискателя: этап, встречи, сведения, файлы, история
import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { AlertTriangle, Ban, CalendarPlus, Download, FileText, Lock, MessageCircle, Paperclip, Phone, RotateCcw, Send, Trash2, UserCheck, X } from "lucide-react";
import { Button } from "../ui/button";
import { Badge } from "../ui/Badge";
import { Spinner } from "../ui/LoadingState";
import { applicantError, applicantsApi, notifyApplicantsChanged } from "../../lib/applicants-api";
import { useAuth } from "../../hooks/useAuth";
import { FULL_ACCESS_ROLES } from "../../lib/modules";
import type { ApplicantDetail, ApplicantMeta, ApplicantPayload, ApplicantStage, HireResult, MeetingKind, Vacancy } from "../../types/applicant";
import { formatPhone, formatRelative, initials, personName, phoneDigits } from "../leads/leadMeta";
import { OPEN_STAGES, STAGE_META, TRIAL_LABELS, formatSize, funnelFor, stageLabel } from "./applicantMeta";
import { HireForm } from "./HireForm";
import { MeetingCard } from "./MeetingCard";
import { MeetingForm, emptyMeeting, meetingPayload, type MeetingDraft } from "./MeetingForm";
import { ReasonPicker } from "./ReasonPicker";
import { RelatedList } from "./RelatedList";

interface Props {
  applicantId: number | null;
  meta: ApplicantMeta | null;
  vacancies: Vacancy[];
  currentEmployeeId?: number;
  /** Открыть сразу на оформлении (из журнала выбрали «Принят») */
  startHire?: boolean;
  onClose: () => void;
  onChanged: () => void;
  onOpen: (id: number) => void;
}

type Pending = { kind: "stage"; stage: ApplicantStage } | { kind: "ban" };
const linkClass = "inline-flex h-8 items-center gap-2 rounded-md border border-border-field bg-surface-primary px-3 text-[13px] font-medium text-text-primary transition-colors hover:bg-bg-inset";
const FILE_ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp";

export function ApplicantDrawer({ applicantId, meta, vacancies, currentEmployeeId, startHire = false, onClose, onChanged, onOpen }: Props) {
  const [applicant, setApplicant] = useState<ApplicantDetail | null>(null);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const [meetingDraft, setMeetingDraft] = useState<MeetingDraft | null>(null);
  const [hiring, setHiring] = useState(false);
  const [comment, setComment] = useState("");
  const { user } = useAuth();
  const canOpenEmployees = Boolean(user && (FULL_ACCESS_ROLES.includes(user.role) || user.role === "ADMIN"));
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneExtra, setPhoneExtra] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const isOpen = applicantId !== null;

  const show = useCallback((data: ApplicantDetail) => {
    setApplicant(data);
    setName(data.fullName);
    setPhone(data.phone ? formatPhone(data.phone) : "");
    setPhoneExtra(data.phoneExtra ? formatPhone(data.phoneExtra) : "");
  }, []);

  const load = useCallback(async () => {
    if (applicantId === null) return;
    try {
      show(await applicantsApi.get(applicantId));
    } catch (error) {
      toast.error("Не удалось открыть карточку", { description: applicantError(error) });
      onClose();
    }
  }, [applicantId, onClose, show]);

  useEffect(() => {
    setApplicant(null);
    setPending(null);
    setMeetingDraft(null);
    setHiring(startHire);
    setComment("");
    setConfirmDelete(false);
    void load();
    // startHire важен только в момент открытия карточки
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const changed = () => {
    onChanged();
    notifyApplicantsChanged();
  };

  /** Выполняет действие и перечитывает карточку; false — если не получилось */
  const run = async (action: () => Promise<unknown>, message?: string): Promise<boolean> => {
    setSaving(true);
    try {
      await action();
      if (message) toast.success(message);
      await load();
      changed();
      return true;
    } catch (error) {
      toast.error("Не сохранено", { description: applicantError(error) });
      return false;
    } finally {
      setSaving(false);
    }
  };
  const save = (payload: ApplicantPayload, message?: string) => run(() => applicantsApi.update(applicant!.id, payload), message);

  const askStage = (stage: ApplicantStage) => {
    if (!applicant || stage === applicant.stage) return;
    if (stage === "HIRED") return setHiring(true);
    const needsReason = stage === "REJECTED" || stage === "DECLINED" || (stage === "DECISION" && applicant.trialPending);
    if (needsReason) {
      setReason("");
      setPending({ kind: "stage", stage });
    } else void save({ stage }, stageLabel(stage, applicant.vacancy));
  };

  const confirmPending = async () => {
    if (!pending) return;
    const text = reason.trim();
    if (!text) return toast.error("Укажите причину");
    const payload: ApplicantPayload =
      pending.kind === "ban"
        ? { doNotInvite: true, doNotInviteReason: text }
        : pending.stage === "REJECTED" || pending.stage === "DECLINED"
        ? { stage: pending.stage, closeReason: text }
        : { stage: pending.stage, trialSkipReason: text };
    if (await save(payload, "Сохранено")) setPending(null);
  };

  const startMeeting = () => {
    if (!applicant) return;
    const format = applicant.vacancy?.trialFormat;
    const interviewed = applicant.meetings.some((m) => m.kind === "INTERVIEW" && m.outcome === "ATTENDED");
    const kind: MeetingKind = applicant.trialPending && (interviewed || applicant.stage === "TRIAL") ? (format === "DAY" ? "TRIAL_DAY" : "TRIAL_LESSON") : "INTERVIEW";
    setMeetingDraft(emptyMeeting(kind, "", currentEmployeeId ? [currentEmployeeId] : []));
  };

  const hired = ({ applicant: saved, order, filledVacancy }: HireResult) => {
    setHiring(false);
    show(saved);
    scroller.current?.scrollTo({ top: 0 });
    changed();
    toast.success("Человек принят", { description: order ? `Черновик приказа № ${order.number} ждёт в «Документах»` : undefined });
    if (filledVacancy) {
      toast(`По вакансии «${filledVacancy.title}» все места заняты`, {
        duration: 15000,
        action: { label: "Закрыть вакансию", onClick: () => void run(() => applicantsApi.updateVacancy(filledVacancy.id, { status: "CLOSED" }), "Вакансия закрыта") },
      });
    }
  };

  const upload = async (file?: File) => {
    if (!file || !applicant) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("Файл больше 10 МБ");
    await run(() => applicantsApi.uploadFile(applicant.id, file), "Файл добавлен");
    if (fileInput.current) fileInput.current.value = "";
  };

  const digits = applicant?.phone ? phoneDigits(applicant.phone) : "";
  const contactsChanged = applicant
    ? name.trim() !== applicant.fullName ||
      phoneDigits(phone) !== phoneDigits(applicant.phone ?? "") ||
      phoneDigits(phoneExtra) !== phoneDigits(applicant.phoneExtra ?? "")
    : false;
  const steps = applicant ? funnelFor(applicant) : [];
  const closed = applicant ? !OPEN_STAGES.includes(applicant.stage) : false;
  const category = applicant?.vacancy?.category ?? "TEACHING";

  return (
    <div
      className={clsx("fixed inset-0 z-50 transition-opacity duration-300", isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none")}
      role="dialog"
      aria-modal="true"
      aria-hidden={!isOpen}
      aria-label={applicant ? applicant.fullName : "Соискатель"}
    >
      <div className="fixed inset-0 bg-[rgba(24,20,30,0.42)] backdrop-blur-[3px]" onClick={onClose} />
      <div className={clsx("mezon-drawer", isOpen ? "translate-x-0" : "translate-x-full")}>
        {!applicant ? (
          <div className="flex flex-1 items-center justify-center">{isOpen ? <Spinner size="lg" /> : null}</div>
        ) : (
          <>
            <div className="mezon-drawer__hero pb-4">
              <button type="button" onClick={onClose} className="mezon-icon-btn mezon-drawer__close" aria-label="Закрыть" title="Закрыть (Esc)">
                <X className="h-[18px] w-[18px]" />
              </button>
              <div className="flex items-start gap-4 pr-10">
                <div className="mezon-drawer__avatar">{initials(applicant.fullName)}</div>
                <div className="min-w-0 flex-1">
                  <h2 className="mezon-drawer__name">{applicant.fullName}</h2>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-text-secondary">
                    <Badge variant={STAGE_META[applicant.stage].badge}>{stageLabel(applicant.stage, applicant.vacancy)}</Badge>
                    <span>{applicant.vacancy?.title ?? "Вакансия не указана"}</span>
                    {applicant.vacancy?.isPrivate && <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" /> закрытая</span>}
                  </div>
                </div>
              </div>
              {applicant.phone && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <a className={clsx(linkClass, "tabular-nums")} href={`tel:${applicant.phone}`}><Phone className="h-4 w-4" /> {formatPhone(applicant.phone)}</a>
                  <a className={linkClass} href={`https://t.me/+${digits}`} target="_blank" rel="noopener noreferrer"><Send className="h-4 w-4" /> Telegram</a>
                  <a className={linkClass} href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" /> WhatsApp</a>
                </div>
              )}
            </div>

            <div ref={scroller} className="mezon-scrollbar flex-1 space-y-6 overflow-y-auto px-6 py-5">
              {applicant.doNotInvite && (
                <div className="flex items-start gap-2 rounded-lg bg-tint-red px-3 py-2.5 text-[13px] text-[var(--text-danger)]">
                  <Ban className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="flex-1"><b>Не приглашать.</b> {applicant.doNotInviteReason}</span>
                  <button type="button" className="font-medium underline" disabled={saving} onClick={() => save({ doNotInvite: false }, "Отметка снята")}>Снять</button>
                </div>
              )}
              {applicant.related.length > 0 && (
                <section className="mezon-card space-y-2">
                  <p className="flex items-center gap-2 text-[13px] font-semibold text-primary">
                    <AlertTriangle className="h-4 w-4 text-[var(--text-warning)]" /> Уже обращался с этим номером
                  </p>
                  <RelatedList items={applicant.related} onOpen={onOpen} />
                </section>
              )}

              <section className="space-y-3">
                <ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Этап подбора">
                  {steps.map((stage, index) => {
                    const current = steps.indexOf(applicant.stage);
                    const isCurrent = applicant.stage === stage;
                    const reached = current >= index;
                    return (
                      <li key={stage}>
                        <button type="button" disabled={saving || isCurrent} aria-current={isCurrent ? "step" : undefined} title={STAGE_META[stage].hint} onClick={() => askStage(stage)} className="group block w-full rounded-md py-1 text-left disabled:cursor-default">
                          <span className={clsx("block h-[5px] rounded-full transition-colors", reached ? (applicant.stage === "HIRED" ? "bg-[var(--color-green)]" : "bg-accent") : "bg-fill-tertiary group-hover:bg-accent/30")} />
                          <span className={clsx("mt-1.5 block truncate text-[12px]", isCurrent ? "font-semibold text-primary" : reached ? "text-text-secondary" : "text-text-tertiary")}>{stageLabel(stage, applicant.vacancy)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <div className="flex flex-wrap items-center gap-2">
                  {closed && applicant.stage !== "HIRED" ? (
                    <>
                      <Badge variant={STAGE_META[applicant.stage].badge}>{STAGE_META[applicant.stage].label}</Badge>
                      {applicant.closeReason && <span className="text-[13px] text-text-secondary">{applicant.closeReason}</span>}
                      <Button size="sm" variant="ghost" className="ml-auto" disabled={saving} onClick={() => save({ stage: "CONTACTED" }, "Вернули в работу")}><RotateCcw className="h-4 w-4" /> Вернуть в работу</Button>
                    </>
                  ) : applicant.stage === "HIRED" ? (
                    applicant.employee ? (
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-text-secondary">
                        <span className="inline-flex items-center gap-1.5"><UserCheck className="h-4 w-4 text-[var(--text-success)]" /> Заведён в «Сотрудниках»</span>
                        {canOpenEmployees && <Link className="font-medium text-accent hover:underline" to={`/employees?viewId=${applicant.employee.id}`}>Открыть сотрудника</Link>}
                        <Link className="font-medium text-accent hover:underline" to="/documents?tab=orders">Приказы</Link>
                      </span>
                    ) : hiring ? null : (
                      <Button size="sm" onClick={() => setHiring(true)}><UserCheck className="h-4 w-4" /> Оформить сотрудником</Button>
                    )
                  ) : (
                    <>
                      {!hiring && (applicant.stage === "DECISION" || applicant.stage === "TRIAL") && <Button size="sm" className="mr-2" disabled={saving} onClick={() => setHiring(true)}><UserCheck className="h-4 w-4" /> Принять на работу</Button>}
                      <span className="text-[12px] text-text-tertiary">Закрыть:</span>
                      <Button size="sm" variant="ghost" disabled={saving} onClick={() => askStage("REJECTED")}>Не подошёл</Button>
                      <Button size="sm" variant="ghost" disabled={saving} onClick={() => askStage("DECLINED")}>Отказался сам</Button>
                      <Button size="sm" variant="ghost" disabled={saving} onClick={() => askStage("RESERVE")}>В резерв</Button>
                    </>
                  )}
                </div>
                {applicant.trialSkipReason && <p className="text-[12.5px] text-text-secondary">Без пробного этапа: {applicant.trialSkipReason}</p>}
                {hiring && !applicant.employee && (
                  <HireForm
                    key={applicant.id}
                    applicant={applicant}
                    onCancel={() => setHiring(false)}
                    onHired={hired}
                    onMarkOnly={applicant.stage === "HIRED" ? undefined : async () => {
                      if (await save({ stage: "HIRED" }, "Отмечено: принят")) setHiring(false);
                    }}
                  />
                )}
                {pending && (
                  <div className="mezon-card space-y-3">
                    {pending.kind === "ban" ? (
                      <ReasonPicker key="ban" label="Почему больше не приглашать?" presets={["Не пришёл и не предупредил", "Несколько раз сорвал встречу"]} value={reason} onChange={setReason} />
                    ) : pending.stage === "REJECTED" || pending.stage === "DECLINED" ? (
                      <ReasonPicker key={pending.stage} label={pending.stage === "REJECTED" ? "Почему не подошёл?" : "Почему отказался?"} presets={pending.stage === "REJECTED" ? meta?.rejectReasons[category] ?? [] : meta?.declineReasons ?? []} value={reason} onChange={setReason} />
                    ) : (
                      <label className="block space-y-1.5">
                        <span className="mezon-form-label">По вакансии нужен {TRIAL_LABELS[applicant.vacancy!.trialFormat].toLowerCase()}. Почему решаете без него?</span>
                        <input className="mezon-field" autoFocus value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
                      </label>
                    )}
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Отмена</Button>
                      <Button size="sm" isLoading={saving} onClick={confirmPending}>Сохранить</Button>
                    </div>
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-primary">Встречи</h3>
                  {!meetingDraft && !applicant.doNotInvite && <Button size="sm" variant="outline" onClick={startMeeting}><CalendarPlus className="h-4 w-4" /> Назначить</Button>}
                </div>
                {meetingDraft && (
                  <div className="mezon-card space-y-4">
                    <MeetingForm draft={meetingDraft} onChange={setMeetingDraft} meta={meta} vacancy={applicant.vacancy} />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setMeetingDraft(null)}>Отмена</Button>
                      <Button size="sm" isLoading={saving} disabled={!meetingDraft.startsAt} onClick={async () => {
                        if (await run(() => applicantsApi.createMeeting(applicant.id, meetingPayload(meetingDraft)), "Встреча назначена")) setMeetingDraft(null);
                      }}>Назначить</Button>
                    </div>
                  </div>
                )}
                {applicant.meetings.map((meeting) => (
                  <MeetingCard key={meeting.id} applicant={applicant} meeting={meeting} meta={meta} onSaved={(saved) => {
                    if (saved) show(saved);
                    else void load();
                    changed();
                  }} />
                ))}
                {!applicant.meetings.length && !meetingDraft && <p className="text-[13px] text-text-tertiary">Встреч ещё не было</p>}
              </section>

              <section className="mezon-card grid gap-4 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="mezon-form-label">Имя</span>
                  <input className="mezon-field" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="space-y-1.5">
                  <span className="mezon-form-label">Вакансия</span>
                  <select className="mezon-field" value={applicant.vacancyId ?? ""} disabled={saving} onChange={(e) => save({ vacancyId: e.target.value ? Number(e.target.value) : null }, "Вакансия изменена")}>
                    <option value="">Не указана</option>
                    {vacancies.filter((v) => v.status === "OPEN" || v.id === applicant.vacancyId).map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="mezon-form-label">Телефон</span>
                  <input className="mezon-field" type="tel" value={phone} maxLength={32} onChange={(e) => setPhone(e.target.value)} />
                </label>
                <label className="space-y-1.5">
                  <span className="mezon-form-label">Второй телефон</span>
                  <input className="mezon-field" type="tel" value={phoneExtra} maxLength={32} onChange={(e) => setPhoneExtra(e.target.value)} />
                </label>
                {contactsChanged && (
                  <div className="flex gap-2 sm:col-span-2">
                    <Button size="sm" isLoading={saving} onClick={() => save({ fullName: name.trim(), phone: phone || null, phoneExtra: phoneExtra || null }, "Данные сохранены")}>Сохранить данные</Button>
                    <Button size="sm" variant="ghost" onClick={() => show(applicant)}>Отмена</Button>
                  </div>
                )}
                <label className="space-y-1.5">
                  <span className="mezon-form-label">Ответственный</span>
                  <select className="mezon-field" value={applicant.responsibleId ?? ""} disabled={saving} onChange={(e) => save({ responsibleId: e.target.value ? Number(e.target.value) : null }, "Ответственный изменён")}>
                    <option value="">Не назначен</option>
                    {meta?.responsibles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="mezon-form-label">Откуда узнали</span>
                  <select className="mezon-field" value={applicant.source} disabled={saving} onChange={(e) => save({ source: e.target.value }, "Источник изменён")}>
                    {[...new Set([applicant.source, ...(meta?.sources ?? [])])].map((source) => <option key={source} value={source}>{source}</option>)}
                  </select>
                </label>
              </section>

              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-primary">Резюме и файлы</h3>
                  <Button size="sm" variant="outline" disabled={saving} onClick={() => fileInput.current?.click()}><Paperclip className="h-4 w-4" /> Приложить</Button>
                  <input ref={fileInput} type="file" className="hidden" accept={FILE_ACCEPT} onChange={(e) => void upload(e.target.files?.[0])} />
                </div>
                {applicant.files.map((file) => (
                  <div key={file.id} className="flex items-center gap-3 rounded-lg border border-border-card bg-surface-primary px-3 py-2">
                    <FileText className="h-4 w-4 shrink-0 text-text-tertiary" />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-primary">{file.name} <span className="text-text-tertiary">· {formatSize(file.size)}</span></span>
                    <button type="button" className="mezon-icon-btn" aria-label={`Скачать ${file.name}`} title="Скачать" onClick={() => applicantsApi.downloadFile(file).catch((error) => toast.error("Не удалось скачать", { description: applicantError(error) }))}><Download className="h-4 w-4" /></button>
                    <button type="button" className="mezon-icon-btn" aria-label={`Удалить ${file.name}`} title="Удалить" disabled={saving} onClick={() => window.confirm(`Удалить файл «${file.name}»?`) && void run(() => applicantsApi.removeFile(file.id), "Файл удалён")}><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
                {!applicant.files.length && <p className="text-[13px] text-text-tertiary">PDF, Word или фото до 10 МБ. Видят только те, у кого есть доступ к разделу.</p>}
              </section>

              <section className="space-y-3">
                <h3 className="text-[14px] font-semibold text-primary">История</h3>
                <textarea
                  className="mezon-field min-h-[64px] resize-y"
                  value={comment}
                  maxLength={2000}
                  aria-label="Комментарий"
                  placeholder="Комментарий о работе: опыт, условия, договорённости"
                  onChange={(e) => setComment(e.target.value)}
                />
                <div className="flex justify-end">
                  <Button size="sm" disabled={!comment.trim() || saving} onClick={async () => {
                    if (await run(() => applicantsApi.comment(applicant.id, comment.trim()))) setComment("");
                  }}>Добавить комментарий</Button>
                </div>
                <ol className="space-y-3">
                  {applicant.activities.map((activity) => (
                    <li key={activity.id} className="border-l-2 border-separator pl-3">
                      <p className={clsx("text-[13px]", activity.type === "COMMENT" ? "whitespace-pre-wrap text-primary" : "text-text-secondary")}>{activity.text}</p>
                      <p className="mt-0.5 text-[11.5px] text-text-tertiary">{activity.author ? personName(activity.author) : "Система"} · {formatRelative(activity.createdAt)}</p>
                    </li>
                  ))}
                </ol>
              </section>
            </div>

            <div className="mezon-drawer__footer">
              {confirmDelete ? (
                <>
                  <span className="text-[13px] text-[var(--text-danger)]">Удалить карточку, встречи и файлы навсегда?</span>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>Отмена</Button>
                    <Button variant="destructive" size="sm" isLoading={saving} onClick={async () => {
                      setSaving(true);
                      try {
                        await applicantsApi.remove(applicant.id);
                        toast.success("Карточка удалена");
                        changed();
                        onClose();
                      } catch (error) {
                        toast.error("Не удалось удалить", { description: applicantError(error) });
                      } finally {
                        setSaving(false);
                      }
                    }}>Удалить</Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}><Trash2 className="h-4 w-4" /> Удалить</Button>
                    {!applicant.doNotInvite && <Button variant="ghost" size="sm" onClick={() => { setReason(""); setPending({ kind: "ban" }); }}><Ban className="h-4 w-4" /> Не приглашать</Button>}
                  </div>
                  <Button variant="outline" size="sm" onClick={onClose}>Закрыть</Button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
