// src/utils/documentHelpers.ts
// Общие вспомогательные утилиты для работы с документами (Дети, Сотрудники, Документы ERP)

export function inferMimeTypeFromUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('data:')) {
    const match = url.match(/^data:([^;]+);/);
    return match ? match[1] : null;
  }
  const lower = url.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  return null;
}

export function estimateSizeFromUrl(url?: string | null): number | null {
  if (!url || !url.startsWith('data:')) return null;
  const base64Part = url.split(',')[1];
  if (!base64Part) return null;
  return Math.floor((base64Part.length * 3) / 4);
}
