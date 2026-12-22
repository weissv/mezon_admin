// src/components/applicants/IncomingList.tsx
// Люди, с которыми ещё не назначена встреча: отклики с сайта и внесённые вручную. Те же колонки, что в журнале
import { useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { CalendarPlus, PanelRightOpen, Paperclip, Phone } from "lucide-react";
import { Button } from "../ui/button";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { IncomingApplicant } from "../../types/applicant";
import { formatPhone, formatRelative } from "../leads/leadMeta";
import { STAGE_META } from "./applicantMeta";
import { dayKey, parseTime, toIso } from "./journalMeta";

const SHOWN = 3;

interface Props {
  people: IncomingApplicant[];
  onOpen: (id: number) => void;
  onChanged: () => void;
}

export function IncomingList({ people, onOpen, onChanged }: Props) {
  const [all, setAll] = useState(false);
  const [planning, setPlanning] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  if (!people.length) return null;
  const fresh = people.filter((x) => x.stage === "NEW").length;

  const run = async (id: number, action: () => Promise<unknown>, message: string) => {
    setBusy(id);
    try {
      await action();
      toast.success(message);
      setPlanning(null);
      onChanged();
    } catch (error) {
      toast.error("Не сохранено", { description: applicantError(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="apj-in" aria-label="Ещё не назначена встреча">
      <h2 className="apj-in__title">
        Ещё не назначена встреча
        <span className="apj-day__count">{people.length}{fresh ? `, новых: ${fresh}` : ""}</span>
        {people.length > SHOWN && <button type="button" className="apj-day__add" onClick={() => setAll(!all)}>{all ? "Свернуть" : `Показать всех (${people.length})`}</button>}
      </h2>
      {(all ? people : people.slice(0, SHOWN)).map((person) => (
        <article key={person.id} className={clsx("apj-in__row", person.stage === "NEW" && "apj-in__row--new")}>
          <div className="min-w-0">
            <button type="button" className="text-left font-semibold text-primary hover:underline" onClick={() => onOpen(person.id)}>{person.fullName}</button>
            <p className="text-[12.5px] text-text-secondary">
              {person.vacancy?.title ?? "Должность не указана"} · {person.source.toLowerCase()} · {formatRelative(person.createdAt)}
            </p>
            {person.phone && <a className="inline-flex items-center gap-1.5 text-[13px] tabular-nums text-accent hover:underline" href={`tel:${person.phone}`}><Phone className="h-3.5 w-3.5" />{formatPhone(person.phone)}</a>}
            {person.previous && (
              <p className={clsx("text-[12.5px]", person.previous.doNotInvite ? "text-[var(--text-danger)]" : "text-[var(--text-warning)]")}>
                Уже был: <button type="button" className="underline" onClick={() => onOpen(person.previous!.id)}>{STAGE_META[person.previous.stage].label.toLowerCase()}{person.previous.closeReason ? `, ${person.previous.closeReason.toLowerCase()}` : ""}</button>
                {person.previous.doNotInvite && " · не приглашать"}
              </p>
            )}
          </div>
          <div className="min-w-0 text-[13px] text-text-secondary">
            {person.note && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{person.note}</p>}
            {person.files.map((file) => (
              <button key={file.id} type="button" className="mt-1 mr-3 inline-flex max-w-full items-center gap-1.5 text-accent hover:underline" onClick={() => applicantsApi.downloadFile(file).catch((error) => toast.error("Не удалось скачать", { description: applicantError(error) }))}>
                <Paperclip className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{file.name}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
            <Button size="sm" variant="outline" onClick={() => setPlanning(planning === person.id ? null : person.id)}><CalendarPlus className="h-4 w-4" /> Назначить</Button>
            {person.stage === "NEW" && <Button size="sm" variant="ghost" disabled={busy === person.id} onClick={() => run(person.id, () => applicantsApi.update(person.id, { stage: "CONTACTED" }), "Отмечено: связались")}>Связались</Button>}
            <Button size="sm" variant="ghost" disabled={busy === person.id} onClick={() => run(person.id, () => applicantsApi.update(person.id, { stage: "REJECTED", closeReason: "Не подошёл по отклику" }), "Отклик закрыт")}>Не подходит</Button>
            <button type="button" className="mezon-icon-btn !hidden sm:!inline-flex" title="Карточка" aria-label={`Открыть карточку: ${person.fullName}`} onClick={() => onOpen(person.id)}><PanelRightOpen className="h-4 w-4" /></button>
          </div>
          {planning === person.id && (
            <PlanForm
              saving={busy === person.id}
              onCancel={() => setPlanning(null)}
              onSave={(startsAt) =>
                // Рассказ человека о себе переносим в комментарий встречи: в журнале он виден сразу
                run(person.id, () => applicantsApi.createMeeting(person.id, { kind: "INTERVIEW", startsAt, durationMin: 40, confirmed: false, interviewerIds: [], summary: person.note?.slice(0, 2000) ?? null }), "Собеседование назначено")
              }
            />
          )}
        </article>
      ))}
    </section>
  );
}

function PlanForm({ saving, onCancel, onSave }: { saving: boolean; onCancel: () => void; onSave: (startsAt: string) => void }) {
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  return (
    <form
      className="apj-in__plan"
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = parseTime(time);
        if (!day || !parsed) return void toast.error("Укажите дату и время", { description: "Время можно набрать как 920" });
        onSave(toIso(day, parsed));
      }}
      onKeyDown={(event) => event.key === "Escape" && onCancel()}
    >
      <b>Собеседование</b>
      <input type="date" autoFocus className="mezon-field !h-9 !w-auto" min={dayKey(new Date())} value={day} onChange={(e) => setDay(e.target.value)} aria-label="Дата" />
      <input className="mezon-field !h-9 !w-[76px] tabular-nums" inputMode="numeric" placeholder="9:20" value={time} onChange={(e) => setTime(e.target.value)} onBlur={() => setTime(parseTime(time) ?? time)} aria-label="Время" />
      <Button size="sm" type="submit" isLoading={saving}>Назначить</Button>
      <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Отмена</Button>
    </form>
  );
}
