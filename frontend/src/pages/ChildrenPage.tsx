// src/pages/ChildrenPage.tsx
// Реестр учеников: фильтр по классам, статусу и поиску, досье в выезжающей панели
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import {
  PlusCircle,
  Search,
  Download,
  UploadCloud,
  Trash2,
  AlertCircle,
  Eye,
  Archive,
  RotateCcw,
  X,
  Users,
  Paperclip,
  GraduationCap,
  Lock,
  Phone,
  Edit,
} from 'lucide-react';
import { DataTable, Column } from '../components/DataTable/DataTable';
import { RowAction, RowActions } from '../components/ui/RowActions';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Modal, ModalActions, ModalNotice, ModalSection } from '../components/Modal';
import { ChildForm } from '../components/forms/ChildForm';
import { StudentProfileDrawer } from '../components/children/StudentProfileDrawer';
import { useChildren, useChildMutations, useGroups } from '../hooks/useChildren';
import { useAuth } from '../hooks/useAuth';
import { api } from '../lib/api';
import { toast } from 'sonner';
import { PageHeader, PageStack } from '../components/ui/page';
import { EmptyState } from '../components/ui/EmptyState';
import type { Child, ChildFilters, Gender } from '../types/child';

const selectClassName = 'mezon-field';

function getAgeCompact(birthDateStr?: string | null): string {
  if (!birthDateStr) return '';
  const birth = new Date(birthDateStr);
  if (isNaN(birth.getTime())) return '';
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) {
    years--;
  }
  if (years < 0) return '';

  const lastDigit = years % 10;
  const lastTwo = years % 100;
  let word = 'лет';
  if (lastTwo < 11 || lastTwo > 14) {
    if (lastDigit === 1) word = 'год';
    else if (lastDigit >= 2 && lastDigit <= 4) word = 'года';
  }
  return `${years} ${word}`;
}

const statusBadge = (s: string) => {
  const colors: Record<string, string> = {
    ACTIVE: 'macos-badge-success',
    LEFT: 'macos-badge-warning',
    ARCHIVED: 'macos-badge-neutral',
  };
  const labels: Record<string, string> = {
    ACTIVE: 'Активен',
    LEFT: 'Выбыл',
    ARCHIVED: 'Архив',
  };
  return (
    <span className={`mezon-badge ${colors[s] ?? 'macos-badge-neutral'}`}>
      {labels[s] ?? s}
    </span>
  );
};

