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

// Stable built-in column identifiers (preserved for full compatibility with existing records)
export const HARDCORE_RATE_COL_ID = 'hardcore_rate';
export const HARDCORE_TRIPS_COL_ID = 'hardcore_trips';
export const HARDCORE_AMOUNT_COL_ID = 'hardcore_amount';

const VALID_CUSTOM_TYPES: ArtisanColumnType[] = ['text', 'date', 'number', 'amount'];

/**
 * Strips IEEE 754 floating-point drift from decimal quantities while preserving
 * exact entered values (e.g. 0.5, 1.25, 2.5, 10.75).
 */
export function roundQuantity(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round((value + Number.EPSILON) * 1e6) / 1e6;
}

/**
 * Formats a numeric Supply quantity cleanly without truncating decimals or adding
 * trailing zeros (e.g. 4 -> "4", 2.5 -> "2.5", 1.75 -> "1.75", 0.5 -> "0.5").
 */
export function formatQuantityDisplay(value: number | string | null | undefined): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return '0';
  const cleaned = roundQuantity(num);
  return cleaned.toLocaleString('en-NG', {
    useGrouping: true,
    maximumFractionDigits: 6,
  });
}

/**
 * Generates human-friendly Supply table code: HDC-XXXXXX (kept for compatibility with existing codes).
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
 * Default column structure for every new and legacy Supply table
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
      label: 'Quantity',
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
        label: 'Quantity',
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
 * Normalises a Supply table's column definitions:
 * - Supplies default Rate / Quantity / Amount columns for legacy tables without config.
 * - Upgrades the legacy default label "Trips" to "Quantity" automatically while
 *   preserving any user-customised label (e.g. "Bags", "Loads", "Cubic Metres").
 * - Preserves custom column IDs, labels, types, and user-defined column order.
 * - Guarantees built-in Rate, Quantity, and Amount columns always exist with their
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
      const rawLabel = String(col.label ?? '').trim();
      // Auto-display "Quantity" for the legacy default "Trips" label; preserve custom labels
      const label =
        inferredRole === 'trips' && (!rawLabel || rawLabel.toLowerCase() === 'trips')
          ? 'Quantity'
          : rawLabel || template.label;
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
 * Returns true if the column contributes to Supply financial totals.
 * Only the built-in calculated Amount column and custom Amount columns count.
 * Built-in Rate (unit rate), Quantity, and custom Text/Date/Number columns are excluded.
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
 * Validates Quantity: must be a valid non-negative whole or decimal number
 * (e.g. 0.5, 1.25, 2.5, 4, 10.75). Rejects blank, negative, and non-numeric values.
 */
export function parseHardcoreQuantity(
  raw: string | number
): { value: number | null; error?: string } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      return { value: null, error: 'Quantity must be a non-negative number.' };
    }
    return { value: roundQuantity(raw) };
  }
  const cleaned = String(raw ?? '').trim().replace(/[,\s]/g, '');
  if (!cleaned) {
    return { value: null, error: 'Quantity is required.' };
  }
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { value: null, error: 'Enter a valid numeric Quantity (decimals allowed).' };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { value: null, error: 'Quantity cannot be negative.' };
  }
  return { value: roundQuantity(parsed) };
}

/**
 * Backwards-compatible alias for parseHardcoreQuantity (now accepts decimals).
 */
export const parseHardcoreTrips = parseHardcoreQuantity;

/**
 * Authoritative Supply row calculation: Amount = Rate × Quantity.
 * Supports whole and fractional quantities (e.g. 0.5, 1.25, 2.5, 10.75)
 * without truncating or rounding Quantity, and applies shared monetary rounding
 * precision to the calculated Amount.
 */
export function calculateHardcoreRowAmount(rate: number, quantity: number): number {
  const safeRate = Number.isFinite(rate) && rate >= 0 ? rate : 0;
  const safeQty = Number.isFinite(quantity) && quantity >= 0 ? quantity : 0;
  return roundMoney(calculateAmount(safeRate, safeQty));
}

/**
 * Sums all calculated Supply base row amounts (recomputing from Rate × Quantity for safety).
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
 * Formats any Supply cell value (built-in or custom) for preview tables, PDF, and DOCX exports.
 */
export function formatHardcoreCellDisplay(
  entry: HardcoreEntry,
  col: HardcoreColumn
): string {
  if (col.builtInRole === 'rate') {
    return formatNaira(Number(entry?.rate) || 0);
  }
  if (col.builtInRole === 'trips') {
    return formatQuantityDisplay(entry?.trips);
  }
  if (col.builtInRole === 'amount') {
    return formatNaira(calculateHardcoreRowAmount(Number(entry?.rate), Number(entry?.trips)));
  }
  return formatArtisanCellDisplay(entry?.customValues?.[col.id], col.type);
}

/**
 * Calculates full Supply totals across built-in calculated Amount and any custom Amount columns.
 * - Built-in Rate (unit rate), Quantity, and custom Text/Date/Number columns are strictly excluded.
 * - Preserves configured column order for Subtotals rendering.
 */
export function calculateHardcoreTableTotals(table: HardcoreTable): HardcoreTableTotals {
  const columns = normalizeHardcoreColumns(table.columns);
  const entries = table.entries || [];
  const baseAmountTotal = calculateHardcoreTotal(entries);
  const totalTrips = roundQuantity(
    entries.reduce((sum, e) => {
      const q = Number(e?.trips);
      return Number.isFinite(q) && q > 0 ? sum + q : sum;
    }, 0)
  );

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
 * Computes safe merged-cell spans for Supply footer rows:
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
 * `total` equals base Amount (Rate × Quantity) plus all custom Amount columns.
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
