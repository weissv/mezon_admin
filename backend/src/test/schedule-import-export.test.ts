import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import {
  ScheduleImportExportService,
  resolveCanonicalSubject,
  getSubjectColor,
  matchEmployeeByHint,
} from "../services/ScheduleImportExportService";
import {
  planPeriodsFromLessons,
  lessonNumberForGrade,
  gradeOfGroup,
  gradeRangeLabel,
  isJointLesson,
} from "../services/schedulePeriods";

describe("ScheduleImportExportService", () => {
  describe("parseTimeRange", () => {
    it("should parse standard colon formats", () => {
      const res1 = ScheduleImportExportService.parseTimeRange("08:30-9:10");
      expect(res1).toEqual({ startTime: "08:30", endTime: "09:10" });

      const res2 = ScheduleImportExportService.parseTimeRange("8:30 - 9:10");
      expect(res2).toEqual({ startTime: "08:30", endTime: "09:10" });
    });

    it("should parse dash formats used in school schedules", () => {
      const res = ScheduleImportExportService.parseTimeRange("12-00-12-40");
      expect(res).toEqual({ startTime: "12:00", endTime: "12:40" });

      const resBreakfast = ScheduleImportExportService.parseTimeRange("10-00-10-20");
      expect(resBreakfast).toEqual({ startTime: "10:00", endTime: "10:20" });
    });
  });

  describe("parseLessonCell", () => {
    it("should parse subjects without teachers as undefined teacher", () => {
      const res1 = ScheduleImportExportService.parseLessonCell("Математика");
      expect(res1.subjectName).toBe("Математика");
      expect(res1.teacherName).toBeUndefined();

      const res2 = ScheduleImportExportService.parseLessonCell("Speaking club 3/мини зал");
      expect(res2.subjectName).toBe("Speaking club");
      expect(res2.roomName).toBe("3/мини зал");
      expect(res2.teacherName).toBeUndefined();

      const res3 = ScheduleImportExportService.parseLessonCell("Узбекский язык  7");
      expect(res3.subjectName).toBe("Узбекский язык");
      expect(res3.roomName).toBe("7");
      expect(res3.teacherName).toBeUndefined();
    });

    it("should extract teacher ONLY when explicitly present in cell", () => {
      const res = ScheduleImportExportService.parseLessonCell("Музыка Латыпова Э.Р.");
      expect(res.subjectName).toBe("Музыка");
      expect(res.teacherName).toBe("Латыпова Э.Р.");
    });

    it("should recognize Логика Б / Логика (Б.) as subject Развитие речи и мышления with teacher Баходур Эшонов", () => {
      const res1 = ScheduleImportExportService.parseLessonCell("Логика (Б.)");
      expect(res1.subjectName).toBe("Развитие речи и мышления");
      expect(res1.teacherName).toBe("Эшонов Баходур");

      const res2 = ScheduleImportExportService.parseLessonCell("Логика  (Б.)");
      expect(res2.subjectName).toBe("Развитие речи и мышления");
      expect(res2.teacherName).toBe("Эшонов Баходур");

      const res3 = ScheduleImportExportService.parseLessonCell("Логика Б");
      expect(res3.subjectName).toBe("Развитие речи и мышления");
      expect(res3.teacherName).toBe("Эшонов Баходур");

      const res4 = ScheduleImportExportService.parseLessonCell("Логика Б.");
      expect(res4.subjectName).toBe("Развитие речи и мышления");
      expect(res4.teacherName).toBe("Эшонов Баходур");

      const res5 = ScheduleImportExportService.parseLessonCell("ЛОГИКА (Б.)");
      expect(res5.subjectName).toBe("Развитие речи и мышления");
      expect(res5.teacherName).toBe("Эшонов Баходур");
    });

    it("should treat pure Логика as regular Логика without forced teacher", () => {
      const res = ScheduleImportExportService.parseLessonCell("Логика");
      expect(res.subjectName).toBe("Логика");
      expect(res.teacherName).toBeUndefined();
    });

    it("should recognize Развитие речи и мышления / Развитие речи as subject Развитие речи и мышления with teacher Баходур Эшонов", () => {
      const res1 = ScheduleImportExportService.parseLessonCell("Развитие речи и мышления");
      expect(res1.subjectName).toBe("Развитие речи и мышления");
      expect(res1.teacherName).toBe("Эшонов Баходур");

      const res2 = ScheduleImportExportService.parseLessonCell("Развитие речи");
      expect(res2.subjectName).toBe("Развитие речи и мышления");
      expect(res2.teacherName).toBe("Эшонов Баходур");
    });

    it("should normalize variant subjects into canonical subjects", () => {
      expect(ScheduleImportExportService.parseLessonCell("С.Р.").subjectName).toBe("СР");
      expect(ScheduleImportExportService.parseLessonCell("СР.").subjectName).toBe("СР");
      expect(ScheduleImportExportService.parseLessonCell("СР").subjectName).toBe("СР");
      expect(ScheduleImportExportService.parseLessonCell("Самостоятельная работа").subjectName).toBe("СР");

      expect(ScheduleImportExportService.parseLessonCell("Актерское мастерство").subjectName).toBe("Актёрское мастерство");
      expect(ScheduleImportExportService.parseLessonCell("АМ").subjectName).toBe("Актёрское мастерство");

      expect(ScheduleImportExportService.parseLessonCell("Science 5-А физика").subjectName).toBe("Science");
      expect(ScheduleImportExportService.parseLessonCell("Science 6-А химия").subjectName).toBe("Science");
    });
  });

  describe("resolveCanonicalSubject & getSubjectColor", () => {
    it("should correctly resolve canonical names and colors", () => {
      expect(resolveCanonicalSubject("Логика (Б.)").canonicalName).toBe("Развитие речи и мышления");
      expect(resolveCanonicalSubject("Логика (Б.)").isLogikaB).toBe(true);

      expect(resolveCanonicalSubject("Развитие речи и мышления").canonicalName).toBe("Развитие речи и мышления");
      expect(resolveCanonicalSubject("Развитие речи").canonicalName).toBe("Развитие речи и мышления");
      expect(resolveCanonicalSubject("Логика").canonicalName).toBe("Логика");

      expect(resolveCanonicalSubject("С.Р.").canonicalName).toBe("СР");
      expect(resolveCanonicalSubject("Актерское мастерство").canonicalName).toBe("Актёрское мастерство");
      expect(resolveCanonicalSubject("Science 5-А физика").canonicalName).toBe("Science");

      expect(resolveCanonicalSubject("Физ-ра").canonicalName).toBe("Физкультура");
      expect(resolveCanonicalSubject("Физической воспитани").canonicalName).toBe("Физкультура");
      expect(resolveCanonicalSubject("Георгафия/Основы экономических знаний").canonicalName).toBe("География");
      expect(resolveCanonicalSubject("Келажак соати - Дебаты").canonicalName).toBe("Келажак соати");
      expect(resolveCanonicalSubject("Рассказы по Истории").canonicalName).toBe("История");
      expect(resolveCanonicalSubject("Обсуждение фильмов и книг - Воспитание по расписанию").canonicalName).toBe("Воспитание");

      expect(getSubjectColor("Логика")).toBe("#4F46E5");
      expect(getSubjectColor("Математика")).toBe("#2563EB");
      expect(getSubjectColor("Science")).toBe("#059669");
      expect(getSubjectColor("СР")).toBe("#64748B");
      expect(getSubjectColor("Английский язык")).toBe("#7C3AED");
      expect(getSubjectColor("Узбекский язык")).toBe("#14B8A6");
      expect(getSubjectColor("Музыка")).toBe("#DB2777");
      expect(getSubjectColor("Актёрское мастерство")).toBe("#BE185D");
      expect(getSubjectColor("Физкультура")).toBe("#EF4444");
    });
  });

  describe("normalizeGroupName", () => {
    it("should normalize diverse school class strings to standard format including Latin lookalikes", () => {
      expect(ScheduleImportExportService.normalizeGroupName("5-А")).toBe("5-А");
      expect(ScheduleImportExportService.normalizeGroupName('1 "А" класс')).toBe("1-А");
      expect(ScheduleImportExportService.normalizeGroupName('"4 ""А"" класс"')).toBe("4-А");
      expect(ScheduleImportExportService.normalizeGroupName("6-А класс")).toBe("6-А");
      expect(ScheduleImportExportService.normalizeGroupName("2Б")).toBe("2-Б");
      expect(ScheduleImportExportService.normalizeGroupName("1A")).toBe("1-А");
      expect(ScheduleImportExportService.normalizeGroupName("1B")).toBe("1-Б");
      expect(ScheduleImportExportService.normalizeGroupName("5")).toBe("5-А");
      expect(ScheduleImportExportService.isClassHeaderCell("1 полугодие")).toBe(false);
    });
  });

  describe("parseGrid with User's Exact Schedule Snippet", () => {
    it("should parse multi-day multi-class schedule grid correctly", () => {
      const sampleCsv = [
        ["", "", "Понедельник", "", "", "", "", "Вторник", "", "", "", "", "Среда", "", "", "", "", "Четверг", "", "", "", "", "Пятница", "", ""],
        ["", "Время", "5-А", "5-Б", "6-А", "7-А", "", "5-А", "5-Б", "6-А", "7-А", "", "5-А", "5-Б", "6-А", "7-А", "", "5-А", "5-Б", "6-А", "7-А", "", "5-А", "5-Б", "6-А", "7-А"],
        ["", "08:30-9:10", "Математика", "История", "Science", "Русский язык", "", "Узбекский язык", "География", "Литература", "Алгебра", "", "Математика", "История", "Science", "Русский язык", "", "Литература", "География", "Узбекский язык", "Алгебра", "", "Воспитание", "Воспитание", "Воспитание", "Узбекский язык"],
        ["", "09:10-9:20", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
        ["", "09:20-10:00", "История", "Математика", "Русский язык", "Биология", "", "География", "Литература", "Математика", "Узбекский язык", "", "История", "Математика", "Русский язык", "Биология", "", "География", "Литература", "Математика", "Узбекский язык", "", "Узбекский язык", "Математика", "Русский язык", "Физика"],
        ["завтрак", "10-00-10-20", "Второй завтрак", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
        ["", "10:20-11:00", "Биология", "Русский язык", "Математика", "История", "", "Литература", "Математика", "Узбекский язык", "География", "", "Биология", "Русский язык", "Математика", "История", "", "Узбекский язык", "Математика", "Литература", "География", "", "Математика", "Русский язык", "Узбекский язык", "Химия"],
      ];

      const slots = ScheduleImportExportService.parseGrid(sampleCsv);
      expect(slots.length).toBeGreaterThan(0);

      // Проверяем понедельник
      const mondaySlots = slots.filter((s) => s.dayOfWeek === 1);
      expect(mondaySlots.length).toBeGreaterThan(0);

      const mon830_5A = mondaySlots.find((s) => s.startTime === "08:30" && s.groupName === "5-А");
      expect(mon830_5A?.subjectName).toBe("Математика");

      const mon830_5B = mondaySlots.find((s) => s.startTime === "08:30" && s.groupName === "5-Б");
      expect(mon830_5B?.subjectName).toBe("История");

      // Проверяем вторник
      const tuesdaySlots = slots.filter((s) => s.dayOfWeek === 2);
      const tue830_5A = tuesdaySlots.find((s) => s.startTime === "08:30" && s.groupName === "5-А");
      expect(tue830_5A?.subjectName).toBe("Узбекский язык");

      // Проверяем, что второй завтрак был отфильтрован и не превратился в урок
      const breakfastSlot = slots.find((s) => s.subjectName.toLowerCase().includes("завтрак"));
      expect(breakfastSlot).toBeUndefined();

      // Проверяем номера уроков
      expect(mon830_5A?.timeSlotNumber).toBe(1);
      const mon920_5A = mondaySlots.find((s) => s.startTime === "09:20" && s.groupName === "5-А");
      expect(mon920_5A?.timeSlotNumber).toBe(2);
      const mon1020_5A = mondaySlots.find((s) => s.startTime === "10:20" && s.groupName === "5-А");
      expect(mon1020_5A?.timeSlotNumber).toBe(3);
    });

    it("should parse elementary school structure without teachers and properly index slots", () => {
      const elemSample = [
        ["", "Понедельник", "", "", "Вторник", "", ""],
        ["", "Время", "1-А", "1-Б", "Время", "1-А", "1-Б"],
        ["", "08:30-9:10", "Келажак соати", "Келажак соати", "08:30-9:10", "Узбекский язык 7", "Узбекский язык 3"],
        ["", "09:10-9:20", "Перемена", "", "09:10-9:20", "Перемена", ""],
        ["", "09:20-10:00", "Английский язык 7/3", "Математика", "09:20-10:00", "Математика", "Математика"],
        ["", "10-00-10-15", "Завтрак", "", "10-00-10-15", "Завтрак", ""],
        ["", "10:15-10:55", "Математика", "Математика", "10:15-10:55", "Букварь", "Букварь"],
      ];

      const slots = ScheduleImportExportService.parseGrid(elemSample);
      // «Английский язык 7/3» — две группы (каб. 7 и каб. 3), поэтому 13 уроков, а не 12
      expect(slots.length).toBe(13);

      const monLesson1 = slots.find((s) => s.dayOfWeek === 1 && s.groupName === "1-А" && s.startTime === "08:30");
      expect(monLesson1?.subjectName).toBe("Келажак соати");
      expect(monLesson1?.timeSlotNumber).toBe(1);
      expect(monLesson1?.teacherName).toBeUndefined();

      const tueLesson1 = slots.find((s) => s.dayOfWeek === 2 && s.groupName === "1-А" && s.startTime === "08:30");
      expect(tueLesson1?.subjectName).toBe("Узбекский язык");
      expect(tueLesson1?.roomName).toBe("7");
      expect(tueLesson1?.timeSlotNumber).toBe(1);
      expect(tueLesson1?.teacherName).toBeUndefined();

      const monLesson3 = slots.find((s) => s.dayOfWeek === 1 && s.groupName === "1-А" && s.startTime === "10:15");
      expect(monLesson3?.subjectName).toBe("Математика");
      expect(monLesson3?.timeSlotNumber).toBe(3);
    });

    it("should align day spans by 'Время' columns when day headers are centered and keep 10th lesson with 'Мезоновская среда'", () => {
      const centeredDaysSample = [
        ["", "", "Понедельник", "", "", "", "Вторник", "", "", "", "Среда", ""],
        ["Время", "1-А", "2-А", "3-А", "Время", "1-А", "2-А", "3-А", "Время", "1-А", "2-А", "3-А"],
        ["08:30-9:10", "Келажак соати", "Келажак соати", "Келажак соати", "08:30-9:10", "Русский язык", "Математика", "Чтение", "08:30-9:10", "Английский язык 7/3", "Русский язык", "Математика"],
        ["16:40-17:20", "СР", "СР", "СР", "16:40-17:20", "Плавание /СР", "СР", "СР", "16:40-17:20", "Мезоновская среда", "Мезоновская среда", "Мезоновская среда"],
      ];

      const slots = ScheduleImportExportService.parseGrid(centeredDaysSample);
      // «Английский язык 7/3» и «Плавание /СР» — по две подгруппы
      expect(slots.length).toBe(20);

      const mon1A_1 = slots.find((s) => s.dayOfWeek === 1 && s.groupName === "1-А" && s.timeSlotNumber === 1);
      expect(mon1A_1?.subjectName).toBe("Келажак соати");

      const tue1A_2 = slots.filter((s) => s.dayOfWeek === 2 && s.groupName === "1-А" && s.timeSlotNumber === 2);
      expect(tue1A_2.map((s) => [s.subgroup, s.subjectName])).toEqual([
        [1, "Плавание"],
        [2, "СР"],
      ]);

      const wed1A_2 = slots.find((s) => s.dayOfWeek === 3 && s.groupName === "1-А" && s.timeSlotNumber === 2);
      expect(wed1A_2?.subjectName).toBe("Мезоновская среда");
    });

    it("should keep the two bell tracks apart: 12:45 only for 5–9, 13:25 only for 1–4", () => {
      // Структура листа «Расписание 1 полугодие II четв.»: у 1–4 обед 12:35–13:25, у 5–9 — 13:25–14:05
      const aoa = [
        ["Понедельник", "", "", "", "", "", "Вторник", ""],
        ["Время", "1-А", "4-А", "Время", "5-А", "9-А", "Время", "1-А"],
        ["08:30-9:10", "Келажак соати", "Келажак соати", "08:30-9:10", "Келажак соати - Дебаты", "Келажак соати - Дебаты", "08:30-9:10", "Математика"],
        ["09:10-9:20", "Перемена", "", "09:10-9:20", "Завтрак", "Перемена", "09:10-9:20", "Перемена"],
        ["11-55-12-35", "Букварь", "Английский язык 1/2", "11-55-12-35", "Узбекский язык Хулькар", "Геометрия", "11-55-12-35", "СР"],
        ["12:35-12:45", "Обед + свободное время", "", "12:35-12:45", "Перемена", "", "12:35-12:45", "Обед + свободное время"],
        ["12:45-13:25", "", "", "12:45-13:25", "Математика", "Георгафия/Основы экономических знаний", "12:45-13:25", ""],
        ["13:25-14:05", "Письмо", "Родной язык", "13:25-14:05", "Обед + свободное время", "", "13:25-14:05", "Логика"],
        ["14:05-14:10", "Перемена", "", "14:05-14:10", "", "", "14:05-14:10", "Перемена"],
        ["14:10-14:50", "СР", "Физкультура", "14:10-14:50", "СР", "Биология", "14:10-14:50", "Актёрское мастерство"],
      ];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!merges"] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
        { s: { r: 3, c: 1 }, e: { r: 3, c: 2 } },
        { s: { r: 5, c: 1 }, e: { r: 6, c: 2 } }, // обед 1–4 на две строки
        { s: { r: 5, c: 4 }, e: { r: 5, c: 5 } },
        { s: { r: 7, c: 4 }, e: { r: 8, c: 5 } }, // обед 5–9 на две строки
        { s: { r: 8, c: 1 }, e: { r: 8, c: 2 } },
        { s: { r: 5, c: 7 }, e: { r: 6, c: 7 } },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Расписание 1 полугодие II четв.");
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

      const sheet = ScheduleImportExportService.fileToSheet(buf, "x.xlsx");
      const slots = ScheduleImportExportService.parseGrid(sheet.grid, sheet.merges);
      const at = (group: string, start: string) =>
        slots.find((s) => s.dayOfWeek === 1 && s.groupName === group && s.startTime === start);

      // «Английский язык 1/2» у 4-А — две группы
      expect(slots.length).toBe(21);
      expect(slots.find((s) => s.dayOfWeek === 2 && s.startTime === "13:25")?.subjectName).toBe("Логика");
      expect(at("5-А", "12:45")?.subjectName).toBe("Математика");
      expect(at("1-А", "12:45")).toBeUndefined();
      expect(at("1-А", "13:25")?.subjectName).toBe("Письмо");
      expect(at("9-А", "13:25")).toBeUndefined();
      expect(at("5-А", "11:55")?.teacherName).toBe("Хулькар");
      expect(at("9-А", "12:45")?.subjectName).toBe("География");
      expect(slots.filter((s) => s.dayOfWeek === 1 && s.groupName === "4-А" && s.startTime === "11:55").map((s) => s.roomName)).toEqual([
        "1",
        "2",
      ]);

      const plan = planPeriodsFromLessons(slots, [1, 4, 5, 9]);
      expect(plan.coversAllGrades).toBe(true);
      expect(plan.periods.map((p) => [p.startTime, p.minGrade, p.maxGrade])).toEqual([
        ["08:30", null, null],
        ["11:55", null, null],
        ["12:45", 5, null],
        ["13:25", null, 4],
        ["14:10", null, null],
      ]);

      // Было 4 звонка без 12:45 — станет 5, 13:25 получит ограничение «только 1–4»
      const bell = ScheduleImportExportService.mergeBellSchedule(
        [
          { number: 1, startTime: "08:30", endTime: "09:10", minGrade: null, maxGrade: null },
          { number: 2, startTime: "11:55", endTime: "12:35", minGrade: null, maxGrade: null },
          { number: 3, startTime: "13:25", endTime: "14:05", minGrade: null, maxGrade: null },
          { number: 4, startTime: "14:10", endTime: "14:50", minGrade: null, maxGrade: null },
        ],
        plan.periods,
        plan.coversAllGrades
      );
      expect(bell.periods.map((p) => [p.number, p.startTime, p.status])).toEqual([
        [1, "08:30", "SAME"],
        [2, "11:55", "SAME"],
        [3, "12:45", "NEW"],
        [4, "13:25", "CHANGED"],
        [5, "14:10", "CHANGED"],
      ]);
      expect(bell.periods[3].maxGrade).toBe(4);
    });

    it("should not touch grade ranges when the file has only part of the school", () => {
      const lessons = [
        { startTime: "08:30", endTime: "09:10", groupName: "1-А" },
        { startTime: "13:25", endTime: "14:05", groupName: "1-А" },
      ];
      const plan = planPeriodsFromLessons(lessons, [1, 4, 5, 9]);
      expect(plan.coversAllGrades).toBe(false);
      const bell = ScheduleImportExportService.mergeBellSchedule(
        [
          { number: 1, startTime: "08:30", endTime: "09:10", minGrade: null, maxGrade: null },
          { number: 2, startTime: "12:45", endTime: "13:25", minGrade: 5, maxGrade: null },
          { number: 3, startTime: "13:25", endTime: "14:05", minGrade: null, maxGrade: 4 },
        ],
        plan.periods,
        plan.coversAllGrades
      );
      expect(bell.periods.every((p) => p.status === "SAME" || p.status === "KEPT")).toBe(true);
      expect(bell.periods.find((p) => p.startTime === "12:45")?.minGrade).toBe(5);
    });
  });

  describe("parseLessonCell — cells of the II quarter sheet", () => {
    it("splits teacher initials and names from the subject", () => {
      expect(ScheduleImportExportService.parseLessonCell("Алгебра Ф.К.")).toMatchObject({ subjectName: "Алгебра", teacherName: "Ф.К." });
      expect(ScheduleImportExportService.parseLessonCell("Математика В.П.")).toMatchObject({ subjectName: "Математика", teacherName: "В.П." });
      expect(ScheduleImportExportService.parseLessonCell("История Всемирная Е.В.")).toMatchObject({
        subjectName: "История",
        teacherName: "Е.В.",
        notes: "История Всемирная Е.В.",
      });
      expect(ScheduleImportExportService.parseLessonCell("История Узбекистана Е.В.")).toMatchObject({
        subjectName: "История Узбекистана",
        teacherName: "Е.В.",
      });
      expect(ScheduleImportExportService.parseLessonCell("Узбекский язык Хулькар")).toMatchObject({
        subjectName: "Узбекский язык",
        teacherName: "Хулькар",
      });
    });

    it("keeps rooms, notes and special lessons", () => {
      expect(ScheduleImportExportService.parseLessonCell("Английский язык 3/мини зал.")).toEqual({
        subjectName: "Английский язык",
        roomName: "3/мини зал",
      });
      expect(ScheduleImportExportService.parseLessonCell("Узбекский язык каб.техн./СР")).toMatchObject({
        subjectName: "Узбекский язык",
        roomName: "каб.техн./СР",
      });
      expect(ScheduleImportExportService.parseLessonCell("Химия - мой урок")).toEqual({
        subjectName: "Химия",
        notes: "Химия - мой урок",
      });
      expect(ScheduleImportExportService.parseLessonCell("подготовка к олимпиаде по Биологии").subjectName).toBe(
        "Подготовка к олимпиаде"
      );
      expect(ScheduleImportExportService.parseLessonCell("Занимательная химия").subjectName).toBe("Занимательная химия");
      expect(ScheduleImportExportService.parseLessonCell("Физической воспитани")).toEqual({
        subjectName: "Физкультура",
        notes: "Физическое воспитание",
      });
      expect(ScheduleImportExportService.parseLessonCell("Математика")).toEqual({ subjectName: "Математика" });
    });
  });

  describe("subgroups and joint lessons", () => {
    it("splits a cell into subgroups by the school conventions", () => {
      const parts = (t: string) =>
        ScheduleImportExportService.parseLessonCellParts(t).map((p) => [p.subgroup, p.subjectName, p.roomName ?? null]);
      expect(parts("Английский язык 7/3")).toEqual([
        [1, "Английский язык", "7"],
        [2, "Английский язык", "3"],
      ]);
      expect(parts("Speaking club 3/мини зал")).toEqual([
        [1, "Speaking club", "3"],
        [2, "Speaking club", "мини зал"],
      ]);
      expect(parts("Келажак соати/Узбекский язык 7/3")).toEqual([
        [1, "Келажак соати", "7"],
        [2, "Узбекский язык", "3"],
      ]);
      expect(parts("Плавание /СР")).toEqual([
        [1, "Плавание", null],
        [2, "СР", null],
      ]);
      expect(parts("Узбекский язык каб.техн./СР")).toEqual([
        [1, "Узбекский язык", "каб.техн."],
        [2, "СР", null],
      ]);
      // Курс из двух предметов — не подгруппы
      expect(parts("Георгафия/Основы экономических знаний")).toEqual([[0, "География", null]]);
      expect(parts("Математика")).toEqual([[0, "Математика", null]]);
    });

    it("marks merged and mixed-group lessons as joint and swaps subgroups on the second lesson", () => {
      const grid = [
        ["Понедельник", "", "", "", "Вторник", ""],
        ["Время", "1-А", "1-Б", "2-А", "Время", "1-А"],
        ["08:30-9:10", "Английский язык 7/3", "", "Плавание/СР", "08:30-9:10", "Математика"],
        ["09:20-10:00", "Узбекский язык 7/3", "Узбекский язык 7/3", "Плавание/СР", "09:20-10:00", "Чтение"],
        ["10:15-10:55", "Мезоновская среда", "Мезоновская среда", "Мезоновская среда", "10:15-10:55", "СР"],
      ];
      // B3:C3 — объединённая ячейка «Английский язык 7/3», B5:D5 — «Мезоновская среда»
      grid[2][2] = grid[2][1];
      const merges = [
        { s: { r: 2, c: 1 }, e: { r: 2, c: 2 } },
        { s: { r: 4, c: 1 }, e: { r: 4, c: 3 } },
      ];
      const slots = ScheduleImportExportService.parseGrid(grid, merges);
      const pick = (g: string, t: string) => slots.filter((s) => s.dayOfWeek === 1 && s.groupName === g && s.startTime === t);

      expect(pick("1-А", "08:30").map((s) => s.jointKey)).toEqual(["1-А+1-Б", "1-А+1-Б"]);
      expect(pick("1-Б", "09:20").map((s) => s.jointKey)).toEqual(["1-А+1-Б", "1-А+1-Б"]);
      expect(pick("2-А", "10:15")[0].jointKey).toBe("1-А+1-Б+2-А");
      expect(pick("2-А", "08:30").map((s) => [s.subgroup, s.subjectName])).toEqual([
        [1, "Плавание"],
        [2, "СР"],
      ]);
      expect(pick("2-А", "09:20").map((s) => [s.subgroup, s.subjectName])).toEqual([
        [2, "Плавание"],
        [1, "СР"],
      ]);
    });

    it("rebuilds the school text of a split cell for export", () => {
      const a = { subgroup: 1, subject: { name: "Английский язык" }, room: { name: "7" }, notes: null };
      const b = { subgroup: 2, subject: { name: "Английский язык" }, room: { name: "3" }, notes: null };
      expect(ScheduleImportExportService.cellLabel([a, b])).toBe("Английский язык 7/3");
      const swim = { subgroup: 1, subject: { name: "Плавание" }, room: null, notes: null };
      const sr = { subgroup: 2, subject: { name: "СР" }, room: null, notes: null };
      expect(ScheduleImportExportService.cellLabel([sr, swim])).toBe("Плавание/СР");
    });
  });

  describe("matchEmployeeByHint", () => {
    const staff = [
      { id: 1, lastName: "Эшонов", firstName: "Баходур", middleName: null },
      { id: 2, lastName: "Пак", firstName: "Елена", middleName: "Викторовна" },
      { id: 3, lastName: "Дарманова", firstName: "Хулкарой", middleName: null },
      { id: 4, lastName: "Бурова", firstName: "Елена", middleName: null },
      { id: 5, lastName: "Бурова", firstName: "Елена", middleName: null },
      { id: 6, lastName: "Уволенная", firstName: "Елена", middleName: "Викторовна", fireDate: new Date() },
    ];
    it("finds a single match by initials, names and full names", () => {
      expect(matchEmployeeByHint("Е.В.", staff)?.id).toBe(2);
      expect(matchEmployeeByHint("Хулькар", staff)?.id).toBe(3);
      expect(matchEmployeeByHint("Эшонов Баходур", staff)?.id).toBe(1);
      expect(matchEmployeeByHint("Пак Е.", staff)?.id).toBe(2);
    });
    it("returns null when the hint is ambiguous or unknown", () => {
      expect(matchEmployeeByHint("Бурова Елена", staff)).toBeNull();
      expect(matchEmployeeByHint("Ф.К.", staff)).toBeNull();
    });
  });

  describe("schedule periods", () => {
    const periods = [
      { number: 5, startTime: "11:55", endTime: "12:35" },
      { number: 6, startTime: "12:45", endTime: "13:25", minGrade: 5 },
      { number: 7, startTime: "13:25", endTime: "14:05", maxGrade: 4 },
      { number: 8, startTime: "14:10", endTime: "14:50" },
    ];
    it("numbers lessons per class", () => {
      expect(lessonNumberForGrade(periods, 2, 7)).toBe(2);
      expect(lessonNumberForGrade(periods, 7, 6)).toBe(2);
      expect(lessonNumberForGrade(periods, 7, 8)).toBe(3);
      expect(lessonNumberForGrade(periods, 2, 6)).toBeNull();
      expect(gradeOfGroup({ name: "10-Б" })).toBe(10);
      expect(gradeRangeLabel(periods[2])).toBe("только 1–4 кл.");
    });
    it("treats same-subject same-room lessons of one stage as joint", () => {
      expect(isJointLesson({ groupGrade: 1, subjectId: 1, roomId: 7 }, { groupGrade: 1, subjectId: 1, roomId: 7 })).toBe(true);
      // Без кабинета совместность видна только по jointKey (объединённая ячейка)
      expect(isJointLesson({ groupGrade: 8, subjectId: 2, roomId: null }, { groupGrade: 9, subjectId: 2, roomId: null })).toBe(false);
      expect(
        isJointLesson(
          { groupGrade: 8, subjectId: 2, roomId: null, jointKey: "8-А+9-А" },
          { groupGrade: 9, subjectId: 2, roomId: null, jointKey: "8-А+9-А" }
        )
      ).toBe(true);
      expect(
        isJointLesson({ groupGrade: 1, subjectId: 1, roomId: 7, subgroup: 1 }, { groupGrade: 1, subjectId: 1, roomId: 7, subgroup: 2 })
      ).toBe(false);
      expect(isJointLesson({ groupGrade: 4, subjectId: 3, roomId: null }, { groupGrade: 7, subjectId: 3, roomId: null })).toBe(false);
      expect(isJointLesson({ groupGrade: 1, subjectId: 1, roomId: 7 }, { groupGrade: 1, subjectId: 2, roomId: 7 })).toBe(false);
    });
  });
});
