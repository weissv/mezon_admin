import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Archive,
  CalendarCheck,
  Eye,
  Pencil,
  Download,
  Edit,
  FileText,
  FolderOpen,
  Paperclip,
  PlusCircle,
  RotateCcw,
  ScrollText,
  Search,
  Trash2,
  UploadCloud,
  User,
  Users,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Modal, ModalActions, ModalNotice, ModalSection } from '../components/Modal';
import { DataTable, Column } from '../components/DataTable/DataTable';
import { EmptyListState, ErrorState } from '../components/ui/EmptyState';
import { EmployeeForm } from '../components/forms/EmployeeForm';
import { Input } from '../components/ui/input';
import { LoadingCard } from '../components/ui/LoadingState';
import { PageHeader, PageStack } from '../components/ui/page';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/Badge';
import { RowAction, RowActions } from '../components/ui/RowActions';
import { StudentDocumentsSection } from '../components/children/StudentDocumentsSection';
import { EmployeeOrdersSection } from '../components/orders/EmployeeOrdersSection';
import { openDocumentInNewTab } from '../components/children/documentUtils';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { Employee, EmployeeReminders } from '../types/employee';

const EMPLOYEE_CATEGORIES = [
  { id: 'ALL', label: 'Все' },
  { id: 'CONTRACT', label: 'Трудовой договор' },
  { id: 'GPH', label: 'ГПХ' },
  { id: 'ADMIN', label: 'Админ. персонал' },
  { id: 'TEACHER', label: 'Пед. состав' },
  { id: 'ARCHIVED', label: 'Архив' },
] as const;

