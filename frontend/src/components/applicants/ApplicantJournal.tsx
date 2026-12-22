// src/components/applicants/ApplicantJournal.tsx
// Журнал собеседований: одна строка — одна встреча, всё видно и правится на месте, как в таблице
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import Papa from "papaparse";
import { toast } from "sonner";
import { CalendarCheck2, Download, PanelRightOpen, Phone, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { LoadingCard } from "../ui/LoadingState";
import { applicantError, applicantsApi, notifyApplicantsChanged } from "../../lib/applicants-api";
import type { AgendaNote, AgendaNotePayload, CalendarMeeting, IncomingApplicant, MeetingKind, QuickResult, Vacancy } from "../../types/applicant";
import { formatPhone, plural } from "../leads/leadMeta";
import { KIND_LABELS } from "./applicantMeta";
import { ConfirmCell, SelectCell, TextCell } from "./JournalCells";
import { IncomingList } from "./IncomingList";
import { JournalNewRow } from "./JournalNewRow";
import { LessonPicker } from "./LessonPicker";
import { lessonDuration, lessonTopic } from "./lessonMeta";
import { buildRows, dayKey, groupByDay, kindTag, matchesRow, nextKind, parseTime, resultChoices, rowStatus, timeOf, toIso, type JournalRow, type ResultChoice } from "./journalMeta";
import { downloadCsv } from "./downloadCsv";

const dayTitle = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" });
const monthTitle = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });
const parseDay = (day: string) => new Date(`${day}T00:00:00`);
const monthStart = (back: number, from = new Date()) => new Date(from.getFullYear(), from.getMonth() - back, 1);

interface Props {
  vacancies: Vacancy[];
  refreshKey: number;
  /** День новой строки; null — строки нет */
  newRowDay: string | null;
  onNewRow: (day: string | null) => void;
  onOpen: (applicantId: number) => void;
  /** Открыть карточку сразу на приёме на работу */
  onHire: (applicantId: number) => void;
  onNewVacancy: () => void;
  /** Данные раздела изменились: обновить счётчики */
  onChanged: () => void;
}

type Filter = "all" | "awaiting" | "ahead";

