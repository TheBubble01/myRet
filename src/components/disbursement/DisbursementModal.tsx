import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Edit3,
  Trash2,
  Save,
  FileText,
  FileDown,
  AlertCircle,
  CheckCircle2,
  Building2,
  UserCheck,
  Send,
} from 'lucide-react';
import { DisbursementEntry, DisbursementTable, UserProfile } from '../../types';
import { storage } from '../../utils/storage';
import { isUserAdmin, supabase } from '../../utils/supabaseClient';
import { generateUUID } from '../../utils/codeGenerator';
import { formatNaira } from '../../utils/currency';
import { formatDisplayDate } from '../../utils/reportData';
import {
  calculateDisbursementTotal,
  generateDisbursementCode,
  sortDisbursementEntries,
} from '../../utils/disbursementCalculations';
import {
  exportDisbursementDOCX,
  exportDisbursementPDF,
} from '../../utils/disbursementExport';

interface KnownEngineerOption {
  id?: string;
  name: string;
  email?: string;
  placement?: string;
}

interface DisbursementModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  tableToEdit?: DisbursementTable | null;
  onSaved: (saved: DisbursementTable) => void;
}

export const DisbursementModal: React.FC<DisbursementModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  tableToEdit,
  onSaved,
}) => {
  const isAdmin = isUserAdmin(currentUser);
  const canEdit = isAdmin && (!tableToEdit || tableToEdit.ownerId === currentUser.id);

  const [siteName, setSiteName] = useState('');
  const [engineerId, setEngineerId] = useState<string>('');
  const [engineerName, setEngineerName] = useState('');
  const [engineerEmail, setEngineerEmail] = useState('');
  const [entries, setEntries] = useState<DisbursementEntry[]>([]);

  // Inline entry form state
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entryDateOfRetirement, setEntryDateOfRetirement] = useState('');
  const [entryDateOfTransfer, setEntryDateOfTransfer] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [entryAmount, setEntryAmount] = useState('');
  const [entryComment, setEntryComment] = useState('');

  const [onlineEngineers, setOnlineEngineers] = useState<KnownEngineerOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setFeedback(null);
    setEditingEntryId(null);
    setEntryDateOfRetirement('');
    setEntryDateOfTransfer(new Date().toISOString().slice(0, 10));
    setEntryAmount('');
    setEntryComment('');

    if (tableToEdit) {
      setSiteName(tableToEdit.siteName || '');
      setEngineerId(tableToEdit.engineerId || '');
      setEngineerName(tableToEdit.engineerName || '');
      setEngineerEmail(tableToEdit.engineerEmail || '');
      setEntries(sortDisbursementEntries(tableToEdit.entries || []));
    } else {
      setSiteName('');
      setEngineerId('');
      setEngineerName('');
      setEngineerEmail('');
      setEntries([]);
    }
  }, [isOpen, tableToEdit]);

  // Opportunistically fetch existing registered engineers when online (Admin only).
  // Gracefully stays silent offline or when admin service key isn't configured.
  useEffect(() => {
    if (!isOpen || !isAdmin || !canEdit) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const res = await fetch('/api/admin/users', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const json = await res.json();
        const list = Array.isArray(json?.users) ? json.users : [];
        if (cancelled) return;
        setOnlineEngineers(
          list.map((u: any) => ({
            id: u.id,
            name: u.user_metadata?.name || u.email?.split('@')[0] || 'Site Engineer',
            email: u.email || '',
            placement: u.user_metadata?.placement || '',
          }))
        );
      } catch {
        // Offline or server endpoint unavailable — local sources still work
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, isAdmin, canEdit]);

  const existingSiteNames = useMemo(() => {
    const names = new Set<string>();
    storage.getRetirements(false).forEach((r) => {
      if (r.project?.trim()) names.add(r.project.trim());
    });
    storage.getDisbursements().forEach((d) => {
      if (d.siteName?.trim()) names.add(d.siteName.trim());
    });
    onlineEngineers.forEach((e) => {
      if (e.placement?.trim() && !/site project/i.test(e.placement.trim())) {
        names.add(e.placement.trim());
      }
    });
    return Array.from(names).sort();
  }, [isOpen, onlineEngineers]);

  const knownEngineers = useMemo<KnownEngineerOption[]>(() => {
    const map = new Map<string, KnownEngineerOption>();
    const addOption = (opt: KnownEngineerOption) => {
      const name = (opt.name || '').trim();
      if (!name) return;
      const key = (opt.id || opt.email || name).toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: opt.id,
          name,
          email: opt.email?.trim() || undefined,
          placement: opt.placement?.trim() || undefined,
        });
      }
    };

    onlineEngineers.forEach(addOption);
    storage.getAllUsers().forEach((u) =>
      addOption({ id: u.id, name: u.name, email: u.email, placement: u.placement })
    );
    storage.getRetirements(false).forEach((r) => {
      addOption({ id: r.ownerId, name: r.ownerName, placement: r.project });
      (r.access || []).forEach((a) =>
        addOption({ id: a.userId, name: a.userName, email: a.userEmail, placement: r.project })
      );
    });
    storage.getDisbursements().forEach((d) =>
      addOption({ id: d.engineerId, name: d.engineerName, email: d.engineerEmail, placement: d.siteName })
    );

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [isOpen, onlineEngineers]);

  const sortedEntries = useMemo(() => sortDisbursementEntries(entries), [entries]);
  const totalDisbursed = useMemo(() => calculateDisbursementTotal(entries), [entries]);

  if (!isOpen) return null;

  const resetEntryForm = () => {
    setEditingEntryId(null);
    setEntryDateOfRetirement('');
    setEntryDateOfTransfer(new Date().toISOString().slice(0, 10));
    setEntryAmount('');
    setEntryComment('');
  };

  const handleSelectKnownEngineer = (value: string) => {
    const matched = knownEngineers.find(
      (opt) => (opt.id && opt.id === value) || `${opt.name}|${opt.email || ''}` === value
    );
    if (!matched) {
      setEngineerId('');
      return;
    }
    setEngineerId(matched.id || '');
    setEngineerName(matched.name);
    setEngineerEmail(matched.email || '');
    if (!siteName.trim() && matched.placement && !/site project/i.test(matched.placement)) {
      setSiteName(matched.placement);
    }
  };

  const handleAddOrUpdateEntry = () => {
    setError(null);
    setFeedback(null);

    if (!entryDateOfTransfer.trim()) {
      setError('Date of Transfer is required.');
      return;
    }
    const parsedAmount = Number(entryAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid disbursement amount greater than ₦0.');
      return;
    }

    const now = new Date().toISOString();
    if (editingEntryId) {
      setEntries((prev) =>
        sortDisbursementEntries(
          prev.map((e) =>
            e.id === editingEntryId
              ? {
                  ...e,
                  dateOfRetirement: entryDateOfRetirement.trim() || undefined,
                  dateOfTransfer: entryDateOfTransfer.trim(),
                  amount: Math.round(parsedAmount * 100) / 100,
                  comment: entryComment.trim(),
                  updatedAt: now,
                }
              : e
          )
        )
      );
      setFeedback('Transfer entry updated. Save the table to persist changes.');
    } else {
      const nextEntry: DisbursementEntry = {
        id: generateUUID(),
        dateOfRetirement: entryDateOfRetirement.trim() || undefined,
        dateOfTransfer: entryDateOfTransfer.trim(),
        amount: Math.round(parsedAmount * 100) / 100,
        comment: entryComment.trim(),
        createdAt: now,
        updatedAt: now,
      };
      setEntries((prev) => sortDisbursementEntries([...prev, nextEntry]));
      setFeedback('Transfer entry added. Save the table to persist changes.');
    }

    resetEntryForm();
  };

  const handleEditEntry = (entry: DisbursementEntry) => {
    setEditingEntryId(entry.id);
    setEntryDateOfRetirement(entry.dateOfRetirement || '');
    setEntryDateOfTransfer(entry.dateOfTransfer || '');
    setEntryAmount(String(entry.amount));
    setEntryComment(entry.comment || '');
    setError(null);
    setFeedback(null);
  };

  const handleDeleteEntry = (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
    if (editingEntryId === id) resetEntryForm();
    setFeedback('Transfer entry removed. Save the table to persist changes.');
  };

  const buildDraftTable = (): DisbursementTable => {
    const now = new Date().toISOString();
    return {
      id: tableToEdit?.id || generateUUID(),
      code: tableToEdit?.code || generateDisbursementCode(),
      siteName: siteName.trim(),
      engineerId: engineerId.trim() || undefined,
      engineerName: engineerName.trim(),
      engineerEmail: engineerEmail.trim() || undefined,
      entries: sortDisbursementEntries(entries),
      ownerId: tableToEdit?.ownerId || currentUser.id,
      ownerName: tableToEdit?.ownerName || currentUser.name,
      ownerDesignation: tableToEdit?.ownerDesignation || currentUser.designation,
      ownerEmail: tableToEdit?.ownerEmail || currentUser.email,
      createdAt: tableToEdit?.createdAt || now,
      updatedAt: now,
      hasSyncedToCloud: tableToEdit?.hasSyncedToCloud ?? false,
      syncStatus: 'pending',
    };
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (!canEdit) return;
    if (!siteName.trim()) {
      setError('Please enter the site / project name.');
      return;
    }
    if (!engineerName.trim()) {
      setError('Please select or enter the site engineer name.');
      return;
    }

    const saved = storage.saveDisbursement(buildDraftTable());
    onSaved(saved);
    setFeedback('Disbursement table saved.');
  };

  const handleExport = async (format: 'pdf' | 'docx') => {
    setError(null);
    setFeedback(null);
    const snapshot = tableToEdit && !canEdit ? tableToEdit : buildDraftTable();
    if (!snapshot.siteName || !snapshot.engineerName) {
      setError('Please enter both Site Name and Engineer Name before exporting.');
      return;
    }

    setExportingFormat(format);
    try {
      const fileName =
        format === 'pdf'
          ? await exportDisbursementPDF(snapshot)
          : await exportDisbursementDOCX(snapshot);
      setFeedback(`Downloaded ${fileName}`);
    } catch (err: any) {
      setError(err?.message || `Failed to export ${format.toUpperCase()}.`);
    } finally {
      setExportingFormat(null);
    }
  };

  const selectedDropdownVal = (() => {
    if (!engineerId && !engineerName) return '';
    const match = knownEngineers.find(
      (opt) =>
        (engineerId && opt.id === engineerId) ||
        (engineerEmail && opt.email?.toLowerCase() === engineerEmail.toLowerCase()) ||
        opt.name.toLowerCase() === engineerName.toLowerCase()
    );
    if (!match) return '';
    return match.id || `${match.name}|${match.email || ''}`;
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl max-h-[92vh] rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl text-slate-100 flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-8 h-8 rounded-lg bg-[#1B365D] border border-sky-700/60 text-amber-400 flex items-center justify-center flex-shrink-0">
                <Send className="w-4 h-4" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-white truncate">
                {tableToEdit
                  ? canEdit
                    ? 'Edit Disbursement Table'
                    : 'View Disbursement Table'
                  : 'New Disbursement Table'}
              </h2>
              {tableToEdit && (
                <span className="text-[11px] font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                  {tableToEdit.code}
                </span>
              )}
              {!canEdit && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  Read Only
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {canEdit
                ? 'Record transfers sent by Admin to a site engineer. Kept independent from Funds Received and site expenditure totals.'
                : 'Transfers recorded by Admin for your site. Continue recording funds actually received manually in your Funds Received Breakdown.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition flex-shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <form
          onSubmit={handleSave}
          className="flex-1 overflow-y-auto p-5 space-y-5"
        >
          {error && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {feedback && (
            <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-800 text-emerald-200 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {/* Site & Engineer Identification */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 rounded-xl bg-slate-950/60 border border-slate-800">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                <Building2 className="w-3 h-3 text-amber-400" />
                Site / Project Name *
              </label>
              <input
                type="text"
                list="disbursement-site-suggestions"
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="e.g. Maraku Site"
                disabled={!canEdit}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500 disabled:opacity-60"
              />
              <datalist id="disbursement-site-suggestions">
                {existingSiteNames.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            {canEdit && knownEngineers.length > 0 && (
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
                  <UserCheck className="w-3 h-3 text-emerald-400" />
                  Select Known Engineer
                </label>
                <select
                  value={selectedDropdownVal}
                  onChange={(e) => handleSelectKnownEngineer(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="">-- Choose engineer or type manually --</option>
                  {knownEngineers.map((eng) => {
                    const optVal = eng.id || `${eng.name}|${eng.email || ''}`;
                    return (
                      <option key={optVal} value={optVal}>
                        {eng.name}
                        {eng.email ? ` (${eng.email})` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Engineer Name *
              </label>
              <input
                type="text"
                value={engineerName}
                onChange={(e) => setEngineerName(e.target.value)}
                placeholder="e.g. Engineer A"
                disabled={!canEdit}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500 disabled:opacity-60"
              />
            </div>

            {canEdit && (
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Engineer Email (Optional — helps match read-only view)
                </label>
                <input
                  type="email"
                  value={engineerEmail}
                  onChange={(e) => setEngineerEmail(e.target.value)}
                  placeholder="engineer@example.com"
                  className="w-full sm:max-w-sm px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
            )}
          </div>

          {/* Add / Edit Transfer Entry Form (Admin Only) */}
          {canEdit && (
            <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  {editingEntryId ? 'Edit Transfer Entry' : 'Add Transfer Entry'}
                </h3>
                {editingEntryId && (
                  <button
                    type="button"
                    onClick={resetEntryForm}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Date of Retirement <span className="text-slate-500">(optional)</span>
                  </label>
                  <input
                    type="date"
                    value={entryDateOfRetirement}
                    onChange={(e) => setEntryDateOfRetirement(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Date of Transfer *
                  </label>
                  <input
                    type="date"
                    value={entryDateOfTransfer}
                    onChange={(e) => setEntryDateOfTransfer(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Amount (₦) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={entryAmount}
                    onChange={(e) => setEntryAmount(e.target.value)}
                    placeholder="e.g. 200000"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Comment
                  </label>
                  <input
                    type="text"
                    value={entryComment}
                    onChange={(e) => setEntryComment(e.target.value)}
                    placeholder="e.g. Initial funding"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleAddOrUpdateEntry}
                  className="px-4 py-2 rounded-lg bg-[#1B365D] hover:bg-[#244675] text-white text-xs font-bold flex items-center gap-1.5 border border-sky-700/60 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{editingEntryId ? 'Update Entry' : 'Add Transfer'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Disbursement Entries Table */}
          <div className="rounded-xl border border-slate-700 overflow-hidden bg-white text-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#1B365D] text-white">
                    <th className="px-3 py-2.5 text-center font-bold border-r border-slate-600/40 w-12">
                      S/N
                    </th>
                    <th className="px-3 py-2.5 text-center font-bold border-r border-slate-600/40 whitespace-nowrap">
                      Date of Retirement
                    </th>
                    <th className="px-3 py-2.5 text-center font-bold border-r border-slate-600/40 whitespace-nowrap">
                      Date of Transfer
                    </th>
                    <th className="px-3 py-2.5 text-right font-bold border-r border-slate-600/40 whitespace-nowrap">
                      Amount
                    </th>
                    <th className="px-3 py-2.5 text-left font-bold border-r border-slate-600/40">
                      Comment
                    </th>
                    {canEdit && (
                      <th className="px-3 py-2.5 text-center font-bold w-20">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sortedEntries.length === 0 ? (
                    <tr className="bg-white">
                      <td
                        colSpan={canEdit ? 6 : 5}
                        className="px-4 py-6 text-center text-slate-500 text-xs"
                      >
                        No transfer entries recorded yet.
                      </td>
                    </tr>
                  ) : (
                    sortedEntries.map((entry, idx) => (
                      <tr
                        key={entry.id}
                        className={
                          idx % 2 === 1
                            ? 'bg-[#F8FAFC] border-t border-slate-200'
                            : 'bg-white border-t border-slate-200'
                        }
                      >
                        <td className="px-3 py-2.5 text-center font-semibold text-slate-700 border-r border-slate-200">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2.5 text-center text-slate-700 border-r border-slate-200 whitespace-nowrap">
                          {entry.dateOfRetirement ? formatDisplayDate(entry.dateOfRetirement) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center text-slate-800 border-r border-slate-200 whitespace-nowrap">
                          {formatDisplayDate(entry.dateOfTransfer)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 border-r border-slate-200 whitespace-nowrap">
                          {formatNaira(entry.amount)}
                        </td>
                        <td className="px-3 py-2.5 text-left text-slate-700 border-r border-slate-200">
                          {entry.comment || '—'}
                        </td>
                        {canEdit && (
                          <td className="px-2 py-2 text-center">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleEditEntry(entry)}
                                className="p-1 rounded hover:bg-amber-100 text-slate-600 hover:text-amber-700 transition"
                                title="Edit transfer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteEntry(entry.id)}
                                className="p-1 rounded hover:bg-red-100 text-slate-600 hover:text-red-700 transition"
                                title="Delete transfer"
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
                  <tr className="bg-[#E2E8F0] border-t-2 border-slate-300 font-bold text-slate-900">
                    <td className="px-3 py-2.5" colSpan={2} />
                    <td className="px-3 py-2.5 text-right uppercase tracking-wide">TOTAL</td>
                    <td className="px-3 py-2.5 text-right font-mono font-black whitespace-nowrap">
                      {formatNaira(totalDisbursed)}
                    </td>
                    <td className="px-3 py-2.5" colSpan={canEdit ? 2 : 1} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </form>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-950/80 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => handleExport('pdf')}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-amber-400 text-xs font-semibold flex items-center gap-1.5 border border-slate-700 transition disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{exportingFormat === 'pdf' ? 'Exporting...' : 'Export PDF'}</span>
            </button>
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => handleExport('docx')}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-sky-400 text-xs font-semibold flex items-center gap-1.5 border border-slate-700 transition disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{exportingFormat === 'docx' ? 'Exporting...' : 'Export DOCX'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-semibold transition"
            >
              Close
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={handleSave}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-md shadow-amber-500/10 transition"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Disbursement</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
