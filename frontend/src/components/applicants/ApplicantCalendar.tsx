// src/components/applicants/ApplicantCalendar.tsx
// Неделя встреч. На широком экране — сетка по часам, на телефоне — список по дням.
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { ApplicantMeta, CalendarData, CalendarMeeting } from "../../types/applicant";
import { toLocalInputValue } from "../leads/leadMeta";
import { KIND_LABELS, OUTCOME_META, VERDICT_META, awaitsResult, meetingEnd } from "./applicantMeta";

const HOUR_PX = 66;
const time = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
const dayName = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "short" });
const dayLong = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" });

export function mondayOf(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const minutesOf = (value: Date) => value.getHours() * 60 + value.getMinutes();
const lessonMinutes = (value: string) => {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
};

function tone(meeting: CalendarMeeting): string {
  if (awaitsResult(meeting)) return "apl-event--await";
  if (meeting.outcome === "ATTENDED") return "apl-event--done";
  if (meeting.outcome === "NO_SHOW") return "apl-event--missed";
  if (meeting.outcome !== "PLANNED") return "apl-event--off";
  return meeting.kind === "INTERVIEW" ? "" : "apl-event--trial";
}

const LEGEND = [
  ["", "Собеседование"],
  ["apl-event--trial", "Пробный урок или день"],
  ["apl-event--await", "Ждёт итога"],
  ["apl-event--done", "Прошла"],
  ["apl-event--missed", "Не пришёл"],
] as const;

function statusText(meeting: CalendarMeeting): string {
  if (awaitsResult(meeting)) return "ждёт итога";
  if (meeting.outcome === "ATTENDED") return meeting.verdict ? VERDICT_META[meeting.verdict].label.toLowerCase() : "прошла";
  if (meeting.outcome !== "PLANNED") return OUTCOME_META[meeting.outcome].label.toLowerCase();
  return meeting.confirmed ? "подтверждено" : "не подтверждено";
}

/** Раскладывает пересекающиеся встречи по дорожкам рядом друг с другом */
export function layoutLanes<T extends { startsAt: string; durationMin: number }>(items: T[]): Array<{ item: T; lane: number; lanes: number }> {
  const sorted = [...items].sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt));
  const result: Array<{ item: T; lane: number; lanes: number }> = [];
  let cluster: typeof result = [];
  let ends: number[] = [];
  const flush = () => {
    cluster.forEach((entry) => (entry.lanes = ends.length));
    result.push(...cluster);
    cluster = [];
    ends = [];
  };
  for (const item of sorted) {
    const start = +new Date(item.startsAt);
    if (ends.length && ends.every((end) => end <= start)) flush();
    let lane = ends.findIndex((end) => end <= start);
    if (lane === -1) lane = ends.length;
    ends[lane] = meetingEnd(item);
    cluster.push({ item, lane, lanes: 1 });
  }
  flush();
  return result;
}

interface Props {
  meta: ApplicantMeta | null;
  /** Меняется, когда данные раздела изменились */
  refreshKey: number;
  onOpen: (applicantId: number) => void;
  onCreateAt: (startsAt: string) => void;
}

