import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  PieChart,
  Edit3,
  Trash2,
  FileText,
  FileDown,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
  AlertTriangle,
  Wallet,
  Link2,
} from 'lucide-react';
import { OverallSummary, UserProfile } from '../../types';
import { formatNaira } from '../../utils/currency';
import { formatSignedNaira } from '../../utils/fundingCalculations';
import {
  exportOverallSummaryDOCX,
  exportOverallSummaryPDF,
} from '../../utils/overallSummaryExport';
import { storage } from '../../utils/storage';
import { isUserAdmin } from '../../utils/supabaseClient';
import { OverallSummaryModal } from './OverallSummaryModal';

interface OverallSummaryViewProps {
  currentUser: UserProfile;
}

export const OverallSummaryView: React.FC<OverallSummaryViewProps> = ({
  currentUser,
}) => {
  const isAdmin = isUserAdmin(currentUser);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const [showModal, setShowModal] = useState(false);
  const [editingSummary, setEditingSummary] = useState<OverallSummary | null>(null);
  const [deletingSummary, setDeletingSummary] = useState<OverallSummary | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const ownedSummaries = useMemo(() => {
    if (!isAdmin) return [];
    return storage.getOverallSummaries({ ownerId: currentUser.id });
  }, [isAdmin, currentUser.id, refreshTick]);

  const preparedCards = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const filtered = q
      ? ownedSummaries.filter(
          (s) =>
            (s.name || '').toLowerCase().includes(q) ||
            (s.code || '').toLowerCase().includes(q)
        )
      : ownedSummaries;

    return filtered.map((summary) => ({
      summary,
      prepared: storage.prepareOverallSummary(summary, {
        adminOwnerId: currentUser.id,
      })!,
    }));
  }, [ownedSummaries, searchQuery, currentUser.id]);

  if (!isAdmin) {
    return (
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-amber-400 mx-auto" />
        <h2 className="text-base font-bold text-white">Admin Access Required</h2>
        <p className="text-xs text-slate-400">
          Overall Summary &amp; Executive Summary is available only to the Admin / Project Manager.
        </p>
      </div>
    );
  }

  const handleOpenCreate = () => {
    setEditingSummary(null);
    setShowModal(true);
  };

  const handleOpenSummary = (summary: OverallSummary) => {
    setEditingSummary(summary);
    setShowModal(true);
  };

  const handleSaved = (saved: OverallSummary) => {
    setShowModal(false);
    setEditingSummary(null);
    setStatusMessage({
      type: 'success',
      text: `Saved Overall Summary "${saved.name}" (${saved.code}).`,
    });
    setRefreshTick((t) => t + 1);
  };

  const handleConfirmDelete = () => {
    if (!deletingSummary) return;
    storage.deleteOverallSummary(deletingSummary.id);
    setStatusMessage({
      type: 'success',
      text: `Deleted Overall Summary "${deletingSummary.name}" (${deletingSummary.code}). All linked source tables and Admin funding breakdowns remain intact.`,
    });
    setDeletingSummary(null);
    setRefreshTick((t) => t + 1);
  };

  const handleExport = async (summary: OverallSummary, format: 'pdf' | 'docx') => {
    setStatusMessage(null);
    try {
      const fileName =
        format === 'pdf'
          ? await exportOverallSummaryPDF(summary)
          : await exportOverallSummaryDOCX(summary);
      setStatusMessage({ type: 'success', text: `Downloaded ${fileName}` });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || `Failed to export ${format.toUpperCase()}.`,
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              Overall Summary
            </h1>
            <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded border bg-amber-950/60 text-amber-300 border-amber-800/80">
              Admin Only · Executive Summary
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Manually link expenditure tables and Admin company funding to generate Grand Total &amp; Executive Summaries.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-sm transition"
        >
          <Plus className="w-4 h-4" />
          <span>Create Overall Summary</span>
        </button>
      </div>

      {/* Status Banner */}
      {statusMessage && (
        <div
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
            statusMessage.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
              : 'bg-rose-950/60 border-rose-700/60 text-rose-200'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search Overall Summaries by name or code (e.g. OSM-...)..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
        />
      </div>

      {/* Summary List */}
      {preparedCards.length === 0 ? (
        <div className="bg-slate-900/60 border border-dashed border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
            <PieChart className="w-6 h-6 text-amber-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">
              {searchQuery.trim()
                ? 'No matching Overall Summaries'
                : 'No Overall Summaries created yet'}
            </h3>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
              Create an Overall Summary to combine selected Overall Sites Retirement, Artisan, Central Expenditure, and Supply tables with your Admin Funds Received Breakdowns.
            </p>
          </div>
          {!searchQuery.trim() && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Overall Summary</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {preparedCards.map(({ summary, prepared }) => {
            const hasMissing =
              prepared.missingExpenditureCount > 0 || prepared.missingFundingCount > 0;
            return (
              <div
                key={summary.id}
                className="bg-slate-900/80 border border-slate-800 hover:border-slate-700 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 transition"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-extrabold text-white truncate">
                          {summary.name}
                        </h3>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-700">
                          {summary.code}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-400 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <Link2 className="w-3 h-3 text-sky-400" />
                          {prepared.expenditureRows.length} expenditure table(s)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Wallet className="w-3 h-3 text-emerald-400" />
                          {prepared.fundingSources.length} funding link(s)
                        </span>
                      </div>
                    </div>

                    {hasMissing && (
                      <span
                        className="text-[10px] font-bold px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 inline-flex items-center gap-1 flex-shrink-0"
                        title="One or more linked sources are missing or deleted"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        <span>Missing Link</span>
                      </span>
                    )}
                  </div>

                  {/* Executive Summary Snapshot Strip */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Funds Received</p>
                      <p className="text-xs sm:text-sm font-extrabold text-[#00B050] mt-0.5 truncate">
                        {formatNaira(prepared.totalFundsReceived)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Expenditure</p>
                      <p className="text-xs sm:text-sm font-extrabold text-[#FF0000] mt-0.5 truncate">
                        {formatNaira(prepared.totalExpenditure)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800/80">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Balance</p>
                      <p className="text-xs sm:text-sm font-extrabold text-[#0070C0] mt-0.5 truncate">
                        {formatSignedNaira(prepared.differenceBalance)}
                      </p>
                    </div>
                  </div>

                  {summary.comment.trim() && (
                    <p className="text-[11px] text-slate-400 line-clamp-2 italic">
                      &ldquo;{summary.comment.trim()}&rdquo;
                    </p>
                  )}
                </div>

                {/* Card Actions */}
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800/80 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleOpenSummary(summary)}
                    className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Open Summary</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleExport(summary, 'pdf')}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                      title="Export PDF"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport(summary, 'docx')}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-blue-300 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                      title="Export Word (.docx)"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span>DOCX</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingSummary(summary)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/80 text-slate-400 hover:text-rose-300 transition"
                      title="Delete Overall Summary"
                      aria-label={`Delete ${summary.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Editor Modal */}
      {showModal && (
        <OverallSummaryModal
          currentUser={currentUser}
          existingSummary={editingSummary}
          onClose={() => {
            setShowModal(false);
            setEditingSummary(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deletingSummary && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-4 h-4 text-rose-400" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Delete Overall Summary?</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Delete <strong className="text-white">{deletingSummary.name}</strong> ({deletingSummary.code})?
                  All original linked expenditure tables and Admin Funds Received Breakdowns will be preserved untouched.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSummary(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                Delete Summary
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
