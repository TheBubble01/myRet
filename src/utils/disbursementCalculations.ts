import { DisbursementEntry, DisbursementTable, Retirement, UserProfile } from '../types';
import { normalizeSiteName, roundMoney } from './fundingCalculations';

/**
 * Generates human-friendly Disbursement table code: DSB-XXXXXX
 * Excludes ambiguous chars: 0, O, 1, I, L.
 */
export function generateDisbursementCode(): string {
  const chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 6; i++) {
    const randomIndex = Math.floor(Math.random() * chars.length);
    result += chars[randomIndex];
  }
  return `DSB-${result}`;
}

/**
 * Sorts disbursement entries chronologically by Date of Transfer,
 * then optional Date of Retirement, then creation timestamp.
 */
export function sortDisbursementEntries(entries: DisbursementEntry[]): DisbursementEntry[] {
  return [...(entries || [])].sort((a, b) => {
    const transferCmp = (a.dateOfTransfer || '').localeCompare(b.dateOfTransfer || '');
    if (transferCmp !== 0) return transferCmp;
    const retCmp = (a.dateOfRetirement || '').localeCompare(b.dateOfRetirement || '');
    if (retCmp !== 0) return retCmp;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

/**
 * Calculates Total Disbursed = sum of non-negative Amount values in the Disbursement table.
 */
export function calculateDisbursementTotal(entries: DisbursementEntry[]): number {
  let total = 0;
  for (const entry of entries || []) {
    if (!entry) continue;
    total += Math.max(0, Number(entry.amount) || 0);
  }
  return roundMoney(total);
}

/**
 * Checks whether a Site Engineer should see a given Disbursement table.
 * Matches by:
 * 1. Explicit engineerId === user.id
 * 2. Case-insensitive engineerEmail === user.email
 * 3. Normalized siteName matching user.placement (excluding generic placeholder)
 *    or matching any active retirement site the engineer owns/has access to.
 */
export function isDisbursementVisibleToEngineer(
  table: DisbursementTable,
  user: UserProfile,
  userRetirements: Retirement[] = []
): boolean {
  if (table.engineerId && user.id && table.engineerId === user.id) {
    return true;
  }

  const engEmail = (table.engineerEmail || '').trim().toLowerCase();
  const userEmail = (user.email || '').trim().toLowerCase();
  if (engEmail && userEmail && engEmail === userEmail) {
    return true;
  }

  const tableSite = normalizeSiteName(table.siteName);
  if (!tableSite) return false;

  const userPlacement = normalizeSiteName(user.placement);
  const genericPlacements = new Set(['site project', 'site project placement', 'general', 'n/a']);
  if (userPlacement && !genericPlacements.has(userPlacement) && tableSite === userPlacement) {
    return true;
  }

  for (const ret of userRetirements) {
    if (ret.status === 'in_trash') continue;
    const hasAccess =
      ret.ownerId === user.id ||
      (ret.access || []).some(
        (a) => a.userId === user.id || (a.userEmail || '').trim().toLowerCase() === userEmail
      );
    if (!hasAccess) continue;
    if (normalizeSiteName(ret.project) === tableSite) {
      return true;
    }
  }

  return false;
}
