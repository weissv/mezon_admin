// src/pages/SchedulePage.tsx
import { useState, useEffect, useMemo} from"react";
import { toast} from"sonner";
import {
 Calendar,
 PlusCircle,
 Trash2,
 Edit,
 AlertTriangle,
 Users,
 BookOpen,
 Clock,
 DoorOpen,
 ChevronLeft,
 ChevronRight,
 Download,
 Upload,
 FileSpreadsheet,
 ChevronDown,
 Settings,
 Eye,
 UserCheck,
 AlertCircle,
 Check,
 X,
 Sparkles,
} from"lucide-react";
import { api} from"../lib/api";
import { Card} from"../components/Card";
import { Button} from"../components/ui/button";
import { Input} from"../components/ui/input";
import { Modal} from"../components/Modal";
import { EmptyListState } from "../components/ui/EmptyState";
import { LoadingCard } from "../components/ui/LoadingState";
import { PageHeader, PageSection, PageStack, PageToolbar } from "../components/ui/page";
import { useAuth } from "../hooks/useAuth";
import { ScheduleImportModal } from "../components/schedule/ScheduleImportModal";
import { ScheduleDiffModal, type ScheduleDiffResult } from "../components/schedule/ScheduleDiffModal";

// ========== TYPES ==========

interface Subject {
 id: number;
 name: string;
 shortName?: string;
 color?: string;
}

interface Room {
 id: number;
 name: string;
 capacity?: number;
}

interface TimeSlot {
 id: number;
 number: number;
 startTime: string;
 endTime: string;
}

interface Group {
 id: number;
 name: string;
}

interface Employee {
 id: number;
 firstName: string;
 lastName: string;
 position: string;
}

interface ScheduleSlot {
 id: number;
 dayOfWeek: number;
 timeSlotId: number;
 timeSlot: TimeSlot;
 groupId: number;
 subjectId: number;
 subject: Subject;
 teacherId: number;
 teacherName?: string;
 groupName?: string;
 roomId?: number;
 room?: Room;
 notes?: string;
}

interface Conflict {
 type:"teacher"|"room"|"group";
 message: string;
 slotId: number;
}

interface AllConflict {
 type: string;
 dayOfWeek: number;
 timeSlot: number;
 slots: number[];
 message: string;
}

// ========== CONSTANTS ==========

const DAY_NAMES: Record<number, string> = {
 1:"Понедельник",
 2:"Вторник",
 3:"Среда",
 4:"Четверг",
 5:"Пятница",
};

const DAY_NAMES_SHORT: Record<number, string> = {
 1:"Пн",
 2:"Вт",
 3:"Ср",
 4:"Чт",
 5:"Пт",
};

const SUBJECT_COLORS = [
  "#2563EB", // королевский синий (математика, алгебра, геометрия)
  "#4F46E5", // индиго (логика — Баходур Эшонов)
  "#0284C7", // лазурный (информатика, ИКТ)
  "#0891B2", // бирюзовый кибер (робототехника)
  "#059669", // изумрудный (science)
  "#10B981", // зеленый (биология)
  "#16A34A", // природный зеленый (естествознание)
  "#0D9488", // аквамарин (химия)
  "#0EA5E9", // небесный (физика)
  "#84CC16", // оливково-зеленый (география)
  "#B45309", // янтарь (русский язык)
  "#D97706", // золото (литература, каллиграфия)
  "#F59E0B", // теплый янтарь (чтение)
  "#FBBF24", // золотистый (букварь, письмо)
  "#7C3AED", // фиолетовый (английский язык)
  "#8B5CF6", // яркий фиолетовый (speaking club)
  "#14B8A6", // бирюзовый (узбекский язык, келажак)
  "#E11D48", // малина (ИЗО)
  "#DB2777", // маджента (музыка)
  "#BE185D", // бордовый (актёрское мастерство)
  "#EF4444", // красный (физкультура)
  "#06B6D4", // океан (плавание)
  "#F43F5E", // коралл (акробатика)
  "#DC2626", // рубин (айкидо, таэквондо)
  "#64748B", // сланец (СР, самоподготовка)
  "#475569", // графит (шахматы, ДЗ)
  "#6366F1", // мезоновский индиго (мезоновская среда)
];

// ========== MAIN COMPONENT ==========

