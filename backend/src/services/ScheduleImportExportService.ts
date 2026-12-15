// src/services/ScheduleImportExportService.ts
import * as XLSX from "xlsx";
import { parse } from "csv-parse/sync";
import { prisma } from "../prisma";
import { ValidationError, NotFoundError } from "../utils/errors";
import {
  gradeOfGroup,
  planPeriodsFromLessons,
  periodAppliesToGrade,
  type PlannedPeriod,
} from "./schedulePeriods";

export const DAYS_MAP: Record<string, number> = {
  понедельник: 1,
  пн: 1,
  mon: 1,
  monday: 1,
  вторник: 2,
  вт: 2,
  tue: 2,
  tuesday: 2,
  среда: 3,
  ср: 3,
  wed: 3,
  wednesday: 3,
  четверг: 4,
  чт: 4,
  thu: 4,
  thursday: 4,
  пятница: 5,
  пт: 5,
  fri: 5,
  friday: 5,
};

export const DAY_NAMES: Record<number, string> = {
  1: "Понедельник",
  2: "Вторник",
  3: "Среда",
  4: "Четверг",
  5: "Пятница",
};

export interface ParsedSlot {
  dayOfWeek: number;
  timeSlotNumber?: number;
  startTime: string;
  endTime: string;
  groupName: string;
  subjectName: string;
  roomName?: string;
  teacherName?: string;
  notes?: string;
  /** 0 — весь класс, 1/2 — подгруппа */
  subgroup?: number;
  /** Совместный урок нескольких классов: «1-А+1-Б» */
  jointKey?: string;
  /** Исходный текст ячейки (для группировки, в БД не пишется) */
  rawText?: string;
}

export type TeacherSource = "file" | "current" | "none";

export interface DiffItem {
  id: string;
  dayOfWeek: number;
  dayName: string;
  /** Порядковый номер звонка в общем ряду звонков после импорта */
  timeSlotNumber: number;
  /** "08:30 - 09:10" */
  timeRange: string;
  groupName: string;
  status: "ADDED" | "MODIFIED" | "REMOVED" | "UNCHANGED";
  /** 0 — весь класс, 1/2 — подгруппа */
  subgroup?: number;
  /** id существующего урока в БД (для изменённых и удаляемых) */
  existingSlotId?: number;
  oldValue?: {
    subjectName: string;
    teacherName?: string;
    teacherId?: number | null;
    roomName?: string;
    notes?: string;
    jointKey?: string | null;
  };
  newValue?: {
    subjectName: string;
    teacherName?: string;
    teacherId?: number | null;
    /** Откуда взят учитель: из файла, из текущего расписания или не найден */
    teacherSource?: TeacherSource;
    /** Учитель, указанный в файле (инициалы или имя), если его не удалось найти */
    teacherHint?: string;
    roomName?: string;
    notes?: string;
    jointKey?: string | null;
  };
}

export interface BellPeriodChange {
  number: number;
  startTime: string;
  endTime: string;
  minGrade: number | null;
  maxGrade: number | null;
  status: "NEW" | "CHANGED" | "SAME" | "KEPT";
  old?: { startTime: string; endTime: string; minGrade: number | null; maxGrade: number | null };
}

export interface ScheduleDiffResult {
  stats: {
    totalIncoming: number;
    addedCount: number;
    modifiedCount: number;
    removedCount: number;
    unchangedCount: number;
    affectedDays: number[];
    isSingleDay: boolean;
    /** Сколько звонков будет создано или изменено */
    bellChangedCount: number;
    teachers: {
      fromFile: number;
      fromCurrent: number;
      missing: number;
      unmatchedHints: string[];
    };
  };
  daySummaries: Array<{
    dayOfWeek: number;
    dayName: string;
    changedCount: number;
    totalCount: number;
  }>;
  diffItems: DiffItem[];
  /** Ряд звонков после импорта */
  bellSchedule: {
    coversAllGrades: boolean;
    periods: BellPeriodChange[];
  };
  availableSheets?: string[];
  hiddenSheets?: string[];
  selectedSheet?: string;
}

interface EmployeeLite {
  id: number;
  firstName: string;
  lastName: string;
  middleName?: string | null;
  status?: string | null;
  fireDate?: Date | null;
}

/** Сравнение строк без учёта регистра, ё/е, мягкого знака и лишних пробелов. */
function looseName(value: string): string {
  return (value || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[ьъ]/g, "")
    .replace(/[^a-zа-я0-9]+/g, " ")
    .trim();
}

/**
 * Ищет сотрудника по подсказке из ячейки расписания. Возвращает только однозначное совпадение.
 * Понимает: «Эшонов Баходур», «Латыпова Э.Р.», «Ф.К.» (имя и отчество), «Хулькар» (имя).
 */
export function matchEmployeeByHint<T extends EmployeeLite>(hint: string, employees: T[]): T | null {
  const raw = (hint || "").trim();
  if (!raw) return null;
  const active = employees.filter((e) => !e.fireDate && e.status !== "ARCHIVED");
  const pool = active.length > 0 ? active : employees;
  const unique = (list: T[]) => (list.length === 1 ? list[0] : null);
  const first = (v?: string | null) => looseName(v || "").charAt(0);

  // «Ф.К.» / «Е.В.» — инициалы имени и отчества
  const ini = raw.match(/^([А-ЯЁ])\.\s?([А-ЯЁ])\.?$/);
  if (ini) {
    const [f, m] = [looseName(ini[1]), looseName(ini[2])];
    return unique(pool.filter((e) => first(e.firstName) === f && first(e.middleName) === m));
  }

  // «Латыпова Э.Р.» / «Темлянцева В.» — фамилия и инициалы
  const surnameIni = raw.match(/^([А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?)\s+([А-ЯЁ])\.(?:\s?([А-ЯЁ])\.?)?$/);
  if (surnameIni) {
    const last = looseName(surnameIni[1]);
    const f = looseName(surnameIni[2]);
    const m = surnameIni[3] ? looseName(surnameIni[3]) : null;
    return unique(
      pool.filter(
        (e) => looseName(e.lastName) === last && first(e.firstName) === f && (!m || first(e.middleName) === m)
      )
    );
  }

  const words = looseName(raw).split(" ").filter(Boolean);
  if (words.length >= 2) {
    // «Эшонов Баходур» / «Баходур Эшонов»
    return unique(
      pool.filter((e) => {
        const full = `${looseName(e.lastName)} ${looseName(e.firstName)} ${looseName(e.middleName || "")}`;
        return words.every((w) => full.split(" ").includes(w));
      })
    );
  }

  // «Хулькар» — имя (допускаем разное написание: Хулькар / Хулкарой)
  const word = words[0];
  if (!word || word.length < 4) return null;
  const byName = pool.filter((e) => {
    const name = looseName(e.firstName);
    return name.startsWith(word) || word.startsWith(name) || (name.length >= 5 && name.slice(0, 5) === word.slice(0, 5));
  });
  if (byName.length > 0) return unique(byName);
  return unique(pool.filter((e) => looseName(e.lastName) === word));
}

/** "08:30 - 09:10" → { startTime, endTime } */
function splitTimeRange(range: string): { startTime: string; endTime: string } | null {
  const m = (range || "").match(/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/);
  if (!m) return null;
  const pad = (t: string) => (t.length === 4 ? `0${t}` : t);
  return { startTime: pad(m[1]), endTime: pad(m[2]) };
}

export interface ConsolidateSubjectsResult {
  mergedCount: number;
  cleanedCount: number;
  coloredCount: number;
  bahodurEshonovId: number;
  logikaSubjectId: number;
  details: string[];
}

export const CANONICAL_SUBJECT_PROFILES: Record<
  string,
  { shortName: string; color: string; description?: string }
> = {
  // Точные науки: Синие / Индиго
  "Математика": { shortName: "Мат.", color: "#2563EB", description: "Математика" },
  "Алгебра": { shortName: "Алг.", color: "#1D4ED8", description: "Алгебра" },
  "Геометрия": { shortName: "Геом.", color: "#3B82F6", description: "Геометрия" },
  "Логика": { shortName: "Лог.", color: "#4F46E5", description: "Логика и алгоритмика" },
  "Развитие речи и мышления": { shortName: "РРМ", color: "#0284C7", description: "Развитие речи и мышления (педагог Эшонов Баходур)" },
  "Информатика": { shortName: "Инф.", color: "#0284C7", description: "Информатика и ИКТ" },
  "Робототехника": { shortName: "Робот.", color: "#0891B2", description: "Робототехника и конструирование" },
  "Черчение": { shortName: "Черт.", color: "#6366F1", description: "Черчение и графика" },

  // Естественные науки: Изумрудные / Зеленые / Бирюзовые
  "Science": { shortName: "Science", color: "#059669", description: "Интегрированные естественные науки" },
  "Биология": { shortName: "Биол.", color: "#10B981", description: "Биология" },
  "Естествознание": { shortName: "Естеств.", color: "#16A34A", description: "Естествознание" },
  "Окружающий мир": { shortName: "Окр.мир", color: "#65A30D", description: "Окружающий мир" },
  "Химия": { shortName: "Хим.", color: "#0D9488", description: "Химия" },
  "Физика": { shortName: "Физ.", color: "#0EA5E9", description: "Физика" },
  "География": { shortName: "Геогр.", color: "#84CC16", description: "География" },

  // Языки и Литература: Теплые Янтарные / Золотистые / Фиолетовые / Бирюзовые
  "Русский язык": { shortName: "Рус.яз.", color: "#B45309", description: "Русский язык" },
  "Литература": { shortName: "Лит.", color: "#D97706", description: "Литература" },
  "Чтение": { shortName: "Чтение", color: "#F59E0B", description: "Литературное чтение" },
  "Букварь": { shortName: "Букварь", color: "#FBBF24", description: "Обучение грамоте (Букварь)" },
  "Письмо": { shortName: "Письмо", color: "#FBBF24", description: "Письмо и прописи" },
  "Каллиграфия": { shortName: "Каллигр.", color: "#D97706", description: "Каллиграфия и чистописание" },
  "Родной язык": { shortName: "Родн.яз.", color: "#14B8A6", description: "Родной язык" },
  "Английский язык": { shortName: "Англ.яз.", color: "#7C3AED", description: "Английский язык" },
  "Speaking club": { shortName: "Speak.", color: "#8B5CF6", description: "Разговорный английский клуб" },
  "Узбекский язык": { shortName: "Узб.яз.", color: "#14B8A6", description: "Узбекский язык" },

  // Искусство и Творчество: Розовые / Малиновые / Бордовые
  "ИЗО": { shortName: "ИЗО", color: "#E11D48", description: "Изобразительное искусство" },
  "Музыка": { shortName: "Муз.", color: "#DB2777", description: "Музыка и вокал" },
  "Актёрское мастерство": { shortName: "АМ", color: "#BE185D", description: "Актёрское мастерство и театр" },
  "Технология": { shortName: "Технол.", color: "#A21CAF", description: "Технология и труд" },

  // Спорт и Здоровье: Атлетические Красные / Коралловые / Океанические
  "Физкультура": { shortName: "Физ-ра", color: "#EF4444", description: "Физическая культура" },
  "Плавание": { shortName: "Плав.", color: "#06B6D4", description: "Плавание" },
  "Акробатика": { shortName: "Акроб.", color: "#F43F5E", description: "Акробатика и гимнастика" },
  "Айкидо": { shortName: "Айкидо", color: "#DC2626", description: "Айкидо / единоборства" },
  "Таэквондо/ОФП": { shortName: "ОФП", color: "#DC2626", description: "Таэквондо и общая физподготовка" },
  "Баскетбол (секция)": { shortName: "Баскет.", color: "#F97316", description: "Баскетбол (секция)" },
  "Волейбол": { shortName: "Волейб.", color: "#F97316", description: "Волейбол" },
  "Шахматы": { shortName: "Шахматы", color: "#475569", description: "Шахматы" },
  "Сценарное искусство": { shortName: "Сцен.", color: "#BE185D", description: "Сценарное искусство" },
  "Основы государства и права": { shortName: "ОГП", color: "#C2410C", description: "Основы государства и права" },

  // Общественные науки и Воспитание: Терракотовые / Гранатовые / Оранжевые
  "История": { shortName: "Ист.", color: "#C2410C", description: "История" },
  "История Узбекистана": { shortName: "Ист.Узб.", color: "#B91C1C", description: "История Узбекистана" },
  "Воспитание": { shortName: "Воспит.", color: "#EA580C", description: "Воспитание и этика" },
  "Основы экономических знаний": { shortName: "Эконом.", color: "#9A3412", description: "Основы экономических знаний" },
  "Келажак соати": { shortName: "Келажак", color: "#4338CA", description: "Келажак соати (Час будущего)" },
  "Подготовка к олимпиаде": { shortName: "Олимп.", color: "#9333EA", description: "Подготовка к предметной олимпиаде" },
  "Занимательная химия": { shortName: "Зан.хим.", color: "#0F766E", description: "Занимательная химия (кружок)" },

  // Школьная деятельность и Самоподготовка: Спокойные Графитовые / Сланцевые
  "Мезоновская среда": { shortName: "МС", color: "#6366F1", description: "Мезоновская среда (проектный день)" },
  "СР": { shortName: "СР", color: "#64748B", description: "Самостоятельная работа" },
  "ДЗ": { shortName: "ДЗ", color: "#475569", description: "Домашнее задание" },
};

export function getSubjectColor(name: string): string {
  const profile = CANONICAL_SUBJECT_PROFILES[name];
  if (profile) return profile.color;

  const lower = name.toLowerCase();
  if (/развитие\s+речи|ррм|мышлени/i.test(lower)) return "#0284C7";
  if (/мат|алгебр|геом/i.test(lower)) return "#2563EB";
  if (/логик/i.test(lower)) return "#4F46E5";
  if (/информ|робот|компьют|програм/i.test(lower)) return "#0284C7";
  if (/science|естеств|биол/i.test(lower)) return "#059669";
  if (/хим/i.test(lower)) return "#0D9488";
  if (/физик/i.test(lower)) return "#0EA5E9";
  if (/геогр/i.test(lower)) return "#84CC16";
  if (/русск|лит|чтен/i.test(lower)) return "#B45309";
  if (/англ|speaking/i.test(lower)) return "#7C3AED";
  if (/узбек|келажак|родн/i.test(lower)) return "#14B8A6";
  if (/изо|музык|акт[её]р|театр|танец|хорео/i.test(lower)) return "#DB2777";
  if (/физ|плав|спорт|акроб|айкидо|баскет|волей/i.test(lower)) return "#EF4444";
  if (/истор|обществ/i.test(lower)) return "#C2410C";
  if (/ср|дз|самостоят/i.test(lower)) return "#64748B";

  return "#6366F1";
}

export function isJunkSubjectName(name: string): boolean {
  const lower = name.toLowerCase();
  const junkPatterns = [
    "утверждаю",
    "директор школы",
    "согласовано",
    "завуч школы",
    "медсестра",
    "психолог",
    "расписание звонков",
    "таймлайн",
    "обед +",
    "обед+",
    "сбор и построение",
    "урок независимости",
    "проект презентации",
    "месяц ",
    "праздник ",
    "первый звонок",
    "день школьных",
    "день видеоигр",
    "день чист",
    "день учител",
    "день принят",
    "день конституц",
    "новый год",
    "обязательные праздники",
    "торжественная линейка",
    "фруктовый перекус",
    "второй завтрак",
    "свободное время",
  ];
  return junkPatterns.some((pattern) => lower.includes(pattern));
}

export function resolveCanonicalSubject(rawName: string): {
  canonicalName: string;
  isLogikaB?: boolean;
  isSpeechAndThinking?: boolean;
  extraNote?: string;
} {
  const clean = rawName.replace(/\s+/g, " ").trim();
  const lower = clean.toLowerCase();

  // 1. Логика Б / Логика (Б.) / Логика Б. -> Развитие речи и мышления (учитель Баходур Эшонов)
  if (/^логика\s*(?:\(?\s*б\.?\s*\)?|б\.?)$/i.test(clean)) {
    return {
      canonicalName: "Развитие речи и мышления",
      isLogikaB: true,
      isSpeechAndThinking: true,
      extraNote: clean,
    };
  }

  // 1.1 Развитие речи и мышления / Развитие речи / РРМ -> учитель Баходур Эшонов
  if (/^(?:развитие\s+речи(?:\s+и\s+мышления)?|ррм|развитие\s+мышления)$/i.test(clean)) {
    return {
      canonicalName: "Развитие речи и мышления",
      isSpeechAndThinking: true,
      extraNote: clean,
    };
  }

  // 1.2 Обычная чистая Логика -> это предмет "Логика" (без принудительного учителя)
  if (lower === "логика") {
    return { canonicalName: "Логика" };
  }

  // 2. СР / С.Р. / Самостоятельная работа
  if (/^(?:с\.?р\.?|самостоятельная\s+работа)$/i.test(clean)) {
    return { canonicalName: "СР" };
  }
  if (lower.startsWith("ср - ") || lower.startsWith("ср-")) {
    return { canonicalName: "СР", extraNote: clean.replace(/^ср\s*[-–—]\s*/i, "") };
  }
  if (lower.startsWith("самостоятельная работа -")) {
    return { canonicalName: "СР", extraNote: clean.replace(/^самостоятельная работа\s*[-–—]\s*/i, "") };
  }

  // 3. Актёрское мастерство / Актерское мастерство / АМ
  if (/^(?:акт[её]рское\s+мастерство(?:\s*-\s*)?|ам)$/i.test(clean)) {
    return { canonicalName: "Актёрское мастерство" };
  }

  // 4. Science split variations
  const sciMatch = clean.match(/^science\s+(?:(?:\d{1,2}-[А-ЯЁA-Z]\s+)?(.*))$/i);
  if (sciMatch) {
    return { canonicalName: "Science", extraNote: sciMatch[1]?.trim() };
  }
  if (lower === "science") {
    return { canonicalName: "Science" };
  }

  // 5. Естествознание split variations
  if (/^естествознание\s*\(([^)]+)\)$/i.test(clean)) {
    const noteMatch = clean.match(/^естествознание\s*\(([^)]+)\)$/i);
    return { canonicalName: "Естествознание", extraNote: noteMatch ? noteMatch[1].trim() : undefined };
  }
  if (/^(?:естетвенные\s+науки|естественные\s+науки(?:\s+\d{1,2}-[А-ЯЁA-Z]\s+класс)?)$/i.test(clean)) {
    return { canonicalName: "Естествознание" };
  }
  if (lower === "физика естествознание") {
    return { canonicalName: "Естествознание", extraNote: "Физика" };
  }

  // 6. Математика variations
  if (/^математика\s*\(([^)]+)\)$/i.test(clean)) {
    const mNote = clean.match(/^математика\s*\(([^)]+)\)$/i);
    return { canonicalName: "Математика", extraNote: mNote ? mNote[1].trim() : undefined };
  }
  if (/^математика\s*[-–—]?\s*(?:\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс)$/i.test(clean)) {
    return { canonicalName: "Математика" };
  }

  // 7. Калиграфия -> Каллиграфия
  if (lower === "калиграфия") {
    return { canonicalName: "Каллиграфия" };
  }

  // 8. Английский язык variations
  if (lower === "английский зык" || /^английский язык\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс$/i.test(clean)) {
    return { canonicalName: "Английский язык" };
  }
  if (/^английский язык\s*[-–—]?\s*3\s+группы$/i.test(clean)) {
    return { canonicalName: "Английский язык", extraNote: "3 группы" };
  }

  // 9. Русский язык variations
  if (/^русский язык\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс$/i.test(clean)) {
    return { canonicalName: "Русский язык" };
  }

  // 10. Чтение variations
  if (/^чтение\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс$/i.test(clean)) {
    return { canonicalName: "Чтение" };
  }

  // 11. Музыка variations
  if (/^музыка\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс$/i.test(clean)) {
    return { canonicalName: "Музыка" };
  }

  // 12. Физика / Химия variations
  if (/^физика\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс$/i.test(clean)) {
    return { canonicalName: "Физика" };
  }
  if (/^химия\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс$/i.test(clean)) {
    return { canonicalName: "Химия" };
  }

  // 13. География variations
  if (/^георг?афия\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+классс?$/i.test(clean)) {
    return { canonicalName: "География" };
  }
  if (/^(?:география|георгафия|геграфия)\s*[\/]\s*(?:основы экономических знаний|экономика)$/i.test(clean)) {
    return { canonicalName: "География", extraNote: "Основы экономических знаний" };
  }
  if (/^(?:георгафия|геграфия)$/i.test(clean)) {
    return { canonicalName: "География" };
  }

  // 14. История variations
  if (/^(?:история\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс|истори\s+5\s+класся)$/i.test(clean)) {
    return { canonicalName: "История" };
  }
  if (/^история\s+всемирна(?:я)?$/i.test(clean)) {
    return { canonicalName: "История", extraNote: "Всемирная" };
  }
  if (/^история\s+древнего\s+мира$/i.test(clean)) {
    return { canonicalName: "История", extraNote: "Древний мир" };
  }
  if (lower === "рассказы по истории") {
    return { canonicalName: "История", extraNote: "Рассказы по Истории" };
  }

  // 15. Узбекский язык variations
  if (/^узбекский язык\s*[-–—]?\s*\d{1,2}(?:-[А-ЯЁA-Z])?\s+класс$/i.test(clean)) {
    return { canonicalName: "Узбекский язык" };
  }

  // 16. Плавание variations
  if (/^плавание\s*[\/]\s*ср$/i.test(clean)) {
    return { canonicalName: "Плавание", extraNote: "СР" };
  }

  // 16.1 Подготовка к олимпиаде (по предмету)
  const olympiad = clean.match(/^подготовка\s+к\s+олимпиаде(?:\s+по\s+(.+))?$/i);
  if (olympiad) {
    return { canonicalName: "Подготовка к олимпиаде", extraNote: olympiad[1]?.trim() };
  }

  // 17. Мезоновские среды -> Мезоновская среда
  if (lower === "мезоновские среды") {
    return { canonicalName: "Мезоновская среда" };
  }

  // 18. Келажак соати split variations
  if (/^келажак соати\s*[-–—\/]\s*(.+)$/i.test(clean)) {
    const kMatch = clean.match(/^келажак соати\s*[-–—\/]\s*(.+)$/i);
    return { canonicalName: "Келажак соати", extraNote: kMatch ? kMatch[1].trim() : undefined };
  }

  // 19. Физическая культура / Физ-ра -> Физкультура
  if (
    lower === "физическая культура" ||
    lower === "физ-ра" ||
    lower === "физ ра" ||
    lower === "физической воспитани" ||
    lower === "физическое воспитание"
  ) {
    return { canonicalName: "Физкультура" };
  }

  // 20. Домашнее задание -> ДЗ
  if (lower === "домашнее задание") {
    return { canonicalName: "ДЗ" };
  }

  // 21. Воспитание variations
  if (lower.startsWith("обсуждение фильмов") || lower.includes("воспитание по расписанию")) {
    return { canonicalName: "Воспитание", extraNote: "Обсуждение фильмов и книг" };
  }

  // Точные совпадения с каноническими профилями без учета регистра
  for (const cName of Object.keys(CANONICAL_SUBJECT_PROFILES)) {
    if (cName.toLowerCase() === lower) {
      return { canonicalName: cName };
    }
  }

  return { canonicalName: clean };
}

