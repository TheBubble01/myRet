import React, { useMemo, useState } from 'react';
import { X, Search, CheckSquare, Square, Wallet, ShieldCheck } from 'lucide-react';
import { OverallSummaryFundingLink, UserProfile } from '../../types';
import { formatNaira } from '../../utils/currency';
import { calculateReceiptTotal } from '../../utils/fundingCalculations';
import { storage } from '../../utils/storage';

interface LinkAdminFundingModalProps {
  currentUser: UserProfile;
  existingLinks: OverallSummaryFundingLink[];
  onClose: () => void;
  onApply: (links: OverallSummaryFundingLink[]) => void;
}

export const LinkAdminFundingModal: React.FC<LinkAdminFundingModalProps> = ({
  currentUser,
  existingLinks,
  onClose,
  onApply,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  // Strict Stage 1 / Stage 6 separation: ONLY Admin's own company ('admin') funding breakdowns
  const adminBreakdowns = useMemo(
    () =>
      storage.getFundingBreakdowns({
        ownerId: currentUser.id,
        scope: 'admin',
      }),
    [currentUser.id]
  );

  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set((existingLinks || []).map((l) => l.fundingId))
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return adminBreakdowns;
    return adminBreakdowns.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        (b.siteName || '').toLowerCase().includes(q)
    );
  }, [adminBreakdowns, searchQuery]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = () => {
    const byId = new Map(adminBreakdowns.map((b) => [b.id, b]));
    const now = new Date().toISOString();
    const updated: OverallSummaryFundingLink[] = [];
    const emitted = new Set<string>();

    for (const oldLink of existingLinks || []) {
      if (!selectedIds.has(oldLink.fundingId) || emitted.has(oldLink.fundingId)) continue;
      emitted.add(oldLink.fundingId);
      const live = byId.get(oldLink.fundingId);
      updated.push({
        fundingId: oldLink.fundingId,
        addedAt: oldLink.addedAt || now,
        cachedName: live?.name || oldLink.cachedName,
        cachedCode: live?.code || oldLink.cachedCode,
      });
    }

    for (const b of adminBreakdowns) {
      if (!selectedIds.has(b.id) || emitted.has(b.id)) continue;
      emitted.add(b.id);
      updated.push({
        fundingId: b.id,
        addedAt: now,
        cachedName: b.name,
        cachedCode: b.code,
      });
    }

    onApply(updated);
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center">
              <Wallet className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Link Admin Funds Received</h3>
              <p className="text-[11px] text-slate-400">
                Select from your Admin company Funds Received Breakdowns only.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scope Notice + Search */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-800/80 space-y-2.5 bg-slate-950/40">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-950/40 border border-emerald-800/40 text-[11px] text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
            <span>
              Site Engineer funding records are excluded automatically and remain independent.
            </span>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company funding by name or code..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
              No Admin company Funds Received Breakdowns available yet. Create one under Funding &rarr; Funding Received.
            </div>
          ) : (
            filtered.map((b) => {
              const checked = selectedIds.has(b.id);
              const total = calculateReceiptTotal(b.receipts);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => toggleId(b.id)}
                  className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition ${
                    checked
                      ? 'bg-emerald-500/10 border-emerald-500/60'
                      : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="mt-0.5 flex-shrink-0">
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-500" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-white truncate">{b.name}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {b.code}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {b.receipts.length} receipt(s)
                        {b.siteName ? ` · ${b.siteName}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-xs font-extrabold text-emerald-400">{formatNaira(total)}</p>
                    <p className="text-[10px] text-slate-500">Total Received</p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-400">
            <strong className="text-white">{selectedIds.size}</strong> funding breakdown(s) selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
            >
              Apply Funding Links
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
