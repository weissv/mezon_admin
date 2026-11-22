// src/pages/ChildDetailPage.tsx
// Полный профиль ученика — полностью синхронизирован с Быстрым досье и Редактированием
import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Edit,
  Archive,
  RotateCcw,
  CalendarX,
  Calendar,
  User,
  FolderOpen,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { Button } from '../components/ui/button';
import { Modal, ModalActions, ModalNotice } from '../components/Modal';
import { ErrorState } from '../components/ui/EmptyState';
import { LoadingCard } from '../components/ui/LoadingState';
import { PageStack } from '../components/ui/page';
import { ChildForm } from '../components/forms/ChildForm';
import { AbsencesView } from '../components/children/AbsencesView';
import { StudentDocumentsSection } from '../components/children/StudentDocumentsSection';
import {
  getAgeString,
  renderStudentStatusBadge,
  StudentQuickClassSwitcher,
  StudentOverviewCards,
} from '../components/children/StudentProfileShared';
import { useChild, useChildMutations } from '../hooks/useChildren';
import { useAuth } from '../hooks/useAuth';

type ProfileTab = 'overview' | 'documents' | 'absences';

export default function ChildDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const numId = id ? Number(id) : null;
  const { child, loading, error, refresh } = useChild(numId);
  const { archiveChild, unarchiveChild, deleteChild, saving } = useChildMutations();

  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const canManage = user?.role === 'ADMIN' || user?.role === 'DEPUTY';
  const isAdmin = user?.role === 'ADMIN';

  if (loading) {
    return <LoadingCard message="Загружаем полный профиль ученика..." height={260} />;
  }

  if (error || !child) {
    return (
      <ErrorState
        message="Ученик не найден"
        onRetry={() => navigate('/children')}
        className="py-10"
      />
    );
  }

  const fullName = [child.lastName, child.firstName, child.middleName].filter(Boolean).join(' ');
  const initials = `${(child.lastName || '')[0] || ''}${(child.firstName || '')[0] || ''}`.toUpperCase() || 'УЧ';

  const docsCount = child._count?.documents ?? child.documents?.length ?? 0;
  const absencesCount = child.temporaryAbsences?.length ?? child._count?.temporaryAbsences ?? 0;

  return (
    <PageStack className="max-w-5xl mx-auto space-y-5">
      {/* Top Breadcrumb Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate('/children')} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" />
          К списку учеников
        </Button>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setIsEditOpen(true)} className="gap-1.5">
              <Edit className="h-4 w-4" />
              Редактировать
            </Button>

            {child.status === 'ACTIVE' && (
              <Button
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={async () => {
                  await archiveChild(child.id);
                  refresh();
                }}
              >
                <Archive className="mr-1.5 h-4 w-4" /> В архив
              </Button>
            )}

            {child.status === 'ARCHIVED' && (
              <Button
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={async () => {
                  await unarchiveChild(child.id);
                  refresh();
                }}
              >
                <RotateCcw className="mr-1.5 h-4 w-4" /> Восстановить
              </Button>
            )}

            {isAdmin && (
              <Button
                variant="ghost"
                size="sm"
                className="text-text-danger hover:bg-tint-red"
                disabled={saving}
                onClick={() => setIsDeleteOpen(true)}
              >
                <Trash2 className="mr-1 h-4 w-4" /> Удалить
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Шапка карточки — тот же язык, что и у выезжающего досье */}
      <div className="mezon-drawer__hero mezon-profile-hero">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="mezon-drawer__avatar mezon-profile-hero__avatar">{initials}</div>
          <div className="min-w-0 flex-1">
            <h1 className="mezon-drawer__name mezon-profile-hero__name">{fullName}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-text-secondary">
              <StudentQuickClassSwitcher
                childId={child.id}
                currentGroupId={child.groupId || child.group?.id}
                currentGroupName={child.group?.name}
                canManage={canManage}
                onChanged={refresh}
              />
              {renderStudentStatusBadge(child.status)}
              <span className="inline-flex items-center gap-1.5 text-text-tertiary">
                <Calendar className="h-3.5 w-3.5" />
                {new Date(child.birthDate).toLocaleDateString('ru-RU')} · {getAgeString(child.birthDate)}
              </span>
              {child.gender && (
                <span className="text-text-tertiary">{child.gender === 'MALE' ? 'Мальчик' : 'Девочка'}</span>
              )}
            </div>
          </div>
        </div>

        <nav className="mezon-drawer__tabs" aria-label="Разделы карточки">
          {([
            { id: 'overview', label: 'Профиль и семья', icon: User, count: 0 },
            { id: 'documents', label: 'Документы', icon: FolderOpen, count: docsCount },
            { id: 'absences', label: 'Отсутствия', icon: CalendarX, count: absencesCount },
          ] as const).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`mezon-drawer__tab${activeTab === tab.id ? ' mezon-drawer__tab--active' : ''}`}
                aria-current={activeTab === tab.id ? 'page' : undefined}
              >
                <Icon />
                {tab.label}
                {tab.count > 0 && <span className="mezon-drawer__count">{tab.count}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <StudentOverviewCards child={child} columns={2} />
      )}

      {activeTab === 'documents' && (
        <StudentDocumentsSection
          childId={child.id}
          childName={fullName}
          initialDocuments={child.documents}
          onUpdated={refresh}
        />
      )}

      {activeTab === 'absences' && (
        <div className="rounded-2xl border border-separator/40 bg-surface-primary p-5 shadow-subtle">
          <AbsencesView childId={child.id} />
        </div>
      )}

      {/* Edit Modal */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title="Редактировать данные ученика"
        eyebrow="Профиль ученика"
        description="Изменения автоматически синхронизируются с быстрым досье, разделом Классы и реестром Документов."
        icon={<Edit className="h-5 w-5 text-macos-blue" />}
        size="xl"
      >
        <ChildForm
          initialData={child}
          onSuccess={() => {
            setIsEditOpen(false);
            refresh();
          }}
          onCancel={() => setIsEditOpen(false)}
        />
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        title="Удаление ученика"
        eyebrow="Опасное действие"
        icon={<AlertTriangle className="h-5 w-5 text-macos-red" />}
        size="sm"
      >
        <ModalNotice title="Безвозвратное удаление" tone="danger">
          Вы уверены, что хотите полностью удалить профиль ученика <strong>{fullName}</strong>? Для сохранения истории лучше использовать «В архив».
        </ModalNotice>
        <ModalActions>
          <Button variant="outline" onClick={() => setIsDeleteOpen(false)}>Отмена</Button>
          <Button
            variant="destructive"
            disabled={saving}
            onClick={async () => {
              await deleteChild(child.id);
              navigate('/children');
            }}
          >
            Удалить навсегда
          </Button>
        </ModalActions>
      </Modal>
    </PageStack>
  );
}
