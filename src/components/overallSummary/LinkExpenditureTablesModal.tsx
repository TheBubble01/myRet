import React, { useMemo, useState } from 'react';
import {
  X,
  Search,
  CheckSquare,
  Square,
  Layers,
  Hammer,
  Landmark,
  Truck,
  Link2,
} from 'lucide-react';
import {
  OverallSummaryExpenditureLink,
  OverallSummaryExpenditureSourceType,
} from '../../types';
import { formatNaira } from '../../utils/currency';
import { getArtisanTableOverallTotal } from '../../utils/artisanCalculations';
import { getCentralExpenditureTableTotal } from '../../utils/centralExpenditureCalculations';
import { getHardcoreTableTotal } from '../../utils/hardcoreCalculations';
import { getOverallSitesRetirementTotal } from '../../utils/overallSitesCalculations';
import {
  EXPENDITURE_SOURCE_TYPE_LABELS,
  getExpenditureLinkKey,
} from '../../utils/overallSummaryCalculations';
import { storage } from '../../utils/storage';

interface CandidateTable {
  sourceType: OverallSummaryExpenditureSourceType;
  sourceId: string;
  key: string;
  code: string;
  name: string;
  siteName?: string;
  total: number;
}

interface LinkExpenditureTablesModalProps {
  existingLinks: OverallSummaryExpenditureLink[];
  onClose: () => void;
  onApply: (links: OverallSummaryExpenditureLink[]) => void;
}

const SOURCE_TABS: Array<{ id: 'all' | OverallSummaryExpenditureSourceType; label: string }> = [
  { id: 'all', label: 'All Types' },
  { id: 'overall_sites_retirement', label: 'Overall Sites Retirement' },
  { id: 'artisan', label: 'Artisan' },
  { id: 'central_expenditure', label: 'Central Expenditure' },
  { id: 'supply', label: 'Supply' },
];

