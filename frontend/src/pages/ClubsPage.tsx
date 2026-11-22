import { useState, useEffect} from 'react';
import { toast} from 'sonner';
import { useApi} from '../hooks/useApi';
import { DataTable, Column} from '../components/DataTable/DataTable';
import { Button} from '../components/ui/button';
import { Modal, ModalActions, ModalNotice, ModalSection} from '../components/Modal';
import { Input} from '../components/ui/input';
import { Card} from '../components/Card';
import { PageHeader, PageSection, PageStack } from '../components/ui/page';
import { PlusCircle, AlertTriangle, Star, BarChart3, Users, FileText, Loader2, Pencil, Trash2 } from "lucide-react";
import { RowAction, RowActions } from "../components/ui/RowActions";
import { api} from '../lib/api';
import { sumFormatter } from "../lib/utils";

interface Club {
 id: number;
 name: string;
 description?: string | null;
 teacherId: number;
 teacher: {
 id: number;
 firstName: string;
 lastName: string;
};
 cost: number;
 maxStudents: number;
}

interface Teacher {
 id: number;
 firstName: string;
 lastName: string;
 position: string;
}

interface ClubRating {
 id: number;
 clubId: number;
 childId: number;
 rating: number;
 comment?: string;
 child: {
 id: number;
 firstName: string;
 lastName: string;
};
}

interface ClubReport {
 club: {
 id: number;
 name: string;
 teacher: string;
 maxStudents: number;
};
 enrollments: {
 active: number;
 waiting: number;
 total: number;
};
 attendance: {
 totalPresent: number;
};
 finances: {
 income: number;
 expense: number;
 balance: number;
};
}

interface Child {
 id: number;
 firstName: string;
 lastName: string;
}

type TabType = 'clubs' | 'ratings' | 'reports';
const selectClassName = 'mezon-field';
const textareaClassName = 'mezon-field mezon-textarea';