/** Текст распознан как известный предмет (а не просто возвращён как есть). */
export function isRecognizedSubject(text: string): boolean {
  if (!text) return false;
  const resolved = resolveCanonicalSubject(text);
  return Boolean(CANONICAL_SUBJECT_PROFILES[resolved.canonicalName]);
}

export class ScheduleImportExportService {
  /**
   * Нормализует строку времени (например "08:30-9:10" или "12-00-12-40" -> "08:30 - 09:10")
   */
  static parseTimeRange(raw: string): { startTime: string; endTime: string } | null {
    if (!raw) return null;
    const clean = raw.trim().replace(/\s+/g, "");

    // 08:30-9:10 или 8:30-9:10
    const matchColon = clean.match(/^(\d{1,2})[:.](\d{2})[-–—](\d{1,2})[:.](\d{2})/);
    if (matchColon) {
      const sh = matchColon[1].padStart(2, "0");
      const sm = matchColon[2];
      const eh = matchColon[3].padStart(2, "0");
      const em = matchColon[4];
      return { startTime: `${sh}:${sm}`, endTime: `${eh}:${em}` };
    }

    // 12-00-12-40
    const matchDash = clean.match(/^(\d{1,2})-(\d{2})[-–—](\d{1,2})-(\d{2})/);
    if (matchDash) {
      const sh = matchDash[1].padStart(2, "0");
      const sm = matchDash[2];
      const eh = matchDash[3].padStart(2, "0");
      const em = matchDash[4];
      return { startTime: `${sh}:${sm}`, endTime: `${eh}:${em}` };
    }

    return null;
  }

