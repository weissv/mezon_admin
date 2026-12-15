// src/pages/lms/LmsSchedulePage.tsx
import { useEffect, useState} from"react";
import {
 Calendar,
 MapPin,
 Users,
 Plus,
} from"lucide-react";
import { lmsApi} from"../../lib/lms-api";
import { useAuth} from"../../hooks/useAuth";
import type { LmsSubject, LmsSchedulePeriod} from"../../types/lms";
import { toast} from"sonner";
import { useLmsClasses} from"../../hooks/lms/useLmsClasses";
import { useLmsSubjects} from"../../hooks/lms/useLmsSubjects";
import { useLmsSchedule} from"../../hooks/lms/useLmsSchedule";
import { EmptyListState } from "../../components/ui/EmptyState";
import { LoadingCard } from "../../components/ui/LoadingState";
import { PageHeader, PageSection, PageStack, PageToolbar } from "../../components/ui/page";
import { Button } from "../../components/ui/button";
import { lessonCaption } from "../../lib/schedulePeriods";

const DAYS = ["Понедельник","Вторник","Среда","Четверг","Пятница"];
const ADMIN_ROLES = ["DEVELOPER","DIRECTOR","DEPUTY","ADMIN"];

export default function LmsSchedulePage() {
 const { user} = useAuth();
 const { classes, loading: classesLoading, error: classesError} = useLmsClasses({ isActive: true});
 const { subjects, loading: subjectsLoading, error: subjectsError} = useLmsSubjects();
 const [selectedClass, setSelectedClass] = useState<number | null>(null);
 const { schedule, loading: scheduleLoading, error: scheduleError, refetch: refetchSchedule} = useLmsSchedule(selectedClass);
 const [showAddModal, setShowAddModal] = useState(false);
 const [selectedSlot, setSelectedSlot] = useState<{ day: number; timeSlotId: number} | null>(null);
 // Звонки берутся из ERP: у 1–4 и 5–11 классов обед в разное время
 const [periods, setPeriods] = useState<LmsSchedulePeriod[]>([]);
 const [periodsLoading, setPeriodsLoading] = useState(false);

 const isAdmin = Boolean(user && ADMIN_ROLES.includes(user.role));

 useEffect(() => {
 if (!selectedClass) return;
 let cancelled = false;
 setPeriodsLoading(true);
 lmsApi
 .getSchedulePeriods(selectedClass)
 .then((data) => { if (!cancelled) setPeriods(data); })
 .catch((err) => {
 console.error("Failed to load periods:", err);
 if (!cancelled) toast.error("Не удалось загрузить звонки");
})
 .finally(() => { if (!cancelled) setPeriodsLoading(false); });
 return () => { cancelled = true; };
}, [selectedClass]);

 useEffect(() => {
 if (classes.length > 0 && !selectedClass) {
 setSelectedClass(classes[0].id);
}
}, [classes, selectedClass]);

 useEffect(() => {
 const err = classesError || subjectsError || scheduleError;
 if (err) {
 console.error("Failed to load schedule data:", err);
 toast.error("Не удалось загрузить данные расписания");
}
}, [classesError, subjectsError, scheduleError]);

 const getScheduleForSlot = (dayOfWeek: number, period: LmsSchedulePeriod) => {
 return schedule.find(
 (s) => s.dayOfWeek === dayOfWeek && (s.timeSlotId ? s.timeSlotId === period.id : s.startTime === period.startTime)
 );
};

 const handleDeleteScheduleItem = async (id: string) => {
 if (!confirm("Удалить этот урок из расписания?")) return;
 try {
 await lmsApi.deleteScheduleItem(id);
 toast.success("Урок удален из расписания");
 refetchSchedule();
} catch (error) {
 toast.error("Не удалось удалить урок");
}
};

 const loading = classesLoading || subjectsLoading || (selectedClass ? scheduleLoading || periodsLoading : false);

  if (loading) {
  return (
  <LoadingCard message="Загружаем расписание..." height={320} />
  );
}

  return (
  <PageStack>
  <PageHeader
  eyebrow="LMS · расписание"
  title="Расписание уроков"
  description="Недельная сетка уроков по классам с быстрым добавлением и удалением слотов."
  icon={<Calendar className="h-5 w-5" />}
  meta={<span className="mezon-badge macos-badge-neutral">{selectedClass ? 'Класс выбран' : 'Без класса'}</span>}
  actions={isAdmin && selectedClass ? <Button onClick={() => setShowAddModal(true)}><Plus className="h-4 w-4"/> Добавить урок</Button> : undefined}
  />

  <PageToolbar className="bg-white rounded-xl shadow-subtle border border-card p-4">
  <div className="flex items-center gap-4">
 <label className="text-[11px] font-medium uppercase tracking-widest text-primary">
 <Users className="inline h-4 w-4 mr-1"/>
 Класс:
 </label>
 <select
 value={selectedClass ||""}
 onChange={(e) => setSelectedClass(e.target.value ? Number(e.target.value) : null)}
 className="px-3 py-2 mezon-field rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-macos-blue/30"
 >
 <option value="">Выберите класс</option>
 {classes.map((cls) => (
 <option key={cls.id} value={cls.id}>
 {cls.name}
 </option>
 ))}
  </select>
  </div>
  </PageToolbar>

  {selectedClass ? (
  <PageSection className="bg-white rounded-xl shadow-subtle border border-card overflow-hidden">
  <div className="overflow-x-auto">
 <table className="w-full min-w-[800px]">
 <thead className="bg-fill-quaternary">
 <tr>
 <th className="px-4 py-3 text-left text-[11px] font-medium uppercase tracking-widest text-primary w-20">
 Время
 </th>
 {DAYS.map((day) => (
 <th key={day} className="px-2 py-3 text-center text-[11px] font-medium uppercase tracking-widest text-primary">
 {day}
 </th>
 ))}
 </tr>
 </thead>
 <tbody className="divide-y divide-gray-100">
 {periods.length === 0 && (
 <tr>
 <td colSpan={DAYS.length + 1} className="px-4 py-8 text-center text-sm text-tertiary">
 Звонки не настроены. Их настраивают в ERP → Расписание → Звонки.
 </td>
 </tr>
 )}
 {periods.map((slot) => (
 <tr key={slot.id} className="hover:bg-fill-quaternary">
 <td className="px-4 py-3 text-sm text-secondary">
 <div className="font-medium">{slot.lessonNumber} урок</div>
 <div className="text-xs text-tertiary">{slot.startTime}–{slot.endTime}</div>
 </td>
 {DAYS.map((_, dayIdx) => {
 const item = getScheduleForSlot(dayIdx + 1, slot);
 return (
 <td key={dayIdx} className="px-2 py-2">
 {item ? (
 <div
 className="p-2 rounded-lg text-sm cursor-pointer hover:opacity-80 macos-transition bg-tint-blue border-l-4 border-teal-500"
 onClick={() => isAdmin && handleDeleteScheduleItem(item.id)}
 >
 <div className="font-medium text-primary truncate">
 {item.subject?.name ||"Предмет"}
 </div>
 {lessonCaption({ subject: item.subject, room: item.room ? { name: item.room } : null, notes: item.notes }) && (
 <div className="text-xs text-secondary truncate" title={item.notes || undefined}>
 {lessonCaption({ subject: item.subject, room: item.room ? { name: item.room } : null, notes: item.notes })}
 </div>
 )}
 {item.room && (
 <div className="text-xs text-secondary flex items-center gap-1 mt-1">
 <MapPin className="h-3 w-3"/>
 {item.room}
 </div>
 )}
 {item.teacher && (
 <div className="text-xs text-secondary truncate mt-1">
 {item.teacher.lastName} {item.teacher.firstName?.charAt(0)}.
 </div>
 )}
 </div>
 ) : (
 isAdmin && (
 <button
 onClick={() => {
 setSelectedSlot({ day: dayIdx + 1, timeSlotId: slot.id});
 setShowAddModal(true);
}}
 className="w-full h-full min-h-[60px] rounded-lg border-2 border-dashed border-[rgba(0,0,0,0.08)] hover:border-teal-500 hover:bg-tint-blue macos-transition flex items-center justify-center"
 >
 <Plus className="h-4 w-4 text-tertiary"/>
 </button>
 )
 )}
 </td>
 );
})}
 </tr>
 ))}
 </tbody>
  </table>
  </div>
  </PageSection>
  ) : (
  <PageSection>
  <EmptyListState title="Выберите класс" description="Сначала выберите класс, чтобы открыть недельную сетку уроков." className="py-10" />
  </PageSection>
  )}

 {showAddModal && selectedClass && (
 <AddScheduleModal
 classId={selectedClass}
 subjects={subjects}
 defaultDay={selectedSlot?.day}
 defaultTimeSlotId={selectedSlot?.timeSlotId}
 periods={periods}
 onClose={() => {
 setShowAddModal(false);
 setSelectedSlot(null);
}}
 onCreated={() => {
 setShowAddModal(false);
 setSelectedSlot(null);
 refetchSchedule();
}}
 />
 )}
  </PageStack>
  );
}

