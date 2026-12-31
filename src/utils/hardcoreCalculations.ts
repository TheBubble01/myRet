import {
  ArtisanColumnType,
  HardcoreAmountColumnTotal,
  HardcoreBuiltInColumnRole,
  HardcoreColumn,
  HardcoreEntry,
  HardcoreSummary,
  HardcoreTable,
  HardcoreTableTotals,
} from '../types';
import {
  formatArtisanCellDisplay,
  isValueCompatibleWithColumnType,
  parseArtisanNumericValue,
} from './artisanCalculations';
import { calculateAmount, formatNaira } from './currency';
import { roundMoney } from './fundingCalculations';

// Stable built-in column identifiers (preserved across rename & reorder)
export const HARDCORE_RATE_COL_ID = 'hardcore_rate';
export const HARDCORE_TRIPS_COL_ID = 'hardcore_trips';
export const HARDCORE_AMOUNT_COL_ID = 'hardcore_amount';

const VALID_CUSTOM_TYPES: ArtisanColumnType[] = ['text', 'date', 'number', 'amount'];

/**
 * Generates human-friendly HARDCORE code: HDC-XXXXXX
 * Excludes ambiguous characters: 0, O, 1, I, L.
 */
export function generateHardcoreCode(): string {
  const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return `HDC-${result}`;
}

/**
 * Default column structure for every new and legacy HARDCORE table
 * (S/N is always auto-generated).
 */
export function createDefaultHardcoreColumns(): HardcoreColumn[] {
  return [
    {
      id: HARDCORE_RATE_COL_ID,
      label: 'Rate',
      type: 'amount',
      builtInRole: 'rate',
    },
    {
      id: HARDCORE_TRIPS_COL_ID,
      label: 'Trips',
      type: 'number',
      builtInRole: 'trips',
    },
    {
      id: HARDCORE_AMOUNT_COL_ID,
      label: 'Amount',
      type: 'amount',
      builtInRole: 'amount',
    },
  ];
}

function getBuiltInTemplate(role: HardcoreBuiltInColumnRole): HardcoreColumn {
  switch (role) {
    case 'rate':
      return {
        id: HARDCORE_RATE_COL_ID,
        label: 'Rate',
        type: 'amount',
        builtInRole: 'rate',
      };
    case 'trips':
      return {
        id: HARDCORE_TRIPS_COL_ID,
        label: 'Trips',
        type: 'number',
        builtInRole: 'trips',
      };
    case 'amount':
      return {
        id: HARDCORE_AMOUNT_COL_ID,
        label: 'Amount',
        type: 'amount',
        builtInRole: 'amount',
      };
  }
}

/**
 * Normalises a HARDCORE table's column definitions:
 * - Supplies default Rate / Trips / Amount columns for legacy tables without config.
 * - Preserves custom column IDs, labels, types, and user-defined column order.
 * - Guarantees built-in Rate, Trips, and Amount columns always exist with their
 *   locked calculation roles and compatible types (never deleted or duplicated).
 */
export function normalizeHardcoreColumns(raw?: HardcoreColumn[] | null): HardcoreColumn[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return createDefaultHardcoreColumns();
  }

  const seenIds = new Set<string>();
  const seenRoles = new Set<HardcoreBuiltInColumnRole>();
  const result: HardcoreColumn[] = [];

  for (const col of raw) {
    if (!col) continue;

    let inferredRole: HardcoreBuiltInColumnRole | undefined = col.builtInRole;
    if (!inferredRole) {
      if (col.id === HARDCORE_RATE_COL_ID) inferredRole = 'rate';
      else if (col.id === HARDCORE_TRIPS_COL_ID) inferredRole = 'trips';
      else if (col.id === HARDCORE_AMOUNT_COL_ID) inferredRole = 'amount';
    }

    if (inferredRole === 'rate' || inferredRole === 'trips' || inferredRole === 'amount') {
      if (seenRoles.has(inferredRole)) continue;
      const template = getBuiltInTemplate(inferredRole);
      const label = String(col.label ?? '').trim() || template.label;
      seenRoles.add(inferredRole);
      seenIds.add(template.id);
      result.push({
        id: template.id,
        label,
        type: template.type,
        builtInRole: inferredRole,
      });
      continue;
    }

    const id = String(col.id ?? '').trim();
    if (!id || seenIds.has(id)) continue;
    const type: ArtisanColumnType = VALID_CUSTOM_TYPES.includes(col.type)
      ? col.type
      : 'text';
    seenIds.add(id);
    result.push({
      id,
      label: String(col.label ?? '').trim() || `Column ${result.length + 1}`,
      type,
    });
  }

  // Re-attach any missing built-in calculation columns safely
  for (const role of ['rate', 'trips', 'amount'] as HardcoreBuiltInColumnRole[]) {
    if (!seenRoles.has(role)) {
      result.push(getBuiltInTemplate(role));
    }
  }

  return result;
}