  /**
   * Проверяет и нормализует название школьного класса:
   * '1 "А" класс' -> '1-А', '5-А' -> '5-А', '5А' -> '5-А', '1A' (лат.) -> '1-А', '1B' (лат.) -> '1-Б'
   */
  static normalizeGroupName(raw: string): string {
    if (!raw) return "";
    let clean = raw.trim().replace(/["'«»\\]/g, "");
    // \b в JS не работает с кириллицей, поэтому границы слова задаём явно
    clean = clean.replace(/(^|\s)класса?(?=\s|$)/giu, " ").replace(/\s+/g, " ").trim();

    const latinToCyrillic: Record<string, string> = {
      A: "А",
      B: "Б",
      V: "В",
      G: "Г",
      D: "Д",
      E: "Е",
      K: "К",
      M: "М",
      H: "Н",
      O: "О",
      P: "Р",
      C: "С",
      T: "Т",
      X: "Х",
    };

    const match = clean.match(/^(\d{1,2})\s*[-–—_]?\s*([А-ЯЁа-яёA-Za-z])$/u);
    if (match) {
      const gradeNum = parseInt(match[1], 10);
      if (gradeNum >= 1 && gradeNum <= 12) {
        const rawLetter = match[2].toUpperCase();
        const letter = latinToCyrillic[rawLetter] || rawLetter;
        return `${gradeNum}-${letter}`;
      }
    }

    // Если просто цифра класса, например "5".."11"
    const digitMatch = clean.match(/^(\d{1,2})$/);
    if (digitMatch) {
      const gradeNum = parseInt(digitMatch[1], 10);
      if (gradeNum >= 1 && gradeNum <= 12) {
        return `${gradeNum}-А`;
      }
    }

    return clean;
  }

  /**
   * Проверяет, является ли ячейка заголовком школьного класса (например "1-А", "5-Б", "9")
   */
  static isClassHeaderCell(raw: string): boolean {
    if (!raw) return false;
    const norm = this.normalizeGroupName(raw);
    return /^(\d{1,2})-[А-ЯЁA-Z]$/u.test(norm);
  }

  /**
   * Безопасно объединяет дублирующиеся записи классов в БД (например "1A", "1А", "1-А класс" -> "1-А")
   * без потери связанных учеников, расписания, оценок и договоров.
   */
  static async consolidateGroups(): Promise<void> {
    const groups = await prisma.group.findMany({
      orderBy: { id: "asc" },
    });

    const byCanonical = new Map<string, typeof groups>();
    let needsConsolidation = false;

    for (const g of groups) {
      const norm = this.normalizeGroupName(g.name);
      if (!/^(\d{1,2})-[А-ЯЁ]$/u.test(norm)) continue;

      const gradeMatch = norm.match(/^(\d{1,2})-/);
      const expectedGrade = gradeMatch ? parseInt(gradeMatch[1], 10) : null;

      if (g.name !== norm || (expectedGrade !== null && g.grade !== expectedGrade)) {
        needsConsolidation = true;
      }

      const list = byCanonical.get(norm) || [];
      if (list.length > 0) {
        needsConsolidation = true;
      }
      list.push(g);
      byCanonical.set(norm, list);
    }

    if (!needsConsolidation) return;

    await prisma.$transaction(async (tx) => {
      for (const [canonicalName, list] of byCanonical.entries()) {
        const gradeMatch = canonicalName.match(/^(\d{1,2})-/);
        const expectedGrade = gradeMatch ? parseInt(gradeMatch[1], 10) : null;

        // Выбираем основную группу: предпочитаем ту, у которой уже каноническое имя, иначе первую по id
        const primary = list.find((g) => g.name === canonicalName) || list[0];
        const duplicates = list.filter((g) => g.id !== primary.id);

        for (const dup of duplicates) {
          // 1. Дети (Child)
          await tx.child.updateMany({
            where: { groupId: dup.id },
            data: { groupId: primary.id },
          });

          // 2. Уведомления и события
          await tx.notification.updateMany({
            where: { targetGroupId: dup.id },
            data: { targetGroupId: primary.id },
          });
          await tx.event.updateMany({
            where: { groupId: dup.id },
            data: { groupId: primary.id },
          });

          // 3. LMS таблицы
          await tx.lmsScheduleItem.updateMany({
            where: { classId: dup.id },
            data: { classId: primary.id },
          });
          await tx.lmsGrade.updateMany({
            where: { classId: dup.id },
            data: { classId: primary.id },
          });
          await tx.lmsHomework.updateMany({
            where: { classId: dup.id },
            data: { classId: primary.id },
          });
          await tx.lmsStudentAttendance.updateMany({
            where: { classId: dup.id },
            data: { classId: primary.id },
          });
          await tx.lmsClassAnnouncement.updateMany({
            where: { classId: dup.id },
            data: { classId: primary.id },
          });

          // 4. LmsSchoolStudent (unique [studentId, classId])
          const dupLmsStudents = await tx.lmsSchoolStudent.findMany({
            where: { classId: dup.id },
          });
          for (const ls of dupLmsStudents) {
            const existingInPrimary = await tx.lmsSchoolStudent.findUnique({
              where: {
                studentId_classId: {
                  studentId: ls.studentId,
                  classId: primary.id,
                },
              },
            });
            if (existingInPrimary) {
              await tx.lmsGrade.updateMany({
                where: { studentId: ls.id },
                data: { studentId: existingInPrimary.id },
              });
              await tx.lmsStudentAttendance.updateMany({
                where: { studentId: ls.id },
                data: { studentId: existingInPrimary.id },
              });
              await tx.lmsHomeworkSubmission.updateMany({
                where: { studentId: ls.id },
                data: { studentId: existingInPrimary.id },
              });
              await tx.lmsSchoolStudent.delete({ where: { id: ls.id } });
            } else {
              await tx.lmsSchoolStudent.update({
                where: { id: ls.id },
                data: { classId: primary.id },
              });
            }
          }

          // 5. ExamTargetGroup (unique [examId, groupId])
          const dupExamTargets = await tx.examTargetGroup.findMany({
            where: { groupId: dup.id },
          });
          for (const et of dupExamTargets) {
            const exists = await tx.examTargetGroup.findUnique({
              where: {
                examId_groupId: {
                  examId: et.examId,
                  groupId: primary.id,
                },
              },
            });
            if (exists) {
              await tx.examTargetGroup.delete({ where: { id: et.id } });
            } else {
              await tx.examTargetGroup.update({
                where: { id: et.id },
                data: { groupId: primary.id },
              });
            }
          }

          // 6. ScheduleSlot (unique [dayOfWeek, timeSlotId, groupId, subgroup])
          const dupSlots = await tx.scheduleSlot.findMany({
            where: { groupId: dup.id },
          });
          for (const slot of dupSlots) {
            const existsInPrimary = await tx.scheduleSlot.findUnique({
              where: {
                dayOfWeek_timeSlotId_groupId_subgroup: {
                  dayOfWeek: slot.dayOfWeek,
                  timeSlotId: slot.timeSlotId,
                  groupId: primary.id,
                  subgroup: slot.subgroup,
                },
              },
            });
            if (existsInPrimary) {
              await tx.scheduleSlot.delete({ where: { id: slot.id } });
            } else {
              await tx.scheduleSlot.update({
                where: { id: slot.id },
                data: { groupId: primary.id },
              });
            }
          }

          // Сохраняем кл. руководителя / завуча если у основной группы они не были заполнены
          if (!primary.teacherId && dup.teacherId) primary.teacherId = dup.teacherId;
          if (!primary.deputyId && dup.deputyId) primary.deputyId = dup.deputyId;
          if (!primary.academicYear && dup.academicYear) primary.academicYear = dup.academicYear;

          await tx.group.delete({ where: { id: dup.id } });
        }

        // Обновляем каноническое имя и параллель (grade) у основной группы
        await tx.group.update({
          where: { id: primary.id },
          data: {
            name: canonicalName,
            grade: expectedGrade ?? primary.grade,
            teacherId: primary.teacherId,
            deputyId: primary.deputyId,
            academicYear: primary.academicYear,
          },
        });
      }
    });
  }

  /**
   * Безопасное удаление класса / группы со всеми связанными записями:
   * слоты расписания, LMS-данные, экзамены, события и безопасный перевод
   * неактивных (или всех при options.force) учеников в параллельный класс.
   */
  static async deleteGroup(
    groupId: number,
    options: { force?: boolean } = {}
  ): Promise<{
    success: boolean;
    groupName: string;
    movedChildrenCount: number;
    targetGroupName?: string;
  }> {
    const group = await prisma.group.findUnique({
      where: { id: groupId },
      include: {
        children: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            status: true,
          },
        },
      },
    });

    if (!group) {
      throw new NotFoundError("Класс");
    }

    const activeChildren = group.children.filter((c) => c.status === "ACTIVE");

    // Если есть активные ученики и флаг force не передан - не удаляем, даём понятное сообщение
    if (activeChildren.length > 0 && !options.force) {
      const studentNames = activeChildren
        .slice(0, 3)
        .map((c) => `${c.lastName} ${c.firstName}`)
        .join(", ");
      const moreCount = activeChildren.length > 3 ? ` и ещё ${activeChildren.length - 3}` : "";
      throw new ValidationError(
        `В классе «${group.name}» числится ${activeChildren.length} активных учеников (${studentNames}${moreCount}). Сначала переведите их в другой класс.`
      );
    }

    let movedChildrenCount = 0;
    let targetGroupName: string | undefined;

    await prisma.$transaction(async (tx) => {
      // 1. Дети в классе (неактивные/архивные со статусом LEFT, либо при force=true)
      const allChildren = await tx.child.findMany({
        where: { groupId },
        select: { id: true },
      });

      if (allChildren.length > 0) {
        // Ищем целевой класс для безопасного перевода (предпочтительно параллельный, напр. 2-А для 2-Б)
        let targetGroup = await tx.group.findFirst({
          where: {
            id: { not: groupId },
            grade: group.grade ?? undefined,
          },
          orderBy: { name: "asc" },
        });

        if (!targetGroup) {
          targetGroup = await tx.group.findFirst({
            where: { id: { not: groupId } },
            orderBy: { id: "asc" },
          });
        }

        if (!targetGroup) {
          throw new ValidationError(
            "Невозможно удалить единственный оставшийся класс в системе, пока в нём есть ученики."
          );
        }

        targetGroupName = targetGroup.name;
        movedChildrenCount = allChildren.length;

        // Переводим детей в целевой класс
        await tx.child.updateMany({
          where: { groupId },
          data: { groupId: targetGroup.id },
        });

        // Обновляем связи в LmsSchoolStudent
        for (const child of allChildren) {
          const exists = await tx.lmsSchoolStudent.findUnique({
            where: {
              studentId_classId: {
                studentId: child.id,
                classId: targetGroup.id,
              },
            },
          });
          if (exists) {
            await tx.lmsSchoolStudent.deleteMany({
              where: { studentId: child.id, classId: groupId },
            });
          } else {
            await tx.lmsSchoolStudent.updateMany({
              where: { studentId: child.id, classId: groupId },
              data: { classId: targetGroup.id },
            });
          }
        }
      }

      // 2. Удаляем слоты расписания (ScheduleSlot)
      await tx.scheduleSlot.deleteMany({
        where: { groupId },
      });

      // 3. Удаляем связанные LMS данные
      await tx.lmsHomeworkSubmission.deleteMany({
        where: { homework: { classId: groupId } },
      });
      await tx.lmsHomework.deleteMany({ where: { classId: groupId } });
      await tx.lmsGrade.deleteMany({ where: { classId: groupId } });
      await tx.lmsStudentAttendance.deleteMany({ where: { classId: groupId } });
      await tx.lmsClassAnnouncement.deleteMany({ where: { classId: groupId } });
      await tx.lmsScheduleItem.deleteMany({ where: { classId: groupId } });
      await tx.lmsSchoolStudent.deleteMany({ where: { classId: groupId } });

      // 4. Удаляем ExamTargetGroup
      await tx.examTargetGroup.deleteMany({
        where: { groupId },
      });

      // 5. Отвязываем события и уведомления
      await tx.event.updateMany({
        where: { groupId },
        data: { groupId: null },
      });
      await tx.notification.updateMany({
        where: { targetGroupId: groupId },
        data: { targetGroupId: null },
      });

      // 6. Удаляем сам класс
      await tx.group.delete({
        where: { id: groupId },
      });
    });

    return {
      success: true,
      groupName: group.name,
      movedChildrenCount,
      targetGroupName,
    };
  }