export const LinkExpenditureTablesModal: React.FC<LinkExpenditureTablesModalProps> = ({
  existingLinks,
  onClose,
  onApply,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeType, setActiveType] = useState<'all' | OverallSummaryExpenditureSourceType>('all');

  const candidates = useMemo<CandidateTable[]>(() => {
    const list: CandidateTable[] = [];

    for (const t of storage.getOverallSitesRetirementTables()) {
      list.push({
        sourceType: 'overall_sites_retirement',
        sourceId: t.id,
        key: getExpenditureLinkKey('overall_sites_retirement', t.id),
        code: t.code,
        name: t.name || 'Overall Sites Retirement',
        total: getOverallSitesRetirementTotal(t),
      });
    }

    for (const t of storage.getArtisanTables()) {
      list.push({
        sourceType: 'artisan',
        sourceId: t.id,
        key: getExpenditureLinkKey('artisan', t.id),
        code: t.code,
        name: t.name || 'Artisan',
        siteName: t.siteName || undefined,
        total: getArtisanTableOverallTotal(t),
      });
    }

    for (const t of storage.getCentralExpenditureTables()) {
      list.push({
        sourceType: 'central_expenditure',
        sourceId: t.id,
        key: getExpenditureLinkKey('central_expenditure', t.id),
        code: t.code,
        name: t.name || 'Central Expenditure',
        siteName: t.siteName || undefined,
        total: getCentralExpenditureTableTotal(t),
      });
    }

    for (const t of storage.getHardcoreTables()) {
      list.push({
        sourceType: 'supply',
        sourceId: t.id,
        key: getExpenditureLinkKey('supply', t.id),
        code: t.code,
        name: t.name || 'Supply',
        siteName: t.siteName || undefined,
        total: getHardcoreTableTotal(t),
      });
    }

    return list;
  }, []);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => {
    return new Set(
      (existingLinks || []).map((l) => getExpenditureLinkKey(l.sourceType, l.sourceId))
    );
  });

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return candidates.filter((c) => {
      if (activeType !== 'all' && c.sourceType !== activeType) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (c.siteName || '').toLowerCase().includes(q) ||
        EXPENDITURE_SOURCE_TYPE_LABELS[c.sourceType].toLowerCase().includes(q)
      );
    });
  }, [candidates, activeType, searchQuery]);

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleConfirm = () => {
    const existingByKey = new Map(
      (existingLinks || []).map((l) => [getExpenditureLinkKey(l.sourceType, l.sourceId), l])
    );
    const candidateByKey = new Map(candidates.map((c) => [c.key, c]));
    const now = new Date().toISOString();

    const updated: OverallSummaryExpenditureLink[] = [];
    const emitted = new Set<string>();

    // Preserve existing order for links that remain selected (including any missing links kept intentionally)
    for (const oldLink of existingLinks || []) {
      const key = getExpenditureLinkKey(oldLink.sourceType, oldLink.sourceId);
      if (!selectedKeys.has(key) || emitted.has(key)) continue;
      emitted.add(key);
      const live = candidateByKey.get(key);
      updated.push({
        sourceType: oldLink.sourceType,
        sourceId: oldLink.sourceId,
        addedAt: oldLink.addedAt || now,
        cachedName: live?.name || oldLink.cachedName,
        cachedCode: live?.code || oldLink.cachedCode,
      });
    }

    // Append newly selected tables in display order
    for (const c of candidates) {
      if (!selectedKeys.has(c.key) || emitted.has(c.key)) continue;
      emitted.add(c.key);
      const prev = existingByKey.get(c.key);
      updated.push({
        sourceType: c.sourceType,
        sourceId: c.sourceId,
        addedAt: prev?.addedAt || now,
        cachedName: c.name,
        cachedCode: c.code,
      });
    }

    onApply(updated);
  };

  const renderTypeIcon = (type: OverallSummaryExpenditureSourceType) => {
    switch (type) {
      case 'overall_sites_retirement':
        return <Layers className="w-3.5 h-3.5 text-sky-400" />;
      case 'artisan':
        return <Hammer className="w-3.5 h-3.5 text-indigo-400" />;
      case 'central_expenditure':
        return <Landmark className="w-3.5 h-3.5 text-violet-400" />;
      case 'supply':
        return <Truck className="w-3.5 h-3.5 text-orange-400" />;
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-500/30 flex items-center justify-center">
              <Link2 className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Link Expenditure Tables</h3>
              <p className="text-[11px] text-slate-400">
                Manually select tables to include in Grand Total Summary (no automatic inclusion).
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

        {/* Filter Controls */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-800/80 space-y-2.5 bg-slate-950/40">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by table name, code, site, or type..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SOURCE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveType(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                  activeType === tab.id
                    ? 'bg-sky-500/20 border-sky-500/60 text-sky-300'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Candidate List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2">
          {filteredCandidates.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
              No matching expenditure tables found. Create Overall Sites Retirement, Artisan, Central Expenditure, or Supply tables first, or clear the search filter.
            </div>
          ) : (
            filteredCandidates.map((c) => {
              const checked = selectedKeys.has(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => toggleKey(c.key)}
                  className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition ${
                    checked
                      ? 'bg-sky-500/10 border-sky-500/60'
                      : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="mt-0.5 flex-shrink-0">
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-sky-400" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-500" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {renderTypeIcon(c.sourceType)}
                        <span className="text-xs font-bold text-white truncate">{c.name}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {c.code}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                        <span>{EXPENDITURE_SOURCE_TYPE_LABELS[c.sourceType]}</span>
                        {c.siteName && <span>&bull; Site: {c.siteName}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-xs font-extrabold text-white">{formatNaira(c.total)}</p>
                    <p className="text-[10px] text-slate-500">Current Total</p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-400">
            <strong className="text-white">{selectedKeys.size}</strong> table(s) selected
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
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition"
            >
              Apply Links
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