export default function SchedulePage() {
 // Data states
 const [subjects, setSubjects] = useState<Subject[]>([]);
 const [rooms, setRooms] = useState<Room[]>([]);
 const [timeSlots, setTimeSlots] = useState<TimeSlot[]>([]);
 const [groups, setGroups] = useState<Group[]>([]);
 const [employees, setEmployees] = useState<Employee[]>([]);
 const [teachersList, setTeachersList] = useState<Employee[]>([]);
 const [scheduleGrid, setScheduleGrid] = useState<Record<number, Record<number, ScheduleSlot>>>({});
 const [allConflicts, setAllConflicts] = useState<AllConflict[]>([]);

 const { user } = useAuth();
 const canImportSchedule = Boolean(user && ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN"].includes(user.role));

 // Import & Export states
 const [isImportModalOpen, setIsImportModalOpen] = useState(false);
 const [isDiffModalOpen, setIsDiffModalOpen] = useState(false);
 const [diffResult, setDiffResult] = useState<ScheduleDiffResult | null>(null);
 const [lastImportFile, setLastImportFile] = useState<File | null>(null);
 const [isChangingSheet, setIsChangingSheet] = useState(false);
 const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);

 // UI states
 const [loading, setLoading] = useState(true);
 const [activeTab, setActiveTab] = useState<"schedule"|"subjects"|"rooms"|"timeslots"|"conflicts">("schedule");
 const [viewMode, setViewMode] = useState<"group"|"teacher">("group");
 const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
 const [selectedTeacherId, setSelectedTeacherId] = useState<number | null>(null);

 // Modal states
 const [isSlotModalOpen, setIsSlotModalOpen] = useState(false);
 const [editingSlot, setEditingSlot] = useState<ScheduleSlot | null>(null);
 const [slotForm, setSlotForm] = useState({
 dayOfWeek: 1,
 timeSlotId: 0,
 subjectId: 0,
 teacherId: 0,
 roomId: 0,
 notes:"",
});
 const [formConflicts, setFormConflicts] = useState<Conflict[]>([]);
 const [isSaving, setIsSaving] = useState(false);
 const [deleteConfirm, setDeleteConfirm] = useState<ScheduleSlot | null>(null);
 const [isDeleting, setIsDeleting] = useState(false);

 // Settings modals
 const [isSubjectModalOpen, setIsSubjectModalOpen] = useState(false);
 const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
 const [subjectForm, setSubjectForm] = useState({ name:"", shortName:"", color: SUBJECT_COLORS[0]});

 const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
 const [editingRoom, setEditingRoom] = useState<Room | null>(null);
 const [roomForm, setRoomForm] = useState({ name:"", capacity:""});

 const [isTimeSlotModalOpen, setIsTimeSlotModalOpen] = useState(false);
 const [editingTimeSlot, setEditingTimeSlot] = useState<TimeSlot | null>(null);
 const [timeSlotForm, setTimeSlotForm] = useState({ number:"", startTime:"", endTime:""});

 // ========== DATA LOADING ==========

 const loadAllData = async (preferredGroupNames?: string[]) => {
 setLoading(true);
 try {
 const [subjectsData, roomsData, timeSlotsData, groupsData, employeesData, teachersData] = await Promise.all([
 api.get("/api/schedule/subjects"),
 api.get("/api/schedule/rooms"),
 api.get("/api/schedule/timeslots"),
 api.get("/api/groups"),
 api.get("/api/employees?pageSize=1000"),
 api.get("/api/schedule/teachers").catch(() => []),
 ]);

 setSubjects(Array.isArray(subjectsData) ? subjectsData : []);
 setRooms(Array.isArray(roomsData) ? roomsData : []);
 setTimeSlots(Array.isArray(timeSlotsData) ? timeSlotsData : []);
 if (Array.isArray(teachersData)) {
   setTeachersList(teachersData);
 }

 // Естественная сортировка классов: 1-А, 1-Б, 2-А ... 11-Б
 const groupsList = (Array.isArray(groupsData) ? groupsData : []).sort((a: Group, b: Group) =>
   a.name.localeCompare(b.name, "ru", { numeric: true, sensitivity: "base" })
 );
 setGroups(groupsList);
 
 // employees может вернуть {items: [], total: number} или массив
 const employeesList = Array.isArray(employeesData) 
 ? employeesData 
 : (employeesData?.items || []);
 setEmployees(employeesList);

 // Выбираем актуальный класс (или первый из только что импортированных)
 if (groupsList.length > 0) {
   const currentGroup = groupsList.find((g: Group) => g.id === selectedGroupId);
   const preferredGroup =
     preferredGroupNames && preferredGroupNames.length > 0
       ? groupsList.find((g: Group) => preferredGroupNames.includes(g.name))
       : undefined;

   const targetGroupId =
     preferredGroup && (!currentGroup || !preferredGroupNames?.includes(currentGroup.name))
       ? preferredGroup.id
       : currentGroup
       ? currentGroup.id
       : groupsList[0].id;

   setSelectedGroupId(targetGroupId);
   if (viewMode === "group" && targetGroupId) {
     const grid = await api.get(`/api/schedule/grid/${targetGroupId}`);
     setScheduleGrid(grid || {});
   }
 }
} catch (error: any) {
 toast.error("Ошибка загрузки данных", { description: error?.message});
} finally {
 setLoading(false);
}
};

 const handleSheetChange = async (sheetName: string) => {
   if (!lastImportFile) return;
   setIsChangingSheet(true);
   try {
     const formData = new FormData();
     formData.append("file", lastImportFile);
     formData.append("sheetName", sheetName);
     const response = await api.post<ScheduleDiffResult>("/api/schedule/import/preview", formData);
     setDiffResult(response);
     toast.success(`Переключено на лист: ${sheetName}`);
   } catch (err: any) {
     toast.error("Не удалось разобрать лист", { description: err?.message });
   } finally {
     setIsChangingSheet(false);
   }
 };

 const loadScheduleGrid = async () => {
 if (viewMode ==="group"&& selectedGroupId) {
 try {
 const grid = await api.get(`/api/schedule/grid/${selectedGroupId}`);
 setScheduleGrid(grid || {});
} catch (error: any) {
 toast.error("Ошибка загрузки расписания");
}
} else if (viewMode ==="teacher"&& selectedTeacherId) {
 try {
 const grid = await api.get(`/api/schedule/teacher-grid/${selectedTeacherId}`);
 setScheduleGrid(grid || {});
} catch (error: any) {
 toast.error("Ошибка загрузки расписания");
}
}
};

 const loadConflicts = async () => {
 try {
 const conflicts = await api.get("/api/schedule/all-conflicts");
 setAllConflicts(conflicts || []);
} catch (error: any) {
 console.error("Error loading conflicts:", error);
}
};

 useEffect(() => {
 loadAllData();
}, []);

 useEffect(() => {
 loadScheduleGrid();
}, [selectedGroupId, selectedTeacherId, viewMode]);

 useEffect(() => {
 if (activeTab ==="conflicts") {
 loadConflicts();
}
}, [activeTab]);

 // ========== TEACHERS FILTER ==========

 const teachers = useMemo(() => {
 if (Array.isArray(teachersList) && teachersList.length > 0) {
   return teachersList;
 }
 if (!Array.isArray(employees)) return [];
 return employees.filter((e) =>
 e.position?.toLowerCase().includes("учитель") ||
 e.position?.toLowerCase().includes("педагог") ||
 e.position?.toLowerCase().includes("преподаватель") ||
 (e.lastName?.toLowerCase() === "эшонов" && e.firstName?.toLowerCase().startsWith("б"))
 );
}, [teachersList, employees]);

 // ========== SLOT HANDLERS ==========

 const handleCreateSlot = (dayOfWeek: number, timeSlotId: number) => {
 if (!selectedGroupId && viewMode ==="group") {
 toast.error("Сначала выберите класс");
 return;
}
 setEditingSlot(null);
 setSlotForm({
 dayOfWeek,
 timeSlotId,
 subjectId: subjects[0]?.id || 0,
 teacherId: 0,
 roomId: 0,
 notes:"",
});
 setFormConflicts([]);
 setIsSlotModalOpen(true);
};

 const handleEditSlot = (slot: ScheduleSlot) => {
 setEditingSlot(slot);
 setSlotForm({
 dayOfWeek: slot.dayOfWeek,
 timeSlotId: slot.timeSlotId,
 subjectId: slot.subjectId,
 teacherId: slot.teacherId || 0,
 roomId: slot.roomId || 0,
 notes: slot.notes ||"",
});
 setFormConflicts([]);
 setIsSlotModalOpen(true);
};

 const checkSlotConflicts = async () => {
 if (!selectedGroupId && viewMode ==="group") return;

 try {
 const result = await api.post("/api/schedule/check-conflicts", {
 dayOfWeek: slotForm.dayOfWeek,
 timeSlotId: slotForm.timeSlotId,
 groupId: selectedGroupId,
 teacherId: slotForm.teacherId ? Number(slotForm.teacherId) : undefined,
 roomId: slotForm.roomId || undefined,
 excludeSlotId: editingSlot?.id,
});
 setFormConflicts(result.conflicts || []);
} catch (error) {
 console.error("Error checking conflicts:", error);
}
};

 useEffect(() => {
 if (isSlotModalOpen && slotForm.timeSlotId) {
 checkSlotConflicts();
}
}, [slotForm.dayOfWeek, slotForm.timeSlotId, slotForm.teacherId, slotForm.roomId]);

 const handleSaveSlot = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!selectedGroupId && viewMode ==="group") {
 toast.error("Класс не выбран");
 return;
}

 setIsSaving(true);
 try {
 const payload = {
 ...slotForm,
 groupId: selectedGroupId,
 teacherId: slotForm.teacherId ? Number(slotForm.teacherId) : null,
 roomId: slotForm.roomId || null,
};

 if (editingSlot) {
 await api.put(`/api/schedule/slots/${editingSlot.id}`, payload);
 toast.success("Урок обновлён");
} else {
 await api.post("/api/schedule/slots", payload);
 toast.success("Урок добавлен");
}

 setIsSlotModalOpen(false);
 loadScheduleGrid();
 loadConflicts();
} catch (error: any) {
 if (error?.conflicts) {
 setFormConflicts(error.conflicts);
 toast.error("Обнаружены конфликты");
} else {
 toast.error("Ошибка сохранения", { description: error?.message});
}
} finally {
 setIsSaving(false);
}
};

 const handleDeleteSlot = async () => {
 if (!deleteConfirm) return;
 setIsDeleting(true);
 try {
 await api.delete(`/api/schedule/slots/${deleteConfirm.id}`);
 toast.success("Урок удалён");
 setDeleteConfirm(null);
 loadScheduleGrid();
 loadConflicts();
} catch (error: any) {
 toast.error("Ошибка удаления", { description: error?.message});
} finally {
 setIsDeleting(false);
}
};

 // ========== SUBJECT HANDLERS ==========

 const handleCreateSubject = () => {
 setEditingSubject(null);
 setSubjectForm({ name:"", shortName:"", color: SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length]});
 setIsSubjectModalOpen(true);
};

 const handleEditSubject = (subject: Subject) => {
 setEditingSubject(subject);
 setSubjectForm({
 name: subject.name,
 shortName: subject.shortName ||"",
 color: subject.color || SUBJECT_COLORS[0],
});
 setIsSubjectModalOpen(true);
};

 const handleSaveSubject = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!subjectForm.name.trim()) {
 toast.error("Введите название предмета");
 return;
}

 setIsSaving(true);
 try {
 if (editingSubject) {
 await api.put(`/api/schedule/subjects/${editingSubject.id}`, subjectForm);
 toast.success("Предмет обновлён");
} else {
 await api.post("/api/schedule/subjects", subjectForm);
 toast.success("Предмет добавлен");
}
 setIsSubjectModalOpen(false);
 loadAllData();
} catch (error: any) {
 toast.error("Ошибка сохранения", { description: error?.message});
} finally {
 setIsSaving(false);
}
};

 const handleDeleteSubject = async (subject: Subject) => {
 if (!confirm(`Удалить предмет"${subject.name}"?`)) return;
 try {
 await api.delete(`/api/schedule/subjects/${subject.id}`);
 toast.success("Предмет удалён");
 loadAllData();
} catch (error: any) {
 toast.error("Ошибка удаления", { description: error?.message});
}
};

  const [isConsolidating, setIsConsolidating] = useState(false);

  const handleConsolidateSubjects = async () => {
    try {
      setIsConsolidating(true);
      const res: any = await api.post("/api/schedule/consolidate-subjects");
      await loadAllData();
      toast.success("Предметы приведены в порядок!", {
        description: `Объединено дубликатов: ${res.result?.mergedCount ?? 0}, удалено мусорных: ${res.result?.cleanedCount ?? 0}, обновлено цветов: ${res.result?.coloredCount ?? 0}`,
      });
    } catch (error: any) {
      toast.error("Ошибка при объединении предметов", { description: error?.message });
    } finally {
      setIsConsolidating(false);
    }
  };

 // ========== ROOM HANDLERS ==========

 const handleCreateRoom = () => {
 setEditingRoom(null);
 setRoomForm({ name:"", capacity:""});
 setIsRoomModalOpen(true);
};

 const handleEditRoom = (room: Room) => {
 setEditingRoom(room);
 setRoomForm({ name: room.name, capacity: room.capacity?.toString() ||""});
 setIsRoomModalOpen(true);
};

 const handleSaveRoom = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!roomForm.name.trim()) {
 toast.error("Введите название кабинета");
 return;
}

 setIsSaving(true);
 try {
 const payload = {
 name: roomForm.name,
 capacity: roomForm.capacity ? parseInt(roomForm.capacity) : null,
};

 if (editingRoom) {
 await api.put(`/api/schedule/rooms/${editingRoom.id}`, payload);
 toast.success("Кабинет обновлён");
} else {
 await api.post("/api/schedule/rooms", payload);
 toast.success("Кабинет добавлен");
}
 setIsRoomModalOpen(false);
 loadAllData();
} catch (error: any) {
 toast.error("Ошибка сохранения", { description: error?.message});
} finally {
 setIsSaving(false);
}
};

 const handleDeleteRoom = async (room: Room) => {
 if (!confirm(`Удалить кабинет"${room.name}"?`)) return;
 try {
 await api.delete(`/api/schedule/rooms/${room.id}`);
 toast.success("Кабинет удалён");
 loadAllData();
} catch (error: any) {
 toast.error("Ошибка удаления", { description: error?.message});
}
};

 // ========== TIMESLOT HANDLERS ==========

 const handleCreateTimeSlot = () => {
 setEditingTimeSlot(null);
 const nextNumber = timeSlots.length > 0 ? Math.max(...timeSlots.map((s) => s.number)) + 1 : 1;
 setTimeSlotForm({ number: nextNumber.toString(), startTime:"", endTime:""});
 setIsTimeSlotModalOpen(true);
};

 const handleEditTimeSlot = (slot: TimeSlot) => {
 setEditingTimeSlot(slot);
 setTimeSlotForm({
 number: slot.number.toString(),
 startTime: slot.startTime,
 endTime: slot.endTime,
});
 setIsTimeSlotModalOpen(true);
};

 const handleSaveTimeSlot = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!timeSlotForm.number || !timeSlotForm.startTime || !timeSlotForm.endTime) {
 toast.error("Заполните все поля");
 return;
}

 setIsSaving(true);
 try {
 const payload = {
 number: parseInt(timeSlotForm.number),
 startTime: timeSlotForm.startTime,
 endTime: timeSlotForm.endTime,
};

 if (editingTimeSlot) {
 await api.put(`/api/schedule/timeslots/${editingTimeSlot.id}`, payload);
 toast.success("Урок обновлён");
} else {
 await api.post("/api/schedule/timeslots", payload);
 toast.success("Урок добавлен");
}
 setIsTimeSlotModalOpen(false);
 loadAllData();
} catch (error: any) {
 toast.error("Ошибка сохранения", { description: error?.message});
} finally {
 setIsSaving(false);
}
};

 const handleDeleteTimeSlot = async (slot: TimeSlot) => {
 if (!confirm(`Удалить ${slot.number}-й урок?`)) return;
 try {
 await api.delete(`/api/schedule/timeslots/${slot.id}`);
 toast.success("Урок удалён");
 loadAllData();
} catch (error: any) {
 toast.error("Ошибка удаления", { description: error?.message});
}
};

 // ========== EXPORT ==========

 const exportSchedule = () => {
 if (!selectedGroupId || viewMode !=="group") {
 toast.error("Выберите класс для экспорта");
 return;
}

 const group = groups.find((g) => g.id === selectedGroupId);
 const sortedSlots = timeSlots.sort((a, b) => a.number - b.number);

 let csv = `Расписание для ${group?.name}\n\n`;
 csv += `Урок,${Object.values(DAY_NAMES).join(",")}\n`;

 for (const ts of sortedSlots) {
 const row = [`${ts.number}. ${ts.startTime}-${ts.endTime}`];
 for (let day = 1; day <= 5; day++) {
 const slot = scheduleGrid[day]?.[ts.number];
 if (slot) {
 row.push(`${slot.subject.name} (${slot.teacherName ||"—"})`);
} else {
 row.push("—");
}
}
 csv += row.join(",") +"\n";
}

 const blob = new Blob(["\ufeff"+ csv], { type:"text/csv;charset=utf-8"});
 const url = URL.createObjectURL(blob);
 const a = document.createElement("a");
 a.href = url;
 a.download = `schedule_${group?.name ||"export"}.csv`;
 a.click();
 URL.revokeObjectURL(url);
};

 const handleDownloadSchedule = async (format: "xlsx" | "csv") => {
  setIsExportMenuOpen(false);
  try {
    const token = localStorage.getItem("auth_token");
    const res = await fetch(`/api/schedule/export?format=${format}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: "include",
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error || "Ошибка при экспорте файла");
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const dateStr = new Date().toISOString().split("T")[0];
    a.download = `mezon-schedule-${dateStr}.${format}`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);

    toast.success(
      format === "xlsx"
        ? "Расписание в красивом Excel (.xlsx) успешно скачано!"
        : "Расписание в CSV успешно выгружено!"
    );
  } catch (err: any) {
    toast.error("Не удалось экспортировать расписание", { description: err?.message });
  }
};

 // ========== RENDER ==========

  if (loading) {
  return (
  <LoadingCard message="Загружаем расписание..." height={260} />
  );
}

 const currentSelector = viewMode ==="group"? selectedGroupId : selectedTeacherId;
 const currentList = viewMode ==="group"? groups : teachers;
 const currentIndex = currentList.findIndex((item) => item.id === currentSelector);
 const canPrev = currentIndex > 0;
 const canNext = currentIndex >= 0 && currentIndex < currentList.length - 1;

 const navigatePrev = () => {
   if (canPrev) {
     const prevId = currentList[currentIndex - 1].id;
     if (viewMode ==="group") {
       setSelectedGroupId(prevId);
     } else {
       setSelectedTeacherId(prevId);
     }
   }
 };

 const navigateNext = () => {
   if (canNext) {
     const nextId = currentList[currentIndex + 1].id;
     if (viewMode ==="group") {
       setSelectedGroupId(nextId);
     } else {
       setSelectedTeacherId(nextId);
     }
   }
 };

  return (
  <PageStack>
  <PageHeader
  eyebrow="Schedule"
  title="Расписание"
  description="Сетка занятий, предметы, кабинеты, звонки и контроль конфликтов в одном пространстве."
  icon={<Calendar className="h-5 w-5"/>}
  meta={allConflicts.length > 0 ? <span className="mezon-badge macos-badge-warning">{allConflicts.length} конфликтов</span> : <span className="mezon-badge macos-badge-neutral">{activeTab === "schedule" ? "Сетка" : activeTab === "subjects" ? "Предметы" : activeTab === "rooms" ? "Кабинеты" : activeTab === "timeslots" ? "Звонки" : "Конфликты"}</span>}
  />

  <PageToolbar>
  <div className="flex flex-wrap items-center justify-between gap-2.5 w-full">
  <div className="flex flex-wrap gap-2">
  <Button
  variant={activeTab ==="schedule"?"default":"outline"}
 size="sm"
 onClick={() => setActiveTab("schedule")}
 >
 <Calendar className="h-4 w-4 mr-2"/>
 Расписание
 </Button>
 <Button
 variant={activeTab ==="subjects"?"default":"outline"}
 size="sm"
 onClick={() => setActiveTab("subjects")}
 >
 <BookOpen className="h-4 w-4 mr-2"/>
 Предметы
 </Button>
 <Button
 variant={activeTab ==="rooms"?"default":"outline"}
 size="sm"
 onClick={() => setActiveTab("rooms")}
 >
 <DoorOpen className="h-4 w-4 mr-2"/>
 Кабинеты
 </Button>
 <Button
 variant={activeTab ==="timeslots"?"default":"outline"}
 size="sm"
 onClick={() => setActiveTab("timeslots")}
 >
 <Clock className="h-4 w-4 mr-2"/>
 Звонки
 </Button>
 <Button
 variant={activeTab ==="conflicts"?"default":"outline"}
 size="sm"
 onClick={() => setActiveTab("conflicts")}
 className={allConflicts.length > 0 ?"border-[rgba(255,59,48,0.3)] text-macos-red":""}
 >
 <AlertTriangle className="h-4 w-4 mr-2"/>
 Конфликты
 {allConflicts.length > 0 && (
 <span className="ml-1 px-1.5 py-0.5 bg-[rgba(255,59,48,0.1)] text-macos-red text-xs rounded">
 {allConflicts.length}
 </span>
  )}
  </Button>
  </div>

  <div className="flex items-center gap-2 relative">
  {/* Меню экспорта */}
  <div className="relative">
  <Button
  variant="outline"
  size="sm"
  onClick={() => setIsExportMenuOpen(!isExportMenuOpen)}
  className="flex items-center gap-1.5"
  >
  <Download className="h-4 w-4"/>
  <span>Экспорт</span>
  <ChevronDown className="h-3.5 w-3.5 opacity-60"/>
  </Button>

  {isExportMenuOpen && (
  <div className="absolute right-0 mt-1 w-60 rounded-xl bg-surface-primary border border-[var(--separator)] shadow-floating z-50 py-1.5 text-[13px] animate-in fade-in-50 zoom-in-95">
  <button
  type="button"
  onClick={() => handleDownloadSchedule("xlsx")}
  className="w-full text-left px-3.5 py-2 hover:bg-fill-quaternary flex items-center gap-2.5 transition-colors"
  >
  <div className="p-1 rounded-md bg-macos-green/15 text-macos-green">
  <FileSpreadsheet className="w-4 h-4"/>
  </div>
  <div>
  <div className="font-semibold text-text-primary text-[13px]">Красивый Excel (.xlsx)</div>
  <div className="text-[11px] text-text-tertiary">Школьная сетка с цветами и стилями</div>
  </div>
  </button>

  <button
  type="button"
  onClick={() => handleDownloadSchedule("csv")}
  className="w-full text-left px-3.5 py-2 hover:bg-fill-quaternary flex items-center gap-2.5 transition-colors border-t border-[var(--separator)]"
  >
  <div className="p-1 rounded-md bg-macos-blue/15 text-macos-blue">
  <Download className="w-4 h-4"/>
  </div>
  <div>
  <div className="font-semibold text-text-primary text-[13px]">Таблица CSV (.csv)</div>
  <div className="text-[11px] text-text-tertiary">Строгий формат Mezon School</div>
  </div>
  </button>
  </div>
  )}
  </div>

  {/* Кнопка импорта (ТОЛЬКО ДЛЯ ЗАВУЧА И ВЫШЕ) */}
  {canImportSchedule && (
  <Button
  variant="default"
  size="sm"
  onClick={() => setIsImportModalOpen(true)}
  className="flex items-center gap-1.5 bg-macos-blue hover:bg-macos-blue-hover text-white shadow-subtle"
  >
  <Upload className="h-4 w-4"/>
  <span>Импорт</span>
  </Button>
  )}
  </div>
  </div>
  </PageToolbar>

  {/* Schedule Tab */}
  {activeTab ==="schedule"&& (
  <PageSection className="space-y-4">
 {/* Controls */}
 <Card className="p-4 mb-4">
 <div className="flex flex-wrap items-center gap-4">
 {/* View mode toggle */}
 <div className="flex items-center gap-2">
 <Button
 size="sm"
 variant={viewMode ==="group"?"default":"outline"}
 onClick={() => {
 setViewMode("group");
 if (groups.length > 0 && !selectedGroupId) {
 setSelectedGroupId(groups[0].id);
}
}}
 >
 <Users className="h-4 w-4 mr-1"/>
 По классам
 </Button>
 <Button
 size="sm"
 variant={viewMode ==="teacher"?"default":"outline"}
 onClick={() => {
 setViewMode("teacher");
 if (teachers.length > 0 && !selectedTeacherId) {
 setSelectedTeacherId(teachers[0].id);
}
}}
 >
 <UserCheck className="h-4 w-4 mr-1"/>
 По учителям
 </Button>
 </div>

            {/* Redesigned Sleek Segmented Selector */}
            <div className="inline-flex items-center rounded-2xl bg-fill-tertiary/40 border border-[var(--separator)] p-1 shadow-subtle">
              <button
                type="button"
                onClick={navigatePrev}
                disabled={!canPrev}
                title="Предыдущий (влево)"
                className="p-1.5 rounded-xl text-secondary hover:text-primary hover:bg-fill-secondary active:scale-95 disabled:opacity-20 disabled:cursor-not-allowed transition-all"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="relative mx-1">
                <select
                  className="appearance-none bg-surface-primary hover:bg-fill-secondary text-primary font-semibold text-xs sm:text-sm rounded-xl pl-3 pr-8 py-1.5 border border-[var(--separator)]/70 focus:outline-none focus:ring-2 focus:ring-macos-blue cursor-pointer transition-all min-w-[140px] max-w-[240px] shadow-xs truncate"
                  value={currentSelector || ""}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    if (viewMode === "group") {
                      setSelectedGroupId(id);
                    } else {
                      setSelectedTeacherId(id);
                    }
                  }}
                >
                  <option value="" disabled>
                    {viewMode === "group" ? "Выберите класс" : "Выберите учителя"}
                  </option>
                  {currentList.map((item) => (
                    <option key={item.id} value={item.id}>
                      {viewMode === "group"
                        ? (item as Group).name
                        : `${(item as Employee).lastName} ${(item as Employee).firstName}`}
                    </option>
                  ))}
                </select>
                <ChevronDown className="h-3.5 w-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-tertiary pointer-events-none" />
              </div>

              <button
                type="button"
                onClick={navigateNext}
                disabled={!canNext}
                title="Следующий (вправо)"
                className="p-1.5 rounded-xl text-secondary hover:text-primary hover:bg-fill-secondary active:scale-95 disabled:opacity-20 disabled:cursor-not-allowed transition-all"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

 {/* Export */}
 {viewMode ==="group"&& (
 <Button variant="outline"size="sm"onClick={exportSchedule}>
 <Download className="h-4 w-4 mr-1"/>
 Экспорт
 </Button>
 )}
 </div>
 </Card>

  {/* Schedule Grid */}
  {timeSlots.length === 0 ? (
  <EmptyListState title="Сначала настройте звонки" description="Без расписания звонков невозможно построить учебную сетку." onAction={() => setActiveTab("timeslots")} actionLabel="Настроить звонки" className="py-10" />
  ) : !currentSelector ? (
  <EmptyListState title={viewMode ==="group"?"Выберите класс":"Выберите учителя"} description={viewMode ==="group"?"Выберите класс для просмотра расписания.":"Выберите учителя для просмотра расписания."} className="py-10" />
  ) : (
 <Card className="overflow-x-auto">
 <table className="w-full min-w-[800px]">
 <thead>
 <tr className="bg-fill-quaternary">
 <th className="p-3 text-left text-[11px] font-medium uppercase tracking-widest text-secondary border-b border-[var(--separator)] w-24">
 Урок
 </th>
 {[1, 2, 3, 4, 5].map((day) => (
 <th
 key={day}
 className="p-3 text-center text-[11px] font-medium uppercase tracking-widest text-secondary border-b border-[var(--separator)]"
 >
 {DAY_NAMES[day]}
 </th>
 ))}
 </tr>
 </thead>
 <tbody>
 {timeSlots
 .sort((a, b) => a.number - b.number)
 .map((ts) => (
 <tr key={ts.id} className="border-b border-[var(--separator)] hover:bg-[rgba(0,122,255,0.03)]">
 <td className="p-2 text-sm">
 <div className="font-medium">{ts.number} урок</div>
 <div className="text-xs text-tertiary">
 {ts.startTime} – {ts.endTime}
 </div>
 </td>
 {[1, 2, 3, 4, 5].map((day) => {
 const slotData = scheduleGrid[day]?.[ts.number];
 
 // Для режима учителя может быть массив (несколько классов)
 const slots = Array.isArray(slotData) ? slotData : slotData ? [slotData] : [];

 return (
 <td key={day} className="p-1 text-center align-top">
 {slots.length > 0 ? (
 <div className="space-y-1">
 {slots.map((slot: ScheduleSlot, idx: number) => (
 <div
 key={slot.id || idx}
 className="p-2 rounded-lg text-white text-xs cursor-pointer transition-transform hover:scale-105 relative group"
 style={{ backgroundColor: slot.subject.color ||"#6B7280"}}
 onClick={() => viewMode ==="group"&& handleEditSlot(slot)}
 >
 <div className="font-medium truncate">
 {slot.subject.name}
 </div>
 {viewMode === "group" ? (
   slot.teacherName && slot.teacherName !== "—" ? (
     <div className="text-[10px] opacity-90 truncate">{slot.teacherName}</div>
   ) : null
 ) : (
   <div className="text-[10px] opacity-90 truncate">{slot.groupName}</div>
 )}
 {slot.room && (
 <div className="text-[10px] opacity-75 truncate">
 {slot.room.name}
 </div>
 )}
 {viewMode ==="group"&& (
 <button
 className="absolute -top-1 -right-1 w-5 h-5 bg-macos-red rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
 onClick={(e) => {
 e.stopPropagation();
 setDeleteConfirm(slot);
}}
 >
 <X className="h-3 w-3"/>
 </button>
 )}
 </div>
 ))}
 </div>
 ) : viewMode ==="group"? (
 <button
 className="w-full h-16 border-2 border-dashed border-[var(--separator)] rounded-[var(--radius-md)] text-tertiary hover:border-[rgba(0,122,255,0.3)] hover:text-macos-blue hover:bg-[rgba(0,122,255,0.04)] macos-transition flex items-center justify-center"
 onClick={() => handleCreateSlot(day, ts.id)}
 >
 <PlusCircle className="h-5 w-5"/>
 </button>
 ) : (
 <div className="w-full h-16 border border-[var(--separator)] rounded-[var(--radius-md)] bg-fill-quaternary"/>
 )}
 </td>
 );
})}
 </tr>
 ))}
 </tbody>
 </table>
  </Card>
  )}
  </PageSection>
  )}

 {/* Subjects Tab */}
 {activeTab ==="subjects"&& (
 <PageSection className="p-0"><Card className="p-4">
 <div className="flex justify-between items-center mb-4">
 <h2 className="text-[14px] font-semibold tracking-[-0.01em] flex items-center gap-2">
 <BookOpen className="h-5 w-5"/>
 Предметы ({subjects.length})
 </h2>
 <div className="flex items-center gap-2">
    <Button
      size="sm"
      variant="outline"
      onClick={handleConsolidateSubjects}
      disabled={isConsolidating}
      className="text-xs"
    >
      <Sparkles className="h-4 w-4 mr-1.5" />
      {isConsolidating ? "Наводим порядок..." : "Привести в порядок"}
    </Button>
    <Button size="sm" onClick={handleCreateSubject}>
      <PlusCircle className="h-4 w-4 mr-1.5" />
      Добавить
    </Button>
  </div>
 </div>

 {subjects.length === 0 ? (
 <p className="text-tertiary text-center py-8">Предметы не добавлены</p>
 ) : (
 <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
 {subjects.map((subject) => (
 <div
 key={subject.id}
 className="flex items-center justify-between p-3 rounded-[var(--radius-md)] border border-[var(--separator)]"
 >
 <div className="flex items-center gap-3">
 <div
 className="w-4 h-4 rounded"
 style={{ backgroundColor: subject.color ||"#6B7280"}}
 />
 <div>
 <p className="font-medium">{subject.name}</p>
 {subject.shortName && (
 <p className="text-xs text-tertiary">{subject.shortName}</p>
 )}
 </div>
 </div>
 <div className="flex gap-1">
 <Button variant="ghost"size="sm"onClick={() => handleEditSubject(subject)}>
 <Edit className="h-4 w-4"/>
 </Button>
 <Button
 variant="ghost"
 size="sm"
 onClick={() => handleDeleteSubject(subject)}
 className="text-macos-red hover:text-macos-red hover:bg-[rgba(255,59,48,0.06)]"
 >
 <Trash2 className="h-4 w-4"/>
 </Button>
 </div>
 </div>
 ))}
 </div>
 )}
 </Card></PageSection>
  )}

 {/* Rooms Tab */}
 {activeTab ==="rooms"&& (
 <PageSection className="p-0"><Card className="p-4">
 <div className="flex justify-between items-center mb-4">
 <h2 className="text-[14px] font-semibold tracking-[-0.01em] flex items-center gap-2">
 <DoorOpen className="h-5 w-5"/>
 Кабинеты ({rooms.length})
 </h2>
 <Button size="sm"onClick={handleCreateRoom}>
 <PlusCircle className="h-4 w-4 mr-2"/>
 Добавить
 </Button>
 </div>

 {rooms.length === 0 ? (
 <p className="text-tertiary text-center py-8">Кабинеты не добавлены</p>
 ) : (
 <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
 {rooms.map((room) => (
 <div
 key={room.id}
 className="flex items-center justify-between p-3 rounded-[var(--radius-md)] border border-[var(--separator)]"
 >
 <div>
 <p className="font-medium">{room.name}</p>
 {room.capacity && (
 <p className="text-xs text-tertiary">Вместимость: {room.capacity}</p>
 )}
 </div>
 <div className="flex gap-1">
 <Button variant="ghost"size="sm"onClick={() => handleEditRoom(room)}>
 <Edit className="h-4 w-4"/>
 </Button>
 <Button
 variant="ghost"
 size="sm"
 onClick={() => handleDeleteRoom(room)}
 className="text-macos-red hover:text-macos-red hover:bg-[rgba(255,59,48,0.06)]"
 >
 <Trash2 className="h-4 w-4"/>
 </Button>
 </div>
 </div>
 ))}
 </div>
 )}
 </Card></PageSection>
  )}

 {/* Time Slots Tab */}
 {activeTab ==="timeslots"&& (
 <PageSection className="p-0"><Card className="p-4">
 <div className="flex justify-between items-center mb-4">
 <h2 className="text-[14px] font-semibold tracking-[-0.01em] flex items-center gap-2">
 <Clock className="h-5 w-5"/>
 Расписание звонков ({timeSlots.length})
 </h2>
 <Button size="sm"onClick={handleCreateTimeSlot}>
 <PlusCircle className="h-4 w-4 mr-2"/>
 Добавить
 </Button>
 </div>

 {timeSlots.length === 0 ? (
 <p className="text-tertiary text-center py-8">Звонки не настроены</p>
 ) : (
 <div className="space-y-2">
 {timeSlots
 .sort((a, b) => a.number - b.number)
 .map((slot) => (
 <div
 key={slot.id}
 className="flex items-center justify-between p-3 rounded-[var(--radius-md)] border border-[var(--separator)]"
 >
 <div className="flex items-center gap-4">
 <div className="w-10 h-10 rounded-full bg-tint-blue flex items-center justify-center font-bold text-macos-blue">
 {slot.number}
 </div>
 <div>
 <p className="font-medium">{slot.number}-й урок</p>
 <p className="text-sm text-tertiary">
 {slot.startTime} – {slot.endTime}
 </p>
 </div>
 </div>
 <div className="flex gap-1">
 <Button variant="ghost"size="sm"onClick={() => handleEditTimeSlot(slot)}>
 <Edit className="h-4 w-4"/>
 </Button>
 <Button
 variant="ghost"
 size="sm"
 onClick={() => handleDeleteTimeSlot(slot)}
 className="text-macos-red hover:text-macos-red hover:bg-[rgba(255,59,48,0.06)]"
 >
 <Trash2 className="h-4 w-4"/>
 </Button>
 </div>
 </div>
 ))}
 </div>
 )}
 </Card></PageSection>
  )}

 {/* Conflicts Tab */}
 {activeTab ==="conflicts"&& (
 <PageSection className="p-0"><Card className="p-4">
 <div className="flex justify-between items-center mb-4">
 <h2 className="text-[14px] font-semibold tracking-[-0.01em] flex items-center gap-2">
 <AlertTriangle className="h-5 w-5 text-macos-orange"/>
 Конфликты в расписании
 </h2>
 <Button variant="outline"size="sm"onClick={loadConflicts}>
 Обновить
 </Button>
 </div>

 {allConflicts.length === 0 ? (
 <div className="text-center py-8">
 <Check className="h-12 w-12 mx-auto text-macos-green mb-4"/>
 <p className="text-macos-green font-medium">Конфликтов не обнаружено!</p>
 <p className="text-tertiary text-sm mt-2">Расписание составлено корректно</p>
 </div>
 ) : (
 <div className="space-y-3">
 {allConflicts.map((conflict, idx) => (
 <div
 key={idx}
 className={`p-4 rounded-[var(--radius-md)] border-l-4 ${
 conflict.type ==="teacher"
 ?"border-macos-red bg-[rgba(255,59,48,0.05)]"
 : conflict.type ==="room"
 ?"border-macos-orange bg-[rgba(255,149,0,0.05)]"
 :"border-[var(--color-yellow)] bg-[rgba(255,204,0,0.05)]"
}`}
 >
 <div className="flex items-start gap-3">
 <div className="flex-shrink-0">
 {conflict.type ==="teacher"? (
 <UserCheck className="h-5 w-5 text-macos-red"/>
 ) : conflict.type ==="room"? (
 <DoorOpen className="h-5 w-5 text-macos-orange"/>
 ) : (
 <Users className="h-5 w-5 text-[var(--color-yellow)]"/>
 )}
 </div>
 <div className="flex-1">
 <p className="font-medium text-primary">{conflict.message}</p>
 <p className="text-sm text-secondary mt-1">
 {DAY_NAMES[conflict.dayOfWeek]}, {conflict.timeSlot}-й урок
 </p>
 </div>
 </div>
 </div>
 ))}
 </div>
 )}
 </Card></PageSection>
  )}

 {/* ========== MODALS ========== */}

 {/* Slot Modal */}
 <Modal
 isOpen={isSlotModalOpen}
 onClose={() => setIsSlotModalOpen(false)}
 title={editingSlot ?"Редактировать урок":"Добавить урок"}
 >
 <form onSubmit={handleSaveSlot} className="p-4 space-y-4">
 {formConflicts.length > 0 && (
 <div className="p-3 bg-[rgba(255,59,48,0.06)] border border-[rgba(255,59,48,0.15)] rounded-[var(--radius-md)]">
 <p className="text-[11px] font-medium uppercase tracking-widest text-macos-red mb-2">Обнаружены конфликты:</p>
 <ul className="text-sm text-macos-red space-y-1">
 {formConflicts.map((c, i) => (
 <li key={i}>• {c.message}</li>
 ))}
 </ul>
 </div>
 )}

 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block mb-1 font-medium text-sm">День недели</label>
 <select
 className="mezon-field w-full"
 value={slotForm.dayOfWeek}
 onChange={(e) => setSlotForm({ ...slotForm, dayOfWeek: Number(e.target.value)})}
 >
 {[1, 2, 3, 4, 5].map((d) => (
 <option key={d} value={d}>{DAY_NAMES[d]}</option>
 ))}
 </select>
 </div>
 <div>
 <label className="block mb-1 font-medium text-sm">Урок</label>
 <select
 className="mezon-field w-full"
 value={slotForm.timeSlotId}
 onChange={(e) => setSlotForm({ ...slotForm, timeSlotId: Number(e.target.value)})}
 >
 {timeSlots.map((ts) => (
 <option key={ts.id} value={ts.id}>
 {ts.number}-й ({ts.startTime}–{ts.endTime})
 </option>
 ))}
 </select>
 </div>
 </div>

 <div>
 <label className="block mb-1 font-medium text-sm">Предмет</label>
 <select
 className="mezon-field w-full"
 value={slotForm.subjectId}
 onChange={(e) => setSlotForm({ ...slotForm, subjectId: Number(e.target.value)})}
 >
 {subjects.map((s) => (
 <option key={s.id} value={s.id}>{s.name}</option>
 ))}
 </select>
 </div>

 <div>
 <label className="block mb-1 font-medium text-sm">Учитель (опционально)</label>
 <select
 className="mezon-field w-full"
 value={slotForm.teacherId || 0}
 onChange={(e) => setSlotForm({ ...slotForm, teacherId: Number(e.target.value) || 0})}
 >
 <option value={0}>— Не назначен —</option>
 {teachers.map((t) => (
 <option key={t.id} value={t.id}>
 {t.lastName} {t.firstName}
 </option>
 ))}
 </select>
 </div>

 <div>
 <label className="block mb-1 font-medium text-sm">Кабинет (опционально)</label>
 <select
 className="mezon-field w-full"
 value={slotForm.roomId}
 onChange={(e) => setSlotForm({ ...slotForm, roomId: Number(e.target.value)})}
 >
 <option value={0}>— Не указан —</option>
 {rooms.map((r) => (
 <option key={r.id} value={r.id}>{r.name}</option>
 ))}
 </select>
 </div>

 <div>
 <label className="block mb-1 font-medium text-sm">Примечание</label>
 <Input
 value={slotForm.notes}
 onChange={(e) => setSlotForm({ ...slotForm, notes: e.target.value})}
 placeholder="Например: Онлайн-урок"
 />
 </div>

 <div className="flex justify-end gap-3 pt-4">
 <Button type="button"variant="outline"onClick={() => setIsSlotModalOpen(false)}>
 Отмена
 </Button>
 <Button type="submit"disabled={isSaving || formConflicts.length > 0}>
 {isSaving ?"Сохранение...":"Сохранить"}
 </Button>
 </div>
 </form>
 </Modal>

 {/* Subject Modal */}
 <Modal
 isOpen={isSubjectModalOpen}
 onClose={() => setIsSubjectModalOpen(false)}
 title={editingSubject ?"Редактировать предмет":"Добавить предмет"}
 >
 <form onSubmit={handleSaveSubject} className="p-4 space-y-4">
 <div>
 <label className="block mb-1 font-medium text-sm">Название</label>
 <Input
 value={subjectForm.name}
 onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value})}
 placeholder="Математика"
 required
 />
 </div>
 <div>
 <label className="block mb-1 font-medium text-sm">Сокращение</label>
 <Input
 value={subjectForm.shortName}
 onChange={(e) => setSubjectForm({ ...subjectForm, shortName: e.target.value})}
 placeholder="Мат"
 />
 </div>
 <div>
 <label className="block mb-1 font-medium text-sm">Цвет</label>
 <div className="flex flex-wrap gap-2">
 {SUBJECT_COLORS.map((color) => (
 <button
 key={color}
 type="button"
 className={`w-8 h-8 rounded-lg border-2 transition-transform ${
 subjectForm.color === color ?"border-text-primary scale-110":"border-transparent"
}`}
 style={{ backgroundColor: color}}
 onClick={() => setSubjectForm({ ...subjectForm, color})}
 />
 ))}
 </div>
 </div>
 <div className="flex justify-end gap-3 pt-4">
 <Button type="button"variant="outline"onClick={() => setIsSubjectModalOpen(false)}>
 Отмена
 </Button>
 <Button type="submit"disabled={isSaving}>
 {isSaving ?"Сохранение...":"Сохранить"}
 </Button>
 </div>
 </form>
 </Modal>

 {/* Room Modal */}
 <Modal
 isOpen={isRoomModalOpen}
 onClose={() => setIsRoomModalOpen(false)}
 title={editingRoom ?"Редактировать кабинет":"Добавить кабинет"}
 >
 <form onSubmit={handleSaveRoom} className="p-4 space-y-4">
 <div>
 <label className="block mb-1 font-medium text-sm">Название</label>
 <Input
 value={roomForm.name}
 onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value})}
 placeholder="Кабинет 101"
 required
 />
 </div>
 <div>
 <label className="block mb-1 font-medium text-sm">Вместимость</label>
 <Input
 type="number"
 value={roomForm.capacity}
 onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value})}
 placeholder="30"
 />
 </div>
 <div className="flex justify-end gap-3 pt-4">
 <Button type="button"variant="outline"onClick={() => setIsRoomModalOpen(false)}>
 Отмена
 </Button>
 <Button type="submit"disabled={isSaving}>
 {isSaving ?"Сохранение...":"Сохранить"}
 </Button>
 </div>
 </form>
 </Modal>

 {/* TimeSlot Modal */}
 <Modal
 isOpen={isTimeSlotModalOpen}
 onClose={() => setIsTimeSlotModalOpen(false)}
 title={editingTimeSlot ?"Редактировать урок":"Добавить урок"}
 >
 <form onSubmit={handleSaveTimeSlot} className="p-4 space-y-4">
 <div>
 <label className="block mb-1 font-medium text-sm">Номер урока</label>
 <Input
 type="number"
 value={timeSlotForm.number}
 onChange={(e) => setTimeSlotForm({ ...timeSlotForm, number: e.target.value})}
 placeholder="1"
 min="1"
 required
 />
 </div>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block mb-1 font-medium text-sm">Начало</label>
 <Input
 type="time"
 value={timeSlotForm.startTime}
 onChange={(e) => setTimeSlotForm({ ...timeSlotForm, startTime: e.target.value})}
 required
 />
 </div>
 <div>
 <label className="block mb-1 font-medium text-sm">Окончание</label>
 <Input
 type="time"
 value={timeSlotForm.endTime}
 onChange={(e) => setTimeSlotForm({ ...timeSlotForm, endTime: e.target.value})}
 required
 />
 </div>
 </div>
 <div className="flex justify-end gap-3 pt-4">
 <Button type="button"variant="outline"onClick={() => setIsTimeSlotModalOpen(false)}>
 Отмена
 </Button>
 <Button type="submit"disabled={isSaving}>
 {isSaving ?"Сохранение...":"Сохранить"}
 </Button>
 </div>
 </form>
 </Modal>

 {/* Delete Confirmation Modal */}
 <Modal
 isOpen={!!deleteConfirm}
 onClose={() => setDeleteConfirm(null)}
 title="Удаление урока"
 >
 <div className="p-4">
 <div className="flex items-start gap-4">
 <div className="flex-shrink-0 w-10 h-10 bg-[rgba(255,59,48,0.12)] rounded-full flex items-center justify-center">
 <AlertTriangle className="h-5 w-5 text-macos-red"/>
 </div>
 <div className="flex-1">
 <p className="font-medium text-primary">Удалить этот урок из расписания?</p>
 {deleteConfirm && (
 <div className="mt-2 p-3 bg-fill-quaternary rounded-[var(--radius-md)] text-sm">
 <p><strong>{deleteConfirm.subject.name}</strong></p>
 <p className="text-secondary">
 {DAY_NAMES[deleteConfirm.dayOfWeek]}, {deleteConfirm.timeSlot.number}-й урок
 </p>
 </div>
 )}
 </div>
 </div>
 <div className="flex justify-end gap-3 mt-6">
 <Button variant="outline"onClick={() => setDeleteConfirm(null)} disabled={isDeleting}>
 Отмена
 </Button>
 <Button variant="destructive"onClick={handleDeleteSlot} disabled={isDeleting}>
 {isDeleting ?"Удаление...":"Удалить"}
 </Button>
 </div>
 </div>
 </Modal>

 {/* Модалки импорта и сравнения Diff */}
 <ScheduleImportModal
   isOpen={isImportModalOpen}
   onClose={() => setIsImportModalOpen(false)}
   onPreviewReady={(result, file) => {
     setLastImportFile(file);
     setDiffResult(result);
     setIsDiffModalOpen(true);
   }}
 />

 <ScheduleDiffModal
   isOpen={isDiffModalOpen}
   onClose={() => {
     setIsDiffModalOpen(false);
     setDiffResult(null);
     setLastImportFile(null);
   }}
   diffResult={diffResult}
   onSheetChange={handleSheetChange}
   isChangingSheet={isChangingSheet}
   onSuccess={() => {
     const importedGroups = Array.from(
       new Set((diffResult?.diffItems || []).map((item) => item.groupName))
     );
     loadAllData(importedGroups);
   }}
 />
 </PageStack>
 );
}
