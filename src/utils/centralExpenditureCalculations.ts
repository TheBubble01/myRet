import {
  CentralExpenditureEntry,
  CentralExpenditureSummary,
  CentralExpenditureTable,
} from '../types';
import { roundMoney } from './fundingCalculations';

/**
 * Generates human-friendly Central Expenditure code: CEN-XXXXXX
 * Excludes ambiguous characters: 0, O, 1, I, L.
 */
export function generateCentralExpenditureCode(): string {
  const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return `CEN-${result}`;
}

/**
 * Sorts Central Expenditure entries chronologically while preserving creation order on ties.
 */
export function sortCentralExpenditureEntries(
  entries: CentralExpenditureEntry[]
): CentralExpenditureEntry[] {
  return [...(entries || [])].sort((a, b) => {
    const dateDiff = (a.date || '').localeCompare(b.date || '');
    if (dateDiff !== 0) return dateDiff;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

/**
 * Validates and parses a Central Expenditure amount value.
 * Returns null if blank, non-numeric, or negative.
 */
export function parseCentralExpenditureAmount(raw: string | number): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? roundMoney(raw) : null;
  }
  const cleaned = String(raw ?? '').trim().replace(/[₦,\s]/g, '');
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? roundMoney(parsed) : null;
}

/**
 * Sums all valid entry Amount values using shared monetary rounding precision.
 */
export function calculateCentralExpenditureTotal(
  entries: CentralExpenditureEntry[]
): number {
  const sum = (entries || []).reduce((acc, entry) => {
    const val = Number(entry?.amount);
    return Number.isFinite(val) && val > 0 ? acc + val : acc;
  }, 0);
  return roundMoney(sum);
}

/**
 * Builds a complete summary object for reusable consumption by future Overall Summary linking.
 */
export function calculateCentralExpenditureSummary(
  table: CentralExpenditureTable
): CentralExpenditureSummary {
  return {
    tableId: table.id,
    tableCode: table.code,
    tableName: table.name,
    siteName: table.siteName,
    entryCount: (table.entries || []).length,
    total: calculateCentralExpenditureTotal(table.entries || []),
  };
}

/**
 * Reusable total accessor prepared for future Overall Summary linking.
 */
export function getCentralExpenditureTableTotal(table: CentralExpenditureTable): number {
  return calculateCentralExpenditureTotal(table.entries || []);
}
