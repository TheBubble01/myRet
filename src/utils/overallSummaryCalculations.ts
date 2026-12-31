import {
  ArtisanTable,
  CentralExpenditureTable,
  FundingBreakdown,
  HardcoreTable,
  OverallSitesRetirementTable,
  OverallSummary,
  OverallSummaryDateSupport,
  OverallSummaryExpenditureLink,
  OverallSummaryExpenditureSourceType,
  OverallSummaryFundingLink,
  PreparedOverallSummaryData,
  ResolvedExpenditureSource,
  ResolvedFundingSource,
} from '../types';
import { getArtisanTableOverallTotal } from './artisanCalculations';
import { getCentralExpenditureTableTotal } from './centralExpenditureCalculations';
import {
  calculateReceiptTotal,
  formatSignedNaira,
  roundMoney,
  sortReceiptsChronologically,
} from './fundingCalculations';
import { getHardcoreTableTotal, normalizeHardcoreColumns } from './hardcoreCalculations';
import { getOverallSitesRetirementTotal } from './overallSitesCalculations';
import { formatDisplayDate } from './reportData';

// Stage 6 presentation palette: crisp white table surfaces with thin borders and Executive Summary monetary accents
export const OVERALL_SUMMARY_COLORS = {
  bannerBg: '1B365D',
  headingText: '1B365D',
  tableBg: 'FFFFFF',
  execLabelBg: 'FFFFFF',
  fundsReceivedText: '00B050',
  expenditureText: 'FF0000',
  balanceText: '0070C0',
  tableHeaderBg: 'FFFFFF',
  rowEvenBg: 'FFFFFF',
  rowOddBg: 'FFFFFF',
  totalRowBg: 'FFFFFF',
  borderHex: 'CBD5E1',
  totalBorderHex: '64748B',
} as const;

export const EXPENDITURE_SOURCE_TYPE_LABELS: Record<OverallSummaryExpenditureSourceType, string> = {
  overall_sites_retirement: 'Overall Sites Retirement',
  artisan: 'Artisan',
  central_expenditure: 'Central Expenditure',
  supply: 'Supply',
};

/**
 * Generates a human-friendly Overall Summary code: OSM-XXXXXX
 * Excludes ambiguous characters: 0, O, 1, I, L.
 */
export function generateOverallSummaryCode(): string {
  const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return `OSM-${result}`;
}

export function getExpenditureLinkKey(
  sourceType: OverallSummaryExpenditureSourceType,
  sourceId: string
): string {
  return `${sourceType}:${sourceId}`;
}

/**
 * Deduplicates expenditure links by canonical (sourceType, sourceId) while preserving order.
 */
export function deduplicateExpenditureLinks(
  links: OverallSummaryExpenditureLink[] | undefined | null
): OverallSummaryExpenditureLink[] {
  const seen = new Set<string>();
  const result: OverallSummaryExpenditureLink[] = [];
  for (const link of links || []) {
    if (!link || !link.sourceId || !link.sourceType) continue;
    const validTypes: OverallSummaryExpenditureSourceType[] = [
      'overall_sites_retirement',
      'artisan',
      'central_expenditure',
      'supply',
    ];
    if (!validTypes.includes(link.sourceType)) continue;
    const key = getExpenditureLinkKey(link.sourceType, link.sourceId);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      sourceType: link.sourceType,
      sourceId: link.sourceId,
      addedAt: link.addedAt || new Date().toISOString(),
      cachedName: link.cachedName,
      cachedCode: link.cachedCode,
    });
  }
  return result;
}

/**
 * Deduplicates Admin funding links by stable fundingId while preserving order.
 */
export function deduplicateFundingLinks(
  links: OverallSummaryFundingLink[] | undefined | null
): OverallSummaryFundingLink[] {
  const seen = new Set<string>();
  const result: OverallSummaryFundingLink[] = [];
  for (const link of links || []) {
    if (!link || !link.fundingId) continue;
    if (seen.has(link.fundingId)) continue;
    seen.add(link.fundingId);
    result.push({
      fundingId: link.fundingId,
      addedAt: link.addedAt || new Date().toISOString(),
      cachedName: link.cachedName,
      cachedCode: link.cachedCode,
    });
  }
  return result;
}

