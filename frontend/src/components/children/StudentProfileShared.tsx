// src/components/children/StudentProfileShared.tsx
// Общие визуальные блоки досье ученика для 100% синхронизации Quick View Drawer и Full Profile Page
import React, { useState } from 'react';
import {
  Phone,
  Copy,
  Check,
  Building,
  Mail,
  HeartPulse,
  Shield,
  MapPin,
  FileText,
  BookOpen,
  GraduationCap,
  Paperclip,
  Loader2,
} from 'lucide-react';
import { Badge } from '../ui/Badge';
import { openDocumentInNewTab } from './documentUtils';
import { useGroups, useChildMutations } from '../../hooks/useChildren';
import { toast } from 'sonner';
import type { Child, ChildDetail, Parent, HealthInfo } from '../../types/child';

export function getAgeString(birthDateStr?: string | null): string {
  if (!birthDateStr) return '—';
  const birth = new Date(birthDateStr);
  if (isNaN(birth.getTime())) return '—';
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) {
    years--;
  }
  if (years < 0) return '—';

  const lastDigit = years % 10;
  const lastTwo = years % 100;
  let word = 'лет';
  if (lastTwo < 11 || lastTwo > 14) {
    if (lastDigit === 1) word = 'год';
    else if (lastDigit >= 2 && lastDigit <= 4) word = 'года';
  }
  return `${years} ${word}`;
}

export function renderStudentStatusBadge(status: string) {
  switch (status) {
    case 'ACTIVE':
      return <Badge variant="success" dot>Активен</Badge>;
    case 'LEFT':
      return <Badge variant="warning" dot>Выбыл</Badge>;
    case 'ARCHIVED':
      return <Badge variant="neutral" dot>В архиве</Badge>;
    default:
      return <Badge variant="neutral">{status}</Badge>;
  }
}

interface StudentQuickClassSwitcherProps {
  childId: number;
  currentGroupId: number;
  currentGroupName?: string;
  canManage?: boolean;
  onChanged?: () => void;
}

export function StudentQuickClassSwitcher({
  childId,
  currentGroupId,
  currentGroupName,
  canManage = true,
  onChanged,
}: StudentQuickClassSwitcherProps) {
  const { groups, loading: groupsLoading } = useGroups();
  const { changeChildGroup } = useChildMutations();
  const [updating, setUpdating] = useState(false);

  if (!canManage) {
    return (
      <span className="inline-flex items-center gap-1 font-semibold px-2.5 py-0.5 rounded-md bg-tint-blue text-macos-blue border border-macos-blue/20 text-xs">
        <GraduationCap className="h-3.5 w-3.5" />
        {currentGroupName || 'Без класса'}
      </span>
    );
  }

  const handleGroupChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newGroupId = Number(e.target.value);
    if (!newGroupId || newGroupId === currentGroupId) return;
    setUpdating(true);
    try {
      await changeChildGroup(childId, newGroupId);
      onChanged?.();
    } catch (err: any) {
      toast.error('Не удалось перевести в класс', { description: err?.message });
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-tint-blue text-macos-blue border border-macos-blue/25 text-xs font-semibold">
      {updating ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin flex-shrink-0" />
      ) : (
        <GraduationCap className="h-3.5 w-3.5 flex-shrink-0" />
      )}
      <select
        aria-label="Класс ученика"
        title="Быстрая смена класса (синхронизируется с разделом Классы)"
        value={currentGroupId || ''}
        disabled={groupsLoading || updating}
        onChange={handleGroupChange}
        className="bg-transparent text-macos-blue font-semibold focus:outline-none cursor-pointer pr-1"
      >
        {!groups.some((g) => g.id === currentGroupId) && currentGroupName && (
          <option value={currentGroupId}>{currentGroupName}</option>
        )}
        {groups.map((g) => (
          <option key={g.id} value={g.id} className="text-text-primary bg-surface">
            Класс: {g.name}
          </option>
        ))}
      </select>
    </div>
  );
}

interface StudentOverviewCardsProps {
  child: Child | ChildDetail;
  columns?: 1 | 2;
}

