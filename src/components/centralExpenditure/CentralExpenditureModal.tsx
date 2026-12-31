import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Edit3,
  Check,
  AlertTriangle,
  CheckCircle2,
  FileText,
  FileDown,
  Save,
  Settings2,
} from 'lucide-react';
import {
  CentralExpenditureEntry,
  CentralExpenditureTable,
  UserProfile,
} from '../../types';
import { generateUUID } from '../../utils/codeGenerator';
import { formatNaira } from '../../utils/currency';
import { storage } from '../../utils/storage';
import { formatDisplayDate } from '../../utils/reportData';
import {
  calculateCentralExpenditureTotal,
  generateCentralExpenditureCode,
  parseCentralExpenditureAmount,
  sortCentralExpenditureEntries,
} from '../../utils/centralExpenditureCalculations';
import {
  exportCentralExpenditureDOCX,
  exportCentralExpenditurePDF,
} from '../../utils/centralExpenditureExport';

interface CentralExpenditureModalProps {
  isOpen: boolean;
  currentUser: UserProfile;
  existingTable: CentralExpenditureTable | null;
  readOnly?: boolean;
  onClose: () => void;
  onSaved: (saved: CentralExpenditureTable) => void;
}

function buildInitialDraft(
  existing: CentralExpenditureTable | null,
  currentUser: UserProfile
): CentralExpenditureTable {
  if (existing) {
    return {
      ...existing,
      entries: existing.entries.map((e) => ({ ...e })),
    };
  }
  const now = new Date().toISOString();
  return {
    id: generateUUID(),
    code: generateCentralExpenditureCode(),
    name: 'Central Expenditure',
    siteName: '',
    entries: [],
    ownerId: currentUser.id,
    ownerName: currentUser.name,
    ownerDesignation: currentUser.designation || 'Admin',
    ownerEmail: currentUser.email,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
  };
}