/**
 * Attempts to normalize a raw cell/entry date into canonical YYYY-MM-DD without inventing dates.
 * Returns null if blank or not reliably parseable.
 */
export function tryParseCanonicalDate(raw: string | number | undefined | null): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const ymd = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|T|\s)/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  // DD/MM/YYYY
  const dmy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

function isDateWithinRange(dateStr: string, startDate?: string, endDate?: string): boolean {
  if (startDate && dateStr < startDate) return false;
  if (endDate && dateStr > endDate) return false;
  return true;
}

export interface OverallSummarySourcePools {
  overallSitesTables: OverallSitesRetirementTable[];
  artisanTables: ArtisanTable[];
  centralExpenditureTables: CentralExpenditureTable[];
  supplyTables: HardcoreTable[];
  fundingBreakdowns: FundingBreakdown[];
  adminOwnerId?: string; // When provided, restricts eligible Admin funding breakdowns to this Admin owner
}

/**
 * Resolves a single Artisan table's date support and period/cumulative totals
 * by delegating strictly to Stage 3's getArtisanTableOverallTotal helper.
 */
function evaluateArtisanDates(
  table: ArtisanTable,
  allTimeTotal: number,
  startDate?: string,
  endDate?: string
): {
  dateSupport: OverallSummaryDateSupport;
  dateNote?: string;
  periodTotal: number | null;
  cumulativeTotal: number | null;
} {
  const rows = table.rows || [];
  const hasDateRange = Boolean(startDate || endDate);

  if (rows.length === 0) {
    return {
      dateSupport: 'dated',
      periodTotal: 0,
      cumulativeTotal: 0,
    };
  }

  const dateCol = (table.columns || []).find((c) => c.type === 'date');
  if (!dateCol) {
    return {
      dateSupport: 'undated',
      dateNote: 'Artisan table has no Date column; cannot filter reliably by date.',
      periodTotal: hasDateRange ? null : allTimeTotal,
      cumulativeTotal: endDate ? null : allTimeTotal,
    };
  }

  const datedRows: Array<{ row: ArtisanTable['rows'][number]; isoDate: string }> = [];
  let missingDateCount = 0;

  for (const row of rows) {
    const parsed = tryParseCanonicalDate(row.values?.[dateCol.id]);
    if (!parsed) {
      missingDateCount += 1;
    } else {
      datedRows.push({ row, isoDate: parsed });
    }
  }

  if (missingDateCount > 0) {
    return {
      dateSupport: datedRows.length > 0 ? 'partial' : 'undated',
      dateNote: `${missingDateCount} row(s) lack a valid transaction date in "${dateCol.label}".`,
      periodTotal: hasDateRange ? null : allTimeTotal,
      cumulativeTotal: endDate ? null : allTimeTotal,
    };
  }

  const periodRows = datedRows
    .filter((r) => isDateWithinRange(r.isoDate, startDate, endDate))
    .map((r) => r.row);
  const cumulativeRows = datedRows
    .filter((r) => isDateWithinRange(r.isoDate, undefined, endDate))
    .map((r) => r.row);

  return {
    dateSupport: 'dated',
    periodTotal: hasDateRange
      ? getArtisanTableOverallTotal({ ...table, rows: periodRows })
      : allTimeTotal,
    cumulativeTotal: endDate
      ? getArtisanTableOverallTotal({ ...table, rows: cumulativeRows })
      : allTimeTotal,
  };
}

/**
 * Resolves a single Central Expenditure table's date support and period/cumulative totals
 * by delegating strictly to Stage 4's getCentralExpenditureTableTotal helper.
 */