function AddScheduleModal({
 classId,
 subjects,
 defaultDay,
 defaultTimeSlotId,
 periods,
 onClose,
 onCreated,
}: {
 classId: number;
 subjects: LmsSubject[];
 defaultDay?: number;
 defaultTimeSlotId?: number;
 periods: LmsSchedulePeriod[];
 onClose: () => void;
 onCreated: () => void;
}) {
 const [formData, setFormData] = useState({
 subjectId: subjects[0]?.id ||"",
 dayOfWeek: defaultDay || 1,
 timeSlotId: defaultTimeSlotId || periods[0]?.id || 0,
 room:"",
});
 const [loading, setLoading] = useState(false);

 const handleSubmit = async (e: React.FormEvent) => {
 e.preventDefault();
 setLoading(true);
 try {
 // Учителя назначают в ERP: здесь урок создаётся без учителя
 await lmsApi.createScheduleItem({
 classId,
 subjectId: formData.subjectId,
 teacherId: null,
 dayOfWeek: formData.dayOfWeek,
 timeSlotId: formData.timeSlotId,
 room: formData.room,
});
 toast.success("Урок добавлен в расписание");
 onCreated();
} catch (error: any) {
 toast.error("Не удалось добавить урок", { description: error?.message });
} finally {
 setLoading(false);
}
};

 return (
 <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
 <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
 <h2 className="text-[24px] font-bold tracking-[-0.025em] leading-tight text-primary mb-4">Добавить урок в расписание</h2>
 <form onSubmit={handleSubmit} className="space-y-4">
 <div>
 <label className="block text-[11px] font-medium uppercase tracking-widest text-primary mb-1">
 Предмет
 </label>
 <select
 value={formData.subjectId}
 onChange={(e) => setFormData({ ...formData, subjectId: e.target.value})}
 className="w-full px-3 py-2 mezon-field rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-macos-blue/30"
 >
 {subjects.map((s) => (
 <option key={s.id} value={s.id}>
 {s.name}
 </option>
 ))}
 </select>
 </div>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-[11px] font-medium uppercase tracking-widest text-primary mb-1">
 День недели
 </label>
 <select
 value={formData.dayOfWeek}
 onChange={(e) => setFormData({ ...formData, dayOfWeek: Number(e.target.value)})}
 className="w-full px-3 py-2 mezon-field rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-macos-blue/30"
 >
 {DAYS.map((day, idx) => (
 <option key={idx} value={idx + 1}>
 {day}
 </option>
 ))}
 </select>
 </div>
 <div>
 <label className="block text-[11px] font-medium uppercase tracking-widest text-primary mb-1">
 Время
 </label>
 <select
 value={formData.timeSlotId}
 onChange={(e) => setFormData({ ...formData, timeSlotId: Number(e.target.value)})}
 className="w-full px-3 py-2 mezon-field rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-macos-blue/30"
 >
 {periods.map((slot) => (
 <option key={slot.id} value={slot.id}>
 {slot.lessonNumber}-й ({slot.startTime}–{slot.endTime})
 </option>
 ))}
 </select>
 </div>
 </div>
 <div>
 <label className="block text-[11px] font-medium uppercase tracking-widest text-primary mb-1">
 Кабинет
 </label>
 <input
 type="text"
 value={formData.room}
 onChange={(e) => setFormData({ ...formData, room: e.target.value})}
 className="w-full px-3 py-2 mezon-field rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-macos-blue/30"
 placeholder="Каб. 101"
 />
 </div>
 <div className="flex gap-3 pt-4">
 <button
 type="button"
 onClick={onClose}
 className="flex-1 px-4 py-2 mezon-field rounded-lg text-primary hover:bg-fill-quaternary macos-transition"
 >
 Отмена
 </button>
 <button
 type="submit"
 disabled={loading}
 className="flex-1 px-4 py-2 bg-macos-blue text-white rounded-lg font-medium hover:bg-macos-blue macos-transition disabled:opacity-50"
 >
 {loading ?"Добавление...":"Добавить"}
 </button>
 </div>
 </form>
 </div>
 </div>
 );
}