export function StudentOverviewCards({ child, columns = 1 }: StudentOverviewCardsProps) {
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedPhone(text);
    toast.success(`${label} скопирован в буфер обмена`);
    setTimeout(() => setCopiedPhone(null), 2500);
  };

  const health = child.healthInfo as HealthInfo | null | undefined;
  const hasHealthData = Boolean(
    health &&
      ((health.allergies && health.allergies.length > 0) ||
        (health.specialConditions && health.specialConditions.length > 0) ||
        (health.medications && health.medications.length > 0) ||
        health.notes)
  );

  const contracts = (child as any).contracts as
    | { id: number; number: string; date: string; isActive: boolean; documentUrl?: string | null; documentName?: string | null }[]
    | undefined;
  const enrollments = (child as ChildDetail).enrollments;

  const gridClass = columns === 2 ? 'grid grid-cols-1 lg:grid-cols-2 gap-5' : 'space-y-4';

  return (
    <div className={gridClass}>
      {/* Секция 1: Родители и контакты */}
      <div className="bg-surface-primary rounded-2xl border border-separator/40 p-4 shadow-subtle">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-tint-blue text-macos-blue flex items-center justify-center">
              <Phone className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-semibold text-text-primary">
              Контакты родителей и опекунов
            </h3>
          </div>
          <span className="text-[11px] text-text-tertiary">
            {child.parents?.length ? `${child.parents.length} чел.` : '1 клик для связи'}
          </span>
        </div>

        {child.parents && child.parents.length > 0 ? (
          <div className="space-y-2.5">
            {child.parents.map((parent: Parent, idx: number) => (
              <div
                key={parent.id || idx}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-surface-secondary/50 border border-separator/30 hover:border-macos-blue/30 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-text-primary">
                      {parent.fullName}
                    </span>
                    <span className="text-[10px] font-medium uppercase px-2 py-0.5 rounded-full bg-surface text-text-tertiary border border-separator/30">
                      {parent.relation || 'Родитель'}
                    </span>
                  </div>
                  {parent.workplace && (
                    <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary mt-1">
                      <Building className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">{parent.workplace}</span>
                    </div>
                  )}
                  {parent.email && (
                    <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary mt-0.5">
                      <Mail className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">{parent.email}</span>
                    </div>
                  )}
                </div>

                {parent.phone ? (
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <a
                      href={`tel:${parent.phone}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-tint-blue text-macos-blue text-xs font-medium hover:bg-macos-blue hover:text-white transition-all shadow-sm"
                      title="Позвонить родителю"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      <span>{parent.phone}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(parent.phone!, 'Телефон')}
                      className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-surface transition-colors cursor-pointer"
                      title="Скопировать телефон"
                    >
                      {copiedPhone === parent.phone ? (
                        <Check className="h-4 w-4 text-macos-green" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-text-tertiary italic">Телефон не указан</span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-surface-secondary/40 border border-separator/30 text-xs text-text-tertiary space-y-1">
            {child.fatherName && (
              <p><span className="font-semibold text-text-primary">Отец:</span> {child.fatherName}</p>
            )}
            {child.motherName && (
              <p><span className="font-semibold text-text-primary">Мать:</span> {child.motherName}</p>
            )}
            {child.parentPhone ? (
              <div className="flex items-center justify-between pt-1">
                <span className="text-text-secondary">Основной телефон:</span>
                <div className="flex items-center gap-1.5">
                  <a
                    href={`tel:${child.parentPhone}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-tint-blue text-macos-blue text-xs font-medium"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    <span>{child.parentPhone}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(child.parentPhone!, 'Телефон')}
                    className="p-1 rounded-lg hover:bg-surface text-text-tertiary hover:text-text-primary cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              !child.fatherName &&
              !child.motherName && (
                <p className="text-center">Родители и контактные телефоны не внесены в анкету</p>
              )
            )}
          </div>
        )}
      </div>

      {/* Секция 2: Договоры обучения */}
      <div className="bg-surface-primary rounded-2xl border border-separator/40 p-4 shadow-subtle">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-purple-500/10 text-purple-600 flex items-center justify-center">
              <FileText className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-semibold text-text-primary">
              Договоры на обучение
            </h3>
          </div>
          {contracts && contracts.length > 0 && (
            <Badge variant="neutral" className="text-[11px]">{contracts.length}</Badge>
          )}
        </div>

        {contracts && contracts.length > 0 ? (
          <div className="space-y-2">
            {contracts.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-secondary/45 border border-separator/25 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-text-primary">
                    Договор №{c.number}
                  </div>
                  <div className="text-[11px] text-text-tertiary">
                    от {c.date ? new Date(c.date).toLocaleDateString('ru-RU') : '—'}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {c.documentUrl && (
                    <button
                      type="button"
                      onClick={() => openDocumentInNewTab(c.documentUrl!)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-tint-blue text-macos-blue hover:bg-macos-blue hover:text-white transition-colors font-medium text-[11px] cursor-pointer"
                    >
                      <Paperclip className="h-3 w-3" />
                      Открыть скан
                    </button>
                  )}
                  <Badge variant={c.isActive ? 'success' : 'neutral'} dot>
                    {c.isActive ? 'Действующий' : 'Закрыт'}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        ) : child.contractNumber ? (
          <div className="p-2.5 rounded-xl bg-surface-secondary/40 border border-separator/20 text-xs flex justify-between items-center">
            <span className="font-medium text-text-primary">Договор №{child.contractNumber}</span>
            <span className="text-text-tertiary">
              {child.contractDate ? new Date(child.contractDate).toLocaleDateString('ru-RU') : '—'}
            </span>
          </div>
        ) : (
          <p className="text-xs text-text-tertiary bg-surface-secondary/30 p-3 rounded-xl border border-separator/20">
            Договоры ещё не добавлены в профиль ученика.
          </p>
        )}
      </div>

      {/* Секция 3: Реквизиты и адрес */}
      <div className="bg-surface-primary rounded-2xl border border-separator/40 p-4 shadow-subtle">
        <div className="flex items-center gap-2 mb-3">
          <div className="w-7 h-7 rounded-lg bg-tint-blue text-macos-blue flex items-center justify-center">
            <Shield className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-semibold text-text-primary">
            Реквизиты и адрес
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-2.5 rounded-xl bg-surface-secondary/40 border border-separator/20">
            <span className="text-[11px] text-text-tertiary block">Свидетельство о рождении</span>
            <span className="font-semibold text-text-primary mt-0.5 block">
              {child.birthCertificateNumber || 'Не указан'}
            </span>
          </div>

          <div className="p-2.5 rounded-xl bg-surface-secondary/40 border border-separator/20">
            <span className="text-[11px] text-text-tertiary block">Национальность</span>
            <span className="font-semibold text-text-primary mt-0.5 block">
              {child.nationality || 'Не указана'}
            </span>
          </div>

          <div className="p-2.5 rounded-xl bg-surface-secondary/40 border border-separator/20 sm:col-span-2">
            <span className="text-[11px] text-text-tertiary block">Адрес проживания</span>
            <span className="font-medium text-text-primary mt-0.5 flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-text-tertiary flex-shrink-0" />
              {child.address || 'Адрес не внесён'}
            </span>
          </div>
        </div>
      </div>

      {/* Секция 4: Здоровье и медицинские особенности */}
      <div className="bg-surface-primary rounded-2xl border border-separator/40 p-4 shadow-subtle">
        <div className="flex items-center gap-2 mb-3">
          <div className="w-7 h-7 rounded-lg bg-rose-500/10 text-rose-600 flex items-center justify-center">
            <HeartPulse className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-semibold text-text-primary">
            Здоровье и медицинские особенности
          </h3>
        </div>

        {hasHealthData ? (
          <div className="space-y-2.5 text-xs">
            {health?.allergies && health.allergies.length > 0 && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400">
                <span className="font-semibold block mb-1">Аллергии:</span>
                <span>{health.allergies.join(', ')}</span>
              </div>
            )}

            {health?.specialConditions && health.specialConditions.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400">
                <span className="font-semibold block mb-1">Особые условия:</span>
                <span>{health.specialConditions.join(', ')}</span>
              </div>
            )}

            {health?.medications && health.medications.length > 0 && (
              <div className="p-2.5 rounded-xl bg-surface-secondary/70 border border-separator/30 text-text-secondary">
                <span className="font-semibold block mb-1 text-text-primary">Медикаменты:</span>
                <span>{health.medications.join(', ')}</span>
              </div>
            )}

            {health?.notes && (
              <div className="p-2.5 rounded-xl bg-surface-secondary/50 border border-separator/30 text-text-secondary">
                <span className="font-semibold block mb-1 text-text-primary">Примечания медпункта:</span>
                <span>{health.notes}</span>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-text-tertiary bg-surface-secondary/30 p-3 rounded-xl border border-separator/20">
            Особых противопоказаний, ограничений по физкультуре и аллергий не зафиксировано.
          </p>
        )}
      </div>

      {/* Секция 5: Приказы движения контингента */}
      {(child.admissionOrderNumber ||
        child.previousSchool ||
        (child as any).admissionOrderFileUrl ||
        child.dismissalOrderNumber ||
        child.nextSchool ||
        (child as any).dismissalOrderFileUrl) && (
        <div className="bg-surface-primary rounded-2xl border border-separator/40 p-4 shadow-subtle">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-7 h-7 rounded-lg bg-purple-500/10 text-purple-600 flex items-center justify-center">
              <FileText className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-semibold text-text-primary">
              Приказы движения контингента
            </h3>
          </div>

          <div className="space-y-2 text-xs">
            {(child.admissionOrderNumber || (child as any).admissionOrderFileUrl) && (
              <div className="flex justify-between items-center py-1 border-b border-separator/20 gap-2">
                <span className="text-text-tertiary">Приказ о зачислении:</span>
                <span className="font-medium text-text-primary flex items-center gap-2">
                  {child.admissionOrderNumber ? `№${child.admissionOrderNumber}` : 'Скан прикреплён'}{' '}
                  {child.admissionOrderDate ? `от ${new Date(child.admissionOrderDate).toLocaleDateString('ru-RU')}` : ''}
                  {(child as any).admissionOrderFileUrl && (
                    <button
                      type="button"
                      onClick={() => openDocumentInNewTab((child as any).admissionOrderFileUrl)}
                      className="text-macos-blue hover:underline font-medium cursor-pointer"
                    >
                      Открыть скан
                    </button>
                  )}
                </span>
              </div>
            )}
            {child.previousSchool && (
              <div className="flex justify-between items-center py-1 border-b border-separator/20">
                <span className="text-text-tertiary">Предыдущая школа:</span>
                <span className="font-medium text-text-primary">{child.previousSchool}</span>
              </div>
            )}
            {(child.dismissalOrderNumber || (child as any).dismissalOrderFileUrl) && (
              <div className="flex justify-between items-center py-1 border-b border-separator/20 text-rose-600 gap-2">
                <span>Приказ об отчислении:</span>
                <span className="font-medium flex items-center gap-2">
                  {child.dismissalOrderNumber ? `№${child.dismissalOrderNumber}` : 'Скан прикреплён'}{' '}
                  {child.dismissalOrderDate ? `от ${new Date(child.dismissalOrderDate).toLocaleDateString('ru-RU')}` : ''}
                  {(child as any).dismissalOrderFileUrl && (
                    <button
                      type="button"
                      onClick={() => openDocumentInNewTab((child as any).dismissalOrderFileUrl)}
                      className="text-macos-blue hover:underline font-medium cursor-pointer"
                    >
                      Открыть скан
                    </button>
                  )}
                </span>
              </div>
            )}
            {child.nextSchool && (
              <div className="flex justify-between items-center py-1 border-b border-separator/20">
                <span className="text-text-tertiary">Куда выбыл:</span>
                <span className="font-medium text-text-primary">{child.nextSchool}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Секция 6: Посещаемые кружки и секции */}
      {enrollments && enrollments.length > 0 && (
        <div className={`bg-surface-primary rounded-2xl border border-separator/40 p-4 shadow-subtle ${columns === 2 ? 'lg:col-span-2' : ''}`}>
          <div className="flex items-center gap-2 mb-3">
            <div className="w-7 h-7 rounded-lg bg-tint-blue text-macos-blue flex items-center justify-center">
              <BookOpen className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-semibold text-text-primary">
              Посещаемые кружки и секции
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {enrollments.map((e) => (
              <Badge key={e.id} variant="default" dot>
                {e.club.name}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
