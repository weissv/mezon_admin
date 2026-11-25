// src/components/children/documentUtils.tsx
import React from 'react';
import {
  Award,
  FileText,
  FileSignature,
  FileCheck,
  Stethoscope,
  ShieldAlert,
  File,
  UserCheck,
  HelpCircle,
  ScrollText,
} from 'lucide-react';
import {
  StudentDocumentCategory,
  STUDENT_DOCUMENT_CATEGORY_LABELS,
} from '../../types/document';
import { Badge } from '../ui/Badge';

export interface CategoryMeta {
  label: string;
  badgeVariant: 'purple' | 'default' | 'warning' | 'success' | 'glass' | 'neutral';
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

export const CATEGORY_METADATA: Record<StudentDocumentCategory, CategoryMeta> = {
  DIPLOMA: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.DIPLOMA,
    badgeVariant: 'purple',
    icon: Award,
    description: 'Дипломы олимпиад, грамоты, сертификаты достижений',
  },
  QUESTIONNAIRE: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.QUESTIONNAIRE,
    badgeVariant: 'glass',
    icon: FileCheck,
    description: 'Анкеты ученика, опросники, психологические карты',
  },
  EXPLANATORY: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.EXPLANATORY,
    badgeVariant: 'warning',
    icon: ShieldAlert,
    description: 'Объяснительные записки, акты, дисциплинарные записи',
  },
  MEDICAL: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.MEDICAL,
    badgeVariant: 'success',
    icon: Stethoscope,
    description: 'Медицинские справки 086/026, освобождения от физкультуры, прививки',
  },
  IDENTITY: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.IDENTITY,
    badgeVariant: 'purple',
    icon: UserCheck,
    description: 'Свидетельство о рождении, метрика, паспорт, ИНПС',
  },
  CONTRACT: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.CONTRACT,
    badgeVariant: 'default',
    icon: FileSignature,
    description: 'Договоры на обучение, доп. соглашения, расписки',
  },
  APPLICATION: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.APPLICATION,
    badgeVariant: 'neutral',
    icon: FileText,
    description: 'Заявления родителей и сотрудников на приём, перевод, отпуск',
  },
  ORDER: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.ORDER,
    badgeVariant: 'default',
    icon: ScrollText,
    description: 'Кадровые и административные приказы, выписки и распоряжения',
  },
  OTHER: {
    label: STUDENT_DOCUMENT_CATEGORY_LABELS.OTHER,
    badgeVariant: 'neutral',
    icon: File,
    description: 'Прочие документы, сканы и файлы',
  },
};

/**
 * Smart automatic category detection from file name
 */
export function autoDetectCategory(filename: string): StudentDocumentCategory {
  const lower = filename.toLowerCase();

  if (
    lower.includes('диплом') ||
    lower.includes('грамот') ||
    lower.includes('сертифик') ||
    lower.includes('наград') ||
    lower.includes('diploma') ||
    lower.includes('certificate')
  ) {
    return 'DIPLOMA';
  }

  if (
    lower.includes('объясн') ||
    lower.includes('обьясн') ||
    lower.includes('акт') ||
    lower.includes('замечан') ||
    lower.includes('нарушен')
  ) {
    return 'EXPLANATORY';
  }

  if (
    lower.includes('анкет') ||
    lower.includes('опрос') ||
    lower.includes('тестир') ||
    lower.includes('questionnaire')
  ) {
    return 'QUESTIONNAIRE';
  }

  if (
    lower.includes('справк') ||
    lower.includes('мед') ||
    lower.includes('врач') ||
    lower.includes('больнич') ||
    lower.includes('освобожд') ||
    lower.includes('привив') ||
    lower.includes('086') ||
    lower.includes('026')
  ) {
    return 'MEDICAL';
  }

  if (
    lower.includes('паспорт') ||
    lower.includes('метрик') ||
    lower.includes('рождени') ||
    lower.includes('свидетельств') ||
    lower.includes('id_card') ||
    lower.includes('passport')
  ) {
    return 'IDENTITY';
  }

  if (
    lower.includes('договор') ||
    lower.includes('соглашен') ||
    lower.includes('контракт') ||
    lower.includes('contract')
  ) {
    return 'CONTRACT';
  }

  if (
    lower.includes('приказ') ||
    lower.includes('распоряж') ||
    lower.includes('order')
  ) {
    return 'ORDER';
  }

  if (
    lower.includes('заявлен') ||
    lower.includes('прошени') ||
    lower.includes('ходатайств') ||
    lower.includes('application')
  ) {
    return 'APPLICATION';
  }

  return 'OTHER';
}