/**
 * Returns true if the column contributes to HARDCORE financial totals.
 * Only the built-in calculated Amount column and custom Amount columns count.
 * Built-in Rate (unit rate), Trips, and custom Text/Date/Number columns are excluded.
 */
export function isHardcoreFinancialTotalColumn(col: HardcoreColumn): boolean {
  if (col.builtInRole === 'amount') return true;
  if (col.builtInRole === 'rate' || col.builtInRole === 'trips') return false;
  return col.type === 'amount';
}

/**
 * Validates Rate: must be a valid non-negative monetary value.
 */
export function parseHardcoreRate(
  raw: string | number
): { value: number | null; error?: string } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      return { value: null, error: 'Rate must be a non-negative monetary amount.' };
    }
    return { value: roundMoney(raw) };
  }
  const cleaned = String(raw ?? '').trim().replace(/[₦,\s]/g, '');
  if (!cleaned) {
    return { value: null, error: 'Rate is required.' };
  }
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { value: null, error: 'Enter a valid numeric Rate.' };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { value: null, error: 'Rate cannot be negative.' };
  }
  return { value: roundMoney(parsed) };
}

/**
 * Validates Trips: must be a valid non-negative whole number (integer).
 */
export function parseHardcoreTrips(
  raw: string | number
): { value: number | null; error?: string } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || !Number.isInteger(raw)) {
      return { value: null, error: 'Trips must be a non-negative whole number.' };
    }
    return { value: raw };
  }
  const cleaned = String(raw ?? '').trim().replace(/[,\s]/g, '');
  if (!cleaned) {
    return { value: null, error: 'Trips is required.' };
  }
  if (!/^\d+$/.test(cleaned)) {
    return { value: null, error: 'Trips must be a non-negative whole number.' };
  }
  const parsed = Number(cleaned);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return { value: null, error: 'Trips must be a valid non-negative whole number.' };
  }
  return { value: parsed };
}

/**
 * Authoritative HARDCORE row calculation: Amount = Rate × Trips.
 * Uses the application's existing calculateAmount helper for monetary precision.
 */
export function calculateHardcoreRowAmount(rate: number, trips: number): number {
  const safeRate = Number.isFinite(rate) && rate >= 0 ? rate : 0;
  const safeTrips =
    Number.isFinite(trips) && trips >= 0 && Number.isInteger(trips) ? trips : 0;
  return roundMoney(calculateAmount(safeRate, safeTrips));
}

/**
 * Sums all calculated HARDCORE base row amounts (recomputing from Rate × Trips for safety).
 */
export function calculateHardcoreTotal(entries: HardcoreEntry[]): number {
  const sum = (entries || []).reduce((acc, entry) => {
    const rowAmt = calculateHardcoreRowAmount(Number(entry?.rate), Number(entry?.trips));
    return acc + rowAmt;
  }, 0);
  return roundMoney(sum);
}

/**
 * Inspects existing custom column cell values before changing a custom column's type.
 * Mirrors the Artisan column-type inspection pattern without deleting any values.
 */
export function inspectHardcoreColumnTypeChange(
  entries: HardcoreEntry[],
  columnId: string,
  targetType: ArtisanColumnType
): { totalNonEmpty: number; incompatibleCount: number } {
  let totalNonEmpty = 0;
  let incompatibleCount = 0;
  for (const entry of entries || []) {
    const val = entry.customValues?.[columnId];
    if (val === null || val === undefined || String(val).trim() === '') continue;
    totalNonEmpty += 1;
    if (!isValueCompatibleWithColumnType(val, targetType)) {
      incompatibleCount += 1;
    }
  }
  return { totalNonEmpty, incompatibleCount };
}

/**
 * Formats any HARDCORE cell value (built-in or custom) for preview tables, PDF, and DOCX exports.
 */
export function formatHardcoreCellDisplay(
  entry: HardcoreEntry,
  col: HardcoreColumn
): string {
  if (col.builtInRole === 'rate') {
    return formatNaira(Number(entry?.rate) || 0);
  }
  if (col.builtInRole === 'trips') {
    const rawTrips = Number(entry?.trips);
    return Number.isFinite(rawTrips) && rawTrips >= 0 ? String(Math.floor(rawTrips)) : '0';
  }
  if (col.builtInRole === 'amount') {
    return formatNaira(calculateHardcoreRowAmount(Number(entry?.rate), Number(entry?.trips)));
  }
  return formatArtisanCellDisplay(entry?.customValues?.[col.id], col.type);
}