function evaluateCentralExpenditureDates(
  table: CentralExpenditureTable,
  allTimeTotal: number,
  startDate?: string,
  endDate?: string
): {
  dateSupport: OverallSummaryDateSupport;
  dateNote?: string;
  periodTotal: number | null;
  cumulativeTotal: number | null;
} {
  const entries = table.entries || [];
  const hasDateRange = Boolean(startDate || endDate);

  if (entries.length === 0) {
    return {
      dateSupport: 'dated',
      periodTotal: 0,
      cumulativeTotal: 0,
    };
  }

  const datedEntries: Array<{ entry: CentralExpenditureTable['entries'][number]; isoDate: string }> = [];
  let missingDateCount = 0;

  for (const entry of entries) {
    const parsed = tryParseCanonicalDate(entry.date);
    if (!parsed) {
      missingDateCount += 1;
    } else {
      datedEntries.push({ entry, isoDate: parsed });
    }
  }

  if (missingDateCount > 0) {
    return {
      dateSupport: datedEntries.length > 0 ? 'partial' : 'undated',
      dateNote: `${missingDateCount} entry(ies) lack a valid transaction date.`,
      periodTotal: hasDateRange ? null : allTimeTotal,
      cumulativeTotal: endDate ? null : allTimeTotal,
    };
  }

  const periodEntries = datedEntries
    .filter((e) => isDateWithinRange(e.isoDate, startDate, endDate))
    .map((e) => e.entry);
  const cumulativeEntries = datedEntries
    .filter((e) => isDateWithinRange(e.isoDate, undefined, endDate))
    .map((e) => e.entry);

  return {
    dateSupport: 'dated',
    periodTotal: hasDateRange
      ? getCentralExpenditureTableTotal({ ...table, entries: periodEntries })
      : allTimeTotal,
    cumulativeTotal: endDate
      ? getCentralExpenditureTableTotal({ ...table, entries: cumulativeEntries })
      : allTimeTotal,
  };
}

/**
 * Resolves a single Supply (Hardcore) table's date support and period/cumulative totals
 * by delegating strictly to Stage 4's getHardcoreTableTotal helper.
 * Default Supply tables do not have a transaction date column unless a custom Date column was added.
 */
function evaluateSupplyDates(
  table: HardcoreTable,
  allTimeTotal: number,
  startDate?: string,
  endDate?: string
): {
  dateSupport: OverallSummaryDateSupport;
  dateNote?: string;
  periodTotal: number | null;
  cumulativeTotal: number | null;
} {
  const entries = table.entries || [];
  const hasDateRange = Boolean(startDate || endDate);

  if (entries.length === 0) {
    return {
      dateSupport: 'dated',
      periodTotal: 0,
      cumulativeTotal: 0,
    };
  }

  const cols = normalizeHardcoreColumns(table.columns);
  const customDateCol = cols.find((c) => !c.builtInRole && c.type === 'date');

  if (!customDateCol) {
    return {
      dateSupport: 'undated',
      dateNote: 'Supply table has no transaction date column; cannot filter reliably by date.',
      periodTotal: hasDateRange ? null : allTimeTotal,
      cumulativeTotal: endDate ? null : allTimeTotal,
    };
  }

  const datedEntries: Array<{ entry: HardcoreTable['entries'][number]; isoDate: string }> = [];
  let missingDateCount = 0;

  for (const entry of entries) {
    const parsed = tryParseCanonicalDate(entry.customValues?.[customDateCol.id]);
    if (!parsed) {
      missingDateCount += 1;
    } else {
      datedEntries.push({ entry, isoDate: parsed });
    }
  }

  if (missingDateCount > 0) {
    return {
      dateSupport: datedEntries.length > 0 ? 'partial' : 'undated',
      dateNote: `${missingDateCount} supply row(s) lack a valid date in "${customDateCol.label}".`,
      periodTotal: hasDateRange ? null : allTimeTotal,
      cumulativeTotal: endDate ? null : allTimeTotal,
    };
  }

  const periodEntries = datedEntries
    .filter((e) => isDateWithinRange(e.isoDate, startDate, endDate))
    .map((e) => e.entry);
  const cumulativeEntries = datedEntries
    .filter((e) => isDateWithinRange(e.isoDate, undefined, endDate))
    .map((e) => e.entry);

  return {
    dateSupport: 'dated',
    periodTotal: hasDateRange
      ? getHardcoreTableTotal({ ...table, entries: periodEntries })
      : allTimeTotal,
    cumulativeTotal: endDate
      ? getHardcoreTableTotal({ ...table, entries: cumulativeEntries })
      : allTimeTotal,
  };
}

