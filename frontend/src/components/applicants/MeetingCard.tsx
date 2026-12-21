// src/components/applicants/MeetingCard.tsx
// Встреча в карточке соискателя: сведения, правка, итог
import { useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { CalendarClock, Check, Pencil, Trash2 } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { ApplicantDetail, ApplicantMeta, Meeting, MeetingResultPayload } from "../../types/applicant";
import { formatDateTime, shortPersonName } from "../leads/leadMeta";
import { KIND_LABELS, OUTCOME_META, VERDICT_META, awaitsResult } from "./applicantMeta";
import { MeetingForm, draftFromMeeting, meetingPayload, type MeetingDraft } from "./MeetingForm";
import { MeetingResultForm } from "./MeetingResultForm";

interface Props {
  applicant: ApplicantDetail;
  meeting: Meeting;
  meta: ApplicantMeta | null;
  onSaved: (applicant?: ApplicantDetail) => void;
}

export function MeetingCard({ applicant, meeting, meta, onSaved }: Props) {
  const [mode, setMode] = useState<"view" | "edit" | "result">("view");
  const [initialOutcome, setInitialOutcome] = useState<MeetingResultPayload["outcome"] | undefined>();
  const [draft, setDraft] = useState<MeetingDraft>(() => draftFromMeeting(meeting));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const waiting = awaitsResult(meeting);
  const planned = meeting.outcome === "PLANNED";
  const started = new Date(meeting.startsAt).getTime() <= Date.now();

  const run = async (action: () => Promise<unknown>, message: string) => {
    setSaving(true);
    try {
      await action();
      toast.success(message);
      setMode("view");
      onSaved();
    } catch (error) {
      toast.error("Не сохранено", { description: applicantError(error) });
    } finally {
      setSaving(false);
    }
  };

  const openResult = (outcome?: MeetingResultPayload["outcome"]) => {
    setInitialOutcome(outcome);
    setMode("result");
  };

  return (
    <article className={clsx("mezon-card space-y-3", waiting && "border-[var(--color-orange)]")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[13.5px] font-semibold text-primary">
            <CalendarClock className="h-4 w-4 shrink-0" /> {KIND_LABELS[meeting.kind]}
            <span className="font-normal tabular-nums text-text-secondary">{formatDateTime(meeting.startsAt)}</span>
          </p>
          <p className="mt-1 text-[12.5px] text-text-secondary">
            {[meeting.topic, meeting.place, meeting.interviewers.map(shortPersonName).join(", ")].filter(Boolean).join(" · ") || "Место и собеседующий не указаны"}
          </p>
        </div>
        {meeting.outcome === "ATTENDED" && meeting.verdict ? (
          <Badge variant={VERDICT_META[meeting.verdict].badge}>{VERDICT_META[meeting.verdict].label}</Badge>
        ) : planned ? (
          waiting ? <Badge variant="warning">Ждёт итога</Badge> : <Badge variant={meeting.confirmed ? "success" : "outline"}>{meeting.confirmed ? "Подтверждено" : "Не подтверждено"}</Badge>
        ) : (
          <Badge variant={OUTCOME_META[meeting.outcome].badge}>{OUTCOME_META[meeting.outcome].label}</Badge>
        )}
      </div>

      {meeting.summary && mode !== "result" && <p className="whitespace-pre-wrap text-[13px] text-primary">{meeting.summary}</p>}
      {meeting.scores && mode !== "result" && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-text-secondary">
          {Object.entries(meeting.scores).map(([name, value]) => <span key={name}>{name}: <b className="text-primary">{value}</b></span>)}
        </p>
      )}

      {mode === "view" && (
        <div className="flex flex-wrap items-center gap-2">
          {planned && started && (
            <>
              <Button size="sm" onClick={() => openResult("ATTENDED")}>Пришёл</Button>
              <Button size="sm" variant="outline" onClick={() => openResult("NO_SHOW")}>Не пришёл</Button>
            </>
          )}
          {planned && !started && !meeting.confirmed && (
            <Button size="sm" variant="outline" isLoading={saving} onClick={() => run(() => applicantsApi.updateMeeting(meeting.id, { confirmed: true }), "Отмечено: придёт")}>
              <Check className="h-4 w-4" /> Подтвердил
            </Button>
          )}
          {planned && <Button size="sm" variant="ghost" onClick={() => openResult(started ? "RESCHEDULED" : undefined)}>{started ? "Перенести" : "Перенос или отмена"}</Button>}
          {!planned && meeting.outcome !== "RESCHEDULED" && <Button size="sm" variant="ghost" onClick={() => openResult()}>Изменить итог</Button>}
          {confirmDelete ? (
            <span className="ml-auto flex items-center gap-2 text-[12.5px]">
              Удалить встречу?
              <Button size="sm" variant="destructive" isLoading={saving} onClick={() => run(() => applicantsApi.removeMeeting(meeting.id), "Встреча удалена")}>Да</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Нет</Button>
            </span>
          ) : (
            <span className="ml-auto flex">
              {planned && (
                <button type="button" className="mezon-icon-btn" aria-label="Изменить встречу" title="Изменить" onClick={() => { setDraft(draftFromMeeting(meeting)); setMode("edit"); }}>
                  <Pencil className="h-4 w-4" />
                </button>
              )}
              <button type="button" className="mezon-icon-btn" aria-label="Удалить встречу" title="Удалить" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" />
              </button>
            </span>
          )}
        </div>
      )}

      {mode === "edit" && (
        <div className="space-y-4 border-t border-separator pt-4">
          <MeetingForm draft={draft} onChange={setDraft} meta={meta} vacancy={applicant.vacancy} excludeMeetingId={meeting.id} />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setMode("view")}>Отмена</Button>
            <Button size="sm" isLoading={saving} disabled={!draft.startsAt} onClick={() => run(() => applicantsApi.updateMeeting(meeting.id, meetingPayload(draft)), "Встреча сохранена")}>Сохранить</Button>
          </div>
        </div>
      )}

      {mode === "result" && (
        <MeetingResultForm
          applicant={applicant}
          meeting={meeting}
          meta={meta}
          initialOutcome={initialOutcome}
          onCancel={() => setMode("view")}
          onSaved={(saved) => {
            setMode("view");
            onSaved(saved);
          }}
        />
      )}
    </article>
  );
}
