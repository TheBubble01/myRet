import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Wallet,
  Shield,
  Link2,
  Edit3,
  Trash2,
  FileText,
  FileDown,
  Building,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  FundingBreakdown,
  FundingBreakdownScope,
  UserProfile,
} from '../../types';
import { storage } from '../../utils/storage';
import { isUserAdmin } from '../../utils/supabaseClient';
import { formatNaira } from '../../utils/currency';
import {
  calculateReceiptTotal,
  formatSignedNaira,
} from '../../utils/fundingCalculations';
import {
  exportFundingBreakdownDOCX,
  exportFundingBreakdownPDF,
} from '../../utils/fundingExport';
import { FundingBreakdownModal } from './FundingBreakdownModal';
import { LinkFundingRetirementsModal } from './LinkFundingRetirementsModal';

interface FundingBreakdownsViewProps {
  currentUser: UserProfile;
}

export const FundingBreakdownsView: React.FC<FundingBreakdownsViewProps> = ({
  currentUser,
}) => {
  const isAdmin = isUserAdmin(currentUser);
  const activeScope: FundingBreakdownScope = isAdmin ? 'admin' : 'site';
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const [showEditorModal, setShowEditorModal] = useState(false);
  const [editingBreakdown, setEditingBreakdown] = useState<FundingBreakdown | null>(null);
  const [linkingBreakdown, setLinkingBreakdown] = useState<FundingBreakdown | null>(null);
  const [deletingBreakdown, setDeletingBreakdown] = useState<FundingBreakdown | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Strict workspace scope separation:
  // - Admin / Project Manager: only their own 'admin' company funding breakdowns.
  // - Site Engineer: only their own 'site' funding breakdowns.
  const scopedBreakdowns = useMemo(
    () =>
      storage.getFundingBreakdowns({
        ownerId: currentUser.id,
        scope: activeScope,
      }),
    [currentUser.id, activeScope, refreshTick]
  );

  const visibleBreakdowns = useMemo(() => {
    if (!searchQuery.trim()) return scopedBreakdowns;
    const q = searchQuery.toLowerCase().trim();
    return scopedBreakdowns.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        b.siteName.toLowerCase().includes(q) ||
        b.ownerName.toLowerCase().includes(q)
    );
  }, [scopedBreakdowns, searchQuery]);

  const totalScopeReceived = useMemo(
    () =>
      visibleBreakdowns.reduce((sum, b) => sum + calculateReceiptTotal(b.receipts), 0),
    [visibleBreakdowns]
  );

  const handleOpenCreate = () => {
    setEditingBreakdown(null);
    setShowEditorModal(true);
  };

  const handleOpenEdit = (fb: FundingBreakdown) => {
    setEditingBreakdown(fb);
    setShowEditorModal(true);
  };

  const handleConfirmDelete = () => {
    if (!deletingBreakdown) return;
    storage.deleteFundingBreakdown(deletingBreakdown.id);
    setStatusMessage({
      type: 'success',
      text: `Deleted funding breakdown "${deletingBreakdown.name}". Linked retirements remain untouched.`,
    });
    setDeletingBreakdown(null);
    setRefreshTick((t) => t + 1);
  };

  const handleExport = async (fb: FundingBreakdown, format: 'pdf' | 'docx') => {
    setStatusMessage(null);
    try {
      const summary = storage.calculateFundingSummaryForBreakdown(fb.id);
      const fileName =
        format === 'pdf'
          ? await exportFundingBreakdownPDF(fb, summary)
          : await exportFundingBreakdownDOCX(fb, summary);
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
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              Funds Received Breakdowns
            </h1>
            <span
              className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded border ${
                activeScope === 'admin'
                  ? 'bg-purple-950/60 text-purple-300 border-purple-800/80'
                  : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/80'
              }`}
            >
              {activeScope === 'admin' ? 'Admin Pool' : 'Site Funding'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            {activeScope === 'admin'
              ? 'Record company funding received by Project Manager (kept separate from site funding).'
              : 'Manually record funds received per site and link them to same-site retirements.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/10 active:scale-95 transition"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>
            {activeScope === 'admin' ? 'New Admin Funding' : 'New Site Funding'}
          </span>
        </button>
      </div>

      {statusMessage && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200'
              : 'bg-red-950/60 border-red-800 text-red-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[11px] opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Overview KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
            {activeScope === 'admin' ? 'Admin Funding Breakdowns' : 'Site Funding Breakdowns'}
          </span>
          <p className="text-xl font-black text-white font-mono mt-1">{visibleBreakdowns.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
            Total Recorded in View
          </span>
          <p className="text-xl font-black text-emerald-400 font-mono mt-1">
            {formatNaira(totalScopeReceived)}
          </p>
        </div>
      </div>

      {/* Search */}
      {scopedBreakdowns.length > 0 && (
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3 pointer-events-none" />
          <input
            type="text"
            placeholder={
              activeScope === 'admin'
                ? 'Search company funding by name or code...'
                : 'Search breakdowns by name, site, or code...'
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />
        </div>
      )}

      {/* Cards Grid or Empty State */}
      {visibleBreakdowns.length === 0 ? (
        scopedBreakdowns.length > 0 && searchQuery.trim() ? (
          <div className="p-8 text-center rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-3 max-w-lg mx-auto">
            <h3 className="text-sm font-bold text-white">No Matching Funding Breakdowns</h3>
            <p className="text-xs text-slate-400">
              No records match &ldquo;{searchQuery.trim()}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition"
            >
              Clear Search
            </button>
          </div>
        ) : (
        <div className="p-10 text-center rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-4 max-w-lg mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center mx-auto">
            {activeScope === 'admin' ? (
              <Shield className="w-7 h-7" />
            ) : (
              <Wallet className="w-7 h-7" />
            )}
          </div>
          <div>
            <h3 className="text-base font-bold text-white">
              {activeScope === 'admin'
                ? 'No Admin Company Funding Breakdowns Yet'
                : 'No Site Funding Breakdowns Yet'}
            </h3>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto leading-relaxed">
              {activeScope === 'admin'
                ? 'Record funds received from the company here. They stay separate from site engineers’ records.'
                : 'Create a site funding breakdown anytime — even before creating a retirement — and link it later.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition"
          >
            Create First Funding Breakdown
          </button>
        </div>
        )
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleBreakdowns.map((fb) => {
            const ownTotal = calculateReceiptTotal(fb.receipts);
            const summary = storage.calculateFundingSummaryForBreakdown(fb.id);
            const canModify = fb.ownerId === currentUser.id;
            const hasLinks = fb.scope === 'site' && summary.linkedRetirements.length > 0;

            return (
              <div
                key={fb.id}
                className="rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-slate-700 p-4 flex flex-col justify-between gap-4 transition shadow-lg"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                          {fb.code}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            fb.scope === 'admin'
                              ? 'bg-purple-500/15 text-purple-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {fb.scope === 'admin' ? 'Admin' : 'Site'}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-white mt-1.5 truncate">{fb.name}</h3>
                      <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5 truncate">
                        <Building className="w-3 h-3 text-slate-500 flex-shrink-0" />
                        <span className="truncate">{fb.siteName || 'Company Pool'}</span>
                      </p>
                    </div>
                  </div>

                  {/* Financial Metrics */}
                  <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Breakdown Total</span>
                      <span className="font-mono font-bold text-emerald-400">
                        {formatNaira(ownTotal)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">Receipts</span>
                      <span className="text-slate-300 font-semibold">{fb.receipts.length}</span>
                    </div>

                    {fb.scope === 'site' && (
                      <>
                        <div className="pt-1.5 mt-1.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">Linked Retirements</span>
                          <span className="text-white font-semibold">
                            {summary.linkedRetirements.length}
                          </span>
                        </div>
                        {hasLinks && (
                          <>
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">Shared Received</span>
                              <span className="font-mono font-semibold text-white">
                                {formatNaira(summary.cumulativeFundsReceived)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">Linked Expenditure</span>
                              <span className="font-mono font-semibold text-white">
                                {formatNaira(summary.cumulativeCombinedLinkedExpenditure)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800/80">
                              <span className="font-bold text-slate-300">Balance</span>
                              <span
                                className={`font-mono font-black ${
                                  summary.cumulativeDifferenceBalance < 0
                                    ? 'text-red-400'
                                    : summary.cumulativeDifferenceBalance > 0
                                      ? 'text-emerald-400'
                                      : 'text-white'
                                }`}
                              >
                                {formatSignedNaira(summary.cumulativeDifferenceBalance)}
                              </span>
                            </div>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Card Actions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(fb)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition"
                  >
                    <Edit3 className="w-3 h-3 text-amber-400" />
                    <span>{canModify ? 'Open / Edit' : 'View'}</span>
                  </button>

                  {fb.scope === 'site' && canModify && (
                    <button
                      type="button"
                      onClick={() => setLinkingBreakdown(fb)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-amber-500/20 text-amber-400 border border-slate-700 text-[11px] font-semibold flex items-center gap-1 transition"
                      title="Link to same-site retirements"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Link</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleExport(fb, 'pdf')}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-400 transition"
                    title="Export PDF"
                  >
                    <FileText className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExport(fb, 'docx')}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-sky-400 transition"
                    title="Export Word (.docx)"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                  </button>

                  {canModify && (
                    <button
                      type="button"
                      onClick={() => setDeletingBreakdown(fb)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-950/60 text-slate-400 hover:text-red-400 transition"
                      title="Delete breakdown"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Breakdown Modal */}
      <FundingBreakdownModal
        isOpen={showEditorModal}
        onClose={() => {
          setShowEditorModal(false);
          setEditingBreakdown(null);
        }}
        currentUser={currentUser}
        defaultScope={activeScope}
        breakdownToEdit={editingBreakdown}
        onSaved={() => setRefreshTick((t) => t + 1)}
        onOpenLinkModal={(fb) => {
          setShowEditorModal(false);
          setEditingBreakdown(null);
          setLinkingBreakdown(fb);
        }}
      />

      {/* Link Retirements Modal */}
      <LinkFundingRetirementsModal
        isOpen={Boolean(linkingBreakdown)}
        onClose={() => setLinkingBreakdown(null)}
        currentUser={currentUser}
        fundingBreakdown={linkingBreakdown}
        onLinksChanged={() => setRefreshTick((t) => t + 1)}
      />

      {/* Inline Delete Confirmation */}
      {deletingBreakdown && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl text-slate-100 space-y-4">
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-10 h-10 rounded-xl bg-red-950/60 border border-red-800/60 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Delete Funding Breakdown?</h3>
                <p className="text-xs text-slate-400 font-mono">{deletingBreakdown.code}</p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Delete <strong className="text-white">{deletingBreakdown.name}</strong> and its{' '}
              {deletingBreakdown.receipts.length} receipt(s)? Any linked retirements will be preserved.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDeletingBreakdown(null)}
                className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs transition"
              >
                Delete Breakdown
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