/**
 * Resolves all manually linked expenditure tables using existing Stage 3-5 total accessors.
 * - Prevents duplicate inclusion via canonical (sourceType, sourceId).
 * - Flags deleted/unavailable sources explicitly instead of silently treating them as confirmed zero expenses.
 * - Never includes Disbursements, individual Retirements, or Funding Receipts.
 */
export function resolveLinkedExpenditureSources(
  links: OverallSummaryExpenditureLink[],
  pools: OverallSummarySourcePools,
  startDate?: string,
  endDate?: string
): ResolvedExpenditureSource[] {
  const uniqueLinks = deduplicateExpenditureLinks(links);
  const hasDateRange = Boolean(startDate || endDate);

  const osrMap = new Map((pools.overallSitesTables || []).map((t) => [t.id, t]));
  const artMap = new Map((pools.artisanTables || []).map((t) => [t.id, t]));
  const cenMap = new Map((pools.centralExpenditureTables || []).map((t) => [t.id, t]));
  const supMap = new Map((pools.supplyTables || []).map((t) => [t.id, t]));

  return uniqueLinks.map((link): ResolvedExpenditureSource => {
    const key = getExpenditureLinkKey(link.sourceType, link.sourceId);
    const typeLabel = EXPENDITURE_SOURCE_TYPE_LABELS[link.sourceType];

    if (link.sourceType === 'overall_sites_retirement') {
      const table = osrMap.get(link.sourceId);
      if (!table) {
        return {
          key,
          sourceType: link.sourceType,
          sourceTypeLabel: typeLabel,
          sourceId: link.sourceId,
          code: link.cachedCode || 'Missing',
          name: link.cachedName || 'Unavailable Overall Sites Retirement',
          status: 'missing',
          allTimeTotal: 0,
          dateSupport: 'undated',
          dateNote: 'Linked source table was deleted or is unavailable.',
          periodTotal: null,
          cumulativeTotal: null,
        };
      }
      const allTimeTotal = getOverallSitesRetirementTotal(table);
      return {
        key,
        sourceType: link.sourceType,
        sourceTypeLabel: typeLabel,
        sourceId: table.id,
        code: table.code,
        name: table.name || 'Overall Sites Retirement',
        status: 'resolved',
        allTimeTotal,
        // Stage 5 Overall Sites Retirement holds manually entered category subtotals without transaction dates
        dateSupport: 'undated',
        dateNote: 'Overall Sites Retirement contains undated manual category subtotals.',
        periodTotal: hasDateRange ? null : allTimeTotal,
        cumulativeTotal: endDate ? null : allTimeTotal,
      };
    }

    if (link.sourceType === 'artisan') {
      const table = artMap.get(link.sourceId);
      if (!table) {
        return {
          key,
          sourceType: link.sourceType,
          sourceTypeLabel: typeLabel,
          sourceId: link.sourceId,
          code: link.cachedCode || 'Missing',
          name: link.cachedName || 'Unavailable Artisan Table',
          status: 'missing',
          allTimeTotal: 0,
          dateSupport: 'undated',
          dateNote: 'Linked source table was deleted or is unavailable.',
          periodTotal: null,
          cumulativeTotal: null,
        };
      }
      const allTimeTotal = getArtisanTableOverallTotal(table);
      const dateEval = evaluateArtisanDates(table, allTimeTotal, startDate, endDate);
      return {
        key,
        sourceType: link.sourceType,
        sourceTypeLabel: typeLabel,
        sourceId: table.id,
        code: table.code,
        name: table.name || 'Artisan',
        siteName: table.siteName || undefined,
        status: 'resolved',
        allTimeTotal,
        ...dateEval,
      };
    }

    if (link.sourceType === 'central_expenditure') {
      const table = cenMap.get(link.sourceId);
      if (!table) {
        return {
          key,
          sourceType: link.sourceType,
          sourceTypeLabel: typeLabel,
          sourceId: link.sourceId,
          code: link.cachedCode || 'Missing',
          name: link.cachedName || 'Unavailable Central Expenditure',
          status: 'missing',
          allTimeTotal: 0,
          dateSupport: 'undated',
          dateNote: 'Linked source table was deleted or is unavailable.',
          periodTotal: null,
          cumulativeTotal: null,
        };
      }
      const allTimeTotal = getCentralExpenditureTableTotal(table);
      const dateEval = evaluateCentralExpenditureDates(table, allTimeTotal, startDate, endDate);
      return {
        key,
        sourceType: link.sourceType,
        sourceTypeLabel: typeLabel,
        sourceId: table.id,
        code: table.code,
        name: table.name || 'Central Expenditure',
        siteName: table.siteName || undefined,
        status: 'resolved',
        allTimeTotal,
        ...dateEval,
      };
    }

    // supply (HardcoreTable)
    const table = supMap.get(link.sourceId);
    if (!table) {
      return {
        key,
        sourceType: 'supply',
        sourceTypeLabel: typeLabel,
        sourceId: link.sourceId,
        code: link.cachedCode || 'Missing',
        name: link.cachedName || 'Unavailable Supply Table',
        status: 'missing',
        allTimeTotal: 0,
        dateSupport: 'undated',
        dateNote: 'Linked source table was deleted or is unavailable.',
        periodTotal: null,
        cumulativeTotal: null,
      };
    }
    const allTimeTotal = getHardcoreTableTotal(table);
    const dateEval = evaluateSupplyDates(table, allTimeTotal, startDate, endDate);
    return {
      key,
      sourceType: 'supply',
      sourceTypeLabel: typeLabel,
      sourceId: table.id,
      code: table.code,
      name: table.name || 'Supply',
      siteName: table.siteName || undefined,
      status: 'resolved',
      allTimeTotal,
      ...dateEval,
    };
  });
}