  /**
   * Безопасно объединяет дублирующиеся предметы в БД,
   * привязывает уроки "Логика (Б.)" к Баходуру Эшонову,
   * раздает всем предметам концептуальные цвета и очищает мусорные записи без слотов.
   */
  static async consolidateSubjects(): Promise<ConsolidateSubjectsResult> {
    const details: string[] = [];
    let mergedCount = 0;
    let cleanedCount = 0;
    let coloredCount = 0;

    let bahodurId = 0;
    let logikaId = 0;

    await prisma.$transaction(async (tx) => {
      // 1. Находим или создаем Баходура Эшонова в таблице Employee
      let bahodur = await tx.employee.findFirst({
        where: {
          lastName: { equals: "Эшонов", mode: "insensitive" },
          firstName: { startsWith: "Б", mode: "insensitive" },
        },
      });

      if (!bahodur) {
        bahodur = await tx.employee.create({
          data: {
            firstName: "Баходур",
            lastName: "Эшонов",
            position: "Учитель логики",
            rate: 1.0,
            hireDate: new Date("2022-09-01"),
            status: "ACTIVE",
          },
        });
        details.push(`Создан сотрудник Баходур Эшонов (id: ${bahodur.id})`);
      }
      bahodurId = bahodur.id;

      // 2. Находим или создаем канонический предмет "Логика"
      let canonicalLogika = await tx.subject.findFirst({
        where: { name: { equals: "Логика", mode: "insensitive" } },
      });

      if (!canonicalLogika) {
        canonicalLogika = await tx.subject.create({
          data: {
            name: "Логика",
            shortName: "Лог.",
            color: "#4F46E5",
            description: "Логика и алгоритмика",
          },
        });
        details.push(`Создан канонический предмет Логика (id: ${canonicalLogika.id})`);
      } else {
        await tx.subject.update({
          where: { id: canonicalLogika.id },
          data: {
            name: "Логика",
            shortName: "Лог.",
            color: "#4F46E5",
            description: "Логика и алгоритмика",
          },
        });
      }
      logikaId = canonicalLogika.id;

      // 2.1 Находим или создаем целевой предмет "Развитие речи и мышления" (учитель: Баходур Эшонов)
      let speechSubject = await tx.subject.findFirst({
        where: {
          name: { in: ["Развитие речи и мышления", "Развитие речи", "Развитие мышления", "РРМ"], mode: "insensitive" },
        },
      });

      if (!speechSubject) {
        speechSubject = await tx.subject.create({
          data: {
            name: "Развитие речи и мышления",
            shortName: "РРМ",
            color: "#0284C7",
            description: "Развитие речи и мышления (педагог Эшонов Баходур)",
          },
        });
        details.push(`Создан предмет «Развитие речи и мышления» (id: ${speechSubject.id})`);
      } else {
        await tx.subject.update({
          where: { id: speechSubject.id },
          data: {
            name: "Развитие речи и мышления",
            shortName: "РРМ",
            color: "#0284C7",
            description: "Развитие речи и мышления (педагог Эшонов Баходур)",
          },
        });
      }

      // Привязываем Баходура Эшонова к предмету «Развитие речи и мышления» в TeacherSubject
      const existingRrmTS = await tx.teacherSubject.findUnique({
        where: {
          employeeId_subjectId: {
            employeeId: bahodur.id,
            subjectId: speechSubject.id,
          },
        },
      });
      if (!existingRrmTS) {
        await tx.teacherSubject.create({
          data: {
            employeeId: bahodur.id,
            subjectId: speechSubject.id,
            isPrimary: true,
          },
        });
        details.push(`Баходур Эшонов привязан к предмету «Развитие речи и мышления» в TeacherSubject`);
      }

      // Отвязываем Баходура от предмета "Логика" (так как Логика теперь чистая, а его предмет — РРМ)
      await tx.teacherSubject.deleteMany({
        where: {
          employeeId: bahodur.id,
          subjectId: canonicalLogika.id,
        },
      });

      // Переводим все уроки «Логика Б.» / «Логика (Б.)» из Логики в «Развитие речи и мышления»
      const logicBSlots = await tx.scheduleSlot.findMany({
        where: {
          OR: [
            {
              subjectId: canonicalLogika.id,
              OR: [
                { teacherId: bahodurId },
                { notes: { contains: "Б.", mode: "insensitive" } },
                { notes: { contains: "Логика (Б.)", mode: "insensitive" } },
                { notes: { contains: "Логика Б", mode: "insensitive" } },
                { notes: { contains: "(Б)", mode: "insensitive" } },
              ],
            },
            {
              subjectId: speechSubject.id,
            },
          ],
        },
      });

      for (const slot of logicBSlots) {
        await tx.scheduleSlot.update({
          where: { id: slot.id },
          data: {
            subjectId: speechSubject.id,
            teacherId: bahodurId,
            notes: slot.notes ? slot.notes : "Логика (Б.)",
          },
        });
        details.push(
          `Слот id=${slot.id} (день ${slot.dayOfWeek}, класс ${slot.groupId}) назначен предмету «Развитие речи и мышления» (учитель: Баходур Эшонов)`
        );
      }

      // 3. Загружаем все предметы из БД
      const allSubjects = await tx.subject.findMany({
        include: {
          schedules: { select: { id: true } },
          TeacherSubject: { select: { id: true } },
        },
      });
      console.log(`[consolidateSubjects] allSubjects in DB: count=${allSubjects.length}`, allSubjects.map((s) => s.name));

      // Группируем предметы по каноническому имени
      interface DuplicateItem {
        id: number;
        name: string;
        shortName?: string | null;
        description?: string | null;
        isLogikaB?: boolean;
        isSpeechAndThinking?: boolean;
        extraNote?: string;
      }

      const groups = new Map<
        string,
        {
          primary?: DuplicateItem;
          duplicates: DuplicateItem[];
        }
      >();

      for (const s of allSubjects) {
        // Проверяем на явный мусор с 0 слотов
        if (isJunkSubjectName(s.name) && s.schedules.length === 0 && s.TeacherSubject.length === 0) {
          await tx.subject.delete({ where: { id: s.id } });
          cleanedCount++;
          details.push(`Удален пустой мусорный предмет: "${s.name}" (id: ${s.id})`);
          continue;
        }

        const resolved = resolveCanonicalSubject(s.name);
        const cName = resolved.canonicalName;

        let entry = groups.get(cName);
        if (!entry) {
          entry = { duplicates: [] };
          groups.set(cName, entry);
        }

        const item: DuplicateItem = {
          id: s.id,
          name: s.name,
          shortName: s.shortName,
          description: s.description,
          isLogikaB: resolved.isLogikaB,
          isSpeechAndThinking: resolved.isSpeechAndThinking,
          extraNote: resolved.extraNote,
        };

        if (s.name === cName && !resolved.isLogikaB && !resolved.isSpeechAndThinking) {
          if (!entry.primary) {
            entry.primary = item;
          } else {
            entry.duplicates.push(item);
          }
        } else {
          entry.duplicates.push(item);
        }
      }

      // 4. Выполняем слияние дубликатов в канонический предмет
      for (const [canonicalName, group] of groups.entries()) {
        let primaryId = group.primary?.id;

        if (!primaryId) {
          if (canonicalName === "Логика") {
            primaryId = canonicalLogika.id;
          } else {
            const bestCandidate = group.duplicates.find(
              (d) => d.name.toLowerCase() === canonicalName.toLowerCase()
            );
            if (bestCandidate) {
              primaryId = bestCandidate.id;
              await tx.subject.update({
                where: { id: primaryId },
                data: {
                  name: canonicalName,
                  color: CANONICAL_SUBJECT_PROFILES[canonicalName]?.color || getSubjectColor(canonicalName),
                  shortName: CANONICAL_SUBJECT_PROFILES[canonicalName]?.shortName || bestCandidate.shortName,
                  description: CANONICAL_SUBJECT_PROFILES[canonicalName]?.description || bestCandidate.description,
                },
              });
              group.duplicates = group.duplicates.filter((d) => d.id !== primaryId);
            } else {
              const newSub = await tx.subject.create({
                data: {
                  name: canonicalName,
                  color: CANONICAL_SUBJECT_PROFILES[canonicalName]?.color || getSubjectColor(canonicalName),
                  shortName: CANONICAL_SUBJECT_PROFILES[canonicalName]?.shortName || null,
                  description: CANONICAL_SUBJECT_PROFILES[canonicalName]?.description || null,
                },
              });
              primaryId = newSub.id;
              details.push(`Создан целевой канонический предмет: "${canonicalName}" (id: ${primaryId})`);
            }
          }
        }

        for (const item of group.duplicates) {
          const dupId = item.id;
          if (dupId === primaryId) continue;

          // 4.1 Переносим слоты расписания
          const dupSlots = await tx.scheduleSlot.findMany({
            where: { subjectId: dupId },
          });

          for (const slot of dupSlots) {
            const existingInCell = await tx.scheduleSlot.findUnique({
              where: {
                dayOfWeek_timeSlotId_groupId_subgroup: {
                  dayOfWeek: slot.dayOfWeek,
                  timeSlotId: slot.timeSlotId,
                  groupId: slot.groupId,
                  subgroup: slot.subgroup,
                },
              },
            });

            const newTeacherId = (item.isLogikaB || item.isSpeechAndThinking) ? bahodurId : (slot.teacherId ?? null);
            let combinedNotes = slot.notes;
            if (item.isLogikaB && (!combinedNotes || !combinedNotes.includes("Логика"))) {
              combinedNotes = combinedNotes ? `${combinedNotes} (Логика Б)` : "Логика (Б.)";
            } else if (item.extraNote && (!combinedNotes || !combinedNotes.includes(item.extraNote))) {
              combinedNotes = combinedNotes ? `${combinedNotes} (${item.extraNote})` : item.extraNote;
            }

            if (existingInCell && existingInCell.id !== slot.id) {
              await tx.scheduleSlot.update({
                where: { id: existingInCell.id },
                data: {
                  subjectId: primaryId,
                  teacherId: existingInCell.teacherId || newTeacherId,
                  notes: existingInCell.notes || combinedNotes || null,
                },
              });
              await tx.scheduleSlot.delete({ where: { id: slot.id } });
            } else {
              await tx.scheduleSlot.update({
                where: { id: slot.id },
                data: {
                  subjectId: primaryId,
                  teacherId: newTeacherId,
                  notes: combinedNotes || null,
                },
              });
            }
          }

          // 4.2 Переносим TeacherSubject
          const dupTeacherSubjects = await tx.teacherSubject.findMany({
            where: { subjectId: dupId },
          });
          for (const ts of dupTeacherSubjects) {
            const exists = await tx.teacherSubject.findUnique({
              where: {
                employeeId_subjectId: {
                  employeeId: ts.employeeId,
                  subjectId: primaryId,
                },
              },
            });
            if (exists) {
              await tx.teacherSubject.delete({ where: { id: ts.id } });
            } else {
              await tx.teacherSubject.update({
                where: { id: ts.id },
                data: { subjectId: primaryId },
              });
            }
          }

          // 4.3 Переносим LmsSubject
          const dupLmsSubjects = await tx.lmsSubject.findMany({
            where: { erpSubjectId: dupId },
          });
          for (const lms of dupLmsSubjects) {
            const exists = await tx.lmsSubject.findUnique({
              where: { erpSubjectId: primaryId },
            });
            if (exists) {
              await tx.lmsSubject.update({
                where: { id: lms.id },
                data: { erpSubjectId: null },
              });
            } else {
              await tx.lmsSubject.update({
                where: { id: lms.id },
                data: { erpSubjectId: primaryId },
              });
            }
          }

          // 4.4 Удаляем дублирующий предмет
          await tx.subject.delete({ where: { id: dupId } });
          mergedCount++;
          details.push(`Предмет "${item.name}" (id: ${dupId}) слит с "${canonicalName}" (id: ${primaryId})`);
        }
      }

      // 5. Обновляем цвета и краткие имена для ВСЕХ оставшихся предметов
      const remainingSubjects = await tx.subject.findMany();
      for (const sub of remainingSubjects) {
        const profile = CANONICAL_SUBJECT_PROFILES[sub.name];
        const newColor = profile?.color || getSubjectColor(sub.name);
        const newShort = profile?.shortName || sub.shortName || sub.name.slice(0, 7);
        const newDesc = profile?.description || sub.description;

        if (sub.color !== newColor || sub.shortName !== newShort || (newDesc && sub.description !== newDesc)) {
          await tx.subject.update({
            where: { id: sub.id },
            data: {
              color: newColor,
              shortName: newShort,
              description: newDesc || sub.description,
            },
          });
          coloredCount++;
        }
      }
    });

    return {
      mergedCount,
      cleanedCount,
      coloredCount,
      bahodurEshonovId: bahodurId,
      logikaSubjectId: logikaId,
      details,
    };
  }

  /**
   * Проверяет, является ли строка перерывом / приемом пищи
   */
  static isBreakText(text: string): boolean {
    if (!text) return false;
    const lower = text.toLowerCase();
    const breakKeywords = [
      "перемена",
      "завтрак",
      "второй завтрак",
      "перекус",
      "фруктовый перекус",
      "обед",
      "полдник",
      "свободное время",
      "сбор и построение",
      "линейка",
    ];
    return breakKeywords.some((kw) => lower.includes(kw));
  }

  /**
   * Разбирает текст ячейки урока: предмет, кабинет, подсказка об учителе и заметка.
   *
   * Заметка (notes) — исходный текст ячейки, если он говорит больше, чем предмет и кабинет
   * («Келажак соати - Дебаты», «История Всемирная Е.В.», «Химия - мой урок»).
   * Подсказка об учителе (teacherName) — фамилия, инициалы или имя из ячейки:
   * «Математика Ф.К.» → «Ф.К.», «Узбекский язык Хулькар» → «Хулькар».
   */
  static parseLessonCell(cellText: string): {
    subjectName: string;
    roomName?: string;
    teacherName?: string;
    notes?: string;
  } {
    const trimmed = cellText
      .replace(/\s+/g, " ")
      .replace(/\s*\/\s*/g, "/")
      .replace(/(мини зал)\.$/i, "$1")
      .trim();
    if (!trimmed || trimmed === "—" || trimmed === "-") {
      return { subjectName: "" };
    }

    // 0. «Логика Б» / «Логика (Б.)» / «Развитие речи и мышления» — предмет РРМ, ведёт Эшонов Баходур
    if (
      /^логика\s*(?:\(?\s*б\.?\s*\)?|б\.?)$/i.test(trimmed) ||
      /^(?:развитие\s+речи(?:\s+и\s+мышления)?|ррм|развитие\s+мышления)$/i.test(trimmed)
    ) {
      return {
        subjectName: "Развитие речи и мышления",
        teacherName: "Эшонов Баходур",
        notes: trimmed,
      };
    }

    // 0.1 СР / С.Р. / Самостоятельная работа
    if (/^(?:с\.?р\.?|самостоятельная\s+работа)$/i.test(trimmed)) {
      return { subjectName: "СР" };
    }

    // 0.2 Science split patterns (например Science 5-А физика)
    if (/^science\s+(?:(?:\d{1,2}-[А-ЯЁA-Z]\s+)?(.*))$/i.test(trimmed)) {
      return { subjectName: "Science", notes: trimmed };
    }

    // 1. Кабинет в конце ячейки: «7/3», «3/мини зал», «3/лаб.», «4», «каб.техн./СР», «мини зал»
    let base = trimmed;
    let roomName: string | undefined;
    const roomMatch = trimmed.match(
      /^(.*?)\s+((?:\d+\/\d+|\d+\/лаб\.?|\d+\/мини зал|\d+|каб\.?\s*[а-яё]+\.?(?:\/\S+)?|каб\.?\s*\d+|мини зал|лаб\.?))$/i
    );
    if (roomMatch && roomMatch[1].length > 2) {
      base = roomMatch[1].trim();
      roomName = roomMatch[2].trim();
    } else {
      const genericRoomMatch = trimmed.match(/^(.*?)\s+(?:Кабинеты?|зал|№)\s*(.+)$/i);
      if (genericRoomMatch && genericRoomMatch[1].length > 2) {
        base = genericRoomMatch[1].trim();
        roomName = genericRoomMatch[2].trim();
      }
    }

    const { subjectName, teacherName } = this.parseSubjectAndTeacher(base);
    const notes = this.lessonNotes(trimmed, subjectName, roomName);
    return {
      subjectName,
      ...(roomName ? { roomName } : {}),
      ...(teacherName ? { teacherName } : {}),
      ...(notes ? { notes } : {}),
    };
  }

  /**
   * Разбирает ячейку на части по подгруппам. Условности школьного файла:
   * - «Английский язык 7/3», «Speaking club 3/мини зал» — две группы в двух помещениях
   *   (у параллели 1-А+1-Б — две смешанные группы);
   * - «Келажак соати/Узбекский язык 7/3» — группа 1 на первом предмете в каб. 7, группа 2 на втором в каб. 3;
   * - «Плавание/СР», «Узбекский язык каб.техн./СР» — половина класса на предмете, половина на СР
   *   (на соседнем уроке половины меняются — это делает parseGrid);
   * - иначе урок для всего класса (подгруппа 0).
   */
  static parseLessonCellParts(cellText: string): Array<{
    subgroup: number;
    subjectName: string;
    roomName?: string;
    teacherName?: string;
    notes?: string;
  }> {
    const trimmed = cellText
      .replace(/\s+/g, " ")
      .replace(/\s*\/\s*/g, "/")
      .replace(/(мини зал)\.$/i, "$1")
      .trim();
    if (!trimmed) return [];

    const ROOM = "(?:\\d+|мини зал|лаб\\.?|каб\\.?\\s*[а-яё]+\\.?)";
    const roomPair = trimmed.match(new RegExp(`^(.*?)\\s+(\\d+|каб\\.?\\s*[а-яё]+\\.?)\\/(${ROOM})$`, "i"));
    if (roomPair && roomPair[1].length > 2) {
      const base = roomPair[1].trim();
      const rooms = [roomPair[2].trim(), roomPair[3].trim()];
      // «Келажак соати/Узбекский язык» — у групп разные предметы
      const halves = base.split("/").map((x) => x.trim());
      const subjects =
        halves.length === 2 && halves.every((h) => isRecognizedSubject(h)) ? halves : [base, base];
      return [0, 1].map((i) => {
        const { subjectName, teacherName } = this.parseSubjectAndTeacher(subjects[i]);
        return {
          subgroup: i + 1,
          subjectName,
          roomName: rooms[i],
          ...(teacherName ? { teacherName } : {}),
          notes: trimmed,
        };
      });
    }

    // «Плавание/СР», «Узбекский язык каб.техн./СР»
    const srSplit = trimmed.match(/^(.+)\/(с\.?р\.?|самостоятельная работа)$/i);
    if (srSplit && srSplit[1].length > 1) {
      const first = this.parseLessonCell(srSplit[1]);
      if (first.subjectName && first.subjectName !== "СР") {
        return [
          {
            subgroup: 1,
            subjectName: first.subjectName,
            ...(first.roomName ? { roomName: first.roomName } : {}),
            ...(first.teacherName ? { teacherName: first.teacherName } : {}),
            notes: trimmed,
          },
          { subgroup: 2, subjectName: "СР", notes: trimmed },
        ];
      }
    }

    const single = this.parseLessonCell(trimmed);
    return single.subjectName ? [{ subgroup: 0, ...single }] : [];
  }