/**
 * Calculates full HARDCORE totals across built-in calculated Amount and any custom Amount columns.
 * - Built-in Rate (unit rate), Trips, and custom Text/Date/Number columns are strictly excluded.
 * - Preserves configured column order for Subtotals rendering.
 */
export function calculateHardcoreTableTotals(table: HardcoreTable): HardcoreTableTotals {
  const columns = normalizeHardcoreColumns(table.columns);
  const entries = table.entries || [];
  const baseAmountTotal = calculateHardcoreTotal(entries);
  const totalTrips = entries.reduce((sum, e) => {
    const t = Number(e?.trips);
    return Number.isInteger(t) && t > 0 ? sum + t : sum;
  }, 0);

  const amountColumnTotals: HardcoreAmountColumnTotal[] = [];
  const customAmountTotals: HardcoreAmountColumnTotal[] = [];

  for (const col of columns) {
    if (!isHardcoreFinancialTotalColumn(col)) continue;
    if (col.builtInRole === 'amount') {
      amountColumnTotals.push({
        columnId: col.id,
        label: col.label,
        total: baseAmountTotal,
        incompatibleCount: 0,
        isBuiltInAmount: true,
      });
    } else {
      let sum = 0;
      let incompatibleCount = 0;
      for (const entry of entries) {
        const { numeric, isEmpty } = parseArtisanNumericValue(entry.customValues?.[col.id]);
        if (isEmpty) continue;
        if (numeric === null) {
          incompatibleCount += 1;
          continue;
        }
        sum += numeric;
      }
      const item: HardcoreAmountColumnTotal = {
        columnId: col.id,
        label: col.label,
        total: roundMoney(sum),
        incompatibleCount,
        isBuiltInAmount: false,
      };
      amountColumnTotals.push(item);
      customAmountTotals.push(item);
    }
  }

  const overallTotal = roundMoney(
    amountColumnTotals.reduce((acc, c) => acc + c.total, 0)
  );

  return {
    tableId: table.id,
    tableCode: table.code,
    tableName: table.name,
    siteName: table.siteName,
    entryCount: entries.length,
    totalTrips,
    baseAmountTotal,
    customAmountTotals,
    amountColumnTotals,
    hasMultipleAmountColumns: amountColumnTotals.length > 1,
    overallTotal,
  };
}

/**
 * Computes safe merged-cell spans for HARDCORE footer rows:
 * - Subtotals row (shown only when multiple financial-total columns exist):
 *   Merges S/N plus all leading non-total columns right before the first
 *   financial-total column so no monetary subtotal is ever covered or hidden.
 * - TOTAL row: merges all columns except the final column into one
 *   right-aligned label cell, leaving the final cell (span 1) for the overall total.
 */
export function getHardcoreFooterSpans(columns: HardcoreColumn[]): {
  subtotalsLabelColSpan: number;
  subtotalsStartColumnIndex: number;
  totalLabelColSpan: number;
} {
  const cols = columns || [];
  const firstTotalIdx = cols.findIndex((c) => isHardcoreFinancialTotalColumn(c));
  const leadingNonTotalCount = firstTotalIdx >= 0 ? firstTotalIdx : Math.min(1, cols.length);

  const subtotalsLabelColSpan = 1 + leadingNonTotalCount;
  const subtotalsStartColumnIndex = leadingNonTotalCount;
  const totalLabelColSpan = Math.max(1, cols.length);

  return {
    subtotalsLabelColSpan,
    subtotalsStartColumnIndex,
    totalLabelColSpan,
  };
}

/**
 * Builds a complete summary object for reusable consumption by future Overall Summary linking.
 * `total` equals base Amount (Rate × Trips) plus all custom Amount columns.
 */
export function calculateHardcoreSummary(table: HardcoreTable): HardcoreSummary {
  const totals = calculateHardcoreTableTotals(table);
  return {
    tableId: totals.tableId,
    tableCode: totals.tableCode,
    tableName: totals.tableName,
    siteName: totals.siteName,
    entryCount: totals.entryCount,
    totalTrips: totals.totalTrips,
    baseAmountTotal: totals.baseAmountTotal,
    customAmountTotals: totals.customAmountTotals,
    amountColumnCount: totals.amountColumnTotals.length,
    total: totals.overallTotal,
  };
}

/**
 * Reusable total accessor prepared for future Overall Summary linking.
 */
export function getHardcoreTableTotal(table: HardcoreTable): number {
  return calculateHardcoreTableTotals(table).overallTotal;
}
