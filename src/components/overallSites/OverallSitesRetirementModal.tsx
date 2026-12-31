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
  Building2,
} from 'lucide-react';
import {
  OverallSitesCategory,
  OverallSitesRetirementTable,
  OverallSitesSiteEntry,
  UserProfile,
} from '../../types';
import { generateUUID } from '../../utils/codeGenerator';
import { formatNaira } from '../../utils/currency';
import { storage } from '../../utils/storage';
import {
  buildOverallSitesFlatRows,
  calculateOverallSitesRetirementSummary,
  generateOverallSitesCode,
  parseOverallSitesSubtotal,
} from '../../utils/overallSitesCalculations';
import {
  exportOverallSitesRetirementDOCX,
  exportOverallSitesRetirementPDF,
} from '../../utils/overallSitesExport';

interface OverallSitesRetirementModalProps {
  isOpen: boolean;
  currentUser: UserProfile;
  existingTable: OverallSitesRetirementTable | null;
  onClose: () => void;
  onSaved: (saved: OverallSitesRetirementTable) => void;
}

function buildInitialDraft(
  existing: OverallSitesRetirementTable | null,
  currentUser: UserProfile
): OverallSitesRetirementTable {
  if (existing) {
    return {
      ...existing,
      sites: (existing.sites || []).map((site) => ({
        ...site,
        categories: (site.categories || []).map((cat) => ({ ...cat })),
      })),
    };
  }
  const now = new Date().toISOString();
  return {
    id: generateUUID(),
    code: generateOverallSitesCode(),
    name: 'Overall Sites Retirement',
    sites: [],
    ownerId: currentUser.id,
    ownerName: currentUser.name,
    ownerDesignation: currentUser.designation || 'Admin',
    ownerEmail: currentUser.email,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
  };
}

