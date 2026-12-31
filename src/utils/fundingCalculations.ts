import {
  FundingBalanceSummary,
  FundingBreakdown,
  FundingReceipt,
  Retirement,
  RetirementTotals,
} from '../types';

/**
 * Generates human-friendly Funding Breakdown Code: FND-XXXXXX
 * Excludes ambiguous chars: 0, O, 1, I, L (matches generateRetirementCode convention).
 */
export function generateFundingCode(): string {
  const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 6; i++) {
    const randomIndex = Math.floor(Math.random() * chars.length);
    result += chars[randomIndex];
  }
  return `FND-${result}`;
}

/**
 * Normalizes a site/project name for consistent case-insensitive and whitespace-safe matching.
 */
export function normalizeSiteName(siteName?: string | null): string {
  if (!siteName) return '';
  return siteName.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Sorts receipt entries chronologically by date, then creation timestamp.
 */
export function sortReceiptsChronologically(receipts: FundingReceipt[]): FundingReceipt[] {
  return [...(receipts || [])].sort((a, b) => {
    const dateCmp = (a.date || '').localeCompare(b.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

/**
 * Rounds monetary values to 2 decimal places without floating-point drift.
 */
export function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Sums funding receipts optionally bounded by startDate and/or endDate (YYYY-MM-DD, inclusive).
 */
export function calculateReceiptTotal(
  receipts: FundingReceipt[],
  startDate?: string,
  endDate?: string
): number {
  let total = 0;
  for (const r of receipts || []) {
    if (!r) continue;
    if (startDate && r.date < startDate) continue;
    if (endDate && r.date > endDate) continue;
    total += Math.max(0, Number(r.amount) || 0);
  }
  return roundMoney(total);
}

/**
 * Returns whether a funding breakdown and a retirement are eligible to be manually linked.
 * Rules:
 * - Only 'site' scope funding breakdowns can link directly to retirements (Admin company
 *   funding stays separate for Stage 2 Disbursements and later Overall Summaries).
 * - Retirement must be active (not in trash).
 * - Normalized site name must match the retirement's normalized project name.
 */
export function checkFundingRetirementLinkEligibility(
  breakdown: Pick<FundingBreakdown, 'scope' | 'siteName' | 'linkedRetirementIds'>,
  retirement: Pick<Retirement, 'id' | 'project' | 'status'>
): { eligible: boolean; reason?: string } {
  if (breakdown.scope !== 'site') {
    return {
      eligible: false,
      reason: 'Admin company funding breakdowns cannot be linked directly to site retirements.',
    };
  }
  if (retirement.status === 'in_trash') {
    return {
      eligible: false,
      reason: 'Cannot link to a retirement in the Trash Bin.',
    };
  }
  const fundingSite = normalizeSiteName(breakdown.siteName);
  const retSite = normalizeSiteName(retirement.project);
  if (!fundingSite || !retSite) {
    return {
      eligible: false,
      reason: 'Both the funding breakdown and retirement must specify a site name.',
    };
  }
  if (fundingSite !== retSite) {
    return {
      eligible: false,
      reason: `Site mismatch: funding is for "${breakdown.siteName}" while retirement is for "${retirement.project}".`,
    };
  }
  if ((breakdown.linkedRetirementIds || []).includes(retirement.id)) {
    return {
      eligible: false,
      reason: 'This funding breakdown is already linked to the selected retirement.',
    };
  }
  return { eligible: true };
}

/**
 * Expands the connected component of linked site funding breakdowns and retirements
 * starting from either a funding breakdown ID or a retirement ID.
 * Uses deduplicated Sets so every breakdown and every retirement counts exactly ONCE.
 */
export function resolveLinkedFundingCluster(params: {
  allBreakdowns: FundingBreakdown[];
  allRetirements: Retirement[];
  seedFundingId?: string;
  seedRetirementId?: string;
}): {
  linkedBreakdowns: FundingBreakdown[];
  linkedRetirements: Retirement[];
} {
  const { allBreakdowns, allRetirements, seedFundingId, seedRetirementId } = params;

  const breakdownMap = new Map<string, FundingBreakdown>();
  for (const b of allBreakdowns) {
    if (b.scope === 'site') {
      breakdownMap.set(b.id, b);
    }
  }

  const retirementMap = new Map<string, Retirement>();
  for (const r of allRetirements) {
    if (r.status !== 'in_trash') {
      retirementMap.set(r.id, r);
    }
  }

  const visitedBreakdowns = new Set<string>();
  const visitedRetirements = new Set<string>();

  const fundingQueue: string[] = [];
  const retirementQueue: string[] = [];

  if (seedFundingId && breakdownMap.has(seedFundingId)) {
    visitedBreakdowns.add(seedFundingId);
    fundingQueue.push(seedFundingId);
  }
  if (seedRetirementId && retirementMap.has(seedRetirementId)) {
    visitedRetirements.add(seedRetirementId);
    retirementQueue.push(seedRetirementId);
  }

  // BFS across the many-to-many bipartite graph (site breakdowns <-> same-site retirements)
  while (fundingQueue.length > 0 || retirementQueue.length > 0) {
    while (fundingQueue.length > 0) {
      const fId = fundingQueue.shift()!;
      const fb = breakdownMap.get(fId);
      if (!fb) continue;
      for (const rId of fb.linkedRetirementIds || []) {
        const ret = retirementMap.get(rId);
        if (!ret) continue;
        // Enforce same-site boundary during traversal as a safety safeguard
        if (normalizeSiteName(fb.siteName) !== normalizeSiteName(ret.project)) continue;
        if (!visitedRetirements.has(rId)) {
          visitedRetirements.add(rId);
          retirementQueue.push(rId);
        }
      }
    }

    while (retirementQueue.length > 0) {
      const rId = retirementQueue.shift()!;
      const ret = retirementMap.get(rId);
      if (!ret) continue;
      for (const fb of breakdownMap.values()) {
        if (visitedBreakdowns.has(fb.id)) continue;
        if (!(fb.linkedRetirementIds || []).includes(rId)) continue;
        if (normalizeSiteName(fb.siteName) !== normalizeSiteName(ret.project)) continue;
        visitedBreakdowns.add(fb.id);
        fundingQueue.push(fb.id);
      }
    }
  }

  const linkedBreakdowns = Array.from(visitedBreakdowns)
    .map((id) => breakdownMap.get(id)!)
    .filter(Boolean);
  const linkedRetirements = Array.from(visitedRetirements)
    .map((id) => retirementMap.get(id)!)
    .filter(Boolean);

  return { linkedBreakdowns, linkedRetirements };
}

/**
 * Calculates shared funding, expenditure, and balance figures using existing
 * retirement expenditure calculations as the single source of truth.
 *
 * Formulas:
 * - Difference (Balance) = Total Funds Received − Combined Linked Expenditure
 * - Negative balances are preserved (never clamped to 0).
 * - Period figures: receipts & expenditure within [startDate, endDate].
 * - Cumulative figures: receipts & expenditure up to endDate (excluding records after endDate).
 * - Without a date range: all linked records are included in both period and cumulative figures.
 */
export function calculateFundingBalanceSummary(params: {
  linkedBreakdowns: FundingBreakdown[];
  linkedRetirements: Retirement[];
  getRetirementTotals: (retirementId: string, startDate?: string, endDate?: string) => RetirementTotals;
  selectedRetirementId?: string;
  startDate?: string;
  endDate?: string;
}): FundingBalanceSummary {
  const {
    linkedBreakdowns,
    linkedRetirements,
    getRetirementTotals,
    selectedRetirementId,
    startDate,
    endDate,
  } = params;

  // Deduplicate defensively by stable record ID
  const uniqueBreakdowns = Array.from(
    new Map(linkedBreakdowns.map((b) => [b.id, b])).values()
  );
  const uniqueRetirements = Array.from(
    new Map(linkedRetirements.map((r) => [r.id, r])).values()
  );

  const hasDateRange = Boolean(startDate || endDate);

  // Period totals (within [startDate, endDate])
  let periodFundsReceived = 0;
  for (const b of uniqueBreakdowns) {
    periodFundsReceived += calculateReceiptTotal(b.receipts, startDate, endDate);
  }
  periodFundsReceived = roundMoney(periodFundsReceived);

  let periodCombinedLinkedExpenditure = 0;
  let periodSelectedRetirementExpenditure = 0;
  for (const r of uniqueRetirements) {
    const exp = roundMoney(getRetirementTotals(r.id, startDate, endDate).generalTotal);
    periodCombinedLinkedExpenditure += exp;
    if (selectedRetirementId && r.id === selectedRetirementId) {
      periodSelectedRetirementExpenditure = exp;
    }
  }
  periodCombinedLinkedExpenditure = roundMoney(periodCombinedLinkedExpenditure);
  periodSelectedRetirementExpenditure = roundMoney(periodSelectedRetirementExpenditure);
  const periodDifferenceBalance = roundMoney(
    periodFundsReceived - periodCombinedLinkedExpenditure
  );

  // Cumulative totals (up to endDate; if no endDate, include all linked records)
  let cumulativeFundsReceived = 0;
  for (const b of uniqueBreakdowns) {
    cumulativeFundsReceived += calculateReceiptTotal(b.receipts, undefined, endDate);
  }
  cumulativeFundsReceived = roundMoney(cumulativeFundsReceived);

  let cumulativeCombinedLinkedExpenditure = 0;
  let cumulativeSelectedRetirementExpenditure = 0;
  for (const r of uniqueRetirements) {
    const exp = roundMoney(getRetirementTotals(r.id, undefined, endDate).generalTotal);
    cumulativeCombinedLinkedExpenditure += exp;
    if (selectedRetirementId && r.id === selectedRetirementId) {
      cumulativeSelectedRetirementExpenditure = exp;
    }
  }
  cumulativeCombinedLinkedExpenditure = roundMoney(cumulativeCombinedLinkedExpenditure);
  cumulativeSelectedRetirementExpenditure = roundMoney(cumulativeSelectedRetirementExpenditure);
  const cumulativeDifferenceBalance = roundMoney(
    cumulativeFundsReceived - cumulativeCombinedLinkedExpenditure
  );

  const scopes = new Set(uniqueBreakdowns.map((b) => b.scope));
  const scope: FundingBalanceSummary['scope'] =
    scopes.size === 1 ? Array.from(scopes)[0] : scopes.size === 0 ? 'site' : 'mixed';

  const siteName =
    uniqueBreakdowns[0]?.siteName ||
    uniqueRetirements[0]?.project ||
    '';

  return {
    scope,
    siteName,
    hasDateRange,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    periodFundsReceived,
    periodSelectedRetirementExpenditure,
    periodCombinedLinkedExpenditure,
    periodDifferenceBalance,
    cumulativeFundsReceived,
    cumulativeSelectedRetirementExpenditure,
    cumulativeCombinedLinkedExpenditure,
    cumulativeDifferenceBalance,
    linkedBreakdowns: uniqueBreakdowns,
    linkedRetirements: uniqueRetirements,
    selectedRetirementId,
  };
}

/**
 * Formats a signed Naira balance (preserving negative sign cleanly, e.g. "-₦25,000").
 */
export function formatSignedNaira(amount: number): string {
  const num = roundMoney(amount);
  const abs = Math.abs(num);
  const hasCents = abs % 1 !== 0;
  const formatted = abs.toLocaleString('en-NG', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  });
  return num < 0 ? `-₦${formatted}` : `₦${formatted}`;
}
