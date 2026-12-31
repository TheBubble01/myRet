import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Landmark,
  Edit3,
  Trash2,
  FileText,
  FileDown,
  Building2,
  AlertCircle,
  CheckCircle2,
  Rows3,
  Eye,
} from 'lucide-react';
import { CentralExpenditureTable, UserProfile } from '../../types';
import { storage } from '../../utils/storage';
import { isUserAdmin } from '../../utils/supabaseClient';
import { formatNaira } from '../../utils/currency';
import { getCentralExpenditureTableTotal } from '../../utils/centralExpenditureCalculations';
import {
  exportCentralExpenditureDOCX,
  exportCentralExpenditurePDF,
} from '../../utils/centralExpenditureExport';
import { CentralExpenditureModal } from './CentralExpenditureModal';

interface CentralExpenditureViewProps {
  currentUser: UserProfile;
}

export const CentralExpenditureView: React.FC<CentralExpenditureViewProps> = ({
  currentUser,
}) => {
  const isAdmin = isUserAdmin(currentUser);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const [showModal, setShowModal] = useState(false);
  const [editingTable, setEditingTable] = useState<CentralExpenditureTable | null>(null);
  const [deletingTable, setDeletingTable] = useState<CentralExpenditureTable | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const scopedTables = useMemo(() => {
    if (isAdmin) {
      return storage.getCentralExpenditureTables({ ownerId: currentUser.id });
    }
    const matchingSites = new Set<string>();
    if (currentUser.placement?.trim()) {
      matchingSites.add(currentUser.placement.trim());
    }
    for (const r of storage.getRetirements(false)) {
      if (r.project?.trim()) matchingSites.add(r.project.trim());
    }
    return storage.getCentralExpenditureTables({
      matchingSiteNames: Array.from(matchingSites),
    });
  }, [isAdmin, currentUser.id, currentUser.placement, refreshTick]);

  const visibleTables = useMemo(() => {
    if (!searchQuery.trim()) return scopedTables;
    const q = searchQuery.toLowerCase().trim();
    return scopedTables.filter(
      (t) =>
        (t.name || '').toLowerCase().includes(q) ||
        (t.siteName || '').toLowerCase().includes(q) ||
        (t.code || '').toLowerCase().includes(q)
    );
  }, [scopedTables, searchQuery]);

  const combinedTotal = useMemo(
    () =>
      visibleTables.reduce((sum, t) => sum + getCentralExpenditureTableTotal(t), 0),
    [visibleTables]
  );

  const handleOpenCreate = () => {
    if (!isAdmin) return;
    setEditingTable(null);
    setShowModal(true);
  };

  const handleOpenTable = (table: CentralExpenditureTable) => {
    setEditingTable(table);
    setShowModal(true);
  };

  const handleSaved = (saved: CentralExpenditureTable) => {
    setShowModal(false);
    setEditingTable(null);
    setStatusMessage({
      type: 'success',
      text: `Saved "${saved.name}" (${saved.code}).`,
    });
    setRefreshTick((t) => t + 1);
  };

  const handleConfirmDelete = () => {
    if (!deletingTable || !isAdmin) return;
    storage.deleteCentralExpenditureTable(deletingTable.id);
    setStatusMessage({
      type: 'success',
      text: `Deleted Central Expenditure table "${deletingTable.name}" (${deletingTable.code}). Retirements and Funding records remain untouched.`,
    });
    setDeletingTable(null);
    setRefreshTick((t) => t + 1);
  };

  const handleExport = async (table: CentralExpenditureTable, format: 'pdf' | 'docx') => {
    setStatusMessage(null);
    try {
      const fileName =
        format === 'pdf'
          ? await exportCentralExpenditurePDF(table)
          : await exportCentralExpenditureDOCX(table);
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
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              Central Expenditure
            </h1>
            <span
              className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded border ${
                isAdmin
                  ? 'bg-violet-950/60 text-violet-300 border-violet-800/80'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              {isAdmin ? 'Admin Ledger' : 'Site View (Read-Only)'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            {isAdmin
              ? 'Record centrally managed expenses independently from site retirements and funding breakdowns.'
              : 'Read-only Central Expenditure tables associated with your site(s).'}
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/10 active:scale-95 transition"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Create Central Expenditure</span>
          </button>
        )}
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

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-400 flex-shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Tables
            </p>
            <p className="text-xl font-black text-white tabular-nums">
              {visibleTables.length}
            </p>
          </div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 flex-shrink-0">
            <Rows3 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Combined Total
            </p>
            <p className="text-xl font-black text-emerald-400 tabular-nums">
              {formatNaira(combinedTotal)}
            </p>
          </div>
        </div>
      </div>

      {/* Search */}
      {(scopedTables.length > 0 || searchQuery.trim() !== '') && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by table name, site, or code..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 transition"
          />
        </div>
      )}

      {/* List / Empty State */}
      {visibleTables.length === 0 ? (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-400 mx-auto">
            <Landmark className="w-6 h-6" />
          </div>
          {searchQuery.trim() ? (
            <>
              <h3 className="text-sm font-bold text-white">
                No Central Expenditure tables match &ldquo;{searchQuery.trim()}&rdquo;
              </h3>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white transition"
              >
                Clear Search
              </button>
            </>
          ) : (
            <>
              <h3 className="text-sm font-bold text-white">
                {isAdmin
                  ? 'No Central Expenditure tables yet'
                  : 'No site-matched Central Expenditure records'}
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {isAdmin
                  ? 'Create an independent Central Expenditure table to track centrally managed expenses.'
                  : 'Central Expenditure tables linked to your assigned site(s) will appear here read-only.'}
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 transition"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  <span>Create Central Expenditure</span>
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleTables.map((table) => {
            const total = getCentralExpenditureTableTotal(table);
            return (
              <div
                key={table.id}
                className="bg-slate-900/80 border border-slate-800 hover:border-slate-700 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 transition"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                        {table.code}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                          table.syncStatus === 'pending'
                            ? 'bg-amber-950/60 text-amber-300 border-amber-800/70'
                            : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70'
                        }`}
                      >
                        {table.syncStatus === 'pending' ? 'Saved Offline' : 'Synced'}
                      </span>
                    </div>
                    <h3 className="text-base font-black text-white mt-1.5 truncate">
                      {table.name}
                    </h3>
                    <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-400 flex-wrap">
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="w-3.5 h-3.5 text-slate-500" />
                        <span>{table.siteName || 'No site assigned'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Rows3 className="w-3.5 h-3.5 text-slate-500" />
                        <span>{table.entries.length} entries</span>
                      </span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
                      Total
                    </p>
                    <p className="text-lg font-black text-emerald-400 tabular-nums">
                      {formatNaira(total)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => handleOpenTable(table)}
                    className="px-3.5 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    {isAdmin ? (
                      <>
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Open / Edit</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleExport(table, 'pdf')}
                      className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 transition"
                      title="Export PDF"
                    >
                      <FileText className="w-3.5 h-3.5 text-red-400" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport(table, 'docx')}
                      className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 transition"
                      title="Export DOCX"
                    >
                      <FileDown className="w-3.5 h-3.5 text-sky-400" />
                      <span>DOCX</span>
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setDeletingTable(table)}
                        className="p-2 rounded-lg bg-red-950/50 hover:bg-red-900/60 border border-red-900/60 text-red-400 transition"
                        title="Delete table"
                        aria-label={`Delete ${table.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Inline Delete Confirmation */}
      {deletingTable && isAdmin && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-slate-900 border border-red-800/70 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 flex-shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">
                  Delete &ldquo;{deletingTable.name}&rdquo;?
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  This permanently removes Central Expenditure table{' '}
                  <strong className="text-slate-200">{deletingTable.code}</strong> and its{' '}
                  {deletingTable.entries.length} entry(ies). Retirements and Funding records will not be affected.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingTable(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition"
              >
                Delete Table
              </button>
            </div>
          </div>
        </div>
      )}

      <CentralExpenditureModal
        isOpen={showModal}
        currentUser={currentUser}
        existingTable={editingTable}
        readOnly={!isAdmin}
        onClose={() => {
          setShowModal(false);
          setEditingTable(null);
        }}
        onSaved={handleSaved}
      />
    </div>
  );
};