export function ApplicantJournal({ vacancies, refreshKey, newRowDay, onNewRow, onOpen, onHire, onNewVacancy, onChanged }: Props) {
  const [from, setFrom] = useState(() => monthStart(1));
  const [data, setData] = useState<{ meetings: CalendarMeeting[]; notes: AgendaNote[] } | null>(null);
  const [incoming, setIncoming] = useState<IncomingApplicant[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [vacancyId, setVacancyId] = useState("");
  const [follow, setFollow] = useState<{ id: number; mode: "MOVE" | "NEXT"; kind: MeetingKind } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const keepFrom = useRef<number | null>(null);
  const placed = useRef(false);
  const request = useRef(0);
  const today = dayKey(new Date());

  const load = useCallback(async () => {
    const current = ++request.current;
    try {
      // Отклики ждём вместе с журналом: от них зависит, куда прокрутить страницу при открытии
      const [next, people] = await Promise.all([
        applicantsApi.calendar(from, new Date(new Date().getFullYear() + 1, new Date().getMonth(), 1)),
        applicantsApi.incoming().catch(() => null),
      ]);
      if (current !== request.current) return;
      if (people) setIncoming(people);
      setData({ meetings: next.meetings, notes: next.notes ?? [] });
    } catch (error) {
      toast.error("Не удалось загрузить журнал", { description: applicantError(error) });
      if (current === request.current) setData((known) => known ?? { meetings: [], notes: [] });
    }
  }, [from]);
  useEffect(() => void load(), [load, refreshKey]);

  const all = useMemo(() => (data ? buildRows(data.meetings, data.notes) : []), [data]);
  const awaiting = useMemo(() => all.filter((row) => row.type === "meeting" && rowStatus(row).tone === "await").length, [all]);
  const ahead = useMemo(() => all.filter((row) => dayKey(row.startsAt) >= today).length, [all, today]);
  const filtered = Boolean(search.trim() || vacancyId || filter !== "all");
  const rows = useMemo(
    () =>
      all.filter(
        (row) =>
          matchesRow(row, search) &&
          (!vacancyId || (row.type === "meeting" && String(row.meeting.applicant.vacancyId) === vacancyId)) &&
          (filter === "all" || (filter === "ahead" ? dayKey(row.startsAt) >= today : row.type === "meeting" && rowStatus(row).tone === "await"))
      ),
    [all, search, vacancyId, filter, today]
  );
  const days = useMemo(() => {
    const groups = groupByDay(rows, filtered && filter !== "ahead" ? null : today);
    if (newRowDay && !groups.some((g) => g.day === newRowDay)) groups.push({ day: newRowDay, rows: [] });
    return groups.sort((a, b) => a.day.localeCompare(b.day));
  }, [rows, filtered, filter, today, newRowDay]);

  const showToday = () => {
    const list = box.current;
    const target = list?.querySelector<HTMLElement>("[data-today]");
    if (!list || !target) return;
    if (list.scrollHeight > list.clientHeight + 1) list.scrollTop = Math.max(0, target.offsetTop - list.clientHeight * 0.55);
    else if (target !== list.querySelector(".apj-day")) target.scrollIntoView();
  };

  // Открываем на сегодняшнем дне, как закладку; при догрузке прошлого не сдвигаем то, на что смотрят
  useLayoutEffect(() => {
    if (!data || !box.current) return;
    if (!placed.current) {
      placed.current = true;
      // На телефоне прокручивается вся страница: если есть новые люди, остаёмся наверху, иначе их не заметят
      const ownScroll = box.current.scrollHeight > box.current.clientHeight + 1;
      if (ownScroll || !incoming.length) showToday();
    } else if (keepFrom.current !== null) {
      box.current.scrollTop += box.current.scrollHeight - keepFrom.current;
      keepFrom.current = null;
    }
    // incoming приходит вместе с data
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  /** Сохраняет правку и подтягивает связанные строки; ошибку показываем и возвращаем ячейке прежнее значение */
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      toast.error("Не сохранено", { description: applicantError(error) });
      throw error;
    }
    await load();
    notifyApplicantsChanged();
    onChanged();
  };
  const quiet = (action: () => Promise<unknown>) => void run(action).catch(() => undefined);

  const saveTime = (startsAt: string, save: (iso: string) => Promise<unknown>) => async (value: string) => {
    const time = parseTime(value);
    if (!time) {
      toast.error("Не понял время", { description: "Например, 920 или 9:20" });
      throw new Error("time");
    }
    await run(() => save(toIso(dayKey(startsAt), time)));
  };

  const choose = (meeting: CalendarMeeting, choice: ResultChoice) => {
    if (choice === "MOVE" || choice === "NEXT") return setFollow({ id: meeting.id, mode: choice, kind: choice === "MOVE" ? meeting.kind : nextKind(meeting) });
    // Приём оформляют в карточке: нужны должность, ставка и дата. Саму встречу отмечаем сразу
    if (choice === "HIRED") {
      return quiet(async () => {
        if (!(meeting.outcome === "ATTENDED" && meeting.verdict === "FIT")) await applicantsApi.quickResult(meeting.id, "FIT");
        onHire(meeting.applicant.id);
      });
    }
    const result = choice === "CLEAR" ? null : (choice as QuickResult);
    quiet(async () => {
      await applicantsApi.quickResult(meeting.id, result);
      const kind = nextKind({ ...meeting, verdict: result === "FIT" ? "FIT" : null });
      setFollow(result === "FIT" && kind !== "INTERVIEW" ? { id: meeting.id, mode: "NEXT", kind } : null);
    });
  };

  const removeNote = (note: AgendaNote) =>
    quiet(async () => {
      await applicantsApi.removeNote(note.id);
      toast("Строка удалена", {
        action: { label: "Вернуть", onClick: () => quiet(() => applicantsApi.createNote({ title: note.title, startsAt: note.startsAt, durationMin: note.durationMin, confirmed: note.confirmed, comment: note.comment })) },
      });
    });

  /** Своё дело, которому дали должность или телефон, становится соискателем */
  const promote = (note: AgendaNote, patch: { vacancyId?: number; phone?: string }) =>
    run(() =>
      applicantsApi.create({
        fullName: note.title,
        ...patch,
        fromNoteId: note.id,
        meeting: { kind: "INTERVIEW", startsAt: note.startsAt, durationMin: note.durationMin, confirmed: note.confirmed, interviewerIds: [], summary: note.comment },
      })
    );

  const exportCsv = () =>
    downloadCsv(
      "журнал-собеседований",
      Papa.unparse(
        rows.map((row) => {
          const base = { Дата: parseDay(dayKey(row.startsAt)).toLocaleDateString("ru-RU"), Время: timeOf(row.startsAt) };
          if (row.type === "note") return { ...base, Кандидат: row.note.title, Телефон: "", Должность: "", Подтверждено: row.note.confirmed ? "да" : "", Итог: "", Комментарий: row.note.comment ?? "" };
          const { applicant, confirmed, summary } = row.meeting;
          return {
            ...base,
            Кандидат: [applicant.fullName, kindTag(row.meeting)].filter(Boolean).join(" — "),
            Телефон: [applicant.phone, applicant.phoneExtra].filter((x): x is string => Boolean(x)).map(formatPhone).join(", "),
            Должность: applicant.vacancy?.title ?? "",
            Подтверждено: confirmed ? "да" : "",
            Итог: rowStatus(row).tone === "await" ? "" : rowStatus(row).label,
            Комментарий: summary ?? "",
          };
        }),
        { escapeFormulae: true }
      )
    );

  const vacancyOptions = (current: number | null) => (
    <>
      <option value="">Не указана</option>
      {vacancies.filter((v) => v.status === "OPEN" || v.id === current).map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
      <option value="new">Новая вакансия…</option>
    </>
  );

  const meetingRow = (row: Extract<JournalRow, { type: "meeting" }>) => {
    const { meeting } = row;
    const { applicant } = meeting;
    const status = rowStatus(row);
    const tag = kindTag(meeting);
    const update = (patch: Parameters<typeof applicantsApi.updateMeeting>[1]) => applicantsApi.updateMeeting(meeting.id, patch);
    const person = (patch: Parameters<typeof applicantsApi.update>[1]) => run(() => applicantsApi.update(applicant.id, patch));
    const moved = meeting.outcome === "RESCHEDULED";
    return (
      <Fragment key={row.key}>
        <div className={clsx("apj-row", `apj-row--${status.tone}`)} role="row">
          <div className="apj-c-time" role="cell">
            <TextCell col="time" label={`Время: ${applicant.fullName}`} className="tabular-nums" inputMode="numeric" value={timeOf(meeting.startsAt)} disabled={moved} onSave={saveTime(meeting.startsAt, (startsAt) => update({ startsAt }))} />
          </div>
          <div className="apj-c-name" role="cell">
            <TextCell col="name" label="Кандидат" multiline className="apj-input--name" value={applicant.fullName} onSave={(fullName) => person({ fullName })} />
            {row.isLast && applicant.stage === "HIRED" && !applicant.employeeId && (
              <p className="apj-tag"><button type="button" className="font-medium text-accent hover:underline" onClick={() => onHire(applicant.id)}>Оформить сотрудником</button></p>
            )}
            {(tag || applicant.doNotInvite) && (
              <p className="apj-tag">
                {tag}
                {applicant.doNotInvite && <span className="text-[var(--text-danger)]">{tag && " · "}не приглашать</span>}
              </p>
            )}
          </div>
          <div className="apj-c-phone" role="cell">
            <TextCell col="phone" label={`Телефон: ${applicant.fullName}`} className="tabular-nums" inputMode="tel" placeholder="Нет телефона" value={applicant.phone ? formatPhone(applicant.phone) : ""} onSave={(phone) => person({ phone: phone || null })} />
            {applicant.phoneExtra && <p className="apj-tag tabular-nums">{formatPhone(applicant.phoneExtra)}</p>}
          </div>
          <div className="apj-c-vacancy" role="cell">
            <SelectCell col="vacancy" label={`Должность: ${applicant.fullName}`} value={applicant.vacancyId ? String(applicant.vacancyId) : ""} onChange={(value) => (value === "new" ? onNewVacancy() : void person({ vacancyId: value ? Number(value) : null }).catch(() => undefined))} display={applicant.vacancy?.title ?? <span className="text-text-tertiary">Должность</span>}>
              {vacancyOptions(applicant.vacancyId)}
            </SelectCell>
          </div>
          <div className="apj-c-confirm" role="cell">
            <ConfirmCell checked={meeting.confirmed} label={`Подтвердил: ${applicant.fullName}`} onChange={(confirmed) => quiet(() => update({ confirmed }))} />
          </div>
          <div className="apj-c-result" role="cell">
            <SelectCell col="result" label={`Итог: ${applicant.fullName}`} value="" onChange={(value) => choose(meeting, value as ResultChoice)} display={<span className={clsx("apj-status", `apj-status--${status.tone}`)}>{status.label || "Итог"}</span>}>
              <option value="" disabled hidden>{status.label || "Итог"}</option>
              {resultChoices(meeting).map(({ group, items }) => (
                <optgroup key={group} label={group}>
                  {items.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </optgroup>
              ))}
            </SelectCell>
          </div>
          <div className="apj-c-comment" role="cell">
            <TextCell col="comment" label={`Комментарий: ${applicant.fullName}`} multiline placeholder="Комментарий" value={meeting.summary ?? ""} onSave={(summary) => run(() => update({ summary: summary || null }))} />
          </div>
          <div className="apj-c-actions" role="cell">
            {applicant.phone && <a className="mezon-icon-btn apj-call" href={`tel:${applicant.phone}`} aria-label={`Позвонить: ${applicant.fullName}`}><Phone className="h-4 w-4" /></a>}
            <button type="button" className="mezon-icon-btn" title="Карточка: история, резюме, оценки" aria-label={`Открыть карточку: ${applicant.fullName}`} onClick={() => onOpen(applicant.id)}>
              <PanelRightOpen className="h-4 w-4" />
            </button>
          </div>
        </div>
        {follow?.id === meeting.id && <FollowUp key={follow.mode} meeting={meeting} follow={follow} onCancel={() => setFollow(null)} onSave={(action) => run(action).then(() => setFollow(null), () => undefined)} />}
      </Fragment>
    );
  };

  const noteRow = (note: AgendaNote) => {
    const update = (patch: AgendaNotePayload) => run(() => applicantsApi.updateNote(note.id, patch));
    return (
      <div key={`n${note.id}`} className="apj-row apj-row--note" role="row">
        <div className="apj-c-time" role="cell"><TextCell col="time" label={`Время: ${note.title}`} className="tabular-nums" inputMode="numeric" value={timeOf(note.startsAt)} onSave={saveTime(note.startsAt, (startsAt) => applicantsApi.updateNote(note.id, { startsAt }))} /></div>
        <div className="apj-c-name" role="cell"><TextCell col="name" label="Дело" multiline value={note.title} onSave={(title) => update({ title })} /></div>
        <div className="apj-c-phone" role="cell"><TextCell col="phone" label={`Телефон: ${note.title}`} inputMode="tel" value="" title="Впишите телефон, если это соискатель" onSave={(phone) => promote(note, { phone })} /></div>
        <div className="apj-c-vacancy" role="cell">
          <SelectCell col="vacancy" label={`Должность: ${note.title}`} value="" onChange={(value) => (value === "new" ? onNewVacancy() : value && void promote(note, { vacancyId: Number(value) }).catch(() => undefined))} display={<span className="apj-own">Своё дело</span>}>
            {vacancyOptions(null)}
          </SelectCell>
        </div>
        <div className="apj-c-confirm" role="cell"><ConfirmCell checked={note.confirmed} label={`Подтверждено: ${note.title}`} onChange={(confirmed) => void update({ confirmed }).catch(() => undefined)} /></div>
        <div className="apj-c-result" role="cell" />
        <div className="apj-c-comment" role="cell"><TextCell col="comment" label={`Комментарий: ${note.title}`} multiline placeholder="Комментарий" value={note.comment ?? ""} onSave={(comment) => update({ comment: comment || null })} /></div>
        <div className="apj-c-actions" role="cell">
          <button type="button" className="mezon-icon-btn" title="Удалить строку" aria-label={`Удалить строку: ${note.title}`} onClick={() => removeNote(note)}><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
    );
  };

  const chip = (id: Filter, label: string, count?: number, dot?: string) => (
    <button type="button" aria-pressed={filter === id} className={clsx("mezon-filter-chip", filter === id && "mezon-filter-chip--active")} onClick={() => setFilter(filter === id ? "all" : id)}>
      {dot && <span className={`mezon-filter-chip__dot mezon-filter-chip__dot--${dot}`} />}
      {label}
      {count !== undefined && <span className="mezon-filter-chip__count">{count}</span>}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mezon-filter-chips" role="group" aria-label="Что показать">
          {chip("all", "Все")}
          {chip("ahead", "С сегодня", ahead)}
          {chip("awaiting", "Без итога", awaiting, awaiting ? "danger" : undefined)}
        </div>
        {!filtered && <Button size="sm" variant="ghost" onClick={showToday}><CalendarCheck2 className="h-4 w-4" /> К сегодня</Button>}
        <div className="flex w-full flex-wrap items-center gap-2 lg:ml-auto lg:w-auto">
          <label className="mezon-input-shell min-w-0 flex-1 lg:w-[250px] lg:flex-none">
            <Search className="mezon-input-shell__icon h-4 w-4" />
            <input className="mezon-field" placeholder="Имя, телефон, слово" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Поиск в журнале" />
          </label>
          <select className="mezon-field !w-auto min-w-0 max-w-[46%] lg:max-w-[210px]" value={vacancyId} onChange={(e) => setVacancyId(e.target.value)} aria-label="Должность">
            <option value="">Все должности</option>
            {vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
          </select>
          <button type="button" className="mezon-icon-btn" title="Скачать для Excel" aria-label="Скачать для Excel" onClick={exportCsv} disabled={!rows.length}><Download className="h-4 w-4" /></button>
        </div>
      </div>

      <IncomingList
        people={incoming}
        onOpen={onOpen}
        onChanged={() => {
          void load();
          notifyApplicantsChanged();
          onChanged();
        }}
      />

      {!data ? (
        <LoadingCard message="Загружаем журнал…" height={320} />
      ) : (
        <div className="apj-wrap"><div className="apj" ref={box} role="table" aria-label="Журнал собеседований">
          <div className="apj-head" role="row">
            {["Время", "Кандидат", "Телефон", "Должность", "Придёт", "Итог", "Комментарий"].map((title) => <span key={title} role="columnheader" className={title === "Комментарий" ? "apj-head__comment" : undefined}>{title}</span>)}
            <span aria-hidden="true" />
          </div>
          <button
            type="button"
            className="apj-earlier"
            onClick={() => {
              keepFrom.current = box.current?.scrollHeight ?? null;
              setFrom((current) => monthStart(3, current));
            }}
          >
            Показать, что было до {monthTitle.format(from)}
          </button>
          {days.map(({ day, rows: list }) => (
            <section key={day} role="rowgroup" data-today={day === today ? "" : undefined} className={clsx("apj-day", day === today && "apj-day--today", day < today && "apj-day--past")}>
              <h3 className="apj-day__title">
                <span>{dayTitle.format(parseDay(day))}</span>
                {day === today && <span className="apj-day__now">сегодня</span>}
                <span className="apj-day__count">{list.length ? `${list.length} ${plural(list.length, ["строка", "строки", "строк"])}` : "записей нет"}</span>
                <button type="button" className="apj-day__add" onClick={() => onNewRow(day)}><Plus className="h-3.5 w-3.5" /> Строка</button>
              </h3>
              {list.map((row) => (row.type === "meeting" ? meetingRow(row) : noteRow(row.note)))}
              {newRowDay === day && (
                <JournalNewRow
                  key={day}
                  day={day}
                  vacancies={vacancies}
                  defaultVacancyId={vacancyId ? Number(vacancyId) : undefined}
                  onClose={() => onNewRow(null)}
                  onOpen={onOpen}
                  onNewVacancy={onNewVacancy}
                  onSaved={(savedDay) => {
                    void load();
                    notifyApplicantsChanged();
                    onChanged();
                    if (savedDay !== day) onNewRow(savedDay);
                  }}
                />
              )}
            </section>
          ))}
          {!days.length && <p className="apj-empty">Ничего не нашлось. Поиск идёт по записям с {monthTitle.format(from)}; человека за всё время ищите во вкладке «Люди».</p>}
        </div></div>
      )}
    </div>
  );
}

/** Полоска под строкой: перенести встречу или назначить следующую */
function FollowUp({ meeting, follow, onCancel, onSave }: { meeting: CalendarMeeting; follow: { mode: "MOVE" | "NEXT"; kind: MeetingKind }; onCancel: () => void; onSave: (action: () => Promise<unknown>) => Promise<unknown> }) {
  const [day, setDay] = useState("");
  const [time, setTime] = useState(timeOf(meeting.startsAt));
  const [kind, setKind] = useState(follow.kind);
  const [topic, setTopic] = useState("");
  const [lesson, setLesson] = useState<{ durationMin: number; place: string | null; interviewerIds: number[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const move = follow.mode === "MOVE";

  const save = async () => {
    const parsed = parseTime(time);
    if (!day || !parsed) return void toast.error("Укажите дату и время");
    const startsAt = toIso(day, parsed);
    setSaving(true);
    await onSave(() =>
      move
        ? applicantsApi.setResult(meeting.id, { outcome: "RESCHEDULED", newStartsAt: startsAt })
        : applicantsApi.createMeeting(meeting.applicant.id, { kind, startsAt, topic: topic.trim() || null, ...(kind === "TRIAL_LESSON" && lesson ? lesson : { durationMin: kind === "TRIAL_DAY" ? 480 : 40, interviewerIds: [] }) })
    );
    setSaving(false);
  };

  return (
    <form
      className="apj-follow"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => event.key === "Escape" && onCancel()}
    >
      {move ? (
        <b>Перенести на</b>
      ) : (
        <select className="mezon-field !h-9 !w-auto" value={kind} onChange={(e) => setKind(e.target.value as MeetingKind)} aria-label="Что назначить">
          {(Object.keys(KIND_LABELS) as MeetingKind[]).map((value) => <option key={value} value={value}>{KIND_LABELS[value]}</option>)}
        </select>
      )}
      {!move && kind === "TRIAL_LESSON" && (
        <LessonPicker
          className="mezon-field !h-9 min-w-[240px] flex-1"
          vacancyTitle={meeting.applicant.vacancy?.title}
          day={day}
          onPick={(option) => {
            setDay(option.day);
            setTime(option.lesson.startTime);
            setTopic(lessonTopic(option.lesson));
            setLesson({ durationMin: lessonDuration(option.lesson), place: option.lesson.room, interviewerIds: option.lesson.teacher ? [option.lesson.teacher.id] : [] });
          }}
        />
      )}
      <input type="date" autoFocus className="mezon-field !h-9 !w-auto" value={day} min={dayKey(new Date())} onChange={(e) => { setDay(e.target.value); setLesson(null); }} aria-label="Новая дата" />
      <input className="mezon-field !h-9 !w-[76px] tabular-nums" inputMode="numeric" value={time} onChange={(e) => { setTime(e.target.value); setLesson(null); }} onBlur={() => setTime(parseTime(time) ?? time)} aria-label="Новое время" />
      {!move && kind !== "INTERVIEW" && <input className="mezon-field !h-9 min-w-0 flex-1 lg:max-w-[260px]" placeholder={kind === "TRIAL_LESSON" ? "Класс, тема" : "Задачи на день"} maxLength={300} value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Подробности" />}
      <Button size="sm" type="submit" isLoading={saving}>{move ? "Перенести" : "Назначить"}</Button>
      <Button size="sm" type="button" variant="ghost" onClick={onCancel}>{move ? "Отмена" : "Не сейчас"}</Button>
    </form>
  );
}