export const OverallSitesRetirementModal: React.FC<OverallSitesRetirementModalProps> = ({
  isOpen,
  currentUser,
  existingTable,
  onClose,
  onSaved,
}) => {
  const [draft, setDraft] = useState<OverallSitesRetirementTable>(() =>
    buildInitialDraft(existingTable, currentUser)
  );

  // Compact table-level configuration modal behind Edit button
  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [configName, setConfigName] = useState('');

  // Add / Edit Site state
  const [newSiteName, setNewSiteName] = useState('');
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [editSiteNameInput, setEditSiteNameInput] = useState('');
  const [confirmDeleteSiteId, setConfirmDeleteSiteId] = useState<string | null>(null);

  // Add / Edit Category state
  const [activeSiteId, setActiveSiteId] = useState<string>('');
  const [categoryNameInput, setCategoryNameInput] = useState('');
  const [categorySubtotalInput, setCategorySubtotalInput] = useState('');
  const [editingCategory, setEditingCategory] = useState<{
    siteId: string;
    categoryId: string;
  } | null>(null);

  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const next = buildInitialDraft(existingTable, currentUser);
    setDraft(next);
    setShowConfigPanel(false);
    setConfigName(next.name);
    setNewSiteName('');
    setEditingSiteId(null);
    setEditSiteNameInput('');
    setConfirmDeleteSiteId(null);
    setActiveSiteId(next.sites[0]?.id || '');
    setCategoryNameInput('');
    setCategorySubtotalInput('');
    setEditingCategory(null);
    setStatusMessage(null);
  }, [isOpen, existingTable, currentUser]);

  const summary = useMemo(
    () => calculateOverallSitesRetirementSummary(draft),
    [draft]
  );

  const flatRows = useMemo(
    () => buildOverallSitesFlatRows(draft.sites),
    [draft.sites]
  );

  const liveSubtotalCheck = useMemo(
    () => parseOverallSitesSubtotal(categorySubtotalInput),
    [categorySubtotalInput]
  );

  if (!isOpen) return null;

  // --- Table Configuration (Compact Edit modal) ---
  const handleOpenConfig = () => {
    setConfigName(draft.name);
    setShowConfigPanel(true);
  };

  const handleCancelConfig = () => {
    setShowConfigPanel(false);
    setConfigName(draft.name);
  };

  const handleSaveConfig = () => {
    setDraft((prev) => ({
      ...prev,
      name: configName.trim() || 'Overall Sites Retirement',
    }));
    setShowConfigPanel(false);
    setStatusMessage({
      type: 'success',
      text: 'Table name updated. Click "Save Table" to persist all changes.',
    });
  };

  // --- Site Operations ---
  const handleAddSite = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSiteName.trim();
    if (!trimmed) {
      setStatusMessage({ type: 'error', text: 'Enter a site name before adding.' });
      return;
    }
    const now = new Date().toISOString();
    const newSite: OverallSitesSiteEntry = {
      id: generateUUID(),
      siteName: trimmed,
      categories: [],
      createdAt: now,
      updatedAt: now,
    };
    setDraft((prev) => ({
      ...prev,
      sites: [...prev.sites, newSite],
    }));
    setActiveSiteId(newSite.id);
    setNewSiteName('');
    setStatusMessage({
      type: 'success',
      text: `Added site "${trimmed}". You can now add Categories of Works below.`,
    });
  };

  const handleStartEditSite = (siteId: string, currentName: string) => {
    setEditingSiteId(siteId);
    setEditSiteNameInput(currentName);
    setConfirmDeleteSiteId(null);
  };

  const handleSaveSiteName = (siteId: string) => {
    const trimmed = editSiteNameInput.trim();
    if (!trimmed) {
      setStatusMessage({ type: 'error', text: 'Site name cannot be empty.' });
      return;
    }
    const now = new Date().toISOString();
    setDraft((prev) => ({
      ...prev,
      sites: prev.sites.map((s) =>
        s.id === siteId ? { ...s, siteName: trimmed, updatedAt: now } : s
      ),
    }));
    setEditingSiteId(null);
    setEditSiteNameInput('');
    setStatusMessage({ type: 'success', text: `Updated site name to "${trimmed}".` });
  };

  const handleConfirmDeleteSite = (siteId: string) => {
    const target = draft.sites.find((s) => s.id === siteId);
    const remaining = draft.sites.filter((s) => s.id !== siteId);
    setDraft((prev) => ({ ...prev, sites: remaining }));
    if (activeSiteId === siteId) {
      setActiveSiteId(remaining[0]?.id || '');
    }
    if (editingCategory?.siteId === siteId) {
      setEditingCategory(null);
      setCategoryNameInput('');
      setCategorySubtotalInput('');
    }
    if (editingSiteId === siteId) {
      setEditingSiteId(null);
    }
    setConfirmDeleteSiteId(null);
    setStatusMessage({
      type: 'success',
      text: `Removed site "${target?.siteName || 'Site'}" and its categories.`,
    });
  };

  // --- Category Operations ---
  const resetCategoryForm = () => {
    setEditingCategory(null);
    setCategoryNameInput('');
    setCategorySubtotalInput('');
  };

  const handleStartEditCategory = (siteId: string, categoryId: string) => {
    const site = draft.sites.find((s) => s.id === siteId);
    const cat = site?.categories.find((c) => c.id === categoryId);
    if (!cat) return;
    setActiveSiteId(siteId);
    setEditingCategory({ siteId, categoryId });
    setCategoryNameInput(cat.name);
    setCategorySubtotalInput(String(cat.subtotal));
    setStatusMessage(null);
  };

  const handleSubmitCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const targetSiteId = editingCategory?.siteId || activeSiteId;
    if (!targetSiteId) {
      setStatusMessage({ type: 'error', text: 'Add or select a site first.' });
      return;
    }
    const nameTrimmed = categoryNameInput.trim();
    if (!nameTrimmed) {
      setStatusMessage({ type: 'error', text: 'Enter a Category of Works name.' });
      return;
    }
    const subtotalRes = parseOverallSitesSubtotal(categorySubtotalInput);
    if (subtotalRes.value === null) {
      setStatusMessage({
        type: 'error',
        text: subtotalRes.error || 'Enter a valid non-negative Sub-Total.',
      });
      return;
    }

    const now = new Date().toISOString();
    if (editingCategory) {
      setDraft((prev) => ({
        ...prev,
        sites: prev.sites.map((s) =>
          s.id === editingCategory.siteId
            ? {
                ...s,
                updatedAt: now,
                categories: s.categories.map((c) =>
                  c.id === editingCategory.categoryId
                    ? {
                        ...c,
                        name: nameTrimmed,
                        subtotal: subtotalRes.value!,
                        updatedAt: now,
                      }
                    : c
                ),
              }
            : s
        ),
      }));
      setStatusMessage({ type: 'success', text: 'Category updated.' });
    } else {
      const newCat: OverallSitesCategory = {
        id: generateUUID(),
        name: nameTrimmed,
        subtotal: subtotalRes.value,
        createdAt: now,
        updatedAt: now,
      };
      setDraft((prev) => ({
        ...prev,
        sites: prev.sites.map((s) =>
          s.id === targetSiteId
            ? { ...s, updatedAt: now, categories: [...s.categories, newCat] }
            : s
        ),
      }));
      setStatusMessage({ type: 'success', text: 'Category added.' });
    }
    resetCategoryForm();
  };

  const handleDeleteCategory = (siteId: string, categoryId: string) => {
    const now = new Date().toISOString();
    setDraft((prev) => ({
      ...prev,
      sites: prev.sites.map((s) =>
        s.id === siteId
          ? {
              ...s,
              updatedAt: now,
              categories: s.categories.filter((c) => c.id !== categoryId),
            }
          : s
      ),
    }));
    if (
      editingCategory?.siteId === siteId &&
      editingCategory?.categoryId === categoryId
    ) {
      resetCategoryForm();
    }
  };

  // --- Save & Export ---
  const buildNormalizedDraft = (): OverallSitesRetirementTable => ({
    ...draft,
    name: draft.name.trim() || 'Overall Sites Retirement',
    sites: draft.sites.map((s, idx) => ({
      ...s,
      siteName: s.siteName.trim() || `Site ${idx + 1}`,
      categories: s.categories.map((c) => ({
        ...c,
        name: c.name.trim() || 'Unnamed category',
      })),
    })),
  });

  const handleSave = () => {
    const saved = storage.saveOverallSitesRetirementTable(buildNormalizedDraft());
    onSaved(saved);
  };

  const handleExport = async (format: 'pdf' | 'docx') => {
    setStatusMessage(null);
    try {
      const target = buildNormalizedDraft();
      const fileName =
        format === 'pdf'
          ? await exportOverallSitesRetirementPDF(target)
          : await exportOverallSitesRetirementDOCX(target);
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
      aria-labelledby="osr-modal-title"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-6xl my-2 sm:my-4 flex flex-col overflow-hidden">
        {/* Compact Header with Table Title + Edit Button */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                id="osr-modal-title"
                className="text-base sm:text-lg font-black text-white truncate max-w-full"
              >
                {draft.name || 'Overall Sites Retirement'}
              </h2>
              <button
                type="button"
                onClick={handleOpenConfig}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 border border-slate-600 text-amber-300 text-xs font-bold transition flex-shrink-0"
                aria-label="Edit Overall Sites Retirement table name"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-teal-500/15 text-teal-300 border border-teal-500/30">
                {draft.code}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
              {summary.siteCount} site(s) · {summary.categoryCount} category row(s) · Overall Total:{' '}
              <strong className="text-emerald-400 tabular-nums">
                {formatNaira(summary.overallTotal)}
              </strong>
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

        {/* Focused Entry Body */}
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

          {/* Compact Entry Forms: Add Site + Add/Edit Category */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Add Site */}
            <form
              onSubmit={handleAddSite}
              className="lg:col-span-4 bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-teal-400 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" />
                <span>Add Site</span>
              </h3>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newSiteName}
                  onChange={(e) => setNewSiteName(e.target.value)}
                  placeholder="e.g. Maraku, Darmawa"
                  aria-label="New site name"
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1 flex-shrink-0 transition"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  <span>Add Site</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500">
                Serial numbers and site totals calculate automatically.
              </p>
            </form>

            {/* Add / Edit Category */}
            <form
              onSubmit={handleSubmitCategory}
              className="lg:col-span-8 bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  {editingCategory ? 'Edit Category' : 'Add Category of Works'}
                </h3>
                {editingCategory && (
                  <button
                    type="button"
                    onClick={resetCategoryForm}
                    className="text-[11px] text-slate-400 hover:text-white underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                <div className="sm:col-span-4">
                  <select
                    value={editingCategory?.siteId || activeSiteId}
                    onChange={(e) => setActiveSiteId(e.target.value)}
                    disabled={Boolean(editingCategory) || draft.sites.length === 0}
                    aria-label="Select site for category"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500 disabled:opacity-50"
                  >
                    {draft.sites.length === 0 ? (
                      <option value="">Add a site first</option>
                    ) : (
                      draft.sites.map((s, idx) => (
                        <option key={s.id} value={s.id}>
                          {idx + 1}. {s.siteName}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <input
                    type="text"
                    value={categoryNameInput}
                    onChange={(e) => setCategoryNameInput(e.target.value)}
                    disabled={draft.sites.length === 0}
                    placeholder="e.g. Excavation, Blockwork"
                    aria-label="Category of Works name"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 disabled:opacity-50"
                  />
                </div>

                <div className="sm:col-span-4 flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      inputMode="decimal"
                      value={categorySubtotalInput}
                      onChange={(e) => setCategorySubtotalInput(e.target.value)}
                      disabled={draft.sites.length === 0}
                      placeholder="Sub-Total (₦)"
                      aria-label="Category Sub-Total"
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 disabled:opacity-50"
                    />
                    {categorySubtotalInput.trim() !== '' && liveSubtotalCheck.error && (
                      <p className="text-[10px] text-red-400 mt-0.5">
                        {liveSubtotalCheck.error}
                      </p>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={draft.sites.length === 0}
                    className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold flex items-center gap-1 flex-shrink-0 transition"
                  >
                    {editingCategory ? (
                      <>
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                        <span>Update</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5 stroke-[3]" />
                        <span>Add</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* Grouped 5-Column Main Table (S/N | Sites | Categories of Works | Sub-Total | Total) */}
          <div className="rounded-xl border border-slate-700 overflow-hidden bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#1B365D] text-white">
                    <th className="px-3 py-3 border-r border-slate-600/40 text-center font-bold w-14">
                      S/N
                    </th>
                    <th className="px-3 py-3 border-r border-slate-600/40 text-left font-bold min-w-[140px]">
                      Sites
                    </th>
                    <th className="px-3 py-3 border-r border-slate-600/40 text-left font-bold min-w-[190px]">
                      Categories of Works
                    </th>
                    <th className="px-3 py-3 border-r border-slate-600/40 text-right font-bold min-w-[130px] whitespace-nowrap">
                      Sub-Total
                    </th>
                    <th className="px-3 py-3 text-right font-bold min-w-[140px] whitespace-nowrap">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {flatRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-8 text-center text-slate-500 bg-white italic"
                      >
                        No sites added yet. Use &ldquo;Add Site&rdquo; above to begin entering manual site totals.
                      </td>
                    </tr>
                  ) : (
                    flatRows.map((row) => {
                      const bgColor = `#${row.shadeHex}`;
                      const isEditingThisSite = editingSiteId === row.siteId;
                      const isDeletingThisSite = confirmDeleteSiteId === row.siteId;
                      const isEditingThisCat =
                        row.categoryId !== null &&
                        editingCategory?.siteId === row.siteId &&
                        editingCategory?.categoryId === row.categoryId;

                      return (
                        <tr
                          key={`${row.siteId}-${row.categoryId || 'empty'}`}
                          style={{ backgroundColor: bgColor }}
                          className={`${
                            row.isFirstInSite
                              ? 'border-t-2 border-slate-400'
                              : 'border-t border-slate-300/80'
                          } text-slate-900`}
                        >
                          {row.isFirstInSite && (
                            <td
                              rowSpan={row.siteRowSpan}
                              className="px-3 py-2.5 text-center font-bold align-middle border-r border-slate-300"
                            >
                              {row.serialNumber}
                            </td>
                          )}

                          {row.isFirstInSite && (
                            <td
                              rowSpan={row.siteRowSpan}
                              className="px-3 py-2.5 text-left align-middle border-r border-slate-300"
                            >
                              {isEditingThisSite ? (
                                <div className="space-y-1.5">
                                  <input
                                    type="text"
                                    value={editSiteNameInput}
                                    onChange={(e) => setEditSiteNameInput(e.target.value)}
                                    className="w-full px-2 py-1 rounded bg-white border border-slate-400 text-xs text-slate-900 focus:outline-none focus:border-slate-700"
                                    aria-label="Edit site name"
                                  />
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleSaveSiteName(row.siteId)}
                                      className="px-2 py-0.5 rounded bg-slate-800 text-white text-[10px] font-bold"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingSiteId(null)}
                                      className="px-2 py-0.5 rounded bg-white border border-slate-400 text-slate-700 text-[10px] font-semibold"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-1.5">
                                  <div className="font-bold text-slate-950 break-words">
                                    {row.siteName}
                                  </div>
                                  {isDeletingThisSite ? (
                                    <div className="flex items-center gap-1 flex-wrap">
                                      <span className="text-[10px] font-semibold text-red-800">
                                        Remove site?
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleConfirmDeleteSite(row.siteId)}
                                        className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-bold"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteSiteId(null)}
                                        className="px-2 py-0.5 rounded bg-white border border-slate-400 text-slate-700 text-[10px] font-bold"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1 flex-wrap">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveSiteId(row.siteId);
                                          setEditingCategory(null);
                                          setCategoryNameInput('');
                                          setCategorySubtotalInput('');
                                        }}
                                        className="px-1.5 py-0.5 rounded bg-white/80 hover:bg-white border border-slate-400/70 text-slate-800 text-[10px] font-semibold inline-flex items-center gap-0.5"
                                        title="Add category to this site"
                                      >
                                        <Plus className="w-2.5 h-2.5" />
                                        <span>Cat</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleStartEditSite(row.siteId, row.siteName)
                                        }
                                        className="p-1 rounded bg-white/80 hover:bg-white border border-slate-400/70 text-slate-700"
                                        title="Edit site name"
                                        aria-label={`Edit site ${row.siteName}`}
                                      >
                                        <Edit3 className="w-2.5 h-2.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteSiteId(row.siteId)}
                                        className="p-1 rounded bg-white/80 hover:bg-red-100 border border-slate-400/70 text-red-700"
                                        title="Remove site"
                                        aria-label={`Remove site ${row.siteName}`}
                                      >
                                        <Trash2 className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                          )}

                          {/* Categories of Works */}
                          <td
                            className={`px-3 py-2.5 text-left border-r border-slate-300 ${
                              isEditingThisCat ? 'ring-2 ring-inset ring-amber-500' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span
                                className={
                                  row.categoryId === null
                                    ? 'italic text-slate-600'
                                    : 'text-slate-900 break-words'
                                }
                              >
                                {row.categoryName}
                              </span>
                              {row.categoryId && (
                                <div className="inline-flex items-center gap-1 flex-shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleStartEditCategory(row.siteId, row.categoryId!)
                                    }
                                    className="p-1 rounded bg-white/75 hover:bg-white border border-slate-400/60 text-slate-700"
                                    title="Edit category"
                                    aria-label={`Edit category ${row.categoryName}`}
                                  >
                                    <Edit3 className="w-2.5 h-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDeleteCategory(row.siteId, row.categoryId!)
                                    }
                                    className="p-1 rounded bg-white/75 hover:bg-red-100 border border-slate-400/60 text-red-700"
                                    title="Remove category"
                                    aria-label={`Remove category ${row.categoryName}`}
                                  >
                                    <Trash2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Sub-Total */}
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap border-r border-slate-300 text-slate-900">
                            {row.categoryId ? formatNaira(row.categorySubtotal) : '—'}
                          </td>

                          {/* Total (merged vertically across site's category rows, bold & right-aligned) */}
                          {row.isFirstInSite && (
                            <td
                              rowSpan={row.siteRowSpan}
                              className="px-3 py-2.5 text-right align-middle font-bold tabular-nums whitespace-nowrap text-slate-950"
                            >
                              {formatNaira(row.siteTotal)}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-[#E2E8F0] border-t-2 border-slate-600 text-slate-950 font-black">
                    <td
                      colSpan={4}
                      className="px-3 py-3 text-right border-r border-slate-400 tracking-wide text-sm"
                    >
                      TOTAL
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap text-sm sm:text-base">
                      {formatNaira(summary.overallTotal)}
                    </td>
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
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/10 transition"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Table</span>
            </button>
          </div>
        </div>
      </div>

      {/* Compact Table-Level Configuration Modal (opened via Edit button) */}
      {showConfigPanel && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="osr-config-title"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-md flex flex-col overflow-hidden">
            <div className="px-4 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-amber-400" />
                <h3 id="osr-config-title" className="text-sm font-black text-white">
                  Edit Table Details
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCancelConfig}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                aria-label="Cancel configuration edit"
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
                  placeholder="Overall Sites Retirement"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Renaming preserves the table ID, sites, categories, and calculated totals.
                </p>
              </div>
            </div>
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
