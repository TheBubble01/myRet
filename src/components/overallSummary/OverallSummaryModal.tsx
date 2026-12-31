import React, { useMemo, useState } from 'react';
import {
  X,
  Edit3,
  Link2,
  Unlink,
  Wallet,
  FileText,
  FileDown,
  Save,
  AlertTriangle,
  Calendar,
  MessageSquare,
  CheckCircle2,
  AlertCircle,
  Info,
} from 'lucide-react';
import {
  OverallSummary,
  OverallSummaryExpenditureLink,
  OverallSummaryFundingLink,
  UserProfile,
} from '../../types';
import { generateUUID } from '../../utils/codeGenerator';
import { formatNaira } from '../../utils/currency';
import { formatSignedNaira } from '../../utils/fundingCalculations';
import {
  deduplicateExpenditureLinks,
  deduplicateFundingLinks,
  generateOverallSummaryCode,
  getExpenditureLinkKey,
} from '../../utils/overallSummaryCalculations';
import {
  exportOverallSummaryDOCX,
  exportOverallSummaryPDF,
} from '../../utils/overallSummaryExport';
import { storage } from '../../utils/storage';
import { LinkAdminFundingModal } from './LinkAdminFundingModal';
import { LinkExpenditureTablesModal } from './LinkExpenditureTablesModal';

interface OverallSummaryModalProps {
  currentUser: UserProfile;
  existingSummary: OverallSummary | null;
  onClose: () => void;
  onSaved: (summary: OverallSummary) => void;
}

