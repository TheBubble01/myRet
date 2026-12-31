import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Send,
  Edit3,
  Trash2,
  FileText,
  FileDown,
  Building2,
  UserCheck,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { DisbursementTable, UserProfile } from '../../types';
import { storage } from '../../utils/storage';
import { isUserAdmin } from '../../utils/supabaseClient';
import { formatNaira } from '../../utils/currency';
import { calculateDisbursementTotal } from '../../utils/disbursementCalculations';
import {
  exportDisbursementDOCX,
  exportDisbursementPDF,
} from '../../utils/disbursementExport';
import { DisbursementModal } from './DisbursementModal';

interface DisbursementsViewProps {
  currentUser: UserProfile;
}

export const DisbursementsView: React.FC<DisbursementsViewProps> = ({ currentUser }) => {
  const isAdmin = isUserAdmin(currentUser);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const [showModal, setShowModal] = useState(false);
  const [editingTable, setEditingTable] = useState<DisbursementTable | null>(null);
  const [deletingTable, setDeletingTable] = useState<DisbursementTable | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const scopedTables = useMemo(() => {
    if (!isAdmin) return [];
    return storage.getDisbursements({ ownerId: currentUser.id });
  }, [isAdmin, currentUser.id, refreshTick]);

  const visibleTables = useMemo(() => {
    if (!searchQuery.trim()) return scopedTables;
    const q = searchQuery.toLowerCase().trim();
    return scopedTables.filter(
      (t) =>
        t.siteName.toLowerCase().includes(q) ||
        t.engineerName.toLowerCase().includes(q) ||
        (t.engineerEmail || '').toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q)
    );
  }, [scopedTables, searchQuery]);

  const totalDisbursedAcrossView = useMemo(
    () =>
      visibleTables.reduce((sum, t) => sum + calculateDisbursementTotal(t.entries), 0),
    [visibleTables]
  );

  const handleOpenCreate = () => {
    setEditingTable(null);
    setShowModal(true);
  };

  const handleOpenTable = (table: DisbursementTable) => {
    setEditingTable(table);
    setShowModal(true);
  };

  const handleConfirmDelete = () => {
    if (!deletingTable) return;
    storage.deleteDisbursement(deletingTable.id);
    setStatusMessage({
      type: 'success',
      text: `Deleted disbursement table for "${deletingTable.siteName}". Funds Received and retirement records remain untouched.`,
    });
    setDeletingTable(null);
    setRefreshTick((t) => t + 1);
  };

  const handleExport = async (table: DisbursementTable, format: 'pdf' | 'docx') => {
    setStatusMessage(null);
    try {
      const fileName =
        format === 'pdf'
          ? await exportDisbursementPDF(table)
          : await exportDisbursementDOCX(table);
      setStatusMessage({ type: 'success', text: `Downloaded ${fileName}` });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || `Failed to export ${format.toUpperCase()}.`,
      });
    }
  };

  if (!isAdmin) {
    return null;
  }

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              Disbursement
            </h1>
            <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded border bg-sky-950/60 text-sky-300 border-sky-800/80">
              Admin Ledger
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Record money sent to site engineers per site. Kept independent from company Funding Received and retirement expenditure.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/10 active:scale-95 transition"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>Create Disbursement</span>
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

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
            Site Disbursement Tables
          </span>
          <p className="text-xl font-black text-white font-mono mt-1">{visibleTables.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
            Total Disbursed
          </span>
          <p className="text-xl font-black text-sky-400 font-mono mt-1">
            {formatNaira(totalDisbursedAcrossView)}
          </p>
        </div>
      </div>

      {/* Search by site or engineer */}
      {scopedTables.length > 0 && (
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by site, engineer, or code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />
        </div>
      )}

      {/* Empty States or Content */}
      {visibleTables.length === 0 ? (
        scopedTables.length > 0 && searchQuery.trim() ? (
          <div className="p-8 text-center rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-3 max-w-lg mx-auto">
            <h3 className="text-sm font-bold text-white">No Matching Disbursements</h3>
            <p className="text-xs text-slate-400">
              No disbursement tables match &ldquo;{searchQuery.trim()}&rdquo;.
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
            <div className="w-14 h-14 rounded-2xl bg-[#1B365D]/40 border border-sky-700/40 text-sky-400 flex items-center justify-center mx-auto">
              <Send className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                No Disbursement Tables Yet
              </h3>
              <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto leading-relaxed">
                Create a Disbursement table for a site to record transfers sent to the assigned site engineer.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenCreate}
              className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition"
            >
              Create First Disbursement
            </button>
          </div>
        )
      ) : (
        /* Admin View: Site Summary Cards */
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleTables.map((table) => {
            const total = calculateDisbursementTotal(table.entries);
            return (
              <div
                key={table.id}
                className="rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-slate-700 p-4 flex flex-col justify-between gap-4 transition shadow-lg"
              >
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                        {table.code}
                      </span>
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                        Disbursement
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-white mt-2 flex items-center gap-1.5 truncate">
                      <Building2 className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                      <span className="truncate">{table.siteName}</span>
                    </h3>
                    <p className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5 truncate">
                      <UserCheck className="w-3 h-3 text-emerald-400 flex-shrink-0" />
                      <span className="truncate">{table.engineerName}</span>
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Total Disbursed</span>
                      <span className="font-mono font-black text-sky-400">
                        {formatNaira(total)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">Transfers</span>
                      <span className="text-slate-300 font-semibold">{table.entries.length}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => handleOpenTable(table)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition"
                  >
                    <Edit3 className="w-3 h-3 text-amber-400" />
                    <span>Open / Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExport(table, 'pdf')}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-400 transition"
                    title="Export PDF"
                  >
                    <FileText className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExport(table, 'docx')}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-sky-400 transition"
                    title="Export Word (.docx)"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeletingTable(table)}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-950/60 text-slate-400 hover:text-red-400 transition"
                    title="Delete disbursement table"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <DisbursementModal
        isOpen={showModal}
        onClose={() => {
          setShowModal(false);
          setEditingTable(null);
        }}
        currentUser={currentUser}
        tableToEdit={editingTable}
        onSaved={() => setRefreshTick((t) => t + 1)}
      />

      {/* Inline Delete Confirmation */}
      {deletingTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl text-slate-100 space-y-4">
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-10 h-10 rounded-xl bg-red-950/60 border border-red-800/60 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Delete Disbursement Table?</h3>
                <p className="text-xs text-slate-400 font-mono">{deletingTable.code}</p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Delete the disbursement ledger for{' '}
              <strong className="text-white">{deletingTable.siteName}</strong> (
              {deletingTable.entries.length} transfer(s))? Funds Received Breakdowns and
              retirements will remain untouched.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDeletingTable(null)}
                className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs transition"
              >
                Delete Table
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
