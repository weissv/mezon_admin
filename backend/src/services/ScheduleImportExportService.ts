// src/services/ScheduleImportExportService.ts
import * as XLSX from "xlsx";
import { parse } from "csv-parse/sync";
import { prisma } from "../prisma";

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
  суббота: 6,
  сб: 6,
  sat: 6,
  saturday: 6,
};

export const DAY_NAMES: Record<number, string> = {
  1: "Понедельник",
  2: "Вторник",
  3: "Среда",
  4: "Четверг",
  5: "Пятница",
  6: "Суббота",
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
   * Нормализует название класса: '1 "А" класс' -> '1-А', '5-А' -> '5-А', '5А' -> '5-А'
   */
  static normalizeGroupName(raw: string): string {
    if (!raw) return "";
    let clean = raw.trim().replace(/["'\\]/g, "");
    clean = clean.replace(/класс/gi, "").trim();

    const match = clean.match(/^(\d{1,2})\s*[-_]?\s*([А-Яа-яA-Za-z])/);
    if (match) {
      return `${match[1]}-${match[2].toUpperCase()}`;
    }

    // Если просто цифра класса, например "5"
    const digitMatch = clean.match(/^(\d{1,2})$/);
    if (digitMatch) {
      return `${digitMatch[1]}-А`;
    }

    return clean;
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
      "мезоновская среда",
      "мезоновские среды",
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
    const trimmed = cellText.trim();
    if (!trimmed || trimmed === "—" || trimmed === "-") {
      return { subjectName: "" };
    }

    // 1. Паттерн "Музыка Латыпова Э.Р." или "Русский яз. Темлянцева В." (ФИО учителя в ячейке)
    const teacherMatch = trimmed.match(/^(.*?)\s+([А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.?(?:[А-ЯЁ]\.?)?)$/);
    if (teacherMatch && teacherMatch[1].length > 2) {
      return {
        subjectName: teacherMatch[1].trim(),
        teacherName: teacherMatch[2].trim(),
        notes: trimmed,
      };
    }

    // 2. Паттерны кабинетов: "Speaking club 3/мини зал", "Узбекский язык  4/мини зал", "Английский язык 7/3", "Узбекский язык 3/лаб.", "Узбекский язык 7"
    const roomMatch = trimmed.match(
      /^(.*?)\s+((?:\d+\/\d+|\d+\/лаб\.?|\d+\/мини зал|\d+|каб\.?\s*\d+|мини зал|лаб\.?))$/i
    );
    if (roomMatch && roomMatch[1].length > 2) {
      return {
        subjectName: roomMatch[1].trim(),
        roomName: roomMatch[2].trim(),
        notes: trimmed,
      };
    }

    // 3. Дополнительный паттерн для кабинетов с префиксом Кабинет/каб./зал
    const genericRoomMatch = trimmed.match(/^(.*?)\s+(?:Кабинеты?|каб\.?|зал|лаб\.?|№)\s*(.*)$/i);
    if (genericRoomMatch && genericRoomMatch[1].length > 2) {
      return {
        subjectName: genericRoomMatch[1].trim(),
        roomName: genericRoomMatch[2].trim() || genericRoomMatch[0].replace(genericRoomMatch[1], "").trim(),
        notes: trimmed,
      };
    }

    return { subjectName: trimmed };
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

    let bestSheet = sheets[0];

    // Проверяем листы на наличие ключевых слов дней недели
    for (const name of sheets) {
      const lower = name.toLowerCase();
      const ws = workbook.Sheets[name];
      if (!ws) continue;
      const sample = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as string[][];
      const hasDays = sample.slice(0, 10).some((row) =>
        row.some((cell) => DAYS_MAP[(cell || "").toString().trim().toLowerCase()])
      );
      if (hasDays) {
        bestSheet = name;
        if (lower.includes("начальн") || lower.includes("1 полугодие") || lower.includes("(н)")) {
          return { sheets, defaultSheet: name };
        }
      }
    }

    return { sheets, defaultSheet: bestSheet };
  }

  /**
   * Читает файл (CSV или XLSX) в 2D массив строк с поддержкой выбора листа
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
    return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }) as string[][];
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
      for (let c = 0; c < row.length; c++) {
        const val = (row[c] || "").toString().trim().toLowerCase();
        if (DAYS_MAP[val]) {
          currentDays.push({
            dayOfWeek: DAYS_MAP[val],
            dayName: DAY_NAMES[DAYS_MAP[val]],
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

    // Определяем диапазон колонок для каждого дня
    daysFound.sort((a, b) => a.colIndex - b.colIndex);
    const daySpans: Array<{ dayOfWeek: number; dayName: string; startCol: number; endCol: number }> = [];

    for (let i = 0; i < daysFound.length; i++) {
      const curr = daysFound[i];
      const nextCol = i < daysFound.length - 1 ? daysFound[i + 1].colIndex : 1000;
      daySpans.push({
        dayOfWeek: curr.dayOfWeek,
        dayName: curr.dayName,
        startCol: curr.colIndex,
        endCol: nextCol,
      });
    }

    // 2. Поиск строки с классами (обычно прямо под строкой дней или через 1 строку)
    let classRowIndex = -1;
    for (let r = dayRowIndex + 1; r < Math.min(grid.length, dayRowIndex + 4); r++) {
      const row = grid[r] || [];
      // Проверяем, есть ли названия классов или слово "Время"
      const hasClassOrTime = row.some((cell) => {
        const str = (cell || "").toString().trim();
        return str.toLowerCase().includes("время") || /^\d{1,2}\s*[-_]?[А-Яа-яA-Za-z]/i.test(str);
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

    // Привязываем каждую колонку к { dayOfWeek, groupName }
    interface ColumnMeta {
      dayOfWeek: number;
      groupName: string;
      isTimeCol: boolean;
    }
    const columnMap = new Map<number, ColumnMeta>();

    for (const span of daySpans) {
      const end = Math.min(span.endCol, classRow.length);
      for (let c = span.startCol; c < end; c++) {
        const rawCell = (classRow[c] || "").toString().trim();
        if (!rawCell) continue;

        if (rawCell.toLowerCase().includes("время") || rawCell.toLowerCase() === "time") {
          columnMap.set(c, { dayOfWeek: span.dayOfWeek, groupName: "", isTimeCol: true });
        } else {
          const normGroup = this.normalizeGroupName(rawCell);
          if (normGroup) {
            columnMap.set(c, { dayOfWeek: span.dayOfWeek, groupName: normGroup, isTimeCol: false });
          }
        }
      }
    }

    // 3. Чтение строк с уроками
    let currentLessonNumber = 1;
    for (let r = classRowIndex + 1; r < grid.length; r++) {
      const row = grid[r] || [];
      if (row.length === 0 || row.every((c) => !c || !c.toString().trim())) {
        continue; // пустая строка
      }

      // Проверяем перерывы на всю строку (завтрак, обед и т.д.)
      const firstCell = (row[0] || "").toString().trim();
      const secondCell = (row[1] || "").toString().trim();
      const rowTextSummary = row.join(" ");

      if (this.isBreakText(firstCell) || this.isBreakText(secondCell) || this.isBreakText(rowTextSummary)) {
        // Это строка приема пищи / перемены, уроки из нее не берем
        continue;
      }

      let rowHasLessons = false;
      const rowSlots: ParsedSlot[] = [];

      // Ищем время для каждого дня
      for (const span of daySpans) {
        // Находим время для этого дня в текущей строке
        let timeRange: { startTime: string; endTime: string } | null = null;

        // Сначала проверяем колонки, помеченные как isTimeCol для этого дня
        for (let c = span.startCol; c < span.endCol && c < row.length; c++) {
          const meta = columnMap.get(c);
          if (meta && meta.isTimeCol && row[c]) {
            timeRange = this.parseTimeRange(row[c].toString());
            if (timeRange) break;
          }
        }

        // Если не нашли в timeCol, проверяем первые 2 колонки диапазона дня или строку целиком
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
          // Если времени нет вообще, строку пропускаем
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

    // Карты для быстрого поиска
    const groupByName = new Map<string, number>();
    for (const g of groups) {
      groupByName.set(this.normalizeGroupName(g.name), g.id);
    }

    const employeeMap = new Map(employees.map((e) => [e.id, `${e.lastName} ${e.firstName}`.trim()]));

    // Сопоставление времени с timeSlot
    const matchTimeSlotNumber = (startTime: string, endTime: string): number => {
      // Ищем точное совпадение
      const exact = timeSlots.find((ts) => ts.startTime === startTime && ts.endTime === endTime);
      if (exact) return exact.number;

      // Ищем совпадение по времени начала
      const byStart = timeSlots.find((ts) => ts.startTime === startTime);
      if (byStart) return byStart.number;

      return 1;
    };

    // Группируем существующие слоты по ключу: "day_slotNumber_groupName"
    const existingMap = new Map<string, (typeof existingSlots)[0]>();
    const groupById = new Map(groups.map((g) => [g.id, this.normalizeGroupName(g.name)]));

    for (const slot of existingSlots) {
      const gName = groupById.get(slot.groupId) || "";
      if (gName) {
        const key = `${slot.dayOfWeek}_${slot.timeSlot.number}_${gName}`;
        existingMap.set(key, slot);
      }
    }

    // Собираем входящие слоты в карту
    const incomingMap = new Map<string, ParsedSlot>();
    for (const slot of incomingSlots) {
      const slotNum = slot.timeSlotNumber || matchTimeSlotNumber(slot.startTime, slot.endTime);
      slot.timeSlotNumber = slotNum;
      const key = `${slot.dayOfWeek}_${slotNum}_${slot.groupName}`;
      incomingMap.set(key, slot);
    }

    // Формируем объединенный список ключей
    const allKeys = new Set([...existingMap.keys(), ...incomingMap.keys()]);

    const diffItems: DiffItem[] = [];
    let addedCount = 0;
    let modifiedCount = 0;
    let removedCount = 0;
    let unchangedCount = 0;
    const affectedDaysSet = new Set<number>();

    // Считаем дни
    const dayStats: Record<number, { changed: number; total: number }> = {
      1: { changed: 0, total: 0 },
      2: { changed: 0, total: 0 },
      3: { changed: 0, total: 0 },
      4: { changed: 0, total: 0 },
      5: { changed: 0, total: 0 },
      6: { changed: 0, total: 0 },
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
        // Сравниваем
        const isSubjectDiff = existing.subject.name.trim().toLowerCase() !== incoming.subjectName.trim().toLowerCase();
        const isRoomDiff = incoming.roomName
          ? existing.room?.name?.trim().toLowerCase() !== incoming.roomName.trim().toLowerCase()
          : false;
        const oldTeacher = existing.teacherId ? employeeMap.get(existing.teacherId) : undefined;
        const isTeacherDiff = incoming.teacherName
          ? oldTeacher?.trim().toLowerCase() !== incoming.teacherName.trim().toLowerCase()
          : false;

        if (isSubjectDiff || isRoomDiff || isTeacherDiff) {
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

    // Сортировка: сначала измененные/добавленные/удаленные, затем по дню и номеру урока
    diffItems.sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      if (a.timeSlotNumber !== b.timeSlotNumber) return a.timeSlotNumber - b.timeSlotNumber;
      return a.groupName.localeCompare(b.groupName);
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
    const [groups, subjects, timeSlots, rooms, employees, teacherSubjects] = await Promise.all([
      prisma.group.findMany(),
      prisma.subject.findMany(),
      prisma.timeSlot.findMany(),
      prisma.room.findMany(),
      prisma.employee.findMany(),
      prisma.teacherSubject.findMany(),
    ]);

    const groupMap = new Map(groups.map((g) => [this.normalizeGroupName(g.name), g.id]));
    const subjectMap = new Map(subjects.map((s) => [s.name.trim().toLowerCase(), s.id]));
    const roomMap = new Map(rooms.map((r) => [r.name.trim().toLowerCase(), r.id]));
    const timeSlotByNumber = new Map(timeSlots.map((ts) => [ts.number, ts.id]));
    const teacherBySubject = new Map(teacherSubjects.map((ts) => [ts.subjectId, ts.employeeId]));

    // Дефолтный учитель для автосоздания (первый доступный или ответственный)
    const fallbackTeacherId = employees[0]?.id || 1;

    let appliedCount = 0;
    const touchedDays = new Set<number>();

    // Выполняем в транзакции
    await prisma.$transaction(async (tx) => {
      for (const item of changedItems) {
        touchedDays.add(item.dayOfWeek);

        // Получаем groupId
        let groupId = groupMap.get(item.groupName);
        if (!groupId) {
          // Создаем класс, если его еще нет
          const newGroup = await tx.group.create({
            data: { name: item.groupName, capacity: 30 },
          });
          groupId = newGroup.id;
          groupMap.set(item.groupName, groupId);
        }

        // Получаем timeSlotId
        let timeSlotId = timeSlotByNumber.get(item.timeSlotNumber);
        if (!timeSlotId) {
          // Создаем временной слот, если отсутствует
          const timeParts = item.timeRange.split("-").map((t) => t.trim());
          const newSlot = await tx.timeSlot.create({
            data: {
              number: item.timeSlotNumber,
              startTime: timeParts[0] || "08:30",
              endTime: timeParts[1] || "09:10",
            },
          });
          timeSlotId = newSlot.id;
          timeSlotByNumber.set(item.timeSlotNumber, timeSlotId);
        }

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

          // Находим или создаем предмет
          const subKey = item.newValue.subjectName.trim().toLowerCase();
          let subjectId = subjectMap.get(subKey);
          if (!subjectId) {
            const newSub = await tx.subject.create({
              data: {
                name: item.newValue.subjectName.trim(),
                color: "#007AFF",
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
            const found = employees.find((e) => {
              const full = `${e.lastName} ${e.firstName}`.toLowerCase();
              const short = `${e.lastName} ${e.firstName[0]}.`.toLowerCase();
              return (
                full.includes(rawTeacher) ||
                short.includes(rawTeacher) ||
                rawTeacher.includes(e.lastName.toLowerCase())
              );
            });
            if (found) {
              targetTeacherId = found.id;
            }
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