/**
 * Clean up raw filename (remove extension and replace underscores with spaces)
 */
export function cleanFileName(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  return withoutExt.replace(/[_-]+/g, ' ').trim();
}

/**
 * Format bytes into human readable format
 */
export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes === 0) return '';
  const k = 1024;
  const sizes = ['Б', 'КБ', 'МБ', 'ГБ'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

/**
 * Check if URL or filename is an image
 */
export function isImageFile(urlOrName: string, fileType?: string | null): boolean {
  if (fileType?.startsWith('image/')) return true;
  if (urlOrName.startsWith('data:image/')) return true;
  const clean = urlOrName.split('?')[0].toLowerCase();
  return /\.(jpg|jpeg|png|gif|webp|svg|bmp)$/i.test(clean);
}

/**
 * Check if URL or filename is a PDF
 */
export function isPdfFile(urlOrName: string, fileType?: string | null): boolean {
  if (fileType === 'application/pdf') return true;
  if (urlOrName.startsWith('data:application/pdf')) return true;
  const clean = urlOrName.split('?')[0].toLowerCase();
  return clean.endsWith('.pdf');
}

/**
 * Render category badge
 */
export function renderCategoryBadge(category?: StudentDocumentCategory | null) {
  const cat = category || 'OTHER';
  const meta = CATEGORY_METADATA[cat] || CATEGORY_METADATA.OTHER;
  const Icon = meta.icon;

  return (
    <Badge variant={meta.badgeVariant} className="inline-flex items-center gap-1 text-[11px] font-medium">
      <Icon className="h-3 w-3 shrink-0" />
      <span>{meta.label}</span>
    </Badge>
  );
}

/**
 * Resolve stored document URL (data:, blob:, http(s):, or /uploads/... /api/uploads/...)
 */
export function resolveDocumentFileUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:') || /^https?:\/\//i.test(rawUrl)) {
    return rawUrl;
  }
  const rawBase = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
  const originBase = rawBase.replace(/\/api$/i, '');
  return `${originBase}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
}

/**
 * Convert a base64 or URI-encoded data URL into a Blob (needed for Chromium iframe/new-tab PDFs)
 */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(5, commaIdx);
    const data = dataUrl.slice(commaIdx + 1);
    const isBase64 = header.includes(';base64');
    const mime = header.split(';')[0] || 'application/octet-stream';

    if (isBase64) {
      const binary = atob(data);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }

    const decoded = decodeURIComponent(data);
    return new Blob([decoded], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Create a browser-safe preview URL (converts data: URLs to blob: URLs) with cleanup callback
 */
export function createPreviewObjectUrl(rawUrl?: string | null): { url: string; revoke: () => void } {
  if (!rawUrl) return { url: '', revoke: () => {} };
  if (rawUrl.startsWith('data:')) {
    const blob = dataUrlToBlob(rawUrl);
    if (blob) {
      const objUrl = URL.createObjectURL(blob);
      return { url: objUrl, revoke: () => URL.revokeObjectURL(objUrl) };
    }
  }
  return { url: resolveDocumentFileUrl(rawUrl), revoke: () => {} };
}

/**
 * Infer clean download filename with extension from doc name, MIME type, or URL
 */
export function getDownloadFileName(doc: {
  name?: string | null;
  fileUrl?: string | null;
  fileType?: string | null;
}): string {
  const baseName = doc.name?.trim() || 'document';
  if (/\.[a-z0-9]{2,5}$/i.test(baseName)) {
    return baseName;
  }

  const mime = (doc.fileType || '').toLowerCase();
  const rawUrl = (doc.fileUrl || '').toLowerCase();
  let ext = '';

  if (mime === 'application/pdf' || rawUrl.startsWith('data:application/pdf')) ext = '.pdf';
  else if (mime === 'image/png' || rawUrl.startsWith('data:image/png')) ext = '.png';
  else if (mime === 'image/jpeg' || mime === 'image/jpg' || rawUrl.startsWith('data:image/jpeg')) ext = '.jpg';
  else if (mime === 'image/webp' || rawUrl.startsWith('data:image/webp')) ext = '.webp';
  else if (mime.includes('wordprocessingml')) ext = '.docx';
  else if (mime.includes('msword')) ext = '.doc';
  else if (mime.includes('spreadsheetml')) ext = '.xlsx';
  else if (mime.includes('ms-excel')) ext = '.xls';
  else if (rawUrl && !rawUrl.startsWith('data:')) {
    const clean = rawUrl.split('?')[0].split('#')[0];
    const match = clean.match(/(\.[a-z0-9]{2,5})$/i);
    if (match) ext = match[1];
  }

  return `${baseName}${ext}`;
}

/**
 * Download document reliably for both data: and server URLs
 */
export function triggerDocumentDownload(doc: {
  name?: string | null;
  fileUrl?: string | null;
  fileType?: string | null;
}): void {
  if (!doc.fileUrl) return;
  const { url, revoke } = createPreviewObjectUrl(doc.fileUrl);
  if (!url) return;

  const link = window.document.createElement('a');
  link.href = url;
  link.download = getDownloadFileName(doc);
  if (!doc.fileUrl.startsWith('data:')) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  window.document.body.appendChild(link);
  link.click();
  window.document.body.removeChild(link);

  setTimeout(() => revoke(), 10000);
}

/**
 * Open document safely in a new tab (converting data: URLs to blob: URLs)
 */
export function openDocumentInNewTab(rawUrl?: string | null): void {
  if (!rawUrl) return;
  const { url, revoke } = createPreviewObjectUrl(rawUrl);
  if (!url) return;
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => revoke(), 60000);
}

export const REQUIRED_STUDENT_DOCUMENT_SLOTS: Array<{
  category: StudentDocumentCategory;
  title: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    category: 'IDENTITY',
    title: 'Метрика / Свидетельство о рождении / Паспорт',
    shortLabel: 'Метрика',
    hint: 'Свидетельство о рождении ученика или паспорт',
  },
  {
    category: 'CONTRACT',
    title: 'Договор на обучение',
    shortLabel: 'Договор',
    hint: 'Подписанный договор с родителями',
  },
  {
    category: 'ORDER',
    title: 'Приказ о зачислении / Заявление',
    shortLabel: 'Приказ',
    hint: 'Приказ о зачислении (или заявление родителей)',
  },
  {
    category: 'MEDICAL',
    title: 'Медицинская карта / Справка (026/у, 063/у)',
    shortLabel: 'Мед. справка',
    hint: 'Медкарта, прививочный лист или медсправка',
  },
];

export const REQUIRED_EMPLOYEE_DOCUMENT_SLOTS: Array<{
  category: StudentDocumentCategory;
  title: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    category: 'IDENTITY',
    title: 'Паспорт / Удостоверение личности',
    shortLabel: 'Паспорт',
    hint: 'Копия паспорта / ID-карты сотрудника',
  },
  {
    category: 'CONTRACT',
    title: 'Трудовой договор / ГПХ',
    shortLabel: 'Трудовой договор',
    hint: 'Подписанный трудовой договор или договор ГПХ',
  },
  {
    category: 'ORDER',
    title: 'Приказ о приёме / Кадровые приказы',
    shortLabel: 'Приказ о приёме',
    hint: 'Приказ о приёме на работу или иной кадровый приказ',
  },
  {
    category: 'MEDICAL',
    title: 'Санитарная книжка / Медосмотр',
    shortLabel: 'Медосмотр',
    hint: 'Действующая медицинская книжка / справка 086',
  },
  {
    category: 'DIPLOMA',
    title: 'Диплом / Аттестация / Сертификаты',
    shortLabel: 'Диплом',
    hint: 'Диплом об образовании, сертификат аттестации',
  },
];
