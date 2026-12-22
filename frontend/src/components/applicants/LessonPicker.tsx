// src/components/applicants/LessonPicker.tsx
// Пробный урок из расписания: выбрали урок — подставились время, класс, кабинет и учитель
import { useEffect, useMemo, useState } from "react";
import { applicantsApi } from "../../lib/applicants-api";
import type { WeekLesson } from "../../types/applicant";
import { lessonOptions, type LessonOption } from "./lessonMeta";

const dayTitle = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "long" });

interface Props {
  vacancyTitle?: string;
  /** ГГГГ-ММ-ДД; пусто — ближайшие две недели по предмету вакансии */
  day: string;
  onPick: (option: LessonOption) => void;
  className?: string;
}

export function LessonPicker({ vacancyTitle, day, onPick, className }: Props) {
  const [lessons, setLessons] = useState<WeekLesson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState("");

  useEffect(() => {
    let stale = false;
    applicantsApi.lessons().then((data) => !stale && setLessons(data)).catch(() => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, []);

  const options = useMemo(() => lessonOptions(lessons ?? [], vacancyTitle, day), [lessons, vacancyTitle, day]);
  const groups = useMemo(() => {
    const result = new Map<string, LessonOption[]>();
    for (const option of options) {
      const title = day ? (option.matched ? "По предмету вакансии" : "Остальные уроки") : dayTitle.format(new Date(`${option.day}T00:00:00`));
      result.set(title, [...(result.get(title) ?? []), option]);
    }
    return [...result].sort(([a], [b]) => (day ? Number(a === "Остальные уроки") - Number(b === "Остальные уроки") : 0));
  }, [options, day]);

  const hint = failed ? "Расписание не загрузилось" : !lessons ? "Загружаем расписание…" : options.length ? "Выбрать урок из расписания…" : day ? "В этот день уроков нет" : "Выберите дату, чтобы увидеть уроки";

  return (
    <select
      className={className ?? "mezon-field"}
      aria-label="Урок из расписания"
      disabled={!options.length}
      value={options.some((x) => x.key === picked) ? picked : ""}
      onChange={(event) => {
        const option = options.find((x) => x.key === event.target.value);
        if (!option) return;
        setPicked(option.key);
        onPick(option);
      }}
    >
      <option value="">{hint}</option>
      {groups.map(([title, list]) => (
        <optgroup key={title} label={title}>
          {list.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
