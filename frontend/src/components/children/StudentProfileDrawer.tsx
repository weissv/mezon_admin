// src/components/children/StudentProfileDrawer.tsx
// Выезжающая панель с досье ученика: профиль, документы, отсутствия
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Calendar,
  User,
  Edit,
  Archive,
  RotateCcw,
  FolderOpen,
  CalendarX,
  ArrowRight,
} from 'lucide-react';
import clsx from 'clsx';
import { Button } from '../ui/button';
import { StudentDocumentsSection } from './StudentDocumentsSection';
import { AbsencesView } from './AbsencesView';
import {
  getAgeString,
  renderStudentStatusBadge,
  StudentQuickClassSwitcher,
  StudentOverviewCards,
} from './StudentProfileShared';
import { useChild } from '../../hooks/useChildren';
import type { Child } from '../../types/child';

type TabKey = 'overview' | 'documents' | 'absences';

interface StudentProfileDrawerProps {
  child: Child | null;
  isOpen: boolean;
  initialTab?: TabKey;
  onClose: () => void;
  onEdit?: (child: Child) => void;
  onArchive?: (child: Child) => void;
  onUnarchive?: (child: Child) => void;
  canManage?: boolean;
  onUpdated?: () => void;
}

export function StudentProfileDrawer({
  child: initialChild,
  isOpen,
  initialTab = 'overview',
  onClose,
  onEdit,
  onArchive,
  onUnarchive,
  canManage = true,
  onUpdated,
}: StudentProfileDrawerProps) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);

  // Загружаем полные данные ребёнка (договоры со сканами, приказы со сканами, документы, пропуски, кружки)
  const childId = initialChild?.id ?? null;
  const { child: fullChild, refresh: refreshChild } = useChild(isOpen ? childId : null);

  const child = fullChild || initialChild;

  // Закрытие по Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || 'overview');
    }
  }, [childId, isOpen, initialTab]);

  if (!isOpen && !child) return null;

  const fullName = child
    ? [child.lastName, child.firstName, child.middleName].filter(Boolean).join(' ')
    : 'Карточка ученика';

  const initials = child
    ? `${(child.lastName || '')[0] || ''}${(child.firstName || '')[0] || ''}`.toUpperCase()
    : 'УЧ';

  const docsCount = child?._count?.documents ?? child?.documents?.length ?? 0;
  const absencesCount = (child as any)?.temporaryAbsences?.length ?? child?._count?.temporaryAbsences ?? 0;

  return (
    <div
      className={`fixed inset-0 z-50 transition-opacity duration-300 ${
        isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      aria-modal="true"
      role="dialog"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[rgba(24,20,30,0.42)] backdrop-blur-[3px]"
        onClick={onClose}
      />

      {/* Выезжающая панель */}
      <div
        className={clsx('mezon-drawer', isOpen ? 'translate-x-0' : 'translate-x-full')}
      >
        {child ? (
          <div className="mezon-drawer__hero">
            <button
              type="button"
              onClick={onClose}
              className="mezon-icon-btn mezon-drawer__close"
              title="Закрыть (Esc)"
              aria-label="Закрыть"
            >
              <X className="h-[18px] w-[18px]" />
            </button>

            <div className="flex items-start gap-4 pr-10">
              <div className="mezon-drawer__avatar">{initials}</div>
              <div className="min-w-0 flex-1">
                <h2 className="mezon-drawer__name">{fullName}</h2>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-text-secondary">
                  <StudentQuickClassSwitcher
                    childId={child.id}
                    currentGroupId={child.groupId || child.group?.id}
                    currentGroupName={child.group?.name}
                    canManage={canManage}
                    onChanged={() => {
                      refreshChild();
                      onUpdated?.();
                    }}
                  />
                  {renderStudentStatusBadge(child.status)}
                  <span className="inline-flex items-center gap-1.5 text-text-tertiary">
                    <Calendar className="h-3.5 w-3.5" />
                    {new Date(child.birthDate).toLocaleDateString('ru-RU')} · {getAgeString(child.birthDate)}
                  </span>
                  {child.gender && (
                    <span className="text-text-tertiary">
                      {child.gender === 'MALE' ? 'Мальчик' : 'Девочка'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <nav className="mezon-drawer__tabs" aria-label="Разделы досье">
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
                    className={clsx('mezon-drawer__tab', activeTab === tab.id && 'mezon-drawer__tab--active')}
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
        ) : null}

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto mezon-scrollbar px-6 py-5 space-y-4">
          {child && activeTab === 'overview' && (
            <StudentOverviewCards child={child} columns={1} />
          )}

          {child && activeTab === 'documents' && (
            <div className="space-y-4">
              <StudentDocumentsSection
                childId={child.id}
                childName={fullName}
                initialDocuments={child.documents}
                onUpdated={() => {
                  refreshChild();
                  onUpdated?.();
                }}
              />
            </div>
          )}

          {child && activeTab === 'absences' && (
            <div className="space-y-4">
              <AbsencesView childId={child.id} />
            </div>
          )}
        </div>

        {/* Действия */}
        <div className="mezon-drawer__footer">
          <div className="flex items-center gap-1">
            {canManage && child && onEdit && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onEdit(child);
                }}
              >
                <Edit className="h-3.5 w-3.5" />
                Редактировать
              </Button>
            )}

            {canManage && child && child.status === 'ACTIVE' && onArchive && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onClose();
                  onArchive(child);
                }}
              >
                <Archive className="h-3.5 w-3.5" />
                В архив
              </Button>
            )}

            {canManage && child && child.status === 'ARCHIVED' && onUnarchive && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onClose();
                  onUnarchive(child);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Восстановить
              </Button>
            )}
          </div>

          <Button
            size="sm"
            onClick={() => {
              onClose();
              if (child) navigate(`/children/${child.id}`);
            }}
          >
            Открыть карточку
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