  /** Предмет и подсказка об учителе из текста ячейки без кабинета. */
  static parseSubjectAndTeacher(text: string): { subjectName: string; teacherName?: string } {
    if (isRecognizedSubject(text)) {
      return { subjectName: resolveCanonicalSubject(text).canonicalName };
    }

    // «Алгебра Ф.К.», «История Всемирная Е.В.», «Музыка Латыпова Э.Р.», «Русский яз. Темлянцева В.»
    const initials = text.match(/^(.+?)\s+([А-ЯЁ]\.(?:\s?[А-ЯЁ]\.?)?)$/);
    if (initials) {
      const before = initials[1].trim();
      const ini = initials[2].replace(/\s+/g, "");
      if (isRecognizedSubject(before)) {
        return { subjectName: resolveCanonicalSubject(before).canonicalName, teacherName: ini };
      }
      const surname = before.match(/^(.+)\s+([А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?)$/);
      if (surname && surname[1].length > 2) {
        return {
          subjectName: resolveCanonicalSubject(surname[1].trim()).canonicalName,
          teacherName: `${surname[2]} ${ini}`,
        };
      }
      return { subjectName: resolveCanonicalSubject(before).canonicalName, teacherName: ini };
    }

    // «Химия - мой урок», «Келажак соати - Дебаты»
    const dash = text.match(/^(.+?)\s*[-–—]\s*(.+)$/);
    if (dash && isRecognizedSubject(dash[1].trim())) {
      return { subjectName: resolveCanonicalSubject(dash[1].trim()).canonicalName };
    }

    // «Узбекский язык Хулькар» — имя учителя после названия предмета
    const firstName = text.match(/^(.+)\s+([А-ЯЁ][а-яё]{2,})$/);
    if (firstName && isRecognizedSubject(firstName[1].trim())) {
      return {
        subjectName: resolveCanonicalSubject(firstName[1].trim()).canonicalName,
        teacherName: firstName[2],
      };
    }

    return { subjectName: resolveCanonicalSubject(text).canonicalName };
  }

  /**
   * Заметка к уроку: исходный текст ячейки, если в нём есть что-то кроме предмета и кабинета.
   * Очевидные опечатки исправляются, чтобы заметка читалась в сетке.
   */
  static lessonNotes(raw: string, subjectName: string, roomName?: string): string | undefined {
    const typoFixes: Array<[RegExp, string]> = [
      [/георгафия/gi, "География"],
      [/физической воспитани(?=\s|$)/giu, "Физическое воспитание"],
    ];
    let text = raw.trim();
    for (const [re, fix] of typoFixes) text = text.replace(re, fix);

    const norm = (v: string) => v.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
    const withoutRoom = roomName && norm(text).endsWith(norm(roomName))
      ? text.slice(0, text.length - roomName.length).trim()
      : text;
    if (!withoutRoom || norm(withoutRoom) === norm(subjectName)) return undefined;
    return text;
  }

  /**
   * Возвращает список всех листов книги и рекомендуемый активный лист расписания
   */
  static getAvailableSheets(buffer: Buffer): { sheets: string[]; defaultSheet: string; hiddenSheets: string[] } {
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheets = workbook.SheetNames || [];
    if (sheets.length === 0) {
      return { sheets: ["Sheet1"], defaultSheet: "Sheet1", hiddenSheets: [] };
    }

    // Скрытые листы — это старые черновики расписания. Их показываем, но по умолчанию не берём.
    const sheetProps = (workbook.Workbook?.Sheets || []) as Array<{ name?: string; Hidden?: number }>;
    const hiddenSheets = sheets.filter((name, idx) => {
      const props = sheetProps.find((p) => p?.name === name) || sheetProps[idx];
      return Boolean(props?.Hidden);
    });
    const hiddenSet = new Set(hiddenSheets);

    const activeTabIdx = (workbook.Workbook?.Views?.[0] as any)?.activeTab;
    let bestSheet = sheets[0];
    let bestScore = -Infinity;

    for (let idx = 0; idx < sheets.length; idx++) {
      const name = sheets[idx];
      const lower = name.toLowerCase();
      const ws = workbook.Sheets[name];
      if (!ws) continue;

      const sample = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as string[][];
      const hasDays = sample.slice(0, 12).some((row) => {
        const dayMatches = row.filter((cell) => DAYS_MAP[(cell || "").toString().trim().toLowerCase()]);
        return dayMatches.length >= 2;
      });
      if (!hasDays) continue;

      let score = 100 + idx; // Более поздние листы имеют небольшой приоритет над старыми
      if (hiddenSet.has(name)) {
        score -= 5000;
      }
      if (typeof activeTabIdx === "number" && idx === activeTabIdx) {
        score += 500;
      }
      if (lower.includes("2026") || lower.includes("2027")) {
        score += 300;
      } else if (lower.includes("2025")) {
        score += 100;
      } else if (lower.includes("2024")) {
        score += 20;
      }
      if (lower.includes("расписание")) {
        score += 150;
      }
      if (lower.includes("1 полугодие") || lower.includes("2 полугодие")) {
        score += 100;
      }
      if (lower.includes("(н)") || lower.includes("(с)")) {
        score += 80;
      }

      if (score > bestScore) {
        bestScore = score;
        bestSheet = name;
      }
    }

    return { sheets, defaultSheet: bestSheet, hiddenSheets };
  }

  /**
   * Читает файл (CSV или XLSX) в 2D массив строк с поддержкой выбора листа и раскрытием объединенных ячеек (!merges)
   */
  static fileToGrid(buffer: Buffer, filename: string, sheetName?: string): string[][] {
    return this.fileToSheet(buffer, filename, sheetName).grid;
  }

  /**
   * Читает лист в 2D массив (объединённые ячейки раскрыты) и возвращает список объединений:
   * объединённая на несколько классов ячейка — это совместный урок.
   */
  static fileToSheet(
    buffer: Buffer,
    filename: string,
    sheetName?: string
  ): { grid: string[][]; merges: XLSX.Range[] } {
    const isCsv = filename.toLowerCase().endsWith(".csv");
    if (isCsv) {
      const text = buffer.toString("utf-8");
      try {
        return {
          grid: parse(text, {
            skip_empty_lines: false,
            relax_column_count: true,
            trim: true,
          }) as string[][],
          merges: [],
        };
      } catch (err) {
        // Fallback если csv нестандартный
        return {
          grid: text.split(/\r?\n/).map((line) => line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""))),
          merges: [],
        };
      }
    }

