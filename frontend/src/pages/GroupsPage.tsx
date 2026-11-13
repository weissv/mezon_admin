import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRightLeft, BookOpen, Edit, ExternalLink, Eye, PlusCircle, Search, Trash2, UserCircle, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Modal, ModalActions, ModalNotice, ModalSection } from '../components/Modal';
import { DataTable, Column } from '../components/DataTable/DataTable';
import { EmptyListState, ErrorState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/input';
import { LoadingCard } from '../components/ui/LoadingState';
import { PageHeader, PageStack, PageToolbar } from '../components/ui/page';
import { Button } from '../components/ui/button';
import { api } from '../lib/api';

interface Teacher {
  id: number;
  firstName: string;
  lastName: string;
}

interface Group {
  id: number;
  name: string;
  grade?: number | null;
  academicYear?: string | null;
  teacherId?: number | null;
  capacity?: number;
  description?: string | null;
  teacher?: Teacher | null;
  _count?: {
    children: number;
  };
  children?: {
    id: number;
    firstName: string;
    lastName: string;
    middleName?: string | null;
    birthDate?: string;
    gender?: string | null;
    status?: string;
    groupId?: number;
  }[];
}

interface Employee {
  id: number;
  firstName: string;
  lastName: string;
  position: string;
}

const selectClassName = 'mezon-field';
const pageSize = 10;

function getResolvedGrade(group: Group) {
  return group.grade ?? Number(group.name.match(/\d+/)?.[0] || 0);
}

export default function GroupsPage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isViewMode, setIsViewMode] = useState(false);
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<Group | null>(null);
  const [deleteForce, setDeleteForce] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [transferringChildId, setTransferringChildId] = useState<number | null>(null);
  const [incomingChildId, setIncomingChildId] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const groupFormId = 'group-editor-form';

  const [formGrade, setFormGrade] = useState<number>(1);
  const [formSection, setFormSection] = useState<string>('');
  const [formAcademicYear, setFormAcademicYear] = useState<string>(
    `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`,
  );
  const [formTeacherId, setFormTeacherId] = useState<number | ''>('');
  const [formCapacity, setFormCapacity] = useState<number>(30);
  const [formDescription, setFormDescription] = useState<string>('');

  const loadData = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [groupsData, employeesData] = await Promise.all([
        api.get('/api/groups'),
        api.get('/api/employees?pageSize=1000'),
      ]);
      setGroups(groupsData || []);
      setEmployees(employeesData?.items || employeesData || []);
    } catch (error: any) {
      const message = error?.message || 'Не удалось загрузить классы';
      setErrorMessage(message);
      toast.error('Ошибка загрузки данных', { description: message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    setPage(1);
  }, [search, gradeFilter]);

  // Кандидаты в классные руководители (включая завучей)
  const teacherCandidates = useMemo(() => {
    const list = employees.filter(
      (employee) =>
        employee.position.toLowerCase().includes('учител') ||
        employee.position.toLowerCase().includes('педагог') ||
        employee.position.toLowerCase().includes('преподаватель') ||
        employee.position.toLowerCase().includes('завуч') ||
        employee.position.toLowerCase().includes('заместител') ||
        employee.position.toLowerCase().includes('зам.'),
    );
    return list.length > 0 ? list : employees;
  }, [employees]);

  const gradeOptions = useMemo(
    () =>
      Array.from(
        new Set(
          groups
            .map(getResolvedGrade)
            .filter((grade) => grade > 0),
        ),
      ).sort((a, b) => a - b),
    [groups],
  );

  const filteredGroups = useMemo(() => {
    const query = search.trim().toLowerCase();

    return groups.filter((group) => {
      const resolvedGrade = getResolvedGrade(group);
      const matchesGrade = gradeFilter === 'ALL' || String(resolvedGrade) === gradeFilter;
      const haystack = [
        group.name,
        group.academicYear,
        group.description,
        group.teacher?.firstName,
        group.teacher?.lastName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return matchesGrade && (!query || haystack.includes(query));
    });
  }, [gradeFilter, groups, search]);

  const paginatedGroups = useMemo(
    () => filteredGroups.slice((page - 1) * pageSize, page * pageSize),
    [filteredGroups, page],
  );

  const handleCreate = () => {
    setIsViewMode(false);
    setEditingGroup(null);
    setFormGrade(1);
    setFormSection('');
    setFormAcademicYear(`${new Date().getFullYear()}-${new Date().getFullYear() + 1}`);
    setFormTeacherId('');
    setFormCapacity(30);
    setFormDescription('');
    setIsModalOpen(true);
  };

  const handleEdit = (group: Group) => {
    setIsViewMode(false);
    setEditingGroup(group);
    const gradeMatch = group.name.match(/^(\d+)([А-Яа-яA-Za-z])?/);
    setFormGrade(group.grade ?? (gradeMatch ? parseInt(gradeMatch[1], 10) : 1));
    setFormSection(gradeMatch?.[2] || '');
    setFormAcademicYear(group.academicYear || `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`);
    setFormTeacherId(group.teacherId || '');
    setFormCapacity(group.capacity || 30);
    setFormDescription(group.description || '');
    setIsModalOpen(true);
  };

  const handleView = (group: Group) => {
    setIsViewMode(true);
    setEditingGroup(group);
    setIncomingChildId('');
    setStudentSearch('');
    const gradeMatch = group.name.match(/^(\d+)([А-Яа-яA-Za-z])?/);
    setFormGrade(group.grade ?? (gradeMatch ? parseInt(gradeMatch[1], 10) : 1));
    setFormSection(gradeMatch?.[2] || '');
    setFormAcademicYear(group.academicYear || `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`);
    setFormTeacherId(group.teacherId || '');
    setFormCapacity(group.capacity || 30);
    setFormDescription(group.description || '');
    setIsModalOpen(true);
  };

  // Все активные ученики из других классов для перевода в текущий класс
  const otherClassStudents = useMemo(() => {
    if (!editingGroup) return [];
    const list: { id: number; fullName: string; fromGroupName: string }[] = [];
    for (const g of groups) {
      if (g.id === editingGroup.id) continue;
      for (const c of g.children || []) {
        list.push({
          id: c.id,
          fullName: `${c.lastName} ${c.firstName}${c.middleName ? ' ' + c.middleName : ''}`,
          fromGroupName: g.name,
        });
      }
    }
    return list.sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru'));
  }, [groups, editingGroup]);

  const handleTransferStudent = async (childId: number, targetGroupId: number) => {
    if (!editingGroup || !childId || !targetGroupId) return;
    setTransferringChildId(childId);
    try {
      const updatedChild = await api.patch(`/api/children/${childId}/group`, { groupId: targetGroupId });
      const targetName = updatedChild?.group?.name || groups.find((g) => g.id === targetGroupId)?.name || '';
      toast.success(`Ученик переведён в класс ${targetName}`);
      const refreshedGroups: Group[] = (await api.get('/api/groups')) || [];
      setGroups(refreshedGroups);
      const refreshedEditing = refreshedGroups.find((g) => g.id === editingGroup.id);
      if (refreshedEditing) {
        setEditingGroup(refreshedEditing);
      }
      setIncomingChildId('');
    } catch (error: any) {
      toast.error('Не удалось перевести ученика', { description: error?.message });
    } finally {
      setTransferringChildId(null);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    const name = formSection ? `${formGrade}${formSection}` : `${formGrade} класс`;

    setIsSaving(true);
    try {
      const payload = {
        name,
        grade: formGrade,
        academicYear: formAcademicYear || null,
        teacherId: formTeacherId || null,
        capacity: formCapacity,
        description: formDescription || null,
      };

      if (editingGroup) {
        await api.put(`/api/groups/${editingGroup.id}`, payload);
        toast.success('Класс обновлён');
      } else {
        await api.post('/api/groups', payload);
        toast.success('Класс создан');
      }

      setIsModalOpen(false);
      await loadData();
    } catch (error: any) {
      toast.error('Ошибка сохранения', { description: error?.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirm) return;
    setIsDeleting(true);
    try {
      const url = deleteForce
        ? `/api/groups/${deleteConfirm.id}?force=true`
        : `/api/groups/${deleteConfirm.id}`;
      const res = await api.delete(url);
      const successMessage = res.data?.message || 'Класс успешно удалён';
      toast.success(successMessage);
      setDeleteConfirm(null);
      setDeleteForce(false);
      await loadData();
    } catch (error: any) {
      const serverError =
        error?.response?.data?.error?.message ||
        (typeof error?.response?.data?.error === 'string' ? error?.response?.data?.error : null) ||
        error?.response?.data?.message ||
        error?.message ||
        'Произошла ошибка при удалении класса';
      toast.error('Ошибка удаления', { description: serverError });
    } finally {
      setIsDeleting(false);
    }
  };

  const columns: Column<Group>[] = [
    { key: 'name', header: 'Класс' },
    {
      key: 'teacher',
      header: 'Классный руководитель',
      render: (row) =>
        row.teacher ? (
          <span className="inline-flex items-center gap-1.5">
            <UserCircle className="h-4 w-4 text-tertiary" />
            {row.teacher.lastName} {row.teacher.firstName}
          </span>
        ) : (
          <span className="text-text-tertiary">Не назначен</span>
        ),
    },
    {
      key: 'children',
      header: 'Ученики',
      render: (row) => (
        <button
          type="button"
          onClick={() => handleView(row)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-tint-blue text-macos-blue hover:bg-macos-blue hover:text-white transition-colors text-xs font-semibold cursor-pointer"
          title="Открыть состав класса и переводы"
        >
          <Users className="h-3.5 w-3.5" />
          <span>{row._count?.children || 0} / {row.capacity || 30}</span>
        </button>
      ),
    },
    {
      key: 'academicYear',
      header: 'Учебный год',
      render: (row) => row.academicYear || '—',
    },
    {
      key: 'capacity',
      header: 'Вместимость',
      render: (row) => row.capacity || '—',
    },
    {
      key: 'description',
      header: 'Описание',
      render: (row) => row.description || '—',
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleView(row)}
            aria-label={`Просмотр класса ${row.name}`}
          >
            <Eye className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleEdit(row)}
            aria-label={`Редактировать класс ${row.name}`}
          >
            <Edit className="h-4 w-4" />
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setDeleteConfirm(row)}
            aria-label={`Удалить класс ${row.name}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <PageStack>
      <PageHeader
        eyebrow="Учебная структура"
        title="Классы"
        icon={<Users className="h-5 w-5" />}
        meta={<span className="mezon-badge macos-badge-neutral">{filteredGroups.length} классов</span>}
        description="ERP и LMS используют один каталог классов. На этом экране удобно искать класс, видеть руководителя, количество учеников и быстро корректировать параметры."
        actions={
          <>
            <Link to="/lms/school/classes">
              <Button variant="outline">
                <BookOpen className="h-4 w-4" />
                Открыть в LMS
              </Button>
            </Link>
            <Button onClick={handleCreate}>
              <PlusCircle className="h-4 w-4" />
              Добавить класс
            </Button>
          </>
        }
      />

      <PageToolbar>
        <div className="mezon-toolbar-group">
          <div className="mezon-input-shell">
            <Search className="mezon-input-shell__icon h-4 w-4" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Поиск по названию, руководителю или описанию"
              className="min-w-[280px]"
            />
          </div>
          <select
            value={gradeFilter}
            onChange={(event) => setGradeFilter(event.target.value)}
            className={selectClassName}
          >
            <option value="ALL">Все классы</option>
            {gradeOptions.map((grade) => (
              <option key={grade} value={String(grade)}>
                {grade} класс
              </option>
            ))}
          </select>
        </div>
      </PageToolbar>

      <DataTable
        title="Реестр классов"
        description="Список помогает быстро находить класс, видеть состав и переходить к редактированию без просмотра карточек по отдельности."
        toolbar={
          <div className="mezon-kicker-list">
            <span className="mezon-data-table__toolbar-pill">Всего: {groups.length}</span>
            <span className="mezon-data-table__toolbar-pill">После фильтров: {filteredGroups.length}</span>
          </div>
        }
        columns={columns}
        data={paginatedGroups}
        page={page}
        pageSize={pageSize}
        total={filteredGroups.length}
        onPageChange={setPage}
        density="compact"
        wrapCells
        emptyState={
          loading ? (
            <LoadingCard message="Загружаем классы..." height={220} />
          ) : errorMessage ? (
            <ErrorState message={errorMessage} onRetry={loadData} className="py-10" />
          ) : (
            <EmptyListState
              title="Классы не найдены"
              description="Измените фильтры или создайте первый класс, чтобы он появился и в ERP, и в LMS."
              onAction={handleCreate}
              actionLabel="Добавить класс"
              className="py-10"
            />
          )
        }
      />

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={isViewMode ? 'Просмотр класса' : editingGroup ? 'Редактировать класс' : 'Новый класс'}
        eyebrow="Учебная структура"
        description="Соберите карточку класса так, чтобы администратору было легко проверить состав, вместимость и ответственного педагога."
        icon={<Users className="h-5 w-5" />}
        size="lg"
        meta={<span className="mezon-badge macos-badge-neutral">{formSection ? `${formGrade}${formSection}` : `${formGrade} класс`}</span>}
        footer={
          <ModalActions>
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)} disabled={isSaving}>
              {isViewMode ? 'Закрыть' : 'Отмена'}
            </Button>
            {!isViewMode && (
              <Button form={groupFormId} type="submit" disabled={isSaving}>
                {isSaving ? 'Сохранение...' : 'Сохранить'}
              </Button>
            )}
          </ModalActions>
        }
      >
        <form id={groupFormId} onSubmit={handleSubmit} className="mezon-modal-form">
          <ModalSection title="Идентификация класса" description="Сначала задайте номер и букву класса, чтобы сразу видеть итоговое название.">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mezon-form-label">Класс (номер)</label>
                <select value={formGrade} onChange={(event) => setFormGrade(Number(event.target.value))} className={selectClassName} disabled={isViewMode}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((grade) => (
                    <option key={grade} value={grade}>
                      {grade} класс
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mezon-form-label mezon-form-label--regular">Буква класса</label>
                <select value={formSection} onChange={(event) => setFormSection(event.target.value)} className={selectClassName} disabled={isViewMode}>
                  <option value="">Без буквы</option>
                  {['А', 'Б', 'В', 'Г', 'Д', 'Е', 'Ж', 'З'].map((section) => (
                    <option key={section} value={section}>
                      {section}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <ModalNotice title="Предпросмотр" tone="info">
              Итоговое название будет сохранено как <strong>{formSection ? `${formGrade}${formSection}` : `${formGrade} класс`}</strong>.
            </ModalNotice>
          </ModalSection>

          <ModalSection title="Организация класса" description="Добавьте параметры, которые чаще всего нужны завучу и классному руководителю.">
            <div>
              <label className="mezon-form-label mezon-form-label--regular">Учебный год</label>
              <Input
                value={formAcademicYear}
                onChange={(event) => setFormAcademicYear(event.target.value)}
                placeholder="2024-2025"
                disabled={isViewMode}
              />
            </div>

            <div>
              <label className="mezon-form-label">Классный руководитель</label>
              <select
                value={formTeacherId}
                onChange={(event) => setFormTeacherId(event.target.value ? Number(event.target.value) : '')}
                className={selectClassName}
                disabled={isViewMode}
              >
                <option value="">Не назначен</option>
                {teacherCandidates.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.lastName} {teacher.firstName} ({teacher.position})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mezon-form-label mezon-form-label--regular">Вместимость класса</label>
                <Input
                  type="number"
                  value={formCapacity}
                  onChange={(event) => setFormCapacity(Number(event.target.value))}
                  min={1}
                  max={50}
                  disabled={isViewMode}
                />
              </div>

              <div>
                <label className="mezon-form-label mezon-form-label--regular">Описание (опционально)</label>
                <Input
                  value={formDescription}
                  onChange={(event) => setFormDescription(event.target.value)}
                  placeholder="Профиль, особенности класса..."
                  disabled={isViewMode}
                />
              </div>
            </div>
          </ModalSection>

          {editingGroup && (
            <ModalSection
              title={`Состав класса и переводы (${editingGroup.children?.length || 0})`}
              description="Двусторонняя синхронизация с профилем: перевод ученика здесь мгновенно обновляет его профиль и LMS."
            >
              {/* Добавить / перевести ученика в этот класс */}
              {otherClassStudents.length > 0 && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-3 rounded-xl bg-tint-blue/50 border border-macos-blue/20 mb-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-macos-blue shrink-0">
                    <UserPlus className="h-4 w-4" />
                    <span>Зачислить из другого класса:</span>
                  </div>
                  <select
                    value={incomingChildId}
                    onChange={(e) => setIncomingChildId(e.target.value)}
                    disabled={transferringChildId !== null}
                    className={`${selectClassName} text-xs flex-1`}
                  >
                    <option value="">Выберите ученика...</option>
                    {otherClassStudents.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName} (сейчас в {st.fromGroupName})
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!incomingChildId || transferringChildId !== null}
                    onClick={() => handleTransferStudent(Number(incomingChildId), editingGroup.id)}
                    className="shrink-0 gap-1"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Перевести сюда
                  </Button>
                </div>
              )}

              {(editingGroup.children?.length || 0) > 5 && (
                <div className="mezon-input-shell mb-2">
                  <Search className="mezon-input-shell__icon h-3.5 w-3.5" />
                  <Input
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Фильтр по ФИО ученика в классе..."
                    className="h-8 text-xs"
                  />
                </div>
              )}

              {editingGroup.children && editingGroup.children.length > 0 ? (
                <div className="bg-background rounded-xl border border-separator/40 p-0 max-h-72 overflow-y-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-secondary bg-muted sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2 font-medium w-10">#</th>
                        <th className="px-3 py-2 font-medium">ФИО ученика</th>
                        <th className="px-3 py-2 font-medium hidden sm:table-cell">Дата рождения</th>
                        <th className="px-3 py-2 font-medium text-right">Класс (перевод)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-separator/30">
                      {editingGroup.children
                        .filter((c) => {
                          const q = studentSearch.trim().toLowerCase();
                          if (!q) return true;
                          return `${c.lastName} ${c.firstName} ${c.middleName || ''}`.toLowerCase().includes(q);
                        })
                        .map((child, index) => (
                          <tr key={child.id} className="hover:bg-muted/50">
                            <td className="px-3 py-2 text-secondary text-xs">{index + 1}</td>
                            <td className="px-3 py-2 font-medium text-xs">
                              <Link
                                to={`/children/${child.id}`}
                                className="inline-flex items-center gap-1 text-text-primary hover:text-macos-blue hover:underline"
                                title="Открыть полный профиль ученика"
                              >
                                <span>{child.lastName} {child.firstName} {child.middleName || ''}</span>
                                <ExternalLink className="h-3 w-3 opacity-60" />
                              </Link>
                            </td>
                            <td className="px-3 py-2 text-secondary text-xs hidden sm:table-cell">
                              {child.birthDate ? new Date(child.birthDate).toLocaleDateString('ru-RU') : '—'}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <select
                                aria-label={`Перевести ученика ${child.lastName}`}
                                value={editingGroup.id}
                                disabled={transferringChildId === child.id}
                                onChange={(e) => {
                                  const nextGroupId = Number(e.target.value);
                                  if (nextGroupId && nextGroupId !== editingGroup.id) {
                                    handleTransferStudent(child.id, nextGroupId);
                                  }
                                }}
                                className="rounded-lg border border-separator/50 bg-surface px-2 py-1 text-xs font-medium text-text-primary focus:outline-none focus:ring-1 focus:ring-macos-blue cursor-pointer"
                              >
                                {groups.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {g.id === editingGroup.id ? `${g.name} (текущий)` : `Перевести в ${g.name}`}
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-sm text-secondary p-4 border rounded-md bg-muted/50 text-center">
                  В этом классе пока нет учеников. Вы можете зачислить ученика из списка выше.
                </div>
              )}
            </ModalSection>
          )}
        </form>
      </Modal>

      <Modal
        isOpen={!!deleteConfirm}
        onClose={() => {
          setDeleteConfirm(null);
          setDeleteForce(false);
        }}
        title="Удаление класса"
        eyebrow="Опасное действие"
        description="Удаление класса очистит связанное расписание и безопасно перенесёт неактивных учеников в параллельный класс."
        icon={<AlertTriangle className="h-5 w-5" />}
        tone="danger"
        closeOnBackdrop={!isDeleting}
        closeOnEscape={!isDeleting}
        footer={
          <ModalActions>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteConfirm(null);
                setDeleteForce(false);
              }}
              disabled={isDeleting}
            >
              Отмена
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isDeleting}>
              {isDeleting ? 'Удаление...' : 'Удалить'}
            </Button>
          </ModalActions>
        }
      >
        {deleteConfirm ? (
          <>
            <ModalNotice title="Удаление класса" tone="danger">
              Класс будет удалён без возможности восстановления. Всё расписание этого класса будет очищено.
            </ModalNotice>

            <ModalSection title="Проверка перед удалением" description="Убедитесь, что удаляете нужный класс.">
              <div className="mezon-modal-facts">
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Класс</span>
                  <span className="mezon-modal-fact__value">{deleteConfirm.name}</span>
                </div>
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Учебный год</span>
                  <span className="mezon-modal-fact__value">{deleteConfirm.academicYear || 'Не указан'}</span>
                </div>
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Активных учеников</span>
                  <span className="mezon-modal-fact__value">{deleteConfirm._count?.children || 0}</span>
                </div>
              </div>

              {deleteConfirm._count?.children ? (
                <label className="flex items-center gap-2 mt-4 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2.5 rounded-lg border border-amber-200 dark:border-amber-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteForce}
                    onChange={(e) => setDeleteForce(e.target.checked)}
                    className="rounded border-gray-300 text-primary focus:ring-primary"
                  />
                  <span>
                    В классе числится {deleteConfirm._count.children} активных учеников. Перевести их в параллельный класс и принудительно удалить?
                  </span>
                </label>
              ) : null}
            </ModalSection>
          </>
        ) : null}
      </Modal>
    </PageStack>
  );
}