export default function ClubsPage() {
 const [activeTab, setActiveTab] = useState<TabType>('clubs');
 const currency = sumFormatter;
 const { data: clubs, total, page, setPage, fetchData} = useApi<Club>({
 url: '/api/clubs',
});
 const [isModalOpen, setIsModalOpen] = useState(false);
 const [editingClub, setEditingClub] = useState<Club | null>(null);
 const [formData, setFormData] = useState({
 name: '',
 description: '',
 teacherId: '',
 cost: '',
 maxStudents: ''
});
 const [saving, setSaving] = useState(false);
 const [teachers, setTeachers] = useState<Teacher[]>([]);
 const [isLoadingTeachers, setIsLoadingTeachers] = useState(false);
 
 // Delete confirmation modal state
 const [deleteModalOpen, setDeleteModalOpen] = useState(false);
 const [deletingClub, setDeletingClub] = useState<Club | null>(null);
 const [deleting, setDeleting] = useState(false);

 // Ratings state
 const [selectedClubForRatings, setSelectedClubForRatings] = useState<Club | null>(null);
 const [ratings, setRatings] = useState<ClubRating[]>([]);
 const [ratingsLoading, setRatingsLoading] = useState(false);
 const [avgRating, setAvgRating] = useState(0);
 const [isRatingModalOpen, setIsRatingModalOpen] = useState(false);
 const [ratingFormData, setRatingFormData] = useState({ childId: '', rating: '5', comment: ''});
 const [enrolledChildren, setEnrolledChildren] = useState<Child[]>([]);

 // Reports state
 const [selectedClubForReport, setSelectedClubForReport] = useState<Club | null>(null);
 const [report, setReport] = useState<ClubReport | null>(null);
 const [reportLoading, setReportLoading] = useState(false);
 const clubFormId = 'club-editor-form';
 const ratingFormId = 'club-rating-form';

 // Загрузка списка педагогов при монтировании
 useEffect(() => {
 setIsLoadingTeachers(true);
 api.get('/api/employees?pageSize=200')
 .then((data: any) => {
 // Handle both array and {items, total} formats
 const items = Array.isArray(data) ? data : (data?.items || []);
 setTeachers(items);
})
 .catch((error: any) => {
 toast.error('Не удалось загрузить список педагогов', { description: error?.message});
 setTeachers([]);
})
 .finally(() => setIsLoadingTeachers(false));
}, []);

 const handleCreate = () => {
 setEditingClub(null);
 setFormData({
 name: '',
 description: '',
 teacherId: '',
 cost: '',
 maxStudents: ''
});
 setIsModalOpen(true);
};

 const handleEdit = (club: Club) => {
 setEditingClub(club);
 setFormData({
 name: club.name,
 description: club.description || '',
 teacherId: String(club.teacherId),
 cost: String(club.cost),
 maxStudents: String(club.maxStudents)
});
 setIsModalOpen(true);
};

 const openDeleteModal = (club: Club) => {
 setDeletingClub(club);
 setDeleteModalOpen(true);
};

 const handleDelete = async () => {
 if (!deletingClub) return;
 setDeleting(true);
 try {
 await api.delete('/api/clubs/' + deletingClub.id);
 toast.success('Кружок удален');
 setDeleteModalOpen(false);
 setDeletingClub(null);
 fetchData();
} catch (error: any) {
 toast.error('Ошибка удаления', { description: error?.message});
} finally {
 setDeleting(false);
}
};

 const handleSubmit = async (e: React.FormEvent) => {
 e.preventDefault();
 setSaving(true);
 try {
 const payload = {
 name: formData.name,
 description: formData.description || null,
 teacherId: parseInt(formData.teacherId),
 cost: parseFloat(formData.cost),
 maxStudents: parseInt(formData.maxStudents)
};

 if (editingClub) {
 await api.put('/api/clubs/' + editingClub.id, payload);
 toast.success('Кружок обновлен');
} else {
 await api.post('/api/clubs', payload);
 toast.success('Кружок создан');
}
 setIsModalOpen(false);
 fetchData();
} catch (error: any) {
 toast.error('Ошибка сохранения', { description: error?.message});
} finally {
 setSaving(false);
}
};

 // === Ratings functions ===
 const loadRatings = async (club: Club) => {
 setSelectedClubForRatings(club);
 setRatingsLoading(true);
 try {
 const data = await api.get(`/api/clubs/${club.id}/ratings`);
 setRatings(data.ratings || []);
 setAvgRating(data.average || 0);
} catch (error: any) {
 toast.error('Ошибка загрузки рейтингов', { description: error?.message});
} finally {
 setRatingsLoading(false);
}
};

 const openAddRatingModal = async (club: Club) => {
 setSelectedClubForRatings(club);
 setRatingFormData({ childId: '', rating: '5', comment: ''});
 try {
 const children = await api.get('/api/children?pageSize=500');
 setEnrolledChildren(children.items || children || []);
} catch (e) {
 console.error('Failed to load children');
}
 setIsRatingModalOpen(true);
};

 const handleRatingSubmit = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!selectedClubForRatings) return;
 setSaving(true);
 try {
 await api.post(`/api/clubs/${selectedClubForRatings.id}/ratings`, {
 childId: parseInt(ratingFormData.childId),
 rating: parseInt(ratingFormData.rating),
 comment: ratingFormData.comment || null
});
 toast.success('Оценка добавлена');
 setIsRatingModalOpen(false);
 loadRatings(selectedClubForRatings);
} catch (error: any) {
 toast.error('Ошибка', { description: error?.message});
} finally {
 setSaving(false);
}
};

 const deleteRating = async (ratingId: number) => {
 try {
 await api.delete(`/api/clubs/ratings/${ratingId}`);
 toast.success('Оценка удалена');
 if (selectedClubForRatings) loadRatings(selectedClubForRatings);
} catch (error: any) {
 toast.error('Ошибка', { description: error?.message});
}
};

 // === Reports functions ===
 const loadReport = async (club: Club) => {
 setSelectedClubForReport(club);
 setReportLoading(true);
 try {
 const data = await api.get(`/api/clubs/${club.id}/reports`);
 setReport(data);
} catch (error: any) {
 toast.error('Ошибка загрузки отчёта', { description: error?.message});
} finally {
 setReportLoading(false);
}
};

 const columns: Column<Club>[] = [
 { key: 'id', header: 'ID'},
 { key: 'name', header: 'Название'},
 { 
 key: 'teacher', 
 header: 'Педагог',
 render: (row) => row.teacher.firstName + ' ' + row.teacher.lastName
},
 { 
 key: 'cost', 
 header: 'Стоимость',
 render: (row) => `${currency.format(row.cost)}/мес`
},
 { key: 'maxStudents', header: 'Макс. детей'},
 {
 key: 'actions',
 header: 'Действия',
 render: (row) => (
 <RowActions>
 <RowAction label="Редактировать" icon={<Pencil />} onClick={() => handleEdit(row)} />
 <RowAction label="Удалить" tone="danger" icon={<Trash2 />} onClick={() => openDeleteModal(row)} />
 </RowActions>
 ),
},
 ];

 const renderStars = (rating: number) => {
 return (
 <div className="flex gap-0.5">
 {[1, 2, 3, 4, 5].map((star) => (
 <Star
 key={star}
 className={`h-4 w-4 ${star <= rating ? 'fill-yellow-400 text-yellow-400' : 'text-tertiary'}`}
 />
 ))}
 </div>
 );
};

 const tabs = [
 { id: 'clubs' as TabType, label: 'Кружки', icon: Users},
 { id: 'ratings' as TabType, label: 'Рейтинги', icon: Star},
 { id: 'reports' as TabType, label: 'Отчёты', icon: BarChart3},
 ];

  return (
  <PageStack>
  <PageHeader
  eyebrow="Clubs · развитие"
  title="Кружки и секции"
  description="Кружки, запись детей, оценки и отчёты по загрузке и финансам."
  icon={<Star className="h-5 w-5"/>}
  meta={<span className="mezon-badge macos-badge-neutral">{tabs.find((tab) => tab.id === activeTab)?.label}</span>}
  actions={activeTab === 'clubs' ? <Button onClick={handleCreate}><PlusCircle className="mr-2 h-4 w-4"/> Добавить кружок</Button> : undefined}
  />

  <div>
  <div className="mezon-tabs">
  <nav className="flex gap-1">
 {tabs.map((tab) => (
 <button
 key={tab.id}
 onClick={() => setActiveTab(tab.id)}
 className={`mezon-tab${activeTab === tab.id ? ' mezon-tab--active' : ''}`}
 >
 <tab.icon className="h-4 w-4"/>
 {tab.label}
  </button>
  ))}
  </nav>
  </div>
  </div>

  {/* Clubs Tab */}
  {activeTab === 'clubs' && (
  <PageSection>
  <DataTable
  columns={columns}
  data={clubs}
  page={page}
 pageSize={10}
  total={total}
  onPageChange={setPage}
  density="compact"
  />
  </PageSection>
  )}

  {/* Ratings Tab */}
  {activeTab === 'ratings' && (
  <PageSection className="grid grid-cols-1 lg:grid-cols-3 gap-6">
  <Card className="lg:col-span-1">
 <h3 className="border-b border-[rgba(60,60,67,0.12)] p-4 text-[14px] font-semibold tracking-[-0.01em] text-primary">Выберите кружок</h3>
 <div className="max-h-[500px] divide-y divide-[rgba(60,60,67,0.12)] overflow-auto">
 {clubs.map((club) => (
 <button
 key={club.id}
 onClick={() => loadRatings(club)}
 className={`w-full p-4 text-left macos-transition ${
 selectedClubForRatings?.id === club.id ? 'bg-[rgba(154,63,124,0.08)]' : 'hover:bg-[rgba(255,255,255,0.5)]'
}`}
 >
 <div className="font-medium text-primary">{club.name}</div>
 <div className="text-sm text-secondary">
 {club.teacher.firstName} {club.teacher.lastName}
 </div>
 </button>
 ))}
 </div>
 </Card>

 <Card className="lg:col-span-2">
 {!selectedClubForRatings ? (
 <div className="p-8 text-center text-secondary">
 <Star className="mx-auto mb-4 h-12 w-12 text-[rgba(191,90,242,0.28)]"/>
 <p>Выберите кружок для просмотра рейтингов</p>
 </div>
 ) : ratingsLoading ? (
 <div className="p-8 text-center">
 <Loader2 className="mx-auto h-8 w-8 animate-spin text-macos-blue"/>
 <p className="mt-2 text-secondary">Загрузка...</p>
 </div>
 ) : (
 <div>
 <div className="flex items-center justify-between border-b border-[rgba(60,60,67,0.12)] p-4">
 <div>
 <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-primary">{selectedClubForRatings.name}</h3>
 <div className="flex items-center gap-2 mt-1">
 {renderStars(Math.round(avgRating))}
 <span className="text-secondary">{avgRating.toFixed(1)} ({ratings.length} оценок)</span>
 </div>
 </div>
 <Button onClick={() => openAddRatingModal(selectedClubForRatings)}>
 <PlusCircle className="mr-2 h-4 w-4"/> Добавить оценку
 </Button>
 </div>
 
 <div className="max-h-[400px] divide-y divide-[rgba(60,60,67,0.12)] overflow-auto">
 {ratings.length === 0 ? (
 <div className="p-8 text-center text-secondary">Нет оценок</div>
 ) : (
 ratings.map((rating) => (
 <div key={rating.id} className="p-4 flex justify-between items-start">
 <div>
 <div className="font-medium">
 {rating.child.firstName} {rating.child.lastName}
 </div>
 <div className="flex items-center gap-2 mt-1">
 {renderStars(rating.rating)}
 </div>
 {rating.comment && (
 <p className="mt-2 text-sm text-secondary">{rating.comment}</p>
 )}
 </div>
 <Button variant="ghost"size="sm"onClick={() => deleteRating(rating.id)}>
 Удалить
 </Button>
 </div>
 ))
 )}
 </div>
 </div>
  )}
  </Card>
  </PageSection>
  )}

  {/* Reports Tab */}
  {activeTab === 'reports' && (
  <PageSection className="grid grid-cols-1 lg:grid-cols-3 gap-6">
  <Card className="lg:col-span-1">
 <h3 className="border-b border-[rgba(60,60,67,0.12)] p-4 text-[14px] font-semibold tracking-[-0.01em] text-primary">Выберите кружок</h3>
 <div className="max-h-[500px] divide-y divide-[rgba(60,60,67,0.12)] overflow-auto">
 {clubs.map((club) => (
 <button
 key={club.id}
 onClick={() => loadReport(club)}
 className={`w-full p-4 text-left macos-transition ${
 selectedClubForReport?.id === club.id ? 'bg-[rgba(154,63,124,0.08)]' : 'hover:bg-[rgba(255,255,255,0.5)]'
}`}
 >
 <div className="font-medium text-primary">{club.name}</div>
 <div className="text-sm text-secondary">
 {club.teacher.firstName} {club.teacher.lastName}
 </div>
 </button>
 ))}
 </div>
 </Card>

 <Card className="lg:col-span-2">
 {!selectedClubForReport ? (
 <div className="p-8 text-center text-secondary">
 <FileText className="mx-auto mb-4 h-12 w-12 text-[rgba(154,63,124,0.22)]"/>
 <p>Выберите кружок для просмотра отчёта</p>
 </div>
 ) : reportLoading ? (
 <div className="p-8 text-center">
 <Loader2 className="mx-auto h-8 w-8 animate-spin text-macos-blue"/>
 <p className="mt-2 text-secondary">Загрузка...</p>
 </div>
 ) : report ? (
 <div className="p-6 space-y-6">
 <h3 className="text-xl font-semibold text-primary">{report.club.name}</h3>
 <p className="text-secondary">Педагог: {report.club.teacher}</p>
 
 <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
 <div className="rounded-lg bg-[rgba(154,63,124,0.12)] p-4">
 <p className="text-sm text-macos-blue">Активных записей</p>
 <p className="text-[24px] font-bold tracking-[-0.025em] leading-tight text-primary">{report.enrollments.active}</p>
 </div>
 <div className="rounded-lg bg-[rgba(196,111,0,0.12)] p-4">
 <p className="text-sm text-[var(--macos-orange)]">В листе ожидания</p>
 <p className="text-[24px] font-bold tracking-[-0.025em] leading-tight text-primary">{report.enrollments.waiting}</p>
 </div>
 <div className="rounded-lg bg-[rgba(255,255,255,0.58)] p-4">
 <p className="text-sm text-secondary">Максимум</p>
 <p className="text-[24px] font-bold tracking-[-0.025em] leading-tight text-primary">{report.club.maxStudents}</p>
 </div>
 </div>

 <div className="border-t border-[rgba(60,60,67,0.12)] pt-4">
 <h4 className="mb-3 font-semibold text-primary">Финансы</h4>
 <div className="grid grid-cols-3 gap-4">
 <div className="rounded-lg bg-[rgba(30,138,90,0.14)] p-4">
 <p className="text-sm text-[var(--macos-green)]">Доходы</p>
 <p className="text-[24px] font-bold tracking-[-0.025em] leading-tight text-primary">{currency.format(report.finances.income)}</p>
 </div>
 <div className="rounded-lg bg-[rgba(204,58,47,0.12)] p-4">
 <p className="text-sm text-[var(--macos-red)]">Расходы</p>
 <p className="text-[24px] font-bold tracking-[-0.025em] leading-tight text-primary">{currency.format(report.finances.expense)}</p>
 </div>
 <div className={`rounded-lg p-4 ${report.finances.balance >= 0 ? 'bg-[rgba(30,138,90,0.14)]' : 'bg-[rgba(204,58,47,0.12)]'}`}>
 <p className="text-sm text-secondary">Баланс</p>
 <p className={`text-[24px] font-bold tracking-[-0.025em] leading-tight ${report.finances.balance >= 0 ? 'text-[var(--macos-green)]' : 'text-[var(--macos-red)]'}`}>
 {currency.format(report.finances.balance)}
 </p>
 </div>
 </div>
 </div>
 </div>
  ) : null}
  </Card>
  </PageSection>
  )}

 <Modal
 isOpen={isModalOpen}
 onClose={() => setIsModalOpen(false)}
 title={editingClub ? 'Редактировать кружок' : 'Новый кружок'}
 eyebrow="Каталог кружков"
 description="Стоимость и лимит мест влияют на запись детей."
 icon={<Users className="h-5 w-5"/>}
 size="lg"
 meta={editingClub ? <span className="mezon-badge macos-badge-neutral">{editingClub.name}</span> : <span className="mezon-badge">Создание</span>}
 footer={
 <ModalActions>
 <Button
 type="button"
 variant="ghost"
 onClick={() => setIsModalOpen(false)}
 disabled={saving}
 >
 Отмена
 </Button>
 <Button form={clubFormId} type="submit"disabled={saving}>
 {saving ? 'Сохранение...' : 'Сохранить'}
 </Button>
 </ModalActions>
 }
 >
 <form id={clubFormId} onSubmit={handleSubmit} className="mezon-modal-form">
 <ModalSection title="Основная информация" description="Название и описание должны быть понятны родителям и сотрудникам, которые будут искать кружок в списке.">
 <div>
 <label className="mezon-form-label">Название *</label>
 <Input
 value={formData.name}
 onChange={(e) => setFormData({ ...formData, name: e.target.value})}
 required
 placeholder="Рисование"
 />
 </div>

 <div>
 <label className="mezon-form-label">Описание</label>
 <textarea
 className={textareaClassName}
 value={formData.description}
 onChange={(e) => setFormData({ ...formData, description: e.target.value})}
 rows={4}
 placeholder="Творческое развитие детей, формат занятий, особенности программы"
 />
 </div>

 <ModalNotice title="Подсказка" tone="info">
 Чёткое описание помогает быстрее записывать детей в кружок и снижает количество уточняющих вопросов у родителей.
 </ModalNotice>
 </ModalSection>

 <ModalSection title="Параметры записи">
 <div>
 <label className="mezon-form-label">Педагог *</label>
 <select
 className={selectClassName}
 value={formData.teacherId}
 onChange={(e) => setFormData({ ...formData, teacherId: e.target.value})}
 required
 disabled={isLoadingTeachers}
 >
 <option value="">{isLoadingTeachers ? 'Загружаем...' : 'Выберите педагога'}</option>
 {teachers.map((teacher) => (
 <option key={teacher.id} value={teacher.id}>
 {teacher.lastName} {teacher.firstName} — {teacher.position}
 </option>
 ))}
 </select>
 </div>

 <div className="grid gap-4 md:grid-cols-2">
 <div>
 <label className="mezon-form-label">Стоимость (сум/мес) *</label>
 <Input
 type="number"
 value={formData.cost}
 onChange={(e) => setFormData({ ...formData, cost: e.target.value})}
 required
 placeholder="1000000"
 step="0.01"
 />
 </div>

 <div>
 <label className="mezon-form-label">Максимум детей *</label>
 <Input
 type="number"
 value={formData.maxStudents}
 onChange={(e) => setFormData({ ...formData, maxStudents: e.target.value})}
 required
 placeholder="15"
 />
 </div>
 </div>
 </ModalSection>
 </form>
 </Modal>

 {/* Add Rating Modal */}
 <Modal
 isOpen={isRatingModalOpen}
 onClose={() => setIsRatingModalOpen(false)}
 title="Добавить оценку"
 eyebrow="Обратная связь"
 description="Оценка помогает быстро собрать мнение по занятиям и не потерять контекст, если у ребёнка есть комментарий по посещению кружка."
 icon={<Star className="h-5 w-5"/>}
 size="lg"
 meta={selectedClubForRatings ? <span className="mezon-badge macos-badge-neutral">{selectedClubForRatings.name}</span> : null}
 footer={
 <ModalActions>
 <Button type="button"variant="ghost"onClick={() => setIsRatingModalOpen(false)}>
 Отмена
 </Button>
 <Button form={ratingFormId} type="submit"disabled={saving}>
 {saving ? 'Сохранение...' : 'Сохранить'}
 </Button>
 </ModalActions>
 }
 >
 <form id={ratingFormId} onSubmit={handleRatingSubmit} className="mezon-modal-form">
 <ModalSection title="Новая оценка">
 <div>
 <label className="mezon-form-label">Ребёнок *</label>
 <select
 className={selectClassName}
 value={ratingFormData.childId}
 onChange={(e) => setRatingFormData({ ...ratingFormData, childId: e.target.value})}
 required
 >
 <option value="">Выберите ребёнка</option>
 {enrolledChildren.map((child) => (
 <option key={child.id} value={child.id}>
 {child.lastName} {child.firstName}
 </option>
 ))}
 </select>
 </div>

 <div>
 <label className="mezon-form-label">Оценка *</label>
 <select
 className={selectClassName}
 value={ratingFormData.rating}
 onChange={(e) => setRatingFormData({ ...ratingFormData, rating: e.target.value})}
 required
 >
 {[5, 4, 3, 2, 1].map((r) => (
 <option key={r} value={r}>{r} ⭐</option>
 ))}
 </select>
 </div>

 <div>
 <label className="mezon-form-label">Комментарий</label>
 <textarea
 className={textareaClassName}
 value={ratingFormData.comment}
 onChange={(e) => setRatingFormData({ ...ratingFormData, comment: e.target.value})}
 rows={3}
 placeholder="Отзыв о занятиях..."
 />
 </div>
 </ModalSection>
 </form>
 </Modal>

 {/* Delete confirmation modal */}
 <Modal
 isOpen={deleteModalOpen}
 onClose={() => setDeleteModalOpen(false)}
 title="Удаление кружка"
 eyebrow="Опасное действие"
 description="Удаление кружка повлияет на все записи детей. Проверьте карточку ниже перед подтверждением."
 icon={<AlertTriangle className="h-5 w-5"/>}
 tone="danger"
 closeOnBackdrop={!deleting}
 closeOnEscape={!deleting}
 footer={
 <ModalActions>
 <Button variant="outline"onClick={() => setDeleteModalOpen(false)} disabled={deleting}>
 Отмена
 </Button>
 <Button variant="destructive"onClick={handleDelete} disabled={deleting}>
 {deleting ? 'Удаление...' : 'Удалить'}
 </Button>
 </ModalActions>
 }
 >
 <ModalNotice title="Удаление необратимо" tone="danger">
 Вместе с кружком будут удалены связанные записи детей. Это может повлиять на отчётность и историю участия.
 </ModalNotice>

 {deletingClub ? (
 <ModalSection title="Карточка кружка" description="Ещё раз проверьте, что выбран правильный кружок.">
 <div className="mezon-modal-facts">
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Название</span>
 <span className="mezon-modal-fact__value">{deletingClub.name}</span>
 </div>
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Педагог</span>
 <span className="mezon-modal-fact__value">{deletingClub.teacher.firstName} {deletingClub.teacher.lastName}</span>
 </div>
 <div className="mezon-modal-fact">
 <span className="mezon-modal-fact__label">Стоимость</span>
 <span className="mezon-modal-fact__value">{currency.format(deletingClub.cost)}/мес</span>
 </div>
 </div>
 </ModalSection>
 ) : null}
 </Modal>
  </PageStack>
  );
}
