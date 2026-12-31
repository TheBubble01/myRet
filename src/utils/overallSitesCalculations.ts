import {
  OverallSitesCategory,
  OverallSitesFlatRow,
  OverallSitesRetirementSummary,
  OverallSitesRetirementTable,
  OverallSitesSiteEntry,
  OverallSitesSiteTotal,
} from '../types';
import { roundMoney } from './fundingCalculations';

// Original specification alternating site-group shading colours
export const OVERALL_SITES_SHADE_EVEN_HEX = 'FDEADA';
export const OVERALL_SITES_SHADE_ODD_HEX = 'DBEEF3';
export const OVERALL_SITES_HEADER_HEX = '1B365D';
export const OVERALL_SITES_TOTAL_BG_HEX = 'E2E8F0';

/**
 * Generates human-friendly Overall Sites Retirement code: OSR-XXXXXX
 * Excludes ambiguous characters: 0, O, 1, I, L.
 */
export function generateOverallSitesCode(): string {
  const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return `OSR-${result}`;
}

/**
 * Returns alternating site-group shading hex colour by 0-based site index
 * (NOT by individual category row).
 */
export function getOverallSiteGroupShadeHex(siteIndex: number): string {
  return siteIndex % 2 === 0 ? OVERALL_SITES_SHADE_EVEN_HEX : OVERALL_SITES_SHADE_ODD_HEX;
}

/**
 * Validates and parses a manually entered category Sub-Total amount.
 * Accepts non-negative numeric values (strips ₦, commas, spaces).
 */
export function parseOverallSitesSubtotal(
  raw: string | number
): { value: number | null; error?: string } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      return { value: null, error: 'Sub-Total must be a non-negative amount.' };
    }
    return { value: roundMoney(raw) };
  }
  const cleaned = String(raw ?? '').trim().replace(/[₦,\s]/g, '');
  if (!cleaned) {
    return { value: null, error: 'Sub-Total is required.' };
  }
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { value: null, error: 'Enter a valid numeric Sub-Total.' };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { value: null, error: 'Sub-Total cannot be negative.' };
  }
  return { value: roundMoney(parsed) };
}

/**
 * Calculates a single site's total as the sum of its manually entered category subtotals.
 */
export function calculateOverallSiteTotal(
  categories: OverallSitesCategory[] | undefined | null
): number {
  const sum = (categories || []).reduce((acc, cat) => {
    const val = Number(cat?.subtotal);
    return Number.isFinite(val) && val > 0 ? acc + val : acc;
  }, 0);
  return roundMoney(sum);
}

/**
 * Calculates the complete summary for an Overall Sites Retirement table.
 * Each site's total is counted EXACTLY once regardless of how many category rows it spans.
 */
export function calculateOverallSitesRetirementSummary(
  table: OverallSitesRetirementTable
): OverallSitesRetirementSummary {
  const sites = table.sites || [];
  let categoryCount = 0;

  const siteTotals: OverallSitesSiteTotal[] = sites.map((site, idx) => {
    const cats = site.categories || [];
    categoryCount += cats.length;
    return {
      siteId: site.id,
      serialNumber: idx + 1,
      siteName: site.siteName || `Site ${idx + 1}`,
      categoryCount: cats.length,
      siteTotal: calculateOverallSiteTotal(cats),
    };
  });

  // Sum each site total exactly once
  const overallTotal = roundMoney(
    siteTotals.reduce((acc, st) => acc + st.siteTotal, 0)
  );

  return {
    tableId: table.id,
    tableCode: table.code,
    tableName: table.name,
    siteCount: sites.length,
    categoryCount,
    siteTotals,
    overallTotal,
  };
}

/**
 * Authoritative Overall Sites Retirement total helper.
 */
export function calculateOverallSitesRetirementTotal(
  sites: OverallSitesSiteEntry[] | undefined | null
): number {
  const sum = (sites || []).reduce((acc, site) => {
    return acc + calculateOverallSiteTotal(site.categories);
  }, 0);
  return roundMoney(sum);
}

/**
 * Reusable total accessor prepared for future Overall Summary consolidation,
 * matching the Artisan / Central Expenditure / Supply helper convention.
 */
export function getOverallSitesRetirementTotal(
  table: OverallSitesRetirementTable
): number {
  return calculateOverallSitesRetirementSummary(table).overallTotal;
}

/**
 * Flattens grouped site entries into ordered table rows with explicit group metadata
 * (serialNumber, isFirstInSite, isLastInSite, siteRowSpan, shadeHex) so UI preview,
 * PDF export, and DOCX export all render identical grouping, calculations, and colours.
 */
export function buildOverallSitesFlatRows(
  sites: OverallSitesSiteEntry[] | undefined | null
): OverallSitesFlatRow[] {
  const rows: OverallSitesFlatRow[] = [];
  const siteList = sites || [];

  siteList.forEach((site, siteIndex) => {
    const serialNumber = siteIndex + 1;
    const shadeHex = getOverallSiteGroupShadeHex(siteIndex);
    const categories = site.categories || [];
    const siteTotal = calculateOverallSiteTotal(categories);
    const siteName = site.siteName || `Site ${serialNumber}`;

    if (categories.length === 0) {
      rows.push({
        siteId: site.id,
        siteIndex,
        serialNumber,
        siteName,
        categoryId: null,
        categoryName: 'No categories added yet',
        categorySubtotal: 0,
        siteTotal,
        isFirstInSite: true,
        isLastInSite: true,
        siteRowSpan: 1,
        shadeHex,
      });
      return;
    }

    categories.forEach((cat, catIdx) => {
      const val = Number(cat?.subtotal);
      rows.push({
        siteId: site.id,
        siteIndex,
        serialNumber,
        siteName,
        categoryId: cat.id,
        categoryName: cat.name || 'Unnamed category',
        categorySubtotal: Number.isFinite(val) && val >= 0 ? roundMoney(val) : 0,
        siteTotal,
        isFirstInSite: catIdx === 0,
        isLastInSite: catIdx === categories.length - 1,
        siteRowSpan: categories.length,
        shadeHex,
      });
    });
  });

  return rows;
}