export function ApplicantCalendar({ meta, refreshKey, onOpen, onCreateAt }: Props) {
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const [employeeId, setEmployeeId] = useState("");
  const [data, setData] = useState<CalendarData>({ meetings: [], notes: [], busy: [], lessons: [] });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await applicantsApi.calendar(week, addDays(week, 7), employeeId ? Number(employeeId) : undefined));
    } catch (error) {
      toast.error("Не удалось загрузить календарь", { description: applicantError(error) });
    } finally {
      setLoading(false);
    }
  }, [week, employeeId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const { days, fromHour, toHour } = useMemo(() => {
    const sunday = addDays(week, 6).toDateString();
    const hasSunday = data.meetings.some((m) => new Date(m.startsAt).toDateString() === sunday);
    const timed = [...data.meetings, ...data.notes];
    const starts = timed.map((m) => minutesOf(new Date(m.startsAt)));
    const ends = timed.map((m) => minutesOf(new Date(m.startsAt)) + Math.min(m.durationMin, 600));
    return {
      days: Array.from({ length: hasSunday ? 7 : 6 }, (_, i) => addDays(week, i)),
      fromHour: Math.min(8, ...starts.map((x) => Math.floor(x / 60))),
      toHour: Math.min(24, Math.max(18, ...ends.map((x) => Math.ceil(x / 60)))),
    };
  }, [week, data]);

  const now = new Date();
  const top = (minutes: number) => ((minutes - fromHour * 60) / 60) * HOUR_PX;
  const hours = Array.from({ length: toHour - fromHour }, (_, i) => fromHour + i);
  const byDay = (day: Date) => data.meetings.filter((m) => new Date(m.startsAt).toDateString() === day.toDateString());
  const isCurrentWeek = mondayOf(now).getTime() === week.getTime();

  const eventBody = (meeting: CalendarMeeting, full = true) => (
    <>
      <b>{meeting.applicant.fullName}</b>
      <span>{time.format(new Date(meeting.startsAt))} · {meeting.applicant.vacancy?.title ?? "вакансия не указана"}</span>
      {full && <span>{KIND_LABELS[meeting.kind]}, {statusText(meeting)}</span>}
    </>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="mezon-icon-btn" aria-label="Прошлая неделя" onClick={() => setWeek(addDays(week, -7))}>
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button type="button" className="mezon-icon-btn" aria-label="Следующая неделя" onClick={() => setWeek(addDays(week, 7))}>
          <ChevronRight className="h-4 w-4" />
        </button>
        <p className="text-[14px] font-semibold text-primary" aria-live="polite">
          {dayName.format(week)} – {dayName.format(addDays(week, 5))}
        </p>
        {!isCurrentWeek && <Button size="sm" variant="ghost" onClick={() => setWeek(mondayOf(new Date()))}>Эта неделя</Button>}
        <select className="mezon-field w-full sm:ml-auto sm:w-[260px]" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="Чья занятость">
          <option value="">Все встречи</option>
          {meta?.interviewers.map((x) => (
            <option key={x.id} value={x.id}>{x.name}: встречи и уроки</option>
          ))}
        </select>
      </div>

      <div className={clsx("apl-week mezon-card overflow-x-auto !p-0", loading && "opacity-70")} style={{ "--apl-days": days.length, "--apl-hour": `${HOUR_PX}px` } as CSSProperties}>
        <div className="apl-week__head">
          <div />
          {days.map((day) => (
            <div key={+day} className={clsx("apl-week__day", day.toDateString() === now.toDateString() && "apl-week__day--today")}>{dayName.format(day)}</div>
          ))}
        </div>
        <div className="apl-week__body">
          <div className="apl-week__hours" style={{ height: hours.length * HOUR_PX }}>
            {hours.slice(1).map((hour) => (
              <span key={hour} className="apl-week__hour" style={{ top: top(hour * 60) }}>{hour}:00</span>
            ))}
          </div>
          {days.map((day) => {
            const today = day.toDateString() === now.toDateString();
            const weekday = ((day.getDay() + 6) % 7) + 1;
            return (
              <div key={+day} className={clsx("apl-week__col", today && "apl-week__col--today")}>
                {hours.flatMap((hour) => [0, 30].map((minute) => (
                  <button
                    key={`${hour}:${minute}`}
                    type="button"
                    tabIndex={-1}
                    className="apl-week__slot"
                    style={{ top: top(hour * 60 + minute), height: HOUR_PX / 2 }}
                    title={`Назначить на ${hour}:${String(minute).padStart(2, "0")}`}
                    aria-label={`Назначить встречу: ${dayLong.format(day)}, ${hour}:${String(minute).padStart(2, "0")}`}
                    onClick={() => onCreateAt(toLocalInputValue(new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).toISOString()))}
                  />
                )))}
                {data.lessons.filter((l) => l.dayOfWeek === weekday).map((lesson) => (
                  <div key={`${lesson.startTime}${lesson.title}`} className="apl-week__lesson" style={{ top: top(lessonMinutes(lesson.startTime)), height: ((lessonMinutes(lesson.endTime) - lessonMinutes(lesson.startTime)) / 60) * HOUR_PX - 2 }}>
                    {lesson.startTime} · {lesson.title}
                  </div>
                ))}
                {data.busy.filter((b) => new Date(b.startsAt).toDateString() === day.toDateString()).map((b) => (
                  <div key={b.startsAt} className="apl-week__lesson" style={{ top: top(minutesOf(new Date(b.startsAt))), height: (b.durationMin / 60) * HOUR_PX - 2 }}>
                    {time.format(new Date(b.startsAt))} · Занято
                  </div>
                ))}
                {data.notes.filter((n) => new Date(n.startsAt).toDateString() === day.toDateString()).map((n) => (
                  <div key={`n${n.id}`} className="apl-week__lesson" style={{ top: top(minutesOf(new Date(n.startsAt))), height: (n.durationMin / 60) * HOUR_PX - 2 }}>
                    {time.format(new Date(n.startsAt))} · {n.title}
                  </div>
                ))}
                {today && isCurrentWeek && now.getHours() >= fromHour && now.getHours() < toHour && <div className="apl-week__now" style={{ top: top(minutesOf(now)) }} />}
                {layoutLanes(byDay(day)).map(({ item, lane, lanes }) => (
                  <button
                    key={item.id}
                    type="button"
                    className={clsx("apl-event", tone(item))}
                    style={{
                      top: top(minutesOf(new Date(item.startsAt))),
                      height: Math.max(30, (Math.min(item.durationMin, toHour * 60 - minutesOf(new Date(item.startsAt))) / 60) * HOUR_PX - 2),
                      left: `calc(${(lane / lanes) * 100}% + 2px)`,
                      width: `calc(${100 / lanes}% - 4px)`,
                    }}
                    title={`${item.applicant.fullName} · ${KIND_LABELS[item.kind]} · ${statusText(item)}`}
                    onClick={() => onOpen(item.applicant.id)}
                  >
                    {eventBody(item, item.durationMin >= 50)}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>

      {!loading && !data.meetings.length && !data.notes.length && (
        <p className="hidden text-[13px] text-text-secondary lg:block">На этой неделе встреч нет. Нажмите на свободное время в сетке, чтобы назначить.</p>
      )}
      <ul className="apl-legend" aria-label="Обозначения">
        {LEGEND.map(([className, label]) => <li key={label}><i className={clsx("apl-legend__dot", className)} />{label}</li>)}
      </ul>

      <div className="apl-agenda space-y-4">
        {days.map((day) => {
          const items = byDay(day);
          const today = day.toDateString() === now.toDateString();
          if (!items.length && !today) return null;
          return (
            <section key={+day} className="space-y-2">
              <h3 className={clsx("text-[13px] font-semibold", today ? "text-accent" : "text-text-secondary")}>{dayLong.format(day)}{today ? " · сегодня" : ""}</h3>
              {items.length ? items.map((item) => (
                <button key={item.id} type="button" className={clsx("apl-event apl-event--row", tone(item))} onClick={() => onOpen(item.applicant.id)}>{eventBody(item)}</button>
              )) : <p className="text-[13px] text-text-tertiary">Встреч нет</p>}
            </section>
          );
        })}
        {!data.meetings.length && !loading && !isCurrentWeek && <p className="text-[13px] text-text-tertiary">На этой неделе встреч нет</p>}
        <Button variant="outline" onClick={() => onCreateAt(toLocalInputValue(new Date(Math.ceil(Date.now() / 1_800_000) * 1_800_000).toISOString()))}>
          <Plus className="h-4 w-4" /> Назначить встречу
        </Button>
      </div>
    </div>
  );
}