function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const CentralExpenditureModal: React.FC<CentralExpenditureModalProps> = ({
  isOpen,
  currentUser,
  existingTable,
  readOnly = false,
  onClose,
  onSaved,
}) => {
  const [draft, setDraft] = useState<CentralExpenditureTable>(() =>
    buildInitialDraft(existingTable, currentUser)
  );

  // Separate config modal state behind Edit button
  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [configName, setConfigName] = useState('');
  const [configSite, setConfigSite] = useState('');

  // Row entry form state
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entryDate, setEntryDate] = useState(todayISO());
  const [entryDescription, setEntryDescription] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const next = buildInitialDraft(existingTable, currentUser);
    setDraft(next);
    setShowConfigPanel(false);
    setEditingEntryId(null);
    setEntryDate(todayISO());
    setEntryDescription('');
    setEntryAmount('');
    setStatusMessage(null);
  }, [isOpen, existingTable, currentUser]);

  const siteSuggestions = useMemo(() => {
    const sites = new Set<string>();
    for (const r of storage.getRetirements(false)) {
      if (r.project?.trim()) sites.add(r.project.trim());
    }
    for (const t of storage.getCentralExpenditureTables()) {
      if (t.siteName?.trim()) sites.add(t.siteName.trim());
    }
    return Array.from(sites).sort((a, b) => a.localeCompare(b));
  }, [isOpen]);

  const sortedEntries = useMemo(
    () => sortCentralExpenditureEntries(draft.entries || []),
    [draft.entries]
  );

  const totalAmount = useMemo(
    () => calculateCentralExpenditureTotal(sortedEntries),
    [sortedEntries]
  );

  if (!isOpen) return null;

  const handleOpenConfig = () => {
    setConfigName(draft.name);
    setConfigSite(draft.siteName);
    setShowConfigPanel(true);
  };

  const handleSaveConfig = () => {
    setDraft((prev) => ({
      ...prev,
      name: configName.trim() || 'Central Expenditure',
      siteName: configSite.trim(),
    }));
    setShowConfigPanel(false);
    setStatusMessage({
      type: 'success',
      text: 'Table details updated. Click "Save Table" to persist changes.',
    });
  };

  const resetEntryForm = () => {
    setEditingEntryId(null);
    setEntryDate(todayISO());
    setEntryDescription('');
    setEntryAmount('');
  };

  const handleStartEditEntry = (entry: CentralExpenditureEntry) => {
    setEditingEntryId(entry.id);
    setEntryDate(entry.date || todayISO());
    setEntryDescription(entry.description || '');
    setEntryAmount(String(entry.amount ?? ''));
    setStatusMessage(null);
  };

  const handleSubmitEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!entryDate.trim()) {
      setStatusMessage({ type: 'error', text: 'Select a valid Date.' });
      return;
    }
    if (!entryDescription.trim()) {
      setStatusMessage({ type: 'error', text: 'Enter a Description for this entry.' });
      return;
    }
    const parsedAmount = parseCentralExpenditureAmount(entryAmount);
    if (parsedAmount === null) {
      setStatusMessage({
        type: 'error',
        text: 'Enter a valid non-negative monetary Amount.',
      });
      return;
    }

    const now = new Date().toISOString();
    if (editingEntryId) {
      setDraft((prev) => ({
        ...prev,
        entries: prev.entries.map((item) =>
          item.id === editingEntryId
            ? {
                ...item,
                date: entryDate.trim(),
                description: entryDescription.trim(),
                amount: parsedAmount,
                updatedAt: now,
              }
            : item
        ),
      }));
      setStatusMessage({ type: 'success', text: 'Entry updated.' });
    } else {
      const newEntry: CentralExpenditureEntry = {
        id: generateUUID(),
        date: entryDate.trim(),
        description: entryDescription.trim(),
        amount: parsedAmount,
        createdAt: now,
        updatedAt: now,
      };
      setDraft((prev) => ({
        ...prev,
        entries: [...prev.entries, newEntry],
      }));
      setStatusMessage({ type: 'success', text: 'Entry added.' });
    }
    resetEntryForm();
  };

  const handleDeleteEntry = (entryId: string) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      entries: prev.entries.filter((item) => item.id !== entryId),
    }));
    if (editingEntryId === entryId) {
      resetEntryForm();
    }
  };

  const buildNormalizedDraft = (): CentralExpenditureTable => ({
    ...draft,
    name: draft.name.trim() || 'Central Expenditure',
    siteName: draft.siteName.trim(),
    entries: sortCentralExpenditureEntries(draft.entries || []),
  });

  const handleSave = () => {
    if (readOnly) return;
    const saved = storage.saveCentralExpenditureTable(buildNormalizedDraft());
    onSaved(saved);
  };

  const handleExport = async (format: 'pdf' | 'docx') => {
    setStatusMessage(null);
    try {
      const target = buildNormalizedDraft();
      const fileName =
        format === 'pdf'
          ? await exportCentralExpenditurePDF(target)
          : await exportCentralExpenditureDOCX(target);
      setStatusMessage({ type: 'success', text: `Downloaded ${fileName}` });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || `Failed to export ${format.toUpperCase()}.`,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-start justify-center p-2 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="central-exp-modal-title"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-4xl my-2 sm:my-4 flex flex-col overflow-hidden">
        {/* Compact Header with Title + Edit Button */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                id="central-exp-modal-title"
                className="text-base sm:text-lg font-black text-white truncate max-w-full"
              >
                {draft.name || 'Central Expenditure'}
              </h2>
              {!readOnly && (
                <button
                  type="button"
                  onClick={handleOpenConfig}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 border border-slate-600 text-amber-300 text-xs font-bold transition flex-shrink-0"
                  aria-label="Edit table name and site"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                {draft.code}
              </span>
              {readOnly && (
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  Read-Only
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
              {draft.siteName ? `${draft.siteName} · ` : ''}
              {sortedEntries.length} entry(ies) · Central Expenditure
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition flex-shrink-0"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3 sm:p-6 space-y-4 overflow-y-auto max-h-[75vh]">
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
                  <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0" />
                )}
                <span>{statusMessage.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="text-[11px] opacity-75 hover:opacity-100 flex-shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Compact Entry Form (Admin only) */}
          {!readOnly && (
            <form
              onSubmit={handleSubmitEntry}
              className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  {editingEntryId ? 'Edit Entry' : 'Add Central Expense'}
                </h3>
                {editingEntryId && (
                  <button
                    type="button"
                    onClick={resetEntryForm}
                    className="text-[11px] text-slate-400 hover:text-white underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Description
                  </label>
                  <input
                    type="text"
                    value={entryDescription}
                    onChange={(e) => setEntryDescription(e.target.value)}
                    placeholder="e.g. Equipment transport, Central supplies"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Amount (₦)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={entryAmount}
                    onChange={(e) => setEntryAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition"
                >
                  {editingEntryId ? (
                    <>
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                      <span>Update Entry</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5 stroke-[3]" />
                      <span>Add Entry</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* Main Table with Merged TOTAL Row */}
          <div className="rounded-xl border border-slate-700 overflow-hidden bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#1B365D] text-white">
                    <th className="px-3 py-2.5 border-r border-slate-600/40 text-center font-bold w-12">
                      S/N
                    </th>
                    <th className="px-3 py-2.5 border-r border-slate-600/40 text-center font-bold w-28 whitespace-nowrap">
                      Date
                    </th>
                    <th className="px-3 py-2.5 border-r border-slate-600/40 text-left font-bold">
                      Description
                    </th>
                    <th className="px-3 py-2.5 border-r border-slate-600/40 text-right font-bold w-36 whitespace-nowrap">
                      Amount
                    </th>
                    {!readOnly && (
                      <th className="px-3 py-2.5 text-center font-bold w-24">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sortedEntries.length === 0 ? (
                    <tr>
                      <td
                        colSpan={readOnly ? 4 : 5}
                        className="px-4 py-6 text-center text-slate-500 bg-white italic"
                      >
                        No entries recorded yet.
                      </td>
                    </tr>
                  ) : (
                    sortedEntries.map((entry, idx) => (
                      <tr
                        key={entry.id}
                        className={`${
                          idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'
                        } ${
                          editingEntryId === entry.id
                            ? 'ring-2 ring-inset ring-amber-400'
                            : ''
                        } border-t border-slate-200`}
                      >
                        <td className="px-3 py-2 text-center font-semibold text-slate-600 border-r border-slate-200">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2 text-center text-slate-800 border-r border-slate-200 whitespace-nowrap">
                          {entry.date ? formatDisplayDate(entry.date) : '—'}
                        </td>
                        <td className="px-3 py-2 text-left text-slate-800 border-r border-slate-200">
                          {entry.description || '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-slate-900 border-r border-slate-200 tabular-nums whitespace-nowrap">
                          {formatNaira(entry.amount || 0)}
                        </td>
                        {!readOnly && (
                          <td className="px-2 py-2 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleStartEditEntry(entry)}
                                className="p-1.5 rounded bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800 transition"
                                title="Edit entry"
                                aria-label={`Edit entry ${idx + 1}`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteEntry(entry.id)}
                                className="p-1.5 rounded bg-slate-100 hover:bg-red-100 text-slate-700 hover:text-red-700 transition"
                                title="Delete entry"
                                aria-label={`Delete entry ${idx + 1}`}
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
                <tfoot>
                  <tr className="bg-[#E2E8F0] border-t-2 border-slate-500 text-slate-950 font-black">
                    <td
                      colSpan={3}
                      className="px-3 py-2.5 text-right border-r border-slate-400 tracking-wide whitespace-nowrap"
                    >
                      TOTAL
                    </td>
                    <td className="px-3 py-2.5 text-right border-r border-slate-300 tabular-nums whitespace-nowrap text-sm">
                      {formatNaira(totalAmount)}
                    </td>
                    {!readOnly && <td className="px-3 py-2.5" />}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-950/90 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <FileText className="w-3.5 h-3.5 text-red-400" />
              <span>Export PDF</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport('docx')}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <FileDown className="w-3.5 h-3.5 text-sky-400" />
              <span>Export DOCX</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
            >
              {readOnly ? 'Close' : 'Cancel'}
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={handleSave}
                className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/10 transition"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Table</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Compact Table Settings Modal (opened via Edit button) */}
      {showConfigPanel && !readOnly && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-md flex flex-col overflow-hidden">
            <div className="px-4 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-black text-white">Edit Table Details</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowConfigPanel(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Table Name
                </label>
                <input
                  type="text"
                  value={configName}
                  onChange={(e) => setConfigName(e.target.value)}
                  placeholder="Central Expenditure"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Site / Project Name (Optional)
                </label>
                <input
                  type="text"
                  list="central-site-suggestions"
                  value={configSite}
                  onChange={(e) => setConfigSite(e.target.value)}
                  placeholder="e.g. Lekki Phase 2"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                />
                <datalist id="central-site-suggestions">
                  {siteSuggestions.map((site) => (
                    <option key={site} value={site} />
                  ))}
                </datalist>
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-950/90 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConfigPanel(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveConfig}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
