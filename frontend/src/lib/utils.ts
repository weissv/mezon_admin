// src/lib/utils.ts
// Utility functions for the frontend

import { clsx, type ClassValue } from 'clsx';

/**
 * Combines class names using clsx
 * This is the standard utility for conditional class names in shadcn/ui
 */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

/**
 * Format date to locale string
 */
export function formatDate(date: string | Date, options?: Intl.DateTimeFormatOptions): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('ru-RU', options || {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * Format currency
 */
const sumNumberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/**
 * Сумма в сумах: «9 120 000 сум».
 * Не используем locale `uz-UZ`: во многих браузерах нет данных для неё,
 * и они откатываются на английский формат «UZS 9,120,000».
 */
export function formatSum(amount: number | string | null | undefined): string {
  const value = Number(amount ?? 0);
  return `${sumNumberFormat.format(Number.isFinite(value) ? value : 0)} сум`;
}

/** Drop-in замена для `new Intl.NumberFormat(..., { style: 'currency', currency: 'UZS' })`. */
export const sumFormatter = { format: (amount: number | bigint) => formatSum(Number(amount)) };

/** Число с русской группировкой разрядов: «12 450». */
export function formatNumber(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  return sumNumberFormat.format(Number.isFinite(num) ? num : 0);
}

export function formatCurrency(amount: number, currency = 'UZS'): string {
  if (currency === 'UZS') return formatSum(amount);
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Debounce function
 */
export function debounce<T extends (...args: any[]) => any>(
  func: T,
  wait: number
): (...args: Parameters<T>) => void {
  let timeout: NodeJS.Timeout | null = null;
  
  return (...args: Parameters<T>) => {
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(() => func(...args), wait);
  };
}

/**
 * Truncate text with ellipsis
 */
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 3) + '...';
}
