import {
  ArtisanColumn,
  ArtisanColumnType,
  ArtisanRow,
  ArtisanTable,
  ArtisanTableTotals,
} from '../types';
import { generateUUID } from './codeGenerator';
import { formatNaira } from './currency';
import { roundMoney } from './fundingCalculations';
import { formatDisplayDate } from './reportData';

/**
 * Generates human-friendly Artisan table code: ART-XXXXXX
 * Excludes ambiguous chars: 0, O, 1, I, L.
 */
export function generateArtisanCode(): string {
  const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 6; i++) {
    const randomIndex = Math.floor(Math.random() * chars.length);
    result += chars[randomIndex];
  }
  return `ART-${result}`;
}

/**
 * Default column structure for every new Artisan table (S/N is always auto-generated).
 */
export function createDefaultArtisanColumns(): ArtisanColumn[] {
  return [
    { id: generateUUID(), label: 'Date', type: 'date' },
    { id: generateUUID(), label: 'Amount', type: 'amount' },
  ];
}

/**
 * Parses a numeric/monetary cell value cleanly.
 * Returns null if the value is non-empty and incompatible with numeric calculation.
 * Returns 0 for empty/undefined/null cells.
 */
export function parseArtisanNumericValue(
  raw: string | number | null | undefined
): { numeric: number | null; isEmpty: boolean } {
  if (raw === null || raw === undefined) {
    return { numeric: 0, isEmpty: true };
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw)
      ? { numeric: raw, isEmpty: false }
      : { numeric: null, isEmpty: false };
  }
  const trimmed = String(raw).trim();
  if (!trimmed) {
    return { numeric: 0, isEmpty: true };
  }
  // Strip currency symbols, commas, and surrounding spaces
  const cleaned = trimmed.replace(/[₦,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { numeric: null, isEmpty: false };
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed)
    ? { numeric: parsed, isEmpty: false }
    : { numeric: null, isEmpty: false };
}

/**
 * Checks whether a value is compatible with a target ArtisanColumnType.
 */
export function isValueCompatibleWithColumnType(
  raw: string | number | null | undefined,
  type: ArtisanColumnType
): boolean {
  if (raw === null || raw === undefined || String(raw).trim() === '') return true;
  if (type === 'text') return true;
  if (type === 'date') {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(raw).trim());
  }
  const parsed = parseArtisanNumericValue(raw);
  return parsed.numeric !== null;
}

/**
 * Reports how many existing cell values would be preserved cleanly vs flagged
 * incompatible when changing a column's data type. Never deletes values.
 */
export function inspectColumnTypeChange(
  rows: ArtisanRow[],
  columnId: string,
  targetType: ArtisanColumnType
): { totalNonEmpty: number; incompatibleCount: number } {
  let totalNonEmpty = 0;
  let incompatibleCount = 0;
  for (const row of rows || []) {
    const val = row.values?.[columnId];
    if (val === null || val === undefined || String(val).trim() === '') continue;
    totalNonEmpty += 1;
    if (!isValueCompatibleWithColumnType(val, targetType)) {
      incompatibleCount += 1;
    }
  }
  return { totalNonEmpty, incompatibleCount };
}

/**
 * Formats an Artisan cell value for display and export while preserving
 * incompatible raw strings clearly instead of silently dropping them.
 */
export function formatArtisanCellDisplay(
  raw: string | number | null | undefined,
  type: ArtisanColumnType
): string {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return '—';
  }
  if (type === 'date') {
    const s = String(raw).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? formatDisplayDate(s) : s;
  }
  if (type === 'amount') {
    const parsed = parseArtisanNumericValue(raw);
    if (parsed.numeric !== null && !parsed.isEmpty) {
      return formatNaira(parsed.numeric);
    }
    return String(raw).trim();
  }
  if (type === 'number') {
    const parsed = parseArtisanNumericValue(raw);
    if (parsed.numeric !== null && !parsed.isEmpty) {
      return parsed.numeric.toLocaleString('en-NG', {
        maximumFractionDigits: 4,
      });
    }
    return String(raw).trim();
  }
  return String(raw).trim();
}

/**
 * Calculates per-Amount-column totals and the Overall Table Total.
 * Only columns whose type is 'amount' contribute to financial totals.
 * Text, Date, and Number columns are strictly excluded.
 */
export function calculateArtisanTableTotals(table: ArtisanTable): ArtisanTableTotals {
  const amountColumns = (table.columns || []).filter((col) => col.type === 'amount');
  const rows = table.rows || [];

  const amountColumnTotals = amountColumns.map((col) => {
    let sum = 0;
    let incompatibleCount = 0;
    for (const row of rows) {
      const { numeric, isEmpty } = parseArtisanNumericValue(row.values?.[col.id]);
      if (isEmpty) continue;
      if (numeric === null) {
        incompatibleCount += 1;
        continue;
      }
      sum += numeric;
    }
    return {
      columnId: col.id,
      label: col.label,
      total: roundMoney(sum),
      incompatibleCount,
    };
  });

  const overallTotal = roundMoney(
    amountColumnTotals.reduce((acc, c) => acc + c.total, 0)
  );

  return {
    tableId: table.id,
    tableCode: table.code,
    tableName: table.name,
    siteName: table.siteName,
    amountColumnTotals,
    overallTotal,
    rowCount: rows.length,
  };
}

/**
 * Reusable total accessor prepared for future Overall Summary linking
 * so downstream summaries can consume the table's total directly without
 * reimplementing entry-level calculations.
 */
export function getArtisanTableOverallTotal(table: ArtisanTable): number {
  return calculateArtisanTableTotals(table).overallTotal;
}

/**
 * Computes safe merged-cell spans for the two Artisan table footer rows:
 * - Subtotals row: merges S/N + first column (colSpan 2) when the first column
 *   is non-amount (default Date layout, renamed/moved non-amount first column).
 *   If the first column is an 'amount' column, keeps colSpan 1 so its subtotal
 *   is never hidden or overwritten.
 * - TOTAL row: merges all columns except the final column (totalLabelColSpan)
 *   into one right-aligned label cell, leaving the final cell (span 1) for the
 *   combined overall total.
 */
export function getArtisanFooterSpans(columns: ArtisanColumn[]): {
  subtotalsLabelColSpan: number;
  subtotalsStartColumnIndex: number;
  totalLabelColSpan: number;
} {
  const colCount = (columns || []).length;
  const canMergeFirstColIntoSubtotals =
    colCount > 0 && columns[0].type !== 'amount';

  const subtotalsLabelColSpan = canMergeFirstColIntoSubtotals ? 2 : 1;
  const subtotalsStartColumnIndex = canMergeFirstColIntoSubtotals ? 1 : 0;
  // Total data columns = 1 (S/N) + colCount; all except the last = colCount (min 1)
  const totalLabelColSpan = Math.max(1, colCount);

  return {
    subtotalsLabelColSpan,
    subtotalsStartColumnIndex,
    totalLabelColSpan,
  };
}

