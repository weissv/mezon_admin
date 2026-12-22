// src/components/leads/LeadDrawer.tsx
// Карточка заявки: контакты, статус, ответственный, встреча, история и комментарии
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import {
  AlarmClock,
  AlertTriangle,
  CalendarClock,
  Repeat,
  MessageCircle,
  MessageSquareText,
  Pencil,
  Phone,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "../ui/button";
import { Badge } from "../ui/Badge";
import { Spinner } from "../ui/LoadingState";
import { leadsApi, notifyLeadsChanged } from "../../lib/leads-api";
import type {
  ContactMethod,
  LeadActivity,
  LeadAssignee,
  LeadDetail,
  LeadMeta,
  LeadStatus,
  UpdateLeadPayload,
} from "../../types/lead";
import {
  CONTACT_METHOD_LABELS,
  FUNNEL_STEPS,
  NEXT_ACTION_PRESETS,
  initials,
  isOverdue,
  LEAD_STATUS_META,
  QUIZ_TIER_LABELS,
  formatDateTime,
  formatPhone,
  formatRelative,
  personName,
  phoneDigits,
  sourceLabel,
  toLocalInputValue,
} from "./leadMeta";

interface LeadDrawerProps {
  leadId: number | null;
  assignees: LeadAssignee[];
  meta: LeadMeta | null;
  currentEmployeeId?: number;
  onClose: () => void;
  onChanged: () => void;
  onOpenLead: (id: number) => void;
}

const contactLinkClass =
  "inline-flex h-8 items-center gap-2 rounded-md border border-border-field bg-surface-primary px-3 text-[13px] font-medium text-text-primary transition-colors hover:bg-bg-inset";
const preferredContactClass = "border-[var(--accent-border)] bg-accent-tint text-accent hover:bg-[var(--accent-tint-strong)]";

/** Подпись события, если у записи нет своего текста */
const ACTIVITY_FALLBACK: Record<LeadActivity["type"], string> = {
  CREATED: "Заявка создана",
  STATUS_CHANGED: "Этап изменён",
  ASSIGNED: "Назначен ответственный",
  COMMENT: "Комментарий",
  MEETING_SET: "Назначена встреча",
  NEXT_ACTION: "Запланирован следующий шаг",
  REPEAT: "Повторная заявка",
  EDITED: "Данные изменены",
};

const ACTIVITY_ICONS = {
  CREATED: Sparkles,
  STATUS_CHANGED: RefreshCw,
  ASSIGNED: UserRound,
  COMMENT: MessageSquareText,
  MEETING_SET: CalendarClock,
  NEXT_ACTION: AlarmClock,
  REPEAT: Repeat,
  EDITED: Pencil,
} satisfies Record<LeadActivity["type"], unknown>;

export function LeadDrawer({ leadId, assignees, meta, currentEmployeeId, onClose, onChanged, onOpenLead }: LeadDrawerProps) {
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [comment, setComment] = useState("");
  const [meetingDraft, setMeetingDraft] = useState("");
  const [lostDraft, setLostDraft] = useState("");
  const [lostPreset, setLostPreset] = useState("");
  const [nextDraft, setNextDraft] = useState("");
  const [nextNoteDraft, setNextNoteDraft] = useState("");
  const [pendingStatus, setPendingStatus] = useState<LeadStatus | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isOpen = leadId !== null;

  const load = useCallback(async () => {
    if (leadId === null) return;
    setLoading(true);
    try {
      const data = await leadsApi.get(leadId);
      setLead(data);
      setMeetingDraft(toLocalInputValue(data.meetingAt));
      setLostDraft(data.lostReason ?? "");
      setLostPreset("");
      setNextDraft(toLocalInputValue(data.nextActionAt));
      setNextNoteDraft(data.nextActionNote ?? "");
    } catch (error: any) {
      toast.error("Не удалось открыть заявку", { description: error?.message });
      onClose();
    } finally {
      setLoading(false);
    }
  }, [leadId, onClose]);

  useEffect(() => {
    setLead(null);
    setPendingStatus(null);
    setConfirmDelete(false);
    setComment("");
    void load();
  }, [load]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const save = async (payload: UpdateLeadPayload, successMessage?: string) => {
    if (!lead) return false;
    setSaving(true);
    try {
      await leadsApi.update(lead.id, payload);
      if (successMessage) toast.success(successMessage);
      await load();
      onChanged();
      notifyLeadsChanged();
      return true;
    } catch (error: any) {
      toast.error("Не сохранено", { description: error?.message });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (status: LeadStatus) => {
    if (!lead || status === lead.status) return;
    // Для отказа и встречи нужны дополнительные данные
    if (status === "LOST" || (status === "MEETING_SCHEDULED" && !lead.meetingAt)) {
      setPendingStatus(status);
      return;
    }
    await save({ status }, `Статус: ${LEAD_STATUS_META[status].label}`);
  };

  const confirmPendingStatus = async () => {
    if (!pendingStatus) return;
    if (pendingStatus === "LOST") {
      const reason = lostPreset && lostPreset !== "other" ? lostPreset : lostDraft.trim();
      if (!reason) return toast.error("Укажите причину отказа");
      if (await save({ status: "LOST", lostReason: reason }, "Заявка закрыта: отказ")) setPendingStatus(null);
    } else {
      if (!meetingDraft) return toast.error("Укажите дату и время встречи");
      if (await save({ status: "MEETING_SCHEDULED", meetingAt: new Date(meetingDraft).toISOString() }, "Встреча назначена"))
        setPendingStatus(null);
    }
  };

  const saveMeeting = async () => {
    await save({ meetingAt: meetingDraft ? new Date(meetingDraft).toISOString() : null }, meetingDraft ? "Встреча сохранена" : "Встреча отменена");
  };

  const saveNextAction = async (at: Date | null, note?: string) => {
    const text = (note ?? nextNoteDraft).trim();
    await save(
      { nextActionAt: at ? at.toISOString() : null, nextActionNote: at ? text || "Перезвонить" : null },
      at ? "Следующий шаг сохранён" : "Следующий шаг снят"
    );
  };

  const addComment = async () => {
    if (!lead || !comment.trim()) return;
    setSaving(true);
    try {
      await leadsApi.comment(lead.id, comment.trim());
      setComment("");
      await load();
      onChanged();
    } catch (error: any) {
      toast.error("Комментарий не добавлен", { description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!lead) return;
    setSaving(true);
    try {
      await leadsApi.remove(lead.id);
      toast.success(`Заявка #${lead.id} удалена`);
      onChanged();
      notifyLeadsChanged();
      onClose();
    } catch (error: any) {
      toast.error("Не удалось удалить", { description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  const digits = lead ? phoneDigits(lead.phone) : "";
  const meetingChanged = lead ? meetingDraft !== toLocalInputValue(lead.meetingAt) : false;
  const nextChanged = lead
    ? nextDraft !== toLocalInputValue(lead.nextActionAt) || nextNoteDraft !== (lead.nextActionNote ?? "")
    : false;
  const isOpenLead = lead ? !["ENROLLED", "LOST", "SPAM"].includes(lead.status) : false;

  return (
    <div
      className={clsx(
        "fixed inset-0 z-50 transition-opacity duration-300",
        isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
      )}
      role="dialog"
      aria-modal="true"
      aria-label={lead ? `Заявка #${lead.id}` : "Заявка"}
    >
      <div className="fixed inset-0 bg-[rgba(24,20,30,0.42)] backdrop-blur-[3px]" onClick={onClose} />
      <div className={clsx("mezon-drawer", isOpen ? "translate-x-0" : "translate-x-full")}>
        {!lead ? (
          <div className="flex flex-1 items-center justify-center">{loading ? <Spinner size="lg" /> : null}</div>
        ) : (
          <>
            <div className="mezon-drawer__hero">
              <button type="button" onClick={onClose} className="mezon-icon-btn mezon-drawer__close" aria-label="Закрыть" title="Закрыть (Esc)">
                <X className="h-[18px] w-[18px]" />
              </button>
              <div className="flex items-start gap-4 pr-10">
                <div className="mezon-drawer__avatar">{initials(lead.parentName)}</div>
                <div className="min-w-0 flex-1">
                  <h2 className="mezon-drawer__name">{lead.parentName}</h2>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-text-secondary">
                    <Badge variant={LEAD_STATUS_META[lead.status].badge}>{LEAD_STATUS_META[lead.status].label}</Badge>
                    <span>Заявка #{lead.id}</span>
                    <span className="text-text-tertiary">{formatDateTime(lead.createdAt)}</span>
                    {lead.grade ? <span>{lead.grade} класс</span> : null}
                    {lead.repeatCount > 0 ? (
                      <Badge variant="warning" title={lead.lastRepeatAt ? `Последний раз: ${formatDateTime(lead.lastRepeatAt)}` : undefined}>
                        <Repeat className="h-3 w-3" /> Писал(а) повторно: {lead.repeatCount}
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Быстрая связь */}
              <div className="mt-4 flex flex-wrap gap-2">
                {([
                  { method: "call", href: `tel:${lead.phone}`, icon: Phone, label: formatPhone(lead.phone), external: false },
                  { method: "telegram", href: `https://t.me/+${digits}`, icon: Send, label: "Telegram", external: true },
                  { method: "whatsapp", href: `https://wa.me/${digits}`, icon: MessageCircle, label: "WhatsApp", external: true },
                ] as const).map((item) => {
                  const preferred = lead.contactMethod === item.method;
                  return (
                    <a
                      key={item.method}
                      href={item.href}
                      {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                      className={clsx(contactLinkClass, preferred && preferredContactClass, item.method === "call" && "tabular-nums")}
                      title={preferred ? "Родителю так удобнее" : undefined}
                    >
                      <item.icon className="h-4 w-4" /> {item.label}
                      {preferred ? <span className="text-[11.5px] font-normal opacity-80">· удобнее</span> : null}
                    </a>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto mezon-scrollbar px-6 py-5 space-y-5">
              {/* Статус */}
              <section className="space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="mezon-form-label mb-0">Этап</p>
                  <p className="text-[12px] text-text-tertiary">{LEAD_STATUS_META[lead.status].hint}</p>
                </div>
                <ol className="grid grid-cols-5 gap-1.5" aria-label="Воронка заявки">
                  {FUNNEL_STEPS.map((status, index) => {
                    const current = FUNNEL_STEPS.indexOf(lead.status);
                    const reached = current >= index;
                    const isCurrent = lead.status === status;
                    const enrolled = lead.status === "ENROLLED";
                    return (
                      <li key={status}>
                        <button
                          type="button"
                          disabled={saving || isCurrent}
                          aria-current={isCurrent ? "step" : undefined}
                          title={isCurrent ? LEAD_STATUS_META[status].hint : `Перевести: ${LEAD_STATUS_META[status].label}`}
                          onClick={() => changeStatus(status)}
                          className="group block w-full rounded-md pb-1 pt-1 text-left disabled:cursor-default"
                        >
                          <span
                            className={clsx(
                              "block h-[5px] rounded-full transition-colors",
                              reached
                                ? enrolled
                                  ? "bg-[var(--color-green,#1E8A5A)]"
                                  : "bg-accent"
                                : "bg-fill-tertiary group-hover:bg-accent/30"
                            )}
                          />
                          <span
                            className={clsx(
                              "mt-1.5 block truncate text-[12px]",
                              isCurrent
                                ? "font-semibold text-primary"
                                : reached
                                ? "text-text-secondary"
                                : "text-text-tertiary group-hover:text-text-secondary"
                            )}
                          >
                            {LEAD_STATUS_META[status].step}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <div className="flex flex-wrap items-center gap-2">
                  {lead.status === "LOST" || lead.status === "SPAM" ? (
                    <>
                      <Badge variant={LEAD_STATUS_META[lead.status].badge}>{LEAD_STATUS_META[lead.status].label}</Badge>
                      {lead.status === "LOST" && lead.lostReason ? (
                        <span className="text-[13px] text-text-secondary">{lead.lostReason}</span>
                      ) : null}
                      <Button size="sm" variant="ghost" className="ml-auto" disabled={saving} onClick={() => changeStatus("CONTACTED")}>
                        <RotateCcw className="h-4 w-4" /> Вернуть в работу
                      </Button>
                    </>
                  ) : (
                    <>
                      <span className="text-[12px] text-text-tertiary">Закрыть заявку:</span>
                      <Button size="sm" variant="ghost" disabled={saving} onClick={() => changeStatus("LOST")}>
                        Отказ
                      </Button>
                      <Button size="sm" variant="ghost" disabled={saving} onClick={() => changeStatus("SPAM")}>
                        Спам
                      </Button>
                    </>
                  )}
                </div>

                {pendingStatus && (
                  <div className="mezon-card space-y-3">
                    {pendingStatus === "LOST" ? (
                      <>
                        <p className="mezon-form-label">Почему отказались?</p>
                        <div className="mezon-filter-chips" role="radiogroup" aria-label="Причина отказа">
                          {[...(meta?.lostReasons ?? []), "other"].map((reason) => (
                            <button
                              key={reason}
                              type="button"
                              role="radio"
                              aria-checked={lostPreset === reason}
                              className={clsx("mezon-filter-chip", lostPreset === reason && "mezon-filter-chip--active")}
                              onClick={() => setLostPreset(reason)}
                            >
                              {reason === "other" ? "Другое…" : reason}
                            </button>
                          ))}
                        </div>
                        {(lostPreset === "other" || !meta?.lostReasons?.length) && (
                          <input
                            id="lead-lost"
                            className="mezon-field"
                            value={lostDraft}
                            maxLength={500}
                            autoFocus
                            aria-label="Своя причина отказа"
                            placeholder="Например: переезжают в другой район"
                            onChange={(event) => setLostDraft(event.target.value)}
                          />
                        )}
                      </>
                    ) : (
                      <>
                        <label className="mezon-form-label" htmlFor="lead-meeting-new">Когда встреча?</label>
                        <input
                          id="lead-meeting-new"
                          type="datetime-local"
                          className="mezon-field"
                          value={meetingDraft}
                          autoFocus
                          onChange={(event) => setMeetingDraft(event.target.value)}
                        />
                      </>
                    )}
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setPendingStatus(null)}>Отмена</Button>
                      <Button size="sm" isLoading={saving} onClick={confirmPendingStatus}>Сохранить</Button>
                    </div>
                  </div>
                )}

              </section>

              {/* Ответственный и встреча */}
              <section className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="mezon-form-label" htmlFor="lead-assignee">Ответственный</label>
                  <select
                    id="lead-assignee"
                    className="mezon-field"
                    value={lead.assigneeId ?? ""}
                    disabled={saving}
                    onChange={(event) =>
                      save(
                        { assigneeId: event.target.value ? Number(event.target.value) : null },
                        event.target.value ? "Ответственный назначен" : "Ответственный снят"
                      )
                    }
                  >
                    <option value="">Не назначен</option>
                    {assignees.map((assignee) => (
                      <option key={assignee.id} value={assignee.id}>
                        {assignee.name}{assignee.id === currentEmployeeId ? " (я)" : ""}
                      </option>
                    ))}
                  </select>
                  {!lead.assigneeId && currentEmployeeId && assignees.some((a) => a.id === currentEmployeeId) && (
                    <button type="button" className="text-[12.5px] font-medium text-accent hover:underline" onClick={() => save({ assigneeId: currentEmployeeId }, "Заявка ваша")}>
                      Взять себе
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="mezon-form-label" htmlFor="lead-meeting">Встреча</label>
                  <input
                    id="lead-meeting"
                    type="datetime-local"
                    className="mezon-field"
                    value={meetingDraft}
                    disabled={saving}
                    onChange={(event) => setMeetingDraft(event.target.value)}
                  />
                  {meetingChanged && !pendingStatus && (
                    <div className="flex gap-2">
                      <Button size="sm" isLoading={saving} onClick={saveMeeting}>{meetingDraft ? "Сохранить встречу" : "Отменить встречу"}</Button>
                      <Button size="sm" variant="ghost" onClick={() => setMeetingDraft(toLocalInputValue(lead.meetingAt))}>Сброс</Button>
                    </div>
                  )}
                </div>
              </section>

              {/* Следующий шаг */}
              {isOpenLead && (
                <section
                  className={clsx(
                    "mezon-card space-y-3",
                    isOverdue(lead.nextActionAt) && "border-[var(--text-danger)]"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-[13.5px] font-semibold text-primary">
                      <AlarmClock className="h-4 w-4" /> Следующий шаг
                    </p>
                    {lead.nextActionAt ? (
                      <span className={clsx("text-[12.5px]", isOverdue(lead.nextActionAt) ? "font-medium text-[var(--text-danger)]" : "text-text-secondary")}>
                        {isOverdue(lead.nextActionAt) ? "Просрочено · " : ""}{formatDateTime(lead.nextActionAt)}
                      </span>
                    ) : (
                      <span className="text-[12.5px] text-[var(--text-warning)]">Не запланирован</span>
                    )}
                  </div>
                  <input
                    className="mezon-field"
                    placeholder="Что сделать: перезвонить, отправить программу, уточнить класс…"
                    value={nextNoteDraft}
                    maxLength={300}
                    onChange={(event) => setNextNoteDraft(event.target.value)}
                    aria-label="Что сделать"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    {NEXT_ACTION_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={saving}
                        className="mezon-filter-chip"
                        onClick={() => saveNextAction(preset.at())}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <input
                      type="datetime-local"
                      className="mezon-field w-auto"
                      value={nextDraft}
                      onChange={(event) => setNextDraft(event.target.value)}
                      aria-label="Дата и время следующего шага"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {nextChanged && (
                      <Button size="sm" isLoading={saving} onClick={() => saveNextAction(nextDraft ? new Date(nextDraft) : null)}>
                        Сохранить шаг
                      </Button>
                    )}
                    {lead.nextActionAt && (
                      <Button size="sm" variant="ghost" disabled={saving} onClick={() => saveNextAction(null)}>
                        Выполнено / снять
                      </Button>
                    )}
                  </div>
                </section>
              )}

              {/* Сведения */}
              <section className="mezon-card">
                <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2">
                  <Fact label="Источник" value={`${sourceLabel(lead.source)}${lead.channel === "MANUAL" ? " · внесена вручную" : ""}`} />
                  {lead.formAnswers && <Fact label="Ответы в форме" value={lead.formAnswers} />}
                  <Fact label="Ребёнок" value={lead.childName || "—"} />
                  <div className="min-w-0">
                    <dt className="text-[12px] text-text-tertiary">Удобный способ связи</dt>
                    <dd className="mt-0.5">
                      <select
                        className="mezon-field h-8 py-0"
                        value={lead.contactMethod ?? ""}
                        disabled={saving}
                        aria-label="Удобный способ связи"
                        onChange={(event) =>
                          save({ contactMethod: (event.target.value || null) as ContactMethod | null }, "Способ связи сохранён")
                        }
                      >
                        <option value="">Не указан</option>
                        {Object.entries(CONTACT_METHOD_LABELS).map(([key, label]) => (
                          <option key={key} value={key}>{label}</option>
                        ))}
                      </select>
                    </dd>
                  </div>
                  <Fact
                    label="Квиз о ценностях"
                    value={
                      lead.quizScore !== null && lead.quizMax
                        ? `${lead.quizScore} из ${lead.quizMax}${lead.quizTier ? ` · ${QUIZ_TIER_LABELS[lead.quizTier] ?? lead.quizTier}` : ""}`
                        : "Не проходил"
                    }
                  />
                  <Fact label="Первый ответ" value={lead.firstResponseAt ? formatDateTime(lead.firstResponseAt) : "Ещё не было"} />
                  {(lead.utmSource || lead.utmCampaign) && (
                    <Fact label="Реклама (UTM)" value={[lead.utmSource, lead.utmMedium, lead.utmCampaign, lead.utmContent].filter(Boolean).join(" / ")} />
                  )}
                  {lead.referrer && <Fact label="Пришёл с" value={lead.referrer} />}
                  {lead.consentAt && <Fact label="Согласие на обработку ПД" value={formatDateTime(lead.consentAt)} />}
                </dl>
              </section>

              {/* Повторные обращения */}
              {lead.related.length > 0 && (
                <section className="mezon-card space-y-2">
                  <p className="flex items-center gap-2 text-[13px] font-semibold text-primary">
                    <AlertTriangle className="h-4 w-4 text-[var(--text-warning)]" />
                    Ещё {lead.related.length} {lead.related.length === 1 ? "заявка" : "заявки"} с этим номером
                  </p>
                  <ul className="space-y-1">
                    {lead.related.map((item) => (
                      <li key={item.id}>
                        <button type="button" className="text-[13px] text-accent hover:underline" onClick={() => onOpenLead(item.id)}>
                          #{item.id} · {formatDateTime(item.createdAt)} · {LEAD_STATUS_META[item.status].label} · {sourceLabel(item.source)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* История и комментарии */}
              <section className="space-y-3">
                <p className="mezon-form-label">История</p>
                <div className="flex gap-2">
                  <textarea
                    className="mezon-field min-h-[64px] resize-y"
                    placeholder="Комментарий: о чём договорились, что важно для семьи…"
                    value={comment}
                    maxLength={2000}
                    onChange={(event) => setComment(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void addComment();
                    }}
                  />
                </div>
                <div className="flex justify-end">
                  <Button size="sm" disabled={!comment.trim()} isLoading={saving && Boolean(comment.trim())} onClick={addComment}>
                    Добавить комментарий
                  </Button>
                </div>
                <ol className="space-y-3">
                  {lead.activities.map((activity) => {
                    const Icon = ACTIVITY_ICONS[activity.type] ?? Pencil;
                    return (
                      <li key={activity.id} className="flex gap-3">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-fill-tertiary text-text-secondary">
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={clsx("text-[13px] text-primary", activity.type === "COMMENT" && "whitespace-pre-wrap")}>
                            {activity.text || ACTIVITY_FALLBACK[activity.type]}
                          </p>
                          <p className="mt-0.5 text-[11.5px] text-text-tertiary">
                            {activity.author ? personName(activity.author) : activity.via === "SYSTEM" ? "Система" : "—"}
                            {activity.via === "TELEGRAM" ? " · из Telegram" : ""} · {formatRelative(activity.createdAt)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </div>

            <div className="mezon-drawer__footer">
              {confirmDelete ? (
                <>
                  <span className="text-[13px] text-[var(--text-danger)]">Удалить заявку и все персональные данные?</span>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>Отмена</Button>
                    <Button variant="destructive" size="sm" isLoading={saving} onClick={remove}>Удалить</Button>
                  </div>
                </>
              ) : (
                <>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
                    <Trash2 className="h-4 w-4" /> Удалить
                  </Button>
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

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-text-tertiary">{label}</dt>
      <dd className="mt-0.5 break-words text-primary">{value}</dd>
    </div>
  );
}
