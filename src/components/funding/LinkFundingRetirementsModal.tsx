import React, { useMemo, useState } from 'react';
import {
  X,
  Link2,
  Unlink,
  AlertCircle,
  CheckCircle2,
  Calendar,
  Building,
  Wallet,
  FileSpreadsheet,
  Info,
} from 'lucide-react';
import { FundingBreakdown, Retirement, UserProfile } from '../../types';
import { storage } from '../../utils/storage';
import { formatNaira } from '../../utils/currency';
import {
  calculateReceiptTotal,
  checkFundingRetirementLinkEligibility,
  formatSignedNaira,
  normalizeSiteName,
} from '../../utils/fundingCalculations';

interface LinkFundingRetirementsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  fundingBreakdown?: FundingBreakdown | null;
  retirement?: Retirement | null;
  onLinksChanged: () => void;
}

export const LinkFundingRetirementsModal: React.FC<LinkFundingRetirementsModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  fundingBreakdown,
  retirement,
  onLinksChanged,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [useDateRange, setUseDateRange] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const isFundingMode = Boolean(fundingBreakdown);

  const activeFunding = useMemo(() => {
    if (!fundingBreakdown) return null;
    return storage.getFundingBreakdownById(fundingBreakdown.id) || fundingBreakdown;
  }, [fundingBreakdown, refreshTick, isOpen]);

  const activeRetirement = useMemo(() => {
    if (!retirement) return null;
    return storage.getRetirementById(retirement.id) || retirement;
  }, [retirement, refreshTick, isOpen]);

  const allRetirements = useMemo(() => storage.getRetirements(false), [refreshTick, isOpen]);
  const allBreakdowns = useMemo(
    () => storage.getFundingBreakdowns({ includeAll: true }),
    [refreshTick, isOpen]
  );

  // Filter retirements accessible to current user (owner or collaborator)
  const accessibleRetirements = useMemo(() => {
    return allRetirements.filter(
      (r) =>
        r.ownerId === currentUser.id ||
        (r.access || []).some(
          (a) =>
            a.userId === currentUser.id ||
            a.userEmail.toLowerCase() === currentUser.email.toLowerCase()
        )
    );
  }, [allRetirements, currentUser]);

  // Shared deduplicated funding & balance summary
  const summary = useMemo(() => {
    const sDate = useDateRange && startDate ? startDate : undefined;
    const eDate = useDateRange && endDate ? endDate : undefined;
    if (isFundingMode && activeFunding) {
      return storage.calculateFundingSummaryForBreakdown(activeFunding.id, sDate, eDate);
    }
    if (activeRetirement) {
      return storage.calculateFundingSummaryForRetirement(activeRetirement.id, sDate, eDate);
    }
    return null;
  }, [isFundingMode, activeFunding, activeRetirement, useDateRange, startDate, endDate, refreshTick]);

  if (!isOpen || (!activeFunding && !activeRetirement)) return null;

  const targetSite = isFundingMode ? activeFunding!.siteName : activeRetirement!.project;
  const targetSiteNorm = normalizeSiteName(targetSite);

  const handleLink = (fundingId: string, retirementId: string, label: string) => {
    setError(null);
    setSuccess(null);
    try {
      storage.linkFundingToRetirement(fundingId, retirementId);
      setSuccess(`Linked "${label}" successfully.`);
      setRefreshTick((t) => t + 1);
      onLinksChanged();
    } catch (err: any) {
      setError(err?.message || 'Unable to link records.');
    }
  };

  const handleUnlink = (fundingId: string, retirementId: string, label: string) => {
    setError(null);
    setSuccess(null);
    try {
      storage.unlinkFundingFromRetirement(fundingId, retirementId);
      setSuccess(`Removed link to "${label}". Both original records are preserved.`);
      setRefreshTick((t) => t + 1);
      onLinksChanged();
    } catch (err: any) {
      setError(err?.message || 'Unable to remove link.');
    }
  };

  // Funding -> Retirements lists
  const directLinkedRetirements =
    isFundingMode && activeFunding
      ? accessibleRetirements.filter((r) =>
          (activeFunding.linkedRetirementIds || []).includes(r.id)
        )
      : [];

  const eligibleRetirements =
    isFundingMode && activeFunding
      ? accessibleRetirements.filter(
          (r) => checkFundingRetirementLinkEligibility(activeFunding, r).eligible
        )
      : [];

  const otherSiteRetirementsCount =
    isFundingMode && activeFunding
      ? accessibleRetirements.filter(
          (r) =>
            !(activeFunding.linkedRetirementIds || []).includes(r.id) &&
            normalizeSiteName(r.project) !== targetSiteNorm
        ).length
      : 0;

  // Retirement -> Site Funding Breakdowns lists
  const userSiteBreakdowns = allBreakdowns.filter(
    (b) => b.scope === 'site' && b.ownerId === currentUser.id
  );
  const directLinkedBreakdowns =
    !isFundingMode && activeRetirement
      ? allBreakdowns.filter(
          (b) =>
            b.scope === 'site' && (b.linkedRetirementIds || []).includes(activeRetirement.id)
        )
      : [];
  const eligibleBreakdowns =
    !isFundingMode && activeRetirement
      ? userSiteBreakdowns.filter(
          (b) => checkFundingRetirementLinkEligibility(b, activeRetirement).eligible
        )
      : [];
  const otherSiteBreakdownsCount =
    !isFundingMode && activeRetirement
      ? userSiteBreakdowns.filter(
          (b) =>
            !(b.linkedRetirementIds || []).includes(activeRetirement.id) &&
            normalizeSiteName(b.siteName) !== targetSiteNorm
        ).length
      : 0;

  const isAdminPoolFunding = isFundingMode && activeFunding?.scope === 'admin';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl text-slate-100 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 flex-shrink-0">
              <Link2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">
                {isFundingMode ? 'Link Retirements' : 'Link Funding Breakdowns'}
              </h2>
              <p className="text-xs text-slate-400 truncate flex items-center gap-1.5">
                <span className="font-mono text-amber-400 font-semibold">
                  {isFundingMode ? activeFunding!.code : activeRetirement!.code}
                </span>
                <span>&bull;</span>
                <span>{isFundingMode ? activeFunding!.name : activeRetirement!.title}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4 overflow-y-auto pr-1">
          {error && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-xs text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-800 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-400" />
              <span>{success}</span>
            </div>
          )}

          {/* Site Scope Banner */}
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-slate-300">
              <Building className="w-3.5 h-3.5 text-amber-400" />
              Site Boundary: <strong className="text-white">{targetSite || 'Not specified'}</strong>
            </span>
            <span className="text-[11px] text-slate-400">
              Only same-site records can be manually linked.
            </span>
          </div>

          {isAdminPoolFunding ? (
            <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-800/60 text-xs text-amber-200 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-amber-300">Admin Company Funding Record</p>
                <p className="text-amber-100/80 leading-relaxed">
                  Admin company funding breakdowns remain separate from site engineers&apos; funding records and will connect through the Disbursement and Overall Summary workflows in later stages.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Shared Funding & Balance Summary */}
              {summary && (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                        Shared Funding &amp; Balance Summary
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Deduplicated across {summary.linkedBreakdowns.length} funding breakdown(s) &amp;{' '}
                        {summary.linkedRetirements.length} retirement(s) — each counted once
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setUseDateRange((prev) => !prev)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 transition ${
                        useDateRange
                          ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{useDateRange ? 'Date Range On' : 'Filter Date Range'}</span>
                    </button>
                  </div>

                  {useDateRange && (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">From Date</label>
                        <input
                          type="date"
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">To Date</label>
                        <input
                          type="date"
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>
                  )}

                  {/* Period / All-Time Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        {summary.hasDateRange ? 'Period Funds Received' : 'Funds Received'}
                      </span>
                      <p className="text-sm font-black text-white font-mono mt-0.5">
                        {formatNaira(summary.periodFundsReceived)}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        {summary.hasDateRange ? 'Period Combined Exp.' : 'Combined Expenditure'}
                      </span>
                      <p className="text-sm font-black text-white font-mono mt-0.5">
                        {formatNaira(summary.periodCombinedLinkedExpenditure)}
                      </p>
                      {!isFundingMode && activeRetirement && (
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          This retirement: {formatNaira(summary.periodSelectedRetirementExpenditure)}
                        </span>
                      )}
                    </div>
                    <div
                      className={`p-3 rounded-xl border ${
                        summary.periodDifferenceBalance < 0
                          ? 'bg-red-950/35 border-red-800/70'
                          : summary.periodDifferenceBalance > 0
                            ? 'bg-emerald-950/30 border-emerald-800/60'
                            : 'bg-slate-900/90 border-slate-800'
                      }`}
                    >
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        {summary.hasDateRange ? 'Period Balance' : 'Difference (Balance)'}
                      </span>
                      <p
                        className={`text-sm font-black font-mono mt-0.5 ${
                          summary.periodDifferenceBalance < 0
                            ? 'text-red-400'
                            : summary.periodDifferenceBalance > 0
                              ? 'text-emerald-400'
                              : 'text-white'
                        }`}
                      >
                        {formatSignedNaira(summary.periodDifferenceBalance)}
                      </p>
                    </div>
                  </div>

                  {/* Cumulative Row when Date Range Active */}
                  {summary.hasDateRange && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800">
                      <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">
                          Cumulative Received
                        </span>
                        <p className="text-xs font-bold text-slate-200 font-mono mt-0.5">
                          {formatNaira(summary.cumulativeFundsReceived)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">
                          Cumulative Expenditure
                        </span>
                        <p className="text-xs font-bold text-slate-200 font-mono mt-0.5">
                          {formatNaira(summary.cumulativeCombinedLinkedExpenditure)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">
                          Cumulative Balance
                        </span>
                        <p
                          className={`text-xs font-bold font-mono mt-0.5 ${
                            summary.cumulativeDifferenceBalance < 0
                              ? 'text-red-400'
                              : summary.cumulativeDifferenceBalance > 0
                                ? 'text-emerald-400'
                                : 'text-slate-200'
                          }`}
                        >
                          {formatSignedNaira(summary.cumulativeDifferenceBalance)}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* FUNDING -> RETIREMENTS */}
              {isFundingMode && activeFunding && (
                <>
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Linked Retirements ({directLinkedRetirements.length})
                    </h4>
                    {directLinkedRetirements.length === 0 ? (
                      <p className="text-xs text-slate-500 italic py-2 text-center bg-slate-950/40 rounded-xl border border-slate-800/60">
                        No retirements linked yet. You can link them below anytime.
                      </p>
                    ) : (
                      directLinkedRetirements.map((ret) => {
                        const retTotal = storage.calculateTotals(ret.id).generalTotal;
                        return (
                          <div
                            key={ret.id}
                            className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-amber-400">{ret.code}</span>
                                <span className="font-semibold text-white truncate">{ret.title}</span>
                              </div>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                {ret.project} &bull; Expenditure:{' '}
                                <strong className="text-white font-mono">{formatNaira(retTotal)}</strong>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleUnlink(activeFunding.id, ret.id, ret.title)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-red-950/60 text-slate-300 hover:text-red-300 border border-slate-700 hover:border-red-800 text-[11px] font-semibold flex items-center gap-1 transition flex-shrink-0"
                              title="Remove link without deleting either record"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              <span>Remove Link</span>
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-800">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Available Same-Site Retirements ({eligibleRetirements.length})
                    </h4>
                    {eligibleRetirements.length === 0 ? (
                      <p className="text-xs text-slate-500 italic py-2 text-center">
                        No additional unlinked retirements found for site &ldquo;{activeFunding.siteName}&rdquo;.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                        {eligibleRetirements.map((ret) => {
                          const retTotal = storage.calculateTotals(ret.id).generalTotal;
                          return (
                            <div
                              key={ret.id}
                              className="p-2.5 rounded-xl bg-slate-950/40 border border-slate-800/80 flex items-center justify-between gap-2 text-xs hover:border-slate-700 transition"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                                  <span className="font-mono text-amber-400 font-bold">{ret.code}</span>
                                  <span className="text-slate-200 font-medium truncate">{ret.title}</span>
                                </div>
                                <p className="text-[11px] text-slate-400 pl-5 mt-0.5">
                                  Expenditure: <span className="font-mono text-white">{formatNaira(retTotal)}</span>
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleLink(activeFunding.id, ret.id, ret.title)}
                                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold transition flex-shrink-0"
                              >
                                + Link
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {otherSiteRetirementsCount > 0 && (
                      <p className="text-[11px] text-slate-500 italic">
                        {otherSiteRetirementsCount} retirement(s) from other sites are hidden to prevent cross-site linking.
                      </p>
                    )}
                  </div>
                </>
              )}

              {/* RETIREMENT -> FUNDING BREAKDOWNS */}
              {!isFundingMode && activeRetirement && (
                <>
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Linked Funding Breakdowns ({directLinkedBreakdowns.length})
                    </h4>
                    {directLinkedBreakdowns.length === 0 ? (
                      <p className="text-xs text-slate-500 italic py-2 text-center bg-slate-950/40 rounded-xl border border-slate-800/60">
                        No funding breakdowns linked to this retirement yet.
                      </p>
                    ) : (
                      directLinkedBreakdowns.map((fb) => {
                        const totalRec = calculateReceiptTotal(fb.receipts);
                        const canUnlink = fb.ownerId === currentUser.id || activeRetirement.ownerId === currentUser.id;
                        return (
                          <div
                            key={fb.id}
                            className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-amber-400">{fb.code}</span>
                                <span className="font-semibold text-white truncate">{fb.name}</span>
                              </div>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                {fb.siteName} &bull; Received:{' '}
                                <strong className="text-emerald-400 font-mono">{formatNaira(totalRec)}</strong>
                                {' '}&bull; {fb.receipts.length} receipt(s)
                              </p>
                            </div>
                            {canUnlink && (
                              <button
                                type="button"
                                onClick={() => handleUnlink(fb.id, activeRetirement.id, fb.name)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-red-950/60 text-slate-300 hover:text-red-300 border border-slate-700 hover:border-red-800 text-[11px] font-semibold flex items-center gap-1 transition flex-shrink-0"
                                title="Remove link without deleting either record"
                              >
                                <Unlink className="w-3.5 h-3.5" />
                                <span>Remove Link</span>
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-800">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Available Same-Site Funding Breakdowns ({eligibleBreakdowns.length})
                    </h4>
                    {eligibleBreakdowns.length === 0 ? (
                      <p className="text-xs text-slate-500 italic py-2 text-center">
                        No additional unlinked site funding breakdowns found for &ldquo;{activeRetirement.project}&rdquo;.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                        {eligibleBreakdowns.map((fb) => {
                          const totalRec = calculateReceiptTotal(fb.receipts);
                          return (
                            <div
                              key={fb.id}
                              className="p-2.5 rounded-xl bg-slate-950/40 border border-slate-800/80 flex items-center justify-between gap-2 text-xs hover:border-slate-700 transition"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <Wallet className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                                  <span className="font-mono text-amber-400 font-bold">{fb.code}</span>
                                  <span className="text-slate-200 font-medium truncate">{fb.name}</span>
                                </div>
                                <p className="text-[11px] text-slate-400 pl-5 mt-0.5">
                                  Received: <span className="font-mono text-emerald-400">{formatNaira(totalRec)}</span>
                                  {' '}&bull; {fb.receipts.length} receipt(s)
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleLink(fb.id, activeRetirement.id, fb.name)}
                                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold transition flex-shrink-0"
                              >
                                + Link
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {otherSiteBreakdownsCount > 0 && (
                      <p className="text-[11px] text-slate-500 italic">
                        {otherSiteBreakdownsCount} breakdown(s) from other sites are hidden to prevent cross-site linking.
                      </p>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="mt-5 pt-3 border-t border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