export const OverallSummaryModal: React.FC<OverallSummaryModalProps> = ({
  currentUser,
  existingSummary,
  onClose,
  onSaved,
}) => {
  const [summaryId] = useState<string>(() => existingSummary?.id || generateUUID());
  const [code] = useState<string>(() => existingSummary?.code || generateOverallSummaryCode());
  const [name, setName] = useState<string>(() => existingSummary?.name || 'Overall Summary');
  const [expenditureLinks, setExpenditureLinks] = useState<OverallSummaryExpenditureLink[]>(() =>
    deduplicateExpenditureLinks(existingSummary?.expenditureLinks)
  );
  const [fundingLinks, setFundingLinks] = useState<OverallSummaryFundingLink[]>(() =>
    deduplicateFundingLinks(existingSummary?.fundingLinks)
  );
  const [comment, setComment] = useState<string>(() => existingSummary?.comment || '');

  // Compact modals
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [showCommentModal, setShowCommentModal] = useState(false);
  const [draftComment, setDraftComment] = useState(comment);
  const [showLinkTablesModal, setShowLinkTablesModal] = useState(false);
  const [showLinkFundingModal, setShowLinkFundingModal] = useState(false);

  // Optional reporting period filter (collapsed by default to avoid clutter)
  const [showPeriodFilter, setShowPeriodFilter] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [exporting, setExporting] = useState<'pdf' | 'docx' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const draftSummary = useMemo<OverallSummary>(() => {
    const now = new Date().toISOString();
    return {
      id: summaryId,
      code,
      name: name.trim() || 'Overall Summary',
      expenditureLinks: deduplicateExpenditureLinks(expenditureLinks),
      fundingLinks: deduplicateFundingLinks(fundingLinks),
      comment,
      ownerId: existingSummary?.ownerId || currentUser.id,
      ownerName: existingSummary?.ownerName || currentUser.name,
      ownerDesignation: existingSummary?.ownerDesignation || currentUser.designation,
      ownerEmail: existingSummary?.ownerEmail || currentUser.email,
      createdAt: existingSummary?.createdAt || now,
      updatedAt: existingSummary?.updatedAt || now,
      hasSyncedToCloud: existingSummary?.hasSyncedToCloud,
      syncStatus: existingSummary?.syncStatus || 'pending',
    };
  }, [
    summaryId,
    code,
    name,
    expenditureLinks,
    fundingLinks,
    comment,
    existingSummary,
    currentUser,
  ]);

  // Single calculation source consumed identically by UI, PDF, and DOCX
  const prepared = useMemo(() => {
    return storage.prepareOverallSummary(draftSummary, {
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      adminOwnerId: currentUser.id,
    })!;
  }, [draftSummary, startDate, endDate, currentUser.id]);

  const handleOpenRename = () => {
    setDraftName(name);
    setShowRenameModal(true);
  };

  const handleSaveRename = () => {
    const cleaned = draftName.trim();
    if (!cleaned) return;
    setName(cleaned);
    setShowRenameModal(false);
  };

  const handleOpenComment = () => {
    setDraftComment(comment);
    setShowCommentModal(true);
  };

  const handleSaveComment = () => {
    setComment(draftComment);
    setShowCommentModal(false);
  };

  const handleRemoveExpenditureLink = (key: string) => {
    setExpenditureLinks((prev) =>
      prev.filter((l) => getExpenditureLinkKey(l.sourceType, l.sourceId) !== key)
    );
    setFeedback({
      type: 'success',
      text: 'Removed link from this Overall Summary. The original source table was not deleted.',
    });
  };

  const handleRemoveFundingLink = (fundingId: string) => {
    setFundingLinks((prev) => prev.filter((l) => l.fundingId !== fundingId));
    setFeedback({
      type: 'success',
      text: 'Removed funding link from this Overall Summary. The original funding breakdown remains intact.',
    });
  };

  const handleSave = () => {
    const saved = storage.saveOverallSummary(draftSummary);
    onSaved(saved);
  };

  const handleExport = async (format: 'pdf' | 'docx') => {
    setFeedback(null);
    setExporting(format);
    try {
      const fileName =
        format === 'pdf'
          ? await exportOverallSummaryPDF(draftSummary, {
              startDate: startDate || undefined,
              endDate: endDate || undefined,
              preparedData: prepared,
            })
          : await exportOverallSummaryDOCX(draftSummary, {
              startDate: startDate || undefined,
              endDate: endDate || undefined,
              preparedData: prepared,
            });
      setFeedback({ type: 'success', text: `Downloaded ${fileName}` });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || `Failed to export ${format.toUpperCase()}.`,
      });
    } finally {
      setExporting(null);
    }
  };

  const usePeriodForRows =
    prepared.hasDateRange && prepared.canCalculateReliablePeriodBalance;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-5xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
        {/* 1. Summary Name + Compact Edit Button + Top Actions */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-900/95 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-white truncate">
                {draftSummary.name}
              </h2>
              <button
                type="button"
                onClick={handleOpenRename}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                title="Rename Overall Summary"
              >
                <Edit3 className="w-3 h-3 text-amber-400" />
                <span>Edit</span>
              </button>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-700">
                {draftSummary.code}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Admin Executive Summary &amp; Grand Total Consolidation &bull; {prepared.activeScopeLabel}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowPeriodFilter((v) => !v)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                showPeriodFilter || prepared.hasDateRange
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{prepared.hasDateRange ? 'Period Active' : 'Reporting Period'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              disabled={exporting !== null}
              className="px-3 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{exporting === 'pdf' ? 'Exporting...' : 'Export PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport('docx')}
              disabled={exporting !== null}
              className="px-3 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-200 text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{exporting === 'docx' ? 'Exporting...' : 'Export DOCX'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Optional Collapsible Reporting Period Filter */}
        {showPeriodFilter && (
          <div className="px-4 sm:px-6 py-3 bg-slate-950/70 border-b border-slate-800 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                End Date
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
              >
                Clear Dates
              </button>
            )}
            <p className="text-[11px] text-slate-400 flex-1 min-w-[200px]">
              Dated sources filter within the range (Period) and up to End Date (Cumulative). Undated sources are flagged transparently without inventing dates.
            </p>
          </div>
        )}

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-9">
          {feedback && (
            <div
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
                  : 'bg-rose-950/60 border-rose-700/60 text-rose-200'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Missing Link Warning */}
          {(prepared.missingExpenditureCount > 0 || prepared.missingFundingCount > 0) && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-950/50 border border-rose-700/60 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-rose-100">Linked Source Needs Attention</p>
                <p className="mt-0.5 text-rose-200/90">
                  {prepared.missingExpenditureCount > 0
                    ? `${prepared.missingExpenditureCount} linked expenditure table(s) `
                    : ''}
                  {prepared.missingExpenditureCount > 0 && prepared.missingFundingCount > 0
                    ? 'and '
                    : ''}
                  {prepared.missingFundingCount > 0
                    ? `${prepared.missingFundingCount} linked funding breakdown(s) `
                    : ''}
                  could not be found (deleted or unavailable). Missing sources are NOT treated as confirmed zero expenses — remove stale links below.
                </p>
              </div>
            </div>
          )}

          {/* Date Limitation Warning */}
          {prepared.dateLimitationNotice && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-950/50 border border-amber-700/60 text-xs text-amber-200">
              <Info className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-100">Undated Sources Detected</p>
                <p className="mt-0.5 text-amber-200/90">{prepared.dateLimitationNotice}</p>
              </div>
            </div>
          )}

          {/* Clean Report Surface Container */}
          <div className="rounded-2xl bg-white text-slate-900 border border-slate-200 p-4 sm:p-8 space-y-7 shadow-sm">
            {/* 2. EXECUTIVE SUMMARY */}
            <section className="space-y-3">
              <div className="relative flex flex-col sm:flex-row items-center justify-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold uppercase tracking-wider text-slate-900 text-center">
                  EXECUTIVE SUMMARY
                </h3>
                <button
                  type="button"
                  onClick={handleOpenComment}
                  className="sm:absolute sm:right-0 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-sky-600" />
                  <span>Edit Comment</span>
                </button>
              </div>

              <div className="overflow-x-auto bg-white">
                <table className="w-full min-w-[360px] border-collapse text-left bg-white border border-slate-300">
                  <thead>
                    <tr className="bg-white text-slate-900">
                      <th className="px-4 py-3 text-sm font-bold border border-slate-300 bg-white">
                        Item
                      </th>
                      <th className="px-4 py-3 text-sm font-bold text-right border border-slate-300 bg-white">
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-white">
                      <td className="px-4 py-3 text-sm font-semibold text-slate-900 bg-white border border-slate-300 w-3/5">
                        Total Funds Received
                      </td>
                      <td className="px-4 py-3 text-base font-extrabold text-right text-[#00B050] bg-white border border-slate-300">
                        {formatNaira(prepared.activeFundsReceived)}
                      </td>
                    </tr>
                    <tr className="bg-white">
                      <td className="px-4 py-3 text-sm font-semibold text-slate-900 bg-white border border-slate-300">
                        Total Expenditure
                      </td>
                      <td className="px-4 py-3 text-lg font-extrabold text-right text-[#FF0000] bg-white border border-slate-300">
                        {formatNaira(prepared.activeExpenditure)}
                      </td>
                    </tr>
                    <tr className="bg-white">
                      <td className="px-4 py-3 text-sm font-semibold text-slate-900 bg-white border border-slate-300">
                        Difference (Balance)
                      </td>
                      <td className="px-4 py-3 text-lg font-extrabold text-right text-[#0070C0] bg-white border border-slate-300">
                        {formatSignedNaira(prepared.activeDifferenceBalance)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Admin's comment as italic blue plain text immediately below the Executive Summary table */}
              {comment.trim() ? (
                <p className="pt-1 text-sm italic text-[#0070C0] bg-white whitespace-pre-wrap leading-relaxed">
                  {comment.trim()}
                </p>
              ) : (
                <p className="pt-1 text-xs text-slate-400 bg-white">
                  No comment entered. Use &ldquo;Edit Comment&rdquo; to add remarks (omitted from exports when blank).
                </p>
              )}

              {/* Period vs Cumulative Breakdown when Date Range is Active */}
              {prepared.hasDateRange && (
                <div className="pt-2 overflow-x-auto bg-white">
                  <table className="w-full min-w-[480px] text-xs border-collapse bg-white border border-slate-300">
                    <thead>
                      <tr className="bg-white text-slate-900">
                        <th className="px-3.5 py-2.5 text-left font-bold border border-slate-300 bg-white">
                          Reporting Basis
                        </th>
                        <th className="px-3.5 py-2.5 text-right font-bold border border-slate-300 bg-white">
                          Funds Received
                        </th>
                        <th className="px-3.5 py-2.5 text-right font-bold border border-slate-300 bg-white">
                          Expenditure
                        </th>
                        <th className="px-3.5 py-2.5 text-right font-bold border border-slate-300 bg-white">
                          Difference (Balance)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="bg-white">
                        <td className="px-3.5 py-2.5 font-semibold text-slate-900 border border-slate-300 bg-white">
                          Period ({prepared.periodLabel})
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-[#00B050] border border-slate-300 bg-white">
                          {formatNaira(prepared.periodFundsReceived)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-[#FF0000] border border-slate-300 bg-white">
                          {prepared.periodTotalExpenditure !== null
                            ? formatNaira(prepared.periodTotalExpenditure)
                            : `${formatNaira(prepared.periodDatedExpenditure)} (dated only)`}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-[#0070C0] border border-slate-300 bg-white">
                          {prepared.periodDifferenceBalance !== null
                            ? formatSignedNaira(prepared.periodDifferenceBalance)
                            : 'Incomplete (undated sources)'}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3.5 py-2.5 font-semibold text-slate-900 border border-slate-300 bg-white">
                          Cumulative (Up to End Date)
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-[#00B050] border border-slate-300 bg-white">
                          {formatNaira(prepared.cumulativeFundsReceived)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-[#FF0000] border border-slate-300 bg-white">
                          {prepared.cumulativeTotalExpenditure !== null
                            ? formatNaira(prepared.cumulativeTotalExpenditure)
                            : `${formatNaira(prepared.cumulativeDatedExpenditure)} (dated only)`}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-[#0070C0] border border-slate-300 bg-white">
                          {prepared.cumulativeDifferenceBalance !== null
                            ? formatSignedNaira(prepared.cumulativeDifferenceBalance)
                            : 'Incomplete (undated sources)'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 3. DISBURSEMENT RECEIVED (Admin's manually linked company Funds Received Breakdowns) */}
            <section className="space-y-3">
              <div className="relative flex flex-col sm:flex-row items-center justify-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold uppercase tracking-wider text-slate-900 text-center">
                  DISBURSEMENT RECEIVED
                </h3>
                <button
                  type="button"
                  onClick={() => setShowLinkFundingModal(true)}
                  className="sm:absolute sm:right-0 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Link Funding</span>
                </button>
              </div>

              <div className="overflow-x-auto bg-white">
                <table className="w-full min-w-[520px] border-collapse text-left bg-white border border-slate-300">
                  <thead>
                    <tr className="bg-white text-slate-900">
                      <th className="px-3 py-3 text-sm font-bold text-center w-14 border border-slate-300 bg-white">
                        S/N
                      </th>
                      <th className="px-4 py-3 text-sm font-bold border border-slate-300 bg-white">
                        Funding Breakdown
                      </th>
                      <th className="px-4 py-3 text-sm font-bold border border-slate-300 bg-white">
                        Receipts Detail
                      </th>
                      <th className="px-4 py-3 text-sm font-bold text-right w-40 border border-slate-300 bg-white">
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {prepared.fundingSources.length === 0 ? (
                      <tr className="bg-white">
                        <td
                          colSpan={4}
                          className="px-4 py-6 text-center text-xs text-slate-500 bg-white border border-slate-300"
                        >
                          No Admin Funds Received Breakdowns linked yet. Click <strong>Link Funding</strong> to select one or more.
                        </td>
                      </tr>
                    ) : (
                      prepared.fundingSources.map((f, idx) => {
                        const amt = usePeriodForRows ? f.periodTotal : f.allTimeTotal;
                        const receiptList = usePeriodForRows ? f.periodReceipts : f.receipts;
                        return (
                          <tr key={f.fundingId} className="bg-white">
                            <td className="px-3 py-3 text-sm font-semibold text-slate-900 text-center border border-slate-300 bg-white">
                              {idx + 1}
                            </td>
                            <td className="px-4 py-3 text-sm text-slate-900 border border-slate-300 bg-white">
                              <div className="font-semibold text-slate-900">{f.name}</div>
                              <div className="mt-1 flex items-center gap-2 flex-wrap">
                                {f.status === 'missing' && (
                                  <span className="text-[11px] font-bold text-rose-700">
                                    Missing Source — Needs Attention
                                  </span>
                                )}
                                {f.status === 'non_admin_excluded' && (
                                  <span className="text-[11px] font-bold text-amber-700">
                                    Excluded (Site Funding)
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveFundingLink(f.fundingId)}
                                  className="text-[11px] font-semibold text-slate-500 hover:text-rose-700 inline-flex items-center gap-1 transition"
                                  title="Remove link only (preserves original funding breakdown)"
                                >
                                  <Unlink className="w-3 h-3" />
                                  <span>Remove Link</span>
                                </button>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-700 border border-slate-300 bg-white">
                              {f.status === 'resolved'
                                ? receiptList.length > 0
                                  ? `${receiptList.length} receipt(s) recorded`
                                  : 'No receipts in selected scope'
                                : 'Original funding breakdown is unavailable'}
                            </td>
                            <td className="px-4 py-3 text-sm font-bold text-right border border-slate-300 bg-white">
                              {f.status === 'resolved' ? (
                                <span className="text-[#00B050]">{formatNaira(amt)}</span>
                              ) : (
                                <span className="text-rose-700">Unavailable</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                    <tr className="bg-white">
                      <td
                        colSpan={3}
                        className="px-4 py-3 text-sm font-extrabold text-right text-[#00B050] uppercase tracking-wide border border-slate-300 border-t-slate-500 bg-white"
                      >
                        TOTAL FUNDS RECEIVED
                      </td>
                      <td className="px-4 py-3 text-sm font-extrabold text-right text-[#00B050] border border-slate-300 border-t-slate-500 bg-white">
                        {formatNaira(prepared.activeFundsReceived)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* 4. TOTAL EXPENDITURE (3 columns: S/N | Sites / Items | Amounts, merged TOTALS row) */}
            <section className="space-y-3">
              <div className="relative flex flex-col sm:flex-row items-center justify-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold uppercase tracking-wider text-slate-900 text-center">
                  TOTAL EXPENDITURE
                </h3>
                <button
                  type="button"
                  onClick={() => setShowLinkTablesModal(true)}
                  className="sm:absolute sm:right-0 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Link Tables</span>
                </button>
              </div>

              <div className="overflow-x-auto bg-white">
                <table className="w-full min-w-[420px] border-collapse text-left bg-white border border-slate-300">
                  <thead>
                    <tr className="bg-white text-slate-900">
                      <th className="px-3 py-3 text-sm font-bold text-center w-16 border border-slate-300 bg-white">
                        S/N
                      </th>
                      <th className="px-4 py-3 text-sm font-bold border border-slate-300 bg-white">
                        Sites / Items
                      </th>
                      <th className="px-4 py-3 text-sm font-bold text-right w-44 border border-slate-300 bg-white">
                        Amounts
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {prepared.expenditureRows.length === 0 ? (
                      <tr className="bg-white">
                        <td
                          colSpan={3}
                          className="px-4 py-6 text-center text-xs text-slate-500 bg-white border border-slate-300"
                        >
                          No expenditure tables linked yet. Click <strong>Link Tables</strong> to select sources.
                        </td>
                      </tr>
                    ) : (
                      prepared.expenditureRows.map((row, idx) => {
                        const displayAmount = usePeriodForRows
                          ? (row.periodTotal ?? 0)
                          : row.allTimeTotal;
                        return (
                          <tr key={row.key} className="bg-white">
                            <td className="px-3 py-3 text-sm font-semibold text-slate-900 text-center border border-slate-300 bg-white">
                              {idx + 1}
                            </td>
                            <td className="px-4 py-3 text-sm text-slate-900 border border-slate-300 bg-white">
                              <span
                                className={
                                  row.status === 'missing'
                                    ? 'font-semibold text-rose-700'
                                    : 'font-normal text-slate-900'
                                }
                              >
                                {row.name}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-sm font-semibold text-right text-slate-900 border border-slate-300 bg-white">
                              {row.status === 'resolved' ? (
                                formatNaira(displayAmount)
                              ) : (
                                <span className="text-rose-700 font-bold">Unavailable</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                    {/* Merged TOTALS row inside main table (merge first 2 cells) */}
                    <tr className="bg-white">
                      <td
                        colSpan={2}
                        className="px-4 py-3 text-sm font-extrabold text-right text-[#FF0000] uppercase tracking-wide border border-slate-300 border-t-slate-500 bg-white"
                      >
                        TOTALS
                      </td>
                      <td className="px-4 py-3 text-base font-extrabold text-right text-[#FF0000] border border-slate-300 border-t-slate-500 bg-white">
                        {formatNaira(prepared.activeExpenditure)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Linked Expenditure Tables Management (source codes, types, and safe Remove Link) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                Linked Expenditure Tables ({prepared.expenditureRows.length})
              </h3>
              <span className="text-[11px] text-slate-400">
                Removing a link never deletes the original table.
              </span>
            </div>

            {prepared.expenditureRows.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-800 text-center text-xs text-slate-400">
                No expenditure tables linked.
              </div>
            ) : (
              <div className="space-y-2">
                {prepared.expenditureRows.map((row) => (
                  <div
                    key={row.key}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border ${
                      row.status === 'missing'
                        ? 'bg-rose-950/30 border-rose-700/50'
                        : 'bg-slate-950/60 border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-white">{row.name}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {row.code}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800/90 text-sky-300 border border-slate-700">
                          {row.sourceTypeLabel}
                        </span>
                        {row.status === 'missing' && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                            Missing — Needs Attention
                          </span>
                        )}
                        {row.dateSupport !== 'dated' && row.status === 'resolved' && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Undated Source
                          </span>
                        )}
                      </div>
                      {row.dateNote && (
                        <p className="text-[11px] text-slate-400 mt-0.5">{row.dateNote}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 self-end sm:self-center">
                      <span className="text-xs font-extrabold text-white">
                        {row.status === 'resolved' ? formatNaira(row.allTimeTotal) : 'Unavailable'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveExpenditureLink(row.key)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/80 border border-slate-700 hover:border-rose-700/60 text-slate-300 hover:text-rose-200 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                        title="Remove link only (preserves original table)"
                      >
                        <Unlink className="w-3 h-3" />
                        <span>Remove Link</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-800 bg-slate-950/70 flex items-center justify-between gap-3">
          <div className="text-[11px] text-slate-400 hidden sm:block">
            Disbursements and Site Engineer funding are excluded automatically from Admin Overall Summary.
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 transition"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
          </div>
        </div>
      </div>

      {/* Compact Rename Modal */}
      {showRenameModal && (
        <div className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Edit Overall Summary Name</h3>
              <button
                type="button"
                onClick={() => setShowRenameModal(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1.5">
                Summary Name
              </label>
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="e.g. December Project Summary"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRenameModal(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveRename}
                disabled={!draftName.trim()}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
              >
                Save Name
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Comment Modal */}
      {showCommentModal && (
        <div className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Edit Comment</h3>
              <button
                type="button"
                onClick={() => setShowCommentModal(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1.5">
                Executive Comment / Remarks
              </label>
              <textarea
                rows={4}
                value={draftComment}
                onChange={(e) => setDraftComment(e.target.value)}
                placeholder="Enter executive observations, variance notes, or next-stage funding remarks..."
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500 resize-y"
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCommentModal(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveComment}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold"
              >
                Save Comment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Link Tables Modal */}
      {showLinkTablesModal && (
        <LinkExpenditureTablesModal
          existingLinks={expenditureLinks}
          onClose={() => setShowLinkTablesModal(false)}
          onApply={(nextLinks) => {
            setExpenditureLinks(deduplicateExpenditureLinks(nextLinks));
            setShowLinkTablesModal(false);
          }}
        />
      )}

      {/* Compact Link Funding Modal */}
      {showLinkFundingModal && (
        <LinkAdminFundingModal
          currentUser={currentUser}
          existingLinks={fundingLinks}
          onClose={() => setShowLinkFundingModal(false)}
          onApply={(nextLinks) => {
            setFundingLinks(deduplicateFundingLinks(nextLinks));
            setShowLinkFundingModal(false);
          }}
        />
      )}
    </div>
  );
};
