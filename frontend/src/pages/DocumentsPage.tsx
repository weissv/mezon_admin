import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Download,
  Edit2,
  Eye,
  FileText,
  FolderOpen,
  GraduationCap,
  PlusCircle,
  Search,
  Trash2,
  UserRound,
} from 'lucide-react';
import clsx from 'clsx';
import { toast } from 'sonner';
import { Modal, ModalActions, ModalNotice, ModalSection } from '../components/Modal';
import { DataTable, Column } from '../components/DataTable/DataTable';
import { DocumentForm } from '../components/forms/DocumentForm';
import { DocumentTemplateForm } from '../components/forms/DocumentTemplateForm';
import { DocumentPreviewModal } from '../components/children/DocumentPreviewModal';
import {
  CATEGORY_METADATA,
  formatFileSize,
  isImageFile,
  isPdfFile,
  renderCategoryBadge,
  triggerDocumentDownload,
} from '../components/children/documentUtils';
import { EmptyListState, ErrorState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/input';
import { LoadingCard } from '../components/ui/LoadingState';
import { PageHeader, PageStack, PageToolbar } from '../components/ui/page';
import { Button } from '../components/ui/button';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import {
  Document,
  DocumentTemplate,
  StudentDocumentCategory,
  STUDENT_DOCUMENT_CATEGORY_LABELS,
} from '../types/document';

const TEMPLATE_CONTENT_PREVIEW_LENGTH = 80;

type ScopeFilter = 'ALL' | 'CHILDREN' | 'EMPLOYEES' | 'GENERAL';
type CategoryFilter = StudentDocumentCategory | 'ALL';

const SCOPE_TABS: { key: ScopeFilter; label: string }[] = [
  { key: 'ALL', label: 'Все документы' },
  { key: 'CHILDREN', label: 'Ученики (Дети)' },
  { key: 'EMPLOYEES', label: 'Сотрудники (Кадры)' },
  { key: 'GENERAL', label: 'Общие документы' },
];

const CATEGORY_FILTER_OPTIONS: CategoryFilter[] = [
  'ALL',
  'CONTRACT',
  'APPLICATION',
  'IDENTITY',
  'MEDICAL',
  'DIPLOMA',
  'QUESTIONNAIRE',
  'EXPLANATORY',
  'OTHER',
];

export default function DocumentsPage() {
  const [viewMode, setViewMode] = useState<'documents' | 'templates'>('documents');

  return (
    <PageStack>
      <PageHeader
        eyebrow="Единый документооборот"
        title="Документы"
        icon={<FileText className="h-5 w-5" />}
        meta={
          <span className="mezon-badge macos-badge-neutral">
            {viewMode === 'documents' ? 'Единый реестр (Дети · Сотрудники · ERP)' : 'Библиотека шаблонов'}
          </span>
        }
        description="Централизованный реестр всех документов школы, полностью синхронизированный с личными делами учеников и кадровыми карточками сотрудников."
      />

      <PageToolbar>
        <div className="mezon-toolbar-group">
          <Button
            variant={viewMode === 'documents' ? 'default' : 'outline'}
            onClick={() => setViewMode('documents')}
          >
            <FolderOpen className="h-4 w-4" />
            Реестр документов
          </Button>
          <Button
            variant={viewMode === 'templates' ? 'default' : 'outline'}
            onClick={() => setViewMode('templates')}
          >
            <FileText className="h-4 w-4" />
            Шаблоны
          </Button>
        </div>
      </PageToolbar>

      {viewMode === 'documents' ? <DocumentsCatalogView /> : <TemplatesView />}
    </PageStack>
  );
}

function DocumentsCatalogView() {
  const [scope, setScope] = useState<ScopeFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');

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
  } = useApi<Document>({
    url: '/api/documents',
    searchFields: ['name'],
  });

  useEffect(() => {
    const nextFilters: Record<string, any> = {};
    if (scope !== 'ALL') nextFilters.scope = scope;
    if (categoryFilter !== 'ALL') nextFilters.category = categoryFilter;
    setFilters(nextFilters);
    setPage(1);
  }, [scope, categoryFilter, setFilters, setPage]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDocument, setEditingDocument] = useState<Document | null>(null);
  const [previewDocument, setPreviewDocument] = useState<Document | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingDocument, setDeletingDocument] = useState<Document | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleCreateDocument = () => {
    setEditingDocument(null);
    setIsModalOpen(true);
  };

  const handleEditDocument = (document: Document) => {
    setEditingDocument(document);
    setIsModalOpen(true);
  };

  const openDeleteModal = (document: Document) => {
    setDeletingDocument(document);
    setDeleteModalOpen(true);
  };

  const handleDelete = async () => {
    if (!deletingDocument) return;
    setDeleting(true);
    try {
      await api.delete(`/api/documents/${deletingDocument.id}`);
      toast.success('Документ удален из реестра и связанных профилей');
      setDeleteModalOpen(false);
      setDeletingDocument(null);
      await fetchData();
    } catch (error: any) {
      toast.error('Ошибка удаления', { description: error?.message });
    } finally {
      setDeleting(false);
    }
  };

  const handleFormSuccess = async () => {
    setIsModalOpen(false);
    await fetchData();
    toast.success(editingDocument ? 'Документ обновлен и синхронизирован' : 'Документ создан и синхронизирован');
  };

  const documentsColumns: Column<Document>[] = [
    {
      key: 'name',
      header: 'Документ',
      render: (row) => {
        const cat = (row.category as StudentDocumentCategory) || 'OTHER';
        const meta = CATEGORY_METADATA[cat] || CATEGORY_METADATA.OTHER;
        const Icon = meta.icon;
        const isImg = isImageFile(row.fileUrl, row.fileType);
        const isPdf = isPdfFile(row.fileUrl, row.fileType);
        const fileSizeLabel = formatFileSize(row.fileSize);

        return (
          <div className="flex items-start gap-2.5 py-0.5 max-w-xs">
            <div className="w-8 h-8 rounded-xl bg-tint-blue/70 text-macos-blue flex items-center justify-center shrink-0 mt-0.5">
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => setPreviewDocument(row)}
                className="font-semibold text-[13px] text-text-primary hover:text-macos-blue hover:underline text-left line-clamp-1 cursor-pointer"
                title={row.name}
              >
                {row.name}
              </button>
              <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary mt-0.5">
                <span className="uppercase font-semibold px-1.5 py-0.2 rounded bg-surface-secondary border border-separator/30 text-[10px]">
                  {isPdf ? 'PDF' : isImg ? 'IMG' : 'FILE'}
                </span>
                {fileSizeLabel && <span>{fileSizeLabel}</span>}
                {row.description && (
                  <span className="truncate max-w-[160px]" title={row.description}>
                    • {row.description}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'category',
      header: 'Категория',
      render: (row) => renderCategoryBadge(row.category),
    },
    {
      key: 'owner',
      header: 'Привязка (Дети / Сотрудники)',
      render: (row) => (
        <div className="flex flex-col gap-1 text-xs">
          {row.child && (
            <Link
              to={`/children/${row.child.id}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-tint-blue/70 text-macos-blue hover:bg-macos-blue hover:text-white transition-colors w-fit font-medium"
              title="Открыть профиль ученика"
            >
              <GraduationCap className="h-3.5 w-3.5 shrink-0" />
              <span>
                {row.child.lastName} {row.child.firstName}
                {row.child.group?.name ? ` (${row.child.group.name})` : ''}
              </span>
            </Link>
          )}
          {row.employee && (
            <Link
              to={`/employees?viewId=${row.employee.id}&tab=documents`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-500/10 text-purple-700 dark:text-purple-300 hover:bg-purple-600 hover:text-white transition-colors w-fit font-medium"
              title="Открыть досье сотрудника"
            >
              <UserRound className="h-3.5 w-3.5 shrink-0" />
              <span>
                {row.employee.lastName} {row.employee.firstName}
                {row.employee.position ? ` · ${row.employee.position}` : ''}
              </span>
            </Link>
          )}
          {!row.child && !row.employee && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-surface-secondary text-text-tertiary text-[11px] w-fit">
              {row.template?.name ? `Шаблон: ${row.template.name}` : 'Общий документ'}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: 'Дата',
      render: (row) => (
        <span className="text-xs text-text-secondary">
          {new Date(row.issueDate || row.createdAt).toLocaleDateString('ru-RU')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 text-text-secondary hover:text-macos-blue"
            onClick={() => setPreviewDocument(row)}
            title="Предпросмотр"
          >
            <Eye className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 text-text-secondary hover:text-macos-blue"
            onClick={() => triggerDocumentDownload(row)}
            title="Скачать"
          >
            <Download className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 text-text-secondary hover:text-text-primary"
            onClick={() => handleEditDocument(row)}
            title="Редактировать"
          >
            <Edit2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 text-text-secondary hover:text-macos-red"
            onClick={() => openDeleteModal(row)}
            title="Удалить"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {/* Scope Segmented Switcher */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-surface-primary/80 backdrop-blur-md p-2 rounded-2xl border border-separator/40 shadow-subtle">
        <div className="flex items-center gap-1 p-1 bg-surface-secondary/80 rounded-xl border border-separator/30 text-xs font-medium overflow-x-auto">
          {SCOPE_TABS.map((tab) => {
            const active = scope === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setScope(tab.key)}
                className={clsx(
                  'px-3 py-1.5 rounded-lg transition-all whitespace-nowrap cursor-pointer',
                  active
                    ? 'bg-white dark:bg-surface text-macos-blue shadow-sm font-semibold'
                    : 'text-text-secondary hover:text-text-primary'
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-1 max-w-xl">
          <div className="mezon-input-shell flex-1">
            <Search className="mezon-input-shell__icon h-4 w-4" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Поиск по названию, описанию, ученику или сотруднику..."
            />
          </div>
          <Button onClick={handleCreateDocument} className="shrink-0">
            <PlusCircle className="h-4 w-4" />
            Добавить документ
          </Button>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 mezon-scrollbar">
        {CATEGORY_FILTER_OPTIONS.map((cat) => {
          const active = categoryFilter === cat;
          const label = cat === 'ALL' ? 'Все категории' : STUDENT_DOCUMENT_CATEGORY_LABELS[cat];
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={clsx(
                'px-3 py-1 rounded-xl text-[12px] font-medium border transition-all whitespace-nowrap cursor-pointer',
                active
                  ? 'bg-macos-blue text-white border-macos-blue shadow-sm'
                  : 'bg-surface-primary/80 text-text-secondary border-separator/40 hover:text-text-primary hover:border-macos-blue/40'
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      <DataTable
        title="Каталог документов"
        description="Любое добавление, изменение или удаление здесь мгновенно отражается в личном деле ученика и карточке сотрудника (и наоборот)."
        toolbar={<span className="mezon-data-table__toolbar-pill">Найдено документов: {total}</span>}
        columns={documentsColumns}
        data={data}
        page={page}
        pageSize={10}
        total={total}
        onPageChange={setPage}
        density="compact"
        emptyState={
          loading ? (
            <LoadingCard message="Загружаем документы..." height={220} />
          ) : error ? (
            <ErrorState message={error.message} onRetry={fetchData} className="py-10" />
          ) : (
            <EmptyListState
              title="Документы не найдены"
              description="Измените фильтры или создайте новый документ, чтобы он появился в реестре и связанном профиле."
              onAction={handleCreateDocument}
              actionLabel="Добавить документ"
              className="py-10"
            />
          )
        }
      />

      <DocumentPreviewModal
        isOpen={!!previewDocument}
        onClose={() => setPreviewDocument(null)}
        document={previewDocument}
      />

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingDocument ? 'Редактировать документ' : 'Новый документ'}
        eyebrow="Единый документооборот"
        description="Выберите категорию и привяжите документ к ученику или сотруднику — он сразу появится в соответствующем профиле."
        icon={<FileText className="h-5 w-5" />}
        size="xl"
        meta={
          editingDocument ? (
            <span className="mezon-badge macos-badge-neutral">Редактирование</span>
          ) : (
            <span className="mezon-badge">Новый файл</span>
          )
        }
      >
        <DocumentForm
          initialData={editingDocument}
          onSuccess={handleFormSuccess}
          onCancel={() => setIsModalOpen(false)}
        />
      </Modal>

      <Modal
        isOpen={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Удаление документа"
        eyebrow="Опасное действие"
        description="Документ будет удалён из единого реестра, а связанные ссылки в карточках учеников и сотрудников будут автоматически очищены."
        icon={<AlertTriangle className="h-5 w-5" />}
        tone="danger"
        closeOnBackdrop={!deleting}
        closeOnEscape={!deleting}
        footer={
          <ModalActions>
            <Button variant="outline" onClick={() => setDeleteModalOpen(false)} disabled={deleting}>
              Отмена
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? 'Удаление...' : 'Удалить'}
            </Button>
          </ModalActions>
        }
      >
        <ModalNotice title="Удаление необратимо" tone="danger">
          Если документ привязан к договору или приказу ученика/сотрудника, ссылка на скан будет аккуратно очищена.
        </ModalNotice>

        {deletingDocument ? (
          <ModalSection title="Проверка файла" description="Сверьте ключевые реквизиты перед удалением.">
            <div className="mezon-modal-facts">
              <div className="mezon-modal-fact">
                <span className="mezon-modal-fact__label">Название</span>
                <span className="mezon-modal-fact__value">{deletingDocument.name}</span>
              </div>
              {deletingDocument.employee ? (
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Сотрудник</span>
                  <span className="mezon-modal-fact__value">
                    {deletingDocument.employee.lastName} {deletingDocument.employee.firstName}
                  </span>
                </div>
              ) : null}
              {deletingDocument.child ? (
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Ученик</span>
                  <span className="mezon-modal-fact__value">
                    {deletingDocument.child.lastName} {deletingDocument.child.firstName}
                  </span>
                </div>
              ) : null}
            </div>
          </ModalSection>
        ) : null}
      </Modal>
    </div>
  );
}

function TemplatesView() {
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
  } = useApi<DocumentTemplate>({
    url: '/api/documents/templates',
    searchFields: ['name'],
  });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<DocumentTemplate | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingTemplate, setDeletingTemplate] = useState<DocumentTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleCreate = () => {
    setEditingTemplate(null);
    setIsModalOpen(true);
  };

  const handleEdit = (template: DocumentTemplate) => {
    setEditingTemplate(template);
    setIsModalOpen(true);
  };

  const openDeleteModal = (template: DocumentTemplate) => {
    setDeletingTemplate(template);
    setDeleteModalOpen(true);
  };

  const handleDelete = async () => {
    if (!deletingTemplate) return;
    setDeleting(true);
    try {
      await api.delete(`/api/documents/templates/${deletingTemplate.id}`);
      toast.success('Шаблон удален');
      setDeleteModalOpen(false);
      setDeletingTemplate(null);
      await fetchData();
    } catch (error: any) {
      toast.error('Ошибка удаления', { description: error?.message });
    } finally {
      setDeleting(false);
    }
  };

  const handleSuccess = async () => {
    setIsModalOpen(false);
    await fetchData();
    toast.success(editingTemplate ? 'Шаблон обновлен' : 'Шаблон создан');
  };

  const columns: Column<DocumentTemplate>[] = [
    { key: 'id', header: 'ID' },
    { key: 'name', header: 'Название' },
    {
      key: 'content',
      header: 'Содержимое (начало)',
      render: (row) => `${row.content.substring(0, TEMPLATE_CONTENT_PREVIEW_LENGTH)}...`,
    },
    {
      key: 'actions',
      header: 'Действия',
      render: (row) => (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => handleEdit(row)}>
            Редактировать
          </Button>
          <Button variant="destructive" size="sm" onClick={() => openDeleteModal(row)}>
            Удалить
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageToolbar>
        <div className="mezon-toolbar-group">
          <div className="mezon-input-shell">
            <Search className="mezon-input-shell__icon h-4 w-4" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Поиск по названию шаблона"
              className="min-w-[280px]"
            />
          </div>
        </div>
        <div className="mezon-toolbar-group">
          <Button onClick={handleCreate}>
            <PlusCircle className="h-4 w-4" />
            Создать шаблон
          </Button>
        </div>
      </PageToolbar>

      <DataTable
        title="Шаблоны документов"
        description="Типовые формы вынесены в отдельную вкладку, чтобы не смешиваться с рабочими файлами и при этом оставаться под рукой."
        toolbar={<span className="mezon-data-table__toolbar-pill">Всего шаблонов: {total}</span>}
        columns={columns}
        data={data}
        page={page}
        pageSize={10}
        total={total}
        onPageChange={setPage}
        density="compact"
        emptyState={
          loading ? (
            <LoadingCard message="Загружаем шаблоны..." height={220} />
          ) : error ? (
            <ErrorState message={error.message} onRetry={fetchData} className="py-10" />
          ) : (
            <EmptyListState
              title="Шаблоны не найдены"
              description="Создайте типовой шаблон, чтобы использовать его при подготовке приказов, договоров и справок."
              onAction={handleCreate}
              actionLabel="Создать шаблон"
              className="py-10"
            />
          )
        }
      />

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingTemplate ? 'Редактировать шаблон' : 'Новый шаблон'}
        eyebrow="Библиотека шаблонов"
        description="Поддерживайте аккуратный текст шаблона, чтобы сотрудники могли быстро выпускать однотипные документы."
        icon={<FileText className="h-5 w-5" />}
        size="xl"
        meta={
          editingTemplate ? (
            <span className="mezon-badge macos-badge-neutral">Редактирование</span>
          ) : (
            <span className="mezon-badge">Новый шаблон</span>
          )
        }
      >
        <DocumentTemplateForm
          initialData={editingTemplate}
          onSuccess={handleSuccess}
          onCancel={() => setIsModalOpen(false)}
        />
      </Modal>

      <Modal
        isOpen={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Удаление шаблона"
        eyebrow="Опасное действие"
        description="Удалённый шаблон исчезнет из списка выбора при создании новых документов."
        icon={<AlertTriangle className="h-5 w-5" />}
        tone="danger"
        closeOnBackdrop={!deleting}
        closeOnEscape={!deleting}
        footer={
          <ModalActions>
            <Button variant="outline" onClick={() => setDeleteModalOpen(false)} disabled={deleting}>
              Отмена
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? 'Удаление...' : 'Удалить'}
            </Button>
          </ModalActions>
        }
      >
        <ModalNotice title="Удаление необратимо" tone="danger">
          Проверьте название шаблона перед подтверждением: после удаления восстановить его текст из списка нельзя.
        </ModalNotice>

        {deletingTemplate ? (
          <ModalSection title="Проверка шаблона" description="Убедитесь, что выбран нужный шаблон.">
            <div className="mezon-modal-facts">
              <div className="mezon-modal-fact">
                <span className="mezon-modal-fact__label">Название</span>
                <span className="mezon-modal-fact__value">{deletingTemplate.name}</span>
              </div>
              <div className="mezon-modal-fact">
                <span className="mezon-modal-fact__label">Создан</span>
                <span className="mezon-modal-fact__value">
                  {new Date(deletingTemplate.createdAt).toLocaleDateString('ru-RU')}
                </span>
              </div>
            </div>
          </ModalSection>
        ) : null}
      </Modal>
    </div>
  );
}