export default function EmployeesPage() {
  const [category, setCategory] = useState<'ALL' | 'CONTRACT' | 'GPH' | 'ADMIN' | 'TEACHER' | 'ARCHIVED'>('ALL');
  const {
    data,
    total,
    page,
    setPage,
    fetchData,
    loading,
    error,
    search,
    setSearch,
    setFilters,
  } = useApi<Employee>({
    url: '/api/employees',
    searchFields: ['firstName', 'lastName', 'position'],
    filters: category !== 'ALL' ? { category } : {},
  });

  useEffect(() => {
    setFilters(category !== 'ALL' ? { category } : {});
    setPage(1);
  }, [category, setFilters, setPage]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [reminders, setReminders] = useState<EmployeeReminders | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<Employee | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewEmployee, setViewEmployee] = useState<Employee | null>(null);
  const [viewTab, setViewTab] = useState<'profile' | 'orders' | 'documents'>('profile');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const openEmployeeDossier = useCallback(async (emp: Employee | number, tab: 'profile' | 'orders' | 'documents' = 'profile') => {
    setViewTab(tab);
    if (typeof emp === 'number') {
      try {
        const full = await api.get(`/api/employees/${emp}`);
        setViewEmployee(full);
      } catch {
        toast.error('Не удалось загрузить карточку сотрудника');
      }
      return;
    }
    setViewEmployee(emp);
    try {
      const full = await api.get(`/api/employees/${emp.id}`);
      setViewEmployee(full);
    } catch {
      // keep initial row snapshot
    }
  }, []);

  useEffect(() => {
    const viewId = searchParams.get('viewId');
    if (viewId && /^\d+$/.test(viewId)) {
      const tab = searchParams.get('tab');
      const tabParam: 'profile' | 'orders' | 'documents' =
        tab === 'documents' ? 'documents' : tab === 'orders' ? 'orders' : 'profile';
      openEmployeeDossier(Number(viewId), tabParam);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, openEmployeeDossier]);

  const downloadPdf = async () => {
    if (!viewEmployee) return;
    const cardElement = document.getElementById('employee-card');
    if (!cardElement) return;

    try {
      setIsGeneratingPdf(true);
      const html2canvas = (await import('html2canvas')).default;
      const { jsPDF } = await import('jspdf');

      const canvas = await html2canvas(cardElement, { scale: 2 });
      const imgData = canvas.toDataURL('image/png');
      
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
      
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`employee-card-${viewEmployee.id}.pdf`);
      toast.success('Карточка скачана');
    } catch (err) {
      console.error(err);
      toast.error('Ошибка при создании PDF');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  useEffect(() => {
    loadReminders();
  }, []);

  const loadReminders = async () => {
    try {
      const data = await api.get('/api/employees/reminders');
      setReminders(data);
    } catch (error) {
      console.error('Failed to load employee reminders', error);
      setReminders(null);
    }
  };

  const handleCreate = () => {
    setEditingEmployee(null);
    setIsModalOpen(true);
  };

  const handleEdit = (employee: Employee) => {
    setEditingEmployee(employee);
    setIsModalOpen(true);
  };

  const handleFormSuccess = async () => {
    setIsModalOpen(false);
    await fetchData();
    await loadReminders();
    toast.success(editingEmployee ? 'Данные сотрудника обновлены' : 'Сотрудник успешно добавлен');
  };

  const handleDelete = async () => {
    if (!deleteConfirm) return;
    setIsDeleting(true);
    try {
      await api.delete(`/api/employees/${deleteConfirm.id}`);
      toast.success('Сотрудник удалён');
      setDeleteConfirm(null);
      await fetchData();
      await loadReminders();
    } catch (error: any) {
      toast.error('Ошибка удаления', { description: error?.message });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleArchive = async (employee: Employee) => {
    try {
      await api.put(`/api/employees/${employee.id}/archive`);
      toast.success('Сотрудник переведен в архив');
      await fetchData();
    } catch (error: any) {
      toast.error('Ошибка архивации', { description: error?.message });
    }
  };

  const handleUnarchive = async (employee: Employee) => {
    try {
      await api.put(`/api/employees/${employee.id}/unarchive`);
      toast.success('Сотрудник возвращён из архива');
      await fetchData();
    } catch (error: any) {
      toast.error('Ошибка восстановления', { description: error?.message });
    }
  };

  const handleEmployeesExport = async () => {
    setIsExporting(true);
    try {
      const blob = await api.download('/api/integration/export/excel/employees');
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `employees-export-${new Date().toISOString().split('T')[0]}.xlsx`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success('Шаблон с сотрудниками выгружен');
    } catch (error: any) {
      toast.error('Не удалось скачать шаблон', { description: error?.message });
    } finally {
      setIsExporting(false);
    }
  };

  const columns: Column<Employee>[] = [
    {
      key: 'lastName',
      header: 'Сотрудник',
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-tint text-[12px] font-semibold text-accent">
            {(row.lastName?.[0] ?? '') + (row.firstName?.[0] ?? '')}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-text-primary">
              {[row.lastName, row.firstName, row.middleName].filter(Boolean).join(' ')}
            </p>
            <p className="truncate text-[12px] text-text-tertiary">
              {row.birthDate ? `${new Date(row.birthDate).toLocaleDateString('ru-RU')}` : 'Дата рождения не указана'}
            </p>
          </div>
        </div>
      ),
    },
    { key: 'position', header: 'Должность' },
    { key: 'rate', header: 'Ставка', align: 'right' },
    {
      key: 'experience',
      header: 'Стаж',
      render: (row) => {
        if (!row.hireDate) return '—';
        const hireDate = new Date(row.hireDate);
        const now = new Date();
        let years = now.getFullYear() - hireDate.getFullYear();
        let months = now.getMonth() - hireDate.getMonth();
        let days = now.getDate() - hireDate.getDate();

        if (days < 0) months -= 1;
        if (months < 0) {
          years -= 1;
          months += 12;
        }

        if (years <= 0 && months <= 0) return 'Меньше месяца';

        let res = '';
        if (years > 0) res += `${years} г. `;
        if (months > 0) res += `${months} мес.`;
        return res.trim();
      }
    },
    {
      key: 'user',
      header: 'Аккаунт',
      render: (row) =>
        row.user ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-tint-green text-[var(--text-success)] border border-macos-green/20">
            <span className="w-1.5 h-1.5 rounded-full bg-macos-green shadow-[0_0_0_2px_rgba(30,138,90,0.2)]" />
            {row.user.email}
          </span>
        ) : (
          <span className="text-[12px] text-text-tertiary">Нет аккаунта</span>
        ),
    },
    {
      key: 'orders',
      header: 'Приказы',
      render: (row) => {
        const orderCount = row._count?.orders ?? row.orders?.length ?? 0;
        return (
          <button
            type="button"
            onClick={() => openEmployeeDossier(row, 'orders')}
            data-prevent-row-click="true"
            className={`mezon-link-chip${orderCount > 0 ? '' : ' mezon-link-chip--muted'}`}
            title="Открыть приказы сотрудника"
          >
            <ScrollText className="h-3.5 w-3.5" />
            <span>{orderCount > 0 ? `${orderCount} прик.` : 'Нет'}</span>
          </button>
        );
      },
    },
    {
      key: 'documents',
      header: 'Документы',
      render: (row) => {
        const count = row._count?.documents ?? (row.documents?.length || 0);
        return (
          <button
            type="button"
            onClick={() => openEmployeeDossier(row, 'documents')}
            data-prevent-row-click="true"
            className={`mezon-link-chip${count > 0 ? '' : ' mezon-link-chip--muted'}`}
            title="Открыть документы сотрудника"
          >
            <Paperclip className="h-3.5 w-3.5" />
            <span>{count > 0 ? `${count} док.` : 'Нет'}</span>
          </button>
        );
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <RowActions>
          <RowAction label="Открыть досье" icon={<Eye />} onClick={() => openEmployeeDossier(row, 'profile')} />
          <RowAction label="Редактировать" icon={<Pencil />} onClick={() => handleEdit(row)} />
          {row.status === 'ARCHIVED' ? (
            <RowAction label="Восстановить из архива" tone="success" icon={<RotateCcw />} onClick={() => handleUnarchive(row)} />
          ) : (
            <RowAction label="Перенести в архив" icon={<Archive />} onClick={() => handleArchive(row)} />
          )}
          <RowAction
            label={`Удалить сотрудника ${row.lastName} ${row.firstName}`}
            tone="danger"
            icon={<Trash2 />}
            onClick={() => setDeleteConfirm(row)}
          />
        </RowActions>
      ),
    },
  ];

  const hasReminders = Boolean(
    reminders && (reminders.medicalCheckups.length > 0 || reminders.attestations.length > 0),
  );

  return (
    <PageStack>
      <PageHeader
        eyebrow="Кадры"
        title="Сотрудники"
        icon={<Users className="h-5 w-5" />}
        meta={<span className="mezon-badge macos-badge-neutral">{total} записей</span>}
        description="Сотрудники, должности, договоры и привязанные учётные записи."
        actions={
          <>
            <Button variant="ghost" onClick={() => navigate('/attendance?tab=employees')}>
              <CalendarCheck className="h-4 w-4" />
              Посещаемость
            </Button>
            <Button variant="ghost" onClick={handleEmployeesExport} disabled={isExporting}>
              <Download className="h-4 w-4" />
              {isExporting ? 'Готовим…' : 'Шаблон Excel'}
            </Button>
            <Button variant="outline" onClick={() => navigate('/integration#employees')}>
              <UploadCloud className="h-4 w-4" />
              Импорт
            </Button>
            <Button onClick={handleCreate}>
              <PlusCircle className="h-4 w-4" />
              Добавить сотрудника
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="mezon-tabs" aria-label="Категории сотрудников">
          {EMPLOYEE_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`mezon-tab${category === item.id ? ' mezon-tab--active' : ''}`}
              onClick={() => { setCategory(item.id); setPage(1); }}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="mezon-input-shell max-w-[360px]">
          <Search className="mezon-input-shell__icon h-4 w-4" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Поиск: фамилия, имя, должность"
          />
        </div>
      </div>

      {hasReminders ? (
        <div className="mezon-notice" role="status">
          <AlertCircle className="mezon-notice__icon h-[18px] w-[18px]" />
          <div className="min-w-0">
            <p className="mezon-notice__title">Сроки по кадровым документам</p>
            <div className="mezon-notice__items">
              {reminders?.medicalCheckups.map((employee) => (
                <span key={`med-${employee.id}`} className="mezon-notice__item">
                  Медосмотр · <strong>{employee.lastName} {employee.firstName}</strong> · через {employee.daysUntil} дн.
                </span>
              ))}
              {reminders?.attestations.map((employee) => (
                <span key={`att-${employee.id}`} className="mezon-notice__item">
                  Аттестация · <strong>{employee.lastName} {employee.firstName}</strong> · через {employee.daysUntil} дн.
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <DataTable
        onRowClick={(row) => openEmployeeDossier(row, 'profile')}
        columns={columns}
        data={data}
        page={page}
        pageSize={10}
        total={total}
        onPageChange={setPage}
        density="compact"
        emptyState={
          loading ? (
            <LoadingCard message="Загружаем штат..." height={220} />
          ) : error ? (
            <ErrorState message={error.message} onRetry={fetchData} className="py-10" />
          ) : (
            <EmptyListState
              title="Сотрудники не найдены"
              description="Измените запрос поиска или создайте первую карточку сотрудника."
              onAction={handleCreate}
              actionLabel="Добавить сотрудника"
              className="py-10"
            />
          )
        }
      />

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingEmployee ? 'Редактировать сотрудника' : 'Новый сотрудник'}
        eyebrow="Карточка сотрудника"
        description="Поля со звёздочкой обязательны."
        icon={<Users className="h-5 w-5" />}
        size="xl"
        meta={
          editingEmployee ? (
            <span className="mezon-badge macos-badge-neutral">Редактирование</span>
          ) : (
            <span className="mezon-badge">Новая запись</span>
          )
        }
      >
        <EmployeeForm
          initialData={editingEmployee}
          onSuccess={handleFormSuccess}
          onCancel={() => setIsModalOpen(false)}
        />
      </Modal>

      <Modal
        isOpen={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        title="Удаление сотрудника"
        eyebrow="Опасное действие"
        description="Карточка сотрудника будет удалена без возможности восстановления. Перед подтверждением проверьте привязанный аккаунт и должность."
        icon={<AlertCircle className="h-5 w-5" />}
        tone="danger"
        closeOnBackdrop={!isDeleting}
        closeOnEscape={!isDeleting}
        footer={
          <ModalActions>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)} disabled={isDeleting}>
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
            <ModalNotice title="Удаление необратимо" tone="danger">
              Если сотрудник связан с учётной записью, она тоже будет удалена. Проверьте запись перед подтверждением.
            </ModalNotice>

            <ModalSection title="Проверка карточки" description="Сверьте основные реквизиты, чтобы не удалить не того сотрудника.">
              <div className="mezon-modal-facts">
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Сотрудник</span>
                  <span className="mezon-modal-fact__value">
                    {deleteConfirm.lastName} {deleteConfirm.firstName}
                  </span>
                </div>
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Должность</span>
                  <span className="mezon-modal-fact__value">{deleteConfirm.position}</span>
                </div>
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Аккаунт</span>
                  <span className="mezon-modal-fact__value">{deleteConfirm.user?.email ?? 'Не привязан'}</span>
                </div>
              </div>
            </ModalSection>
          </>
        ) : null}
      </Modal>

      <Modal
        isOpen={!!viewEmployee}
        onClose={() => setViewEmployee(null)}
        title={
          viewEmployee
            ? `${viewEmployee.lastName} ${viewEmployee.firstName} ${viewEmployee.middleName || ''}`.trim()
            : 'Просмотр сотрудника'
        }
        eyebrow="Кадровое досье"
        description={viewEmployee ? `${viewEmployee.position} • Ставка ${viewEmployee.rate}` : 'Подробная информация о сотруднике.'}
        icon={<Users className="h-5 w-5" />}
        size="xl"
        footer={
          <ModalActions>
            <Button variant="outline" onClick={() => setViewEmployee(null)}>
              Закрыть
            </Button>
            {viewEmployee && (
              <Button
                variant="outline"
                onClick={() => {
                  const emp = viewEmployee;
                  setViewEmployee(null);
                  handleEdit(emp);
                }}
              >
                <Edit className="mr-1 h-3.5 w-3.5" />
                Редактировать
              </Button>
            )}
            {viewEmployee?.status === 'ARCHIVED' && (
              <Button
                variant="outline"
                className="text-macos-green border-macos-green/40 hover:bg-macos-green hover:text-white"
                onClick={async () => {
                  const emp = viewEmployee;
                  setViewEmployee(null);
                  await handleUnarchive(emp);
                }}
              >
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
                Восстановить из архива
              </Button>
            )}
            <Button onClick={downloadPdf} disabled={isGeneratingPdf}>
              {isGeneratingPdf ? 'Сборка PDF...' : 'Скачать PDF'}
            </Button>
          </ModalActions>
        }
      >
        {viewEmployee ? (
          <div className="space-y-4">
            {/* Segmented Tab Switcher */}
            <div className="flex items-center gap-1.5 p-1 bg-surface-secondary/80 rounded-xl border border-separator/30 text-xs font-medium max-w-xl">
              <button
                type="button"
                onClick={() => setViewTab('profile')}
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  viewTab === 'profile'
                    ? 'bg-surface text-text-primary shadow-sm font-semibold'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                <span>Профиль и договоры</span>
              </button>
              <button
                type="button"
                onClick={() => setViewTab('orders')}
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  viewTab === 'orders'
                    ? 'bg-surface text-accent shadow-sm font-semibold'
                    : 'text-text-secondary hover:text-accent'
                }`}
              >
                <ScrollText className="h-3.5 w-3.5" />
                <span>Приказы</span>
                <span className="px-1.5 py-0.2 rounded-full bg-accent-tint text-accent text-[11px] font-bold">
                  {viewEmployee._count?.orders ?? viewEmployee.orders?.length ?? 0}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setViewTab('documents')}
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  viewTab === 'documents'
                    ? 'bg-surface text-macos-blue shadow-sm font-semibold'
                    : 'text-text-secondary hover:text-macos-blue'
                }`}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Документы</span>
                <span className="px-1.5 py-0.2 rounded-full bg-tint-blue text-macos-blue text-[11px] font-bold">
                  {viewEmployee._count?.documents ?? viewEmployee.documents?.length ?? 0}
                </span>
              </button>
            </div>

            {viewTab === 'profile' ? (
              <div id="employee-card" className="space-y-4">
                <div className="p-5 bg-surface-primary rounded-2xl border border-separator/40 shadow-subtle">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                    <div>
                      <p className="text-xs text-text-tertiary">Должность</p>
                      <p className="font-semibold text-text-primary">{viewEmployee.position}</p>
                    </div>
                    <div>
                      <p className="text-xs text-text-tertiary">Ставка</p>
                      <p className="font-semibold text-text-primary">{viewEmployee.rate}</p>
                    </div>
                    <div>
                      <p className="text-xs text-text-tertiary">Дата рождения</p>
                      <p className="font-medium text-text-primary">
                        {viewEmployee.birthDate ? new Date(viewEmployee.birthDate).toLocaleDateString('ru-RU') : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-text-tertiary">Дата приёма</p>
                      <p className="font-medium text-text-primary">
                        {viewEmployee.hireDate ? new Date(viewEmployee.hireDate).toLocaleDateString('ru-RU') : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-text-tertiary">Окончание договора</p>
                      <p className="font-medium text-text-primary">
                        {viewEmployee.contractEndDate ? new Date(viewEmployee.contractEndDate).toLocaleDateString('ru-RU') : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-text-tertiary">Медосмотр / Аттестация</p>
                      <p className="font-medium text-text-primary text-xs">
                        Мед: {viewEmployee.medicalCheckupDate ? new Date(viewEmployee.medicalCheckupDate).toLocaleDateString('ru-RU') : '—'}
                        {' · '}
                        Атт: {viewEmployee.attestationDate ? new Date(viewEmployee.attestationDate).toLocaleDateString('ru-RU') : '—'}
                      </p>
                    </div>
                    {viewEmployee.user && (
                      <div className="sm:col-span-2">
                        <p className="text-xs text-text-tertiary">Email (Система ERP)</p>
                        <p className="font-medium text-macos-green">{viewEmployee.user.email}</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Приказы и сканы */}
                {(viewEmployee.hireOrderNumber || viewEmployee.hireOrderFileUrl || viewEmployee.fireOrderNumber || viewEmployee.fireOrderFileUrl) && (
                  <div className="p-4 bg-surface-primary rounded-2xl border border-separator/40 shadow-subtle space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 font-semibold text-sm text-text-primary mb-2">
                      <span className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-macos-blue" />
                        Кадровые приказы
                      </span>
                      <button
                        type="button"
                        onClick={() => setViewTab('orders')}
                        className="text-xs font-medium text-accent hover:underline cursor-pointer"
                      >
                        Все приказы →
                      </button>
                    </div>
                    {(viewEmployee.hireOrderNumber || viewEmployee.hireOrderFileUrl) && (
                      <div className="flex items-center justify-between py-1 border-b border-separator/20">
                        <span className="text-text-tertiary">Приказ о приёме:</span>
                        <span className="flex items-center gap-2 font-medium text-text-primary">
                          {viewEmployee.hireOrderNumber ? `№${viewEmployee.hireOrderNumber}` : 'Скан прикреплён'}
                          {viewEmployee.hireOrderDate ? ` от ${new Date(viewEmployee.hireOrderDate).toLocaleDateString('ru-RU')}` : ''}
                          {viewEmployee.hireOrderFileUrl && (
                            <button
                              type="button"
                              onClick={() => openDocumentInNewTab(viewEmployee.hireOrderFileUrl)}
                              className="text-macos-blue hover:underline font-medium cursor-pointer"
                            >
                              Открыть скан
                            </button>
                          )}
                        </span>
                      </div>
                    )}
                    {(viewEmployee.fireOrderNumber || viewEmployee.fireOrderFileUrl) && (
                      <div className="flex items-center justify-between py-1 border-b border-separator/20 text-rose-600">
                        <span>Приказ об увольнении:</span>
                        <span className="flex items-center gap-2 font-medium">
                          {viewEmployee.fireOrderNumber ? `№${viewEmployee.fireOrderNumber}` : 'Скан прикреплён'}
                          {viewEmployee.fireOrderDate ? ` от ${new Date(viewEmployee.fireOrderDate).toLocaleDateString('ru-RU')}` : ''}
                          {viewEmployee.fireOrderFileUrl && (
                            <button
                              type="button"
                              onClick={() => openDocumentInNewTab(viewEmployee.fireOrderFileUrl)}
                              className="text-macos-blue hover:underline font-medium cursor-pointer"
                            >
                              Открыть скан
                            </button>
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Трудовые договоры */}
                <div className="p-4 bg-surface-primary rounded-2xl border border-separator/40 shadow-subtle">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-semibold text-sm text-text-primary">Трудовые договоры</span>
                    {viewEmployee.contracts?.length ? (
                      <Badge variant="neutral">{viewEmployee.contracts.length}</Badge>
                    ) : null}
                  </div>
                  {viewEmployee.contracts && viewEmployee.contracts.length > 0 ? (
                    <div className="space-y-2">
                      {viewEmployee.contracts.map((c) => (
                        <div key={c.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-secondary/50 border border-separator/25 text-xs">
                          <div>
                            <span className="font-semibold text-text-primary">
                              {c.type === 'MAIN' ? 'Основной (ТД)' : c.type === 'PART_TIME' ? 'Совместительство' : 'ГПХ'} №{c.number}
                            </span>
                            <span className="text-text-tertiary ml-2">
                              от {new Date(c.date).toLocaleDateString('ru-RU')}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {c.documentUrl && (
                              <button
                                type="button"
                                onClick={() => openDocumentInNewTab(c.documentUrl)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-tint-blue text-macos-blue hover:bg-macos-blue hover:text-white transition-colors font-medium cursor-pointer"
                              >
                                <Paperclip className="h-3 w-3" />
                                Открыть скан
                              </button>
                            )}
                            <Badge variant={c.isActive ? 'success' : 'neutral'} dot>
                              {c.isActive ? 'Действует' : 'Закрыт'}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-text-tertiary">Договоры не добавлены.</p>
                  )}
                </div>
              </div>
            ) : viewTab === 'orders' ? (
              <EmployeeOrdersSection
                employee={{
                  id: viewEmployee.id,
                  firstName: viewEmployee.firstName,
                  lastName: viewEmployee.lastName,
                  middleName: viewEmployee.middleName,
                  position: viewEmployee.position,
                  rate: viewEmployee.rate,
                  hireDate: viewEmployee.hireDate,
                }}
                initialOrders={viewEmployee.orders}
                onUpdated={() => {
                  openEmployeeDossier(viewEmployee, 'orders');
                  fetchData();
                }}
              />
            ) : (
              <StudentDocumentsSection
                childId={viewEmployee.id}
                childName={`${viewEmployee.lastName} ${viewEmployee.firstName}`.trim()}
                entityType="employee"
                initialDocuments={viewEmployee.documents}
                onUpdated={() => {
                  openEmployeeDossier(viewEmployee, 'documents');
                  fetchData();
                }}
              />
            )}
          </div>
        ) : null}
      </Modal>
    </PageStack>
  );
}
