// src/services/ScheduleImportExportService.ts
import * as XLSX from "xlsx";
import { parse } from "csv-parse/sync";
import { prisma } from "../prisma";
import { ValidationError, NotFoundError } from "../utils/errors";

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
}

export interface DiffItem {
  id: string;
  dayOfWeek: number;
  dayName: string;
  timeSlotNumber: number;
  timeRange: string;
  groupName: string;
  status: "ADDED" | "MODIFIED" | "REMOVED" | "UNCHANGED";
  oldValue?: {
    subjectName: string;
    teacherName?: string;
    roomName?: string;
  };
  newValue?: {
    subjectName: string;
    teacherName?: string;
    roomName?: string;
    notes?: string;
  };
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
  };
  daySummaries: Array<{
    dayOfWeek: number;
    dayName: string;
    changedCount: number;
    totalCount: number;
  }>;
  diffItems: DiffItem[];
  availableSheets?: string[];
  selectedSheet?: string;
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
  if (/^георг?афия\s*[\/]\s*(?:основы экономических знаний|экономика)$/i.test(clean)) {
    return { canonicalName: "География", extraNote: "Основы экономических знаний" };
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
    clean = clean.replace(/\bкласс\b/gi, "").trim();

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

          // 6. ScheduleSlot (unique [dayOfWeek, timeSlotId, groupId])
          const dupSlots = await tx.scheduleSlot.findMany({
            where: { groupId: dup.id },
          });
          for (const slot of dupSlots) {
            const existsInPrimary = await tx.scheduleSlot.findUnique({
              where: {
                dayOfWeek_timeSlotId_groupId: {
                  dayOfWeek: slot.dayOfWeek,
                  timeSlotId: slot.timeSlotId,
                  groupId: primary.id,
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
                dayOfWeek_timeSlotId_groupId: {
                  dayOfWeek: slot.dayOfWeek,
                  timeSlotId: slot.timeSlotId,
                  groupId: slot.groupId,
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
   * Разбирает текст ячейки урока (выделяет предмет, кабинет, учителя, заметки)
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
      .trim();
    if (!trimmed || trimmed === "—" || trimmed === "-") {
      return { subjectName: "" };
    }

    // 0. Специальный паттерн: Логика Б / Логика (Б.) / Логика Б. -> Предмет "Развитие речи и мышления", учитель "Эшонов Баходур"
    if (/^логика\s*(?:\(?\s*б\.?\s*\)?|б\.?)$/i.test(trimmed)) {
      return {
        subjectName: "Развитие речи и мышления",
        teacherName: "Эшонов Баходур",
        notes: trimmed,
      };
    }

    // 0.1 Развитие речи и мышления / Развитие речи / РРМ -> Предмет "Развитие речи и мышления", учитель "Эшонов Баходур"
    if (/^(?:развитие\s+речи(?:\s+и\s+мышления)?|ррм|развитие\s+мышления)$/i.test(trimmed)) {
      return {
        subjectName: "Развитие речи и мышления",
        teacherName: "Эшонов Баходур",
        notes: trimmed,
      };
    }

    // 0.1 Нормализация сокращений и типичных вариантов
    // СР / С.Р. / Самостоятельная работа
    if (/^(?:с\.?р\.?|самостоятельная\s+работа)$/i.test(trimmed)) {
      return { subjectName: "СР", notes: trimmed };
    }

    // Актёрское мастерство / Актерское мастерство / АМ
    if (/^(?:акт[её]рское\s+мастерство(?:\s*-\s*)?|ам)$/i.test(trimmed)) {
      return { subjectName: "Актёрское мастерство", notes: trimmed };
    }

    // Science split patterns (например Science 5-А физика)
    const scienceSplit = trimmed.match(/^science\s+(?:(?:\d{1,2}-[А-ЯЁA-Z]\s+)?(.*))$/i);
    if (scienceSplit) {
      return { subjectName: "Science", notes: trimmed };
    }

    // 1. Паттерн "Музыка Латыпова Э.Р." или "Русский яз. Темлянцева В." (ФИО учителя в ячейке)
    const teacherMatch = trimmed.match(/^(.*?)\s+([А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.?(?:[А-ЯЁ]\.?)?)$/);
    if (teacherMatch && teacherMatch[1].length > 2) {
      const resolved = resolveCanonicalSubject(teacherMatch[1].trim());
      return {
        subjectName: resolved.canonicalName,
        teacherName: teacherMatch[2].trim(),
        notes: trimmed,
      };
    }

    // 2. Паттерны кабинетов: "Speaking club 3/мини зал", "Узбекский язык 4/мини зал", "Английский язык 7/3", "Узбекский язык 3/лаб.", "Узбекский язык 7"
    const roomMatch = trimmed.match(
      /^(.*?)\s+((?:\d+\/\d+|\d+\/лаб\.?|\d+\/мини зал|\d+|каб\.?\s*\d+|мини зал|лаб\.?))$/i
    );
    if (roomMatch && roomMatch[1].length > 2) {
      const resolved = resolveCanonicalSubject(roomMatch[1].trim());
      return {
        subjectName: resolved.canonicalName,
        roomName: roomMatch[2].trim(),
        notes: trimmed,
      };
    }

    // 3. Дополнительный паттерн для кабинетов с префиксом Кабинет/каб./зал
    const genericRoomMatch = trimmed.match(/^(.*?)\s+(?:Кабинеты?|каб\.?|зал|лаб\.?|№)\s*(.*)$/i);
    if (genericRoomMatch && genericRoomMatch[1].length > 2) {
      const resolved = resolveCanonicalSubject(genericRoomMatch[1].trim());
      return {
        subjectName: resolved.canonicalName,
        roomName: genericRoomMatch[2].trim() || genericRoomMatch[0].replace(genericRoomMatch[1], "").trim(),
        notes: trimmed,
      };
    }

    // 4. Общая каноническая нормализация предмета
    const resolved = resolveCanonicalSubject(trimmed);
    return {
      subjectName: resolved.canonicalName,
      teacherName: (resolved.isLogikaB || resolved.isSpeechAndThinking) ? "Эшонов Баходур" : undefined,
      notes: resolved.extraNote ? `${trimmed} (${resolved.extraNote})` : trimmed,
    };
  }

  /**
   * Возвращает список всех листов книги и рекомендуемый активный лист расписания
   */
  static getAvailableSheets(buffer: Buffer): { sheets: string[]; defaultSheet: string } {
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheets = workbook.SheetNames || [];
    if (sheets.length === 0) {
      return { sheets: ["Sheet1"], defaultSheet: "Sheet1" };
    }

    const activeTabIdx = (workbook.Workbook?.Views?.[0] as any)?.activeTab;
    let bestSheet = sheets[0];
    let bestScore = -1;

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

    return { sheets, defaultSheet: bestSheet };
  }

  /**
   * Читает файл (CSV или XLSX) в 2D массив строк с поддержкой выбора листа и раскрытием объединенных ячеек (!merges)
   */
  static fileToGrid(buffer: Buffer, filename: string, sheetName?: string): string[][] {
    const isCsv = filename.toLowerCase().endsWith(".csv");
    if (isCsv) {
      const text = buffer.toString("utf-8");
      try {
        return parse(text, {
          skip_empty_lines: false,
          relax_column_count: true,
          trim: true,
        }) as string[][];
      } catch (err) {
        // Fallback если csv нестандартный
        return text.split(/\r?\n/).map((line) => line.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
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

    return grid;
  }

  /**
   * Основной парсер расписания из 2D массива
   */
  static parseGrid(grid: string[][]): ParsedSlot[] {
    const slots: ParsedSlot[] = [];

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

          const parsed = this.parseLessonCell(cellValue);
          if (parsed.subjectName) {
            rowSlots.push({
              dayOfWeek: span.dayOfWeek,
              timeSlotNumber: currentLessonNumber,
              startTime: timeRange.startTime,
              endTime: timeRange.endTime,
              groupName: meta.groupName,
              subjectName: parsed.subjectName,
              roomName: parsed.roomName,
              teacherName: parsed.teacherName,
              notes: parsed.notes,
            });
            rowHasLessons = true;
          }
        }
      }

      if (rowHasLessons) {
        slots.push(...rowSlots);
        currentLessonNumber++;
      }
    }

    return slots;
  }

  /**
   * Сравнивает входящие слоты с существующими в базе данных
   */
  static async computeDiff(incomingSlots: ParsedSlot[]): Promise<ScheduleDiffResult> {
    // Сначала безопасно дедуплицируем классы (например "1A" и "1-А") и предметы
    await this.consolidateGroups();
    await this.consolidateSubjects();

    // Загружаем справочники
    const [groups, subjects, timeSlots, rooms, employees, existingSlots] = await Promise.all([
      prisma.group.findMany({ select: { id: true, name: true } }),
      prisma.subject.findMany({ select: { id: true, name: true, shortName: true } }),
      prisma.timeSlot.findMany({ orderBy: { number: "asc" } }),
      prisma.room.findMany({ select: { id: true, name: true } }),
      prisma.employee.findMany({ select: { id: true, firstName: true, lastName: true } }),
      prisma.scheduleSlot.findMany({
        where: { isActive: true },
        include: {
          timeSlot: true,
          subject: true,
          room: true,
        },
      }),
    ]);

    const employeeMap = new Map(employees.map((e) => [e.id, `${e.lastName} ${e.firstName}`.trim()]));

    // Сопоставление времени с timeSlot
    const matchTimeSlotNumber = (startTime: string, endTime: string): number => {
      const exact = timeSlots.find((ts) => ts.startTime === startTime && ts.endTime === endTime);
      if (exact) return exact.number;

      const byStart = timeSlots.find((ts) => ts.startTime === startTime);
      if (byStart) return byStart.number;

      return 1;
    };

    // Определяем список классов и дней, присутствующих во входящем файле,
    // чтобы импорт начальной школы (1-4) не удалял старшую (5-11), а импорт 1 дня не удалял другие дни.
    const importedGroups = new Set<string>();
    const importedDays = new Set<number>();
    const incomingMap = new Map<string, ParsedSlot>();

    for (const slot of incomingSlots) {
      const normGroup = this.normalizeGroupName(slot.groupName);
      slot.groupName = normGroup;
      importedGroups.add(normGroup);
      importedDays.add(slot.dayOfWeek);

      const slotNum = slot.timeSlotNumber || matchTimeSlotNumber(slot.startTime, slot.endTime);
      slot.timeSlotNumber = slotNum;
      const key = `${slot.dayOfWeek}_${slotNum}_${normGroup}`;
      incomingMap.set(key, slot);
    }

    // Группируем существующие слоты по ключу: "day_slotNumber_groupName" (только для классов и дней из файла)
    const existingMap = new Map<string, (typeof existingSlots)[0]>();
    const groupById = new Map(groups.map((g) => [g.id, this.normalizeGroupName(g.name)]));

    for (const slot of existingSlots) {
      const gName = groupById.get(slot.groupId) || "";
      if (gName && importedGroups.has(gName) && importedDays.has(slot.dayOfWeek)) {
        const key = `${slot.dayOfWeek}_${slot.timeSlot.number}_${gName}`;
        existingMap.set(key, slot);
      }
    }

    // Формируем объединенный список ключей
    const allKeys = new Set([...existingMap.keys(), ...incomingMap.keys()]);

    const diffItems: DiffItem[] = [];
    let addedCount = 0;
    let modifiedCount = 0;
    let removedCount = 0;
    let unchangedCount = 0;
    const affectedDaysSet = new Set<number>();

    // Считаем дни (Пн - Пт)
    const dayStats: Record<number, { changed: number; total: number }> = {
      1: { changed: 0, total: 0 },
      2: { changed: 0, total: 0 },
      3: { changed: 0, total: 0 },
      4: { changed: 0, total: 0 },
      5: { changed: 0, total: 0 },
    };

    for (const key of allKeys) {
      const parts = key.split("_");
      const dayOfWeek = parseInt(parts[0], 10);
      const timeSlotNumber = parseInt(parts[1], 10);
      const groupName = parts[2];

      const existing = existingMap.get(key);
      const incoming = incomingMap.get(key);

      const dayName = DAY_NAMES[dayOfWeek] || `День ${dayOfWeek}`;
      const timeRange = incoming
        ? `${incoming.startTime} - ${incoming.endTime}`
        : existing
        ? `${existing.timeSlot.startTime} - ${existing.timeSlot.endTime}`
        : `Урок ${timeSlotNumber}`;

      if (dayStats[dayOfWeek]) {
        dayStats[dayOfWeek].total++;
      }

      if (!existing && incoming) {
        // ADDED
        addedCount++;
        affectedDaysSet.add(dayOfWeek);
        if (dayStats[dayOfWeek]) dayStats[dayOfWeek].changed++;

        diffItems.push({
          id: key,
          dayOfWeek,
          dayName,
          timeSlotNumber,
          timeRange,
          groupName,
          status: "ADDED",
          newValue: {
            subjectName: incoming.subjectName,
            roomName: incoming.roomName,
            teacherName: incoming.teacherName,
            notes: incoming.notes,
          },
        });
      } else if (existing && !incoming) {
        // REMOVED
        removedCount++;
        affectedDaysSet.add(dayOfWeek);
        if (dayStats[dayOfWeek]) dayStats[dayOfWeek].changed++;

        diffItems.push({
          id: key,
          dayOfWeek,
          dayName,
          timeSlotNumber,
          timeRange,
          groupName,
          status: "REMOVED",
          oldValue: {
            subjectName: existing.subject.name,
            roomName: existing.room?.name,
            teacherName: existing.teacherId ? employeeMap.get(existing.teacherId) : undefined,
          },
        });
      } else if (existing && incoming) {
        // Сравниваем предмет, кабинет, учителя и время звонка
        const isSubjectDiff = existing.subject.name.trim().toLowerCase() !== incoming.subjectName.trim().toLowerCase();
        const isRoomDiff = incoming.roomName
          ? existing.room?.name?.trim().toLowerCase() !== incoming.roomName.trim().toLowerCase()
          : Boolean(existing.room?.name);
        const oldTeacher = existing.teacherId ? employeeMap.get(existing.teacherId) : undefined;
        const isTeacherDiff = incoming.teacherName
          ? oldTeacher?.trim().toLowerCase() !== incoming.teacherName.trim().toLowerCase()
          : false;
        const isTimeDiff =
          existing.timeSlot.startTime !== incoming.startTime || existing.timeSlot.endTime !== incoming.endTime;

        if (isSubjectDiff || isRoomDiff || isTeacherDiff || isTimeDiff) {
          // MODIFIED
          modifiedCount++;
          affectedDaysSet.add(dayOfWeek);
          if (dayStats[dayOfWeek]) dayStats[dayOfWeek].changed++;

          diffItems.push({
            id: key,
            dayOfWeek,
            dayName,
            timeSlotNumber,
            timeRange,
            groupName,
            status: "MODIFIED",
            oldValue: {
              subjectName: existing.subject.name,
              roomName: existing.room?.name,
              teacherName: oldTeacher,
            },
            newValue: {
              subjectName: incoming.subjectName,
              roomName: incoming.roomName,
              teacherName: incoming.teacherName,
              notes: incoming.notes,
            },
          });
        } else {
          // UNCHANGED
          unchangedCount++;
          diffItems.push({
            id: key,
            dayOfWeek,
            dayName,
            timeSlotNumber,
            timeRange,
            groupName,
            status: "UNCHANGED",
            oldValue: {
              subjectName: existing.subject.name,
              roomName: existing.room?.name,
              teacherName: oldTeacher,
            },
            newValue: {
              subjectName: incoming.subjectName,
              roomName: incoming.roomName,
              teacherName: incoming.teacherName,
            },
          });
        }
      }
    }

    // Сортировка: по дню, номеру урока и названию класса
    diffItems.sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      if (a.timeSlotNumber !== b.timeSlotNumber) return a.timeSlotNumber - b.timeSlotNumber;
      return a.groupName.localeCompare(b.groupName, undefined, { numeric: true });
    });

    const affectedDays = Array.from(affectedDaysSet).sort((a, b) => a - b);

    const daySummaries = Object.entries(dayStats)
      .map(([d, stat]) => ({
        dayOfWeek: parseInt(d, 10),
        dayName: DAY_NAMES[parseInt(d, 10)] || "",
        changedCount: stat.changed,
        totalCount: stat.total,
      }))
      .filter((s) => s.totalCount > 0);

    return {
      stats: {
        totalIncoming: incomingSlots.length,
        addedCount,
        modifiedCount,
        removedCount,
        unchangedCount,
        affectedDays,
        isSingleDay: affectedDays.length === 1,
      },
      daySummaries,
      diffItems,
    };
  }

  /**
   * Применяет изменения в расписании (с поддержкой частичного применения по дням)
   */
  static async applyDiff(
    diffItems: DiffItem[],
    options: { applyDays?: number[] } = {},
    userId?: number
  ): Promise<{ appliedCount: number; affectedDays: number[] }> {
    const { applyDays } = options;

    // Безопасно объединяем возможные дубли классов ("1A" / "1-А") перед применением
    await this.consolidateGroups();

    // Фильтруем элементы diff, если выбраны только конкретные дни
    const targetItems =
      applyDays && applyDays.length > 0
        ? diffItems.filter((item) => applyDays.includes(item.dayOfWeek))
        : diffItems;

    // Фильтруем только те, где реально есть изменения
    const changedItems = targetItems.filter((item) => item.status !== "UNCHANGED");

    if (changedItems.length === 0) {
      return { appliedCount: 0, affectedDays: [] };
    }

    // Загружаем справочники
    const [groups, subjects, timeSlots, rooms, employees] = await Promise.all([
      prisma.group.findMany({ orderBy: { id: "asc" } }),
      prisma.subject.findMany(),
      prisma.timeSlot.findMany(),
      prisma.room.findMany(),
      prisma.employee.findMany(),
    ]);

    const groupMap = new Map<string, number>();
    for (const g of groups) {
      const norm = this.normalizeGroupName(g.name);
      // Сохраняем каноническую группу, если она уже есть
      if (!groupMap.has(norm) || g.name === norm) {
        groupMap.set(norm, g.id);
      }
    }

    const subjectMap = new Map(subjects.map((s) => [s.name.trim().toLowerCase(), s.id]));
    const roomMap = new Map(rooms.map((r) => [r.name.trim().toLowerCase(), r.id]));
    const timeSlotByNumber = new Map(timeSlots.map((ts) => [ts.number, ts]));

    let appliedCount = 0;
    const touchedDays = new Set<number>();

    // Выполняем в транзакции
    await prisma.$transaction(async (tx) => {
      for (const item of changedItems) {
        touchedDays.add(item.dayOfWeek);
        const canonicalGroup = this.normalizeGroupName(item.groupName);

        // Получаем groupId
        let groupId = groupMap.get(canonicalGroup);
        if (!groupId) {
          const gradeMatch = canonicalGroup.match(/^(\d{1,2})-/);
          const grade = gradeMatch ? parseInt(gradeMatch[1], 10) : null;
          const newGroup = await tx.group.create({
            data: { name: canonicalGroup, grade, capacity: 30 },
          });
          groupId = newGroup.id;
          groupMap.set(canonicalGroup, groupId);
        }

        // Получаем или обновляем timeSlotId
        const timeParts = item.timeRange.split("-").map((t) => t.trim());
        const startTime = timeParts[0] || "08:30";
        const endTime = timeParts[1] || "09:10";

        let existingTs = timeSlotByNumber.get(item.timeSlotNumber);
        if (!existingTs) {
          existingTs = await tx.timeSlot.create({
            data: {
              number: item.timeSlotNumber,
              startTime,
              endTime,
            },
          });
          timeSlotByNumber.set(item.timeSlotNumber, existingTs);
        } else if (
          /^\d{2}:\d{2}$/.test(startTime) &&
          /^\d{2}:\d{2}$/.test(endTime) &&
          (existingTs.startTime !== startTime || existingTs.endTime !== endTime)
        ) {
          existingTs = await tx.timeSlot.update({
            where: { id: existingTs.id },
            data: { startTime, endTime },
          });
          timeSlotByNumber.set(item.timeSlotNumber, existingTs);
        }
        const timeSlotId = existingTs.id;

        if (item.status === "REMOVED") {
          // Удаляем слот
          await tx.scheduleSlot.deleteMany({
            where: {
              dayOfWeek: item.dayOfWeek,
              timeSlotId,
              groupId,
            },
          });
          appliedCount++;
        } else if (item.status === "ADDED" || item.status === "MODIFIED") {
          if (!item.newValue) continue;

          // Находим или создаем предмет с каноническим профилем и концептуальным цветом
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

          // Находим кабинет, если указан
          let roomId: number | null = null;
          if (item.newValue.roomName) {
            const rKey = item.newValue.roomName.trim().toLowerCase();
            roomId = roomMap.get(rKey) || null;
            if (!roomId) {
              const newRoom = await tx.room.create({
                data: { name: item.newValue.roomName.trim() },
              });
              roomId = newRoom.id;
              roomMap.set(rKey, roomId);
            }
          }

          // Назначаем учителя ТОЛЬКО если он явно указан в файле (если нет - teacherId: null)
          let targetTeacherId: number | null = null;
          if (item.newValue.teacherName) {
            const rawTeacher = item.newValue.teacherName.trim().toLowerCase();
            const words = rawTeacher.split(/\s+/).filter(Boolean);
            const found = employees.find((e) => {
              const full = `${e.lastName} ${e.firstName}`.toLowerCase();
              const fullRev = `${e.firstName} ${e.lastName}`.toLowerCase();
              const short = `${e.lastName} ${e.firstName[0]}.`.toLowerCase();
              return (
                full.includes(rawTeacher) ||
                fullRev.includes(rawTeacher) ||
                short.includes(rawTeacher) ||
                rawTeacher.includes(e.lastName.toLowerCase()) ||
                (words.length > 1 && words.every((w) => full.includes(w) || fullRev.includes(w)))
              );
            });
            if (found) {
              targetTeacherId = found.id;
            }
          }

          if (!targetTeacherId && (resolved.isSpeechAndThinking || resolved.isLogikaB || canonicalName === "Развитие речи и мышления")) {
            const bahodur = employees.find(
              (e) => e.lastName.toLowerCase() === "эшонов" && e.firstName.toLowerCase().startsWith("б")
            );
            if (bahodur) targetTeacherId = bahodur.id;
          }

          // Сохраняем (upsert по уникальному ключу [dayOfWeek, timeSlotId, groupId])
          await tx.scheduleSlot.upsert({
            where: {
              dayOfWeek_timeSlotId_groupId: {
                dayOfWeek: item.dayOfWeek,
                timeSlotId,
                groupId,
              },
            },
            create: {
              dayOfWeek: item.dayOfWeek,
              timeSlotId,
              groupId,
              subjectId,
              teacherId: targetTeacherId,
              roomId,
              notes: item.newValue.notes || null,
              isActive: true,
            },
            update: {
              subjectId,
              teacherId: targetTeacherId,
              roomId,
              notes: item.newValue.notes || null,
              isActive: true,
            },
          });

          appliedCount++;
        }
      }

      // Логируем операцию
      if (userId) {
        try {
          await tx.actionLog.create({
            data: {
              userId,
              action: "UPDATE_SCHEDULE",
              details: {
                description: `Импорт расписания: применено ${appliedCount} изменений`,
                affectedDays: Array.from(touchedDays),
              },
            },
          });
        } catch (logErr) {
          console.warn("ActionLog schedule import note:", logErr);
        }
      }
    });

    return { appliedCount, affectedDays: Array.from(touchedDays) };
  }

  /**
   * Красивый экспорт школьного расписания в Excel (.xlsx)
   */
  static async exportToExcel(): Promise<Buffer> {
    const [slots, timeSlots, groups, subjects, employees] = await Promise.all([
      prisma.scheduleSlot.findMany({
        where: { isActive: true },
        include: { timeSlot: true, subject: true, room: true },
        orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { number: "asc" } }],
      }),
      prisma.timeSlot.findMany({ orderBy: { number: "asc" } }),
      prisma.group.findMany({ orderBy: { name: "asc" } }),
      prisma.subject.findMany(),
      prisma.employee.findMany(),
    ]);

    const activeDays = [1, 2, 3, 4, 5]; // Пн - Пт
    const sortedGroups = groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    // Строим двумерную таблицу
    // Строка 1: Дни недели
    // Строка 2: Время, классы...
    // Строки 3+: Уроки и перерывы
    const sheetData: any[][] = [];

    // Строка 0: Заголовок
    sheetData.push(["Расписание уроков — Mezon Inspiring School"]);
    sheetData.push([]); // пустая строка

    // Строка 2: Дни недели
    const dayHeaderRow: string[] = [""];
    const colHeaderRow: string[] = ["Время"];

    const merges: XLSX.Range[] = [];
    let currentCol = 1;

    for (const day of activeDays) {
      const dayStartCol = currentCol;
      const daySpan = sortedGroups.length;

      dayHeaderRow[dayStartCol] = DAY_NAMES[day] || `День ${day}`;
      for (let i = 1; i < daySpan; i++) {
        dayHeaderRow[dayStartCol + i] = "";
      }

      for (const g of sortedGroups) {
        colHeaderRow[currentCol] = g.name;
        currentCol++;
      }

      // Разделитель между днями
      dayHeaderRow[currentCol] = "";
      colHeaderRow[currentCol] = "";
      currentCol++;

      merges.push({
        s: { r: 2, c: dayStartCol },
        e: { r: 2, c: dayStartCol + daySpan - 1 },
      });
    }

    sheetData.push(dayHeaderRow);
    sheetData.push(colHeaderRow);

    // Строим сетку слотов по ключу: `${day}_${timeSlotNumber}_${groupId}`
    const slotMap = new Map<string, string>();
    for (const s of slots) {
      slotMap.set(`${s.dayOfWeek}_${s.timeSlot.number}_${s.groupId}`, s.subject.name);
    }

    // Стандартные перерывы в расписании школы Мезон
    const breakSchedule: Record<number, string> = {
      1: "Перемена (09:10 - 09:20)",
      2: "Второй завтрак (10:00 - 10:20)",
      3: "Фруктовый перекус (11:00 - 11:10)",
      4: "Перемена (11:50 - 12:00)",
      5: "Обед (12:40 - 13:30)",
      6: "Полдник (16:10 - 16:30)",
    };

    // Строки уроков
    for (const ts of timeSlots) {
      const row: string[] = [`${ts.startTime}-${ts.endTime}`];
      let colIdx = 1;

      for (const day of activeDays) {
        for (const g of sortedGroups) {
          const key = `${day}_${ts.number}_${g.id}`;
          row[colIdx] = slotMap.get(key) || "";
          colIdx++;
        }
        row[colIdx] = ""; // пустая колонка-разделитель
        colIdx++;
      }
      sheetData.push(row);

      // Вставляем перерыв, если он предусмотрен после этого урока
      if (breakSchedule[ts.number]) {
        const breakRow: string[] = ["", breakSchedule[ts.number]];
        const breakRowIdx = sheetData.length;
        sheetData.push(breakRow);

        // Объединяем строку перерыва
        merges.push({
          s: { r: breakRowIdx, c: 1 },
          e: { r: breakRowIdx, c: colIdx - 2 },
        });
      }
    }

    // Создаем лист и книгу
    const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
    worksheet["!merges"] = merges;

    // Настройка ширины колонок
    const colWidths = [{ wch: 15 }]; // колонка Время
    for (let c = 1; c < currentCol; c++) {
      colWidths.push({ wch: 16 });
    }
    worksheet["!cols"] = colWidths;

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Расписание уроков");

    return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  }

  /**
   * Экспорт расписания в CSV строго в формате исходного файла
   */
  static async exportToCsv(): Promise<string> {
    const [slots, timeSlots, groups] = await Promise.all([
      prisma.scheduleSlot.findMany({
        where: { isActive: true },
        include: { timeSlot: true, subject: true },
        orderBy: [{ dayOfWeek: "asc" }, { timeSlot: { number: "asc" } }],
      }),
      prisma.timeSlot.findMany({ orderBy: { number: "asc" } }),
      prisma.group.findMany({ orderBy: { name: "asc" } }),
    ]);

    const activeDays = [1, 2, 3, 4, 5];
    const sortedGroups = groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const slotMap = new Map<string, string>();
    for (const s of slots) {
      slotMap.set(`${s.dayOfWeek}_${s.timeSlot.number}_${s.groupId}`, s.subject.name);
    }

    const lines: string[] = [];

    // Строка 1: Дни недели
    const dayParts: string[] = [""];
    for (const day of activeDays) {
      dayParts.push(DAY_NAMES[day] || `День ${day}`);
      for (let i = 1; i < sortedGroups.length; i++) {
        dayParts.push("");
      }
      dayParts.push(""); // пустой разделитель
    }
    lines.push(dayParts.join(","));

    // Строка 2: Время и классы
    const headerParts: string[] = ["Время"];
    for (const _day of activeDays) {
      for (const g of sortedGroups) {
        headerParts.push(g.name);
      }
      headerParts.push(""); // пустой разделитель
    }
    lines.push(headerParts.join(","));

    // Строки уроков
    for (const ts of timeSlots) {
      const rowParts: string[] = [`${ts.startTime}-${ts.endTime}`];
      for (const day of activeDays) {
        for (const g of sortedGroups) {
          const val = slotMap.get(`${day}_${ts.number}_${g.id}`) || "";
          rowParts.push(val.includes(",") ? `"${val}"` : val);
        }
        rowParts.push("");
      }
      lines.push(rowParts.join(","));
    }

    return lines.join("\n");
  }
}
