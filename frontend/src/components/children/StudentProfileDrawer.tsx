// src/components/children/StudentProfileDrawer.tsx
// Премиальная выкатная панель (Slide-Over Sheet) досье ученика в стиле Apple macOS / iPadOS
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  ExternalLink,
  Calendar,
  User,
  Edit,
  Archive,
  RotateCcw,
  FolderOpen,
  CalendarX,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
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

  const avatarGradient = child?.gender === 'FEMALE'
    ? 'from-rose-500 via-pink-500 to-amber-400'
    : 'from-blue-600 via-indigo-600 to-cyan-400';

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
        className="fixed inset-0 bg-black/40 dark:bg-black/60 backdrop-blur-[3px] transition-opacity"
        onClick={onClose}
      />

      {/* Slide-over Drawer panel */}
      <div
        className={`fixed inset-y-0 right-0 z-50 w-full max-w-2xl bg-surface/95 dark:bg-[#16181e]/95 backdrop-blur-2xl shadow-2xl border-l border-separator/40 flex flex-col transform transition-transform duration-300 ease-out sm:rounded-l-3xl overflow-hidden ${
          isOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Top Control Bar */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-separator/30 bg-surface-secondary/40">
          <div className="flex items-center gap-2 text-xs font-semibold text-text-tertiary uppercase tracking-wider">
            <Sparkles className="h-3.5 w-3.5 text-macos-blue" />
            <span>Быстрое досье ученика</span>
          </div>

          <div className="flex items-center gap-2">
            {child && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-text-secondary hover:text-text-primary gap-1.5"
                onClick={() => {
                  onClose();
                  navigate(`/children/${child.id}`);
                }}
                title="Перейти к полной странице"
              >
                <span>Полный профиль</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-text-tertiary hover:text-text-primary hover:bg-surface-secondary transition-colors cursor-pointer"
              title="Закрыть (Esc)"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Hero Card Header */}
        {child ? (
          <div className="px-6 pt-5 pb-4 bg-gradient-to-b from-surface-secondary/30 to-transparent border-b border-separator/20">
            <div className="flex items-start gap-4">
              <div
                className={`w-16 h-16 rounded-2xl bg-gradient-to-tr ${avatarGradient} flex items-center justify-center text-white text-xl font-bold tracking-tight shadow-md flex-shrink-0`}
              >
                {initials}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-xl font-bold tracking-tight text-text-primary truncate">
                    {fullName}
                  </h2>
                  {renderStudentStatusBadge(child.status)}
                </div>

                <div className="flex items-center gap-3 mt-2 text-xs text-text-secondary flex-wrap">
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

                  <span className="inline-flex items-center gap-1 text-text-tertiary">
                    <Calendar className="h-3.5 w-3.5" />
                    {new Date(child.birthDate).toLocaleDateString('ru-RU')} ({getAgeString(child.birthDate)})
                  </span>

                  <span className="text-text-tertiary">•</span>

                  <span className="text-text-tertiary">
                    Пол: {child.gender === 'MALE' ? 'Мужской' : child.gender === 'FEMALE' ? 'Женский' : '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Segmented Tab Navigation */}
            <div className="flex items-center gap-1.5 mt-5 p-1 bg-surface-secondary/80 rounded-xl border border-separator/30 text-xs font-medium">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'overview'
                    ? 'bg-surface text-text-primary shadow-sm font-semibold'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                <span>Профиль и семья</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('documents')}
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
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
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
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
        ) : null}

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto mezon-scrollbar p-6 space-y-5">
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

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-separator/30 bg-surface-secondary/50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {canManage && child && onEdit && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs font-medium"
                onClick={() => {
                  onClose();
                  onEdit(child);
                }}
              >
                <Edit className="h-3.5 w-3.5" />
                <span>Редактировать</span>
              </Button>
            )}

            {canManage && child && child.status === 'ACTIVE' && onArchive && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-xs text-text-secondary hover:text-amber-600"
                onClick={() => {
                  onClose();
                  onArchive(child);
                }}
              >
                <Archive className="h-3.5 w-3.5" />
                <span>В архив</span>
              </Button>
            )}

            {canManage && child && child.status === 'ARCHIVED' && onUnarchive && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-xs text-macos-green hover:bg-macos-green/10"
                onClick={() => {
                  onClose();
                  onUnarchive(child);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Восстановить</span>
              </Button>
            )}
          </div>

          <Button
            size="sm"
            className="gap-1.5 text-xs font-medium"
            onClick={() => {
              onClose();
              if (child) navigate(`/children/${child.id}`);
            }}
          >
            <span>Карточка ученика</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