    // Excel workbook
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const targetSheet =
      sheetName && workbook.Sheets[sheetName]
        ? sheetName
        : this.getAvailableSheets(buffer).defaultSheet;
    const sheet = workbook.Sheets[targetSheet] || workbook.Sheets[workbook.SheetNames[0]];
    const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }) as string[][];

    // Находим индекс строки с днями недели, чтобы раскрыть объединенные ячейки (!merges) только ниже строки дней
    let dayRowIndex = -1;
    for (let r = 0; r < Math.min(grid.length, 12); r++) {
      const row = grid[r] || [];
      const dayCount = row.filter((c) => DAYS_MAP[(c || "").toString().trim().toLowerCase()]).length;
      if (dayCount >= 2) {
        dayRowIndex = r;
        break;
      }
    }

    const merges = sheet["!merges"] || [];
    if (merges.length > 0 && grid.length > 0) {
      for (const m of merges) {
        // Не раскрываем заголовки дней недели, чтобы день не дублировался во все колонки
        if (dayRowIndex !== -1 && m.s.r <= dayRowIndex) continue;
        const topVal = grid[m.s.r]?.[m.s.c];
        if (topVal === undefined || topVal === null || topVal.toString().trim() === "") continue;

        for (let r = m.s.r; r <= m.e.r; r++) {
          if (!grid[r]) grid[r] = [];
          for (let c = m.s.c; c <= m.e.c; c++) {
            if (!grid[r][c] || grid[r][c].toString().trim() === "") {
              grid[r][c] = topVal;
            }
          }
        }
      }
    }

    return { grid, merges };
  }

  /**
   * Основной парсер расписания из 2D массива
   */
  static parseGrid(grid: string[][], merges: XLSX.Range[] = []): ParsedSlot[] {
    const slots: ParsedSlot[] = [];
    // Ячейки, объединённые на несколько колонок: (строка,колонка) → номер объединения
    const mergeOf = new Map<string, number>();
    merges.forEach((m, idx) => {
      if (m.e.c <= m.s.c) return;
      for (let r = m.s.r; r <= m.e.r; r++) {
        for (let c = m.s.c; c <= m.e.c; c++) mergeOf.set(`${r},${c}`, idx);
      }
    });
    const mergeOfSlot = new Map<ParsedSlot, number>();

    // 1. Поиск строки с днями недели (Понедельник, Вторник и т.д.)
    let dayRowIndex = -1;
    let daysFound: Array<{ dayOfWeek: number; dayName: string; colIndex: number }> = [];

    for (let r = 0; r < Math.min(grid.length, 12); r++) {
      const row = grid[r] || [];
      const currentDays: typeof daysFound = [];
      const seenDays = new Set<number>();
      for (let c = 0; c < row.length; c++) {
        const val = (row[c] || "").toString().trim().toLowerCase();
        const mappedDay = DAYS_MAP[val];
        if (mappedDay && !seenDays.has(mappedDay)) {
          seenDays.add(mappedDay);
          currentDays.push({
            dayOfWeek: mappedDay,
            dayName: DAY_NAMES[mappedDay],
            colIndex: c,
          });
        }
      }
      if (currentDays.length >= 2) {
        dayRowIndex = r;
        daysFound = currentDays;
        break;
      }
    }

    if (dayRowIndex === -1 || daysFound.length === 0) {
      throw new Error("Не удалось найти строку с днями недели (Понедельник, Вторник...). Проверьте формат файла.");
    }

    // 2. Поиск строки с классами (обычно прямо под строкой дней или через 1 строку)
    let classRowIndex = -1;
    for (let r = dayRowIndex + 1; r < Math.min(grid.length, dayRowIndex + 4); r++) {
      const row = grid[r] || [];
      const hasClassOrTime = row.some((cell) => {
        const str = (cell || "").toString().trim();
        return str.toLowerCase().includes("время") || this.isClassHeaderCell(str);
      });
      if (hasClassOrTime) {
        classRowIndex = r;
        break;
      }
    }

    if (classRowIndex === -1) {
      throw new Error("Не удалось найти строку заголовков классов (Время, 5-А, 6-А...).");
    }

    const classRow = grid[classRowIndex] || [];
    const maxCols = Math.max(classRow.length, ...grid.map((r) => (r ? r.length : 0)));

    // 3. Определяем диапазон колонок для каждого дня
    // В таблицах школы Мезон каждый блок дня часто начинается с колонки "Время",
    // а сам заголовок "Понедельник" может стоять по центру блока (например над 2-А).
    daysFound.sort((a, b) => a.colIndex - b.colIndex);
    const timeCols: number[] = [];
    for (let c = 0; c < classRow.length; c++) {
      const rawCell = (classRow[c] || "").toString().trim().toLowerCase();
      if (rawCell.includes("время") || rawCell === "time") {
        timeCols.push(c);
      }
    }

    const daySpans: Array<{ dayOfWeek: number; dayName: string; startCol: number; endCol: number }> = [];

    if (timeCols.length === daysFound.length) {
      for (let i = 0; i < daysFound.length; i++) {
        daySpans.push({
          dayOfWeek: daysFound[i].dayOfWeek,
          dayName: daysFound[i].dayName,
          startCol: timeCols[i],
          endCol: i < timeCols.length - 1 ? timeCols[i + 1] : maxCols,
        });
      }
    } else if (timeCols.length >= daysFound.length) {
      // Сопоставляем каждому дню ближайшую колонку "Время" слева/справа
      const chosenStarts: number[] = [];
      for (let i = 0; i < daysFound.length; i++) {
        const minBound = i === 0 ? 0 : chosenStarts[i - 1] + 1;
        const candidates = timeCols.filter((tc) => tc >= minBound && tc <= daysFound[i].colIndex);
        const startCol = candidates.length > 0 ? candidates[candidates.length - 1] : daysFound[i].colIndex;
        chosenStarts.push(startCol);
      }
      for (let i = 0; i < daysFound.length; i++) {
        daySpans.push({
          dayOfWeek: daysFound[i].dayOfWeek,
          dayName: daysFound[i].dayName,
          startCol: chosenStarts[i],
          endCol: i < daysFound.length - 1 ? chosenStarts[i + 1] : maxCols,
        });
      }
    } else {
      for (let i = 0; i < daysFound.length; i++) {
        const curr = daysFound[i];
        const nextCol = i < daysFound.length - 1 ? daysFound[i + 1].colIndex : maxCols;
        daySpans.push({
          dayOfWeek: curr.dayOfWeek,
          dayName: curr.dayName,
          startCol: curr.colIndex,
          endCol: nextCol,
        });
      }
    }

    // Привязываем каждую колонку к { dayOfWeek, groupName }
    interface ColumnMeta {
      dayOfWeek: number;
      groupName: string;
      isTimeCol: boolean;
    }
    const columnMap = new Map<number, ColumnMeta>();

    for (const span of daySpans) {
      const end = Math.min(span.endCol, classRow.length);
      const seenGroupsInDay = new Set<string>();
      for (let c = span.startCol; c < end; c++) {
        const rawCell = (classRow[c] || "").toString().trim();
        if (!rawCell) continue;

        if (rawCell.toLowerCase().includes("время") || rawCell.toLowerCase() === "time") {
          columnMap.set(c, { dayOfWeek: span.dayOfWeek, groupName: "", isTimeCol: true });
        } else if (this.isClassHeaderCell(rawCell)) {
          const normGroup = this.normalizeGroupName(rawCell);
          if (normGroup && !seenGroupsInDay.has(normGroup)) {
            seenGroupsInDay.add(normGroup);
            columnMap.set(c, { dayOfWeek: span.dayOfWeek, groupName: normGroup, isTimeCol: false });
          }
        }
      }
    }

    // 4. Чтение строк с уроками
    let currentLessonNumber = 1;
    for (let r = classRowIndex + 1; r < grid.length; r++) {
      const row = grid[r] || [];
      if (row.length === 0 || row.every((c) => !c || !c.toString().trim())) {
        continue; // пустая строка
      }

      // Если в первой ячейке (где нет времени) явно указана перемена на всю строку — пропускаем
      const firstCell = (row[0] || "").toString().trim();
      if (firstCell && !this.parseTimeRange(firstCell) && this.isBreakText(firstCell)) {
        continue;
      }

      let rowHasLessons = false;
      const rowSlots: ParsedSlot[] = [];

      // Ищем время и уроки для каждого дня
      for (const span of daySpans) {
        let timeRange: { startTime: string; endTime: string } | null = null;

        // Сначала проверяем колонки, помеченные как isTimeCol для этого дня
        for (let c = span.startCol; c < span.endCol && c < row.length; c++) {
          const meta = columnMap.get(c);
          if (meta && meta.isTimeCol && row[c]) {
            timeRange = this.parseTimeRange(row[c].toString());
            if (timeRange) break;
          }
        }

        // Если не нашли в timeCol, проверяем первые 2 колонки диапазона дня
        if (!timeRange) {
          for (let c = Math.max(0, span.startCol - 1); c <= span.startCol + 1 && c < row.length; c++) {
            if (row[c]) {
              timeRange = this.parseTimeRange(row[c].toString());
              if (timeRange) break;
            }
          }
        }

        // Если время не найдено, пробуем взять глобальное время из первых колонок строки (0 или 1)
        if (!timeRange) {
          timeRange = this.parseTimeRange(row[0]?.toString() || "") || this.parseTimeRange(row[1]?.toString() || "");
        }

        if (!timeRange) {
          continue;
        }

        // Считываем уроки для всех классов этого дня
        const end = Math.min(span.endCol, row.length);
        for (let c = span.startCol; c < end; c++) {
          const meta = columnMap.get(c);
          if (!meta || meta.isTimeCol || !meta.groupName) continue;

          const cellValue = (row[c] || "").toString().trim();
          if (!cellValue || cellValue === "—" || cellValue === "-" || this.isBreakText(cellValue)) {
            continue;
          }

          const parts = this.parseLessonCellParts(cellValue);
          for (const part of parts) {
            const slot: ParsedSlot = {
              dayOfWeek: span.dayOfWeek,
              timeSlotNumber: currentLessonNumber,
              startTime: timeRange.startTime,
              endTime: timeRange.endTime,
              groupName: meta.groupName,
              subjectName: part.subjectName,
              roomName: part.roomName,
              teacherName: part.teacherName,
              notes: part.notes,
              subgroup: part.subgroup,
              rawText: cellValue.replace(/\s+/g, " ").trim(),
            };
            const mergeIdx = mergeOf.get(`${r},${c}`);
            if (mergeIdx !== undefined) mergeOfSlot.set(slot, mergeIdx);
            rowSlots.push(slot);
            rowHasLessons = true;
          }
        }
      }

      if (rowHasLessons) {
        slots.push(...rowSlots);
        currentLessonNumber++;
      }
    }

    this.markJointLessons(slots, mergeOfSlot);
    this.alternateSubgroups(slots);
    return slots;
  }

  /**
   * Совместные уроки: (1) ячейка, объединённая на несколько классов; (2) одинаковый текст
   * с двумя помещениями у нескольких классов одной ступени в одно время («Узбекский язык 7/3»
   * у 1-А и 1-Б) — это смешанные группы параллели.
   */
  static markJointLessons(slots: ParsedSlot[], mergeOfSlot: Map<ParsedSlot, number>): void {
    const sortClasses = (names: Iterable<string>) =>
      [...new Set(names)].sort((a, b) => a.localeCompare(b, "ru", { numeric: true }));
    const stage = (name: string) => ((gradeOfGroup({ name }) ?? 0) <= 4 ? "1-4" : "5+");

    const byMerge = new Map<string, ParsedSlot[]>();
    for (const [slot, idx] of mergeOfSlot) {
      const key = `${slot.dayOfWeek}|${slot.startTime}|${idx}`;
      byMerge.set(key, [...(byMerge.get(key) || []), slot]);
    }
    for (const group of byMerge.values()) {
      const classes = sortClasses(group.map((s) => s.groupName));
      if (classes.length > 1) group.forEach((s) => (s.jointKey = classes.join("+")));
    }

    const byText = new Map<string, ParsedSlot[]>();
    for (const slot of slots) {
      if (slot.jointKey || !slot.subgroup || !slot.roomName || !slot.rawText) continue;
      const key = `${slot.dayOfWeek}|${slot.startTime}|${slot.rawText.toLowerCase()}|${stage(slot.groupName)}`;
      byText.set(key, [...(byText.get(key) || []), slot]);
    }
    for (const group of byText.values()) {
      const classes = sortClasses(group.map((s) => s.groupName));
      if (classes.length > 1) group.forEach((s) => (s.jointKey = classes.join("+")));
    }
  }

  /**
   * «Плавание/СР» два урока подряд: на первом подгруппа 1 на предмете, подгруппа 2 на СР,
   * на втором — наоборот.
   */
  static alternateSubgroups(slots: ParsedSlot[]): void {
    const cells = new Map<string, ParsedSlot[]>();
    for (const slot of slots) {
      const key = `${slot.dayOfWeek}|${slot.groupName}|${slot.startTime}`;
      cells.set(key, [...(cells.get(key) || []), slot]);
    }
    const byClassDay = new Map<string, ParsedSlot[][]>();
    for (const parts of cells.values()) {
      const key = `${parts[0].dayOfWeek}|${parts[0].groupName}`;
      byClassDay.set(key, [...(byClassDay.get(key) || []), parts]);
    }
    const isSrSplit = (parts: ParsedSlot[]) =>
      parts.length === 2 && parts.some((p) => p.subjectName === "СР") && parts.some((p) => p.subjectName !== "СР");

    for (const day of byClassDay.values()) {
      day.sort((a, b) => a[0].startTime.localeCompare(b[0].startTime));
      let parity = 0;
      for (let i = 0; i < day.length; i++) {
        const parts = day[i];
        const prev = i > 0 ? day[i - 1] : null;
        if (isSrSplit(parts) && prev && isSrSplit(prev) && prev[0].rawText === parts[0].rawText) {
          parity = 1 - parity;
        } else {
          parity = 0;
        }
        if (parity === 1) parts.forEach((p) => (p.subgroup = p.subgroup === 1 ? 2 : 1));
      }
    }
  }

  /**
   * Сравнивает уроки из файла с текущим расписанием.
   *
   * Урок определяется днём, классом и временем начала (а не номером строки файла):
   * так 6-й урок 5–9 классов в 12:45 и 6-й урок 1–4 классов в 13:25 — разные звонки.
   * Учитель берётся из файла (инициалы/имя в ячейке), иначе сохраняется из текущего
   * расписания для этого класса и предмета — импорт не стирает назначения учителей.
   */
  static async computeDiff(incomingSlots: ParsedSlot[]): Promise<ScheduleDiffResult> {
    // Сначала безопасно дедуплицируем классы (например "1A" и "1-А") и предметы
    await this.consolidateGroups();
    await this.consolidateSubjects();

    const [groups, timeSlots, employees, existingSlots] = await Promise.all([
      prisma.group.findMany({ select: { id: true, name: true, grade: true } }),
      prisma.timeSlot.findMany({ orderBy: { startTime: "asc" } }),
      prisma.employee.findMany({
        select: { id: true, firstName: true, lastName: true, middleName: true, status: true, fireDate: true },
      }),
      prisma.scheduleSlot.findMany({
        where: { isActive: true },
        include: { timeSlot: true, subject: true, room: true },
      }),
    ]);

    const employeeMap = new Map(employees.map((e) => [e.id, `${e.lastName} ${e.firstName}`.trim()]));
    const groupById = new Map(groups.map((g) => [g.id, { ...g, norm: this.normalizeGroupName(g.name) }]));

    // --- 1. Ряд звонков после импорта ---
    for (const slot of incomingSlots) {
      slot.groupName = this.normalizeGroupName(slot.groupName);
    }
    const schoolGrades = this.schoolGrades(existingSlots, groupById);
    const plan = planPeriodsFromLessons(incomingSlots, schoolGrades);
    const bellSchedule = this.mergeBellSchedule(
      timeSlots,
      plan.periods,
      plan.coversAllGrades,
      this.newPeriodSpan(incomingSlots, schoolGrades)
    );
    const numberByStart = new Map(bellSchedule.periods.map((p) => [p.startTime, p.number]));

    // --- 2. Входящие уроки по ключу день_время_класс ---
    const importedGroups = new Set<string>();
    const importedDays = new Set<number>();
    const incomingMap = new Map<string, ParsedSlot>();
    for (const slot of incomingSlots) {
      importedGroups.add(slot.groupName);
      importedDays.add(slot.dayOfWeek);
      slot.timeSlotNumber = numberByStart.get(slot.startTime) ?? slot.timeSlotNumber;
      incomingMap.set(`${slot.dayOfWeek}_${slot.startTime}_${slot.groupName}_${slot.subgroup ?? 0}`, slot);
    }

    // Существующие уроки — только для классов и дней из файла,
    // чтобы импорт одной начальной школы или одного дня не удалял остальное
    const existingMap = new Map<string, (typeof existingSlots)[0]>();
    for (const slot of existingSlots) {
      const gName = groupById.get(slot.groupId)?.norm || "";
      if (gName && importedGroups.has(gName) && importedDays.has(slot.dayOfWeek)) {
        existingMap.set(`${slot.dayOfWeek}_${slot.timeSlot.startTime}_${gName}_${slot.subgroup ?? 0}`, slot);
      }
    }

    // --- 3. Учителя ---
    const subjectKey = (name: string) => resolveCanonicalSubject(name).canonicalName.trim().toLowerCase();
    // Раздел урока из заметки: «Естествознание (Биология)» → {биология}, «История Всемирная» → {всемирная}.
    // У одного предмета класса разные разделы могут вести разные учителя.
    const noteTopics = (notes: string | null | undefined, subjectName: string) => {
      const skip = new Set(looseName(subjectName).split(" "));
      return new Set(
        looseName(notes || "")
          .split(" ")
          .filter((w) => w.length >= 4 && !skip.has(w))
      );
    };
    const sharesTopic = (a: Set<string>, b: Set<string>) => [...a].some((w) => b.has(w));

    // Текущие назначения: класс + предмет → уроки с учителем и разделом
    const currentTeachers = new Map<string, Array<{ teacherId: number; topics: Set<string> }>>();
    for (const slot of existingSlots) {
      if (!slot.teacherId) continue;
      const gName = groupById.get(slot.groupId)?.norm || "";
      const key = `${gName}|${subjectKey(slot.subject.name)}`;
      const list = currentTeachers.get(key) || [];
      list.push({ teacherId: slot.teacherId, topics: noteTopics(slot.notes, slot.subject.name) });
      currentTeachers.set(key, list);
    }
    // Самый частый учитель; если у урока есть раздел — сначала среди уроков того же раздела
    const topTeacher = (list: Array<{ teacherId: number; topics: Set<string> }> | undefined, topics: Set<string>) => {
      if (!list || list.length === 0) return null;
      const sameTopic = topics.size > 0 ? list.filter((x) => sharesTopic(x.topics, topics)) : [];
      const pool = sameTopic.length > 0 ? sameTopic : list;
      const counts = new Map<number, number>();
      for (const x of pool) counts.set(x.teacherId, (counts.get(x.teacherId) || 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    };

    // Учителя, найденные по подсказкам в самом файле: класс + предмет → учитель
    const hintCache = new Map<string, number | null>();
    const resolveHint = (hint: string) => {
      if (!hintCache.has(hint)) hintCache.set(hint, matchEmployeeByHint(hint, employees)?.id ?? null);
      return hintCache.get(hint) ?? null;
    };
    const fileTeachers = new Map<string, Set<number>>();
    for (const slot of incomingSlots) {
      if (!slot.teacherName) continue;
      const id = resolveHint(slot.teacherName);
      if (!id) continue;
      const key = `${slot.groupName}|${subjectKey(slot.subjectName)}`;
      const set = fileTeachers.get(key) || new Set<number>();
      set.add(id);
      fileTeachers.set(key, set);
    }

    // Ячейки, где обе подгруппы на одном предмете: ключ ячейки → предмет
    const cellParts = new Map<string, ParsedSlot[]>();
    for (const slot of incomingSlots) {
      if (!slot.subgroup) continue;
      const cellKey = `${slot.dayOfWeek}|${slot.startTime}|${slot.groupName}`;
      cellParts.set(cellKey, [...(cellParts.get(cellKey) || []), slot]);
    }
    const sameSubjectSplitTeachers = (slot: ParsedSlot, topics: Set<string>): number[] | null => {
      if (!slot.subgroup) return null;
      const parts = cellParts.get(`${slot.dayOfWeek}|${slot.startTime}|${slot.groupName}`) || [];
      if (parts.length !== 2 || subjectKey(parts[0].subjectName) !== subjectKey(parts[1].subjectName)) return null;
      const classes = slot.jointKey ? slot.jointKey.split("+") : [slot.groupName];
      const ids: number[] = [];
      for (const cls of classes) {
        const id = topTeacher(currentTeachers.get(`${cls}|${subjectKey(slot.subjectName)}`), topics);
        if (id && !ids.includes(id)) ids.push(id);
      }
      return ids;
    };

    const teacherStats = { fromFile: 0, fromCurrent: 0, missing: 0, unmatchedHints: new Set<string>() };
    const pickTeacher = (
      slot: ParsedSlot,
      existing?: (typeof existingSlots)[0]
    ): { teacherId: number | null; source: TeacherSource; hint?: string } => {
      const key = `${slot.groupName}|${subjectKey(slot.subjectName)}`;
      if (slot.teacherName) {
        const id = resolveHint(slot.teacherName);
        if (id) return { teacherId: id, source: "file" };
        // Учитель указан в файле, но не найден среди сотрудников — не подставляем чужого
        teacherStats.unmatchedHints.add(slot.teacherName);
        return { teacherId: null, source: "none", hint: slot.teacherName };
      }
      const fromFile = fileTeachers.get(key);
      if (fromFile && fromFile.size === 1 && !slot.subgroup) return { teacherId: [...fromFile][0], source: "file" };
      const topics = noteTopics(slot.notes, slot.subjectName);
      if (existing?.teacherId && subjectKey(existing.subject.name) === subjectKey(slot.subjectName)) {
        // Тот же предмет в той же ячейке: учитель остаётся, если раздел не сменился (Физика → Биология)
        const existingTopics = noteTopics(existing.notes, existing.subject.name);
        if (topics.size === 0 || existingTopics.size === 0 || sharesTopic(topics, existingTopics)) {
          return { teacherId: existing.teacherId, source: "current" };
        }
      }
      // Две группы на одном предмете («Английский язык 7/3» у 1-А+1-Б, «Speaking club 3/мини зал»):
      // нужны два учителя — берём текущих учителей предмета у классов группы по порядку
      const splitCandidates = sameSubjectSplitTeachers(slot, topics);
      if (splitCandidates) {
        const id = splitCandidates[(slot.subgroup || 1) - 1] ?? null;
        return id ? { teacherId: id, source: "current" } : { teacherId: null, source: "none" };
      }
      const current = topTeacher(currentTeachers.get(key), topics);
      if (current) return { teacherId: current, source: "current" };
      return { teacherId: null, source: "none" };
    };

    // --- 4. Сравнение ---
    const allKeys = new Set([...existingMap.keys(), ...incomingMap.keys()]);
    const diffItems: DiffItem[] = [];
    let addedCount = 0;
    let modifiedCount = 0;
    let removedCount = 0;
    let unchangedCount = 0;
    const affectedDaysSet = new Set<number>();
    const dayStats: Record<number, { changed: number; total: number }> = {
      1: { changed: 0, total: 0 },
      2: { changed: 0, total: 0 },
      3: { changed: 0, total: 0 },
      4: { changed: 0, total: 0 },
      5: { changed: 0, total: 0 },
    };
    const norm = (v?: string | null) => (v || "").trim().toLowerCase();

    for (const key of allKeys) {
      const existing = existingMap.get(key);
      const incoming = incomingMap.get(key);
      const [dayStr, startTime, groupName, subgroupStr] = key.split("_");
      const subgroup = parseInt(subgroupStr, 10) || 0;
      const dayOfWeek = parseInt(dayStr, 10);
      const timeRange = incoming
        ? `${incoming.startTime} - ${incoming.endTime}`
        : `${existing!.timeSlot.startTime} - ${existing!.timeSlot.endTime}`;
      const base = {
        id: key,
        dayOfWeek,
        dayName: DAY_NAMES[dayOfWeek] || `День ${dayOfWeek}`,
        timeSlotNumber: numberByStart.get(startTime) ?? existing?.timeSlot.number ?? 0,
        timeRange,
        groupName,
        subgroup,
      };
      const oldValue = existing
        ? {
            subjectName: existing.subject.name,
            roomName: existing.room?.name,
            teacherId: existing.teacherId ?? null,
            teacherName: existing.teacherId ? employeeMap.get(existing.teacherId) : undefined,
            notes: existing.notes || undefined,
            jointKey: existing.jointKey ?? null,
          }
        : undefined;

      let newValue: DiffItem["newValue"];
      if (incoming) {
        const teacher = pickTeacher(incoming, existing);
        if (teacher.source === "file") teacherStats.fromFile++;
        else if (teacher.source === "current") teacherStats.fromCurrent++;
        else teacherStats.missing++;
        newValue = {
          subjectName: incoming.subjectName,
          roomName: incoming.roomName,
          notes: incoming.notes,
          jointKey: incoming.jointKey ?? null,
          teacherId: teacher.teacherId,
          teacherSource: teacher.source,
          teacherName: teacher.teacherId ? employeeMap.get(teacher.teacherId) : undefined,
          ...(teacher.hint ? { teacherHint: teacher.hint } : {}),
        };
      }

      let status: DiffItem["status"];
      if (!existing) status = "ADDED";
      else if (!incoming) status = "REMOVED";
      else {
        const changed =
          norm(existing.subject.name) !== norm(newValue!.subjectName) ||
          norm(existing.room?.name) !== norm(newValue!.roomName) ||
          (existing.teacherId ?? null) !== (newValue!.teacherId ?? null) ||
          norm(existing.notes) !== norm(newValue!.notes) ||
          (existing.jointKey ?? null) !== (newValue!.jointKey ?? null);
        status = changed ? "MODIFIED" : "UNCHANGED";
      }

      if (dayStats[dayOfWeek]) dayStats[dayOfWeek].total++;
      if (status === "ADDED") addedCount++;
      else if (status === "REMOVED") removedCount++;
      else if (status === "MODIFIED") modifiedCount++;
      else unchangedCount++;
      if (status !== "UNCHANGED") {
        affectedDaysSet.add(dayOfWeek);
        if (dayStats[dayOfWeek]) dayStats[dayOfWeek].changed++;
      }

      diffItems.push({
        ...base,
        status,
        ...(existing ? { existingSlotId: existing.id } : {}),
        ...(oldValue ? { oldValue } : {}),
        ...(newValue ? { newValue } : {}),
      });
    }

    diffItems.sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      if (a.timeRange !== b.timeRange) return a.timeRange.localeCompare(b.timeRange);
      const byGroup = a.groupName.localeCompare(b.groupName, undefined, { numeric: true });
      return byGroup || (a.subgroup ?? 0) - (b.subgroup ?? 0);
    });

    const daySummaries = Object.entries(dayStats)
      .map(([d, stat]) => ({
        dayOfWeek: parseInt(d, 10),
        dayName: DAY_NAMES[parseInt(d, 10)] || "",
        changedCount: stat.changed,
        totalCount: stat.total,
      }))
      .filter((s) => s.totalCount > 0);

    const affectedDays = Array.from(affectedDaysSet).sort((a, b) => a - b);
    return {
      stats: {
        totalIncoming: incomingSlots.length,
        addedCount,
        modifiedCount,
        removedCount,
        unchangedCount,
        affectedDays,
        isSingleDay: affectedDays.length === 1,
        bellChangedCount: bellSchedule.periods.filter((p) => p.status === "NEW" || p.status === "CHANGED").length,
        teachers: {
          fromFile: teacherStats.fromFile,
          fromCurrent: teacherStats.fromCurrent,
          missing: teacherStats.missing,
          unmatchedHints: [...teacherStats.unmatchedHints].sort(),
        },
      },
      daySummaries,
      diffItems,
      bellSchedule,
    };
  }

  /**
   * Диапазон классов для нового звонка из неполного файла (например только 1–4 классы):
   * звонок ограничивается параллелями файла, если они уже, чем параллели школы.
   */
  static newPeriodSpan(
    lessons: Array<{ groupName: string }>,
    schoolGrades: number[]
  ): { min: number | null; max: number | null } {
    const grades = lessons.map((l) => gradeOfGroup({ name: l.groupName })).filter((g): g is number => g !== null);
    if (grades.length === 0 || schoolGrades.length === 0) return { min: null, max: null };
    const min = Math.min(...grades);
    const max = Math.max(...grades);
    return {
      min: min > schoolGrades[0] ? min : null,
      max: max < schoolGrades[schoolGrades.length - 1] ? max : null,
    };
  }

  /** Параллели школы: классы, у которых уже есть уроки. */
  private static schoolGrades(
    existingSlots: Array<{ groupId: number }>,
    groupById: Map<number, { name: string; grade: number | null }>
  ): number[] {
    const grades = new Set<number>();
    for (const slot of existingSlots) {
      const grade = gradeOfGroup(groupById.get(slot.groupId));
      if (grade !== null) grades.add(grade);
    }
    return [...grades].sort((a, b) => a - b);
  }

  /**
   * Сводит текущие звонки и звонки из файла в один ряд, упорядоченный по времени начала.
   * Звонок из файла сопоставляется с текущим по времени начала. Диапазон классов меняется,
   * только если в файле есть все параллели школы; новый звонок из неполного файла
   * получает диапазон параллелей файла.
   */
  static mergeBellSchedule(
    timeSlots: Array<{ number: number; startTime: string; endTime: string; minGrade: number | null; maxGrade: number | null }>,
    planned: PlannedPeriod[],
    coversAllGrades: boolean,
    newPeriodSpan: { min: number | null; max: number | null } = { min: null, max: null }
  ): { coversAllGrades: boolean; periods: BellPeriodChange[] } {
    const byStart = new Map(timeSlots.map((ts) => [ts.startTime, ts]));
    const plannedStarts = new Set(planned.map((p) => p.startTime));
    const rows: Omit<BellPeriodChange, "number">[] = [];

    for (const p of planned) {
      const old = byStart.get(p.startTime);
      const minGrade = coversAllGrades ? p.minGrade : old ? old.minGrade ?? null : newPeriodSpan.min;
      const maxGrade = coversAllGrades ? p.maxGrade : old ? old.maxGrade ?? null : newPeriodSpan.max;
      if (!old) {
        rows.push({ startTime: p.startTime, endTime: p.endTime, minGrade, maxGrade, status: "NEW" });
        continue;
      }
      const same =
        old.endTime === p.endTime && (old.minGrade ?? null) === minGrade && (old.maxGrade ?? null) === maxGrade;
      rows.push({
        startTime: p.startTime,
        endTime: p.endTime,
        minGrade,
        maxGrade,
        status: same ? "SAME" : "CHANGED",
        old: { startTime: old.startTime, endTime: old.endTime, minGrade: old.minGrade ?? null, maxGrade: old.maxGrade ?? null },
      });
    }
    for (const ts of timeSlots) {
      if (plannedStarts.has(ts.startTime)) continue;
      rows.push({
        startTime: ts.startTime,
        endTime: ts.endTime,
        minGrade: ts.minGrade ?? null,
        maxGrade: ts.maxGrade ?? null,
        status: "KEPT",
      });
    }

    rows.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return {
      coversAllGrades,
      periods: rows.map((row, idx) => {
        const number = idx + 1;
        const oldNumber = timeSlots.find((ts) => ts.startTime === row.startTime)?.number;
        // Сменился порядковый номер — звонок тоже считается изменённым
        const status = row.status === "SAME" && oldNumber !== number ? "CHANGED" : row.status;
        return { ...row, number, status };
      }),
    };
  }

  /**
   * Применяет импорт: сначала ряд звонков, затем удаления, затем новые и изменённые уроки.
   * Всё в одной транзакции: при ошибке расписание остаётся прежним.
   */
  static async applyDiff(
    diffItems: DiffItem[],
    options: { applyDays?: number[] } = {},
    userId?: number
  ): Promise<{ appliedCount: number; affectedDays: number[]; bellChangedCount: number }> {
    const { applyDays } = options;

    // Безопасно объединяем возможные дубли классов ("1A" / "1-А") перед применением
    await this.consolidateGroups();

    const targetItems =
      applyDays && applyDays.length > 0 ? diffItems.filter((item) => applyDays.includes(item.dayOfWeek)) : diffItems;
    const changedItems = targetItems.filter((item) => item.status !== "UNCHANGED");

    const [groups, subjects, timeSlots, rooms, employees, existingSlots] = await Promise.all([
      prisma.group.findMany({ orderBy: { id: "asc" } }),
      prisma.subject.findMany(),
      prisma.timeSlot.findMany({ orderBy: { startTime: "asc" } }),
      prisma.room.findMany(),
      prisma.employee.findMany(),
      prisma.scheduleSlot.findMany({ where: { isActive: true }, select: { groupId: true } }),
    ]);

    // Ряд звонков пересчитываем на сервере из всех уроков файла (а не берём от клиента)
    const incomingLessons = diffItems
      .filter((item) => item.status !== "REMOVED" && item.newValue)
      .map((item) => ({ ...splitTimeRange(item.timeRange)!, groupName: this.normalizeGroupName(item.groupName) }))
      .filter((l) => l.startTime && l.endTime);
    const groupById = new Map(groups.map((g) => [g.id, g]));
    const schoolGrades = this.schoolGrades(existingSlots, groupById);
    const plan = planPeriodsFromLessons(incomingLessons, schoolGrades);
    const bell = this.mergeBellSchedule(
      timeSlots,
      plan.periods,
      plan.coversAllGrades,
      this.newPeriodSpan(incomingLessons, schoolGrades)
    );
    const bellChangedCount = bell.periods.filter((p) => p.status === "NEW" || p.status === "CHANGED").length;

    if (changedItems.length === 0 && bellChangedCount === 0) {
      return { appliedCount: 0, affectedDays: [], bellChangedCount: 0 };
    }

    const groupMap = new Map<string, number>();
    for (const g of groups) {
      const n = this.normalizeGroupName(g.name);
      if (!groupMap.has(n) || g.name === n) groupMap.set(n, g.id);
    }
    const subjectMap = new Map(subjects.map((s) => [s.name.trim().toLowerCase(), s.id]));
    const roomMap = new Map(rooms.map((r) => [r.name.trim().toLowerCase(), r.id]));
    const employeeIds = new Set(employees.map((e) => e.id));
    const bahodur = employees.find(
      (e) => e.lastName.toLowerCase() === "эшонов" && e.firstName.toLowerCase().startsWith("б")
    );

    let appliedCount = 0;
    const touchedDays = new Set<number>();

    await prisma.$transaction(
      async (tx) => {
        // 1. Звонки: обновляем существующие, создаём новые, перенумеровываем по времени
        const periodIdByStart = new Map<string, number>();
        for (const ts of timeSlots) periodIdByStart.set(ts.startTime, ts.id);
        for (const p of bell.periods) {
          const existingId = periodIdByStart.get(p.startTime);
          if (existingId) {
            if (p.status === "CHANGED") {
              await tx.timeSlot.update({
                where: { id: existingId },
                data: { endTime: p.endTime, minGrade: p.minGrade, maxGrade: p.maxGrade },
              });
            }
          } else {
            const created = await tx.timeSlot.create({
              data: { number: -1000 - p.number, startTime: p.startTime, endTime: p.endTime, minGrade: p.minGrade, maxGrade: p.maxGrade },
            });
            periodIdByStart.set(p.startTime, created.id);
          }
        }
        const allPeriods = await tx.timeSlot.findMany({ orderBy: { startTime: "asc" } });
        // Двухфазная перенумерация: number уникален
        for (const ts of allPeriods) {
          await tx.timeSlot.update({ where: { id: ts.id }, data: { number: -ts.id } });
        }
        for (let i = 0; i < allPeriods.length; i++) {
          await tx.timeSlot.update({ where: { id: allPeriods[i].id }, data: { number: i + 1 } });
        }

        const groupIdFor = async (groupName: string) => {
          const canonicalGroup = this.normalizeGroupName(groupName);
          let groupId = groupMap.get(canonicalGroup);
          if (!groupId) {
            const gradeMatch = canonicalGroup.match(/^(\d{1,2})-/);
            const grade = gradeMatch ? parseInt(gradeMatch[1], 10) : null;
            const newGroup = await tx.group.create({ data: { name: canonicalGroup, grade, capacity: 30 } });
            groupId = newGroup.id;
            groupMap.set(canonicalGroup, groupId);
          }
          return groupId;
        };

        // 2. Удаления — до вставок, чтобы освободить ячейки
        for (const item of changedItems.filter((i) => i.status === "REMOVED")) {
          touchedDays.add(item.dayOfWeek);
          if (item.existingSlotId) {
            const res = await tx.scheduleSlot.deleteMany({ where: { id: item.existingSlotId } });
            appliedCount += res.count;
            continue;
          }
          const time = splitTimeRange(item.timeRange);
          const timeSlotId = time ? periodIdByStart.get(time.startTime) : undefined;
          if (!timeSlotId) continue;
          const groupId = await groupIdFor(item.groupName);
          const res = await tx.scheduleSlot.deleteMany({
            where: { dayOfWeek: item.dayOfWeek, timeSlotId, groupId, subgroup: item.subgroup ?? 0 },
          });
          appliedCount += res.count;
        }

        // 3. Новые и изменённые уроки
        for (const item of changedItems.filter((i) => i.status === "ADDED" || i.status === "MODIFIED")) {
          if (!item.newValue) continue;
          touchedDays.add(item.dayOfWeek);
          const time = splitTimeRange(item.timeRange);
          const timeSlotId = time ? periodIdByStart.get(time.startTime) : undefined;
          if (!timeSlotId) {
            throw new ValidationError(`Не найден звонок для урока «${item.newValue.subjectName}» (${item.timeRange})`);
          }
          const groupId = await groupIdFor(item.groupName);

          const resolved = resolveCanonicalSubject(item.newValue.subjectName);
          const canonicalName = resolved.canonicalName;
          const subKey = canonicalName.trim().toLowerCase();
          let subjectId = subjectMap.get(subKey);
          if (!subjectId) {
            const profile = CANONICAL_SUBJECT_PROFILES[canonicalName];
            const newSub = await tx.subject.create({
              data: {
                name: canonicalName,
                color: profile?.color || getSubjectColor(canonicalName),
                shortName: profile?.shortName || null,
                description: profile?.description || null,
              },
            });
            subjectId = newSub.id;
            subjectMap.set(subKey, subjectId);
          }

          let roomId: number | null = null;
          if (item.newValue.roomName) {
            const rKey = item.newValue.roomName.trim().toLowerCase();
            roomId = roomMap.get(rKey) || null;
            if (!roomId) {
              const newRoom = await tx.room.create({ data: { name: item.newValue.roomName.trim() } });
              roomId = newRoom.id;
              roomMap.set(rKey, roomId);
            }
          }

          // Учитель: найденный при сравнении (из файла или текущего расписания)
          let targetTeacherId: number | null =
            typeof item.newValue.teacherId === "number" && employeeIds.has(item.newValue.teacherId)
              ? item.newValue.teacherId
              : null;
          if (!targetTeacherId && item.newValue.teacherSource === undefined && item.newValue.teacherName) {
            // Совместимость со старым форматом diff: только имя учителя
            targetTeacherId = matchEmployeeByHint(item.newValue.teacherName, employees)?.id ?? null;
          }
          if (!targetTeacherId && (resolved.isSpeechAndThinking || resolved.isLogikaB || canonicalName === "Развитие речи и мышления")) {
            targetTeacherId = bahodur?.id ?? null;
          }

          const subgroup = item.subgroup ?? 0;
          const data = {
            subjectId,
            teacherId: targetTeacherId,
            roomId,
            notes: item.newValue.notes || null,
            jointKey: item.newValue.jointKey || null,
            isActive: true,
          };
          await tx.scheduleSlot.upsert({
            where: {
              dayOfWeek_timeSlotId_groupId_subgroup: { dayOfWeek: item.dayOfWeek, timeSlotId, groupId, subgroup },
            },
            create: { dayOfWeek: item.dayOfWeek, timeSlotId, groupId, subgroup, ...data },
            update: data,
          });
          appliedCount++;
        }

      },
      { timeout: 120_000, maxWait: 15_000 }
    );

    // Журнал — вне транзакции: ошибка записи журнала не должна откатывать расписание
    if (userId) {
      await prisma.actionLog
        .create({
          data: {
            userId,
            action: "UPDATE_SCHEDULE",
            details: {
              description: `Импорт расписания: применено ${appliedCount} изменений, звонков изменено: ${bellChangedCount}`,
              affectedDays: Array.from(touchedDays),
            },
          },
        })
        .catch((logErr: unknown) => console.warn("ActionLog schedule import note:", logErr));
    }

    return { appliedCount, affectedDays: Array.from(touchedDays).sort((a, b) => a - b), bellChangedCount };
  }

  /** Текст урока как в школьном файле: заметка или предмет, плюс кабинет. */
  static lessonLabel(slot: { subject: { name: string }; room?: { name: string } | null; notes?: string | null }): string {
    let label = (slot.notes || "").trim() || slot.subject.name;
    const room = slot.room?.name?.trim();
    if (room && !label.toLowerCase().endsWith(room.toLowerCase())) label = `${label} ${room}`;
    return label;
  }

  /**
   * Текст ячейки из её уроков: целый класс — как lessonLabel; две подгруппы — исходный текст
   * школьного файла (заметка) или «Предмет 7/3», «Плавание/СР».
   */
  static cellLabel(
    parts: Array<{ subgroup: number; subject: { name: string }; room?: { name: string } | null; notes?: string | null }>
  ): string {
    if (parts.length === 0) return "";
    if (parts.length === 1) {
      const p = parts[0];
      return p.subgroup ? `${this.lessonLabel(p)} (${p.subgroup} гр.)` : this.lessonLabel(p);
    }
    const sorted = [...parts].sort((a, b) => a.subgroup - b.subgroup);
    const note = (sorted[0].notes || "").trim();
    if (note && sorted.every((p) => (p.notes || "").trim() === note)) return note;
    const [a, b] = sorted;
    if (a.subject.name === b.subject.name && (a.room || b.room)) {
      return `${a.subject.name} ${a.room?.name ?? "—"}/${b.room?.name ?? "—"}`;
    }
    const part = (p: typeof a) => `${p.subject.name}${p.room ? ` ${p.room.name}` : ""}`;
    return `${part(a)}/${part(b)}`;
  }

  /** Данные для экспорта: звонки по времени, классы с уроками, уроки по ключу. */
  private static async loadExportData() {
    const [slots, timeSlots, groups, employees] = await Promise.all([
      prisma.scheduleSlot.findMany({
        where: { isActive: true },
        include: { timeSlot: true, subject: true, room: true },
      }),
      prisma.timeSlot.findMany({ orderBy: { startTime: "asc" } }),
      prisma.group.findMany(),
      prisma.employee.findMany({ select: { id: true, firstName: true, lastName: true } }),
    ]);
    const groupIdsWithSlots = new Set(slots.map((s) => s.groupId));
    const sortedGroups = groups
      .filter((g) => groupIdsWithSlots.has(g.id))
      .sort((a, b) => a.name.localeCompare(b.name, "ru", { numeric: true }));
    // Ячейка класса может содержать два урока (подгруппы)
    const cellMap = new Map<string, (typeof slots)[number][]>();
    for (const s of slots) {
      const key = `${s.dayOfWeek}_${s.timeSlotId}_${s.groupId}`;
      cellMap.set(key, [...(cellMap.get(key) || []), s]);
    }
    return { slots, timeSlots, sortedGroups, cellMap, employees };
  }

  /**
   * Экспорт расписания в Excel в раскладке школьного файла: блок на каждый день
   * (колонка «Время» и классы), перемены между звонками, совместные уроки объединены.
   */
  static async exportToExcel(): Promise<Buffer> {
    const { slots, timeSlots, sortedGroups, cellMap, employees } = await this.loadExportData();
    const activeDays = [1, 2, 3, 4, 5];
    const blockWidth = sortedGroups.length + 1;
    const rows: string[][] = [];
    const merges: XLSX.Range[] = [];

    rows.push(["Расписание уроков — Mezon Inspiring School"]);
    rows.push([]);
    const dayRow: string[] = [];
    const headRow: string[] = [];
    activeDays.forEach((day, i) => {
      const c0 = i * blockWidth;
      dayRow[c0] = DAY_NAMES[day];
      merges.push({ s: { r: 2, c: c0 }, e: { r: 2, c: c0 + blockWidth - 1 } });
      headRow[c0] = "Время";
      sortedGroups.forEach((g, gi) => (headRow[c0 + 1 + gi] = g.name));
    });
    rows.push(dayRow, headRow);

    for (let pi = 0; pi < timeSlots.length; pi++) {
      const ts = timeSlots[pi];
      const prev = pi > 0 ? timeSlots[pi - 1] : null;
      if (prev && prev.endTime < ts.startTime) {
        const r = rows.length;
        const breakRow: string[] = [];
        activeDays.forEach((_, i) => {
          const c0 = i * blockWidth;
          breakRow[c0] = `${prev.endTime}-${ts.startTime}`;
          breakRow[c0 + 1] = "Перемена";
          if (sortedGroups.length > 1) merges.push({ s: { r, c: c0 + 1 }, e: { r, c: c0 + sortedGroups.length } });
        });
        rows.push(breakRow);
      }

      const r = rows.length;
      const row: string[] = [];
      activeDays.forEach((day, i) => {
        const c0 = i * blockWidth;
        row[c0] = `${ts.startTime}-${ts.endTime}`;
        let runStart = -1;
        let runKey = "";
        const closeRun = (endIdx: number) => {
          if (runStart >= 0 && endIdx - runStart > 1) {
            merges.push({ s: { r, c: c0 + 1 + runStart }, e: { r, c: c0 + endIdx } });
          }
        };
        sortedGroups.forEach((g, gi) => {
          const parts = cellMap.get(`${day}_${ts.id}_${g.id}`) || [];
          const applies = periodAppliesToGrade(ts, gradeOfGroup(g));
          const label = parts.length ? this.cellLabel(parts) : applies ? "" : "Обед";
          row[c0 + 1 + gi] = label;
          // Совместный урок (объединённая ячейка школьного файла): соседние классы с одним jointKey
          const joint = parts.find((p) => p.jointKey)?.jointKey;
          const key = joint ? `${joint}|${label}` : "";
          if (key && key === runKey) return;
          closeRun(gi);
          runStart = key ? gi : -1;
          runKey = key;
        });
        closeRun(sortedGroups.length);
      });
      rows.push(row);
    }

    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    worksheet["!merges"] = merges;
    const cols: XLSX.ColInfo[] = [];
    activeDays.forEach(() => {
      cols.push({ wch: 12 });
      sortedGroups.forEach(() => cols.push({ wch: 18 }));
    });
    worksheet["!cols"] = cols;

    // Лист «Звонки»
    const bellRows: (string | number)[][] = [["№", "Начало", "Конец", "Для классов"]];
    timeSlots.forEach((ts, i) => {
      const range =
        ts.minGrade != null || ts.maxGrade != null ? `${ts.minGrade ?? 1}–${ts.maxGrade ?? "11"}` : "все";
      bellRows.push([i + 1, ts.startTime, ts.endTime, range]);
    });
    const bellSheet = XLSX.utils.aoa_to_sheet(bellRows);
    bellSheet["!cols"] = [{ wch: 4 }, { wch: 8 }, { wch: 8 }, { wch: 14 }];

    // Лист «Учителя»: кто, когда и где ведёт
    const employeeName = new Map(employees.map((e) => [e.id, `${e.lastName} ${e.firstName}`.trim()]));
    const groupName = new Map(sortedGroups.map((g) => [g.id, g.name]));
    const teacherRows: string[][] = [["Учитель", "День", "Время", "Класс", "Урок"]];
    slots
      .filter((s) => s.teacherId)
      .sort(
        (a, b) =>
          (employeeName.get(a.teacherId!) || "").localeCompare(employeeName.get(b.teacherId!) || "", "ru") ||
          a.dayOfWeek - b.dayOfWeek ||
          a.timeSlot.startTime.localeCompare(b.timeSlot.startTime)
      )
      .forEach((s) =>
        teacherRows.push([
          employeeName.get(s.teacherId!) || `#${s.teacherId}`,
          DAY_NAMES[s.dayOfWeek] || String(s.dayOfWeek),
          `${s.timeSlot.startTime}-${s.timeSlot.endTime}`,
          groupName.get(s.groupId) || String(s.groupId),
          s.subgroup ? `${this.lessonLabel(s)} (${s.subgroup} гр.)` : this.lessonLabel(s),
        ])
      );
    const teacherSheet = XLSX.utils.aoa_to_sheet(teacherRows);
    teacherSheet["!cols"] = [{ wch: 26 }, { wch: 12 }, { wch: 12 }, { wch: 7 }, { wch: 40 }];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Расписание");
    XLSX.utils.book_append_sheet(workbook, bellSheet, "Звонки");
    XLSX.utils.book_append_sheet(workbook, teacherSheet, "Учителя");
    return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  }

  /** Экспорт в CSV: та же раскладка, что и в Excel, без объединений. */
  static async exportToCsv(): Promise<string> {
    const { timeSlots, sortedGroups, cellMap } = await this.loadExportData();
    const activeDays = [1, 2, 3, 4, 5];
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines: string[] = [];

    const dayParts: string[] = [];
    const headParts: string[] = [];
    for (const day of activeDays) {
      dayParts.push(DAY_NAMES[day], ...sortedGroups.map(() => ""));
      headParts.push("Время", ...sortedGroups.map((g) => g.name));
    }
    lines.push(dayParts.map(esc).join(","), headParts.map(esc).join(","));

    for (const ts of timeSlots) {
      const parts: string[] = [];
      for (const day of activeDays) {
        parts.push(`${ts.startTime}-${ts.endTime}`);
        for (const g of sortedGroups) {
          const cell = cellMap.get(`${day}_${ts.id}_${g.id}`) || [];
          parts.push(cell.length ? this.cellLabel(cell) : periodAppliesToGrade(ts, gradeOfGroup(g)) ? "" : "Обед");
        }
      }
      lines.push(parts.map(esc).join(","));
    }
    return lines.join("\n");
  }
}
