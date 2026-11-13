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
  const avatarGradient =
    child.gender === 'FEMALE'
      ? 'from-rose-500 via-pink-500 to-amber-400'
      : 'from-blue-600 via-indigo-600 to-cyan-400';

  const docsCount = child._count?.documents ?? child.documents?.length ?? 0;
  const absencesCount = child.temporaryAbsences?.length ?? child._count?.temporaryAbsences ?? 0;

  return (
    <PageStack className="max-w-5xl mx-auto space-y-5">
      {/* Top Breadcrumb Navigation */}
      <div className="flex items-center justify-between gap-3">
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
                className="text-macos-green border-macos-green/40 hover:bg-macos-green hover:text-white"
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
                className="text-macos-red hover:bg-macos-red/10"
                disabled={saving}
                onClick={() => setIsDeleteOpen(true)}
              >
                <Trash2 className="mr-1 h-4 w-4" /> Удалить
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Hero Header Card (единый стиль с Quick View) */}
      <div className="rounded-3xl border border-separator/40 bg-surface/90 backdrop-blur-xl p-6 shadow-subtle">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div
            className={`w-20 h-20 rounded-2xl bg-gradient-to-tr ${avatarGradient} flex items-center justify-center text-white text-2xl font-bold tracking-tight shadow-md flex-shrink-0`}
          >
            {initials}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight text-text-primary">
                {fullName}
              </h1>
              {renderStudentStatusBadge(child.status)}
            </div>

            <div className="flex items-center gap-3 mt-2.5 text-xs text-text-secondary flex-wrap">
              <StudentQuickClassSwitcher
                childId={child.id}
                currentGroupId={child.groupId || child.group?.id}
                currentGroupName={child.group?.name}
                canManage={canManage}
                onChanged={refresh}
              />

              <span className="inline-flex items-center gap-1.5 text-text-tertiary">
                <Calendar className="h-3.5 w-3.5" />
                {new Date(child.birthDate).toLocaleDateString('ru-RU')} ({getAgeString(child.birthDate)})
              </span>

              <span className="text-text-tertiary">•</span>

              <span className="text-text-tertiary">
                Пол: {child.gender === 'MALE' ? 'Мужской' : child.gender === 'FEMALE' ? 'Женский' : 'Не указан'}
              </span>
            </div>
          </div>
        </div>

        {/* Segmented Navigation Tabs */}
        <div className="flex items-center gap-1.5 mt-6 p-1 bg-surface-secondary/80 rounded-xl border border-separator/30 text-xs font-medium max-w-xl">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`flex-1 py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-surface text-text-primary shadow-sm font-semibold'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            <span>Обзор досье</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('documents')}
            className={`flex-1 py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'documents'
                ? 'bg-surface text-macos-blue shadow-sm font-semibold'
                : 'text-text-secondary hover:text-macos-blue'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Документы</span>
            {docsCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-tint-blue text-macos-blue text-[10px] font-bold">
                {docsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('absences')}
            className={`flex-1 py-2 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'absences'
                ? 'bg-surface text-text-primary shadow-sm font-semibold'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <CalendarX className="h-3.5 w-3.5" />
            <span>Отсутствия</span>
            {absencesCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-500/15 text-amber-600 text-[10px] font-bold">
                {absencesCount}
              </span>
            )}
          </button>
        </div>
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
