import { describe, it, expect } from "vitest";
import {
  ScheduleImportExportService,
  ParsedSlot,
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
  });

  describe("normalizeGroupName", () => {
    it("should normalize diverse school class strings to standard format", () => {
      expect(ScheduleImportExportService.normalizeGroupName("5-А")).toBe("5-А");
      expect(ScheduleImportExportService.normalizeGroupName('1 "А" класс')).toBe("1-А");
      expect(ScheduleImportExportService.normalizeGroupName('"4 ""А"" класс"')).toBe("4-А");
      expect(ScheduleImportExportService.normalizeGroupName("6-А класс")).toBe("6-А");
      expect(ScheduleImportExportService.normalizeGroupName("2Б")).toBe("2-Б");
      expect(ScheduleImportExportService.normalizeGroupName("5")).toBe("5-А");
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
  });
});