/**
 * Resolves manually linked Admin company Funds Received Breakdowns.
 * Strictly enforces Stage 1 separation:
 * - Only breakdowns with scope === 'admin' (and matching adminOwnerId when supplied) contribute.
 * - Site Engineer funding breakdowns are strictly excluded and never added to Admin funding totals.
 * - Deduplicates by fundingId so each breakdown counts at most once per summary.
 */
export function resolveLinkedAdminFundingSources(
  links: OverallSummaryFundingLink[],
  allBreakdowns: FundingBreakdown[],
  adminOwnerId?: string,
  startDate?: string,
  endDate?: string
): ResolvedFundingSource[] {
  const uniqueLinks = deduplicateFundingLinks(links);
  const breakdownMap = new Map((allBreakdowns || []).map((b) => [b.id, b]));

  return uniqueLinks.map((link): ResolvedFundingSource => {
    const fb = breakdownMap.get(link.fundingId);
    if (!fb) {
      return {
        fundingId: link.fundingId,
        code: link.cachedCode || 'Missing',
        name: link.cachedName || 'Unavailable Funding Breakdown',
        status: 'missing',
        receipts: [],
        periodReceipts: [],
        cumulativeReceipts: [],
        allTimeTotal: 0,
        periodTotal: 0,
        cumulativeTotal: 0,
      };
    }

    // Strict separation: never include Site Engineer ('site') funding or another user's funding
    if (fb.scope !== 'admin' || (adminOwnerId && fb.ownerId && fb.ownerId !== adminOwnerId)) {
      return {
        fundingId: fb.id,
        code: fb.code,
        name: fb.name,
        siteName: fb.siteName || undefined,
        status: 'non_admin_excluded',
        receipts: [],
        periodReceipts: [],
        cumulativeReceipts: [],
        allTimeTotal: 0,
        periodTotal: 0,
        cumulativeTotal: 0,
      };
    }

    const sorted = sortReceiptsChronologically(fb.receipts || []);
    const periodReceipts = sorted.filter((r) => isDateWithinRange(r.date, startDate, endDate));
    const cumulativeReceipts = sorted.filter((r) => isDateWithinRange(r.date, undefined, endDate));

    return {
      fundingId: fb.id,
      code: fb.code,
      name: fb.name || 'Company Funding Breakdown',
      siteName: fb.siteName || undefined,
      status: 'resolved',
      receipts: sorted,
      periodReceipts,
      cumulativeReceipts,
      allTimeTotal: calculateReceiptTotal(sorted),
      periodTotal: calculateReceiptTotal(sorted, startDate, endDate),
      cumulativeTotal: calculateReceiptTotal(sorted, undefined, endDate),
    };
  });
}

