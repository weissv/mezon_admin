import { describe, it, expect } from "vitest";
import * as fs from "fs";
import {
  ScheduleImportExportService,
  ParsedSlot,
  resolveCanonicalSubject,
  getSubjectColor,
  CANONICAL_SUBJECT_PROFILES,
} from "../services/ScheduleImportExportService";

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
      expect(slots.length).toBe(12);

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
      expect(slots.length).toBe(18);

      const mon1A_1 = slots.find((s) => s.dayOfWeek === 1 && s.groupName === "1-А" && s.timeSlotNumber === 1);
      expect(mon1A_1?.subjectName).toBe("Келажак соати");

      const tue1A_2 = slots.find((s) => s.dayOfWeek === 2 && s.groupName === "1-А" && s.timeSlotNumber === 2);
      expect(tue1A_2?.subjectName).toBe("Плавание/СР");

      const wed1A_2 = slots.find((s) => s.dayOfWeek === 3 && s.groupName === "1-А" && s.timeSlotNumber === 2);
      expect(wed1A_2?.subjectName).toBe("Мезоновская среда");
    });

    it("should accurately parse the real 2026 Elementary and Middle/High Excel workbooks when available locally", () => {
      const elemPath =
        "/Users/somi/.gemini/antigravity/brain/21db7a97-8787-404b-8852-6a694b029302/.user_uploaded/media_1793102495172_cb341950.xlsx";
      if (fs.existsSync(elemPath)) {
        const buf = fs.readFileSync(elemPath);
        const sheetInfo = ScheduleImportExportService.getAvailableSheets(buf);
        expect(sheetInfo.defaultSheet).toBe("Расписание 1 полугодие 2026 (н)");

        const grid = ScheduleImportExportService.fileToGrid(buf, "elem.xlsx");
        const slots = ScheduleImportExportService.parseGrid(grid);
        expect(slots.length).toBe(300);

        const mon1A = slots
          .filter((s) => s.groupName === "1-А" && s.dayOfWeek === 1)
          .sort((a, b) => (a.timeSlotNumber || 0) - (b.timeSlotNumber || 0));
        expect(mon1A.map((s) => s.subjectName)).toEqual([
          "Келажак соати",
          "Математика",
          "Русский язык",
          "Литературное чтение",
          "Узбекский язык",
          "Музыка",
          "СР",
          "Английский язык",
          "Таэквондо/ОФП",
          "СР",
        ]);

        // Проверяем раскрытие горизонтального объединения (!merges) для 1-Б (Speaking club 7/3 во Вторник 4 урок)
        const tue1B_4 = slots.find(
          (s) => s.groupName === "1-Б" && s.dayOfWeek === 2 && s.timeSlotNumber === 4
        );
        expect(tue1B_4?.subjectName).toBe("Speaking club");
        expect(tue1B_4?.roomName).toBe("7/3");

        // Проверяем 10 урок в Среду ("Мезоновская среда")
        const wed1A_10 = slots.find(
          (s) => s.groupName === "1-А" && s.dayOfWeek === 3 && s.timeSlotNumber === 10
        );
        expect(wed1A_10?.subjectName).toBe("Мезоновская среда");
        expect(wed1A_10?.startTime).toBe("16:40");
        expect(wed1A_10?.endTime).toBe("17:20");
      }

      const highPath =
        "/Users/somi/.gemini/antigravity/brain/21db7a97-8787-404b-8852-6a694b029302/.user_uploaded/media_1793102495172_09ac8ff5.xlsx";
      if (fs.existsSync(highPath)) {
        const buf = fs.readFileSync(highPath);
        const sheetInfo = ScheduleImportExportService.getAvailableSheets(buf);
        expect(sheetInfo.defaultSheet).toBe("Расписание 1 полугодие 2026 (с)");

        const grid = ScheduleImportExportService.fileToGrid(buf, "high.xlsx");
        const slots = ScheduleImportExportService.parseGrid(grid);
        expect(slots.length).toBe(250);
      }
    });
  });
});
