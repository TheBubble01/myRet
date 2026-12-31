import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Edit3,
  ArrowLeft,
  ArrowRight,
  Columns3,
  AlertTriangle,
  CheckCircle2,
  FileText,
  FileDown,
  Save,
  Check,
  Settings2,
} from 'lucide-react';
import {
  ArtisanColumn,
  ArtisanColumnType,
  ArtisanRow,
  ArtisanTable,
  UserProfile,
} from '../../types';
import { generateUUID } from '../../utils/codeGenerator';
import { formatNaira } from '../../utils/currency';
import { storage } from '../../utils/storage';
import {
  calculateArtisanTableTotals,
  createDefaultArtisanColumns,
  formatArtisanCellDisplay,
  generateArtisanCode,
  getArtisanFooterSpans,
  inspectColumnTypeChange,
  isValueCompatibleWithColumnType,
} from '../../utils/artisanCalculations';
import {
  exportArtisanTableDOCX,
  exportArtisanTablePDF,
} from '../../utils/artisanExport';

interface ArtisanTableModalProps {
  isOpen: boolean;
  currentUser: UserProfile;
  existingTable: ArtisanTable | null;
  onClose: () => void;
  onSaved: (saved: ArtisanTable) => void;
}

interface ConfigDraftState {
  name: string;
  siteName: string;
  columns: ArtisanColumn[];
  removedColumnIds: string[];
}

const COLUMN_TYPE_LABELS: Record<ArtisanColumnType, string> = {
  text: 'Text',
  date: 'Date',
  number: 'Number',
  amount: 'Amount (₦)',
};

const COLUMN_TYPE_BADGES: Record<ArtisanColumnType, string> = {
  text: 'bg-slate-800 text-slate-300 border-slate-700',
  date: 'bg-sky-950/60 text-sky-300 border-sky-800/70',
  number: 'bg-indigo-950/60 text-indigo-300 border-indigo-800/70',
  amount: 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70',
};

function createEmptyDraftValues(columns: ArtisanColumn[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const col of columns) {
    values[col.id] = '';
  }
  return values;
}

function buildInitialDraft(
  existing: ArtisanTable | null,
  currentUser: UserProfile
): ArtisanTable {
  if (existing) {
    return {
      ...existing,
      columns: existing.columns.map((c) => ({ ...c })),
      rows: existing.rows.map((r) => ({
        ...r,
        values: { ...(r.values || {}) },
      })),
    };
  }
  const now = new Date().toISOString();
  return {
    id: generateUUID(),
    code: generateArtisanCode(),
    name: 'Artisan',
    siteName: '',
    columns: createDefaultArtisanColumns(),
    rows: [],
    ownerId: currentUser.id,
    ownerName: currentUser.name,
    ownerDesignation: currentUser.designation || 'User',
    ownerEmail: currentUser.email,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
  };
}