/**
 * Formats a human-readable reporting period label.
 */
export function buildOverallSummaryPeriodLabel(startDate?: string, endDate?: string): string {
  if (startDate && endDate) {
    return `${formatDisplayDate(startDate)} to ${formatDisplayDate(endDate)}`;
  }
  if (startDate) {
    return `From ${formatDisplayDate(startDate)}`;
  }
  if (endDate) {
    return `Up to ${formatDisplayDate(endDate)}`;
  }
  return 'All Linked Records (Full Period)';
}

/**
 * Single authoritative calculation and report-preparation helper for Overall Summary
 * and Executive Summary. Consumed identically by the Admin UI, PDF export, and DOCX export.
 *
 * Rules:
 * - Grand Total = Sum of unique resolved linked expenditure table totals (Stage 3-5 accessors).
 * - Total Funds Received = Sum of unique resolved linked Admin Funds Received Breakdowns.
 * - Difference (Balance) = Total Funds Received − Total Expenditure (signed; negatives preserved).
 * - Period & Cumulative figures never invent dates or silently assign undated sources to a period.
 */
export function prepareOverallSummaryData(params: {
  summary: OverallSummary;
  pools: OverallSummarySourcePools;
  startDate?: string;
  endDate?: string;
}): PreparedOverallSummaryData {
  const { summary, pools, startDate, endDate } = params;
  const cleanStart = startDate?.trim() || undefined;
  const cleanEnd = endDate?.trim() || undefined;
  const hasDateRange = Boolean(cleanStart || cleanEnd);

  const expenditureRows = resolveLinkedExpenditureSources(
    summary.expenditureLinks || [],
    pools,
    cleanStart,
    cleanEnd
  );

  const fundingSources = resolveLinkedAdminFundingSources(
    summary.fundingLinks || [],
    pools.fundingBreakdowns || [],
    pools.adminOwnerId || summary.ownerId || undefined,
    cleanStart,
    cleanEnd
  );

  const resolvedExpenditure = expenditureRows.filter((r) => r.status === 'resolved');
  const missingExpenditureCount = expenditureRows.filter((r) => r.status === 'missing').length;
  const resolvedFunding = fundingSources.filter((f) => f.status === 'resolved');
  const missingFundingCount = fundingSources.filter((f) => f.status === 'missing').length;
  const excludedNonAdminFundingCount = fundingSources.filter(
    (f) => f.status === 'non_admin_excluded'
  ).length;

  const undatedExpenditureSources = resolvedExpenditure.filter(
    (r) => r.dateSupport !== 'dated'
  );

  // All-time (complete) totals
  const totalFundsReceived = roundMoney(
    resolvedFunding.reduce((acc, f) => acc + f.allTimeTotal, 0)
  );
  const totalExpenditure = roundMoney(
    resolvedExpenditure.reduce((acc, e) => acc + e.allTimeTotal, 0)
  );
  const differenceBalance = roundMoney(totalFundsReceived - totalExpenditure);

  // Period totals (within [cleanStart, cleanEnd])
  const periodFundsReceived = roundMoney(
    resolvedFunding.reduce((acc, f) => acc + f.periodTotal, 0)
  );
  const periodDatedExpenditure = roundMoney(
    resolvedExpenditure.reduce((acc, e) => acc + (e.periodTotal !== null ? e.periodTotal : 0), 0)
  );

  const canCalculateReliablePeriodBalance =
    !hasDateRange || undatedExpenditureSources.length === 0;
  const periodTotalExpenditure = canCalculateReliablePeriodBalance
    ? hasDateRange
      ? periodDatedExpenditure
      : totalExpenditure
    : null;
  const periodDifferenceBalance =
    periodTotalExpenditure !== null
      ? roundMoney(periodFundsReceived - periodTotalExpenditure)
      : null;

  // Cumulative totals (up to cleanEnd; all linked records if no cleanEnd)
  const cumulativeFundsReceived = roundMoney(
    resolvedFunding.reduce((acc, f) => acc + f.cumulativeTotal, 0)
  );
  const cumulativeDatedExpenditure = roundMoney(
    resolvedExpenditure.reduce(
      (acc, e) => acc + (e.cumulativeTotal !== null ? e.cumulativeTotal : 0),
      0
    )
  );

  const canCalculateReliableCumulativeBalance =
    !cleanEnd || undatedExpenditureSources.length === 0;
  const cumulativeTotalExpenditure = canCalculateReliableCumulativeBalance
    ? cleanEnd
      ? cumulativeDatedExpenditure
      : totalExpenditure
    : null;
  const cumulativeDifferenceBalance =
    cumulativeTotalExpenditure !== null
      ? roundMoney(cumulativeFundsReceived - cumulativeTotalExpenditure)
      : null;

  let dateLimitationNotice: string | null = null;
  if (hasDateRange && undatedExpenditureSources.length > 0) {
    const names = undatedExpenditureSources
      .map((s) => `${s.name} (${s.sourceTypeLabel})`)
      .join(', ');
    dateLimitationNotice =
      `Date filtering cannot be applied reliably to undated source(s): ${names}. ` +
      `Those totals are excluded from dated period/cumulative figures rather than guessing dates. ` +
      `Clear the date filter to view the complete all-records balance.`;
  }

  // Authoritative active display figures:
  // - No date range -> all-time figures.
  // - Date range active & all sources dated -> exact period figures.
  // - Date range active & undated sources exist -> show complete all-records totals as primary
  //   reference while exposing dated period/cumulative figures + limitation notice explicitly.
  const usePeriodAsActive = hasDateRange && canCalculateReliablePeriodBalance;
  const activeFundsReceived = usePeriodAsActive ? periodFundsReceived : totalFundsReceived;
  const activeExpenditure = usePeriodAsActive
    ? (periodTotalExpenditure ?? totalExpenditure)
    : totalExpenditure;
  const activeDifferenceBalance = usePeriodAsActive
    ? (periodDifferenceBalance ?? differenceBalance)
    : differenceBalance;
  const activeScopeLabel = usePeriodAsActive
    ? `Period (${buildOverallSummaryPeriodLabel(cleanStart, cleanEnd)})`
    : hasDateRange
      ? 'All Linked Records (Undated Sources Present)'
      : 'All Linked Records';

  return {
    summary,
    hasDateRange,
    startDate: cleanStart,
    endDate: cleanEnd,
    periodLabel: buildOverallSummaryPeriodLabel(cleanStart, cleanEnd),
    expenditureRows,
    fundingSources,
    missingExpenditureCount,
    missingFundingCount,
    excludedNonAdminFundingCount,
    undatedExpenditureSources,
    canCalculateReliablePeriodBalance,
    canCalculateReliableCumulativeBalance,
    dateLimitationNotice,
    totalFundsReceived,
    totalExpenditure,
    differenceBalance,
    periodFundsReceived,
    periodDatedExpenditure,
    periodTotalExpenditure,
    periodDifferenceBalance,
    cumulativeFundsReceived,
    cumulativeDatedExpenditure,
    cumulativeTotalExpenditure,
    cumulativeDifferenceBalance,
    activeFundsReceived,
    activeExpenditure,
    activeDifferenceBalance,
    activeScopeLabel,
  };
}

/**
 * Re-exports signed Naira formatter so Stage 6 consumers never accidentally use
 * non-negative formatNaira on Executive Summary balances.
 */
export { formatSignedNaira };
