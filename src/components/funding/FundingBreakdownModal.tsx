import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Edit3,
  Trash2,
  Save,
  Wallet,
  AlertCircle,
  CheckCircle2,
  Link2,
  FileDown,
  FileText,
  Shield,
  Building,
} from 'lucide-react';
import {
  FundingBreakdown,
  FundingBreakdownScope,
  FundingReceipt,
  UserProfile,
} from '../../types';
import { generateUUID } from '../../utils/codeGenerator';
import { formatNaira, parseNumber } from '../../utils/currency';
import { storage } from '../../utils/storage';
import {
  calculateReceiptTotal,
  generateFundingCode,
  sortReceiptsChronologically,
} from '../../utils/fundingCalculations';
import { formatDisplayDate } from '../../utils/reportData';
import {
  exportFundingBreakdownDOCX,
  exportFundingBreakdownPDF,
} from '../../utils/fundingExport';

interface FundingBreakdownModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  defaultScope: FundingBreakdownScope;
  breakdownToEdit?: FundingBreakdown | null;
  onSaved: (saved: FundingBreakdown) => void;
  onOpenLinkModal?: (breakdown: FundingBreakdown) => void;
}

export const FundingBreakdownModal: React.FC<FundingBreakdownModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  defaultScope,
  breakdownToEdit,
  onSaved,
  onOpenLinkModal,
}) => {
  const [name, setName] = useState('');
  const [siteName, setSiteName] = useState('');
  const [scope, setScope] = useState<FundingBreakdownScope>(defaultScope);
  const [receipts, setReceipts] = useState<FundingReceipt[]>([]);

  // Receipt entry editor state
  const [editingReceiptId, setEditingReceiptId] = useState<string | null>(null);
  const [receiptDate, setReceiptDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptComment, setReceiptComment] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<'pdf' | 'docx' | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setFeedback(null);
    setEditingReceiptId(null);
    setReceiptDate(new Date().toISOString().slice(0, 10));
    setReceiptAmount('');
    setReceiptComment('');

    if (breakdownToEdit) {
      setName(breakdownToEdit.name || '');
      setSiteName(breakdownToEdit.siteName || '');
      setScope(breakdownToEdit.scope);
      setReceipts(sortReceiptsChronologically(breakdownToEdit.receipts || []));
    } else {
      setName('');
      setScope(defaultScope);
      setSiteName(defaultScope === 'admin' ? 'Company Funding Pool' : currentUser.placement || '');
      setReceipts([]);
    }
  }, [isOpen, breakdownToEdit, defaultScope, currentUser]);

  const existingSiteNames = useMemo(() => {
    const names = new Set<string>();
    storage.getRetirements(false).forEach((r) => {
      if (r.project?.trim()) names.add(r.project.trim());
    });
    storage.getFundingBreakdowns({ includeAll: true }).forEach((b) => {
      if (b.scope === 'site' && b.siteName?.trim()) names.add(b.siteName.trim());
    });
    return Array.from(names).sort();
  }, [isOpen]);

  const sortedReceipts = useMemo(() => sortReceiptsChronologically(receipts), [receipts]);
  const totalReceived = useMemo(() => calculateReceiptTotal(receipts), [receipts]);

  if (!isOpen) return null;

  const isEditing = Boolean(breakdownToEdit);
  const canEdit = !breakdownToEdit || breakdownToEdit.ownerId === currentUser.id;

  const resetReceiptForm = () => {
    setEditingReceiptId(null);
    setReceiptDate(new Date().toISOString().slice(0, 10));
    setReceiptAmount('');
    setReceiptComment('');
  };

  const handleAddOrUpdateReceipt = () => {
    setError(null);
    setFeedback(null);

    const parsedAmount = parseNumber(receiptAmount);
    if (!receiptDate) {
      setError('Please select a date for the receipt entry.');
      return;
    }
    if (parsedAmount <= 0) {
      setError('Please enter a valid positive receipt amount.');
      return;
    }

    const now = new Date().toISOString();

    if (editingReceiptId) {
      setReceipts((prev) =>
        sortReceiptsChronologically(
          prev.map((r) =>
            r.id === editingReceiptId
              ? {
                  ...r,
                  date: receiptDate,
                  amount: parsedAmount,
                  comment: receiptComment.trim(),
                  updatedAt: now,
                }
              : r
          )
        )
      );
      setFeedback('Receipt updated. Remember to save the breakdown.');
    } else {
      const entry: FundingReceipt = {
        id: generateUUID(),
        date: receiptDate,
        amount: parsedAmount,
        comment: receiptComment.trim(),
        createdAt: now,
        updatedAt: now,
      };
      setReceipts((prev) => sortReceiptsChronologically([...prev, entry]));
      setFeedback('Receipt added. Remember to save the breakdown.');
    }

    resetReceiptForm();
  };

  const handleEditReceipt = (entry: FundingReceipt) => {
    setError(null);
    setFeedback(null);
    setEditingReceiptId(entry.id);
    setReceiptDate(entry.date);
    setReceiptAmount(String(entry.amount));
    setReceiptComment(entry.comment || '');
  };

  const handleDeleteReceipt = (id: string) => {
    setReceipts((prev) => prev.filter((r) => r.id !== id));
    if (editingReceiptId === id) resetReceiptForm();
  };

  const buildDraftRecord = (): FundingBreakdown => {
    const now = new Date().toISOString();
    return {
      id: breakdownToEdit?.id || generateUUID(),
      code: breakdownToEdit?.code || generateFundingCode(),
      name: name.trim(),
      siteName: scope === 'admin' ? siteName.trim() || 'Company Funding Pool' : siteName.trim(),
      scope,
      ownerId: breakdownToEdit?.ownerId || currentUser.id,
      ownerName: breakdownToEdit?.ownerName || currentUser.name,
      ownerDesignation: breakdownToEdit?.ownerDesignation || currentUser.designation,
      ownerEmail: breakdownToEdit?.ownerEmail || currentUser.email,
      receipts: sortReceiptsChronologically(receipts),
      linkedRetirementIds:
        scope === 'site'
          ? (breakdownToEdit
              ? storage.getFundingBreakdownById(breakdownToEdit.id)?.linkedRetirementIds ??
                breakdownToEdit.linkedRetirementIds ??
                []
              : [])
          : [],
      createdAt: breakdownToEdit?.createdAt || now,
      updatedAt: now,
      hasSyncedToCloud: breakdownToEdit?.hasSyncedToCloud ?? false,
      syncStatus: 'pending',
    };
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (!name.trim()) {
      setError('Please enter a name for this funding breakdown.');
      return;
    }
    if (scope === 'site' && !siteName.trim()) {
      setError('Please enter the site / project name for this funding breakdown.');
      return;
    }

    const draft = buildDraftRecord();
    const saved = storage.saveFundingBreakdown(draft);
    onSaved(saved);
    onClose();
  };

  const handleExport = async (format: 'pdf' | 'docx') => {
    setError(null);
    setFeedback(null);
    if (!name.trim()) {
      setError('Please enter a breakdown name before exporting.');
      return;
    }
    setIsExporting(format);
    try {
      const target = breakdownToEdit
        ? storage.getFundingBreakdownById(breakdownToEdit.id) || buildDraftRecord()
        : buildDraftRecord();
      const merged: FundingBreakdown = {
        ...target,
        name: name.trim(),
        siteName: scope === 'admin' ? siteName.trim() || 'Company Funding Pool' : siteName.trim(),
        receipts: sortReceiptsChronologically(receipts),
      };
      const summary = breakdownToEdit
        ? storage.calculateFundingSummaryForBreakdown(breakdownToEdit.id)
        : {
            scope: merged.scope,
            siteName: merged.siteName,
            hasDateRange: false,
            periodFundsReceived: totalReceived,
            periodSelectedRetirementExpenditure: 0,
            periodCombinedLinkedExpenditure: 0,
            periodDifferenceBalance: totalReceived,
            cumulativeFundsReceived: totalReceived,
            cumulativeSelectedRetirementExpenditure: 0,
            cumulativeCombinedLinkedExpenditure: 0,
            cumulativeDifferenceBalance: totalReceived,
            linkedBreakdowns: [merged],
            linkedRetirements: [],
          };
      const fileName =
        format === 'pdf'
          ? await exportFundingBreakdownPDF(merged, summary)
          : await exportFundingBreakdownDOCX(merged, summary);
      setFeedback(`Exported ${fileName}`);
    } catch (err: any) {
      setError(err?.message || `Failed to export ${format.toUpperCase()}.`);
    } finally {
      setIsExporting(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-3xl rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl text-slate-100 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${
                scope === 'admin'
                  ? 'bg-purple-500/10 border-purple-500/30 text-purple-400'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              }`}
            >
              {scope === 'admin' ? <Shield className="w-5 h-5" /> : <Wallet className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-white">
                  {isEditing ? 'Funds Received Breakdown' : 'Create Funds Received Breakdown'}
                </h2>
                {breakdownToEdit?.code && (
                  <span className="text-[11px] font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                    {breakdownToEdit.code}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                {scope === 'admin'
                  ? 'Admin company funding record (kept distinct from site engineer funding)'
                  : 'Site engineer funding record (can be created before any retirement exists)'}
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

        <form onSubmit={handleSave} className="mt-4 space-y-4 overflow-y-auto pr-1">
          {error && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-xs text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {feedback && (
            <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-800 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-400" />
              <span>{feedback}</span>
            </div>
          )}

          {/* Breakdown Identification */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                Breakdown Name *
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                placeholder={
                  scope === 'admin'
                    ? 'e.g. Q4 Company Funding Allocation'
                    : 'e.g. Maraku Site — Funding Batch A'
                }
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500 placeholder:text-slate-500 disabled:opacity-60"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1 flex items-center gap-1">
                <Building className="w-3.5 h-3.5 text-slate-400" />
                <span>{scope === 'admin' ? 'Pool / Reference Label' : 'Site / Project Name *'}</span>
              </label>
              <input
                type="text"
                list="myret-site-options"
                required={scope === 'site'}
                disabled={!canEdit}
                placeholder={scope === 'admin' ? 'Company Funding Pool' : 'e.g. Maraku Site'}
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500 placeholder:text-slate-500 disabled:opacity-60"
              />
              <datalist id="myret-site-options">
                {existingSiteNames.map((site) => (
                  <option key={site} value={site} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Receipt Entry Form */}
          {canEdit && (
            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  {editingReceiptId ? 'Edit Receipt Entry' : 'Add Funding Receipt'}
                </h3>
                {editingReceiptId && (
                  <button
                    type="button"
                    onClick={resetReceiptForm}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-3">
                  <label className="text-[11px] text-slate-400 block mb-1">Date *</label>
                  <input
                    type="date"
                    value={receiptDate}
                    onChange={(e) => setReceiptDate(e.target.value)}
                    className="w-full px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[11px] text-slate-400 block mb-1">Amount (₦) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="200000"
                    value={receiptAmount}
                    onChange={(e) => setReceiptAmount(e.target.value)}
                    className="w-full px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="text-[11px] text-slate-400 block mb-1">Comment</label>
                  <input
                    type="text"
                    placeholder="e.g. Initial funding"
                    value={receiptComment}
                    onChange={(e) => setReceiptComment(e.target.value)}
                    className="w-full px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-amber-500 placeholder:text-slate-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddOrUpdateReceipt}
                    className="w-full px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{editingReceiptId ? 'Update' : 'Add'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Receipts Table: S/N | Date | Amount | Comment */}
          <div className="rounded-xl border border-slate-800 overflow-hidden bg-slate-950/60">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-800/90 text-slate-300 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-3 py-2.5 w-14 text-center">S/N</th>
                    <th className="px-3 py-2.5 w-28 text-center">Date</th>
                    <th className="px-3 py-2.5 w-36 text-right">Amount</th>
                    <th className="px-3 py-2.5">Comment</th>
                    {canEdit && <th className="px-3 py-2.5 w-20 text-center">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {sortedReceipts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canEdit ? 5 : 4}
                        className="px-4 py-6 text-center text-slate-500 italic"
                      >
                        No funding receipts added yet. Use the form above to add entries.
                      </td>
                    </tr>
                  ) : (
                    sortedReceipts.map((entry, idx) => (
                      <tr
                        key={entry.id}
                        className={`hover:bg-slate-900/70 transition ${
                          editingReceiptId === entry.id ? 'bg-amber-500/10' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center font-mono text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-slate-200 whitespace-nowrap">
                          {formatDisplayDate(entry.date)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-white whitespace-nowrap">
                          {formatNaira(entry.amount)}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {entry.comment || <span className="text-slate-600">—</span>}
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2.5">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleEditReceipt(entry)}
                                className="p-1 rounded text-slate-400 hover:text-amber-400 hover:bg-slate-800 transition"
                                title="Edit receipt"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteReceipt(entry.id)}
                                className="p-1 rounded text-slate-400 hover:text-red-400 hover:bg-slate-800 transition"
                                title="Delete receipt"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-slate-900 border-t border-slate-700">
                  <tr>
                    <td className="px-3 py-2.5" />
                    <td className="px-3 py-2.5 text-right text-xs font-black uppercase tracking-wider text-amber-400">
                      TOTAL
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-sm font-black text-emerald-400 whitespace-nowrap">
                      {formatNaira(totalReceived)}
                    </td>
                    <td colSpan={canEdit ? 2 : 1} className="px-3 py-2.5 text-[11px] text-slate-400">
                      {sortedReceipts.length} receipt entr{sortedReceipts.length === 1 ? 'y' : 'ies'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Actions Footer */}
          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {isEditing && breakdownToEdit?.scope === 'site' && onOpenLinkModal && (
                <button
                  type="button"
                  onClick={() => onOpenLinkModal(breakdownToEdit)}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Link Retirements ({breakdownToEdit.linkedRetirementIds.length})</span>
                </button>
              )}

              <button
                type="button"
                disabled={isExporting !== null}
                onClick={() => handleExport('pdf')}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                <span>{isExporting === 'pdf' ? 'Exporting...' : 'PDF'}</span>
              </button>

              <button
                type="button"
                disabled={isExporting !== null}
                onClick={() => handleExport('docx')}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
              >
                <FileDown className="w-3.5 h-3.5 text-sky-400" />
                <span>{isExporting === 'docx' ? 'Exporting...' : 'DOCX'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-medium"
              >
                {canEdit ? 'Cancel' : 'Close'}
              </button>
              {canEdit && (
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/10 active:scale-95 transition"
                >
                  <Save className="w-4 h-4" />
                  <span>{isEditing ? 'Save Breakdown' : 'Create Breakdown'}</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