export const ArtisanTableModal: React.FC<ArtisanTableModalProps> = ({
  isOpen,
  currentUser,
  existingTable,
  onClose,
  onSaved,
}) => {
  const [draft, setDraft] = useState<ArtisanTable>(() =>
    buildInitialDraft(existingTable, currentUser)
  );

  // Separate configuration panel state so Cancel leaves table & row edits untouched
  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [configDraft, setConfigDraft] = useState<ConfigDraftState | null>(null);
  const [newColLabel, setNewColLabel] = useState('');
  const [newColType, setNewColType] = useState<ArtisanColumnType>('text');
  const [deletingColumnId, setDeletingColumnId] = useState<string | null>(null);
  const [columnNotice, setColumnNotice] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  // Row entry state
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [rowDraft, setRowDraft] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const next = buildInitialDraft(existingTable, currentUser);
    setDraft(next);
    setShowConfigPanel(false);
    setConfigDraft(null);
    setEditingRowId(null);
    setRowDraft(createEmptyDraftValues(next.columns));
    setNewColLabel('');
    setNewColType('text');
    setDeletingColumnId(null);
    setColumnNotice(null);
    setConfigError(null);
    setStatusMessage(null);
  }, [isOpen, existingTable, currentUser]);

  const siteSuggestions = useMemo(() => {
    const sites = new Set<string>();
    const retirements = storage.getRetirements(false);
    for (const r of retirements) {
      if (r.project?.trim()) sites.add(r.project.trim());
    }
    const tables = storage.getArtisanTables({ ownerId: currentUser.id });
    for (const t of tables) {
      if (t.siteName?.trim()) sites.add(t.siteName.trim());
    }
    return Array.from(sites).sort((a, b) => a.localeCompare(b));
  }, [currentUser.id, isOpen]);

  const totals = useMemo(() => calculateArtisanTableTotals(draft), [draft]);

  const amountTotalMap = useMemo(
    () => new Map(totals.amountColumnTotals.map((t) => [t.columnId, t])),
    [totals.amountColumnTotals]
  );

  const footerSpans = useMemo(
    () => getArtisanFooterSpans(draft.columns),
    [draft.columns]
  );

  const incompatibleColumnWarnings = useMemo(() => {
    const warnings: Array<{
      columnId: string;
      label: string;
      type: ArtisanColumnType;
      count: number;
    }> = [];
    for (const col of draft.columns) {
      const check = inspectColumnTypeChange(draft.rows, col.id, col.type);
      if (check.incompatibleCount > 0) {
        warnings.push({
          columnId: col.id,
          label: col.label,
          type: col.type,
          count: check.incompatibleCount,
        });
      }
    }
    return warnings;
  }, [draft.columns, draft.rows]);

  if (!isOpen) return null;

  // --- Configuration Panel Open / Cancel / Save ---
  const handleOpenConfig = () => {
    setConfigDraft({
      name: draft.name,
      siteName: draft.siteName,
      columns: draft.columns.map((c) => ({ ...c })),
      removedColumnIds: [],
    });
    setNewColLabel('');
    setNewColType('text');
    setDeletingColumnId(null);
    setColumnNotice(null);
    setConfigError(null);
    setShowConfigPanel(true);
  };

  const handleCancelConfig = () => {
    setShowConfigPanel(false);
    setConfigDraft(null);
    setDeletingColumnId(null);
    setColumnNotice(null);
    setConfigError(null);
  };

  const handleSaveConfig = () => {
    if (!configDraft) return;
    if (configDraft.columns.length === 0) {
      setConfigError('An Artisan table must keep at least one column.');
      return;
    }

    const cleanedColumns = configDraft.columns.map((c, idx) => ({
      ...c,
      label: c.label.trim() || `Column ${idx + 1}`,
    }));
    const removedSet = new Set(configDraft.removedColumnIds);

    setDraft((prev) => ({
      ...prev,
      name: configDraft.name.trim() || 'Artisan',
      siteName: configDraft.siteName.trim(),
      columns: cleanedColumns,
      rows:
        removedSet.size > 0
          ? prev.rows.map((r) => {
              const nextValues = { ...(r.values || {}) };
              for (const colId of removedSet) {
                delete nextValues[colId];
              }
              return { ...r, values: nextValues };
            })
          : prev.rows,
    }));

    // Keep surviving rowDraft values intact when columns change
    setRowDraft((prev) => {
      const next: Record<string, string> = {};
      for (const col of cleanedColumns) {
        next[col.id] = prev[col.id] ?? '';
      }
      return next;
    });

    setShowConfigPanel(false);
    setConfigDraft(null);
    setDeletingColumnId(null);
    setColumnNotice(null);
    setConfigError(null);
    setStatusMessage({
      type: 'success',
      text: 'Table configuration updated. Click "Save Artisan Table" to persist all changes.',
    });
  };

  // --- Column Management (scoped inside configDraft) ---
  const handleAddColumn = () => {
    if (!configDraft) return;
    const trimmed = newColLabel.trim();
    if (!trimmed) {
      setConfigError('Enter a column name before adding.');
      return;
    }
    const newCol: ArtisanColumn = {
      id: generateUUID(),
      label: trimmed,
      type: newColType,
    };
    setConfigDraft((prev) =>
      prev ? { ...prev, columns: [...prev.columns, newCol] } : prev
    );
    setNewColLabel('');
    setConfigError(null);
    setColumnNotice(`Added "${trimmed}" (${COLUMN_TYPE_LABELS[newColType]}) column.`);
  };

  const handleRenameColumn = (columnId: string, label: string) => {
    setConfigDraft((prev) =>
      prev
        ? {
            ...prev,
            columns: prev.columns.map((c) =>
              c.id === columnId ? { ...c, label } : c
            ),
          }
        : prev
    );
  };

  const handleChangeColumnType = (columnId: string, nextType: ArtisanColumnType) => {
    if (!configDraft) return;
    const targetCol = configDraft.columns.find((c) => c.id === columnId);
    if (!targetCol || targetCol.type === nextType) return;

    const inspection = inspectColumnTypeChange(draft.rows, columnId, nextType);
    setConfigDraft((prev) =>
      prev
        ? {
            ...prev,
            columns: prev.columns.map((c) =>
              c.id === columnId ? { ...c, type: nextType } : c
            ),
          }
        : prev
    );

    if (inspection.incompatibleCount > 0) {
      setColumnNotice(
        `"${targetCol.label}" changed to ${COLUMN_TYPE_LABELS[nextType]}. All ${inspection.totalNonEmpty} existing value(s) are preserved; ${inspection.incompatibleCount} value(s) are incompatible with ${COLUMN_TYPE_LABELS[nextType]} and will be flagged (excluded from numeric totals).`
      );
    } else {
      setColumnNotice(
        `"${targetCol.label}" changed to ${COLUMN_TYPE_LABELS[nextType]}. All existing values preserved.`
      );
    }
    setConfigError(null);
  };

  const handleMoveColumn = (index: number, direction: -1 | 1) => {
    if (!configDraft) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= configDraft.columns.length) return;
    setConfigDraft((prev) => {
      if (!prev) return prev;
      const nextCols = [...prev.columns];
      const [moved] = nextCols.splice(index, 1);
      nextCols.splice(targetIndex, 0, moved);
      return { ...prev, columns: nextCols };
    });
  };

  const handleConfirmDeleteColumn = (columnId: string) => {
    if (!configDraft) return;
    if (configDraft.columns.length <= 1) {
      setConfigError('An Artisan table must keep at least one column.');
      setDeletingColumnId(null);
      return;
    }
    const col = configDraft.columns.find((c) => c.id === columnId);
    setConfigDraft((prev) =>
      prev
        ? {
            ...prev,
            columns: prev.columns.filter((c) => c.id !== columnId),
            removedColumnIds: [...prev.removedColumnIds, columnId],
          }
        : prev
    );
    setDeletingColumnId(null);
    setConfigError(null);
    if (col) {
      setColumnNotice(
        `Removed "${col.label}" column. Click Save to apply changes (existing data stays untouched if you Cancel).`
      );
    }
  };

  // --- Row Management ---
  const handleStartEditRow = (row: ArtisanRow) => {
    setEditingRowId(row.id);
    const nextValues: Record<string, string> = {};
    for (const col of draft.columns) {
      const raw = row.values?.[col.id];
      nextValues[col.id] = raw === undefined || raw === null ? '' : String(raw);
    }
    setRowDraft(nextValues);
    setStatusMessage(null);
  };

  const handleCancelEditRow = () => {
    setEditingRowId(null);
    setRowDraft(createEmptyDraftValues(draft.columns));
  };

  const handleSubmitRow = (e: React.FormEvent) => {
    e.preventDefault();
    const hasAnyValue = draft.columns.some(
      (col) => String(rowDraft[col.id] ?? '').trim() !== ''
    );
    if (!hasAnyValue) {
      setStatusMessage({
        type: 'error',
        text: 'Enter at least one value before adding or updating a row.',
      });
      return;
    }

    const now = new Date().toISOString();
    const values: Record<string, string | number> = {};
    for (const col of draft.columns) {
      const raw = String(rowDraft[col.id] ?? '').trim();
      if (!raw) {
        values[col.id] = '';
      } else if (col.type === 'amount' || col.type === 'number') {
        const cleaned = raw.replace(/[₦,\s]/g, '');
        if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
          values[col.id] = Number(cleaned);
        } else {
          // Preserve non-numeric text verbatim so data is never silently dropped
          values[col.id] = raw;
        }
      } else {
        values[col.id] = raw;
      }
    }

    if (editingRowId) {
      setDraft((prev) => ({
        ...prev,
        rows: prev.rows.map((r) =>
          r.id === editingRowId ? { ...r, values, updatedAt: now } : r
        ),
      }));
      setEditingRowId(null);
      setStatusMessage({ type: 'success', text: 'Row updated.' });
    } else {
      const newRow: ArtisanRow = {
        id: generateUUID(),
        values,
        createdAt: now,
        updatedAt: now,
      };
      setDraft((prev) => ({
        ...prev,
        rows: [...prev.rows, newRow],
      }));
      setStatusMessage({ type: 'success', text: 'Row added to table.' });
    }
    setRowDraft(createEmptyDraftValues(draft.columns));
  };

  const handleDeleteRow = (rowId: string) => {
    setDraft((prev) => ({
      ...prev,
      rows: prev.rows.filter((r) => r.id !== rowId),
    }));
    if (editingRowId === rowId) {
      setEditingRowId(null);
      setRowDraft(createEmptyDraftValues(draft.columns));
    }
  };

  // --- Save & Export ---
  const buildNormalizedDraft = (): ArtisanTable => {
    const cleanedColumns = draft.columns.map((c, idx) => ({
      ...c,
      label: c.label.trim() || `Column ${idx + 1}`,
    }));
    return {
      ...draft,
      name: draft.name.trim() || 'Artisan',
      siteName: draft.siteName.trim(),
      columns: cleanedColumns,
    };
  };

  const handleSave = () => {
    if (draft.columns.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'Add at least one column before saving.',
      });
      return;
    }
    const normalized = buildNormalizedDraft();
    const saved = storage.saveArtisanTable(normalized);
    onSaved(saved);
  };

  const handleExport = async (format: 'pdf' | 'docx') => {
    setStatusMessage(null);
    try {
      const target = buildNormalizedDraft();
      const fileName =
        format === 'pdf'
          ? await exportArtisanTablePDF(target)
          : await exportArtisanTableDOCX(target);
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
      aria-labelledby="artisan-modal-title"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-6xl my-2 sm:my-4 flex flex-col overflow-hidden">
        {/* Compact Modal Header with Table Title + Edit Button */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                id="artisan-modal-title"
                className="text-base sm:text-lg font-black text-white truncate max-w-full"
              >
                {draft.name || 'Artisan'}
              </h2>
              <button
                type="button"
                onClick={handleOpenConfig}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 border border-slate-600 text-amber-300 text-xs font-bold transition flex-shrink-0"
                aria-label="Edit table name, site, and columns"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {draft.code}
              </span>
              {draft.columns.length > 5 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-950/70 text-sky-300 border border-sky-800/80">
                  Landscape Export
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
              {draft.siteName ? `${draft.siteName} · ` : ''}
              {draft.columns.length} columns · {draft.rows.length} row(s)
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

        {/* Focused Entry Area Body */}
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

          {/* Incompatible Value Warnings (only displayed when needed) */}
          {incompatibleColumnWarnings.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-700/60 text-amber-200 text-xs space-y-1">
              <div className="font-bold flex items-center gap-2 text-amber-300">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <span>Incompatible values detected (preserved safely)</span>
              </div>
              <ul className="list-disc pl-6 space-y-0.5 text-[11px]">
                {incompatibleColumnWarnings.map((w) => (
                  <li key={w.columnId}>
                    Column <strong>{w.label}</strong> ({COLUMN_TYPE_LABELS[w.type]}):{' '}
                    {w.count} row value(s) do not match this type and are excluded from numeric totals.
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Add / Edit Entry Form */}
          <form
            onSubmit={handleSubmitRow}
            className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                {editingRowId ? 'Edit Row Entry' : 'Add Row Entry'}
              </h3>
              {editingRowId && (
                <button
                  type="button"
                  onClick={handleCancelEditRow}
                  className="text-[11px] text-slate-400 hover:text-white underline"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {draft.columns.map((col) => {
                const value = rowDraft[col.id] ?? '';
                const inputType =
                  col.type === 'date'
                    ? 'date'
                    : col.type === 'amount' || col.type === 'number'
                      ? 'number'
                      : 'text';
                const isNonCompatible =
                  value.trim() !== '' &&
                  !isValueCompatibleWithColumnType(value, col.type);
                return (
                  <div key={col.id}>
                    <label className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-300 mb-1">
                      <span className="truncate">{col.label}</span>
                      <span
                        className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border flex-shrink-0 ${COLUMN_TYPE_BADGES[col.type]}`}
                      >
                        {COLUMN_TYPE_LABELS[col.type]}
                      </span>
                    </label>
                    <input
                      type={isNonCompatible ? 'text' : inputType}
                      step={
                        !isNonCompatible && col.type === 'amount'
                          ? '0.01'
                          : !isNonCompatible && col.type === 'number'
                            ? 'any'
                            : undefined
                      }
                      value={value}
                      onChange={(e) =>
                        setRowDraft((prev) => ({
                          ...prev,
                          [col.id]: e.target.value,
                        }))
                      }
                      placeholder={
                        col.type === 'amount'
                          ? '0.00'
                          : col.type === 'number'
                            ? '0'
                            : col.type === 'date'
                              ? 'YYYY-MM-DD'
                              : `Enter ${col.label.toLowerCase()}`
                      }
                      className={`w-full px-3 py-2 rounded-lg bg-slate-900 border text-xs text-white placeholder-slate-500 focus:outline-none ${
                        isNonCompatible
                          ? 'border-amber-500/80 focus:border-amber-400'
                          : 'border-slate-700 focus:border-amber-500'
                      }`}
                    />
                    {isNonCompatible && (
                      <p className="text-[10px] text-amber-400 mt-0.5">
                        Preserved raw value (does not match {COLUMN_TYPE_LABELS[col.type]})
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition"
              >
                {editingRowId ? (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Update Row</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Add Row</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Dynamic Preview Table with Merged Subtotals & TOTAL Footer Rows */}
          <div className="rounded-xl border border-slate-700 overflow-hidden bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#1B365D] text-white">
                    <th className="px-3 py-2.5 border-r border-slate-600/40 text-center font-bold w-12">
                      S/N
                    </th>
                    {draft.columns.map((col) => (
                      <th
                        key={col.id}
                        className={`px-3 py-2.5 border-r border-slate-600/40 font-bold whitespace-nowrap ${
                          col.type === 'amount' || col.type === 'number'
                            ? 'text-right'
                            : col.type === 'date'
                              ? 'text-center'
                              : 'text-left'
                        }`}
                      >
                        <div>{col.label || 'Untitled'}</div>
                        <div className="text-[9px] font-normal text-slate-200/80 uppercase tracking-wider">
                          {COLUMN_TYPE_LABELS[col.type]}
                        </div>
                      </th>
                    ))}
                    <th className="px-3 py-2.5 text-center font-bold w-24">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={draft.columns.length + 2}
                        className="px-4 py-6 text-center text-slate-500 bg-white italic"
                      >
                        No entries added yet. Use the form above to add rows to this table.
                      </td>
                    </tr>
                  ) : (
                    draft.rows.map((row, rowIdx) => (
                      <tr
                        key={row.id}
                        className={`${
                          rowIdx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'
                        } ${
                          editingRowId === row.id ? 'ring-2 ring-inset ring-amber-400' : ''
                        } border-t border-slate-200`}
                      >
                        <td className="px-3 py-2 text-center font-semibold text-slate-600 border-r border-slate-200">
                          {rowIdx + 1}
                        </td>
                        {draft.columns.map((col) => {
                          const raw = row.values?.[col.id];
                          const incompatible = !isValueCompatibleWithColumnType(
                            raw,
                            col.type
                          );
                          return (
                            <td
                              key={col.id}
                              className={`px-3 py-2 border-r border-slate-200 text-slate-800 ${
                                col.type === 'amount' || col.type === 'number'
                                  ? 'text-right tabular-nums'
                                  : col.type === 'date'
                                    ? 'text-center whitespace-nowrap'
                                    : 'text-left'
                              } ${col.type === 'amount' ? 'font-medium' : ''}`}
                            >
                              <div className="flex items-center gap-1.5 justify-between">
                                <span className="flex-1">
                                  {formatArtisanCellDisplay(raw, col.type)}
                                </span>
                                {incompatible && (
                                  <span
                                    title={`Preserved raw value is incompatible with ${COLUMN_TYPE_LABELS[col.type]} and excluded from numeric totals`}
                                    className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 flex-shrink-0"
                                  >
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    Check
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                        <td className="px-2 py-2 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleStartEditRow(row)}
                              className="p-1.5 rounded bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800 transition"
                              title="Edit row"
                              aria-label={`Edit row ${rowIdx + 1}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(row.id)}
                              className="p-1.5 rounded bg-slate-100 hover:bg-red-100 text-slate-700 hover:text-red-700 transition"
                              title="Delete row"
                              aria-label={`Delete row ${rowIdx + 1}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  {/* Row 1: Subtotals (merges S/N + Date when first column is non-amount) */}
                  <tr className="bg-[#F1F5F9] border-t border-slate-300 text-slate-900 font-bold">
                    <td
                      colSpan={footerSpans.subtotalsLabelColSpan}
                      className="px-3 py-2 text-right border-r border-slate-300 whitespace-nowrap"
                    >
                      Subtotals
                    </td>
                    {draft.columns
                      .slice(footerSpans.subtotalsStartColumnIndex)
                      .map((col) => {
                        const colTotal = amountTotalMap.get(col.id);
                        return (
                          <td
                            key={col.id}
                            className={`px-3 py-2 border-r border-slate-300 tabular-nums whitespace-nowrap ${
                              col.type === 'amount' ? 'text-right' : 'text-left'
                            }`}
                          >
                            {col.type === 'amount' ? (
                              <span
                                title={
                                  colTotal && colTotal.incompatibleCount > 0
                                    ? `${colTotal.incompatibleCount} non-numeric cell(s) excluded from subtotal`
                                    : undefined
                                }
                              >
                                {formatNaira(colTotal?.total || 0)}
                                {colTotal && colTotal.incompatibleCount > 0 && (
                                  <AlertTriangle className="inline w-3 h-3 text-amber-600 ml-1 -mt-0.5" />
                                )}
                              </span>
                            ) : (
                              ''
                            )}
                          </td>
                        );
                      })}
                    <td className="px-3 py-2" />
                  </tr>

                  {/* Row 2: TOTAL (merged into two data cells: label span + combined overall total) */}
                  <tr className="bg-[#E2E8F0] border-t-2 border-slate-500 text-slate-950 font-black">
                    <td
                      colSpan={footerSpans.totalLabelColSpan}
                      className="px-3 py-2.5 text-right border-r border-slate-400 tracking-wide whitespace-nowrap"
                    >
                      TOTAL
                    </td>
                    <td className="px-3 py-2.5 text-right border-r border-slate-300 tabular-nums whitespace-nowrap text-sm">
                      {formatNaira(totals.overallTotal)}
                    </td>
                    <td className="px-3 py-2.5" />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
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
              Close
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/10 transition"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Artisan Table</span>
            </button>
          </div>
        </div>
      </div>

      {/* Nested Configuration Modal (opened via Edit button) */}
      {showConfigPanel && configDraft && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="artisan-config-title"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Config Header */}
            <div className="px-4 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Settings2 className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <h3
                  id="artisan-config-title"
                  className="text-sm font-black text-white truncate"
                >
                  Edit Table Configuration
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCancelConfig}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition flex-shrink-0"
                aria-label="Cancel configuration edit"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Config Body */}
            <div className="p-4 space-y-4 overflow-y-auto flex-1">
              {configError && (
                <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-red-200 text-xs flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                    <span>{configError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfigError(null)}
                    className="text-[10px] opacity-75 hover:opacity-100 flex-shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Table Name & Optional Site */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                    Table Name
                  </label>
                  <input
                    type="text"
                    value={configDraft.name}
                    onChange={(e) =>
                      setConfigDraft((prev) =>
                        prev ? { ...prev, name: e.target.value } : prev
                      )
                    }
                    placeholder="e.g. Artisan, Carpenter, Ironworker"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    Renaming preserves the table ID, entries, and totals.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                    Site / Project Name (Optional)
                  </label>
                  <input
                    type="text"
                    list="artisan-site-suggestions"
                    value={configDraft.siteName}
                    onChange={(e) =>
                      setConfigDraft((prev) =>
                        prev ? { ...prev, siteName: e.target.value } : prev
                      )
                    }
                    placeholder="e.g. Lekki Phase 2"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <datalist id="artisan-site-suggestions">
                    {siteSuggestions.map((site) => (
                      <option key={site} value={site} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Column Manager */}
              <div className="space-y-2.5 pt-2 border-t border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Columns3 className="w-3.5 h-3.5" />
                    <span>Columns ({configDraft.columns.length} + auto S/N)</span>
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Only Amount (₦) sums
                  </span>
                </div>

                {columnNotice && (
                  <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-700/50 text-amber-200 text-[11px] flex items-start justify-between gap-2">
                    <span className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                      <span>{columnNotice}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setColumnNotice(null)}
                      className="text-[10px] opacity-75 hover:opacity-100 flex-shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <div className="space-y-2">
                  {configDraft.columns.map((col, idx) => {
                    const isDeleting = deletingColumnId === col.id;
                    return (
                      <div
                        key={col.id}
                        className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono text-slate-500 w-5 text-center flex-shrink-0">
                            {idx + 1}
                          </span>
                          <input
                            type="text"
                            value={col.label}
                            onChange={(e) => handleRenameColumn(col.id, e.target.value)}
                            placeholder="Column title"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                            aria-label={`Column ${idx + 1} label`}
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pl-7">
                          <select
                            value={col.type}
                            onChange={(e) =>
                              handleChangeColumnType(
                                col.id,
                                e.target.value as ArtisanColumnType
                              )
                            }
                            className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                            aria-label={`Column ${col.label} type`}
                          >
                            <option value="text">Text</option>
                            <option value="date">Date</option>
                            <option value="number">Number</option>
                            <option value="amount">Amount (₦)</option>
                          </select>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleMoveColumn(idx, -1)}
                              disabled={idx === 0}
                              className="p-1.5 rounded bg-slate-800 text-slate-300 hover:text-white disabled:opacity-30 transition"
                              title="Move column earlier"
                              aria-label={`Move ${col.label} left`}
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveColumn(idx, 1)}
                              disabled={idx === configDraft.columns.length - 1}
                              className="p-1.5 rounded bg-slate-800 text-slate-300 hover:text-white disabled:opacity-30 transition"
                              title="Move column later"
                              aria-label={`Move ${col.label} right`}
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>

                            {isDeleting ? (
                              <div className="flex items-center gap-1 pl-1">
                                <button
                                  type="button"
                                  onClick={() => handleConfirmDeleteColumn(col.id)}
                                  className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-bold"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingColumnId(null)}
                                  className="px-2 py-1 rounded bg-slate-700 text-slate-200 text-[10px] font-bold"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeletingColumnId(col.id)}
                                disabled={configDraft.columns.length <= 1}
                                className="p-1.5 rounded bg-red-950/50 text-red-400 hover:bg-red-900/60 disabled:opacity-30 transition"
                                title="Remove column"
                                aria-label={`Delete ${col.label} column`}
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

                {/* Add New Column */}
                <div className="bg-slate-950/50 border border-dashed border-slate-700 rounded-xl p-2.5 space-y-2">
                  <input
                    type="text"
                    value={newColLabel}
                    onChange={(e) => setNewColLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddColumn();
                      }
                    }}
                    placeholder="New column name (e.g. Description, Workers)"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={newColType}
                      onChange={(e) =>
                        setNewColType(e.target.value as ArtisanColumnType)
                      }
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                      aria-label="New column type"
                    >
                      <option value="text">Text</option>
                      <option value="date">Date</option>
                      <option value="number">Number</option>
                      <option value="amount">Amount (₦)</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleAddColumn}
                      className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-300 text-xs font-bold flex items-center gap-1.5 flex-shrink-0 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Column</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Sticky Config Footer: Cancel & Save */}
            <div className="px-4 py-3 bg-slate-950/90 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCancelConfig}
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