export default function ChildrenPage() {
  const { user } = useAuth();
  const isTeacher = user?.role === 'TEACHER';
  const isDeputy = user?.role === 'DEPUTY';
  const teacherClassGroups = user?.employee?.classGroups || [];
  const isClassTeacher = teacherClassGroups.length > 0;
  const primaryClass = teacherClassGroups[0];
  const isDeputyWithClass = isDeputy && isClassTeacher;

  // Для завуча, назначенного классным руководителем: переключатель режима
  const [deputyTab, setDeputyTab] = useState<'ALL' | 'MY_CLASS'>('ALL');

  const {
    data,
    total,
    page,
    filters,
    loading,
    setPage,
    setFilters,
    refresh,
  } = useChildren({
    sortBy: 'lastName',
    pageSize: 12,
    ...(isTeacher && isClassTeacher && primaryClass?.id ? { initialPage: 1 } : {}),
  });

  const { archiveChild, unarchiveChild, deleteChild, changeChildGroup, saving } = useChildMutations();
  const { groups, refresh: refreshGroups } = useGroups();
  const navigate = useNavigate();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingChild, setEditingChild] = useState<Child | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<Child | null>(null);
  const [drawerChild, setDrawerChild] = useState<Child | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'overview' | 'documents' | 'absences'>('overview');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Автоматическая фиксация класса для учителя-классного руководителя
  useEffect(() => {
    if (isTeacher && isClassTeacher && primaryClass?.id) {
      setFilters((prev: ChildFilters) => ({ ...prev, groupId: primaryClass.id }));
    }
  }, [isTeacher, isClassTeacher, primaryClass?.id]);

  // --- Search handler ---
  const [searchInput, setSearchInput] = useState(filters.search ?? '');

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev: ChildFilters) => ({ ...prev, search: searchInput || undefined }));
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // --- Handlers ---
  const handleCreate = () => {
    setEditingChild(null);
    setIsModalOpen(true);
  };

  const handleEdit = (child: Child) => {
    setEditingChild(child);
    setIsModalOpen(true);
  };

  const handleOpenDrawer = (child: Child, tab: 'overview' | 'documents' | 'absences' = 'overview') => {
    setDrawerChild(child);
    setDrawerInitialTab(tab);
    setIsDrawerOpen(true);
  };

  const handleFormSuccess = () => {
    setIsModalOpen(false);
    refresh();
    refreshGroups();
  };

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const blob = await api.download('/api/integration/export/excel/children');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `children-export-${new Date().toISOString().split('T')[0]}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Шаблон с детьми выгружен');
    } catch (err: any) {
      toast.error('Не удалось скачать шаблон', { description: err?.message });
    } finally {
      setIsExporting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirm) return;
    setIsDeleting(true);
    try {
      await deleteChild(deleteConfirm.id);
      setDeleteConfirm(null);
      if (drawerChild?.id === deleteConfirm.id) {
        setIsDrawerOpen(false);
        setDrawerChild(null);
      }
      refresh();
    } catch {
      // toast handled in hook
    } finally {
      setIsDeleting(false);
    }
  };

  const handleArchive = async (child: Child) => {
    await archiveChild(child.id);
    refresh();
  };

  const handleUnarchive = async (child: Child) => {
    await unarchiveChild(child.id);
    refresh();
  };

  const hasActiveFilters = !!(
    filters.status ||
    (filters.groupId && !isTeacher && deputyTab !== 'MY_CLASS') ||
    filters.gender
  );

  const clearFilters = () => {
    if (isTeacher && isClassTeacher && primaryClass?.id) {
      setFilters({ groupId: primaryClass.id });
    } else if (isDeputyWithClass && deputyTab === 'MY_CLASS' && primaryClass?.id) {
      setFilters({ groupId: primaryClass.id });
    } else {
      setFilters({});
    }
    setSearchInput('');
  };

  // Экран блокировки для учителя-предметника (НЕ классного руководителя)
  if (isTeacher && !isClassTeacher) {
    return (
      <PageStack>
        <PageHeader title="Ученики" />
        <div className="mezon-card mx-auto w-full max-w-xl">
          <EmptyState
            icon={Lock}
            title="Раздел открыт классным руководителям"
            description="Личные дела и документы учеников видят только классные руководители — по своему классу. Расписание и журнал доступны вам как обычно."
          />
          <div className="-mt-4 flex justify-center gap-2 pb-10">
            <Button variant="outline" onClick={() => navigate('/schedule')}>
              Расписание
            </Button>
            <Button onClick={() => navigate('/dashboard')}>На главную</Button>
          </div>
        </div>
      </PageStack>
    );
  }

  // --- Columns Configuration ---
  const columns: Column<Child>[] = [
    {
      key: 'fullName',
      header: 'Ученик',
      render: (row) => {
        const initials = `${(row.lastName || '')[0] || ''}${(row.firstName || '')[0] || ''}`.toUpperCase();
        const age = getAgeCompact(row.birthDate);

        return (
          <div className="flex items-center gap-3 py-0.5">
            <div
              className="w-9 h-9 rounded-full bg-accent-tint flex items-center justify-center text-accent text-[12px] font-semibold flex-shrink-0"
            >
              {initials}
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-text-primary text-[13.5px] truncate">
                {row.lastName} {row.firstName} {row.middleName || ''}
              </div>
              <div className="text-[11.5px] text-text-tertiary flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
                {age && <span>{age}</span>}
                <span className="text-text-quaternary">{new Date(row.birthDate).toLocaleDateString('ru-RU')}</span>
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'group',
      header: 'Класс',
      width: '140px',
      render: (row) => (
        <div
          className="mezon-class-chip"
          data-prevent-row-click="true"
          onClick={(e) => e.stopPropagation()}
        >
          {!isTeacher && groups.length > 0 ? (
            <select
              aria-label={`Класс ученика ${row.lastName}`}
              title="Быстрый перевод в другой класс"
              value={row.group?.id || row.groupId || ''}
              disabled={saving}
              onChange={async (e) => {
                const nextGroupId = Number(e.target.value);
                if (!nextGroupId || nextGroupId === (row.group?.id || row.groupId)) return;
                await changeChildGroup(row.id, nextGroupId);
                await refresh();
                refreshGroups();
              }}
              className="mezon-class-chip__select"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          ) : (
            <span>{row.group.name}</span>
          )}
        </div>
      ),
    },
    {
      key: 'parents',
      header: 'Родитель',
      render: (row) => {
        if (row.parents?.length) {
          const mainParent = row.parents[0];
          return (
            <div className="text-[12.5px] py-0.5">
              <div className="font-medium text-text-primary truncate max-w-[220px]">
                {mainParent.fullName}
                <span className="text-[11px] text-text-tertiary font-normal ml-1.5">
                  ({mainParent.relation || 'Родитель'})
                </span>
              </div>
              {mainParent.phone && (
                <a
                  href={`tel:${mainParent.phone}`}
                  data-prevent-row-click="true"
                  className="inline-flex items-center gap-1 text-[11.5px] text-text-secondary tabular-nums hover:text-accent mt-0.5"
                  title="Позвонить родителю"
                >
                  <Phone className="h-3 w-3" />
                  <span>{mainParent.phone}</span>
                </a>
              )}
            </div>
          );
        }
        if (row.parentPhone) {
          return (
            <a
              href={`tel:${row.parentPhone}`}
              data-prevent-row-click="true"
              className="inline-flex items-center gap-1 text-[12px] text-text-secondary tabular-nums hover:text-accent"
            >
              <Phone className="h-3 w-3" />
              <span>{row.parentPhone}</span>
            </a>
          );
        }
        return <span className="text-text-tertiary text-xs">—</span>;
      },
    },
    {
      key: 'documents',
      header: 'Документы',
      width: '120px',
      render: (row) => {
        const count = row._count?.documents ?? (row.documents?.length || 0);
        const hasDocs = count > 0;
        return (
          <button
            type="button"
            data-prevent-row-click="true"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenDrawer(row, 'documents');
            }}
            className={clsx('mezon-link-chip', !hasDocs && 'mezon-link-chip--muted')}
            title="Открыть документы ученика"
          >
            <Paperclip className="h-3.5 w-3.5" />
            <span>{hasDocs ? `${count} док.` : 'Нет'}</span>
          </button>
        );
      },
    },
    {
      key: 'status',
      header: 'Статус',
      width: '110px',
      render: (row) => statusBadge(row.status),
    },
    {
      key: 'actions',
      header: '',
      width: '130px',
      render: (row) => (
        <RowActions>
          <RowAction
            label="Открыть досье"
            icon={<Eye className="h-4 w-4" />}
            onClick={(e) => { e.stopPropagation(); handleOpenDrawer(row); }}
          />
          {!isTeacher && (
            <RowAction
              label="Редактировать"
              icon={<Edit className="h-4 w-4" />}
              onClick={(e) => { e.stopPropagation(); handleEdit(row); }}
            />
          )}
          {!isTeacher && row.status === 'ACTIVE' && (
            <RowAction
              label="В архив"
              icon={<Archive className="h-4 w-4" />}
              disabled={saving}
              onClick={(e) => { e.stopPropagation(); handleArchive(row); }}
            />
          )}
          {!isTeacher && row.status === 'ARCHIVED' && (
            <RowAction
              label="Восстановить"
              tone="success"
              icon={<RotateCcw className="h-4 w-4" />}
              disabled={saving}
              onClick={(e) => { e.stopPropagation(); handleUnarchive(row); }}
            />
          )}
          {!isTeacher && (
            <RowAction
              label="Удалить"
              tone="danger"
              icon={<Trash2 className="h-4 w-4" />}
              onClick={(e) => { e.stopPropagation(); setDeleteConfirm(row); }}
            />
          )}
        </RowActions>
      ),
    },
  ];

  const isMyClassView = (isTeacher && isClassTeacher) || (isDeputyWithClass && deputyTab === 'MY_CLASS');

  const pageTitle = isMyClassView ? `Мой класс · ${primaryClass?.name ?? ''}` : 'Ученики';

  const pageDescription = isMyClassView
    ? 'Ученики вашего класса: документы, родители и отсутствия.'
    : 'Личные дела, документы и контакты семей.';

  const totalInGroups = groups.reduce((acc, g) => acc + (g._count?.children ?? 0), 0);

  const STATUS_TABS: { id: ChildFilters['status'] | undefined; label: string }[] = [
    { id: undefined, label: 'Все' },
    { id: 'ACTIVE', label: 'Учатся' },
    { id: 'LEFT', label: 'Выбыли' },
    { id: 'ARCHIVED', label: 'Архив' },
  ];

  const setGroupFilter = (groupId?: number) => {
    setFilters((prev: ChildFilters) => ({ ...prev, groupId }));
    setPage(1);
  };

  return (
    <PageStack>
      <PageHeader
        title={pageTitle}
        meta={<span className="mezon-badge macos-badge-neutral">{total} учащихся</span>}
        description={pageDescription}
        actions={
          !isTeacher ? (
            <>
              <Button variant="ghost" onClick={() => navigate('/integration#children')}>
                <UploadCloud className="h-4 w-4" />
                Импорт
              </Button>
              <Button variant="outline" onClick={handleExport} disabled={isExporting}>
                <Download className="h-4 w-4" />
                {isExporting ? 'Готовим…' : 'Excel'}
              </Button>
              <Button onClick={handleCreate}>
                <PlusCircle className="h-4 w-4" />
                Добавить ученика
              </Button>
            </>
          ) : undefined
        }
      />

      {/* Завуч-классный руководитель: переключение «вся школа / мой класс» */}
      {isDeputyWithClass && (
        <nav className="mezon-tabs" aria-label="Область просмотра">
          <button
            type="button"
            className={clsx('mezon-tab', deputyTab === 'ALL' && 'mezon-tab--active')}
            onClick={() => {
              setDeputyTab('ALL');
              setFilters((prev) => {
                const next = { ...prev };
                delete next.groupId;
                return next;
              });
              setPage(1);
            }}
          >
            <Users />
            Вся школа
          </button>
          <button
            type="button"
            className={clsx('mezon-tab', deputyTab === 'MY_CLASS' && 'mezon-tab--active')}
            onClick={() => {
              setDeputyTab('MY_CLASS');
              setFilters((prev) => ({ ...prev, groupId: primaryClass?.id }));
              setPage(1);
            }}
          >
            <GraduationCap />
            Мой класс · {primaryClass?.name}
          </button>
        </nav>
      )}

      {/* Классы — главный фильтр, поэтому вынесен отдельной лентой */}
      {!isTeacher && deputyTab !== 'MY_CLASS' && groups.length > 0 && (
        <div className="mezon-filter-chips" role="group" aria-label="Класс">
          <button
            type="button"
            className={clsx('mezon-filter-chip', !filters.groupId && 'mezon-filter-chip--active')}
            aria-pressed={!filters.groupId}
            onClick={() => setGroupFilter(undefined)}
          >
            Все классы
            <span className="mezon-filter-chip__count">{totalInGroups}</span>
          </button>
          {groups.map((g) => {
            const active = filters.groupId === g.id;
            const count = g._count?.children ?? g.children?.length ?? 0;
            return (
              <button
                key={g.id}
                type="button"
                className={clsx('mezon-filter-chip', active && 'mezon-filter-chip--active')}
                aria-pressed={active}
                onClick={() => setGroupFilter(active ? undefined : g.id)}
              >
                {g.name}
                <span className="mezon-filter-chip__count">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="mezon-tabs" aria-label="Статус">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.label}
              type="button"
              className={clsx('mezon-tab', filters.status === tab.id && 'mezon-tab--active')}
              onClick={() => {
                setFilters((prev: ChildFilters) => ({ ...prev, status: tab.id }));
                setPage(1);
              }}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          <div className="mezon-input-shell min-w-[220px] max-w-[340px] flex-1">
            <Search className="mezon-input-shell__icon h-4 w-4" />
            <Input
              placeholder="Ученик или родитель"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="pr-8"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 rounded-full p-1 text-text-tertiary hover:text-text-primary"
                aria-label="Очистить поиск"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Учителю с несколькими классами — компактный выбор класса */}
          {isTeacher && teacherClassGroups.length > 1 && (
            <select
              className={clsx(selectClassName, 'w-40')}
              value={filters.groupId ?? ''}
              onChange={(e) => setGroupFilter(e.target.value ? Number(e.target.value) : undefined)}
              aria-label="Класс"
            >
              <option value="">Все классы</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          )}

          <select
            className={clsx(selectClassName, 'w-36')}
            value={filters.gender ?? ''}
            onChange={(e) => {
              setFilters((prev: ChildFilters) => ({
                ...prev,
                gender: (e.target.value as Gender) || undefined,
              }));
              setPage(1);
            }}
            aria-label="Пол"
          >
            <option value="">Любой пол</option>
            <option value="MALE">Мальчики</option>
            <option value="FEMALE">Девочки</option>
          </select>

          {(hasActiveFilters || searchInput) && (
            <Button variant="ghost" onClick={clearFilters}>
              <X className="h-4 w-4" />
              Сбросить
            </Button>
          )}
        </div>
      </div>

      <DataTable
        columns={columns}
        data={data}
        page={page}
        pageSize={12}
        total={total}
        onPageChange={setPage}
        onRowClick={handleOpenDrawer}
        wrapCells={true}
        density="compact"
      />

      {/* Досье ученика */}
      <StudentProfileDrawer
        child={drawerChild}
        isOpen={isDrawerOpen}
        initialTab={drawerInitialTab}
        onClose={() => setIsDrawerOpen(false)}
        onEdit={handleEdit}
        onArchive={handleArchive}
        onUnarchive={handleUnarchive}
        canManage={!isTeacher}
        onUpdated={() => {
          refresh();
          refreshGroups();
        }}
      />

      {/* Create / Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingChild ? 'Редактировать анкету ученика' : 'Добавить нового ученика'}
        eyebrow="Контингент"
        description="Поля со звёздочкой обязательны. Остальное можно заполнить позже."
        icon={<Users className="h-5 w-5" />}
        size="xl"
        meta={
          editingChild ? (
            <span className="mezon-badge macos-badge-neutral">Редактирование</span>
          ) : (
            <span className="mezon-badge">Новый профиль</span>
          )
        }
      >
        <ChildForm
          initialData={editingChild}
          onSuccess={handleFormSuccess}
          onCancel={() => setIsModalOpen(false)}
        />
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title="Удаление профиля ученика"
        eyebrow="Опасное действие"
        description="Профиль ребёнка будет удалён вместе со связанными записями посещаемости и кружков."
        icon={<AlertCircle className="h-5 w-5" />}
        tone="danger"
        closeOnBackdrop={!isDeleting}
        closeOnEscape={!isDeleting}
        footer={
          <ModalActions>
            <Button variant="ghost" onClick={() => setDeleteConfirm(null)} disabled={isDeleting}>
              Отмена
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isDeleting}>
              {isDeleting ? 'Удаление...' : 'Удалить безвозвратно'}
            </Button>
          </ModalActions>
        }
      >
        {deleteConfirm ? (
          <>
            <ModalNotice title="Удаление затронет связанные данные" tone="danger">
              Будут удалены посещаемость, отсутствия и записи в кружки, связанные с этим профилем. Это действие нельзя отменить.
            </ModalNotice>

            <ModalSection title="Проверка профиля" description="Убедитесь, что выбран нужный ученик.">
              <div className="mezon-modal-facts">
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Ученик</span>
                  <span className="mezon-modal-fact__value">
                    {deleteConfirm.lastName} {deleteConfirm.firstName}
                  </span>
                </div>
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Класс</span>
                  <span className="mezon-modal-fact__value">
                    {deleteConfirm.group?.name || 'Не указан'}
                  </span>
                </div>
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Статус</span>
                  <span className="mezon-modal-fact__value">
                    {deleteConfirm.status === 'ACTIVE'
                      ? 'Активен'
                      : deleteConfirm.status === 'LEFT'
                      ? 'Выбыл'
                      : 'В архиве'}
                  </span>
                </div>
              </div>
            </ModalSection>
          </>
        ) : null}
      </Modal>
    </PageStack>
  );
}
